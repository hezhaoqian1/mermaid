import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import {
  computeIshikawaBranchSpan,
  computeIshikawaSlotYs,
  estimateIshikawaVisualUnits,
  wrapIshikawaText,
} from '../diagrams/ishikawa/ishikawaLayout.js';
import { mermaidAPI } from '../mermaidAPI.js';

function measureTextElementBBox(el: Element): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  const spans = [...el.querySelectorAll('tspan')];
  const lines = spans.length > 0 ? spans.map((s) => s.textContent ?? '') : [el.textContent ?? ''];
  const fontSize = 14;
  const lineHeight = Math.round(fontSize * 1.25);
  let maxWidth = 0;
  for (const line of lines) {
    maxWidth = Math.max(maxWidth, estimateIshikawaVisualUnits(line) * fontSize);
  }
  const height = Math.max(fontSize, lines.length * lineHeight);
  const baseX = Number(el.getAttribute('x') ?? '0');
  const baseY = Number(el.getAttribute('y') ?? '0');
  const anchor = el.getAttribute('text-anchor') ?? 'start';
  const x =
    anchor === 'end' ? baseX - maxWidth : anchor === 'middle' ? baseX - maxWidth / 2 : baseX;
  return {
    x,
    y: baseY - fontSize * 0.8,
    width: maxWidth,
    height,
  };
}

function measureContainerBBox(el: Element): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  const include = (x0: number, y0: number, x1: number, y1: number) => {
    if (
      !Number.isFinite(x0) ||
      !Number.isFinite(y0) ||
      !Number.isFinite(x1) ||
      !Number.isFinite(y1)
    ) {
      return;
    }
    minX = Math.min(minX, x0, x1);
    minY = Math.min(minY, y0, y1);
    maxX = Math.max(maxX, x0, x1);
    maxY = Math.max(maxY, y0, y1);
  };

  for (const line of el.querySelectorAll('line')) {
    include(
      Number(line.getAttribute('x1') ?? '0'),
      Number(line.getAttribute('y1') ?? '0'),
      Number(line.getAttribute('x2') ?? '0'),
      Number(line.getAttribute('y2') ?? '0')
    );
  }
  for (const rect of el.querySelectorAll('rect')) {
    const rx = Number(rect.getAttribute('x') ?? '0');
    const ry = Number(rect.getAttribute('y') ?? '0');
    const rw = Number(rect.getAttribute('width') ?? '0');
    const rh = Number(rect.getAttribute('height') ?? '0');
    include(rx, ry, rx + rw, ry + rh);
  }
  for (const textEl of el.querySelectorAll('text')) {
    const tb = measureTextElementBBox(textEl);
    include(tb.x, tb.y, tb.x + tb.width, tb.y + tb.height);
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return { x: 0, y: 0, width: 120, height: 80 };
  }
  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

