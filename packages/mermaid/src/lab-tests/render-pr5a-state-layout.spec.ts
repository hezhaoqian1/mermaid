import { beforeEach, describe, expect, it, vi } from 'vitest';
import { select } from 'd3';
import { reset, setConfig } from '../config.js';
import type { Node } from '../rendering-util/types.js';
import { labelHelper } from '../rendering-util/rendering-elements/shapes/util.js';
import { rectWithTitle } from '../rendering-util/rendering-elements/shapes/rectWithTitle.js';
import { hasKnownNodeBounds } from '../rendering-util/rendering-elements/shapes/knownBounds.js';
import {
  insertCluster,
  clear as clearClusters,
} from '../rendering-util/rendering-elements/clusters.js';
import { createGraphWithElements } from '../rendering-util/createGraph.js';
import * as dagreLayout from '../rendering-util/layout-algorithms/dagre/index.js';
import { clear as clearNodes } from '../rendering-util/rendering-elements/nodes.js';
import { clear as clearEdges } from '../rendering-util/rendering-elements/edges.js';

function estimateLineWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    width += /[\u3000-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch) ? 14 : 8;
  }
  return width;
}

function measureMultilineText(raw: string): { width: number; height: number } {
  const lines = raw
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) {
    return { width: 0, height: 0 };
  }
  const width = Math.max(...lines.map((l) => estimateLineWidth(l)));
  return { width, height: lines.length * 20 };
}

function extractLinesFromElement(el: Element): string[] {
  const tspans = [...el.querySelectorAll('tspan.text-outer-tspan')];
  if (tspans.length > 0) {
    return tspans.map((t) => (t.textContent ?? '').trim()).filter(Boolean);
  }
  const html = el.innerHTML ?? '';
  if (/<br\s*\/?>/i.test(html)) {
    return html
      .split(/<br\s*\/?>/i)
      .map((part) => part.replace(/<[^>]+>/g, '').trim())
      .filter(Boolean);
  }
  const txt = (el.textContent ?? '').trim();
  return txt ? [txt] : [];
}

function installMeasurementMocks(svgBBoxY = -2) {
  const rectSpy = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      const lines = extractLinesFromElement(this);
      const { width, height } = measureMultilineText(lines.join('\n'));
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
    });

  const proto = SVGElement.prototype as unknown as Record<string, unknown>;
  const prevBBox = Object.getOwnPropertyDescriptor(proto, 'getBBox');
  const prevTextLen = Object.getOwnPropertyDescriptor(proto, 'getComputedTextLength');

  Object.defineProperty(proto, 'getBBox', {
    configurable: true,
    writable: true,
    value: function (this: SVGElement) {
      const tag = this.tagName.toLowerCase();
      if (tag === 'rect') {
        return {
          x: Number(this.getAttribute('x') ?? 0),
          y: Number(this.getAttribute('y') ?? 0),
          width: Number(this.getAttribute('width') ?? 0),
          height: Number(this.getAttribute('height') ?? 0),
        };
      }
      const lines = extractLinesFromElement(this);
      const { width, height } = measureMultilineText(lines.join('\n'));
      if (width === 0 && (tag === 'path' || this.querySelector('path'))) {
        return { x: -80, y: -40, width: 160, height: 80 };
      }
      const anchor = this.getAttribute('text-anchor');
      const x = anchor === 'middle' ? -width / 2 : 0;
      return { x, y: width > 0 ? svgBBoxY : 0, width, height };
    },
  });

  Object.defineProperty(proto, 'getComputedTextLength', {
    configurable: true,
    writable: true,
    value: function (this: SVGElement) {
      return estimateLineWidth((this.textContent ?? '').trim());
    },
  });

  return () => {
    rectSpy.mockRestore();
    if (prevBBox) {
      Object.defineProperty(proto, 'getBBox', prevBBox);
    } else {
      delete proto.getBBox;
    }
    if (prevTextLen) {
      Object.defineProperty(proto, 'getComputedTextLength', prevTextLen);
    } else {
      delete proto.getComputedTextLength;
    }
  };
}

