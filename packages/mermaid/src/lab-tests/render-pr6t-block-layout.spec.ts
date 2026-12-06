import { afterEach, describe, expect, it, vi } from 'vitest';
import * as diagramAPI from '../diagram-api/diagramAPI.js';
import { addDetector } from '../diagram-api/detectType.js';
import { Diagram } from '../Diagram.js';
import type { BlockDB } from '../diagrams/block/blockDB.js';
import blockDetector from '../diagrams/block/blockDetector.js';
import {
  computeBlockEdgeMidpoint,
  computeBlockGridPlacements,
  computeNaturalUnitColumnWidth,
  computePerRowHeights,
  computeSpannedChildWidth,
  computeUnitColumnWidth,
  distributeExtraHeightAcrossRows,
} from '../diagrams/block/blockLayout.js';
import blockRenderer from '../diagrams/block/blockRenderer.js';
import type { Block } from '../diagrams/block/blockTypes.js';
import { layout } from '../diagrams/block/layout.js';
import { ensureNodeFromSelector, jsdomIt } from '../tests/util.js';

const { id: detectorId, detector, loader } = blockDetector;
addDetector(detectorId, detector, loader);

function createMockDb(root: Block): BlockDB {
  return {
    getBlock: (id: string) => (id === 'root' ? root : undefined),
  } as unknown as BlockDB;
}

