import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import {
  computeRadarLayout,
  estimateRadarTextWidth,
  wrapRadarTextLines,
} from '../diagrams/radar/radarLayout.js';
import { closedRoundCurve, relativeRadius } from '../diagrams/radar/renderer.js';
import { mermaidAPI } from '../mermaidAPI.js';

describe('PR #R6L: Radar CJK wrapping, collision-free legend/title, dynamic viewBox & NaN guards', () => {
  let originalGetBBox: PropertyDescriptor | undefined;

  beforeAll(() => {
    addDiagrams();
    originalGetBBox = Object.getOwnPropertyDescriptor(Element.prototype, 'getBBox');
    Object.defineProperty(Element.prototype, 'getBBox', {
      configurable: true,
      writable: true,
      value(this: Element) {
        const text = this.textContent ?? '';
        const attrSize = this.getAttribute('font-size');
        const fontSize = attrSize && Number.isFinite(Number(attrSize)) ? Number(attrSize) : 12;
        return {
          x: 0,
          y: 0,
          width: estimateRadarTextWidth(text, fontSize),
          height: Math.round(fontSize * 1.25),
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

  describe('radarLayout pure geometry & collision avoidance', () => {
    it('preserves fitting text untouched and wraps long CJK cleanly with punctuation rules', () => {
      expect(wrapRadarTextLines('Latency', 48, 126)).toEqual(['Latency']);
      expect(wrapRadarTextLines('', 0, 120)).toEqual([]);
      expect(wrapRadarTextLines('A', Number.NaN, 120)).toEqual(['A']);

      const label = '全链路可观测与智能告警体系（核心指标）';
      const measuredW = estimateRadarTextWidth(label, 12);
      const lines = wrapRadarTextLines(label, measuredW, 126);
      expect(lines.length).toBeGreaterThanOrEqual(2);
      expect(lines.join('')).toBe(label);
      expect(lines.some((line) => line.includes('-'))).toBe(false);
      for (const line of lines.slice(1)) {
        expect(/^[!%),.:;?’”、。〉》」』】！％），：；？]/.test(line)).toBe(false);
      }
    });

    it('keeps 8-axis CJK legend strictly clear of top-right axis, separates title, and prevents viewBox clipping', () => {
      const layout = computeRadarLayout({
        axes: [
          { label: '中文复杂逻辑推理' },
          { label: '超长上下文精准召回' },
          { label: '多语言代码生成与修复' },
          { label: '结构化工具调用稳定性' },
          { label: '低延迟高吞吐推理性能' },
          { label: '幻觉抑制与事实核查率' },
          { label: '企业私域知识库检索融合' },
          { label: '私有化部署与显存占用' },
        ],
        curves: [
          { label: '旗舰推理引擎 v3.5' },
          { label: '轻量高速版 v3.5-Flash' },
          { label: '开源微调专有模型' },
          { label: '上一代线上生产基线' },
        ],
        title: '2026企业级大模型综合评测八维能力对比分析（满分100）',
        showLegend: true,
        width: 600,
        height: 600,
        marginTop: 50,
        marginRight: 50,
        marginBottom: 50,
        marginLeft: 50,
        axisScaleFactor: 1,
        axisLabelFactor: 1.05,
        axisFontSize: 12,
        legendFontSize: 12,
        titleFontSize: 16,
      });

      expect(layout.legend).not.toBeNull();
      expect(layout.titleLayout).not.toBeNull();

      const legendBox = layout.legend!.box;
      const titleBox = layout.titleLayout!.box;

      // Legend must never collide with any axis label box.
      for (const axisLabel of layout.axisLabels) {
        const overlapsLegend =
          legendBox.left < axisLabel.box.right &&
          legendBox.right > axisLabel.box.left &&
          legendBox.top < axisLabel.box.bottom &&
          legendBox.bottom > axisLabel.box.top;
        expect(overlapsLegend).toBe(false);

        // Title must sit strictly above every axis label.
        expect(titleBox.bottom).toBeLessThan(axisLabel.box.top);

        // Every axis label must fit strictly inside [0, totalWidth] x [0, totalHeight].
        expect(axisLabel.box.left + layout.centerX).toBeGreaterThanOrEqual(0);
        expect(axisLabel.box.right + layout.centerX).toBeLessThanOrEqual(layout.totalWidth);
        expect(axisLabel.box.top + layout.centerY).toBeGreaterThanOrEqual(0);
        expect(axisLabel.box.bottom + layout.centerY).toBeLessThanOrEqual(layout.totalHeight);
      }

      // Legend and title must also fit strictly inside viewBox bounds.
      expect(legendBox.left + layout.centerX).toBeGreaterThanOrEqual(0);
      expect(legendBox.right + layout.centerX).toBeLessThanOrEqual(layout.totalWidth);
      expect(legendBox.top + layout.centerY).toBeGreaterThanOrEqual(0);
      expect(legendBox.bottom + layout.centerY).toBeLessThanOrEqual(layout.totalHeight);

      expect(titleBox.left + layout.centerX).toBeGreaterThanOrEqual(0);
      expect(titleBox.right + layout.centerX).toBeLessThanOrEqual(layout.totalWidth);
      expect(titleBox.top + layout.centerY).toBeGreaterThanOrEqual(0);
    });

    it('handles empty axes, empty curves, and showLegend:false safely with finite viewBox', () => {
      const layout = computeRadarLayout({
        axes: [],
        curves: [],
        title: '',
        showLegend: false,
        width: 400,
        height: 400,
        marginTop: 50,
        marginRight: 50,
        marginBottom: 50,
        marginLeft: 50,
        axisScaleFactor: 1,
        axisLabelFactor: 1.05,
      });

      expect(layout.legend).toBeNull();
      expect(layout.titleLayout).toBeNull();
      expect(layout.axisLabels).toEqual([]);
      expect(Number.isFinite(layout.totalWidth)).toBe(true);
      expect(Number.isFinite(layout.totalHeight)).toBe(true);
      expect(layout.totalWidth).toBeGreaterThanOrEqual(500);
      expect(layout.totalHeight).toBeGreaterThanOrEqual(500);
    });
  });

  describe('Degenerate math guards & end-to-end rendering', () => {
    it('guards relativeRadius against zero/negative span and closedRoundCurve against empty points', () => {
      expect(relativeRadius(5, 10, 10, 100)).toBe(0);
      expect(relativeRadius(5, 10, 5, 100)).toBe(0);
      expect(relativeRadius(Number.NaN, 0, 10, 100)).toBe(0);
      expect(closedRoundCurve([], 0.5)).toBe('');
    });

    it('renders 6-axis CJK radar with wrapped side labels, clean measurement teardown, and zero NaN', async () => {
      const code = [
        'radar-beta',
        '  title 2026年跨境电商核心微服务架构多活容灾与可观测性综合能力评估雷达图',
        '  axis a["全球多活高可用容灾能力"], b["毫秒级高并发峰值吞吐性能"], c["全链路可观测与智能告警体系"], d["跨境数据安全合规与隐私脱敏"], e["弹性扩缩容与云资源成本效率"], f["研发效能与灰度发布回滚速度"]',
        '  curve c1["2026 Q2 生产集群实测得分"]{92, 88, 84, 95, 79, 86}',
        '  curve c2["行业头部标杆架构目标水位"]{96, 94, 92, 98, 90, 93}',
        '  max 100',
        '  min 0',
      ].join('\n');

      const { svg } = await mermaidAPI.render('pr6l-radar-cjk', code);
      expect(svg).not.toContain('NaN');
      expect(svg).not.toContain('Infinity');

      const host = document.createElement('div');
      host.innerHTML = svg;
      const svgEl = host.querySelector('svg')!;

      // Temporary hidden measurement group must be removed after layout.
      expect(svgEl.querySelector('g[visibility="hidden"]')).toBeNull();

      // ViewBox must expand wider than legacy 700px to house all CJK labels & legend without clipping.
      const viewBoxParts = (svgEl.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
      expect(viewBoxParts.length).toBe(4);
      expect(viewBoxParts[2]).toBeGreaterThan(700);
      expect(viewBoxParts[3]).toBeGreaterThan(700);

      // Long side CJK axis labels wrap via <tspan>.
      const axisLabels = [...svgEl.querySelectorAll('.radarAxisLabel')];
      expect(axisLabels.length).toBe(6);
      const wrappedAxisCount = axisLabels.filter(
        (el) => el.querySelectorAll('tspan').length >= 2
      ).length;
      expect(wrappedAxisCount).toBeGreaterThanOrEqual(4);
    });

    it('keeps short English radar labels unwrapped (zero-drift) and renders equal-value curves without NaN', async () => {
      const shortCode = [
        'radar-beta',
        '  title Short Title',
        '  axis a["Speed"], b["Power"], c["Range"]',
        '  curve base["Base"]{0, 0, 0}',
      ].join('\n');

      const { svg } = await mermaidAPI.render('pr6l-radar-short-zero', shortCode);
      expect(svg).not.toContain('NaN');
      expect(svg).not.toContain('Infinity');

      const host = document.createElement('div');
      host.innerHTML = svg;
      const axisLabels = [...host.querySelectorAll('.radarAxisLabel')];
      expect(axisLabels.length).toBe(3);
      for (const label of axisLabels) {
        expect(label.querySelectorAll('tspan').length).toBe(0);
      }

      const titleEl = host.querySelector('.radarTitle');
      expect(titleEl).not.toBeNull();
      expect(titleEl!.querySelectorAll('tspan').length).toBe(0);
    });
  });
});
