import { describe, expect, it } from 'vitest';
import { select } from 'd3';
import {
  applyLineJumpsToSvg,
  clipSegmentToBox,
  type EdgeGeom,
} from '../rendering-util/rendering-elements/lineJump.js';
import {
  applyElkSubgraphTitleClearance,
  computeSubgraphTitleClearance,
  findFreeTitleSlot,
  parseTranslateTransform,
  type ClusterTitleGeometry,
  type ClearanceEdgeInput,
} from '../rendering-util/layout-algorithms/elk/subgraphTitleClearance.js';
import { applyElkLineJumps } from '../rendering-util/layout-algorithms/elk/lineHops.js';
import type { LayoutData } from '../rendering-util/types.js';

function encodePoints(points: { x: number; y: number }[]): string {
  return Buffer.from(JSON.stringify(points), 'utf8').toString('base64');
}

function makeSvgGroups() {
  document.body.innerHTML = '';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const clustersEl = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  clustersEl.setAttribute('class', 'clusters');
  const edgePathsEl = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  edgePathsEl.setAttribute('class', 'edgePaths');
  svg.appendChild(clustersEl);
  svg.appendChild(edgePathsEl);
  document.body.appendChild(svg);
  return {
    svg,
    clustersSel: select(clustersEl),
    edgePathsSel: select(edgePathsEl),
    clustersEl,
    edgePathsEl,
  };
}

function appendClusterDom(
  parent: SVGGElement,
  opts: {
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
    labelX: number;
    labelY: number;
    labelW: number;
    labelH: number;
    html?: boolean;
  }
) {
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  g.setAttribute('class', 'cluster');
  g.setAttribute('id', opts.id);

  const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  rect.setAttribute('x', String(opts.x));
  rect.setAttribute('y', String(opts.y));
  rect.setAttribute('width', String(opts.width));
  rect.setAttribute('height', String(opts.height));
  g.appendChild(rect);

  const labelG = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  labelG.setAttribute('class', 'cluster-label');
  labelG.setAttribute('transform', `translate(${opts.labelX}, ${opts.labelY})`);

  if (opts.html !== false) {
    const fo = document.createElementNS('http://www.w3.org/2000/svg', 'foreignObject');
    fo.setAttribute('width', String(opts.labelW));
    fo.setAttribute('height', String(opts.labelH));
    labelG.appendChild(fo);
  } else {
    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    text.textContent = 'SVG Title';
    labelG.appendChild(text);
  }

  g.appendChild(labelG);
  parent.appendChild(g);
  return { g, labelG };
}

function appendEdgePathDom(
  parent: SVGGElement,
  opts: {
    id: string;
    points: { x: number; y: number }[];
    d?: string;
    style?: string;
  }
) {
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('data-id', opts.id);
  p.setAttribute('data-points', encodePoints(opts.points));
  p.setAttribute(
    'd',
    opts.d ??
      `M${opts.points[0].x},${opts.points[0].y} ` +
        opts.points
          .slice(1)
          .map((pt) => `L${pt.x},${pt.y}`)
          .join(' ')
  );
  if (opts.style) {
    p.setAttribute('style', opts.style);
  }
  parent.appendChild(p);
  return p;
}

