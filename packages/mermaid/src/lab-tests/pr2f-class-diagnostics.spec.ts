// cspell:ignore accdescr backticked classdef classdiagram fullwidth jison lookback unquoted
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

  describe('6. Top 5+1 classDiagram Common Mistakes & Copy-Pastable Suggestions', () => {
    interface ClassMistakeCase {
      name: string;
      input: string;
      expectedCode: string;
      expectedLine: number;
      expectedColumn: number;
      expectedVisualColumn: number;
      expectedSourceLine: string;
      hintPatterns: readonly RegExp[];
      forbiddenHintText?: string;
      expectedSuggestion?: string;
    }

    const headerDirectionCases: readonly ClassMistakeCase[] = [
      {
        name: 'classDiagram LR on header line',
        input: ['classDiagram LR', '  class Animal'].join('\n'),
        expectedCode: 'CLASS_HEADER_DIRECTION',
        expectedLine: 1,
        expectedColumn: 14,
        expectedVisualColumn: 14,
        expectedSourceLine: 'classDiagram LR',
        hintPatterns: [/direction\s+LR/, /next line/i],
        expectedSuggestion: 'direction LR',
      },
      {
        name: 'classDiagram-v2 TD normalized to direction TB',
        input: ['classDiagram-v2 TD', '  class Animal'].join('\n'),
        expectedCode: 'CLASS_HEADER_DIRECTION',
        expectedLine: 1,
        expectedColumn: 17,
        expectedVisualColumn: 17,
        expectedSourceLine: 'classDiagram-v2 TD',
        hintPatterns: [/direction\s+TB/, /\bTD\b/, /next line/i],
        expectedSuggestion: 'direction TB',
      },
      {
        name: 'missing-space classDiagramLR header',
        input: ['classDiagramLR', '  class Animal'].join('\n'),
        expectedCode: 'CLASS_HEADER_DIRECTION',
        expectedLine: 1,
        expectedColumn: 13,
        expectedVisualColumn: 13,
        expectedSourceLine: 'classDiagramLR',
        hintPatterns: [/direction\s+LR/, /next line/i],
        expectedSuggestion: 'direction LR',
      },
      {
        name: 'inline classDiagram direction LR header',
        input: ['classDiagram direction LR', '  class Animal'].join('\n'),
        expectedCode: 'CLASS_HEADER_DIRECTION',
        expectedLine: 1,
        expectedColumn: 14,
        expectedVisualColumn: 14,
        expectedSourceLine: 'classDiagram direction LR',
        hintPatterns: [/direction\s+LR/, /next line/i],
        expectedSuggestion: 'direction LR',
      },
      {
        name: 'YAML frontmatter + comment shift on classDiagram LR',
        input: [
          '---',
          'title: Header Direction Shift',
          '---',
          '%% comment line 4',
          'classDiagram LR',
          '  class Animal',
        ].join('\n'),
        expectedCode: 'CLASS_HEADER_DIRECTION',
        expectedLine: 5,
        expectedColumn: 14,
        expectedVisualColumn: 14,
        expectedSourceLine: 'classDiagram LR',
        hintPatterns: [/direction\s+LR/, /next line/i],
        expectedSuggestion: 'direction LR',
      },
    ];

    for (const tc of headerDirectionCases) {
      it(`diagnoses CLASS_HEADER_DIRECTION for ${tc.name}`, async () => {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, tc.name);

        expect(diag.code).toBe(tc.expectedCode);
        expect(diag.line).toBe(tc.expectedLine);
        expect(diag.column).toBe(tc.expectedColumn);
        expect(diag.visualColumn).toBe(tc.expectedVisualColumn);
        expect(diag.sourceLine).toBe(tc.expectedSourceLine);
        expect(diag.hint).toBeDefined();
        for (const pattern of tc.hintPatterns) {
          expect(diag.hint).toMatch(pattern);
        }
        expect(diag.suggestion).toBe(tc.expectedSuggestion);
        expect(diag.formatted).toContain(diag.hint!);
        expect(diag.formatted).toContain('Try:');
        expect(diag.formatted).toContain(tc.expectedSuggestion!);
      });
    }

    it('diagnoses CLASS_UNCLOSED_BRACE on unclosed class User { at EOF (EOF_IN_STRUCT)', async () => {
      const input = ['classDiagram', '  class User {', '    +int id', '    +String name'].join(
        '\n'
      );
      const err = await captureParseError(input);
      expect(err.hash?.token).toBe('EOF_IN_STRUCT');
      const diag = assertValidDiagnostic(err.diagnostic, input, 'class-unclosed-eof');

      expect(diag.code).toBe('CLASS_UNCLOSED_BRACE');
      expect(diag.line).toBe(2);
      expect(diag.column).toBe(3);
      expect(diag.visualColumn).toBe(3);
      expect(diag.sourceLine).toBe('  class User {');
      expect(diag.hint).toMatch(/unclosed.*class user/i);
      expect(diag.hint).toMatch(/line 2/i);
      expect(diag.suggestion).toBe('}');
      expect(diag.formatted).toContain('Try:');
      expect(diag.formatted).toContain('}');
    });

    it('diagnoses CLASS_UNCLOSED_BRACE on unclosed namespace Auth { at EOF (EOF_IN_STRUCT)', async () => {
      const input = [
        'classDiagram',
        '  namespace Auth {',
        '    class User {',
        '      +int id',
        '      +String email',
        '    }',
      ].join('\n');
      const err = await captureParseError(input);
      expect(err.hash?.token).toBe('EOF_IN_STRUCT');
      const diag = assertValidDiagnostic(err.diagnostic, input, 'namespace-unclosed-eof');

      expect(diag.code).toBe('CLASS_UNCLOSED_BRACE');
      expect(diag.line).toBe(2);
      expect(diag.column).toBe(3);
      expect(diag.visualColumn).toBe(3);
      expect(diag.sourceLine).toBe('  namespace Auth {');
      expect(diag.hint).toMatch(/unclosed.*namespace auth/i);
      expect(diag.hint).toMatch(/line 2/i);
      expect(diag.suggestion).toBe('}');
      expect(diag.formatted).toContain('Try:');
    });

    it('diagnoses forgotten } before second class Order { as CLASS_UNCLOSED_BRACE on class User', async () => {
      const input = [
        'classDiagram',
        '  class User {',
        '    +int id',
        '  class Order {',
        '    +int total',
        '  }',
      ].join('\n');
      const err = await captureParseError(input);
      expect(err.hash?.token).toBe('OPEN_IN_STRUCT');
      const diag = assertValidDiagnostic(err.diagnostic, input, 'class-forgotten-brace');

      expect(diag.code).toBe('CLASS_UNCLOSED_BRACE');
      expect(diag.line).toBe(2);
      expect(diag.column).toBe(3);
      expect(diag.visualColumn).toBe(3);
      expect(diag.sourceLine).toBe('  class User {');
      expect(diag.hint).toMatch(/unclosed.*class user/i);
      expect(diag.hint).toMatch(/line 2/i);
      expect(diag.hint).toMatch(/line 4/i);
      expect(diag.suggestion).toBe('}');
      expect(diag.formatted).toContain('Try:');
    });

    it('diagnoses method body +save() { inside class User { as CLASS_NESTED_BRACE_IN_CLASS', async () => {
      const input = ['classDiagram', '  class User {', '    +save() { return true }', '  }'].join(
        '\n'
      );
      const err = await captureParseError(input);
      expect(err.hash?.token).toBe('OPEN_IN_STRUCT');
      const diag = assertValidDiagnostic(err.diagnostic, input, 'class-nested-method-body');

      expect(diag.code).toBe('CLASS_NESTED_BRACE_IN_CLASS');
      expect(diag.line).toBe(3);
      expect(diag.column).toBe(13);
      expect(diag.visualColumn).toBe(13);
      expect(diag.sourceLine).toBe('    +save() { return true }');
      expect(diag.hint).toContain("Nested '{'");
      expect(diag.hint).toMatch(/class User/);
      expect(diag.hint).toMatch(/method bodies/i);
      expect(diag.suggestion).toBe('+save()');
      expect(diag.formatted).toContain('Try:');
      expect(diag.formatted).toContain('+save()');
    });

    it('omits truncated suggestion for inline single-line nested brace class User { +save() { } }', async () => {
      const input = ['classDiagram', '  class User { +save() { } }'].join('\n');
      const err = await captureParseError(input);
      expect(err.hash?.token).toBe('OPEN_IN_STRUCT');
      const diag = assertValidDiagnostic(err.diagnostic, input, 'class-inline-nested-brace');

      expect(diag.code).toBe('CLASS_NESTED_BRACE_IN_CLASS');
      expect(diag.line).toBe(2);
      expect(diag.column).toBe(24);
      expect(diag.visualColumn).toBe(24);
      expect(diag.sourceLine).toBe('  class User { +save() { } }');
      expect(diag.hint).toContain("Nested '{'");
      expect(diag.suggestion).toBeUndefined();
      expect(diag.formatted).not.toContain('Try:');
    });

    it('diagnoses quoted { inside class body (+String s = "{") via OPEN_IN_STRUCT fallback', async () => {
      const input = ['classDiagram', '  class User {', '    +String s = "{"', '  }'].join('\n');
      const err = await captureParseError(input);
      expect(err.hash?.token).toBe('OPEN_IN_STRUCT');
      const diag = assertValidDiagnostic(err.diagnostic, input, 'class-quoted-brace-fallback');

      expect(diag.code).toBe('CLASS_NESTED_BRACE_IN_CLASS');
      expect(diag.line).toBe(3);
      expect(diag.column).toBe(18);
      expect(diag.visualColumn).toBe(18);
      expect(diag.sourceLine).toBe('    +String s = "{"');
      expect(diag.hint).toContain("Nested '{'");
      expect(diag.hint).toMatch(/method bodies/i);
      expect(diag.suggestion).toBeUndefined();
      expect(diag.formatted).not.toContain('Try:');
    });

    const genericAngleBracketCases: readonly ClassMistakeCase[] = [
      {
        name: 'class declaration List<T>',
        input: ['classDiagram', '  class List<T> {', '    +add(T item)', '  }'].join('\n'),
        expectedCode: 'CLASS_GENERIC_ANGLE_BRACKETS',
        expectedLine: 2,
        expectedColumn: 13,
        expectedVisualColumn: 13,
        expectedSourceLine: '  class List<T> {',
        hintPatterns: [/~T~/, /<T>/, /List~T~/],
        expectedSuggestion: 'class List~T~ {',
      },
      {
        // Grammar-verified per classDiagram.jison (<generic>[^~]* cannot nest `~...~`):
        // only the outer `<...>` pair becomes `~...~` so the suggested line parses cleanly.
        name: 'nested generic class Map<String, List<Order>>',
        input: ['classDiagram', '  class Map<String, List<Order>> {', '    +int size', '  }'].join(
          '\n'
        ),
        expectedCode: 'CLASS_GENERIC_ANGLE_BRACKETS',
        expectedLine: 2,
        expectedColumn: 12,
        expectedVisualColumn: 12,
        expectedSourceLine: '  class Map<String, List<Order>> {',
        hintPatterns: [/~T~/, /Map~String, List<Order>~/],
        expectedSuggestion: 'class Map~String, List<Order>~ {',
      },
      {
        name: 'relationship target User --> List<Order>',
        input: ['classDiagram', '  User --> List<Order>'].join('\n'),
        expectedCode: 'CLASS_GENERIC_ANGLE_BRACKETS',
        expectedLine: 2,
        expectedColumn: 16,
        expectedVisualColumn: 16,
        expectedSourceLine: '  User --> List<Order>',
        hintPatterns: [/~T~/, /List~Order~/],
        expectedSuggestion: 'User --> List~Order~',
      },
      {
        name: 'YAML frontmatter + comment shift on class Repository<Order> {',
        input: [
          '---',
          'title: Order Domain Model',
          '---',
          '%% Java/TS developers often write <T> instead of ~T~',
          'classDiagram',
          '  class Repository<Order> {',
          '    +findById(int id) Order',
          '  }',
          '  Service --> Repository',
        ].join('\n'),
        expectedCode: 'CLASS_GENERIC_ANGLE_BRACKETS',
        expectedLine: 6,
        expectedColumn: 19,
        expectedVisualColumn: 19,
        expectedSourceLine: '  class Repository<Order> {',
        hintPatterns: [/~T~/, /Repository~Order~/],
        expectedSuggestion: 'class Repository~Order~ {',
      },
    ];

    for (const tc of genericAngleBracketCases) {
      it(`diagnoses CLASS_GENERIC_ANGLE_BRACKETS for ${tc.name}`, async () => {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, tc.name);

        expect(diag.code).toBe(tc.expectedCode);
        expect(diag.line).toBe(tc.expectedLine);
        expect(diag.column).toBe(tc.expectedColumn);
        expect(diag.visualColumn).toBe(tc.expectedVisualColumn);
        expect(diag.sourceLine).toBe(tc.expectedSourceLine);
        expect(diag.hint).toBeDefined();
        for (const pattern of tc.hintPatterns) {
          expect(diag.hint).toMatch(pattern);
        }
        expect(diag.suggestion).toBe(tc.expectedSuggestion);
        expect(diag.formatted).toContain(diag.hint!);
        expect(diag.formatted).toContain('Try:');
        expect(diag.formatted).toContain(tc.expectedSuggestion!);
      });
    }

    const unquotedNoteCases: readonly ClassMistakeCase[] = [
      {
        name: 'note for Animal Can fly',
        input: ['classDiagram', '  class Animal', '  note for Animal Can fly'].join('\n'),
        expectedCode: 'CLASS_UNQUOTED_NOTE',
        expectedLine: 3,
        expectedColumn: 19,
        expectedVisualColumn: 19,
        expectedSourceLine: '  note for Animal Can fly',
        hintPatterns: [/note for Animal "Can fly"/],
        expectedSuggestion: 'note for Animal "Can fly"',
      },
      {
        name: 'note for Animal: Can fly (stray colon)',
        input: ['classDiagram', '  class Animal', '  note for Animal: Can fly'].join('\n'),
        expectedCode: 'CLASS_UNQUOTED_NOTE',
        expectedLine: 3,
        expectedColumn: 18,
        expectedVisualColumn: 18,
        expectedSourceLine: '  note for Animal: Can fly',
        hintPatterns: [/note for Animal "Can fly"/],
        expectedSuggestion: 'note for Animal "Can fly"',
      },
      {
        name: 'note right of Animal: Can fly (sequence crossover)',
        input: [
          'classDiagram',
          '  class Animal {',
          '    +String name',
          '  }',
          '  note right of Animal: Can fly',
        ].join('\n'),
        expectedCode: 'CLASS_UNQUOTED_NOTE',
        expectedLine: 5,
        expectedColumn: 8,
        expectedVisualColumn: 8,
        expectedSourceLine: '  note right of Animal: Can fly',
        hintPatterns: [/note right of/, /note for Animal "Can fly"/],
        forbiddenHintText: 'undefined',
        expectedSuggestion: 'note for Animal "Can fly"',
      },
      {
        name: 'note over Animal: Can fly (sequence crossover without undefined)',
        input: ['classDiagram', '  class Animal', '  note over Animal: Can fly'].join('\n'),
        expectedCode: 'CLASS_UNQUOTED_NOTE',
        expectedLine: 3,
        expectedColumn: 8,
        expectedVisualColumn: 8,
        expectedSourceLine: '  note over Animal: Can fly',
        hintPatterns: [/note over/, /note for Animal "Can fly"/],
        forbiddenHintText: 'undefined',
        expectedSuggestion: 'note for Animal "Can fly"',
      },
      {
        name: 'standalone note General comment',
        input: ['classDiagram', '  class Animal', '  note General comment'].join('\n'),
        expectedCode: 'CLASS_UNQUOTED_NOTE',
        expectedLine: 3,
        expectedColumn: 8,
        expectedVisualColumn: 8,
        expectedSourceLine: '  note General comment',
        hintPatterns: [/note "General comment"/],
        expectedSuggestion: 'note "General comment"',
      },
      {
        name: 'generic target note for Map~K, V~ hello',
        input: ['classDiagram', '  class Map~K, V~', '  note for Map~K, V~ hello'].join('\n'),
        expectedCode: 'CLASS_UNQUOTED_NOTE',
        expectedLine: 3,
        expectedColumn: 22,
        expectedVisualColumn: 22,
        expectedSourceLine: '  note for Map~K, V~ hello',
        hintPatterns: [/note for Map~K, V~ "hello"/],
        expectedSuggestion: 'note for Map~K, V~ "hello"',
      },
      {
        name: "ASCII single-quoted note for Animal 'Can fly'",
        input: ['classDiagram', '  class Animal', "  note for Animal 'Can fly'"].join('\n'),
        expectedCode: 'CLASS_UNQUOTED_NOTE',
        expectedLine: 3,
        expectedColumn: 19,
        expectedVisualColumn: 19,
        expectedSourceLine: "  note for Animal 'Can fly'",
        hintPatterns: [/note for Animal "Can fly"/],
        expectedSuggestion: 'note for Animal "Can fly"',
      },
    ];

    for (const tc of unquotedNoteCases) {
      it(`diagnoses CLASS_UNQUOTED_NOTE for ${tc.name}`, async () => {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, tc.name);

        expect(diag.code).toBe(tc.expectedCode);
        expect(diag.line).toBe(tc.expectedLine);
        expect(diag.column).toBe(tc.expectedColumn);
        expect(diag.visualColumn).toBe(tc.expectedVisualColumn);
        expect(diag.sourceLine).toBe(tc.expectedSourceLine);
        expect(diag.hint).toBeDefined();
        for (const pattern of tc.hintPatterns) {
          expect(diag.hint).toMatch(pattern);
        }
        if (tc.forbiddenHintText) {
          expect(diag.hint).not.toContain(tc.forbiddenHintText);
        }
        expect(diag.suggestion).toBe(tc.expectedSuggestion);
        expect(diag.formatted).toContain(diag.hint!);
        expect(diag.formatted).toContain('Try:');
        expect(diag.formatted).toContain(tc.expectedSuggestion!);
      });
    }

    const singleDashArrowCases: readonly ClassMistakeCase[] = [
      {
        name: 'Animal -> Dog',
        input: ['classDiagram', '  Animal -> Dog'].join('\n'),
        expectedCode: 'CLASS_SINGLE_DASH_ARROW',
        expectedLine: 2,
        expectedColumn: 10,
        expectedVisualColumn: 10,
        expectedSourceLine: '  Animal -> Dog',
        hintPatterns: [/-->/, /->/],
        expectedSuggestion: 'Animal --> Dog',
      },
      {
        name: 'Dog -|> Animal',
        input: ['classDiagram', '  Dog -|> Animal'].join('\n'),
        expectedCode: 'CLASS_SINGLE_DASH_ARROW',
        expectedLine: 2,
        expectedColumn: 7,
        expectedVisualColumn: 7,
        expectedSourceLine: '  Dog -|> Animal',
        hintPatterns: [/--\|>/, /-\|>/],
        expectedSuggestion: 'Dog --|> Animal',
      },
      {
        name: 'Service .> Repo',
        input: ['classDiagram', '  Service .> Repo'].join('\n'),
        expectedCode: 'CLASS_SINGLE_DASH_ARROW',
        expectedLine: 2,
        expectedColumn: 11,
        expectedVisualColumn: 11,
        expectedSourceLine: '  Service .> Repo',
        hintPatterns: [/\.\.>/, /\.>/],
        expectedSuggestion: 'Service ..> Repo',
      },
      {
        name: 'A <|- B',
        input: ['classDiagram', '  A <|- B'].join('\n'),
        expectedCode: 'CLASS_SINGLE_DASH_ARROW',
        expectedLine: 2,
        expectedColumn: 5,
        expectedVisualColumn: 5,
        expectedSourceLine: '  A <|- B',
        hintPatterns: [/<\|--/, /<\|-/],
        expectedSuggestion: 'A <|-- B',
      },
      {
        name: 'A *- B',
        input: ['classDiagram', '  A *- B'].join('\n'),
        expectedCode: 'CLASS_SINGLE_DASH_ARROW',
        expectedLine: 2,
        expectedColumn: 5,
        expectedVisualColumn: 5,
        expectedSourceLine: '  A *- B',
        hintPatterns: [/\*--/, /\*-/],
        expectedSuggestion: 'A *-- B',
      },
      {
        name: 'A -o B',
        input: ['classDiagram', '  A -o B'].join('\n'),
        expectedCode: 'CLASS_SINGLE_DASH_ARROW',
        expectedLine: 2,
        expectedColumn: 5,
        expectedVisualColumn: 5,
        expectedSourceLine: '  A -o B',
        hintPatterns: [/--o/, /-o/],
        expectedSuggestion: 'A --o B',
      },
    ];

    for (const tc of singleDashArrowCases) {
      it(`diagnoses CLASS_SINGLE_DASH_ARROW for ${tc.name}`, async () => {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, tc.name);

        expect(diag.code).toBe(tc.expectedCode);
        expect(diag.line).toBe(tc.expectedLine);
        expect(diag.column).toBe(tc.expectedColumn);
        expect(diag.visualColumn).toBe(tc.expectedVisualColumn);
        expect(diag.sourceLine).toBe(tc.expectedSourceLine);
        expect(diag.hint).toBeDefined();
        for (const pattern of tc.hintPatterns) {
          expect(diag.hint).toMatch(pattern);
        }
        expect(diag.suggestion).toBe(tc.expectedSuggestion);
        expect(diag.formatted).toContain(diag.hint!);
        expect(diag.formatted).toContain('Try:');
        expect(diag.formatted).toContain(tc.expectedSuggestion!);
      });
    }

    it('diagnoses standard relation User --> Role inside namespace Auth { ... } as CLASS_NAMESPACE_RELATION', async () => {
      const input = [
        'classDiagram',
        '  namespace Auth {',
        '    class User',
        '    class Role',
        '    User --> Role',
        '  }',
      ].join('\n');
      const err = await captureParseError(input);
      const diag = assertValidDiagnostic(err.diagnostic, input, 'namespace-relation-standard');

      expect(diag.code).toBe('CLASS_NAMESPACE_RELATION');
      expect(diag.line).toBe(5);
      expect(diag.column).toBe(10);
      expect(diag.visualColumn).toBe(10);
      expect(diag.sourceLine).toBe('    User --> Role');
      expect(diag.hint).toMatch(/namespace/i);
      expect(diag.hint).toMatch(/outside/i);
      expect(diag.hint).toContain('User --> Role');
      expect(diag.suggestion).toBeUndefined();
      expect(diag.formatted).toContain(diag.hint!);
      expect(diag.formatted).not.toContain('Try:');
    });

    it('diagnoses single-dash User -> Role inside namespace Auth { ... } as CLASS_NAMESPACE_RELATION instead of CLASS_SINGLE_DASH_ARROW', async () => {
      const input = [
        'classDiagram',
        '  namespace Auth {',
        '    class User',
        '    class Role',
        '    User -> Role',
        '  }',
      ].join('\n');
      const err = await captureParseError(input);
      const diag = assertValidDiagnostic(err.diagnostic, input, 'namespace-relation-single-dash');

      expect(diag.code).toBe('CLASS_NAMESPACE_RELATION');
      expect(diag.code).not.toBe('CLASS_SINGLE_DASH_ARROW');
      expect(diag.line).toBe(5);
      expect(diag.column).toBe(10);
      expect(diag.visualColumn).toBe(10);
      expect(diag.sourceLine).toBe('    User -> Role');
      expect(diag.hint).toMatch(/namespace/i);
      expect(diag.hint).toMatch(/outside/i);
      expect(diag.hint).toContain('User -> Role');
      expect(diag.suggestion).toBeUndefined();
      expect(diag.formatted).not.toContain('Try:');
    });

    it('still diagnoses class generic and unquoted note mistakes inside a namespace block', async () => {
      const genericInNs = [
        'classDiagram',
        '  namespace Auth {',
        '    class List<T> {',
        '      +add(T item)',
        '    }',
        '  }',
      ].join('\n');
      const genericErr = await captureParseError(genericInNs);
      const genericDiag = assertValidDiagnostic(
        genericErr.diagnostic,
        genericInNs,
        'generic-in-namespace'
      );
      expect(genericDiag.code).toBe('CLASS_GENERIC_ANGLE_BRACKETS');
      expect(genericDiag.line).toBe(3);
      expect(genericDiag.column).toBe(15);
      expect(genericDiag.suggestion).toBe('class List~T~ {');

      const noteInNs = [
        'classDiagram',
        '  namespace Auth {',
        '    class User',
        '    note for User Can fly',
        '  }',
      ].join('\n');
      const noteErr = await captureParseError(noteInNs);
      const noteDiag = assertValidDiagnostic(noteErr.diagnostic, noteInNs, 'note-in-namespace');
      expect(noteDiag.code).toBe('CLASS_UNQUOTED_NOTE');
      expect(noteDiag.line).toBe(4);
      expect(noteDiag.column).toBe(19);
      expect(noteDiag.suggestion).toBe('note for User "Can fly"');
    });

    it('emits copy-pastable Try suggestions that parse cleanly when applied back to the diagram', async () => {
      const replaceLineFixes: readonly { name: string; input: string; replaceIdx: number }[] = [
        {
          name: 'nested-generic-fix',
          input: [
            'classDiagram',
            '  class Map<String, List<Order>> {',
            '    +int size',
            '  }',
          ].join('\n'),
          replaceIdx: 1,
        },
        {
          name: 'relation-generic-fix',
          input: ['classDiagram', '  User --> List<Order>'].join('\n'),
          replaceIdx: 1,
        },
        {
          name: 'method-body-fix',
          input: ['classDiagram', '  class User {', '    +save() { return true }', '  }'].join(
            '\n'
          ),
          replaceIdx: 2,
        },
        {
          name: 'sequence-note-fix',
          input: ['classDiagram', '  class Animal', '  note right of Animal: Can fly'].join('\n'),
          replaceIdx: 2,
        },
        {
          name: 'single-dash-arrow-fix',
          input: ['classDiagram', '  Dog -|> Animal'].join('\n'),
          replaceIdx: 1,
        },
        {
          name: 'cjk-fullwidth-relation-fix',
          input: [
            'classDiagram',
            '  class 用户 {',
            '    +String 姓名（必填）',
            '  }',
            '  用户 ——> 订单：下单（异步）',
          ].join('\n'),
          replaceIdx: 4,
        },
        {
          name: 'cjk-fullwidth-brackets-fix',
          input: ['classDiagram', '  class 用户【"标签"】'].join('\n'),
          replaceIdx: 1,
        },
        {
          name: 'mixed-angle-tilde-generic-fix',
          input: [
            'classDiagram',
            '  class Map<String, List~Order~> {',
            '    +int size',
            '  }',
          ].join('\n'),
          replaceIdx: 1,
        },
        {
          name: 'multi-class-note-over-compact',
          input: ['classDiagram', '  class A', '  class B', '  note over A,B: Shared note'].join(
            '\n'
          ),
          replaceIdx: 3,
        },
        {
          name: 'multi-class-note-over-spaced',
          input: ['classDiagram', '  class A', '  class B', '  note over A, B: Shared note'].join(
            '\n'
          ),
          replaceIdx: 3,
        },
      ];

      for (const tc of replaceLineFixes) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, tc.name);
        expect(diag.suggestion, `Expected suggestion for ${tc.name}`).toBeDefined();

        const lines = tc.input.split('\n');
        lines[tc.replaceIdx] = `  ${diag.suggestion!}`;
        const parsed = await mermaid.parse(lines.join('\n'));
        expect(parsed).toBeTruthy();
      }

      const headerInput = ['classDiagram-v2 TD', '  class Animal'].join('\n');
      const headerErr = await captureParseError(headerInput);
      const headerDiag = assertValidDiagnostic(
        headerErr.diagnostic,
        headerInput,
        'header-direction-fix'
      );
      expect(headerDiag.suggestion).toBe('direction TB');
      const fixedHeaderDiagram = [
        'classDiagram-v2',
        `  ${headerDiag.suggestion!}`,
        '  class Animal',
      ].join('\n');
      expect(await mermaid.parse(fixedHeaderDiagram)).toBeTruthy();

      const unclosedInput = ['classDiagram', '  class User {', '    +int id'].join('\n');
      const unclosedErr = await captureParseError(unclosedInput);
      const unclosedDiag = assertValidDiagnostic(
        unclosedErr.diagnostic,
        unclosedInput,
        'unclosed-brace-fix'
      );
      expect(unclosedDiag.suggestion).toBe('}');
      const fixedUnclosed = `${unclosedInput}\n  ${unclosedDiag.suggestion!}`;
      expect(await mermaid.parse(fixedUnclosed)).toBeTruthy();
    });
  });

  describe('7. False-Positive & D-011 Contract-Lock Regression Matrix', () => {
    it('parses valid classDiagram constructs cleanly with zero regression', async () => {
      const validInput = [
        'classDiagram',
        '  class Service {',
        '    <<interface>>',
        '    +List<String> items',
        '  }',
        '  class Box { +List<String> items }',
        '  class Map~String, List<Order>~ {',
        '    +int size',
        '  }',
        '  class Animal {',
        '    +String name',
        '  }',
        '  <<abstract>> Animal',
        '  Animal : +List<String> tags',
        '  My-Class --> Other-Class',
        '  Repo-Service --> Auto-Save',
        '  note for Map~K, V~ "text"',
        '  note "Can fly"',
        '  Note "1" --> "*" Animal',
        '  Animal <|-- Dog',
        '  A<|--B',
        '  A<-->B',
        '  A<..>B',
        '  class A',
        '  click A call fn(a, b)',
        '  class Foo',
        '  click Foo call bar(List<T>)',
      ].join('\n');

      const result = await mermaid.parse(validInput);
      expect(result).toBeTruthy();
      expect(result.diagramType).toMatch(/class/i);
    });

    it('never false-positives CLASS_UNQUOTED_NOTE on valid capitalized Note relations or colon members on lookback', async () => {
      const lookbackCases: readonly string[] = [
        ['classDiagram', '  Note over Animal "1" --> "*" Dog', '  Animal ::: broken'].join('\n'),
        ['classDiagram', '  Note for Animal "1" --> "*" Dog', '  Animal ::: broken'].join('\n'),
        ['classDiagram', '  Note right of Animal: "Can fly"', '  Animal ::: broken'].join('\n'),
        ['classDiagram', '  Note for Animal: "Can fly"', '  Animal ::: broken'].join('\n'),
      ];

      for (const input of lookbackCases) {
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, 'valid-note-lookback');
        expect(diag.code).not.toBe('CLASS_UNQUOTED_NOTE');
      }
    });

    it('does not misdiagnose HTML/XSS payloads class Bad<img src=x> { and renders XSS-safe SVG in strict mode', async () => {
      const payloads: readonly { name: string; input: string }[] = [
        {
          name: 'malformed-xss-img-src',
          input: ['classDiagram', '  class Bad<img src=x> {'].join('\n'),
        },
        {
          name: 'malformed-xss-script-tag',
          input: ['classDiagram', '  class Bad<script>alert(1)</script> {'].join('\n'),
        },
        {
          name: 'malformed-xss-bold-tag',
          input: ['classDiagram', '  class Bad<b>text</b> {'].join('\n'),
        },
        {
          name: 'malformed-xss-img-onerror',
          input: ['classDiagram', '  class Bad<img src=x onerror=alert(1)> {'].join('\n'),
        },
      ];

      for (const tc of payloads) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, tc.name);

        expect(diag.line).toBe(2);
        expect(diag.code).not.toBe('CLASS_GENERIC_ANGLE_BRACKETS');
        expect(diag.code).not.toBe('CLASS_UNCLOSED_BRACE');

        const container = document.createElement('div');
        document.body.append(container);
        await expect(
          mermaid.render(nextId(`pr2f2-${tc.name}`), tc.input, container)
        ).rejects.toThrow();

        const svgEl = container.querySelector('svg');
        expect(svgEl).not.toBeNull();
        expect(svgEl!.querySelectorAll('img, script, iframe, foreignObject')).toHaveLength(0);
        expect(container.innerHTML).not.toMatch(/<img[\s/>]/i);

        const parsedDoc = new DOMParser().parseFromString(container.innerHTML, 'text/html');
        expect(parsedDoc.querySelectorAll('img, script, iframe, foreignObject')).toHaveLength(0);
        for (const el of [...parsedDoc.querySelectorAll('*')]) {
          for (const attr of [...el.attributes]) {
            expect(attr.name.toLowerCase()).not.toMatch(/^on/);
          }
        }
      }
    });

    it('does not misdiagnose <<->> Animal annotation as CLASS_SINGLE_DASH_ARROW', async () => {
      const sameLineErrInput = ['classDiagram', '  class Animal', '  <<->> Animal :::'].join('\n');
      const sameLineErr = await captureParseError(sameLineErrInput);
      const sameLineDiag = assertValidDiagnostic(
        sameLineErr.diagnostic,
        sameLineErrInput,
        'annotation-dash-same-line'
      );
      expect(sameLineDiag.line).toBe(3);
      expect(sameLineDiag.code).not.toBe('CLASS_SINGLE_DASH_ARROW');

      const lookbackInput = [
        'classDiagram',
        '  class Animal',
        '  <<->> Animal',
        '  Animal ::: broken',
      ].join('\n');
      const lookbackErr = await captureParseError(lookbackInput);
      const lookbackDiag = assertValidDiagnostic(
        lookbackErr.diagnostic,
        lookbackInput,
        'annotation-dash-lookback'
      );
      expect(lookbackDiag.line).toBe(4);
      expect(lookbackDiag.code).not.toBe('CLASS_SINGLE_DASH_ARROW');
    });

    it('does not misfire on arrows/generics/notes inside class bodies, colon labels, click args, or silent-parse lookback lines', async () => {
      // Error inside class body ([*]) right after member containing `->`, `:`, and `<...>`.
      const classBodyErrInput = [
        'classDiagram',
        '  class Mapper {',
        '    +transform(a -> b) : List<Result>',
        '[*]',
        '  }',
      ].join('\n');
      const bodyErr = await captureParseError(classBodyErrInput);
      const bodyDiag = assertValidDiagnostic(
        bodyErr.diagnostic,
        classBodyErrInput,
        'class-body-arrow-colon-non-fp'
      );
      expect(bodyDiag.line).toBe(4);
      expect(bodyDiag.code).not.toBe('CLASS_SINGLE_DASH_ARROW');
      expect(bodyDiag.code).not.toBe('CLASS_GENERIC_ANGLE_BRACKETS');
      expect(bodyDiag.code).not.toBe('CLASS_UNCLOSED_BRACE');

      // Relation label after `:` and single-line class body before an unrelated error on line 3.
      const nonFpLookbackCases: readonly {
        name: string;
        input: string;
        expectedLine: number;
        forbiddenCodes: readonly string[];
      }[] = [
        {
          name: 'relation-colon-label-with-generic-and-arrow',
          input: [
            'classDiagram',
            '  A --> B : returns List<Order> -> ok',
            '  Animal ::: broken',
          ].join('\n'),
          expectedLine: 3,
          forbiddenCodes: ['CLASS_SINGLE_DASH_ARROW', 'CLASS_GENERIC_ANGLE_BRACKETS'],
        },
        {
          name: 'single-line-class-body-with-arrow-and-generic',
          input: [
            'classDiagram',
            '  class Mapper { +fn() -> List<int> }',
            '  Animal ::: broken',
          ].join('\n'),
          expectedLine: 3,
          forbiddenCodes: ['CLASS_SINGLE_DASH_ARROW', 'CLASS_GENERIC_ANGLE_BRACKETS'],
        },
        {
          name: 'click-callback-args-with-generic',
          input: [
            'classDiagram',
            '  class Foo',
            '  click Foo call bar(List<T>)',
            '  Animal ::: broken',
          ].join('\n'),
          expectedLine: 4,
          forbiddenCodes: ['CLASS_GENERIC_ANGLE_BRACKETS'],
        },
        {
          name: 'valid-generic-target-note-lookback',
          input: [
            'classDiagram',
            '  class Map~K, V~',
            '  note for Map~K, V~ "Can fly"',
            '  Animal ::: broken',
          ].join('\n'),
          expectedLine: 4,
          forbiddenCodes: ['CLASS_UNQUOTED_NOTE'],
        },
        {
          name: 'valid-Note-class-relation-lookback',
          input: ['classDiagram', '  Note "1" --> "*" Animal', '  Animal ::: broken'].join('\n'),
          expectedLine: 3,
          forbiddenCodes: ['CLASS_UNQUOTED_NOTE'],
        },
        {
          name: 'silent-parse-capital-Note-lookback',
          input: ['classDiagram', '  Note right of Animal: Can fly', '  Animal ::: broken'].join(
            '\n'
          ),
          expectedLine: 3,
          forbiddenCodes: ['CLASS_UNQUOTED_NOTE'],
        },
        {
          name: 'silent-parse-bare-hyphen-lookback',
          input: ['classDiagram', '  Animal - Dog', '  Animal ::: broken'].join('\n'),
          expectedLine: 3,
          forbiddenCodes: ['CLASS_SINGLE_DASH_ARROW'],
        },
        {
          name: 'class-declaration-dot-o-non-fp',
          input: ['classDiagram', '  class A.o'].join('\n'),
          expectedLine: 2,
          forbiddenCodes: ['CLASS_SINGLE_DASH_ARROW'],
        },
        {
          name: 'header-direction-suffix-lr2-non-fp',
          input: ['classDiagram LR2', '  class Animal'].join('\n'),
          expectedLine: 1,
          forbiddenCodes: ['CLASS_HEADER_DIRECTION'],
        },
      ];

      for (const tc of nonFpLookbackCases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, tc.name);
        expect(diag.line).toBe(tc.expectedLine);
        for (const forbidden of tc.forbiddenCodes) {
          expect(diag.code, `${tc.name} must not emit ${forbidden}`).not.toBe(forbidden);
        }
      }

      // Chained `A--<B->C` must hit CLASS_SINGLE_DASH_ARROW, never CLASS_GENERIC_ANGLE_BRACKETS.
      const chainedInput = ['classDiagram', '  A--<B->C'].join('\n');
      const chainedErr = await captureParseError(chainedInput);
      const chainedDiag = assertValidDiagnostic(
        chainedErr.diagnostic,
        chainedInput,
        'chained-relation-not-generic'
      );
      expect(chainedDiag.code).toBe('CLASS_SINGLE_DASH_ARROW');
      expect(chainedDiag.code).not.toBe('CLASS_GENERIC_ANGLE_BRACKETS');
      expect(chainedDiag.line).toBe(2);
      expect(chainedDiag.column).toBe(8);
      expect(chainedDiag.suggestion).toBe('A--<B-->C');
    });

    it('preserves D-011 byte-identical error.message, error.str, and error.hash across bare vs frontmatter with PR #2F-2 detectors active', async () => {
      const pairs: readonly {
        name: string;
        bodyLine: string;
        expectedCode: string;
        expectedColumn: number;
        expectedSuggestion: string;
      }[] = [
        {
          name: 'generic-angle-brackets',
          bodyLine: '  class List<T> {',
          expectedCode: 'CLASS_GENERIC_ANGLE_BRACKETS',
          expectedColumn: 13,
          expectedSuggestion: 'class List~T~ {',
        },
        {
          name: 'single-dash-arrow',
          bodyLine: '  Animal -> Dog',
          expectedCode: 'CLASS_SINGLE_DASH_ARROW',
          expectedColumn: 10,
          expectedSuggestion: 'Animal --> Dog',
        },
      ];

      for (const pair of pairs) {
        const bareInput = ['classDiagram', pair.bodyLine].join('\n');
        const fmInput = [
          '---',
          'title: D-011 PR2F-2 Lock',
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

        const bareDiag = assertValidDiagnostic(
          bareErr.diagnostic,
          bareInput,
          `d011-bare-${pair.name}`
        );
        const fmDiag = assertValidDiagnostic(fmErr.diagnostic, fmInput, `d011-fm-${pair.name}`);

        expect(bareDiag.code).toBe(pair.expectedCode);
        expect(fmDiag.code).toBe(pair.expectedCode);
        expect(bareDiag.line).toBe(2);
        expect(fmDiag.line).toBe(6);
        expect(bareDiag.column).toBe(pair.expectedColumn);
        expect(fmDiag.column).toBe(pair.expectedColumn);
        expect(bareDiag.suggestion).toBe(pair.expectedSuggestion);
        expect(fmDiag.suggestion).toBe(pair.expectedSuggestion);
      }
    });
  });

  describe('8. classDiagram Chinese Full-Width Punctuation Matrix', () => {
    interface FullwidthClassCase {
      name: string;
      input: string;
      expectedLine: number;
      expectedColumn: number;
      expectedVisualColumn: number;
      expectedToken: string;
      expectedReplacement: string;
      expectedSuggestion: string;
    }

    const fullwidthClassMatrix: readonly FullwidthClassCase[] = [
      {
        name: 'fullwidth-lbrace-on-class-header',
        input: ['classDiagram', '  class 用户｛'].join('\n'),
        expectedLine: 2,
        expectedColumn: 11,
        expectedVisualColumn: 13,
        expectedToken: '｛',
        expectedReplacement: '{',
        expectedSuggestion: 'class 用户{',
      },
      {
        name: 'fullwidth-rbrace-closing-namespace',
        input: ['classDiagram', '  namespace 认证 {', '    class 用户', '  ｝'].join('\n'),
        expectedLine: 4,
        expectedColumn: 3,
        expectedVisualColumn: 3,
        expectedToken: '｝',
        expectedReplacement: '}',
        expectedSuggestion: '}',
      },
      {
        name: 'fullwidth-colon-member-statement',
        input: ['classDiagram', '  Animal ： +String name'].join('\n'),
        expectedLine: 2,
        expectedColumn: 10,
        expectedVisualColumn: 10,
        expectedToken: '：',
        expectedReplacement: ':',
        expectedSuggestion: 'Animal : +String name',
      },
      {
        name: 'fullwidth-smart-quotes-ascii-note-target',
        input: ['classDiagram', '  note for Animal “能飞”'].join('\n'),
        expectedLine: 2,
        expectedColumn: 19,
        expectedVisualColumn: 19,
        expectedToken: '“',
        expectedReplacement: '"',
        expectedSuggestion: 'note for Animal "能飞"',
      },
      {
        name: 'fullwidth-smart-quotes-cjk-note-target-visual-caret',
        input: ['classDiagram', '  note for 动物 “能飞”'].join('\n'),
        expectedLine: 2,
        expectedColumn: 15,
        expectedVisualColumn: 17,
        expectedToken: '“',
        expectedReplacement: '"',
        expectedSuggestion: 'note for 动物 "能飞"',
      },
      {
        name: 'fullwidth-comma-after-style-separator',
        input: ['classDiagram', '  class User:::bad，style'].join('\n'),
        expectedLine: 2,
        expectedColumn: 19,
        expectedVisualColumn: 19,
        expectedToken: '，',
        expectedReplacement: ',',
        expectedSuggestion: 'class User:::bad,style',
      },
      {
        name: 'fullwidth-brackets-on-class-label',
        input: ['classDiagram', '  class 用户【"标签"】'].join('\n'),
        expectedLine: 2,
        expectedColumn: 11,
        expectedVisualColumn: 13,
        expectedToken: '【',
        expectedReplacement: '[',
        expectedSuggestion: 'class 用户["标签"]',
      },
      {
        name: 'fullwidth-lbrace-after-backslash-class-label',
        input: ['classDiagram', '  class Path["C:\\"] ｛'].join('\n'),
        expectedLine: 2,
        expectedColumn: 21,
        expectedVisualColumn: 21,
        expectedToken: '｛',
        expectedReplacement: '{',
        expectedSuggestion: 'class Path["C:\\"] {',
      },
    ];

    for (const item of fullwidthClassMatrix) {
      it(`pinpoints ${item.name} with CJK-aligned caret and ASCII suggestion`, async () => {
        const err = await captureParseError(item.input);
        const diag = assertValidDiagnostic(err.diagnostic, item.input, item.name);

        expect(diag.code).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line).toBe(item.expectedLine);
        expect(diag.column).toBe(item.expectedColumn);
        expect(diag.visualColumn).toBe(item.expectedVisualColumn);
        expect(diag.pointer.indexOf('^')).toBe(item.expectedVisualColumn - 1);

        const expectedIssue = `line ${item.expectedLine}, col ${item.expectedColumn}: full-width '${item.expectedToken}' -> use '${item.expectedReplacement}'`;
        expect(diag.hint).toContain(expectedIssue);
        expect(diag.hint).not.toMatch(/第\s*\d+\s*行第\s*\d+\s*列/);
        expect(diag.suggestion).toBe(item.expectedSuggestion);
        expect(diag.formatted).toContain('Try:');
        expect(diag.formatted).toContain(item.expectedSuggestion);
      });
    }

    it('handles mixed Chinese full-width arrow + colon while skipping class body and post-colon text', async () => {
      const input = [
        'classDiagram',
        '  class 用户 {',
        '    +String 姓名（必填）',
        '  }',
        '  用户 ——> 订单：下单（异步）',
      ].join('\n');

      const err = await captureParseError(input);
      const diag = assertValidDiagnostic(err.diagnostic, input, 'compare-12-class-cjk-fullwidth');

      expect(diag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diag.line).toBe(5);
      expect(diag.column).toBe(6);
      expect(diag.visualColumn).toBe(8);
      expect(diag.pointer.indexOf('^')).toBe(7);

      const hintLines = (diag.hint ?? '').split('\n').map((line) => line.trim());
      expect(hintLines).toContain("line 5, col 6: full-width '——>' -> use '-->'");
      expect(hintLines).toContain("line 5, col 12: full-width '：' -> use ':'");
      expect(diag.hint).not.toContain('（');
      expect(diag.hint).not.toMatch(/第\s*\d+\s*行第\s*\d+\s*列/);

      expect(diag.suggestion).toBe('用户 --> 订单:下单（异步）');
      expect(diag.formatted).toContain('Try:');
      expect(diag.formatted).toContain('用户 --> 订单:下单（异步）');
    });

    it('detects multiple full-width colons and commas across classDef style declarations', async () => {
      const input = ['classDiagram', '  classDef err fill：#f9f，stroke：#333'].join('\n');
      const err = await captureParseError(input);
      const diag = assertValidDiagnostic(err.diagnostic, input, 'classdef-fullwidth-multi');

      expect(diag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diag.line).toBe(2);
      expect(diag.column).toBe(20);
      expect(diag.visualColumn).toBe(20);

      const hintLines = (diag.hint ?? '').split('\n').map((line) => line.trim());
      expect(hintLines).toContain("line 2, col 20: full-width '：' -> use ':'");
      expect(hintLines).toContain("line 2, col 25: full-width '，' -> use ','");
      expect(hintLines).toContain("line 2, col 32: full-width '：' -> use ':'");
      expect(diag.suggestion).toBe('classDef err fill:#f9f,stroke:#333');
      expect(diag.formatted).toContain('Try:');
    });

    it('routes full-width closing brace inside an open class body to CLASS_UNCLOSED_BRACE instead of FULLWIDTH_PUNCTUATION', async () => {
      const input = ['classDiagram', '  class 用户 {', '    +String 姓名', '  ｝'].join('\n');
      const err = await captureParseError(input);
      expect(err.hash?.token).toBe('EOF_IN_STRUCT');
      const diag = assertValidDiagnostic(err.diagnostic, input, 'class-body-fullwidth-rbrace');

      expect(diag.code).toBe('CLASS_UNCLOSED_BRACE');
      expect(diag.code).not.toBe('FULLWIDTH_PUNCTUATION');
      expect(diag.line).toBe(2);
      expect(diag.column).toBe(3);
      expect(diag.visualColumn).toBe(3);
      expect(diag.suggestion).toBe('}');
      expect(diag.formatted).toContain('Try:');
    });

    it('has zero false positives on Chinese full-width punctuation inside class bodies, accDescr, quotes, backticks, generics, labels, and click args', async () => {
      // Unmatched `Animal ::: broken` ensures both neighborhood and wider-body full-width scans run.
      const exemptCases: readonly { name: string; input: string; expectedLine: number }[] = [
        {
          name: 'multiline-class-body-cjk-parens',
          input: ['classDiagram', '  class 用户 {', '    +String 名称（中文）', '[*]', '  }'].join(
            '\n'
          ),
          expectedLine: 4,
        },
        {
          name: 'multiline-class-body-body-scan',
          input: [
            'classDiagram',
            '  class 用户 {',
            '    +String 名称（中文）',
            '  }',
            '  Animal ::: broken',
          ].join('\n'),
          expectedLine: 5,
        },
        {
          name: 'single-line-class-body-cjk-parens',
          input: [
            'classDiagram',
            '  class 用户 { +String 名称（中文） }',
            '  Animal ::: broken',
          ].join('\n'),
          expectedLine: 3,
        },
        {
          name: 'single-line-namespace-class-body-cjk-parens',
          input: [
            'classDiagram',
            '  namespace 认证 { class 用户 { +String 姓名（必填） } }',
            '  Animal ::: broken',
          ].join('\n'),
          expectedLine: 3,
        },
        {
          name: 'multiline-accdescr-cjk-punctuation',
          input: [
            'classDiagram',
            '  accDescr {',
            '    模型描述：用户（核心）',
            '  }',
            '  Animal ::: broken',
          ].join('\n'),
          expectedLine: 5,
        },
        {
          name: 'double-quoted-string-cjk-punctuation',
          input: ['classDiagram', '  note "说明：仅限测试（中文）"', '  Animal ::: broken'].join(
            '\n'
          ),
          expectedLine: 3,
        },
        {
          name: 'backtick-class-name-cjk-punctuation',
          input: ['classDiagram', '  class `订单（主表）`', '  Animal ::: broken'].join('\n'),
          expectedLine: 3,
        },
        {
          name: 'generic-tilde-cjk-comma',
          input: ['classDiagram', '  class Map~键，值~', '  Animal ::: broken'].join('\n'),
          expectedLine: 3,
        },
        {
          name: 'post-colon-relation-label-cjk-parens',
          input: ['classDiagram', '  用户 --> 订单 : 下单（异步）', '  Animal ::: broken'].join(
            '\n'
          ),
          expectedLine: 3,
        },
        {
          name: 'post-colon-member-statement-cjk-parens',
          input: ['classDiagram', '  Animal : +String 名称（中文）', '  Animal ::: broken'].join(
            '\n'
          ),
          expectedLine: 3,
        },
        {
          name: 'click-callback-args-cjk-parens',
          input: [
            'classDiagram',
            '  class 用户',
            '  click 用户 call show(用户（一）)',
            '  Animal ::: broken',
          ].join('\n'),
          expectedLine: 4,
        },
      ];

      for (const tc of exemptCases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, tc.name);

        expect(diag.line).toBe(tc.expectedLine);
        expect(diag.code, `${tc.name} must not emit FULLWIDTH_PUNCTUATION`).not.toBe(
          'FULLWIDTH_PUNCTUATION'
        );
      }
    });
  });

  describe('9. 50KB Adversarial O(N) Performance Probes for classDiagram Detectors', () => {
    it('processes 50KB adversarial classDiagram inputs in <100ms with bounded hint and suggestion', () => {
      // Warm up JIT once.
      buildErrorDiagnostic(new Error('Parse error on line 2:'), 'classDiagram\n  class List<T> {', {
        diagramType: 'classDiagram',
      });

      const nsBlock = '  namespace N {\n    class C {\n      +int x\n    }\n';
      const nestedNsRaw = `classDiagram\n${nsBlock.repeat(1_100)}  A --> B`;
      const nestedNsErrorLine = nestedNsRaw.split('\n').length;

      const probes: readonly {
        name: string;
        raw: string;
        errorLine: number;
        expectedCode?: string;
      }[] = [
        {
          name: '50kb-unclosed-angle-chain',
          raw: `classDiagram\n  class A${'<'.repeat(50_000)}`,
          errorLine: 2,
        },
        {
          name: '50kb-nested-generic-chain',
          raw: `classDiagram\n  class ${'a<'.repeat(17_000)}T${'>'.repeat(17_000)}`,
          errorLine: 2,
          expectedCode: 'CLASS_GENERIC_ANGLE_BRACKETS',
        },
        {
          name: '50kb-hyphenated-arrow-chain',
          raw: `classDiagram\n  ${'a-'.repeat(25_000)} -> B`,
          errorLine: 2,
          expectedCode: 'CLASS_SINGLE_DASH_ARROW',
        },
        {
          name: '50kb-nested-namespace-blocks',
          raw: nestedNsRaw,
          errorLine: nestedNsErrorLine,
          expectedCode: 'CLASS_NAMESPACE_RELATION',
        },
        {
          name: '50kb-fullwidth-burst',
          raw: `classDiagram\n  ${'（'.repeat(50_000)}`,
          errorLine: 2,
          expectedCode: 'FULLWIDTH_PUNCTUATION',
        },
        {
          name: '50kb-unquoted-note-target',
          raw: `classDiagram\n  note for ${'a'.repeat(50_000)} Can fly`,
          errorLine: 2,
          expectedCode: 'CLASS_UNQUOTED_NOTE',
        },
        {
          name: '50kb-unclosed-click-call-parens',
          raw: `classDiagram\n  click 用户 call ${'('.repeat(50_000)}`,
          errorLine: 2,
        },
        {
          name: '50kb-repeated-click-call-unclosed-parens',
          raw: `classDiagram\n  click 用户 ${'call ('.repeat(8_400)}`,
          errorLine: 2,
        },
      ];

      for (const probe of probes) {
        expect(probe.raw.length, `${probe.name} should be >= 50KB`).toBeGreaterThanOrEqual(50_000);

        const started = performance.now();
        const diag = buildErrorDiagnostic(
          new Error(`Parse error on line ${probe.errorLine}:`),
          probe.raw,
          { diagramType: 'classDiagram' }
        );
        const elapsedMs = performance.now() - started;

        expect(Number.isFinite(diag.line), `Invalid line for ${probe.name}`).toBe(true);
        expect(diag.line).toBeGreaterThanOrEqual(1);
        if (probe.expectedCode) {
          expect(diag.code, `Unexpected code for ${probe.name}`).toBe(probe.expectedCode);
        }
        expect(
          (diag.hint ?? '').length,
          `Unbounded hint length for ${probe.name}`
        ).toBeLessThanOrEqual(500);
        expect(
          (diag.suggestion ?? '').length,
          `Unbounded suggestion length for ${probe.name}`
        ).toBeLessThanOrEqual(160);
        expect(elapsedMs, `Exceeded 100ms budget for ${probe.name}`).toBeLessThan(100);
      }
    });
  });
});