describe('PR #R6T block-beta pure layout helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('computes exact grid column/row counts for widthInColumns spans without phantom rows', () => {
    const row3: Block[] = [
      { id: 'gw', type: 'square', widthInColumns: 2, children: [] },
      { id: 'auth', type: 'square', widthInColumns: 1, children: [] },
    ];
    const grid3 = computeBlockGridPlacements(row3, 3);
    expect(grid3.columnCount).toBe(3);
    expect(grid3.rowCount).toBe(1);
    expect(grid3.placements).toEqual([
      { index: 0, px: 0, py: 0, span: 2 },
      { index: 1, px: 2, py: 0, span: 1 },
    ]);

    const autoGrid = computeBlockGridPlacements(row3, -1);
    expect(autoGrid.columnCount).toBe(3);
    expect(autoGrid.rowCount).toBe(1);

    // Overflowing span in remaining slot is clamped so it never stabs outside the right wall
    const overflowing: Block[] = [
      { id: 'a', type: 'square', widthInColumns: 2, children: [] },
      { id: 'b', type: 'square', widthInColumns: 2, children: [] },
    ];
    const clampedGrid = computeBlockGridPlacements(overflowing, 3);
    expect(clampedGrid.columnCount).toBe(3);
    expect(clampedGrid.rowCount).toBe(1);
    expect(clampedGrid.placements[1]).toEqual({ index: 1, px: 2, py: 0, span: 1 });

    expect(() => computeBlockGridPlacements(row3, 0)).toThrow('Columns must be an integer !== 0.');
    expect(() => computeBlockGridPlacements(row3, 1.5)).toThrow(
      'Columns must be an integer !== 0.'
    );
  });

  it('satisfies exact row width identity when distributing width across spanned children', () => {
    const padding = 8;
    const compositeWidth = 620;
    const unit = computeUnitColumnWidth(compositeWidth, 4, padding);
    const w2 = computeSpannedChildWidth(unit, 2, padding);
    const w1 = computeSpannedChildWidth(unit, 1, padding);
    expect(w2 / w1).toBeGreaterThan(2);
    // Exact sum: outer left + w2 + gap + w1 + gap + w1 + outer right === compositeWidth
    expect(padding + w2 + padding + w1 + padding + w1 + padding).toBeCloseTo(compositeWidth, 6);

    const naturalUnit = computeNaturalUnitColumnWidth(
      [
        {
          id: 'wide',
          type: 'square',
          widthInColumns: 2,
          children: [],
          size: { width: 248, height: 40, x: 0, y: 0 },
        },
        {
          id: 'unit',
          type: 'square',
          widthInColumns: 1,
          children: [],
          size: { width: 100, height: 40, x: 0, y: 0 },
        },
      ],
      [
        { index: 0, px: 0, py: 0, span: 2 },
        { index: 1, px: 2, py: 0, span: 1 },
      ],
      padding
    );
    expect(naturalUnit).toBe(120);
  });

  it('computes independent per-row heights, compact space rows, and never crushes rows', () => {
    const children: Block[] = [
      {
        id: 'banner',
        type: 'composite',
        widthInColumns: 3,
        children: [],
        size: { width: 300, height: 56, x: 0, y: 0 },
      },
      {
        id: 'gap',
        type: 'space',
        widthInColumns: 3,
        children: [],
        size: { width: 0, height: 0, x: 0, y: 0 },
      },
      {
        id: 'tall',
        type: 'composite',
        widthInColumns: 3,
        children: [],
        size: { width: 300, height: 180, x: 0, y: 0 },
      },
    ];
    const grid = computeBlockGridPlacements(children, 3);
    const rowHeights = computePerRowHeights(children, grid.placements, grid.rowCount);
    expect(rowHeights).toEqual([56, 56, 180]);

    // Never crush when targetHeight is smaller than natural height
    const preserved = distributeExtraHeightAcrossRows([40, 40, 40], 60, 8);
    expect(preserved).toEqual([40, 40, 40]);

    // Distribute extra height evenly when stretched to match taller sibling
    const stretched = distributeExtraHeightAcrossRows([40, 40], 144, 8);
    expect(stretched).toEqual([60, 60]);
  });

  it('places edge midpoints cleanly in the visible gap between uneven-height blocks', () => {
    const startCenter = { x: 100, y: 20 };
    const endCenter = { x: 100, y: 180 };
    const startIntersect = () => ({ x: 100, y: 40 });
    const endIntersect = () => ({ x: 100, y: 80 });

    // Center-to-center midpoint would be y=100 (inside the tall block whose top edge is y=80!)
    const midpoint = computeBlockEdgeMidpoint(startCenter, endCenter, startIntersect, endIntersect);
    expect(midpoint).toEqual({ x: 100, y: 60 });
  });

  it('runs in strictly O(N) linear time on 25-level deeply nested composites (no 2^D blowup)', () => {
    vi.spyOn(diagramAPI, 'getConfig').mockReturnValue({
      block: { padding: 8 },
    } as ReturnType<typeof diagramAPI.getConfig>);

    let current: Block = {
      id: 'leaf',
      type: 'square',
      children: [],
      size: { width: 80, height: 32, x: 0, y: 0 },
    };
    for (let depth = 25; depth >= 1; depth--) {
      current = {
        id: `comp-${depth}`,
        type: 'composite',
        columns: 1,
        children: [current],
      };
    }
    const root: Block = {
      id: 'root',
      type: 'square',
      columns: 1,
      children: [current],
    };

    const start = performance.now();
    const bounds = layout(createMockDb(root));
    const elapsedMs = performance.now() - start;

    expect(bounds).toBeDefined();
    expect(bounds!.width).toBeGreaterThan(80);
    expect(bounds!.height).toBeGreaterThan(32);
    expect(elapsedMs).toBeLessThan(25);
  });

  it('preserves spanned widths, tall sibling heights, and centered x === 0 composites in layout()', () => {
    vi.spyOn(diagramAPI, 'getConfig').mockReturnValue({
      block: { padding: 8 },
    } as ReturnType<typeof diagramAPI.getConfig>);

    const gw: Block = {
      id: 'gw',
      type: 'square',
      widthInColumns: 2,
      children: [],
      size: { width: 180, height: 40, x: 0, y: 0 },
    };
    const auth: Block = {
      id: 'auth',
      type: 'square',
      widthInColumns: 1,
      children: [],
      size: { width: 100, height: 40, x: 0, y: 0 },
    };
    const ingress: Block = {
      id: 'ingress',
      type: 'composite',
      columns: 3,
      widthInColumns: 3,
      children: [gw, auth],
    };

    const s1: Block = {
      id: 's1',
      type: 'square',
      children: [],
      size: { width: 60, height: 36, x: 0, y: 0 },
    };
    const s2: Block = {
      id: 's2',
      type: 'square',
      children: [],
      size: { width: 60, height: 36, x: 0, y: 0 },
    };
    const s3: Block = {
      id: 's3',
      type: 'square',
      children: [],
      size: { width: 60, height: 36, x: 0, y: 0 },
    };
    const stack: Block = {
      id: 'stack',
      type: 'composite',
      columns: 1,
      widthInColumns: 1,
      children: [s1, s2, s3],
    };
    const wideService: Block = {
      id: 'wideService',
      type: 'square',
      widthInColumns: 2,
      children: [],
      size: { width: 320, height: 40, x: 0, y: 0 },
    };

    const root: Block = {
      id: 'root',
      type: 'square',
      columns: 3,
      children: [ingress, stack, wideService],
    };

    layout(createMockDb(root));

    // 1. Spanned width ratio preserved (gw:2 > 2x auth:1)
    expect(gw.size!.width / auth.size!.width).toBeGreaterThan(2);
    // 2. Single-row ingress composite has zero phantom 2nd row (height = 40 + 2*8 = 56)
    expect(ingress.size!.height).toBeCloseTo(56, 3);
    // 3. Tall narrow 3-row stack is NOT crushed to wideService's 40px height
    expect(stack.size!.height).toBeGreaterThanOrEqual(3 * 36 + 4 * 8);
    expect(s1.size!.height).toBeGreaterThanOrEqual(36);
    expect(s2.size!.height).toBeGreaterThanOrEqual(36);
    expect(s3.size!.height).toBeGreaterThanOrEqual(36);
    // 4. wideService aligns flush with stack on Row 1
    expect(wideService.size!.height).toBeCloseTo(stack.size!.height, 3);
    // 5. All children of ingress sit strictly inside ingress bounds with exact 8px margin
    const ingressLeft = ingress.size!.x - ingress.size!.width / 2;
    const ingressRight = ingress.size!.x + ingress.size!.width / 2;
    expect(gw.size!.x - gw.size!.width / 2).toBeCloseTo(ingressLeft + 8, 3);
    expect(auth.size!.x + auth.size!.width / 2).toBeCloseTo(ingressRight - 8, 3);
  });
});