describe('PR #R6D ELK cross-boundary subgraph title clearance (Tier 1 shift + Tier 2 gap)', () => {
  it('Tier 1: shifts wide subgraph title symmetrically into nearest unobstructed free slot and avoids edge labels', () => {
    const wideCluster: ClusterTitleGeometry = {
      id: 'WIDE',
      frameLeft: 40,
      frameRight: 720,
      titleLeft: 332,
      titleRight: 428,
      titleTop: 104,
      titleBottom: 128,
      canShift: true,
    };
    const edges: ClearanceEdgeInput[] = [
      {
        id: 'e1',
        start: 'GW',
        end: 'O1',
        points: [
          { x: 155, y: 60 },
          { x: 155, y: 170 },
        ],
      },
      {
        id: 'e2',
        start: 'GW',
        end: 'O2',
        points: [
          { x: 380, y: 60 },
          { x: 380, y: 170 },
        ],
      },
      {
        id: 'e3',
        start: 'GW',
        end: 'O3',
        points: [
          { x: 605, y: 60 },
          { x: 605, y: 170 },
        ],
      },
    ];

    const res = computeSubgraphTitleClearance([wideCluster], edges);
    // Must shift left into [165, 370] (centered at x = 219.5..315.5) and require ZERO edge gaps
    const dx = res.titleShifts.get('WIDE');
    expect(dx).toBeDefined();
    const newLeft = wideCluster.titleLeft + dx!;
    const newRight = wideCluster.titleRight + dx!;
    expect(newLeft).toBeGreaterThanOrEqual(155 + 10);
    expect(newRight).toBeLessThanOrEqual(380 - 10);
    expect(res.gapBoxesByEdge.size).toBe(0);

    // If an edge label blocks the left-middle slot [165, 370], Tier 1 picks the right-middle slot [390, 595]
    const resWithLabel = computeSubgraphTitleClearance([wideCluster], edges, [
      { x1: 210, y1: 100, x2: 330, y2: 132 },
    ]);
    const dxRight = resWithLabel.titleShifts.get('WIDE');
    expect(dxRight).toBeDefined();
    expect(wideCluster.titleLeft + dxRight!).toBeGreaterThanOrEqual(380 + 10);
    expect(wideCluster.titleRight + dxRight!).toBeLessThanOrEqual(605 - 10);
    expect(resWithLabel.gapBoxesByEdge.size).toBe(0);
  });

  it('Tier 2: emits clean transparent path gaps on narrow subgraphs while preserving rounded corners and arrowhead stub', () => {
    const narrowCluster: ClusterTitleGeometry = {
      id: 'S2',
      frameLeft: 34,
      frameRight: 286,
      titleLeft: 52,
      titleRight: 268,
      titleTop: 334,
      titleBottom: 358,
      canShift: true,
    };
    const piercingEdge: ClearanceEdgeInput = {
      id: 'e-b-c',
      start: 'B',
      end: 'C',
      points: [
        { x: 100, y: 260 },
        { x: 160, y: 260 },
        { x: 160, y: 382 },
      ],
    };

    const res = computeSubgraphTitleClearance([narrowCluster], [piercingEdge]);
    // 216px title cannot fit on either side of x=160 inside 252px frame -> no shift, Tier 2 gap emitted
    expect(res.titleShifts.size).toBe(0);
    const gaps = res.gapBoxesByEdge.get('e-b-c');
    expect(gaps).toHaveLength(1);

    // Apply via applyLineJumpsToSvg and verify rounded Q corner + gap M command + terminal marker stub
    const { edgePathsSel, edgePathsEl } = makeSvgGroups();
    const pathEl = appendEdgePathDom(edgePathsEl, {
      id: 'e-b-c',
      points: [...piercingEdge.points],
    });
    const edgeGeom: EdgeGeom = {
      id: 'e-b-c',
      points: [...piercingEdge.points],
      curve: 'rounded',
      arrowTypeStart: 'none',
      arrowTypeEnd: 'arrow_point',
    };
    applyLineJumpsToSvg(
      edgePathsSel,
      [edgeGeom],
      { enabled: true, jumpRadius: 6, jumpStyle: 'arc' },
      res.gapBoxesByEdge
    );

    const d = pathEl.getAttribute('d') ?? '';
    expect(d).toContain('Q'); // rounded corner at (160, 260) preserved
    const mCommands = d.match(/M[\d,.-]+/g) ?? [];
    expect(mCommands).toHaveLength(2); // initial M + post-gap M
    expect(d).toContain('L160,330 M160,362 L160,378'); // 4px pad around 334..358 + 16px shaft before marker offset
  });

  it('preserves zero drift on unpierced subgraphs and skips edges terminating directly on the cluster border', () => {
    const cluster: ClusterTitleGeometry = {
      id: 'S_OK',
      frameLeft: 100,
      frameRight: 400,
      titleLeft: 190,
      titleRight: 310,
      titleTop: 100,
      titleBottom: 124,
      canShift: true,
    };
    const edges: ClearanceEdgeInput[] = [
      // Edge clearly to the left of title
      {
        id: 'e-clear',
        start: 'X',
        end: 'Y',
        points: [
          { x: 130, y: 40 },
          { x: 130, y: 200 },
        ],
      },
      // Edge terminating directly ON S_OK border (end === S_OK) must NOT trigger shift or gap
      {
        id: 'e-to-border',
        start: 'Z',
        end: 'S_OK',
        points: [
          { x: 250, y: 40 },
          { x: 250, y: 100 },
        ],
      },
    ];

    const res = computeSubgraphTitleClearance([cluster], edges);
    expect(res.titleShifts.size).toBe(0);
    expect(res.gapBoxesByEdge.size).toBe(0);
  });

  it('composes title gaps with edge-edge line hops, still clears titles when elk.lineHops is false, and updates neo stroke-dasharray', () => {
    const { clustersSel, edgePathsSel, clustersEl, edgePathsEl } = makeSvgGroups();

    // Narrow cluster whose title at y=150..174 is pierced by vertical edge eV (x=200, y=50..230)
    appendClusterDom(clustersEl, {
      id: 'S_NARROW',
      x: 100,
      y: 146,
      width: 200,
      height: 120,
      labelX: 112,
      labelY: 150,
      labelW: 176,
      labelH: 24,
    });

    const vPts = [
      { x: 200, y: 50 },
      { x: 200, y: 230 },
    ];
    const hPts = [
      { x: 100, y: 90 },
      { x: 300, y: 90 },
    ];
    const pathV = appendEdgePathDom(edgePathsEl, {
      id: 'eV',
      points: vPts,
      style: 'stroke-dasharray: 0 4 172 4;',
    });
    const pathH = appendEdgePathDom(edgePathsEl, { id: 'eH', points: hPts });

    // Mock getTotalLength on pathV to verify neo dasharray recalculation
    Object.defineProperty(pathV, 'getTotalLength', {
      configurable: true,
      value: () => 140,
    });

    const layoutData = {
      config: { elk: { lineHops: 'arc' } },
      nodes: [
        {
          id: 'S_NARROW',
          domId: 'S_NARROW',
          isGroup: true,
          shape: 'rect',
          label: 'Narrow CJK Subgraph Title',
          x: 200,
          y: 206,
          width: 200,
          height: 120,
        },
      ],
      edges: [
        {
          id: 'eV',
          start: 'A',
          end: 'B',
          points: vPts,
          curve: 'rounded',
          arrowTypeStart: 'none',
          arrowTypeEnd: 'arrow_point',
        },
        {
          id: 'eH',
          start: 'C',
          end: 'D',
          points: hPts,
          curve: 'rounded',
          arrowTypeStart: 'none',
          arrowTypeEnd: 'arrow_point',
        },
      ],
    } as unknown as LayoutData;

    applyElkLineJumps(layoutData, {
      measure: { groups: { clusters: clustersSel, edgePaths: edgePathsSel } },
    } as Parameters<typeof applyElkLineJumps>[1]);

    // eV gets title gap AND recalculated neo stroke-dasharray (140 - 4 - 4 = 132)
    expect((pathV.getAttribute('d') ?? '').match(/M/g)).toHaveLength(2);
    expect(pathV.getAttribute('style')).toContain('stroke-dasharray: 0 4 132 4;');
    // eH gets edge-edge arc hop over eV
    expect(pathH.getAttribute('d')).toContain('A6,6');

    // Now re-test with elk.lineHops: false -> title gap STILL applied, but eH gets NO arc hop
    const origH = `M100,90 L300,90`;
    pathH.setAttribute('d', origH);
    pathV.setAttribute('d', `M200,50 L200,230`);
    (layoutData.config as { elk: { lineHops: boolean } }).elk.lineHops = false;

    applyElkLineJumps(layoutData, {
      measure: { groups: { clusters: clustersSel, edgePaths: edgePathsSel } },
    } as Parameters<typeof applyElkLineJumps>[1]);

    expect((pathV.getAttribute('d') ?? '').match(/M/g)).toHaveLength(2);
    expect(pathH.getAttribute('d')).toBe(origH);
  });

  it('skips Tier 1 shift on flowGroup tabs and falls back to labelBBox when getBBox throws on SVG labels', () => {
    const { clustersSel, clustersEl } = makeSvgGroups();
    // flowGroup with wide frame where Tier 1 MUST NOT move the label out of the folder tab
    const { labelG: fgLabel } = appendClusterDom(clustersEl, {
      id: 'FG1',
      x: 0,
      y: 100,
      width: 500,
      height: 200,
      labelX: 16,
      labelY: 104,
      labelW: 100,
      labelH: 24,
    });

    // SVG-mode (htmlLabels: false) cluster whose getBBox() throws NS_ERROR_FAILURE
    const { labelG: svgLabel } = appendClusterDom(clustersEl, {
      id: 'SVG1',
      x: 0,
      y: 400,
      width: 500,
      height: 200,
      labelX: 200,
      labelY: 404,
      labelW: 100,
      labelH: 24,
      html: false,
    });
    Object.defineProperty(svgLabel, 'getBBox', {
      configurable: true,
      value: () => {
        throw new Error('NS_ERROR_FAILURE');
      },
    });

    const renderedEdges: EdgeGeom[] = [
      {
        id: 'e-fg',
        points: [
          { x: 60, y: 60 },
          { x: 60, y: 180 },
        ],
      },
      {
        id: 'e-svg',
        points: [
          { x: 250, y: 360 },
          { x: 250, y: 480 },
        ],
      },
    ];

    const layoutData = {
      nodes: [
        {
          id: 'FG1',
          domId: 'FG1',
          isGroup: true,
          shape: 'flowGroup',
          label: 'Folder Tab',
          x: 250,
          y: 200,
          width: 500,
          height: 200,
        },
        {
          id: 'SVG1',
          domId: 'SVG1',
          isGroup: true,
          shape: 'rect',
          label: 'SVG Fallback',
          x: 250,
          y: 500,
          width: 500,
          height: 200,
          labelBBox: { width: 100, height: 24 },
        },
      ],
      edges: [
        { id: 'e-fg', start: 'X', end: 'Y', points: renderedEdges[0].points },
        { id: 'e-svg', start: 'P', end: 'Q', points: renderedEdges[1].points },
      ],
    } as unknown as LayoutData;

    const gaps = applyElkSubgraphTitleClearance(layoutData, clustersSel, renderedEdges);
    // flowGroup label transform stays untouched and gets Tier 2 gap instead
    expect(fgLabel.getAttribute('transform')).toBe('translate(16, 104)');
    expect(gaps.get('e-fg')).toHaveLength(1);
    // SVG1 gracefully fell back to labelBBox and shifted cleanly via Tier 1
    expect(svgLabel.getAttribute('transform')).not.toBe('translate(200, 404)');
    expect(gaps.has('e-svg')).toBe(false);
  });

  it('guards against ReDoS in parseTranslateTransform, handles scientific notation and non-finite geometry safely', () => {
    expect(parseTranslateTransform('translate(1.5e2, -2.5e1)')).toEqual({ x: 150, y: -25 });
    expect(parseTranslateTransform('translate(12 34)')).toEqual({ x: 12, y: 34 });
    expect(parseTranslateTransform('scale(2)')).toBeNull();

    const t0 = performance.now();
    expect(parseTranslateTransform(`translate(${' '.repeat(50_000)}!)`)).toBeNull();
    expect(parseTranslateTransform(`translate(${'1'.repeat(50_000)}, 0!)`)).toBeNull();
    expect(performance.now() - t0).toBeLessThan(30);

    expect(findFreeTitleSlot(Number.NaN, 100, 20, 40, [])).toBeNull();
    expect(findFreeTitleSlot(0, 100, 20, 0, [])).toBeNull();
    expect(
      clipSegmentToBox({ x: 0, y: 0 }, { x: 10, y: 0 }, { x1: 20, y1: -5, x2: 30, y2: 5 })
    ).toBeNull();
    // P1-3: NaN coordinates and inverted boxes must return null (never false-positive [0, 1])
    expect(
      clipSegmentToBox({ x: Number.NaN, y: 0 }, { x: 10, y: 0 }, { x1: 0, y1: -5, x2: 10, y2: 5 })
    ).toBeNull();
    expect(
      clipSegmentToBox({ x: 0, y: 0 }, { x: 10, y: 0 }, { x1: 10, y1: -5, x2: 0, y2: 5 })
    ).toBeNull();
  });

  it('omits stranded Q bends inside gap boxes and collapses boundary-aligned M commands', () => {
    const { edgePathsSel, edgePathsEl } = makeSvgGroups();

    // 1. Rounded edge bending 90 deg at (160, 150) right inside title gapBox [120..200] x [135..165]
    const bendPts = [
      { x: 160, y: 60 },
      { x: 160, y: 150 },
      { x: 260, y: 150 },
    ];
    const bendPath = appendEdgePathDom(edgePathsEl, { id: 'e-bend', points: bendPts });

    // 2. Boundary-aligned gaps on an unmarked straight edge: gap covers start (d=0) and end (d=segLen)
    const boundaryPts = [
      { x: 400, y: 100 },
      { x: 400, y: 200 },
    ];
    const boundaryPath = appendEdgePathDom(edgePathsEl, { id: 'e-boundary', points: boundaryPts });

    const gapMap = new Map([
      ['e-bend', [{ x1: 120, y1: 135, x2: 200, y2: 165 }]],
      [
        'e-boundary',
        [
          { x1: 390, y1: 95, x2: 410, y2: 120 },
          { x1: 390, y1: 180, x2: 410, y2: 205 },
        ],
      ],
    ]);

    applyLineJumpsToSvg(
      edgePathsSel,
      [
        {
          id: 'e-bend',
          points: bendPts,
          curve: 'rounded',
          arrowTypeStart: 'none',
          arrowTypeEnd: 'arrow_point',
        },
        {
          id: 'e-boundary',
          points: boundaryPts,
          curve: 'linear',
          arrowTypeStart: 'none',
          arrowTypeEnd: 'none',
        },
      ],
      { enabled: false, jumpRadius: 6, jumpStyle: 'arc' },
      gapMap
    );

    const bendD = bendPath.getAttribute('d') ?? '';
    expect(bendD).not.toContain('Q');
    expect(bendD).not.toMatch(/M[\d,.-]+\s+M/);
    expect(bendD).toContain('L160,135 M200,150 L256,150');

    const boundaryD = boundaryPath.getAttribute('d') ?? '';
    expect(boundaryD).not.toMatch(/M[\d,.-]+\s+M/);
    expect(boundaryD).not.toMatch(/M[\d,.-]+$/);
    expect(boundaryD).toBe('M400,120 L400,180');
  });

  it('scales cleanly in O((C + E + L) log(C + E + L)) on 500 clusters x 1500 labeled edges without quadratic blowup', () => {
    const clusters: ClusterTitleGeometry[] = Array.from({ length: 500 }, (_, i) => ({
      id: `C${i}`,
      frameLeft: i * 400,
      frameRight: i * 400 + 360,
      titleLeft: i * 400 + 130,
      titleRight: i * 400 + 230,
      titleTop: 100,
      titleBottom: 124,
      canShift: true,
    }));
    const edges: ClearanceEdgeInput[] = Array.from({ length: 1500 }, (_, i) => {
      const cIdx = i % 500;
      const x = cIdx * 400 + 180 + (i % 3) * 20 - 20;
      return {
        id: `E${i}`,
        start: `S${i}`,
        end: `T${i}`,
        points: [
          { x, y: 40 },
          { x, y: 200 },
        ],
      };
    });
    const edgeLabels = Array.from({ length: 1500 }, (_, i) => {
      const cIdx = i % 500;
      const cx = cIdx * 400 + 40;
      return { x1: cx - 20, y1: 100, x2: cx + 20, y2: 124 };
    });

    const t0 = performance.now();
    const res = computeSubgraphTitleClearance(clusters, edges, edgeLabels);
    const elapsedMs = performance.now() - t0;

    expect(res.titleShifts.size).toBe(500);
    expect(res.gapBoxesByEdge.size).toBe(0);
    expect(elapsedMs).toBeLessThan(100);
  });
});
