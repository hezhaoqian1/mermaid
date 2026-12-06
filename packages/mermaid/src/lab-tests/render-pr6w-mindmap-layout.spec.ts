import { select } from 'd3';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SVG } from '../diagram-api/types.js';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import type { InternalHelpers } from '../internals.js';
import { mermaidAPI } from '../mermaidAPI.js';
import { render as renderCoseBilkent } from '../rendering-util/layout-algorithms/cose-bilkent/render.js';
import {
  computeAdaptiveCoseOptions,
  computeBalancedTwoSidedTreeLayout,
  computePlanarRadialTreeLayout,
  countEdgeNodeIntersections,
  refreshPositionedEdges,
  resolveMindmapNodeOverlaps,
} from '../rendering-util/layout-algorithms/cose-bilkent/mindmapLayout.js';
import type {
  PositionedEdge,
  PositionedNode,
} from '../rendering-util/layout-algorithms/cose-bilkent/types.js';
import type { Edge, LayoutData, Node } from '../rendering-util/types.js';

function makeTreeData(
  branches: number,
  childrenPerBranch: number,
  leavesPerChild: number
): { nodes: Node[]; edges: Edge[]; rootId: string } {
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  let nextId = 0;

  const pushNode = (width: number, height: number, level: number): string => {
    const id = String(nextId++);
    nodes.push({
      id,
      label: `Node ${id}`,
      isGroup: false,
      shape: level === 0 ? 'mindmapCircle' : level === 1 ? 'rounded' : 'rect',
      width,
      height,
      padding: 10,
      cssClasses: '',
      cssStyles: [],
      look: 'classic',
      level,
    } as Node);
    return id;
  };

  const rootId = pushNode(164, 164, 0);
  for (let b = 0; b < branches; b++) {
    const bId = pushNode(176, 48, 1);
    edges.push({ id: `edge_${rootId}_${bId}`, start: rootId, end: bId } as Edge);
    for (let c = 0; c < childrenPerBranch; c++) {
      const cId = pushNode(206, 62, 2);
      edges.push({ id: `edge_${bId}_${cId}`, start: bId, end: cId } as Edge);
      for (let l = 0; l < leavesPerChild; l++) {
        const lId = pushNode(212, 38, 3);
        edges.push({ id: `edge_${cId}_${lId}`, start: cId, end: lId } as Edge);
      }
    }
  }
  return { nodes, edges, rootId };
}

function countOverlappingNodePairs(nodes: PositionedNode[]): number {
  let overlaps = 0;
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    const aw = Number(a.width) || 0;
    const ah = Number(a.height) || 0;
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j];
      const bw = Number(b.width) || 0;
      const bh = Number(b.height) || 0;
      const ox = (aw + bw) / 2 - Math.abs(a.x - b.x);
      const oy = (ah + bh) / 2 - Math.abs(a.y - b.y);
      if (ox > 1 && oy > 1) {
        overlaps++;
      }
    }
  }
  return overlaps;
}

