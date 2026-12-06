import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reset, setConfig } from '../config.js';
import { diagram as ganttDiagram } from '../diagrams/gantt/ganttDiagram.js';
import {
  computeGanttVertBottomLayout,
  computeTaskVisualInterval,
  packCompactGanttSection,
  staggerGanttVertLabels,
} from '../diagrams/gantt/ganttLayout.js';
import type { Diagram } from '../Diagram.js';

function estimateLineWidth(text: string, fontSize = 11): number {
  const scale = fontSize / 11;
  let width = 0;
  for (const ch of text) {
    if (/[\u3000-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch)) {
      width += 11 * scale;
    } else if (/[ ,.1:;Ifijlrt]/.test(ch)) {
      width += 3.5 * scale;
    } else {
      width += 5.5 * scale;
    }
  }
  return width;
}

function installSvgBBoxMock(options?: {
  throwError?: boolean;
  browserBaseline?: boolean;
  onTaskTextBBox?: (id: string) => void;
}) {
  const proto = SVGElement.prototype as unknown as Record<string, unknown>;
  const prevBBox = Object.getOwnPropertyDescriptor(proto, 'getBBox');

  Object.defineProperty(proto, 'getBBox', {
    configurable: true,
    writable: true,
    value: function (this: SVGElement) {
      if (options?.throwError) {
        throw new Error('NS_ERROR_FAILURE');
      }
      if (this.tagName.toLowerCase() === 'text') {
        const id = this.getAttribute('id') ?? '';
        if (id.endsWith('-text')) {
          options?.onTaskTextBBox?.(id);
        }
        const cls = (this.getAttribute('class') ?? '').split(/\s+/);
        const fontSize = cls.includes('vertText')
          ? 15
          : cls.includes('titleText')
            ? 18
            : Number(this.getAttribute('font-size') ?? 11) || 11;
        const tspans = [...this.querySelectorAll('tspan')];
        const width =
          tspans.length > 0
            ? Math.max(...tspans.map((t) => estimateLineWidth(t.textContent ?? '', fontSize)))
            : estimateLineWidth(this.textContent ?? '', fontSize);
        const height =
          tspans.length > 0 ? Math.max(12, tspans.length * fontSize) : Math.ceil(fontSize * 1.4);
        const y = options?.browserBaseline ? -Math.ceil(height * 0.76) : 0;
        return { x: 0, y, width, height };
      }
      return { x: 0, y: 0, width: 0, height: 0 };
    },
  });

  return () => {
    if (prevBBox) {
      Object.defineProperty(proto, 'getBBox', prevBBox);
    } else {
      delete proto.getBBox;
    }
  };
}

async function renderGantt(id: string, source: string): Promise<SVGSVGElement> {
  const wrapper = document.createElement('div');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('id', id);
  wrapper.appendChild(svg);
  document.body.appendChild(wrapper);

  const parser = ganttDiagram.parser as unknown as {
    yy: unknown;
    parse: (src: string) => unknown;
  };
  parser.yy = ganttDiagram.db;
  ganttDiagram.db.clear?.();
  await parser.parse(source);
  await ganttDiagram.renderer.draw(source, id, '1.0', {
    db: ganttDiagram.db,
  } as unknown as Diagram);
  return svg;
}

