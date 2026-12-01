/**
 * End-to-end pipeline assertions for sequence diagram layout & memory fixes:
 * 1. Non-adjacent long/CJK messages widen spanned actor intervals & stay inside SVG viewBox.
 * 2. `calculateLoopBounds` subtracts `labelBoxWidth` once (no multi-message width collapse)
 *    and loop headers never collide with the top-left `loop`/`alt`/`opt` pentagon.
 * 3. `mirrorActors: false` sets lifeline `y2` to diagram bottom (not hardcoded 2000), while
 *    preserving destroyed actor lifeline stop positions.
 * 4. Multi-line `<br/>` participant boxes expand beyond `conf.height` even when `wrap: false`,
 *    and `box` padding stays unclipped in the SVG `viewBox`.
 * 5. `sequenceRenderer.draw` releases `bounds.activations` / `bounds.sequenceItems` in `finally`
 *    so unclosed activations or central connections never retain detached SVG DOM handles.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import mermaid from '../../mermaid.js';
import utils from '../../utils.js';
import sequenceRenderer from './sequenceRenderer.js';

const TEXT_LINE_HEIGHT = 18;
const WIDE_CHAR_RE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303F\uFF01-\uFF60\p{Extended_Pictographic}]/u;

const measureText = (text: string): number => {
  let width = 0;
  for (const ch of [...text]) {
    if (ch === ' ') {
      width += 4;
    } else if (WIDE_CHAR_RE.test(ch)) {
      width += 14;
    } else {
      width += 8;
    }
  }
  return Math.max(1, width);
};

const num = (el: Element, attr: string): number => Number(el.getAttribute(attr) ?? 0);

const bboxOf = (el: Element): { x: number; y: number; width: number; height: number } => {
  const tag = el.tagName.toLowerCase();
  if (tag === 'rect') {
    return { x: num(el, 'x'), y: num(el, 'y'), width: num(el, 'width'), height: num(el, 'height') };
  }
  if (tag === 'line') {
    const [x1, x2, y1, y2] = [num(el, 'x1'), num(el, 'x2'), num(el, 'y1'), num(el, 'y2')];
    return {
      x: Math.min(x1, x2),
      y: Math.min(y1, y2),
      width: Math.abs(x2 - x1),
      height: Math.abs(y2 - y1),
    };
  }
  if (tag === 'circle') {
    const r = num(el, 'r');
    return { x: num(el, 'cx') - r, y: num(el, 'cy') - r, width: 2 * r, height: 2 * r };
  }
  if (tag === 'text' || tag === 'tspan') {
    const tspans = el.querySelectorAll('tspan');
    const lines = Math.max(1, tspans.length);
    return {
      x: num(el, 'x'),
      y: num(el, 'y'),
      width: measureText(el.textContent ?? ''),
      height: TEXT_LINE_HEIGHT * lines,
    };
  }
  const kids = [...el.children].map((c) => bboxOf(c)).filter((b) => b.width || b.height);
  if (!kids.length) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  const x = Math.min(...kids.map((b) => b.x));
  const y = Math.min(...kids.map((b) => b.y));
  return {
    x,
    y,
    width: Math.max(...kids.map((b) => b.x + b.width)) - x,
    height: Math.max(...kids.map((b) => b.y + b.height)) - y,
  };
};

const originalGetBBox = Object.getOwnPropertyDescriptor(SVGElement.prototype, 'getBBox');
const originalGetComputedTextLength = Object.getOwnPropertyDescriptor(
  SVGElement.prototype,
  'getComputedTextLength'
);

beforeAll(() => {
  Object.defineProperty(SVGElement.prototype, 'getBBox', {
    configurable: true,
    value(this: SVGElement) {
      return bboxOf(this);
    },
  });
  Object.defineProperty(SVGElement.prototype, 'getComputedTextLength', {
    configurable: true,
    value(this: SVGElement) {
      return measureText(this.textContent ?? '');
    },
  });
});

afterAll(() => {
  if (originalGetBBox) {
    Object.defineProperty(SVGElement.prototype, 'getBBox', originalGetBBox);
  } else {
    Reflect.deleteProperty(SVGElement.prototype, 'getBBox');
  }
  if (originalGetComputedTextLength) {
    Object.defineProperty(
      SVGElement.prototype,
      'getComputedTextLength',
      originalGetComputedTextLength
    );
  } else {
    Reflect.deleteProperty(SVGElement.prototype, 'getComputedTextLength');
  }
});

beforeEach(() => {
  utils.wrapLabel.cache.clear();
  utils.calculateTextDimensions.cache.clear();
});

const parseViewBox = (doc: Document): { x: number; y: number; width: number; height: number } => {
  const svg = doc.querySelector('svg')!;
  const [x, y, width, height] = (svg.getAttribute('viewBox') ?? '0 0 0 0')
    .trim()
    .split(/\s+/)
    .map(Number);
  return { x, y, width, height };
};

const renderSequence = async (
  id: string,
  source: string,
  sequenceConf: Record<string, unknown> = {},
  topConf: Record<string, unknown> = {}
): Promise<Document> => {
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    ...topConf,
    sequence: {
      mirrorActors: true,
      wrap: false,
      ...sequenceConf,
    },
  });
  const { svg } = await mermaid.render(id, source);
  return new DOMParser().parseFromString(svg, 'image/svg+xml');
};

describe('sequence diagram layout and memory fixes', () => {
  it('widens spanned intervals for long non-adjacent CJK/ASCII messages and keeps text inside viewBox', async () => {
    const longMsg =
      '调用PaymentAPI校验用户订单库存状态并同步写入分布式事务日志与审计流水记录完成确认';
    const doc = await renderSequence(
      'seq-non-adjacent',
      `sequenceDiagram
        participant A as 客户端
        participant B as 网关
        participant C as 订单服务
        participant D as 支付系统
        A->>D: ${longMsg}
      `
    );

    const lifelines = [...doc.querySelectorAll('line[data-et="life-line"]')];
    const byId = new Map(lifelines.map((l) => [l.getAttribute('data-id')!, num(l, 'x1')]));
    const spanAD = byId.get('D')! - byId.get('A')!;
    const msgWidth = measureText(longMsg);

    expect(spanAD).toBeGreaterThanOrEqual(msgWidth);

    const vb = parseViewBox(doc);
    const msgText = doc.querySelector('text.messageText')!;
    const msgX = num(msgText, 'x');
    expect(msgX - msgWidth / 2).toBeGreaterThanOrEqual(vb.x);
    expect(msgX + msgWidth / 2).toBeLessThanOrEqual(vb.x + vb.width);
  });

  it('expands horizontal bounds in boundMessage so wide message text never clips off viewBox', async () => {
    const longMsg = 'VeryLongUnwrappedMessageThatExceedsShortActorSpacingByALargeAmount';
    const doc = await renderSequence(
      'seq-bound-msg',
      `sequenceDiagram
        participant A
        participant B
        A->>B: ${longMsg}
      `,
      { diagramMarginX: 0, actorMargin: 0 }
    );

    const vb = parseViewBox(doc);
    const msgText = doc.querySelector('text.messageText')!;
    const msgX = num(msgText, 'x');
    const msgWidth = measureText(longMsg);
    expect(msgX - msgWidth / 2).toBeGreaterThanOrEqual(vb.x - 1);
    expect(msgX + msgWidth / 2).toBeLessThanOrEqual(vb.x + vb.width + 1);
  });

  it('does not collapse loop title width across multiple messages and clears the loop pentagon', async () => {
    const doc = await renderSequence(
      'seq-loop-multi',
      `sequenceDiagram
        participant Client
        participant Server
        loop 重试请求直到返回成功状态码为止
          Client->>Server: Request 1
          Server-->>Client: Retry 1
          Client->>Server: Request 2
          Server-->>Client: Retry 2
          Client->>Server: Request 3
          Server-->>Client: Retry 3
          Client->>Server: Request 4
          Server-->>Client: OK
        end
      `,
      { wrap: true }
    );

    const loopTexts = [...doc.querySelectorAll('text.loopText')];
    expect(loopTexts.length).toBeGreaterThanOrEqual(1);
    // If labelBoxWidth had been subtracted per message (8 times), title would shatter into ~15 vertical lines
    expect(loopTexts.length).toBeLessThanOrEqual(3);
    expect(loopTexts.map((el) => el.textContent).join('')).not.toContain('-');

    const labelPolygon = doc.querySelector('polygon.labelBox')!;
    const polyXs = (labelPolygon.getAttribute('points') ?? '')
      .trim()
      .split(/\s+/)
      .map((pt) => Number(pt.split(',')[0]));
    const pentagonRight = Math.max(...polyXs);
    const loopLines = [...doc.querySelectorAll('line.loopLine')];
    const loopRight = Math.max(...loopLines.flatMap((l) => [num(l, 'x1'), num(l, 'x2')]));

    for (const textEl of loopTexts) {
      const cx = num(textEl, 'x');
      const w = measureText(textEl.textContent ?? '');
      expect(cx - w / 2).toBeGreaterThanOrEqual(pentagonRight);
      expect(cx + w / 2).toBeLessThanOrEqual(loopRight);
    }
  });

  it('wraps CJK messages strictly inside lifeline bounds without crossing lifelines', async () => {
    const doc = await renderSequence(
      'seq-wrapped-cjk-lifelines',
      `sequenceDiagram
        participant A as 客户端
        participant B as 支付网关
        A->>B: 调用PaymentAPI验证用户订单库存并同步写入事务日志记录
      `,
      { wrap: true }
    );

    const lifelines = [...doc.querySelectorAll('line[data-et="life-line"]')];
    const byId = new Map(lifelines.map((l) => [l.getAttribute('data-id')!, num(l, 'x1')]));
    const leftX = byId.get('A')!;
    const rightX = byId.get('B')!;
    const msgTexts = [...doc.querySelectorAll('text.messageText')];
    expect(msgTexts.length).toBeGreaterThan(1);
    for (const textEl of msgTexts) {
      const cx = num(textEl, 'x');
      const w = measureText(textEl.textContent ?? '');
      expect(cx - w / 2).toBeGreaterThanOrEqual(leftX);
      expect(cx + w / 2).toBeLessThanOrEqual(rightX);
    }
  });

  it('computes active-order spacing correctly when hideUnusedParticipants hides intermediate actors', async () => {
    const longMsg = '调用PaymentAPI同步校验订单库存与分布式事务日志并确认返回状态';
    const doc = await renderSequence(
      'seq-hide-unused',
      `sequenceDiagram
        participant A as 客户端
        participant Unused1 as 未使用服务一
        participant Unused2 as 未使用服务二
        participant D as 支付系统
        A->>D: ${longMsg}
      `,
      { hideUnusedParticipants: true }
    );

    const lifelines = [...doc.querySelectorAll('line[data-et="life-line"]')];
    expect(lifelines).toHaveLength(2);
    const byId = new Map(lifelines.map((l) => [l.getAttribute('data-id')!, num(l, 'x1')]));
    const spanAD = byId.get('D')! - byId.get('A')!;
    const msgWidth = measureText(longMsg);
    expect(spanAD).toBeGreaterThanOrEqual(msgWidth);
  });

  it('sets non-destroyed lifeline y2 to diagram bottom when mirrorActors is false (short & tall > 2000px)', async () => {
    // Short diagram: should NOT stay at hardcoded y2="2000"
    const shortDoc = await renderSequence(
      'seq-mirror-short',
      `sequenceDiagram
        participant A
        participant B
        A->>B: Hello
      `,
      { mirrorActors: false }
    );
    const shortLines = [...shortDoc.querySelectorAll('line[data-et="life-line"]')];
    expect(shortLines).toHaveLength(2);
    for (const line of shortLines) {
      const y2 = num(line, 'y2');
      expect(y2).toBeGreaterThan(num(line, 'y1'));
      expect(y2).toBeLessThan(500);
    }

    // Tall diagram (> 2000px): should extend past 2000 instead of truncating
    const manyMessages = Array.from({ length: 65 }, (_, i) => `A->>B: Message ${i + 1}`).join('\n');
    const tallDoc = await renderSequence(
      'seq-mirror-tall',
      `sequenceDiagram
        participant A
        participant B
        ${manyMessages}
      `,
      { mirrorActors: false }
    );
    const tallLines = [...tallDoc.querySelectorAll('line[data-et="life-line"]')];
    for (const line of tallLines) {
      expect(num(line, 'y2')).toBeGreaterThan(2200);
    }

    // Destroyed actor stops early while surviving actor extends to bottom
    const destroyDoc = await renderSequence(
      'seq-mirror-destroy',
      `sequenceDiagram
        participant A
        participant B
        A->>B: Work
        destroy B
        A-xB: Stop
        A->>A: Cleanup 1
        A->>A: Cleanup 2
      `,
      { mirrorActors: false }
    );
    const byId = new Map(
      [...destroyDoc.querySelectorAll('line[data-et="life-line"]')].map((l) => [
        l.getAttribute('data-id')!,
        num(l, 'y2'),
      ])
    );
    expect(byId.get('B')!).toBeLessThan(byId.get('A')!);
    expect(byId.get('A')!).toBeLessThan(1000);
  });

  it('expands participant box height for multi-line <br/> labels when wrap is false and keeps padded boxes inside viewBox', async () => {
    const doc = await renderSequence(
      'seq-multiline-box',
      `sequenceDiagram
        box rgb(230, 240, 255) 核心服务组
          participant A as 订单服务<br/>Order Service<br/>Cluster A<br/>Zone 1<br/>v2.0
          participant B as 支付服务
        end
        A->>B: 扣款请求
      `,
      { wrap: false, diagramMarginX: 5, diagramMarginY: 2, boxMargin: 15 }
    );

    const topActorRects = [...doc.querySelectorAll('rect.actor-top')];
    expect(topActorRects.length).toBe(2);
    for (const rect of topActorRects) {
      // 5 lines * 18px > default 65px
      expect(num(rect, 'height')).toBeGreaterThan(65);
    }

    const vb = parseViewBox(doc);
    const boxRect = doc.querySelector('rect.rect')!;
    const boxX = num(boxRect, 'x');
    const boxW = num(boxRect, 'width');
    const boxY = num(boxRect, 'y');
    const boxH = num(boxRect, 'height');

    expect(boxX).toBeGreaterThanOrEqual(vb.x);
    expect(boxX + boxW).toBeLessThanOrEqual(vb.x + vb.width);
    expect(boxY).toBeGreaterThanOrEqual(vb.y);
    expect(boxY + boxH).toBeLessThanOrEqual(vb.y + vb.height);
  });

  it('clears bounds.activations and bounds.sequenceItems after draw so detached SVG handles are not retained', async () => {
    await renderSequence(
      'seq-cleanup-activations',
      `sequenceDiagram
        participant A
        participant B
        activate A
        A->>B: Unclosed activation
      `
    );

    expect(sequenceRenderer.bounds.activations).toHaveLength(0);
    expect(sequenceRenderer.bounds.sequenceItems).toHaveLength(0);
  });

  it('handles prototype-named participants (toString, constructor) in non-adjacent long CJK messages without NaN', async () => {
    const longMsg =
      '调用PaymentAPI验证原型属性命名参与者之间的非相邻长消息间距并确保所有坐标完全有限正常';
    const doc = await renderSequence(
      'seq-proto-participants',
      `sequenceDiagram
        participant toString as 客户端
        participant constructor as 网关
        participant valueOf as 订单服务
        participant D as 支付系统
        toString->>D: ${longMsg}
        constructor->>valueOf: 内部转发
      `
    );

    const svgStr = doc.documentElement.outerHTML;
    expect(svgStr).not.toContain('NaN');
    const vb = parseViewBox(doc);
    expect(Number.isFinite(vb.x) && Number.isFinite(vb.y)).toBe(true);
    expect(Number.isFinite(vb.width) && Number.isFinite(vb.height)).toBe(true);

    const lifelines = [...doc.querySelectorAll('line[data-et="life-line"]')];
    const byId = new Map(lifelines.map((l) => [l.getAttribute('data-id')!, num(l, 'x1')]));
    const span = byId.get('D')! - byId.get('toString')!;
    expect(Number.isFinite(span)).toBe(true);
    expect(span).toBeGreaterThanOrEqual(measureText(longMsg));
  });

  it('deduplicates repeated non-adjacent (A, D) messages by retaining the maximum message width', async () => {
    const shortMsg = '短消息';
    const maxMsg = '重复相同非相邻参与者对之间的最长消息用于验证去重后依然按照最大宽度扩展中间间隔';
    const doc = await renderSequence(
      'seq-dedup-non-adjacent',
      `sequenceDiagram
        participant A
        participant B
        participant C
        participant D
        A->>D: ${shortMsg}
        D-->>A: ${maxMsg}
        A->>D: ${shortMsg}
        A->>D: 中等长度确认消息
      `
    );

    const lifelines = [...doc.querySelectorAll('line[data-et="life-line"]')];
    const byId = new Map(lifelines.map((l) => [l.getAttribute('data-id')!, num(l, 'x1')]));
    const spanAD = byId.get('D')! - byId.get('A')!;
    expect(Number.isFinite(spanAD)).toBe(true);
    expect(spanAD).toBeGreaterThanOrEqual(measureText(maxMsg));
  });

  it('keeps both top and bottom edges of a padded box inside viewBox under look: classic', async () => {
    const doc = await renderSequence(
      'seq-classic-box-bottom',
      `sequenceDiagram
        box rgb(230, 240, 255) 经典样式分组
          participant A as 订单服务
          participant B as 支付服务
        end
        A->>B: 扣款请求
      `,
      { diagramMarginY: 2, boxMargin: 15, bottomMarginAdj: 1 },
      { look: 'classic' }
    );

    const vb = parseViewBox(doc);
    const boxRect = doc.querySelector('rect.rect')!;
    const boxY = num(boxRect, 'y');
    const boxH = num(boxRect, 'height');

    expect(boxY).toBeGreaterThanOrEqual(vb.y);
    expect(boxY + boxH).toBeLessThanOrEqual(vb.y + vb.height);
  });
});
