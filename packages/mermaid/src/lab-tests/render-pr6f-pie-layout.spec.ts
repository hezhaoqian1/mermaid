import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reset, setConfig } from '../config.js';
import { db as pieDb } from '../diagrams/pie/pieDb.js';
import { parser as pieParser } from '../diagrams/pie/pieParser.js';
import { draw as drawPie } from '../diagrams/pie/pieRenderer.js';
import { resolvePieSliceLabels, type PieSliceLabelInput } from '../diagrams/pie/pieLabelLayout.js';
import type { Diagram } from '../Diagram.js';

function estimatePieTextWidth(text: string, fontSize: number): number {
  let w = 0;
  for (const ch of text) {
    if (/[\u3000-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/.test(ch)) {
      w += fontSize;
    } else if (/[ ,.1:;Ifijlrt]/.test(ch)) {
      w += fontSize * 0.35;
    } else {
      w += fontSize * 0.6;
    }
  }
  return w;
}

function installPieMeasurementMock(options?: {
  throwError?: boolean;
  forceNaN?: boolean;
  titleAscent?: number;
}) {
  const svgProto = SVGElement.prototype as unknown as Record<string, unknown>;
  const elemProto = Element.prototype as unknown as Record<string, unknown>;
  const prevBBox = Object.getOwnPropertyDescriptor(svgProto, 'getBBox');
  const prevRect = Object.getOwnPropertyDescriptor(elemProto, 'getBoundingClientRect');

  const measureNode = (el: Element): { x: number; y: number; width: number; height: number } => {
    if (options?.throwError) {
      throw new Error('NS_ERROR_FAILURE');
    }
    if (options?.forceNaN) {
      return { x: Number.NaN, y: Number.NaN, width: Number.NaN, height: Number.NaN };
    }
    if (el.tagName.toLowerCase() !== 'text') {
      return { x: 0, y: 0, width: 0, height: 0 };
    }
    const text = el.textContent ?? '';
    if (!text) {
      return { x: 0, y: 0, width: 0, height: 0 };
    }
    const cls = el.getAttribute('class') ?? '';
    const isTitle = cls.includes('pieTitleText');
    const isSlice = cls.includes('slice');
    const fontSize = isTitle ? 25 : isSlice ? 17 : 17;
    const width = estimatePieTextWidth(text, fontSize);
    const ascent = isTitle ? (options?.titleAscent ?? 29) : 15;
    const descent = 4;
    const height = ascent + descent;
    const attrX = Number(el.getAttribute('x') ?? 0) || 0;
    const attrY = Number(el.getAttribute('y') ?? 0) || 0;
    const isMiddle =
      isTitle ||
      el.getAttribute('text-anchor') === 'middle' ||
      (el as SVGElement).style?.textAnchor === 'middle';
    const x = attrX + (isMiddle ? -width / 2 : 0);
    const y = attrY - ascent;
    return { x, y, width, height };
  };

  Object.defineProperty(svgProto, 'getBBox', {
    configurable: true,
    writable: true,
    value: function (this: Element) {
      return measureNode(this);
    },
  });

  Object.defineProperty(elemProto, 'getBoundingClientRect', {
    configurable: true,
    writable: true,
    value: function (this: Element) {
      const b = measureNode(this);
      return {
        x: b.x,
        y: b.y,
        left: b.x,
        top: b.y,
        right: b.x + b.width,
        bottom: b.y + b.height,
        width: b.width,
        height: b.height,
        toJSON: () => ({}),
      };
    },
  });

  return () => {
    if (prevBBox) {
      Object.defineProperty(svgProto, 'getBBox', prevBBox);
    } else {
      delete svgProto.getBBox;
    }
    if (prevRect) {
      Object.defineProperty(elemProto, 'getBoundingClientRect', prevRect);
    } else {
      delete elemProto.getBoundingClientRect;
    }
  };
}

async function renderPie(id: string, source: string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('id', id);
  document.body.appendChild(svg);

  pieDb.clear();
  await pieParser.parse(source);
  await drawPie(source, id, '1.0', { db: pieDb } as unknown as Diagram);
  return svg;
}

function parseViewBox(svg: SVGSVGElement): [number, number, number, number] {
  const parts = (svg.getAttribute('viewBox') ?? '').trim().split(/\s+/).map(Number);
  return [parts[0], parts[1], parts[2], parts[3]];
}

function parseTranslateXY(el: Element): { x: number; y: number } {
  const tr = el.getAttribute('transform') ?? '';
  const m = /translate\(\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)\s*\)/.exec(tr);
  return m ? { x: Number(m[1]), y: Number(m[2]) } : { x: Number.NaN, y: Number.NaN };
}

