import { select } from 'd3';
import { Graph } from 'dagre-d3-es/src/graphlib/index.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import { mermaidAPI } from '../mermaidAPI.js';
import { reset, setConfig } from '../config.js';
import {
  ensureEllipseContainsLabel,
  usecaseEllipse,
} from '../rendering-util/rendering-elements/shapes/usecaseEllipse.js';
import { usecaseBusiness } from '../rendering-util/rendering-elements/shapes/usecaseBusiness.js';
import { prepareUsecaseLayoutData } from '../diagrams/usecase/usecaseRenderer.js';
import { measureGroupLabel } from '../rendering-util/createGraph.js';
import { clearUsecasePackageTabEdgeLabels } from '../rendering-util/layout-algorithms/dagre/index.js';
import {
  buildElkGraphFromLayoutData,
  buildSubgraphLayoutOptions,
} from '../rendering-util/layout-algorithms/elk/render.js';
import type { ClusterNode, LayoutData, Node } from '../rendering-util/types.js';
import type { D3Selection } from '../types.js';
import type { UsecaseLayoutData } from '../diagrams/usecase/usecaseTypes.js';

function installSvgMetricsMock(lineWidthFn?: (text: string) => { width: number; height: number }) {
  const svgProto = SVGElement.prototype as unknown as Record<string, unknown>;
  const htmlProto = HTMLElement.prototype as unknown as Record<string, unknown>;
  const prevBBox = Object.getOwnPropertyDescriptor(svgProto, 'getBBox');
  const prevLen = Object.getOwnPropertyDescriptor(svgProto, 'getComputedTextLength');
  const prevSvgRect = Object.getOwnPropertyDescriptor(svgProto, 'getBoundingClientRect');
  const prevHtmlRect = Object.getOwnPropertyDescriptor(htmlProto, 'getBoundingClientRect');

  const estimate = (text: string) => {
    if (lineWidthFn) {
      return lineWidthFn(text);
    }
    let width = 0;
    for (const ch of text) {
      width += /[\u3000-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch) ? 14 : 7.5;
    }
    return { width, height: 18 };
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
      if (tag === 'ellipse') {
        const rx = Number(this.getAttribute('rx') ?? 0);
        const ry = Number(this.getAttribute('ry') ?? 0);
        return { x: -rx, y: -ry, width: rx * 2, height: ry * 2 };
      }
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
          return { x: 0, y: 0, width: maxW, height: totalH };
        }
        const m = estimate(this.textContent ?? '');
        return { x: 0, y: 0, width: m.width, height: m.height };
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
      const wrapW = 200;
      if (single.width <= wrapW) {
        return makeRect(0, 0, single.width, single.height);
      }
      const lines = Math.ceil(single.width / wrapW);
      return makeRect(0, 0, wrapW, lines * 20);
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

function parseTranslate(transform: string | null): { x: number; y: number } {
  const m = /translate\(\s*([^\s),]+)[\s,]+([^)]+)\)/.exec(transform ?? '');
  return m ? { x: Number(m[1]), y: Number(m[2]) } : { x: 0, y: 0 };
}

