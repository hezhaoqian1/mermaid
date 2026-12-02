import { beforeEach, describe, expect, it, vi } from 'vitest';
import { select } from 'd3';
import { reset, setConfig } from '../config.js';
import svgDraw from '../diagrams/timeline/svgDraw.js';
import { draw as drawTimelineLR } from '../diagrams/timeline/timelineRenderer.js';
import { draw as drawTimelineTD } from '../diagrams/timeline/timelineRendererVertical.js';
import { diagram as timelineDiagram } from '../diagrams/timeline/timeline-definition.js';
import type { Diagram } from '../Diagram.js';

function estimateLineWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    width += /[\u3000-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch) ? 14 : 8;
  }
  return width;
}

function parseTranslate(transform: string | null): { x: number; y: number } {
  const match = /translate\(\s*([^\s),]+)[\s,]+([^\s)]+)\s*\)/.exec(transform ?? '');
  return {
    x: match ? Number(match[1]) : 0,
    y: match ? Number(match[2]) : 0,
  };
}

function installSvgMeasurementMocks(svgBBoxY = 6) {
  const proto = SVGElement.prototype as unknown as Record<string, unknown>;
  const prevBBox = Object.getOwnPropertyDescriptor(proto, 'getBBox');
  const prevTextLen = Object.getOwnPropertyDescriptor(proto, 'getComputedTextLength');

  Object.defineProperty(proto, 'getComputedTextLength', {
    configurable: true,
    writable: true,
    value: function (this: SVGElement) {
      return estimateLineWidth(this.textContent ?? '');
    },
  });

  Object.defineProperty(proto, 'getBBox', {
    configurable: true,
    writable: true,
    value: function (this: SVGElement) {
      const tag = this.tagName.toLowerCase();
      if (tag === 'text') {
        const tspans = [...this.querySelectorAll('tspan')];
        const lines =
          tspans.length > 0 ? tspans.map((t) => t.textContent ?? '') : [this.textContent ?? ''];
        const maxW = lines.reduce((acc, line) => Math.max(acc, estimateLineWidth(line)), 0);
        const height = lines.length * 18;
        return { x: -maxW / 2, y: svgBBoxY, width: maxW, height };
      }
      // Root SVG / container fallback bounding box derived from node transforms
      const wrappers = [...this.querySelectorAll('g[transform]')];
      let minX = Number.POSITIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      for (const w of wrappers) {
        const { x, y } = parseTranslate(w.getAttribute('transform'));
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x + 200);
        maxY = Math.max(maxY, y + 80);
      }
      if (!Number.isFinite(minX)) {
        return { x: 100, y: 50, width: 600, height: 300 };
      }
      return {
        x: minX,
        y: minY,
        width: Math.max(100, maxX - minX),
        height: Math.max(100, maxY - minY),
      };
    },
  });

  return () => {
    if (prevBBox) {
      Object.defineProperty(proto, 'getBBox', prevBBox);
    } else {
      delete proto.getBBox;
    }
    if (prevTextLen) {
      Object.defineProperty(proto, 'getComputedTextLength', prevTextLen);
    } else {
      delete proto.getComputedTextLength;
    }
  };
}

function parseTimelineDiagram(source: string): Diagram {
  timelineDiagram.parser.yy = timelineDiagram.db;
  timelineDiagram.db.clear();
  timelineDiagram.parser.parse(source);
  return { db: timelineDiagram.db } as unknown as Diagram;
}

