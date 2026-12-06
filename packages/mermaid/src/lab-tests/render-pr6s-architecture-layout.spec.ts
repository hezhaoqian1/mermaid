import cytoscape from 'cytoscape';
import { describe, expect, it, vi } from 'vitest';
import { reset as resetConfig, setConfig } from '../config.js';
import { addDetector } from '../diagram-api/detectType.js';
import { Diagram } from '../Diagram.js';
import architectureDetector from '../diagrams/architecture/architectureDetector.js';
import {
  computeArchitectureEdgeLabelWidth,
  computeArchitectureEdgeSpacing,
  computeArchitectureGroupBoxes,
  computeArchitecturePortPoint,
  computeArchitectureSegmentWeights,
  computeServiceVisualBounds,
  estimateArchitectureTextSize,
  resolveTopLevelGroupOverlaps,
  type ArchitectureGroupBox,
} from '../diagrams/architecture/architectureLayout.js';
import { draw } from '../diagrams/architecture/architectureRenderer.js';
import { ensureNodeFromSelector, jsdomIt } from '../tests/util.js';

const { id: detectorId, detector, loader } = architectureDetector;
addDetector(detectorId, detector, loader);

async function renderArchitecture(diagramText: string): Promise<Element> {
  const diagram = await Diagram.fromText(diagramText, {});
  await draw('NOT_USED', 'svg', '1.0.0', diagram);
  return ensureNodeFromSelector('#svg');
}