describe('PR #R7A — usecase-beta SVG label centering, ellipse fit & package tab clearance', () => {
  beforeEach(() => {
    addDiagrams();
    reset();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    reset();
    document.body.innerHTML = '';
  });

  it('ensureEllipseContainsLabel keeps short labels untouched, expands tall multi-line labels inside norm <= 0.96, and guards NaN', () => {
    // Short single-line label keeps exact base radii (zero drift)
    expect(ensureEllipseContainsLabel(70, 29, 100, 18)).toEqual({ radiusX: 70, radiusY: 29 });

    // Tall 5-line CJK label (140x105) would have norm = hypot(74/90, 55.5/72.5) = 1.12 > 1.0
    const expanded = ensureEllipseContainsLabel(90, 72.5, 140, 105);
    expect(expanded.radiusX).toBeGreaterThan(90);
    expect(expanded.radiusY).toBeGreaterThan(72.5);
    const norm = Math.hypot((140 / 2 + 4) / expanded.radiusX, (105 / 2 + 3) / expanded.radiusY);
    expect(norm).toBeLessThanOrEqual(0.96);

    // Non-finite or zero sizes return base radii safely without NaN
    expect(ensureEllipseContainsLabel(50, 30, 0, 20)).toEqual({ radiusX: 50, radiusY: 30 });
    expect(ensureEllipseContainsLabel(50, 30, Number.NaN, 20)).toEqual({
      radiusX: 50,
      radiusY: 30,
    });
  });

  it('centers usecaseEllipse & usecaseBusiness SVG labels (htmlLabels: false) and keeps tall labels strictly inside ellipse arcs (P1-1)', async () => {
    const restore = installSvgMetricsMock(() => ({ width: 140, height: 100 }));
    try {
      setConfig({ htmlLabels: false, flowchart: { htmlLabels: false } });
      const rootSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      document.body.appendChild(rootSvg);
      const parent = select(rootSvg);

      const node = {
        id: 'uc-tall',
        label: '跨地域三机房单元化故障注入演练',
        labelType: 'text',
        shape: 'usecaseEllipse',
        isGroup: false,
        padding: 20,
        cssClasses: 'default usecase-element usecase-ellipse',
      } as Node;

      await usecaseEllipse(parent, node);
      const labelEl = rootSvg.querySelector('g.label')!;
      const tr = parseTranslate(labelEl.getAttribute('transform'));
      // Left-anchored SVG text (x=0, width=140) MUST be shifted by -70 (not 0!)
      expect(tr.x).toBeCloseTo(-70, 2);

      const ellipse = rootSvg.querySelector('ellipse')!;
      const rx = Number(ellipse.getAttribute('rx'));
      const ry = Number(ellipse.getAttribute('ry'));
      expect(Math.hypot(70 / rx, 50 / ry)).toBeLessThanOrEqual(0.96);

      // Business ellipse also expands to keep all 4 corners strictly inside
      rootSvg.innerHTML = '';
      const bizNode = {
        id: 'uc-biz-tall',
        label: '跨区域核心账务清算',
        labelType: 'text',
        shape: 'usecaseBusiness',
        isGroup: false,
        padding: 20,
        cssClasses: 'default usecase-element usecase-business',
      } as Node;
      await usecaseBusiness(parent, bizNode);
      const bizEllipse = rootSvg.querySelector('ellipse.usecase-business-ellipse')!;
      const brx = Number(bizEllipse.getAttribute('rx'));
      const bry = Number(bizEllipse.getAttribute('ry'));
      expect(Math.hypot(70 / brx, 50 / bry)).toBeLessThanOrEqual(0.96);
    } finally {
      restore();
    }
  });

  it('sets centerLabel on usecaseEllipse & rect only when htmlLabels is false in prepareUsecaseLayoutData', () => {
    const makeData = (): UsecaseLayoutData =>
      ({
        diagramId: 'd',
        markers: [],
        nodes: [
          { id: 'e1', label: 'A', labelType: 'text', shape: 'usecaseEllipse', isGroup: false },
          { id: 'r1', label: 'B', labelType: 'text', shape: 'rect', isGroup: false },
          {
            id: 'g1',
            label: 'C',
            labelType: 'text',
            shape: 'usecaseSystemBoundary',
            isGroup: true,
          },
        ],
        edges: [],
      }) as unknown as UsecaseLayoutData;

    setConfig({ htmlLabels: false });
    const svgData = prepareUsecaseLayoutData(makeData(), 'uc-svg');
    expect(svgData.nodes[0].centerLabel).toBe(true);
    expect(svgData.nodes[1].centerLabel).toBe(true);
    expect(svgData.nodes[2].centerLabel).toBeUndefined();

    setConfig({ htmlLabels: true });
    const htmlData = prepareUsecaseLayoutData(makeData(), 'uc-html');
    expect(htmlData.nodes[0].centerLabel).toBeUndefined();
    expect(htmlData.nodes[1].centerLabel).toBeUndefined();
  });

  it('reserves non-overlapping top clearance for Dagre TD/LR package system boundaries & centers rect/ellipse SVG labels E2E (P1-1 & P1-2)', async () => {
    const restore = installSvgMetricsMock();
    try {
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        layout: 'dagre',
        htmlLabels: false,
        flowchart: { htmlLabels: false },
      });

      const tdSource = `usecase-beta
direction TD
actor Ops("SRE 高可用值班负责人")
systemBoundary sbDrill["多活容灾切换与全链路压测自动化编排控制台"]@{ type: package }
  Drill("跨地域三机房单元化故障注入与流量无损秒级切流自动化演练")
  Verify[核心交易链路监控门禁自动巡检归档中心]
end
Ops -- "触发大促前容灾演练" --> Drill
Drill ..> : include Verify`;

      const { svg: tdSvg } = await mermaidAPI.render('uc-r7a-dagre-td', tdSource);
      expect(tdSvg).not.toContain('NaN');
      const host = document.createElement('div');
      host.innerHTML = tdSvg;

      // Both ellipse and rect SVG labels must be shifted left (negative translate X)
      for (const id of ['Drill', 'Verify']) {
        const nodeG = host.querySelector(`g.node[data-usecase-id="${id}"]`)!;
        const lbl = nodeG.querySelector('g.label')!;
        const { x } = parseTranslate(lbl.getAttribute('transform'));
        expect(x).toBeLessThan(-20);
      }

      // Package tab bottom must stay strictly above child Drill's top edge with breathing room
      const tab = host.querySelector('g.usecase-system-boundary-package rect.boundary-tab')!;
      const tabTop = Number(tab.getAttribute('y'));
      const tabBottom = tabTop + Number(tab.getAttribute('height'));
      const drillG = host.querySelector('g.node[data-usecase-id="Drill"]')!;
      const drillPos = parseTranslate(drillG.getAttribute('transform'));
      const drillRy = Number(drillG.querySelector('ellipse')!.getAttribute('ry'));
      const drillTop = drillPos.y - drillRy;
      expect(drillTop - tabBottom).toBeGreaterThanOrEqual(8);

      // Entry edge label ("触发大促前容灾演练") must NOT overlap the package title tab
      const entryEdgeLabel = [...host.querySelectorAll('g.edgeLabel')].find((el) =>
        (el.textContent ?? '').includes('触发大促前容灾演练')
      )!;
      const edgeLabelPos = parseTranslate(entryEdgeLabel.getAttribute('transform'));
      const clearsAbove = edgeLabelPos.y + 9 <= tabTop;
      const clearsBelow = edgeLabelPos.y - 9 >= tabBottom;
      expect(clearsAbove || clearsBelow).toBe(true);

      // Dagre LR package boundary also keeps tab strictly above child node top
      const lrSource = `usecase-beta
direction LR
actor Buyer("高级会员买家")
systemBoundary sbPay["云原生全链路订单履约与支付清算核心平台"]@{ type: package }
  Pay("多渠道统一支付网关签名验签与结算")
end
Buyer --> Pay`;
      const { svg: lrSvg } = await mermaidAPI.render('uc-r7a-dagre-lr', lrSource);
      expect(lrSvg).not.toContain('NaN');
      host.innerHTML = lrSvg;
      const lrTab = host.querySelector('g.usecase-system-boundary-package rect.boundary-tab')!;
      const lrTabBottom = Number(lrTab.getAttribute('y')) + Number(lrTab.getAttribute('height'));
      const payG = host.querySelector('g.node[data-usecase-id="Pay"]')!;
      const payPos = parseTranslate(payG.getAttribute('transform'));
      const payRy = Number(payG.querySelector('ellipse')!.getAttribute('ry'));
      expect(payPos.y - payRy - lrTabBottom).toBeGreaterThanOrEqual(8);

      // Dagre BT package boundary also keeps tab strictly above child node top
      const btSource = `usecase-beta
direction BT
actor Ops("值班负责人")
systemBoundary sbBt["多活容灾切换与全链路压测自动化编排控制台"]@{ type: package }
  Drill("跨地域三机房单元化故障注入演练")
end
Ops -- "触发演练" --> Drill`;
      const { svg: btSvg } = await mermaidAPI.render('uc-r7a-dagre-bt', btSource);
      expect(btSvg).not.toContain('NaN');
      expect(btSvg).not.toContain('Infinity');
      host.innerHTML = btSvg;
      const btTab = host.querySelector('g.usecase-system-boundary-package rect.boundary-tab')!;
      const btTabBottom = Number(btTab.getAttribute('y')) + Number(btTab.getAttribute('height'));
      const btDrillG = host.querySelector('g.node[data-usecase-id="Drill"]')!;
      const btDrillPos = parseTranslate(btDrillG.getAttribute('transform'));
      const btDrillRy = Number(btDrillG.querySelector('ellipse')!.getAttribute('ry'));
      expect(btDrillPos.y - btDrillRy - btTabBottom).toBeGreaterThanOrEqual(8);
    } finally {
      restore();
    }
  });

  it('guards non-finite endpoints (P0-1), skips toCluster/fromCluster (P1-2), clamps X (P2-1), and guards negative padding (P2-3) in clearUsecasePackageTabEdgeLabels', () => {
    const g = new Graph({ multigraph: true, compound: true });
    g.setGraph({ rankdir: 'TB' });
    g.setNode('pkg', {
      isGroup: true,
      shape: 'usecaseSystemBoundary',
      boundaryType: 'package',
      x: 200,
      y: 250,
      width: 300,
      height: 200,
      padding: -50, // negative padding must be clamped to >= 0 (P2-3)
      labelBBox: { width: 196, height: 36 },
    });
    g.setNode('child', { x: 200, y: 280, width: 120, height: 60 });
    g.setParent('child', 'pkg');
    g.setNode('actorBad', { x: 200, y: Number.NaN, width: 60, height: 60 });
    g.setNode('actorGood', { x: 220, y: 40, width: 60, height: 60 });

    // P0-1: non-finite startNode.y must NEVER write -Infinity to edge.y; P2-1: near-horizontal segment clamps X
    g.setEdge(
      'actorBad',
      'child',
      {
        label: '非有限端点边标签',
        x: 150,
        y: 165, // right on top of tab [top=150, bottom=196]
        width: 110,
        height: 20,
        points: [
          { x: 100, y: 132.0005 },
          { x: 260, y: 132.0018 },
        ],
      },
      'e-nonfinite'
    );

    // P1-2: boundary-targeted edge (toCluster) must NOT be shifted (edges.js clips & shifts it)
    g.setEdge(
      'actorGood',
      'child',
      {
        label: '直指边界标签',
        toCluster: 'pkg',
        x: 150,
        y: 165,
        width: 100,
        height: 20,
        points: [
          { x: 150, y: 70 },
          { x: 150, y: 250 },
        ],
      },
      'e-to-cluster'
    );

    // P1-1 right-half tab coverage: tabLeft = 50, tabWidth = 216 (right = 266); edge at x = 230 overlaps right half
    g.setEdge(
      'actorGood',
      'child',
      {
        label: '命中右半标签页',
        x: 230,
        y: 165,
        width: 80,
        height: 20,
        points: [
          { x: 220, y: 70 },
          { x: 230, y: 165 },
          { x: 200, y: 250 },
        ],
      },
      'e-right-half'
    );

    clearUsecasePackageTabEdgeLabels(g, { subGraphTitleTotalMargin: 0 });

    const nonFiniteEdge = g.edge('actorBad', 'child', 'e-nonfinite');
    expect(Number.isFinite(nonFiniteEdge.y)).toBe(true);
    expect(nonFiniteEdge.y).toBeLessThan(150);
    expect(Number.isFinite(nonFiniteEdge.x)).toBe(true);
    expect(nonFiniteEdge.x).toBeGreaterThanOrEqual(100);
    expect(nonFiniteEdge.x).toBeLessThanOrEqual(260);

    const toClusterEdge = g.edge('actorGood', 'child', 'e-to-cluster');
    expect(toClusterEdge.y).toBe(165);

    const rightHalfEdge = g.edge('actorGood', 'child', 'e-right-half');
    expect(rightHalfEdge.y + 10).toBeLessThanOrEqual(150);
  });

  it('measures usecaseSystemBoundary titles at createText 200px parity for both Dagre & ELK (P1-1 & P1-3) and preserves ELK package padding on algorithm fallback (P2-2)', async () => {
    const restore = installSvgMetricsMock();
    try {
      setConfig({ htmlLabels: false, flowchart: { htmlLabels: false } });
      const rootSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      rootSvg.appendChild(g);
      document.body.appendChild(rootSvg);
      const nodesGroup = select(g) as unknown as D3Selection<SVGGElement>;

      // 30 CJK chars (420px unwrapped) wraps to 3 lines at 200px (vs 1 line at Infinity or 4 lines at 120px)
      const boundaryNode = {
        id: 'sb-3line',
        isGroup: true,
        shape: 'usecaseSystemBoundary',
        boundaryType: 'package',
        label: '多活容灾切换与全链路压测自动化编排与实时风控核心控制台平台',
        labelType: 'text',
        wrappingWidth: 120,
        padding: 20,
      } as unknown as ClusterNode;

      // Even when ELK passes measureWidth = Infinity (unwrapGroupLabels: true), measureGroupLabel wraps at 200px
      await measureGroupLabel(nodesGroup, boundaryNode, Number.POSITIVE_INFINITY);
      expect(boundaryNode.labelBBox).toBeDefined();
      expect(boundaryNode.labelBBox!.width).toBeLessThanOrEqual(205);
      expect(boundaryNode.labelBBox!.height).toBeGreaterThanOrEqual(50); // >= 3 lines * 18px

      // ELK buildSubgraphLayoutOptions adds +14 top padding only for package boundaries, not plain rect clusters
      const pkgOpts = buildSubgraphLayoutOptions(
        {
          shape: 'usecaseSystemBoundary',
          boundaryType: 'package',
          padding: 15,
          labelData: { width: 196, height: 54 },
        },
        undefined,
        undefined
      );
      expect(pkgOpts['elk.padding']).toBe('[top=38,left=24,bottom=24,right=24]');
      expect(pkgOpts['nodeSize.minimum']).toBe('(216, 0)');

      const plainOpts = buildSubgraphLayoutOptions(
        {
          shape: 'rect',
          padding: 15,
          labelData: { width: 196, height: 54 },
        },
        undefined,
        undefined
      );
      expect(plainOpts['elk.padding']).toBe('[top=24,left=24,bottom=24,right=24]');

      // P2-2: cross-boundary edge forcing elk.box fallback back to INCLUDE_CHILDREN preserves package top padding
      const elkLayoutData = {
        direction: 'TB',
        config: { elk: {} },
        nodes: [
          {
            id: 'sbPkg',
            isGroup: true,
            shape: 'usecaseSystemBoundary',
            boundaryType: 'package',
            label: '多活容灾控制台',
            padding: 20,
            labelData: { width: 140, height: 36 },
            metadata: { algorithm: 'elk.box' },
          },
          {
            id: 'c1',
            parentId: 'sbPkg',
            isGroup: false,
            shape: 'usecaseEllipse',
            width: 120,
            height: 60,
          },
          { id: 'ext', isGroup: false, shape: 'usecaseActor', width: 60, height: 80 },
        ],
        edges: [{ id: 'e1', start: 'ext', end: 'c1' }],
      } as unknown as LayoutData;
      const noop = () => undefined;
      const prepared = buildElkGraphFromLayoutData(elkLayoutData, {
        algorithm: 'elk.layered',
        common: { lineBreakRegex: /<br\s*\/?>/gi },
        getConfig: () => ({ flowchart: { wrappingWidth: 200 }, curve: undefined }),
        interpolateToCurve: (_i, defaultCurve) => defaultCurve,
        log: { debug: noop, info: noop, warn: noop, error: noop },
      });
      const pkgElkNode = prepared.nodeDb.sbPkg;
      expect(pkgElkNode.layoutOptions?.['elk.hierarchyHandling']).toBe('INCLUDE_CHILDREN');
      expect(pkgElkNode.layoutOptions?.['elk.padding']).toBe('[top=38,left=24,bottom=24,right=24]');
    } finally {
      restore();
    }
  });
});
