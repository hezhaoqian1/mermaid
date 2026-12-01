import { expect, vi } from 'vitest';
import utils, { calculatePoint, cleanAndMerge, detectDirective } from './utils.js';
import assignWithDepth from './assignWithDepth.js';
import { detectType } from './diagram-api/detectType.js';
import { addDiagrams } from './diagram-api/diagram-orchestration.js';
import { memoize } from 'es-toolkit/compat';
import { preprocessDiagram } from './preprocess.js';
import { MOCKED_BBOX, ensureNodeFromSelector, jsdomIt } from './tests/util.js';

addDiagrams();

describe('when assignWithDepth: should merge objects within objects', function () {
  it('should handle simple, depth:1 types (identity)', function () {
    const config_0 = { foo: 'bar', bar: 0 };
    const config_1 = { foo: 'bar', bar: 0 };
    const result = assignWithDepth(config_0, config_1);
    expect(result).toEqual(config_1);
  });
  it('should handle simple, depth:1 types (dst: undefined)', function () {
    const config_0 = undefined;
    const config_1 = { foo: 'bar', bar: 0 };
    const result = assignWithDepth(config_0, config_1);
    expect(result).toEqual(config_1);
  });
  it('should handle simple, depth:1 types (src: undefined)', function () {
    const config_0 = { foo: 'bar', bar: 0 };
    const config_1 = undefined;
    const result = assignWithDepth(config_0, config_1);
    expect(result).toEqual(config_0);
  });
  it('should handle simple, depth:1 types (merge)', function () {
    const config_0 = { foo: 'bar', bar: 0 };
    const config_1 = { foo: 'foo' };
    const result = assignWithDepth(config_0, config_1);
    expect(result).toEqual({ foo: 'foo', bar: 0 });
  });
  it('should handle depth:2 types (dst: orphan)', function () {
    const config_0 = { foo: 'bar', bar: { foo: 'bar' } };
    const config_1 = { foo: 'bar' };
    const result = assignWithDepth(config_0, config_1);
    expect(result).toEqual(config_0);
  });
  it('should handle depth:2 types (dst: object, src: simple type)', function () {
    const config_0 = { foo: 'bar', bar: { foo: 'bar' } };
    const config_1 = { foo: 'foo', bar: 'should NOT clobber' };
    const result = assignWithDepth(config_0, config_1);
    expect(result).toEqual({ foo: 'foo', bar: { foo: 'bar' } });
  });
  it('should handle depth:2 types (src: orphan)', function () {
    const config_0 = { foo: 'bar' };
    const config_1 = { foo: 'bar', bar: { foo: 'bar' } };
    const result = assignWithDepth(config_0, config_1);
    expect(result).toEqual(config_1);
  });
  it('should handle depth:2 types (merge)', function () {
    const config_0 = { foo: 'bar', bar: { foo: 'bar' }, boofar: 1 };
    const config_1 = { foo: 'foo', bar: { bar: 0 }, foobar: 'foobar' };
    const result = assignWithDepth(config_0, config_1);
    expect(result).toEqual({
      foo: 'foo',
      bar: { foo: 'bar', bar: 0 },
      foobar: 'foobar',
      boofar: 1,
    });
  });
  it('should handle `null` values', function () {
    const config_0 = { foo: 'bar', bar: { foo: 'bar' }, boofar: 1 };
    const config_1 = { foo: 'foo', bar: null, foobar: 'foobar' };
    const result = assignWithDepth(config_0, config_1);
    expect(result).toEqual({
      foo: 'foo',
      bar: { foo: 'bar' },
      foobar: 'foobar',
      boofar: 1,
    });
  });
  it('should handle `undefined` values', function () {
    // explicit `undefined` values are assignable
    const config_0 = { foo: 'bar', bar: undefined, extra: undefined };
    const config_1 = { foo: undefined, bar: { foo: 'bar' } };
    const result = assignWithDepth(config_0, config_1);
    expect(result).toEqual({ foo: undefined, bar: { foo: 'bar' }, extra: undefined });
  });
  it('should avoid prototype pollution', function () {
    const result = assignWithDepth(
      {},
      {
        // On browsers/Node.JS, `__proto__` is a special prop in object literals,
        // but this syntax declares a new property named `__proto__`.
        ['__proto__']: { polluted: 'yes' },
      }
    );
    expect(Object.getPrototypeOf(result)).toEqual(Object.prototype);
    expect(result).to.deep.equal({ ['__proto__']: { polluted: 'yes' } });
    expect({}).not.toHaveProperty('polluted');
  });
  it('should handle depth:3 types (merge with clobber because assignWithDepth::depth == 2)', function () {
    const config_0 = {
      foo: 'bar',
      bar: { foo: 'bar', bar: { foo: { message: 'this', willbe: 'clobbered' } } },
      boofar: 1,
    };
    const config_1 = {
      foo: 'foo',
      bar: { foo: 'foo', bar: { foo: { message: 'clobbered other foo' } } },
      foobar: 'foobar',
    };
    const result = assignWithDepth(config_0, config_1);
    expect(result).toEqual({
      foo: 'foo',
      bar: { foo: 'foo', bar: { foo: { message: 'clobbered other foo' } } },
      foobar: 'foobar',
      boofar: 1,
    });
  });
  it('should handle depth:3 types (merge with clobber because assignWithDepth::depth == 1)', function () {
    const config_0 = {
      foo: 'bar',
      bar: {
        foo: 'bar',
        bar: { foo: { message: '', willNotbe: 'present' }, bar: 'shouldNotBePresent' },
      },
      boofar: 1,
    };
    const config_1 = {
      foo: 'foo',
      bar: { foo: 'foo', bar: { foo: { message: 'this' } } },
      foobar: 'foobar',
    };
    const result = assignWithDepth(config_0, config_1, { depth: 1 });
    expect(result).toEqual({
      foo: 'foo',
      bar: { foo: 'foo', bar: { foo: { message: 'this' } } },
      foobar: 'foobar',
      boofar: 1,
    });
  });
  it('should handle depth:3 types (merge with no clobber because assignWithDepth::depth == 3)', function () {
    const config_0 = {
      foo: 'bar',
      bar: { foo: 'bar', bar: { foo: { message: '', willbe: 'present' } } },
      boofar: 1,
    };
    const config_1 = {
      foo: 'foo',
      bar: { foo: 'foo', bar: { foo: { message: 'this' } } },
      foobar: 'foobar',
    };
    const result = assignWithDepth(config_0, config_1, { depth: 3 });
    expect(result).toEqual({
      foo: 'foo',
      bar: { foo: 'foo', bar: { foo: { message: 'this', willbe: 'present' } } },
      foobar: 'foobar',
      boofar: 1,
    });
  });
});
describe('when memoizing', function () {
  it('should return the same value', function () {
    const fib: any = memoize(
      function (n: number, x: string, canary: { flag: boolean }) {
        canary.flag = true;
        if (n < 2) {
          return 1;
        } else {
          //We'll console.log a loader every time we have to recurse
          return fib(n - 2, x, canary) + fib(n - 1, x, canary);
        }
      },
      (n, x, _) => `${n}${x}`
    );
    let canary = { flag: false };
    fib(10, 'a', canary);
    expect(canary.flag).toBe(true);
    canary = { flag: false };
    fib(10, 'a', canary);
    expect(canary.flag).toBe(false);
    fib(10, 'b', canary);
    fib(10, 'b', canary);
    expect(canary.flag).toBe(true);
    canary = { flag: false };
    fib(10, 'b', canary);
    fib(10, 'a', canary);
    expect(canary.flag).toBe(false);
  });
});
describe('when detecting chart type ', function () {
  it('should handle a graph definition', function () {
    const str = 'graph TB\nbfs1:queue';
    const type = detectType(str);
    expect(type).toBe('flowchart-v2');
  });
  it('should handle a wrap directive', () => {
    const wrap = { type: 'wrap', args: null };
    expect(detectDirective('%%{wrap}%%', 'wrap')).toEqual(wrap);
    expect(
      detectDirective(
        `%%{
      wrap
    }%%`,
        'wrap'
      )
    ).toEqual(wrap);
    expect(
      detectDirective(
        `%%{

          wrap

    }%%`,
        'wrap'
      )
    ).toEqual(wrap);
    expect(detectDirective('%%{wrap:}%%', 'wrap')).toEqual(wrap);
    expect(detectDirective('%%{wrap: }%%', 'wrap')).toEqual(wrap);
    expect(detectDirective('graph', 'wrap')).not.toEqual(wrap);
  });
  it('should handle an initialize definition', function () {
    const str = `
%%{initialize: { 'logLevel': 0, 'theme': 'dark' }}%%
sequenceDiagram
Alice->Bob: hi`;
    const type = detectType(str);
    const init = preprocessDiagram(str).config;
    expect(type).toBe('sequence');
    expect(init).toEqual({ logLevel: 0, theme: 'dark' });
  });
  it('should handle an init definition', function () {
    const str = `
%%{init: { 'logLevel': 0, 'theme': 'dark' }}%%
sequenceDiagram
Alice->Bob: hi`;
    const type = detectType(str);
    const init = preprocessDiagram(str).config;
    expect(type).toBe('sequence');
    expect(init).toEqual({ logLevel: 0, theme: 'dark' });
  });
  it('should handle an init definition with config converted to the proper diagram configuration', function () {
    const str = `
%%{init: { 'logLevel': 0, 'theme': 'dark', 'config': {'wrap': true} } }%%
sequenceDiagram
Alice->Bob: hi`;
    const type = detectType(str);
    const init = preprocessDiagram(str).config;
    expect(type).toBe('sequence');
    expect(init).toEqual({ logLevel: 0, theme: 'dark', sequence: { wrap: true } });
  });
  it('should handle a multiline init definition', function () {
    const str = `
%%{
  init: {
    'logLevel': 0,
    'theme': 'dark'
  }
}%%
sequenceDiagram
Alice->Bob: hi`;
    const type = detectType(str);
    const init = preprocessDiagram(str).config;
    expect(type).toBe('sequence');
    expect(init).toEqual({ logLevel: 0, theme: 'dark' });
  });
  it('should handle multiple init directives', function () {
    const str = `
%%{ init: { 'logLevel': 0, 'theme': 'forest' } }%%
%%{
  init: {
    'theme': 'dark'
  }
}%%
sequenceDiagram
Alice->Bob: hi`;
    const type = detectType(str);
    const init = preprocessDiagram(str).config;
    expect(type).toBe('sequence');
    expect(init).toEqual({ logLevel: 0, theme: 'dark' });
  });
  it('should handle a graph definition with leading spaces', function () {
    const str = '    graph TB\nbfs1:queue';
    const type = detectType(str);
    expect(type).toBe('flowchart-v2');
  });

  it('should handle a graph definition with leading spaces and newline', function () {
    const str = '  \n  graph TB\nbfs1:queue';
    const type = detectType(str);
    expect(type).toBe('flowchart-v2');
  });
  it('should handle a graph definition for gitGraph', function () {
    const str = '  \n  gitGraph TB:\nbfs1:queue';
    const type = detectType(str);
    expect(type).toBe('gitGraph');
  });
  it('should handle frontmatter', function () {
    const str = '---\ntitle: foo\n---\n  gitGraph TB:\nbfs1:queue';
    const type = detectType(str);
    expect(type).toBe('gitGraph');
  });
  it('should handle malformed frontmatter (with leading spaces) with `---` error graphtype', function () {
    const str = '    ---\ntitle: foo\n---\n  gitGraph TB:\nbfs1:queue';
    expect(detectType(str)).toBe('---');
  });
});
describe('when finding substring in array ', function () {
  it('should return the array index that contains the substring', function () {
    const arr = ['stroke:val1', 'fill:val2'];
    const result = utils.isSubstringInArray('fill', arr);
    expect(result).toEqual(1);
  });
  it('should return -1 if the substring is not found in the array', function () {
    const arr = ['stroke:val1', 'stroke-width:val2'];
    const result = utils.isSubstringInArray('fill', arr);
    expect(result).toEqual(-1);
  });
});
describe('when formatting urls', function () {
  it('should handle links', function () {
    const url = 'https://mermaid-js.github.io/mermaid/#/';

    let result = utils.formatUrl(url, { securityLevel: 'loose' });
    expect(result).toEqual(url);

    result = utils.formatUrl(url, { securityLevel: 'strict' });
    expect(result).toEqual(url);
  });
  it('should handle anchors', function () {
    const url = '#interaction';

    let result = utils.formatUrl(url, { securityLevel: 'loose' });
    expect(result).toEqual(url);

    result = utils.formatUrl(url, { securityLevel: 'strict' });
    expect(result).toEqual(url);
  });
  it('should handle mailto', function () {
    const url = 'mailto:user@user.user';

    let result = utils.formatUrl(url, { securityLevel: 'loose' });
    expect(result).toEqual(url);

    result = utils.formatUrl(url, { securityLevel: 'strict' });
    expect(result).toEqual(url);
  });
  it('should handle other protocols', function () {
    const url = 'notes://do-your-thing/id';

    let result = utils.formatUrl(url, { securityLevel: 'loose' });
    expect(result).toEqual(url);

    result = utils.formatUrl(url, { securityLevel: 'strict' });
    expect(result).toEqual(url);
  });
  it('should handle scripts', function () {
    const url = 'javascript:alert("test")';

    let result = utils.formatUrl(url, { securityLevel: 'loose' });
    expect(result).toEqual(url);

    result = utils.formatUrl(url, { securityLevel: 'strict' });
    expect(result).toEqual('about:blank');
  });
});

