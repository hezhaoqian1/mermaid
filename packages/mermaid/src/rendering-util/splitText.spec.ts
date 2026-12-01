import { splitTextToChars, splitLineToFitWidth, splitLineToWords } from './splitText.js';
import { markdownToLines, nonMarkdownToLines } from './handle-markdown-text.js';
import { describe, it, expect, vi } from 'vitest';
import type { CheckFitFunction, MarkdownLine, MarkdownWordType } from './types.js';

describe('when Intl.Segmenter is available', () => {
  describe('splitText', () => {
    it.each([
      { str: '', split: [] },
      { str: '🏳️‍⚧️🏳️‍🌈👩🏾‍❤️‍👨🏻', split: ['🏳️‍⚧️', '🏳️‍🌈', '👩🏾‍❤️‍👨🏻'] },
      { str: 'ok', split: ['o', 'k'] },
      { str: 'abc', split: ['a', 'b', 'c'] },
    ])('should split $str into graphemes', ({ str, split }: { str: string; split: string[] }) => {
      expect(splitTextToChars(str)).toEqual(split);
    });
  });

  describe('split lines', () => {
    it('should create valid checkFit function', () => {
      const checkFit5 = createCheckFn(5);
      expect(checkFit5([{ content: 'hello', type: 'normal' }])).toBe(true);
      expect(
        checkFit5([
          { content: 'hello', type: 'normal' },
          { content: 'world', type: 'normal' },
        ])
      ).toBe(false);
      const checkFit1 = createCheckFn(1);
      expect(checkFit1([{ content: 'A', type: 'normal' }])).toBe(true);
      expect(checkFit1([{ content: '🏳️‍⚧️', type: 'normal' }])).toBe(true);
      expect(checkFit1([{ content: '🏳️‍⚧️🏳️‍⚧️', type: 'normal' }])).toBe(false);
    });

    it.each([
      // empty string
      { str: 'hello world', width: 7, split: ['hello', 'world'] },
      // width > full line
      { str: 'hello world', width: 20, split: ['hello world'] },
      // width < individual word
      { str: 'hello world', width: 3, split: ['hel', 'lo', 'wor', 'ld'] },
      { str: 'hello 12 world', width: 4, split: ['hell', 'o 12', 'worl', 'd'] },
      { str: 'hello  1 2 world', width: 4, split: ['hell', 'o  1', '2', 'worl', 'd'] },
      { str: 'hello  1 2 world', width: 6, split: ['hello', '  1 2', 'world'] },
      // width = 0, impossible, so split into individual characters
      { str: '🏳️‍⚧️🏳️‍🌈👩🏾‍❤️‍👨🏻', width: 0, split: ['🏳️‍⚧️', '🏳️‍🌈', '👩🏾‍❤️‍👨🏻'] },
      { str: '🏳️‍⚧️🏳️‍🌈👩🏾‍❤️‍👨🏻', width: 1, split: ['🏳️‍⚧️', '🏳️‍🌈', '👩🏾‍❤️‍👨🏻'] },
      { str: '🏳️‍⚧️🏳️‍🌈👩🏾‍❤️‍👨🏻', width: 2, split: ['🏳️‍⚧️🏳️‍🌈', '👩🏾‍❤️‍👨🏻'] },
      { str: '🏳️‍⚧️🏳️‍🌈👩🏾‍❤️‍👨🏻', width: 3, split: ['🏳️‍⚧️🏳️‍🌈👩🏾‍❤️‍👨🏻'] },
      { str: '中文中', width: 1, split: ['中', '文', '中'] },
      { str: '中文中', width: 2, split: ['中文', '中'] },
      { str: '中文中', width: 3, split: ['中文中'] },
      { str: 'Flag 🏳️‍⚧️ this 🏳️‍🌈', width: 6, split: ['Flag 🏳️‍⚧️', 'this 🏳️‍🌈'] },
    ])(
      'should split $str into lines of $width characters',
      ({ str, split, width }: { str: string; width: number; split: string[] }) => {
        const checkFn = createCheckFn(width);
        const line: MarkdownLine = getLineFromString(str);
        expect(splitLineToFitWidth(line, checkFn)).toEqual(
          split.map((str) => getLineFromString(str))
        );
      }
    );
  });
});

/**
 * Intl.Segmenter is not supported in Firefox yet,
 * see https://bugzilla.mozilla.org/show_bug.cgi?id=1423593
 */
