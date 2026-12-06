// cspell:ignore railroad railraod ebnf enbf abnf anbf pge bnf nonterminal nonterminals fullwidth numval charclass acctitle accdescr rulename crlf
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import type { DiagnosticError, MermaidErrorDiagnostic } from '../errorDiagnostics.js';
import {
  buildErrorDiagnostic,
  detectRailroadMode,
  getVisualColumnWidth,
  isRailroadDiagram,
} from '../errorDiagnostics.js';
import { mermaidAPI } from '../mermaidAPI.js';

type RailroadDiagnosticError = DiagnosticError & {
  result?: unknown;
};

async function parseAndDiagnose(input: string): Promise<RailroadDiagnosticError> {
  try {
    await mermaidAPI.parse(input);
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(TypeError);
    return error as RailroadDiagnosticError;
  }
  throw new Error(`Expected mermaidAPI.parse() to reject for input:\n${input}`);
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

async function assertParsesCleanly(input: string, label: string): Promise<void> {
  try {
    const res = await mermaidAPI.parse(input);
    expect(Boolean(res), `${label}: expected truthy parse result`).toBe(true);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    throw new Error(`${label} unexpectedly failed mermaidAPI.parse():\n${msg}`);
  }
}

async function applySuggestionAndParse(
  input: string,
  lineNumber: number,
  suggestion: string | undefined
): Promise<void> {
  expect(suggestion, `Expected copy-pastable Try: suggestion for:\n${input}`).toBeDefined();
  const lines = input.replace(/\r\n?/g, '\n').split('\n');
  lines[lineNumber - 1] = suggestion!;
  const patched = lines.join('\n');
  await assertParsesCleanly(patched, `Fixed railroad diagram:\n${patched}`);
}

const EXCLUDED_ENGLISH_WORDS: readonly string[] = [
  'rail',
  'rails',
  'railing',
  'railway',
  'road',
  'roads',
  'pegs',
  'pegged',
  'pegging',
];

describe('PR #2AJ Railroad Family (`railroad-beta`, `ebnf`, `abnf`, `peg`) Diagnostics & Stress Suite', () => {
  beforeAll(() => {
    addDiagrams();
  });

  afterAll(() => {
    mermaidAPI.globalReset();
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

  describe('1. Valid Zero-FP Corpus & Diagram Identification (All 4 Sub-Grammars)', () => {
    it('parses valid diagrams cleanly across all 4 sub-grammars (IR, EBNF, ABNF, PEG) including 0-rule, comments, directives, frontmatter, and rich CJK', async () => {
      const validDiagrams: readonly { label: string; input: string }[] = [
        {
          label: 'ir-zero-rule-diagram',
          input: 'railroad-beta',
        },
        {
          label: 'ir-all-8-constructors-strings-comments-directives-frontmatter-cjk',
          input: [
            '---',
            'title: Frontmatter Railroad IR',
            '---',
            '%% 前置注释：中文全角标点（合法）',
            "%%{init: {'theme': 'forest'}}%%",
            'railroad-beta',
            '  title 语法轨道图（2026）：完整版',
            '  accTitle: 无障碍标题：轨道图',
            '  accDescr: 描述：包含全角逗号，括号（测试）',
            '  /* 块注释：中文标点：合法； */',
            '  expr = sequence(',
            '    choice(terminal("中文：终结符（1）"), terminal(\'单引号：\\"ok\\"\')),',
            '    optional(nonterminal("Item")),',
            '    oneOrMore(terminal("a")),',
            '    zeroOrMore(special("任意字符：说明（2026）"))',
            '  ) ;',
          ].join('\n'),
        },
        {
          label: 'ebnf-full-syntax-comments-frontmatter-cjk',
          input: [
            '---',
            'title: Frontmatter Railroad EBNF',
            '---',
            '%% EBNF 前置注释：合法',
            'railroad-ebnf-beta',
            '  title 扩展巴科斯范式（2026）：示例',
            '  accTitle: EBNF 标题：测试',
            '  accDescr {',
            '    多行无障碍描述：支持全角标点（2026），合法',
            '  }',
            '  /* C 风格块注释：中文（ok） */',
            '  (* ISO 块注释：中文标点，合法； *)',
            '  digit = "0" | "1" | "2" ;',
            '  ident ::= ( "甲" | "乙" ) , [ "丙" ] , { digit } , digit? , digit* , digit+ ;',
            '  clean = ? 任意中文字符：排除分号（合法） ? - "x" ;',
          ].join('\n'),
        },
        {
          label: 'abnf-full-syntax-numvals-repeats-frontmatter-cjk',
          input: [
            '---',
            'title: Frontmatter Railroad ABNF',
            '---',
            '%% ABNF 注释：中文全角标点（2026）',
            'railroad-abnf-beta',
            '  title 增强巴科斯范式（2026）：RFC 5234',
            '  accTitle: ABNF 标题：数字与字符',
            '  accDescr: 描述：包含全角标点（测试），合法',
            '  hex-upper = %x41-5A ;',
            '  digits = %d48.49 / %b01 ;',
            '  token = 1*DIGIT / *DIGIT / 1*3DIGIT / 3DIGIT ;',
            '  labeled = ( "中文：字面量（2026）" / [ hex-upper ] ) ;',
          ].join('\n'),
        },
        {
          label: 'peg-full-syntax-predicates-suffixes-hash-comments-frontmatter-cjk',
          input: [
            '---',
            'title: Frontmatter Railroad PEG',
            '---',
            '%% PEG 前置百分号注释：合法',
            'railroad-peg-beta',
            '  title 解析表达文法（2026）：PEG',
            '  accTitle: PEG 标题：示例',
            '  accDescr: 描述：支持中文全角标点（测试）',
            '  # PEG 井号注释：中文标点（2026），合法；',
            '  Expr <- &("甲") "甲"+ / !("乙") . / ("丙" / \'丁\')* / "戊"? ;',
          ].join('\n'),
        },
      ];

      for (const tc of validDiagrams) {
        await assertParsesCleanly(tc.input, tc.label);
      }
    });

    it('identifies all 4 railroad diagram types and modes while excluding other diagrams and ordinary English words', () => {
      expect(isRailroadDiagram('railroad')).toBe(true);
      expect(isRailroadDiagram('railroadEbnf')).toBe(true);
      expect(isRailroadDiagram('railroadAbnf')).toBe(true);
      expect(isRailroadDiagram('railroadPeg')).toBe(true);
      expect(isRailroadDiagram('railroad-beta')).toBe(true);
      expect(isRailroadDiagram(undefined, 'railroad-beta')).toBe(true);
      expect(isRailroadDiagram(undefined, 'railroad-ebnf-beta')).toBe(true);
      expect(isRailroadDiagram(undefined, 'railroad-abnf-beta')).toBe(true);
      expect(isRailroadDiagram(undefined, 'railroad-peg-beta')).toBe(true);
      expect(isRailroadDiagram(undefined, '%%{init: {}}%% railroad-ebnf-beta')).toBe(true);

      expect(detectRailroadMode('railroad')).toBe('ir');
      expect(detectRailroadMode('railroadEbnf')).toBe('ebnf');
      expect(detectRailroadMode('railroadAbnf')).toBe('abnf');
      expect(detectRailroadMode('railroadPeg')).toBe('peg');
      expect(detectRailroadMode(undefined, 'railroad-beta')).toBe('ir');
      expect(detectRailroadMode(undefined, 'railroad-ebnf-beta')).toBe('ebnf');
      expect(detectRailroadMode(undefined, 'railroad-abnf-beta')).toBe('abnf');
      expect(detectRailroadMode(undefined, 'railroad-peg-beta')).toBe('peg');

      expect(isRailroadDiagram('flowchart')).toBe(false);
      expect(isRailroadDiagram('unknown')).toBe(false);
      expect(isRailroadDiagram('error', 'railroad-beta')).toBe(false);
      expect(isRailroadDiagram(undefined, 'flowchart TD')).toBe(false);
      expect(detectRailroadMode('flowchart')).toBeUndefined();
      expect(detectRailroadMode('error', 'railroad-beta')).toBeUndefined();

      for (const word of EXCLUDED_ENGLISH_WORDS) {
        expect(isRailroadDiagram(undefined, word), word).toBe(false);
        expect(detectRailroadMode(undefined, word), word).toBeUndefined();
      }
    });

    it('never produces RAILROAD_* codes or suggests railroad-* on ordinary English words or bare peg without <- via live mermaidAPI.parse', async () => {
      for (const word of EXCLUDED_ENGLISH_WORDS) {
        const input = `${word}\n  a = "1" ;`;
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `rr-excluded-${word}`);
        expect(diag.code ?? '', word).not.toMatch(/^RAILROAD_/);
        expect(diag.suggestion ?? '', word).not.toMatch(/railroad/i);
        expect(diag.hint ?? '', word).not.toMatch(/railroad/i);
      }

      const barePeg = ['peg', '  hello world'].join('\n');
      const errPeg = await parseAndDiagnose(barePeg);
      const diagPeg = assertValidDiagnostic(errPeg.diagnostic, barePeg, 'rr-excluded-bare-peg');
      expect(diagPeg.code ?? '').not.toMatch(/^RAILROAD_/);
      expect(diagPeg.suggestion ?? '').not.toMatch(/railroad/i);
      expect(diagPeg.hint ?? '').not.toMatch(/railroad/i);
    });
  });

  describe('2. Header Diagnostics & 0% TRY_FAIL Suppression (All 4 Sub-Grammars)', () => {
    it('diagnoses HEADER_CASE_MISMATCH across all 4 railroad sub-grammars with live-verified lowercase Try:', async () => {
      const caseHeaders: readonly { header: string; body: string; expectedTry: string }[] = [
        { header: 'Railroad-beta', body: '  a = terminal("x") ;', expectedTry: 'railroad-beta' },
        {
          header: 'RAILROAD-EBNF-BETA',
          body: '  digit = "0" | "1" ;',
          expectedTry: 'railroad-ebnf-beta',
        },
        {
          header: 'Railroad-Abnf-Beta',
          body: '  digit = "0" / "1" ;',
          expectedTry: 'railroad-abnf-beta',
        },
        {
          header: 'RAILROAD-PEG-BETA',
          body: '  Digit <- "0" / "1" ;',
          expectedTry: 'railroad-peg-beta',
        },
      ];

      for (const tc of caseHeaders) {
        const input = `${tc.header}\n${tc.body}`;
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `rr-case-${tc.header}`);
        expect(diag.code, tc.header).toBe('HEADER_CASE_MISMATCH');
        expect(diag.line, tc.header).toBe(1);
        expect(diag.column, tc.header).toBe(1);
        expect(diag.suggestion, tc.header).toBe(tc.expectedTry);
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses RAILROAD_HEADER_SYNTAX across aliases (all 4 modes, body-gated peg) and suffix/glued header errors with live-verified Try:', async () => {
      const aliasCases: readonly { header: string; body: string; expectedTry: string }[] = [
        { header: 'railroad', body: '  a = terminal("x") ;', expectedTry: 'railroad-beta' },
        { header: 'railroad_beta', body: '  a = terminal("x") ;', expectedTry: 'railroad-beta' },
        {
          header: 'railroadDiagram',
          body: '  a = terminal("x") ;',
          expectedTry: 'railroad-beta',
        },
        {
          header: 'syntax-diagram',
          body: '  a = terminal("x") ;',
          expectedTry: 'railroad-beta',
        },
        {
          header: 'railroad-ebnf',
          body: '  digit = "0" | "1" ;',
          expectedTry: 'railroad-ebnf-beta',
        },
        { header: 'ebnf', body: '  digit = "0" | "1" ;', expectedTry: 'railroad-ebnf-beta' },
        { header: 'bnf', body: '  digit = "0" | "1" ;', expectedTry: 'railroad-ebnf-beta' },
        {
          header: 'railroad-abnf',
          body: '  digit = "0" / "1" ;',
          expectedTry: 'railroad-abnf-beta',
        },
        { header: 'abnf', body: '  digit = "0" / "1" ;', expectedTry: 'railroad-abnf-beta' },
        {
          header: 'railroad-peg',
          body: '  Digit <- "0" / "1" ;',
          expectedTry: 'railroad-peg-beta',
        },
        { header: 'peg-beta', body: '  Digit <- "0" / "1" ;', expectedTry: 'railroad-peg-beta' },
        { header: 'peg', body: '  Digit <- "0" / "1" ;', expectedTry: 'railroad-peg-beta' },
        { header: 'railroad-beta:', body: '  a = terminal("x") ;', expectedTry: 'railroad-beta' },
        {
          header: 'railroad-ebnf-beta;',
          body: '  digit = "0" | "1" ;',
          expectedTry: 'railroad-ebnf-beta',
        },
        {
          header: 'railroad-beta/*comment*/',
          body: '  a = terminal("x") ;',
          expectedTry: 'railroad-beta /*comment*/',
        },
        {
          header: 'railroad-peg-beta#comment',
          body: '  Digit <- "0" / "1" ;',
          expectedTry: 'railroad-peg-beta #comment',
        },
      ];

      for (const tc of aliasCases) {
        const input = `${tc.header}\n${tc.body}`;
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `rr-header-${tc.header}`);
        expect(diag.code, tc.header).toBe('RAILROAD_HEADER_SYNTAX');
        expect(diag.line, tc.header).toBe(1);
        expect(diag.suggestion, tc.header).toBe(tc.expectedTry);
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses UNKNOWN_DIAGRAM_TYPO across near-miss headers for all 4 railroad sub-grammars with live-verified Try:', async () => {
      const typoCases: readonly { header: string; body: string; expectedTry: string }[] = [
        { header: 'railraod-beta', body: '  a = terminal("x") ;', expectedTry: 'railroad-beta' },
        {
          header: 'railroad-enbf-beta',
          body: '  digit = "0" | "1" ;',
          expectedTry: 'railroad-ebnf-beta',
        },
        {
          header: 'railroad-anbf-beta',
          body: '  digit = "0" / "1" ;',
          expectedTry: 'railroad-abnf-beta',
        },
        {
          header: 'railroad-pge-beta',
          body: '  Digit <- "0" / "1" ;',
          expectedTry: 'railroad-peg-beta',
        },
      ];

      for (const tc of typoCases) {
        const input = `${tc.header}\n${tc.body}`;
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `rr-typo-${tc.header}`);
        expect(diag.code, tc.header).toBe('UNKNOWN_DIAGRAM_TYPO');
        expect(diag.line, tc.header).toBe(1);
        expect(diag.column, tc.header).toBe(1);
        expect(diag.suggestion, tc.header).toBe(tc.expectedTry);
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses FULLWIDTH_PUNCTUATION on fullwidth railroad headers at exact columns with live-verified Try:', async () => {
      const fwHeaders: readonly {
        label: string;
        header: string;
        body: string;
        expectedCol: number;
        expectedTry: string;
      }[] = [
        {
          label: 'ir-fullwidth-hyphen',
          header: 'railroad－beta',
          body: '  a = terminal("x") ;',
          expectedCol: 9,
          expectedTry: 'railroad-beta',
        },
        {
          label: 'ebnf-fullwidth-hyphens',
          header: 'railroad－ebnf－beta',
          body: '  digit = "0" | "1" ;',
          expectedCol: 9,
          expectedTry: 'railroad-ebnf-beta',
        },
        {
          label: 'ir-fullwidth-colon',
          header: 'railroad-beta：',
          body: '  a = terminal("x") ;',
          expectedCol: 14,
          expectedTry: 'railroad-beta',
        },
      ];

      for (const tc of fwHeaders) {
        const input = `${tc.header}\n${tc.body}`;
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `rr-fw-header-${tc.label}`);
        expect(diag.code, tc.label).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line, tc.label).toBe(1);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.visualColumn, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, tc.label).toBe(tc.expectedTry);
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }
    });

    it('suppresses unsafe header Try: when a second body defect would still leave the diagram unparseable (0% TRY_FAIL)', async () => {
      const multiDefectCases: readonly {
        label: string;
        input: string;
        expectedCode: string;
        expectedCol?: number;
      }[] = [
        {
          label: 'case-header-plus-missing-semi',
          input: ['Railroad-ebnf-beta', '  digit = "0" | "1"'].join('\n'),
          expectedCode: 'HEADER_CASE_MISMATCH',
          expectedCol: 1,
        },
        {
          label: 'alias-header-plus-wrong-op',
          input: ['ebnf', '  digit = "0" / "1" ;'].join('\n'),
          expectedCode: 'RAILROAD_HEADER_SYNTAX',
          expectedCol: 1,
        },
        {
          label: 'typo-header-plus-missing-semi',
          input: ['railraod-beta', '  a = terminal("x")'].join('\n'),
          expectedCode: 'UNKNOWN_DIAGRAM_TYPO',
          expectedCol: 1,
        },
        {
          label: 'fullwidth-header-plus-missing-semi',
          input: ['railroad-beta：', '  a = terminal("x")'].join('\n'),
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedCol: 14,
        },
      ];

      for (const tc of multiDefectCases) {
        const err = await parseAndDiagnose(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `rr-omit-${tc.label}`);
        expect(diag.code, tc.label).toBe(tc.expectedCode);
        expect(diag.line, tc.label).toBe(1);
        if (tc.expectedCol !== undefined) {
          expect(diag.column, tc.label).toBe(tc.expectedCol);
        }
        expect(diag.suggestion, `${tc.label} must omit unsafe Try:`).toBeUndefined();
      }
    });
  });

  describe('3. All 10 Body Diagnostic Categories (Live-Verified 0% TRY_FAIL)', () => {
    it('diagnoses RAILROAD_MISSING_SEMICOLON across all 4 sub-grammars (between rules, at EOF, past frontmatter, preserving trailing comments) with live-verified Try:', async () => {
      const cases: readonly {
        label: string;
        input: string;
        expectedLine: number;
        mustContain?: string;
      }[] = [
        {
          label: 'ir-between-rules',
          input: ['railroad-beta', '  a = terminal("0")', '  b = terminal("1") ;'].join('\n'),
          expectedLine: 2,
        },
        {
          label: 'ebnf-between-rules',
          input: ['railroad-ebnf-beta', '  digit = "0" | "1"', '  num = digit+ ;'].join('\n'),
          expectedLine: 2,
        },
        {
          label: 'abnf-eof',
          input: ['railroad-abnf-beta', '  digit = "0" / "1"'].join('\n'),
          expectedLine: 2,
        },
        {
          label: 'peg-eof',
          input: ['railroad-peg-beta', '  Digit <- "0" / "1"'].join('\n'),
          expectedLine: 2,
        },
        {
          label: 'ebnf-frontmatter-shifted',
          input: [
            '---',
            'title: Missing Semi Shift',
            '---',
            '%% comment line 4',
            'railroad-ebnf-beta',
            '  digit = "0" | "1"',
            '  num = digit+ ;',
          ].join('\n'),
          expectedLine: 6,
        },
        {
          label: 'ebnf-preserves-trailing-comment',
          input: ['railroad-ebnf-beta', '  digit = "0" | "1" %% note'].join('\n'),
          expectedLine: 2,
          mustContain: '%% note',
        },
      ];

      for (const tc of cases) {
        const err = await parseAndDiagnose(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `rr-semi-${tc.label}`);
        expect(diag.code, tc.label).toBe('RAILROAD_MISSING_SEMICOLON');
        expect(diag.line, tc.label).toBe(tc.expectedLine);
        if (tc.mustContain !== undefined) {
          expect(diag.suggestion, tc.label).toContain(tc.mustContain);
        }
        await applySuggestionAndParse(tc.input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses RAILROAD_WRONG_ASSIGNMENT_OP across all 4 sub-grammars with live-verified Try:', async () => {
      const cases: readonly {
        label: string;
        input: string;
        expectedCol: number;
        expectedTry: string;
      }[] = [
        {
          label: 'ir-bnf-op',
          input: ['railroad-beta', '  expr ::= terminal("a") ;'].join('\n'),
          expectedCol: 8,
          expectedTry: '  expr = terminal("a") ;',
        },
        {
          label: 'ir-peg-op',
          input: ['railroad-beta', '  expr <- terminal("a") ;'].join('\n'),
          expectedCol: 8,
          expectedTry: '  expr = terminal("a") ;',
        },
        {
          label: 'ebnf-peg-op',
          input: ['railroad-ebnf-beta', '  digit <- "0" | "1" ;'].join('\n'),
          expectedCol: 9,
          expectedTry: '  digit = "0" | "1" ;',
        },
        {
          label: 'ebnf-colon-op',
          input: ['railroad-ebnf-beta', '  digit : "0" | "1" ;'].join('\n'),
          expectedCol: 9,
          expectedTry: '  digit = "0" | "1" ;',
        },
        {
          label: 'abnf-bnf-op',
          input: ['railroad-abnf-beta', '  digit ::= "0" / "1" ;'].join('\n'),
          expectedCol: 9,
          expectedTry: '  digit = "0" / "1" ;',
        },
        {
          label: 'abnf-incremental-op',
          input: ['railroad-abnf-beta', '  digit =/ "0" / "1" ;'].join('\n'),
          expectedCol: 9,
          expectedTry: '  digit = "0" / "1" ;',
        },
        {
          label: 'abnf-peg-op',
          input: ['railroad-abnf-beta', '  digit <- "0" / "1" ;'].join('\n'),
          expectedCol: 9,
          expectedTry: '  digit = "0" / "1" ;',
        },
        {
          label: 'peg-equals-op',
          input: ['railroad-peg-beta', '  Digit = "0" / "1" ;'].join('\n'),
          expectedCol: 9,
          expectedTry: '  Digit <- "0" / "1" ;',
        },
        {
          label: 'peg-bnf-op',
          input: ['railroad-peg-beta', '  Digit ::= "0" / "1" ;'].join('\n'),
          expectedCol: 9,
          expectedTry: '  Digit <- "0" / "1" ;',
        },
        {
          label: 'peg-right-arrow-op',
          input: ['railroad-peg-beta', '  Digit -> "0" / "1" ;'].join('\n'),
          expectedCol: 9,
          expectedTry: '  Digit <- "0" / "1" ;',
        },
      ];

      for (const tc of cases) {
        const err = await parseAndDiagnose(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `rr-assign-${tc.label}`);
        expect(diag.code, tc.label).toBe('RAILROAD_WRONG_ASSIGNMENT_OP');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, tc.label).toBe(tc.expectedTry);
        await applySuggestionAndParse(tc.input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses RAILROAD_WRONG_ALTERNATION_OP across EBNF, ABNF, and PEG with live-verified Try:', async () => {
      const cases: readonly {
        label: string;
        input: string;
        expectedCol: number;
        expectedTry: string;
      }[] = [
        {
          label: 'ebnf-slash-to-pipe',
          input: ['railroad-ebnf-beta', '  digit = "0" / "1" ;'].join('\n'),
          expectedCol: 15,
          expectedTry: '  digit = "0" | "1" ;',
        },
        {
          label: 'abnf-pipe-to-slash',
          input: ['railroad-abnf-beta', '  digit = "0" | "1" ;'].join('\n'),
          expectedCol: 15,
          expectedTry: '  digit = "0" / "1" ;',
        },
        {
          label: 'peg-pipe-to-slash',
          input: ['railroad-peg-beta', '  Digit <- "0" | "1" ;'].join('\n'),
          expectedCol: 16,
          expectedTry: '  Digit <- "0" / "1" ;',
        },
      ];

      for (const tc of cases) {
        const err = await parseAndDiagnose(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `rr-alt-${tc.label}`);
        expect(diag.code, tc.label).toBe('RAILROAD_WRONG_ALTERNATION_OP');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, tc.label).toBe(tc.expectedTry);
        await applySuggestionAndParse(tc.input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses RAILROAD_ABNF_COMMENT_BUG on trailing comments/spaces/second-rule after ; and bare ; at EOL with live-verified Try:', async () => {
      // Standalone `; RFC 5234 comment` (len > 1) is VALID hidden ABNF_COMMENT in Mermaid v12.3.0
      await assertParsesCleanly(
        [
          'railroad-abnf-beta',
          '  ; RFC 5234 standalone comment (valid)',
          '  ; 中文独立注释（测试）：合法',
          '  digit = "0" / "1" ;',
        ].join('\n'),
        'abnf-valid-standalone-semi-comment'
      );

      const fixableCases: readonly { label: string; input: string; expectedTry: string }[] = [
        {
          label: 'trailing-inline-comment',
          input: ['railroad-abnf-beta', '  digit = "0" / "1" ; comment'].join('\n'),
          expectedTry: '  digit = "0" / "1" ;',
        },
        {
          label: 'trailing-inline-percent-comment',
          input: ['railroad-abnf-beta', '  digit = "0" / "1" ; %% note'].join('\n'),
          expectedTry: '  digit = "0" / "1" ;',
        },
        {
          label: 'trailing-spaces-after-semi',
          input: ['railroad-abnf-beta', '  digit = "0" / "1" ;   '].join('\n'),
          expectedTry: '  digit = "0" / "1" ;',
        },
      ];

      for (const tc of fixableCases) {
        const err = await parseAndDiagnose(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `rr-abnf-semi-${tc.label}`);
        expect(diag.code, tc.label).toBe('RAILROAD_ABNF_COMMENT_BUG');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.suggestion, tc.label).toBe(tc.expectedTry);
        await applySuggestionAndParse(tc.input, diag.line, diag.suggestion);
      }

      const bareSemi = ['railroad-abnf-beta', '  ;', '  digit = "0" / "1" ;'].join('\n');
      const eBare = await parseAndDiagnose(bareSemi);
      const dBare = assertValidDiagnostic(eBare.diagnostic, bareSemi, 'rr-abnf-bare-semi');
      expect(dBare.code).toBe('RAILROAD_ABNF_COMMENT_BUG');
      expect(dBare.line).toBe(2);
      expect(dBare.column).toBe(3);
      expect(dBare.suggestion).toBeUndefined();

      const twoRulesSameLine = ['railroad-abnf-beta', '  a = "0" ; b = "1" ;'].join('\n');
      const eTwo = await parseAndDiagnose(twoRulesSameLine);
      const dTwo = assertValidDiagnostic(eTwo.diagnostic, twoRulesSameLine, 'rr-abnf-two-rules');
      expect(dTwo.code).toBe('RAILROAD_ABNF_COMMENT_BUG');
      expect(dTwo.line).toBe(2);
      expect(dTwo.suggestion).toBeUndefined();
    });

    it('diagnoses RAILROAD_IR_CONSTRUCTOR_SYNTAX across casing, snake_case, unquoted leaf, missing comma, empty sequence(), and reserved rule name', async () => {
      const fixableCases: readonly { label: string; line: string; expectedTry: string }[] = [
        {
          label: 'pascal-Sequence',
          line: '  expr = Sequence(terminal("a"), terminal("b")) ;',
          expectedTry: '  expr = sequence(terminal("a"), terminal("b")) ;',
        },
        {
          label: 'camel-NonTerminal',
          line: '  expr = NonTerminal("item") ;',
          expectedTry: '  expr = nonterminal("item") ;',
        },
        {
          label: 'snake-one_or_more',
          line: '  expr = one_or_more(terminal("a")) ;',
          expectedTry: '  expr = oneOrMore(terminal("a")) ;',
        },
        {
          label: 'unquoted-terminal-arg',
          line: '  expr = terminal(foo) ;',
          expectedTry: '  expr = terminal("foo") ;',
        },
        {
          label: 'missing-comma-in-sequence',
          line: '  expr = sequence(terminal("a") terminal("b")) ;',
          expectedTry: '  expr = sequence(terminal("a"), terminal("b")) ;',
        },
      ];

      for (const tc of fixableCases) {
        const input = ['railroad-beta', tc.line].join('\n');
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `rr-ir-${tc.label}`);
        expect(diag.code, tc.label).toBe('RAILROAD_IR_CONSTRUCTOR_SYNTAX');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.suggestion, tc.label).toBe(tc.expectedTry);
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }

      const emptySequence = ['railroad-beta', '  expr = sequence() ;'].join('\n');
      const eEmpty = await parseAndDiagnose(emptySequence);
      const dEmpty = assertValidDiagnostic(
        eEmpty.diagnostic,
        emptySequence,
        'rr-ir-empty-sequence'
      );
      expect(dEmpty.code).toBe('RAILROAD_IR_CONSTRUCTOR_SYNTAX');
      expect(dEmpty.line).toBe(2);
      expect(dEmpty.suggestion).toBeUndefined();

      const reservedRuleName = ['railroad-beta', '  sequence = terminal("a") ;'].join('\n');
      const eReserved = await parseAndDiagnose(reservedRuleName);
      const dReserved = assertValidDiagnostic(
        eReserved.diagnostic,
        reservedRuleName,
        'rr-ir-reserved-rule'
      );
      expect(dReserved.code).toBe('RAILROAD_IR_CONSTRUCTOR_SYNTAX');
      expect(dReserved.line).toBe(2);
      expect(dReserved.column).toBe(3);
      expect(dReserved.suggestion).toBeUndefined();
    });

    it('diagnoses RAILROAD_ABNF_SYNTAX across single quotes, postfix quantifiers, underscore rule names, invalid %z10, and curly braces', async () => {
      const fixableCases: readonly { label: string; line: string; expectedTryPattern: RegExp }[] = [
        {
          label: 'single-quoted-literal',
          line: "  word = 'text' ;",
          expectedTryPattern: /^ {2}word = "text" ;$/,
        },
        {
          label: 'postfix-plus',
          line: '  num = DIGIT+ ;',
          expectedTryPattern: /^ {2}num = 1\*DIGIT ;$/,
        },
        {
          label: 'postfix-star',
          line: '  nums = DIGIT* ;',
          expectedTryPattern: /^ {2}nums = \*DIGIT ;$/,
        },
        {
          label: 'postfix-question',
          line: '  opt = DIGIT? ;',
          expectedTryPattern: /^ {2}opt = \[\s*DIGIT\s*] ;$/,
        },
        {
          label: 'underscore-rule-name',
          line: '  local_part = "a" ;',
          expectedTryPattern: /^ {2}local-part = "a" ;$/,
        },
      ];

      for (const tc of fixableCases) {
        const input = ['railroad-abnf-beta', tc.line].join('\n');
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `rr-abnf-${tc.label}`);
        expect(diag.code, tc.label).toBe('RAILROAD_ABNF_SYNTAX');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.suggestion, tc.label).toMatch(tc.expectedTryPattern);
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }

      const invalidNumval = ['railroad-abnf-beta', '  bad = %z10 ;'].join('\n');
      const eNumval = await parseAndDiagnose(invalidNumval);
      const dNumval = assertValidDiagnostic(eNumval.diagnostic, invalidNumval, 'rr-abnf-numval');
      expect(dNumval.code).toBe('RAILROAD_ABNF_SYNTAX');
      expect(dNumval.line).toBe(2);
      expect(dNumval.suggestion).toBeUndefined();

      const curlyBraces = ['railroad-abnf-beta', '  rep = { DIGIT } ;'].join('\n');
      const eCurly = await parseAndDiagnose(curlyBraces);
      const dCurly = assertValidDiagnostic(eCurly.diagnostic, curlyBraces, 'rr-abnf-curly');
      expect(dCurly.code).toBe('RAILROAD_ABNF_SYNTAX');
      expect(dCurly.line).toBe(2);
      if (dCurly.suggestion !== undefined) {
        await applySuggestionAndParse(curlyBraces, dCurly.line, dCurly.suggestion);
      }
    });

    it('diagnoses RAILROAD_PEG_CHARCLASS_UNSUPPORTED on character classes anchored at [ with Try: omitted', async () => {
      const charClassCases: readonly { label: string; line: string; expectedCol: number }[] = [
        { label: 'range-charclass', line: '  Digit <- [0-9]+ ;', expectedCol: 12 },
        { label: 'negated-charclass', line: '  Char <- [^"] ;', expectedCol: 11 },
      ];

      for (const tc of charClassCases) {
        const input = ['railroad-peg-beta', tc.line].join('\n');
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `rr-peg-${tc.label}`);
        expect(diag.code, tc.label).toBe('RAILROAD_PEG_CHARCLASS_UNSUPPORTED');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, tc.label).toBeUndefined();
      }
    });

    it('diagnoses RAILROAD_TITLE_PLACEMENT, RAILROAD_TITLE_PREFIX_STEAL, and title: colon syntax with live-verified Try:', async () => {
      const placementCases: readonly { label: string; input: string }[] = [
        {
          label: 'ir-title-after-rule',
          input: ['railroad-beta', '  a = terminal("x") ;', '  title Late Title'].join('\n'),
        },
        {
          label: 'ebnf-accTitle-after-rule',
          input: ['railroad-ebnf-beta', '  a = "x" ;', '  accTitle: Late Acc'].join('\n'),
        },
        {
          label: 'abnf-accDescr-after-rule',
          input: ['railroad-abnf-beta', '  a = "x" ;', '  accDescr: Late Descr'].join('\n'),
        },
        {
          label: 'peg-title-after-rule',
          input: ['railroad-peg-beta', '  A <- "x" ;', '  title Late PEG Title'].join('\n'),
        },
      ];

      for (const tc of placementCases) {
        const err = await parseAndDiagnose(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `rr-placement-${tc.label}`);
        expect(diag.code, tc.label).toBe('RAILROAD_TITLE_PLACEMENT');
        expect(diag.line, tc.label).toBe(3);
        expect(diag.column, tc.label).toBe(3);
        expect(diag.suggestion, tc.label).toBeUndefined();
      }

      const prefixStealCases: readonly { label: string; input: string; expectedLine: number }[] = [
        {
          label: 'ebnf-title-line',
          input: ['railroad-ebnf-beta', '  title-line = "a" ;'].join('\n'),
          expectedLine: 2,
        },
        {
          label: 'peg-titleText-after-rule',
          input: ['railroad-peg-beta', '  A <- "x" ;', '  titleText <- "a" ;'].join('\n'),
          expectedLine: 3,
        },
      ];

      for (const tc of prefixStealCases) {
        const err = await parseAndDiagnose(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `rr-steal-${tc.label}`);
        expect(diag.code, tc.label).toBe('RAILROAD_TITLE_PREFIX_STEAL');
        expect(diag.line, tc.label).toBe(tc.expectedLine);
        expect(diag.column, tc.label).toBe(3);
        expect(diag.suggestion, tc.label).toBeUndefined();
      }

      const titleAsRuleAfterRule = ['railroad-ebnf-beta', '  a = "1" ;', '  title = "2" ;'].join(
        '\n'
      );
      const eTitleRule = await parseAndDiagnose(titleAsRuleAfterRule);
      const dTitleRule = assertValidDiagnostic(
        eTitleRule.diagnostic,
        titleAsRuleAfterRule,
        'rr-steal-title-rule-after-rule'
      );
      expect(['RAILROAD_TITLE_PREFIX_STEAL', 'RAILROAD_TITLE_PLACEMENT']).toContain(
        dTitleRule.code
      );
      expect(dTitleRule.line).toBe(3);
      expect(dTitleRule.column).toBe(3);
      expect(dTitleRule.suggestion).toBeUndefined();

      const titleColon = ['railroad-ebnf-beta', '  title: My Title', '  a = "1" ;'].join('\n');
      const eColon = await parseAndDiagnose(titleColon);
      const dColon = assertValidDiagnostic(eColon.diagnostic, titleColon, 'rr-title-colon');
      expect(dColon.line).toBe(2);
      expect(dColon.suggestion).toBe('  title My Title');
      await applySuggestionAndParse(titleColon, dColon.line, dColon.suggestion);
    });

    it('diagnoses RAILROAD_UNCLOSED_DELIMITER and RAILROAD_UNCLOSED_STRING across delimiters, strings, block/ISO comments, and empty EBNF ? ?', async () => {
      const delimiterCases: readonly { label: string; input: string; expectedLine: number }[] = [
        {
          label: 'unclosed-paren',
          input: ['railroad-ebnf-beta', '  a = ("0" | "1" ;'].join('\n'),
          expectedLine: 2,
        },
        {
          label: 'unclosed-bracket',
          input: ['railroad-ebnf-beta', '  a = ["0" ;'].join('\n'),
          expectedLine: 2,
        },
        {
          label: 'unclosed-brace',
          input: ['railroad-ebnf-beta', '  a = {"0" ;'].join('\n'),
          expectedLine: 2,
        },
        {
          label: 'unmatched-close-paren',
          input: ['railroad-ebnf-beta', '  a = "0") ;'].join('\n'),
          expectedLine: 2,
        },
        {
          label: 'unclosed-block-comment',
          input: ['railroad-beta', '  /* unclosed block comment', '  a = terminal("x") ;'].join(
            '\n'
          ),
          expectedLine: 2,
        },
        {
          label: 'unclosed-iso-comment',
          input: ['railroad-ebnf-beta', '  (* unclosed ISO comment', '  a = "x" ;'].join('\n'),
          expectedLine: 2,
        },
      ];

      for (const tc of delimiterCases) {
        const err = await parseAndDiagnose(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `rr-delimiter-${tc.label}`);
        expect(diag.code, tc.label).toBe('RAILROAD_UNCLOSED_DELIMITER');
        expect(diag.line, tc.label).toBe(tc.expectedLine);
        if (diag.suggestion !== undefined) {
          await applySuggestionAndParse(tc.input, diag.line, diag.suggestion);
        }
      }

      const stringCases: readonly { label: string; input: string }[] = [
        {
          label: 'unclosed-double-quote',
          input: ['railroad-ebnf-beta', '  a = "hello ;'].join('\n'),
        },
        {
          label: 'unclosed-single-quote',
          input: ['railroad-peg-beta', "  A <- 'hello ;"].join('\n'),
        },
      ];

      for (const tc of stringCases) {
        const err = await parseAndDiagnose(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `rr-str-${tc.label}`);
        expect(diag.code, tc.label).toBe('RAILROAD_UNCLOSED_STRING');
        expect(diag.line, tc.label).toBe(2);
        if (diag.suggestion !== undefined) {
          await applySuggestionAndParse(tc.input, diag.line, diag.suggestion);
        }
      }

      const emptySpecial = ['railroad-ebnf-beta', '  a = ? ? ;'].join('\n');
      const eSpecial = await parseAndDiagnose(emptySpecial);
      const dSpecial = assertValidDiagnostic(
        eSpecial.diagnostic,
        emptySpecial,
        'rr-ebnf-empty-special'
      );
      expect(['RAILROAD_UNCLOSED_DELIMITER', 'RAILROAD_UNCLOSED_STRING']).toContain(dSpecial.code);
      expect(dSpecial.line).toBe(2);
      expect(dSpecial.suggestion).toBeUndefined();
    });

    it('diagnoses RAILROAD_UNEXPECTED_STATEMENT on // comments, # comments in EBNF/ABNF, unclosed accDescr {, double PEG suffix a+*, and stray statements', async () => {
      const commentFixCases: readonly { label: string; input: string }[] = [
        {
          label: 'slash-comment-in-ebnf',
          input: ['railroad-ebnf-beta', '  // comment', '  a = "1" ;'].join('\n'),
        },
        {
          label: 'hash-comment-in-ebnf',
          input: ['railroad-ebnf-beta', '  # comment', '  a = "1" ;'].join('\n'),
        },
        {
          label: 'hash-comment-in-abnf',
          input: ['railroad-abnf-beta', '  # comment', '  a = "1" ;'].join('\n'),
        },
      ];

      for (const tc of commentFixCases) {
        const err = await parseAndDiagnose(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `rr-unexpected-${tc.label}`);
        expect(diag.code, tc.label).toBe('RAILROAD_UNEXPECTED_STATEMENT');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.column, tc.label).toBe(3);
        expect(diag.suggestion, tc.label).toBe('  %% comment');
        await applySuggestionAndParse(tc.input, diag.line, diag.suggestion);
      }

      const unclosedAccDescr = ['railroad-ebnf-beta', '  accDescr {', '    Unclosed text'].join(
        '\n'
      );
      const eAcc = await parseAndDiagnose(unclosedAccDescr);
      const dAcc = assertValidDiagnostic(
        eAcc.diagnostic,
        unclosedAccDescr,
        'rr-unexpected-unclosed-accdescr'
      );
      expect(dAcc.code).toBe('RAILROAD_UNCLOSED_DELIMITER');
      expect(dAcc.line).toBe(2);
      expect(dAcc.suggestion).toBeUndefined();

      const doublePegSuffix = ['railroad-peg-beta', '  Rule <- a+* ;'].join('\n');
      const eDouble = await parseAndDiagnose(doublePegSuffix);
      const dDouble = assertValidDiagnostic(
        eDouble.diagnostic,
        doublePegSuffix,
        'rr-unexpected-double-peg-suffix'
      );
      expect(dDouble.code).toBe('RAILROAD_UNEXPECTED_STATEMENT');
      expect(dDouble.line).toBe(2);
      if (dDouble.suggestion !== undefined) {
        await applySuggestionAndParse(doublePegSuffix, dDouble.line, dDouble.suggestion);
      }

      const strayStatement = ['railroad-ebnf-beta', '  @invalidStatement ;'].join('\n');
      const eStray = await parseAndDiagnose(strayStatement);
      const dStray = assertValidDiagnostic(
        eStray.diagnostic,
        strayStatement,
        'rr-unexpected-stray'
      );
      expect(dStray.code).toBe('RAILROAD_UNEXPECTED_STATEMENT');
      expect(dStray.line).toBe(2);
      expect(dStray.suggestion).toBeUndefined();
    });
  });

  describe('4. CJK Full-Width Zero-FP & Exact UAX #11 visualColumn', () => {
    it('pinpoints full-width punctuation breaks across railroad modes with exact line, column, UAX #11 visualColumn, inner CJK preservation, and live-verified Try:', async () => {
      const fwCases: readonly {
        label: string;
        input: string;
        expectedLine: number;
        expectedCol: number;
        expectedVisualCol: number;
        expectedTryPattern: RegExp;
      }[] = [
        {
          label: 'ebnf-fullwidth-semicolon-with-cjk-visual-shift',
          input: ['railroad-ebnf-beta', '  digit = "数字"；'].join('\n'),
          expectedLine: 2,
          expectedCol: 15,
          expectedVisualCol: 17,
          expectedTryPattern: /^ {2}digit = "数字"\s*;$/,
        },
        {
          label: 'ebnf-fullwidth-parens',
          input: ['railroad-ebnf-beta', '  expr = （"甲" | "乙"） ;'].join('\n'),
          expectedLine: 2,
          expectedCol: 10,
          expectedVisualCol: 10,
          expectedTryPattern: /^ {2}expr = \("甲" \| "乙"\)\s*;$/,
        },
        {
          label: 'ebnf-fullwidth-brackets',
          input: ['railroad-ebnf-beta', '  expr = 【"可选"】 ;'].join('\n'),
          expectedLine: 2,
          expectedCol: 10,
          expectedVisualCol: 10,
          expectedTryPattern: /^ {2}expr = \["可选"]\s*;$/,
        },
        {
          label: 'ebnf-fullwidth-braces',
          input: ['railroad-ebnf-beta', '  expr = ｛"重复"｝ ;'].join('\n'),
          expectedLine: 2,
          expectedCol: 10,
          expectedVisualCol: 10,
          expectedTryPattern: /^ {2}expr = {"重复"}\s*;$/,
        },
        {
          label: 'ir-fullwidth-comma-with-cjk-visual-shift',
          input: ['railroad-beta', '  expr = sequence(terminal("甲")，terminal("乙")) ;'].join(
            '\n'
          ),
          expectedLine: 2,
          expectedCol: 32,
          expectedVisualCol: 33,
          expectedTryPattern: /^ {2}expr = sequence\(terminal\("甲"\),\s*terminal\("乙"\)\)\s*;$/,
        },
        {
          label: 'ebnf-fullwidth-equals',
          input: ['railroad-ebnf-beta', '  digit ＝ "0" | "1" ;'].join('\n'),
          expectedLine: 2,
          expectedCol: 9,
          expectedVisualCol: 9,
          expectedTryPattern: /^ {2}digit = "0" \| "1" ;$/,
        },
        {
          label: 'ebnf-fullwidth-pipe-with-cjk-visual-shift',
          input: ['railroad-ebnf-beta', '  digit = "零" ｜ "一" ;'].join('\n'),
          expectedLine: 2,
          expectedCol: 15,
          expectedVisualCol: 16,
          expectedTryPattern: /^ {2}digit = "零" \| "一" ;$/,
        },
        {
          label: 'abnf-fullwidth-slash-with-cjk-visual-shift',
          input: ['railroad-abnf-beta', '  digit = "零" ／ "一" ;'].join('\n'),
          expectedLine: 2,
          expectedCol: 15,
          expectedVisualCol: 16,
          expectedTryPattern: /^ {2}digit = "零" \/ "一" ;$/,
        },
        {
          label: 'ebnf-fullwidth-colon-in-bnf-op',
          input: ['railroad-ebnf-beta', '  digit ：：= "0" | "1" ;'].join('\n'),
          expectedLine: 2,
          expectedCol: 9,
          expectedVisualCol: 9,
          expectedTryPattern: /^ {2}digit ::= "0" \| "1" ;$/,
        },
        {
          label: 'ebnf-ideographic-space',
          input: ['railroad-ebnf-beta', '  digit\u3000= "0" ;'].join('\n'),
          expectedLine: 2,
          expectedCol: 8,
          expectedVisualCol: 8,
          expectedTryPattern: /^ {2}digit = "0" ;$/,
        },
        {
          label: 'ebnf-curly-quotes-preserve-inner-cjk',
          input: ['railroad-ebnf-beta', '  msg = “中文：提示（2026）” ;'].join('\n'),
          expectedLine: 2,
          expectedCol: 9,
          expectedVisualCol: 9,
          expectedTryPattern: /^ {2}msg = "中文：提示（2026）" ;$/,
        },
      ];

      expect(getVisualColumnWidth('  digit = "数字"')).toBe(16);

      for (const tc of fwCases) {
        const err = await parseAndDiagnose(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `rr-cjk-${tc.label}`);
        expect(diag.code, tc.label).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line, tc.label).toBe(tc.expectedLine);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.visualColumn, tc.label).toBe(tc.expectedVisualCol);
        expect(diag.pointer.indexOf('^'), tc.label).toBe(tc.expectedVisualCol - 1);
        expect(diag.suggestion, tc.label).toMatch(tc.expectedTryPattern);
        await applySuggestionAndParse(tc.input, diag.line, diag.suggestion);
      }
    });

    it('maintains zero false positives across all CJK safe zones in all 4 sub-grammars when a downstream structural error occurs', async () => {
      const safeZoneCases: readonly {
        label: string;
        input: string;
        expectedCode: string;
        expectedLine: number;
      }[] = [
        {
          label: 'ebnf-cjk-safe-zones',
          input: [
            '---',
            'title: 中文前置（2026）：合法',
            '---',
            '%% 百分号注释：中文标点，合法；',
            'railroad-ebnf-beta',
            '  title 标题：全角括号（2026）',
            '  accTitle: 无障碍标题：中文，合法',
            '  accDescr: 无障碍描述：全角标点；合法',
            '  /* 块注释：中文标点（2026） */',
            '  (* ISO 注释：中文标点，合法 *)',
            '  ok = "中文字符串：括号（2026）" | ? 特殊说明：全角标点（合法） ? ;',
            '  bad = "0" / "1" ;',
          ].join('\n'),
          expectedCode: 'RAILROAD_WRONG_ALTERNATION_OP',
          expectedLine: 12,
        },
        {
          label: 'peg-cjk-safe-zones',
          input: [
            'railroad-peg-beta',
            '  # 井号注释：中文标点（2026），合法；',
            '  title 中文标题：PEG（合法）',
            '  Ok <- "中文：字面量（2026）" / \'单引号：合法\' ;',
            '  Bad <- "0" | "1" ;',
          ].join('\n'),
          expectedCode: 'RAILROAD_WRONG_ALTERNATION_OP',
          expectedLine: 5,
        },
        {
          label: 'ir-cjk-safe-zones',
          input: [
            'railroad-beta',
            '  /* 块注释：中文标点（合法） */',
            '  ok = sequence(terminal("中文：终结符（1）"), special("说明：合法")) ;',
            '  bad ::= terminal("x") ;',
          ].join('\n'),
          expectedCode: 'RAILROAD_WRONG_ASSIGNMENT_OP',
          expectedLine: 4,
        },
        {
          label: 'abnf-cjk-safe-zones',
          input: [
            'railroad-abnf-beta',
            '  %% 注释：中文标点（2026），合法',
            '  ok = "中文：合法（2026）" ;',
            '  bad = "0" | "1" ;',
          ].join('\n'),
          expectedCode: 'RAILROAD_WRONG_ALTERNATION_OP',
          expectedLine: 4,
        },
      ];

      for (const tc of safeZoneCases) {
        const err = await parseAndDiagnose(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `rr-zero-fp-${tc.label}`);
        expect(diag.code, tc.label).toBe(tc.expectedCode);
        expect(diag.code, tc.label).not.toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line, tc.label).toBe(tc.expectedLine);
        await applySuggestionAndParse(tc.input, diag.line, diag.suggestion);
      }
    });
  });

  describe('5. D-011 Verbatim Preservation & Adversarial O(N)/O(L) + P2 Hardening Stress Suite', () => {
    it('preserves native MermaidParseError and UnknownDiagramError fields verbatim with and without YAML frontmatter across all 4 modes', async () => {
      const modeCases: readonly {
        label: string;
        header: string;
        badLine: string;
        expectedCode: string;
      }[] = [
        {
          label: 'ir',
          header: 'railroad-beta',
          badLine: '  expr ::= terminal("a") ;',
          expectedCode: 'RAILROAD_WRONG_ASSIGNMENT_OP',
        },
        {
          label: 'ebnf',
          header: 'railroad-ebnf-beta',
          badLine: '  digit = "0" / "1" ;',
          expectedCode: 'RAILROAD_WRONG_ALTERNATION_OP',
        },
        {
          label: 'abnf',
          header: 'railroad-abnf-beta',
          badLine: '  digit = "0" | "1" ;',
          expectedCode: 'RAILROAD_WRONG_ALTERNATION_OP',
        },
        {
          label: 'peg',
          header: 'railroad-peg-beta',
          badLine: '  Digit = "0" / "1" ;',
          expectedCode: 'RAILROAD_WRONG_ASSIGNMENT_OP',
        },
      ];

      for (const tc of modeCases) {
        const bare = [tc.header, tc.badLine].join('\n');
        const withFm = [
          '---',
          `title: Railroad D-011 ${tc.label}`,
          '---',
          '%% comment line 4',
          tc.header,
          tc.badLine,
        ].join('\n');

        const bareErr = await parseAndDiagnose(bare);
        const fmErr = await parseAndDiagnose(withFm);
        expect(bareErr.message, tc.label).toMatch(/^Parsing failed:/);
        expect(fmErr.message, tc.label).toBe(bareErr.message);
        expect(bareErr.result, tc.label).toBeDefined();
        expect(fmErr.result, tc.label).toBeDefined();

        const bareDiag = assertValidDiagnostic(
          bareErr.diagnostic,
          bare,
          `rr-d011-bare-${tc.label}`
        );
        const fmDiag = assertValidDiagnostic(fmErr.diagnostic, withFm, `rr-d011-fm-${tc.label}`);
        expect(bareDiag.code, tc.label).toBe(tc.expectedCode);
        expect(bareDiag.line, tc.label).toBe(2);
        expect(fmDiag.code, tc.label).toBe(tc.expectedCode);
        expect(fmDiag.line, tc.label).toBe(6);
        await applySuggestionAndParse(withFm, fmDiag.line, fmDiag.suggestion);
      }

      const unknownInput = ['ebnf', '  digit = "0" | "1" ;'].join('\n');
      const unknownErr = await parseAndDiagnose(unknownInput);
      expect(unknownErr.name).toBe('UnknownDiagramError');
      expect(unknownErr.message).toMatch(/no diagram type detected/i);
      const unknownDiag = assertValidDiagnostic(
        unknownErr.diagnostic,
        unknownInput,
        'rr-d011-unknown'
      );
      expect(unknownDiag.code).toBe('RAILROAD_HEADER_SYNTAX');
      expect(unknownDiag.suggestion).toBe('railroad-ebnf-beta');
      await applySuggestionAndParse(unknownInput, unknownDiag.line, unknownDiag.suggestion);
    });

    it('processes 5,000+ line valid CJK comments/rules + tail error and fail-fast early error (P0-1 gate) in < 150ms each', () => {
      // Warm up JIT once
      buildErrorDiagnostic(
        new Error('Parsing failed: Lexer error on line 2, column 15: unexpected'),
        'railroad-ebnf-beta\n  digit = "0" / "1" ;',
        { diagramType: 'railroadEbnf' }
      );

      const cjkChunk = [
        '  %% 百分号注释：中文标点（2026），合法；',
        '  /* 块注释：中文标点：合法 */',
        '  (* ISO 注释：中文全角括号（2026） *)',
        '  r = "中文：规则（2026）" | "乙" ;',
        '',
      ].join('\n');
      const cjkLines = cjkChunk.repeat(1_250);
      const fullwidthJunk = '  bad = "甲" ｜ "乙"；\n'.repeat(5_000);

      const probes: readonly {
        name: string;
        input: string;
        rawError: string;
        expectedCode: string;
        expectedLine: number;
      }[] = [
        {
          name: '5,002-line valid CJK comments/rules + tail alternation error',
          input: `railroad-ebnf-beta\n${cjkLines}  expr = "a" / "b" ;`,
          rawError: 'Parsing failed: Lexer error on line 5002, column 14: unexpected',
          expectedCode: 'RAILROAD_WRONG_ALTERNATION_OP',
          expectedLine: 5_002,
        },
        {
          name: '5,002-line early error + 5,000 lines fullwidth junk (P0-1 fail-fast gate)',
          input: `railroad-ebnf-beta\n  expr = "a" / "b" ;\n${fullwidthJunk}`,
          rawError: 'Parsing failed: Lexer error on line 2, column 14: unexpected',
          expectedCode: 'RAILROAD_WRONG_ALTERNATION_OP',
          expectedLine: 2,
        },
        {
          name: '5,002-line valid CJK comments/rules + tail fullwidth semicolon (P0-1 O(1) gate)',
          input: `railroad-ebnf-beta\n${cjkLines}  expr = "甲"；`,
          rawError: 'Parsing failed: Lexer error on line 5002, column 14: unexpected',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedLine: 5_002,
        },
      ];

      for (const probe of probes) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error(probe.rawError), probe.input, {
          diagramType: 'railroadEbnf',
        });
        const elapsedMs = performance.now() - t0;

        expect(diag.code, probe.name).toBe(probe.expectedCode);
        expect(diag.line, probe.name).toBe(probe.expectedLine);
        expect((diag.hint ?? '').length, `${probe.name} bounded hint`).toBeLessThanOrEqual(400);
        expect(diag.suggestion, `${probe.name} (>2000 lines) must omit Try:`).toBeUndefined();
        expect(elapsedMs, `${probe.name} took ${elapsedMs.toFixed(1)}ms`).toBeLessThan(150);
      }
    });

    it('processes 45KB+ single-line floods (unclosed string, unclosed /*, fullwidth semicolon, wrong alternation op) in < 150ms each with bounded hints and omitted oversized Try:', () => {
      const pegPipeFlood = '"a" | '.repeat(7_500);
      const probes: readonly {
        name: string;
        diagramType: string;
        input: string;
        rawError: string;
        expectedCode: string;
        expectedLine: number;
      }[] = [
        {
          name: '45KB unclosed string',
          diagramType: 'railroadEbnf',
          input: `railroad-ebnf-beta\n  a = "${'x'.repeat(45_000)}`,
          rawError: 'Parsing failed: Lexer error on line 2, column 7: unexpected',
          expectedCode: 'RAILROAD_UNCLOSED_STRING',
          expectedLine: 2,
        },
        {
          name: '45KB unclosed block comment',
          diagramType: 'railroad',
          input: `railroad-beta\n/* ${'a'.repeat(45_000)}`,
          rawError: 'Parsing failed: Lexer error on line 2, column 1: unexpected',
          expectedCode: 'RAILROAD_UNCLOSED_DELIMITER',
          expectedLine: 2,
        },
        {
          name: '45KB fullwidth semicolon flood',
          diagramType: 'railroadEbnf',
          input: `railroad-ebnf-beta\n  a = "x"${'；'.repeat(45_000)}`,
          rawError: 'Parsing failed: Lexer error on line 2, column 10: unexpected',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedLine: 2,
        },
        {
          name: '45KB wrong alternation op flood',
          diagramType: 'railroadPeg',
          input: `railroad-peg-beta\n  Rule <- ${pegPipeFlood}"b" ;`,
          rawError: 'Parsing failed: Lexer error on line 2, column 15: unexpected',
          expectedCode: 'RAILROAD_WRONG_ALTERNATION_OP',
          expectedLine: 2,
        },
      ];

      for (const probe of probes) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error(probe.rawError), probe.input, {
          diagramType: probe.diagramType,
        });
        const elapsedMs = performance.now() - t0;

        expect(diag.code, probe.name).toBe(probe.expectedCode);
        expect(diag.line, probe.name).toBe(probe.expectedLine);
        expect((diag.hint ?? '').length, `${probe.name} bounded hint`).toBeLessThanOrEqual(400);
        expect(diag.suggestion, `${probe.name} must omit oversized Try:`).toBeUndefined();
        expect(elapsedMs, `${probe.name} took ${elapsedMs.toFixed(1)}ms`).toBeLessThan(150);
      }
    });

    it('lazily scans 450K-newline early-error input in < 150ms without allocating per-line contexts (P2 #1)', () => {
      const input = `railroad-ebnf-beta\n  a = "0" / "1" ;${'\n'.repeat(450_000)}`;
      const t0 = performance.now();
      const diag = buildErrorDiagnostic(
        new Error('Parsing failed: Lexer error on line 2, column 11: unexpected'),
        input,
        { diagramType: 'railroadEbnf' }
      );
      const elapsedMs = performance.now() - t0;

      expect(diag.code).toBe('RAILROAD_WRONG_ALTERNATION_OP');
      expect(diag.line).toBe(2);
      expect(diag.column).toBe(11);
      expect(diag.suggestion).toBeUndefined();
      expect(elapsedMs, `450K-newline lazy scan took ${elapsedMs.toFixed(1)}ms`).toBeLessThan(150);
    });

    it('bounds fullwidth token scanning on a 450KB fullwidth flood (< 150ms) and reports overflow summary on 20 runs (P2 #2)', () => {
      const flood450k = `railroad-ebnf-beta\n  ${'Ａ'.repeat(450_000)} = "1" ;`;
      const t0 = performance.now();
      const diagFlood = buildErrorDiagnostic(
        new Error('Parsing failed: Lexer error on line 2, column 3: unexpected'),
        flood450k,
        { diagramType: 'railroadEbnf' }
      );
      const elapsedMs = performance.now() - t0;

      expect(diagFlood.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diagFlood.line).toBe(2);
      expect((diagFlood.hint ?? '').length).toBeLessThanOrEqual(400);
      expect(diagFlood.suggestion).toBeUndefined();
      expect(elapsedMs, `450KB fullwidth token flood took ${elapsedMs.toFixed(1)}ms`).toBeLessThan(
        150
      );

      const twentyRuns = `railroad-ebnf-beta\n  ${'Ａa'.repeat(20)} = "1" ;`;
      const diagOverflow = buildErrorDiagnostic(
        new Error('Parsing failed: Lexer error on line 2, column 3: unexpected'),
        twentyRuns,
        { diagramType: 'railroadEbnf' }
      );
      expect(diagOverflow.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diagOverflow.line).toBe(2);
      expect(diagOverflow.hint).toContain('and 14 more on line 2');
    });

    it('preserves non-empty truncated excerpt in > 160-char railroad-beta: header hint while omitting oversized Try: (P2 #3)', () => {
      const longHeader = `railroad-beta:${'x'.repeat(200)}\n  a = terminal("x") ;`;
      const diag = buildErrorDiagnostic(
        new Error('No diagram type detected matching given configuration for text'),
        longHeader
      );

      expect(diag.code).toBe('RAILROAD_HEADER_SYNTAX');
      expect(diag.line).toBe(1);
      expect(diag.hint ?? '').not.toContain("character ''");
      expect(diag.hint ?? '').toContain(':');
      expect(diag.suggestion).toBeUndefined();
    });
  });

  describe('6. Round-1 Audit Regressions (P0 #1–#5, P1 #6 & P2 #7–#9)', () => {
    it('processes 450KB accDescr { a } repetition after fullwidth semicolon in < 150ms (P0-1 O(L) regression)', () => {
      const input = `railroad-ebnf-beta\n  ；${' accDescr { a }'.repeat(30_000)}`;
      const t0 = performance.now();
      const diag = buildErrorDiagnostic(
        new Error('Parsing failed: Lexer error on line 2, column 3: unexpected'),
        input,
        { diagramType: 'railroadEbnf' }
      );
      const elapsedMs = performance.now() - t0;

      expect(diag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diag.line).toBe(2);
      expect(diag.column).toBe(3);
      expect((diag.hint ?? '').length).toBeLessThanOrEqual(400);
      expect(diag.suggestion).toBeUndefined();
      expect(elapsedMs, `450KB accDescr { a } flood took ${elapsedMs.toFixed(1)}ms`).toBeLessThan(
        150
      );
    });

    it('handles valid ABNF hidden ; comments mid-rule and inside CJK safe zones without false positives while catching swallowed terminators (P0-2)', async () => {
      const validAbnfCommentCases: readonly { label: string; input: string }[] = [
        {
          label: 'abnf-standalone-cjk-comment-mid-rule',
          input: [
            'railroad-abnf-beta',
            '  a = "0"',
            '  ; 中文独立注释（2026）：合法',
            '  / "1" ;',
          ].join('\n'),
        },
        {
          label: 'abnf-inline-comment-after-slash',
          input: ['railroad-abnf-beta', '  a = "0" / ; inline note', '  "1" ;'].join('\n'),
        },
        {
          label: 'abnf-inner-comment-inside-group',
          input: ['railroad-abnf-beta', '  a = (', '  "0" ; inner comment', '  / "1"', ') ;'].join(
            '\n'
          ),
        },
        {
          label: 'abnf-comment-before-assign',
          input: ['railroad-abnf-beta', '  a ; comment before assign', '  = "0" ;'].join('\n'),
        },
        {
          label: 'abnf-inline-comment-before-next-line-terminator',
          input: ['railroad-abnf-beta', '  a = "0" / "1" ; inline note', '  ;'].join('\n'),
        },
      ];

      for (const tc of validAbnfCommentCases) {
        await assertParsesCleanly(tc.input, tc.label);
      }

      const wrongAltWithCjkComment = [
        'railroad-abnf-beta',
        '  a = "0" | "1" ; 中文注释：合法',
        '  ;',
      ].join('\n');
      const errWrongAlt = await parseAndDiagnose(wrongAltWithCjkComment);
      const diagWrongAlt = assertValidDiagnostic(
        errWrongAlt.diagnostic,
        wrongAltWithCjkComment,
        'abnf-p0-2-wrong-alt-cjk-comment'
      );
      expect(diagWrongAlt.code).toBe('RAILROAD_WRONG_ALTERNATION_OP');
      expect(diagWrongAlt.line).toBe(2);
      expect(diagWrongAlt.column).toBe(11);
      expect(diagWrongAlt.suggestion).toContain('; 中文注释：合法');
      expect(diagWrongAlt.suggestion).toBe('  a = "0" / "1" ; 中文注释：合法');
      await applySuggestionAndParse(
        wrongAltWithCjkComment,
        diagWrongAlt.line,
        diagWrongAlt.suggestion
      );

      const missingSemiBeforeComment = [
        'railroad-abnf-beta',
        '  a = "0"',
        '  ; standalone comment',
      ].join('\n');
      const errMissingSemi = await parseAndDiagnose(missingSemiBeforeComment);
      const diagMissingSemi = assertValidDiagnostic(
        errMissingSemi.diagnostic,
        missingSemiBeforeComment,
        'abnf-p0-2-missing-semi-before-comment'
      );
      expect(diagMissingSemi.code).toBe('RAILROAD_MISSING_SEMICOLON');
      expect(diagMissingSemi.line).toBe(2);
      expect(diagMissingSemi.suggestion).toBe('  a = "0" ;');
      await applySuggestionAndParse(
        missingSemiBeforeComment,
        diagMissingSemi.line,
        diagMissingSemi.suggestion
      );

      const fwSlashWithCjkComment = [
        'railroad-abnf-beta',
        '  a = "0" ／ "1" ; 中文注释：合法',
        '  ;',
      ].join('\n');
      const errFwSlash = await parseAndDiagnose(fwSlashWithCjkComment);
      const diagFwSlash = assertValidDiagnostic(
        errFwSlash.diagnostic,
        fwSlashWithCjkComment,
        'abnf-p0-2-fw-slash-cjk-comment'
      );
      expect(diagFwSlash.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diagFwSlash.line).toBe(2);
      expect(diagFwSlash.column).toBe(11);
      expect(diagFwSlash.hint ?? '').not.toContain('：');
      expect(diagFwSlash.suggestion).toContain('; 中文注释：合法');
      expect(diagFwSlash.suggestion).toBe('  a = "0" / "1" ; 中文注释：合法');
      await applySuggestionAndParse(
        fwSlashWithCjkComment,
        diagFwSlash.line,
        diagFwSlash.suggestion
      );

      const fwPipeWithCjkComment = [
        'railroad-abnf-beta',
        '  a = "0" ｜ "1" ; 中文注释：合法',
        '  ;',
      ].join('\n');
      const errFwPipe = await parseAndDiagnose(fwPipeWithCjkComment);
      const diagFwPipe = assertValidDiagnostic(
        errFwPipe.diagnostic,
        fwPipeWithCjkComment,
        'abnf-p0-2-fw-pipe-cjk-comment'
      );
      expect(diagFwPipe.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diagFwPipe.line).toBe(2);
      expect(diagFwPipe.column).toBe(11);
      expect(diagFwPipe.hint ?? '').not.toContain('：');
      expect(diagFwPipe.suggestion).toBeUndefined();
    });

    it('accepts valid EBNF chained postfix ? ("x"?? and "x"? ?) with zero false positives and live header Try: (P0-3)', async () => {
      await assertParsesCleanly(
        ['railroad-ebnf-beta', '  a = "x"?? ;', '  b = "y"? ? ;'].join('\n'),
        'ebnf-p0-3-chained-postfix-question'
      );

      const aliasWithChainedOpt = ['ebnf', '  a = "x"?? ;'].join('\n');
      const err = await parseAndDiagnose(aliasWithChainedOpt);
      const diag = assertValidDiagnostic(
        err.diagnostic,
        aliasWithChainedOpt,
        'ebnf-p0-3-header-alias-chained-opt'
      );
      expect(diag.code).toBe('RAILROAD_HEADER_SYNTAX');
      expect(diag.line).toBe(1);
      expect(diag.suggestion).toBe('railroad-ebnf-beta');
      await applySuggestionAndParse(aliasWithChainedOpt, diag.line, diag.suggestion);
    });

    it('accepts valid IR multi-line/comment-separated ( and suppresses unsafe header Try: on multi-line raw string in IR (P0-4)', async () => {
      await assertParsesCleanly(
        ['railroad-beta', '  expr = sequence', '    (terminal("a"), nonterminal("b")) ;'].join(
          '\n'
        ),
        'ir-p0-4-multiline-open-paren'
      );
      await assertParsesCleanly(
        ['railroad-beta', '  expr = sequence /* note */ (terminal("a")) ;'].join('\n'),
        'ir-p0-4-comment-before-open-paren'
      );

      const multiLineRawString = ['railroad-beta', '  a = "hello', 'world" terminal("x") ;'].join(
        '\n'
      );
      const errRaw = await parseAndDiagnose(multiLineRawString);
      const diagRaw = assertValidDiagnostic(
        errRaw.diagnostic,
        multiLineRawString,
        'ir-p0-4-multiline-raw-string'
      );
      expect(diagRaw.code).toBe('RAILROAD_IR_CONSTRUCTOR_SYNTAX');
      expect(diagRaw.line).toBe(2);
      expect(diagRaw.suggestion).toBeUndefined();

      const headerCaseWithMultiLineRaw = [
        'Railroad-beta',
        '  a = "hello',
        'world" terminal("x") ;',
      ].join('\n');
      const errCase = await parseAndDiagnose(headerCaseWithMultiLineRaw);
      const diagCase = assertValidDiagnostic(
        errCase.diagnostic,
        headerCaseWithMultiLineRaw,
        'ir-p0-4-header-case-multiline-raw-suppress'
      );
      expect(diagCase.code).toBe('HEADER_CASE_MISMATCH');
      expect(diagCase.line).toBe(1);
      expect(diagCase.suggestion).toBeUndefined();
    });

    it('enforces live parity on reserved header keyword IDs, accDescr inline comments before {, and ABNF %x41CRLF (P0-5)', async () => {
      const aliasReservedId = ['ebnf', '  railroad-ebnf-beta = "a" ;'].join('\n');
      const errAliasReserved = await parseAndDiagnose(aliasReservedId);
      const diagAliasReserved = assertValidDiagnostic(
        errAliasReserved.diagnostic,
        aliasReservedId,
        'ebnf-p0-5-alias-reserved-header-id'
      );
      expect(diagAliasReserved.code).toBe('RAILROAD_HEADER_SYNTAX');
      expect(diagAliasReserved.line).toBe(1);
      expect(diagAliasReserved.suggestion).toBeUndefined();

      const validHeaderReservedId = ['railroad-ebnf-beta', '  railroad-ebnf-beta = "a" ;'].join(
        '\n'
      );
      const errReserved = await parseAndDiagnose(validHeaderReservedId);
      const diagReserved = assertValidDiagnostic(
        errReserved.diagnostic,
        validHeaderReservedId,
        'ebnf-p0-5-reserved-header-id'
      );
      expect(diagReserved.code).toBe('RAILROAD_UNEXPECTED_STATEMENT');
      expect(diagReserved.line).toBe(2);
      expect(diagReserved.suggestion).toBeUndefined();

      await assertParsesCleanly(
        ['railroad-ebnf-beta', '  railroad-ebnf-beta="a" ;'].join('\n'),
        'ebnf-header-keyword-no-space'
      );

      const aliasAccDescrPercent = ['ebnf', '  accDescr %% note', '  { desc }'].join('\n');
      const errAliasAccPercent = await parseAndDiagnose(aliasAccDescrPercent);
      const diagAliasAccPercent = assertValidDiagnostic(
        errAliasAccPercent.diagnostic,
        aliasAccDescrPercent,
        'ebnf-p0-5-alias-accdescr-inline-percent'
      );
      expect(diagAliasAccPercent.code).toBe('RAILROAD_HEADER_SYNTAX');
      expect(diagAliasAccPercent.line).toBe(1);
      expect(diagAliasAccPercent.suggestion).toBeUndefined();

      const aliasAccDescrBlock = ['ebnf', '  accDescr', '  /* note */', '  { desc }'].join('\n');
      const errAliasAccBlock = await parseAndDiagnose(aliasAccDescrBlock);
      const diagAliasAccBlock = assertValidDiagnostic(
        errAliasAccBlock.diagnostic,
        aliasAccDescrBlock,
        'ebnf-p0-5-alias-accdescr-block-comment'
      );
      expect(diagAliasAccBlock.code).toBe('RAILROAD_HEADER_SYNTAX');
      expect(diagAliasAccBlock.line).toBe(1);
      expect(diagAliasAccBlock.suggestion).toBeUndefined();

      const validAccDescrPercent = ['railroad-ebnf-beta', '  accDescr %% note', '  { desc }'].join(
        '\n'
      );
      const errAccPercent = await parseAndDiagnose(validAccDescrPercent);
      const diagAccPercent = assertValidDiagnostic(
        errAccPercent.diagnostic,
        validAccDescrPercent,
        'ebnf-p0-5-accdescr-inline-percent'
      );
      expect(diagAccPercent.code).toBe('RAILROAD_UNEXPECTED_STATEMENT');
      expect(diagAccPercent.line).toBe(2);
      expect(diagAccPercent.suggestion).toBeUndefined();

      await assertParsesCleanly(
        ['railroad-abnf-beta', '  a = %x41CRLF ;', '  b = %x10z ;'].join('\n'),
        'abnf-adjacent-numval-rulename'
      );
    });

    it('handles P1/P2 regressions: IR terminal(terminal("a")), post-rule title:, escaped newline in string, and glued ABNF ;comment (P1 #6 & P2 #7-#9)', async () => {
      const nestedLeaf = ['railroad-beta', '  a = terminal(terminal("a")) ;'].join('\n');
      const errNested = await parseAndDiagnose(nestedLeaf);
      const diagNested = assertValidDiagnostic(
        errNested.diagnostic,
        nestedLeaf,
        'ir-p1-6-nested-leaf-arg'
      );
      expect(diagNested.code).toBe('RAILROAD_IR_CONSTRUCTOR_SYNTAX');
      expect(diagNested.line).toBe(2);
      expect(diagNested.column).toBe(16);
      expect(diagNested.hint ?? '').toContain('single quoted string literal');
      expect(diagNested.hint ?? '').toContain('nested expression');
      expect(diagNested.hint ?? '').not.toContain('Wrap it in quotes');
      expect(diagNested.suggestion).toBeUndefined();

      const postRuleTitleColon = ['railroad-ebnf-beta', '  a = "1" ;', '  title: Late Title'].join(
        '\n'
      );
      const errTitleColon = await parseAndDiagnose(postRuleTitleColon);
      const diagTitleColon = assertValidDiagnostic(
        errTitleColon.diagnostic,
        postRuleTitleColon,
        'ebnf-p2-7-post-rule-title-colon'
      );
      expect(diagTitleColon.code).toBe('RAILROAD_TITLE_PLACEMENT');
      expect(diagTitleColon.line).toBe(3);
      expect(diagTitleColon.suggestion).toBeUndefined();

      const escapedNewlineStr = ['railroad-ebnf-beta', '  a = "foo\\', 'bar" ;'].join('\n');
      const errEscapedNl = await parseAndDiagnose(escapedNewlineStr);
      const diagEscapedNl = assertValidDiagnostic(
        errEscapedNl.diagnostic,
        escapedNewlineStr,
        'ebnf-p2-8-escaped-newline-string'
      );
      expect(diagEscapedNl.code).toBe('RAILROAD_UNCLOSED_STRING');
      expect(diagEscapedNl.line).toBe(2);
      expect(diagEscapedNl.suggestion).toBeUndefined();

      const gluedAbnfHeader = ['railroad-abnf-beta;comment', '  digit = "0" / "1" ;'].join('\n');
      const errGlued = await parseAndDiagnose(gluedAbnfHeader);
      const diagGlued = assertValidDiagnostic(
        errGlued.diagnostic,
        gluedAbnfHeader,
        'abnf-p2-9-glued-header-comment'
      );
      expect(diagGlued.code).toBe('RAILROAD_HEADER_SYNTAX');
      expect(diagGlued.line).toBe(1);
      expect(diagGlued.suggestion).toBe('railroad-abnf-beta ;comment');
      await applySuggestionAndParse(gluedAbnfHeader, diagGlued.line, diagGlued.suggestion);
    });
  });

  describe('7. Round-2 Audit Regressions (Findings #8 & #9c: Unclosed Directives & Multi-Line EBNF ?)', () => {
    it('matches live removeDirectives parity on unclosed %%{init: vs unnamed %%{ { across IR, EBNF, and PEG (Finding #8)', async () => {
      // Named unclosed `%%{init: {` is stripped to EOF by Mermaid's live `directiveRegex` (`(?:}%{2})?`),
      // so canonical `railroad-beta` parses cleanly as a 0-rule diagram and alias `railroad-ebnf` safely round-trips.
      await assertParsesCleanly(
        ['railroad-beta', '  %%{init: {', '  a = bad ;'].join('\n'),
        'rr-finding-8-named-unclosed-init-live-parity'
      );
      const ebnfNamedInit = ['railroad-ebnf', '  %%{init: {', '  a = 123 ;'].join('\n');
      const errNamedInit = await parseAndDiagnose(ebnfNamedInit);
      const diagNamedInit = assertValidDiagnostic(
        errNamedInit.diagnostic,
        ebnfNamedInit,
        'rr-finding-8-ebnf-named-unclosed-init'
      );
      expect(diagNamedInit.code).toBe('RAILROAD_HEADER_SYNTAX');
      await applySuggestionAndParse(ebnfNamedInit, diagNamedInit.line, diagNamedInit.suggestion);

      // Unnamed unclosed `%%{ {` is NOT matched by `directiveRegex`, so Langium treats it as a
      // single-line `%%` comment and parses lines 3..N normally (must NOT swallow to EOF).
      const unclosedDirectiveIr = ['railroad-beta', '  %%{ {', '  a = bad ;'].join('\n');
      const errIr = await parseAndDiagnose(unclosedDirectiveIr);
      const diagIr = assertValidDiagnostic(
        errIr.diagnostic,
        unclosedDirectiveIr,
        'rr-finding-8-unclosed-directive-ir'
      );
      expect(diagIr.code).toBe('RAILROAD_IR_CONSTRUCTOR_SYNTAX');
      expect(diagIr.line).toBe(3);

      const unclosedDirectiveEbnf = ['railroad-ebnf', '  %%{ {', '  a = 123 ;'].join('\n');
      const errEbnf = await parseAndDiagnose(unclosedDirectiveEbnf);
      const diagEbnf = assertValidDiagnostic(
        errEbnf.diagnostic,
        unclosedDirectiveEbnf,
        'rr-finding-8-unclosed-directive-ebnf-no-try-fail'
      );
      expect(diagEbnf.code).toBe('RAILROAD_HEADER_SYNTAX');
      expect(diagEbnf.line).toBe(1);
      expect(diagEbnf.suggestion).toBeUndefined();

      const unclosedDirectivePeg = [
        'railroad-peg-beta',
        '  a <- "x" ;',
        '  %%{ {',
        '  b <- [a-z] ;',
      ].join('\n');
      const errPeg = await parseAndDiagnose(unclosedDirectivePeg);
      const diagPeg = assertValidDiagnostic(
        errPeg.diagnostic,
        unclosedDirectivePeg,
        'rr-finding-8-unclosed-directive-peg'
      );
      expect(diagPeg.code).toBe('RAILROAD_PEG_CHARCLASS_UNSUPPORTED');
      expect(diagPeg.line).toBe(4);
    });

    it('tracks EBNF multi-line ? special sequence spanning newlines with 0% TRY_FAIL, zero-FP chained ?, and O(N) 450KB performance (Finding #9c)', async () => {
      const multiLineQuestion = ['railroad-ebnf-beta', '  a = ( "x"? )', '  "y"? ;'].join('\n');
      const errMultiQuestion = await parseAndDiagnose(multiLineQuestion);
      const diagMultiQuestion = assertValidDiagnostic(
        errMultiQuestion.diagnostic,
        multiLineQuestion,
        'rr-finding-9c-ebnf-multiline-question'
      );
      expect(['RAILROAD_UNCLOSED_DELIMITER', 'RAILROAD_UNEXPECTED_STATEMENT']).toContain(
        diagMultiQuestion.code
      );
      if (diagMultiQuestion.suggestion !== undefined) {
        await applySuggestionAndParse(
          multiLineQuestion,
          diagMultiQuestion.line,
          diagMultiQuestion.suggestion
        );
      }

      const aliasMultiLineQuestion = ['railroad-ebnf', '  a = ( "x"? )', '  "y"? ;'].join('\n');
      const errAliasQuestion = await parseAndDiagnose(aliasMultiLineQuestion);
      const diagAliasQuestion = assertValidDiagnostic(
        errAliasQuestion.diagnostic,
        aliasMultiLineQuestion,
        'rr-finding-9c-ebnf-alias-multiline-question-no-try-fail'
      );
      expect(diagAliasQuestion.code).toBe('RAILROAD_HEADER_SYNTAX');
      expect(diagAliasQuestion.line).toBe(1);
      expect(diagAliasQuestion.suggestion).toBeUndefined();

      await assertParsesCleanly(
        ['railroad-ebnf-beta', '  a = "x"?? ;', '  b = "y"? ? ;'].join('\n'),
        'rr-finding-9c-valid-chained-question'
      );

      const questionProbes: readonly { name: string; input: string }[] = [
        {
          name: '450kb-single-line-repeated-question',
          input: `railroad-ebnf-beta\n  a = ( "x"${' ?'.repeat(225_000)} ;`,
        },
        {
          name: '450kb-multiline-question-pairs',
          input: `railroad-ebnf-beta\n  a = (\n${'  "x"?\n'.repeat(65_000)}  "y" ;`,
        },
        {
          name: '450kb-multiline-unmatched-question-lookahead',
          input: `railroad-ebnf-beta\n  a = ( "x"?\n${'  "y"\n'.repeat(75_000)}  ;`,
        },
      ];

      for (const probe of questionProbes) {
        expect(probe.input.length, `${probe.name} should be >= 450KB`).toBeGreaterThanOrEqual(
          450_000
        );
        expect(probe.input.length, `${probe.name} must stay under 500KB guard`).toBeLessThan(
          500_000
        );

        const t0 = performance.now();
        const diag = buildErrorDiagnostic(
          new Error('Parsing failed: Unexpected token ;'),
          probe.input,
          { diagramType: 'railroadEbnf' }
        );
        const elapsedMs = performance.now() - t0;

        expect(elapsedMs, `${probe.name} took ${elapsedMs.toFixed(1)}ms`).toBeLessThan(500);
        expect(diag.code, probe.name).toBe('RAILROAD_UNCLOSED_DELIMITER');
        expect(diag.line, probe.name).toBe(2);
        expect((diag.hint ?? '').length, `${probe.name} bounded hint`).toBeLessThanOrEqual(400);
        expect(diag.suggestion, probe.name).toBeUndefined();
      }
    });
  });
});