describe('when initializing the id generator', function () {
  beforeEach(() => {
    // tell vitest we use mocked time
    vi.useFakeTimers();
  });

  afterEach(() => {
    // restoring date after each test run
    vi.useRealTimers();
  });

  it('should return a random number generator based on Date', function () {
    const idGenerator = new utils.InitIDGenerator(false);
    expect(typeof idGenerator.next).toEqual('function');
    const lastId = idGenerator.next();
    vi.advanceTimersByTime(1000);
    expect(idGenerator.next() > lastId).toBe(true);
  });

  it('should return a non random number generator', function () {
    const idGenerator = new utils.InitIDGenerator(true);
    expect(typeof idGenerator.next).toEqual('function');
    const start = 0;
    const lastId = idGenerator.next();
    expect(start).toEqual(lastId);
    expect(idGenerator.next()).toEqual(lastId + 1);
  });

  it('should return a non random number generator based on seed', function () {
    const idGenerator = new utils.InitIDGenerator(true, 'thisIsASeed');
    expect(typeof idGenerator.next).toEqual('function');
    const start = 11;
    const lastId = idGenerator.next();
    expect(start).toEqual(lastId);
    expect(idGenerator.next()).toEqual(lastId + 1);
  });
});

describe('when inserting titles', function () {
  jsdomIt('does nothing if the title is empty', function ({ svg }) {
    utils.insertTitle(svg, 'testClass', 0, '');
    const titleNode = document.querySelector('svg > text');
    expect(titleNode).toBeNull();
  });

  jsdomIt('appends the title as a text item with the given title text', function ({ svg }) {
    utils.insertTitle(svg, 'testClass', 5, 'test title');
    const titleNode = ensureNodeFromSelector('svg > text');
    expect(titleNode.innerHTML).toBe('test title');
  });

  jsdomIt('x value is the bounds x position + half of the bounds width', ({ svg }) => {
    utils.insertTitle(svg, 'testClass', 5, 'test title');
    const titleNode = ensureNodeFromSelector('svg > text');
    expect(titleNode.getAttribute('x')).toBe(`${MOCKED_BBOX.x + MOCKED_BBOX.width / 2}`);
  });

  jsdomIt('y value is the negative of given title top margin', ({ svg }) => {
    utils.insertTitle(svg, 'testClass', 5, 'test title');
    const titleNode = ensureNodeFromSelector('svg > text');
    expect(titleNode.getAttribute('y')).toBe(`${MOCKED_BBOX.y - 5}`);
  });

  jsdomIt('class is the given css class', ({ svg }) => {
    utils.insertTitle(svg, 'testClass', 5, 'test title');
    const titleNode = ensureNodeFromSelector('svg > text');
    expect(titleNode.getAttribute('class')).toBe('testClass');
  });
});

