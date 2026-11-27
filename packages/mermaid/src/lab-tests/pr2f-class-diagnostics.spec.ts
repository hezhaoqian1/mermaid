// cspell:ignore accdescr backticked
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import type { DiagnosticError, MermaidErrorDiagnostic } from '../errorDiagnostics.js';
import {
  buildErrorDiagnostic,
  isClassDiagram,
  scanClassDiagramStructure,
} from '../errorDiagnostics.js';
import mermaid from '../mermaid.js';
import { mermaidAPI } from '../mermaidAPI.js';

interface JisonHashLike {
  text?: unknown;
  token?: unknown;
  line?: unknown;
  loc?: {
    first_line?: unknown;
    last_line?: unknown;
    first_column?: unknown;
    last_column?: unknown;
  };
  expected?: unknown;
}

type JisonDiagnosticError = DiagnosticError & {
  str?: unknown;
  hash?: JisonHashLike;
};

async function captureParseError(input: string): Promise<JisonDiagnosticError> {
  try {
    await mermaidAPI.parse(input);
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(TypeError);
    return error as JisonDiagnosticError;
  }
  throw new Error(`Expected mermaidAPI.parse() to reject for input:\n${input}`);
}

function assertJisonHashContract(hash: JisonHashLike | undefined): void {
  expect(hash).toBeDefined();
  expect(typeof hash!.text).toBe('string');
  expect(typeof hash!.token).toBe('string');
  expect(typeof hash!.line).toBe('number');
  expect(Array.isArray(hash!.expected)).toBe(true);
  expect(hash!.loc).toBeDefined();
  expect(typeof hash!.loc!.first_line).toBe('number');
  expect(typeof hash!.loc!.last_line).toBe('number');
  expect(typeof hash!.loc!.first_column).toBe('number');
  expect(typeof hash!.loc!.last_column).toBe('number');
}

function assertValidDiagnostic(
  diag: MermaidErrorDiagnostic | undefined,
  rawInput: string,
  contextId: string
): MermaidErrorDiagnostic {
  expect(diag, `Expected diagnostic object on error for ${contextId}`).toBeDefined();
  const resolved = diag!;
  const rawLines = rawInput.replace(/\r\n?/g, '\n').split('\n');

  expect(resolved.line, `Invalid line for ${contextId}`).toBeGreaterThanOrEqual(1);
  expect(resolved.line, `Line out of range for ${contextId}`).toBeLessThanOrEqual(rawLines.length);
  expect(resolved.column, `Invalid column for ${contextId}`).toBeGreaterThanOrEqual(1);
  expect(resolved.visualColumn, `Invalid visualColumn for ${contextId}`).toBeGreaterThanOrEqual(
    resolved.column
  );
  expect(resolved.sourceLine, `sourceLine mismatch for ${contextId}`).toBe(
    rawLines[resolved.line - 1]
  );

  expect(resolved.pointer, `Missing caret in pointer for ${contextId}`).toContain('^');
  expect(resolved.pointer.indexOf('^'), `Pointer visual alignment mismatch for ${contextId}`).toBe(
    resolved.visualColumn - 1
  );
  expect(resolved.pointer).toMatch(/^\s*\^[\^~]*$/);

  expect(resolved.formatted).toContain(String(resolved.line));
  expect(resolved.formatted).toContain(resolved.sourceLine);
  expect(resolved.formatted).toContain('^');
  expect(resolved.formatted).not.toContain('[object Object]');
  expect(resolved.message).not.toContain('[object Object]');

  return resolved;
}

