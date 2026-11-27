// cspell:ignore flwchart fullwidth langium sequencediagram
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import errorDiagram from '../diagrams/error/errorDiagram.js';
import { wrapErrorMessage } from '../diagrams/error/errorRenderer.js';
import type { DiagnosticError, MermaidErrorDiagnostic } from '../errorDiagnostics.js';
import {
  buildErrorDiagnostic,
  formatErrorDiagnostic,
  getVisualColumnWidth,
} from '../errorDiagnostics.js';
import mermaid from '../mermaid.js';
import { mermaidAPI } from '../mermaidAPI.js';
import { getErrorMessage, isDetailedError } from '../utils.js';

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

function hasDisallowedXmlControlChar(text: string): boolean {
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (
      (code >= 0x00 && code <= 0x08) ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f)
    ) {
      return true;
    }
  }
  return false;
}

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

function assertJisonHashContract(hash: JisonHashLike | undefined, isParseError: boolean): void {
  expect(hash).toBeDefined();
  expect(typeof hash!.text).toBe('string');
  expect(typeof hash!.line).toBe('number');
  if (isParseError) {
    expect(typeof hash!.token).toBe('string');
    expect(Array.isArray(hash!.expected)).toBe(true);
    expect(hash!.loc).toBeDefined();
    expect(typeof hash!.loc!.first_line).toBe('number');
    expect(typeof hash!.loc!.last_line).toBe('number');
    expect(typeof hash!.loc!.first_column).toBe('number');
    expect(typeof hash!.loc!.last_column).toBe('number');
  } else {
    expect(hash!.token === null || typeof hash!.token === 'string').toBe(true);
  }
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

describe('PR #2A Error Diagnostics Infrastructure & Downstream Contract Lock', () => {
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

  describe('1. D-011 Downstream Compatibility Contract-Lock Suite', () => {
    it('keeps Jison parse error, lexical error, and UnknownDiagramError fields intact with additive diagnostic', async () => {
      // 1. Jison parse error
      const parseInput = 'flowchart TD\n  A -> B';
      const parseErr = await captureParseError(parseInput);
      expect(parseErr.message).toMatch(/^Parse error on line 2:/);
      if ('str' in parseErr && parseErr.str !== undefined) {
        expect(parseErr.str).toBe(parseErr.message);
      }
      assertJisonHashContract(parseErr.hash, true);
      const parseDiag = assertValidDiagnostic(parseErr.diagnostic, parseInput, 'jison-parse-lock');
      expect(parseDiag.line).toBe(2);

      // 2. Jison lexical error
      const lexInput = 'flowchart TD\n  用户A【登录】';
      const lexErr = await captureParseError(lexInput);
      expect(lexErr.message).toMatch(/^Lexical error on line 2\./);
      assertJisonHashContract(lexErr.hash, false);
      const lexDiag = assertValidDiagnostic(lexErr.diagnostic, lexInput, 'jison-lex-lock');
      expect(lexDiag.line).toBe(2);

      // 3. UnknownDiagramError (both close typo and unrelated text)
      const typoInput = 'flwchart TD\n  A --> B';
      const typoErr = await captureParseError(typoInput);
      expect(typoErr.name).toBe('UnknownDiagramError');
      expect(typoErr.message).toBe(
        `No diagram type detected matching given configuration for text: ${typoInput}`
      );
      const typoDiag = assertValidDiagnostic(typoErr.diagnostic, typoInput, 'unknown-typo-lock');
      expect(typoDiag.line).toBe(1);
      expect(typoDiag.code).toBe('UNKNOWN_DIAGRAM_TYPO');
      expect(typoDiag.hint).toMatch(/flowchart/i);

      const unknownInput = 'this is not a mermaid diagram definition';
      const unknownErr = await captureParseError(unknownInput);
      expect(unknownErr.name).toBe('UnknownDiagramError');
      expect(unknownErr.message).toBe(
        `No diagram type detected matching given configuration for text: ${unknownInput}`
      );
      const unknownDiag = assertValidDiagnostic(
        unknownErr.diagnostic,
        unknownInput,
        'unknown-plain-lock'
      );
      expect(unknownDiag.line).toBe(1);
    });

    it('keeps frontmatter-prefixed error.message and error.hash byte-identical to bare diagram while shifting error.diagnostic.line', async () => {
      const bareInput = ['flowchart TD', '  A -> B'].join('\n');
      const frontmatterInput = [
        '---',
        'title: Contract Lock',
        '---',
        'flowchart TD',
        '  A -> B',
      ].join('\n');

      const bareErr = await captureParseError(bareInput);
      const fmErr = await captureParseError(frontmatterInput);

      expect(fmErr.message).toBe(bareErr.message);
      expect(fmErr.str).toBe(bareErr.str);
      expect(fmErr.hash).toEqual(bareErr.hash);

      const bareDiag = assertValidDiagnostic(bareErr.diagnostic, bareInput, 'bare-lock');
      const fmDiag = assertValidDiagnostic(fmErr.diagnostic, frontmatterInput, 'frontmatter-lock');
      expect(bareDiag.line).toBe(2);
      expect(fmDiag.line).toBe(5);
      expect(fmDiag.sourceLine).toBe('  A -> B');
    });

    it('preserves mermaid.parseError(err, hash) callback contract across mermaid.parse and mermaid.render', async () => {
      const originalParseError = mermaid.parseError;
      const calls: { err: unknown; hash: unknown }[] = [];

      mermaid.setParseErrorHandler((err: unknown, hash: unknown) => {
        calls.push({ err, hash });
      });

      try {
        const input = ['---', 'title: Editor Hook', '---', 'flowchart TD', '  A -> B'].join('\n');

        // 1. mermaid.parse triggers parseError with original error/hash + additive diagnostic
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
        assertJisonHashContract(
          (calls[0].hash as JisonHashLike | undefined) ?? parseErrObj.hash,
          true
        );
        expect(parseErrObj.diagnostic?.line).toBe(5);

        // 2. mermaid.render triggers parseError with original error/hash + additive diagnostic
        const container = document.createElement('div');
        document.body.append(container);
        let renderCaught: JisonDiagnosticError | undefined;
        try {
          await mermaid.render(nextId('pr2a-callback'), input, container);
        } catch (error) {
          renderCaught = error as JisonDiagnosticError;
        }
        expect(renderCaught).toBeInstanceOf(Error);
        expect(calls).toHaveLength(2);
        expect(calls[1].err).toBe(renderCaught);
        const renderErrObj = calls[1].err as JisonDiagnosticError;
        expect(renderErrObj.message).toMatch(/^Parse error on line 2:/);
        assertJisonHashContract(
          (calls[1].hash as JisonHashLike | undefined) ?? renderErrObj.hash,
          true
        );
        expect(renderErrObj.diagnostic?.line).toBe(5);
      } finally {
        mermaid.parseError = originalParseError;
      }
    });
  });

  describe('2. Line/Column Mapping, Frontmatter & Header Infrastructure', () => {
    it('maps CRLF frontmatter + leading blanks + comments + init directive to exact raw line on error.diagnostic', async () => {
      const crlfDiagram = [
        '---',
        'title: Order Pipeline',
        'config:',
        '  theme: default',
        '---',
        '',
        '%%{init: {"flowchart": {"curve": "linear"}}}%%',
        '%% comment line 8',
        '%% comment line 9',
        'flowchart TD',
        '  Start[Receive] --> Check[Validate]',
        '  Check -> Finish[Done]',
      ].join('\r\n');

      const err = await captureParseError(crlfDiagram);
      const diag = assertValidDiagnostic(err.diagnostic, crlfDiagram, 'crlf-offset-shift');

      expect(diag.line).toBe(12);
      expect(diag.sourceLine).toBe('  Check -> Finish[Done]');
      expect(diag.sourceLine).not.toContain('\r');
      // Original Jison error.message remains unchanged (post-preprocess line 3).
      expect(err.message).toContain('Parse error on line 3');
    });

    it('maps exact raw line when 8 blank lines precede a mid-diagram %% comment above an error', async () => {
      const midBlankDiagram = [
        'flowchart TD',
        '  A[Start] --> B[Next]',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '  %% mid-diagram comment after 8 blank lines',
        '  B -> C[Done]',
      ].join('\n');

      const err = await captureParseError(midBlankDiagram);
      const diag = assertValidDiagnostic(err.diagnostic, midBlankDiagram, 'mid-blank-comment');

      expect(diag.line).toBe(12);
      expect(diag.sourceLine).toBe('  B -> C[Done]');
    });

    it('maps multi-line %%{init}%% directives and %% comments without frontmatter to exact raw line', async () => {
      const directiveDiagram = [
        '',
        '%%{init: {',
        '  "theme": "forest"',
        '}}%%',
        '%% leading comment',
        'flowchart LR',
        '  Alpha -> Beta',
      ].join('\n');

      const err = await captureParseError(directiveDiagram);
      const diag = assertValidDiagnostic(err.diagnostic, directiveDiagram, 'directive-offset');

      expect(diag.line).toBe(7);
      expect(diag.sourceLine).toBe('  Alpha -> Beta');
      expect(err.message).toContain('Parse error on line 2');
    });

    it('reports FRONTMATTER_INVALID_YAML with exact raw line/column on tab indentation and bad YAML mapping', async () => {
      const tabYaml = ['---', 'config:', '\ttheme: dark', '---', 'flowchart TD', '  A --> B'].join(
        '\n'
      );
      const tabErr = await captureParseError(tabYaml);
      const tabDiag = assertValidDiagnostic(tabErr.diagnostic, tabYaml, 'frontmatter-tab');
      expect(tabDiag.code).toBe('FRONTMATTER_INVALID_YAML');
      expect(tabDiag.line).toBe(3);
      expect(tabDiag.column).toBe(1);
      expect(tabDiag.sourceLine).toBe('\ttheme: dark');
      expect(tabDiag.hint).toMatch(/yaml|frontmatter|indent|tab|space/i);
      expect(tabDiag.suggestion).toBe('  theme: dark');
      expect(tabDiag.formatted).toContain('Try:');
      expect(tabDiag.formatted).toContain('  theme: dark');

      const badMapping = [
        '---',
        'config:',
        '  theme: default',
        '   logLevel: 1',
        '---',
        'flowchart TD',
        '  A --> B',
      ].join('\n');
      const mapErr = await captureParseError(badMapping);
      const mapDiag = assertValidDiagnostic(mapErr.diagnostic, badMapping, 'frontmatter-mapping');
      expect(mapDiag.code).toBe('FRONTMATTER_INVALID_YAML');
      expect(mapDiag.line).toBe(4);
      expect(mapDiag.sourceLine).toBe('   logLevel: 1');
      expect(mapDiag.hint).toMatch(/yaml|frontmatter|indent|space/i);
    });

    it('reports FRONTMATTER_UNCLOSED when leading --- has no closing --- fence', async () => {
      const unclosed = ['---', 'title: Release Plan', 'flowchart TD', '  A --> B'].join('\n');
      const err = await captureParseError(unclosed);
      const diag = assertValidDiagnostic(err.diagnostic, unclosed, 'frontmatter-unclosed');

      expect(diag.code).toBe('FRONTMATTER_UNCLOSED');
      expect(diag.line).toBe(1);
      expect(diag.sourceLine).toBe('---');
      expect(diag.hint).toMatch(/frontmatter|---|closing|close/i);
    });

    it('reports UNKNOWN_DIAGRAM_TYPO and HEADER_CASE_MISMATCH without misleading hints on unrelated text', async () => {
      const typoInput = ['flwchart TD', '  A --> B'].join('\n');
      const typoErr = await captureParseError(typoInput);
      const typoDiag = assertValidDiagnostic(typoErr.diagnostic, typoInput, 'header-typo');
      expect(typoDiag.code).toBe('UNKNOWN_DIAGRAM_TYPO');
      expect(typoDiag.line).toBe(1);
      expect(typoDiag.hint).toMatch(/flowchart/i);
      expect(typoDiag.suggestion).toBe('flowchart TD');
      expect(typoDiag.formatted).toContain('Try:');
      expect(typoDiag.formatted).toContain('flowchart TD');

      const caseInput = ['sequencediagram', '  Alice->>Bob: Hi'].join('\n');
      const caseErr = await captureParseError(caseInput);
      const caseDiag = assertValidDiagnostic(caseErr.diagnostic, caseInput, 'header-case');
      expect(caseDiag.code).toBe('HEADER_CASE_MISMATCH');
      expect(caseDiag.line).toBe(1);
      expect(caseDiag.hint).toContain('sequenceDiagram');
      expect(caseDiag.suggestion).toBe('sequenceDiagram');
      expect(caseDiag.formatted).toContain('Try:');
      expect(caseDiag.formatted).toContain('sequenceDiagram');

      const unrelatedInput = ['thor TD', '  A --> B'].join('\n');
      const unrelatedErr = await captureParseError(unrelatedInput);
      expect(unrelatedErr.name).toBe('UnknownDiagramError');
      expect(unrelatedErr.message).toBe(
        `No diagram type detected matching given configuration for text: ${unrelatedInput}`
      );
      const unrelatedDiag = assertValidDiagnostic(
        unrelatedErr.diagnostic,
        unrelatedInput,
        'header-unrelated'
      );
      expect(unrelatedDiag.code).not.toBe('UNKNOWN_DIAGRAM_TYPO');
      expect(unrelatedDiag.code).not.toBe('HEADER_CASE_MISMATCH');
      expect(unrelatedDiag.hint ?? '').not.toMatch(/did you mean/i);
    });

    it('computes visual column width accurately for ASCII, CJK/fullwidth, and emoji', () => {
      expect(getVisualColumnWidth('')).toBe(0);
      expect(getVisualColumnWidth('flowchart')).toBe(9);
      expect(getVisualColumnWidth('  用户A')).toBe(7);
      expect(getVisualColumnWidth('【】（）：；')).toBe(12);
      expect(getVisualColumnWidth('日本語テスト')).toBe(12);
      // Emoji keeps width 1 to stay aligned with errorRenderer.spec.ts code-point wrap contract.
      expect(getVisualColumnWidth('\u{1F600}a')).toBe(2);
    });

    it('builds and formats diagnostics cleanly from Jison DetailedError, Error, and unknown throwables', () => {
      const jisonLike = {
        str: 'Parse error on line 2:\n  用户A【登录】\n-----^',
        hash: {
          text: '【',
          token: 'INVALID',
          line: 1,
          loc: { first_line: 2, last_line: 2, first_column: 5, last_column: 6 },
        },
      };
      const raw = 'flowchart TD\n  用户A【登录】 --> B';
      const diag = buildErrorDiagnostic(jisonLike, raw, { diagramType: 'flowchart-v2' });

      expect(diag.line).toBe(2);
      expect(diag.column).toBe(6);
      expect(diag.visualColumn).toBe(8);
      expect(diag.sourceLine).toBe('  用户A【登录】 --> B');
      expect(diag.pointer.indexOf('^')).toBe(7);

      const formatted = formatErrorDiagnostic(diag);
      expect(formatted).toMatch(/line\s+2\b/i);
      expect(formatted).toContain('  用户A【登录】 --> B');
      expect(formatted).toContain('^');

      const fromString = buildErrorDiagnostic('Unexpected failure', 'flowchart TD\n  A --> B');
      expect(fromString.line).toBeGreaterThanOrEqual(1);
      expect(fromString.message).toContain('Unexpected failure');
      expect(fromString.formatted).not.toContain('[object Object]');
    });

    it('guards against Langium -1/NaN EOF sentinels and 50KB unknown-token DoS inputs', async () => {
      const langiumError = {
        result: {
          parserErrors: [
            {
              message: 'Unexpected EOF',
              token: { startLine: -1, startColumn: Number.NaN },
            },
          ],
        },
      };
      const langiumDiag = buildErrorDiagnostic(langiumError, 'flowchart TD\n  A --> B');
      expect(Number.isFinite(langiumDiag.line)).toBe(true);
      expect(Number.isFinite(langiumDiag.column)).toBe(true);
      expect(Number.isFinite(langiumDiag.visualColumn)).toBe(true);
      expect(langiumDiag.line).toBeGreaterThanOrEqual(1);
      expect(langiumDiag.column).toBeGreaterThanOrEqual(1);
      expect(langiumDiag.visualColumn).toBeGreaterThanOrEqual(1);

      await captureParseError('unknownToken');
      const giantUnknown = 'a'.repeat(50_000);
      const started = performance.now();
      const giantErr = await captureParseError(giantUnknown);
      const elapsedMs = performance.now() - started;

      expect(elapsedMs).toBeLessThan(50);
      expect(giantErr.diagnostic?.code).toBe('UNKNOWN_DIAGRAM');
      expect((giantErr.diagnostic?.hint ?? '').length).toBeLessThan(300);
    });
  });

  describe('3. utils.ts Error Guards (isDetailedError & getErrorMessage)', () => {
    it('returns false safely from isDetailedError on primitives, null, and undefined without throwing', () => {
      expect(isDetailedError(null)).toBe(false);
      expect(isDetailedError(undefined)).toBe(false);
      expect(isDetailedError('boom')).toBe(false);
      expect(isDetailedError(42)).toBe(false);
      expect(isDetailedError(true)).toBe(false);
      expect(isDetailedError({})).toBe(false);
      expect(isDetailedError({ str: 'Parse error', hash: {} })).toBe(true);
    });

    it('extracts DetailedError.str in getErrorMessage instead of returning "[object Object]"', () => {
      expect(getErrorMessage({ str: 'Custom parser failure', hash: {} })).toBe(
        'Custom parser failure'
      );
      expect(getErrorMessage(new Error('Standard error'))).toBe('Standard error');
      expect(getErrorMessage('raw message')).toBe('raw message');
      expect(typeof getErrorMessage(null)).toBe('string');
    });
  });

  describe('4. SVG errorRenderer Visual Diagnostics, Strict XSS Safety & CJK Wrapping', () => {
    it('renders safe SVG diagnostic <text> with zero HTML/script injection on XSS-bearing syntax errors', async () => {
      const container = document.createElement('div');
      document.body.append(container);

      const xssBrokenDiagram = [
        'flowchart TD',
        '  A[<img src=x onerror=alert(1)><script>alert(2)</script> -> B',
      ].join('\n');

      let caught: DiagnosticError | undefined;
      try {
        await mermaidAPI.render(nextId('pr2a-xss-err'), xssBrokenDiagram, container);
      } catch (error) {
        caught = error as DiagnosticError;
      }

      expect(caught).toBeInstanceOf(Error);
      expect(caught?.diagnostic?.line).toBe(2);

      const svgEl = container.querySelector('svg');
      expect(svgEl).not.toBeNull();
      expect(svgEl!.querySelectorAll('img, script, iframe, foreignObject')).toHaveLength(0);

      for (const el of [...svgEl!.querySelectorAll('*')]) {
        for (const attr of [...el.attributes]) {
          expect(attr.name.toLowerCase()).not.toMatch(/^on/);
        }
      }

      expect(container.innerHTML).not.toMatch(/<img[\s/>]/i);
      expect(container.innerHTML).not.toMatch(/<script[\s/>]/i);

      const parsedDoc = new DOMParser().parseFromString(container.innerHTML, 'text/html');
      expect(parsedDoc.querySelectorAll('img, script, iframe, foreignObject')).toHaveLength(0);
      for (const el of [...parsedDoc.querySelectorAll('*')]) {
        for (const attr of [...el.attributes]) {
          expect(attr.name.toLowerCase()).not.toMatch(/^on/);
        }
      }

      const textContents = [...svgEl!.querySelectorAll('text')]
        .map((node) => node.textContent ?? '')
        .join('\n');
      expect(textContents).toContain('Syntax error in text');
      expect(textContents).toMatch(/line\s*2|parse error|syntax error/i);
    });

    it('renders Try: suggestion safely via SVG <text> with zero XSS even when suggestion carries HTML payloads', async () => {
      const container = document.createElement('div');
      document.body.append(container);

      const benignBad = ['flowchart TD', '  A[Start] -> B[End]'].join('\n');
      await expect(
        mermaidAPI.render(nextId('pr2a-try-box'), benignBad, container)
      ).rejects.toThrow();

      const benignSvg = container.querySelector('svg');
      expect(benignSvg).not.toBeNull();
      const benignTexts = [...benignSvg!.querySelectorAll('text')]
        .map((node) => node.textContent ?? '')
        .join('\n');
      expect(benignTexts).toContain('Try:');
      expect(benignTexts).toContain('A[Start] --> B[End]');

      const xssContainer = document.createElement('div');
      document.body.append(xssContainer);
      const xssQuoteBad = [
        'flowchart TD',
        '  A["<img src=x onerror=alert(1)><script>alert(2)</script>] --> B',
      ].join('\n');

      let caught: DiagnosticError | undefined;
      try {
        await mermaidAPI.render(nextId('pr2a-xss-try-box'), xssQuoteBad, xssContainer);
      } catch (error) {
        caught = error as DiagnosticError;
      }

      expect(caught).toBeInstanceOf(Error);
      expect(caught?.diagnostic?.suggestion).toContain('<img src=x onerror=alert(1)>');

      const xssSvg = xssContainer.querySelector('svg');
      expect(xssSvg).not.toBeNull();
      expect(xssSvg!.querySelectorAll('img, script, iframe, foreignObject')).toHaveLength(0);
      expect(xssContainer.innerHTML).not.toMatch(/<img[\s/>]/i);
      expect(xssContainer.innerHTML).not.toMatch(/<script[\s/>]/i);

      const parsedDoc = new DOMParser().parseFromString(xssContainer.innerHTML, 'text/html');
      expect(parsedDoc.querySelectorAll('img, script, iframe, foreignObject')).toHaveLength(0);
      for (const el of [...parsedDoc.querySelectorAll('*')]) {
        for (const attr of [...el.attributes]) {
          expect(attr.name.toLowerCase()).not.toMatch(/^on/);
        }
      }

      const xssTexts = [...xssSvg!.querySelectorAll('text')]
        .map((node) => node.textContent ?? '')
        .join('\n');
      expect(xssTexts).toContain('Try:');
    });

    it('strips non-printable XML 1.0 control characters from malformed lines before SVG error rendering', async () => {
      const container = document.createElement('div');
      document.body.append(container);

      const controlCharDiagram = 'flowchart TD\n  A\u0000\u0007\u0008\u001B -> B';

      await expect(
        mermaidAPI.render(nextId('pr2a-ctrl-err'), controlCharDiagram, container)
      ).rejects.toThrow();

      const svgEl = container.querySelector('svg');
      expect(svgEl).not.toBeNull();
      expect(hasDisallowedXmlControlChar(container.innerHTML)).toBe(false);

      for (const node of [...svgEl!.querySelectorAll('text')]) {
        expect(hasDisallowedXmlControlChar(node.textContent ?? '')).toBe(false);
      }
    });

    it('wraps wide CJK diagnostic hints within visual-width budget while preserving emoji width-1 contract', () => {
      const longCjkHint =
        '语法错误：检测到全角中文标点符号【】（）导致流程图解析失败，请将全角括号替换为标准半角字符或使用双引号包裹节点标签。'.repeat(
          2
        );
      const wrappedCjk = wrapErrorMessage(longCjkHint);
      expect(wrappedCjk.length).toBeGreaterThan(1);
      expect(wrappedCjk.length).toBeLessThanOrEqual(4);
      for (const line of wrappedCjk) {
        expect(getVisualColumnWidth(line)).toBeLessThanOrEqual(75);
      }

      const emoji = '\u{1F600}';
      expect(wrapErrorMessage(emoji.repeat(80))).toEqual([emoji.repeat(75), emoji.repeat(5)]);
    });

    it('clears errorDiagram.db message and diagnostic after failed render to prevent cross-render leaks', async () => {
      const container = document.createElement('div');
      document.body.append(container);

      await expect(
        mermaidAPI.render(nextId('pr2a-stale-db'), 'flowchart TD\n  A -> B', container)
      ).rejects.toThrow();

      expect(errorDiagram.db.getErrorDiagnostic?.()).toBeUndefined();
      expect(errorDiagram.db.getErrorMessage?.()).toBeUndefined();
    });
  });
});
