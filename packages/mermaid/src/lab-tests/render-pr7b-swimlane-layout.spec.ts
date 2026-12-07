import { select } from 'd3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import { mermaidAPI } from '../mermaidAPI.js';
import { reset, setConfig } from '../config.js';
import { labelRect } from '../rendering-util/rendering-elements/shapes/labelRect.js';
import { swimlane } from '../rendering-util/rendering-elements/clusters/swimlane.js';
import { measureGroupLabel } from '../rendering-util/createGraph.js';
import { anchorLabelsToPolyline } from '../rendering-util/layout-algorithms/swimlanes/direction/labelAnchoring.js';
import {
  applyBtDirectionTransform,
  applyLrDirectionTransform,
} from '../rendering-util/layout-algorithms/swimlanes/direction/lrTransform.js';
import type { ClusterNode, Edge, LayoutData, Node } from '../rendering-util/types.js';
import type { D3Selection } from '../types.js';

function installSvgMetricsMock() {
  const svgProto = SVGElement.prototype as unknown as Record<string, unknown>;
  const htmlProto = HTMLElement.prototype as unknown as Record<string, unknown>;
  const prevBBox = Object.getOwnPropertyDescriptor(svgProto, 'getBBox');
  const prevLen = Object.getOwnPropertyDescriptor(svgProto, 'getComputedTextLength');
  const prevSvgRect = Object.getOwnPropertyDescriptor(svgProto, 'getBoundingClientRect');
  const prevHtmlRect = Object.getOwnPropertyDescriptor(htmlProto, 'getBoundingClientRect');

  const estimate = (text: string) => {
    let width = 0;
    for (const ch of text) {
      width += /[\u3000-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch) ? 14 : 7.5;
    }
    return { width, height: 20 };
  };

  const makeRect = (x: number, y: number, width: number, height: number) =>
    ({
      x,
      y,
      width,
      height,
      left: x,
      top: y,
      right: x + width,
      bottom: y + height,
      toJSON: () => ({}),
    }) as DOMRect;

  Object.defineProperty(svgProto, 'getBBox', {
    configurable: true,
    writable: true,
    value(this: SVGElement) {
      const tag = this.tagName.toLowerCase();
      if (tag === 'rect') {
        return {
          x: Number(this.getAttribute('x') ?? 0),
          y: Number(this.getAttribute('y') ?? 0),
          width: Number(this.getAttribute('width') ?? 0),
          height: Number(this.getAttribute('height') ?? 0),
        };
      }
      if (tag === 'text') {
        const tspans = [...this.querySelectorAll('tspan')].filter(
          (el) => el.querySelector('tspan') === null
        );
        if (tspans.length > 0) {
          let maxW = 0;
          let totalH = 0;
          for (const ts of tspans) {
            const m = estimate(ts.textContent ?? '');
            if (m.width > maxW) {
              maxW = m.width;
            }
            totalH += m.height;
          }
          // Non-zero y mimics real browser `<text y="-10.1">` baseline offset
          return { x: 0, y: -4, width: maxW, height: totalH };
        }
        const m = estimate(this.textContent ?? '');
        return { x: 0, y: -4, width: m.width, height: m.height };
      }
      if (tag === 'tspan') {
        const m = estimate(this.textContent ?? '');
        return { x: 0, y: 0, width: m.width, height: m.height };
      }
      let minX = Number.POSITIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      for (const child of [...this.children]) {
        const gfx = child as Partial<SVGGraphicsElement>;
        if (child instanceof SVGElement && typeof gfx.getBBox === 'function') {
          const cb = gfx.getBBox();
          if (cb.width === 0 && cb.height === 0) {
            continue;
          }
          minX = Math.min(minX, cb.x);
          minY = Math.min(minY, cb.y);
          maxX = Math.max(maxX, cb.x + cb.width);
          maxY = Math.max(maxY, cb.y + cb.height);
        }
      }
      if (!Number.isFinite(minX)) {
        return { x: 0, y: 0, width: 0, height: 0 };
      }
      return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
    },
  });

  Object.defineProperty(svgProto, 'getComputedTextLength', {
    configurable: true,
    writable: true,
    value(this: SVGElement) {
      return estimate(this.textContent ?? '').width;
    },
  });

  Object.defineProperty(svgProto, 'getBoundingClientRect', {
    configurable: true,
    writable: true,
    value(this: SVGGraphicsElement) {
      const b = this.getBBox();
      return makeRect(b.x, b.y, b.width, b.height);
    },
  });

  Object.defineProperty(htmlProto, 'getBoundingClientRect', {
    configurable: true,
    writable: true,
    value(this: HTMLElement) {
      const text = (this.textContent ?? '').trim();
      const single = estimate(text);
      const maxWStyle = this.style?.maxWidth ?? '';
      const parsedW = Number.parseFloat(maxWStyle);
      const wrapW = Number.isFinite(parsedW) && parsedW > 0 ? parsedW : Number.POSITIVE_INFINITY;
      if (single.width <= wrapW) {
        return makeRect(0, 0, single.width, single.height);
      }
      const lines = Math.ceil(single.width / wrapW);
      return makeRect(0, 0, wrapW, lines * 21);
    },
  });

  return () => {
    const restoreProp = (
      target: Record<string, unknown>,
      key: string,
      desc: PropertyDescriptor | undefined
    ) => {
      if (desc) {
        Object.defineProperty(target, key, desc);
      } else {
        delete target[key];
      }
    };
    restoreProp(svgProto, 'getBBox', prevBBox);
    restoreProp(svgProto, 'getComputedTextLength', prevLen);
    restoreProp(svgProto, 'getBoundingClientRect', prevSvgRect);
    restoreProp(htmlProto, 'getBoundingClientRect', prevHtmlRect);
  };
}