describe('when parsing font sizes', function () {
  it('parses number inputs', function () {
    expect(utils.parseFontSize(14)).toEqual([14, '14px']);
  });

  it('parses string em inputs', function () {
    expect(utils.parseFontSize('14em')).toEqual([14, '14em']);
  });

  it('parses string px inputs', function () {
    expect(utils.parseFontSize('14px')).toEqual([14, '14px']);
  });

  it('parses string inputs without units', function () {
    expect(utils.parseFontSize('14')).toEqual([14, '14px']);
  });

  it('handles undefined input', function () {
    expect(utils.parseFontSize(undefined)).toEqual([undefined, undefined]);
  });

  it('handles unparsable input', function () {
    // @ts-expect-error Explicitly testing unparsable input
    expect(utils.parseFontSize({ fontSize: 14 })).toEqual([undefined, undefined]);
  });
});

describe('cleanAndMerge', () => {
  test('should merge objects', () => {
    expect(cleanAndMerge({ a: 1, b: 2 }, { b: 3 })).toEqual({ a: 1, b: 3 });
    expect(cleanAndMerge({ a: 1 }, { a: 2 })).toEqual({ a: 2 });
  });

  test('should remove undefined values', () => {
    expect(cleanAndMerge({ a: 1, b: 2 }, { b: undefined })).toEqual({ a: 1, b: 2 });
    expect(cleanAndMerge({ a: 1, b: 2 }, { a: 2, b: undefined })).toEqual({ a: 2, b: 2 });
    expect(cleanAndMerge({ a: 1, b: { c: 2 } }, { a: 2, b: undefined })).toEqual({
      a: 2,
      b: { c: 2 },
    });
    // @ts-expect-error Explicitly testing different type
    expect(cleanAndMerge({ a: 1, b: { c: 2 } }, { a: 2, b: { c: undefined } })).toEqual({
      a: 2,
      b: { c: 2 },
    });
  });

  test('should create deep copies of object', () => {
    const input: { a: number; b?: number } = { a: 1 };
    const output = cleanAndMerge(input, { b: 2 });
    expect(output).toEqual({ a: 1, b: 2 });
    output.b = 3;
    expect(input).toEqual({ a: 1 });

    const inputDeep = { a: { b: 1 } };
    const outputDeep = cleanAndMerge(inputDeep, { a: { b: 2 } });
    expect(outputDeep).toEqual({ a: { b: 2 } });
    outputDeep.a.b = 3;
    expect(inputDeep).toEqual({ a: { b: 1 } });
  });
});

