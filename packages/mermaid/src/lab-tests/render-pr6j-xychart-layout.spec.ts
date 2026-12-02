import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import defaultConfig from '../defaultConfig.js';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import type { SVGGroup } from '../diagram-api/types.js';
import { XYChartBuilder } from '../diagrams/xychart/chartBuilder/index.js';
import type {
  DrawableElem,
  XYChartConfig,
  XYChartData,
  XYChartThemeConfig,
} from '../diagrams/xychart/chartBuilder/interfaces.js';
import { TextDimensionCalculatorWithFont } from '../diagrams/xychart/chartBuilder/textDimensionCalculator.js';
import {
  computeBottomAxisLabelPlan,
  estimateMaxWrappedLineWidth,
  wrapXYChartTextLines,
} from '../diagrams/xychart/chartBuilder/xyChartTextLayout.js';
import { mermaidAPI } from '../mermaidAPI.js';
import themes from '../themes/index.js';

const CJK_RE = /[\u3000-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/;

function estimateTextWidthPx(text: string, fontSize: number): number {
  let width = 0;
  for (const ch of [...text]) {
    width += CJK_RE.test(ch) ? fontSize * 1.0 : fontSize * 0.56;
  }
  return width;
}

function getFontSizeFromElement(el: Element): number {
  let cur: Element | null = el;
  while (cur) {
    const attr = cur.getAttribute('font-size');
    if (attr) {
      const parsed = Number.parseFloat(attr);
      if (Number.isFinite(parsed) && parsed > 0) {
        return parsed;
      }
    }
    cur = cur.parentElement;
  }
  return 14;
}

const baseChartConfig: XYChartConfig = {
  ...defaultConfig.xyChart,
  showLegend: false,
};

const baseThemeConfig = themes.default.getThemeVariables().xyChart as XYChartThemeConfig;

function findGroup(drawables: DrawableElem[], group: string): DrawableElem | undefined {
  return drawables.find((d) => d.groupTexts.join('.') === group);
}

describe('PR #R6J: XYChart CJK layout, auto-rotation, wrapping & DOM safety', () => {
  let originalGetBBox: PropertyDescriptor | undefined;

  beforeAll(() => {
    addDiagrams();
    originalGetBBox = Object.getOwnPropertyDescriptor(Element.prototype, 'getBBox');
    Object.defineProperty(Element.prototype, 'getBBox', {
      configurable: true,
      writable: true,
      value(this: Element) {
        const text = this.textContent ?? '';
        const fontSize = getFontSizeFromElement(this);
        return {
          x: 0,
          y: 0,
          width: estimateTextWidthPx(text, fontSize),
          height: Math.round(fontSize * 1.2),
        };
      },
    });
  });

  afterAll(() => {
    mermaidAPI.globalReset();
    if (originalGetBBox) {
      Object.defineProperty(Element.prototype, 'getBBox', originalGetBBox);
    } else {
      Reflect.deleteProperty(Element.prototype, 'getBBox');
    }
  });

  beforeEach(() => {
    document.body.innerHTML = '';
    mermaidAPI.initialize({
      securityLevel: 'strict',
      logLevel: 'fatal',
    });
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  describe('xyChartTextLayout pure geometry helpers', () => {
    it('keeps fitting text untouched (zero-drift fast path) and wraps long CJK cleanly with punctuation rules', () => {
      expect(wrapXYChartTextLines('Monthly Revenue', 120, 300)).toEqual(['Monthly Revenue']);
      expect(wrapXYChartTextLines('', 0, 100)).toEqual([]);
      expect(wrapXYChartTextLines('A', Number.NaN, 100)).toEqual(['A']);

      const longTitle =
        '2026年Q2跨境电商核心微服务集群高可用压测峰值吞吐量横向综合对比分析报告（千QPS）';
      const measuredW = estimateTextWidthPx(longTitle, 20);
      const maxW = 680;
      const lines = wrapXYChartTextLines(longTitle, measuredW, maxW);

      expect(lines.length).toBeGreaterThanOrEqual(2);
      expect(lines.join('')).toBe(longTitle);
      expect(lines.some((line) => line.includes('-'))).toBe(false);
      // Closing punctuation must not start a wrapped line.
      for (const line of lines.slice(1)) {
        expect(/^[!%),.:;?’”、。〉》」』】！％），：；？]/.test(line)).toBe(false);
      }
      expect(estimateMaxWrappedLineWidth(longTitle, measuredW, lines)).toBeLessThanOrEqual(
        maxW + 2
      );
    });

    it('auto-rotates colliding dense bottom labels with left-edge clearance while preserving non-colliding & explicit rotations', () => {
      const nonColliding = computeBottomAxisLabelPlan({
        tickWidths: [28, 28, 28, 28],
        labelHeight: 16,
        axisWidth: 600,
        plotLeftX: 60,
        baseOuterPadding: 14,
        userRotationDeg: 0,
      });
      expect(nonColliding).toEqual({
        autoRotated: false,
        rotationDeg: 0,
        outerPadding: 14,
        requiredHeight: 16,
      });

      const explicitUserRot = computeBottomAxisLabelPlan({
        tickWidths: [110, 110, 110, 110, 110, 110, 110, 110],
        labelHeight: 16,
        axisWidth: 600,
        plotLeftX: 60,
        baseOuterPadding: 55,
        userRotationDeg: 45,
      });
      expect(explicitUserRot.autoRotated).toBe(false);
      expect(explicitUserRot.rotationDeg).toBe(45);

      const denseCjk = computeBottomAxisLabelPlan({
        tickWidths: [98, 112, 98, 98, 98, 98, 98, 98],
        labelHeight: 17,
        axisWidth: 620,
        plotLeftX: 40,
        baseOuterPadding: 56,
        userRotationDeg: 0,
      });
      expect(denseCjk.autoRotated).toBe(true);
      expect([-35, -45, -60]).toContain(denseCjk.rotationDeg);
      const rad = (Math.abs(denseCjk.rotationDeg) * Math.PI) / 180;
      expect(40 + denseCjk.outerPadding - 98 * Math.cos(rad)).toBeGreaterThanOrEqual(7);
      expect(denseCjk.requiredHeight).toBeGreaterThan(17);
    });
  });

  describe('Vertical & Horizontal XYChart end-to-end rendering', () => {
    it('wraps long CJK titles via <tspan> and auto-rotates 8 colliding CJK categories with zero leftover tmp group', async () => {
      const code = [
        'xychart-beta',
        '  title "2026年上半年全球八大跨境电商履约区域核心交易额与履约转化率综合对比分析总览报告"',
        '  x-axis ["东南亚跨境主站", "欧洲德法英核心站", "北美自营履约站", "拉美巴西清关站", "中东海湾专线站", "日韩保税直邮站", "澳新海外仓主站", "非洲新兴渠道站"]',
        '  y-axis "成交总额（百万美元）" 0 --> 120',
        '  bar [92, 84, 108, 56, 48, 63, 71, 39]',
        '  line [78, 72, 95, 49, 41, 58, 64, 33]',
      ].join('\n');

      const { svg } = await mermaidAPI.render('pr6j-xy-vertical', code);
      expect(svg).not.toContain('NaN');
      expect(svg).not.toContain('Infinity');

      const host = document.createElement('div');
      host.innerHTML = svg;

      // Temporary measurement group must be cleaned up.
      expect(host.querySelector('.mermaid-tmp-group')).toBeNull();

      // Long title wraps cleanly into >= 2 <tspan> lines inside a single semantic <text>.
      const titleElements = host.querySelectorAll('.chart-title text');
      expect(titleElements.length).toBe(1);
      const titleSpans = titleElements[0].querySelectorAll('tspan');
      expect(titleSpans.length).toBeGreaterThanOrEqual(2);
      expect(titleElements[0].textContent).toBe(
        '2026年上半年全球八大跨境电商履约区域核心交易额与履约转化率综合对比分析总览报告'
      );

      // All 8 bottom category labels are rendered with negative auto-rotation and end-anchoring.
      const bottomLabels = [...host.querySelectorAll('.bottom-axis .label text')];
      expect(bottomLabels.length).toBe(8);
      for (const label of bottomLabels) {
        const transform = label.getAttribute('transform') ?? '';
        const rotationMatch = /rotate\((-?\d+(?:\.\d+)?)\)/.exec(transform);
        expect(rotationMatch).not.toBeNull();
        expect(Number(rotationMatch![1])).toBeLessThan(0);
        expect(label.getAttribute('text-anchor')).toBe('end');
      }
    });

    it('preserves strict zero-drift for short non-colliding charts and respects explicit labelRotation', async () => {
      const shortCode = [
        'xychart-beta',
        '  title "Monthly Sales"',
        '  x-axis [Jan, Feb, Mar, Apr]',
        '  y-axis "USD" 0 --> 100',
        '  bar [20, 40, 60, 80]',
      ].join('\n');

      const { svg } = await mermaidAPI.render('pr6j-xy-short', shortCode);
      const host = document.createElement('div');
      host.innerHTML = svg;

      const titleElement = host.querySelector('.chart-title text');
      expect(titleElement).not.toBeNull();
      expect(titleElement!.querySelectorAll('tspan').length).toBe(0);

      const bottomLabels = [...host.querySelectorAll('.bottom-axis .label text')];
      expect(bottomLabels.length).toBe(4);
      for (const label of bottomLabels) {
        expect(label.getAttribute('transform')).toContain('rotate(0)');
        expect(label.getAttribute('text-anchor')).toBe('middle');
      }

      // Explicit user rotation must be preserved verbatim.
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        xyChart: {
          xAxis: {
            labelRotation: 45,
          },
        },
      });
      const denseCode = [
        'xychart-beta',
        '  x-axis ["东南亚跨境主站", "欧洲德法英核心站", "北美自营履约站", "拉美巴西清关站", "中东海湾专线站", "日韩保税直邮站"]',
        '  bar [10, 20, 30, 40, 50, 60]',
      ].join('\n');
      const { svg: rotatedSvg } = await mermaidAPI.render('pr6j-xy-explicit-rotation', denseCode);
      const rotatedHost = document.createElement('div');
      rotatedHost.innerHTML = rotatedSvg;
      const rotatedLabels = [...rotatedHost.querySelectorAll('.bottom-axis .label text')];
      expect(rotatedLabels.length).toBe(6);
      for (const label of rotatedLabels) {
        expect(label.getAttribute('transform')).toContain('rotate(45)');
        expect(label.getAttribute('text-anchor')).toBe('middle');
      }
    });

    it('keeps long & ultra-long horizontal CJK categories visible via <tspan> wrapping and avoids top-axis tick clipping', async () => {
      const horizontalCode = [
        'xychart-beta horizontal',
        '  title "2026年Q2跨境电商核心微服务集群高可用压测峰值吞吐量横向综合对比分析报告（千QPS）"',
        '  x-axis ["跨境电商多活容灾支付清结算与外汇路由核心引擎以及实时对账风控总控中心", "海外保税仓智能分拣与全球库存实时同步中台系统", "多活机房统一流量调度与自动容灾切换接入网关", "实时反欺诈风控评分模型与交易异常拦截服务", "电子清关自动报关单据生成与跨境税务核销中台"]',
        '  y-axis "峰值吞吐（千QPS）" 0 --> 120',
        '  bar [104, 88, 115, 76, 62]',
      ].join('\n');

      const { svg } = await mermaidAPI.render('pr6j-xy-horizontal', horizontalCode);
      expect(svg).not.toContain('NaN');
      const host = document.createElement('div');
      host.innerHTML = svg;

      // All 5 categories must stay rendered (never dropped by narrow left-axis budget) and wrap via <tspan>.
      const leftLabels = [...host.querySelectorAll('.left-axis .label text')];
      expect(leftLabels.length).toBe(5);
      for (const label of leftLabels) {
        expect(label.querySelectorAll('tspan').length).toBeGreaterThanOrEqual(2);
      }

      // Top-axis rightmost tick ("120") must have non-starved outerPadding so it stays within chart width (700px).
      const topLabels = [...host.querySelectorAll('.top-axis .label text')];
      expect(topLabels.length).toBeGreaterThanOrEqual(2);
      const lastTopLabel = topLabels[topLabels.length - 1];
      const transformMatch = /translate\(([\d.-]+),/.exec(
        lastTopLabel.getAttribute('transform') ?? ''
      );
      expect(transformMatch).not.toBeNull();
      const lastTickX = Number(transformMatch![1]);
      const halfTickWidth = estimateTextWidthPx(lastTopLabel.textContent ?? '', 14) / 2;
      expect(lastTickX + halfTickWidth).toBeLessThanOrEqual(701);
    });
  });

  describe('Batched DOM measurement & renderer crash guards', () => {
    it('batches N labels before first getBBox read and cleans up hidden <g> in try/finally even on throw', () => {
      const order: string[] = [];
      const removeSpy = vi.fn();
      const fakeGroup = {
        attr: () => fakeGroup,
        remove: removeSpy,
        node: () => ({ getScreenCTM: () => ({ a: 1, d: 1 }) }),
        append: () => {
          order.push('append');
          return {
            text: (label: string) => ({
              node: () => ({
                getBBox: () => {
                  order.push(`read:${label}`);
                  return { x: 0, y: 0, width: label.length * 14, height: 16 };
                },
              }),
            }),
          };
        },
      };
      const parentGroup = {
        append: () => fakeGroup,
      } as unknown as SVGGroup;

      const calculator = new TextDimensionCalculatorWithFont(parentGroup);
      const dimensions = calculator.getDimensions(['甲', '乙', '丙', '丁'], 14);
      expect(dimensions.length).toBe(4);
      // All 4 writes happen before the first getBBox() read (single reflow).
      expect(order.slice(0, 4)).toEqual(['append', 'append', 'append', 'append']);
      expect(order.slice(4)).toEqual(['read:甲', 'read:乙', 'read:丙', 'read:丁']);
      expect(removeSpy).toHaveBeenCalledTimes(1);

      // Even when both getBBox and fallback throw, hidden <g> is still removed in finally.
      const throwRemoveSpy = vi.fn();
      const throwingGroup = {
        attr: () => throwingGroup,
        remove: throwRemoveSpy,
        node: () => ({
          getScreenCTM: () => {
            throw new Error('forced CTM failure');
          },
        }),
      };
      const throwingCalculator = new TextDimensionCalculatorWithFont({
        append: () => throwingGroup,
      } as unknown as SVGGroup);
      expect(() => throwingCalculator.getDimensions(['甲'], 14)).toThrow('forced CTM failure');
      expect(throwRemoveSpy).toHaveBeenCalledTimes(1);
    });

    it('does not crash on zero-plot charts or emit non-finite font sizes when showDataLabel is enabled with zero-height bars', async () => {
      // Builder handles empty plots & empty categories without throwing or NaN.
      const emptyData: XYChartData = {
        title: '空数据安全测试',
        xAxis: { type: 'band', title: '', categories: [] },
        yAxis: { type: 'linear', title: '', min: 0, max: 10 },
        plots: [],
      };
      const drawables = XYChartBuilder.build(
        baseChartConfig,
        emptyData,
        baseThemeConfig,
        undefined as unknown as SVGGroup
      );
      expect(findGroup(drawables, 'chart-title')).toBeDefined();

      // Zero-value bars with showDataLabel enabled must not emit non-finite font-size values.
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        xyChart: {
          showDataLabel: true,
        },
      });
      const zeroBars = [
        'xychart-beta',
        '  x-axis [A, B, C]',
        '  y-axis 0 --> 100',
        '  bar [0, 0, 0]',
      ].join('\n');
      const { svg } = await mermaidAPI.render('pr6j-xy-zero-bars', zeroBars);
      expect(svg).not.toContain('Infinity');
      expect(svg).not.toContain('NaN');
    });
  });
});