describe('PR #2F-1 classDiagram Diagnostics Infrastructure & D-011 Contract Lock', () => {
  let originalGetBBox: PropertyDescriptor | undefined;
  let originalGetComputedTextLength: PropertyDescriptor | undefined;
  let originalImageComplete: PropertyDescriptor | undefined;
  let renderCounter = 0;

  const nextId = (prefix: string): string => `${prefix}-${++renderCounter}`;

  beforeAll(() => {
    addDiagrams();
    originalGetBBox = Object.getOwnPropertyDescriptor(Element.prototype, 'getBBox');
    originalGetComputedTextLength = Object.getOwnPropertyDescriptor(
      Element.prototype,
      'getComputedTextLength'
    );
    originalImageComplete = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'complete');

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
    Object.defineProperty(HTMLImageElement.prototype, 'complete', {
      configurable: true,
      get: () => true,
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
    if (originalImageComplete) {
      Object.defineProperty(HTMLImageElement.prototype, 'complete', originalImageComplete);
    } else {
      Reflect.deleteProperty(HTMLImageElement.prototype, 'complete');
    }
  });

  beforeEach(() => {
    document.body.innerHTML = '';
    mermaidAPI.initialize({
      securityLevel: 'strict',
      logLevel: 'fatal',
      suppressErrorRendering: false,
    });
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  describe('1. D-011 Downstream Compatibility Contract Lock for classDiagram', () => {
    it('keeps Jison error.message, error.str, and error.hash byte-identical across bare vs frontmatter classDiagram', async () => {
      const pairs: readonly { name: string; bodyLine: string }[] = [
        { name: 'generic-angle-brackets', bodyLine: '  class List<T> {' },
        { name: 'single-dash-relation', bodyLine: '  Animal -> Dog' },
      ];

      for (const pair of pairs) {
        const bareInput = ['classDiagram', pair.bodyLine].join('\n');
        const fmInput = [
          '---',
          'title: Domain Model',
          '---',
          '%% comment line 4',
          'classDiagram',
          pair.bodyLine,
        ].join('\n');

        const bareErr = await captureParseError(bareInput);
        const fmErr = await captureParseError(fmInput);

        expect(bareErr.message).toMatch(/^Parse error on line 2:/);
        expect(fmErr.message).toBe(bareErr.message);
        expect(fmErr.str).toBe(bareErr.str);
        expect(fmErr.hash).toEqual(bareErr.hash);
        assertJisonHashContract(bareErr.hash);

        const bareDiag = assertValidDiagnostic(bareErr.diagnostic, bareInput, `bare-${pair.name}`);
        const fmDiag = assertValidDiagnostic(fmErr.diagnostic, fmInput, `fm-${pair.name}`);
        expect(bareDiag.line).toBe(2);
        expect(fmDiag.line).toBe(6);
        expect(fmDiag.sourceLine).toBe(pair.bodyLine);
      }
    });

    it('preserves mermaid.parseError(err, hash) callback contract across mermaid.parse and mermaid.render', async () => {
      const originalParseError = mermaid.parseError;
      const calls: { err: unknown; hash: unknown }[] = [];

      mermaid.setParseErrorHandler((err: unknown, hash: unknown) => {
        calls.push({ err, hash });
      });

      try {
        const input = ['---', 'title: Class Hook', '---', 'classDiagram', '  Animal -> Dog'].join(
          '\n'
        );

        let parseCaught: JisonDiagnosticError | undefined;
        try {
          await mermaid.parse(input);
        } catch (error) {
          parseCaught = error as JisonDiagnosticError;
        }
        expect(parseCaught).toBeInstanceOf(Error);
        expect(calls).toHaveLength(1);
        expect(calls[0].err).toBe(parseCaught);
        const parseErrObj = calls[0].err as JisonDiagnosticError;
        expect(parseErrObj.message).toMatch(/^Parse error on line 2:/);
        assertJisonHashContract((calls[0].hash as JisonHashLike | undefined) ?? parseErrObj.hash);
        expect(parseErrObj.diagnostic?.line).toBe(5);
        expect(parseErrObj.diagnostic?.sourceLine).toBe('  Animal -> Dog');

        const container = document.createElement('div');
        document.body.append(container);
        let renderCaught: JisonDiagnosticError | undefined;
        try {
          await mermaid.render(nextId('pr2f-callback'), input, container);
        } catch (error) {
          renderCaught = error as JisonDiagnosticError;
        }
        expect(renderCaught).toBeInstanceOf(Error);
        expect(calls).toHaveLength(2);
        expect(calls[1].err).toBe(renderCaught);
        const renderErrObj = calls[1].err as JisonDiagnosticError;
        expect(renderErrObj.message).toMatch(/^Parse error on line 2:/);
        assertJisonHashContract((calls[1].hash as JisonHashLike | undefined) ?? renderErrObj.hash);
        expect(renderErrObj.diagnostic?.line).toBe(5);
      } finally {
        mermaid.parseError = originalParseError;
      }
    });
  });

  describe('2. Raw 1-Based Line/Column Mapping & Caret Alignment (classDiagram & classDiagram-v2)', () => {
    for (const header of ['classDiagram', 'classDiagram-v2'] as const) {
      it(`maps CRLF frontmatter + comments + blank lines to exact raw line for ${header}`, async () => {
        const crlfInput = [
          '---',
          'title: Domain',
          '---',
          '',
          '%% comment line 5',
          '%% comment line 6',
          header,
          '  class Animal {',
          '    +String name',
          '  }',
          '  Animal -> Dog',
        ].join('\r\n');

        const err = await captureParseError(crlfInput);
        const diag = assertValidDiagnostic(err.diagnostic, crlfInput, `crlf-${header}`);

        expect(diag.line).toBe(11);
        expect(diag.column).toBeGreaterThanOrEqual(1);
        expect(diag.sourceLine).toBe('  Animal -> Dog');
        expect(diag.sourceLine).not.toContain('\r');
        expect(diag.formatted).toContain('11');
        expect(diag.formatted).toContain('  Animal -> Dog');
        expect(diag.formatted).toContain('^');
      });
    }
  });

  describe('3. isClassDiagram & scanClassDiagramStructure Unit Tests', () => {
    it('classifies class diagram types accurately via isClassDiagram', () => {
      expect(isClassDiagram('class')).toBe(true);
      expect(isClassDiagram('classDiagram')).toBe(true);
      expect(isClassDiagram('classDiagram-v2')).toBe(true);

      expect(isClassDiagram('flowchart')).toBe(false);
      expect(isClassDiagram('flowchart-v2')).toBe(false);
      expect(isClassDiagram('sequence')).toBe(false);
      expect(isClassDiagram('er')).toBe(false);
      expect(isClassDiagram('')).toBe(false);
      expect(isClassDiagram(undefined)).toBe(false);
    });

    it('reports clean structure on balanced multi-line and single-line class declarations', () => {
      const lines = [
        'classDiagram',
        '  class Animal {',
        '    +String name',
        '  }',
        '  class Empty {}',
        '  class Inline { +int age }',
      ];
      const result = scanClassDiagramStructure(lines);

      expect(result.unclosedBlocks).toEqual([]);
      expect(result.nestedBraceInClass).toBeUndefined();
      expect(result.lineContexts).toHaveLength(lines.length);
      expect(result.lineContexts[2]).toEqual({
        inClassBody: true,
        inNamespaceBody: false,
        inAccDescr: false,
      });
    });

    it('tracks unclosed class blocks with exact 1-based line, col, name, and rawLine', () => {
      const lines = ['classDiagram', '  class Animal {', '    +String name'];
      const result = scanClassDiagramStructure(lines);

      expect(result.nestedBraceInClass).toBeUndefined();
      expect(result.unclosedBlocks).toHaveLength(1);
      expect(result.unclosedBlocks[0]).toEqual({
        kind: 'class',
        line: 2,
        col: 3,
        name: 'Animal',
        rawLine: '  class Animal {',
      });
    });

    it('tracks inClassBody vs inNamespaceBody contexts across nested namespace and class blocks', () => {
      const lines = [
        'classDiagram',
        'namespace Auth {',
        '  class User {',
        '    +id',
        '  }',
        '  User --> Role',
        '}',
        'Role --> Guest',
      ];
      const result = scanClassDiagramStructure(lines);

      expect(result.unclosedBlocks).toEqual([]);
      expect(result.nestedBraceInClass).toBeUndefined();
      expect(result.lineContexts[0]).toEqual({
        inClassBody: false,
        inNamespaceBody: false,
        inAccDescr: false,
      });
      expect(result.lineContexts[3]).toEqual({
        inClassBody: true,
        inNamespaceBody: true,
        inAccDescr: false,
      });
      expect(result.lineContexts[5]).toEqual({
        inClassBody: false,
        inNamespaceBody: true,
        inAccDescr: false,
      });
      expect(result.lineContexts[7]).toEqual({
        inClassBody: false,
        inNamespaceBody: false,
        inAccDescr: false,
      });
    });

    it('reports only the unclosed namespace when an inner class block is properly closed', () => {
      const lines = ['classDiagram', 'namespace Auth {', '  class User {', '    +int id', '  }'];
      const result = scanClassDiagramStructure(lines);

      expect(result.nestedBraceInClass).toBeUndefined();
      expect(result.unclosedBlocks).toHaveLength(1);
      expect(result.unclosedBlocks[0]).toEqual({
        kind: 'namespace',
        line: 2,
        col: 1,
        name: 'Auth',
        rawLine: 'namespace Auth {',
      });
    });

    it('detects nested method-body braces inside class without letting the inner } close the class', () => {
      const closedOuter = [
        'classDiagram',
        '  class Animal {',
        '    +getName() { return name }',
        '  }',
      ];
      const closedResult = scanClassDiagramStructure(closedOuter);
      expect(closedResult.unclosedBlocks).toEqual([]);
      expect(closedResult.nestedBraceInClass).toEqual({
        line: 3,
        col: 16,
        classLine: 2,
        className: 'Animal',
        rawLine: '    +getName() { return name }',
      });

      // Without the outer closing }, class Animal must STILL remain unclosed after line 3's }.
      const unclosedOuter = ['classDiagram', '  class Animal {', '    +getName() { return name }'];
      const unclosedResult = scanClassDiagramStructure(unclosedOuter);
      expect(unclosedResult.nestedBraceInClass).toEqual({
        line: 3,
        col: 16,
        classLine: 2,
        className: 'Animal',
        rawLine: '    +getName() { return name }',
      });
      expect(unclosedResult.unclosedBlocks).toHaveLength(1);
      expect(unclosedResult.unclosedBlocks[0]).toMatchObject({
        kind: 'class',
        line: 2,
        name: 'Animal',
      });
    });

    it('ignores braces inside comments, init directives, quoted strings, backticked names, and multiline accDescr', () => {
      const lines = [
        "%%{init: {'theme': 'dark'}}%%",
        'classDiagram',
        '  %% comment with stray { brace',
        '  accDescr {',
        '    describes { diagram safely',
        '  }',
        '  note for Animal "contains { brace }"',
        '  class `My{Class}` {',
        '    +String label',
        '  }',
      ];
      const result = scanClassDiagramStructure(lines);

      expect(result.unclosedBlocks).toEqual([]);
      expect(result.nestedBraceInClass).toBeUndefined();
      expect(result.lineContexts[4]).toEqual({
        inClassBody: false,
        inNamespaceBody: false,
        inAccDescr: true,
      });
      expect(result.lineContexts[8]).toEqual({
        inClassBody: true,
        inNamespaceBody: false,
        inAccDescr: false,
      });

      // Respects startLineIndex when skipping leading YAML frontmatter.
      const withFrontmatter = [
        '---',
        'title: { frontmatter brace }',
        '---',
        'classDiagram',
        '  class User {',
      ];
      const fmResult = scanClassDiagramStructure(withFrontmatter, 3);
      expect(fmResult.unclosedBlocks).toHaveLength(1);
      expect(fmResult.unclosedBlocks[0]).toMatchObject({
        kind: 'class',
        line: 5,
        name: 'User',
      });
    });

    it('resets pending class header on newline and does not let trailing backslash escape closing label quote', () => {
      const splitBrace = ['classDiagram', '  class Animal', '  {'];
      const splitResult = scanClassDiagramStructure(splitBrace);
      expect(splitResult.unclosedBlocks).toEqual([]);

      const backslashLabel = ['classDiagram', '  class Path["C:\\"] {', '    +String value'];
      const pathResult = scanClassDiagramStructure(backslashLabel);
      expect(pathResult.unclosedBlocks).toHaveLength(1);
      expect(pathResult.unclosedBlocks[0]).toEqual({
        kind: 'class',
        line: 2,
        col: 3,
        name: 'Path',
        rawLine: '  class Path["C:\\"] {',
      });
    });
  });

  describe('4. 50KB Adversarial O(N) Performance & Strict XSS Guard', () => {
    it('scans and diagnoses 50KB malformed classDiagram inputs in linear time (<250ms)', () => {
      // Warm up JIT once.
      scanClassDiagramStructure(['classDiagram', '  class A {']);

      const giantLines = [
        'classDiagram',
        ...Array.from(
          { length: 1_500 },
          (_, idx) => `  %% comment ${idx} { } "unclosed <img src=x onerror=alert(1)>`
        ),
        `  class Huge { ${'{'.repeat(10_000)}`,
        `  "${'x'.repeat(10_000)}`,
      ];
      const giantRaw = giantLines.join('\n');
      expect(giantRaw.length).toBeGreaterThan(50_000);

      const scanStart = performance.now();
      const structure = scanClassDiagramStructure(giantLines);
      const scanElapsedMs = performance.now() - scanStart;
      expect(scanElapsedMs).toBeLessThan(250);
      expect(structure.lineContexts).toHaveLength(giantLines.length);

      const diagStart = performance.now();
      const diag = buildErrorDiagnostic(new Error('Parse error on line 2:'), giantRaw, {
        diagramType: 'classDiagram',
      });
      const diagElapsedMs = performance.now() - diagStart;
      expect(diagElapsedMs).toBeLessThan(250);
      expect(Number.isFinite(diag.line)).toBe(true);
      expect(diag.line).toBeGreaterThanOrEqual(1);
    });

    it('renders safe error SVG with zero XSS in <250ms on large malformed classDiagram with HTML payloads', async () => {
      const container = document.createElement('div');
      document.body.append(container);

      // Stay under default 50KB maxTextSize so Jison + errorRenderer process the full diagram.
      const commentPad = Array.from(
        { length: 1_200 },
        (_, idx) => `%% pad-${idx} { } "quote" <span>`
      );
      const xssClassDiagram = [
        'classDiagram',
        ...commentPad,
        '  class Bad<img src=x onerror=alert(1)><script>alert(2)</script> {',
      ].join('\n');
      expect(xssClassDiagram.length).toBeGreaterThan(30_000);
      expect(xssClassDiagram.length).toBeLessThan(50_000);

      const started = performance.now();
      let caught: JisonDiagnosticError | undefined;
      try {
        await mermaid.render(nextId('pr2f-xss-class'), xssClassDiagram, container);
      } catch (error) {
        caught = error as JisonDiagnosticError;
      }
      const elapsedMs = performance.now() - started;

      expect(caught).toBeInstanceOf(Error);
      expect(caught?.diagnostic?.line).toBe(commentPad.length + 2);
      expect(elapsedMs).toBeLessThan(250);

      const svgEl = container.querySelector('svg');
      expect(svgEl).not.toBeNull();
      expect(svgEl!.querySelectorAll('img, script, iframe, foreignObject')).toHaveLength(0);
      expect(container.innerHTML).not.toMatch(/<img[\s/>]/i);
      expect(container.innerHTML).not.toMatch(/<script[\s/>]/i);

      const parsedDoc = new DOMParser().parseFromString(container.innerHTML, 'text/html');
      expect(parsedDoc.querySelectorAll('img, script, iframe, foreignObject')).toHaveLength(0);
      for (const el of [...parsedDoc.querySelectorAll('*')]) {
        for (const attr of [...el.attributes]) {
          expect(attr.name.toLowerCase()).not.toMatch(/^on/);
        }
      }
    });
  });

  describe('5. Valid classDiagram Zero-Regression Sanity', () => {
    it('parses valid classDiagram features (generics, stereotypes, namespaces, hyphens, accDescr, notes, direction) cleanly', async () => {
      const validClassDiagram = [
        'classDiagram',
        '  direction LR',
        '  accDescr {',
        '    Domain model covering generics and namespaces',
        '  }',
        '  class Repository~T~ {',
        '    <<interface>>',
        '    +findById(int id) T',
        '  }',
        '  namespace Auth {',
        '    class User {',
        '      +int id',
        '      +String name',
        '    }',
        '  }',
        '  class Animal {',
        '    +String species',
        '  }',
        '  My-Class --> Other-Class',
        '  note for Animal "Can fly"',
      ].join('\n');

      const result = await mermaid.parse(validClassDiagram);
      expect(result).toBeTruthy();
      expect(result.diagramType).toMatch(/class/i);
    });
  });
});
