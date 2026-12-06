import { afterEach, describe, expect, it, vi } from 'vitest';
import * as diagramAPI from '../diagram-api/diagramAPI.js';
import { addDetector } from '../diagram-api/detectType.js';
import { Diagram } from '../Diagram.js';
import type { BlockDB } from '../diagrams/block/blockDB.js';
import blockDetector from '../diagrams/block/blockDetector.js';
import {
  computeBlockEdgeMidpoint,
  computeBlockGridPlacements,
  computeBlockWrappingWidth,
  computeNaturalUnitColumnWidth,
  computePerRowHeights,
  computeSpannedChildWidth,
  computeUnitColumnWidth,
  distributeExtraHeightAcrossRows,
} from '../diagrams/block/blockLayout.js';
import blockRenderer from '../diagrams/block/blockRenderer.js';
import type { Block } from '../diagrams/block/blockTypes.js';
import { layout } from '../diagrams/block/layout.js';
import { performOperations } from '../diagrams/block/renderHelpers.js';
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

  it('audit repro: sanitizes fractional/zero/NaN widthInColumns in layoutBlocks and guards cyclic blocks', () => {
    vi.spyOn(diagramAPI, 'getConfig').mockReturnValue({
      block: { padding: 8 },
    } as ReturnType<typeof diagramAPI.getConfig>);

    // 1. Fractional widthInColumns must NOT throw Position must be a non-negative integer
    const fracRoot: Block = {
      id: 'root',
      type: 'composite',
      columns: 3,
      children: [
        {
          id: 'a',
          type: 'square',
          widthInColumns: 1.5,
          children: [],
          size: { width: 80, height: 40, x: 0, y: 0 },
        },
        {
          id: 'b',
          type: 'square',
          widthInColumns: 1,
          children: [],
          size: { width: 80, height: 40, x: 0, y: 0 },
        },
      ],
    };
    expect(() => layout(createMockDb(fracRoot))).not.toThrow();

    // 2. Zero widthInColumns under columns: 1 must stack vertically (not shoot past right wall)
    const zeroSpanA: Block = {
      id: 'a',
      type: 'square',
      widthInColumns: 0,
      children: [],
      size: { width: 80, height: 40, x: 0, y: 0 },
    };
    const zeroSpanB: Block = {
      id: 'b',
      type: 'square',
      widthInColumns: 1,
      children: [],
      size: { width: 80, height: 40, x: 0, y: 0 },
    };
    const stackRoot: Block = {
      id: 'root',
      type: 'composite',
      columns: 1,
      children: [zeroSpanA, zeroSpanB],
    };
    layout(createMockDb(stackRoot));
    expect(zeroSpanA.size!.x).toBeCloseTo(zeroSpanB.size!.x, 3);
    expect(zeroSpanB.size!.y).toBeGreaterThan(zeroSpanA.size!.y);

    // 3. Cyclic Block children must terminate cleanly without stack overflow
    const cycleA: Block = {
      id: 'cycleA',
      type: 'composite',
      columns: 1,
      children: [],
      size: { width: 80, height: 40, x: 0, y: 0 },
    };
    const cycleB: Block = {
      id: 'cycleB',
      type: 'composite',
      columns: 1,
      children: [cycleA],
      size: { width: 80, height: 40, x: 0, y: 0 },
    };
    cycleA.children.push(cycleB);
    const cycleRoot: Block = {
      id: 'root',
      type: 'composite',
      columns: 1,
      children: [cycleA],
    };
    const cycleBounds = layout(createMockDb(cycleRoot));
    expect(cycleBounds).toBeDefined();
    expect(Number.isFinite(cycleBounds!.width)).toBe(true);
    expect(Number.isFinite(cycleBounds!.height)).toBe(true);

    // 4. Bounded wrapping width respects explicit positive widths, clamps to parent columns, and sanitizes invalid inputs
    expect(computeBlockWrappingWidth(1, 260)).toBe(260);
    expect(computeBlockWrappingWidth(2, 260)).toBe(520);
    expect(computeBlockWrappingWidth(1, 180)).toBe(180);
    expect(computeBlockWrappingWidth(2, 300)).toBe(600);
    expect(computeBlockWrappingWidth(3, 260, 1)).toBe(260);
    expect(computeBlockWrappingWidth(3, 260, 2)).toBe(520);
    expect(computeBlockWrappingWidth(3, 260, -1)).toBe(780);
    expect(computeBlockWrappingWidth(1, 0)).toBe(260);
    expect(computeBlockWrappingWidth(Number.NaN, 260)).toBe(260);

    // 5. Non-finite/negative padding falls back cleanly to 8
    vi.spyOn(diagramAPI, 'getConfig').mockReturnValue({
      block: { padding: Number.NaN },
    } as ReturnType<typeof diagramAPI.getConfig>);
    const safeBounds = layout(createMockDb(stackRoot));
    expect(Number.isFinite(safeBounds!.width)).toBe(true);
    expect(Number.isFinite(safeBounds!.height)).toBe(true);
  });

  it('audit repro: performOperations guards cyclic Block graphs against infinite recursion', async () => {
    const cycleA: Block = { id: 'a', type: 'composite', children: [] };
    const cycleB: Block = { id: 'b', type: 'composite', children: [cycleA] };
    cycleA.children.push(cycleB);
    const visited: string[] = [];
    await performOperations(null as never, [cycleA], createMockDb(cycleA), (_elem, blk) => {
      visited.push(blk.id);
      return Promise.resolve();
    });
    expect(visited).toEqual(['a', 'b']);
  });
});

