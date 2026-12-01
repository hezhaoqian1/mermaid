import { select } from 'd3';
import { describe, expect, it, vi } from 'vitest';
import { FlowDB } from '../diagrams/flowchart/flowDb.js';
import { setConfig } from '../diagram-api/diagramAPI.js';
import { reset, setSiteConfig } from '../config.js';
import {
  findEdgeIntersections,
  type Crossing,
  type EdgeGeom,
} from '../rendering-util/rendering-elements/lineJump.js';
import {
  edgeLabels,
  insertEdge,
  insertEdgeLabel,
  terminalLabels,
} from '../rendering-util/rendering-elements/edges.js';
import { clusterDb } from '../rendering-util/layout-algorithms/dagre/mermaid-graphlib.js';
import { createCommonLayoutRenderer } from '../rendering-util/layout-algorithms/common/index.js';
import { insertMeasuredNode } from '../rendering-util/createGraph.js';
import { updateNodeBounds } from '../rendering-util/rendering-elements/shapes/util.js';
import { hasKnownNodeBounds } from '../rendering-util/rendering-elements/shapes/knownBounds.js';
import fastdom from '../rendering-util/fastdom.js';
import type { LayoutData, NonClusterNode } from '../rendering-util/types.js';

const bruteForceCrossings = (edges: EdgeGeom[]): Crossing[] => {
  const eps = 1e-6;
  const out: Crossing[] = [];
  for (let i = 0; i < edges.length; i++) {
    const eA = edges[i];
    for (let j = i + 1; j < edges.length; j++) {
      const eB = edges[j];
      for (let si = 0; si < eA.points.length - 1; si++) {
        const a1 = eA.points[si];
        const a2 = eA.points[si + 1];
        const dxA = a2.x - a1.x;
        const dyA = a2.y - a1.y;
        for (let sj = 0; sj < eB.points.length - 1; sj++) {
          const b1 = eB.points[sj];
          const b2 = eB.points[sj + 1];
          const dxB = b2.x - b1.x;
          const dyB = b2.y - b1.y;
          const denom = dxA * dyB - dyA * dxB;
          if (denom === 0) {
            continue;
          }
          const dx = b1.x - a1.x;
          const dy = b1.y - a1.y;
          const tA = (dx * dyB - dy * dxB) / denom;
          const tB = (dx * dyA - dy * dxA) / denom;
          if (tA <= eps || tA >= 1 - eps || tB <= eps || tB >= 1 - eps) {
            continue;
          }
          const point = { x: a1.x + tA * dxA, y: a1.y + tA * dyA };
          const aHoriz = Math.abs(dxA) >= Math.abs(dyA);
          const bHoriz = Math.abs(dxB) >= Math.abs(dyB);
          const jumpOnA = aHoriz !== bHoriz ? aHoriz : false;
          if (jumpOnA) {
            out.push({
              jumpEdgeId: eA.id,
              otherEdgeId: eB.id,
              segIndex: si,
              t: tA,
              point,
            });
          } else {
            out.push({
              jumpEdgeId: eB.id,
              otherEdgeId: eA.id,
              segIndex: sj,
              t: tB,
              point,
            });
          }
        }
      }
    }
  }
  return out;
};