describe('PR #R6S architecture layout pure helpers', () => {
  it('estimates CJK and Latin text sizes in linear time and handles wrapping', () => {
    expect(estimateArchitectureTextSize('', 16, 120)).toEqual({ width: 0, height: 0, lines: 0 });

    const singleCjk = estimateArchitectureTextSize('核心交易账务平台', 16, 400);
    expect(singleCjk.lines).toBe(1);
    expect(singleCjk.width).toBeGreaterThan(120);
    expect(singleCjk.height).toBeGreaterThanOrEqual(22);

    const wrapped = estimateArchitectureTextSize('Kafka Event Broker & Schema Registry', 16, 120);
    expect(wrapped.lines).toBeGreaterThanOrEqual(2);
    expect(wrapped.width).toBeLessThanOrEqual(120);
    expect(wrapped.height).toBeGreaterThan(singleCjk.height);

    const explicitBreak = estimateArchitectureTextSize('第一行<br/>第二行', 16, 400);
    expect(explicitBreak.lines).toBe(2);

    // 2,000-char linear-time budget check
    const longText = '分布式多活交易系统架构组件'.repeat(180);
    const start = performance.now();
    const longEstimate = estimateArchitectureTextSize(longText, 16, 200);
    const elapsedMs = performance.now() - start;
    expect(longEstimate.lines).toBeGreaterThan(10);
    expect(elapsedMs).toBeLessThan(25);
  });

  it('computes service visual bounds enclosing centered multi-line bottom labels', () => {
    const bare = computeServiceVisualBounds({
      id: 'bare',
      x: 100,
      y: 200,
      iconSize: 80,
      labelWidth: 0,
      labelHeight: 0,
    });
    expect(bare).toEqual({ x1: 100, y1: 200, x2: 180, y2: 280 });

    const labeled = computeServiceVisualBounds({
      id: 'svc',
      x: 100,
      y: 200,
      iconSize: 80,
      labelWidth: 120,
      labelHeight: 68,
    });
    expect(labeled.x1).toBe(80);
    expect(labeled.x2).toBe(200);
    expect(labeled.y1).toBe(200);
    expect(labeled.y2).toBe(352);
  });

  it('computes nested group boxes enclosing multi-line service labels and long group titles', () => {
    const boxes = computeArchitectureGroupBoxes(
      [
        {
          id: 'outer',
          hasIcon: true,
          title: 'Outer Cloud Platform Cluster',
        },
        {
          id: 'inner',
          parentId: 'outer',
          hasIcon: true,
          title: 'Data Ingestion & Stream Gateway',
        },
        {
          id: 'empty',
          hasIcon: false,
          title: 'Empty Group',
        },
      ],
      [
        {
          id: 'mq',
          x: 100,
          y: 100,
          iconSize: 80,
          labelWidth: 110,
          labelHeight: 74,
          parentId: 'inner',
        },
        {
          id: 'etl',
          x: 100,
          y: 300,
          iconSize: 80,
          labelWidth: 118,
          labelHeight: 60,
          parentId: 'inner',
        },
      ],
      40,
      80,
      16
    );

    const inner = boxes.get('inner')!;
    const outer = boxes.get('outer')!;
    const empty = boxes.get('empty')!;

    expect(inner).toBeDefined();
    expect(outer).toBeDefined();
    expect(empty.width).toBeGreaterThan(80);

    // Inner box must fully enclose the bottom 3-line label of `etl` (y = 300 + 80 + 64 = 444)
    expect(inner.y + inner.height).toBeGreaterThanOrEqual(444 + 20);
    // Inner box must widen symmetrically around the service column for its long title
    expect(inner.width).toBeGreaterThan(260);
    // Outer box must strictly enclose the entire inner box
    expect(outer.x).toBeLessThan(inner.x);
    expect(outer.y).toBeLessThan(inner.y);
    expect(outer.x + outer.width).toBeGreaterThan(inner.x + inner.width);
    expect(outer.y + outer.height).toBeGreaterThan(inner.y + inner.height);
  });

  it('handles cyclic parent references gracefully without infinite recursion', () => {
    const boxes = computeArchitectureGroupBoxes(
      [
        { id: 'a', parentId: 'b', hasIcon: false, title: 'A' },
        { id: 'b', parentId: 'a', hasIcon: false, title: 'B' },
      ],
      [],
      40,
      80
    );
    expect(boxes.size).toBe(2);
  });

  it('separates overlapping top-level groups deterministically while leaving non-overlapping groups untouched', () => {
    const overlapping: ArchitectureGroupBox[] = [
      { id: 'left', x: 0, y: 0, width: 320, height: 340, topPadding: 50, bottomPadding: 22 },
      { id: 'right', x: 220, y: 120, width: 340, height: 340, topPadding: 50, bottomPadding: 22 },
    ];
    const shifts = resolveTopLevelGroupOverlaps(overlapping, 36);
    expect(shifts.size).toBe(1);
    const rightShift = shifts.get('right');
    expect(rightShift).toBeDefined();
    expect(rightShift!.dx).toBeGreaterThanOrEqual(136);
    expect(rightShift!.dy).toBe(0);

    const separated: ArchitectureGroupBox[] = [
      { id: 'a', x: 0, y: 0, width: 200, height: 200, topPadding: 40, bottomPadding: 20 },
      { id: 'b', x: 260, y: 0, width: 200, height: 200, topPadding: 40, bottomPadding: 20 },
    ];
    expect(resolveTopLevelGroupOverlaps(separated, 36).size).toBe(0);
  });

  it('audit repro: clears deeply contained top-level group boxes in bounded passes with transitive sort', () => {
    const outer: ArchitectureGroupBox = {
      id: 'outer',
      x: 0,
      y: 0,
      width: 1000,
      height: 600,
      topPadding: 40,
      bottomPadding: 20,
    };
    const inner: ArchitectureGroupBox = {
      id: 'inner',
      x: 475,
      y: 275,
      width: 50,
      height: 50,
      topPadding: 40,
      bottomPadding: 20,
    };
    const shifts = resolveTopLevelGroupOverlaps([outer, inner], 32);
    const outerShift = shifts.get('outer') ?? { groupId: 'outer', dx: 0, dy: 0 };
    const innerShift = shifts.get('inner') ?? { groupId: 'inner', dx: 0, dy: 0 };
    const ax1 = outer.x + outerShift.dx;
    const ay1 = outer.y + outerShift.dy;
    const ax2 = ax1 + outer.width;
    const ay2 = ay1 + outer.height;
    const bx1 = inner.x + innerShift.dx;
    const by1 = inner.y + innerShift.dy;
    const bx2 = bx1 + inner.width;
    const by2 = by1 + inner.height;
    const separatedHorizontally = bx1 >= ax2 + 32 || ax1 >= bx2 + 32;
    const separatedVertically = by1 >= ay2 + 32 || ay1 >= by2 + 32;
    expect(separatedHorizontally || separatedVertically).toBe(true);

    // Non-transitive triple + non-finite box must remain deterministic and finite
    const triple: ArchitectureGroupBox[] = [
      { id: 'a', x: 0, y: 100, width: 100, height: 100, topPadding: 40, bottomPadding: 20 },
      { id: 'b', x: 3, y: 0, width: 100, height: 100, topPadding: 40, bottomPadding: 20 },
      { id: 'c', x: 6, y: -50, width: 100, height: 100, topPadding: 40, bottomPadding: 20 },
      {
        id: 'bad',
        x: Number.NaN,
        y: 0,
        width: 100,
        height: 100,
        topPadding: 40,
        bottomPadding: 20,
      },
    ];
    const tripleShifts = resolveTopLevelGroupOverlaps(triple, 24);
    expect(tripleShifts.has('bad')).toBe(false);
    for (const shift of tripleShifts.values()) {
      expect(Number.isFinite(shift.dx)).toBe(true);
      expect(Number.isFinite(shift.dy)).toBe(true);
    }

    // Large group sets (> 120) must use sweep-line pruning + pair budget to stay bounded.
    const separated250: ArchitectureGroupBox[] = Array.from({ length: 250 }, (_, i) => ({
      id: `sep-${i}`,
      x: i * 200,
      y: 0,
      width: 100,
      height: 80,
      topPadding: 40,
      bottomPadding: 20,
    }));
    const tSep = performance.now();
    expect(resolveTopLevelGroupOverlaps(separated250, 24).size).toBe(0);
    expect(performance.now() - tSep).toBeLessThan(50);

    const stacked1500: ArchitectureGroupBox[] = Array.from({ length: 1500 }, (_, i) => ({
      id: `stack-${i}`,
      x: (i % 5) * 2,
      y: (i % 3) * 2,
      width: 100,
      height: 80,
      topPadding: 40,
      bottomPadding: 20,
    }));
    const tStacked = performance.now();
    const stackedShifts = resolveTopLevelGroupOverlaps(stacked1500, 24);
    expect(performance.now() - tStacked).toBeLessThan(150);
    expect(stackedShifts.size).toBeGreaterThan(0);
    for (const shift of stackedShifts.values()) {
      expect(Number.isFinite(shift.dx)).toBe(true);
      expect(Number.isFinite(shift.dy)).toBe(true);
    }
  });

  it('computes safe edge label widths, multi-line edge spacing, and singularity-free segment weights', () => {
    // Edge label width floor on tiny/zero spans
    expect(computeArchitectureEdgeLabelWidth('X', 100, 50, 110, 50, 80)).toBeGreaterThanOrEqual(72);
    expect(computeArchitectureEdgeLabelWidth('Y', 50, 100, 50, 100, 80)).toBeGreaterThanOrEqual(72);
    expect(computeArchitectureEdgeLabelWidth('X', 0, 0, 260, 0, 80)).toBe(244);

    // Single-line labels keep zero-drift vertical spacing
    const singleLineSpacing = computeArchitectureEdgeSpacing(80, 40, 2, 22);
    expect(singleLineSpacing.sameGroupIdealLength).toBe(160);
    expect(singleLineSpacing.sameGroupVerticalGap).toBe(160);
    expect(singleLineSpacing.crossGroupIdealLength).toBeGreaterThanOrEqual(112);

    // Tall multi-line labels expand vertical spacing cleanly
    const multiLineSpacing = computeArchitectureEdgeSpacing(80, 40, 2, 74);
    expect(multiLineSpacing.sameGroupVerticalGap).toBeGreaterThan(
      multiLineSpacing.sameGroupIdealLength
    );

    // Singularity-free segment weights (vertical & zero-length edges must never produce NaN)
    const vertical = computeArchitectureSegmentWeights({ x: 50, y: 0 }, { x: 50, y: 120 }, 50, 120);
    expect(Number.isFinite(vertical.distances)).toBe(true);
    expect(Number.isFinite(vertical.weights)).toBe(true);

    // Deterministic SVG port calculation from live node positions (zero rscratch double-shift race)
    expect(computeArchitecturePortPoint({ x: 100, y: 200 }, 'L', 80)).toEqual({ x: 100, y: 240 });
    expect(computeArchitecturePortPoint({ x: 100, y: 200 }, 'R', 80)).toEqual({ x: 180, y: 240 });
    expect(computeArchitecturePortPoint({ x: 100, y: 200 }, 'T', 80)).toEqual({ x: 140, y: 200 });
    expect(computeArchitecturePortPoint({ x: 100, y: 200 }, 'B', 80)).toEqual({ x: 140, y: 280 });

    const degenerate = computeArchitectureSegmentWeights(
      { x: 50, y: 50 },
      { x: 50, y: 50 },
      50,
      50
    );
    expect(degenerate).toEqual({ distances: 0, weights: 0.5 });

    const bend = computeArchitectureSegmentWeights({ x: 0, y: 0 }, { x: 100, y: 100 }, 100, 0);
    expect(Number.isFinite(bend.distances)).toBe(true);
    expect(Number.isFinite(bend.weights)).toBe(true);
    expect(Math.abs(bend.weights - 0.5)).toBeLessThan(1e-6);
    expect(Math.abs(Math.abs(bend.distances) - Math.SQRT1_2 * 100)).toBeLessThan(1e-6);
  });
});

