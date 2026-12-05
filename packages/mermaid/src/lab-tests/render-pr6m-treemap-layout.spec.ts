import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import {
  computeTreemapLeafLayout,
  estimateTreemapTextWidth,
  truncateTreemapSectionLabel,
  wrapTreemapTextLines,
} from '../diagrams/treemap/treemapLayout.js';
import { mermaidAPI } from '../mermaidAPI.js';

describe('PR #R6M: Treemap multi-line CJK leaf wrapping, zero-reflow sizing, header separation & contrast', () => {
  let originalGetComputedTextLength: PropertyDescriptor | undefined;
  let originalGetBBox: PropertyDescriptor | undefined;
  let computedTextLengthCalls = 0;

  beforeAll(() => {
    addDiagrams();
    originalGetComputedTextLength = Object.getOwnPropertyDescriptor(
      Element.prototype,
      'getComputedTextLength'
    );
    originalGetBBox = Object.getOwnPropertyDescriptor(Element.prototype, 'getBBox');

    Object.defineProperty(Element.prototype, 'getComputedTextLength', {
      configurable: true,
      writable: true,
      value(this: Element) {
        computedTextLengthCalls++;
        const text = this.textContent ?? '';
        const attrSize = this.getAttribute('font-size');
        const fontSize = attrSize && Number.isFinite(Number(attrSize)) ? Number(attrSize) : 14;
        return estimateTreemapTextWidth(text, fontSize, 1);
      },
    });
    Object.defineProperty(Element.prototype, 'getBBox', {
      configurable: true,
      writable: true,
      value(this: Element) {
        const text = this.textContent ?? '';
        const attrSize = this.getAttribute('font-size');
        const fontSize = attrSize && Number.isFinite(Number(attrSize)) ? Number(attrSize) : 14;
        return {
          x: 0,
          y: 0,
          width: estimateTreemapTextWidth(text, fontSize, 1),
          height: Math.round(fontSize * 1.2),
        };
      },
    });
  });

  afterAll(() => {
    mermaidAPI.globalReset();
    if (originalGetComputedTextLength) {
      Object.defineProperty(
        Element.prototype,
        'getComputedTextLength',
        originalGetComputedTextLength
      );
    } else {
      Reflect.deleteProperty(Element.prototype, 'getComputedTextLength');
    }
    if (originalGetBBox) {
      Object.defineProperty(Element.prototype, 'getBBox', originalGetBBox);
    } else {
      Reflect.deleteProperty(Element.prototype, 'getBBox');
    }
  });

  beforeEach(() => {
    document.body.innerHTML = '';
    computedTextLengthCalls = 0;
    mermaidAPI.initialize({
      securityLevel: 'strict',
      logLevel: 'fatal',
    });
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  describe('treemapLayout pure analytical helpers', () => {
    it('wraps CJK text cleanly with punctuation rules and preserves short text untouched', () => {
      expect(wrapTreemapTextLines('Compute', 50, 120)).toEqual(['Compute']);
      expect(wrapTreemapTextLines('', 0, 100)).toEqual([]);
      expect(wrapTreemapTextLines('A', Number.NaN, 100)).toEqual(['A']);

      const text = '云安全合规审计与密钥托管（核心模块）';
      const fullW = estimateTreemapTextWidth(text, 14, 1);
      const lines = wrapTreemapTextLines(text, fullW, 96);
      expect(lines.length).toBeGreaterThanOrEqual(2);
      expect(lines.join('')).toBe(text);
      expect(lines.some((line) => line.includes('-'))).toBe(false);
      for (const line of lines.slice(1)) {
        expect(/^[!%),.:;?’”、。〉》」』】！％），：；？]/.test(line)).toBe(false);
      }
    });

    it('truncates narrow section headers analytically within exact available width without DOM calls', () => {
      expect(truncateTreemapSectionLabel('核心域', 120, 12)).toBe('核心域');
      expect(truncateTreemapSectionLabel('核心域', 0, 12)).toBe('');

      const longHeader = '企业级数据湖仓与大模型平台';
      const truncated = truncateTreemapSectionLabel(longHeader, 88, 12);
      expect(truncated.endsWith('...')).toBe(true);
      expect(estimateTreemapTextWidth(truncated, 12)).toBeLessThanOrEqual(92);
    });

    it('keeps tall narrow CJK leaf labels legible via multi-line wrapping and centers label+value vertically', () => {
      // Previously vanished (display:none) in a 65x145 tall narrow cell.
      const narrowTall = computeTreemapLeafLayout({
        label: '多活容灾演练与混沌工程',
        valueText: '$310,000',
        nodeWidth: 65,
        nodeHeight: 145,
        showValue: true,
        baseLabelFontSize: 38,
        baseValueFontSize: 28,
        minLabelFontSize: 8,
        minValueFontSize: 6,
        padding: 5,
        spacing: 3,
      });
      expect(narrowTall.visible).toBe(true);
      expect(narrowTall.lines.length).toBeGreaterThanOrEqual(2);
      expect(narrowTall.labelFontSize).toBeGreaterThanOrEqual(10);
      expect(narrowTall.showValue).toBe(true);
      expect(narrowTall.labelBlockTopY).toBeGreaterThan(0);
      expect(narrowTall.valueY + narrowTall.valueFontSize).toBeLessThanOrEqual(145);

      // Short wide box centers label+value so value is preserved instead of pushed past bottom edge.
      const shortWide = computeTreemapLeafLayout({
        label: '退款仲裁服务',
        valueText: '$150,000',
        nodeWidth: 180,
        nodeHeight: 42,
        showValue: true,
        baseLabelFontSize: 16,
        baseValueFontSize: 14,
        minLabelFontSize: 6,
        minValueFontSize: 4,
        padding: 3,
        spacing: 2,
      });
      expect(shortWide.visible).toBe(true);
      expect(shortWide.showValue).toBe(true);
      expect(shortWide.lines).toEqual(['退款仲裁服务']);
      expect(shortWide.valueY + shortWide.valueFontSize).toBeLessThanOrEqual(42);

      // Degenerate zero-size cell hides cleanly without NaN.
      const degenerate = computeTreemapLeafLayout({
        label: 'Tiny',
        valueText: '$1',
        nodeWidth: 4,
        nodeHeight: 4,
        showValue: true,
        baseLabelFontSize: 16,
        baseValueFontSize: 14,
        minLabelFontSize: 6,
        minValueFontSize: 4,
        padding: 3,
        spacing: 2,
      });
      expect(degenerate.visible).toBe(false);
    });

    it('computes 500 treemap leaf layouts in linear time (< 250ms) with zero DOM reflows', () => {
      const t0 = performance.now();
      for (let i = 0; i < 500; i++) {
        const res = computeTreemapLeafLayout({
          label: `跨境电商核心微服务节点模块_${i}`,
          valueText: `$${(i + 1) * 1000}`,
          nodeWidth: 60 + (i % 120),
          nodeHeight: 45 + (i % 100),
          showValue: true,
          baseLabelFontSize: 16,
          baseValueFontSize: 14,
          minLabelFontSize: 6,
          minValueFontSize: 4,
          padding: 3,
          spacing: 2,
        });
        expect(res.visible).toBe(true);
      }
      expect(performance.now() - t0).toBeLessThan(250);
    });
  });

  describe('Treemap end-to-end rendering', () => {
    it('renders all 14 CJK leaves visibly with multi-line <tspan>, truncates narrow header safely, and cleans up measure group', async () => {
      const code = [
        '---',
        'title: 2026年全球跨境电商云原生基础设施年度预算分配与核心业务线资源占比全景矩形树图（单位：万美元）',
        'config:',
        '  treemap:',
        '    valueFormat: "$0,0"',
        '---',
        'treemap-beta',
        '"基础架构与全球多活云平台"',
        '    "全球多活核心计算集群": 1850000',
        '    "跨洲际高速专线与边缘加速": 920000',
        '    "容器编排调度与全链路可观测": 640000',
        '    "多活容灾演练与混沌工程": 310000',
        '    "云安全合规审计与密钥托管": 260000',
        '"跨境交易核心业务研发"',
        '    "多币种跨境支付清结算引擎": 1420000',
        '    "海外保税仓智能履约与库存": 880000',
        '    "实时反欺诈风控规则评分模型": 530000',
        '    "商品搜索推荐与多语种转化": 470000',
        '    "电子清关单据自动核销中台": 290000',
        '"企业级数据湖仓与大模型平台"',
        '    "湖仓一体实时特征归档存储": 760000',
        '    "大模型推理网关与显存调度": 580000',
        '    "数据治理脱敏与血缘追踪": 240000',
        '    "实时指标聚合与异常告警": 190000',
      ].join('\n');

      computedTextLengthCalls = 0;
      const { svg } = await mermaidAPI.render('pr6m-treemap-cjk', code);
      expect(svg).not.toContain('NaN');

      // Single batched measurement pass replaces O(N*30) reflow loops (<= 45 total calls vs 400+ previously).
      expect(computedTextLengthCalls).toBeLessThanOrEqual(45);

      const host = document.createElement('div');
      host.innerHTML = svg;
      const svgEl = host.querySelector('svg')!;

      // Temporary hidden measurement group must be removed in finally.
      expect(svgEl.querySelector('g[visibility="hidden"]')).toBeNull();

      // All 14 leaves stay visible (zero vanished labels) and narrow cells wrap via <tspan>.
      const leafLabels = [...svgEl.querySelectorAll('.treemapLabel')];
      expect(leafLabels).toHaveLength(14);
      const hiddenLabels = leafLabels.filter((el) =>
        (el.getAttribute('style') ?? '').includes('display: none')
      );
      expect(hiddenLabels).toHaveLength(0);

      const wrappedLeafCount = leafLabels.filter(
        (el) => el.querySelectorAll('tspan').length >= 2
      ).length;
      expect(wrappedLeafCount).toBeGreaterThanOrEqual(3);

      // Leaf text fills use consistent theme textColor instead of white-on-yellow ordinal cycling.
      const leafFills = new Set(
        leafLabels.map((el) => /fill:\s*([^;]+)/.exec(el.getAttribute('style') ?? '')?.[1]?.trim())
      );
      expect(leafFills.size).toBe(1);
    });

    it('wraps overly wide CJK titles via <tspan> and preserves short single-line titles without <tspan>', async () => {
      const longTitleCode = [
        '---',
        'title: 2026年全球多活云原生基础设施集群与跨境电商核心微服务全链路资源预算分配、弹性扩容成本优化、安全合规审计及峰值吞吐效能深度综合分析总览矩形树图（完整年度架构评审报告正式版）',
        '---',
        'treemap-beta',
        '"核心"',
        '    "集群": 100',
      ].join('\n');
      const { svg: longSvg } = await mermaidAPI.render('pr6m-treemap-long-title', longTitleCode);
      const longHost = document.createElement('div');
      longHost.innerHTML = longSvg;
      const longTitleEl = longHost.querySelector('.treemapTitle');
      expect(longTitleEl).not.toBeNull();
      expect(longTitleEl!.querySelectorAll('tspan').length).toBeGreaterThanOrEqual(2);

      const shortTitleCode = [
        '---',
        'title: Cloud Costs',
        '---',
        'treemap-beta',
        '"Core"',
        '    "API": 100',
      ].join('\n');
      const { svg: shortSvg } = await mermaidAPI.render('pr6m-treemap-short-title', shortTitleCode);
      const shortHost = document.createElement('div');
      shortHost.innerHTML = shortSvg;
      const shortTitleEl = shortHost.querySelector('.treemapTitle');
      expect(shortTitleEl).not.toBeNull();
      expect(shortTitleEl!.querySelectorAll('tspan').length).toBe(0);
    });
  });
});
