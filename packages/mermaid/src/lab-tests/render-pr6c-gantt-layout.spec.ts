import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reset, setConfig } from '../config.js';
import { diagram as ganttDiagram } from '../diagrams/gantt/ganttDiagram.js';
import type { Diagram } from '../Diagram.js';

function estimateLineWidth(text: string, fontSize = 11): number {
  const scale = fontSize / 11;
  let width = 0;
  for (const ch of text) {
    if (/[\u3000-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch)) {
      width += 11 * scale;
    } else if (/[ ,.1:;Ifijlrt]/.test(ch)) {
      width += 3.5 * scale;
    } else {
      width += 5.5 * scale;
    }
  }
  return width;
}

function installSvgBBoxMock(options?: {
  forceNaN?: boolean;
  throwError?: boolean;
  onTaskTextBBox?: (id: string) => void;
}) {
  const proto = SVGElement.prototype as unknown as Record<string, unknown>;
  const prevBBox = Object.getOwnPropertyDescriptor(proto, 'getBBox');

  Object.defineProperty(proto, 'getBBox', {
    configurable: true,
    writable: true,
    value: function (this: SVGElement) {
      if (options?.throwError) {
        throw new Error('NS_ERROR_FAILURE');
      }
      if (options?.forceNaN) {
        return { x: Number.NaN, y: Number.NaN, width: Number.NaN, height: Number.NaN };
      }
      const tag = this.tagName.toLowerCase();
      if (tag === 'text') {
        const id = this.getAttribute('id') ?? '';
        if (id.endsWith('-text')) {
          options?.onTaskTextBBox?.(id);
        }
        const cls = this.getAttribute('class') ?? '';
        const clsList = cls.split(/\s+/);
        const fontSize = clsList.includes('vertText')
          ? 15
          : clsList.includes('titleText')
            ? 18
            : Number(this.getAttribute('font-size') ?? 11) || 11;
        const tspans = [...this.querySelectorAll('tspan')];
        const width =
          tspans.length > 0
            ? Math.max(...tspans.map((t) => estimateLineWidth(t.textContent ?? '', fontSize)))
            : estimateLineWidth(this.textContent ?? '', fontSize);
        return { x: 0, y: 0, width, height: Math.max(12, tspans.length * fontSize) };
      }
      return { x: 0, y: 0, width: 0, height: 0 };
    },
  });

  return () => {
    if (prevBBox) {
      Object.defineProperty(proto, 'getBBox', prevBBox);
    } else {
      delete proto.getBBox;
    }
  };
}

async function renderGantt(id: string, source: string) {
  const wrapper = document.createElement('div');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('id', id);
  wrapper.appendChild(svg);
  document.body.appendChild(wrapper);

  const parser = ganttDiagram.parser as unknown as {
    yy: unknown;
    parse: (src: string) => unknown;
  };
  parser.yy = ganttDiagram.db;
  ganttDiagram.db.clear?.();
  await parser.parse(source);
  await ganttDiagram.renderer.draw(source, id, '1.0', {
    db: ganttDiagram.db,
  } as unknown as Diagram);
  return svg;
}