describe('PR #R6T block-beta end-to-end rendering', { timeout: 60_000 }, () => {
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

  jsdomIt(
    'audit repro: side-by-side 40+ CJK blocks never inflate past allocated columns or overlap in Pass 2, and exact-fit round blocks stay unwrapped',
    async () => {
      const win = window as unknown as {
        HTMLElement: typeof HTMLElement;
        Element: { prototype: Element & { getBBox?: () => DOMRect } };
      };
      const origGetBCRDesc = Object.getOwnPropertyDescriptor(
        win.HTMLElement.prototype,
        'getBoundingClientRect'
      );
      const origGetBBoxDesc = Object.getOwnPropertyDescriptor(win.Element.prototype, 'getBBox');
      try {
        // Realistic layout measurement: simulates Chromium nowrap measurement + fixed-width wrap
        win.HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
          const text = (this.textContent ?? '').trim();
          let naturalW = 0;
          for (const ch of text) {
            naturalW += ch.charCodeAt(0) > 0x7f ? 14 : 8;
          }
          const explicitW = Number.parseFloat(this.style.width);
          const wrapped =
            this.style.whiteSpace === 'break-spaces' && Number.isFinite(explicitW) && explicitW > 0;
          const width = wrapped ? explicitW : naturalW;
          const lines = wrapped ? Math.max(1, Math.ceil(naturalW / explicitW)) : 1;
          const height = lines * 24;
          return {
            x: 0,
            y: 0,
            top: 0,
            left: 0,
            right: width,
            bottom: height,
            width,
            height,
            toJSON: () => ({}),
          } as DOMRect;
        };

        win.Element.prototype.getBBox = function (this: Element) {
          const rect = this.querySelector('rect');
          if (rect) {
            const x = Number.parseFloat(rect.getAttribute('x') ?? '0') || 0;
            const y = Number.parseFloat(rect.getAttribute('y') ?? '0') || 0;
            const width = Number.parseFloat(rect.getAttribute('width') ?? '0') || 0;
            const height = Number.parseFloat(rect.getAttribute('height') ?? '0') || 0;
            return { x, y, width, height } as DOMRect;
          }
          const fallback = origGetBBoxDesc?.value as ((this: Element) => DOMRect) | undefined;
          return fallback ? fallback.call(this) : ({ x: 0, y: 0, width: 0, height: 0 } as DOMRect);
        };

        const diagram = await Diagram.fromText(
          `block-beta
          columns 2
          a["这是一段超过三十五个汉字的超长中文标签用来验证分块布局是否会在二次渲染时溢出到相邻列"]
          b["这是一段超过三十五个汉字的超长中文标签用来验证分块布局是否会在二次渲染时溢出到相邻列"]
          c("精确宽圆角标签")`,
          {}
        );

        await blockRenderer.draw('NOT_USED', 'svg', '1.0.0', diagram);
        const svg = ensureNodeFromSelector('#svg');

        const parseTranslateX = (el: Element | null): number => {
          const t = el?.getAttribute('transform') ?? '';
          const m = /translate\(\s*([\d.-]+)/.exec(t);
          return m ? Number(m[1]) : Number.NaN;
        };

        const aNode = svg.querySelector('#svg-a');
        const bNode = svg.querySelector('#svg-b');
        const cNode = svg.querySelector('#svg-c');
        const aRect = aNode?.querySelector('rect');
        const bRect = bNode?.querySelector('rect');
        const cDiv = cNode?.querySelector('foreignObject div') as HTMLDivElement | null;
        expect(aRect).not.toBeNull();
        expect(bRect).not.toBeNull();
        expect(cDiv).not.toBeNull();

        const ax = parseTranslateX(aNode);
        const bx = parseTranslateX(bNode);
        const aw = Number(aRect!.getAttribute('width'));
        const bw = Number(bRect!.getAttribute('width'));
        const aRight = ax + aw / 2;
        const bLeft = bx - bw / 2;

        // 1. Bounded width (must not blow up to ~600px single-line billboard)
        expect(aw).toBeLessThanOrEqual(320);
        expect(bw).toBeLessThanOrEqual(320);
        // 2. Zero horizontal overlap between side-by-side wrapped CJK blocks (expected ~8px gap)
        expect(bLeft - aRight).toBeGreaterThanOrEqual(6);

        // 3. Exact-fit short rounded block (boundsWidth === labelWidth + 2*padding) must NOT
        // spuriously trigger break-spaces wrap in Pass 2
        const roundDiagram = await Diagram.fromText(
          `block-beta
          columns 1
          c("精确宽圆角标签")`,
          {}
        );
        svg.innerHTML = '';
        await blockRenderer.draw('NOT_USED', 'svg', '1.0.0', roundDiagram);
        const roundDiv = svg.querySelector<HTMLElement>('#svg-c foreignObject div');
        expect(roundDiv).not.toBeNull();
        expect(roundDiv!.style.whiteSpace).toBe('nowrap');
      } finally {
        if (origGetBCRDesc) {
          Object.defineProperty(win.HTMLElement.prototype, 'getBoundingClientRect', origGetBCRDesc);
        } else {
          Reflect.deleteProperty(win.HTMLElement.prototype, 'getBoundingClientRect');
        }
        if (origGetBBoxDesc) {
          Object.defineProperty(win.Element.prototype, 'getBBox', origGetBBoxDesc);
        } else {
          Reflect.deleteProperty(win.Element.prototype, 'getBBox');
        }
      }
    }
  );

  jsdomIt(
    'audit repro: falls back to layout bounds on 0x0 hidden-container getBBox and keeps space-only composites 0px-measured',
    async () => {
      const win = window as unknown as {
        Element: { prototype: Element & { getBBox?: () => DOMRect } };
      };
      const origGetBBoxDesc = Object.getOwnPropertyDescriptor(win.Element.prototype, 'getBBox');
      try {
        // Simulate hidden container (`display: none`) where group `getBBox()` returns 0x0,
        // while individual shape measurement returns non-zero rects.
        win.Element.prototype.getBBox = function (this: Element) {
          if (this.tagName.toLowerCase() === 'g' && this.classList.contains('block')) {
            return { x: 0, y: 0, width: 0, height: 0 } as DOMRect;
          }
          return { x: 0, y: 0, width: 80, height: 32 } as DOMRect;
        };

        const diagram = await Diagram.fromText(
          `block-beta
          columns 2
          a["Alpha"]
          b["Beta"]
          block:empty_row:2
            columns 2
            space
            space
          end`,
          {}
        );

        await blockRenderer.draw('NOT_USED', 'svg', '1.0.0', diagram);
        const svg = ensureNodeFromSelector('#svg');
        const viewBox = svg.getAttribute('viewBox') ?? '';
        const [, , vbWidth, vbHeight] = viewBox.split(/\s+/).map(Number);

        // Finding #5: must NOT collapse to "-5 -5 10 10" when renderedBounds is 0x0
        expect(vbWidth).toBeGreaterThan(100);
        expect(vbHeight).toBeGreaterThan(40);

        // Finding #6b: space blocks must measure 0x0 (never 16x16), so space-only composite does not overflow
        const db = diagram.db as BlockDB;
        const emptyRow = db.getBlock('empty_row');
        expect(emptyRow).toBeDefined();
        const spaceChildren = emptyRow!.children.filter((child) => child.type === 'space');
        expect(spaceChildren).toHaveLength(2);
        const totalSpaceWidth = spaceChildren.reduce(
          (sum, child) => sum + (child.size?.width ?? 0),
          0
        );
        expect(totalSpaceWidth).toBeLessThanOrEqual(emptyRow!.size!.width);
      } finally {
        if (origGetBBoxDesc) {
          Object.defineProperty(win.Element.prototype, 'getBBox', origGetBBoxDesc);
        } else {
          Reflect.deleteProperty(win.Element.prototype, 'getBBox');
        }
      }
    }
  );
});