describe('PR #R6F Pie Chart thin-slice % collision avoidance & long CJK title clearance', () => {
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

  it('relocates colliding thin-slice % labels to non-overlapping outer callouts with crisp leaders in both standard and donut pies', async () => {
    const restore = installPieMeasurementMock();
    try {
      setConfig({});
      const stdSvg = await renderPie(
        'pie-std-thin',
        `pie showData
    title 2026年Q1跨境电商核心业务订单渠道全链路占比统计分析
    "东南亚本地化移动App渠道" : 48.5
    "欧美独立站桌面端官网流量" : 31.2
    "拉美社交电商直播带货渠道" : 10.1
    "中东高端品牌联名定制专线" : 3.8
    "日韩跨境保税仓企业直采" : 2.6
    "澳新冷链直邮精品专区" : 2.1
    "其他新兴市场试水合作渠道" : 1.7`
      );

      // Leader lines created ONLY for colliding thin slices
      const leaders = stdSvg.querySelectorAll('polyline.sliceLeader');
      expect(leaders.length).toBeGreaterThanOrEqual(3);
      expect(leaders.length).toBeLessThan(7);

      // Verify zero pairwise overlap among all slice labels (inner + outer callouts)
      const sliceTexts = [...stdSvg.querySelectorAll('text.slice')];
      expect(sliceTexts).toHaveLength(7);
      const boxes = sliceTexts.map((el) => {
        const pos = parseTranslateXY(el);
        const w = estimatePieTextWidth(el.textContent ?? '', 17);
        const h = 19;
        const anchor = (el as SVGElement).style.textAnchor;
        if (anchor === 'end') {
          return { x1: pos.x - w, y1: pos.y - h / 2, x2: pos.x, y2: pos.y + h / 2 };
        }
        if (anchor === 'start') {
          return { x1: pos.x, y1: pos.y - h / 2, x2: pos.x + w, y2: pos.y + h / 2 };
        }
        return { x1: pos.x - w / 2, y1: pos.y - 15, x2: pos.x + w / 2, y2: pos.y + 4 };
      });
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const ix = Math.min(boxes[i].x2, boxes[j].x2) - Math.max(boxes[i].x1, boxes[j].x1);
          const iy = Math.min(boxes[i].y2, boxes[j].y2) - Math.max(boxes[i].y1, boxes[j].y1);
          expect(ix > 0.5 && iy > 0.5).toBe(false);
        }
      }

      // Title sits cleanly inside viewBox with generous top/left/right margins and strictly above callouts
      const [vbX, vbY, vbW, vbH] = parseViewBox(stdSvg);
      expect(vbY).toBeLessThan(0);
      expect(vbW).toBeGreaterThan(500);
      expect(vbH).toBeGreaterThan(450);

      const titleEl = stdSvg.querySelector('text.pieTitleText')!;
      const titleX = Number(titleEl.getAttribute('x'));
      const titleY = Number(titleEl.getAttribute('y'));
      const titleW = estimatePieTextWidth(titleEl.textContent ?? '', 25);
      const titleLeftSvg = 225 + titleX - titleW / 2;
      const titleRightSvg = 225 + titleX + titleW / 2;
      const titleTopSvg = 225 + titleY - 29;
      expect(titleLeftSvg - vbX).toBeGreaterThanOrEqual(15);
      expect(vbX + vbW - titleRightSvg).toBeGreaterThanOrEqual(15);
      expect(titleTopSvg - vbY).toBeGreaterThanOrEqual(8);
      // Verify no excessive wasted headroom above the title (must stay tight around TOP_EDGE_PAD = 10px)
      expect(titleTopSvg - vbY).toBeLessThanOrEqual(14);

      // Donut pie (donutHole: 0.45) with 5 clustered thin slices
      setConfig({ pie: { donutHole: 0.45 } });
      const donutSvg = await renderPie(
        'pie-donut-thin',
        `pie showData
    title 核心微服务集群线上故障根因归类分布统计（含长尾细项）
    "支付网关" : 38
    "连接池" : 32
    "缓存雪崩" : 16
    "队列积压" : 4
    "配置异常" : 3
    "DNS波动" : 3
    "日志写满" : 2
    "对账死锁" : 2`
      );
      const donutLeaders = donutSvg.querySelectorAll('polyline.sliceLeader');
      expect(donutLeaders.length).toBeGreaterThanOrEqual(3);
      expect(donutLeaders.length).toBeLessThan(8);
      expect(parseViewBox(donutSvg)[1]).toBeLessThan(0);
      const donutSlices = [...donutSvg.querySelectorAll('text.slice')];
      const donutBoxes = donutSlices.map((el) => {
        const pos = parseTranslateXY(el);
        const w = estimatePieTextWidth(el.textContent ?? '', 17);
        const h = 19;
        const anchor = (el as SVGElement).style.textAnchor;
        if (anchor === 'end') {
          return { x1: pos.x - w, y1: pos.y - h / 2, x2: pos.x, y2: pos.y + h / 2 };
        }
        if (anchor === 'start') {
          return { x1: pos.x, y1: pos.y - h / 2, x2: pos.x + w, y2: pos.y + h / 2 };
        }
        return { x1: pos.x - w / 2, y1: pos.y - 15, x2: pos.x + w / 2, y2: pos.y + 4 };
      });
      for (let i = 0; i < donutBoxes.length; i++) {
        for (let j = i + 1; j < donutBoxes.length; j++) {
          const ix =
            Math.min(donutBoxes[i].x2, donutBoxes[j].x2) -
            Math.max(donutBoxes[i].x1, donutBoxes[j].x1);
          const iy =
            Math.min(donutBoxes[i].y2, donutBoxes[j].y2) -
            Math.max(donutBoxes[i].y1, donutBoxes[j].y1);
          expect(ix > 0.5 && iy > 0.5).toBe(false);
        }
      }
    } finally {
      restore();
    }
  });

  it('preserves strict zero-drift legacy output (no leader lines, untouched title/viewBoxY) for well-spaced short English pies', async () => {
    const restore = installPieMeasurementMock({ titleAscent: 21 });
    try {
      setConfig({});
      const svg = await renderPie(
        'pie-en-legacy',
        `pie title Pets adopted by volunteers
    "Dogs" : 386
    "Cats" : 85
    "Rats" : 15`
      );

      expect(svg.querySelectorAll('polyline.sliceLeader')).toHaveLength(0);
      expect(svg.querySelector('g.pieCalloutLines')).toBeNull();
      const titleEl = svg.querySelector('text.pieTitleText')!;
      expect(titleEl.getAttribute('x')).toBe('0');
      expect(titleEl.getAttribute('y')).toBe('-200');
      const [, vbY, , vbH] = parseViewBox(svg);
      expect(vbY).toBe(0);
      expect(vbH).toBe(450);
    } finally {
      restore();
    }

    // Also verify default jsdom (0x0 getBBox / getBoundingClientRect) keeps exact legacy viewBox="0 0 ..."
    setConfig({});
    const jsdomSvg = await renderPie(
      'pie-jsdom-legacy',
      `pie title Pets adopted
    "Dogs" : 386
    "Cats" : 85
    "Rats" : 15`
    );
    expect(jsdomSvg.querySelectorAll('polyline.sliceLeader')).toHaveLength(0);
    expect(jsdomSvg.getAttribute('viewBox')).toBe('0 0 512 450');
    expect(jsdomSvg.querySelector('text.pieTitleText')?.getAttribute('x')).toBe('0');
    expect(jsdomSvg.querySelector('text.pieTitleText')?.getAttribute('y')).toBe('-200');
  });

  it('handles all legendPosition modes (right, left, top, bottom, center) and tall 24-slice legends without clipping', async () => {
    const restore = installPieMeasurementMock();
    try {
      const clusterSource = `pie
    title 方位布局联合验证
    "S1" : 2
    "S2" : 2
    "S3" : 2
    "LargeRight" : 40
    "B1" : 2
    "B2" : 2
    "B3" : 2
    "LargeLeft" : 48`;

      for (const pos of ['right', 'left', 'top', 'bottom', 'center'] as const) {
        setConfig({ pie: { legendPosition: pos } });
        const svg = await renderPie(`pie-pos-${pos}`, clusterSource);
        const [vbX, vbY, vbW, vbH] = parseViewBox(svg);
        expect(Number.isFinite(vbX)).toBe(true);
        expect(Number.isFinite(vbY)).toBe(true);
        expect(vbW).toBeGreaterThan(0);
        expect(vbH).toBeGreaterThan(0);
        expect(svg.querySelectorAll('polyline.sliceLeader').length).toBeGreaterThanOrEqual(4);

        // Verify callout slice labels stay strictly inside viewBox and clear of legend boxes
        const pieGroup = svg.querySelector('g > g')!;
        const pieTr = pieGroup.getAttribute('transform')
          ? parseTranslateXY(pieGroup)
          : { x: 0, y: 0 };
        const movedSlices = [...svg.querySelectorAll('text.slice')].filter(
          (el) =>
            (el as SVGElement).style.textAnchor === 'start' ||
            (el as SVGElement).style.textAnchor === 'end'
        );
        const legendNodes = [...svg.querySelectorAll('g.legend')];
        const legendBoxes = legendNodes.map((lg) => {
          const ltr = parseTranslateXY(lg);
          const lTextW = estimatePieTextWidth(lg.querySelector('text')?.textContent ?? '', 17);
          return {
            x1: 225 + ltr.x,
            y1: 225 + ltr.y,
            x2: 225 + ltr.x + 22 + lTextW,
            y2: 225 + ltr.y + 18,
          };
        });
        for (const el of movedSlices) {
          const p = parseTranslateXY(el);
          const w = estimatePieTextWidth(el.textContent ?? '', 17);
          const h = 19;
          const anchor = (el as SVGElement).style.textAnchor;
          const sx1 = 225 + pieTr.x + (anchor === 'end' ? p.x - w : p.x);
          const sx2 = sx1 + w;
          const sy1 = 225 + pieTr.y + p.y - h / 2;
          const sy2 = sy1 + h;
          expect(sx1).toBeGreaterThanOrEqual(vbX - 0.5);
          expect(sx2).toBeLessThanOrEqual(vbX + vbW + 0.5);
          expect(sy1).toBeGreaterThanOrEqual(vbY - 0.5);
          expect(sy2).toBeLessThanOrEqual(vbY + vbH + 0.5);
          if (pos !== 'center') {
            for (const lb of legendBoxes) {
              const ix = Math.min(sx2, lb.x2) - Math.max(sx1, lb.x1);
              const iy = Math.min(sy2, lb.y2) - Math.max(sy1, lb.y1);
              expect(ix > 0.5 && iy > 0.5).toBe(false);
            }
          }
        }
      }

      // 18- and 19-slice (as well as 24-slice) equal-value pies (calloutBounds === null) in
      // right/left/center modes: tall side legends rise above defaultTitleY (-200) starting at N=18,
      // so title must shift above legend row 0 without overlapping!
      for (const sliceCount of [18, 19, 24]) {
        const equalRows = Array.from(
          { length: sliceCount },
          (_, i) => `    "Item ${i + 1}" : 10`
        ).join('\n');
        for (const pos of ['right', 'left', 'center'] as const) {
          setConfig({ pie: { legendPosition: pos } });
          const tallSvg = await renderPie(
            `pie-tall-legend-${sliceCount}-${pos}`,
            `pie\n    title 2026年超长图例业务分项全量分布明细总览\n${equalRows}`
          );
          const [, tallVbY, , tallVbH] = parseViewBox(tallSvg);
          expect(tallVbY).toBeLessThan(0);
          expect(tallVbH).toBeGreaterThanOrEqual(450);
          const titleEl = tallSvg.querySelector('text.pieTitleText')!;
          const titleBottomGroupY = Number(titleEl.getAttribute('y')) + 4;
          const firstLegendTr = parseTranslateXY(tallSvg.querySelector('g.legend')!);
          expect(titleBottomGroupY).toBeLessThan(firstLegendTr.y);
        }
      }

      // Long CJK legend in 'top' | 'bottom' | 'center' modes must NOT clip off left/right of viewBox
      for (const pos of ['top', 'bottom', 'center'] as const) {
        setConfig({ pie: { legendPosition: pos } });
        const wideLegSvg = await renderPie(
          `pie-wide-legend-${pos}`,
          `pie showData
    title 短标题
    "华东大区跨境电商全链路履约中心核心仓配业务明细" : 60
    "华南保税仓智能分拣与干线直发业务明细" : 40`
        );
        const [vbX, , vbW] = parseViewBox(wideLegSvg);
        for (const lg of wideLegSvg.querySelectorAll('g.legend')) {
          const ltr = parseTranslateXY(lg);
          const lTextW = estimatePieTextWidth(lg.querySelector('text')?.textContent ?? '', 17);
          const leftSvg = 225 + ltr.x;
          const rightSvg = 225 + ltr.x + 22 + lTextW;
          expect(leftSvg).toBeGreaterThanOrEqual(vbX + 4);
          expect(rightSvg).toBeLessThanOrEqual(vbX + vbW - 4);
        }
      }
    } finally {
      restore();
    }
  });

  it('guards empty pie data (-Infinity viewBox bug), getBBox throws, NaN bboxes, and invalid solver inputs', async () => {
    setConfig({});
    // Empty pie and zero-sum pie must NEVER produce -Infinity or NaN in viewBox
    const emptySvg = await renderPie('pie-empty', `pie title Empty Chart`);
    const vb = emptySvg.getAttribute('viewBox') ?? '';
    expect(vb).not.toContain('Infinity');
    expect(vb).not.toContain('NaN');

    const zeroSumSvg = await renderPie(
      'pie-zero-sum',
      `pie title Zero Sum\n    "A" : 0\n    "B" : 0`
    );
    const zeroVb = zeroSumSvg.getAttribute('viewBox') ?? '';
    expect(zeroVb).not.toContain('Infinity');
    expect(zeroVb).not.toContain('NaN');

    const restoreThrow = installPieMeasurementMock({ throwError: true });
    try {
      setConfig({});
      const throwSvg = await renderPie(
        'pie-throw',
        `pie title Throw Guard\n    "A" : 60\n    "B" : 40`
      );
      expect(throwSvg.getAttribute('viewBox') ?? '').not.toContain('NaN');
    } finally {
      restoreThrow();
    }

    const restoreNaN = installPieMeasurementMock({ forceNaN: true });
    try {
      setConfig({});
      const nanSvg = await renderPie('pie-nan', `pie title NaN Guard\n    "A" : 60\n    "B" : 40`);
      expect(nanSvg.getAttribute('viewBox') ?? '').not.toContain('NaN');
    } finally {
      restoreNaN();
    }

    // Direct solver guards: invalid radius, single slice, non-finite & 1e308 overflow inputs
    expect(resolvePieSliceLabels([], 185).anyMoved).toBe(false);
    expect(
      resolvePieSliceLabels(
        [
          {
            startAngle: 0,
            endAngle: 1,
            defaultX: Number.NaN,
            defaultY: 0,
            bboxX: -10,
            bboxY: -10,
            labelW: 24,
            labelH: 18,
          },
          {
            startAngle: 1,
            endAngle: 2,
            defaultX: 10,
            defaultY: 0,
            bboxX: -10,
            bboxY: -10,
            labelW: 24,
            labelH: 18,
          },
        ],
        Number.NaN
      ).anyMoved
    ).toBe(false);

    const overflowRes = resolvePieSliceLabels(
      [
        {
          startAngle: 1e308,
          endAngle: 1e308,
          defaultX: 1e308,
          defaultY: 0,
          bboxX: 1e308,
          bboxY: 0,
          labelW: 24,
          labelH: 18,
        },
        {
          startAngle: 0,
          endAngle: 0.05,
          defaultX: 0,
          defaultY: -130,
          bboxX: -12,
          bboxY: -14,
          labelW: 24,
          labelH: 18,
        },
        {
          startAngle: 0.05,
          endAngle: 0.1,
          defaultX: 6,
          defaultY: -130,
          bboxX: -12,
          bboxY: -14,
          labelW: 24,
          labelH: 18,
        },
      ],
      1e200
    );
    for (const p of overflowRes.placements) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
    }
  });

  it('guarantees zero overlaps across 12-o-clock and 3-o-clock equators and scales cleanly on 500 slices in O(N log N)', () => {
    // Cluster straddling 12 o'clock (355..5 deg) AND 3 o'clock equator (85..95 deg)
    const r = 185;
    const makeSlice = (degStart: number, degEnd: number): PieSliceLabelInput => {
      const a0 = (degStart * Math.PI) / 180;
      const a1 = (degEnd * Math.PI) / 180;
      const mid = (a0 + a1) / 2;
      const cx = r * 0.75 * Math.sin(mid);
      const cy = -r * 0.75 * Math.cos(mid);
      return {
        startAngle: a0,
        endAngle: a1,
        defaultX: cx,
        defaultY: cy,
        bboxX: -13,
        bboxY: -14,
        labelW: 26,
        labelH: 18,
      };
    };

    const straddleSlices = [
      makeSlice(352, 356),
      makeSlice(356, 360),
      makeSlice(0, 4),
      makeSlice(4, 8),
      makeSlice(84, 88),
      makeSlice(88, 92),
      makeSlice(92, 96),
      makeSlice(176, 180),
      makeSlice(180, 184),
    ];
    const straddleRes = resolvePieSliceLabels(straddleSlices, r);
    expect(straddleRes.anyMoved).toBe(true);
    const placed = straddleRes.placements
      .filter((p) => p.moved && p.calloutBox)
      .map((p) => p.calloutBox!);
    expect(placed).toHaveLength(straddleSlices.length);
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        const ix = Math.min(placed[i].x2, placed[j].x2) - Math.max(placed[i].x1, placed[j].x1);
        const iy = Math.min(placed[i].y2, placed[j].y2) - Math.max(placed[i].y1, placed[j].y1);
        expect(ix > 0.1 && iy > 0.1).toBe(false);
      }
    }

    // P1-1: Right-side 12-o'clock boundary slice in [2pi - 1e-9, 2pi] (sinA >= -1e-9)
    // must sort at the very TOP of rightItems (smallest y), never below 0.05..0.10 slices.
    const twoPi = Math.PI * 2;
    const noonBoundarySlices: PieSliceLabelInput[] = [
      {
        startAngle: twoPi - 1e-9,
        endAngle: twoPi,
        defaultX: 0,
        defaultY: -r * 0.75,
        bboxX: -13,
        bboxY: -14,
        labelW: 26,
        labelH: 18,
      },
      {
        startAngle: 0,
        endAngle: 0.05,
        defaultX: r * 0.75 * Math.sin(0.025),
        defaultY: -r * 0.75 * Math.cos(0.025),
        bboxX: -13,
        bboxY: -14,
        labelW: 26,
        labelH: 18,
      },
      {
        startAngle: 0.05,
        endAngle: 0.1,
        defaultX: r * 0.75 * Math.sin(0.075),
        defaultY: -r * 0.75 * Math.cos(0.075),
        bboxX: -13,
        bboxY: -14,
        labelW: 26,
        labelH: 18,
      },
    ];
    const noonRes = resolvePieSliceLabels(noonBoundarySlices, r);
    expect(noonRes.placements[0].moved).toBe(true);
    expect(noonRes.placements[1].moved).toBe(true);
    expect(noonRes.placements[2].moved).toBe(true);
    expect(noonRes.placements[0].y).toBeLessThan(noonRes.placements[1].y);
    expect(noonRes.placements[1].y).toBeLessThan(noonRes.placements[2].y);

    // 500-slice dense scale benchmark (< 50ms)
    const manySlices: PieSliceLabelInput[] = Array.from({ length: 500 }, (_, i) =>
      makeSlice((i * 360) / 500, ((i + 1) * 360) / 500)
    );
    const t0 = performance.now();
    const manyRes = resolvePieSliceLabels(manySlices, r);
    const elapsedMs = performance.now() - t0;
    expect(manyRes.anyMoved).toBe(true);
    expect(elapsedMs).toBeLessThan(50);

    // Worst-case 1,000 completely coincident slices at (0, 0) must stay strict O(N log N) (< 80ms)
    const coincidentSlices: PieSliceLabelInput[] = Array.from({ length: 1000 }, (_, i) => ({
      startAngle: (i * Math.PI * 2) / 1000,
      endAngle: ((i + 1) * Math.PI * 2) / 1000,
      defaultX: 0,
      defaultY: 0,
      bboxX: -13,
      bboxY: -14,
      labelW: 26,
      labelH: 18,
    }));
    const tCoinc = performance.now();
    const coincRes = resolvePieSliceLabels(coincidentSlices, r);
    expect(coincRes.anyMoved).toBe(true);
    expect(coincRes.placements.every((p) => p.moved)).toBe(true);
    expect(performance.now() - tCoinc).toBeLessThan(80);
  });
});
