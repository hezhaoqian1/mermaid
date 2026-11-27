import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import assignWithDepth from '../assignWithDepth.js';
import * as configApi from '../config.js';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import { extractFrontMatter } from '../diagram-api/frontmatter.js';
import { mermaidAPI } from '../mermaidAPI.js';
import { preprocessDiagram } from '../preprocess.js';
import { sanitizeDirective } from '../utils/sanitizeDirective.js';

const COMPLEXITY_ERROR_REGEX = /complexity|depth|limit|maximum/i;

function expectComplexityError(fn: () => void): void {
  let caught: unknown;
  try {
    fn();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(Error);
  expect(caught).not.toBeInstanceOf(RangeError);
  expect((caught as Error).message).toMatch(COMPLEXITY_ERROR_REGEX);
}

describe('PR #1C Recursion Depth, Cycles, Alias Isolation, Size Limits & Cleanup Suite', () => {
  let originalGetBBox: PropertyDescriptor | undefined;
  let originalGetComputedTextLength: PropertyDescriptor | undefined;
  let renderCounter = 0;

  const nextId = (prefix: string): string => `${prefix}-${++renderCounter}`;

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
      value: () => ({ x: 0, y: 0, width: 120, height: 40 }),
    });
    Object.defineProperty(Element.prototype, 'getComputedTextLength', {
      configurable: true,
      writable: true,
      value: () => 80,
    });
  });

  afterAll(() => {
    mermaidAPI.globalReset();
    if (originalGetBBox) {
      Object.defineProperty(Element.prototype, 'getBBox', originalGetBBox);
    } else {
      Reflect.deleteProperty(Element.prototype, 'getBBox');
    }
    if (originalGetComputedTextLength) {
      Object.defineProperty(
        Element.prototype,
        'getComputedTextLength',
        originalGetComputedTextLength
      );
    } else {
      Reflect.deleteProperty(Element.prototype, 'getComputedTextLength');
    }
  });

  beforeEach(() => {
    document.body.innerHTML = '';
    mermaidAPI.initialize({
      securityLevel: 'strict',
      logLevel: 'fatal',
      maxTextSize: 50_000,
      suppressErrorRendering: false,
    });
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  describe('Cyclic YAML & object graphs', () => {
    it('handles cyclic YAML frontmatter and cyclic config objects without stack overflow', async () => {
      const cyclicDiagram = [
        '---',
        'config: &root',
        '  flowchart: *root',
        '---',
        'flowchart TD',
        '  A[Cyclic Safe] --> B[End]',
      ].join('\n');

      const { svg } = await mermaidAPI.render(nextId('pr1c-cyclic-yaml'), cyclicDiagram);
      expect(svg).toContain('<svg');
      expect(svg).not.toContain('Syntax error in text');
      expect(svg).toContain('Cyclic Safe');

      const cyclicObj: Record<string, unknown> = { theme: 'default' };
      cyclicObj.flowchart = cyclicObj;
      expect(() => sanitizeDirective(cyclicObj)).not.toThrow();
      expect(() => configApi.sanitize(cyclicObj)).not.toThrow();
    });

    it('caps exponential YAML alias-bomb DAGs within <100ms via MAX_DIRECTIVE_NODES without hanging', () => {
      // Build a 16-level YAML anchor/alias binary DAG (2^16 = 65,536 traversal paths).
      const depth = 16;
      const yamlLines: string[] = ['---', 'config:', '  flowchart:'];
      for (let level = 0; level < depth; level++) {
        yamlLines.push(`${'  '.repeat(level + 2)}- &b${level}`);
      }
      yamlLines.push(`${'  '.repeat(depth + 2)}padding: 1`);
      for (let level = depth - 1; level >= 0; level--) {
        yamlLines.push(`${'  '.repeat(level + 2)}- *b${level}`);
      }
      yamlLines.push('---', 'flowchart TD', '  A --> B');

      const { metadata } = extractFrontMatter(yamlLines.join('\n'));
      const started = performance.now();
      expectComplexityError(() => sanitizeDirective(metadata.config));
      expect(performance.now() - started).toBeLessThan(100);
    });

    it('caps exponential binary DAGs in configApi.sanitize within <100ms via MAX_CONFIG_NODES', () => {
      let configDag: Record<string, unknown> = { ok: 1 };
      for (let level = 0; level < 16; level++) {
        configDag = { left: configDag, right: configDag };
      }

      const started = performance.now();
      expectComplexityError(() => configApi.sanitize(configDag));
      expect(performance.now() - started).toBeLessThan(100);
    });

    it('guards 200+ level nested non-cyclic arrays/objects in sanitizeDirective, configApi.sanitize, and assignWithDepth without RangeError', () => {
      let deepArray220: unknown = { padding: 1 };
      for (let level = 0; level < 220; level++) {
        deepArray220 = [deepArray220];
      }

      let deepObject220: Record<string, unknown> = { theme: 'default' };
      for (let level = 0; level < 220; level++) {
        deepObject220 = { flowchart: deepObject220 };
      }

      expectComplexityError(() => sanitizeDirective(deepArray220));
      expectComplexityError(() => configApi.sanitize(deepObject220));

      expect(() => assignWithDepth({}, deepArray220)).not.toThrow();
      expect(assignWithDepth({}, [{ a: { b: 1 } }])).toEqual({ a: { b: 1 } });
    });
  });

  describe('YAML alias context-confusion isolation', () => {
    it('enforces independent validation when YAML anchors alias across flowchart, sankey.nodeColors, and themeVariables', () => {
      const forwardAlias = [
        '---',
        'config:',
        '  flowchart: &sharedFlow',
        '    fontFamily: "Arial, sans-serif"',
        '    padding: 12',
        '  sankey:',
        '    nodeColors: *sharedFlow',
        '---',
        'flowchart TD',
        '  A --> B',
      ].join('\n');

      const forwardPreprocessed = preprocessDiagram(forwardAlias);
      sanitizeDirective(forwardPreprocessed.config);
      const forwardConfig = forwardPreprocessed.config as Record<string, Record<string, unknown>>;
      const forwardColors = (forwardConfig.sankey?.nodeColors ?? {}) as Record<string, unknown>;
      expect(forwardColors.fontFamily).toBeUndefined();
      expect(forwardColors.padding).toBeUndefined();

      const reverseAlias = [
        '---',
        'config:',
        '  sankey:',
        '    nodeColors: &sharedColors',
        '      badKey: "red"',
        '  flowchart: *sharedColors',
        '---',
        'flowchart TD',
        '  A --> B',
      ].join('\n');

      const reversePreprocessed = preprocessDiagram(reverseAlias);
      sanitizeDirective(reversePreprocessed.config);
      const reverseConfig = reversePreprocessed.config as Record<string, Record<string, unknown>>;
      expect(reverseConfig.flowchart?.badKey).toBeUndefined();

      const themeVarAlias = [
        '---',
        'config:',
        '  themeVariables: &sharedVars',
        '    primaryColor: "#fff; } body { display: none }"',
        '    lineColor: "#333333"',
        '  sankey:',
        '    nodeColors: *sharedVars',
        '---',
        'flowchart TD',
        '  A --> B',
      ].join('\n');

      const themePreprocessed = preprocessDiagram(themeVarAlias);
      sanitizeDirective(themePreprocessed.config);
      const themeCfg = themePreprocessed.config as Record<string, Record<string, unknown>>;
      const themeVars = themeCfg.themeVariables ?? {};
      const sankeyColors = (themeCfg.sankey?.nodeColors ?? {}) as Record<string, unknown>;
      expect(sankeyColors.primaryColor).toBeUndefined();
      expect(themeVars.primaryColor === undefined || themeVars.primaryColor === '').toBe(true);
      expect(themeVars.lineColor).toBe('#333333');
    });
  });

  describe('assignWithDepth prototype-pollution & cycle safety', () => {
    it('blocks prototype pollution at depth 0 and depth 2 (including Object.prototype, custom __proto__ setters, and cycles)', () => {
      const shallowPayload = JSON.parse(
        '{"__proto__":{"pr1cPolluted_0":true},"constructor":{"prototype":{"pr1cCtor_0":true}},"prototype":{"pr1cProto_0":true},"nested":{"ok":1}}'
      ) as Record<string, unknown>;
      const shallowOut = assignWithDepth({}, shallowPayload, { depth: 0 }) as Record<
        string,
        unknown
      >;
      expect(Object.hasOwn(shallowOut, '__proto__')).toBe(false);
      expect(Object.hasOwn(shallowOut, 'constructor')).toBe(false);
      expect(Object.hasOwn(shallowOut, 'prototype')).toBe(false);
      expect(Object.getPrototypeOf(shallowOut)).toBe(Object.prototype);
      expect((shallowOut.nested as Record<string, unknown>).ok).toBe(1);

      const deepPayload = JSON.parse(
        '{"__proto__":{"pr1cPolluted_2":true},"constructor":{"prototype":{"pr1cCtor_2":true}},"prototype":{"pr1cProto_2":true},"nested":{"ok":3}}'
      ) as Record<string, unknown>;
      const deepOut = assignWithDepth({}, deepPayload, { depth: 2 }) as Record<string, unknown>;
      expect(Object.hasOwn(deepOut, 'constructor')).toBe(false);
      expect(Object.hasOwn(deepOut, 'prototype')).toBe(false);
      expect(Object.getPrototypeOf(deepOut)).toBe(Object.prototype);
      expect((deepOut.nested as Record<string, unknown>).ok).toBe(3);

      // Direct targeting of Object.prototype and custom `__proto__` setters must be blocked.
      assignWithDepth(
        Object.prototype,
        JSON.parse('{"__proto__":{"pr1cDirectProto":true}}') as Record<string, unknown>,
        { depth: 2 }
      );
      let setterInvoked = false;
      const setterTarget: Record<string, unknown> = {};
      Object.defineProperty(setterTarget, '__proto__', {
        configurable: true,
        set: () => {
          setterInvoked = true;
        },
      });
      assignWithDepth(
        setterTarget,
        JSON.parse('{"__proto__":{"pr1cSetterProbe":true}}') as Record<string, unknown>,
        { depth: 2 }
      );
      expect(setterInvoked).toBe(false);

      const probe: Record<string, unknown> = {};
      expect(probe.pr1cPolluted_0).toBeUndefined();
      expect(probe.pr1cCtor_0).toBeUndefined();
      expect(probe.pr1cProto_0).toBeUndefined();
      expect(probe.pr1cPolluted_2).toBeUndefined();
      expect(probe.pr1cCtor_2).toBeUndefined();
      expect(probe.pr1cProto_2).toBeUndefined();
      expect(probe.pr1cDirectProto).toBeUndefined();
      expect(probe.pr1cSetterProbe).toBeUndefined();

      const cyclicSrc: Record<string, unknown> = { a: 1 };
      cyclicSrc.self = cyclicSrc;
      expect(() => assignWithDepth({}, cyclicSrc, { depth: 5 })).not.toThrow();

      const cyclicArr: unknown[] = [];
      cyclicArr.push(cyclicArr);
      expect(() => assignWithDepth({}, cyclicArr, { depth: 5 })).not.toThrow();
      expect(() => assignWithDepth([], cyclicArr, { depth: 5 })).not.toThrow();
    });
  });

  describe('Oversized input gating & temporary DOM cleanup', () => {
    it('enforces maxTextSize before expensive preprocessing in mermaidAPI.render()', async () => {
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        maxTextSize: 500,
      });

      const oversizedWithBrokenYaml =
        '---\nconfig: [broken_yaml_that_would_throw_if_preprocessed\n---\nflowchart TD\n' +
        '  A --> B\n'.repeat(120);

      const started = performance.now();
      const { svg } = await mermaidAPI.render(nextId('pr1c-maxsize'), oversizedWithBrokenYaml);
      expect(performance.now() - started).toBeLessThan(2_000);
      expect(svg).toContain('<svg');
      expect(svg).not.toContain('Syntax error in text');
      expect(svg).toContain('Maximum text size in diagram exceeded');
    });

    it('enforces maxTextSize in mermaidAPI.parse() and blocks CR-only comment bypass payloads', async () => {
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        maxTextSize: 500,
      });

      const oversizedInput = 'flowchart TD\n' + '  A --> B\n'.repeat(120);
      await expect(mermaidAPI.parse(oversizedInput)).rejects.toThrow();
      expect(await mermaidAPI.parse(oversizedInput, { suppressErrors: true })).toBe(false);

      // Default 50,000 maxTextSize with a ~72KB CR-only (`\r`) payload hidden after `%% x\r`.
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        maxTextSize: 50_000,
      });
      const crOnlyBypass = '%% x\rflowchart TD\r' + 'A-->B\r'.repeat(12_000);
      expect(crOnlyBypass.length).toBeGreaterThan(70_000);

      await expect(mermaidAPI.parse(crOnlyBypass)).rejects.toThrow();
      expect(await mermaidAPI.parse(crOnlyBypass, { suppressErrors: true })).toBe(false);

      const { svg } = await mermaidAPI.render(nextId('pr1c-cr-maxsize'), crOnlyBypass);
      expect(svg).toContain('<svg');
      expect(svg).not.toContain('Syntax error in text');
      expect(svg).toContain('Maximum text size in diagram exceeded');
    });

    it('does not leak orphaned #d<id> temporary containers on syntax errors when suppressErrorRendering is true', async () => {
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        suppressErrorRendering: true,
      });

      const errorRenderId = nextId('pr1c-noleak');
      await expect(
        mermaidAPI.render(errorRenderId, 'flowchart TD\n  A[unclosed --> (((')
      ).rejects.toThrow();

      expect(document.getElementById(`d${errorRenderId}`)).toBeNull();
      expect(document.getElementById(errorRenderId)).toBeNull();

      const okRenderId = nextId('pr1c-recover');
      const { svg } = await mermaidAPI.render(okRenderId, 'flowchart TD\n  OK[Recovered] --> Done');
      expect(svg).toContain('<svg');
      expect(svg).not.toContain('Syntax error in text');
      expect(svg).toContain('Recovered');
      expect(document.getElementById(`d${okRenderId}`)).toBeNull();
    });
  });
});