describe('PR #R6S architecture end-to-end rendering', { timeout: 60_000 }, () => {
  jsdomIt(
    'separates adjacent multi-line groups, adds label halos, and emits zero NaN',
    async () => {
      const svg = await renderArchitecture(
        `architecture-beta
        group ingest(cloud)[Data Ingestion & Stream Gateway]
        group compute(server)[AI Inference & Feature Store Cluster]

        service mq(server)[Kafka Event Broker & Schema Registry] in ingest
        service etl(server)[Realtime Stream ETL Processor] in ingest
        service llm(server)[LLM Inference Router & Model Pool] in compute
        service vec(database)[Vector Index & Feature Database] in compute

        mq:B -- T:etl
        etl:R -- L:llm
        llm:B -- T:vec`
      );

      // Zero NaN or Infinity anywhere in serialized SVG
      const markup = svg.outerHTML;
      expect(markup).not.toContain('NaN');
      expect(markup).not.toContain('Infinity');

      // Both group rects exist and are strictly non-overlapping
      const ingestRect = svg.querySelector('#svg-group-ingest');
      const computeRect = svg.querySelector('#svg-group-compute');
      expect(ingestRect).not.toBeNull();
      expect(computeRect).not.toBeNull();

      const ix = Number(ingestRect!.getAttribute('x'));
      const iy = Number(ingestRect!.getAttribute('y'));
      const iw = Number(ingestRect!.getAttribute('width'));
      const ih = Number(ingestRect!.getAttribute('height'));
      const cx = Number(computeRect!.getAttribute('x'));
      const cy = Number(computeRect!.getAttribute('y'));
      const cw = Number(computeRect!.getAttribute('width'));
      const ch = Number(computeRect!.getAttribute('height'));

      const overlapX = Math.min(ix + iw, cx + cw) - Math.max(ix, cx);
      const overlapY = Math.min(iy + ih, cy + ch) - Math.max(iy, cy);
      expect(overlapX > 0 && overlapY > 0).toBe(false);

      // Service label background halos exist behind service labels
      const halos = svg.querySelectorAll('.architecture-services .architecture-label-bg');
      expect(halos.length).toBe(4);
    }
  );

  jsdomIt(
    'renders CJK microservices with edge label halo, {group} border snap, and finite iconText line-clamp',
    async () => {
      try {
        setConfig({
          themeVariables: {
            background: '#1e293b',
          },
        });
        const svg = await renderArchitecture(
          `architecture-beta
          group edge(cloud)[接入层与多活边缘安全网关集群]
          group core(server)[核心交易账务与数据持久化平台]

          service gw "WAF"[统一接入网关与WAF安全防护] in edge
          service auth(server)[身份认证与动态权限校验服务] in edge
          service order(server)[分布式订单与实时风控引擎] in core
          service db(database)[多活主从分布式数据库集群] in core

          gw:R -- L:auth
          auth{group}:R -[鉴权转发]- L:order{group}
          order:B -- T:db`
        );

        expect(svg.outerHTML).not.toContain('NaN');
        expect(svg.outerHTML).not.toContain('Infinity');

        // Theme background color honored on both service and edge label halos
        const serviceHalo = svg.querySelector('.architecture-services .architecture-label-bg');
        expect(serviceHalo?.getAttribute('fill')).toBe('#1e293b');
        const edgeHalo = svg.querySelector('.architecture-edges .architecture-label-bg');
        expect(edgeHalo).not.toBeNull();
        expect(edgeHalo?.getAttribute('fill')).toBe('#1e293b');

        // iconText ("WAF") must emit a finite positive integer for -webkit-line-clamp (never NaN)
        const iconTextDiv = svg.querySelector('.node-icon-text > div');
        expect(iconTextDiv).not.toBeNull();
        const styleAttr = iconTextDiv!.getAttribute('style') ?? '';
        expect(styleAttr).toMatch(/-webkit-line-clamp:\s*[1-9]\d*;/);

        // {group} edge snaps cleanly to the group box borders
        const edgeGroupRect = svg.querySelector('#svg-group-edge')!;
        const coreGroupRect = svg.querySelector('#svg-group-core')!;
        const edgeRight =
          Number(edgeGroupRect.getAttribute('x')) + Number(edgeGroupRect.getAttribute('width'));
        const coreLeft = Number(coreGroupRect.getAttribute('x'));
        const crossEdgePath = svg.querySelector('#svg-L_auth_order_0')!;
        const pathD = crossEdgePath.getAttribute('d') ?? '';
        const coords = pathD.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
        expect(coords.length).toBeGreaterThanOrEqual(6);
        expect(Math.abs(coords[0] - edgeRight)).toBeLessThan(1.5);
        expect(Math.abs(coords[coords.length - 2] - coreLeft)).toBeLessThan(1.5);
        // Midpoint X must be centered between the snapped {group} borders (never stranded on old border)
        expect(Math.abs(coords[2] - (coords[0] + coords[4]) / 2)).toBeLessThan(1.5);
      } finally {
        resetConfig();
      }
    }
  );

  jsdomIt(
    'audit repro: sizes empty groups to fit long titles and separates stacked empty groups without overlap',
    async () => {
      // 1. Pure unit check: empty group with long title must expand beyond hardcoded 160x160
      const emptyBoxes = computeArchitectureGroupBoxes(
        [
          {
            id: 'empty_long',
            hasIcon: true,
            title: 'Enterprise Multi-Region Serverless Event Processing Cluster',
            labelWidth: 320,
            labelHeight: 24,
          },
        ],
        [],
        80,
        40,
        16
      );
      const emptyLongBox = emptyBoxes.get('empty_long');
      expect(emptyLongBox).toBeDefined();
      // iconAllowance (8 + 30 + 8 = 46) + labelWidth (320) + rightMargin (12) = 378
      expect(emptyLongBox!.width).toBeGreaterThanOrEqual(378);

      // 2. End-to-end check: two empty groups must not stack at (0, 0) and must fit their titles
      const svg = await renderArchitecture(
        `architecture-beta
        group g1(cloud)[Empty Production Gateway Cluster]
        group g2(server)[Empty Staging Analytics Cluster]`
      );

      expect(svg.outerHTML).not.toContain('NaN');
      expect(svg.outerHTML).not.toContain('Infinity');

      const g1Rect = svg.querySelector('#svg-group-g1');
      const g2Rect = svg.querySelector('#svg-group-g2');
      expect(g1Rect).not.toBeNull();
      expect(g2Rect).not.toBeNull();

      const x1 = Number(g1Rect!.getAttribute('x'));
      const y1 = Number(g1Rect!.getAttribute('y'));
      const w1 = Number(g1Rect!.getAttribute('width'));
      const h1 = Number(g1Rect!.getAttribute('height'));
      const x2 = Number(g2Rect!.getAttribute('x'));
      const y2 = Number(g2Rect!.getAttribute('y'));
      const w2 = Number(g2Rect!.getAttribute('width'));
      const h2 = Number(g2Rect!.getAttribute('height'));

      // Both empty groups must expand wider than hardcoded 160px to fit their long titles
      expect(w1).toBeGreaterThan(200);
      expect(w2).toBeGreaterThan(200);

      // Both empty groups must be strictly separated (zero overlap)
      const overlapX = Math.min(x1 + w1, x2 + w2) - Math.max(x1, x2);
      const overlapY = Math.min(y1 + h1, y2 + h2) - Math.max(y1, y2);
      expect(overlapX > 0 && overlapY > 0).toBe(false);
    }
  );

  jsdomIt(
    'audit repro: destroys Cytoscape cleanly across 50 repeated renders without #cy DOM pollution, window listener leaks, or unbounded heap growth',
    async () => {
      const sampleDiagram = `architecture-beta
        group edge(cloud)[API Edge Gateway]
        group core(server)[Order Processing Core]

        service gw(server)[Ingress Router] in edge
        service auth(server)[Auth Validator] in edge
        service api(server)[Order Engine] in core
        service db(database)[Primary Ledger] in core

        gw:R -- L:auth
        auth:R -- L:api
        api:B -- T:db`;

      // Simulate a real host page without `#cy` by removing `jsdomIt`'s `<body id="cy">`.
      // Without `headless: true` + `cy.destroy()`, each render mounts a fresh `#cy` container and
      // permanently leaks all 50 Cytoscape instances, window listeners, and animation timers.
      const origBodyId = document.body.id;
      document.body.removeAttribute('id');

      const probeCy = cytoscape({ headless: true });
      const cyProto = Object.getPrototypeOf(probeCy) as {
        destroy: (this: unknown) => unknown;
      };
      probeCy.destroy();

      // Use lightweight zero-retention wrappers instead of `vi.spyOn` so Vitest's
      // `mock.contexts` / `mock.results` never pin destroyed Cytoscape instances in memory.
      let destroyCalls = 0;
      const origDestroy = cyProto.destroy;
      cyProto.destroy = function wrappedDestroy(this: unknown) {
        destroyCalls++;
        return origDestroy.call(this);
      };

      let activeWindowListeners = 0;
      const origAdd = window.addEventListener;
      const origRemove = window.removeEventListener;
      window.addEventListener = function wrappedAdd(
        ...args: Parameters<typeof window.addEventListener>
      ) {
        activeWindowListeners++;
        return origAdd.apply(window, args);
      };
      window.removeEventListener = function wrappedRemove(
        ...args: Parameters<typeof window.removeEventListener>
      ) {
        activeWindowListeners--;
        return origRemove.apply(window, args);
      };

      // Yield across event-loop turns before invoking GC so async frames, microtasks,
      // and DOMPurify/jsdom temporaries unwind before measuring retained heap.
      const flushAndGc = async (): Promise<void> => {
        const gc = (globalThis as unknown as { gc?: () => void }).gc;
        await new Promise((resolve) => setTimeout(resolve, 25));
        if (typeof gc === 'function') {
          gc();
        }
        await new Promise((resolve) => setTimeout(resolve, 25));
        if (typeof gc === 'function') {
          gc();
        }
      };

      const svgEl = ensureNodeFromSelector('#svg');
      try {
        // Warm up JIT / parser / icon caches before taking heap baseline.
        for (let i = 0; i < 3; i++) {
          svgEl.innerHTML = '';
          await renderArchitecture(sampleDiagram);
        }
        destroyCalls = 0;
        activeWindowListeners = 0;
        await flushAndGc();
        const heapBeforeBytes = process.memoryUsage().heapUsed;

        const iterations = 50;
        for (let i = 0; i < iterations; i++) {
          svgEl.innerHTML = '';
          await renderArchitecture(sampleDiagram);
        }

        await flushAndGc();
        const heapAfterBytes = process.memoryUsage().heapUsed;
        const heapDeltaMb = (heapAfterBytes - heapBeforeBytes) / (1024 * 1024);

        process.stdout.write(
          `\n[arch-50x-leak] renders=${iterations} destroyCalls=${destroyCalls} ` +
            `netWindowListeners=${activeWindowListeners} cyNodes=${document.querySelectorAll('#cy').length} ` +
            `heapBefore=${(heapBeforeBytes / (1024 * 1024)).toFixed(2)}MB ` +
            `heapAfter=${(heapAfterBytes / (1024 * 1024)).toFixed(2)}MB ` +
            `heapDelta=${heapDeltaMb.toFixed(2)}MB\n`
        );

        // 1. Every render must call cy.destroy() cleanly (50/50).
        expect(destroyCalls).toBe(iterations);
        // 2. Zero `#cy` DOM elements may be created or left behind.
        expect(document.querySelectorAll('#cy')).toHaveLength(0);
        // 3. Zero leaked window listeners across all 50 renders.
        expect(activeWindowListeners).toBe(0);
        // 4. Bounded retained heap growth across 50 repeated renders.
        const hasGc = typeof (globalThis as unknown as { gc?: () => void }).gc === 'function';
        expect(heapDeltaMb).toBeLessThan(hasGc ? 15 : 60);
      } finally {
        cyProto.destroy = origDestroy;
        window.addEventListener = origAdd;
        window.removeEventListener = origRemove;
        if (origBodyId) {
          document.body.id = origBodyId;
        }
      }
    }
  );

  jsdomIt(
    'audit repro: preserves host #cy DOM untouched and destroys Cytoscape on layout error paths',
    async () => {
      const origBodyId = document.body.id;
      document.body.removeAttribute('id');
      const hostCy = document.createElement('div');
      hostCy.id = 'cy';
      hostCy.dataset.hostOwned = 'true';
      hostCy.textContent = 'host-cy-content';
      document.body.appendChild(hostCy);

      const probeCy = cytoscape({ headless: true });
      const cyProto = Object.getPrototypeOf(probeCy) as {
        destroy: () => unknown;
        layout: (opts: unknown) => { one: () => void; run: () => void };
      };
      probeCy.destroy();

      const destroySpy = vi.spyOn(cyProto, 'destroy');
      const simpleDiagram = `architecture-beta
  service a(server)[Service A]
  service b(database)[Service B]
  a:R --> L:b
`;

      try {
        await renderArchitecture(simpleDiagram);
        expect(destroySpy).toHaveBeenCalledTimes(1);
        // Host page's `#cy` must never be hijacked, wiped, or polluted with Cytoscape canvases.
        expect(document.querySelectorAll('#cy')).toHaveLength(1);
        expect(hostCy.textContent).toBe('host-cy-content');
        expect(hostCy.children).toHaveLength(0);

        destroySpy.mockClear();
        const origLayout = cyProto.layout;
        const layoutSpy = vi.spyOn(cyProto, 'layout').mockImplementation(function (
          this: unknown,
          opts: unknown
        ) {
          if (opts && typeof opts === 'object' && (opts as { name?: string }).name === 'fcose') {
            return {
              one: () => undefined,
              run: () => {
                throw new RangeError('Invalid array length');
              },
            };
          }
          return origLayout.call(this, opts);
        });
        try {
          await expect(renderArchitecture(simpleDiagram)).rejects.toThrow(
            /Architecture layout failed:/
          );
          expect(destroySpy).toHaveBeenCalledTimes(1);
        } finally {
          layoutSpy.mockRestore();
        }
      } finally {
        destroySpy.mockRestore();
        hostCy.remove();
        if (origBodyId) {
          document.body.id = origBodyId;
        }
      }
    }
  );
});
