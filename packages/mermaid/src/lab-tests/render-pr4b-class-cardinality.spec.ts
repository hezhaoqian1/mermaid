import { describe, expect, it } from 'vitest';
import { select } from 'd3';
import utils from '../utils.js';
import type { Point } from '../types.js';
import type { Edge } from '../rendering-util/types.js';
import { terminalLabelTranslate } from '../rendering-util/layout-algorithms/common/index.js';
import {
  clear as clearEdges,
  edgeLabels,
  positionEdgeLabel,
  terminalLabels,
} from '../rendering-util/rendering-elements/edges.js';

function segmentIntersectsBox(
  a: Point,
  b: Point,
  box: { x: number; y: number; width: number; height: number },
  pad = 0
): boolean {
  const minX = box.x - box.width / 2 - pad;
  const maxX = box.x + box.width / 2 + pad;
  const minY = box.y - box.height / 2 - pad;
  const maxY = box.y + box.height / 2 + pad;

  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;

  const clip = (p: number, q: number): boolean => {
    if (p === 0) {
      return q >= 0;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) {
        return false;
      }
      if (r > t0) {
        t0 = r;
      }
    } else {
      if (r < t0) {
        return false;
      }
      if (r < t1) {
        t1 = r;
      }
    }
    return true;
  };

  return (
    clip(-dx, a.x - minX) && clip(dx, maxX - a.x) && clip(-dy, a.y - minY) && clip(dy, maxY - a.y)
  );
}

function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
): boolean {
  return (
    Math.abs(a.x - b.x) < (a.width + b.width) / 2 && Math.abs(a.y - b.y) < (a.height + b.height) / 2
  );
}

