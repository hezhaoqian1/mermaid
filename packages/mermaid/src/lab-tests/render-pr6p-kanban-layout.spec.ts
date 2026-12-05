import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import { getConfig } from '../diagram-api/diagramAPI.js';
import {
  computeKanbanCardInnerWidth,
  computeKanbanCardLayout,
  computeKanbanColumnCenterX,
  computeKanbanColumnHeight,
  computeKanbanColumnMetrics,
} from '../diagrams/kanban/kanbanLayout.js';
import { mermaidAPI } from '../mermaidAPI.js';

function estimateTextWidth(text: string): number {
  let width = 0;
  for (const ch of [...text]) {
    width += /[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? 14 : 8;
  }
  return width;
}

describe('PR #R6P: Kanban full-height card metadata, ticket/assignee collision avoidance & column header spacing', () => {
  let originalGetBBox: PropertyDescriptor | undefined;
  let originalGetBoundingClientRect: PropertyDescriptor | undefined;

  beforeAll(() => {
    addDiagrams();
    originalGetBBox = Object.getOwnPropertyDescriptor(Element.prototype, 'getBBox');
    originalGetBoundingClientRect = Object.getOwnPropertyDescriptor(
      Element.prototype,
      'getBoundingClientRect'
    );

    Object.defineProperty(Element.prototype, 'getBBox', {
      configurable: true,
      writable: true,
      value(this: Element) {
        const tag = this.tagName.toLowerCase();
        if (tag === 'rect') {
          return {
            x: Number(this.getAttribute('x') ?? '0'),
            y: Number(this.getAttribute('y') ?? '0'),
            width: Number(this.getAttribute('width') ?? '0'),
            height: Number(this.getAttribute('height') ?? '0'),
          };
        }
        const text = (this.textContent ?? '').trim();
        const spans = this.querySelectorAll('tspan');
        const lineCount = Math.max(1, spans.length);
        const width = text.length > 0 ? Math.min(180, estimateTextWidth(text)) : 0;
        const height = text.length > 0 ? lineCount * 20 : 0;
        return { x: 0, y: 0, width, height };
      },
    });

    Object.defineProperty(Element.prototype, 'getBoundingClientRect', {
      configurable: true,
      writable: true,
      value(this: Element) {
        const text = (this.textContent ?? '').trim();
        const width = text.length > 0 ? estimateTextWidth(text) : 0;
        const lines = width > 170 ? Math.ceil(width / 170) : 1;
        const clampedWidth = Math.min(170, width);
        const height = text.length > 0 ? lines * 20 : 0;
        return {
          x: 0,
          y: 0,
          top: 0,
          left: 0,
          right: clampedWidth,
          bottom: height,
          width: clampedWidth,
          height,
          toJSON: () => ({}),
        };
      },
    });
  });

  afterAll(() => {
    mermaidAPI.globalReset();
    if (originalGetBBox) {
      Object.defineProperty(Element.prototype, 'getBBox', originalGetBBox);
    } else {
      Reflect.deleteProperty(Element.prototype, 'getBBox');
    }
    if (originalGetBoundingClientRect) {
      Object.defineProperty(
        Element.prototype,
        'getBoundingClientRect',
        originalGetBoundingClientRect
      );
    } else {
      Reflect.deleteProperty(Element.prototype, 'getBoundingClientRect');
    }
  });

  beforeEach(() => {
    document.body.innerHTML = '';
    mermaidAPI.initialize({
      securityLevel: 'strict',
      logLevel: 'fatal',
    });
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  describe('kanbanLayout pure geometry helpers', () => {
    it('reserves extra left padding when priority bar is present and guards non-finite widths', () => {
      const noPriority = computeKanbanCardInnerWidth(185, false, 10);
      const withPriority = computeKanbanCardInnerWidth(185, true, 10);
      expect(withPriority.leftPad).toBeGreaterThan(noPriority.leftPad);
      expect(withPriority.innerWidth).toBe(185 - withPriority.leftPad - withPriority.rightPad);

      const fallback = computeKanbanCardInnerWidth(Number.NaN, true, Number.NaN);
      expect(Number.isFinite(fallback.innerWidth)).toBe(true);
      expect(fallback.innerWidth).toBeGreaterThan(100);
    });

    it('keeps short ticket+assignee on one row with full metadata height and stacks colliding pairs cleanly', () => {
      // Short ticket + short assignee fit comfortably on one row.
      const singleRow = computeKanbanCardLayout({
        cardWidth: 185,
        hasPriority: true,
        titleWidth: 150,
        titleHeight: 40,
        hasTicket: true,
        ticketWidth: 68,
        ticketHeight: 20,
        hasAssigned: true,
        assignedWidth: 32,
        assignedHeight: 20,
      });
      expect(singleRow.stackMetadata).toBe(false);
      expect(singleRow.ticketY).toBe(singleRow.assignedY);
      expect(singleRow.assignedX).toBeGreaterThanOrEqual(singleRow.ticketX + 68 + 8);
      // Full height: 40 (title) + 8 (gap) + 20 (meta) + 20 (top+bottom pad) = 88.
      expect(singleRow.totalHeight).toBe(88);
      expect(singleRow.ticketY + 20).toBeLessThanOrEqual(singleRow.totalHeight / 2 - 9.9);

      // Long ticket + long CJK assignee exceed innerWidth -> cleanly stacked onto 2 rows.
      const stacked = computeKanbanCardLayout({
        cardWidth: 185,
        hasPriority: true,
        titleWidth: 155,
        titleHeight: 42,
        hasTicket: true,
        ticketWidth: 108,
        ticketHeight: 20,
        hasAssigned: true,
        assignedWidth: 98,
        assignedHeight: 20,
      });
      expect(stacked.stackMetadata).toBe(true);
      expect(stacked.assignedY).toBe(stacked.ticketY + 20 + 4);
      // Full height: 42 + 8 + 20 + 4 + 20 + 20 = 114.
      expect(stacked.totalHeight).toBe(114);
      expect(stacked.assignedY + 20).toBeLessThanOrEqual(stacked.totalHeight / 2 - 9.9);
      expect(stacked.assignedX).toBeGreaterThanOrEqual(-stacked.totalWidth / 2 + stacked.leftPad);

      // Card without metadata adds zero metadata gap.
      const titleOnly = computeKanbanCardLayout({
        cardWidth: 185,
        hasPriority: false,
        titleWidth: 120,
        titleHeight: 24,
        hasTicket: false,
        ticketWidth: 0,
        ticketHeight: 0,
        hasAssigned: false,
        assignedWidth: 0,
        assignedHeight: 0,
      });
      expect(titleOnly.totalHeight).toBe(44);
    });

    it('computes collision-free column spacing, header clearance and empty-column height in linear time', () => {
      const metrics = computeKanbanColumnMetrics({
        sectionWidth: 200,
        padding: 10,
        titleTopMargin: 8,
        maxLabelHeight: 48,
      });
      expect(metrics.columnGap).toBeGreaterThanOrEqual(12);
      expect(metrics.cardsStartY).toBeGreaterThanOrEqual(metrics.rectTopY + 8 + 48 + 10);

      const x0 = computeKanbanColumnCenterX(0, metrics.sectionWidth, metrics.columnGap);
      const x1 = computeKanbanColumnCenterX(1, metrics.sectionWidth, metrics.columnGap);
      expect(x1 - x0 - metrics.sectionWidth).toBe(metrics.columnGap);

      const emptyHeight = computeKanbanColumnHeight(
        metrics.rectTopY,
        null,
        10,
        metrics.minEmptyHeight
      );
      expect(emptyHeight).toBe(metrics.minEmptyHeight);

      const tallHeight = computeKanbanColumnHeight(
        metrics.rectTopY,
        metrics.cardsStartY + 320,
        10,
        metrics.minEmptyHeight
      );
      expect(tallHeight).toBeGreaterThan(380);

      // Linear 200-card layout benchmark stays well under 25ms.
      const startMs = performance.now();
      for (let i = 0; i < 200; i++) {
        computeKanbanCardLayout({
          cardWidth: 185,
          hasPriority: i % 2 === 0,
          titleWidth: 150,
          titleHeight: 40,
          hasTicket: true,
          ticketWidth: 100,
          ticketHeight: 20,
          hasAssigned: true,
          assignedWidth: 92,
          assignedHeight: 20,
        });
      }
      expect(performance.now() - startMs).toBeLessThan(25);
    });
  });

  describe('kanbanRenderer end-to-end rendering', () => {
    it('stacks colliding ticket/assignee metadata, separates columns & headers, restores htmlLabels and emits zero NaN', async () => {
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        htmlLabels: true,
        kanban: {
          padding: 16,
          ticketBaseUrl: 'https://tracker.example.com/browse/#TICKET#',
        },
      });

      const code = `kanban
  col1[待办需求池与技术债评审队列]
    t1[核心支付链路全量压测与限流阈值调优]@{ ticket: "PAY-2026-1042", assigned: "张伟（架构师）", priority: "Very High" }
    t2[多活容灾演练自动化脚本]@{ ticket: "SRE-88", assigned: "李明", priority: "High" }
  col2[研发进行中（本周迭代核心目标）]
    t3[分布式事务一致性对账引擎改造]@{ ticket: "FIN-2026-3309", assigned: "王芳（核心交易）", priority: "Medium" }
  col3[阻塞待确认空列]`;

      const { svg } = await mermaidAPI.render('kanban-r6p-cjk', code);
      expect(svg).not.toMatch(/\bNaN\b|\bInfinity\b/);

      // Global config htmlLabels must be restored cleanly after rendering.
      expect(getConfig().htmlLabels).toBe(true);

      const wrapper = document.createElement('div');
      wrapper.innerHTML = svg;
      document.body.appendChild(wrapper);

      // Verify 3 sections rendered with >= 12px horizontal separation and finite positive heights.
      const sectionRects = [...wrapper.querySelectorAll('.sections > .cluster > rect')];
      expect(sectionRects).toHaveLength(3);
      for (let i = 0; i < sectionRects.length; i++) {
        expect(Number(sectionRects[i].getAttribute('height'))).toBeGreaterThanOrEqual(50);
        if (i > 0) {
          const prevRight =
            Number(sectionRects[i - 1].getAttribute('x')) +
            Number(sectionRects[i - 1].getAttribute('width'));
          const currLeft = Number(sectionRects[i].getAttribute('x'));
          expect(currLeft - prevRight).toBeGreaterThanOrEqual(12);
        }
      }

      // Verify colliding card t1 stacks assigned label strictly below ticket label, and both below title.
      const card1 = wrapper.querySelector('[id$="-t1"]');
      expect(card1).not.toBeNull();
      const card1Rect = card1!.querySelector('rect.label-container');
      expect(Number(card1Rect?.getAttribute('height'))).toBeGreaterThanOrEqual(80);
      const card1Labels = [...card1!.querySelectorAll('g.label')];
      expect(card1Labels).toHaveLength(3);
      const parseTranslateY = (el: Element | undefined): number => {
        const match = /translate\([^,]+,\s*([^)]+)\)/.exec(el?.getAttribute('transform') ?? '');
        return match ? Number(match[1]) : Number.NaN;
      };
      const titleLabel = card1Labels.find((el) => (el.textContent ?? '').includes('核心支付'));
      const ticketLabel = card1Labels.find((el) =>
        (el.textContent ?? '').includes('PAY-2026-1042')
      );
      const assignedLabel = card1Labels.find((el) => (el.textContent ?? '').includes('张伟'));
      const titleY = parseTranslateY(titleLabel);
      const ticketY = parseTranslateY(ticketLabel);
      const assignedY = parseTranslateY(assignedLabel);
      expect(ticketY).toBeGreaterThan(titleY);
      expect(assignedY).toBeGreaterThan(ticketY);
    });

    it('renders handDrawn kanban boards safely without errors or NaN', async () => {
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        look: 'handDrawn',
        handDrawnSeed: 11,
      });

      const code = `kanban
  todo[待办]
    k1[手绘看板卡片回归验证]@{ ticket: "KBN-101", assigned: "张敏", priority: "Low" }
  done[已完成]`;

      const { svg } = await mermaidAPI.render('kanban-r6p-hand-drawn', code);
      expect(svg).not.toMatch(/\bNaN\b|\bInfinity\b/);
      expect(svg).toContain('手绘看板卡片回归验证');
    });
  });
});
