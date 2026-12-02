import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reset, setConfig } from '../config.js';
import { diagram as quadrantDiagram } from '../diagrams/quadrant-chart/quadrantDiagram.js';
import {
  clampAxisLabelPosition,
  resolvePointLabelPlacements,
  wrapQuadrantTextLines,
  type PointLabelInput,
} from '../diagrams/quadrant-chart/quadrantLabelLayout.js';
import type { Diagram } from '../Diagram.js';

function estimateLineWidth(text: string, fontSize: number): number {
  let width = 0;
  for (const ch of text) {
    if (/[\u3000-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/.test(ch)) {
      width += fontSize;
    } else if (/[ ,.1:;Ifijlrt]/.test(ch)) {
      width += fontSize * 0.35;
    } else {
      width += fontSize * 0.58;
    }
  }
  return width;
}

function installSvgBBoxMock(options?: { forceNaN?: boolean; throwError?: boolean }) {
  const proto = SVGElement.prototype as unknown as Record<string, unknown>;
  const prevBBox = Object.getOwnPropertyDescriptor(proto, 'getBBox');

  Object.defineProperty(proto, 'getBBox', {
    configurable: true,
    writable: true,
    value: function (this: SVGElement) {
      if (options?.throwError) {
        throw new Error('NS_ERROR_FAILURE');
      }
      if (options?.forceNaN) {
        return { x: Number.NaN, y: Number.NaN, width: Number.NaN, height: Number.NaN };
      }
      if (this.tagName.toLowerCase() === 'text') {
        const fontSize = Number(this.getAttribute('font-size') ?? 12) || 12;
        const tspans = [...this.querySelectorAll('tspan')];
        const width =
          tspans.length > 0
            ? Math.max(...tspans.map((t) => estimateLineWidth(t.textContent ?? '', fontSize)))
            : estimateLineWidth(this.textContent ?? '', fontSize);
        const height =
          tspans.length > 0 ? tspans.length * Math.round(fontSize * 1.25) : fontSize * 1.2;
        return { x: 0, y: 0, width, height };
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

async function renderQuadrant(id: string, source: string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('id', id);
  document.body.appendChild(svg);

  const parser = quadrantDiagram.parser as unknown as {
    yy: unknown;
    parse: (src: string) => unknown;
  };
  parser.yy = quadrantDiagram.db;
  quadrantDiagram.db.clear?.();
  await parser.parse(source);
  await quadrantDiagram.renderer.draw(source, id, '1.0', {
    db: quadrantDiagram.db,
  } as unknown as Diagram);
  return svg;
}

function parseTranslate(el: Element): { x: number; y: number } {
  const tr = el.getAttribute('transform') ?? '';
  const m = /translate\(\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)\s*\)/.exec(tr);
  return m ? { x: Number(m[1]), y: Number(m[2]) } : { x: Number.NaN, y: Number.NaN };
}

describe('PR #R6E QuadrantChart CJK title/header wrapping & point label collision avoidance', () => {
  beforeEach(() => {
    reset();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  afterEach(() => {
    reset();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('wraps long CJK chart titles and wide quadrant headers while expanding viewBox cleanly', async () => {
    const restore = installSvgBBoxMock();
    try {
      setConfig({});
      const svg = await renderQuadrant(
        'quad-cjk-wrap',
        `quadrantChart
    title 跨境电商履约平台核心技术债与架构演进优先级四象限评估
    x-axis 研发改造成本低 --> 研发改造成本高
    y-axis 业务稳定性收益低 --> 业务稳定性收益高
    quadrant-1 重点战略投入与核心架构攻坚（高收益高成本）
    quadrant-2 立即落地速赢与高优治理（高收益低成本）
    quadrant-3 暂缓观察优化
    quadrant-4 谨慎评估重构
    多活机房自动容灾切换: [0.78, 0.88]`
      );

      // Long title wraps into 2+ <tspan> lines and expands viewBox height beyond 500
      const titleTspans = svg.querySelectorAll('g.title text tspan');
      expect(titleTspans.length).toBeGreaterThanOrEqual(2);
      const vb = (svg.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
      expect(vb[2]).toBe(500);
      expect(vb[3]).toBeGreaterThan(500);

      // Chart groups shift down cleanly below wrapped title
      expect(svg.querySelector('g.quadrants')?.getAttribute('transform')).toMatch(
        /^translate\(0, \d+\)$/
      );

      // Wide quadrant-1 and quadrant-2 headers wrap into <tspan> lines; short quadrant-3/4 stay untouched
      const qTexts = [...svg.querySelectorAll('g.quadrants g.quadrant text')];
      expect(qTexts[0].querySelectorAll('tspan').length).toBeGreaterThanOrEqual(2);
      expect(qTexts[1].querySelectorAll('tspan').length).toBeGreaterThanOrEqual(2);
      expect(qTexts[2].querySelectorAll('tspan')).toHaveLength(0);
      expect(qTexts[3].querySelectorAll('tspan')).toHaveLength(0);

      // Also verify vertically centered multi-line quadrant header when points.length === 0
      const svgEmpty = await renderQuadrant(
        'quad-cjk-empty-pts',
        `quadrantChart
    title 短标题
    quadrant-1 重点战略投入与核心架构攻坚（高收益高成本）`
      );
      const emptyQ0Rect = svgEmpty.querySelector('g.quadrants g.quadrant rect')!;
      const emptyQ0 = svgEmpty.querySelector('g.quadrants g.quadrant text')!;
      const emptyLines = emptyQ0.querySelectorAll('tspan').length;
      expect(emptyLines).toBeGreaterThanOrEqual(2);
      const q0RectY = Number(emptyQ0Rect.getAttribute('y'));
      const q0RectH = Number(emptyQ0Rect.getAttribute('height'));
      const q0CenterY = q0RectY + q0RectH / 2;
      const lineHeight = Math.max(1, Math.round(16 * 1.25));
      const emptyQ0Tr = parseTranslate(emptyQ0);
      expect(emptyQ0Tr.y).toBeCloseTo(q0CenterY - ((emptyLines - 1) * lineHeight) / 2, 2);
    } finally {
      restore();
    }
  });

  it('preserves exact byte-identical legacy layout (0px drift, no tspans, no moved labels) for short English charts', async () => {
    const restore = installSvgBBoxMock();
    try {
      setConfig({});
      const svg = await renderQuadrant(
        'quad-en-legacy',
        `quadrantChart
    title Reach and engagement
    x-axis Low Reach --> High Reach
    y-axis Low Engagement --> High Engagement
    quadrant-1 We should expand
    quadrant-2 Need to promote
    quadrant-3 Re-evaluate
    quadrant-4 May be improved
    Campaign A: [0.3, 0.6]
    Campaign B: [0.75, 0.25]`
      );

      expect(svg.getAttribute('viewBox')).toBe('0 0 500 500');
      expect(svg.querySelectorAll('tspan')).toHaveLength(0);
      expect(svg.querySelector('g.quadrants')?.getAttribute('transform')).toBeNull();

      // Default point labels sit at exact (pt.x, pt.y + 5)
      const ptGroups = [...svg.querySelectorAll('g.data-points g.data-point')];
      expect(ptGroups).toHaveLength(2);
      for (const pg of ptGroups) {
        const cx = Number(pg.querySelector('circle')!.getAttribute('cx'));
        const cy = Number(pg.querySelector('circle')!.getAttribute('cy'));
        const tr = parseTranslate(pg.querySelector('text')!);
        expect(tr.x).toBeCloseTo(cx, 3);
        expect(tr.y).toBeCloseTo(cy + 5, 3);
      }
    } finally {
      restore();
    }
  });

  it('eliminates label/label and label/dot overlaps on clustered points, edge points, and large-radius points', async () => {
    const restore = installSvgBBoxMock();
    try {
      setConfig({});
      const svg = await renderQuadrant(
        'quad-cluster-edges',
        `quadrantChart
    title 边界与聚合点避让测试
    x-axis 低 --> 高
    y-axis 低 --> 高
    quadrant-1 象限一
    quadrant-2 象限二
    quadrant-3 象限三
    quadrant-4 象限四
    分布式库存防超卖幂等改造: [0.32, 0.85]
    跨境支付通道熔断降级: [0.28, 0.82]
    订单状态机异常回滚补偿: [0.31, 0.77]
    左侧极限边缘长中文告警节点: [0.04, 0.68]
    右侧极限边缘长中文故障节点: [0.96, 0.65]
    底部紧贴横轴边框的异常节点: [0.52, 0.04]
    大半径核心枢纽节点: [0.72, 0.36] radius: 12`
      );

      const qRects = [...svg.querySelectorAll('g.quadrants g.quadrant rect')];
      const plotLeft = Math.min(...qRects.map((r) => Number(r.getAttribute('x'))));
      const plotTop = Math.min(...qRects.map((r) => Number(r.getAttribute('y'))));
      const plotRight = Math.max(
        ...qRects.map((r) => Number(r.getAttribute('x')) + Number(r.getAttribute('width')))
      );
      const plotBottom = Math.max(
        ...qRects.map((r) => Number(r.getAttribute('y')) + Number(r.getAttribute('height')))
      );

      const ptGroups = [...svg.querySelectorAll('g.data-points g.data-point')];
      const boxes: { x1: number; y1: number; x2: number; y2: number; txt: string }[] = [];
      const dots: { x: number; y: number; r: number }[] = [];

      for (const pg of ptGroups) {
        const c = pg.querySelector('circle')!;
        const t = pg.querySelector('text')!;
        const cx = Number(c.getAttribute('cx'));
        const cy = Number(c.getAttribute('cy'));
        const r = Number(c.getAttribute('r'));
        const tr = parseTranslate(t);
        const txt = t.textContent ?? '';
        const w = estimateLineWidth(txt, 12);
        const h = 14.4;
        dots.push({ x: cx, y: cy, r });
        boxes.push({ x1: tr.x - w / 2, y1: tr.y, x2: tr.x + w / 2, y2: tr.y + h, txt });
      }

      // 1. Every label stays strictly inside the plot bounds
      for (const b of boxes) {
        expect(b.x1).toBeGreaterThanOrEqual(plotLeft + 3);
        expect(b.x2).toBeLessThanOrEqual(plotRight - 3);
        expect(b.y1).toBeGreaterThanOrEqual(plotTop + 3);
        expect(b.y2).toBeLessThanOrEqual(plotBottom - 3);
      }

      // 2. Zero label-label overlaps
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const ix = Math.min(boxes[i].x2, boxes[j].x2) - Math.max(boxes[i].x1, boxes[j].x1);
          const iy = Math.min(boxes[i].y2, boxes[j].y2) - Math.max(boxes[i].y1, boxes[j].y1);
          expect(ix > 1 && iy > 1).toBe(false);
        }
      }

      // 3. Zero dot-label overlaps (including the r=12 custom-radius point!)
      for (const b of boxes) {
        for (const d of dots) {
          const ix = Math.min(b.x2, d.x + d.r) - Math.max(b.x1, d.x - d.r);
          const iy = Math.min(b.y2, d.y + d.r) - Math.max(b.y1, d.y - d.r);
          expect(ix > 1 && iy > 1).toBe(false);
        }
      }
    } finally {
      restore();
    }
  });

  it('respects CJK punctuation wrapping rules, ASCII word preservation, and axis edge clamping', () => {
    // Closing punctuation should not start a wrapped line; opening bracket should not end a line
    const wrappedCjk = wrapQuadrantTextLines('重点战略投入（高收益高成本）', 220, 140);
    expect(wrappedCjk.length).toBeGreaterThanOrEqual(2);
    for (const line of wrappedCjk) {
      expect(line.startsWith('）')).toBe(false);
      expect(line.endsWith('（')).toBe(false);
    }

    // Paired CJK opening (`（【`) and closing (`），`) punctuation rules
    const pairedOpen = wrapQuadrantTextLines('核心架构评估治理方案（【高收益高成】）', 304, 220);
    expect(pairedOpen.length).toBeGreaterThanOrEqual(2);
    for (const line of pairedOpen) {
      expect(line.endsWith('（')).toBe(false);
      expect(line.endsWith('【')).toBe(false);
    }
    const pairedClose = wrapQuadrantTextLines('核心架构评估（高收益），后续演进规划方', 304, 220);
    expect(pairedClose.length).toBeGreaterThanOrEqual(2);
    for (const line of pairedClose) {
      expect(line.startsWith('）')).toBe(false);
      expect(line.startsWith('，')).toBe(false);
    }

    // Over-wide unbroken ASCII token splits cleanly; empty / whitespace / single-char / non-finite maxWidth safe
    const overWideToken = wrapQuadrantTextLines('Supercalifragilisticexpialidocious', 300, 100);
    expect(overWideToken.length).toBeGreaterThanOrEqual(3);
    expect(overWideToken.join('')).toBe('Supercalifragilisticexpialidocious');
    expect(wrapQuadrantTextLines('', 100, 50)).toEqual([]);
    expect(wrapQuadrantTextLines('   ', 100, 50)).toEqual(['   ']);
    expect(wrapQuadrantTextLines('A', 100, 50)).toEqual(['A']);
    expect(wrapQuadrantTextLines('Hello', 100, Number.NaN)).toEqual(['Hello']);

    // ASCII word integrity when fitting within maxWidth
    const wrappedAscii = wrapQuadrantTextLines('Strategic Architecture Investment Plan', 260, 160);
    expect(wrappedAscii.length).toBeGreaterThanOrEqual(2);
    expect(wrappedAscii.join(' ')).toBe('Strategic Architecture Investment Plan');

    // Axis label clamping: fitting label untouched; overflowing horizontal & rotated labels (center & left) clamped
    expect(clampAxisLabelPosition(140, 20, 80, 16, 0, 'center', 500, 500)).toEqual({
      x: 140,
      y: 20,
      changed: false,
    });
    const clampedX = clampAxisLabelPosition(20, 20, 100, 16, 0, 'center', 500, 500);
    expect(clampedX.changed).toBe(true);
    expect(clampedX.x - 50).toBeGreaterThanOrEqual(4);

    const clampedXLeft = clampAxisLabelPosition(430, 20, 100, 16, 0, 'left', 500, 500);
    expect(clampedXLeft.changed).toBe(true);
    expect(clampedXLeft.x + 100).toBeLessThanOrEqual(496);

    const clampedY = clampAxisLabelPosition(5, 30, 100, 16, -90, 'center', 500, 500);
    expect(clampedY.changed).toBe(true);
    expect(clampedY.y - 50).toBeGreaterThanOrEqual(4);

    const clampedYLeft = clampAxisLabelPosition(5, 60, 100, 16, -90, 'left', 500, 500);
    expect(clampedYLeft.changed).toBe(true);
    expect(clampedYLeft.y - 100).toBeGreaterThanOrEqual(4);

    // Ultra-wide axis label (> chartWidth - 2*pad) centers symmetrically instead of going negative
    const ultraWideX = clampAxisLabelPosition(20, 20, 600, 16, 0, 'center', 500, 500);
    expect(ultraWideX.changed).toBe(true);
    expect(ultraWideX.x).toBe(250);
    const ultraWideY = clampAxisLabelPosition(5, 30, 600, 16, -90, 'center', 500, 500);
    expect(ultraWideY.changed).toBe(true);
    expect(ultraWideY.y).toBe(250);
  });

  it('stays NaN-free in geometry attributes when getBBox throws or returns non-finite values', async () => {
    const assertGeometryFinite = (svg: SVGSVGElement) => {
      expect(svg.getAttribute('viewBox') ?? '').not.toContain('NaN');
      for (const el of svg.querySelectorAll('text, g, circle, rect')) {
        for (const attr of ['transform', 'x', 'y', 'cx', 'cy', 'width', 'height']) {
          expect(el.getAttribute(attr) ?? '').not.toContain('NaN');
        }
      }
    };

    const restoreThrow = installSvgBBoxMock({ throwError: true });
    try {
      setConfig({});
      const svgThrow = await renderQuadrant(
        'quad-throw',
        `quadrantChart
    title 抛错降级校验
    A: [0.2, 0.8]`
      );
      assertGeometryFinite(svgThrow);
    } finally {
      restoreThrow();
    }

    const restoreNaN = installSvgBBoxMock({ forceNaN: true });
    try {
      setConfig({});
      const svgNaN = await renderQuadrant(
        'quad-nan',
        `quadrantChart
    title NaN降级校验
    A: [0.2, 0.8]`
      );
      assertGeometryFinite(svgNaN);
    } finally {
      restoreNaN();
    }

    // Direct solver guards: non-finite radius / textPadding / defaultLabelX|Y / plotBounds
    // must never emit NaN coordinates, and huge 1e18 coordinates must not hang SpatialGrid.
    const nanRadiusRes = resolvePointLabelPlacements(
      [
        {
          x: 40,
          y: 100,
          radius: Number.NaN,
          defaultLabelX: 40,
          defaultLabelY: 105,
          labelW: 100,
          labelH: 14,
          textPadding: Number.NaN,
        },
        {
          x: 200,
          y: 200,
          radius: 0,
          defaultLabelX: Number.NaN,
          defaultLabelY: 205,
          labelW: 40,
          labelH: 14,
          textPadding: 5,
        },
      ],
      { x1: 30, y1: 50, x2: 495, y2: 495 }
    );
    expect(Number.isFinite(nanRadiusRes[0].x)).toBe(true);
    expect(Number.isFinite(nanRadiusRes[0].y)).toBe(true);
    expect(nanRadiusRes[1].moved).toBe(false);

    const badBoundsRes = resolvePointLabelPlacements(
      [
        {
          x: 40,
          y: 100,
          radius: 5,
          defaultLabelX: 40,
          defaultLabelY: 105,
          labelW: 100,
          labelH: 14,
          textPadding: 5,
        },
      ],
      { x1: Number.NaN, y1: 50, x2: 495, y2: 495 }
    );
    expect(badBoundsRes[0].moved).toBe(false);

    const tHuge = performance.now();
    const hugeCoordRes = resolvePointLabelPlacements(
      [
        {
          x: 1e18,
          y: 100,
          radius: 5,
          defaultLabelX: 1e18,
          defaultLabelY: 105,
          labelW: 10000,
          labelH: 14,
          textPadding: 5,
        },
      ],
      { x1: 0, y1: 0, x2: 500, y2: 500 }
    );
    expect(performance.now() - tHuge).toBeLessThan(50);
    expect(Number.isFinite(hugeCoordRes[0].x)).toBe(true);
    expect(Number.isFinite(hugeCoordRes[0].y)).toBe(true);
  });

  it('supports non-square chartWidth/chartHeight, top x-axis, right y-axis, and single-label axis clamping', async () => {
    const restore = installSvgBBoxMock();
    try {
      setConfig({
        quadrantChart: {
          chartWidth: 640,
          chartHeight: 420,
          xAxisPosition: 'top',
          yAxisPosition: 'right',
        },
      });
      const svg = await renderQuadrant(
        'quad-nonsquare-axes',
        `quadrantChart
    title 非正方形坐标轴与单标签验证
    x-axis 仅左侧单轴超长中文标签用于验证单标签夹紧能力
    y-axis 仅底部单轴超长中文标签用于验证纵轴夹紧能力
    P1: [0.5, 0.5]`
      );
      expect(svg.getAttribute('viewBox')).toBe('0 0 640 420');
      const axisNodes = [...svg.querySelectorAll('g.labels g.label text')];
      expect(axisNodes).toHaveLength(2);
      for (const node of axisNodes) {
        const tr = parseTranslate(node);
        expect(Number.isFinite(tr.x)).toBe(true);
        expect(Number.isFinite(tr.y)).toBe(true);
      }
      // Y-axis should be positioned on the right side (x > 500)
      expect(parseTranslate(axisNodes[1]).x).toBeGreaterThan(500);
    } finally {
      restore();
    }
  });

  it('scales cleanly with 2D spatial grid on 500 data points without O(N^2) blowup', () => {
    const pts: PointLabelInput[] = Array.from({ length: 500 }, (_, i) => {
      const col = i % 25;
      const row = Math.floor(i / 25);
      const x = 40 + col * 18;
      const y = 60 + row * 20;
      return {
        x,
        y,
        radius: 5,
        defaultLabelX: x,
        defaultLabelY: y + 5,
        labelW: 48,
        labelH: 14,
        textPadding: 5,
      };
    });

    const t0 = performance.now();
    const res = resolvePointLabelPlacements(pts, { x1: 30, y1: 50, x2: 495, y2: 495 }, []);
    const elapsedMs = performance.now() - t0;

    expect(res).toHaveLength(500);
    expect(elapsedMs).toBeLessThan(150);

    // 500 coincident points stacked at identical [0.5, 0.5] must stay O(N) (< 150ms)
    const coincidentPts: PointLabelInput[] = Array.from({ length: 500 }, () => ({
      x: 250,
      y: 250,
      radius: 5,
      defaultLabelX: 250,
      defaultLabelY: 255,
      labelW: 60,
      labelH: 14,
      textPadding: 5,
    }));
    const tCoinc = performance.now();
    const coincRes = resolvePointLabelPlacements(
      coincidentPts,
      { x1: 30, y1: 50, x2: 495, y2: 495 },
      []
    );
    expect(coincRes).toHaveLength(500);
    expect(performance.now() - tCoinc).toBeLessThan(150);

    // Huge 10_000 x 10_000 boxes stay O(1) per insert/query (< 50ms)
    const hugeBoxes: PointLabelInput[] = Array.from({ length: 40 }, (_, i) => ({
      x: 250 + i,
      y: 250,
      radius: 5,
      defaultLabelX: 250 + i,
      defaultLabelY: 255,
      labelW: 10_000,
      labelH: 10_000,
      textPadding: 5,
    }));
    const tHugeBox = performance.now();
    const hugeBoxRes = resolvePointLabelPlacements(
      hugeBoxes,
      { x1: 30, y1: 50, x2: 495, y2: 495 },
      []
    );
    expect(hugeBoxRes).toHaveLength(40);
    expect(performance.now() - tHugeBox).toBeLessThan(50);
  });

  it('prevents opposing long CJK X/Y axis labels from colliding and keeps closing punctuation strictly within maxWidth (CROSS-P1-3)', async () => {
    // 1. Closing punctuation must NEVER overflow maxWidth via 1.06x slack (would clip 500px viewBox!)
    // Exact boundary: 24 CJK chars (480px <= 484) immediately followed by `），` (+40px > 484)
    const boundaryPunctText = '一二三四五六七八九十一二三四五六七八九十一二三四），尾';
    const boundaryW = estimateLineWidth(boundaryPunctText, 20);
    const wrappedBoundary = wrapQuadrantTextLines(boundaryPunctText, boundaryW, 484);
    expect(wrappedBoundary.length).toBeGreaterThanOrEqual(2);
    for (const line of wrappedBoundary) {
      expect(line.startsWith('）')).toBe(false);
      expect(line.startsWith('，')).toBe(false);
      expect(estimateLineWidth(line, 20)).toBeLessThanOrEqual(484 + 0.5);
    }

    const titleText = '跨境电商核心履约系统高可用架构演进规划（含多活容灾），全链路压测验收标准';
    const titleW = estimateLineWidth(titleText, 20);
    const wrapped = wrapQuadrantTextLines(titleText, titleW, 484);
    expect(wrapped.length).toBeGreaterThanOrEqual(2);
    for (const line of wrapped) {
      expect(line.startsWith('）')).toBe(false);
      expect(line.startsWith('，')).toBe(false);
      expect(estimateLineWidth(line, 20)).toBeLessThanOrEqual(484 + 0.5);
    }

    // 2. Opposing 16-char CJK X-axis and 15-char CJK Y-axis labels on default 500x500 chart
    const restore = installSvgBBoxMock();
    try {
      setConfig({});
      const svg = await renderQuadrant(
        'quad-opposing-axes',
        `quadrantChart
    title 对向超长中文轴标签防碰撞校验
    x-axis 研发基础设施改造成本极低的一侧 --> 研发基础设施改造成本极高的一侧
    y-axis 业务稳定性与核心收益偏低的一侧 --> 业务稳定性与核心收益极高的一侧
    quadrant-1 象限一
    quadrant-2 象限二
    quadrant-3 象限三
    quadrant-4 象限四
    节点甲: [0.5, 0.5]`
      );

      const vb = (svg.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
      const vbW = vb[2];
      const vbH = vb[3];

      const axisNodes = [...svg.querySelectorAll('g.labels g.label text')];
      expect(axisNodes).toHaveLength(4);

      const measureAxisSpan = (node: Element) => {
        const fontSize = Number(node.getAttribute('font-size') ?? 16) || 16;
        const tspans = [...node.querySelectorAll('tspan')];
        const lineW =
          tspans.length > 0
            ? Math.max(...tspans.map((t) => estimateLineWidth(t.textContent ?? '', fontSize)))
            : estimateLineWidth(node.textContent ?? '', fontSize);
        const tr = parseTranslate(node);
        const rotMatch = /rotate\(\s*([+-]?\d+(?:\.\d+)?)\s*\)/.exec(
          node.getAttribute('transform') ?? ''
        );
        const rot = rotMatch ? Number(rotMatch[1]) : 0;
        return { x: tr.x, y: tr.y, rot, lineW, lines: Math.max(1, tspans.length) };
      };

      const xLabels = axisNodes.map(measureAxisSpan).filter((a) => a.rot === 0);
      const yLabels = axisNodes.map(measureAxisSpan).filter((a) => a.rot === -90);
      expect(xLabels).toHaveLength(2);
      expect(yLabels).toHaveLength(2);

      // X-axis pair: strictly separated and inside [4, vbW - 4]
      xLabels.sort((a, b) => a.x - b.x);
      expect(xLabels[0].x - xLabels[0].lineW / 2).toBeGreaterThanOrEqual(3);
      expect(xLabels[1].x + xLabels[1].lineW / 2).toBeLessThanOrEqual(vbW - 3);
      expect(xLabels[0].x + xLabels[0].lineW / 2 + 4).toBeLessThanOrEqual(
        xLabels[1].x - xLabels[1].lineW / 2
      );

      // Y-axis pair: strictly separated and inside [4, vbH - 4]
      yLabels.sort((a, b) => a.y - b.y);
      expect(yLabels[0].y - yLabels[0].lineW / 2).toBeGreaterThanOrEqual(3);
      expect(yLabels[1].y + yLabels[1].lineW / 2).toBeLessThanOrEqual(vbH - 3);
      expect(yLabels[0].y + yLabels[0].lineW / 2 + 4).toBeLessThanOrEqual(
        yLabels[1].y - yLabels[1].lineW / 2
      );

      // 3. Asymmetric opposing pair (sum fits single-line within 492px): separates cleanly without wrapping!
      setConfig({});
      const svgAsym = await renderQuadrant(
        'quad-asym-axes',
        `quadrantChart
    title 非对称对向轴推开验证
    x-axis 研发基础设施改造成本极低的一侧说明文字 --> 改造成本偏高的一侧
    y-axis 低 --> 高
    节点乙: [0.5, 0.5]`
      );
      expect(svgAsym.getAttribute('viewBox')).toBe('0 0 500 500');
      const asymXNodes = [...svgAsym.querySelectorAll('g.labels g.label text')]
        .map(measureAxisSpan)
        .filter((a) => a.rot === 0)
        .sort((a, b) => a.x - b.x);
      expect(asymXNodes).toHaveLength(2);
      expect(asymXNodes[0].lines).toBe(1);
      expect(asymXNodes[1].lines).toBe(1);
      expect(asymXNodes[0].x + asymXNodes[0].lineW / 2 + 4).toBeLessThanOrEqual(
        asymXNodes[1].x - asymXNodes[1].lineW / 2
      );
    } finally {
      restore();
    }
  });

  it('keeps 1500 distributed points and 800 single-quadrant points fast in 500x500 plot bounds (CROSS-P1-4)', () => {
    const distPts: PointLabelInput[] = Array.from({ length: 1500 }, (_, i) => {
      const col = i % 50;
      const row = Math.floor(i / 50);
      const x = 35 + col * 9;
      const y = 55 + row * 14;
      return {
        x,
        y,
        radius: 5,
        defaultLabelX: x,
        defaultLabelY: y + 5,
        labelW: 48,
        labelH: 14,
        textPadding: 5,
      };
    });
    const tDist = performance.now();
    const distRes = resolvePointLabelPlacements(distPts, { x1: 30, y1: 50, x2: 495, y2: 495 }, []);
    const distElapsed = performance.now() - tDist;
    expect(distRes).toHaveLength(1500);
    expect(distElapsed).toBeLessThan(120);

    const singleQuadPts: PointLabelInput[] = Array.from({ length: 800 }, (_, i) => {
      const col = i % 32;
      const row = Math.floor(i / 32);
      const x = 40 + col * 7;
      const y = 60 + row * 8;
      return {
        x,
        y,
        radius: 5,
        defaultLabelX: x,
        defaultLabelY: y + 5,
        labelW: 48,
        labelH: 14,
        textPadding: 5,
      };
    });
    const tQuad = performance.now();
    const quadRes = resolvePointLabelPlacements(
      singleQuadPts,
      { x1: 30, y1: 50, x2: 495, y2: 495 },
      []
    );
    const quadElapsed = performance.now() - tQuad;
    expect(quadRes).toHaveLength(800);
    expect(quadElapsed).toBeLessThan(100);
  });
});