describe('PR #R6Z — Gantt pure layout helpers (ganttLayout.ts)', () => {
  it('keeps touching back-to-back inside-label tasks compacted on a single row', () => {
    const v0 = computeTaskVisualInterval({
      barStartX: 0,
      barEndX: 200,
      sidePadding: 75,
      textWidth: 60,
      isMilestone: false,
      rightOverflowThreshold: 112.5,
      totalWidth: 900,
      hasPositivePlotWidth: true,
    });
    const v1 = computeTaskVisualInterval({
      barStartX: 200,
      barEndX: 400,
      sidePadding: 75,
      textWidth: 60,
      isMilestone: false,
      rightOverflowThreshold: 112.5,
      totalWidth: 900,
      hasPositivePlotWidth: true,
    });
    const packed = packCompactGanttSection(
      [
        { index: 0, startTime: 1000, endTime: 2000, originalOrder: 0, visual: v0 },
        { index: 1, startTime: 2000, endTime: 3000, originalOrder: 1, visual: v1 },
      ],
      0
    );
    expect(v0.mode).toBe('inside');
    expect(v1.mode).toBe('inside');
    expect(packed.rowCount).toBe(1);
    expect(packed.orders.get(0)).toBe(0);
    expect(packed.orders.get(1)).toBe(0);
  });

  it('pushes subsequent task onto a new row when an outsideRight label overlaps it', () => {
    const v0 = computeTaskVisualInterval({
      barStartX: 0,
      barEndX: 60,
      sidePadding: 100,
      textWidth: 240,
      isMilestone: false,
      rightOverflowThreshold: 137.5,
      totalWidth: 900,
      hasPositivePlotWidth: true,
    });
    const v1 = computeTaskVisualInterval({
      barStartX: 120,
      barEndX: 200,
      sidePadding: 100,
      textWidth: 50,
      isMilestone: false,
      rightOverflowThreshold: 137.5,
      totalWidth: 900,
      hasPositivePlotWidth: true,
    });
    const packed = packCompactGanttSection(
      [
        { index: 0, startTime: 100, endTime: 200, originalOrder: 0, visual: v0 },
        { index: 1, startTime: 300, endTime: 400, originalOrder: 1, visual: v1 },
      ],
      3
    );
    expect(v0.mode).toBe('outsideRight');
    expect(packed.rowCount).toBe(2);
    expect(packed.orders.get(0)).toBe(3);
    expect(packed.orders.get(1)).toBe(4);
  });

  it('handles backward-extending outsideLeft labels accurately via prefixMaxRight', () => {
    // Task 0: short early bar with outsideRight label ending at SVG x = 100 + 60 + 5 + 180 = 345
    const v0 = computeTaskVisualInterval({
      barStartX: 0,
      barEndX: 60,
      sidePadding: 100,
      textWidth: 180,
      isMilestone: false,
      rightOverflowThreshold: 137.5,
      totalWidth: 800,
      hasPositivePlotWidth: true,
    });
    // Task 1: right-edge bar flipping outsideLeft starting at SVG x = 100 + 540 - 5 - 320 = 315 (< 345 + 10)
    const colliding = computeTaskVisualInterval({
      barStartX: 540,
      barEndX: 600,
      sidePadding: 100,
      textWidth: 320,
      isMilestone: false,
      rightOverflowThreshold: 137.5,
      totalWidth: 800,
      hasPositivePlotWidth: true,
    });
    expect(colliding.mode).toBe('outsideLeft');
    const split = packCompactGanttSection(
      [
        { index: 0, startTime: 1, endTime: 2, originalOrder: 0, visual: v0 },
        { index: 1, startTime: 10, endTime: 11, originalOrder: 1, visual: colliding },
      ],
      0
    );
    expect(split.rowCount).toBe(2);

    // Shorter outsideLeft label starting at SVG x = 100 + 540 - 5 - 160 = 475 (> 345 + 10) shares row 0
    const cleared = computeTaskVisualInterval({
      barStartX: 540,
      barEndX: 600,
      sidePadding: 100,
      textWidth: 160,
      isMilestone: false,
      rightOverflowThreshold: 137.5,
      totalWidth: 800,
      hasPositivePlotWidth: true,
    });
    expect(cleared.mode).toBe('outsideLeft');
    const shared = packCompactGanttSection(
      [
        { index: 0, startTime: 1, endTime: 2, originalOrder: 0, visual: v0 },
        { index: 1, startTime: 10, endTime: 11, originalOrder: 1, visual: cleared },
      ],
      0
    );
    expect(shared.rowCount).toBe(1);
  });

  it('separates adjacent milestones, supports timestamp-only fallback, guards NaN, and scales to 500 tasks', () => {
    const m0 = computeTaskVisualInterval({
      barStartX: 190,
      barEndX: 210,
      sidePadding: 80,
      textWidth: 0,
      isMilestone: true,
      visualBarHalfWidth: 14,
      rightOverflowThreshold: 117.5,
      totalWidth: 900,
      hasPositivePlotWidth: true,
    });
    const m1 = computeTaskVisualInterval({
      barStartX: 196,
      barEndX: 216,
      sidePadding: 80,
      textWidth: 0,
      isMilestone: true,
      visualBarHalfWidth: 14,
      rightOverflowThreshold: 117.5,
      totalWidth: 900,
      hasPositivePlotWidth: true,
    });
    expect(
      packCompactGanttSection(
        [
          { index: 0, startTime: 10, endTime: 10, originalOrder: 0, visual: m0 },
          { index: 1, startTime: 11, endTime: 11, originalOrder: 1, visual: m1 },
        ],
        0
      ).rowCount
    ).toBe(2);

    // Pure timestamp fallback (visual omitted)
    const fallback = packCompactGanttSection(
      [
        { index: 0, startTime: 10, endTime: 20, originalOrder: 0 },
        { index: 1, startTime: 20, endTime: 30, originalOrder: 1 },
        { index: 2, startTime: 15, endTime: 25, originalOrder: 2 },
      ],
      0
    );
    expect(fallback.rowCount).toBe(2);

    // Inverted timestamp range in pure timestamp fallback normalizes [min, max]
    const inverted = packCompactGanttSection(
      [
        { index: 0, startTime: 5, endTime: 8, originalOrder: 0 },
        { index: 1, startTime: 10, endTime: 6, originalOrder: 1 },
      ],
      0
    );
    expect(inverted.rowCount).toBe(2);

    // Non-finite timestamps still receive deterministic distinct orders
    const withNaN = packCompactGanttSection(
      [
        { index: 0, startTime: Number.NaN, endTime: 100, originalOrder: 0 },
        { index: 1, startTime: 10, endTime: 20, originalOrder: 1 },
        { index: 2, startTime: 30, endTime: Number.POSITIVE_INFINITY, originalOrder: 2 },
      ],
      0
    );
    expect(withNaN.orders.size).toBe(3);
    expect(withNaN.rowCount).toBe(3);

    // 500 sequential compact tasks scale smoothly under 100ms
    const many = Array.from({ length: 500 }, (_, i) => ({
      index: i,
      startTime: i * 1000,
      endTime: (i + 1) * 1000,
      originalOrder: i,
      visual: computeTaskVisualInterval({
        barStartX: i * 50,
        barEndX: (i + 1) * 50,
        sidePadding: 75,
        textWidth: 20,
        isMilestone: false,
        rightOverflowThreshold: 112.5,
        totalWidth: 30000,
        hasPositivePlotWidth: true,
      }),
    }));
    const t0 = performance.now();
    const res500 = packCompactGanttSection(many, 0);
    expect(res500.rowCount).toBe(1);
    expect(performance.now() - t0).toBeLessThan(100);
  });

  it('staggers overlapping vert labels onto minimum lanes and computes safe bottom height', () => {
    const empty = staggerGanttVertLabels([]);
    expect(empty.maxLane).toBe(0);

    const single = staggerGanttVertLabels([{ index: 0, x: 300, width: 120 }]);
    expect(single.maxLane).toBe(0);
    expect(single.lanes.get(0)).toBe(0);

    // 3 overlapping centered labels + 1 far-right reusing lane 0 + 1 empty + 1 NaN
    const staggered = staggerGanttVertLabels(
      [
        { index: 0, x: 300, width: 180 }, // [210, 390] -> lane 0
        { index: 1, x: 340, width: 180 }, // [250, 430] -> lane 1
        { index: 2, x: 380, width: 180 }, // [290, 470] -> lane 2
        { index: 3, x: 520, width: 180 }, // [430, 610] -> >= 390 + 10 -> reuses lane 0!
        { index: 4, x: 310, width: 0 }, // empty -> lane 0 without blocking
        { index: 5, x: Number.NaN, width: 100 }, // non-finite -> lane 0
      ],
      10
    );
    expect(staggered.maxLane).toBe(2);
    expect(staggered.lanes.get(0)).toBe(0);
    expect(staggered.lanes.get(1)).toBe(1);
    expect(staggered.lanes.get(2)).toBe(2);
    expect(staggered.lanes.get(3)).toBe(0);
    expect(staggered.lanes.get(4)).toBe(0);
    expect(staggered.lanes.get(5)).toBe(0);

    // Default config with 3 lanes expands finalHeight cleanly
    const layout = computeGanttVertBottomLayout({
      baseHeight: 196, // 2*50 + 4*24
      gridLineStartPadding: 35,
      totalRowCount: 4,
      rowGap: 24,
      barHeight: 20,
      maxLane: 2,
      maxVertTextHeight: 21,
      maxVertDescent: 5,
      hasVisibleLabels: true,
    });
    expect(layout.vertRectHeight).toBe(136);
    expect(layout.vertLineStep).toBe(25);
    expect(layout.baseVertY).toBeGreaterThanOrEqual(35 + 4 * 24 + 60);
    expect(layout.finalHeight).toBeGreaterThanOrEqual(layout.baseVertY + 2 * 25 + 5 + 8);

    // Large barHeight (40) pushes baseVertY below vert rect bottom so line never cuts text
    const largeBar = computeGanttVertBottomLayout({
      baseHeight: 188,
      gridLineStartPadding: 35,
      totalRowCount: 2,
      rowGap: 44,
      barHeight: 40,
      maxLane: 0,
      maxVertTextHeight: 21,
      maxVertDescent: 5,
      hasVisibleLabels: true,
    });
    expect(largeBar.baseVertY).toBeGreaterThan(35 + largeBar.vertRectHeight + 12);
    expect(largeBar.finalHeight).toBeGreaterThanOrEqual(largeBar.baseVertY + 5 + 8);

    // Oversized custom .vertText font with small descent preserves true ascent (P2-1)
    const oversizedVert = computeGanttVertBottomLayout({
      baseHeight: 188,
      gridLineStartPadding: 35,
      totalRowCount: 1,
      rowGap: 44,
      barHeight: 40,
      maxLane: 0,
      maxVertTextHeight: 36,
      maxVertDescent: 2,
      hasVisibleLabels: true,
    });
    expect(oversizedVert.baseVertY - 34).toBeGreaterThanOrEqual(
      35 + oversizedVert.vertRectHeight + 4
    );

    // Tall topPadding (80) clears bottom axis ticks at h - 50
    const tallTop = computeGanttVertBottomLayout({
      baseHeight: 208, // 2*80 + 2*24
      gridLineStartPadding: 35,
      totalRowCount: 2,
      rowGap: 24,
      barHeight: 20,
      maxLane: 0,
      maxVertTextHeight: 21,
      maxVertDescent: 5,
      hasVisibleLabels: true,
    });
    expect(tallTop.baseVertY).toBeGreaterThan(208 - 50 + 18);
  });
});