describe('calculatePoint', () => {
  it('should calculate a point on a straight line', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 0, y: 10 },
      { x: 0, y: 20 },
    ];
    expect(calculatePoint(points, 0)).toEqual({ x: 0, y: 0 });
    expect(calculatePoint(points, 5)).toEqual({ x: 0, y: 5 });
    expect(calculatePoint(points, 10)).toEqual({ x: 0, y: 10 });
  });

  it('should calculate a point on a straight line with slope', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      { x: 20, y: 20 },
    ];
    expect(calculatePoint(points, 0)).toMatchInlineSnapshot(`
      {
        "x": 0,
        "y": 0,
      }
    `);
    expect(calculatePoint(points, 5)).toMatchInlineSnapshot(`
      {
        "x": 3.53553,
        "y": 3.53553,
      }
    `);
    expect(calculatePoint(points, 10)).toMatchInlineSnapshot(`
      {
        "x": 7.07107,
        "y": 7.07107,
      }
    `);
  });

  it('should calculate a point on a straight line with negative slope', () => {
    const points = [
      { x: 20, y: 20 },
      { x: 10, y: 10 },
      { x: 15, y: 15 },
      { x: 0, y: 0 },
    ];
    expect(calculatePoint(points, 0)).toMatchInlineSnapshot(`
      {
        "x": 20,
        "y": 20,
      }
    `);
    expect(calculatePoint(points, 5)).toMatchInlineSnapshot(`
      {
        "x": 16.46447,
        "y": 16.46447,
      }
    `);
    expect(calculatePoint(points, 10)).toMatchInlineSnapshot(`
      {
        "x": 12.92893,
        "y": 12.92893,
      }
    `);
  });

  it('should calculate a point on a curved line', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      { x: 20, y: 0 },
    ];
    expect(calculatePoint(points, 0)).toMatchInlineSnapshot(`
      {
        "x": 0,
        "y": 0,
      }
    `);
    expect(calculatePoint(points, 15)).toMatchInlineSnapshot(`
      {
        "x": 10.6066,
        "y": 9.3934,
      }
    `);
    expect(calculatePoint(points, 20)).toMatchInlineSnapshot(`
      {
        "x": 14.14214,
        "y": 5.85786,
      }
    `);
  });

  it('should throw an error if the new point cannot be found', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      { x: 20, y: 20 },
    ];
    const distanceToTraverse = 30;
    expect(() => calculatePoint(points, distanceToTraverse)).toThrow(
      'Could not find a suitable point for the given distance'
    );
  });
});