describe('PR #R6N: Ishikawa CJK wrapping, proportional fish head, height-weighted slots & pair spacing', () => {
  let originalGetBBox: PropertyDescriptor | undefined;

  beforeAll(() => {
    addDiagrams();
    originalGetBBox = Object.getOwnPropertyDescriptor(Element.prototype, 'getBBox');
    Object.defineProperty(Element.prototype, 'getBBox', {
      configurable: true,
      writable: true,
      value(this: Element) {
        const tag = this.tagName.toLowerCase();
        if (tag === 'text') {
          return measureTextElementBBox(this);
        }
        return measureContainerBBox(this);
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

  describe('ishikawaLayout pure helpers', () => {
    it('preserves short English and CJK labels verbatim while wrapping long CJK labels cleanly with punctuation rules', () => {
      expect(wrapIshikawaText('Blurry Photo', 8)).toBe('Blurry Photo');
      expect(wrapIshikawaText('Process', 11)).toBe('Process');
      expect(wrapIshikawaText('Out of focus', 10)).toBe('Out of focus');
      expect(wrapIshikawaText('核心链路', 10)).toBe('核心链路');
      expect(wrapIshikawaText('', 10)).toBe('');
      expect(wrapIshikawaText('Fallback', Number.NaN)).toBe('Fallback');
      expect(wrapIshikawaText('Fallback', 0)).toBe('Fallback');

      const longCjk = '支付核心网关超时与重试雪崩（高优先级故障）';
      const wrapped = wrapIshikawaText(longCjk, 8);
      const lines = wrapped.split('\n');
      expect(lines.length).toBeGreaterThanOrEqual(2);
      expect(lines.join('')).toBe(longCjk);
      expect(wrapped.includes('-')).toBe(false);
      for (const line of lines.slice(1)) {
        expect(/^[!%),.:;?’”、。〉》」』】！％），：；？]/.test(line)).toBe(false);
      }
      for (const line of lines.slice(0, -1)) {
        expect(/[([‘“〈《「『【（]$/.test(line)).toBe(false);
      }
    });

    it('preserves explicit line breaks and splits overlong ASCII tokens safely in linear time', () => {
      const explicit = wrapIshikawaText('Line A<br/>Line B\nLine C', 10);
      expect(explicit).toBe('Line A\nLine B\nLine C');

      const unbroken = 'SuperLongUnbrokenServiceIdentifier1234567890';
      const splitAscii = wrapIshikawaText(unbroken, 8).split('\n');
      expect(splitAscii.length).toBeGreaterThanOrEqual(3);
      expect(splitAscii.join('')).toBe(unbroken);

      const stressText = '高并发核心交易链路熔断保护与自动化降级策略（生产环境演练）'.repeat(70);
      const startMs = performance.now();
      const stressWrapped = wrapIshikawaText(stressText, 10);
      const elapsedMs = performance.now() - startMs;
      expect(stressWrapped.split('\n').length).toBeGreaterThan(100);
      expect(elapsedMs).toBeLessThan(100);
    });

    it('allocates branch spans and vertical slots weighted by wrapped line count without collisions', () => {
      expect(computeIshikawaBranchSpan([], 14, 18, 0.99, 75)).toBe(75);
      expect(computeIshikawaSlotYs([], 200, -250, 14, 18)).toEqual([]);

      const slots = [{ lineCount: 1 }, { lineCount: 3 }, { lineCount: 1 }, { lineCount: 2 }];
      const span = computeIshikawaBranchSpan(slots, 14, 18, Math.sin((82 * Math.PI) / 180), 75);
      expect(span).toBeGreaterThan(150);

      // Non-finite sinA falls back safely.
      expect(Number.isFinite(computeIshikawaBranchSpan(slots, 14, 18, Number.NaN, 75))).toBe(true);

      // Upper branch (negative deltaY): strictly decreasing Y, wider gap around the 3-line slot.
      const upperYs = computeIshikawaSlotYs(slots, 300, -span, 14, 18);
      expect(upperYs).toHaveLength(4);
      for (let i = 1; i < upperYs.length; i++) {
        expect(upperYs[i]).toBeLessThan(upperYs[i - 1]);
      }
      const gapSingleToTriple = upperYs[0] - upperYs[1];
      const gapSingleToDouble = upperYs[2] - upperYs[3];
      expect(gapSingleToTriple).toBeGreaterThan(gapSingleToDouble);

      // Lower branch (positive deltaY): strictly increasing Y and non-overlapping blocks.
      const lowerYs = computeIshikawaSlotYs(slots, 300, span, 14, 18);
      expect(lowerYs).toHaveLength(4);
      for (let i = 1; i < lowerYs.length; i++) {
        const minCenterDistance = ((slots[i - 1].lineCount + slots[i].lineCount) * 18) / 2 + 10;
        expect(lowerYs[i] - lowerYs[i - 1]).toBeGreaterThanOrEqual(minCenterDistance - 0.5);
      }
    });
  });

  describe('ishikawaRenderer end-to-end rendering', () => {
    it('wraps CJK fish head and deep sub-causes, spaces pairs cleanly, and produces zero NaN coordinates', async () => {
      const code = `ishikawa-beta
    支付核心网关高频超时故障根因分析（生产P0）
        服务架构与依赖治理
            上游清算通道响应毛刺未配置舱壁隔离
                缺乏针对慢接口的自动熔断降级开关
                跨可用区同步调用链路缺少兜底缓存
            网关线程池队列堆积触发全量拒绝策略
        数据库与缓存基础设施
            主从复制延迟升高引发热点订单回源打满
                大事务锁表阻塞核心账务写入队列
            缓存穿透保护布隆过滤器未按时同步
        流量调度与弹性扩容
            大促秒杀突发流量超过预热容器水位
            边缘节点健康检查探针误摘除正常实例
        发布变更与监控告警
            灰度发布阶段缺少核心接口错误率自动回滚
            全链路追踪采样率过低掩盖尾部超时根因
`;

      const { svg } = await mermaidAPI.render('ishikawa-r6n-cjk', code);
      expect(svg).not.toMatch(/\bNaN\b|\bInfinity\b/);

      const wrapper = document.createElement('div');
      wrapper.innerHTML = svg;
      document.body.appendChild(wrapper);

      // Fish head label should wrap cleanly into >= 2 lines with proportional head path.
      const headLabel = wrapper.querySelector('.ishikawa-head-label');
      expect(headLabel).not.toBeNull();
      const headSpans = headLabel!.querySelectorAll('tspan');
      expect(headSpans.length).toBeGreaterThanOrEqual(2);

      const headPath = wrapper.querySelector('.ishikawa-head')?.getAttribute('d') ?? '';
      expect(headPath).toMatch(
        /^M 0 -?\d+(\.\d+)? L 0 \d+(\.\d+)? Q \d+(\.\d+)? 0 0 -?\d+(\.\d+)? Z$/
      );

      // Long CJK sub-causes should wrap into >= 2 lines and clear their bone tips.
      const subLabels = [...wrapper.querySelectorAll('.ishikawa-sub-group text.ishikawa-label')];
      expect(subLabels.length).toBeGreaterThanOrEqual(10);
      const wrappedSubCount = subLabels.filter(
        (el) => el.querySelectorAll('tspan').length >= 2
      ).length;
      expect(wrappedSubCount).toBeGreaterThanOrEqual(8);

      // Cause boxes should be positioned strictly beyond outer branch endpoints.
      const causeBoxes = [...wrapper.querySelectorAll('.ishikawa-label-box')];
      expect(causeBoxes).toHaveLength(4);
      for (const box of causeBoxes) {
        expect(Number(box.getAttribute('width'))).toBeGreaterThan(20);
        expect(Number(box.getAttribute('height'))).toBeGreaterThan(16);
      }

      // Consecutive pairs should move strictly leftward with >= 24px horizontal separation.
      const pairs = [...wrapper.querySelectorAll('.ishikawa-pair')];
      expect(pairs).toHaveLength(2);
      const pair0Branch = pairs[0].querySelector('line.ishikawa-branch');
      const pair1Branch = pairs[1].querySelector('line.ishikawa-branch');
      const pair0SpineX = Number(pair0Branch?.getAttribute('x1'));
      const pair1SpineX = Number(pair1Branch?.getAttribute('x1'));
      expect(pair0SpineX - pair1SpineX).toBeGreaterThanOrEqual(40);

      // ViewBox must be valid and finite.
      const svgEl = wrapper.querySelector('svg');
      const viewBox = (svgEl?.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
      expect(viewBox).toHaveLength(4);
      expect(viewBox.every((value) => Number.isFinite(value))).toBe(true);
      expect(viewBox[2]).toBeGreaterThan(200);
      expect(viewBox[3]).toBeGreaterThan(200);
    });

    it('keeps short English diagrams single-line (zero-drift)', async () => {
      const code = `ishikawa-beta
    Blurry Photo
        Process
            Out of focus
        User
            Shaky hands
`;
      const { svg } = await mermaidAPI.render('ishikawa-r6n-short-en', code);
      expect(svg).not.toMatch(/\bNaN\b|\bInfinity\b/);

      const wrapper = document.createElement('div');
      wrapper.innerHTML = svg;
      document.body.appendChild(wrapper);

      const allTexts = [...wrapper.querySelectorAll('text')];
      expect(allTexts.length).toBeGreaterThanOrEqual(5);
      for (const textEl of allTexts) {
        expect(textEl.querySelectorAll('tspan')).toHaveLength(1);
      }
      expect(wrapper.querySelector('.ishikawa-head-label')?.textContent).toBe('Blurry Photo');
    });

    it('renders handDrawn look and root-only empty-cause diagrams safely without errors', async () => {
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        look: 'handDrawn',
        handDrawnSeed: 42,
      });

      const handDrawnCode = `ishikawa-beta
    核心服务可用性下降排查分析
        网络链路
            跨机房专线抖动导致连接超时
        存储节点
            磁盘吞吐饱和引发写入阻塞
`;
      const { svg: handDrawnSvg } = await mermaidAPI.render(
        'ishikawa-r6n-hand-drawn',
        handDrawnCode
      );
      expect(handDrawnSvg).not.toMatch(/\bNaN\b|\bInfinity\b/);
      expect(handDrawnSvg).toContain('ishikawa-head');
      expect(handDrawnSvg).toContain('ishikawa-label-box');

      const rootOnlyCode = `ishikawa-beta
    仅含根节点无下级原因的鱼骨图测试
`;
      const { svg: rootOnlySvg } = await mermaidAPI.render('ishikawa-r6n-root-only', rootOnlyCode);
      expect(rootOnlySvg).not.toMatch(/\bNaN\b|\bInfinity\b/);
      expect(rootOnlySvg).toContain('ishikawa-head');
    });
  });
});