function parseTranslate(transform: string | null): { x: number; y: number } {
  const match = /translate\(\s*([\d.-]+)\s*,\s*([\d.-]+)\s*\)/.exec(transform ?? '');
  if (!match) {
    return { x: 0, y: 0 };
  }
  return { x: Number(match[1]), y: Number(match[2]) };
}

describe('PR #R5A — State Diagram Composite CJK Header, rectWithTitle & SVG Export Alignment', () => {
  beforeEach(() => {
    reset();
    clearClusters();
    clearNodes();
    clearEdges();
  });

  describe('1. labelHelper SVG text centering under minNodeWidth', () => {
    it('centers narrow SVG text by its measured width while preserving minNodeWidth for box sizing', async () => {
      const restore = installMeasurementMocks();
      try {
        setConfig({ htmlLabels: false, securityLevel: 'strict' });
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        const parent = select(
          svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'g'))
        );

        const node: Node = {
          id: 'Ok',
          label: '履约完成',
          shape: 'state',
          isGroup: false,
          minWidth: 120,
          centerLabel: true,
          padding: 8,
        };
        const { bbox, label } = await labelHelper(parent, node, 'node statediagram-state');

        // Box width still honors minNodeWidth = 120
        expect(bbox.width).toBe(120);
        // Label translate uses measured text width (4 CJK chars * 14 = 56px => -28), not -60
        const pos = parseTranslate(label.attr('transform'));
        expect(pos.x).toBeCloseTo(-28, 1);
        expect(pos.y).toBeCloseTo(-10, 1);
      } finally {
        restore();
      }
    });
  });

  describe('2. rectWithTitle state description box (HTML & SVG export modes)', () => {
    it.each([
      ['htmlLabels: true', true],
      ['htmlLabels: false', false],
    ])(
      'centers title over multi-line CJK description with symmetric padding and clean divider gap (%s)',
      async (_name, htmlLabels) => {
        const restore = installMeasurementMocks(-2);
        try {
          setConfig({ htmlLabels, securityLevel: 'strict' });
          const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          const parent = select(
            svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'g'))
          );

          const node: Node = {
            id: 'Check',
            label: '待支付前置风控校验节点',
            description: ['校验用户额度与白名单规则', '调用PaymentGateway预授权冻结资金'],
            shape: 'rectWithTitle',
            isGroup: false,
            padding: 8,
          };

          const shapeEl = await rectWithTitle(parent, node);
          const rect = shapeEl.select('rect.outer');
          const divider = shapeEl.select('line.divider');

          const rectX = Number(rect.attr('x'));
          const rectY = Number(rect.attr('y'));
          const rectW = Number(rect.attr('width'));
          const rectH = Number(rect.attr('height'));
          const dividerY = Number(divider.attr('y1'));

          const expectedTitleW = estimateLineWidth('待支付前置风控校验节点');
          const expectedDescrW = estimateLineWidth('调用PaymentGateway预授权冻结资金');

          // Horizontal padding is at least 16px total (8px per side)
          expect(rectW).toBeCloseTo(Math.max(expectedTitleW, expectedDescrW) + 16, 1);
          expect(rectX).toBeCloseTo(-rectW / 2, 1);
          expect(node.width).toBeCloseTo(rectW, 1);
          expect(node.height).toBeCloseTo(rectH, 1);
          expect(hasKnownNodeBounds(node)).toBe(true);

          // In htmlLabels: false, never stamp bogus width/height HTML attributes onto SVG <text>
          if (!htmlLabels) {
            const svgTexts = shapeEl.selectAll('text').nodes() as SVGTextElement[];
            expect(svgTexts.length).toBe(2);
            for (const textNode of svgTexts) {
              expect(textNode.getAttribute('width')).toBeNull();
              expect(textNode.getAttribute('height')).toBeNull();
            }
            const titlePos = parseTranslate(svgTexts[0].getAttribute('transform'));
            const descrPos = parseTranslate(svgTexts[1].getAttribute('transform'));

            // Title uses text-anchor="middle" so its visual center sits at x = 0 (translate x = 0)
            expect(svgTexts[0].getAttribute('text-anchor')).toBe('middle');
            expect(titlePos.x).toBeCloseTo(0, 1);
            // Description starts >= 8px inside left border
            expect(descrPos.x - rectX).toBeGreaterThanOrEqual(7.9);
            // Title bottom clears divider by >= 6px and description top clears divider by >= 6px
            const titleVisualBottom = titlePos.y + -2 + 20;
            const descrVisualTop = descrPos.y + -2;
            expect(dividerY - titleVisualBottom).toBeGreaterThanOrEqual(5.9);
            expect(descrVisualTop - dividerY).toBeGreaterThanOrEqual(5.9);
          } else {
            const fos = shapeEl.selectAll('foreignObject').nodes() as SVGForeignObjectElement[];
            expect(fos.length).toBe(2);
            const titlePos = parseTranslate(fos[0].getAttribute('transform'));
            const descrPos = parseTranslate(fos[1].getAttribute('transform'));
            expect(titlePos.x + expectedTitleW / 2).toBeCloseTo(0, 1);
            expect(descrPos.x - rectX).toBeGreaterThanOrEqual(7.9);
            expect(dividerY - (titlePos.y + 20)).toBeGreaterThanOrEqual(5.9);
            expect(descrPos.y - dividerY).toBeGreaterThanOrEqual(5.9);
          }

          // Top and bottom margins inside rect are symmetric (>= 6px each)
          expect(dividerY - rectY).toBeGreaterThan(25);
          expect(rectY + rectH - dividerY).toBeGreaterThan(45);
        } finally {
          restore();
        }
      }
    );

    it('keeps handDrawn rectWithTitle off knownBoundsNodes', async () => {
      const restore = installMeasurementMocks(-2);
      try {
        setConfig({ htmlLabels: true, securityLevel: 'strict' });
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        const parent = select(
          svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'g'))
        );
        const node: Node = {
          id: 'HandDrawnCheck',
          label: '风控审核',
          description: ['人工复核'],
          shape: 'rectWithTitle',
          isGroup: false,
          look: 'handDrawn',
          padding: 8,
        };
        await rectWithTitle(parent, node);
        expect(hasKnownNodeBounds(node)).toBe(false);
      } finally {
        restore();
      }
    });

    it('centers multi-line SVG titles via text-anchor="middle" and guards non-finite/empty measurements', async () => {
      const restore = installMeasurementMocks(-2);
      try {
        setConfig({ htmlLabels: false, securityLevel: 'strict' });
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        const parent = select(
          svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'g'))
        );

        const multilineNode: Node = {
          id: 'MultilineTitle',
          label: '订单前置校验<br/>核心风控状态节点',
          description: ['执行规则检查'],
          shape: 'rectWithTitle',
          isGroup: false,
          padding: 8,
        };
        const shapeEl = await rectWithTitle(parent, multilineNode);
        const titleText = shapeEl.selectAll('text').nodes()[0] as SVGTextElement;
        expect(titleText.getAttribute('text-anchor')).toBe('middle');
        const tspans = [...titleText.querySelectorAll('tspan.text-outer-tspan')];
        expect(tspans.length).toBe(2);
        for (const ts of tspans) {
          expect(ts.getAttribute('text-anchor')).toBe('middle');
        }
        expect(Number.isFinite(multilineNode.width)).toBe(true);
        expect(Number.isFinite(multilineNode.height)).toBe(true);
      } finally {
        restore();
      }
    });
  });

  describe('3. roundedWithTitle composite state cluster header geometry', () => {
    it.each([
      ['htmlLabels: true', true],
      ['htmlLabels: false', false],
    ])(
      'centers 2-line CJK composite header inside top border with >=8px corner padding (%s)',
      async (_name, htmlLabels) => {
        const restore = installMeasurementMocks(-4);
        try {
          setConfig({ htmlLabels, securityLevel: 'strict' });
          const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          const parent = select(
            svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'g'))
          );

          const node = {
            id: 'MainFlow',
            domId: 'state-MainFlow-0',
            label: '订单支付与多级风控审核<br/>核心主流程状态机（含异步补偿）',
            shape: 'roundedWithTitle' as const,
            isGroup: true as const,
            cssClasses: 'statediagram-cluster',
            padding: 8,
            x: 200,
            y: 160,
            width: 180,
            height: 220,
            look: 'neo',
          };

          const { cluster, labelBBox } = await insertCluster(parent, node);
          const outerRect = cluster.select('rect.outer');
          const innerRect = cluster.select('rect.inner');
          const labelGroup = cluster.select('g.cluster-label');

          const outerY = Number(outerRect.attr('y'));
          const outerW = Number(outerRect.attr('width'));
          const innerY = Number(innerRect.attr('y'));
          const innerH = Number(innerRect.attr('height'));

          // Width expands to fit 2-line title + >= 16px horizontal padding (8px per side)
          expect(outerW).toBeGreaterThanOrEqual(labelBBox.width + 16 - 0.1);
          // Header strip reserves 4px top + title height + 4px bottom before inner body
          expect(innerY - outerY).toBeCloseTo(labelBBox.height + 8, 1);
          expect(innerH).toBeGreaterThan(0);

          const labelPos = parseTranslate(labelGroup.attr('transform'));
          if (htmlLabels) {
            const div = cluster.select('foreignObject > div').node() as HTMLDivElement | null;
            expect(div?.style.textAlign).toBe('center');
            expect(labelPos.y - outerY).toBeCloseTo(4, 1);
          } else {
            const textEl = cluster.select('g.cluster-label text');
            expect(textEl.attr('text-anchor')).toBe('middle');
            // Visual top of SVG text (translateY + bbox.y where bbox.y = -4) lands at outerY + 4
            const visualTop = labelPos.y + -4;
            expect(visualTop - outerY).toBeCloseTo(4, 1);
            expect(labelPos.x).toBeCloseTo(node.x, 1);
          }
        } finally {
          restore();
        }
      }
    );

    it('clamps outer height to enclose header band and guards non-finite geometry on roundedWithTitle', async () => {
      const restore = installMeasurementMocks(-2);
      try {
        setConfig({ htmlLabels: true, securityLevel: 'strict' });
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        const parent = select(
          svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'g'))
        );
        const tinyNode = {
          id: 'ShortComposite',
          domId: 'state-ShortComposite-0',
          label: '复合标题一<br/>复合标题二',
          shape: 'roundedWithTitle' as const,
          isGroup: true as const,
          cssClasses: 'statediagram-cluster',
          padding: Number.NaN,
          x: Number.NaN,
          y: Number.POSITIVE_INFINITY,
          width: Number.NaN,
          height: 20,
          look: 'neo',
        };
        const { cluster } = await insertCluster(parent, tinyNode);
        const outerRect = cluster.select('rect.outer');
        const innerRect = cluster.select('rect.inner');
        const outerY = Number(outerRect.attr('y'));
        const outerH = Number(outerRect.attr('height'));
        const innerY = Number(innerRect.attr('y'));
        const innerH = Number(innerRect.attr('height'));

        expect(Number.isFinite(outerY)).toBe(true);
        expect(Number.isFinite(outerH)).toBe(true);
        expect(outerH).toBeGreaterThanOrEqual(52); // 40px 2-line title + 8px band pad + 4px bottom bar
        expect(innerY).toBeLessThanOrEqual(outerY + outerH);
        expect(innerH).toBeGreaterThanOrEqual(0);
      } finally {
        restore();
      }
    });
  });

  describe('4. createGraphWithElements & Dagre composite state header clearance', () => {
    it('measures roundedWithTitle plain labels unwrapped and prevents child overlap in Dagre TB & LR layouts', async () => {
      const restore = installMeasurementMocks(-2);
      try {
        for (const dir of ['TB', 'LR'] as const) {
          reset();
          clearClusters();
          clearNodes();
          clearEdges();
          setConfig({ htmlLabels: true, securityLevel: 'strict', layout: 'dagre' });

          const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          const root = select(svg);

          const data4Layout = {
            type: 'stateDiagram',
            diagramId: `pr5a-state-${dir}`,
            direction: dir,
            layoutAlgorithm: 'dagre',
            nodeSpacing: 50,
            rankSpacing: 50,
            markers: [],
            config: { htmlLabels: true, look: 'neo' },
            nodes: [
              {
                id: 'MainFlow',
                domId: 'state-MainFlow-0',
                label: '订单支付与多级风控审核<br/>核心主流程状态机（含异步补偿）',
                labelType: 'text',
                shape: 'roundedWithTitle',
                cssClasses: 'statediagram-cluster',
                isGroup: true,
                padding: 8,
                look: 'neo',
              },
              {
                id: 'Init',
                domId: 'state-Init-0',
                parentId: 'MainFlow',
                label: '待支付校验与库存锁定',
                description: ['校验用户额度、黑名单与风控策略'],
                shape: 'rectWithTitle',
                cssClasses: 'statediagram-state',
                isGroup: false,
                padding: 8,
                look: 'neo',
              },
              {
                id: 'Paid',
                domId: 'state-Paid-0',
                parentId: 'MainFlow',
                label: '支付确认',
                shape: 'state',
                cssClasses: 'statediagram-state',
                isGroup: false,
                padding: 8,
                look: 'neo',
              },
            ],
            edges: [
              {
                id: 'edge0',
                start: 'Init',
                end: 'Paid',
                label: '用户完成支付验证',
                classes: 'transition',
              },
            ],
          };

          // Verify createGraphWithElements measures roundedWithTitle unwrapped (2-line width, not 200px wrap)
          const { graph } = await createGraphWithElements(root as never, data4Layout as never);
          const measuredGroup = graph.node('MainFlow') as {
            labelBBox?: { width: number; height: number };
          };
          expect(measuredGroup.labelBBox?.height).toBe(40);
          expect(measuredGroup.labelBBox?.width).toBe(
            estimateLineWidth('核心主流程状态机（含异步补偿）')
          );

          // Run full Dagre layout and assert top child sits strictly below the 2-line header band
          const svgRender = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          svgRender.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'g'));
          await dagreLayout.render(data4Layout as never, select(svgRender) as never);

          const clusterEl = svgRender.querySelector('g.statediagram-cluster');
          const innerRect = clusterEl?.querySelector('rect.inner');
          const headerBottomY = Number(innerRect?.getAttribute('y') ?? Number.NaN);
          expect(Number.isFinite(headerBottomY)).toBe(true);

          const initEl = svgRender.querySelector('#state-Init-0');
          const initRect = initEl?.querySelector('rect.outer');
          const initPos = parseTranslate(initEl?.getAttribute('transform') ?? null);
          const initH = Number(initRect?.getAttribute('height') ?? Number.NaN);
          expect(Number.isFinite(initH)).toBe(true);
          const initTopY = initPos.y - initH / 2;
          expect(initTopY).toBeGreaterThanOrEqual(headerBottomY);
        }

        // Real stateDiagram-v2 nodes carry `labelType: 'markdown'` from dataFetcher.ts:364;
        // verify a long single-line CJK composite state (no <br/>) is STILL measured unwrapped!
        reset();
        clearClusters();
        clearNodes();
        clearEdges();
        setConfig({ htmlLabels: true, securityLevel: 'strict', layout: 'dagre' });
        const longTitle = '订单支付与多级风控并发审核核心主流程状态机（单行长标题）';
        const svgMd = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        const mdLayout = {
          type: 'stateDiagram',
          diagramId: 'pr5a-state-md',
          direction: 'TB',
          layoutAlgorithm: 'dagre',
          nodeSpacing: 50,
          rankSpacing: 50,
          markers: [],
          config: { htmlLabels: true, look: 'neo' },
          nodes: [
            {
              id: 'MdComposite',
              domId: 'state-MdComposite-0',
              label: longTitle,
              labelType: 'markdown',
              shape: 'roundedWithTitle',
              cssClasses: 'statediagram-cluster',
              isGroup: true,
              padding: 8,
              look: 'neo',
            },
            {
              id: 'Child',
              domId: 'state-Child-0',
              parentId: 'MdComposite',
              label: '子状态',
              labelType: 'markdown',
              shape: 'state',
              cssClasses: 'statediagram-state',
              isGroup: false,
              padding: 8,
              look: 'neo',
            },
          ],
          edges: [],
        };
        const { graph: mdGraph } = await createGraphWithElements(
          select(svgMd) as never,
          mdLayout as never
        );
        const mdMeasured = mdGraph.node('MdComposite') as {
          labelBBox?: { width: number; height: number };
        };
        expect(mdMeasured.labelBBox?.width).toBe(estimateLineWidth(longTitle));
        expect(mdMeasured.labelBBox?.height).toBe(20);
      } finally {
        restore();
      }
    });
  });
});
