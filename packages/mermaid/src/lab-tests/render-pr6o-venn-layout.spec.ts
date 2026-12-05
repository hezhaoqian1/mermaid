import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import {
  computeHorizontalBandInterval,
  computeVennRegionLayout,
  computeVennTitleLayout,
  estimateVennTextWidth,
  wrapVennTextLines,
  type VennCircleSpec,
} from '../diagrams/venn/vennLayout.js';
import { mermaidAPI } from '../mermaidAPI.js';

describe('PR #R6O: Venn CJK label wrapping, exact circle-contained regions, text-node stacking & title fit', () => {
  beforeAll(() => {
    addDiagrams();
  });

  afterAll(() => {
    mermaidAPI.globalReset();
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

  describe('vennLayout pure analytical helpers', () => {
    it('preserves short labels verbatim while wrapping CJK labels cleanly with punctuation rules and balanced lines', () => {
      expect(wrapVennTextLines('Frontend', 160, 14)).toEqual(['Frontend']);
      expect(wrapVennTextLines('AB', 80, 24)).toEqual(['AB']);
      expect(wrapVennTextLines('核心引擎', 120, 14)).toEqual(['核心引擎']);
      expect(wrapVennTextLines('', 120, 14)).toEqual([]);
      expect(wrapVennTextLines('Fallback', Number.NaN, 14)).toEqual(['Fallback']);
      expect(wrapVennTextLines('Fallback', 120, 0)).toEqual(['Fallback']);

      const punctuated = '统一门户与安全合规中枢（核心域）';
      const lines = wrapVennTextLines(punctuated, 78, 12);
      expect(lines.length).toBeGreaterThanOrEqual(2);
      expect(lines.join('')).toBe(punctuated);
      expect(lines.some((line) => line.includes('-'))).toBe(false);
      for (const line of lines.slice(1)) {
        expect(/^[!%),.:;?’”、。〉》」』】！％），：；？]/.test(line)).toBe(false);
      }
      for (const line of lines.slice(0, -1)) {
        expect(/[([‘“〈《「『【（]$/.test(line)).toBe(false);
      }

      // Balanced 11-char CJK label avoids 1-char widow line.
      const narrowLines = wrapVennTextLines('统一门户与安全合规中枢', 52, 9);
      expect(narrowLines.length).toBe(3);
      expect(narrowLines[narrowLines.length - 1].length).toBeGreaterThanOrEqual(2);
    });

    it('splits overlong unbroken ASCII tokens and wraps 2,000-char input in strictly linear time', () => {
      const explicit = wrapVennTextLines('Alpha<br/>Beta\nGamma', 200, 14);
      expect(explicit).toEqual(['Alpha', 'Beta', 'Gamma']);

      const unbroken = 'SuperLongUnbrokenVennIdentifierToken1234567890';
      const split = wrapVennTextLines(unbroken, 72, 12);
      expect(split.length).toBeGreaterThanOrEqual(3);
      expect(split.join('')).toBe(unbroken);

      const stressText = '云原生多集群服务网格全链路可观测与智能算力调度中枢（2026规划）'.repeat(
        65
      );
      const startMs = performance.now();
      const wrapped = wrapVennTextLines(stressText, 120, 12);
      const elapsedMs = performance.now() - startMs;
      expect(wrapped.length).toBeGreaterThan(80);
      expect(elapsedMs).toBeLessThan(100);
    });

    it('keeps short titles zero-drift and wraps ultra-long titles with expanded titleHeight', () => {
      const shortLayout = computeVennTitleLayout('My Venn Title', 800, 0.5);
      expect(shortLayout.lines).toEqual(['My Venn Title']);
      expect(shortLayout.fontSize).toBe(16);
      expect(shortLayout.titleHeight).toBe(24);

      const ultraLongTitle =
        '企业级云原生平台工程团队核心能力交叉矩阵与多活基础设施可观测治理职责边界年度全景规划视图（2026版）';
      const longLayout = computeVennTitleLayout(ultraLongTitle, 800, 0.5);
      expect(longLayout.lines.length).toBeGreaterThanOrEqual(2);
      expect(longLayout.titleHeight).toBeGreaterThan(24);
      for (const line of longLayout.lines) {
        expect(estimateVennTextWidth(line, longLayout.fontSize)).toBeLessThanOrEqual(768);
      }
    });

    it('computes exact circle-contained horizontal bands and separates headers from child text nodes', () => {
      const circleA: VennCircleSpec = { id: 'A', x: 260, y: 220, radius: 150 };
      const circleB: VennCircleSpec = { id: 'B', x: 540, y: 220, radius: 150 };

      const band = computeHorizontalBandInterval(200, 170, 270, [circleA], [circleB], 8, 6, 800);
      expect(band).not.toBeNull();
      expect(band!.width).toBeGreaterThan(100);

      // Every corner of [left, right] x [170, 270] must be inside circleA and outside circleB.
      for (const px of [band!.left, band!.right]) {
        for (const py of [170, 270]) {
          expect(Math.hypot(px - circleA.x, py - circleA.y)).toBeLessThanOrEqual(
            circleA.radius - 7.9
          );
          expect(Math.hypot(px - circleB.x, py - circleB.y)).toBeGreaterThanOrEqual(
            circleB.radius + 5.9
          );
        }
      }

      // Label-only short English region keeps exact anchor & base 24px size (zero-drift).
      const shortRegion = computeVennRegionLayout({
        anchorX: 200,
        anchorY: 220,
        label: 'A',
        items: [],
        owners: [circleA],
        others: [circleB],
        scale: 0.5,
        canvasWidth: 800,
        canvasHeight: 426,
      });
      expect(shortRegion.label?.lines).toEqual(['A']);
      expect(shortRegion.label?.fontSize).toBe(24);
      expect(shortRegion.label?.x).toBe(200);
      expect(shortRegion.label?.y).toBe(220);

      // Region with both CJK header and 4 child items stacks header strictly above all items inside circleA.
      const denseRegion = computeVennRegionLayout({
        anchorX: 200,
        anchorY: 220,
        label: '核心交易引擎与账务清结算',
        items: [
          { id: 'T1', text: '幂等支付路由' },
          { id: 'T2', text: '分布式事务协调' },
          { id: 'T3', text: '实时风控规则' },
          { id: 'T4', text: '资金对账总账' },
        ],
        owners: [circleA],
        others: [circleB],
        scale: 0.5,
        canvasWidth: 800,
        canvasHeight: 426,
      });
      expect(denseRegion.label).not.toBeNull();
      expect(denseRegion.items).toHaveLength(4);
      expect(denseRegion.itemFontSize).toBeGreaterThanOrEqual(8.5);
      const headerHeight =
        (denseRegion.label!.lines.length - 1) * denseRegion.label!.lineHeight +
        denseRegion.label!.fontSize;
      const headerBottom = denseRegion.label!.y + headerHeight / 2;
      for (const item of denseRegion.items) {
        expect(item.y).toBeGreaterThanOrEqual(headerBottom + 3);
        for (const px of [item.x, item.x + item.width]) {
          for (const py of [item.y, item.y + item.height]) {
            expect(Math.hypot(px - circleA.x, py - circleA.y)).toBeLessThanOrEqual(
              circleA.radius + 1
            );
          }
        }
      }
    });
  });

  describe('vennRenderer end-to-end rendering', () => {
    it('wraps long CJK titles, set/intersection labels, stacks text nodes cleanly, and produces zero NaN', async () => {
      const code = `venn-beta
  title 企业级云原生平台工程团队核心能力交叉矩阵与多活基础设施可观测治理职责边界年度全景规划视图（2026版）
  set A["前端体验与跨端工程平台"]:26
    text A1["设计系统组件库"]
    text A2["性能监控与首屏优化"]
    text A3["微前端基座治理"]
  set B["云原生基础设施与可观测平台"]:26
    text B1["多集群服务网格"]
    text B2["全链路追踪采集"]
  set C["智能算法与大模型推理服务"]:24
    text C1["向量检索索引"]
  union A,B["研发效能与灰度发布流水线"]:6
  union B,C["弹性算力调度与GPU观测"]:6
  union A,C["智能交互工作台"]:5
  union A,B,C["统一门户与安全合规中枢"]:3`;

      const { svg } = await mermaidAPI.render('venn-r6o-cjk', code);
      expect(svg).not.toMatch(/\bNaN\b|\bInfinity\b/);

      const wrapper = document.createElement('div');
      wrapper.innerHTML = svg;
      document.body.appendChild(wrapper);

      // Ultra-long title wraps into >= 2 tspan lines and sets explicit inline font-size style.
      const titleEl = wrapper.querySelector<SVGTextElement>('.venn-title');
      expect(titleEl).not.toBeNull();
      expect(titleEl!.querySelectorAll('tspan').length).toBeGreaterThanOrEqual(2);
      expect(titleEl!.style.fontSize).toMatch(/^\d+(\.\d+)?px$/);

      // Expanded viewBox height accommodates wrapped title without shrinking Venn circles.
      const svgEl = wrapper.querySelector('svg');
      const viewBox = (svgEl?.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
      expect(viewBox).toHaveLength(4);
      expect(viewBox[2]).toBe(800);
      expect(viewBox[3]).toBeGreaterThan(450);

      // Long CJK intersection labels should wrap into >= 2 lines and scale down below 24px.
      const intersectionTexts = [
        ...wrapper.querySelectorAll<SVGTextElement>('.venn-intersection text'),
      ];
      expect(intersectionTexts.length).toBeGreaterThanOrEqual(4);
      const wrappedIntersections = intersectionTexts.filter(
        (el) => el.querySelectorAll('tspan').length >= 2
      );
      expect(wrappedIntersections.length).toBeGreaterThanOrEqual(3);

      // All text-node foreignObjects should have finite positive geometry.
      const foreignObjects = [...wrapper.querySelectorAll('foreignObject.venn-text-node-fo')];
      expect(foreignObjects).toHaveLength(6);
      for (const fo of foreignObjects) {
        expect(Number(fo.getAttribute('width'))).toBeGreaterThan(10);
        expect(Number(fo.getAttribute('height'))).toBeGreaterThan(10);
        expect(Number.isFinite(Number(fo.getAttribute('x')))).toBe(true);
        expect(Number.isFinite(Number(fo.getAttribute('y')))).toBe(true);
      }
    });

    it('keeps short English Venn diagrams zero-drift with single-line labels and standard 800x450 viewBox', async () => {
      const code = `venn-beta
  title Simple Venn
  set A["Alpha"]
  set B["Beta"]
  union A,B["AB"]`;

      const { svg } = await mermaidAPI.render('venn-r6o-short-en', code);
      expect(svg).not.toMatch(/\bNaN\b|\bInfinity\b/);

      const wrapper = document.createElement('div');
      wrapper.innerHTML = svg;
      document.body.appendChild(wrapper);

      const titleEl = wrapper.querySelector<SVGTextElement>('.venn-title');
      expect(titleEl?.textContent).toBe('Simple Venn');
      expect(titleEl?.querySelectorAll('tspan')).toHaveLength(0);

      const svgEl = wrapper.querySelector('svg');
      expect(svgEl?.getAttribute('viewBox')).toBe('0 0 800 450');

      const setTexts = [...wrapper.querySelectorAll<SVGTextElement>('.venn-circle text')];
      expect(setTexts).toHaveLength(2);
      for (const textEl of setTexts) {
        expect(textEl.querySelectorAll('tspan')).toHaveLength(1);
        expect(textEl.style.fontSize).toBe('24px');
      }
    });

    it('renders handDrawn look and styled intersections safely without NaN or errors', async () => {
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        look: 'handDrawn',
        handDrawnSeed: 7,
      });

      const code = `venn-beta
  title 手绘风格能力交集分析图
  set A["研发基础设施"]:20
    text A1["构建流水线"]
  set B["安全合规治理"]:20
    text B1["密钥托管"]
  union A,B["可信发布"]:5
  style A,B fill:#f59e0b, color:#1f2937`;

      const { svg } = await mermaidAPI.render('venn-r6o-hand-drawn', code);
      expect(svg).not.toMatch(/\bNaN\b|\bInfinity\b/);
      expect(svg).toContain('venn-circle');
      expect(svg).toContain('venn-intersection');
      expect(svg).toContain('venn-text-node');
    });
  });
});