describe('PR #R6Z — Gantt renderer E2E compact packing, vert bounds & staggering', () => {
  beforeEach(() => {
    reset();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    reset();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('prevents long CJK compact label/bar overlaps, preserves single getBBox per task text & single-reflow batching, and leaks no probe groups', async () => {
    const bboxCounts = new Map<string, number>();
    const ops: ('read-bbox' | 'write-x')[] = [];
    const setAttrDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'setAttribute');
    const setAttrSpy = vi.spyOn(Element.prototype, 'setAttribute').mockImplementation(function (
      this: Element,
      name: string,
      value: string
    ) {
      if (
        this.tagName.toLowerCase() === 'text' &&
        name === 'x' &&
        (this.getAttribute('id') ?? '').endsWith('-text')
      ) {
        ops.push('write-x');
      }
      if (typeof setAttrDesc?.value === 'function') {
        Reflect.apply(setAttrDesc.value as (k: string, v: string) => void, this, [name, value]);
      }
    });

    const restore = installSvgBBoxMock({
      browserBaseline: true,
      onTaskTextBBox: (id) => {
        bboxCounts.set(id, (bboxCounts.get(id) ?? 0) + 1);
        ops.push('read-bbox');
      },
    });
    try {
      setConfig({ gantt: { displayMode: 'compact', useWidth: 900 } });
      const svg = await renderGantt(
        'gantt-r6z-compact',
        `gantt
  title 云原生电商核心系统 2026 Q3 研发排期
  dateFormat YYYY-MM-DD
  axisFormat %m/%d
  todayMarker off
  section 需求架构与核心底座研发
  跨区域多活数据一致性架构评审与容灾演练方案定稿 :done, a1, 2026-07-01, 4d
  订单履约分布式事务编排引擎核心代码实现 :active, a2, 2026-07-06, 5d
  支付网关多渠道验签与限流熔断组件开发 :crit, a3, 2026-07-12, 4d
  核心链路全量压测与慢查询治理 :a4, 2026-07-17, 5d
  section 灰度发布与关键节点里程碑
  生产环境首轮金丝雀灰度切流启动 :milestone, m1, 2026-07-10, 0d
  核心交易双活切换演练里程碑验收 :milestone, m2, 2026-07-16, 0d
  全量上线发布窗口冻结 :vert, v1, 2026-07-12, 0d
  双十一大促压测封网红线 :vert, v2, 2026-07-14, 0d
  生产全量切流与监控告警巡检收口 :crit, b1, 2026-07-19, 4d`
      );

      // No leaked hidden measurement groups
      expect(svg.querySelector('.task-label-measure')).toBeNull();
      expect(svg.querySelector('.section-title-measure')).toBeNull();

      // Every rendered task text[id$="-text"] is measured exactly once
      for (const taskId of ['a1', 'a2', 'a3', 'a4', 'm1', 'm2', 'v1', 'v2', 'b1']) {
        expect(bboxCounts.get(`gantt-r6z-compact-${taskId}-text`)).toBe(1);
      }

      // Phase 2 pure reads finish before first Phase 3 x write
      const lastRead = ops.lastIndexOf('read-bbox');
      const firstWrite = ops.indexOf('write-x');
      expect(lastRead).toBeGreaterThanOrEqual(8);
      expect(firstWrite).toBeGreaterThan(lastRead);

      // Same-row non-vert task labels must not overlap each other or other bars
      const nonVertTexts = [...svg.querySelectorAll('text[id$="-text"]:not(.vertText)')].map(
        (el) => {
          const id = el.getAttribute('id') ?? '';
          const cls = el.getAttribute('class') ?? '';
          const x = Number(el.getAttribute('x'));
          const y = Number(el.getAttribute('y'));
          const w = estimateLineWidth(el.textContent ?? '', 11);
          const left = cls.includes('taskTextOutsideLeft')
            ? x - w
            : cls.includes('taskTextOutsideRight')
              ? x
              : x - w / 2;
          const right = left + w;
          return {
            taskId: id.replace(/-text$/, ''),
            y,
            left,
            right,
            isOutside: cls.includes('taskTextOutside'),
          };
        }
      );

      const bars = [...svg.querySelectorAll('rect.task:not(.vert)')].map((el) => ({
        id: el.getAttribute('id') ?? '',
        left: Number(el.getAttribute('x')),
        right: Number(el.getAttribute('x')) + Number(el.getAttribute('width')),
        y: Number(el.getAttribute('y')),
      }));

      for (let i = 0; i < nonVertTexts.length; i++) {
        for (let j = i + 1; j < nonVertTexts.length; j++) {
          const a = nonVertTexts[i];
          const b = nonVertTexts[j];
          if (Math.abs(a.y - b.y) < 10) {
            const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            expect(overlapX).toBeLessThanOrEqual(0);
          }
        }
        if (nonVertTexts[i].isOutside) {
          for (const bar of bars) {
            if (bar.id === nonVertTexts[i].taskId) {
              continue;
            }
            if (Math.abs(nonVertTexts[i].y - (bar.y + 10)) < 10) {
              const overlapX =
                Math.min(nonVertTexts[i].right, bar.right) -
                Math.max(nonVertTexts[i].left, bar.left);
              expect(overlapX).toBeLessThanOrEqual(0);
            }
          }
        }
      }

      // Vert markers v1 and v2 are staggered onto distinct rows inside viewBox
      const [, , , vbHeight] = (svg.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
      const v1Text = svg.querySelector('text#gantt-r6z-compact-v1-text')!;
      const v2Text = svg.querySelector('text#gantt-r6z-compact-v2-text')!;
      expect(
        Math.abs(Number(v2Text.getAttribute('y')) - Number(v1Text.getAttribute('y')))
      ).toBeGreaterThanOrEqual(20);
      expect(
        Math.max(Number(v1Text.getAttribute('y')), Number(v2Text.getAttribute('y'))) + 5
      ).toBeLessThanOrEqual(vbHeight);
    } finally {
      setAttrSpy.mockRestore();
      restore();
    }
  });

  it('sizes compact vert line height and Y using compacted totalRowCount instead of non-compacted task count', async () => {
    const restore = installSvgBBoxMock({ browserBaseline: true });
    try {
      setConfig({ gantt: { displayMode: 'compact', useWidth: 1000 } });
      const svg = await renderGantt(
        'gantt-r6z-compact-short',
        `gantt
  dateFormat YYYY-MM-DD
  todayMarker off
  section Core
  T1 :t1, 2026-01-01, 4d
  T2 :t2, 2026-01-05, 4d
  T3 :t3, 2026-01-09, 4d
  T4 :t4, 2026-01-13, 4d
  T5 :t5, 2026-01-17, 4d
  T6 :t6, 2026-01-21, 4d
  Freeze :vert, v1, 2026-01-10, 0d`
      );

      // All 6 short inside-label tasks compact into 1 single row!
      expect(svg.querySelectorAll('rect.section')).toHaveLength(1);

      const vertRect = svg.querySelector('rect#gantt-r6z-compact-short-v1')!;
      const vertY = Number(vertRect.getAttribute('y'));
      const vertH = Number(vertRect.getAttribute('height'));
      // 1 row * 24 + 2 * 20 = 64 (previously 6 * 24 + 40 = 184, overflowing viewBox!)
      expect(vertH).toBe(64);

      const [, , , vbHeight] = (svg.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
      expect(vertY + vertH).toBeLessThan(vbHeight);

      const vertText = svg.querySelector('text#gantt-r6z-compact-short-v1-text')!;
      const textY = Number(vertText.getAttribute('y'));
      expect(textY).toBeGreaterThan(vertY + vertH);
      expect(textY + 5).toBeLessThanOrEqual(vbHeight);
    } finally {
      restore();
    }
  });

  it('staggers 3 adjacent normal-mode CJK vert marker labels onto 3 distinct lanes inside expanded viewBox', async () => {
    const restore = installSvgBBoxMock({ browserBaseline: true });
    try {
      setConfig({ gantt: { useWidth: 900 } });
      const svg = await renderGantt(
        'gantt-r6z-3verts',
        `gantt
  dateFormat YYYY-MM-DD
  todayMarker off
  section 核心底座研发
  任务甲 :a1, 2026-07-01, 4d
  任务乙 :a2, 2026-07-18, 4d
  全量上线发布窗口冻结红线 :vert, v1, 2026-07-10, 0d
  双十一大促压测封网里程碑 :vert, v2, 2026-07-12, 0d
  财务审计关账窗口截止线 :vert, v3, 2026-07-14, 0d`
      );

      const ys = ['v1', 'v2', 'v3']
        .map((id) =>
          Number(svg.querySelector(`text#gantt-r6z-3verts-${id}-text`)!.getAttribute('y'))
        )
        .sort((a, b) => a - b);

      expect(new Set(ys).size).toBe(3);
      expect(ys[1] - ys[0]).toBeGreaterThanOrEqual(20);
      expect(ys[2] - ys[1]).toBeGreaterThanOrEqual(20);

      const [, , , vbHeight] = (svg.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
      // Base height without vert expansion would be 2*50 + 2*24 = 148
      expect(vbHeight).toBeGreaterThan(148);
      expect(ys[2] + 5).toBeLessThanOrEqual(vbHeight);
    } finally {
      restore();
    }
  });

  it('handles prototype-key sections, non-finite config numbers, zero width, and throwing getBBox cleanly', async () => {
    const restore = installSvgBBoxMock();
    try {
      setConfig({ gantt: { displayMode: 'compact', useWidth: 800 } });
      const protoSvg = await renderGantt(
        'gantt-r6z-proto',
        `gantt
  dateFormat YYYY-MM-DD
  todayMarker off
  section constructor
  超长中文任务说明用于触发外置标签展开 :c1, 2026-01-01, 2d
  第二个紧邻超长中文任务说明验证压行 :c2, 2026-01-04, 2d
  section toString
  T1 :s1, 2026-01-01, 2d
  section __proto__
  T2 :p1, 2026-01-01, 2d`
      );
      expect(protoSvg.querySelectorAll('text.sectionTitle')).toHaveLength(3);
      expect(protoSvg.querySelector('.task-label-measure')).toBeNull();
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();

      // Non-finite config values produce zero NaN in viewBox / vert elements
      setConfig({
        gantt: {
          displayMode: 'compact',
          useWidth: 800,
          barHeight: Number.NaN,
          barGap: Number.NaN,
          topPadding: Number.NaN,
          gridLineStartPadding: Number.NaN,
        },
      });
      const nanSvg = await renderGantt(
        'gantt-r6z-nan',
        `gantt
  dateFormat YYYY-MM-DD
  todayMarker off
  section S
  A :a1, 2026-01-01, 3d
  B :a2, 2026-01-05, 3d
  V :vert, v1, 2026-01-04, 0d`
      );
      expect(nanSvg.getAttribute('viewBox') ?? '').not.toContain('NaN');
      expect(nanSvg.querySelector('rect#gantt-r6z-nan-v1')!.getAttribute('height')).not.toBe('NaN');
      expect(nanSvg.querySelector('text#gantt-r6z-nan-v1-text')!.getAttribute('y')).not.toBe('NaN');

      // Zero-width container skips visual probe & falls back cleanly
      setConfig({ gantt: { displayMode: 'compact', useWidth: 0 } });
      const zeroSvg = await renderGantt(
        'gantt-r6z-zero',
        `gantt
  dateFormat YYYY-MM-DD
  todayMarker off
  section S
  A :a1, 2026-01-01, 3d
  B :a2, 2026-01-05, 3d`
      );
      expect(zeroSvg.querySelectorAll('rect.section')).toHaveLength(1);
      expect(zeroSvg.querySelector('.task-label-measure')).toBeNull();
    } finally {
      restore();
    }

    // Throwing getBBox still cleans up hidden probe group in try/finally
    const restoreThrow = installSvgBBoxMock({ throwError: true });
    try {
      setConfig({ gantt: { displayMode: 'compact', useWidth: 800 } });
      const throwSvg = await renderGantt(
        'gantt-r6z-throw',
        `gantt
  dateFormat YYYY-MM-DD
  todayMarker off
  section S
  Alpha :a1, 2026-01-01, 3d
  Beta :a2, 2026-01-05, 3d`
      );
      expect(throwSvg.querySelector('.task-label-measure')).toBeNull();
      expect(throwSvg.querySelector('.section-title-measure')).toBeNull();
    } finally {
      restoreThrow();
    }
  });

  it('reserves bold slack for clickable vert markers and renders vert-only diagrams cleanly (P2-2 & P2-4)', async () => {
    const restore = installSvgBBoxMock({ browserBaseline: true });
    try {
      // 1. Left-edge clickable vert reserves bold slack past x = 4
      setConfig({ gantt: { useWidth: 600 } });
      const clickableSvg = await renderGantt(
        'gantt-r6z-click-vert',
        `gantt
  dateFormat YYYY-MM-DD
  todayMarker off
  section Release
  Core Build :t1, 2026-01-01, 10d
  LaunchWindowGateReleaseCheck :vert, v1, 2026-01-01, 0d
  click v1 href "https://mermaid.js.org"`
      );
      const v1Text = clickableSvg.querySelector('text#gantt-r6z-click-vert-v1-text')!;
      const unstyledW = estimateLineWidth(v1Text.textContent ?? '', 15);
      const boldSlack = Math.ceil(unstyledW * 0.08) + 2;
      expect(Number(v1Text.getAttribute('x')) - (unstyledW + boldSlack) / 2).toBeGreaterThanOrEqual(
        4
      );

      // 2. Vert-only diagram (totalRowCount === 0) renders staggered adjacent markers inside viewBox with zero NaN
      setConfig({ gantt: { displayMode: 'compact', useWidth: 700 } });
      const vertOnlySvg = await renderGantt(
        'gantt-r6z-vert-only',
        `gantt
  dateFormat YYYY-MM-DD
  todayMarker off
  section Milestones
  核心版本封板冻结红线 :vert, m1, 2026-05-01, 0d
  全量灰度发布截止窗口 :vert, m2, 2026-05-02, 0d
  终版归档复盘验收节点 :vert, m3, 2026-05-20, 0d`
      );
      const vbStr = vertOnlySvg.getAttribute('viewBox') ?? '';
      expect(vbStr).not.toContain('NaN');
      const [, , , vbHeight] = vbStr.split(/\s+/).map(Number);
      const m1Rect = vertOnlySvg.querySelector('rect#gantt-r6z-vert-only-m1')!;
      expect(Number(m1Rect.getAttribute('height'))).toBe(40); // 0 * 24 + 2 * 20
      const m1Y = Number(
        vertOnlySvg.querySelector('text#gantt-r6z-vert-only-m1-text')!.getAttribute('y')
      );
      const m2Y = Number(
        vertOnlySvg.querySelector('text#gantt-r6z-vert-only-m2-text')!.getAttribute('y')
      );
      const m3Y = Number(
        vertOnlySvg.querySelector('text#gantt-r6z-vert-only-m3-text')!.getAttribute('y')
      );
      expect(Math.abs(m2Y - m1Y)).toBeGreaterThanOrEqual(20);
      expect(m3Y).toBe(Math.min(m1Y, m2Y));
      expect(Math.max(m1Y, m2Y, m3Y) + 5).toBeLessThanOrEqual(vbHeight);
    } finally {
      restore();
    }
  });
});