describe('PR #R6A Timeline (LR & TD) CJK wrapping, period height, section spacing & arrowheads', () => {
  beforeEach(() => {
    reset();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('wraps CJK, URLs, explicit <br/> breaks, and closing punctuation within card width without empty leading tspan', () => {
    const restore = installSvgMeasurementMocks(6);
    try {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      document.body.appendChild(svg);
      const parent = select(svg);
      const conf = { fontSize: '16px', theme: 'default', look: 'classic' };

      // 1. Long CJK without spaces + closing punctuation
      const cjkG = parent.append('g');
      const cjkNode = {
        descr: '完成多活机房网络打通，上线统一配置中心迁移。',
        width: 150,
        padding: 20,
        maxHeight: 50,
        section: 0,
      };
      svgDraw.drawNode(cjkG, cjkNode, 1, conf, 'tl-cjk', true);
      const cjkTspans = [...cjkG.node()!.querySelectorAll('tspan')];
      expect(cjkTspans.length).toBeGreaterThanOrEqual(2);
      // Zero empty leading tspan
      expect((cjkTspans[0].textContent ?? '').trim().length).toBeGreaterThan(0);
      for (const ts of cjkTspans) {
        const line = ts.textContent ?? '';
        expect(estimateLineWidth(line)).toBeLessThanOrEqual(150);
        // Closing CJK punctuation must not be orphaned at line start
        expect(/^[、。！，：；？]/.test(line)).toBe(false);
        // No spurious spaces injected between CJK characters
        expect(line).not.toContain(' ');
      }
      expect(cjkTspans.map((t) => t.textContent ?? '').join('')).toBe(cjkNode.descr);

      // 2. Long unbreakable URL fits strictly within 150px
      const urlG = parent.append('g');
      const urlText = 'https://pay.example.com/v2/settlement/reconcile';
      svgDraw.drawNode(
        urlG,
        { descr: urlText, width: 150, padding: 20, maxHeight: 50, section: 0 },
        1,
        conf,
        'tl-url',
        true
      );
      const urlTspans = [...urlG.node()!.querySelectorAll('tspan')];
      expect(urlTspans.length).toBeGreaterThanOrEqual(2);
      expect((urlTspans[0].textContent ?? '').trim().length).toBeGreaterThan(0);
      for (const ts of urlTspans) {
        expect(estimateLineWidth(ts.textContent ?? '')).toBeLessThanOrEqual(150);
      }
      expect(urlTspans.map((t) => t.textContent ?? '').join('')).toBe(urlText);

      // 3. Explicit <br/>, <BR />, and trailing <br/> render cleanly with zero literal <br>
      const brG = parent.append('g');
      svgDraw.drawNode(
        brG,
        {
          descr: '核心订单服务<br/>支持水平扩容<BR />',
          width: 150,
          padding: 20,
          maxHeight: 50,
          section: 0,
        },
        1,
        conf,
        'tl-br',
        true
      );
      const brLines = [...brG.node()!.querySelectorAll('tspan')].map((t) => t.textContent ?? '');
      expect(brLines).toEqual(['核心订单服务', '支持水平扩容']);
      expect(brG.node()!.textContent).not.toContain('<br');

      // 4. Explicit blank lines (`<br/><br/>`) fold vertical dy onto next non-empty tspan (no empty tspan)
      const blankG = parent.append('g');
      svgDraw.drawNode(
        blankG,
        { descr: '第一段<br/><br/>第二段', width: 150, padding: 20, maxHeight: 50, section: 0 },
        1,
        conf,
        'tl-blank',
        true
      );
      const blankTspans = [...blankG.node()!.querySelectorAll('tspan')];
      expect(blankTspans.map((t) => t.textContent)).toEqual(['第一段', '第二段']);
      expect(blankTspans[0].getAttribute('dy')).toBe('1em');
      expect(blankTspans[1].getAttribute('dy')).toBe('2.2em');
      expect(blankTspans[1].getAttribute('y')).toBeNull();

      // 5. Opening/closing punctuation & ASCII hyphen/percent/quote rules prevent orphan tokens
      const punctG = parent.append('g');
      svgDraw.drawNode(
        punctG,
        {
          descr: '完成核心服务（灰度验证） Deploy multi-region 99.99% Say "hello" (v2)',
          width: 112,
          padding: 20,
          maxHeight: 50,
          section: 0,
        },
        1,
        conf,
        'tl-punct',
        true
      );
      const punctLines = [...punctG.node()!.querySelectorAll('tspan')].map(
        (t) => t.textContent ?? ''
      );
      expect(punctLines.length).toBeGreaterThanOrEqual(3);
      for (const line of punctLines) {
        // No dangling opening bracket/quote at line end
        expect(/[([“（]$/.test(line)).toBe(false);
        // No orphan closing bracket, percent, or hyphen at line start
        expect(/^[%),.\]}”）-]/.test(line)).toBe(false);
      }
      expect(punctLines.join(' ')).toContain('(v2)');
      expect(punctLines.join(' ')).toContain('"hello"');
      expect(punctLines.join(' ')).toContain('99.99%');
    } finally {
      restore();
    }
  });

  it('measures real task.task text in LR timeline, keeps tall period cards clear of axis/events, and preserves short-card offset', () => {
    const restore = installSvgMeasurementMocks(6);
    try {
      setConfig({ timeline: { leftMargin: 50 }, fontSize: 16 });

      // 1. Tall multi-line CJK period card (>100px tall)
      const svgTall = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svgTall.setAttribute('id', 'tl-lr-tall');
      document.body.appendChild(svgTall);
      const tallDiagram = parseTimelineDiagram(`timeline
    section 第一阶段：基础设施搭建
      2026 Q1 基础设施核心能力多活机房统一配置中心与全链路压测升级重构里程碑 : 完成多活机房网络打通与统一配置中心迁移
      2026 Q2 常规迭代 : 接入跨境支付网关`);

      drawTimelineLR('', 'tl-lr-tall', '1.0', tallDiagram);

      const taskWrappers = [...svgTall.querySelectorAll('g.taskWrapper')];
      const eventWrappers = [...svgTall.querySelectorAll('g.eventWrapper')];
      expect(taskWrappers).toHaveLength(2);
      expect(eventWrappers).toHaveLength(2);

      // Horizontal main timeline axis (stroke-width="4") must lie strictly between period bottom and first event top
      const axisLine = [...svgTall.querySelectorAll('g.lineWrapper line')].find(
        (l) => Number(l.getAttribute('stroke-width')) >= 4
      )!;
      expect(axisLine).toBeDefined();
      const axisY = Number(axisLine.getAttribute('y1'));
      const taskY = parseTranslate(taskWrappers[0].getAttribute('transform')).y;
      const firstEventY = parseTranslate(eventWrappers[0].getAttribute('transform')).y;

      // With tall multi-line period (>100px), axisY > taskY + 150 and firstEventY >= axisY + 50
      expect(axisY).toBeGreaterThan(taskY + 150);
      expect(firstEventY).toBeGreaterThanOrEqual(axisY + 50);

      // 2. Short period card preserves legacy +200px offset from taskY
      const svgShort = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svgShort.setAttribute('id', 'tl-lr-short');
      document.body.appendChild(svgShort);
      const shortDiagram = parseTimelineDiagram(`timeline
    section Phase 1
      2026 Q1 : Short event`);

      drawTimelineLR('', 'tl-lr-short', '1.0', shortDiagram);
      const shortTaskY = parseTranslate(
        svgShort.querySelector('g.taskWrapper')!.getAttribute('transform')
      ).y;
      const shortEventY = parseTranslate(
        svgShort.querySelector('g.eventWrapper')!.getAttribute('transform')
      ).y;
      expect(shortEventY - shortTaskY).toBe(200);

      // 3. No-section LR timeline with tall period card keeps axis & events cleanly separated
      const svgNoSec = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svgNoSec.setAttribute('id', 'tl-lr-nosec');
      document.body.appendChild(svgNoSec);
      const noSecDiagram = parseTimelineDiagram(`timeline
      2026 Q1 无分区长中文多行时期标题测试基础设施全链路压测升级重构 : 无分区事件描述`);
      drawTimelineLR('', 'tl-lr-nosec', '1.0', noSecDiagram);
      const noSecAxis = [...svgNoSec.querySelectorAll('g.lineWrapper line')].find(
        (l) => Number(l.getAttribute('stroke-width')) >= 4
      )!;
      const noSecEventY = parseTranslate(
        svgNoSec.querySelector('g.eventWrapper')!.getAttribute('transform')
      ).y;
      expect(noSecEventY).toBeGreaterThanOrEqual(Number(noSecAxis.getAttribute('y1')) + 50);
    } finally {
      restore();
    }
  });

  it('prevents cross-section card overlap, handles empty sections, and scopes arrowhead markers across multiple TD SVGs', () => {
    const restore = installSvgMeasurementMocks(6);
    try {
      setConfig({ timeline: { leftMargin: 50 }, fontSize: 16 });

      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('id', 'tl-td-cjk');
      document.body.appendChild(svg);

      const diagram = parseTimelineDiagram(`timeline TD
    section 第一阶段：交易核心链路升级
      2026 Q1 多活机房与统一配置中心落地 : 完成订单分布式主键服务迁移与全链路灰度验证 : 接入多通道跨境支付网关并上线自动对账核销能力
    section 空过渡阶段
    section 第二阶段：风控与海外仓协同
      2026 Q2 实时风控与海外仓智能分单 : 落地实时反欺诈评分引擎与干线物流状态追踪体系`);

      drawTimelineTD('', 'tl-td-cjk', '1.0', diagram);

      // Scoped arrowhead marker exists and is referenced by both axis and event lines
      expect(svg.querySelector('marker[id="tl-td-cjk-arrowhead"]')).not.toBeNull();
      const arrowLines = [...svg.querySelectorAll('g.lineWrapper line[marker-end]')];
      expect(arrowLines.length).toBeGreaterThanOrEqual(4);
      for (const line of arrowLines) {
        expect(line.getAttribute('marker-end')).toBe('url(#tl-td-cjk-arrowhead)');
      }

      // Section 2 (empty) and Section 3 wrappers must clear preceding cards with zero overlap
      const sectionWrappers = [...svg.children].filter(
        (el) =>
          el.tagName.toLowerCase() === 'g' &&
          !el.getAttribute('class') &&
          el.querySelector('g.timeline-node') !== null
      );
      expect(sectionWrappers).toHaveLength(3);
      const section2Y = parseTranslate(sectionWrappers[1].getAttribute('transform')).y;
      const section3Y = parseTranslate(sectionWrappers[2].getAttribute('transform')).y;

      const eventWrappers = [...svg.querySelectorAll('g.eventWrapper')];
      expect(eventWrappers).toHaveLength(3);
      const event1Y = parseTranslate(eventWrappers[1].getAttribute('transform')).y;
      const event1Path = eventWrappers[1].querySelector('path.node-bkg')!.getAttribute('d') ?? '';
      const event1HeightMatch = /^M0\s+([\d.]+)/.exec(event1Path);
      const event1Height = event1HeightMatch ? Number(event1HeightMatch[1]) + 5 : 50;
      expect(section2Y).toBeGreaterThanOrEqual(event1Y + event1Height + 20);
      expect(section3Y).toBeGreaterThan(section2Y + 30);

      // Second TD timeline on the same document uses its own distinct scoped arrowhead ID
      const svg2 = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg2.setAttribute('id', 'tl-td-second');
      document.body.appendChild(svg2);
      const diagram2 = parseTimelineDiagram(`timeline TD
      2026 Q3 : 无分区纵向事件`);
      drawTimelineTD('', 'tl-td-second', '1.0', diagram2);
      expect(svg2.querySelector('marker[id="tl-td-second-arrowhead"]')).not.toBeNull();
      expect(svg2.querySelector('g.lineWrapper line[marker-end]')!.getAttribute('marker-end')).toBe(
        'url(#tl-td-second-arrowhead)'
      );
    } finally {
      restore();
    }
  });

  it('converts CSS fontSize units accurately and guards non-finite inputs, tiny widths, and TD NaN fontSize', () => {
    const restore = installSvgMeasurementMocks(6);
    try {
      // Exact CSS unit conversions in parseTimelineFontSize
      expect(svgDraw.parseTimelineFontSize('1rem')).toBe(16);
      expect(svgDraw.parseTimelineFontSize('1.5em')).toBe(24);
      expect(svgDraw.parseTimelineFontSize('12pt')).toBe(16);
      expect(svgDraw.parseTimelineFontSize('100%')).toBe(16);
      expect(svgDraw.parseTimelineFontSize('20px')).toBe(20);
      expect(svgDraw.parseTimelineFontSize(Number.NaN)).toBe(16);
      expect(svgDraw.parseTimelineFontSize('invalid')).toBe(16);

      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      document.body.appendChild(svg);
      const parent = select(svg);

      // Tiny width + negative padding: terminates cleanly and emits non-inverted background path
      const tinyNode: {
        descr: string;
        width: number;
        padding: number;
        maxHeight: number;
        section: number;
        height?: number;
      } = {
        descr: '宽',
        width: 4, // smaller than a single CJK glyph (14px) — must still terminate cleanly
        padding: -5,
        maxHeight: Number.NaN,
        section: 0,
      };
      const tinyG = parent.append('g');
      svgDraw.drawNode(tinyG, tinyNode, 1, { fontSize: '1rem', theme: 'default' }, 'tl-edge');
      // 1 line (18) + 16 * 1.1 * 0.5 (8.8) + clamped pad (0) = 26.8
      expect(tinyNode.height).toBeCloseTo(26.8, 1);
      const tinyPath = tinyG.node()!.querySelector('path.node-bkg')!.getAttribute('d') ?? '';
      expect(tinyPath).not.toMatch(/h-\d/);
      expect(tinyPath).not.toContain('NaN');

      // drawNode with width: NaN must not emit NaN transforms or paths
      const nanWidthNode = {
        descr: '安全宽',
        width: Number.NaN,
        padding: 10,
        maxHeight: 0,
        section: 0,
      };
      svgDraw.drawNode(parent.append('g'), nanWidthNode, 1, { fontSize: '100%' }, 'tl-nan-w');
      expect(Number.isFinite(nanWidthNode.width)).toBe(true);
      expect(svg.innerHTML).not.toContain('NaN');

      // TD renderer with fontSize: NaN must not emit NaN on axis line
      setConfig({ fontSize: Number.NaN, timeline: { leftMargin: 50 } });
      const nanSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      nanSvg.setAttribute('id', 'tl-td-nan');
      document.body.appendChild(nanSvg);
      drawTimelineTD(
        '',
        'tl-td-nan',
        '1.0',
        parseTimelineDiagram(`timeline TD
      2026 Q1 : 事件`)
      );
      expect(nanSvg.innerHTML).not.toContain('NaN');

      const emptyNode = {
        descr: '',
        width: Number.NaN,
        padding: Number.POSITIVE_INFINITY,
        maxHeight: 0,
        section: 0,
      };
      const virtualH = svgDraw.getVirtualNodeHeight(parent, emptyNode, { fontSize: undefined });
      expect(Number.isFinite(virtualH)).toBe(true);
      expect(virtualH).toBeGreaterThan(0);

      // ReDoS regression: 50K adversarial inputs must finish in strict O(L) (< 20ms) and return 16
      const redosStart = performance.now();
      expect(svgDraw.parseTimelineFontSize('1'.repeat(50_000) + '!')).toBe(16);
      expect(svgDraw.parseTimelineFontSize('1' + ' '.repeat(50_000) + '!')).toBe(16);
      expect(performance.now() - redosStart).toBeLessThan(20);

      // try/finally DOM cleanup: temporary measurement <g> must be removed even when getBBox() throws
      const throwSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      document.body.appendChild(throwSvg);
      const throwParent = select(throwSvg);
      const proto = SVGElement.prototype as unknown as Record<string, unknown>;
      const prevBBox = Object.getOwnPropertyDescriptor(proto, 'getBBox');
      Object.defineProperty(proto, 'getBBox', {
        configurable: true,
        writable: true,
        value: () => {
          throw new Error('NS_ERROR_FAILURE');
        },
      });
      try {
        expect(() =>
          svgDraw.getVirtualNodeHeight(
            throwParent,
            { descr: 'test', width: 150, padding: 20, maxHeight: 50, section: 0 },
            undefined
          )
        ).toThrow('NS_ERROR_FAILURE');
        expect(throwSvg.querySelectorAll('g.timeline-node')).toHaveLength(0);
      } finally {
        if (prevBBox) {
          Object.defineProperty(proto, 'getBBox', prevBBox);
        }
      }
    } finally {
      restore();
    }
  });
});