describe('calcTerminalLabelPosition', () => {
  // #8329: callers centre terminal labels on this point, so an end label must be placed
  // exactly like a start label, mirrored: no extra offset for its top-left corner.
  it('places an end label as the mirror image of a start label on a straight edge', () => {
    const path = [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
    ];
    const start = utils.calcTerminalLabelPosition(0, 'start_right', path);
    const end = utils.calcTerminalLabelPosition(0, 'end_left', path);
    expect(end.x).toBeCloseTo(200 - start.x);
    expect(end.y).toBeCloseTo(-start.y);
    const startLeft = utils.calcTerminalLabelPosition(0, 'start_left', path);
    const endRight = utils.calcTerminalLabelPosition(0, 'end_right', path);
    expect(endRight.x).toBeCloseTo(200 - startLeft.x);
    expect(endRight.y).toBeCloseTo(-startLeft.y);
  });
});

describe('wrapLabel and calculateTextDimensions (CJK, mixed text, LRU cache, DOM reuse)', () => {
  const originalGetBBox = Object.getOwnPropertyDescriptor(SVGElement.prototype, 'getBBox');
  const WIDE_CHAR_RE =
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303F\uFF01-\uFF60\p{Extended_Pictographic}]/u;

  const measureSyntheticWidth = (text: string): number => {
    let width = 0;
    const cps = [...text];
    for (let i = 0; i < cps.length; i++) {
      const ch = cps[i];
      if (ch === '\u200d') {
        i++;
        continue;
      }
      if (ch === '\ufe0f' || ch === '\ufe0e' || ch === '\u200b') {
        continue;
      }
      if (ch === ' ') {
        width += 4;
      } else if (ch === '-') {
        width += 5;
      } else if (WIDE_CHAR_RE.test(ch)) {
        width += 12;
      } else {
        width += 7;
      }
    }
    return width;
  };

  let bboxCalls = 0;
  let customBBoxImpl: ((el: SVGElement) => { width: number; height: number }) | null = null;

  const defaultWrapConfig = {
    fontSize: 12,
    fontFamily: 'Arial',
    fontWeight: 400,
    joinWith: '<br/>',
  };

  beforeEach(() => {
    bboxCalls = 0;
    customBBoxImpl = null;
    utils.wrapLabel.cache.clear();
    utils.calculateTextDimensions.cache.clear();
    document.body.innerHTML = '';

    Object.defineProperty(SVGElement.prototype, 'getBBox', {
      configurable: true,
      value(this: SVGElement) {
        bboxCalls++;
        if (customBBoxImpl) {
          const dims = customBBoxImpl(this);
          return { x: 0, y: 0, width: dims.width, height: dims.height } as DOMRect;
        }
        const content = this.textContent ?? '';
        return {
          x: 0,
          y: 0,
          width: Math.max(1, measureSyntheticWidth(content)),
          height: 16,
        } as DOMRect;
      },
    });
  });

  afterEach(() => {
    utils.wrapLabel.cache.clear();
    utils.calculateTextDimensions.cache.clear();
    if (originalGetBBox) {
      Object.defineProperty(SVGElement.prototype, 'getBBox', originalGetBBox);
    } else {
      Reflect.deleteProperty(SVGElement.prototype, 'getBBox');
    }
    document.body.innerHTML = '';
  });

  it('wraps CJK text without spurious hyphens and never exceeds maxWidth', () => {
    const label = '订单管理系统自动校验库存并发送通知消息';
    const maxWidth = 60; // fits 5 CJK chars (5 * 12 = 60)
    const wrapped = utils.wrapLabel(label, maxWidth, defaultWrapConfig);
    const lines = wrapped.split('<br/>');

    expect(wrapped).not.toContain('-');
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join('')).toBe(label);
    for (const line of lines) {
      expect(measureSyntheticWidth(line)).toBeLessThanOrEqual(maxWidth);
    }
  });

  it('wraps Japanese Hiragana/Katakana and Korean Hangul without hyphens', () => {
    const jp = '注文システムが在庫を確認して通知を送信します';
    const kr = '주문관리시스템이재고를확인하고알림을전송합니다';
    const maxWidth = 72;

    for (const sample of [jp, kr]) {
      const wrapped = utils.wrapLabel(sample, maxWidth, defaultWrapConfig);
      const lines = wrapped.split('<br/>');
      expect(wrapped).not.toContain('-');
      expect(lines.join('')).toBe(sample);
      for (const line of lines) {
        expect(measureSyntheticWidth(line)).toBeLessThanOrEqual(maxWidth);
      }
    }
  });

  it('keeps contiguous Latin/digit runs atomic inside mixed CJK+ASCII text without spaces', () => {
    const label = '调用PaymentAPI获取订单';
    // PaymentAPI = 10 * 7 = 70px; '调用' = 24px; '调用PaymentAPI' = 94px > 80px
    const maxWidth = 80;
    const wrapped = utils.wrapLabel(label, maxWidth, defaultWrapConfig);
    const lines = wrapped.split('<br/>');

    expect(wrapped).not.toContain('-');
    expect(lines).toContain('PaymentAPI');
    expect(lines.join('')).toBe(label);
    for (const line of lines) {
      expect(measureSyntheticWidth(line)).toBeLessThanOrEqual(maxWidth);
    }
  });

  it('hyphenates only inside an oversized Latin word and guarantees prefix+hyphen fits maxWidth', () => {
    const label = '调用SupercalifragilisticAPI获取';
    const maxWidth = 50;
    const wrapped = utils.wrapLabel(label, maxWidth, defaultWrapConfig);
    const lines = wrapped.split('<br/>');

    expect(lines[0]).toBe('调用');
    expect(lines.some((line) => line.endsWith('-'))).toBe(true);
    for (const line of lines) {
      expect(measureSyntheticWidth(line)).toBeLessThanOrEqual(maxWidth);
    }
  });

  it('packs mixed CJK+ASCII with spaces without leaving short orphan prefixes', () => {
    const label = 'Step 1: 调用PaymentAPI获取订单详情';
    const maxWidth = 100;
    const wrapped = utils.wrapLabel(label, maxWidth, defaultWrapConfig);
    const lines = wrapped.split('<br/>');

    expect(lines[0]).toMatch(/^Step 1: 调/);
    for (const line of lines) {
      expect(measureSyntheticWidth(line)).toBeLessThanOrEqual(maxWidth);
    }
  });

  it('avoids starting a line with closing punctuation and ending a line with opening punctuation', () => {
    // 4 CJK chars = 48px: naive break puts '。' at start of line 2
    const closingSample = '订单完成。请确认结果';
    const closingLines = utils.wrapLabel(closingSample, 48, defaultWrapConfig).split('<br/>');
    for (const line of closingLines) {
      expect(line.startsWith('。')).toBe(false);
      expect(measureSyntheticWidth(line)).toBeLessThanOrEqual(48);
    }

    // 2 CJK chars = 24px: naive break leaves '（' at end of line 1
    const openingSample = '请（测试）完成';
    const openingLines = utils.wrapLabel(openingSample, 24, defaultWrapConfig).split('<br/>');
    for (const line of openingLines) {
      expect(line.endsWith('（')).toBe(false);
      expect(measureSyntheticWidth(line)).toBeLessThanOrEqual(24);
    }
  });

  it('never tears surrogate-pair, ZWJ, or tag-sequence subdivision flag emoji and appends no hyphens', () => {
    const label = '🚀启动👨‍👩‍👧‍👦家庭🏴󠁧󠁢󠁥󠁮󠁧󠁿服务🎉完成';
    const maxWidth = 36;
    const wrapped = utils.wrapLabel(label, maxWidth, defaultWrapConfig);
    const lines = wrapped.split('<br/>');

    expect(wrapped).not.toContain('-');
    expect(lines.join('')).toBe(label);
    expect(lines.some((line) => line.includes('👨‍👩‍👧‍👦'))).toBe(true);
    expect(lines.some((line) => line.includes('🏴󠁧󠁢󠁥󠁮󠁧󠁿'))).toBe(true);
    expect(lines.some((line) => line.includes('🚀'))).toBe(true);
    expect(lines.some((line) => line.includes('🎉'))).toBe(true);
  });

  it('preserves ASCII space-separated wrapping and prevents hyphenated overflow on long Latin words', () => {
    const english = 'Hello Bob, how are you today?';
    const wrapped = utils.wrapLabel(english, 100, defaultWrapConfig);
    expect(wrapped).toBe('Hello Bob, how<br/>are you today?');

    const longWord = 'Supercalifragilisticexpialidocious';
    const maxWidth = 60;
    const wrappedLong = utils.wrapLabel(longWord, maxWidth, defaultWrapConfig);
    const lines = wrappedLong.split('<br/>');
    expect(lines.length).toBeGreaterThan(2);
    expect(lines[0].endsWith('-')).toBe(true);
    for (const line of lines) {
      expect(measureSyntheticWidth(line)).toBeLessThanOrEqual(maxWidth);
    }
  });

  it('reuses a single temporary hidden SVG across wrapLabel, leaves zero leftover SVGs, and probes in O(log L)', () => {
    const appendSpy = vi.spyOn(document.body, 'appendChild');
    const longCjk = '中'.repeat(160);
    const maxWidth = 120; // 10 chars per line -> 16 lines

    const wrapped = utils.wrapLabel(longCjk, maxWidth, defaultWrapConfig);
    const lines = wrapped.split('<br/>');
    expect(lines).toHaveLength(16);

    const svgAppends = appendSpy.mock.calls.filter(
      ([node]) => (node as Element).tagName?.toLowerCase() === 'svg'
    );
    expect(svgAppends).toHaveLength(1);
    expect(document.body.querySelectorAll('svg')).toHaveLength(0);
    // Exponential + binary search: far fewer probes than linear 160 * 2 = 320 probes
    expect(bboxCalls).toBeLessThan(180);
    appendSpy.mockRestore();
  });

  it('removes temporary measurement SVG even when getBBox throws', () => {
    customBBoxImpl = () => ({ width: 0, height: 0 });
    expect(() => utils.calculateTextDimensions('throws', { fontSize: 12 })).toThrow(
      'svg element not in render tree'
    );
    expect(document.body.querySelectorAll('svg')).toHaveLength(0);
  });

  it('preserves pure-ASCII font selection while taking independent per-axis max for CJK/wide text and handling NaN safely', () => {
    customBBoxImpl = (el) => {
      const family = el.style.fontFamily;
      if (family === 'sans-serif') {
        return { width: 120, height: 14 };
      }
      return { width: 100, height: 18 };
    };
    // Pure ASCII preserves legacy font selection (dims[1] since not all 3 axes of dims[0] exceed dims[1])
    const asciiDims = utils.calculateTextDimensions('MixedMetrics', {
      fontSize: 12,
      fontFamily: 'CustomFont',
      fontWeight: 400,
    });
    expect(asciiDims).toEqual({ width: 100, height: 18, lineHeight: 18 });

    // CJK/wide text takes independent per-axis max across fallback sans-serif and custom font
    const cjkDims = utils.calculateTextDimensions('订单MixedMetrics', {
      fontSize: 12,
      fontFamily: 'CustomFont',
      fontWeight: 400,
    });
    expect(cjkDims).toEqual({ width: 120, height: 18, lineHeight: 18 });

    // NaN safety for both pure ASCII and CJK
    customBBoxImpl = (el) => {
      if (el.style.fontFamily === 'sans-serif') {
        return { width: 90, height: 16 };
      }
      return { width: Number.NaN, height: Number.NaN };
    };
    expect(
      utils.calculateTextDimensions('NaNCaseAscii', {
        fontSize: 12,
        fontFamily: 'BrokenFont',
        fontWeight: 400,
      })
    ).toEqual({ width: 90, height: 16, lineHeight: 16 });
    expect(
      utils.calculateTextDimensions('中文NaNCase', {
        fontSize: 12,
        fontFamily: 'BrokenFont',
        fontWeight: 400,
      })
    ).toEqual({ width: 90, height: 16, lineHeight: 16 });
  });

  it('prevents cache key collisions and bounds LRU cache size to 2048 entries', () => {
    // Previously `${label}${maxWidth}...` collided 'a1' + 20 with 'a' + 120
    const res1 = utils.wrapLabel('a1', 20, defaultWrapConfig);
    const res2 = utils.wrapLabel('a', 120, defaultWrapConfig);
    expect(res1).toBe('a1');
    expect(res2).toBe('a');

    // Previously `${text}${fontSize}...` collided 'a12' + 4 with 'a1' + 24
    const dim1 = utils.calculateTextDimensions('a12', { fontSize: 4 });
    const dim2 = utils.calculateTextDimensions('a1', { fontSize: 24 });
    expect(dim1.width).toBe(21);
    expect(dim2.width).toBe(14);

    // Bounded LRU: inserting 2100 unique strings must not exceed 2048 cached entries
    for (let i = 0; i < 2100; i++) {
      utils.calculateTextDimensions(`entry_${i}`, { fontSize: 12 });
    }
    expect(utils.calculateTextDimensions.cache.size).toBe(2048);
  });
});
