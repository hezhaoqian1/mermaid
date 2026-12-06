import { select } from 'd3';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import {
  computeRequirementBoxLayout,
  computeRequirementWrapWidth,
  DEFAULT_REQUIREMENT_MAX_CONTENT_WIDTH,
  estimateRequirementTextSize,
} from '../diagrams/requirement/requirementLayout.js';
import { mermaidAPI } from '../mermaidAPI.js';
import fastdom from '../rendering-util/fastdom.js';
import { requirementBox } from '../rendering-util/rendering-elements/shapes/requirementBox.js';
import type { Node } from '../rendering-util/types.js';

function parseTranslate(transform: string | null): { x: number; y: number } {
  const match = /translate\(\s*([^\s,]+)[\s,]+([^)]+)\)/.exec(transform ?? '');
  if (!match) {
    return { x: Number.NaN, y: Number.NaN };
  }
  return { x: Number(match[1]), y: Number(match[2]) };
}

describe('PR #R6U requirementDiagram pure layout helpers', () => {
  it('estimates CJK/Latin sizes in linear time and clamps long wrapping widths cleanly', () => {
    expect(estimateRequirementTextSize('')).toEqual({ width: 0, height: 0 });

    const cjkShort = estimateRequirementTextSize('核心交易高可用需求', 16, 360);
    expect(cjkShort.width).toBeGreaterThan(120);
    expect(cjkShort.height).toBeGreaterThanOrEqual(22);

    const multiline = estimateRequirementTextSize('第一行要求<br/>第二行要求', 16, 360);
    expect(multiline.height).toBeGreaterThan(cjkShort.height);

    // 2,000-char linear-time budget check
    const longCjk = '系统必须在高并发峰值下保障交易一致性与容灾切换能力'.repeat(90);
    const start = performance.now();
    const longSize = estimateRequirementTextSize(longCjk, 16, 360);
    const elapsedMs = performance.now() - start;
    expect(longSize.width).toBeLessThanOrEqual(360);
    expect(longSize.height).toBeGreaterThan(200);
    expect(elapsedMs).toBeLessThan(25);

    // Short lines get headroom (zero spurious wrap); long lines clamp to maxContentWidth
    expect(computeRequirementWrapWidth(120, 360)).toBe(152);
    expect(computeRequirementWrapWidth(780, 360)).toBe(360);
    expect(computeRequirementWrapWidth(0)).toBe(DEFAULT_REQUIREMENT_MAX_CONTENT_WIDTH);

    // Repro for audit Finding #7a: HTML entities like &lt;&lt;Requirement&gt;&gt; must decode before width estimation
    const encodedStereotype = estimateRequirementTextSize('&lt;&lt;Requirement&gt;&gt;', 16, 360);
    const plainStereotype = estimateRequirementTextSize('<<Requirement>>', 16, 360);
    expect(encodedStereotype).toEqual(plainStereotype);
  });

  it('stacks multi-line header and body rows monotonically with a centered divider and zero overlap', () => {
    const layout = computeRequirementBoxLayout(
      [
        { width: 170, height: 22, localX: -85, localY: -11 },
        { width: 220, height: 46, localX: -110, localY: -12 },
      ],
      [
        { width: 110, height: 22, localX: 0, localY: -11 },
        { width: 340, height: 72, localX: 0, localY: -11 },
        { width: 90, height: 22, localX: 0, localY: -11 },
        { width: 160, height: 22, localX: 0, localY: -11 },
      ]
    );

    expect(layout.totalWidth).toBe(340 + 36);
    expect(layout.dividerY).not.toBeNull();

    // Header rows stay strictly separated and centered around x = 0
    const [h0, h1] = layout.headerPlacements;
    expect(h0.topY + h0.height).toBeLessThan(h1.topY);
    expect(h0.translateX + h0.localX).toBeCloseTo(-h0.width / 2, 6);
    expect(h1.translateX + h1.localX).toBeCloseTo(-h1.width / 2, 6);
    expect(h0.translateY + h0.localY).toBeCloseTo(h0.topY, 6);
    expect(h1.translateY + h1.localY).toBeCloseTo(h1.topY, 6);

    // Divider lies strictly between last header bottom and first body top
    expect(layout.dividerY!).toBeGreaterThan(h1.topY + h1.height);
    expect(layout.dividerY!).toBeLessThan(layout.bodyPlacements[0].topY);

    // Body rows never overlap even with a tall 3-line (72px) Text row
    for (let i = 0; i < layout.bodyPlacements.length; i++) {
      const curr = layout.bodyPlacements[i];
      expect(curr.translateX + curr.localX).toBeCloseTo(layout.boxX + 18, 6);
      expect(curr.translateY + curr.localY).toBeCloseTo(curr.topY, 6);
      if (i > 0) {
        const prev = layout.bodyPlacements[i - 1];
        expect(prev.topY + prev.height).toBeLessThan(curr.topY);
      }
    }

    // Last body row stays strictly inside box bottom
    const lastBody = layout.bodyPlacements[layout.bodyPlacements.length - 1];
    expect(lastBody.topY + lastBody.height).toBeLessThan(layout.boxY + layout.totalHeight);
  });

  it('omits divider when there are no body rows and sanitizes NaN/negative row metrics', () => {
    const layout = computeRequirementBoxLayout(
      [{ width: 120, height: 22, localX: 0, localY: 0 }],
      []
    );
    expect(layout.dividerY).toBeNull();
    expect(layout.bodyPlacements).toHaveLength(0);
    expect(layout.totalHeight).toBeGreaterThan(22);

    // Repro test for audit P1: NaN / negative row heights must never emit NaN or invert cursorY
    const sanitized = computeRequirementBoxLayout(
      [{ width: 120, height: Number.NaN, localX: 0, localY: 0 }],
      [
        { width: 100, height: -40, localX: Number.NaN, localY: 0 },
        { width: 140, height: 24, localX: 0, localY: Number.POSITIVE_INFINITY },
      ]
    );
    expect(Number.isFinite(sanitized.totalWidth)).toBe(true);
    expect(Number.isFinite(sanitized.totalHeight)).toBe(true);
    expect(Number.isFinite(sanitized.boxY)).toBe(true);
    expect(Number.isFinite(sanitized.dividerY!)).toBe(true);
    expect(sanitized.bodyPlacements[0].topY).toBeLessThanOrEqual(sanitized.bodyPlacements[1].topY);
    for (const p of [...sanitized.headerPlacements, ...sanitized.bodyPlacements]) {
      expect(Number.isFinite(p.translateX)).toBe(true);
      expect(Number.isFinite(p.translateY)).toBe(true);
    }
  });
});