describe('PR #R7B — swimlane-beta LR/TD CJK title bands, SVG edge-label mask & parallel anchoring', () => {
  beforeEach(() => {
    addDiagrams();
    reset();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    reset();
    document.body.innerHTML = '';
  });

  it('sizes background rect on pure-SVG edge-label labelRect nodes while keeping HTML & non-edge-label dummies untouched (P1-2)', async () => {
    const restore = installSvgMetricsMock();
    try {
      // Pure SVG edge-label node gets a padded `.label-rect-bg` rect
      setConfig({ htmlLabels: false, flowchart: { htmlLabels: false } });
      const rootSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      document.body.appendChild(rootSvg);
      const parent = select(rootSvg);

      const svgEdgeLabel = {
        id: 'edge-label-a-b',
        label: '附件校验通过',
        labelType: 'text',
        shape: 'labelRect',
        isEdgeLabel: true,
        maskSvgEdgeLabel: true,
        isGroup: false,
      } as Node;
      await labelRect(parent, svgEdgeLabel);
      const bg = rootSvg.querySelector('rect.label-rect-bg')!;
      expect(bg).not.toBeNull();
      expect(Number(bg.getAttribute('width'))).toBeGreaterThan(80);
      expect(Number(bg.getAttribute('height'))).toBeGreaterThan(20);

      // Non-edge-label dummy (e.g. Dagre self-loop) keeps 0.1×0.1 rect (zero SVG drift)
      rootSvg.innerHTML = '';
      const dummyNode = {
        id: 'A---A---1',
        label: '',
        shape: 'labelRect',
        isGroup: false,
      } as Node;
      await labelRect(parent, dummyNode);
      const dummyRect = rootSvg.querySelector('rect')!;
      expect(dummyRect.getAttribute('class')).toBeNull();
      expect(dummyRect.getAttribute('width')).toBe('0.1');
      expect(dummyRect.getAttribute('height')).toBe('0.1');

      // HTML edge-label node keeps legacy 0.1×0.1 rect (foreignObject div.labelBkg handles bg)
      rootSvg.innerHTML = '';
      setConfig({ htmlLabels: true, flowchart: { htmlLabels: true } });
      await labelRect(parent, { ...svgEdgeLabel, id: 'edge-label-html' } as Node);
      const htmlRect = rootSvg.querySelector('rect')!;
      expect(htmlRect.getAttribute('class')).toBeNull();
      expect(htmlRect.getAttribute('width')).toBe('0.1');
    } finally {
      restore();
    }
  });

  it('measures swimlane titles unwrapped in measureGroupLabel and reserves LR lane height + multi-line title band width (P1-1)', async () => {
    const restore = installSvgMetricsMock();
    try {
      setConfig({ htmlLabels: true, flowchart: { htmlLabels: true } });
      const rootSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      rootSvg.appendChild(g);
      document.body.appendChild(rootSvg);
      const nodesGroup = select(g) as unknown as D3Selection<SVGGElement>;

      const laneNode = {
        id: 'lane1',
        isGroup: true,
        shape: 'swimlane',
        label: '产品运营与企业级客诉工单受理中心',
        padding: 20,
      } as unknown as ClusterNode;
      await measureGroupLabel(nodesGroup, laneNode);
      expect(laneNode.labelBBox).toBeDefined();
      // 16 CJK chars unwrapped = 224px single-line width (not 200px wrapped)
      expect(laneNode.labelBBox!.width).toBeGreaterThanOrEqual(220);
      expect(laneNode.labelBBox!.height).toBeLessThanOrEqual(24);

      // LR transform grows outer lane height to fit rotated title and widens title band on 40-char title
      const lrLayout = {
        nodes: [
          {
            id: 'lane1',
            isGroup: true,
            shape: 'swimlane',
            padding: 10,
            labelBBox: { width: 224, height: 20 },
          },
          {
            id: 'lane2',
            isGroup: true,
            shape: 'swimlane',
            padding: 10,
            labelBBox: { width: 520, height: 20 },
          },
          { id: 'n1', parentId: 'lane1', isGroup: false, x: 0, y: 0, width: 100, height: 50 },
          { id: 'n2', parentId: 'lane2', isGroup: false, x: 240, y: 0, width: 100, height: 50 },
        ],
        edges: [],
      } as unknown as LayoutData;
      expect(applyLrDirectionTransform(lrLayout, 'LR')).toBe(true);
      const outLane1 = lrLayout.nodes.find((n) => n.id === 'lane1')!;
      const outLane2 = lrLayout.nodes.find((n) => n.id === 'lane2')!;
      expect(outLane1.height!).toBeGreaterThanOrEqual(248);
      expect(outLane2.height!).toBeGreaterThanOrEqual(304);
      // 520px title wraps to 2 lines in ~304px lane, so left title band widens past 36px
      const bandWidth = outLane2.groupTitleRect!.right - outLane2.groupTitleRect!.left;
      expect(bandWidth).toBeGreaterThan(36);
      // Both lanes keep identical aligned left title strip width
      expect(outLane1.groupTitleRect!.right - outLane1.groupTitleRect!.left).toBe(bandWidth);
    } finally {
      restore();
    }
  });

  it('respects global htmlLabels: false in swimlane cluster shape and centers SVG title with viewport offset (P1-1)', async () => {
    const restore = installSvgMetricsMock();
    try {
      // Global htmlLabels: false WITHOUT flowchart.htmlLabels explicitly set
      setConfig({ htmlLabels: false });
      const rootSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      document.body.appendChild(rootSvg);
      const parent = select(rootSvg);

      const lrLane = {
        id: 'lane-svg',
        label: '产品运营与企业级客诉工单受理中心',
        direction: 'LR',
        x: 300,
        y: 130,
        width: 600,
        height: 260,
        padding: 10,
        groupTitleRect: { left: 0, right: 36, top: 0, bottom: 260 },
      };
      await swimlane(parent, lrLane);
      // Must render pure SVG <text> (no foreignObject) and NOT mutate horizontal width in LR
      expect(rootSvg.querySelector('foreignObject')).toBeNull();
      expect(lrLane.width).toBe(600);
      const labelTransform = rootSvg.querySelector('g.swimlane-label')!.getAttribute('transform')!;
      // Since mock text getBBox().y = -4, -bbox.height/2 - (-4) = -10 + 4 = -6 (not -10)
      expect(labelTransform).toContain('rotate(-90)');
      expect(labelTransform).toContain(', -6)');
    } finally {
      restore();
    }
  });

  it('anchors parallel edge labels via perpendicular grazing without leaving labels off-edge or overlapping (P1-3)', () => {
    const nodes: Node[] = [
      {
        id: 'lane2',
        isGroup: true,
        shape: 'swimlane',
        x: 200,
        y: 200,
        width: 400,
        height: 300,
      } as Node,
      { id: 'D', parentId: 'lane2', isGroup: false, x: 60, y: 200, width: 60, height: 60 } as Node,
      { id: 'E', parentId: 'lane2', isGroup: false, x: 340, y: 200, width: 60, height: 60 } as Node,
      {
        id: 'lbl1',
        parentId: 'lane2',
        isGroup: false,
        isEdgeLabel: true,
        x: 200,
        y: 340,
        width: 110,
        height: 36,
      } as Node,
      {
        id: 'lbl2',
        parentId: 'lane2',
        isGroup: false,
        isEdgeLabel: true,
        x: 200,
        y: 340,
        width: 110,
        height: 36,
      } as Node,
    ];
    const edges: Edge[] = [
      {
        id: 'e1',
        start: 'D',
        end: 'E',
        labelNodeId: 'lbl1',
        points: [
          { x: 90, y: 192 },
          { x: 310, y: 192 },
        ],
      } as Edge,
      {
        id: 'e2',
        start: 'D',
        end: 'E',
        labelNodeId: 'lbl2',
        points: [
          { x: 90, y: 208 },
          { x: 310, y: 208 },
        ],
      } as Edge,
    ];

    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    anchorLabelsToPolyline(edges, nodeMap);

    const lbl1 = nodeMap.get('lbl1')!;
    const lbl2 = nodeMap.get('lbl2')!;
    // Both labels must stay attached to their own horizontal edge (polyline intersects rect)
    expect(Math.abs(lbl1.y! - 192)).toBeLessThanOrEqual(lbl1.height! / 2);
    expect(Math.abs(lbl2.y! - 208)).toBeLessThanOrEqual(lbl2.height! / 2);
    // And the two parallel labels must NOT overlap each other
    const vertOverlap =
      Math.min(lbl1.y! + lbl1.height! / 2, lbl2.y! + lbl2.height! / 2) -
      Math.max(lbl1.y! - lbl1.height! / 2, lbl2.y! - lbl2.height! / 2);
    expect(vertOverlap).toBeLessThanOrEqual(0);
  });

  it('renders TD multi-line CJK swimlane titles with expanded header clearance and LR pure-SVG pills E2E', async () => {
    const restore = installSvgMetricsMock();
    try {
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        htmlLabels: true,
        flowchart: { htmlLabels: true },
      });

      const tdSource = `swimlane-beta TD
  subgraph s1["企业级多活容灾切换指挥与全链路压测自动化编排泳道"]
    N1["发起"]
    N1b["校验"]
    N1 --> N1b
  end
  subgraph s2["数据库主从强一致切流与跨城同步校验执行泳道"]
    N2["切主"]
  end
  N1 --> N2`;
      const { svg: tdSvg } = await mermaidAPI.render('sw-r7b-td', tdSource);
      expect(tdSvg).not.toContain('NaN');
      const host = document.createElement('div');
      host.innerHTML = tdSvg;
      const titleRects = [...host.querySelectorAll('rect.swimlane-title')];
      expect(titleRects.length).toBe(2);
      // Multi-line TD header expanded cleanly past legacy 36px cap, uniformly across both lanes
      const h0 = Number(titleRects[0].getAttribute('height'));
      const h1 = Number(titleRects[1].getAttribute('height'));
      expect(h0).toBeGreaterThanOrEqual(42);
      expect(h0).toBe(h1);

      // LR htmlLabels: false E2E renders `.label-rect-bg` and includes style rule
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        htmlLabels: false,
        flowchart: { htmlLabels: false },
      });
      const lrSource = `swimlane-beta LR
  subgraph lane1["产品运营与企业级客诉工单受理中心"]
    A["提交工单"] -->|"附件校验通过"| B["自动路由"]
  end`;
      const { svg: lrSvg } = await mermaidAPI.render('sw-r7b-lr-svg', lrSource);
      expect(lrSvg).not.toContain('NaN');
      expect(lrSvg).toContain('.edgeLabel rect.label-rect-bg');
      host.innerHTML = lrSvg;
      const bgRect = host.querySelector('g.edgeLabel rect.label-rect-bg')!;
      expect(bgRect).not.toBeNull();
      expect(Number(bgRect.getAttribute('width'))).toBeGreaterThan(60);
    } finally {
      restore();
    }
  });

  it('clears stale TB swimlaneTitleBandHeight during LR transform and ignores it in LR rendering (Round 2 P1-1)', async () => {
    const restore = installSvgMetricsMock();
    try {
      const lrLayout = {
        nodes: [
          {
            id: 'lane1',
            isGroup: true,
            shape: 'swimlane',
            padding: 10,
            swimlaneTitleBandHeight: 96,
            labelBBox: { width: 120, height: 20 },
          },
          { id: 'n1', parentId: 'lane1', isGroup: false, x: 0, y: 0, width: 100, height: 50 },
        ],
        edges: [],
      } as unknown as LayoutData;
      expect(applyLrDirectionTransform(lrLayout, 'LR')).toBe(true);
      const outLane = lrLayout.nodes.find((n) => n.id === 'lane1') as Node & {
        swimlaneTitleBandHeight?: number;
      };
      expect(outLane.swimlaneTitleBandHeight).toBeUndefined();

      // Even if a caller passes a stale TB swimlaneTitleBandHeight directly into swimlane() in LR,
      // the LR title strip must stay bounded to the LR title width instead of bloating to 96px.
      setConfig({ htmlLabels: true, flowchart: { htmlLabels: true } });
      const rootSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      document.body.appendChild(rootSvg);
      const parent = select(rootSvg);
      await swimlane(parent, {
        id: 'lane-lr-stale',
        label: '短标题',
        direction: 'LR',
        x: 200,
        y: 120,
        width: 400,
        height: 200,
        padding: 10,
        swimlaneTitleBandHeight: 96,
        groupTitleRect: { left: 0, right: 36, top: 20, bottom: 220 },
      });
      const titleRect = rootSvg.querySelector('rect.swimlane-title')!;
      expect(Number(titleRect.getAttribute('width'))).toBe(36);
    } finally {
      restore();
    }
  });

  it('expands top header band cleanly for swimlane-beta BT multi-line CJK titles and refreshes top contentTop/groupTitleRect (Round 2 P1-2)', async () => {
    const restore = installSvgMetricsMock();
    try {
      // Unit check on applyBtDirectionTransform with asymmetric node heights
      const btLayout = {
        direction: 'BT',
        nodes: [
          {
            id: 'lane1',
            isGroup: true,
            shape: 'swimlane',
            x: 100,
            y: 125,
            width: 180,
            height: 366, // [-58, 308]: top margin 38, bottom margin 88 (ready to mirror to top)
            swimlaneContentTop: -20,
            swimlaneTitleBandHeight: 72,
            groupTitleRect: { left: 10, right: 190, top: -58, bottom: 14 },
          },
          { id: 'A', parentId: 'lane1', isGroup: false, x: 100, y: 0, width: 80, height: 40 },
          { id: 'B', parentId: 'lane1', isGroup: false, x: 100, y: 180, width: 80, height: 80 },
        ],
        edges: [],
      } as unknown as LayoutData;
      expect(applyBtDirectionTransform(btLayout)).toBe(true);
      const outLane = btLayout.nodes.find((n) => n.id === 'lane1') as Node & {
        swimlaneContentTop?: number;
      };
      const outB = btLayout.nodes.find((n) => n.id === 'B')!;
      const laneTop = outLane.y! - outLane.height! / 2;
      const highestNodeTop = outB.y! - outB.height! / 2;
      expect(outLane.swimlaneContentTop).toBeCloseTo(highestNodeTop, 6);
      expect(highestNodeTop - laneTop).toBeGreaterThanOrEqual(88);
      expect(outLane.groupTitleRect).toBeDefined();
      expect(outLane.groupTitleRect!.top).toBeCloseTo(laneTop, 6);
      expect(outLane.groupTitleRect!.bottom - outLane.groupTitleRect!.top).toBeCloseTo(72, 6);
      expect(outLane.groupTitleRect!.bottom).toBeLessThan(highestNodeTop);

      // End-to-end swimlane-beta BT render check
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        htmlLabels: true,
        flowchart: { htmlLabels: true },
      });
      const btSource = `swimlane-beta BT
  subgraph s1["企业级多活容灾切换指挥与全链路压测自动化编排泳道"]
    N1["发起"]
    N1b["校验"]
    N1 --> N1b
  end
  subgraph s2["数据库主从强一致切流与跨城同步校验执行泳道"]
    N2["切主"]
  end
  N1 --> N2`;
      const { svg: btSvg } = await mermaidAPI.render('sw-r7b-bt', btSource);
      expect(btSvg).not.toContain('NaN');
      const host = document.createElement('div');
      host.innerHTML = btSvg;
      const titleRects = [...host.querySelectorAll('rect.swimlane-title')];
      expect(titleRects.length).toBe(2);
      const h0 = Number(titleRects[0].getAttribute('height'));
      const h1 = Number(titleRects[1].getAttribute('height'));
      expect(h0).toBeGreaterThanOrEqual(42);
      expect(h0).toBe(h1);
    } finally {
      restore();
    }
  });

  it('places labels on short parallel edges via perpendicular grazing without sibling overlap (Round 2 P1-3)', () => {
    const nodes: Node[] = [
      {
        id: 'lane2',
        isGroup: true,
        shape: 'swimlane',
        x: 200,
        y: 200,
        width: 400,
        height: 300,
      } as Node,
      { id: 'D', parentId: 'lane2', isGroup: false, x: 104, y: 200, width: 60, height: 60 } as Node,
      { id: 'E', parentId: 'lane2', isGroup: false, x: 296, y: 200, width: 60, height: 60 } as Node,
      {
        id: 'lbl1',
        parentId: 'lane2',
        isGroup: false,
        isEdgeLabel: true,
        x: 200,
        y: 340,
        width: 110,
        height: 32,
      } as Node,
      {
        id: 'lbl2',
        parentId: 'lane2',
        isGroup: false,
        isEdgeLabel: true,
        x: 200,
        y: 340,
        width: 110,
        height: 32,
      } as Node,
    ];
    // Segment length = 132px: clears 10px markers on both ends (> 130px) but fails
    // 12px terminal endpoint clearance (< lw + 24 = 134px), exercising tryPerpendicularPool(..., false, false).
    const edges: Edge[] = [
      {
        id: 'e1',
        start: 'D',
        end: 'E',
        labelNodeId: 'lbl1',
        points: [
          { x: 134, y: 192 },
          { x: 266, y: 192 },
        ],
      } as Edge,
      {
        id: 'e2',
        start: 'D',
        end: 'E',
        labelNodeId: 'lbl2',
        points: [
          { x: 134, y: 208 },
          { x: 266, y: 208 },
        ],
      } as Edge,
    ];
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    anchorLabelsToPolyline(edges, nodeMap);

    const lbl1 = nodeMap.get('lbl1')!;
    const lbl2 = nodeMap.get('lbl2')!;
    // Attached to own edge
    expect(Math.abs(lbl1.y! - 192)).toBeLessThanOrEqual(lbl1.height! / 2);
    expect(Math.abs(lbl2.y! - 208)).toBeLessThanOrEqual(lbl2.height! / 2);
    // Neither label overlaps the other label OR crosses the sibling edge rail
    const vertOverlap =
      Math.min(lbl1.y! + lbl1.height! / 2, lbl2.y! + lbl2.height! / 2) -
      Math.max(lbl1.y! - lbl1.height! / 2, lbl2.y! - lbl2.height! / 2);
    expect(vertOverlap).toBeLessThanOrEqual(0);
    expect(lbl1.y! + lbl1.height! / 2).toBeLessThan(208);
    expect(lbl2.y! - lbl2.height! / 2).toBeGreaterThan(192);
  });

  it('does not widen a TD lane past layout width when padding exceeds 16px (Round 2 P1-4)', async () => {
    const restore = installSvgMetricsMock();
    try {
      setConfig({ htmlLabels: true, flowchart: { htmlLabels: true } });
      const rootSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      document.body.appendChild(rootSvg);
      const parent = select(rootSvg);

      const tdLane = {
        id: 'lane-pad-20',
        label: '企业级多活容灾切换指挥与全链路压测自动化编排泳道',
        direction: 'TD',
        x: 200,
        y: 180,
        width: 180,
        height: 260,
        padding: 20,
        swimlaneContentTop: 140,
        swimlaneTitleBandHeight: 72,
      };
      await swimlane(parent, tdLane);
      expect(tdLane.width).toBe(180);
      const titleRect = rootSvg.querySelector('rect.swimlane-title')!;
      expect(Number(titleRect.getAttribute('width'))).toBe(180);
    } finally {
      restore();
    }
  });

  it('renders RL swimlane title band as a right-side vertical strip aligned with groupTitleRect in both HTML and pure-SVG modes', async () => {
    const restore = installSvgMetricsMock();
    try {
      // Unit check: RL with stale TB swimlaneTitleBandHeight and pure SVG (htmlLabels: false)
      setConfig({ htmlLabels: false, flowchart: { htmlLabels: false } });
      const rootSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      document.body.appendChild(rootSvg);
      const parent = select(rootSvg);

      const rlLane = {
        id: 'lane-rl-svg',
        label: '产品运营与企业级客诉工单受理中心',
        direction: 'RL',
        x: 300,
        y: 130,
        width: 600, // spans [0, 600]
        height: 260,
        padding: 10,
        swimlaneTitleBandHeight: 96, // stale TB height must be ignored in RL
        groupTitleRect: { left: 564, right: 600, top: 0, bottom: 260 },
      };
      await swimlane(parent, rlLane);
      expect(rootSvg.querySelector('foreignObject')).toBeNull();
      expect(rlLane.width).toBe(600);
      const titleRect = rootSvg.querySelector('rect.swimlane-title')!;
      const bodyRect = rootSvg.querySelector('rect.swimlane-body')!;
      // Right-side vertical title strip [564, 600] and body [0, 564]
      expect(Number(titleRect.getAttribute('x'))).toBe(564);
      expect(Number(titleRect.getAttribute('width'))).toBe(36);
      expect(Number(titleRect.getAttribute('height'))).toBe(260);
      expect(Number(bodyRect.getAttribute('x'))).toBe(0);
      expect(Number(bodyRect.getAttribute('width'))).toBe(564);
      const transform = rootSvg.querySelector('g.swimlane-label')!.getAttribute('transform')!;
      expect(transform).toContain('translate(582, 130) rotate(90)');
      expect(transform).toContain(', -6)');

      // E2E check: swimlane-beta RL with 2-line ultra-long CJK titles produces right-side vertical strips
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        htmlLabels: true,
        flowchart: { htmlLabels: true },
      });
      const rlSource = `swimlane-beta RL
  subgraph s1["企业级多活容灾切换指挥与全链路压测自动化编排泳道"]
    N1["发起切换"]
  end
  subgraph s2["数据库主从强一致切流与跨城同步校验执行泳道"]
    N2["切主校验"]
  end
  N1 --> N2`;
      const { svg: rlSvg } = await mermaidAPI.render('sw-r7b-rl-e2e', rlSource);
      expect(rlSvg).not.toContain('NaN');
      const host = document.createElement('div');
      host.innerHTML = rlSvg;
      const lanes = [...host.querySelectorAll('g.swimlane')];
      expect(lanes.length).toBe(2);
      for (const lane of lanes) {
        const tRect = lane.querySelector('rect.swimlane-title')!;
        const bRect = lane.querySelector('rect.swimlane-body')!;
        const tx = Number(tRect.getAttribute('x'));
        const tw = Number(tRect.getAttribute('width'));
        const th = Number(tRect.getAttribute('height'));
        const bx = Number(bRect.getAttribute('x'));
        const bw = Number(bRect.getAttribute('width'));
        // Vertical strip on the right of the body, widened cleanly past 36px for 2-line CJK title
        expect(th).toBeGreaterThan(tw);
        expect(tx).toBeCloseTo(bx + bw, 2);
        expect(tw).toBeGreaterThan(36);
      }
    } finally {
      restore();
    }
  });

  it('keeps legacy 0.1x0.1 rect on non-swimlane grid/ddlt pure-SVG edge labels to prevent solid-black boxes (Audit P1-1)', async () => {
    const restore = installSvgMetricsMock();
    try {
      // Unit check: generic grid/ddlt `isEdgeLabel: true` labelRect WITHOUT swimlane `maskSvgEdgeLabel` opt-in
      // must keep the legacy 0.1×0.1 rect with no unstyled `.label-rect-bg` class.
      setConfig({ htmlLabels: false, flowchart: { htmlLabels: false } });
      const rootSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      document.body.appendChild(rootSvg);
      const parent = select(rootSvg);

      const gridEdgeLabel = {
        id: 'grid-edge-label-1',
        label: 'places',
        labelType: 'text',
        shape: 'labelRect',
        isEdgeLabel: true,
        isGroup: false,
      } as Node;
      await labelRect(parent, gridEdgeLabel);
      const rect = rootSvg.querySelector('rect')!;
      expect(rect.getAttribute('class')).toBeNull();
      expect(rect.getAttribute('width')).toBe('0.1');
      expect(rect.getAttribute('height')).toBe('0.1');

      // E2E check: erDiagram + layout: grid + htmlLabels: false must NOT emit unstyled `rect.label-rect-bg`
      // (er/styles.ts only styles `.edgeLabel .label rect`, so a direct-child `rect.label-rect-bg` renders solid #000000).
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        htmlLabels: false,
        layout: 'grid',
      });
      const erSource = `erDiagram
  CUSTOMER ||--o{ ORDER : places`;
      const { svg: erSvg } = await mermaidAPI.render('er-grid-svg-audit-p1-1', erSource);
      expect(erSvg).not.toContain('NaN');
      const host = document.createElement('div');
      host.innerHTML = erSvg;
      expect(host.querySelectorAll('rect.label-rect-bg').length).toBe(0);
    } finally {
      restore();
    }
  });

  it('anchors 240 dense parallel labeled edges in anchorLabelsToPolyline without freezing (< 300ms, Audit P1-2)', () => {
    const edgeCount = 240;
    const nodes: Node[] = [
      {
        id: 'lane-top',
        isGroup: true,
        shape: 'swimlane',
        x: 600,
        y: 600,
        width: 1200,
        height: 1200,
      } as Node,
      {
        id: 'lane-bot',
        isGroup: true,
        shape: 'swimlane',
        x: 600,
        y: 1800,
        width: 1200,
        height: 1200,
      } as Node,
      {
        id: 'src',
        parentId: 'lane-top',
        isGroup: false,
        x: 60,
        y: 600,
        width: 60,
        height: 60,
      } as Node,
      {
        id: 'dst',
        parentId: 'lane-bot',
        isGroup: false,
        x: 1140,
        y: 1800,
        width: 60,
        height: 60,
      } as Node,
    ];
    const edges: Edge[] = [];
    for (let i = 0; i < edgeCount; i++) {
      const labelId = `dense-lbl-${i}`;
      const yCorridor = 120 + i * 4;
      const xJog1 = 180 + (i % 20) * 4;
      const xJog2 = 960 + (i % 20) * 4;
      nodes.push({
        id: labelId,
        parentId: 'lane-top',
        isGroup: false,
        isEdgeLabel: true,
        x: 500,
        y: yCorridor,
        width: 96,
        height: 24,
      } as Node);
      edges.push({
        id: `dense-e-${i}`,
        start: 'src',
        end: 'dst',
        labelNodeId: labelId,
        points: [
          { x: 90, y: yCorridor },
          { x: xJog1, y: yCorridor },
          { x: xJog1, y: yCorridor + 24 },
          { x: xJog2, y: yCorridor + 24 },
          { x: xJog2, y: 1260 + i * 4 },
          { x: 1110, y: 1260 + i * 4 },
        ],
      } as Edge);
    }

    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const start = performance.now();
    anchorLabelsToPolyline(edges, nodeMap);
    const elapsedMs = performance.now() - start;

    expect(elapsedMs, `240 dense parallel edges took ${elapsedMs.toFixed(1)}ms`).toBeLessThan(300);
    // Every anchored label keeps finite coordinates inside a lane
    for (let i = 0; i < edgeCount; i++) {
      const lbl = nodeMap.get(`dense-lbl-${i}`)!;
      expect(Number.isFinite(lbl.x)).toBe(true);
      expect(Number.isFinite(lbl.y)).toBe(true);
    }
  });
});
