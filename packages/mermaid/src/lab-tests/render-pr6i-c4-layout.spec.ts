import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reset, setConfig } from '../config.js';
import { diagram as c4Diagram } from '../diagrams/c4/c4Diagram.js';
import {
  computeC4RelWrapLimit,
  computeC4ViewBox,
  computeRelCurvePoint,
  estimateC4TextWidth,
  resolveC4RelLabelPlacements,
  wrapC4TextLines,
  type C4RectBox,
} from '../diagrams/c4/c4Layout.js';
import type { Diagram } from '../Diagram.js';

function installC4SvgBBoxMock() {
  const proto = SVGElement.prototype as unknown as Record<string, unknown>;
  const prevBBox = Object.getOwnPropertyDescriptor(proto, 'getBBox');
  const prevTextLen = Object.getOwnPropertyDescriptor(proto, 'getComputedTextLength');

  Object.defineProperty(proto, 'getComputedTextLength', {
    configurable: true,
    writable: true,
    value: function (this: SVGElement) {
      const fs = Number.parseFloat(this.style.fontSize || this.getAttribute('font-size') || '14');
      const fontSize = Number.isFinite(fs) && fs > 0 ? fs : 14;
      return estimateC4TextWidth(this.textContent ?? '', fontSize);
    },
  });

  Object.defineProperty(proto, 'getBBox', {
    configurable: true,
    writable: true,
    value: function (this: SVGElement) {
      const tag = this.tagName.toLowerCase();
      if (tag === 'text') {
        const fs = Number.parseFloat(this.style.fontSize || this.getAttribute('font-size') || '14');
        const fontSize = Number.isFinite(fs) && fs > 0 ? fs : 14;
        const tspans = [...this.querySelectorAll('tspan')];
        const width =
          tspans.length > 0
            ? Math.max(...tspans.map((t) => estimateC4TextWidth(t.textContent ?? '', fontSize)))
            : estimateC4TextWidth(this.textContent ?? '', fontSize);
        const height =
          tspans.length > 0 ? tspans.length * Math.round(fontSize * 1.25) : fontSize * 1.25;
        return { x: 0, y: 0, width, height };
      }
      if (tag === 'g') {
        return { x: -108, y: -60, width: 216, height: 120 };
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
    if (prevTextLen) {
      Object.defineProperty(proto, 'getComputedTextLength', prevTextLen);
    } else {
      delete proto.getComputedTextLength;
    }
  };
}

async function renderC4(id: string, source: string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('id', id);
  document.body.appendChild(svg);

  const parser = c4Diagram.parser as unknown as {
    yy: unknown;
    parse: (src: string) => unknown;
  };
  parser.yy = c4Diagram.db;
  c4Diagram.db.clear?.();
  await parser.parse(source);
  await c4Diagram.renderer.draw(source, id, '1.0', {
    db: c4Diagram.db,
  } as unknown as Diagram);
  return svg;
}

function boxesOverlap(a: C4RectBox, b: C4RectBox, tol = 0.5): boolean {
  return (
    Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1) > tol &&
    Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) > tol
  );
}

describe('PR #R6I C4Context / C4Container rel label placement, CJK wrapping & centered viewBox', () => {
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

  it('wraps CJK relationship labels cleanly for short horizontal corridors without hyphens or leading punctuation', () => {
    const horizontalLimit = computeC4RelWrapLimit({ x: 336, y: 560 }, { x: 436, y: 560 });
    expect(horizontalLimit).toBe(88);

    const lines = wrapC4TextLines('发起多币种扣款授权与风控校验', 12, horizontalLimit);
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(lines.join('')).toBe('发起多币种扣款授权与风控校验');
    for (const line of lines) {
      expect(line).not.toContain('-');
      expect(estimateC4TextWidth(line, 12)).toBeLessThanOrEqual(horizontalLimit + 0.5);
    }

    const punctLines = wrapC4TextLines('跨境订单校验（含反欺诈），实时落库', 12, 100);
    expect(punctLines.length).toBeGreaterThanOrEqual(2);
    for (const line of punctLines) {
      expect(line.startsWith('）')).toBe(false);
      expect(line.startsWith('，')).toBe(false);
      expect(line.endsWith('（')).toBe(false);
      expect(estimateC4TextWidth(line, 12)).toBeLessThanOrEqual(100 + 0.5);
    }

    // Diagonal long edges keep a roomy 180px limit
    expect(computeC4RelWrapLimit({ x: 200, y: 200 }, { x: 260, y: 500 })).toBe(180);

    // Quadratic Bezier curve point matches svgDraw.ts control point (startX + dx/4, startY + dy/2)
    const pt = computeRelCurvePoint({ x: 100, y: 500 }, { x: 500, y: 100 }, true, 0.5);
    expect(pt.x).toBe(250);
    expect(pt.y).toBe(300);
  });

  it('places horizontal and cross-boundary rel labels collision-free and respects manual offsets', () => {
    const shapeBoxes: C4RectBox[] = [
      { x1: 120, y1: 120, x2: 336, y2: 240 }, // buyer
      { x1: 120, y1: 480, x2: 336, y2: 600 }, // order
      { x1: 436, y1: 480, x2: 652, y2: 600 }, // pay
    ];
    const boundaryHeaders: C4RectBox[] = [{ x1: 270, y1: 380, x2: 500, y2: 430 }];
    const boundaryTopBorders: C4RectBox[] = [{ x1: 80, y1: 376, x2: 690, y2: 384 }];

    const placements = resolveC4RelLabelPlacements(
      [
        // Cross-boundary edge whose t=0.5 hits the boundary header / top border
        {
          start: { x: 228, y: 240 },
          end: { x: 228, y: 480 },
          curved: false,
          labelW: 168,
          labelH: 14,
          technW: 78,
          technH: 14,
          manualOffsetX: 0,
          manualOffsetY: 0,
        },
        // Short 100px horizontal edge between order & pay
        {
          start: { x: 336, y: 540 },
          end: { x: 436, y: 540 },
          curved: true,
          labelW: 84,
          labelH: 27,
          technW: 40,
          technH: 14,
          manualOffsetX: 0,
          manualOffsetY: 0,
        },
        // Manual offset override must be preserved verbatim
        {
          start: { x: 336, y: 540 },
          end: { x: 436, y: 540 },
          curved: true,
          labelW: 80,
          labelH: 14,
          technW: 0,
          technH: 0,
          manualOffsetX: 42,
          manualOffsetY: -30,
        },
      ],
      shapeBoxes,
      boundaryHeaders,
      boundaryTopBorders
    );

    // Rel 0 avoids all shapes, boundary header, and top dashed border
    for (const s of shapeBoxes) {
      expect(boxesOverlap(placements[0].box, s)).toBe(false);
    }
    expect(boxesOverlap(placements[0].box, boundaryHeaders[0])).toBe(false);
    expect(boxesOverlap(placements[0].box, boundaryTopBorders[0])).toBe(false);

    // Rel 1 stays centered inside [336, 436] gap, strictly above arrow (y=540), zero shape overlap!
    expect(placements[1].box.x1).toBeGreaterThanOrEqual(336);
    expect(placements[1].box.x2).toBeLessThanOrEqual(436);
    expect(placements[1].box.y2).toBeLessThan(540);
    for (const s of shapeBoxes) {
      expect(boxesOverlap(placements[1].box, s)).toBe(false);
    }
    expect(placements[1].technCenterY).toBeGreaterThan(placements[1].labelCenterY + 14);

    // Rel 2 honors manual offset relative to true Bezier midpoint
    const mid2 = computeRelCurvePoint({ x: 336, y: 540 }, { x: 436, y: 540 }, true, 0.5);
    expect(placements[2].cx).toBeCloseTo(mid2.x + 42, 1);
    expect(placements[2].labelCenterY).toBeCloseTo(mid2.y - 30, 1);
  });

  it('centers title over content, eliminates excess top whitespace, and expands viewBox for wide titles', () => {
    const vb = computeC4ViewBox({
      contentBoxes: [
        { x1: 100, y1: 150, x2: 316, y2: 270 },
        { x1: 416, y1: 150, x2: 632, y2: 270 },
      ],
      hasTitle: true,
      titleWidth: 300,
      marginX: 50,
      marginY: 20,
      fallbackWidth: 700,
      fallbackHeight: 400,
    });
    expect(vb.titleX).toBe(366);
    expect(vb.titleY).toBe(118);
    expect(150 - vb.titleY).toBe(32);
    expect(vb.minY).toBe(90);

    // Ultra-wide title expands minX / maxX symmetrically without clipping
    const wideVb = computeC4ViewBox({
      contentBoxes: [{ x1: 200, y1: 150, x2: 400, y2: 270 }],
      hasTitle: true,
      titleWidth: 800,
      marginX: 50,
      marginY: 20,
      fallbackWidth: 400,
      fallbackHeight: 300,
    });
    expect(wideVb.titleX - 400).toBeGreaterThanOrEqual(wideVb.minX + 16);
    expect(wideVb.titleX + 400).toBeLessThanOrEqual(wideVb.minX + wideVb.width - 16);
  });

  it('renders C4Context in DOM with centered title, non-shifted rel labels, and NaN-free geometry', async () => {
    const restore = installC4SvgBBoxMock();
    try {
      setConfig({});
      const svg = await renderC4(
        'c4-dom-test',
        `C4Context
    title 跨境电商履约中台核心系统上下文架构图
    Person(buyer, "海外终端消费者", "发起跨境购物")
    System_Boundary(b1, "跨境电商履约核心平台边界") {
      System(order, "分布式订单与库存中心", "高并发下单")
      System(pay, "多通道支付与风控清算引擎", "实时风控")
    }
    Rel(buyer, order, "提交跨境下单与查询履约进度", "HTTPS/JSON")
    Rel(order, pay, "发起多币种扣款授权与风控校验", "gRPC")`
      );

      expect(svg.outerHTML).not.toContain('NaN');

      // Title is horizontally centered using text-anchor="middle"
      const titleEl = [...svg.children].find((el) => el.tagName.toLowerCase() === 'text')!;
      expect(titleEl).toBeTruthy();
      expect(titleEl.getAttribute('text-anchor')).toBe('middle');
      const vb = (svg.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
      const vbCenterX = vb[0] + vb[2] / 2;
      expect(Math.abs(Number(titleEl.getAttribute('x')) - vbCenterX)).toBeLessThanOrEqual(2);

      // Horizontal rel label wraps into >= 2 <text> lines centered between order & pay (not shifted +width/2 right!)
      const relsGroup = [...svg.children].find(
        (el) =>
          el.tagName.toLowerCase() === 'g' &&
          el.querySelector('line[marker-end], path[marker-end]') !== null
      )!;
      const relTexts = [...relsGroup.querySelectorAll('text')].map((t) => t.textContent ?? '');
      expect(relTexts.some((t) => t.includes('[gRPC]'))).toBe(true);
      expect(relTexts.some((t) => t.includes('[HTTPS/JSON]'))).toBe(true);
      // Wrapped horizontal label splits via <br/> into multiple <text> lines instead of 1 overflowing line
      expect(relTexts.includes('发起多币种扣款授权与风控校验')).toBe(false);
      expect(relTexts.length).toBeGreaterThanOrEqual(4);

      // Shape-free C4Context (title only) exercises empty contentBoxes fallback cleanly without NaN
      const svgEmpty = await renderC4('c4-empty-dom', 'C4Context\n  title 空图校验\n');
      expect(svgEmpty.outerHTML).not.toContain('NaN');
    } finally {
      restore();
    }
  });
});