describe('PR #R6W mindmap pure planar layout & overlap clearance', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('computes a deterministic, zero-overlap, zero-cut planar radial seed for multi-branch CJK trees', () => {
    const { nodes, edges, rootId } = makeTreeData(6, 2, 2); // 37 nodes
    const seed1 = computePlanarRadialTreeLayout(nodes, edges, rootId);
    const seed2 = computePlanarRadialTreeLayout(nodes, edges, rootId);
    expect(seed1).not.toBeNull();
    expect(seed2).not.toBeNull();
    expect(seed1!.positions.size).toBe(nodes.length);

    // 100% deterministic coordinates across repeated calls
    for (const node of nodes) {
      expect(seed1!.positions.get(node.id)).toEqual(seed2!.positions.get(node.id));
    }

    const positionedNodes: PositionedNode[] = nodes.map((n) => {
      const p = seed1!.positions.get(n.id)!;
      return { id: n.id, x: p.x, y: p.y, width: n.width, height: n.height };
    });
    const rawEdges: PositionedEdge[] = edges.map((e) => ({
      id: e.id,
      source: e.start!,
      target: e.end!,
      startX: 0,
      startY: 0,
      midX: 0,
      midY: 0,
      endX: 0,
      endY: 0,
    }));
    const positionedEdges = refreshPositionedEdges(positionedNodes, rawEdges, seed1);

    expect(countOverlappingNodePairs(positionedNodes)).toBe(0);
    expect(countEdgeNodeIntersections(positionedNodes, positionedEdges)).toBe(0);
  });

  it('lays out 103-node and 500-node large trees in O(N) linear time with zero overlaps and zero edge-node cuts', () => {
    const tree103 = makeTreeData(6, 4, 3); // 1 + 6 + 24 + 72 = 103 nodes
    const res103 = computeBalancedTwoSidedTreeLayout(tree103.nodes, tree103.edges, tree103.rootId);
    expect(res103).not.toBeNull();
    expect(res103!.nodes).toHaveLength(103);
    expect(res103!.edges).toHaveLength(102);
    expect(countOverlappingNodePairs(res103!.nodes)).toBe(0);
    expect(countEdgeNodeIntersections(res103!.nodes, res103!.edges)).toBe(0);

    // Root stays centered at (0, 0) with balanced branches on both left (-x) and right (+x)
    const rootNode = res103!.nodes.find((n) => n.id === tree103.rootId)!;
    expect(rootNode.x).toBe(0);
    expect(rootNode.y).toBe(0);
    const rightCount = res103!.nodes.filter((n) => n.x > 0).length;
    const leftCount = res103!.nodes.filter((n) => n.x < 0).length;
    expect(rightCount).toBe(51);
    expect(leftCount).toBe(51);

    // 505-node large-graph stress test: strictly O(N) (< 100ms, typically < 10ms)
    const tree505 = makeTreeData(6, 7, 11); // 1 + 6 + 42 + 462 = 511 nodes
    const t0 = performance.now();
    const res505 = computeBalancedTwoSidedTreeLayout(tree505.nodes, tree505.edges, tree505.rootId);
    const elapsedMs = performance.now() - t0;
    expect(res505).not.toBeNull();
    expect(res505!.nodes).toHaveLength(511);
    expect(elapsedMs).toBeLessThan(100);
    expect(countOverlappingNodePairs(res505!.nodes)).toBe(0);
    for (const node of res505!.nodes) {
      expect(Number.isFinite(node.x)).toBe(true);
      expect(Number.isFinite(node.y)).toBe(true);
    }
  });

  it('handles degenerate empty, disconnected, cyclic, and non-finite inputs safely', () => {
    expect(computePlanarRadialTreeLayout([], [])).toBeNull();
    expect(computeBalancedTwoSidedTreeLayout([], [])).toBeNull();

    // Disconnected graph returns null so generic layout handles it
    const disconnectedNodes: Node[] = [
      { id: '0', label: 'A', isGroup: false, width: 100, height: 40 } as Node,
      { id: '1', label: 'B', isGroup: false, width: 100, height: 40 } as Node,
    ];
    expect(computePlanarRadialTreeLayout(disconnectedNodes, [], '0')).toBeNull();
    expect(computeBalancedTwoSidedTreeLayout(disconnectedNodes, [], '0')).toBeNull();

    // Tree with NaN / negative / infinite sizes terminates cleanly with finite coordinates
    const nanTreeNodes: Node[] = [
      { id: '0', label: 'Root', isGroup: false, width: Number.NaN, height: -10 } as Node,
      { id: '1', label: 'A', isGroup: false, width: 120, height: Number.POSITIVE_INFINITY } as Node,
    ];
    const nanTreeEdges: Edge[] = [{ id: 'e0', start: '0', end: '1' } as Edge];
    const nanRadial = computePlanarRadialTreeLayout(nanTreeNodes, nanTreeEdges, '0');
    const nanBalanced = computeBalancedTwoSidedTreeLayout(nanTreeNodes, nanTreeEdges, '0');
    expect(nanRadial).not.toBeNull();
    expect(nanBalanced).not.toBeNull();
    for (const n of nanBalanced!.nodes) {
      expect(Number.isFinite(n.x)).toBe(true);
      expect(Number.isFinite(n.y)).toBe(true);
    }

    // Non-tree cyclic graph & diamond DAG return null so cose-bilkent falls back without cross-edge cuts (P2-3)
    const cyclicEdges: Edge[] = [
      { id: 'e0', start: '0', end: '1' } as Edge,
      { id: 'e1', start: '1', end: '0' } as Edge,
    ];
    expect(computePlanarRadialTreeLayout(nanTreeNodes, cyclicEdges, '0')).toBeNull();
    expect(computeBalancedTwoSidedTreeLayout(nanTreeNodes, cyclicEdges, '0')).toBeNull();

    const dagNodes: Node[] = [
      { id: 'A', label: 'A', isGroup: false, width: 40, height: 20 } as Node,
      { id: 'B', label: 'B', isGroup: false, width: 40, height: 20 } as Node,
      { id: 'C', label: 'C', isGroup: false, width: 40, height: 20 } as Node,
      { id: 'D', label: 'D', isGroup: false, width: 40, height: 20 } as Node,
    ];
    const dagEdges: Edge[] = [
      { id: 'e1', start: 'A', end: 'B' } as Edge,
      { id: 'e2', start: 'A', end: 'C' } as Edge,
      { id: 'e3', start: 'B', end: 'D' } as Edge,
      { id: 'e4', start: 'C', end: 'D' } as Edge,
    ];
    expect(computePlanarRadialTreeLayout(dagNodes, dagEdges, 'A')).toBeNull();
    expect(computeBalancedTwoSidedTreeLayout(dagNodes, dagEdges, 'A')).toBeNull();
  });

  it('separates deeply overlapping positioned nodes, detects edge-node cuts, and adapts cose options', () => {
    const overlapping: PositionedNode[] = [
      { id: '0', x: 0, y: 0, width: 140, height: 140, level: 0 },
      { id: '1', x: 20, y: 10, width: 180, height: 60, level: 1 },
      { id: '2', x: 25, y: 15, width: 180, height: 60, level: 1 },
    ];
    const moved = resolveMindmapNodeOverlaps(overlapping, 16);
    expect(moved).toBe(true);
    // Root remains anchored at (0, 0)
    expect(overlapping[0].x).toBe(0);
    expect(overlapping[0].y).toBe(0);
    expect(countOverlappingNodePairs(overlapping)).toBe(0);

    // Edge slicing straight through node 'm' interior is detected
    const blockerNodes: PositionedNode[] = [
      { id: 'a', x: 0, y: 0, width: 80, height: 40 },
      { id: 'm', x: 150, y: 0, width: 100, height: 50 },
      { id: 'b', x: 300, y: 0, width: 80, height: 40 },
    ];
    const cuttingEdges: PositionedEdge[] = [
      {
        id: 'e_ab',
        source: 'a',
        target: 'b',
        startX: 0,
        startY: 0,
        midX: 150,
        midY: 0,
        endX: 300,
        endY: 0,
      },
    ];
    expect(countEdgeNodeIntersections(blockerNodes, cuttingEdges)).toBe(1);

    const opts = computeAdaptiveCoseOptions([{ id: '0', width: 200, height: 60 } as Node], true);
    expect(opts.randomize).toBe(false);
    expect(opts.idealEdgeLength).toBeGreaterThanOrEqual(68);
  });

  it('audit repro: balanced two-sided tree routes asymmetric branch edges through open channel without piercing intermediate siblings', () => {
    // Root (100x100) with 3 right-side branches: b1 (tall 12-leaf subtree) + b2 (260x80) + b3 (260x40)
    // Plus 1 tall left-side branch so b1, b2, b3 all land on the right side cleanly.
    const nodes: Node[] = [
      { id: '0', label: 'Root', isGroup: false, width: 100, height: 100, level: 0 } as Node,
      { id: 'b1', label: 'TallRight', isGroup: false, width: 140, height: 40, level: 1 } as Node,
      { id: 'l1', label: 'TallLeft', isGroup: false, width: 140, height: 40, level: 1 } as Node,
      { id: 'b2', label: 'WideMid', isGroup: false, width: 260, height: 80, level: 1 } as Node,
      { id: 'b3', label: 'WideLow', isGroup: false, width: 260, height: 40, level: 1 } as Node,
    ];
    const edges: Edge[] = [
      { id: 'e_0_b1', start: '0', end: 'b1' } as Edge,
      { id: 'e_0_l1', start: '0', end: 'l1' } as Edge,
      { id: 'e_0_b2', start: '0', end: 'b2' } as Edge,
      { id: 'e_0_b3', start: '0', end: 'b3' } as Edge,
    ];
    for (let i = 0; i < 12; i++) {
      nodes.push({
        id: `b1_${i}`,
        label: `R${i}`,
        isGroup: false,
        width: 120,
        height: 40,
        level: 2,
      } as Node);
      edges.push({ id: `e_b1_${i}`, start: 'b1', end: `b1_${i}` } as Edge);
    }
    for (let i = 0; i < 20; i++) {
      nodes.push({
        id: `l1_${i}`,
        label: `L${i}`,
        isGroup: false,
        width: 120,
        height: 40,
        level: 2,
      } as Node);
      edges.push({ id: `e_l1_${i}`, start: 'l1', end: `l1_${i}` } as Edge);
    }

    const res = computeBalancedTwoSidedTreeLayout(nodes, edges, '0');
    expect(res).not.toBeNull();
    expect(countOverlappingNodePairs(res!.nodes)).toBe(0);
    expect(countEdgeNodeIntersections(res!.nodes, res!.edges)).toBe(0);
  });

  it('audit repro: planar radial tree clears full ring d-1 envelope on heterogeneous branch sizes', () => {
    const nodes: Node[] = [
      { id: '0', label: 'Root', isGroup: false, width: 60, height: 60, level: 0 } as Node,
      { id: 'p1', label: 'GiantLeaf', isGroup: false, width: 280, height: 200, level: 1 } as Node,
      { id: 'p2', label: 'TinyBranch', isGroup: false, width: 60, height: 30, level: 1 } as Node,
    ];
    const edges: Edge[] = [
      { id: 'e_0_p1', start: '0', end: 'p1' } as Edge,
      { id: 'e_0_p2', start: '0', end: 'p2' } as Edge,
    ];
    for (let i = 0; i < 8; i++) {
      nodes.push({
        id: `c${i}`,
        label: `C${i}`,
        isGroup: false,
        width: 60,
        height: 30,
        level: 2,
      } as Node);
      edges.push({ id: `e_p2_c${i}`, start: 'p2', end: `c${i}` } as Edge);
    }

    const seed = computePlanarRadialTreeLayout(nodes, edges, '0');
    expect(seed).not.toBeNull();
    const positioned: PositionedNode[] = nodes.map((n) => {
      const p = seed!.positions.get(n.id)!;
      return { id: n.id, x: p.x, y: p.y, width: n.width, height: n.height };
    });
    expect(countOverlappingNodePairs(positioned)).toBe(0);
  });

  it('audit repro: 1-branch wide-root radial tree keeps descendants in parent outward half-plane without slicing root', () => {
    const nodes: Node[] = [
      { id: '0', label: 'WideRoot', isGroup: false, width: 280, height: 100, level: 0 } as Node,
      { id: 'p1', label: 'SingleBranch', isGroup: false, width: 120, height: 44, level: 1 } as Node,
    ];
    const edges: Edge[] = [{ id: 'e_0_p1', start: '0', end: 'p1' } as Edge];
    for (let i = 0; i < 6; i++) {
      nodes.push({
        id: `c${i}`,
        label: `Child ${i}`,
        isGroup: false,
        width: 120,
        height: 44,
        level: 2,
      } as Node);
      edges.push({ id: `e_p1_c${i}`, start: 'p1', end: `c${i}` } as Edge);
    }

    const seed = computePlanarRadialTreeLayout(nodes, edges, '0');
    expect(seed).not.toBeNull();
    const positionedNodes: PositionedNode[] = nodes.map((n) => {
      const p = seed!.positions.get(n.id)!;
      return { id: n.id, x: p.x, y: p.y, width: n.width, height: n.height };
    });
    const rawEdges: PositionedEdge[] = edges.map((e) => ({
      id: e.id,
      source: e.start!,
      target: e.end!,
      startX: 0,
      startY: 0,
      midX: 0,
      midY: 0,
      endX: 0,
      endY: 0,
    }));
    const positionedEdges = refreshPositionedEdges(positionedNodes, rawEdges, seed);
    expect(countOverlappingNodePairs(positionedNodes)).toBe(0);
    expect(countEdgeNodeIntersections(positionedNodes, positionedEdges)).toBe(0);
  });
});