describe('PR #R6T block-beta end-to-end rendering', { timeout: 20_000 }, () => {
  jsdomIt(
    'renders CJK composite spans without hollow edge label stroke styles or NaN',
    async () => {
      const diagram = await Diagram.fromText(
        `block-beta
        columns 3
        block:ingress:3
          columns 3
          gw["统一接入网关与安全防护"]:2
          auth["动态鉴权服务"]
        end
        space:3
        block:core:2
          columns 2
          order["分布式订单核心引擎"]
          pay["实时清算与对账中心"]
          ledger["双活账务数据库集群"]:2
        end
        block:side:1
          columns 1
          audit["合规审计与实时风控预警"]
          metrics["全链路监控大盘"]
        end
        gw -- "鉴权路由" --> order`,
        {}
      );

      await blockRenderer.draw('NOT_USED', 'svg', '1.0.0', diagram);
      const svg = ensureNodeFromSelector('#svg');

      const markup = svg.outerHTML;
      expect(markup).not.toContain('NaN');
      expect(markup).not.toContain('Infinity');

      // Edge labels must NOT carry the broken hollow stroke+fill:none style
      const edgeLabels = [...svg.querySelectorAll('.edgeLabel')];
      expect(edgeLabels.length).toBeGreaterThanOrEqual(1);
      for (const label of edgeLabels) {
        const combinedStyle =
          (label.getAttribute('style') ?? '') +
          [...label.querySelectorAll('[style]')]
            .map((el) => el.getAttribute('style') ?? '')
            .join(' ');
        expect(combinedStyle).not.toMatch(/stroke:\s*#333.*fill:\s*none/i);
      }

      // Verify spanned widths in DOM rects
      const gwRect = svg.querySelector('#svg-gw rect');
      const authRect = svg.querySelector('#svg-auth rect');
      const ledgerRect = svg.querySelector('#svg-ledger rect');
      const orderRect = svg.querySelector('#svg-order rect');
      expect(gwRect).not.toBeNull();
      expect(authRect).not.toBeNull();
      expect(ledgerRect).not.toBeNull();
      expect(orderRect).not.toBeNull();

      expect(
        Number(gwRect!.getAttribute('width')) / Number(authRect!.getAttribute('width'))
      ).toBeGreaterThan(1.8);
      expect(
        Number(ledgerRect!.getAttribute('width')) / Number(orderRect!.getAttribute('width'))
      ).toBeGreaterThan(1.8);
    }
  );
});