describe('PR #R6U requirementDiagram end-to-end rendering', { timeout: 60_000 }, () => {
  let originalGetBBox: PropertyDescriptor | undefined;
  let originalGetComputedTextLength: PropertyDescriptor | undefined;

  beforeAll(() => {
    addDiagrams();
    originalGetBBox = Object.getOwnPropertyDescriptor(Element.prototype, 'getBBox');
    originalGetComputedTextLength = Object.getOwnPropertyDescriptor(
      Element.prototype,
      'getComputedTextLength'
    );
    Object.defineProperty(Element.prototype, 'getBBox', {
      configurable: true,
      writable: true,
      value(this: Element) {
        const tag = this.tagName.toLowerCase();
        if (tag === 'rect') {
          return {
            x: Number(this.getAttribute('x') ?? '0'),
            y: Number(this.getAttribute('y') ?? '0'),
            width: Number(this.getAttribute('width') ?? '0'),
            height: Number(this.getAttribute('height') ?? '0'),
          };
        }
        const text = (this.textContent ?? '').trim();
        const estimated = estimateRequirementTextSize(text, 16, 360);
        return {
          x: 0,
          y: 0,
          width: Math.max(estimated.width, 40),
          height: Math.max(estimated.height, 22),
        };
      },
    });
    Object.defineProperty(Element.prototype, 'getComputedTextLength', {
      configurable: true,
      writable: true,
      value(this: Element) {
        return estimateRequirementTextSize(
          (this.textContent ?? '').trim(),
          16,
          Number.POSITIVE_INFINITY
        ).width;
      },
    });
  });

  afterAll(() => {
    if (originalGetBBox) {
      Object.defineProperty(Element.prototype, 'getBBox', originalGetBBox);
    } else {
      delete (Element.prototype as unknown as Record<string, unknown>).getBBox;
    }
    if (originalGetComputedTextLength) {
      Object.defineProperty(
        Element.prototype,
        'getComputedTextLength',
        originalGetComputedTextLength
      );
    } else {
      delete (Element.prototype as unknown as Record<string, unknown>).getComputedTextLength;
    }
  });

  it('renders CJK multi-line requirements in HTML mode with non-overlapping rows and honors config.requirement', async () => {
    mermaidAPI.initialize({
      securityLevel: 'strict',
      logLevel: 'fatal',
      htmlLabels: true,
      requirement: {
        useMaxWidth: false,
      },
    });

    const { svg } = await mermaidAPI.render(
      'req-r6u-cjk-html',
      `requirementDiagram
        functionalRequirement "核心交易高可用需求" {
          id: "REQ-TX-001"
          text: "系统必须在高并发峰值下保障99.99%的交易成功率并在200毫秒内完成风控校验与幂等落库"
          risk: high
          verifymethod: demonstration
        }
        performanceRequirement "多活账务一致性要求" {
          id: "REQ-PERF-002"
          text: "跨机房主从同步延迟不超过50毫秒<br/>故障自动切换期间零资金丢失与零重复扣款"
          risk: high
          verifymethod: test
        }
        "核心交易高可用需求" - derives -> "多活账务一致性要求"`
    );

    expect(svg).not.toMatch(/\bNaN\b|\bInfinity\b/);

    const host = document.createElement('div');
    host.innerHTML = svg;
    const svgEl = host.querySelector('svg');
    expect(svgEl).not.toBeNull();
    // Requirement config useMaxWidth: false must be honored (not ignored via config.state!)
    expect(svgEl!.getAttribute('style') ?? '').not.toContain('max-width:');

    const nodes = [...svgEl!.querySelectorAll('g.node')];
    expect(nodes.length).toBe(2);
    for (const node of nodes) {
      const labels = [...node.children].filter(
        (child) => child.tagName.toLowerCase() === 'g' && child.classList.contains('label')
      );
      expect(labels.length).toBe(6);
      const ys = labels.map((lbl) => parseTranslate(lbl.getAttribute('transform')).y);
      for (let i = 1; i < ys.length; i++) {
        expect(ys[i]).toBeGreaterThan(ys[i - 1]);
      }
      expect(node.querySelector('.divider')).not.toBeNull();
    }
  });

  it('renders bilingual requirements cleanly in htmlLabels: false SVG export mode with left-anchored body rows', async () => {
    mermaidAPI.initialize({
      securityLevel: 'strict',
      logLevel: 'fatal',
      htmlLabels: false,
    });

    const { svg } = await mermaidAPI.render(
      'req-r6u-bilingual-svg',
      `requirementDiagram
        interfaceRequirement "API Gateway SLA<br/>Peak Protection" {
          id: "REQ-API-101"
          text: "All public endpoints must enforce mTLS authentication<br/>and rate limiting under 100k RPS peak traffic"
          risk: medium
          verifymethod: inspection
        }
        element "Edge Envoy Proxy" {
          type: "Infrastructure"
          docref: "infra/envoy-gateway-policy.yaml"
        }
        "Edge Envoy Proxy" - satisfies -> "API Gateway SLA<br/>Peak Protection"`
    );

    expect(svg).not.toMatch(/\bNaN\b|\bInfinity\b/);

    const host = document.createElement('div');
    host.innerHTML = svg;
    const nodes = [...host.querySelectorAll('g.node')];
    expect(nodes.length).toBe(2);
    // Verify Dagre spaced both nodes using real knownBounds (not collapsed 40x22 fallback)
    const nodePositions = nodes.map((n) => parseTranslate(n.getAttribute('transform')));
    expect(Math.abs(nodePositions[1].y - nodePositions[0].y)).toBeGreaterThan(120);

    for (const node of nodes) {
      const labels = [...node.children].filter(
        (child) => child.tagName.toLowerCase() === 'g' && child.classList.contains('label')
      );
      expect(labels.length).toBeGreaterThanOrEqual(4);
      const ys = labels.map((lbl) => parseTranslate(lbl.getAttribute('transform')).y);
      for (let i = 1; i < ys.length; i++) {
        expect(ys[i]).toBeGreaterThan(ys[i - 1]);
      }
      // Header rows (index 0..1) must be centered (`text-anchor="middle"`) and multi-line bold name
      // must style ALL tspan lines, not only line 0.
      for (let i = 0; i < 2; i++) {
        const textEl = labels[i].querySelector('text');
        expect(textEl?.getAttribute('text-anchor')).toBe('middle');
      }
      const nameSpans = [...labels[1].querySelectorAll('tspan')];
      expect(nameSpans.length).toBeGreaterThanOrEqual(1);
      for (const span of nameSpans) {
        expect(span.getAttribute('style') ?? '').toContain('font-weight: bold');
      }
      // Body rows (index >= 2) must be left-anchored (`text-anchor="start"`) on `<text>` and all `<tspan>`s
      for (let i = 2; i < labels.length; i++) {
        const textEl = labels[i].querySelector('text');
        expect(textEl?.getAttribute('text-anchor')).toBe('start');
        for (const span of [...labels[i].querySelectorAll('tspan')]) {
          expect(span.getAttribute('text-anchor')).toBe('start');
        }
      }
    }
  });

  it('audit repro: honors explicit requirement.rect_min_width config on compact cards', async () => {
    mermaidAPI.initialize({
      securityLevel: 'strict',
      logLevel: 'fatal',
      htmlLabels: false,
      requirement: {
        rect_min_width: 340,
      },
    });

    const { svg } = await mermaidAPI.render(
      'req-r6u-min-width',
      `requirementDiagram
        element "Short" {
          type: "App"
        }`
    );

    const host = document.createElement('div');
    host.innerHTML = svg;
    const rectPath = host.querySelector('g.node path');
    expect(rectPath).not.toBeNull();
    const d = rectPath!.getAttribute('d') ?? '';
    const xs = [...d.matchAll(/[LM]\s*(-?\d+(?:\.\d+)?)\s+-?\d+/g)].map((m) => Number(m[1]));
    expect(xs.length).toBeGreaterThanOrEqual(2);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    expect(maxX - minX).toBeGreaterThanOrEqual(338);
  });

  it('audit repro: batches requirementBox row measurements via fastdom.measure and wires calcIntersect', async () => {
    const measureSpy = vi.spyOn(fastdom, 'measure');
    try {
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        htmlLabels: false,
      });

      const { svg } = await mermaidAPI.render(
        'req-r6u-fastdom-repro',
        `requirementDiagram
          functionalRequirement "并发批量测量需求" {
            id: "REQ-PERF-BATCH"
            text: "验证单卡片多行文本在 SVG 模式下通过 fastdom.measure 批量测量避免同步回流"
            risk: low
            verifymethod: test
          }`
      );
      expect(svg).not.toMatch(/\bNaN\b|\bInfinity\b/);
      // All 6 rows (stereotype, name, ID, Text, Risk, Verification) must batch via fastdom.measure
      expect(measureSpy.mock.calls.length).toBeGreaterThanOrEqual(6);

      // Direct shape check: requirementBox must expose calcIntersect for ELK/alternate layouts
      const hostSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      document.body.appendChild(hostSvg);
      const testNode = {
        id: 'calc-node',
        domId: 'calc-node',
        isGroup: false,
        type: 'Requirement',
        name: 'Calc Intersect Node',
        requirementId: 'REQ-1',
        text: 'Body text',
        risk: 'Low',
        verifyMethod: 'Test',
      } as unknown as Node;
      await requirementBox(select(hostSvg), testNode);
      expect(typeof testNode.calcIntersect).toBe('function');
      hostSvg.remove();
    } finally {
      measureSpy.mockRestore();
    }
  });
});