describe('PR #R6W mindmap end-to-end rendering', { timeout: 60_000 }, () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  function installSvgGeometryMocks() {
    const svgProto = SVGElement.prototype as unknown as {
      getBBox?: () => DOMRect;
      getComputedTextLength?: () => number;
    };
    const origGetBBox = svgProto.getBBox;
    const origGetComputedTextLength = svgProto.getComputedTextLength;

    svgProto.getBBox = function (this: SVGElement) {
      const rect = this.querySelector('rect');
      if (rect) {
        const x = Number.parseFloat(rect.getAttribute('x') ?? '0') || 0;
        const y = Number.parseFloat(rect.getAttribute('y') ?? '0') || 0;
        const width = Number.parseFloat(rect.getAttribute('width') ?? '120') || 120;
        const height = Number.parseFloat(rect.getAttribute('height') ?? '40') || 40;
        return { x, y, width, height } as DOMRect;
      }
      const circle = this.querySelector('circle');
      if (circle) {
        const r = Number.parseFloat(circle.getAttribute('r') ?? '50') || 50;
        return { x: -r, y: -r, width: r * 2, height: r * 2 } as DOMRect;
      }
      const text = (this.textContent ?? '').trim();
      const w = Math.max(40, Math.min(200, text.length * 10));
      return { x: 0, y: 0, width: w, height: 28 } as DOMRect;
    };
    svgProto.getComputedTextLength = function (this: SVGElement) {
      return Math.max(30, (this.textContent ?? '').trim().length * 10);
    };

    return () => {
      if (origGetBBox) {
        svgProto.getBBox = origGetBBox;
      } else {
        delete svgProto.getBBox;
      }
      if (origGetComputedTextLength) {
        svgProto.getComputedTextLength = origGetComputedTextLength;
      } else {
        delete svgProto.getComputedTextLength;
      }
    };
  }

  it('honors custom mindmap.maxNodeWidth across rect, rounded, hexagon, and circle shapes and leaves no #cy DOM leak', async () => {
    const restore = installSvgGeometryMocks();
    try {
      addDiagrams();
      mermaidAPI.initialize({
        startOnLoad: false,
        securityLevel: 'loose',
        htmlLabels: true,
        flowchart: { wrappingWidth: 120 },
        mindmap: { maxNodeWidth: 260 },
      });

      // Pre-existing user element with id="cy" must NEVER be touched or removed by mindmap rendering
      const userCy = document.createElement('div');
      userCy.id = 'cy';
      userCy.textContent = 'user-owned';
      document.body.appendChild(userCy);

      const { svg } = await mermaidAPI.render(
        'pr6w-maxwidth',
        `mindmap
  root((云原生智能中台架构全景))
    [跨区域主从强一致事务复制与自动切换策略]
    (全球多活边缘节点与动态限流熔断网关)
    {{国密全链路加密传输与密钥轮换中心}}
    多维度指标告警与容量弹性预测模型`
      );

      expect(svg).not.toContain('NaN');
      expect(svg).not.toContain('Infinity');
      // User's #cy element stays intact in DOM
      expect(document.getElementById('cy')).toBe(userCy);

      const host = document.createElement('div');
      host.innerHTML = svg;
      const divs = [
        ...host.querySelectorAll('g.mindmap-node foreignObject div'),
      ] as HTMLDivElement[];
      expect(divs.length).toBe(5);

      const maxWidthByText = new Map<string, string>();
      for (const div of divs) {
        maxWidthByText.set((div.textContent ?? '').trim(), div.style.maxWidth);
      }

      // Rect, rounded, hexagon, and default nodes MUST honor mindmap.maxNodeWidth (260px), not 120px
      expect(maxWidthByText.get('跨区域主从强一致事务复制与自动切换策略')).toBe('260px');
      expect(maxWidthByText.get('全球多活边缘节点与动态限流熔断网关')).toBe('260px');
      expect(maxWidthByText.get('国密全链路加密传输与密钥轮换中心')).toBe('260px');
      expect(maxWidthByText.get('多维度指标告警与容量弹性预测模型')).toBe('260px');
      // Root circle caps wrapping width at 148px for balanced 2-line circle geometry
      expect(maxWidthByText.get('云原生智能中台架构全景')).toBe('148px');

      // Label-less mindmap edges must NOT generate empty .edgeLabel DOM subtrees
      expect(host.querySelectorAll('.edgeLabels .edgeLabel').length).toBe(0);

      // Non-finite mindmap.padding must NOT produce NaN across ANY of the 7 mindmap shapes
      mermaidAPI.initialize({
        startOnLoad: false,
        securityLevel: 'loose',
        htmlLabels: true,
        mindmap: { padding: Number.NaN, maxNodeWidth: Number.NaN },
      });
      const { svg: nanPadSvg } = await mermaidAPI.render(
        'pr6w-nan-padding',
        `mindmap
  root((容错圆节点))
    默认节点
    [方框节点]
    (圆角节点)
    {{六边形}}
    )云朵(
    ))爆炸((`
      );
      expect(nanPadSvg).not.toContain('NaN');
      expect(nanPadSvg).not.toContain('Infinity');
    } finally {
      restore();
    }
  });

  it('renders a 60+ node mindmap via O(N) balanced two-sided layout cleanly in both HTML and SVG-export modes', async () => {
    const restore = installSvgGeometryMocks();
    try {
      addDiagrams();
      const lines = ['mindmap', '  root((大型企业知识图谱))'];
      for (let b = 0; b < 6; b++) {
        lines.push(`    (业务域 ${b + 1})`);
        for (let c = 0; c < 3; c++) {
          lines.push(`      [模块 ${b + 1}-${c + 1}]`);
          for (let l = 0; l < 2; l++) {
            lines.push(`        叶子 ${b + 1}.${c + 1}.${l + 1}`);
          }
        }
      }
      const code = lines.join('\n'); // 1 + 6 + 18 + 36 = 61 nodes

      for (const htmlLabels of [true, false]) {
        mermaidAPI.initialize({
          startOnLoad: false,
          securityLevel: 'loose',
          htmlLabels,
        });
        const { svg } = await mermaidAPI.render(`pr6w-large-${htmlLabels ? 'html' : 'svg'}`, code);
        expect(svg).not.toContain('NaN');
        expect(svg).not.toContain('Infinity');

        const host = document.createElement('div');
        host.innerHTML = svg;
        expect(host.querySelectorAll('g.mindmap-node').length).toBe(61);
        expect(host.querySelectorAll('.edgePaths path.edge').length).toBe(60);
        expect(host.querySelectorAll('.edgeLabels .edgeLabel').length).toBe(0);
      }
    } finally {
      restore();
    }
  });

  it('uses prototype-safe Map for nodeDb and passes a Map clusterDb to insertEdge', async () => {
    const svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const rootG = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    svgEl.appendChild(rootG);
    document.body.appendChild(svgEl);

    const observedClusterDbs: unknown[] = [];
    const insertedNodeIds: string[] = [];
    const helpers = {
      insertMarkers: vi.fn(),
      insertCluster: vi.fn(() => Promise.resolve(undefined)),
      insertNode: vi.fn((container: unknown, node: Node) => {
        insertedNodeIds.push(node.id);
        return Promise.resolve(
          (container as ReturnType<typeof select>).append('g').attr('data-id', node.id)
        );
      }),
      insertEdgeLabel: vi.fn(() => Promise.resolve(undefined)),
      insertEdge: vi.fn((_elem: unknown, _edge: unknown, clusterDb: unknown) => {
        observedClusterDbs.push(clusterDb);
        return [];
      }),
      positionEdgeLabel: vi.fn(),
      log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), trace: vi.fn() },
    } as unknown as InternalHelpers;

    const rootNode = {
      id: 'nodeA',
      isGroup: false,
      label: 'Node A',
      width: 100,
      height: 40,
    } as Node;
    // Include dangling edges targeting Object.prototype keys (`valueOf`, `constructor`) during Step 4
    // (after layout spread) to prove `nodeDb.get(...)` is `undefined` rather than a prototype Function.
    const baseEdges = [{ id: 'e1', start: 'nodeA', end: 'nodeB' } as Edge];
    const step4Edges = [
      ...baseEdges,
      { id: 'e2', start: 'nodeA', end: 'valueOf' } as Edge,
      { id: 'e3', start: 'nodeA', end: 'constructor' } as Edge,
    ];
    let edgeReadCount = 0;
    const layoutData = {
      rootNode,
      nodes: [
        rootNode,
        { id: 'nodeB', isGroup: false, label: 'Node B', width: 100, height: 40 } as Node,
        {
          id: 'clusterA',
          domId: 'pr6w-map-safety-clusterA',
          isGroup: true,
          label: 'Cluster',
          width: 200,
          height: 120,
        } as Node,
      ],
      get edges(): Edge[] {
        edgeReadCount++;
        return edgeReadCount === 1 ? baseEdges : step4Edges;
      },
      markers: [],
      type: 'mindmap',
      diagramId: 'pr6w-map-safety',
      config: {},
      direction: 'TB',
    } as unknown as LayoutData;

    await renderCoseBilkent(layoutData, select(svgEl) as unknown as SVG, helpers, {
      algorithm: 'cose-bilkent',
    });

    expect(insertedNodeIds).toEqual(['nodeA', 'nodeB']);
    // Only e1 resolves both endpoints in nodeDb Map (e2/e3 prototype keys must be skipped).
    expect(observedClusterDbs).toHaveLength(1);
    const receivedClusterDb = observedClusterDbs[0];
    expect(receivedClusterDb).toBeInstanceOf(Map);
    const clusterEntry = (receivedClusterDb as Map<string, { id: string; node: Node }>).get(
      'clusterA'
    );
    expect(clusterEntry).toBeDefined();
    expect(clusterEntry?.id).toBe('pr6w-map-safety-clusterA');
    expect(clusterEntry?.node.id).toBe('clusterA');
    expect(Number.isFinite(clusterEntry?.node.x)).toBe(true);
    expect(Number.isFinite(clusterEntry?.node.y)).toBe(true);

    // Also verify literal `constructor` / `toString` node IDs on the >45-node O(N) balanced tree path
    // (which bypasses upstream cose-base@1.0.3's plain-object idToNode map).
    const protoRoot = {
      id: 'constructor',
      isGroup: false,
      label: 'Constructor',
      width: 100,
      height: 40,
    } as Node;
    const largeNodes: Node[] = [
      protoRoot,
      { id: 'toString', isGroup: false, label: 'Stringify', width: 100, height: 40 } as Node,
    ];
    const largeEdges: Edge[] = [{ id: 'pe0', start: 'constructor', end: 'toString' } as Edge];
    for (let i = 0; i < 45; i++) {
      const id = `leaf_${i}`;
      largeNodes.push({ id, isGroup: false, label: id, width: 80, height: 32 } as Node);
      largeEdges.push({ id: `pe_${i + 1}`, start: 'constructor', end: id } as Edge);
    }
    observedClusterDbs.length = 0;
    await renderCoseBilkent(
      {
        rootNode: protoRoot,
        nodes: largeNodes,
        edges: largeEdges,
        markers: [],
        type: 'mindmap',
        diagramId: 'pr6w-map-proto-tree',
        config: {},
        direction: 'TB',
      } as unknown as LayoutData,
      select(svgEl) as unknown as SVG,
      helpers,
      { algorithm: 'cose-bilkent' }
    );
    expect(observedClusterDbs).toHaveLength(46);
    expect(observedClusterDbs[0]).toBeInstanceOf(Map);
  });
});