describe('PR #R4B — Short-Edge (<35px) Crash Guard & Wide CJK Cardinality Clearance', () => {
  describe('1. Short-edge and degenerate polyline crash protection', () => {
    it('never throws in calcTerminalLabelPosition across 0px..100px edges, duplicate/NaN points, and invalid marker sizes', () => {
      const positions = ['start_left', 'start_right', 'end_left', 'end_right'] as const;
      const lengths = [0, 0.5, 1, 5, 15, 20, 34, 35, 50, 100];

      for (const len of lengths) {
        const path: Point[] = [
          { x: 100, y: 0 },
          { x: 100, y: len },
        ];
        for (const markerSize of [0, 10, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
          for (const pos of positions) {
            const pt = utils.calcTerminalLabelPosition(markerSize, pos, path, {
              width: 90,
              height: 20,
            });
            expect(Number.isFinite(pt.x)).toBe(true);
            expect(Number.isFinite(pt.y)).toBe(true);
          }
        }
      }

      // Degenerate inputs: empty, single-point (valid, non-finite, nullish), duplicate points, non-finite coordinates
      const degeneratePaths: Point[][] = [
        [],
        [{ x: 42, y: 18 }],
        [{ x: Number.NaN, y: 0 }],
        [{ x: Number.POSITIVE_INFINITY, y: 10 }],
        [undefined as unknown as Point],
        [
          { x: 10, y: 20 },
          { x: 10, y: 20 },
          { x: 10, y: 20 },
        ],
        [
          { x: Number.NaN, y: 0 },
          { x: 10, y: Number.POSITIVE_INFINITY },
        ],
        [
          { x: 10, y: 0 },
          { x: Number.NaN, y: 5 },
          { x: 10, y: 18 },
        ],
      ];

      for (const path of degeneratePaths) {
        for (const pos of positions) {
          const pt = utils.calcTerminalLabelPosition(10, pos, path);
          expect(Number.isFinite(pt.x)).toBe(true);
          expect(Number.isFinite(pt.y)).toBe(true);
        }
        const card = utils.calcCardinalityPosition(true, path, path[0] ?? { x: 0, y: 0 });
        expect(Number.isFinite(card.x)).toBe(true);
        expect(Number.isFinite(card.y)).toBe(true);
      }

      // Single-point non-finite/nullish inputs specifically fall back to { x: 0, y: 0 }
      expect(utils.calcTerminalLabelPosition(0, 'start_right', [{ x: Number.NaN, y: 0 }])).toEqual({
        x: 0,
        y: 0,
      });
      expect(
        utils.calcCardinalityPosition(true, [{ x: Number.POSITIVE_INFINITY, y: 10 }], {
          x: 0,
          y: 0,
        })
      ).toEqual({ x: 0, y: 0 });
    });

    it('keeps short-edge (20px) cardinality labels inside the gap between node borders and off the stroke', () => {
      const shortPath: Point[] = [
        { x: 100, y: 0 },
        { x: 100, y: 20 },
      ];
      const startSize = { width: 86, height: 18 };
      const endSize = { width: 120, height: 18 };

      const startPos = utils.calcTerminalLabelPosition(0, 'start_right', shortPath, startSize);
      const endPos = utils.calcTerminalLabelPosition(10, 'end_left', shortPath, endSize);

      // Opposite sides of vertical stroke x=100 with >= 6px clearance
      expect(startPos.x + startSize.width / 2).toBeLessThanOrEqual(100 - 6 + 0.01);
      expect(endPos.x - endSize.width / 2).toBeGreaterThanOrEqual(100 + 6 - 0.01);

      // Vertically lifted away from y=0 and y=20 node borders
      expect(startPos.y - startSize.height / 2).toBeGreaterThanOrEqual(0);
      expect(startPos.y + startSize.height / 2).toBeLessThanOrEqual(20);
      expect(endPos.y - endSize.height / 2).toBeGreaterThanOrEqual(0);
      expect(endPos.y + endSize.height / 2).toBeLessThanOrEqual(20);

      // No collision between the two opposing cardinality labels
      expect(boxesOverlap({ ...startPos, ...startSize }, { ...endPos, ...endSize })).toBe(false);
    });
  });

  describe('2. Wide CJK cardinality clearance from straight, diagonal, curved edges & center labels', () => {
    it('places wide CJK cardinality labels clear of vertical, horizontal, diagonal, and curved edge paths', () => {
      const wideSize = { width: 132, height: 22 };
      const cases: { name: string; path: Point[] }[] = [
        {
          name: 'vertical',
          path: [
            { x: 200, y: 0 },
            { x: 200, y: 90 },
          ],
        },
        {
          name: 'horizontal',
          path: [
            { x: 0, y: 120 },
            { x: 160, y: 120 },
          ],
        },
        {
          name: 'diagonal',
          path: [
            { x: 0, y: 0 },
            { x: 120, y: 90 },
          ],
        },
        {
          name: 'elbow-curve',
          path: [
            { x: 200, y: 0 },
            { x: 200, y: 30 },
            { x: 260, y: 60 },
            { x: 260, y: 120 },
          ],
        },
      ];

      for (const { path } of cases) {
        for (const pos of ['start_left', 'start_right', 'end_left', 'end_right'] as const) {
          const marker = pos.startsWith('end') ? 10 : 0;
          const pt = utils.calcTerminalLabelPosition(marker, pos, path, wideSize);
          const box = { x: pt.x, y: pt.y, width: wideSize.width, height: wideSize.height };
          for (let i = 0; i < path.length - 1; i++) {
            expect(segmentIntersectsBox(path[i], path[i + 1], box, 0)).toBe(false);
          }
        }
      }
    });

    it('pushes wide CJK cardinality clear of an overlapping center edge label without crossing back onto the edge', () => {
      const path: Point[] = [
        { x: 150, y: 0 },
        { x: 150, y: 60 },
      ];
      const termSize = { width: 110, height: 22 };
      const centerLabel = { x: 150, y: 30, width: 120, height: 26 };

      const startPt = utils.calcTerminalLabelPosition(
        0,
        'start_right',
        path,
        termSize,
        centerLabel
      );
      const endPt = utils.calcTerminalLabelPosition(10, 'end_left', path, termSize, centerLabel);

      const startBox = { ...startPt, ...termSize };
      const endBox = { ...endPt, ...termSize };

      expect(boxesOverlap(startBox, centerLabel)).toBe(false);
      expect(boxesOverlap(endBox, centerLabel)).toBe(false);
      expect(segmentIntersectsBox(path[0], path[1], startBox, 0)).toBe(false);
      expect(segmentIntersectsBox(path[0], path[1], endBox, 0)).toBe(false);
    });

    it('bounds perpendicular nudge on long orthogonal dogleg edges instead of teleporting across the canvas', () => {
      const dogleg: Point[] = [
        { x: 100, y: 0 },
        { x: 100, y: 30 },
        { x: 500, y: 30 },
        { x: 500, y: 100 },
      ];
      const pt = utils.calcTerminalLabelPosition(0, 'start_left', dogleg, {
        width: 100,
        height: 40,
      });
      // Initial normal offset is x = 100 + 50 + 6 = 156; must stay anchored near start segment (not 486+)
      expect(pt.x).toBeGreaterThanOrEqual(155);
      expect(pt.x).toBeLessThanOrEqual(240);
      expect(pt.y).toBeCloseTo(12.5, 5);
    });

    it('preserves exact legacy offset for narrow ASCII "1" labels and callers omitting labelSize', () => {
      const longVertical: Point[] = [
        { x: 100, y: 0 },
        { x: 100, y: 120 },
      ];
      const legacyStart = utils.calcTerminalLabelPosition(0, 'start_right', longVertical);
      expect(legacyStart.x).toBeCloseTo(90, 5);
      expect(legacyStart.y).toBeCloseTo(12.5, 5);

      // Narrow "1" (width 8 -> halfProj 4; 4 + 6 = 10 === baseD) keeps zero horizontal drift
      const narrowStart = utils.calcTerminalLabelPosition(0, 'start_right', longVertical, {
        width: 8,
        height: 16,
      });
      expect(narrowStart.x).toBeCloseTo(90, 5);
      expect(narrowStart.y).toBeCloseTo(12.5, 5);
    });
  });

  describe('3. Unified common/index.ts & edges.js terminalLabelSizes + centerLabel wiring', () => {
    it('forwards terminalLabelSizes and centerLabel through terminalLabelTranslate while preserving ELK terminalLabelCenters', () => {
      const path: Point[] = [
        { x: 100, y: 0 },
        { x: 100, y: 80 },
      ];
      const edge = {
        id: 'L_Order_OrderItem_0',
        arrowTypeStart: '',
        arrowTypeEnd: 'arrow_point',
        terminalLabelSizes: {
          startRight: { width: 96, height: 20 },
          endLeft: { width: 124, height: 20 },
        },
      } as unknown as Edge;
      const centerLabel = { x: 100, y: 40, width: 40, height: 24 };

      const startPos = terminalLabelTranslate(edge, 'startRight', path, centerLabel);
      const endPos = terminalLabelTranslate(edge, 'endLeft', path, centerLabel);

      expect((startPos.x ?? 0) + 96 / 2).toBeLessThanOrEqual(100 - 6 + 0.01);
      expect((endPos.x ?? 0) - 124 / 2).toBeGreaterThanOrEqual(100 + 6 - 0.01);

      // When ELK provides precomputed terminalLabelCenters, terminalLabelTranslate returns it verbatim
      const elkEdge = {
        ...edge,
        terminalLabelCenters: {
          startRight: { x: 42, y: 17 },
        },
      } as unknown as Edge;
      expect(terminalLabelTranslate(elkEdge, 'startRight', path, centerLabel)).toEqual({
        x: 42,
        y: 17,
      });
    });

    it('positions all four terminal label slots safely in positionEdgeLabel on short edges', () => {
      clearEdges();
      try {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        const makeGroup = () =>
          select(svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'g')));
        const edgeId = 'L_A_B_0';
        edgeLabels.set(edgeId, makeGroup());
        const slots = {
          startLeft: makeGroup(),
          startRight: makeGroup(),
          endLeft: makeGroup(),
          endRight: makeGroup(),
        };
        terminalLabels.set(edgeId, slots);

        const edge = {
          id: edgeId,
          label: '包含',
          x: 100,
          y: 10,
          width: 36,
          height: 20,
          arrowTypeStart: '',
          arrowTypeEnd: 'arrow_point',
          startLabelLeft: '1',
          startLabelRight: '1 (唯一订单)',
          endLabelLeft: '0..* (多个订单明细)',
          endLabelRight: 'N',
          terminalLabelSizes: {
            startLeft: { width: 12, height: 18 },
            startRight: { width: 88, height: 18 },
            endLeft: { width: 124, height: 18 },
            endRight: { width: 14, height: 18 },
          },
        };
        const paths = {
          originalPath: [
            { x: 100, y: 0 },
            { x: 100, y: 20 },
          ],
        };

        expect(() => positionEdgeLabel(edge, paths)).not.toThrow();
        for (const group of Object.values(slots)) {
          const transform = group.attr('transform') ?? '';
          expect(transform).toMatch(/^translate\([\d.-]+, [\d.-]+\)$/);
          expect(transform).not.toContain('NaN');
        }
      } finally {
        clearEdges();
      }
    });
  });
});