function getGridTranslateX(svg: SVGSVGElement): number {
  const grid = svg.querySelector('g.grid');
  const transform = grid?.getAttribute('transform') ?? '';
  const match = /translate\(\s*([+-]?\d+(?:\.\d+)?)/.exec(transform);
  return match ? Number(match[1]) : Number.NaN;
}

describe('PR #R6C Gantt CJK section leftPadding, unified label placement & clipping prevention', () => {
  beforeEach(() => {
    reset();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('expands leftPadding for long CJK sections (standard, compact, day-0 milestone, multi-line <br/>)', async () => {
    const restore = installSvgBBoxMock();
    try {
      // Standard mode with long CJK sections + day-0 milestone
      setConfig({ gantt: { useWidth: 880 } });
      const svgStd = await renderGantt(
        'gantt-cjk-std',
        `gantt
    title 跨境电商核心履约平台三期研发里程碑排期
    dateFormat YYYY-MM-DD
    section 需求评审与架构设计阶段
    项目启动与需求冻结评审 :milestone, m0, 2026-01-01, 0d
    跨境清关规则梳理与合规审查 :done, t1, 2026-01-01, 1d
    多渠道支付路由高可用架构方案评审 :active, t2, after t1, 3d
    section 全链路线上验收与发布
    全链路线上正式验收里程碑节点 :milestone, m1, after t2, 0d`
      );

      // "需求评审与架构设计阶段" = 11 CJK chars * 11px = 121px -> right edge 131px + 12px clearance + 14px milestone overhang = 157px
      const stdGridX = getGridTranslateX(svgStd);
      expect(stdGridX).toBeGreaterThanOrEqual(155);
      // Day-0 task bar t1 starts cleanly at gridX (never overlapped by section title)
      const t1Rect = svgStd.querySelector('rect#gantt-cjk-std-t1')!;
      expect(Number(t1Rect.getAttribute('x'))).toBe(stdGridX);
      // Temporary measurement <g> must be cleaned up
      expect(svgStd.querySelectorAll('g.section-title-measure')).toHaveLength(0);

      // Compact mode with long CJK sections (no day-0 milestone)
      setConfig({ gantt: { useWidth: 820, displayMode: 'compact' } });
      const svgCmp = await renderGantt(
        'gantt-cjk-cmp',
        `gantt
    title 多活机房切换排期
    dateFormat YYYY-MM-DD
    section 基础设施与网络打通
    多活专线联调验证 :done, c1, 2026-02-01, 1d
    统一配置中心灰度切换 :active, c2, 2026-02-05, 1d
    section 账务核销与风控验收
    自动化财务对账核销演练 :c3, 2026-02-02, 2d`
      );

      // "基础设施与网络打通" = 9 CJK chars * 11px = 99px -> right edge 109px + 12px clearance = 121px
      const cmpGridX = getGridTranslateX(svgCmp);
      expect(cmpGridX).toBeGreaterThanOrEqual(121);
      const c1Rect = svgCmp.querySelector('rect#gantt-cjk-cmp-c1')!;
      expect(Number(c1Rect.getAttribute('x'))).toBe(cmpGridX);

      // Multi-line <br/> section measures widest individual line (not concatenated length)
      setConfig({ gantt: { useWidth: 880 } });
      const svgMulti = await renderGantt(
        'gantt-cjk-multiline',
        `gantt
    dateFormat YYYY-MM-DD
    section 需求评审<br/>架构设计
    任务一 :t1, 2026-01-01, 2d`
      );
      // Each line is 4 CJK chars = 44px -> right edge 54px <= 71px -> stays at exact 75px!
      expect(getGridTranslateX(svgMulti)).toBe(75);
    } finally {
      restore();
    }
  });

  it('preserves exact legacy 75px leftPadding and 0px viewBox drift for short ASCII English sections', async () => {
    const restore = installSvgBBoxMock();
    try {
      setConfig({ gantt: { useWidth: 800 } });
      const svg = await renderGantt(
        'gantt-en-legacy',
        `gantt
    title A Gantt Diagram
    dateFormat YYYY-MM-DD
    section A section
    Completed task :done, des1, 2014-01-06, 2014-01-08
    Active task :active, des2, 2014-01-09, 3d
    section Critical tasks
    Future task :des3, after des2, 5d`
      );

      expect(getGridTranslateX(svg)).toBe(75);
      expect(svg.getAttribute('viewBox')).toBe('0 0 800 172');
      const des1Rect = svg.querySelector('rect#gantt-en-legacy-des1')!;
      expect(Number(des1Rect.getAttribute('x'))).toBe(75);
    } finally {
      restore();
    }
  });

  it('unifies milestone & renderEndTime placement with 1 getBBox() read per task and consistent x/class', async () => {
    const bboxCounts = new Map<string, number>();
    const restore = installSvgBBoxMock({
      onTaskTextBBox: (id) => {
        bboxCounts.set(id, (bboxCounts.get(id) ?? 0) + 1);
      },
    });
    try {
      setConfig({ gantt: { useWidth: 880 } });
      const svg = await renderGantt(
        'gantt-unified',
        `gantt
    dateFormat YYYY-MM-DD
    excludes weekends
    section 里程碑与排除日校验
    起点里程碑节点 :milestone, m0, 2026-01-02, 0d
    跨周末排除日任务条校验 :t1, 2026-01-02, 2d
    终点线上验收里程碑节点 :milestone, m1, 2026-01-08, 0d`
      );

      // Every task text element must be measured exactly once (eliminates legacy 2x getBBox reflow)
      for (const id of [
        'gantt-unified-m0-text',
        'gantt-unified-t1-text',
        'gantt-unified-m1-text',
      ]) {
        expect(bboxCounts.get(id)).toBe(1);
      }

      // m0 at left edge stays outsideRight with x right of its diamond
      const m0Rect = svg.querySelector('rect#gantt-unified-m0')!;
      const m0Text = svg.querySelector('text#gantt-unified-m0-text')!;
      const m0Class = m0Text.getAttribute('class') ?? '';
      expect(m0Class).toContain('taskTextOutsideRight');
      expect(Number(m0Text.getAttribute('x'))).toBeGreaterThan(
        Number(m0Rect.getAttribute('x')) + Number(m0Rect.getAttribute('width'))
      );

      // m1 at right edge flips cleanly to outsideLeft with x left of its diamond
      const m1Rect = svg.querySelector('rect#gantt-unified-m1')!;
      const m1Text = svg.querySelector('text#gantt-unified-m1-text')!;
      const m1Class = m1Text.getAttribute('class') ?? '';
      expect(m1Class).toContain('taskTextOutsideLeft');
      expect(Number(m1Text.getAttribute('x'))).toBeLessThan(Number(m1Rect.getAttribute('x')));
    } finally {
      restore();
    }
  });

  it('prevents day-0 long labels from smashing outsideLeft into section column and expands viewBox to avoid right clipping', async () => {
    const restore = installSvgBBoxMock();
    try {
      setConfig({ gantt: { useWidth: 440 } });
      const svg = await renderGantt(
        'gantt-overflow-guard',
        `gantt
    title 窄容器超长标签防裁切
    dateFormat YYYY-MM-DD
    section 需求评审阶段
    这是一个在极窄容器首日触发且远超画布右缘的超长中文任务名称校验用例 :t0, 2026-01-01, 1d
    结束任务 :t1, 2026-01-10, 1d`
      );

      const gridX = getGridTranslateX(svg);
      const t0Text = svg.querySelector('text#gantt-overflow-guard-t0-text')!;
      const t0Class = t0Text.getAttribute('class') ?? '';
      // Must NOT flip outsideLeft across the grid line into the section sidebar
      expect(t0Class).toContain('taskTextOutsideRight');
      expect(Number(t0Text.getAttribute('x'))).toBeGreaterThan(gridX);

      // viewBox width must expand beyond 440 so the outsideRight label is completely unclipped
      const viewBoxParts = (svg.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
      const finalW = viewBoxParts[2];
      expect(finalW).toBeGreaterThan(440);
      const labelWidth = estimateLineWidth(t0Text.textContent ?? '', 11);
      expect(Number(t0Text.getAttribute('x')) + labelWidth).toBeLessThanOrEqual(finalW);

      // Title re-centers on expanded finalW and section background rects cover expanded width
      const title = svg.querySelector('text.titleText')!;
      expect(Number(title.getAttribute('x'))).toBe(finalW / 2);
      const sectionRect = svg.querySelector('rect.section')!;
      expect(Number(sectionRect.getAttribute('width'))).toBeGreaterThanOrEqual(finalW - 4);
    } finally {
      restore();
    }
  });

  it('handles prototype-key section names (constructor, toString, __proto__) in both standard and compact modes', async () => {
    const restore = installSvgBBoxMock();
    try {
      const protoGantt = `gantt
    dateFormat YYYY-MM-DD
    section constructor
    Init task :a1, 2026-01-01, 2d
    section toString
    Format task :a2, 2026-01-02, 2d
    section __proto__
    Proto task :a3, 2026-01-03, 2d`;

      setConfig({ gantt: { useWidth: 800, displayMode: '' } });
      const svgStd = await renderGantt('gantt-proto-std', protoGantt);
      expect(svgStd.querySelectorAll('text.sectionTitle')).toHaveLength(3);

      setConfig({ gantt: { useWidth: 800, displayMode: 'compact' } });
      const svgCmp = await renderGantt('gantt-proto-cmp', protoGantt);
      expect(svgCmp.querySelectorAll('text.sectionTitle')).toHaveLength(3);
    } finally {
      restore();
    }
  });

  it('cleans up measurement <g> on getBBox throw and stays NaN-free under NaN/negative config or getBBox', async () => {
    // 1. Throwing getBBox() must not leak temporary measurement <g> or crash render
    const restoreThrow = installSvgBBoxMock({ throwError: true });
    try {
      setConfig({ gantt: { useWidth: 800 } });
      const svgThrow = await renderGantt(
        'gantt-throw-bbox',
        `gantt
    dateFormat YYYY-MM-DD
    section 异常抛错测试节
    任务甲 :t1, 2026-01-01, 2d`
      );
      expect(svgThrow.querySelectorAll('g.section-title-measure')).toHaveLength(0);
      expect(svgThrow.outerHTML).not.toContain('NaN');
    } finally {
      restoreThrow();
    }

    // 2. Non-finite getBBox and invalid leftPadding/rightPadding stay NaN-free
    const restoreNaN = installSvgBBoxMock({ forceNaN: true });
    try {
      setConfig({
        gantt: {
          useWidth: 800,
          leftPadding: Number.NaN,
          rightPadding: -20,
        },
      });
      const svgNaN = await renderGantt(
        'gantt-nan-config',
        `gantt
    dateFormat YYYY-MM-DD
    section 数值健壮性校验节
    任务乙 :t2, 2026-01-01, 2d`
      );
      expect(getGridTranslateX(svgNaN)).toBe(75);
      expect(svgNaN.outerHTML).not.toContain('NaN');
    } finally {
      restoreNaN();
    }
  });

  it('keeps short milestone labels outside the diamond, measures vert at 15px, and handles w=0 / NaN useWidth / empty tasks', async () => {
    let sawVertClassAtMeasure = false;
    const restore = installSvgBBoxMock({
      onTaskTextBBox: (id) => {
        if (id.endsWith('-v1-text')) {
          const el = document.getElementById(id);
          if ((el?.getAttribute('class') ?? '').split(/\s+/).includes('vertText')) {
            sawVertClassAtMeasure = true;
          }
        }
      },
    });
    try {
      // 1. Short milestone label ("M1" <= 20px barHeight) stays outside the diamond + right-edge vert measured at 15px
      setConfig({ gantt: { useWidth: 500 } });
      const svg = await renderGantt(
        'gantt-short-ms-vert',
        `gantt
    dateFormat YYYY-MM-DD
    section Section
    M1 :milestone, m1, 2026-01-01, 0d
    Main task :t1, 2026-01-01, 5d
    全链路线上灰发核心观测竖标里程碑 :vert, v1, 2026-01-06, 0d`
      );

      const m1Text = svg.querySelector('text#gantt-short-ms-vert-m1-text')!;
      const m1Class = m1Text.getAttribute('class') ?? '';
      expect(m1Class).toContain('taskTextOutsideRight');
      expect(m1Class).not.toMatch(/\btaskText\b/);

      expect(sawVertClassAtMeasure).toBe(true);
      const v1Text = svg.querySelector('text#gantt-short-ms-vert-v1-text')!;
      const v1WidthAt15 = estimateLineWidth(v1Text.textContent ?? '', 15);
      const viewBoxParts = (svg.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
      const finalW = viewBoxParts[2];
      expect(finalW).toBeGreaterThan(500);
      expect(Number(v1Text.getAttribute('x')) + v1WidthAt15 / 2).toBeLessThanOrEqual(finalW);

      // 2. w === 0 (jsdom default offsetWidth without useWidth) renders cleanly without NaN
      // and guards fitsOutsideLeft on non-positive plot widths so overflowing labels stay >= 0
      setConfig({ gantt: { useWidth: undefined } });
      const svgZeroW = await renderGantt(
        'gantt-zero-w',
        `gantt
    dateFormat YYYY-MM-DD
    section 零宽容器校验
    零宽容器超长中文任务名称校验 :t0, 2026-01-01, 2d`
      );
      expect(svgZeroW.outerHTML).not.toContain('NaN');
      const zeroWText = svgZeroW.querySelector('text#gantt-zero-w-t0-text')!;
      expect(Number(zeroWText.getAttribute('x'))).toBeGreaterThanOrEqual(0);

      // 3. NaN useWidth falls back safely without NaN viewBox or transform
      setConfig({ gantt: { useWidth: Number.NaN } });
      const svgNaNWidth = await renderGantt(
        'gantt-nan-usewidth',
        `gantt
    dateFormat YYYY-MM-DD
    section 异常宽校验
    任务 :t0, 2026-01-01, 2d`
      );
      expect(svgNaNWidth.outerHTML).not.toContain('NaN');

      // 4. Empty-task Gantt renders cleanly without throwing or NaN
      setConfig({ gantt: { useWidth: 600 } });
      const svgEmpty = await renderGantt(
        'gantt-empty',
        `gantt
    dateFormat YYYY-MM-DD`
      );
      expect(svgEmpty.outerHTML).not.toContain('NaN');
    } finally {
      restore();
    }
  });

  afterEach(() => {
    reset();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('batches all task label getBBox reads before writing x attributes and handles large barHeight milestones, left-edge vert & long CJK titles (CROSS-P1-1 & CROSS-P2-1)', async () => {
    const ops: ('read-bbox' | 'write-x')[] = [];
    const setAttrDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'setAttribute');
    const setAttrSpy = vi.spyOn(Element.prototype, 'setAttribute').mockImplementation(function (
      this: Element,
      name: string,
      value: string
    ) {
      if (
        this.tagName.toLowerCase() === 'text' &&
        name === 'x' &&
        (this.getAttribute('id') ?? '').endsWith('-text')
      ) {
        ops.push('write-x');
      }
      if (typeof setAttrDesc?.value === 'function') {
        Reflect.apply(setAttrDesc.value as (k: string, v: string) => void, this, [name, value]);
      }
    });

    const restore = installSvgBBoxMock({
      onTaskTextBBox: () => {
        ops.push('read-bbox');
      },
    });
    try {
      // 1. Single-reflow batching: ALL task getBBox() reads complete before the first task x write
      setConfig({ gantt: { useWidth: 800 } });
      await renderGantt(
        'gantt-batch-reflow',
        `gantt
    dateFormat YYYY-MM-DD
    section Section A
    Task 1 :t1, 2026-01-01, 2d
    Task 2 :t2, 2026-01-03, 2d
    Task 3 :t3, 2026-01-05, 2d
    Task 4 :t4, 2026-01-07, 2d
    V1 :vert, v1, 2026-01-04, 0d`
      );
      const lastReadIdx = ops.lastIndexOf('read-bbox');
      const firstWriteXIdx = ops.indexOf('write-x');
      expect(lastReadIdx).toBeGreaterThanOrEqual(4);
      expect(firstWriteXIdx).toBeGreaterThan(lastReadIdx);

      // 2. Large barHeight (40px) rotated milestone diamond extends 0.5*sqrt(2)*40 ~= 28.3px from center;
      // both outsideRight (early) and outsideLeft (late) labels must clear the rotated diamond tips cleanly!
      setConfig({ gantt: { useWidth: 700, barHeight: 40 } });
      const svgMs40 = await renderGantt(
        'gantt-ms40',
        `gantt
    dateFormat YYYY-MM-DD
    section S
    Launch :milestone, m40, 2026-01-03, 0d
    Main :t1, 2026-01-01, 10d
    Finish :milestone, m40end, 2026-01-11, 0d`
      );
      const m40Rect = svgMs40.querySelector('rect#gantt-ms40-m40')!;
      const m40Text = svgMs40.querySelector('text#gantt-ms40-m40-text')!;
      const rectCenterX =
        Number(m40Rect.getAttribute('x')) + Number(m40Rect.getAttribute('width')) / 2;
      const diamondHalfW = Math.SQRT1_2 * 40;
      expect(Number(m40Text.getAttribute('x'))).toBeGreaterThanOrEqual(
        rectCenterX + diamondHalfW + 3
      );

      const m40EndRect = svgMs40.querySelector('rect#gantt-ms40-m40end')!;
      const m40EndText = svgMs40.querySelector('text#gantt-ms40-m40end-text')!;
      const endCenterX =
        Number(m40EndRect.getAttribute('x')) + Number(m40EndRect.getAttribute('width')) / 2;
      expect(m40EndText.getAttribute('class') ?? '').toContain('taskTextOutsideLeft');
      expect(Number(m40EndText.getAttribute('x'))).toBeLessThanOrEqual(
        endCenterX - diamondHalfW - 3
      );

      // 3. Left-edge vert marker at minTaskStartTime with long CJK label must not clip past x = 0,
      // and long CJK Gantt title on a narrow container must expand viewBox so both sides stay inside!
      setConfig({ gantt: { useWidth: 360 } });
      const svgEdge = await renderGantt(
        'gantt-left-vert-title',
        `gantt
    title 跨境电商核心系统全链路大促高可用架构演进与灰度发布排期总览
    dateFormat YYYY-MM-DD
    section S
    大促核心零点开闸观测点 :vert, vleft, 2026-01-01, 0d
    Task :t1, 2026-01-01, 5d`
      );
      const vLeft = svgEdge.querySelector('text#gantt-left-vert-title-vleft-text')!;
      const vLeftW = estimateLineWidth(vLeft.textContent ?? '', 15);
      expect(Number(vLeft.getAttribute('x')) - vLeftW / 2).toBeGreaterThanOrEqual(4);

      const titleEl = svgEdge.querySelector('text.titleText')!;
      const titleW = estimateLineWidth(titleEl.textContent ?? '', 18);
      const vbParts = (svgEdge.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
      const titleCenterX = Number(titleEl.getAttribute('x'));
      expect(titleCenterX - titleW / 2).toBeGreaterThanOrEqual(vbParts[0] + 4);
      expect(titleCenterX + titleW / 2).toBeLessThanOrEqual(vbParts[0] + vbParts[2] - 4);
    } finally {
      setAttrSpy.mockRestore();
      restore();
    }
  });

  it('scales linearly on a 400-task, 40-section Gantt chart without O(N^2) slowdown (CROSS-P1-1)', async () => {
    const restore = installSvgBBoxMock();
    try {
      const lines = ['gantt', '  dateFormat YYYY-MM-DD'];
      for (let s = 0; s < 40; s++) {
        lines.push(`  section 业务域阶段${s}`);
        for (let k = 0; k < 10; k++) {
          const day = String(1 + ((s * 3 + k) % 27)).padStart(2, '0');
          lines.push(`  任务${s}_${k} :t_${s}_${k}, 2026-01-${day}, 2d`);
        }
      }
      setConfig({ gantt: { useWidth: 1200 } });
      const t0 = performance.now();
      const svg = await renderGantt('gantt-scale-400', lines.join('\n'));
      const elapsed = performance.now() - t0;

      expect(svg.querySelectorAll('text.sectionTitle')).toHaveLength(40);
      expect(svg.querySelectorAll('rect.section')).toHaveLength(400);
      expect(elapsed).toBeLessThan(1500);
    } finally {
      restore();
    }
  });
});
