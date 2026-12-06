import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import {
  computeWardleyAnnotationsBoxLayout,
  computeWardleyNotesLayout,
  computeWardleyTitleLayout,
  estimateWardleyTextWidth,
  placeWardleyNodeLabels,
  wrapWardleyTextLines,
  type WardleyRect,
} from '../diagrams/wardley/wardleyLayout.js';
import { mermaidAPI } from '../mermaidAPI.js';

describe('PR #R6R: Wardley collision-aware label placement, Commodity edge clamping, wrapped notes & annotations box', () => {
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

  describe('wardleyLayout pure analytical helpers', () => {
    it('preserves short labels verbatim while wrapping CJK strings cleanly with punctuation rules in linear time', () => {
      expect(wrapWardleyTextLines('Kettle', 200, 12)).toEqual(['Kettle']);
      expect(wrapWardleyTextLines('', 200, 12)).toEqual([]);
      expect(wrapWardleyTextLines('Fallback', Number.NaN, 12)).toEqual(['Fallback']);

      const punctuated = '推理网关正在快速向标准产品演进，需尽早抽象统一协议接口（避免锁定）';
      const lines = wrapWardleyTextLines(punctuated, 180, 11);
      expect(lines.length).toBeGreaterThanOrEqual(2);
      expect(lines.join('')).toBe(punctuated);
      expect(lines.some((line) => line.includes('-'))).toBe(false);
      for (const line of lines.slice(1)) {
        expect(/^[!%),.:;?’”、。〉》」』】！％），：；？]/.test(line)).toBe(false);
      }
      for (const line of lines.slice(0, -1)) {
        expect(/[([‘“〈《「『【（]$/.test(line)).toBe(false);
      }

      const stressText = '企业级云原生与大模型推理平台演进战略地图（技术供应链价值链分析）'.repeat(
        70
      );
      const startMs = performance.now();
      const wrapped = wrapWardleyTextLines(stressText, 220, 11);
      const elapsedMs = performance.now() - startMs;
      expect(wrapped.length).toBeGreaterThan(80);
      expect(elapsedMs).toBeLessThan(100);
    });

    it('wraps long titles and annotations box cleanly within viewport bounds without arbitrary +105px blank bloat', () => {
      const shortTitle = computeWardleyTitleLayout('Tea Shop', 900, 48, 12);
      expect(shortTitle.isDefaultFit).toBe(true);
      expect(shortTitle.chartTopPadding).toBe(48);

      const longTitle = computeWardleyTitleLayout(
        '企业级云原生与大模型推理平台演进战略地图（2026-2028 技术能力成熟度与供应链价值链全景视图深度分析与跨区域多活治理规划版）',
        640,
        48,
        12
      );
      expect(longTitle.isDefaultFit).toBe(false);
      expect(longTitle.lines.length).toBeGreaterThanOrEqual(2);
      expect(longTitle.chartTopPadding).toBeGreaterThan(48);

      expect(computeWardleyAnnotationsBoxLayout([], 60, 500, 720, 480, 48, 48)).toBeNull();

      const annBox = computeWardleyAnnotationsBoxLayout(
        [
          {
            number: 1,
            text: '核心账务与支付清算模块需解耦强一致边界并按域拆分独立高可用集群部署，避免级联超时扩散',
          },
        ],
        60,
        420,
        720,
        480,
        48,
        48
      );
      expect(annBox).not.toBeNull();
      expect(annBox!.lines.length).toBeGreaterThanOrEqual(2);
      expect(annBox!.x).toBeGreaterThanOrEqual(48);
      expect(annBox!.x + annBox!.width).toBeLessThanOrEqual(720 - 48);
      expect(annBox!.y + annBox!.height).toBeLessThanOrEqual(480 - 48);
      const widestLine = Math.max(
        ...annBox!.lines.map((line) => estimateWardleyTextWidth(line.text, annBox!.fontSize))
      );
      // Tight symmetric box padding (no legacy +105px blank tail).
      expect(annBox!.width - widestLine).toBeLessThanOrEqual(40);
    });

    it('clamps right-side notes and places dense/Commodity node labels without clipping or obstacle collisions', () => {
      const notes = computeWardleyNotesLayout(
        [
          {
            x: 620,
            y: 200,
            text: '高可用双活切换窗口需严格控制在30秒以内并定期开展跨区容灾演练',
          },
        ],
        720,
        480,
        48,
        48,
        []
      );
      expect(notes).toHaveLength(1);
      expect(notes[0].lines.length).toBeGreaterThanOrEqual(2);
      expect(notes[0].rect.x1).toBeLessThanOrEqual(720 - 10);

      // Dense cluster + Commodity right-edge node + explicit manual override.
      const obstacles: WardleyRect[] = [
        { x0: 360, y0: 190, x1: 384, y1: 214 }, // annotation badge right beside node A
      ];
      const placements = placeWardleyNodeLabels(
        [
          {
            id: 'sparse',
            label: 'Cup of Tea',
            x: 200,
            y: 120,
            isAnchor: false,
            hasSourceStrategy: false,
          },
          {
            id: 'manual',
            label: 'Manual Node',
            x: 300,
            y: 160,
            isAnchor: false,
            hasSourceStrategy: false,
            labelOffsetX: -60,
            labelOffsetY: 35,
          },
          {
            id: 'commodity',
            label: '标准电力与IDC机房',
            x: 845,
            y: 480,
            isAnchor: false,
            hasSourceStrategy: false,
          },
          {
            id: 'nearBadge',
            label: '提示词评估与灰度平台',
            x: 330,
            y: 202,
            isAnchor: false,
            hasSourceStrategy: false,
          },
        ],
        900,
        600,
        48,
        48,
        8,
        10,
        obstacles,
        []
      );

      // Sparse node keeps classic upstream top-right default (zero-drift).
      expect(placements.get('sparse')?.textAnchor).toBe('start');
      expect(placements.get('sparse')?.x).toBe(208);
      expect(placements.get('sparse')?.y).toBe(112);

      // Explicit manual offsets are respected verbatim.
      expect(placements.get('manual')?.x).toBe(240);
      expect(placements.get('manual')?.y).toBe(195);

      // Right-edge Commodity label flips cleanly leftward inside viewport.
      const commodity = placements.get('commodity')!;
      expect(commodity.textAnchor).toBe('end');
      expect(commodity.rect.x1).toBeLessThanOrEqual(890);

      // Label beside annotation badge avoids overlapping the badge obstacle.
      const nearBadge = placements.get('nearBadge')!;
      const overlapX =
        Math.min(nearBadge.rect.x1, obstacles[0].x1) - Math.max(nearBadge.rect.x0, obstacles[0].x0);
      const overlapY =
        Math.min(nearBadge.rect.y1, obstacles[0].y1) - Math.max(nearBadge.rect.y0, obstacles[0].y0);
      expect(overlapX > 0 && overlapY > 0).toBe(false);
    });
  });

  describe('wardleyRenderer end-to-end rendering', () => {
    it('flips right-edge Commodity labels, wraps notes & annotations cleanly, and handles zero-distance links without NaN', async () => {
      const code = `wardley-beta
title 核心交易系统演进路线与供应链依赖全景（720px 紧凑画布回归验证）
size [720, 480]
anchor "核心客户" [0.95, 0.50]
component "重叠节点甲" [0.50, 0.50]
component "重叠节点乙" [0.50, 0.50]
component "跨区光纤专线网络" [0.16, 0.94]
"重叠节点甲" -> "重叠节点乙"
"重叠节点乙" -> "跨区光纤专线网络"
note "高可用双活切换窗口需严格控制在30秒以内并定期开展跨区容灾演练" [0.68, 0.74]
annotations [0.12, 0.04]
annotation 1,[0.50, 0.50] "核心账务与支付清算模块需解耦强一致边界并按域拆分独立高可用集群部署，避免级联超时扩散"`;

      const { svg } = await mermaidAPI.render('wardley-r6r-cjk', code);
      expect(svg).not.toMatch(/\bNaN\b|\bInfinity\b/);

      const wrapper = document.createElement('div');
      wrapper.innerHTML = svg;
      document.body.appendChild(wrapper);

      // Right-edge Commodity label should flip to text-anchor="end".
      const nodeLabels = [...wrapper.querySelectorAll('text.wardley-node-label')];
      const commodityLabel = nodeLabels.find((el) => el.textContent === '跨区光纤专线网络');
      expect(commodityLabel?.getAttribute('text-anchor')).toBe('end');

      // Right-side note should wrap into >= 2 tspan lines.
      const noteText = wrapper.querySelector('.wardley-notes text');
      expect(noteText?.querySelectorAll('tspan').length).toBeGreaterThanOrEqual(2);

      // Annotation box should wrap long description into >= 2 text lines strictly inside box width.
      const annBox = wrapper.querySelector('.wardley-annotations-box');
      expect(annBox).not.toBeNull();
      expect(annBox!.querySelectorAll('text').length).toBeGreaterThanOrEqual(2);
      const annRect = annBox!.querySelector('rect');
      const boxRight = Number(annRect?.getAttribute('x')) + Number(annRect?.getAttribute('width'));
      expect(boxRight).toBeLessThanOrEqual(720 - 48);
    });

    it('uses theme-aware anchor colors on dark themes and preserves explicit label offsets', async () => {
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        theme: 'dark',
      });

      const code = `wardley-beta
title Tea Shop
anchor Public [0.95, 0.50]
component Kettle [0.45, 0.57] label [-60, 35]
Public -> Kettle`;

      const { svg } = await mermaidAPI.render('wardley-r6r-dark', code);
      expect(svg).not.toMatch(/\bNaN\b|\bInfinity\b/);

      const wrapper = document.createElement('div');
      wrapper.innerHTML = svg;
      document.body.appendChild(wrapper);

      const anchorLabel = [...wrapper.querySelectorAll('text.wardley-node-label')].find(
        (el) => el.textContent === 'Public'
      );
      expect(anchorLabel).not.toBeUndefined();
      // Should use theme axisTextColor rather than hardcoded #000 on dark theme.
      expect(anchorLabel?.getAttribute('fill')).not.toBe('#000');
    });

    it('renders zero-length labeled links without NaN and aligns showGrid vertical lines to wrapped title topPadding', async () => {
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        'wardley-beta': { showGrid: true },
      });

      const code = `wardley-beta
title Enterprise Cloud Infrastructure Modernization and Multi-Region Platform Architecture Roadmap for Global Scale
size [480, 480]
component A [0.5, 0.5]
component B [0.5, 0.5]
A->B; flow`;

      const { svg } = await mermaidAPI.render('wardley-r6r-audit-fixes', code);
      expect(svg).not.toMatch(/\bNaN\b|\bInfinity\b/);

      const wrapper = document.createElement('div');
      wrapper.innerHTML = svg;
      document.body.appendChild(wrapper);

      // Zero-length labeled link must have finite x, y, and rotate transform.
      const linkLabel = wrapper.querySelector('text.wardley-link-label');
      expect(linkLabel).not.toBeNull();
      expect(Number.isFinite(Number(linkLabel?.getAttribute('x')))).toBe(true);
      expect(Number.isFinite(Number(linkLabel?.getAttribute('y')))).toBe(true);
      expect(linkLabel?.getAttribute('transform') ?? '').not.toContain('NaN');

      // Vertical showGrid lines must start at wrapped topPadding (> 48, matching Y-axis), not pierce title.
      const yAxisLine = [...wrapper.querySelectorAll('.wardley-axes line')].find(
        (line) => line.getAttribute('x1') === line.getAttribute('x2')
      );
      expect(yAxisLine).not.toBeUndefined();
      const topPaddingY = Number(yAxisLine!.getAttribute('y1'));
      expect(topPaddingY).toBeGreaterThan(48);
      const verticalGridLines = [...wrapper.querySelectorAll('.wardley-grid line')].filter(
        (line) => line.getAttribute('x1') === line.getAttribute('x2')
      );
      expect(verticalGridLines.length).toBe(3);
      for (const line of verticalGridLines) {
        expect(Number(line.getAttribute('y1'))).toBeCloseTo(topPaddingY, 3);
      }
    });

    it('keeps clustered 400-node placeWardleyNodeLabels placement bounded and fast (<150ms)', () => {
      const clustered = Array.from({ length: 400 }, (_, i) => ({
        id: `n${i}`,
        label: `Clustered Component ${i}`,
        x: 320 + (i % 10) * 2,
        y: 240 + Math.floor(i / 40) * 2,
        isAnchor: false,
        hasSourceStrategy: false,
      }));
      // Repro for audit Finding #3: right-edge Commodity node must still flip leftward inside
      // viewBox even when total nodes + obstacles > 250 fast-path threshold.
      clustered.push({
        id: 'right-edge-commodity',
        label: 'Commodity Grid Service',
        x: 840,
        y: 300,
        isAnchor: false,
        hasSourceStrategy: false,
      });
      const start = performance.now();
      const placed = placeWardleyNodeLabels(clustered, 900, 600, 48, 48, 8, 10, [], []);
      const elapsed = performance.now() - start;
      expect(placed.size).toBe(401);
      expect(elapsed).toBeLessThan(150);
      const rightEdgePlacement = placed.get('right-edge-commodity');
      expect(rightEdgePlacement).toBeDefined();
      expect(rightEdgePlacement!.textAnchor).toBe('end');
      expect(rightEdgePlacement!.x).toBeLessThan(840);
    });
  });
});
