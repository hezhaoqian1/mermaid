// cspell:ignore accdescr acctitle backtick backticked classdef erd erdiagram fullwidth intid jison lookback paren relspec unprefixed unquoted varchar
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import type {
  DiagnosticError,
  ErDiagramBlockEntry,
  ErDiagramLineContext,
  ErDiagramStructure,
  InlineEntityBlockSpan,
  MermaidErrorDiagnostic,
} from '../errorDiagnostics.js';
import {
  buildErrorDiagnostic,
  findInlineEntityBlockSpan,
  getVisualColumnWidth,
  isErDiagram,
  scanErDiagramStructure,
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

describe('PR #2G-1 erDiagram Diagnostics Infrastructure & Crow-Foot-Safe Block Scanner', () => {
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

  describe('1. D-011 Downstream Compatibility Contract Lock for erDiagram', () => {
    it('keeps Jison message, str, and hash byte-identical across bare vs frontmatter erDiagram', async () => {
      interface ErContractCase {
        name: string;
        bodyLines: readonly string[];
        expectedBareLine: number;
        expectedFmLine: number;
        expectedSourceLine: string;
      }

      const cases: readonly ErContractCase[] = [
        {
          name: 'missing-role',
          bodyLines: ['  CUSTOMER ||--o{ ORDER'],
          expectedBareLine: 2,
          expectedFmLine: 6,
          expectedSourceLine: '  CUSTOMER ||--o{ ORDER',
        },
        {
          name: 'space-separated-keys',
          bodyLines: ['  CUSTOMER {', '    int id PK FK', '  }'],
          expectedBareLine: 3,
          expectedFmLine: 7,
          expectedSourceLine: '    int id PK FK',
        },
        {
          name: 'invalid-arrow',
          bodyLines: ['  ORDER --> LINE_ITEM : contains'],
          expectedBareLine: 2,
          expectedFmLine: 6,
          expectedSourceLine: '  ORDER --> LINE_ITEM : contains',
        },
      ];

      for (const testCase of cases) {
        const bareInput = ['erDiagram', ...testCase.bodyLines].join('\n');
        const fmInput = [
          '---',
          'title: E-Commerce Schema',
          '---',
          '%% comment line 4',
          'erDiagram',
          ...testCase.bodyLines,
        ].join('\n');

        const bareErr = await captureParseError(bareInput);
        const fmErr = await captureParseError(fmInput);

        expect(bareErr.message).toMatch(
          new RegExp(`^Parse error on line ${testCase.expectedBareLine}:`)
        );
        expect(fmErr.message).toBe(bareErr.message);
        expect(fmErr.str).toBe(bareErr.str);
        expect(fmErr.hash).toEqual(bareErr.hash);
        assertJisonHashContract(bareErr.hash);

        const bareDiag = assertValidDiagnostic(
          bareErr.diagnostic,
          bareInput,
          `bare-${testCase.name}`
        );
        const fmDiag = assertValidDiagnostic(fmErr.diagnostic, fmInput, `fm-${testCase.name}`);
        expect(bareDiag.line).toBe(testCase.expectedBareLine);
        expect(fmDiag.line).toBe(testCase.expectedFmLine);
        expect(fmDiag.column).toBe(bareDiag.column);
        expect(fmDiag.visualColumn).toBe(bareDiag.visualColumn);
        expect(fmDiag.sourceLine).toBe(testCase.expectedSourceLine);
      }
    });

    it('preserves mermaid.parseError(err, hash) across mermaid.parse and mermaid.render', async () => {
      const originalParseError = mermaid.parseError;
      const calls: { err: unknown; hash: unknown }[] = [];

      mermaid.setParseErrorHandler((err: unknown, hash: unknown) => {
        calls.push({ err, hash });
      });

      try {
        const input = [
          '---',
          'title: ER Hook',
          '---',
          'erDiagram',
          '  ORDER --> LINE_ITEM : contains',
        ].join('\n');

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
        expect(parseErrObj.diagnostic?.sourceLine).toBe('  ORDER --> LINE_ITEM : contains');

        const container = document.createElement('div');
        document.body.append(container);
        let renderCaught: JisonDiagnosticError | undefined;
        try {
          await mermaid.render(nextId('pr2g-callback'), input, container);
        } catch (error) {
          renderCaught = error as JisonDiagnosticError;
        }
        expect(renderCaught).toBeInstanceOf(Error);
        expect(calls).toHaveLength(2);
        expect(calls[1].err).toBe(renderCaught);
        const renderErrObj = calls[1].err as JisonDiagnosticError;
        expect(renderErrObj.message).toBe(parseErrObj.message);
        expect(renderErrObj.str).toBe(parseErrObj.str);
        expect(renderErrObj.hash).toEqual(parseErrObj.hash);
        assertJisonHashContract((calls[1].hash as JisonHashLike | undefined) ?? renderErrObj.hash);
        expect(renderErrObj.diagnostic?.line).toBe(5);
        expect(renderErrObj.diagnostic?.sourceLine).toBe('  ORDER --> LINE_ITEM : contains');
      } finally {
        mermaid.parseError = originalParseError;
      }
    });
  });

  describe('2. CRLF Frontmatter, Comments & Blank Lines Offset Mapping', () => {
    it('maps CRLF frontmatter, blank lines, and comments to exact raw 1-based coordinates', async () => {
      const crlfRelationshipInput = [
        '---',
        'title: E-Commerce',
        '---',
        '',
        '%% comment line 5',
        '%% comment line 6',
        'erDiagram',
        '  CUSTOMER {',
        '    int id PK',
        '  }',
        '  ORDER --> LINE_ITEM : contains',
      ].join('\r\n');

      const relErr = await captureParseError(crlfRelationshipInput);
      const relDiag = assertValidDiagnostic(
        relErr.diagnostic,
        crlfRelationshipInput,
        'crlf-er-relationship'
      );

      expect(relDiag.line).toBe(11);
      expect(relDiag.column).toBeGreaterThanOrEqual(1);
      expect(relDiag.visualColumn).toBe(relDiag.column);
      expect(relDiag.sourceLine).toBe('  ORDER --> LINE_ITEM : contains');
      expect(relDiag.sourceLine).not.toContain('\r');
      expect(relDiag.pointer).toBe(`${' '.repeat(relDiag.visualColumn - 1)}^`);
      expect(relDiag.formatted).toContain('11');
      expect(relDiag.formatted).toContain('  ORDER --> LINE_ITEM : contains');
      expect(relDiag.formatted).toContain('^');

      const crlfAttributeInput = [
        '---',
        'title: Billing Schema',
        '---',
        '',
        '%% comment line 5',
        'erDiagram',
        '  CUSTOMER {',
        '    string email UK',
        '    int id PK FK',
        '  }',
      ].join('\r\n');

      const attrErr = await captureParseError(crlfAttributeInput);
      const attrDiag = assertValidDiagnostic(
        attrErr.diagnostic,
        crlfAttributeInput,
        'crlf-er-attribute'
      );

      expect(attrDiag.line).toBe(9);
      expect(attrDiag.column).toBeGreaterThanOrEqual(1);
      expect(attrDiag.visualColumn).toBe(attrDiag.column);
      expect(attrDiag.sourceLine).toBe('    int id PK FK');
      expect(attrDiag.sourceLine).not.toContain('\r');
      expect(attrDiag.pointer).toBe(`${' '.repeat(attrDiag.visualColumn - 1)}^`);
      expect(attrDiag.formatted).toContain('9');
      expect(attrDiag.formatted).toContain('    int id PK FK');
      expect(attrDiag.formatted).toContain('^');

      const crlfCjkInput = [
        '---',
        'title: CJK Schema',
        '---',
        '',
        '%% comment line 5',
        'erDiagram',
        '  客户 {',
        '    string 姓名 PK FK',
        '  }',
      ].join('\r\n');

      const cjkErr = await captureParseError(crlfCjkInput);
      const cjkDiag = assertValidDiagnostic(cjkErr.diagnostic, crlfCjkInput, 'crlf-er-cjk');

      expect(cjkDiag.line).toBe(8);
      expect(cjkDiag.column).toBeGreaterThanOrEqual(15);
      // Two CJK characters (`姓名`) precede the error column, shifting visualColumn by +2.
      expect(cjkDiag.visualColumn).toBe(cjkDiag.column + 2);
      expect(cjkDiag.sourceLine).toBe('    string 姓名 PK FK');
      expect(cjkDiag.sourceLine).not.toContain('\r');
      expect(cjkDiag.pointer).toBe(`${' '.repeat(cjkDiag.visualColumn - 1)}^`);
      expect(cjkDiag.formatted).toContain('8');
      expect(cjkDiag.formatted).toContain('    string 姓名 PK FK');
      expect(cjkDiag.formatted).toContain(cjkDiag.pointer);
    });
  });

  describe('3. isErDiagram Unit Tests', () => {
    it('returns true for er/erDiagram diagram types and erDiagram header fallbacks', () => {
      expect(isErDiagram('er')).toBe(true);
      expect(isErDiagram('erDiagram')).toBe(true);
      expect(isErDiagram('ER')).toBe(true);
      expect(isErDiagram('  erDiagram  ')).toBe(true);
      expect(isErDiagram(undefined, '  erDiagram')).toBe(true);
      expect(isErDiagram(undefined, 'erDiagram subgraph G1')).toBe(true);
      expect(isErDiagram('', '%%{init:{}}%% erDiagram')).toBe(true);
      expect(isErDiagram('', 'erDiagram;')).toBe(true);
    });

    it('returns false for error, unrelated diagram types, and empty/undefined inputs', () => {
      expect(isErDiagram('error')).toBe(false);
      expect(isErDiagram('ERROR')).toBe(false);
      expect(isErDiagram('flowchart')).toBe(false);
      expect(isErDiagram('sequence')).toBe(false);
      expect(isErDiagram('class')).toBe(false);
      expect(isErDiagram('er-v2')).toBe(false);
      expect(isErDiagram('flowchart', 'erDiagram')).toBe(false);
      expect(isErDiagram('error', 'erDiagram')).toBe(false);
      expect(isErDiagram('')).toBe(false);
      expect(isErDiagram(undefined)).toBe(false);
      expect(isErDiagram(undefined, 'error')).toBe(false);
      expect(isErDiagram(undefined, 'erDiagramFoo')).toBe(false);
    });

    it('treats erDiagram and directive-prefixed ER headers as colon-delimited in buildErrorDiagnostic', () => {
      const raw = ['%%{init:{}}%% erDiagram', '  ORDER --> LINE_ITEM : 包含，订单'].join('\n');
      const err = new Error('Parse error on line 2:');

      const withExplicitType = buildErrorDiagnostic(err, raw, { diagramType: 'erDiagram' });
      expect(withExplicitType.line).toBe(2);
      expect(withExplicitType.code).not.toBe('FULLWIDTH_PUNCTUATION');

      const withHeaderFallback = buildErrorDiagnostic(err, raw);
      expect(withHeaderFallback.line).toBe(2);
      expect(withHeaderFallback.code).not.toBe('FULLWIDTH_PUNCTUATION');
    });
  });

  describe('4. scanErDiagramStructure & findInlineEntityBlockSpan Structural Matrix', () => {
    it('treats all 16 crow-foot combinations and spacing/case variants as non-block tokens', () => {
      const leftCards = ['||', '|o', '}|', '}o'] as const;
      const rightCards = ['||', 'o|', '|{', 'o{'] as const;
      const lines: string[] = ['erDiagram'];

      for (const left of leftCards) {
        for (const right of rightCards) {
          lines.push(`  ENTITY_A ${left}--${right} ENTITY_B : relates`);
        }
      }

      lines.push(
        '  ENTITY_A }|..|{ ENTITY_B : non_identifying',
        '  ENTITY_A |o.-o{ ENTITY_B : dotted_to_solid',
        '  ENTITY_A ||-.|{ ENTITY_B : solid_to_dotted',
        '  ENTITY_A }O--O{ ENTITY_B : uppercase_o',
        '  A}o--o{B : has',
        '  CUSTOMER ||--o{ORDER : has',
        '  CUSTOMER ||--o{ ORDER'
      );

      const structure: ErDiagramStructure = scanErDiagramStructure(lines);
      expect(structure.unclosedBlocks).toEqual([]);
      expect(structure.nestedBraceInEntity).toBeUndefined();
      expect(structure.lineContexts).toHaveLength(lines.length);
      for (const ctx of structure.lineContexts) {
        const lineCtx: ErDiagramLineContext = ctx;
        expect(lineCtx).toEqual({
          inEntityBlock: false,
          inSubgraph: false,
          inAccDescr: false,
        });
      }
    });

    it('handles special left cardinalities before o{ without false unclosed blocks', () => {
      const lines = [
        'erDiagram',
        '  PROJECT u--o{ TEAM_MEMBER : "parent"',
        '  PROJECT U--O{ TEAM_MEMBER : "parent"',
        '  CUSTOMER 1--o{ ORDER : has',
        '  CUSTOMER 1..o{ ORDER : has',
        '  CUSTOMER 1.-o{ ORDER : has',
        '  CUSTOMER 1-.o{ ORDER : has',
        '  CUSTOMER one--o{ ORDER : has',
        '  CUSTOMER many--o{ ORDER : has',
        '  CUSTOMER only one--o{ ORDER : has',
        '  CUSTOMER one or zero--o{ ORDER : has',
        '  CUSTOMER one or more--o{ ORDER : has',
        '  CUSTOMER one or many--o{ ORDER : has',
        '  CUSTOMER zero or one.-o{ ORDER : has',
        '  CUSTOMER zero or more..o{ ORDER : has',
        '  CUSTOMER zero or many..o{ ORDER : has',
        '  CUSTOMER ONE--O{ ORDER : has',
        '  CUSTOMER MANY..|{ ORDER : has',
        '  CUSTOMER ||--o{',
        '  A 12--o{ B',
      ];

      const structure = scanErDiagramStructure(lines);
      expect(structure.unclosedBlocks).toEqual([]);
      expect(structure.nestedBraceInEntity).toBeUndefined();
    });

    it('distinguishes no-space entities ending in o/O and quoted entity names before {', () => {
      const closedFoo = ['erDiagram', 'foo{', '  string bar', '}'];
      const fooResult = scanErDiagramStructure(closedFoo);
      expect(fooResult.unclosedBlocks).toEqual([]);
      expect(fooResult.nestedBraceInEntity).toBeUndefined();
      expect(fooResult.lineContexts[2].inEntityBlock).toBe(true);

      const closedHero = ['erDiagram', 'HERO{int id}'];
      const heroResult = scanErDiagramStructure(closedHero);
      expect(heroResult.unclosedBlocks).toEqual([]);
      expect(heroResult.nestedBraceInEntity).toBeUndefined();

      const unclosedHyphenO = ['erDiagram', 'A-o{', '  int x'];
      const hyphenOResult = scanErDiagramStructure(unclosedHyphenO);
      expect(hyphenOResult.nestedBraceInEntity).toBeUndefined();
      expect(hyphenOResult.unclosedBlocks).toHaveLength(1);
      const hyphenEntry: ErDiagramBlockEntry = hyphenOResult.unclosedBlocks[0];
      expect(hyphenEntry).toEqual({
        kind: 'entity',
        line: 2,
        col: 1,
        name: 'A-o',
        rawLine: 'A-o{',
      });

      const closedSingleO = ['erDiagram', 'o {', '  int x', '}'];
      const singleOResult = scanErDiagramStructure(closedSingleO);
      expect(singleOResult.unclosedBlocks).toEqual([]);
      expect(singleOResult.lineContexts[2].inEntityBlock).toBe(true);

      const quotedSecondEntity = ['erDiagram', 'A "My Entity" {', '  int id'];
      const quotedResult = scanErDiagramStructure(quotedSecondEntity);
      expect(quotedResult.unclosedBlocks).toHaveLength(1);
      expect(quotedResult.unclosedBlocks[0]).toEqual({
        kind: 'entity',
        line: 2,
        col: 3,
        name: 'My Entity',
        rawLine: 'A "My Entity" {',
      });
    });

    it('preserves entity name across bracket aliases and ::: class shorthands before {', () => {
      const lines = ['erDiagram', '  CUSTOMER["My {Alias}"]:::c1, c2 {', '    int id'];
      const result = scanErDiagramStructure(lines);

      expect(result.nestedBraceInEntity).toBeUndefined();
      expect(result.lineContexts[2].inEntityBlock).toBe(true);
      expect(result.unclosedBlocks).toHaveLength(1);
      expect(result.unclosedBlocks[0]).toEqual({
        kind: 'entity',
        line: 2,
        col: 3,
        name: 'CUSTOMER',
        rawLine: '  CUSTOMER["My {Alias}"]:::c1, c2 {',
      });
    });

    it('closes empty and single-line inline entity blocks cleanly', () => {
      const lines = ['erDiagram', '  BOOK {}', '  BOOK{}', '  BOOK{string title}'];
      const result = scanErDiagramStructure(lines);

      expect(result.unclosedBlocks).toEqual([]);
      expect(result.nestedBraceInEntity).toBeUndefined();
    });

    it('ignores braces in directives, comments, accDescr, quotes, backticks, and trailing backslashes', () => {
      const lines = [
        "%%{init: {'theme': 'dark'}}%%",
        '%%{init: {',
        "  'theme': 'neutral'",
        '}}%%',
        'erDiagram',
        '  %% comment { }',
        '  accDescr {',
        '    %% }',
        '    %%{init: {}}%%',
        '    has {',
        '  }',
        '  "My {Entity}" {',
        '    string `a}b`',
        '    string note "has } brace"',
        '    string path "C:\\"',
        '  }',
        '  PATH { string dir "C:\\" }',
      ];
      const result = scanErDiagramStructure(lines);

      expect(result.unclosedBlocks).toEqual([]);
      expect(result.nestedBraceInEntity).toBeUndefined();
      expect(result.lineContexts[6]).toEqual({
        inEntityBlock: false,
        inSubgraph: false,
        inAccDescr: false,
      });
      // Full-line `%% }` and inline `%%{init: {}}%%` must not close multi-line accDescr early.
      expect(result.lineContexts[7]).toEqual({
        inEntityBlock: false,
        inSubgraph: false,
        inAccDescr: true,
      });
      expect(result.lineContexts[8]).toEqual({
        inEntityBlock: false,
        inSubgraph: false,
        inAccDescr: true,
      });
      expect(result.lineContexts[9]).toEqual({
        inEntityBlock: false,
        inSubgraph: false,
        inAccDescr: true,
      });
      expect(result.lineContexts[10]).toEqual({
        inEntityBlock: false,
        inSubgraph: false,
        inAccDescr: true,
      });
      expect(result.lineContexts[11]).toEqual({
        inEntityBlock: false,
        inSubgraph: false,
        inAccDescr: false,
      });
      expect(result.lineContexts[12]).toEqual({
        inEntityBlock: true,
        inSubgraph: false,
        inAccDescr: false,
      });
      expect(result.lineContexts[13].inEntityBlock).toBe(true);
      expect(result.lineContexts[14].inEntityBlock).toBe(true);
      expect(result.lineContexts[16].inEntityBlock).toBe(false);
    });

    it('records nestedBraceInEntity and keeps outer entity unclosed when inner } matches inner {', () => {
      const unclosedOuter = [
        'erDiagram',
        '  CUSTOMER {',
        '    int id',
        '    ORDER {',
        '      int oid',
        '    }',
      ];
      const unclosedResult = scanErDiagramStructure(unclosedOuter);

      expect(unclosedResult.nestedBraceInEntity).toEqual({
        line: 4,
        col: 11,
        entityLine: 2,
        entityName: 'CUSTOMER',
        rawLine: '    ORDER {',
      });
      expect(unclosedResult.unclosedBlocks).toHaveLength(1);
      expect(unclosedResult.unclosedBlocks[0]).toEqual({
        kind: 'entity',
        line: 2,
        col: 3,
        name: 'CUSTOMER',
        rawLine: '  CUSTOMER {',
      });

      const closedOuter = [...unclosedOuter, '  }'];
      const closedResult = scanErDiagramStructure(closedOuter);
      expect(closedResult.nestedBraceInEntity).toEqual({
        line: 4,
        col: 11,
        entityLine: 2,
        entityName: 'CUSTOMER',
        rawLine: '    ORDER {',
      });
      expect(closedResult.unclosedBlocks).toEqual([]);
    });

    it('tracks nested subgraphs, ignores entity attribute named end, handles inline erDiagram subgraph, and respects startLineIndex', () => {
      const balancedNested = [
        'erDiagram',
        '  subgraph Outer',
        '    subgraph Inner [Inner Group]',
        '      EVENT {',
        '        date end',
        '      }',
        '    end',
        '  end',
        '  OUTSIDE',
      ];
      const balancedResult = scanErDiagramStructure(balancedNested);
      expect(balancedResult.unclosedBlocks).toEqual([]);
      expect(balancedResult.nestedBraceInEntity).toBeUndefined();
      expect(balancedResult.lineContexts[2]).toEqual({
        inEntityBlock: false,
        inSubgraph: true,
        inAccDescr: false,
      });
      expect(balancedResult.lineContexts[4]).toEqual({
        inEntityBlock: true,
        inSubgraph: true,
        inAccDescr: false,
      });
      expect(balancedResult.lineContexts[7]).toEqual({
        inEntityBlock: false,
        inSubgraph: true,
        inAccDescr: false,
      });
      expect(balancedResult.lineContexts[8]).toEqual({
        inEntityBlock: false,
        inSubgraph: false,
        inAccDescr: false,
      });

      // Dropping outer `end` proves `date end` inside EVENT did not pop Inner.
      const missingOuterEnd = balancedNested.slice(0, 7);
      const missingEndResult = scanErDiagramStructure(missingOuterEnd);
      expect(missingEndResult.unclosedBlocks).toHaveLength(1);
      expect(missingEndResult.unclosedBlocks[0]).toEqual({
        kind: 'subgraph',
        line: 2,
        col: 3,
        name: 'Outer',
        rawLine: '  subgraph Outer',
      });

      // Same-line header + subgraph declaration opens a subgraph.
      const inlineSubgraphUnclosed = ['erDiagram subgraph WithRL', '  direction RL', '  CUSTOMER'];
      const inlineSgResult = scanErDiagramStructure(inlineSubgraphUnclosed);
      expect(inlineSgResult.lineContexts[1].inSubgraph).toBe(true);
      expect(inlineSgResult.unclosedBlocks).toEqual([
        {
          kind: 'subgraph',
          line: 1,
          col: 11,
          name: 'WithRL',
          rawLine: 'erDiagram subgraph WithRL',
        },
      ]);
      const inlineSgClosed = scanErDiagramStructure([...inlineSubgraphUnclosed, 'end']);
      expect(inlineSgClosed.unclosedBlocks).toEqual([]);

      // Unclosed subgraph + unclosed entity ordered outermost-to-innermost.
      const nestedUnclosed = ['erDiagram', '  subgraph Billing', '    INVOICE {', '      int id'];
      const nestedUnclosedResult = scanErDiagramStructure(nestedUnclosed);
      expect(nestedUnclosedResult.unclosedBlocks).toEqual([
        {
          kind: 'subgraph',
          line: 2,
          col: 3,
          name: 'Billing',
          rawLine: '  subgraph Billing',
        },
        {
          kind: 'entity',
          line: 3,
          col: 5,
          name: 'INVOICE',
          rawLine: '    INVOICE {',
        },
      ]);

      // Respects startLineIndex when skipping leading YAML frontmatter containing braces.
      const withFrontmatter = [
        '---',
        'title: { frontmatter brace }',
        'config: { theme: dark }',
        '---',
        'erDiagram',
        '  CUSTOMER {',
        '    int id PK',
      ];
      const fmResult = scanErDiagramStructure(withFrontmatter, 4);
      expect(fmResult.lineContexts).toHaveLength(withFrontmatter.length);
      expect(fmResult.lineContexts[1]).toEqual({
        inEntityBlock: false,
        inSubgraph: false,
        inAccDescr: false,
      });
      expect(fmResult.lineContexts[6].inEntityBlock).toBe(true);
      expect(fmResult.unclosedBlocks).toEqual([
        {
          kind: 'entity',
          line: 6,
          col: 3,
          name: 'CUSTOMER',
          rawLine: '  CUSTOMER {',
        },
      ]);

      // Quoted subgraph names, split-line `{`, empty input, and clamped startLineIndex bounds.
      const quotedSubgraph = scanErDiagramStructure([
        'erDiagram',
        '  subgraph "Core Billing"',
        '    CUSTOMER',
      ]);
      expect(quotedSubgraph.unclosedBlocks).toEqual([
        {
          kind: 'subgraph',
          line: 2,
          col: 3,
          name: 'Core Billing',
          rawLine: '  subgraph "Core Billing"',
        },
      ]);

      const splitBraceResult = scanErDiagramStructure(['erDiagram', '  CUSTOMER', '  {']);
      expect(splitBraceResult.unclosedBlocks).toEqual([]);

      expect(scanErDiagramStructure([])).toEqual({
        unclosedBlocks: [],
        lineContexts: [],
      });

      const pastEndResult = scanErDiagramStructure(withFrontmatter, 99);
      expect(pastEndResult.lineContexts).toHaveLength(withFrontmatter.length);
      expect(pastEndResult.unclosedBlocks).toEqual([]);
    });

    it('locates inline entity block spans accurately via findInlineEntityBlockSpan', () => {
      const closedSpan: InlineEntityBlockSpan | undefined =
        findInlineEntityBlockSpan('CUSTOMER { int id PK }');
      expect(closedSpan).toEqual({ openIdx: 9, closeIdx: 21 });

      const compactSpan = findInlineEntityBlockSpan('BOOK{string title}');
      expect(compactSpan).toEqual({ openIdx: 4, closeIdx: 17 });

      const unclosedLine = 'CUSTOMER { int id';
      const unclosedSpan = findInlineEntityBlockSpan(unclosedLine);
      expect(unclosedSpan).toEqual({ openIdx: 9, closeIdx: unclosedLine.length });

      const quotedBraceLine = 'CUSTOMER { string note "a } b" }';
      expect(findInlineEntityBlockSpan(quotedBraceLine)).toEqual({
        openIdx: 9,
        closeIdx: quotedBraceLine.length - 1,
      });

      const backtickBraceLine = 'CUSTOMER { string `a}b` }';
      expect(findInlineEntityBlockSpan(backtickBraceLine)).toEqual({
        openIdx: 9,
        closeIdx: backtickBraceLine.length - 1,
      });

      const backslashQuoteLine = 'PATH { string dir "C:\\" }';
      expect(findInlineEntityBlockSpan(backslashQuoteLine)).toEqual({
        openIdx: 5,
        closeIdx: backslashQuoteLine.length - 1,
      });

      const aliasedInlineLine = 'CUSTOMER["Alias"]:::c1 { int id PK }';
      expect(findInlineEntityBlockSpan(aliasedInlineLine)).toEqual({
        openIdx: 23,
        closeIdx: aliasedInlineLine.length - 1,
      });

      expect(findInlineEntityBlockSpan('CUSTOMER ||--o{ ORDER : has')).toBeUndefined();
      expect(findInlineEntityBlockSpan('CUSTOMER one--o{ ORDER : has')).toBeUndefined();
      expect(findInlineEntityBlockSpan('accDescr { hello }')).toBeUndefined();
      expect(findInlineEntityBlockSpan('%% comment { a }')).toBeUndefined();
      expect(findInlineEntityBlockSpan('BOOK {}')).toBeUndefined();
      expect(findInlineEntityBlockSpan('BOOK {   }')).toBeUndefined();
      expect(findInlineEntityBlockSpan('CUSTOMER {')).toBeUndefined();
      expect(findInlineEntityBlockSpan('CUSTOMER {   ')).toBeUndefined();
      expect(findInlineEntityBlockSpan('CUSTOMER { %% trailing comment')).toBeUndefined();
    });
  });

  describe('5. 50KB+ Adversarial O(N) Performance & Strict XSS Guard', () => {
    it('scans and diagnoses 50KB+ malformed erDiagram inputs in linear time (<250ms)', () => {
      // Warm up JIT once.
      scanErDiagramStructure(['erDiagram', '  CUSTOMER {']);
      findInlineEntityBlockSpan('CUSTOMER { int id }');
      buildErrorDiagnostic(new Error('Parse error on line 2:'), 'erDiagram\n  A --> B', {
        diagramType: 'er',
      });

      const crowFootFloodLine = `  CUSTOMER ${'||--o{ '.repeat(1_500)}ORDER : has`;
      const hugeEntityLineText = `  HUGE_ENTITY { ${'{'.repeat(10_000)}`;
      const giantLines = [
        'erDiagram',
        ...Array.from(
          { length: 1_500 },
          (_, idx) => `  %% comment ${idx} ||--o{ { } "unclosed <img src=x onerror=alert(1)>`
        ),
        crowFootFloodLine,
        `  CUSTOMER ${'one--o{ '.repeat(1_000)}ORDER : has`,
        `  ${'"'.repeat(5_000)}`,
        hugeEntityLineText,
        `  "${'x'.repeat(10_000)}`,
      ];
      const giantRaw = giantLines.join('\n');
      const hugeEntityLineNumber = giantLines.length - 1;
      expect(giantRaw.length).toBeGreaterThanOrEqual(50_000);

      const scanStart = performance.now();
      const structure = scanErDiagramStructure(giantLines);
      const scanElapsedMs = performance.now() - scanStart;
      expect(scanElapsedMs).toBeLessThan(250);
      expect(structure.lineContexts).toHaveLength(giantLines.length);
      expect(structure.unclosedBlocks).toHaveLength(1);
      expect(structure.unclosedBlocks[0]).toMatchObject({
        kind: 'entity',
        line: hugeEntityLineNumber,
        col: 3,
        name: 'HUGE_ENTITY',
      });
      expect(structure.nestedBraceInEntity).toMatchObject({
        line: hugeEntityLineNumber,
        col: 17,
        entityLine: hugeEntityLineNumber,
        entityName: 'HUGE_ENTITY',
      });

      const inlineStart = performance.now();
      expect(findInlineEntityBlockSpan(crowFootFloodLine)).toBeUndefined();
      expect(findInlineEntityBlockSpan(hugeEntityLineText)).toEqual({
        openIdx: 14,
        closeIdx: hugeEntityLineText.length,
      });
      expect(performance.now() - inlineStart).toBeLessThan(250);

      const diagStart = performance.now();
      const diag = buildErrorDiagnostic(new Error('Parse error on line 2:'), giantRaw, {
        diagramType: 'er',
      });
      const diagElapsedMs = performance.now() - diagStart;
      expect(diagElapsedMs).toBeLessThan(250);
      expect(Number.isFinite(diag.line)).toBe(true);
      expect(diag.line).toBeGreaterThanOrEqual(1);
    });

    it('renders safe error SVG with zero XSS in <250ms on 35KB+ malformed erDiagram', async () => {
      // Pre-load the lazy ER diagram module so one-time import latency stays outside the timer.
      await mermaidAPI.parse('erDiagram\n  A ||--o{ B : warms');

      const container = document.createElement('div');
      document.body.append(container);

      // Stay under default 50KB maxTextSize so Jison + errorRenderer process the full diagram.
      const commentPad = Array.from(
        { length: 1_200 },
        (_, idx) => `%% pad-${idx} ||--o{ { } "quote" <span>`
      );
      const xssErDiagram = [
        'erDiagram',
        ...commentPad,
        '  CUSTOMER <img src=x onerror=alert(1)><script>alert(2)</script>',
      ].join('\n');
      expect(xssErDiagram.length).toBeGreaterThanOrEqual(35_000);
      expect(xssErDiagram.length).toBeLessThan(50_000);

      const started = performance.now();
      let caught: JisonDiagnosticError | undefined;
      try {
        await mermaid.render(nextId('pr2g-xss-er'), xssErDiagram, container);
      } catch (error) {
        caught = error as JisonDiagnosticError;
      }
      const elapsedMs = performance.now() - started;

      expect(caught).toBeInstanceOf(Error);
      expect(caught?.diagnostic?.line).toBe(commentPad.length + 2);
      expect(caught?.diagnostic?.sourceLine).toContain('<img src=x onerror=alert(1)>');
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

  describe('6. Valid erDiagram Zero-Regression Sanity', () => {
    it('parses rich valid erDiagram features cleanly via mermaidAPI.parse', async () => {
      const validErDiagram = [
        'erDiagram',
        '  direction LR',
        '  accDescr {',
        '    Rich ER schema covering attributes, subgraphs, styling, CJK, and cardinalities',
        '  }',
        '  classDef myClass fill:#f9f,stroke:#333',
        '  subgraph Core [Core Domain]',
        '    CUSTOMER["Primary Customer"]:::myClass {',
        '      int id PK, FK',
        '      int pk_id PK',
        '      varchar(255) name',
        '      public.geometry(point,4326) loc',
        '      string? alias UK "opt"',
        '      string `pk`',
        '      string `geo.acc` PK "backticked attribute"',
        '      type~T~ val',
        '      string *title',
        '    }',
        '    ORDER {',
        '      int order_id PK',
        '      date end',
        '    }',
        '  end',
        '  CUSTOMER ||--o{ ORDER : ""',
        '  PROJECT u--o{ TEAM_MEMBER : "parent"',
        '  CUSTOMER 1--one or more DELIVERY-ADDRESS : has',
        '  CUSTOMER 1..1 BILLING_PROFILE : owns',
        '  CUSTOMER one--o{ INVOICE : receives',
        '  a many to 1 1: label',
        '  客户（甲） ||--o{ 订单 : 下单（线上）',
        '  订单【VIP】',
      ].join('\n');

      const result = await mermaidAPI.parse(validErDiagram);
      expect(result).toBeTruthy();
      expect(result.diagramType).toBe('er');
    });
  });

  describe('7. Top 5 erDiagram Common Mistakes & Round-Trip Try Verification', () => {
    it('diagnoses ER_UNCLOSED_BLOCK for unclosed entities, stranded lines, and subgraphs', async () => {
      const eofInput = ['erDiagram', '  CUSTOMER {', '    int id PK', '    string name'].join('\n');
      const eofEntityErr = await captureParseError(eofInput);
      const eofEntityDiag = assertValidDiagnostic(
        eofEntityErr.diagnostic,
        eofInput,
        'er-unclosed-entity-eof'
      );
      expect(eofEntityDiag.code).toBe('ER_UNCLOSED_BLOCK');
      expect(eofEntityDiag.line).toBe(2);
      expect(eofEntityDiag.column).toBe(3);
      expect(eofEntityDiag.visualColumn).toBe(3);
      expect(eofEntityDiag.sourceLine).toBe('  CUSTOMER {');
      expect(eofEntityDiag.hint).toBeTruthy();
      expect(eofEntityDiag.suggestion).toBe('}');
      expect(eofEntityDiag.formatted).toContain('Try:');
      expect(eofEntityDiag.formatted).toContain('}');

      const strandedCases: readonly { name: string; lines: readonly string[] }[] = [
        {
          name: 'stranded-relationship',
          lines: ['  ORDER ||--o{ LINE_ITEM : contains'],
        },
        {
          name: 'stranded-invalid-arrow',
          lines: ['  ORDER --> LINE_ITEM : has'],
        },
        {
          name: 'stranded-direction-lr',
          lines: ['  direction LR'],
        },
        {
          name: 'stranded-subgraph-bare',
          lines: ['  subgraph G'],
        },
        {
          name: 'stranded-subgraph-titled',
          lines: ['  subgraph G [Core]'],
        },
        {
          name: 'stranded-acctitle',
          lines: ['  accTitle: Orders'],
        },
        {
          name: 'stranded-classdef',
          lines: ['  classDef c fill:#f9f;'],
        },
        {
          name: 'stranded-next-entity-block',
          lines: ['  ORDER {', '    int oid PK', '  }'],
        },
      ];

      for (const tc of strandedCases) {
        const input = ['erDiagram', '  CUSTOMER {', '    int id PK', ...tc.lines].join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, tc.name);

        expect(diag.code, `${tc.name} should fire ER_UNCLOSED_BLOCK`).toBe('ER_UNCLOSED_BLOCK');
        expect(diag.code).not.toBe('ER_INVALID_ATTRIBUTE_SYNTAX');
        expect(diag.line).toBe(2);
        expect(diag.column).toBe(3);
        expect(diag.visualColumn).toBe(3);
        expect(diag.sourceLine).toBe('  CUSTOMER {');
        expect(diag.hint).toBeTruthy();
        expect(diag.suggestion).toBe('}');
        expect(diag.formatted).toContain('Try:');
      }

      // Directly exercise the non-EOF stranded top-level guard on `direction LR` and `subgraph G`.
      for (const line of ['  direction LR', '  subgraph G']) {
        const syntheticRaw = ['erDiagram', '  CUSTOMER {', '    int id PK', line].join('\n');
        const syntheticDiag = buildErrorDiagnostic(
          new Error('Parse error on line 4:'),
          syntheticRaw,
          { diagramType: 'er' }
        );
        expect(syntheticDiag.code).toBe('ER_UNCLOSED_BLOCK');
        expect(syntheticDiag.line).toBe(2);
        expect(syntheticDiag.column).toBe(3);
        expect(syntheticDiag.suggestion).toBe('}');
      }

      const unclosedSubgraphInput = [
        'erDiagram',
        '  subgraph Core',
        '    CUSTOMER {',
        '      int id PK',
        '    }',
      ].join('\n');
      const subgraphErr = await captureParseError(unclosedSubgraphInput);
      const subgraphDiag = assertValidDiagnostic(
        subgraphErr.diagnostic,
        unclosedSubgraphInput,
        'er-unclosed-subgraph-eof'
      );
      expect(subgraphDiag.code).toBe('ER_UNCLOSED_BLOCK');
      expect(subgraphDiag.line).toBe(2);
      expect(subgraphDiag.column).toBe(3);
      expect(subgraphDiag.visualColumn).toBe(3);
      expect(subgraphDiag.sourceLine).toBe('  subgraph Core');
      expect(subgraphDiag.hint).toBeTruthy();
      expect(subgraphDiag.suggestion).toBe('end');
      expect(subgraphDiag.formatted).toContain('Try:');
      expect(subgraphDiag.formatted).toContain('end');
    });

    it('diagnoses ER_ATTR_SPACE_SEPARATED_KEYS variants and zero-FP exemptions', async () => {
      interface SpaceKeyCase {
        name: string;
        input: string;
        expectedLine: number;
        expectedColumn?: number;
        expectedSuggestion?: string;
        expectedSuggestionPattern?: RegExp;
      }

      const positiveCases: readonly SpaceKeyCase[] = [
        {
          name: 'two-keys-pk-fk',
          input: ['erDiagram', '  ORDER_ITEM {', '    int order_id PK FK', '  }'].join('\n'),
          expectedLine: 3,
          expectedColumn: 21,
          expectedSuggestion: 'int order_id PK, FK',
        },
        {
          name: 'mixed-comma-and-space-pk-comma-fk-uk',
          input: ['erDiagram', '  CUSTOMER {', '    int id PK,FK UK', '  }'].join('\n'),
          expectedLine: 3,
          expectedSuggestionPattern: /^int id PK,\s*FK,\s*UK$/,
        },
        {
          name: 'mixed-space-and-comma-pk-fk-comma-uk',
          input: ['erDiagram', '  CUSTOMER {', '    int id PK FK,UK', '  }'].join('\n'),
          expectedLine: 3,
          expectedSuggestionPattern: /^int id PK,\s*FK,\s*UK$/,
        },
        {
          name: 'space-separated-keys-with-trailing-semicolon',
          input: ['erDiagram', '  CUSTOMER {', '    int id PK FK;', '  }'].join('\n'),
          expectedLine: 3,
          expectedSuggestion: 'int id PK, FK',
        },
        {
          name: 'inline-entity-space-separated-keys',
          input: ['erDiagram', '  CUSTOMER { int id PK FK }'].join('\n'),
          expectedLine: 2,
          expectedColumn: 24,
          expectedSuggestion: 'CUSTOMER { int id PK, FK }',
        },
      ];

      for (const tc of positiveCases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, tc.name);

        expect(diag.code, `${tc.name} code mismatch`).toBe('ER_ATTR_SPACE_SEPARATED_KEYS');
        expect(diag.line).toBe(tc.expectedLine);
        if (tc.expectedColumn !== undefined) {
          expect(diag.column).toBe(tc.expectedColumn);
          expect(diag.visualColumn).toBe(tc.expectedColumn);
        }
        expect(diag.hint).toBeTruthy();
        expect(diag.suggestion).toBeDefined();
        if (tc.expectedSuggestion !== undefined) {
          expect(diag.suggestion).toBe(tc.expectedSuggestion);
        }
        if (tc.expectedSuggestionPattern !== undefined) {
          expect(diag.suggestion).toMatch(tc.expectedSuggestionPattern);
        }
        expect(diag.suggestion!.endsWith(';')).toBe(false);
        expect(diag.formatted).toContain('Try:');
        expect(diag.formatted).toContain(diag.suggestion!);
      }

      // `string pk` throws in Jison (case-insensitive ATTRIBUTE_KEY) and must not misfire.
      const reservedKeyNameInput = ['erDiagram', '  CUSTOMER {', '    string pk', '  }'].join('\n');
      const reservedKeyErr = await captureParseError(reservedKeyNameInput);
      const reservedKeyDiag = assertValidDiagnostic(
        reservedKeyErr.diagnostic,
        reservedKeyNameInput,
        'er-string-pk-zero-fp'
      );
      expect(reservedKeyDiag.line).toBe(3);
      expect(reservedKeyDiag.code).not.toBe('ER_ATTR_SPACE_SEPARATED_KEYS');
      expect(reservedKeyDiag.code).not.toBe('ER_INVALID_ATTRIBUTE_SYNTAX');

      // Valid comma-separated keys, multi-attribute lines, and comments must not misfire.
      const validKeyLookbacks: readonly string[] = [
        '    int id PK, FK',
        '    int id PK,FK',
        '    int id PK , UK',
        '    int pk_id PK',
        '    string `pk`',
        '    int id PK "PK FK"',
        '    int id PK string name',
      ];
      for (const validAttr of validKeyLookbacks) {
        const raw = ['erDiagram', '  CUSTOMER {', validAttr, '    string @bad', '  }'].join('\n');
        const err = await captureParseError(raw);
        const diag = assertValidDiagnostic(err.diagnostic, raw, `key-fp-${validAttr}`);
        expect(diag.line).toBe(4);
        expect(diag.code).not.toBe('ER_ATTR_SPACE_SEPARATED_KEYS');
      }
    });

    it('diagnoses ER_INVALID_ATTRIBUTE_SYNTAX sub-cases, compound, and zero-FP', async () => {
      interface InvalidAttrCase {
        name: string;
        input: string;
        expectedLine: number;
        expectedSuggestion: string;
      }

      const attrCases: readonly InvalidAttrCase[] = [
        {
          name: '3a-colon-swaps-name-and-type',
          input: ['erDiagram', '  CUSTOMER {', '    id: int PK', '  }'].join('\n'),
          expectedLine: 3,
          expectedSuggestion: 'int id PK',
        },
        {
          name: '3a-colon-keeps-common-er-type-int',
          input: ['erDiagram', '  CUSTOMER {', '    int: id', '  }'].join('\n'),
          expectedLine: 3,
          expectedSuggestion: 'int id',
        },
        {
          name: '3a-colon-keeps-common-er-type-string',
          input: ['erDiagram', '  CUSTOMER {', '    string: name', '  }'].join('\n'),
          expectedLine: 3,
          expectedSuggestion: 'string name',
        },
        {
          name: '3b-trailing-semicolon',
          input: ['erDiagram', '  CUSTOMER {', '    int id;', '  }'].join('\n'),
          expectedLine: 3,
          expectedSuggestion: 'int id',
        },
        {
          name: '3c-angle-bracket-generic',
          input: ['erDiagram', '  CUSTOMER {', '    List<string> tags', '  }'].join('\n'),
          expectedLine: 3,
          expectedSuggestion: 'List~string~ tags',
        },
        {
          name: '3d-space-inside-type-parens',
          input: ['erDiagram', '  PRODUCT {', '    decimal(10, 2) price', '  }'].join('\n'),
          expectedLine: 3,
          expectedSuggestion: 'decimal(10,2) price',
        },
        {
          name: '3e-leading-plus-visibility',
          input: ['erDiagram', '  CUSTOMER {', '    +int id', '  }'].join('\n'),
          expectedLine: 3,
          expectedSuggestion: 'int id',
        },
        {
          name: '3e-leading-minus-visibility',
          input: ['erDiagram', '  CUSTOMER {', '    -string secret', '  }'].join('\n'),
          expectedLine: 3,
          expectedSuggestion: 'string secret',
        },
        {
          name: '3e-leading-hash-visibility',
          input: ['erDiagram', '  CUSTOMER {', '    #int age', '  }'].join('\n'),
          expectedLine: 3,
          expectedSuggestion: 'int age',
        },
        {
          name: '3e-leading-tilde-visibility',
          input: ['erDiagram', '  CUSTOMER {', '    ~string tag', '  }'].join('\n'),
          expectedLine: 3,
          expectedSuggestion: 'string tag',
        },
        {
          name: 'compound-visibility-colon-space-keys-semicolon',
          input: ['erDiagram', '  CUSTOMER {', '    +id: int PK FK;', '  }'].join('\n'),
          expectedLine: 3,
          expectedSuggestion: 'int id PK, FK',
        },
        {
          name: 'compound-colon-and-angle-generic',
          input: ['erDiagram', '  CUSTOMER {', '    items: List<string>', '  }'].join('\n'),
          expectedLine: 3,
          expectedSuggestion: 'List~string~ items',
        },
        {
          name: 'compound-colon-and-paren-space',
          input: ['erDiagram', '  PRODUCT {', '    price: decimal(10, 2)', '  }'].join('\n'),
          expectedLine: 3,
          expectedSuggestion: 'decimal(10,2) price',
        },
        {
          name: 'inline-entity-colon-attribute',
          input: ['erDiagram', '  CUSTOMER { id: int PK }'].join('\n'),
          expectedLine: 2,
          expectedSuggestion: 'CUSTOMER { int id PK }',
        },
      ];

      for (const tc of attrCases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, tc.name);

        expect(diag.code, `${tc.name} code mismatch`).toBe('ER_INVALID_ATTRIBUTE_SYNTAX');
        expect(diag.line).toBe(tc.expectedLine);
        expect(diag.hint).toBeTruthy();
        expect(diag.suggestion).toBe(tc.expectedSuggestion);
        expect(diag.formatted).toContain('Try:');
        expect(diag.formatted).toContain(tc.expectedSuggestion);
      }

      // `save(int id)` must never produce a mangled suggestion like `save(intid)`.
      const saveMethodRaw = ['erDiagram', '  CUSTOMER {', '    save(int id)', '  }'].join('\n');
      const directSaveDiag = buildErrorDiagnostic(
        new Error('Parse error on line 3:'),
        saveMethodRaw,
        { diagramType: 'er' }
      );
      expect(directSaveDiag.code).not.toBe('ER_INVALID_ATTRIBUTE_SYNTAX');
      expect(directSaveDiag.suggestion).not.toBe('save(intid)');

      const saveLookbackInput = [
        'erDiagram',
        '  CUSTOMER {',
        '    save(int id)',
        '    string @bad',
        '  }',
      ].join('\n');
      const saveLookbackErr = await captureParseError(saveLookbackInput);
      const saveLookbackDiag = assertValidDiagnostic(
        saveLookbackErr.diagnostic,
        saveLookbackInput,
        'er-save-method-lookback'
      );
      expect(saveLookbackDiag.line).toBe(4);
      expect(saveLookbackDiag.code).not.toBe('ER_INVALID_ATTRIBUTE_SYNTAX');
      expect(saveLookbackDiag.suggestion).not.toBe('save(intid)');

      const saveSemiInput = ['erDiagram', '  CUSTOMER {', '    save(int id);', '  }'].join('\n');
      const saveSemiErr = await captureParseError(saveSemiInput);
      const saveSemiDiag = assertValidDiagnostic(
        saveSemiErr.diagnostic,
        saveSemiInput,
        'er-save-method-semicolon'
      );
      expect(saveSemiDiag.suggestion ?? '').not.toContain('intid');

      // Valid ER attribute forms must not misfire on lookback.
      const validAttrLookbacks: readonly string[] = [
        '    varchar(255) name',
        '    public.geometry(point,4326) loc',
        '    string[] readers',
        '    string? alias',
        '    type~T~ val',
        '    Map~a:b~ field',
        '    string *title',
        '    string `ns:field`',
        '    string url "https://a:80;x=1"',
        '    string name,',
      ];
      for (const validAttr of validAttrLookbacks) {
        const raw = ['erDiagram', '  CUSTOMER {', validAttr, '    string @bad', '  }'].join('\n');
        const err = await captureParseError(raw);
        const diag = assertValidDiagnostic(err.diagnostic, raw, `attr-fp-${validAttr}`);
        expect(diag.line).toBe(4);
        expect(diag.code).not.toBe('ER_INVALID_ATTRIBUTE_SYNTAX');
        expect(diag.code).not.toBe('ER_ATTR_SPACE_SEPARATED_KEYS');
      }
    });

    it('diagnoses ER_INVALID_ARROW variants, pipe labels, ratios, and zero-FP', async () => {
      interface InvalidArrowCase {
        name: string;
        input: string;
        expectedLine: number;
        expectedSuggestion?: string;
        allowedSuggestions?: readonly string[];
      }

      const arrowCases: readonly InvalidArrowCase[] = [
        {
          name: 'flowchart-solid-arrow',
          input: ['erDiagram', '  ORDER --> LINE_ITEM : contains'].join('\n'),
          expectedLine: 2,
          expectedSuggestion: 'ORDER ||--o{ LINE_ITEM : contains',
        },
        {
          name: 'single-dash-arrow',
          input: ['erDiagram', '  CUSTOMER -> ORDER : places'].join('\n'),
          expectedLine: 2,
          expectedSuggestion: 'CUSTOMER ||--o{ ORDER : places',
        },
        {
          name: 'thick-arrow',
          input: ['erDiagram', '  CUSTOMER ==> ORDER : places'].join('\n'),
          expectedLine: 2,
          expectedSuggestion: 'CUSTOMER ||--o{ ORDER : places',
        },
        {
          name: 'dotted-flowchart-arrow',
          input: ['erDiagram', '  CUSTOMER -.-> ORDER : places'].join('\n'),
          expectedLine: 2,
          expectedSuggestion: 'CUSTOMER ||..o{ ORDER : places',
        },
        {
          name: 'bidirectional-arrow',
          input: ['erDiagram', '  CUSTOMER <--> ORDER : links'].join('\n'),
          expectedLine: 2,
          allowedSuggestions: [
            'CUSTOMER }o--o{ ORDER : links',
            'CUSTOMER ||--|| ORDER : links',
            'CUSTOMER ||--o{ ORDER : links',
          ],
        },
        {
          name: 'flowchart-pipe-single-word-label',
          input: ['erDiagram', '  CUSTOMER -->|places| ORDER'].join('\n'),
          expectedLine: 2,
          expectedSuggestion: 'CUSTOMER ||--o{ ORDER : places',
        },
        {
          name: 'flowchart-pipe-multi-word-label',
          input: ['erDiagram', '  CUSTOMER -->|places order| ORDER'].join('\n'),
          expectedLine: 2,
          expectedSuggestion: 'CUSTOMER ||--o{ ORDER : "places order"',
        },
        {
          name: 'invalid-arrow-with-trailing-empty-colon',
          input: ['erDiagram', '  CUSTOMER --> ORDER :'].join('\n'),
          expectedLine: 2,
          expectedSuggestion: 'CUSTOMER ||--o{ ORDER : ""',
        },
        {
          name: 'cardinality-ratio-1-to-n',
          input: ['erDiagram', '  CUSTOMER 1:N ORDER'].join('\n'),
          expectedLine: 2,
          allowedSuggestions: [
            'CUSTOMER ||--o{ ORDER : relates_to',
            'CUSTOMER ||--|{ ORDER : relates_to',
          ],
        },
        {
          name: 'cardinality-ratio-0-dot-dot-1',
          input: ['erDiagram', '  CUSTOMER 0..1 ORDER'].join('\n'),
          expectedLine: 2,
          allowedSuggestions: [
            'CUSTOMER |o..|| ORDER : relates_to',
            'CUSTOMER |o--|| ORDER : relates_to',
            'CUSTOMER ||..o| ORDER : relates_to',
            'CUSTOMER ||--o| ORDER : relates_to',
          ],
        },
        {
          name: 'cardinality-ratio-1-dot-dot-star',
          input: ['erDiagram', '  CUSTOMER 1..* ORDER'].join('\n'),
          expectedLine: 2,
          allowedSuggestions: [
            'CUSTOMER ||--o{ ORDER : relates_to',
            'CUSTOMER ||..o{ ORDER : relates_to',
            'CUSTOMER ||--|{ ORDER : relates_to',
            'CUSTOMER ||..|{ ORDER : relates_to',
          ],
        },
        {
          name: 'cjk-fullwidth-arrow-and-colon-defers-from-fullwidth',
          input: ['erDiagram', '  客户 ——> 订单 ： 下单'].join('\n'),
          expectedLine: 2,
          expectedSuggestion: '客户 ||--o{ 订单 : 下单',
        },
      ];

      for (const tc of arrowCases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, tc.name);

        expect(diag.code, `${tc.name} code mismatch`).toBe('ER_INVALID_ARROW');
        expect(diag.code).not.toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line).toBe(tc.expectedLine);
        expect(diag.hint).toBeTruthy();
        expect(diag.suggestion).toBeDefined();
        if (tc.expectedSuggestion !== undefined) {
          expect(diag.suggestion).toBe(tc.expectedSuggestion);
        }
        if (tc.allowedSuggestions !== undefined) {
          expect(tc.allowedSuggestions).toContain(diag.suggestion);
        }
        expect(diag.formatted).toContain('Try:');
        expect(diag.formatted).toContain(diag.suggestion!);
      }

      // Valid numeric relationship specs (`1..1`, `1--1`) missing a role emit ER_MISSING_ROLE_LABEL.
      for (const validNumericRel of [
        { line: '  CUSTOMER 1..1 ORDER', suggestion: 'CUSTOMER 1..1 ORDER : relates_to' },
        { line: '  CUSTOMER 1--1 ORDER', suggestion: 'CUSTOMER 1--1 ORDER : relates_to' },
      ]) {
        const input = ['erDiagram', validNumericRel.line].join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, validNumericRel.line);
        expect(diag.code).toBe('ER_MISSING_ROLE_LABEL');
        expect(diag.code).not.toBe('ER_INVALID_ARROW');
        expect(diag.suggestion).toBe(validNumericRel.suggestion);
      }

      // Exempt lines with dashes, dots, or arrows in titles/roles must not emit ER_INVALID_ARROW.
      const nonFpArrowInputs: readonly { name: string; input: string }[] = [
        {
          name: 'standalone-double-dash-entity-lookback',
          input: ['erDiagram', '  A--B', '  CUSTOMER ||--o{'].join('\n'),
        },
        {
          name: 'standalone-double-dot-entity-lookback',
          input: ['erDiagram', '  A..B', '  CUSTOMER ||--o{'].join('\n'),
        },
        {
          name: 'quoted-arrow-in-role-lookback',
          input: ['erDiagram', '  A ||--o{ B : "a --> b"', '  CUSTOMER ||--o{'].join('\n'),
        },
        {
          name: 'acctitle-arrow-lookback',
          input: ['erDiagram', '  accTitle: A -> B', '  CUSTOMER ||--o{'].join('\n'),
        },
        {
          name: 'subgraph-title-arrow-non-fp',
          input: ['erDiagram', '  subgraph G [A -> B]', '    CUSTOMER', '  end'].join('\n'),
        },
      ];
      for (const tc of nonFpArrowInputs) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, tc.name);
        expect(diag.code, `${tc.name} must not emit ER_INVALID_ARROW`).not.toBe('ER_INVALID_ARROW');
      }
    });

    it('diagnoses ER_MISSING_ROLE_LABEL for missing, empty, and unprefixed roles', async () => {
      interface MissingRoleCase {
        name: string;
        input: string;
        expectedLine: number;
        expectedSuggestion: string;
      }

      const missingRoleCases: readonly MissingRoleCase[] = [
        {
          name: 'a-missing-role-crows-foot',
          input: ['erDiagram', '  CUSTOMER ||--o{ ORDER'].join('\n'),
          expectedLine: 2,
          expectedSuggestion: 'CUSTOMER ||--o{ ORDER : relates_to',
        },
        {
          name: 'a-missing-role-numeric-1-dot-dot-1',
          input: ['erDiagram', '  CUSTOMER 1..1 ORDER'].join('\n'),
          expectedLine: 2,
          expectedSuggestion: 'CUSTOMER 1..1 ORDER : relates_to',
        },
        {
          name: 'a-missing-role-word-cardinality-one',
          input: ['erDiagram', '  CUSTOMER one--o{ ORDER'].join('\n'),
          expectedLine: 2,
          expectedSuggestion: 'CUSTOMER one--o{ ORDER : relates_to',
        },
        {
          name: 'a-missing-role-with-class-shorthands',
          input: ['erDiagram', '  CUSTOMER:::c1 ||--o{ ORDER:::c2'].join('\n'),
          expectedLine: 2,
          expectedSuggestion: 'CUSTOMER:::c1 ||--o{ ORDER:::c2 : relates_to',
        },
        {
          name: 'b-trailing-empty-colon',
          input: ['erDiagram', '  CUSTOMER ||--o{ ORDER :'].join('\n'),
          expectedLine: 2,
          expectedSuggestion: 'CUSTOMER ||--o{ ORDER : ""',
        },
        {
          name: 'c-unprefixed-single-word-role',
          input: ['erDiagram', '  CUSTOMER ||--o{ ORDER places'].join('\n'),
          expectedLine: 2,
          expectedSuggestion: 'CUSTOMER ||--o{ ORDER : places',
        },
        {
          name: 'c-unprefixed-multi-word-role',
          input: ['erDiagram', '  CUSTOMER ||--o{ ORDER places order'].join('\n'),
          expectedLine: 2,
          expectedSuggestion: 'CUSTOMER ||--o{ ORDER : "places order"',
        },
      ];

      for (const tc of missingRoleCases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, tc.name);

        expect(diag.code, `${tc.name} code mismatch`).toBe('ER_MISSING_ROLE_LABEL');
        expect(diag.line).toBe(tc.expectedLine);
        expect(diag.hint).toBeTruthy();
        expect(diag.suggestion).toBe(tc.expectedSuggestion);
        expect(diag.formatted).toContain('Try:');
        expect(diag.formatted).toContain(tc.expectedSuggestion);
      }

      // Zero-FP: incomplete relationship, alias-in-relationship, and non-empty numeric role.
      const zeroFpMissingRole: readonly { name: string; input: string }[] = [
        {
          name: 'incomplete-missing-entity-b',
          input: ['erDiagram', '  CUSTOMER ||--o{'].join('\n'),
        },
        {
          name: 'illegal-alias-in-relationship',
          input: ['erDiagram', '  CUSTOMER["Cust"] ||--o{ ORDER : places'].join('\n'),
        },
        {
          name: 'numeric-role-after-colon',
          input: ['erDiagram', '  CUSTOMER ||--o{ ORDER : 123'].join('\n'),
        },
      ];
      for (const tc of zeroFpMissingRole) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, tc.name);
        expect(diag.code, `${tc.name} must not emit ER_MISSING_ROLE_LABEL`).not.toBe(
          'ER_MISSING_ROLE_LABEL'
        );
      }
    });

    it('round-trips Try suggestions cleanly across all 5 ER detectors and CJK', async () => {
      interface RoundTripLineFix {
        name: string;
        input: string;
        expectedCode: string;
      }

      const replaceLineFixes: readonly RoundTripLineFix[] = [
        // ER_ATTR_SPACE_SEPARATED_KEYS
        {
          name: 'rt-attr-pk-fk',
          input: ['erDiagram', '  ORDER_ITEM {', '    int order_id PK FK', '  }'].join('\n'),
          expectedCode: 'ER_ATTR_SPACE_SEPARATED_KEYS',
        },
        {
          name: 'rt-attr-pk-comma-fk-uk',
          input: ['erDiagram', '  CUSTOMER {', '    int id PK,FK UK', '  }'].join('\n'),
          expectedCode: 'ER_ATTR_SPACE_SEPARATED_KEYS',
        },
        {
          name: 'rt-attr-pk-fk-comma-uk',
          input: ['erDiagram', '  CUSTOMER {', '    int id PK FK,UK', '  }'].join('\n'),
          expectedCode: 'ER_ATTR_SPACE_SEPARATED_KEYS',
        },
        {
          name: 'rt-attr-pk-fk-semi',
          input: ['erDiagram', '  CUSTOMER {', '    int id PK FK;', '  }'].join('\n'),
          expectedCode: 'ER_ATTR_SPACE_SEPARATED_KEYS',
        },
        {
          name: 'rt-attr-inline-pk-fk',
          input: ['erDiagram', '  CUSTOMER { int id PK FK }'].join('\n'),
          expectedCode: 'ER_ATTR_SPACE_SEPARATED_KEYS',
        },
        // ER_INVALID_ATTRIBUTE_SYNTAX
        {
          name: 'rt-attr-colon-swap',
          input: ['erDiagram', '  CUSTOMER {', '    id: int PK', '  }'].join('\n'),
          expectedCode: 'ER_INVALID_ATTRIBUTE_SYNTAX',
        },
        {
          name: 'rt-attr-colon-no-swap',
          input: ['erDiagram', '  CUSTOMER {', '    string: name', '  }'].join('\n'),
          expectedCode: 'ER_INVALID_ATTRIBUTE_SYNTAX',
        },
        {
          name: 'rt-attr-semicolon',
          input: ['erDiagram', '  CUSTOMER {', '    int id;', '  }'].join('\n'),
          expectedCode: 'ER_INVALID_ATTRIBUTE_SYNTAX',
        },
        {
          name: 'rt-attr-generic',
          input: ['erDiagram', '  CUSTOMER {', '    List<string> tags', '  }'].join('\n'),
          expectedCode: 'ER_INVALID_ATTRIBUTE_SYNTAX',
        },
        {
          name: 'rt-attr-decimal-space',
          input: ['erDiagram', '  PRODUCT {', '    decimal(10, 2) price', '  }'].join('\n'),
          expectedCode: 'ER_INVALID_ATTRIBUTE_SYNTAX',
        },
        {
          name: 'rt-attr-visibility-plus',
          input: ['erDiagram', '  CUSTOMER {', '    +int id', '  }'].join('\n'),
          expectedCode: 'ER_INVALID_ATTRIBUTE_SYNTAX',
        },
        {
          name: 'rt-attr-visibility-tilde',
          input: ['erDiagram', '  CUSTOMER {', '    ~string tag', '  }'].join('\n'),
          expectedCode: 'ER_INVALID_ATTRIBUTE_SYNTAX',
        },
        {
          name: 'rt-attr-compound',
          input: ['erDiagram', '  CUSTOMER {', '    +id: int PK FK;', '  }'].join('\n'),
          expectedCode: 'ER_INVALID_ATTRIBUTE_SYNTAX',
        },
        {
          name: 'rt-attr-compound-generic',
          input: ['erDiagram', '  CUSTOMER {', '    items: List<string>', '  }'].join('\n'),
          expectedCode: 'ER_INVALID_ATTRIBUTE_SYNTAX',
        },
        {
          name: 'rt-attr-compound-paren-space',
          input: ['erDiagram', '  PRODUCT {', '    price: decimal(10, 2)', '  }'].join('\n'),
          expectedCode: 'ER_INVALID_ATTRIBUTE_SYNTAX',
        },
        {
          name: 'rt-attr-inline-colon',
          input: ['erDiagram', '  CUSTOMER { id: int PK }'].join('\n'),
          expectedCode: 'ER_INVALID_ATTRIBUTE_SYNTAX',
        },
        // ER_INVALID_ARROW
        {
          name: 'rt-arrow-solid',
          input: ['erDiagram', '  ORDER --> LINE_ITEM : contains'].join('\n'),
          expectedCode: 'ER_INVALID_ARROW',
        },
        {
          name: 'rt-arrow-dotted',
          input: ['erDiagram', '  CUSTOMER -.-> ORDER : places'].join('\n'),
          expectedCode: 'ER_INVALID_ARROW',
        },
        {
          name: 'rt-arrow-bidirectional',
          input: ['erDiagram', '  CUSTOMER <--> ORDER : links'].join('\n'),
          expectedCode: 'ER_INVALID_ARROW',
        },
        {
          name: 'rt-arrow-pipe-multi-word',
          input: ['erDiagram', '  CUSTOMER -->|places order| ORDER'].join('\n'),
          expectedCode: 'ER_INVALID_ARROW',
        },
        {
          name: 'rt-arrow-empty-colon',
          input: ['erDiagram', '  CUSTOMER --> ORDER :'].join('\n'),
          expectedCode: 'ER_INVALID_ARROW',
        },
        {
          name: 'rt-arrow-ratio-1-n',
          input: ['erDiagram', '  CUSTOMER 1:N ORDER'].join('\n'),
          expectedCode: 'ER_INVALID_ARROW',
        },
        {
          name: 'rt-arrow-ratio-0-1',
          input: ['erDiagram', '  CUSTOMER 0..1 ORDER'].join('\n'),
          expectedCode: 'ER_INVALID_ARROW',
        },
        {
          name: 'rt-arrow-ratio-1-star',
          input: ['erDiagram', '  CUSTOMER 1..* ORDER'].join('\n'),
          expectedCode: 'ER_INVALID_ARROW',
        },
        {
          name: 'rt-arrow-cjk-fullwidth',
          input: ['erDiagram', '  客户 ——> 订单 ： 下单'].join('\n'),
          expectedCode: 'ER_INVALID_ARROW',
        },
        // ER_MISSING_ROLE_LABEL
        {
          name: 'rt-role-missing',
          input: ['erDiagram', '  CUSTOMER ||--o{ ORDER'].join('\n'),
          expectedCode: 'ER_MISSING_ROLE_LABEL',
        },
        {
          name: 'rt-role-numeric-1-dot-dot-1',
          input: ['erDiagram', '  CUSTOMER 1..1 ORDER'].join('\n'),
          expectedCode: 'ER_MISSING_ROLE_LABEL',
        },
        {
          name: 'rt-role-word-one',
          input: ['erDiagram', '  CUSTOMER one--o{ ORDER'].join('\n'),
          expectedCode: 'ER_MISSING_ROLE_LABEL',
        },
        {
          name: 'rt-role-class-shorthands',
          input: ['erDiagram', '  CUSTOMER:::c1 ||--o{ ORDER:::c2'].join('\n'),
          expectedCode: 'ER_MISSING_ROLE_LABEL',
        },
        {
          name: 'rt-role-empty-colon',
          input: ['erDiagram', '  CUSTOMER ||--o{ ORDER :'].join('\n'),
          expectedCode: 'ER_MISSING_ROLE_LABEL',
        },
        {
          name: 'rt-role-unprefixed-multi-word',
          input: ['erDiagram', '  CUSTOMER ||--o{ ORDER places order'].join('\n'),
          expectedCode: 'ER_MISSING_ROLE_LABEL',
        },
        // FULLWIDTH_PUNCTUATION ER cases
        {
          name: 'rt-fw-cjk-colon',
          input: ['erDiagram', '    客户（甲） ||--o{ 订单 ： 下单'].join('\n'),
          expectedCode: 'FULLWIDTH_PUNCTUATION',
        },
        {
          name: 'rt-fw-multiline-key-comma',
          input: ['erDiagram', '  CUSTOMER {', '    int id PK，FK', '  }'].join('\n'),
          expectedCode: 'FULLWIDTH_PUNCTUATION',
        },
        {
          name: 'rt-fw-inline-key-comma',
          input: ['erDiagram', '  CUSTOMER { int id PK，FK }'].join('\n'),
          expectedCode: 'FULLWIDTH_PUNCTUATION',
        },
        {
          name: 'rt-fw-smart-quotes',
          input: ['erDiagram', '  CUSTOMER {', '    int id PK “主键”', '  }'].join('\n'),
          expectedCode: 'FULLWIDTH_PUNCTUATION',
        },
        {
          name: 'rt-fw-subgraph-brackets',
          input: ['erDiagram', '  subgraph Core 【核心】', '    CUSTOMER', '  end'].join('\n'),
          expectedCode: 'FULLWIDTH_PUNCTUATION',
        },
        {
          name: 'rt-fw-entity-mismatched-bracket',
          input: ['erDiagram', '  CUSTOMER["客户"】'].join('\n'),
          expectedCode: 'FULLWIDTH_PUNCTUATION',
        },
      ];

      for (const tc of replaceLineFixes) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, tc.name);
        expect(diag.code, `${tc.name} code mismatch`).toBe(tc.expectedCode);
        expect(diag.suggestion, `Expected suggestion for ${tc.name}`).toBeDefined();

        const lines = tc.input.split('\n');
        const targetIdx = diag.line - 1;
        const indent = /^\s*/.exec(lines[targetIdx])?.[0] ?? '';
        lines[targetIdx] = `${indent}${diag.suggestion!}`;

        const parsed = await mermaidAPI.parse(lines.join('\n'));
        expect(parsed, `Round-trip parse failed for ${tc.name}`).toBeTruthy();
        expect(parsed.diagramType).toBe('er');
      }

      // ER_UNCLOSED_BLOCK round-trip fixes (entity EOF, entity stranded, subgraph EOF).
      const unclosedEntity = ['erDiagram', '  CUSTOMER {', '    int id PK'].join('\n');
      const unclosedEntityErr = await captureParseError(unclosedEntity);
      const unclosedEntityDiag = assertValidDiagnostic(
        unclosedEntityErr.diagnostic,
        unclosedEntity,
        'rt-unclosed-entity-eof'
      );
      expect(unclosedEntityDiag.code).toBe('ER_UNCLOSED_BLOCK');
      expect(unclosedEntityDiag.suggestion).toBe('}');
      const parsedEntity = await mermaidAPI.parse(
        `${unclosedEntity}\n  ${unclosedEntityDiag.suggestion!}`
      );
      expect(parsedEntity).toBeTruthy();
      expect(parsedEntity.diagramType).toBe('er');

      const strandedEntityLines = [
        'erDiagram',
        '  CUSTOMER {',
        '    int id PK',
        '  ORDER ||--o{ LINE_ITEM : contains',
      ];
      const strandedEntityInput = strandedEntityLines.join('\n');
      const strandedErr = await captureParseError(strandedEntityInput);
      const strandedDiag = assertValidDiagnostic(
        strandedErr.diagnostic,
        strandedEntityInput,
        'rt-unclosed-entity-stranded'
      );
      expect(strandedDiag.code).toBe('ER_UNCLOSED_BLOCK');
      expect(strandedDiag.suggestion).toBe('}');
      const fixedStranded = [
        ...strandedEntityLines.slice(0, 3),
        `  ${strandedDiag.suggestion!}`,
        ...strandedEntityLines.slice(3),
      ].join('\n');
      const parsedStranded = await mermaidAPI.parse(fixedStranded);
      expect(parsedStranded).toBeTruthy();
      expect(parsedStranded.diagramType).toBe('er');

      const unclosedSubgraph = [
        'erDiagram',
        '  subgraph Core',
        '    CUSTOMER {',
        '      int id PK',
        '    }',
      ].join('\n');
      const unclosedSubgraphErr = await captureParseError(unclosedSubgraph);
      const unclosedSubgraphDiag = assertValidDiagnostic(
        unclosedSubgraphErr.diagnostic,
        unclosedSubgraph,
        'rt-unclosed-subgraph-eof'
      );
      expect(unclosedSubgraphDiag.code).toBe('ER_UNCLOSED_BLOCK');
      expect(unclosedSubgraphDiag.suggestion).toBe('end');
      const parsedSubgraph = await mermaidAPI.parse(
        `${unclosedSubgraph}\n  ${unclosedSubgraphDiag.suggestion!}`
      );
      expect(parsedSubgraph).toBeTruthy();
      expect(parsedSubgraph.diagramType).toBe('er');
    });
  });

  describe('8. ER CJK Full-Width Punctuation & Grammar-Safe Guards', () => {
    it('pinpoints full-width colon in CJK relationship skipping valid parens', async () => {
      const input = ['erDiagram', '    客户（甲） ||--o{ 订单 ： 下单'].join('\n');
      const err = await captureParseError(input);
      const diag = assertValidDiagnostic(err.diagnostic, input, 'er-cjk-colon-skip-parens');

      expect(diag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diag.line).toBe(2);
      expect(diag.column).toBe(21);
      expect(diag.visualColumn).toBe(28);
      expect(diag.pointer.indexOf('^')).toBe(27);
      expect(diag.hint).toContain("line 2, col 21: full-width '：' -> use ':'");
      expect(diag.hint).not.toContain('（');
      expect(diag.hint).not.toContain('）');
      expect(diag.suggestion).toBe('客户（甲） ||--o{ 订单 : 下单');
      expect(diag.formatted).toContain('Try:');

      const fixed = ['erDiagram', `    ${diag.suggestion!}`].join('\n');
      const parsed = await mermaidAPI.parse(fixed);
      expect(parsed).toBeTruthy();
      expect(parsed.diagramType).toBe('er');
    });

    it('fixes full-width key commas and smart quotes in ER entity blocks', async () => {
      interface EntityFullwidthCase {
        name: string;
        input: string;
        expectedLine: number;
        expectedColumn: number;
        expectedSuggestion: string;
      }

      const cases: readonly EntityFullwidthCase[] = [
        {
          name: 'multiline-entity-key-comma',
          input: ['erDiagram', '  CUSTOMER {', '    int id PK，FK', '  }'].join('\n'),
          expectedLine: 3,
          expectedColumn: 14,
          expectedSuggestion: 'int id PK,FK',
        },
        {
          name: 'inline-entity-key-comma',
          input: ['erDiagram', '  CUSTOMER { int id PK，FK }'].join('\n'),
          expectedLine: 2,
          expectedColumn: 23,
          expectedSuggestion: 'CUSTOMER { int id PK,FK }',
        },
        {
          name: 'entity-comment-smart-quotes',
          input: ['erDiagram', '  CUSTOMER {', '    int id PK “主键”', '  }'].join('\n'),
          expectedLine: 3,
          expectedColumn: 15,
          expectedSuggestion: 'int id PK "主键"',
        },
      ];

      for (const tc of cases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, tc.name);

        expect(diag.code, `${tc.name} code mismatch`).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line).toBe(tc.expectedLine);
        expect(diag.column).toBe(tc.expectedColumn);
        expect(diag.visualColumn).toBe(tc.expectedColumn);
        expect(diag.suggestion).toBe(tc.expectedSuggestion);
        expect(diag.formatted).toContain('Try:');

        const lines = tc.input.split('\n');
        const indent = /^\s*/.exec(lines[tc.expectedLine - 1])?.[0] ?? '';
        lines[tc.expectedLine - 1] = `${indent}${diag.suggestion!}`;
        const parsed = await mermaidAPI.parse(lines.join('\n'));
        expect(parsed).toBeTruthy();
        expect(parsed.diagramType).toBe('er');
      }
    });

    it('fixes full-width commas on ER style and classDef lines and round-trips', async () => {
      // In erDiagram.jison `<style>`, non-ASCII `，` is consumed by STYLE_TEXT; verify both
      // direct diagnostic scanning and real parse-error neighborhood scanning.
      const styleRaw = ['erDiagram', '  style CUSTOMER fill:#f9f，stroke:#333'].join('\n');
      const directStyleDiag = buildErrorDiagnostic(new Error('Parse error on line 2:'), styleRaw, {
        diagramType: 'er',
      });
      expect(directStyleDiag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(directStyleDiag.line).toBe(2);
      expect(directStyleDiag.column).toBe(27);
      expect(directStyleDiag.visualColumn).toBe(27);
      expect(directStyleDiag.suggestion).toBe('style CUSTOMER fill:#f9f,stroke:#333');
      const parsedStyle = await mermaidAPI.parse(
        ['erDiagram', '  CUSTOMER', `  ${directStyleDiag.suggestion!}`].join('\n')
      );
      expect(parsedStyle).toBeTruthy();
      expect(parsedStyle.diagramType).toBe('er');

      const styleNeighborInput = [
        'erDiagram',
        '  CUSTOMER',
        '  style CUSTOMER fill:#f9f，stroke:#333',
        '  CUSTOMER ||--o{',
      ].join('\n');
      const styleNeighborErr = await captureParseError(styleNeighborInput);
      const styleNeighborDiag = assertValidDiagnostic(
        styleNeighborErr.diagnostic,
        styleNeighborInput,
        'er-style-fullwidth-neighbor'
      );
      expect(styleNeighborDiag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(styleNeighborDiag.line).toBe(3);
      expect(styleNeighborDiag.column).toBe(27);
      expect(styleNeighborDiag.visualColumn).toBe(27);
      expect(styleNeighborDiag.suggestion).toBe('style CUSTOMER fill:#f9f,stroke:#333');

      const classDefRaw = ['erDiagram', '  classDef c fill:#f9f，color:red'].join('\n');
      const classDefDiag = buildErrorDiagnostic(new Error('Parse error on line 2:'), classDefRaw, {
        diagramType: 'er',
      });
      expect(classDefDiag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(classDefDiag.line).toBe(2);
      expect(classDefDiag.column).toBe(23);
      expect(classDefDiag.visualColumn).toBe(23);
      expect(classDefDiag.suggestion).toBe('classDef c fill:#f9f,color:red');
      const parsedClassDef = await mermaidAPI.parse(
        ['erDiagram', `  ${classDefDiag.suggestion!}`].join('\n')
      );
      expect(parsedClassDef).toBeTruthy();
      expect(parsedClassDef.diagramType).toBe('er');

      const classShorthandInput = [
        'erDiagram',
        '  classDef c1 fill:#f9f',
        '  classDef c2 stroke:#333',
        '  CUSTOMER:::c1，c2',
        '  CUSTOMER ||--o{',
      ].join('\n');
      const classShorthandErr = await captureParseError(classShorthandInput);
      const classShorthandDiag = assertValidDiagnostic(
        classShorthandErr.diagnostic,
        classShorthandInput,
        'er-class-shorthand-fullwidth-comma'
      );
      expect(classShorthandDiag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(classShorthandDiag.line).toBe(4);
      expect(classShorthandDiag.column).toBe(16);
      expect(classShorthandDiag.visualColumn).toBe(16);
      expect(classShorthandDiag.suggestion).toBe('CUSTOMER:::c1,c2');
      const parsedClassShorthand = await mermaidAPI.parse(
        [
          'erDiagram',
          '  classDef c1 fill:#f9f',
          '  classDef c2 stroke:#333',
          `  ${classShorthandDiag.suggestion!}`,
        ].join('\n')
      );
      expect(parsedClassShorthand).toBeTruthy();
      expect(parsedClassShorthand.diagramType).toBe('er');
    });

    it('handles full-width brackets safely in ER relationships and subgraphs', async () => {
      // Relationship line: entity aliases `[...]` are illegal here, so `【`/`】` must NOT convert.
      // Because erDiagram.jison needs no newline between statements, `CUSTOMER【`, `"客户"`, and
      // `】 ||--o{ ORDER : places` parse validly alone; verify direct, neighborhood, and error paths.
      const relRaw = ['erDiagram', '  CUSTOMER【"客户"】 ||--o{ ORDER : places'].join('\n');
      const directRelDiag = buildErrorDiagnostic(new Error('Parse error on line 2:'), relRaw, {
        diagramType: 'er',
      });
      expect(directRelDiag.line).toBe(2);
      expect(directRelDiag.code).not.toBe('FULLWIDTH_PUNCTUATION');
      expect(directRelDiag.suggestion ?? '').not.toContain('CUSTOMER["客户"]');

      const relNeighborInput = [
        'erDiagram',
        '  CUSTOMER【"客户"】 ||--o{ ORDER : places',
        '  CUSTOMER ||--o{',
      ].join('\n');
      const relNeighborErr = await captureParseError(relNeighborInput);
      const relNeighborDiag = assertValidDiagnostic(
        relNeighborErr.diagnostic,
        relNeighborInput,
        'er-rel-fullwidth-brackets-neighbor'
      );
      expect(relNeighborDiag.line).toBe(3);
      expect(relNeighborDiag.code).not.toBe('FULLWIDTH_PUNCTUATION');
      expect(relNeighborDiag.suggestion ?? '').not.toContain('CUSTOMER["客户"]');

      const relMissingRoleInput = ['erDiagram', '  CUSTOMER【"客户"】 ||--o{ ORDER'].join('\n');
      const relMissingRoleErr = await captureParseError(relMissingRoleInput);
      const relMissingRoleDiag = assertValidDiagnostic(
        relMissingRoleErr.diagnostic,
        relMissingRoleInput,
        'er-rel-fullwidth-brackets-missing-role'
      );
      expect(relMissingRoleDiag.line).toBe(2);
      expect(relMissingRoleDiag.code).not.toBe('FULLWIDTH_PUNCTUATION');
      expect(relMissingRoleDiag.suggestion ?? '').not.toContain('CUSTOMER["客户"]');

      // Subgraph header: `【`/`】` converts cleanly to `[...]` and parses cleanly.
      const subgraphBracketInput = [
        'erDiagram',
        '  subgraph Core 【核心】',
        '    CUSTOMER',
        '  end',
      ].join('\n');
      const subgraphBracketErr = await captureParseError(subgraphBracketInput);
      const subgraphBracketDiag = assertValidDiagnostic(
        subgraphBracketErr.diagnostic,
        subgraphBracketInput,
        'er-subgraph-fullwidth-brackets'
      );
      expect(subgraphBracketDiag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(subgraphBracketDiag.line).toBe(2);
      expect(subgraphBracketDiag.column).toBe(17);
      expect(subgraphBracketDiag.visualColumn).toBe(17);
      expect(subgraphBracketDiag.suggestion).toBe('subgraph Core [核心]');
      const fixedSubgraph = [
        'erDiagram',
        `  ${subgraphBracketDiag.suggestion!}`,
        '    CUSTOMER',
        '  end',
      ].join('\n');
      const parsedSubgraph = await mermaidAPI.parse(fixedSubgraph);
      expect(parsedSubgraph).toBeTruthy();
      expect(parsedSubgraph.diagramType).toBe('er');

      // Standalone entity alias brackets: mismatched `[` + `】` throws in Jison directly, while
      // `CUSTOMER【"客户"】` (which parses as 3 entities alone) is verified directly & via lookback.
      const mismatchedEntityInput = ['erDiagram', '  CUSTOMER["客户"】'].join('\n');
      const mismatchedEntityErr = await captureParseError(mismatchedEntityInput);
      const mismatchedEntityDiag = assertValidDiagnostic(
        mismatchedEntityErr.diagnostic,
        mismatchedEntityInput,
        'er-entity-mismatched-fullwidth-bracket'
      );
      expect(mismatchedEntityDiag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(mismatchedEntityDiag.line).toBe(2);
      expect(mismatchedEntityDiag.column).toBe(16);
      expect(mismatchedEntityDiag.visualColumn).toBe(18);
      expect(mismatchedEntityDiag.suggestion).toBe('CUSTOMER["客户"]');
      const parsedMismatchedEntity = await mermaidAPI.parse(
        ['erDiagram', `  ${mismatchedEntityDiag.suggestion!}`].join('\n')
      );
      expect(parsedMismatchedEntity).toBeTruthy();
      expect(parsedMismatchedEntity.diagramType).toBe('er');

      const entityBracketRaw = ['erDiagram', '  CUSTOMER【"客户"】'].join('\n');
      const directEntityDiag = buildErrorDiagnostic(
        new Error('Parse error on line 2:'),
        entityBracketRaw,
        { diagramType: 'er' }
      );
      expect(directEntityDiag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(directEntityDiag.line).toBe(2);
      expect(directEntityDiag.column).toBe(11);
      expect(directEntityDiag.visualColumn).toBe(11);
      expect(directEntityDiag.suggestion).toBe('CUSTOMER["客户"]');
      const parsedEntity = await mermaidAPI.parse(
        ['erDiagram', `  ${directEntityDiag.suggestion!}`].join('\n')
      );
      expect(parsedEntity).toBeTruthy();
      expect(parsedEntity.diagramType).toBe('er');

      const entityNeighborInput = ['erDiagram', '  CUSTOMER【"客户"】', '  CUSTOMER ||--o{'].join(
        '\n'
      );
      const entityNeighborErr = await captureParseError(entityNeighborInput);
      const entityNeighborDiag = assertValidDiagnostic(
        entityNeighborErr.diagnostic,
        entityNeighborInput,
        'er-entity-fullwidth-brackets-neighbor'
      );
      expect(entityNeighborDiag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(entityNeighborDiag.line).toBe(2);
      expect(entityNeighborDiag.column).toBe(11);
      expect(entityNeighborDiag.visualColumn).toBe(11);
      expect(entityNeighborDiag.suggestion).toBe('CUSTOMER["客户"]');

      // Valid CJK bracket entity `订单【VIP】` (without `"..."`) must not misfire on lookback.
      const validBracketInput = ['erDiagram', '  订单【VIP】', '  CUSTOMER ||--o{'].join('\n');
      const validBracketErr = await captureParseError(validBracketInput);
      const validBracketDiag = assertValidDiagnostic(
        validBracketErr.diagnostic,
        validBracketInput,
        'er-valid-cjk-brackets-zero-fp'
      );
      expect(validBracketDiag.line).toBe(3);
      expect(validBracketDiag.code).not.toBe('FULLWIDTH_PUNCTUATION');
    });

    it('has zero false positives on CJK attributes, accDescr, quotes, and roles', async () => {
      const exemptCases: readonly { name: string; input: string; expectedLine: number }[] = [
        {
          name: 'cjk-comma-in-attribute-name-same-block',
          input: [
            'erDiagram',
            '  CUSTOMER {',
            '    string 姓名，昵称',
            '    string @bad',
            '  }',
          ].join('\n'),
          expectedLine: 4,
        },
        {
          name: 'cjk-comma-in-attribute-name-body-scan',
          input: [
            'erDiagram',
            '  CUSTOMER {',
            '    int id PK',
            '    string 姓名，昵称',
            '  }',
            '  CUSTOMER ||--o{',
          ].join('\n'),
          expectedLine: 6,
        },
        {
          name: 'single-line-accdescr-brace-block',
          input: ['erDiagram', '  accDescr { 描述：测试 }', '  CUSTOMER ||--o{'].join('\n'),
          expectedLine: 3,
        },
        {
          name: 'multiline-accdescr-block',
          input: [
            'erDiagram',
            '  accDescr {',
            '    描述：测试',
            '    订单（主表）',
            '  }',
            '  CUSTOMER ||--o{',
          ].join('\n'),
          expectedLine: 6,
        },
        {
          name: 'single-line-acctitle-and-accdescr',
          input: [
            'erDiagram',
            '  accTitle: 订单标题：测试',
            '  accDescr: 订单描述：测试',
            '  CUSTOMER ||--o{',
          ].join('\n'),
          expectedLine: 4,
        },
        {
          name: 'post-colon-cjk-role-punctuation',
          input: [
            'erDiagram',
            '  CUSTOMER',
            '  客户 ||--o{ 订单 : 下单（线上），测试',
            '  CUSTOMER ||--o{',
          ].join('\n'),
          expectedLine: 4,
        },
        {
          name: 'backticked-cjk-attribute-comma',
          input: [
            'erDiagram',
            '  CUSTOMER {',
            '    int id PK',
            '    string `姓名，昵称`',
            '    string @bad',
            '  }',
          ].join('\n'),
          expectedLine: 5,
        },
        {
          name: 'double-quoted-attribute-comment-cjk',
          input: [
            'erDiagram',
            '  CUSTOMER {',
            '    string name "说明：测试，备注"',
            '    string @bad',
            '  }',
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

      // Unclosed opening line `accDescr { 描述：测试` must not be flagged as FULLWIDTH_PUNCTUATION.
      const unclosedAccDescrRaw = ['erDiagram', '  accDescr { 描述：测试'].join('\n');
      const unclosedAccDescrDiag = buildErrorDiagnostic(
        new Error('Parse error on line 2:'),
        unclosedAccDescrRaw,
        { diagramType: 'er' }
      );
      expect(unclosedAccDescrDiag.code).not.toBe('FULLWIDTH_PUNCTUATION');
    });
  });

  describe('9. Flagship Port 16473 Comparison Fixtures (Blueprint Part 3)', () => {
    interface Port16473ErFixture {
      id: string;
      input: string;
      expectedCode: string;
      expectedLine: number;
      expectedColumn: number;
      expectedVisualColumn: number;
      expectedSuggestion: string;
    }

    const fixtures: readonly Port16473ErFixture[] = [
      {
        id: '13-er-missing-role-label',
        input: [
          '---',
          'title: E-Commerce Schema',
          '---',
          'erDiagram',
          '    CUSTOMER {',
          '        int id PK',
          '        string email UK',
          '    }',
          '    CUSTOMER ||--o{ ORDER',
        ].join('\n'),
        expectedCode: 'ER_MISSING_ROLE_LABEL',
        expectedLine: 9,
        expectedColumn: 26,
        expectedVisualColumn: 26,
        expectedSuggestion: 'CUSTOMER ||--o{ ORDER : relates_to',
      },
      {
        id: '14-er-invalid-arrow',
        input: [
          'erDiagram',
          '    CUSTOMER ||--o{ ORDER : places',
          '    ORDER --> LINE_ITEM : contains',
        ].join('\n'),
        expectedCode: 'ER_INVALID_ARROW',
        expectedLine: 3,
        expectedColumn: 11,
        expectedVisualColumn: 11,
        expectedSuggestion: 'ORDER ||--o{ LINE_ITEM : contains',
      },
      {
        id: '15-er-attr-space-separated-keys',
        input: [
          'erDiagram',
          '    ORDER_ITEM {',
          '        int order_id PK FK',
          '        int product_id PK, FK',
          '        int quantity',
          '    }',
        ].join('\n'),
        expectedCode: 'ER_ATTR_SPACE_SEPARATED_KEYS',
        expectedLine: 3,
        expectedColumn: 25,
        expectedVisualColumn: 25,
        expectedSuggestion: 'int order_id PK, FK',
      },
      {
        id: '16-er-cjk-fullwidth',
        input: ['erDiagram', '    客户（甲） ||--o{ 订单 ： 下单'].join('\n'),
        expectedCode: 'FULLWIDTH_PUNCTUATION',
        expectedLine: 2,
        expectedColumn: 21,
        expectedVisualColumn: 28,
        expectedSuggestion: '客户（甲） ||--o{ 订单 : 下单',
      },
    ];

    for (const fixture of fixtures) {
      it(`matches exact contract and round-trips cleanly for fixture ${fixture.id}`, async () => {
        const err = await captureParseError(fixture.input);
        const diag = assertValidDiagnostic(err.diagnostic, fixture.input, fixture.id);

        expect(diag.code).toBe(fixture.expectedCode);
        expect(diag.line).toBe(fixture.expectedLine);
        expect(diag.column).toBe(fixture.expectedColumn);
        expect(diag.visualColumn).toBe(fixture.expectedVisualColumn);
        expect(diag.pointer.indexOf('^')).toBe(fixture.expectedVisualColumn - 1);
        expect(diag.suggestion).toBe(fixture.expectedSuggestion);
        expect(diag.suggestion!.length).toBeLessThanOrEqual(68);
        expect(getVisualColumnWidth(diag.suggestion!)).toBeLessThanOrEqual(68);
        expect(diag.formatted).toContain('Try:');
        expect(diag.formatted).toContain(fixture.expectedSuggestion);

        const lines = fixture.input.split('\n');
        const targetIdx = fixture.expectedLine - 1;
        const indent = /^\s*/.exec(lines[targetIdx])?.[0] ?? '';
        lines[targetIdx] = `${indent}${diag.suggestion!}`;
        const parsed = await mermaidAPI.parse(lines.join('\n'));
        expect(parsed).toBeTruthy();
        expect(parsed.diagramType).toBe('er');
      });
    }
  });

  describe('10. 50KB+ Adversarial O(N) Probes for PR #2G-2 ER Detectors', () => {
    it('runs 50KB+ adversarial ER Part 2 detector probes in <250ms with bounded output', () => {
      // Warm up JIT once.
      buildErrorDiagnostic(new Error('Parse error on line 2:'), 'erDiagram\n  A --> B : x', {
        diagramType: 'er',
      });

      const manyKeysPayload = `${'PK, '.repeat(6_500)}${'PK '.repeat(8_500)}FK`;
      const arrowBurstPayload = `${'--> '.repeat(6_500)}${'||--o{ '.repeat(3_600)}`;
      const strandedPadLines = Array.from(
        { length: 1_000 },
        (_, idx) => `    string attr_${String(idx).padStart(4, '0')} "${'x'.repeat(28)}"`
      );
      const unclosedStrandedLines = [
        'erDiagram',
        '  CUSTOMER {',
        ...strandedPadLines,
        '  ORDER ||--o{ LINE_ITEM : contains',
      ];
      const unclosedStrandedRaw = unclosedStrandedLines.join('\n');

      interface AdversarialErProbe {
        name: string;
        raw: string;
        errorLine: number;
        expectedCode?: string;
        expectedLine?: number;
        expectedSuggestion?: string;
      }

      const probes: readonly AdversarialErProbe[] = [
        {
          name: '50kb-attr-many-keys',
          raw: `erDiagram\n  CUSTOMER {\n    int id ${manyKeysPayload}\n  }`,
          errorLine: 3,
          expectedCode: 'ER_ATTR_SPACE_SEPARATED_KEYS',
        },
        {
          name: '50kb-attr-unclosed-angles-parens',
          raw: `erDiagram\n  CUSTOMER {\n    Type${'<('.repeat(25_000)} name\n  }`,
          errorLine: 3,
        },
        {
          name: '50kb-invalid-arrow-burst',
          raw: `erDiagram\n  CUSTOMER ${arrowBurstPayload}ORDER : has`,
          errorLine: 2,
        },
        {
          name: '50kb-er-fullwidth-burst',
          raw: `erDiagram\n  style CUSTOMER ${'，：'.repeat(25_000)}`,
          errorLine: 2,
          expectedCode: 'FULLWIDTH_PUNCTUATION',
        },
        {
          name: '50kb-er-entity-fullwidth-commas',
          raw: `erDiagram\n  CUSTOMER {\n    int id ${'PK，'.repeat(17_000)}FK\n  }`,
          errorLine: 3,
          expectedCode: 'FULLWIDTH_PUNCTUATION',
        },
        {
          name: '50kb-unclosed-entity-stranded',
          raw: unclosedStrandedRaw,
          errorLine: unclosedStrandedLines.length,
          expectedCode: 'ER_UNCLOSED_BLOCK',
          expectedLine: 2,
          expectedSuggestion: '}',
        },
      ];

      for (const probe of probes) {
        expect(probe.raw.length, `${probe.name} should be >= 50KB`).toBeGreaterThanOrEqual(50_000);

        const started = performance.now();
        const diag = buildErrorDiagnostic(
          new Error(`Parse error on line ${probe.errorLine}:`),
          probe.raw,
          { diagramType: 'er' }
        );
        const elapsedMs = performance.now() - started;

        expect(elapsedMs, `Exceeded 250ms budget for ${probe.name}`).toBeLessThan(250);
        expect(Number.isFinite(diag.line), `Invalid line for ${probe.name}`).toBe(true);
        expect(diag.line).toBeGreaterThanOrEqual(1);
        if (probe.expectedCode !== undefined) {
          expect(diag.code, `Unexpected code for ${probe.name}`).toBe(probe.expectedCode);
        }
        if (probe.expectedLine !== undefined) {
          expect(diag.line, `Unexpected line for ${probe.name}`).toBe(probe.expectedLine);
        }
        if (probe.expectedSuggestion !== undefined) {
          expect(diag.suggestion, `Unexpected suggestion for ${probe.name}`).toBe(
            probe.expectedSuggestion
          );
        }
        expect(
          (diag.hint ?? '').length,
          `Unbounded hint length for ${probe.name}`
        ).toBeLessThanOrEqual(500);
        expect(
          (diag.suggestion ?? '').length,
          `Unbounded suggestion length for ${probe.name}`
        ).toBeLessThanOrEqual(160);
      }
    });
  });

  describe('11. PR #2G-4a ER Infrastructure Hardening (Scanner, Headers, Inline Comments, Quotes, Extra Closers & Paren Blocks)', () => {
    async function assertErParsesCleanly(input: string, label: string): Promise<void> {
      try {
        const res = await mermaidAPI.parse(input);
        expect(Boolean(res), `${label}: expected truthy parse result`).toBe(true);
        if (typeof res === 'object' && res !== null) {
          expect(res.diagramType, `${label}: expected er diagramType`).toBe('er');
        }
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        throw new Error(`${label} unexpectedly failed mermaidAPI.parse():\n${msg}`);
      }
    }

    async function applyErSuggestionAndParse(
      input: string,
      lineNumber: number,
      suggestion: string | undefined
    ): Promise<void> {
      expect(suggestion, `Expected copy-pastable Try: suggestion for:\n${input}`).toBeDefined();
      const lines = input.replace(/\r\n?/g, '\n').split('\n');
      lines[lineNumber - 1] = suggestion!;
      const patched = lines.join('\n');
      await assertErParsesCleanly(patched, `Fixed ER diagram:\n${patched}`);
    }

    it('upgrades scanErDiagramStructure with backtick, quote, and extra-closer tracking while preserving empty-input lock', () => {
      const emptyStructure = scanErDiagramStructure([]);
      expect(emptyStructure).toEqual({
        unclosedBlocks: [],
        lineContexts: [],
      });
      expect(Object.keys(emptyStructure).sort()).toEqual(['lineContexts', 'unclosedBlocks']);

      const backtickLines = ['erDiagram', '  CUSTOMER {', '    string `user_name', '  }'];
      const backtickStructure = scanErDiagramStructure(backtickLines);
      expect(backtickStructure.unclosedBacktickInEntity).toBeDefined();
      expect(backtickStructure.unclosedBacktickInEntity).toMatchObject({
        line: 3,
        col: 12,
        entityLine: 2,
      });
      expect(backtickStructure.unclosedBlocks).toHaveLength(1);
      expect(backtickStructure.unclosedBlocks[0]).toMatchObject({
        kind: 'entity',
        line: 2,
        col: 3,
        name: 'CUSTOMER',
      });
      expect(backtickStructure.extraCloseBraces).toBeUndefined();

      const eofQuoteBlock = ['erDiagram', '  CUSTOMER {', '    int id PK "primary key', '  }'];
      const eofQuoteBlockStructure = scanErDiagramStructure(eofQuoteBlock);
      expect(eofQuoteBlockStructure.unclosedOrSwallowedQuote).toBeDefined();
      expect(eofQuoteBlockStructure.unclosedOrSwallowedQuote).toMatchObject({
        openLine: 3,
        openCol: 15,
        inEntityBlock: true,
      });
      expect(eofQuoteBlockStructure.unclosedOrSwallowedQuote?.closedOnLine).toBeUndefined();

      const eofQuoteTop = ['erDiagram', '  CUSTOMER ||--o{ ORDER : "places'];
      const eofQuoteTopStructure = scanErDiagramStructure(eofQuoteTop);
      expect(eofQuoteTopStructure.unclosedOrSwallowedQuote).toBeDefined();
      expect(eofQuoteTopStructure.unclosedOrSwallowedQuote).toMatchObject({
        openLine: 2,
        openCol: 27,
        inEntityBlock: false,
      });
      expect(eofQuoteTopStructure.unclosedOrSwallowedQuote?.closedOnLine).toBeUndefined();

      const swallowedQuoteBlock = [
        'erDiagram',
        '  CUSTOMER {',
        '    int id PK "unclosed comment',
        '    string name "second comment"',
        '  }',
      ];
      const swallowedStructure = scanErDiagramStructure(swallowedQuoteBlock);
      expect(swallowedStructure.unclosedOrSwallowedQuote).toBeDefined();
      expect(swallowedStructure.unclosedOrSwallowedQuote).toMatchObject({
        openLine: 3,
        openCol: 15,
        closedOnLine: 4,
        inEntityBlock: true,
      });

      const strayClosers = [
        'erDiagram',
        '  CUSTOMER }o--|| ORDER : places',
        '  ORDER }|--|| ITEM : contains',
        '  CUSTOMER {',
        '    int id PK',
        '  }',
        '  }',
        '  end',
      ];
      const strayStructure = scanErDiagramStructure(strayClosers);
      expect(strayStructure.unclosedBlocks).toEqual([]);
      expect(strayStructure.extraCloseBraces).toEqual([{ line: 7, col: 3 }]);
      expect(strayStructure.extraEnds).toEqual([{ line: 8, col: 3 }]);

      const cleanStructure = scanErDiagramStructure([
        'erDiagram',
        '  CUSTOMER }o--|| ORDER : places',
        '  subgraph Core',
        '    ORDER {',
        '      int id PK',
        '    }',
        '  end',
      ]);
      expect(cleanStructure.unclosedBlocks).toEqual([]);
      expect(cleanStructure.unclosedBacktickInEntity).toBeUndefined();
      expect(cleanStructure.unclosedOrSwallowedQuote).toBeUndefined();
      expect(cleanStructure.extraCloseBraces).toBeUndefined();
      expect(cleanStructure.extraEnds).toBeUndefined();
    });

    it('diagnoses ER_HEADER_SYNTAX, case-mismatch normalization, and fullwidth ER headers with live 0% TRY_FAIL and zero English-word FPs', async () => {
      const erBody = '  CUSTOMER ||--o{ ORDER : places';

      const aliasHeaders: readonly string[] = [
        'er-diagram',
        'er_diagram',
        'erd',
        'er diagram',
        'entity-relationship',
        'entity relationship diagram',
        'erDiagram_v2',
        'erdiagram_v2',
      ];
      for (const header of aliasHeaders) {
        const input = `${header}\n${erBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `er-header-alias-${header}`);
        expect(diag.code, header).toBe('ER_HEADER_SYNTAX');
        expect(diag.line, header).toBe(1);
        expect(diag.suggestion, header).toBe('erDiagram');
        await applyErSuggestionAndParse(input, diag.line, diag.suggestion);
      }

      const parsedPathBrokenHeaders: readonly string[] = [
        'erDiagram:',
        'erDiagram;',
        'erDiagram_v2',
        'erDiagram_beta',
        'erDiagram %% note',
      ];
      for (const header of parsedPathBrokenHeaders) {
        const input = `${header}\n${erBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `er-header-parsed-${header}`);
        expect(diag.code, header).toBe('ER_HEADER_SYNTAX');
        expect(diag.line, header).toBe(1);
        expect(diag.suggestion, header).toBe('erDiagram');
        await applyErSuggestionAndParse(input, diag.line, diag.suggestion);
      }

      const braceHeaderInput = `erDiagram{\n${erBody}`;
      const braceErr = await captureParseError(braceHeaderInput);
      const braceDiag = assertValidDiagnostic(
        braceErr.diagnostic,
        braceHeaderInput,
        'er-header-brace'
      );
      expect(braceDiag.code).toBe('ER_HEADER_SYNTAX');
      expect(braceDiag.line).toBe(1);
      if (braceDiag.suggestion !== undefined) {
        await applyErSuggestionAndParse(braceHeaderInput, braceDiag.line, braceDiag.suggestion);
      }

      const caseFixHeaders: readonly string[] = ['erdiagram:', 'erdiagram;', 'erdiagram %% note'];
      for (const header of caseFixHeaders) {
        const input = `${header}\n${erBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `er-case-fix-${header}`);
        expect(diag.code, header).toBe('HEADER_CASE_MISMATCH');
        expect(diag.line, header).toBe(1);
        expect(diag.column, header).toBe(1);
        expect(diag.suggestion, header).toBe('erDiagram');
        await applyErSuggestionAndParse(input, diag.line, diag.suggestion);
      }

      const inlineDirectionCase = `erdiagram LR\n${erBody}`;
      const dirErr = await captureParseError(inlineDirectionCase);
      const dirDiag = assertValidDiagnostic(
        dirErr.diagnostic,
        inlineDirectionCase,
        'er-case-inline-direction-lr'
      );
      expect(dirDiag.code).toBe('HEADER_CASE_MISMATCH');
      expect(dirDiag.line).toBe(1);
      expect(dirDiag.column).toBe(1);
      expect(dirDiag.suggestion).toBeUndefined();
      expect(dirDiag.hint ?? '').toContain('direction LR');

      const fullwidthHeaders: readonly string[] = ['ｅｒDiagram', 'er－diagram', 'ｅｒｄ'];
      for (const header of fullwidthHeaders) {
        const input = `${header}\n${erBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `er-fw-header-${header}`);
        expect(diag.code, header).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line, header).toBe(1);
        expect(diag.suggestion, header).toBe('erDiagram');
        await applyErSuggestionAndParse(input, diag.line, diag.suggestion);
      }

      const excludedEnglishWords: readonly string[] = [
        'err',
        'error',
        'era',
        'herd',
        'nerd',
        'order',
        'entity',
      ];
      for (const word of excludedEnglishWords) {
        const input = `${word}\n  hello world`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `er-excluded-word-${word}`);
        expect(diag.code, word).toBe('UNKNOWN_DIAGRAM');
        expect(diag.suggestion, word).toBeUndefined();
      }
    });

    it('diagnoses ER_INLINE_COMMENT inside entity blocks, at top level, and on bare %% lines with zero-FP valid percent contexts', async () => {
      const entityInline = [
        'erDiagram',
        '  CUSTOMER {',
        '    int id PK %% primary key',
        '  }',
      ].join('\n');
      const errEntity = await captureParseError(entityInline);
      const diagEntity = assertValidDiagnostic(
        errEntity.diagnostic,
        entityInline,
        'er-inline-comment-entity'
      );
      expect(diagEntity.code).toBe('ER_INLINE_COMMENT');
      expect(diagEntity.line).toBe(3);
      expect(diagEntity.column).toBe(15);
      expect(diagEntity.suggestion?.trim()).toBe('int id PK');
      await applyErSuggestionAndParse(entityInline, diagEntity.line, diagEntity.suggestion);

      const relationshipInline = ['erDiagram', '  CUSTOMER ||--o{ ORDER : places %% note'].join(
        '\n'
      );
      const errRelationship = await captureParseError(relationshipInline);
      const diagRelationship = assertValidDiagnostic(
        errRelationship.diagnostic,
        relationshipInline,
        'er-inline-comment-relationship'
      );
      expect(diagRelationship.code).toBe('ER_INLINE_COMMENT');
      expect(diagRelationship.line).toBe(2);
      expect(diagRelationship.column).toBe(34);
      expect(diagRelationship.suggestion?.trim()).toBe('CUSTOMER ||--o{ ORDER : places');
      await applyErSuggestionAndParse(
        relationshipInline,
        diagRelationship.line,
        diagRelationship.suggestion
      );

      const entityHeaderInline = [
        'erDiagram',
        '  CUSTOMER { %% entity',
        '    int id PK',
        '  }',
      ].join('\n');
      const errHeader = await captureParseError(entityHeaderInline);
      const diagHeader = assertValidDiagnostic(
        errHeader.diagnostic,
        entityHeaderInline,
        'er-inline-comment-entity-header'
      );
      expect(diagHeader.code).toBe('ER_INLINE_COMMENT');
      expect(diagHeader.line).toBe(2);
      expect(diagHeader.column).toBe(14);
      expect(diagHeader.suggestion?.trim()).toBe('CUSTOMER {');
      await applyErSuggestionAndParse(entityHeaderInline, diagHeader.line, diagHeader.suggestion);

      const bareInBlock = ['erDiagram', '  CUSTOMER {', '    %%', '    int id PK', '  }'].join(
        '\n'
      );
      const errBareBlock = await captureParseError(bareInBlock);
      const diagBareBlock = assertValidDiagnostic(
        errBareBlock.diagnostic,
        bareInBlock,
        'er-bare-percent-block'
      );
      expect(diagBareBlock.code).toBe('ER_INLINE_COMMENT');
      expect(diagBareBlock.line).toBe(3);
      expect(diagBareBlock.column).toBe(5);
      expect(diagBareBlock.suggestion).toBeUndefined();

      const bareTopLevel = ['erDiagram', '  %%', '  CUSTOMER ||--o{ ORDER : places'].join('\n');
      const errBareTop = await captureParseError(bareTopLevel);
      const diagBareTop = assertValidDiagnostic(
        errBareTop.diagnostic,
        bareTopLevel,
        'er-bare-percent-top'
      );
      expect(diagBareTop.code).toBe('ER_INLINE_COMMENT');
      expect(diagBareTop.line).toBe(2);
      expect(diagBareTop.column).toBe(3);
      expect(diagBareTop.suggestion).toBeUndefined();

      const validPercentDiagram = [
        "%%{init: {'theme': 'forest'}}%%",
        'erDiagram',
        '  %% valid comment',
        '  accTitle: Title %% valid',
        '  direction LR %% valid',
        '  CUSTOMER {',
        '    %% valid entity comment',
        '    int id PK "quoted %% ok"',
        '  }',
        '  CUSTOMER ||--o{ ORDER : "quoted %% ok"',
      ].join('\n');
      await assertErParsesCleanly(validPercentDiagram, 'er-inline-comment-zero-fp');
    });

    it('diagnoses ER_UNCLOSED_QUOTE for double quotes, backtick swallowing }, top-level roles, and cross-line swallowed quotes', async () => {
      const blockUnclosedQuote = [
        'erDiagram',
        '  CUSTOMER {',
        '    int id PK "primary key',
        '  }',
      ].join('\n');
      const errBlockQuote = await captureParseError(blockUnclosedQuote);
      const diagBlockQuote = assertValidDiagnostic(
        errBlockQuote.diagnostic,
        blockUnclosedQuote,
        'er-unclosed-quote-block'
      );
      expect(diagBlockQuote.code).toBe('ER_UNCLOSED_QUOTE');
      expect(diagBlockQuote.line).toBe(3);
      expect(diagBlockQuote.column).toBe(15);
      expect(diagBlockQuote.suggestion?.trim()).toBe('int id PK "primary key"');
      await applyErSuggestionAndParse(
        blockUnclosedQuote,
        diagBlockQuote.line,
        diagBlockQuote.suggestion
      );

      const blockUnclosedBacktick = [
        'erDiagram',
        '  CUSTOMER {',
        '    string `user_name',
        '  }',
      ].join('\n');
      const errBacktick = await captureParseError(blockUnclosedBacktick);
      const diagBacktick = assertValidDiagnostic(
        errBacktick.diagnostic,
        blockUnclosedBacktick,
        'er-unclosed-backtick-swallows-brace'
      );
      expect(diagBacktick.code).toBe('ER_UNCLOSED_QUOTE');
      expect(diagBacktick.code).not.toBe('ER_UNCLOSED_BLOCK');
      expect(diagBacktick.line).toBe(3);
      expect(diagBacktick.column).toBe(12);
      if (diagBacktick.suggestion !== undefined) {
        await applyErSuggestionAndParse(
          blockUnclosedBacktick,
          diagBacktick.line,
          diagBacktick.suggestion
        );
      }

      const topUnclosedRole = ['erDiagram', '  CUSTOMER ||--o{ ORDER : "places'].join('\n');
      const errTopQuote = await captureParseError(topUnclosedRole);
      const diagTopQuote = assertValidDiagnostic(
        errTopQuote.diagnostic,
        topUnclosedRole,
        'er-unclosed-quote-top-role'
      );
      expect(diagTopQuote.code).toBe('ER_UNCLOSED_QUOTE');
      expect(diagTopQuote.line).toBe(2);
      expect(diagTopQuote.column).toBe(27);
      expect(diagTopQuote.suggestion?.trim()).toBe('CUSTOMER ||--o{ ORDER : "places"');
      await applyErSuggestionAndParse(topUnclosedRole, diagTopQuote.line, diagTopQuote.suggestion);

      const crossLineBlockQuote = [
        'erDiagram',
        '  CUSTOMER {',
        '    int id PK "primary key',
        '    string name "customer name"',
        '  }',
      ].join('\n');
      const errCrossBlock = await captureParseError(crossLineBlockQuote);
      const diagCrossBlock = assertValidDiagnostic(
        errCrossBlock.diagnostic,
        crossLineBlockQuote,
        'er-cross-line-swallowed-quote-block'
      );
      expect(diagCrossBlock.code).toBe('ER_UNCLOSED_QUOTE');
      expect(diagCrossBlock.line).toBe(3);
      expect(diagCrossBlock.column).toBe(15);
      expect(diagCrossBlock.suggestion).toBeUndefined();

      const crossLineTopQuote = [
        'erDiagram',
        '  CUSTOMER ||--o{ ORDER : "places',
        '  ORDER ||--o{ ITEM : "contains"',
      ].join('\n');
      const errCrossTop = await captureParseError(crossLineTopQuote);
      const diagCrossTop = assertValidDiagnostic(
        errCrossTop.diagnostic,
        crossLineTopQuote,
        'er-cross-line-swallowed-quote-top'
      );
      expect(diagCrossTop.code).toBe('ER_UNCLOSED_QUOTE');
      expect(diagCrossTop.line).toBe(2);
      expect(diagCrossTop.column).toBe(27);
      expect(diagCrossTop.suggestion).toBeUndefined();
    });

    it('diagnoses ER_EXTRA_CLOSING_TOKEN on stray } and top-level end without breaking crow-foot or valid subgraphs', async () => {
      const strayCloseBrace = ['erDiagram', '  CUSTOMER {', '    int id PK', '  }', '  }'].join(
        '\n'
      );
      const errBrace = await captureParseError(strayCloseBrace);
      const diagBrace = assertValidDiagnostic(
        errBrace.diagnostic,
        strayCloseBrace,
        'er-extra-closing-brace'
      );
      expect(diagBrace.code).toBe('ER_EXTRA_CLOSING_TOKEN');
      expect(diagBrace.line).toBe(5);
      expect(diagBrace.column).toBe(3);
      expect(diagBrace.suggestion).toBeUndefined();

      const strayBraceWithFrontmatter = [
        '---',
        'title: Stray Brace Shift',
        '---',
        'erDiagram',
        '  CUSTOMER {',
        '    int id PK',
        '  }',
        '  }',
      ].join('\n');
      const errBraceFrontmatter = await captureParseError(strayBraceWithFrontmatter);
      const diagBraceFrontmatter = assertValidDiagnostic(
        errBraceFrontmatter.diagnostic,
        strayBraceWithFrontmatter,
        'er-extra-closing-brace-frontmatter'
      );
      expect(diagBraceFrontmatter.code).toBe('ER_EXTRA_CLOSING_TOKEN');
      expect(diagBraceFrontmatter.line).toBe(8);
      expect(diagBraceFrontmatter.column).toBe(3);
      expect(diagBraceFrontmatter.suggestion).toBeUndefined();

      const strayEnd = ['erDiagram', '  CUSTOMER ||--o{ ORDER : places', '  end'].join('\n');
      const errEnd = await captureParseError(strayEnd);
      const diagEnd = assertValidDiagnostic(errEnd.diagnostic, strayEnd, 'er-extra-closing-end');
      expect(diagEnd.code).toBe('ER_EXTRA_CLOSING_TOKEN');
      expect(diagEnd.line).toBe(3);
      expect(diagEnd.column).toBe(3);
      expect(diagEnd.suggestion).toBeUndefined();

      const strayEndWithTrailingBlanks = [
        'erDiagram',
        '  CUSTOMER ||--o{ ORDER : places',
        '  end',
        '',
        '',
      ].join('\n');
      const errEndBlanks = await captureParseError(strayEndWithTrailingBlanks);
      const diagEndBlanks = assertValidDiagnostic(
        errEndBlanks.diagnostic,
        strayEndWithTrailingBlanks,
        'er-extra-closing-end-trailing-blanks'
      );
      expect(diagEndBlanks.code).toBe('ER_EXTRA_CLOSING_TOKEN');
      expect(diagEndBlanks.line).toBe(3);
      expect(diagEndBlanks.column).toBe(3);
      expect(diagEndBlanks.suggestion).toBeUndefined();

      const validClosersAndCrowFoot = [
        'erDiagram',
        '  CUSTOMER }o--|| ORDER : places',
        '  ORDER }|--|| ITEM : contains',
        '  subgraph G',
        '    ITEM {',
        '      int id PK',
        '    }',
        '  end',
      ].join('\n');
      await assertErParsesCleanly(validClosersAndCrowFoot, 'er-extra-closing-token-zero-fp');
    });

    it('diagnoses ER_ENTITY_PAREN_BLOCK on single-line/multi-line entity ( and SQL CREATE TABLE ( while preserving parameterized types', async () => {
      const singleLineParen = ['erDiagram', '  CUSTOMER ( int id PK )'].join('\n');
      const errSingle = await captureParseError(singleLineParen);
      const diagSingle = assertValidDiagnostic(
        errSingle.diagnostic,
        singleLineParen,
        'er-entity-paren-single-line'
      );
      expect(diagSingle.code).toBe('ER_ENTITY_PAREN_BLOCK');
      expect(diagSingle.line).toBe(2);
      expect(diagSingle.suggestion?.trim()).toBe('CUSTOMER { int id PK }');
      await applyErSuggestionAndParse(singleLineParen, diagSingle.line, diagSingle.suggestion);

      const multiLineParen = ['erDiagram', '  CUSTOMER (', '    int id PK', '  )'].join('\n');
      const errMulti = await captureParseError(multiLineParen);
      const diagMulti = assertValidDiagnostic(
        errMulti.diagnostic,
        multiLineParen,
        'er-entity-paren-multi-line'
      );
      expect(diagMulti.code).toBe('ER_ENTITY_PAREN_BLOCK');
      expect(diagMulti.line).toBe(2);
      expect(diagMulti.suggestion).toBeUndefined();

      const sqlCreateTable = ['erDiagram', '  CREATE TABLE Users (', '    int id PK', '  )'].join(
        '\n'
      );
      const errCreate = await captureParseError(sqlCreateTable);
      const diagCreate = assertValidDiagnostic(
        errCreate.diagnostic,
        sqlCreateTable,
        'er-sql-create-table-paren'
      );
      expect(diagCreate.code).toBe('ER_ENTITY_PAREN_BLOCK');
      expect(diagCreate.line).toBe(2);
      expect(diagCreate.suggestion).toBeUndefined();

      const validParameterizedTypes = [
        'erDiagram',
        '  PRODUCT {',
        '    VARCHAR(255) name',
        '    DECIMAL(10,2) price',
        '  }',
      ].join('\n');
      await assertErParsesCleanly(validParameterizedTypes, 'er-paren-block-zero-fp-sql-types');
    });

    it('processes 450KB ER inputs in linear time (<500ms) and preserves stranded-line ER_UNCLOSED_BLOCK yield', async () => {
      const manyAttributes = Array.from(
        { length: 10_000 },
        (_, idx) => `    string attr_${String(idx).padStart(5, '0')} "description text here"`
      );
      const raw10kAttrs = [
        'erDiagram',
        '  CUSTOMER {',
        ...manyAttributes,
        '    string last_field "unclosed quote',
        '  }',
      ].join('\n');
      const raw450kQuote = [
        'erDiagram',
        '  CUSTOMER {',
        `    int id PK "${'a'.repeat(450_000)}`,
        '  }',
      ].join('\n');
      const raw450kStrayBrace = [
        'erDiagram',
        '  CUSTOMER {',
        `    int id PK "${'a'.repeat(450_000)}"`,
        '  }',
        '  }',
      ].join('\n');
      const raw450kInlineComment = [
        'erDiagram',
        '  CUSTOMER {',
        `    int id PK %% ${'x'.repeat(450_000)}`,
        '  }',
      ].join('\n');

      const probes: readonly {
        name: string;
        raw: string;
        errorMessage: string;
        expectedCode: string;
        expectedLine: number;
        expectedColumn?: number;
        expectUndefinedSuggestion?: boolean;
      }[] = [
        {
          name: '450kb-10k-attributes-unclosed-quote',
          raw: raw10kAttrs,
          errorMessage: "Parse error on line 10003:\nExpecting 'BLOCK_STOP', got '\"'",
          expectedCode: 'ER_UNCLOSED_QUOTE',
          expectedLine: 10_003,
        },
        {
          name: '450kb-long-line-unclosed-quote',
          raw: raw450kQuote,
          errorMessage: "Parse error on line 3:\nExpecting 'BLOCK_STOP', got '\"'",
          expectedCode: 'ER_UNCLOSED_QUOTE',
          expectedLine: 3,
          expectedColumn: 15,
          expectUndefinedSuggestion: true,
        },
        {
          name: '450kb-long-line-stray-brace',
          raw: raw450kStrayBrace,
          errorMessage: "Parse error on line 5:\nExpecting 'EOF', got '}'",
          expectedCode: 'ER_EXTRA_CLOSING_TOKEN',
          expectedLine: 5,
          expectedColumn: 3,
          expectUndefinedSuggestion: true,
        },
        {
          name: '450kb-long-line-inline-comment',
          raw: raw450kInlineComment,
          errorMessage: "Parse error on line 3:\nExpecting 'BLOCK_STOP', got '%'",
          expectedCode: 'ER_INLINE_COMMENT',
          expectedLine: 3,
          expectedColumn: 15,
        },
      ];

      for (const probe of probes) {
        expect(probe.raw.length, `${probe.name} should be >= 450KB`).toBeGreaterThanOrEqual(
          450_000
        );
        expect(probe.raw.length, `${probe.name} must stay under 500KB guard`).toBeLessThan(500_000);

        const started = performance.now();
        const diag = buildErrorDiagnostic(new Error(probe.errorMessage), probe.raw, {
          diagramType: 'er',
        });
        const elapsedMs = performance.now() - started;

        expect(elapsedMs, `${probe.name} took ${elapsedMs.toFixed(1)}ms`).toBeLessThan(500);
        expect(diag.code, probe.name).toBe(probe.expectedCode);
        expect(diag.line, probe.name).toBe(probe.expectedLine);
        if (probe.expectedColumn !== undefined) {
          expect(diag.column, probe.name).toBe(probe.expectedColumn);
        }
        if (probe.expectUndefinedSuggestion) {
          expect(diag.suggestion, probe.name).toBeUndefined();
        }
        expect((diag.hint ?? '').length, `${probe.name} bounded hint`).toBeLessThanOrEqual(500);
        expect(
          (diag.suggestion ?? '').length,
          `${probe.name} bounded suggestion`
        ).toBeLessThanOrEqual(160);
      }

      const strandedYieldCases: readonly { label: string; tail: readonly string[] }[] = [
        { label: 'stranded-order-block', tail: ['  ORDER {', '    int oid PK', '  }'] },
        { label: 'stranded-direction-lr', tail: ['  direction LR'] },
        { label: 'stranded-relationship', tail: ['  CUSTOMER ||--o{ ORDER : has'] },
      ];
      for (const tc of strandedYieldCases) {
        const input = ['erDiagram', '  CUSTOMER {', '    int id PK', ...tc.tail].join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `er-2g4a-${tc.label}`);
        expect(diag.code, tc.label).toBe('ER_UNCLOSED_BLOCK');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.column, tc.label).toBe(3);
        expect(diag.suggestion, tc.label).toBe('}');
      }
    });

    it('handles multi-line/unclosed %%{init: on ER header (Finding #6) and suppresses Try: when PK/FK/UK prefix-steals an attribute name (Finding #7)', async () => {
      const multiLineHeaderDirective = [
        'erDiagram %%{init: {',
        '  "theme": "dark" }}%% USER --> ORDER : places',
      ].join('\n');
      const errMultiDirective = await captureParseError(multiLineHeaderDirective);
      const diagMultiDirective = assertValidDiagnostic(
        errMultiDirective.diagnostic,
        multiLineHeaderDirective,
        'er-finding-6-multiline-header-directive'
      );
      expect(diagMultiDirective.code).toBe('ER_INVALID_ARROW');
      expect(diagMultiDirective.code).not.toBe('ER_HEADER_SYNTAX');
      expect(diagMultiDirective.line).toBe(2);
      expect(diagMultiDirective.suggestion).not.toBe('erDiagram');

      // Named unclosed `%%{init:` is stripped through EOF by Mermaid's live `directiveRegex` (`(?:}%{2})?`),
      // leaving a valid 0-entity ER diagram; unnamed unclosed `%%{ {` is NOT stripped and must NOT be
      // misclassified as an inline `%%` comment `ER_HEADER_SYNTAX` with `Try: erDiagram`.
      await assertErParsesCleanly(
        ['erDiagram %%{init: {"theme": "dark"}', '  USER ||--o{ ORDER : places'].join('\n'),
        'er-finding-6-named-unclosed-directive-live-parity'
      );
      const unclosedHeaderDirective = [
        'erDiagram %%{ {"theme": "dark"}',
        '  USER ||--o{ ORDER : places',
      ].join('\n');
      const errUnclosedDirective = await captureParseError(unclosedHeaderDirective);
      const diagUnclosedDirective = assertValidDiagnostic(
        errUnclosedDirective.diagnostic,
        unclosedHeaderDirective,
        'er-finding-6-unclosed-header-directive'
      );
      expect(diagUnclosedDirective.code).not.toBe('ER_HEADER_SYNTAX');
      expect(diagUnclosedDirective.suggestion).not.toBe('erDiagram');

      const parenPkSteal = ['erDiagram', '  USER (int pk-id)'].join('\n');
      const errParenPk = await captureParseError(parenPkSteal);
      const diagParenPk = assertValidDiagnostic(
        errParenPk.diagnostic,
        parenPkSteal,
        'er-finding-7-paren-pk-prefix-steal'
      );
      expect(diagParenPk.code).toBe('ER_ENTITY_PAREN_BLOCK');
      expect(diagParenPk.line).toBe(2);
      expect(diagParenPk.suggestion).toBeUndefined();

      const inlineFkSteal = ['erDiagram', '  USER {', '    int fk.code %% note', '  }'].join('\n');
      const errInlineFk = await captureParseError(inlineFkSteal);
      const diagInlineFk = assertValidDiagnostic(
        errInlineFk.diagnostic,
        inlineFkSteal,
        'er-finding-7-inline-fk-prefix-steal'
      );
      expect(diagInlineFk.code).toBe('ER_INLINE_COMMENT');
      expect(diagInlineFk.line).toBe(3);
      expect(diagInlineFk.suggestion).toBeUndefined();

      const quotePkSteal = ['erDiagram', '  USER {', '    int pk-id "primary', '  }'].join('\n');
      const errQuotePk = await captureParseError(quotePkSteal);
      const diagQuotePk = assertValidDiagnostic(
        errQuotePk.diagnostic,
        quotePkSteal,
        'er-finding-7-unclosed-quote-pk-prefix-steal'
      );
      expect(diagQuotePk.code).toBe('ER_UNCLOSED_QUOTE');
      expect(diagQuotePk.line).toBe(3);
      expect(diagQuotePk.suggestion).toBeUndefined();
    });
  });
});
