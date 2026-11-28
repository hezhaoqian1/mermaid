// cspell:ignore accdescr backticked classdef erdiagram fullwidth jison unquoted varchar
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
});