describe('when Intl.Segmenter is not available', () => {
  beforeAll(() => {
    vi.stubGlobal('Intl', { Segmenter: undefined });
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    { str: '', split: [] },
    {
      str: '🏳️‍⚧️🏳️‍🌈👩🏾‍❤️‍👨🏻',
      split: [...'🏳️‍⚧️🏳️‍🌈👩🏾‍❤️‍👨🏻'],
    },
    { str: 'ok', split: ['o', 'k'] },
    { str: 'abc', split: ['a', 'b', 'c'] },
  ])('should split $str into characters', ({ str, split }: { str: string; split: string[] }) => {
    expect(splitTextToChars(str)).toEqual(split);
  });

  it.each([
    // empty string
    { str: 'hello world', width: 7, split: ['hello', 'world'] },
    // width > full line
    { str: 'hello world', width: 20, split: ['hello world'] },
    // width < individual word
    { str: 'hello world', width: 3, split: ['hel', 'lo', 'wor', 'ld'] },
    { str: 'hello 12 world', width: 4, split: ['hell', 'o 12', 'worl', 'd'] },
    { str: 'hello  1 2 world', width: 4, split: ['hell', 'o  1', '2', 'worl', 'd'] },
    { str: 'hello  1 2 world', width: 6, split: ['hello', ' 1 2', 'world'] },
    // width = 0, impossible, so split into individual characters
    { str: 'abc', width: 0, split: ['a', 'b', 'c'] },
    { str: '🏳️‍⚧️🏳️‍🌈👩🏾‍❤️‍👨🏻', width: 1, split: [...'🏳️‍⚧️🏳️‍🌈👩🏾‍❤️‍👨🏻'] },
    { str: '中文中', width: 1, split: ['中', '文', '中'] },
    { str: '中文中', width: 2, split: ['中文', '中'] },
    { str: '中文中', width: 3, split: ['中文中'] },
  ])(
    'should split $str into lines of $width characters',
    ({ str, split, width }: { str: string; width: number; split: string[] }) => {
      const checkFn = createCheckFn(width);
      const line: MarkdownLine = getLineFromString(str);
      expect(splitLineToFitWidth(line, checkFn)).toEqual(
        split.map((str) => getLineFromString(str))
      );
    }
  );
});

it('should handle strings with newlines', () => {
  const checkFn: CheckFitFunction = createCheckFn(6);
  const str = `Flag
  🏳️‍⚧️ this 🏳️‍🌈`;
  expect(() =>
    splitLineToFitWidth(getLineFromString(str), checkFn)
  ).toThrowErrorMatchingInlineSnapshot(
    `[Error: splitLineToFitWidth does not support newlines in the line]`
  );
});

describe('mixed CJK/ASCII wrapping and punctuation boundaries', () => {
  const renderLineText = (line: MarkdownLine): string =>
    line
      .map((word, index) => (index > 0 && word.precededBySpace !== false ? ' ' : '') + word.content)
      .join('');

  // Realistic width approximation: full-width/CJK chars ~16px, ASCII chars ~8px.
  const createPixelCheckFn = (maxPx: number): CheckFitFunction => {
    return (candidate: MarkdownLine) => {
      const text = renderLineText(candidate);
      let px = 0;
      for (const ch of text) {
        px += (ch.codePointAt(0) ?? 0) > 0xff ? 16 : 8;
      }
      return px <= maxPx;
    };
  };

  it('keeps PaymentAPI intact and never orphans closing punctuation when wrapping mixed CJK/ASCII', () => {
    const input = '调用核心订单PaymentAPI获取详情，然后回调通知。';
    const [tokenizedLine] = nonMarkdownToLines(input);
    const wrapped = splitLineToFitWidth(tokenizedLine, createPixelCheckFn(120));
    const renderedLines = wrapped.map(renderLineText);

    expect(renderedLines.join('')).toBe(input);
    expect(renderedLines.some((line) => line.includes('PaymentAPI'))).toBe(true);
    for (const line of renderedLines) {
      expect(line).not.toMatch(/^[!),.:;?、。》」』】！），：；？]/);
    }
  });

  it('prevents orphaned closing punctuation and trailing opening punctuation across inline markdown boundaries', () => {
    const [closingLine] = markdownToLines('订单**支付**。');
    // Force a wrap right before `。` (`订单支付` = 64px fits, `订单支付。` = 80px overflows 64px).
    const wrappedClosing = splitLineToFitWidth(closingLine, createPixelCheckFn(64));
    const renderedClosing = wrappedClosing.map(renderLineText);
    expect(renderedClosing.join('')).toBe('订单支付。');
    expect(renderedClosing[1]).not.toMatch(/^。/);
    expect(renderedClosing[1]).toBe('付。');

    const [openingLine] = markdownToLines('测试（**支付**）');
    // Force a wrap right after `（` (`测试（` = 48px fits, `测试（支` = 64px overflows 48px).
    const wrappedOpening = splitLineToFitWidth(openingLine, createPixelCheckFn(48));
    const renderedOpening = wrappedOpening.map(renderLineText);
    expect(renderedOpening.join('')).toBe('测试（支付）');
    expect(renderedOpening[0]).not.toMatch(/（$/);
  });

  it('does not double standalone or trailing space tokens in readNextUnit', () => {
    const checkFit10 = createCheckFn(10);
    expect(
      splitLineToFitWidth(
        [
          { content: 'hello', type: 'normal' },
          { content: ' ', type: 'normal' },
        ],
        checkFit10
      )
    ).toEqual([
      [
        { content: 'hello', type: 'normal' },
        { content: ' ', type: 'normal' },
      ],
    ]);

    expect(splitLineToFitWidth([{ content: ' ', type: 'normal' }], checkFit10)).toEqual([
      [{ content: ' ', type: 'normal' }],
    ]);
  });
});

const getLineFromString = (str: string, type: MarkdownWordType = 'normal'): MarkdownLine => {
  return splitLineToWords(str).map((content) => ({
    content,
    type,
  }));
};

/**
 * Creates a checkFunction for a given width
 * @param width - width of characters to fit in a line
 * @returns checkFunction
 */
const createCheckFn = (width: number): CheckFitFunction => {
  return (text: MarkdownLine) => {
    // Join all words into a single string
    const joinedContent = text.map((w) => w.content).join('');
    const characters = splitTextToChars(joinedContent);
    return characters.length <= width;
  };
};

// cspell:ignore worl
