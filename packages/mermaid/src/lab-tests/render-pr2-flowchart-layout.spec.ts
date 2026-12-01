import { JSDOM } from 'jsdom';
import { select } from 'd3';
import { describe, expect, it } from 'vitest';
import mermaid from '../mermaid.js';
import { mermaidAPI } from '../mermaidAPI.js';
import {
  measureDagreLayout,
  prepareLayoutForDagre,
  runDagreLayoutCore,
} from '../rendering-util/layout-algorithms/dagre/index.js';
import type { LayoutData } from '../rendering-util/types.js';

const measureTextPx = (text: string): number => {
  let width = 0;
  for (const ch of text) {
    width += (ch.codePointAt(0) ?? 0) > 0xff ? 16 : 8.5;
  }
  return width;
};

const measureHtmlLines = (el: Element): { width: number; height: number } => {
  const html = el.innerHTML || '';
  const rawSegments = html
    .replace(/<\/p>\s*<p>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const segments = rawSegments.length > 0 ? rawSegments : [(el.textContent ?? '').trim()];

  const style = (el as HTMLElement).style;
  const maxWidthPx = style?.width?.endsWith('px') ? Number.parseFloat(style.width) : 0;
  const isFixed = style?.tableLayout === 'fixed' && maxWidthPx > 0;

  let maxLineW = 0;
  let totalLines = 0;
  for (const seg of segments) {
    const segW = measureTextPx(seg);
    if (isFixed && segW > maxWidthPx) {
      totalLines += Math.ceil(segW / maxWidthPx);
      maxLineW = Math.max(maxLineW, maxWidthPx);
    } else {
      totalLines += 1;
      maxLineW = Math.max(maxLineW, segW);
    }
  }
  return {
    width: Math.max(maxLineW, 1),
    height: Math.max(totalLines, 1) * 24,
  };
};

const measureSvgTextElement = (el: Element): { width: number; height: number } => {
  const outerTspans = [...el.querySelectorAll('tspan.text-outer-tspan')];
  if (outerTspans.length > 0) {
    const widths = outerTspans.map((tspan) => measureTextPx(tspan.textContent ?? ''));
    return {
      width: Math.max(...widths, 1),
      height: outerTspans.length * 18,
    };
  }
  const text = el.textContent ?? '';
  const lines = text.split('\n');
  return {
    width: Math.max(...lines.map((line) => measureTextPx(line)), 1),
    height: Math.max(lines.length, 1) * 18,
  };
};

const setupRealisticDom = () => {
  const oldWindow = globalThis.window;
  const oldDocument = globalThis.document;
  const oldMutationObserver = globalThis.MutationObserver;

  const dom = new JSDOM('<html lang="en"><body><div id="container"></div></body></html>', {
    url: 'http://localhost/',
    resources: 'usable',
    beforeParse(window) {
      const elementProto = window.Element.prototype as Element & {
        getComputedTextLength: () => number;
        getBBox: () => { x: number; y: number; width: number; height: number };
      };
      elementProto.getComputedTextLength = function () {
        return measureTextPx(this.textContent ?? '');
      };

      window.HTMLElement.prototype.getBoundingClientRect = function () {
        const { width, height } = measureHtmlLines(this);
        return {
          x: 0,
          y: 0,
          width,
          height,
          top: 0,
          left: 0,
          bottom: height,
          right: width,
          toJSON: () => ({}),
        };
      };

      elementProto.getBBox = function () {
        const tag = this.tagName.toLowerCase();
        if (tag === 'rect') {
          return {
            x: Number.parseFloat(this.getAttribute('x') ?? '0') || 0,
            y: Number.parseFloat(this.getAttribute('y') ?? '0') || 0,
            width: Number.parseFloat(this.getAttribute('width') ?? '0') || 0,
            height: Number.parseFloat(this.getAttribute('height') ?? '0') || 0,
          };
        }
        if (tag === 'polygon') {
          const pairs = (this.getAttribute('points') ?? '')
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .map((p) => p.split(',').map(Number));
          if (pairs.length > 0) {
            const xs = pairs.map(([x]) => x);
            const ys = pairs.map(([, y]) => y);
            const minX = Math.min(...xs);
            const minY = Math.min(...ys);
            return {
              x: minX,
              y: minY,
              width: Math.max(...xs) - minX,
              height: Math.max(...ys) - minY,
            };
          }
        }
        if (tag === 'text' || tag === 'tspan') {
          const { width, height } = measureSvgTextElement(this);
          return { x: 0, y: 0, width, height };
        }
        if (tag === 'foreignobject') {
          const div = this.children[0];
          if (div) {
            const { width, height } = measureHtmlLines(div);
            return { x: 0, y: 0, width, height };
          }
        }
        const getChildBBox = (child: Element) =>
          (
            child as unknown as {
              getBBox: () => { x: number; y: number; width: number; height: number };
            }
          ).getBBox();
        // Container `<g>`: prefer child polygon/rect bounds, then foreignObject/text.
        const shape = this.querySelector('polygon, rect');
        if (shape) {
          return getChildBBox(shape);
        }
        const fo = this.querySelector('foreignObject');
        if (fo) {
          return getChildBBox(fo);
        }
        const txt = this.querySelector('text');
        if (txt) {
          return getChildBBox(txt);
        }
        return { x: 0, y: 0, width: 80, height: 40 };
      };
    },
  });

  globalThis.window = dom.window as unknown as Window & typeof globalThis;
  globalThis.document = dom.window.document;
  globalThis.MutationObserver = undefined as unknown as typeof MutationObserver;

  return () => {
    globalThis.window = oldWindow;
    globalThis.document = oldDocument;
    globalThis.MutationObserver = oldMutationObserver;
  };
};

describe('PR-R2 flowchart text wrapping, Dagre subgraph titles, and Neo hexagon regressions', () => {
  it('render-03 Panel A (htmlLabels: false): fixes inline CJK markdown spaces, mixed PaymentAPI wrapping, and orphan punctuation', async () => {
    const restore = setupRealisticDom();
    try {
      await mermaid.registerExternalDiagrams([]);
      mermaid.initialize({
        deterministicIds: true,
        deterministicIDSeed: '',
        htmlLabels: false,
        flowchart: { htmlLabels: false, wrappingWidth: 120 },
        logLevel: 5,
      });

      const { svg } = await mermaidAPI.render(
        'pr2-render-03-a',
        `flowchart TD
  A["\`订单**支付**模块与**风控**系统\`"] --> B["\`调用核心订单PaymentAPI获取详情，然后回调通知。\`"]`
      );
      const doc = new JSDOM(svg).window.document;

      const nodeTexts = [...doc.querySelectorAll('.node text')];
      expect(nodeTexts.length).toBeGreaterThanOrEqual(2);

      // Node A: inline markdown must contain zero spurious spaces.
      const nodeAText = nodeTexts.find((el) => el.textContent?.includes('风控'));
      expect(nodeAText?.textContent).toBe('订单支付模块与风控系统');

      // Node B: wrapped lines must never chop `PaymentAPI` mid-word or orphan `。`/`，`.
      const nodeBText = nodeTexts.find((el) => el.textContent?.includes('PaymentAPI'));
      expect(nodeBText).toBeTruthy();
      const linesB = [...nodeBText!.querySelectorAll('tspan.text-outer-tspan')].map(
        (t) => t.textContent ?? ''
      );
      expect(linesB.length).toBeGreaterThan(1);
      expect(linesB.join('')).toBe('调用核心订单PaymentAPI获取详情，然后回调通知。');
      expect(linesB.some((line) => line.includes('PaymentAPI'))).toBe(true);
      for (const line of linesB) {
        expect(line).not.toMatch(/^[!),.:;?、。》」』】！），：；？]/);
      }
    } finally {
      restore();
    }
  });

  it('render-03 Panel B (htmlLabels: true): constrains unbreakable URL labels to wrappingWidth via fixed table layout', async () => {
    const restore = setupRealisticDom();
    try {
      await mermaid.registerExternalDiagrams([]);
      mermaid.initialize({
        deterministicIds: true,
        deterministicIDSeed: '',
        htmlLabels: true,
        flowchart: { htmlLabels: true, wrappingWidth: 120 },
        logLevel: 5,
      });

      const { svg } = await mermaidAPI.render(
        'pr2-render-03-b',
        `flowchart TD
  D{"验证超长URL:<br/>https://api.payments.example.com/v2/checkout/sessions/create"}`
      );
      const doc = new JSDOM(svg).window.document;
      const div = doc.querySelector<HTMLDivElement>('.node foreignObject div');
      expect(div).toBeTruthy();
      expect(div?.style.width).toBe('120px');
      expect(div?.style.tableLayout).toBe('fixed');
      expect(div?.style.overflowWrap).toBe('anywhere');
    } finally {
      restore();
    }
  });

  it('render-04 Panel A (Dagre TD): reserves multi-line CJK title clearance, arrowhead clearance, and sibling cluster width with zero leaked spacers', async () => {
    const restore = setupRealisticDom();
    try {
      await mermaid.registerExternalDiagrams([]);
      mermaid.initialize({
        deterministicIds: true,
        deterministicIDSeed: '',
        htmlLabels: true,
        flowchart: { htmlLabels: true },
        logLevel: 5,
      });

      const data4Layout: LayoutData = {
        type: 'flowchart-v2',
        diagramId: 'pr2-render-04-a',
        direction: 'TB',
        config: {
          flowchart: { htmlLabels: true, nodeSpacing: 50, rankSpacing: 50 },
        },
        nodes: [
          {
            id: 'S1',
            domId: 'pr2-S1',
            label: '子图一：核心订单与<br/>多行标题测试',
            shape: 'rect',
            isGroup: true,
            padding: 8,
          },
          {
            id: 'S2',
            domId: 'pr2-S2',
            label: '子图二：支付服务处理模块',
            shape: 'rect',
            isGroup: true,
            padding: 8,
          },
          {
            id: 'S3',
            domId: 'pr2-S3',
            label: '子图三：风控审计回调模块',
            shape: 'rect',
            isGroup: true,
            padding: 8,
          },
          {
            id: 'A',
            domId: 'pr2-A',
            parentId: 'S1',
            label: '订单节点',
            shape: 'rect',
            isGroup: false,
            padding: 15,
          },
          {
            id: 'B',
            domId: 'pr2-B',
            parentId: 'S2',
            label: '支付节点',
            shape: 'rect',
            isGroup: false,
            padding: 15,
          },
          {
            id: 'C',
            domId: 'pr2-C',
            parentId: 'S3',
            label: '风控节点',
            shape: 'rect',
            isGroup: false,
            padding: 15,
          },
        ],
        edges: [
          { id: 'L_A_B', start: 'A', end: 'B', label: '' },
          { id: 'L_A_C', start: 'A', end: 'C', label: '' },
        ],
      };

      const preparedLayout = prepareLayoutForDagre(data4Layout);
      const element = select(document.querySelector('#container')!).append('svg').append('g');
      const measuredLayout = await measureDagreLayout(data4Layout, { element, preparedLayout });
      runDagreLayoutCore(data4Layout, { element, preparedLayout });

      // Zero leaked temporary spacer nodes in either graph or LayoutData.
      expect(
        measuredLayout.graph
          .nodes()
          .filter((id: string) => id.includes('__mermaid_cluster_title__'))
      ).toHaveLength(0);
      expect(
        data4Layout.nodes.filter((n) => n.id.includes('__mermaid_cluster_title__'))
      ).toHaveLength(0);

      const byId = new Map(data4Layout.nodes.map((n) => [n.id, n]));
      const s1 = byId.get('S1')!;
      const s2 = byId.get('S2')!;
      const s3 = byId.get('S3')!;
      const nodeA = byId.get('A')!;
      const nodeB = byId.get('B')!;
      const nodeC = byId.get('C')!;

      // S1 has measured 2-line labelBBox (~48px) and strictly clears child A.
      expect(s1.labelBBox?.height).toBeGreaterThanOrEqual(48);
      const s1TitleBottom = s1.y! - s1.height! / 2 + s1.labelBBox!.height;
      const aTop = nodeA.y! - nodeA.height! / 2;
      expect(aTop - s1TitleBottom).toBeGreaterThanOrEqual(12);

      // S2 and S3 titles clear incoming arrowheads above B and C.
      const s2TitleBottom = s2.y! - s2.height! / 2 + s2.labelBBox!.height;
      const bTop = nodeB.y! - nodeB.height! / 2;
      expect(bTop - s2TitleBottom).toBeGreaterThanOrEqual(16);

      const s3TitleBottom = s3.y! - s3.height! / 2 + s3.labelBBox!.height;
      const cTop = nodeC.y! - nodeC.height! / 2;
      expect(cTop - s3TitleBottom).toBeGreaterThanOrEqual(16);

      // S2 and S3 clusters fit their full CJK titles AND do not overlap each other horizontally.
      expect(s2.width!).toBeGreaterThanOrEqual(s2.labelBBox!.width + (s2.padding ?? 8));
      expect(s3.width!).toBeGreaterThanOrEqual(s3.labelBBox!.width + (s3.padding ?? 8));
      const leftCluster = s2.x! < s3.x! ? s2 : s3;
      const rightCluster = s2.x! < s3.x! ? s3 : s2;
      const horizontalGap =
        rightCluster.x! - rightCluster.width! / 2 - (leftCluster.x! + leftCluster.width! / 2);
      expect(horizontalGap).toBeGreaterThan(0);

      // S1 must stay strictly above S2 and S3 (no vertical cluster overlap).
      const s1Bottom = s1.y! + s1.height! / 2;
      expect(s2.y! - s2.height! / 2).toBeGreaterThan(s1Bottom);
      expect(s3.y! - s3.height! / 2).toBeGreaterThan(s1Bottom);
    } finally {
      restore();
    }
  });

  it('Dagre LR: reserves multi-line CJK cluster title clearance above child nodes', async () => {
    const restore = setupRealisticDom();
    try {
      await mermaid.registerExternalDiagrams([]);
      mermaid.initialize({
        deterministicIds: true,
        deterministicIDSeed: '',
        htmlLabels: true,
        flowchart: { htmlLabels: true },
        logLevel: 5,
      });

      const data4Layout: LayoutData = {
        type: 'flowchart-v2',
        diagramId: 'pr2-render-04-lr',
        direction: 'LR',
        config: {
          flowchart: { htmlLabels: true, nodeSpacing: 50, rankSpacing: 50 },
        },
        nodes: [
          {
            id: 'S1',
            domId: 'pr2-lr-S1',
            label: '子图一：核心订单与<br/>多行标题测试',
            shape: 'rect',
            isGroup: true,
            padding: 8,
          },
          {
            id: 'A',
            domId: 'pr2-lr-A',
            parentId: 'S1',
            label: '订单节点',
            shape: 'rect',
            isGroup: false,
            padding: 15,
          },
          {
            id: 'X',
            domId: 'pr2-lr-X',
            label: '外部节点',
            shape: 'rect',
            isGroup: false,
            padding: 15,
          },
        ],
        edges: [{ id: 'L_A_X', start: 'A', end: 'X', label: '' }],
      };

      const preparedLayout = prepareLayoutForDagre(data4Layout);
      const element = select(document.querySelector('#container')!).append('svg').append('g');
      await measureDagreLayout(data4Layout, { element, preparedLayout });
      runDagreLayoutCore(data4Layout, { element, preparedLayout });

      const s1 = data4Layout.nodes.find((n) => n.id === 'S1')!;
      const nodeA = data4Layout.nodes.find((n) => n.id === 'A')!;
      const s1TitleBottom = s1.y! - s1.height! / 2 + s1.labelBBox!.height;
      const aTop = nodeA.y! - nodeA.height! / 2;
      expect(aTop - s1TitleBottom).toBeGreaterThanOrEqual(12);
    } finally {
      restore();
    }
  });

  it('render-04 Panel B (Neo hexagon): renders wider horizontal padding than vertical padding', async () => {
    const restore = setupRealisticDom();
    try {
      await mermaid.registerExternalDiagrams([]);
      mermaid.initialize({
        deterministicIds: true,
        deterministicIDSeed: '',
        look: 'neo',
        htmlLabels: true,
        flowchart: { htmlLabels: true },
        logLevel: 5,
      });

      const { svg } = await mermaidAPI.render(
        'pr2-render-04-b',
        `flowchart TD
  H{{"订单风控校验"}}`
      );
      const doc = new JSDOM(svg).window.document;
      const polygon = doc.querySelector('.node polygon');
      expect(polygon).toBeTruthy();

      const coords = (polygon!.getAttribute('points') ?? '')
        .trim()
        .split(/\s+/)
        .map((pair) => pair.split(',').map(Number));
      const xs = coords.map(([x]) => x);
      const ys = coords.map(([, y]) => y);
      const width = Math.max(...xs) - Math.min(...xs);
      const height = Math.max(...ys) - Math.min(...ys);

      // In neo look, label height (24px) gets ha=32 vertical padding -> height = 56,
      // m = 56/3.5 = 16, and label width (floored to neo minWidth=120) gets wa=70
      // horizontal padding -> width = 120 + 2*16 + 70 = 222.
      expect(height).toBeCloseTo(56, 0);
      expect(width).toBeCloseTo(222, 0);
      expect(width).toBeGreaterThan(height * 2);
    } finally {
      restore();
    }
  });

  it('Dagre TD 2-level nested subgraphs: Inner stays strictly below internal predecessor Y inside Outer', async () => {
    const restore = setupRealisticDom();
    try {
      await mermaid.registerExternalDiagrams([]);
      mermaid.initialize({
        deterministicIds: true,
        deterministicIDSeed: '',
        htmlLabels: true,
        flowchart: { htmlLabels: true },
        logLevel: 5,
      });

      const data4Layout: LayoutData = {
        type: 'flowchart-v2',
        diagramId: 'pr2-nested-2level',
        direction: 'TB',
        config: {
          flowchart: { htmlLabels: true, nodeSpacing: 50, rankSpacing: 50 },
        },
        nodes: [
          {
            id: 'Outer',
            domId: 'pr2-Outer',
            label: '外层子图：主业务流程<br/>多行标题测试',
            shape: 'rect',
            isGroup: true,
            padding: 8,
          },
          {
            id: 'Inner',
            domId: 'pr2-Inner',
            parentId: 'Outer',
            label: '内层子图：核心执行<br/>多行标题测试',
            shape: 'rect',
            isGroup: true,
            padding: 8,
          },
          {
            id: 'X',
            domId: 'pr2-X',
            parentId: 'Outer',
            label: '步骤X',
            shape: 'rect',
            isGroup: false,
            padding: 15,
          },
          {
            id: 'Y',
            domId: 'pr2-Y',
            parentId: 'Outer',
            label: '步骤Y',
            shape: 'rect',
            isGroup: false,
            padding: 15,
          },
          {
            id: 'A',
            domId: 'pr2-A',
            parentId: 'Inner',
            label: '内部节点A',
            shape: 'rect',
            isGroup: false,
            padding: 15,
          },
          {
            id: 'Ext',
            domId: 'pr2-Ext',
            label: '外部终点',
            shape: 'rect',
            isGroup: false,
            padding: 15,
          },
        ],
        edges: [
          { id: 'L_X_Y', start: 'X', end: 'Y', label: '' },
          { id: 'L_Y_A', start: 'Y', end: 'A', label: '' },
          { id: 'L_A_Ext', start: 'A', end: 'Ext', label: '' },
        ],
      };

      const preparedLayout = prepareLayoutForDagre(data4Layout);
      const element = select(document.querySelector('#container')!).append('svg').append('g');
      await measureDagreLayout(data4Layout, { element, preparedLayout });
      runDagreLayoutCore(data4Layout, { element, preparedLayout });

      const byId = new Map(data4Layout.nodes.map((n) => [n.id, n]));
      const outer = byId.get('Outer')!;
      const inner = byId.get('Inner')!;
      const nodeX = byId.get('X')!;
      const nodeY = byId.get('Y')!;
      const nodeA = byId.get('A')!;

      // Outer title clears X, Y sits below X, and Inner sits strictly below Y (never stretched over Y).
      const outerTitleBottom = outer.y! - outer.height! / 2 + outer.labelBBox!.height;
      expect(nodeX.y! - nodeX.height! / 2 - outerTitleBottom).toBeGreaterThanOrEqual(12);
      expect(nodeY.y! - nodeY.height! / 2).toBeGreaterThan(nodeX.y! + nodeX.height! / 2);

      const innerTop = inner.y! - inner.height! / 2;
      const yBottom = nodeY.y! + nodeY.height! / 2;
      expect(innerTop).toBeGreaterThan(yBottom);

      const innerTitleBottom = innerTop + inner.labelBBox!.height;
      expect(nodeA.y! - nodeA.height! / 2 - innerTitleBottom).toBeGreaterThanOrEqual(12);
    } finally {
      restore();
    }
  });

  it('Dagre LR stacked & side-by-side multi-line CJK subgraphs avoid sibling overlaps and keep node.x centered', async () => {
    const restore = setupRealisticDom();
    try {
      await mermaid.registerExternalDiagrams([]);
      mermaid.initialize({
        deterministicIds: true,
        deterministicIDSeed: '',
        htmlLabels: true,
        flowchart: { htmlLabels: true },
        logLevel: 5,
      });

      // Stacked LR subgraphs with multi-line CJK titles connected to a shared root.
      const stackedLayout: LayoutData = {
        type: 'flowchart-v2',
        diagramId: 'pr2-lr-stacked',
        direction: 'LR',
        config: {
          flowchart: { htmlLabels: true, nodeSpacing: 50, rankSpacing: 50 },
        },
        nodes: [
          {
            id: 'Root',
            domId: 'pr2-lr-Root',
            label: '入口',
            shape: 'rect',
            isGroup: false,
            padding: 15,
          },
          {
            id: 'S1',
            domId: 'pr2-lr-st-S1',
            label: '子图一：上层处理<br/>多行标题一<br/>第三行标题',
            shape: 'rect',
            isGroup: true,
            padding: 8,
          },
          {
            id: 'S2',
            domId: 'pr2-lr-st-S2',
            label: '子图二：下层处理<br/>多行标题二<br/>第三行标题',
            shape: 'rect',
            isGroup: true,
            padding: 8,
          },
          {
            id: 'A',
            domId: 'pr2-lr-st-A',
            parentId: 'S1',
            label: '上节点',
            shape: 'rect',
            isGroup: false,
            padding: 15,
          },
          {
            id: 'B',
            domId: 'pr2-lr-st-B',
            parentId: 'S2',
            label: '下节点',
            shape: 'rect',
            isGroup: false,
            padding: 15,
          },
        ],
        edges: [
          { id: 'L_R_A', start: 'Root', end: 'A', label: '' },
          { id: 'L_R_B', start: 'Root', end: 'B', label: '' },
        ],
      };

      const preparedStacked = prepareLayoutForDagre(stackedLayout);
      const container1 = select(document.querySelector('#container')!).append('svg').append('g');
      await measureDagreLayout(stackedLayout, {
        element: container1,
        preparedLayout: preparedStacked,
      });
      runDagreLayoutCore(stackedLayout, { element: container1, preparedLayout: preparedStacked });

      const stackedById = new Map(stackedLayout.nodes.map((n) => [n.id, n]));
      const s1 = stackedById.get('S1')!;
      const s2 = stackedById.get('S2')!;
      const nodeA = stackedById.get('A')!;
      const nodeB = stackedById.get('B')!;

      const upper = s1.y! < s2.y! ? s1 : s2;
      const lower = s1.y! < s2.y! ? s2 : s1;
      expect(lower.y! - lower.height! / 2).toBeGreaterThan(upper.y! + upper.height! / 2);

      expect(
        nodeA.y! - nodeA.height! / 2 - (s1.y! - s1.height! / 2 + s1.labelBBox!.height)
      ).toBeGreaterThanOrEqual(12);
      expect(
        nodeB.y! - nodeB.height! / 2 - (s2.y! - s2.height! / 2 + s2.labelBBox!.height)
      ).toBeGreaterThanOrEqual(12);

      // Side-by-side LR subgraphs with wide CJK titles + off-center nested child keep horizontal separation and centered x.
      const wideLayout: LayoutData = {
        type: 'flowchart-v2',
        diagramId: 'pr2-lr-wide',
        direction: 'LR',
        config: {
          flowchart: { htmlLabels: true, nodeSpacing: 50, rankSpacing: 50 },
        },
        nodes: [
          {
            id: 'LeftSub',
            domId: 'pr2-lr-LeftSub',
            label: '子图左：超宽订单风控清结算服务标题模块',
            shape: 'rect',
            isGroup: true,
            padding: 8,
          },
          {
            id: 'RightSub',
            domId: 'pr2-lr-RightSub',
            label: '子图右：超宽支付通知对账回调服务标题模块',
            shape: 'rect',
            isGroup: true,
            padding: 8,
          },
          {
            id: 'LeftInner',
            domId: 'pr2-lr-LeftInner',
            parentId: 'LeftSub',
            label: '内嵌超宽右侧子标题模块名称',
            shape: 'rect',
            isGroup: true,
            padding: 8,
          },
          {
            id: 'L1',
            domId: 'pr2-lr-L1',
            parentId: 'LeftSub',
            label: '甲',
            shape: 'rect',
            isGroup: false,
            padding: 15,
          },
          {
            id: 'L2',
            domId: 'pr2-lr-L2',
            parentId: 'LeftInner',
            label: '乙',
            shape: 'rect',
            isGroup: false,
            padding: 15,
          },
          {
            id: 'R1',
            domId: 'pr2-lr-R1',
            parentId: 'RightSub',
            label: '丙',
            shape: 'rect',
            isGroup: false,
            padding: 15,
          },
        ],
        edges: [
          { id: 'L_L1_L2', start: 'L1', end: 'L2', label: '' },
          { id: 'L_L2_R1', start: 'L2', end: 'R1', label: '' },
        ],
      };

      const preparedWide = prepareLayoutForDagre(wideLayout);
      const container2 = select(document.querySelector('#container')!).append('svg').append('g');
      await measureDagreLayout(wideLayout, { element: container2, preparedLayout: preparedWide });
      runDagreLayoutCore(wideLayout, { element: container2, preparedLayout: preparedWide });

      const wideById = new Map(wideLayout.nodes.map((n) => [n.id, n]));
      const leftSub = wideById.get('LeftSub')!;
      const leftInner = wideById.get('LeftInner')!;
      const rightSub = wideById.get('RightSub')!;
      const l1 = wideById.get('L1')!;

      // LeftSub encloses both L1 and expanded off-center LeftInner without x-center drift.
      expect(leftSub.x! - leftSub.width! / 2).toBeLessThanOrEqual(l1.x! - l1.width! / 2 + 1);
      expect(leftSub.x! + leftSub.width! / 2).toBeGreaterThanOrEqual(
        leftInner.x! + leftInner.width! / 2 - 1
      );
      // Side-by-side wide LR subgraphs do not overlap horizontally.
      expect(rightSub.x! - rightSub.width! / 2).toBeGreaterThan(leftSub.x! + leftSub.width! / 2);
    } finally {
      restore();
    }
  });

  it('Dagre leaves stateDiagram-v2 roundedWithTitle composite states untouched by flowchart cluster title spacers', async () => {
    const restore = setupRealisticDom();
    try {
      await mermaid.registerExternalDiagrams([]);
      mermaid.initialize({
        deterministicIds: true,
        deterministicIDSeed: '',
        htmlLabels: true,
        flowchart: { htmlLabels: true },
        logLevel: 5,
      });

      const stateLayout: LayoutData = {
        type: 'stateDiagram',
        diagramId: 'pr2-state-composite',
        direction: 'TB',
        config: {
          flowchart: { htmlLabels: true, nodeSpacing: 50, rankSpacing: 50 },
        },
        nodes: [
          {
            id: 'CompositeA',
            domId: 'pr2-CompositeA',
            label: '复合状态一<br/>多行状态标题',
            shape: 'roundedWithTitle',
            isGroup: true,
            padding: 8,
          },
          {
            id: 'SubState1',
            domId: 'pr2-SubState1',
            parentId: 'CompositeA',
            label: '子状态',
            shape: 'rounded',
            isGroup: false,
            padding: 15,
          },
          {
            id: 'ExternalState',
            domId: 'pr2-ExternalState',
            label: '外部状态',
            shape: 'rounded',
            isGroup: false,
            padding: 15,
          },
        ],
        edges: [{ id: 'S_Ext_Sub', start: 'ExternalState', end: 'SubState1', label: '' }],
      };

      const preparedState = prepareLayoutForDagre(stateLayout);
      const element = select(document.querySelector('#container')!).append('svg').append('g');
      const measured = await measureDagreLayout(stateLayout, {
        element,
        preparedLayout: preparedState,
      });
      // Non-top-overlay `roundedWithTitle` cluster must not be measured by the flowchart overlay path.
      expect(measured.graph.node('CompositeA').labelBBox).toBeUndefined();

      runDagreLayoutCore(stateLayout, { element, preparedLayout: preparedState });
      const composite = stateLayout.nodes.find((n) => n.id === 'CompositeA')!;
      const subState = stateLayout.nodes.find((n) => n.id === 'SubState1')!;
      // Standard Dagre borderTop gap (ranksep / 2 = 25px), untouched by flowchart spacers.
      const topGap = subState.y! - subState.height! / 2 - (composite.y! - composite.height! / 2);
      expect(topGap).toBeCloseTo(25, 0);
    } finally {
      restore();
    }
  });
});