describe('PR-R3 large-graph latency and memory optimizations', () => {
  it('FlowDB handles 1,000 nodes / 1,400 edges / 20 subgraphs with exact edge-ID, class, metadata, and prototype-key parity', () => {
    setSiteConfig({ maxEdges: 5000 });
    reset();
    try {
      setConfig({ flowchart: { htmlLabels: true } });
      const db = new FlowDB();
      db.clear();

      // Register 1,000 nodes (including prototype-named IDs) across 20 subgraphs.
      const nodeIds: string[] = ['toString', 'constructor', 'valueOf'];
      for (let i = 3; i < 1000; i++) {
        nodeIds.push(`N${i}`);
      }
      for (const id of nodeIds) {
        db.addVertex(id, { text: `Node ${id}`, type: 'text' }, 'square', [], [], '', {}, undefined);
      }

      for (let sg = 0; sg < 20; sg++) {
        const start = sg * 50;
        const members = nodeIds.slice(start, start + 50);
        db.addSubGraph({ text: `SG_${sg}` }, members, { text: `Group ${sg}`, type: 'text' });
      }
      // Attempt to re-claim a member already owned by SG_0 into a new subgraph SG_DUP.
      db.addSubGraph({ text: 'SG_DUP' }, [nodeIds[0], 'N999'], { text: 'Dup', type: 'text' });

      // Add 1,400 edges including multi-edges on (toString, constructor) and a named edge.
      const linkType = { type: 'arrow_point', stroke: 'normal', length: 1 };
      db.addSingleLink('toString', 'constructor', linkType, 'customEdge');
      db.addSingleLink('toString', 'constructor', linkType);
      db.addSingleLink('toString', 'constructor', linkType);
      db.addSingleLink('toString', 'constructor', linkType);
      for (let i = 4; i < 1400; i++) {
        const src = nodeIds[i % 999];
        const dst = nodeIds[(i + 1 + (i % 7)) % 1000];
        db.addSingleLink(src, dst, linkType);
      }

      // Apply metadata and class to the user-defined edge ID via O(1) edgeById lookup.
      db.addVertex(
        'customEdge',
        { text: '', type: 'text' },
        undefined,
        [],
        [],
        '',
        {},
        'animate: true'
      );
      db.setClass('customEdge', 'highlightedEdge');

      const data = db.getData();
      expect(data.nodes).toHaveLength(1000 + 21);
      expect(data.edges).toHaveLength(1400);

      const customEdge = data.edges[0];
      expect(customEdge.id).toBe('customEdge');
      expect(customEdge.animate).toBe(true);
      expect(db.getEdges()[0].classes).toContain('highlightedEdge');

      // Parallel auto-generated edges between the same pair preserve exact counter sequence:
      // index 0 is customEdge (count -> 1), index 1 sees count=1 -> counter=2, index 2 sees count=2 -> counter=3, index 3 sees count=3 -> counter=4.
      expect(db.getEdges()[1].id).toBe('L_toString_constructor_2');
      expect(db.getEdges()[2].id).toBe('L_toString_constructor_3');
      expect(db.getEdges()[3].id).toBe('L_toString_constructor_4');

      // Duplicate subgraph membership recorded via O(1) subGraphNodeOwner map.
      expect(data.other.droppedSubGraphMembers).toEqual([
        { node: 'toString', keptBy: 'SG_0', droppedFrom: 'SG_DUP' },
        { node: 'N999', keptBy: 'SG_19', droppedFrom: 'SG_DUP' },
      ]);
    } finally {
      setSiteConfig({});
      reset();
    }
  });

  it('findEdgeIntersections sweep-line matches brute-force 100% and scales cleanly to 600 edges', () => {
    const sampleEdges: EdgeGeom[] = [
      // Horizontal lines
      {
        id: 'h1',
        points: [
          { x: 0, y: 50 },
          { x: 300, y: 50 },
        ],
      },
      {
        id: 'h2',
        points: [
          { x: 0, y: 150 },
          { x: 300, y: 150 },
        ],
      },
      // Vertical lines crossing h1 and h2
      {
        id: 'v1',
        points: [
          { x: 100, y: 0 },
          { x: 100, y: 200 },
        ],
      },
      {
        id: 'v2',
        points: [
          { x: 200, y: 0 },
          { x: 200, y: 200 },
        ],
      },
      // Multi-segment polyline with bends and diagonal crossings
      {
        id: 'poly1',
        points: [
          { x: 20, y: 10 },
          { x: 180, y: 180 },
          { x: 280, y: 20 },
        ],
      },
      // Shared endpoint (must NOT produce a crossing)
      {
        id: 'shared',
        points: [
          { x: 300, y: 50 },
          { x: 400, y: 100 },
        ],
      },
      // Completely disjoint edge far away
      {
        id: 'far',
        points: [
          { x: 2000, y: 2000 },
          { x: 2100, y: 2100 },
        ],
      },
    ];

    const actual = findEdgeIntersections(sampleEdges);
    const expected = bruteForceCrossings(sampleEdges);
    expect(actual).toEqual(expected);
    expect(actual.length).toBeGreaterThanOrEqual(6);

    // 600-edge scale check: 300 horizontal + 300 disjoint short vertical lanes where
    // each vertical crosses exactly 1 horizontal lane -> exactly 300 crossings.
    const largeEdges: EdgeGeom[] = [];
    for (let i = 0; i < 300; i++) {
      const y = i * 20;
      const xStart = i * 30;
      largeEdges.push({
        id: `lh_${i}`,
        points: [
          { x: xStart, y },
          { x: xStart + 20, y },
        ],
      });
      largeEdges.push({
        id: `lv_${i}`,
        points: [
          { x: xStart + 10, y: y - 5 },
          { x: xStart + 10, y: y + 5 },
        ],
      });
    }
    const largeCrossings = findEdgeIntersections(largeEdges);
    expect(largeCrossings).toHaveLength(300);
  });

  it('createCommonLayoutRenderer clears global DOM/cluster maps in finally on both success and error', async () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const rootG = svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'g'));
    const edgeLabelsG = rootG.appendChild(
      document.createElementNS('http://www.w3.org/2000/svg', 'g')
    );

    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      width: 40,
      height: 18,
      top: 0,
      left: 0,
      bottom: 18,
      right: 40,
      toJSON: () => ({}),
    });

    try {
      const baseData: LayoutData = {
        nodes: [],
        edges: [],
        markers: [],
        config: {},
        diagramId: 'pr3-cleanup',
        type: 'flowchart',
      };

      // Success path populates real global maps during measure, then clears them in finally.
      const okRender = createCommonLayoutRenderer({
        measureLayout: async () => {
          await insertEdgeLabel(select(edgeLabelsG), {
            id: 'e_cleanup',
            label: 'lbl',
            startLabelLeft: '1',
          });
          clusterDb.set('c_cleanup', { id: 'c_cleanup' });
          expect(edgeLabels.size).toBe(1);
          expect(terminalLabels.size).toBe(1);
          expect(clusterDb.size).toBe(1);
          return {};
        },
        runLayoutCore: () => undefined,
        paintLayout: () => undefined,
      });

      await okRender(baseData, select(svg) as never);
      expect(edgeLabels.size).toBe(0);
      expect(terminalLabels.size).toBe(0);
      expect(clusterDb.size).toBe(0);

      // Error path still clears all global maps in finally.
      const failRender = createCommonLayoutRenderer({
        measureLayout: async () => {
          await insertEdgeLabel(select(edgeLabelsG), {
            id: 'e_fail',
            label: 'lbl',
            endLabelRight: 'N',
          });
          clusterDb.set('c_fail', { id: 'c_fail' });
          return {};
        },
        runLayoutCore: () => {
          throw new Error('simulated layout failure');
        },
        paintLayout: () => undefined,
      });

      await expect(failRender(baseData, select(svg) as never)).rejects.toThrow(
        'simulated layout failure'
      );
      expect(edgeLabels.size).toBe(0);
      expect(terminalLabels.size).toBe(0);
      expect(clusterDb.size).toBe(0);
    } finally {
      rectSpy.mockRestore();
    }
  });

  it('edges.insertEdge skips path.getTotalLength() when look !== neo or edge is animated', () => {
    setConfig({ flowchart: { curve: 'linear', htmlLabels: true } });
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const edgePathsG = svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'g'));

    const getTotalLengthSpy = vi.fn(() => 100);
    const proto = SVGElement.prototype as unknown as { getTotalLength?: () => number };
    const prevDescriptor = Object.getOwnPropertyDescriptor(proto, 'getTotalLength');
    Object.defineProperty(proto, 'getTotalLength', {
      configurable: true,
      writable: true,
      value: getTotalLengthSpy,
    });

    try {
      const nodeA = { id: 'A', x: 0, y: 0, width: 40, height: 20, shape: 'squareRect' };
      const nodeB = { id: 'B', x: 100, y: 0, width: 40, height: 20, shape: 'squareRect' };
      const baseEdge = {
        id: 'e1',
        start: 'A',
        end: 'B',
        points: [
          { x: 20, y: 0 },
          { x: 80, y: 0 },
        ],
        arrowTypeStart: 'none',
        arrowTypeEnd: 'arrow_point',
        thickness: 'normal',
        pattern: 'solid',
        curve: 'linear',
      };

      // Classic look must not call getTotalLength().
      insertEdge(
        select(edgePathsG),
        { ...baseEdge, id: 'e_classic', look: 'classic' },
        new Map(),
        'flowchart',
        nodeA,
        nodeB,
        'diag-classic',
        true
      );
      expect(getTotalLengthSpy).not.toHaveBeenCalled();

      // Animated neo edge must not call getTotalLength().
      insertEdge(
        select(edgePathsG),
        { ...baseEdge, id: 'e_neo_anim', look: 'neo', animate: true },
        new Map(),
        'flowchart',
        nodeA,
        nodeB,
        'diag-neo-anim',
        true
      );
      expect(getTotalLengthSpy).not.toHaveBeenCalled();

      // Non-animated neo edge DOES call getTotalLength() to compute stroke-dasharray.
      insertEdge(
        select(edgePathsG),
        { ...baseEdge, id: 'e_neo_static', look: 'neo', animate: false },
        new Map(),
        'flowchart',
        nodeA,
        nodeB,
        'diag-neo-static',
        true
      );
      expect(getTotalLengthSpy).toHaveBeenCalledTimes(1);
    } finally {
      if (prevDescriptor) {
        Object.defineProperty(proto, 'getTotalLength', prevDescriptor);
      } else {
        delete proto.getTotalLength;
      }
    }
  });

  it('insertMeasuredNode skips outer getBBox() for knownBounds rects and batches non-rect shapes via fastdom.measure', async () => {
    setConfig({ flowchart: { htmlLabels: true } });
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const nodesG = svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'g'));

    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      width: 60,
      height: 24,
      top: 0,
      left: 0,
      bottom: 24,
      right: 60,
      toJSON: () => ({}),
    });
    const getBBoxSpy = vi.fn(() => ({ x: -45, y: -27, width: 90, height: 54 }));
    const proto = SVGElement.prototype as unknown as {
      getBBox?: () => { x: number; y: number; width: number; height: number };
      getComputedTextLength?: () => number;
    };
    const prevBBox = Object.getOwnPropertyDescriptor(proto, 'getBBox');
    const prevTextLength = Object.getOwnPropertyDescriptor(proto, 'getComputedTextLength');
    Object.defineProperty(proto, 'getBBox', {
      configurable: true,
      writable: true,
      value: getBBoxSpy,
    });
    Object.defineProperty(proto, 'getComputedTextLength', {
      configurable: true,
      writable: true,
      value: () => 60,
    });
    const fastdomMeasureSpy = vi.spyOn(fastdom, 'measure');

    try {
      // Standard squareRect passes exact analytical knownBounds -> zero getBBox() calls.
      const rectNode: NonClusterNode = {
        id: 'rect-1',
        domId: 'rect-1',
        isGroup: false,
        label: 'Hello',
        shape: 'squareRect',
        look: 'classic',
        padding: 15,
      };
      await insertMeasuredNode(select(nodesG), rectNode, { config: {} });
      expect(getBBoxSpy).not.toHaveBeenCalled();
      // squareRect uses labelPaddingX = padding * 2 = 30 -> 60 + 2*30 = 120,
      // and labelPaddingY = padding = 15 -> 24 + 2*15 = 54.
      expect(rectNode.width).toBe(120);
      expect(rectNode.height).toBe(54);

      // Non-knownBounds shape (question diamond) batches outer getBBox() through fastdom.measure.
      fastdomMeasureSpy.mockClear();
      getBBoxSpy.mockClear();
      const diamondNode: NonClusterNode = {
        id: 'diamond-1',
        domId: 'diamond-1',
        isGroup: false,
        label: 'Check',
        shape: 'question',
        look: 'classic',
        padding: 15,
      };
      await insertMeasuredNode(select(nodesG), diamondNode, { config: {} });
      expect(getBBoxSpy).toHaveBeenCalled();
      // fastdom.measure is invoked for label measurement AND for the batched outer node getBBox().
      expect(fastdomMeasureSpy.mock.calls.length).toBeGreaterThanOrEqual(2);

      // htmlLabels: false squareRect must NOT skip outer getBBox() so SVG <text> geometry parity holds.
      fastdomMeasureSpy.mockClear();
      getBBoxSpy.mockClear();
      setConfig({ htmlLabels: false, flowchart: { htmlLabels: false } });
      const svgTextRectNode: NonClusterNode = {
        id: 'rect-svg-text',
        domId: 'rect-svg-text',
        isGroup: false,
        label: 'SVG Text',
        shape: 'squareRect',
        look: 'classic',
        padding: 15,
      };
      await insertMeasuredNode(select(nodesG), svgTextRectNode, {
        config: { htmlLabels: false },
      });
      expect(getBBoxSpy).toHaveBeenCalled();
      expect(fastdomMeasureSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
      expect(svgTextRectNode.width).toBe(90);
      expect(svgTextRectNode.height).toBe(54);

      // C4 nodes with `stereotype !== undefined` render via SVG <text> (c4LabelHelper) even when
      // htmlLabels is true, so they must also take the batched fastdom.measure(getBBox) path.
      fastdomMeasureSpy.mockClear();
      getBBoxSpy.mockClear();
      setConfig({ htmlLabels: true, flowchart: { htmlLabels: true } });
      const c4StereotypeRectNode: NonClusterNode = {
        id: 'rect-c4-stereotype',
        domId: 'rect-c4-stereotype',
        isGroup: false,
        label: 'Payment System',
        stereotype: '<<system>>',
        shape: 'squareRect',
        look: 'classic',
        padding: 15,
      };
      await insertMeasuredNode(select(nodesG), c4StereotypeRectNode, {
        config: { htmlLabels: true },
      });
      expect(getBBoxSpy).toHaveBeenCalled();
      expect(fastdomMeasureSpy).toHaveBeenCalled();
      expect(c4StereotypeRectNode.width).toBe(90);
      expect(c4StereotypeRectNode.height).toBe(54);
    } finally {
      setConfig({ htmlLabels: true, flowchart: { htmlLabels: true } });
      rectSpy.mockRestore();
      fastdomMeasureSpy.mockRestore();
      if (prevBBox) {
        Object.defineProperty(proto, 'getBBox', prevBBox);
      } else {
        delete proto.getBBox;
      }
      if (prevTextLength) {
        Object.defineProperty(proto, 'getComputedTextLength', prevTextLength);
      } else {
        delete proto.getComputedTextLength;
      }
    }
  });

  it('updateNodeBounds rejects non-finite/non-positive knownBounds and falls back to getBBox()', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const rectEl = svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'rect'));
    const fallbackBBox = vi.fn(() => ({ x: 0, y: 0, width: 77, height: 33 }));
    Object.defineProperty(rectEl, 'getBBox', {
      configurable: true,
      writable: true,
      value: fallbackBBox,
    });

    const node: NonClusterNode = {
      id: 'nan-bounds',
      domId: 'nan-bounds',
      isGroup: false,
      label: 'NaN',
      shape: 'squareRect',
    };

    // First mark known with valid positive bounds, then verify invalid bounds clear the flag.
    updateNodeBounds(node, select(rectEl) as never, { width: 50, height: 20 });
    expect(hasKnownNodeBounds(node)).toBe(true);
    expect(fallbackBBox).not.toHaveBeenCalled();

    updateNodeBounds(node, select(rectEl) as never, { width: Number.NaN, height: 10 });
    expect(hasKnownNodeBounds(node)).toBe(false);
    expect(fallbackBBox).toHaveBeenCalledTimes(1);
    expect(node.width).toBe(77);
    expect(node.height).toBe(33);
  });

  it('concurrent insertEdgeLabel calls preserve deterministic edgeLabel and edgeTerminals DOM order', async () => {
    setConfig({ htmlLabels: true, flowchart: { htmlLabels: true } });
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const edgeLabelsG = svg.appendChild(
      document.createElementNS('http://www.w3.org/2000/svg', 'g')
    );
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      width: 30,
      height: 16,
      top: 0,
      left: 0,
      bottom: 16,
      right: 30,
      toJSON: () => ({}),
    });

    try {
      await Promise.all([
        insertEdgeLabel(select(edgeLabelsG), {
          id: 'e1',
          label: 'first',
          startLabelLeft: '1',
          endLabelRight: 'N',
        }),
        insertEdgeLabel(select(edgeLabelsG), {
          id: 'e2',
          label: 'second',
          startLabelRight: '0..1',
        }),
      ]);

      const childClasses = [...edgeLabelsG.children].map((el) => el.getAttribute('class'));
      expect(childClasses).toEqual([
        'edgeLabel',
        'edgeTerminals',
        'edgeTerminals',
        'edgeLabel',
        'edgeTerminals',
      ]);
      const dataIds = [...edgeLabelsG.querySelectorAll('.edgeLabel > .label')].map((el) =>
        el.getAttribute('data-id')
      );
      expect(dataIds).toEqual(['e1', 'e2']);
    } finally {
      rectSpy.mockRestore();
    }
  });
});
