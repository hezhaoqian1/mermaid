import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reset, setConfig } from '../config.js';
import { diagram as journeyDiagram } from '../diagrams/user-journey/journeyDiagram.js';
import {
  computeActorCircleStep,
  computeCardLayout,
  computeJourneyLeftMargin,
  wrapJourneyLabelLines,
} from '../diagrams/user-journey/journeyLayout.js';
import type { Diagram } from '../Diagram.js';

function estimateLineWidth(text: string, fontSize: number): number {
  let width = 0;
  for (const ch of text) {
    if (/[\u3000-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/.test(ch)) {
      width += fontSize;
    } else if (/[ ,.1:;Ifijlrt]/.test(ch)) {
      width += fontSize * 0.35;
    } else {
      width += fontSize * 0.58;
    }
  }
  return width;
}

function parseFontSize(attr: string | null, fallback: number): number {
  if (!attr) {
    return fallback;
  }
  if (attr.endsWith('ex')) {
    const n = Number.parseFloat(attr);
    return Number.isFinite(n) ? n * 8 : fallback;
  }
  const n = Number.parseFloat(attr);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function installJourneyMeasureMock(options?: {
  throwError?: boolean;
  forceNaN?: boolean;
  onTextMeasure?: (el: Element) => void;
}) {
  const svgProto = SVGElement.prototype as unknown as Record<string, unknown>;
  const elProto = Element.prototype as unknown as Record<string, unknown>;
  const prevBBox = Object.getOwnPropertyDescriptor(svgProto, 'getBBox');
  const prevRect = Object.getOwnPropertyDescriptor(elProto, 'getBoundingClientRect');

  Object.defineProperty(svgProto, 'getBBox', {
    configurable: true,
    writable: true,
    value: function (this: SVGElement) {
      if (options?.throwError) {
        throw new Error('NS_ERROR_FAILURE');
      }
      if (options?.forceNaN) {
        return { x: Number.NaN, y: Number.NaN, width: Number.NaN, height: Number.NaN };
      }
      if (this.tagName.toLowerCase() === 'text') {
        options?.onTextMeasure?.(this);
        const fontSize = parseFontSize(this.getAttribute('font-size'), 16);
        const width = estimateLineWidth(this.textContent ?? '', fontSize);
        return { x: 0, y: 0, width, height: fontSize * 1.25 };
      }
      return { x: 0, y: 0, width: 0, height: 0 };
    },
  });

  Object.defineProperty(elProto, 'getBoundingClientRect', {
    configurable: true,
    writable: true,
    value: function (this: Element) {
      if (options?.throwError) {
        throw new Error('NS_ERROR_FAILURE');
      }
      if (options?.forceNaN) {
        return {
          x: Number.NaN,
          y: Number.NaN,
          width: Number.NaN,
          height: Number.NaN,
          top: Number.NaN,
          right: Number.NaN,
          bottom: Number.NaN,
          left: Number.NaN,
          toJSON: () => ({}),
        };
      }
      const tag = this.tagName.toLowerCase();
      if (tag === 'div' && this.classList.contains('label')) {
        const fo = this.closest('foreignObject');
        const boxW = Number(fo?.getAttribute('width') ?? 150) || 150;
        const txt = this.textContent ?? '';
        const singleW = estimateLineWidth(txt, 16);
        const lines = Math.max(1, Math.ceil(singleW / Math.max(16, boxW)));
        const height = lines * 21;
        return {
          x: 0,
          y: 0,
          width: Math.min(boxW, singleW),
          height,
          top: 0,
          right: Math.min(boxW, singleW),
          bottom: height,
          left: 0,
          toJSON: () => ({}),
        };
      }
      if (tag === 'rect') {
        const w = Number(this.getAttribute('width') ?? 0) || 0;
        const h = Number(this.getAttribute('height') ?? 0) || 0;
        return {
          x: 0,
          y: 0,
          width: w,
          height: h,
          top: 0,
          right: w,
          bottom: h,
          left: 0,
          toJSON: () => ({}),
        };
      }
      return {
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        toJSON: () => ({}),
      };
    },
  });

  return () => {
    if (prevBBox) {
      Object.defineProperty(svgProto, 'getBBox', prevBBox);
    } else {
      delete svgProto.getBBox;
    }
    if (prevRect) {
      Object.defineProperty(elProto, 'getBoundingClientRect', prevRect);
    } else {
      delete elProto.getBoundingClientRect;
    }
  };
}

async function renderJourney(id: string, source: string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('id', id);
  document.body.appendChild(svg);

  const parser = journeyDiagram.parser as unknown as {
    yy: unknown;
    parse: (src: string) => unknown;
  };
  parser.yy = journeyDiagram.db;
  journeyDiagram.db.clear?.();
  await parser.parse(source);
  await journeyDiagram.renderer.draw(source, id, '1.0', {
    db: journeyDiagram.db,
  } as unknown as Diagram);
  return svg;
}

describe('PR #R6H User Journey CJK card clearance, legend wrapping & layout safety', () => {
  beforeEach(() => {
    reset();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  afterEach(() => {
    reset();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('wraps CJK labels without spurious hyphens, obeys CJK punctuation line-break rules within maxWidth, and hyphenates over-wide ASCII words only', () => {
    // Long CJK actor label wraps cleanly with zero '-' hyphens and balanced lines
    const cjkActor = '全球清关与税务自动申报中台';
    const cjkLines = wrapJourneyLabelLines(cjkActor, estimateLineWidth(cjkActor, 16), 110);
    expect(cjkLines.length).toBeGreaterThanOrEqual(2);
    expect(cjkLines.join('')).toBe(cjkActor);
    for (const line of cjkLines) {
      expect(line).not.toContain('-');
      expect(estimateLineWidth(line, 16)).toBeLessThanOrEqual(110 + 0.5);
    }

    // CJK punctuation rules: closing punctuation never opens a line and never exceeds maxWidth
    const punctCjk = '跨境电商核心履约（含多活容灾），全链路压测';
    const punctLines = wrapJourneyLabelLines(punctCjk, estimateLineWidth(punctCjk, 16), 160);
    expect(punctLines.length).toBeGreaterThanOrEqual(2);
    for (const line of punctLines) {
      expect(line.startsWith('）')).toBe(false);
      expect(line.startsWith('，')).toBe(false);
      expect(line.endsWith('（')).toBe(false);
      expect(estimateLineWidth(line, 16)).toBeLessThanOrEqual(160 + 0.5);
    }

    // Pure over-wide ASCII word keeps hyphenation; short / empty / invalid maxWidth stay untouched
    const asciiWord = 'Supercalifragilisticexpialidocious';
    const asciiLines = wrapJourneyLabelLines(asciiWord, 300, 100);
    expect(asciiLines.length).toBeGreaterThanOrEqual(3);
    expect(asciiLines[0].endsWith('-')).toBe(true);

    expect(wrapJourneyLabelLines('Me', 20, 360)).toEqual(['Me']);
    expect(wrapJourneyLabelLines('', 100, 50)).toEqual([]);
    expect(wrapJourneyLabelLines('   ', 100, 50)).toEqual(['   ']);
    expect(wrapJourneyLabelLines('跨境', 100, Number.NaN)).toEqual(['跨境']);
    expect(wrapJourneyLabelLines('跨境', 100, 0)).toEqual(['跨境']);

    // Card layout pure helpers
    expect(
      computeCardLayout({ defaultHeight: 50, measuredTextHeight: 20, hasActors: true })
    ).toEqual({
      cardHeight: 50,
      textTopInset: 0,
      textBottomInset: 0,
      textSideInset: 0,
      adjusted: false,
    });
    const tallActorCard = computeCardLayout({
      defaultHeight: 50,
      measuredTextHeight: 63,
      hasActors: true,
    });
    expect(tallActorCard.adjusted).toBe(true);
    expect(tallActorCard.textTopInset).toBeGreaterThanOrEqual(12);
    expect(tallActorCard.cardHeight).toBeGreaterThanOrEqual(63 + 12 + 8);

    // Actor circle step & leftMargin pure helpers
    expect(computeActorCircleStep(150, 4)).toBe(10);
    expect(computeActorCircleStep(150, 20)).toBeLessThan(10);
    expect(14 + 19 * computeActorCircleStep(150, 20)).toBeLessThanOrEqual(150 - 14 + 0.01);
    expect(computeJourneyLeftMargin(150, 60)).toBe(150);
    expect(computeJourneyLeftMargin(150, 120)).toBe(186);
  });

  it('expands multi-line CJK task cards below actor circles, shifts activity line/faces, and expands viewBox for long titles', async () => {
    const restore = installJourneyMeasureMock();
    try {
      setConfig({});
      const svg = await renderJourney(
        'journey-cjk-cards',
        `journey
    title 跨境电商大促核心用户下单履约与清关结算全链路体验旅程分析总览
    section 商品发现与比价决策阶段
      浏览首页爆品推荐与跨境税费估算: 5: 消费者, 导购系统
      多币种实时汇率换算与优惠券叠加校验: 4: 消费者, 营销中心
    section 海外仓清关合规与税务申报核验阶段
      自动生成报关单据并同步海外保税仓分拣出库与异常补偿: 3: 履约中台, 海关申报系统, 支付网关, 风控引擎`
      );

      // 1. All 3 task rects expand uniformly above 50px to fit the 3-line CJK task cleanly
      const taskRects = [...svg.querySelectorAll('rect.task')];
      expect(taskRects).toHaveLength(3);
      const taskHeights = taskRects.map((r) => Number(r.getAttribute('height')));
      expect(taskHeights[0]).toBeGreaterThanOrEqual(80);
      expect(taskHeights[1]).toBe(taskHeights[0]);
      expect(taskHeights[2]).toBe(taskHeights[0]);

      // 2. Every task's foreignObject starts strictly below its actor circles (cy + 7)
      for (const rectEl of taskRects) {
        const g = rectEl.parentElement!;
        const fo = g.querySelector('foreignObject')!;
        const foY = Number(fo.getAttribute('y'));
        const foH = Number(fo.getAttribute('height'));
        const rectY = Number(rectEl.getAttribute('y'));
        const rectH = Number(rectEl.getAttribute('height'));
        const circles = [...g.querySelectorAll('circle')].filter((c) =>
          (c.getAttribute('class') ?? '').startsWith('actor-')
        );
        expect(circles.length).toBeGreaterThan(0);
        for (const c of circles) {
          const circleBottom = Number(c.getAttribute('cy')) + Number(c.getAttribute('r'));
          expect(foY).toBeGreaterThanOrEqual(circleBottom + 4);
        }
        expect(foY + foH).toBeLessThanOrEqual(rectY + rectH);
      }

      // 3. Activity horizontal arrow line stays strictly below the expanded task cards
      const activityLine = [...svg.querySelectorAll('line')].find((l) =>
        (l.getAttribute('marker-end') ?? '').includes('-arrowhead')
      )!;
      const taskBottom =
        Number(taskRects[0].getAttribute('y')) + Number(taskRects[0].getAttribute('height'));
      expect(Number(activityLine.getAttribute('y1'))).toBeGreaterThan(taskBottom + 20);

      // 4. Long bold CJK title fits strictly inside expanded viewBox width without clipping
      const titleEl = [...svg.querySelectorAll('text')].find(
        (t) => t.getAttribute('font-weight') === 'bold'
      )!;
      const titleX = Number(titleEl.getAttribute('x'));
      const titleW = estimateLineWidth(
        titleEl.textContent ?? '',
        parseFontSize(titleEl.getAttribute('font-size'), 32)
      );
      const vb = (svg.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
      expect(titleX + titleW).toBeLessThanOrEqual(vb[0] + vb[2]);
    } finally {
      restore();
    }
  });

  it('wraps long CJK actor legends without hyphens in a single batched reflow and cleans up measurement group', async () => {
    const ops: ('measure-actor' | 'write-legend')[] = [];
    const restore = installJourneyMeasureMock({
      onTextMeasure: (el) => {
        if (el.closest('g.journey-actor-measure')) {
          ops.push('measure-actor');
        }
      },
    });
    const setAttrDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'setAttribute');
    const setAttrSpy = vi.spyOn(Element.prototype, 'setAttribute').mockImplementation(function (
      this: Element,
      name: string,
      value: string
    ) {
      if (
        this.tagName.toLowerCase() === 'text' &&
        name === 'class' &&
        value === 'legend' &&
        !this.closest('g.journey-actor-measure')
      ) {
        ops.push('write-legend');
      }
      if (typeof setAttrDesc?.value === 'function') {
        Reflect.apply(setAttrDesc.value as (k: string, v: string) => void, this, [name, value]);
      }
    });

    try {
      setConfig({ journey: { maxLabelWidth: 110 } });
      const svg = await renderJourney(
        'journey-cjk-actors',
        `journey
    title 角色图例测试
    section 审批
      提交材料: 5: 跨境贸易合规风控审计专员, 全球清关与税务自动申报中台
      完成出库: 4: 全球清关与税务自动申报中台, 海外仓智能履约调度系统`
      );

      // Temporary actor measurement group must be removed cleanly
      expect(svg.querySelectorAll('g.journey-actor-measure')).toHaveLength(0);

      // All actor measurements complete before the first visible legend <text> is written
      const lastMeasureIdx = ops.lastIndexOf('measure-actor');
      const firstWriteIdx = ops.indexOf('write-legend');
      expect(lastMeasureIdx).toBeGreaterThanOrEqual(2);
      expect(firstWriteIdx).toBeGreaterThan(lastMeasureIdx);

      // Zero spurious trailing CJK hyphens across all rendered legend text elements
      const legendTexts = [...svg.querySelectorAll('text.legend')].map((t) => t.textContent ?? '');
      expect(legendTexts.length).toBeGreaterThanOrEqual(6);
      for (const txt of legendTexts) {
        expect(/[\u3000-\u9fff]-$/.test(txt)).toBe(false);
      }
    } finally {
      setAttrSpy.mockRestore();
      restore();
    }
  });

  it('preserves exact legacy zero-drift geometry on short English journeys and supports tspan CJK wrapping', async () => {
    const restore = installJourneyMeasureMock();
    try {
      // 1. Short English journey: 0px drift on rect heights, task y=110, activityLine y=200, leftMargin=150
      setConfig({});
      const svgEn = await renderJourney(
        'journey-en-legacy',
        `journey
    title My working day
    section Go to work
      Make tea: 5: Me
      Go upstairs: 3: Me
    section Go home
      Go downstairs: 5: Me, Cat`
      );
      const enTasks = [...svgEn.querySelectorAll('rect.task')];
      expect(enTasks).toHaveLength(3);
      expect(Number(enTasks[0].getAttribute('x'))).toBe(150);
      expect(Number(enTasks[0].getAttribute('y'))).toBe(110);
      expect(Number(enTasks[0].getAttribute('height'))).toBe(50);
      const enFo = enTasks[0].parentElement!.querySelector('foreignObject')!;
      expect(Number(enFo.getAttribute('y'))).toBe(110);
      expect(Number(enFo.getAttribute('height'))).toBe(50);

      const enArrow = [...svgEn.querySelectorAll('line')].find((l) =>
        (l.getAttribute('marker-end') ?? '').includes('-arrowhead')
      )!;
      expect(Number(enArrow.getAttribute('y1'))).toBe(200);

      // 2. tspan placement mode wraps long CJK task cards into multiple <text><tspan> lines
      setConfig({ journey: { textPlacement: 'tspan' } });
      const svgTspan = await renderJourney(
        'journey-cjk-tspan',
        `journey
    title 矢量文本模式校验
    section 海外仓清关合规与税务申报核验阶段
      自动生成报关单据并同步海外保税仓分拣出库与异常补偿: 4: 履约中台, 支付网关`
      );
      const tspanTaskRect = svgTspan.querySelector('rect.task')!;
      const tspanTexts = tspanTaskRect.parentElement!.querySelectorAll('text.task tspan');
      expect(tspanTexts.length).toBeGreaterThanOrEqual(2);
      expect(Number(tspanTaskRect.getAttribute('height'))).toBeGreaterThan(50);
    } finally {
      restore();
    }
  });

  it('handles prototype-key actors, 18-actor card compression, empty diagrams, and throwing/NaN DOM APIs safely', async () => {
    // 1. Prototype keys + 18 actors on one task stay inside card bounds
    const restore = installJourneyMeasureMock();
    try {
      setConfig({});
      const manyActors = Array.from({ length: 15 }, (_, i) => `A${i}`).join(', ');
      const svgProto = await renderJourney(
        'journey-proto-many',
        `journey
    section Prototype
      Verify keys: 5: constructor, toString, __proto__, ${manyActors}`
      );
      const rect = svgProto.querySelector('rect.task')!;
      const rectLeft = Number(rect.getAttribute('x'));
      const rectRight = rectLeft + Number(rect.getAttribute('width'));
      const circles = [...rect.parentElement!.querySelectorAll('circle')].filter((c) =>
        (c.getAttribute('class') ?? '').startsWith('actor-')
      );
      expect(circles).toHaveLength(18);
      for (const c of circles) {
        expect(Number(c.getAttribute('cx'))).toBeLessThanOrEqual(rectRight - 10);
      }

      // 2. Empty journey renders cleanly without NaN
      const svgEmpty = await renderJourney('journey-empty', `journey`);
      expect(svgEmpty.outerHTML).not.toContain('NaN');
    } finally {
      restore();
    }

    // 3. Throwing DOM APIs clean up g.journey-actor-measure and stay NaN-free
    const restoreThrow = installJourneyMeasureMock({ throwError: true });
    try {
      setConfig({});
      const svgThrow = await renderJourney(
        'journey-throw',
        `journey
    title 异常抛错测试
    section 测试
      任务一: 5: 角色甲`
      );
      expect(svgThrow.querySelectorAll('g.journey-actor-measure')).toHaveLength(0);
      expect(svgThrow.outerHTML).not.toContain('NaN');
    } finally {
      restoreThrow();
    }

    // 4. NaN DOM metrics stay NaN-free across all geometry attributes
    const restoreNaN = installJourneyMeasureMock({ forceNaN: true });
    try {
      setConfig({});
      const svgNaN = await renderJourney(
        'journey-nan',
        `journey
    title 非有限值降级测试
    section 测试
      任务二: 4: 角色乙`
      );
      expect(svgNaN.getAttribute('viewBox') ?? '').not.toContain('NaN');
      expect(svgNaN.outerHTML).not.toContain('NaN');
    } finally {
      restoreNaN();
    }
  });
});
