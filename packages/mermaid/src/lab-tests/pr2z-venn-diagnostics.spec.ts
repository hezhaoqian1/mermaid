// cspell:ignore fullwidth Backnd venner venning venned notacolor
import { beforeAll, describe, expect, it } from 'vitest';
import mermaid from '../mermaid.js';
import { mermaidAPI } from '../mermaidAPI.js';
import {
  buildErrorDiagnostic,
  isVennDiagram,
  scanVennStructure,
  type DiagnosticError,
} from '../errorDiagnostics.js';

interface JisonHashLike {
  line?: number;
  loc?: {
    first_line?: number;
    last_line?: number;
    first_column?: number;
    last_column?: number;
  };
  token?: string | number;
  text?: string;
  expected?: string[];
}

type CapturedDiagnosticError = DiagnosticError & { hash?: JisonHashLike };

const captureParseError = async (code: string): Promise<CapturedDiagnosticError> => {
  try {
    await mermaidAPI.parse(code);
  } catch (err) {
    return err as CapturedDiagnosticError;
  }
  throw new Error(`Expected parse error for input:\n${code}`);
};

const applySuggestionAndParse = async (
  code: string,
  lineNum: number,
  suggestion: string
): Promise<void> => {
  const lines = code.replace(/\r\n?/g, '\n').split('\n');
  lines[lineNum - 1] = suggestion;
  const fixed = lines.join('\n');
  await expect(
    mermaidAPI.parse(fixed),
    `Fixed diagram should parse cleanly:\n${fixed}`
  ).resolves.toBeTruthy();
};

describe('PR #2Z-1: Venn (`venn-beta`) Diagnostics Infrastructure & Structural/Semantic Foundation', () => {
  beforeAll(() => {
    mermaidAPI.initialize({ startOnLoad: false, securityLevel: 'strict' });
  });

  describe('1. D-011 Verbatim Error Preservation & Additive Diagnostic Contract', () => {
    it('preserves verbatim error.message and leaves error.hash untouched on line-less semantic errors (bare vs YAML frontmatter + comments)', async () => {
      const bare = [
        'venn-beta',
        '  set Frontend["Frontend"]:20',
        '  set Backend["Backend"]:15',
        '  union Frontend, Backnd["Shared"]:5',
      ].join('\n');
      const errBare = await captureParseError(bare);
      expect(errBare.message).toBe('unknown set identifier: Backnd');
      expect(errBare.hash).toBeUndefined();
      expect(errBare.diagnostic).toBeDefined();
      expect(errBare.diagnostic?.code).toBe('VENN_UNKNOWN_SET');
      expect(errBare.diagnostic?.line).toBe(4);
      expect(errBare.diagnostic?.column).toBe(19);
      expect(errBare.diagnostic?.suggestion).toBe('  union Frontend, Backend["Shared"]:5');
      await applySuggestionAndParse(bare, 4, errBare.diagnostic!.suggestion!);

      const withFm = [
        '---',
        'title: Team Overlap',
        '---',
        '%% Q4 staffing breakdown',
        '%% Engineering sets',
        'venn-beta',
        '  set Frontend["Frontend"]:20',
        '  set Backend["Backend"]:15',
        '  union Frontend, Backnd["Shared"]:5',
      ].join('\n');
      const errFm = await captureParseError(withFm);
      expect(errFm.message).toBe(errBare.message);
      expect(errFm.hash).toBeUndefined();
      expect(errFm.diagnostic).toBeDefined();
      expect(errFm.diagnostic?.code).toBe('VENN_UNKNOWN_SET');
      expect(errFm.diagnostic?.line).toBe(9);
      expect(errFm.diagnostic?.column).toBe(19);
      expect(errFm.diagnostic?.suggestion).toBe('  union Frontend, Backend["Shared"]:5');
      await applySuggestionAndParse(withFm, 9, errFm.diagnostic!.suggestion!);
    });

    it('preserves verbatim Jison parse/lex error fields and maps exact raw (line, column) past YAML frontmatter + comments', async () => {
      // Statement-boundary Jison error: `advanceLookahead` lands on the exact offending token
      const bareStmt = ['venn-beta', '  set A', '  bogus'].join('\n');
      const errBareStmt = await captureParseError(bareStmt);
      expect(errBareStmt.message).toMatch(/^Parse error on line 3:/);
      expect(errBareStmt.hash).toBeDefined();
      expect(errBareStmt.hash?.token).toBe('IDENTIFIER');
      expect(errBareStmt.hash?.text).toBe('bogus');
      expect(Array.isArray(errBareStmt.hash?.expected)).toBe(true);
      expect(errBareStmt.diagnostic).toBeDefined();
      expect(errBareStmt.diagnostic?.line).toBe(3);
      expect(errBareStmt.diagnostic?.column).toBe(3);

      const withFmStmt = [
        '---',
        'title: Metrics',
        '---',
        '%% Comment line 1',
        '%% Comment line 2',
        'venn-beta',
        '  %% Inline section note',
        '  set A',
        '  bogus',
      ].join('\n');
      const errFmStmt = await captureParseError(withFmStmt);
      expect(errFmStmt.message).toMatch(/^Parse error on line 3:/);
      expect(errFmStmt.hash).toBeDefined();
      expect(errFmStmt.hash?.token).toBe('IDENTIFIER');
      expect(errFmStmt.hash?.text).toBe('bogus');
      expect(errFmStmt.diagnostic).toBeDefined();
      expect(errFmStmt.diagnostic?.line).toBe(9);
      expect(errFmStmt.diagnostic?.column).toBe(3);

      // Mid-statement Jison error (`set B:abc`): Jison `hash.loc` points at shifted `:` (col 8)
      const withFmMid = [
        '---',
        'title: Metrics',
        '---',
        '%% Comment line 1',
        '%% Comment line 2',
        'venn-beta',
        '  %% Inline section note',
        '  set A',
        '  set B:abc',
      ].join('\n');
      const errFmMid = await captureParseError(withFmMid);
      expect(errFmMid.message).toMatch(/^Parse error on line 3:/);
      expect(errFmMid.hash).toBeDefined();
      expect(errFmMid.hash?.token).toBe('IDENTIFIER');
      expect(errFmMid.hash?.text).toBe('abc');
      expect(errFmMid.diagnostic).toBeDefined();
      expect(errFmMid.diagnostic?.line).toBe(9);
      expect(errFmMid.diagnostic?.column).toBe(8);

      // Lexical error past YAML frontmatter + comments
      const lexWithFm = [
        '---',
        'title: Lex check',
        '---',
        '%% note',
        'venn-beta',
        '  set A["Frontend',
      ].join('\n');
      const errLex = await captureParseError(lexWithFm);
      expect(errLex.message).toMatch(/^Lexical error on line 2\./);
      expect(errLex.hash).toBeDefined();
      expect(errLex.hash?.line).toBe(1);
      expect(errLex.diagnostic?.code).toBe('VENN_UNCLOSED_DELIMITER');
      expect(errLex.diagnostic?.line).toBe(6);
      expect(errLex.diagnostic?.column).toBe(8);
    });

    it('keeps mermaid.parseError(err, hash) callback contract untouched for both Jison and semantic Venn errors', async () => {
      const originalParseError = mermaid.parseError;
      const calls: { err: unknown; hash: unknown }[] = [];

      mermaid.setParseErrorHandler((err: unknown, hash: unknown) => {
        calls.push({ err, hash });
      });

      try {
        const jisonInput = [
          '---',
          'title: Callback Jison',
          '---',
          'venn-beta',
          '  set A',
          '  bogus',
        ].join('\n');

        let jisonCaught: CapturedDiagnosticError | undefined;
        try {
          await mermaid.parse(jisonInput);
        } catch (err) {
          jisonCaught = err as CapturedDiagnosticError;
        }
        expect(jisonCaught).toBeInstanceOf(Error);
        expect(calls).toHaveLength(1);
        expect(calls[0].err).toBe(jisonCaught);
        expect(jisonCaught?.message).toMatch(/^Parse error on line 3:/);
        expect(calls[0].hash ?? jisonCaught?.hash).toBeDefined();
        expect(jisonCaught?.diagnostic?.line).toBe(6);
        expect(jisonCaught?.diagnostic?.column).toBe(3);

        const semanticInput = [
          '---',
          'title: Callback Semantic',
          '---',
          '%% comment',
          'venn-beta',
          '  set Alpha',
          '  union Alpha, Alph',
        ].join('\n');

        let semanticCaught: CapturedDiagnosticError | undefined;
        try {
          await mermaid.parse(semanticInput);
        } catch (err) {
          semanticCaught = err as CapturedDiagnosticError;
        }
        expect(semanticCaught).toBeInstanceOf(Error);
        expect(calls).toHaveLength(2);
        expect(calls[1].err).toBe(semanticCaught);
        expect(semanticCaught?.message).toBe('unknown set identifier: Alph');
        expect(semanticCaught?.hash).toBeUndefined();
        expect(semanticCaught?.diagnostic?.code).toBe('VENN_UNKNOWN_SET');
        expect(semanticCaught?.diagnostic?.line).toBe(7);
        expect(semanticCaught?.diagnostic?.column).toBe(16);
      } finally {
        mermaid.parseError = originalParseError;
      }
    });
  });

  describe('2. Header Policy, Aliases, Case, Full-Width, Trailing Noise & English Exclusions', () => {
    it('guards isVennDiagram strictly against error type, unrelated diagram types, and all English colliding words', () => {
      expect(isVennDiagram('venn', 'venn-beta')).toBe(true);
      expect(isVennDiagram('venn-beta', 'venn-beta')).toBe(true);
      expect(isVennDiagram('venn', undefined)).toBe(true);
      expect(isVennDiagram('venn-beta', undefined)).toBe(true);
      expect(isVennDiagram(undefined, 'venn-beta')).toBe(true);
      expect(isVennDiagram(undefined, '  venn-beta')).toBe(true);
      expect(isVennDiagram(undefined, '%%{init:{}}%% venn-beta')).toBe(true);
      expect(isVennDiagram(undefined, 'venn-beta:')).toBe(true);
      expect(isVennDiagram(undefined, 'venn_beta')).toBe(true);
      expect(isVennDiagram(undefined, 'vennDiagram')).toBe(true);

      expect(isVennDiagram('error', 'venn-beta')).toBe(false);
      expect(isVennDiagram('flowchart', 'venn-beta')).toBe(false);
      expect(isVennDiagram('treemap', 'venn-beta')).toBe(false);
      expect(isVennDiagram(undefined, 'flowchart TD')).toBe(false);

      const englishExclusions = [
        'vendor',
        'vendors',
        'vent',
        'vents',
        'venue',
        'venues',
        'venom',
        'venomous',
        'venus',
        'when',
        'then',
        'even',
        'evenly',
        'event',
        'events',
        'venner',
        'venning',
        'venned',
        'vending',
        'vend',
        'vended',
      ];
      for (const word of englishExclusions) {
        expect(isVennDiagram('venn', word), `venn + ${word}`).toBe(false);
        expect(isVennDiagram('venn-beta', word), `venn-beta + ${word}`).toBe(false);
        expect(isVennDiagram(undefined, word), `undefined + ${word}`).toBe(false);
      }
    });

    it('never hijacks excluded English words into Venn header diagnostics during live parse', async () => {
      const englishWords = [
        'vendor',
        'vent',
        'venue',
        'venom',
        'venus',
        'when',
        'then',
        'even',
        'event',
        'venner',
        'venning',
        'venned',
        'vending',
        'vend',
      ];
      for (const word of englishWords) {
        const err = await captureParseError(`${word}\n  set A`);
        expect(err.diagnostic?.code, word).not.toBe('VENN_HEADER_SYNTAX');
        if (err.diagnostic?.code === 'UNKNOWN_DIAGRAM_TYPO') {
          expect(err.diagnostic?.suggestion, word).not.toBe('venn-beta');
        }
      }
    });

    it('diagnoses omitted -beta, aliases, spaced headers, case mismatch, full-width, and trailing noise with 100% live-verified Try:', async () => {
      const cases: {
        header: string;
        expectedCode: string;
        expectedCol: number;
        expectedSug: string;
      }[] = [
        {
          header: 'venn',
          expectedCode: 'VENN_HEADER_SYNTAX',
          expectedCol: 1,
          expectedSug: 'venn-beta',
        },
        {
          header: 'Venn',
          expectedCode: 'VENN_HEADER_SYNTAX',
          expectedCol: 1,
          expectedSug: 'venn-beta',
        },
        {
          header: 'vennDiagram',
          expectedCode: 'VENN_HEADER_SYNTAX',
          expectedCol: 1,
          expectedSug: 'venn-beta',
        },
        {
          header: 'venn-diagram',
          expectedCode: 'VENN_HEADER_SYNTAX',
          expectedCol: 1,
          expectedSug: 'venn-beta',
        },
        {
          header: 'venn-chart',
          expectedCode: 'VENN_HEADER_SYNTAX',
          expectedCol: 1,
          expectedSug: 'venn-beta',
        },
        {
          header: 'venns',
          expectedCode: 'VENN_HEADER_SYNTAX',
          expectedCol: 1,
          expectedSug: 'venn-beta',
        },
        {
          header: 'venn_beta',
          expectedCode: 'VENN_HEADER_SYNTAX',
          expectedCol: 1,
          expectedSug: 'venn-beta',
        },
        {
          header: 'vennBeta',
          expectedCode: 'VENN_HEADER_SYNTAX',
          expectedCol: 1,
          expectedSug: 'venn-beta',
        },
        {
          header: 'venn beta',
          expectedCode: 'VENN_HEADER_SYNTAX',
          expectedCol: 1,
          expectedSug: 'venn-beta',
        },
        {
          header: 'venn diagram',
          expectedCode: 'VENN_HEADER_SYNTAX',
          expectedCol: 1,
          expectedSug: 'venn-beta',
        },
        {
          header: 'venn chart',
          expectedCode: 'VENN_HEADER_SYNTAX',
          expectedCol: 1,
          expectedSug: 'venn-beta',
        },
        {
          header: 'Venn-beta',
          expectedCode: 'HEADER_CASE_MISMATCH',
          expectedCol: 1,
          expectedSug: 'venn-beta',
        },
        {
          header: 'VENN-BETA',
          expectedCode: 'HEADER_CASE_MISMATCH',
          expectedCol: 1,
          expectedSug: 'venn-beta',
        },
        {
          header: 'venn－beta',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedCol: 5,
          expectedSug: 'venn-beta',
        },
        {
          header: 'ｖｅｎｎ－ｂｅｔａ',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedCol: 1,
          expectedSug: 'venn-beta',
        },
        {
          header: 'venn-beta：',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedCol: 10,
          expectedSug: 'venn-beta',
        },
        {
          header: 'venn-beta；',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedCol: 10,
          expectedSug: 'venn-beta',
        },
        {
          header: 'venn-beta\u3000',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedCol: 10,
          expectedSug: 'venn-beta',
        },
        {
          header: 'venn-beta:',
          expectedCode: 'VENN_HEADER_SYNTAX',
          expectedCol: 10,
          expectedSug: 'venn-beta',
        },
        {
          header: 'venn-beta;',
          expectedCode: 'VENN_HEADER_SYNTAX',
          expectedCol: 10,
          expectedSug: 'venn-beta',
        },
        {
          header: 'venn-beta LR',
          expectedCode: 'VENN_HEADER_SYNTAX',
          expectedCol: 11,
          expectedSug: 'venn-beta',
        },
        {
          header: 'venn-beta direction LR',
          expectedCode: 'VENN_HEADER_SYNTAX',
          expectedCol: 11,
          expectedSug: 'venn-beta',
        },
        {
          header: 'venn-beta2',
          expectedCode: 'VENN_HEADER_SYNTAX',
          expectedCol: 10,
          expectedSug: 'venn-beta',
        },
        {
          header: 'venn-beta_v2',
          expectedCode: 'VENN_HEADER_SYNTAX',
          expectedCol: 10,
          expectedSug: 'venn-beta',
        },
        {
          header: 'venn-bet',
          expectedCode: 'UNKNOWN_DIAGRAM_TYPO',
          expectedCol: 1,
          expectedSug: 'venn-beta',
        },
      ];

      for (const tc of cases) {
        const code = `${tc.header}\n  set A\n  set B\n  union A, B`;
        const err = await captureParseError(code);
        expect(err.diagnostic?.code, tc.header).toBe(tc.expectedCode);
        expect(err.diagnostic?.line, tc.header).toBe(1);
        expect(err.diagnostic?.column, tc.header).toBe(tc.expectedCol);
        expect(err.diagnostic?.suggestion, tc.header).toBe(tc.expectedSug);
        await applySuggestionAndParse(code, 1, err.diagnostic!.suggestion!);
      }

      // Header alias preserving inline comment
      const aliasWithComment = 'venn_beta %% overview\n  set A\n  set B\n  union A, B';
      const errAliasComment = await captureParseError(aliasWithComment);
      expect(errAliasComment.diagnostic?.code).toBe('VENN_HEADER_SYNTAX');
      expect(errAliasComment.diagnostic?.suggestion).toBe('venn-beta %% overview');
      await applySuggestionAndParse(aliasWithComment, 1, errAliasComment.diagnostic!.suggestion!);

      // Header error preserving valid inline statement
      const colonInlineStmt = 'venn-beta: set A\n  set B\n  union A, B';
      const errColonInline = await captureParseError(colonInlineStmt);
      expect(errColonInline.diagnostic?.code).toBe('VENN_HEADER_SYNTAX');
      expect(errColonInline.diagnostic?.suggestion).toBe('venn-beta set A');
      await applySuggestionAndParse(colonInlineStmt, 1, errColonInline.diagnostic!.suggestion!);

      // Zero TRY_FAIL when a second error exists in the body
      const headerPlusBodyErr = 'venn-beta:\n  set A\n  union A, Z';
      const errMulti = await captureParseError(headerPlusBodyErr);
      expect(errMulti.diagnostic?.code).toBe('VENN_HEADER_SYNTAX');
      expect(errMulti.diagnostic?.suggestion).toBeUndefined();
    });

    it('accepts valid inline header statements in both live mermaidAPI.parse and scanVennStructure', async () => {
      const inlineCases = [
        'venn-beta set A',
        'venn-beta title My Venn\n  set A',
        'venn-beta set A["Alpha"]:10\n  set B["Beta"]:10\n  union A, B:3',
        'venn-beta style A fill:#ff6b6b\n  set A',
      ];
      for (const code of inlineCases) {
        await expect(mermaidAPI.parse(code), code).resolves.toBeTruthy();
        const scanned = scanVennStructure(code.split('\n'), 0);
        expect(scanned.valid, code).toBe(true);
        expect(scanned.headerValid, code).toBe(true);
        expect(scanned.headerLineHasBodyItem, code).toBe(true);
      }
    });
  });

  describe('3. Live-Parity Matrix (scanVennStructure vs real mermaidAPI.parse)', () => {
    it('matches live mermaidAPI.parse() on 25+ diverse valid Venn diagrams (zero false positives)', async () => {
      const validDiagrams: { name: string; code: string; headerIdx?: number }[] = [
        {
          name: 'basic 2-set diagram',
          code: ['venn-beta', '  set A', '  set B', '  union A, B'].join('\n'),
        },
        {
          name: 'inline header set statement',
          code: 'venn-beta set A',
        },
        {
          name: 'inline header title followed by sets',
          code: ['venn-beta title My Venn', '  set A', '  set B', '  union A, B'].join('\n'),
        },
        {
          name: 'title with CJK and full-width punctuation',
          code: [
            'venn-beta',
            '  title 集合对比：前端（UI）与后端（API）',
            '  set A',
            '  set B',
          ].join('\n'),
        },
        {
          name: 'title containing #123; entity encoded before lexing',
          code: ['venn-beta', '  title Release #123; Overview', '  set A'].join('\n'),
        },
        {
          name: 'set with quoted and unquoted bracket labels',
          code: [
            'venn-beta',
            '  set A["Alpha Group"]',
            '  set B[Beta Group]',
            '  union A, B["Shared Space"]',
          ].join('\n'),
        },
        {
          name: 'CJK labels in quoted and unquoted brackets with inner full-width punctuation',
          code: [
            'venn-beta',
            '  title 架构分层：前后端（2026）',
            '  set A["前端：UI（核心）"]:20',
            '  set B[后端：API]:15',
            '  union A, B["接口，协议（共享）"]:5',
          ].join('\n'),
        },
        {
          name: 'HTML tags with double-quoted attributes inside quoted and unquoted bracket labels',
          code: [
            'venn-beta',
            '  set A["<span style="color:red">Frontend</span>"]:20',
            '  set B[<span style="color:blue">Backend</span>]:15',
            '  union A, B',
          ].join('\n'),
        },
        {
          name: 'numeric sizes: int, decimal, leading-dot, zero, signed positive and negative',
          code: [
            'venn-beta',
            '  set A:20',
            '  set B:12.5',
            '  set C:.5',
            '  set D:+10',
            '  set E:0',
            '  set F:-3',
            '  union A, B:2.5',
          ].join('\n'),
        },
        {
          name: '3-set union and quoted set identifiers with spaces',
          code: [
            'venn-beta',
            '  set "Front End":25',
            '  set "Back End":20',
            '  set DevOps:15',
            '  union "Front End", "Back End", DevOps["Full Stack"]:3',
          ].join('\n'),
        },
        {
          name: 'indented text nodes under set and union (labeled and unlabeled)',
          code: [
            'venn-beta',
            '  set A["Frontend"]:20',
            '    text A1["React"]',
            '    text A2',
            '  set B["Backend"]:15',
            '    text B1[Node]',
            '  union A, B["Shared"]:5',
            '    text AB1["OpenAPI"]',
          ].join('\n'),
        },
        {
          name: 'explicit-set text nodes (single set, multi-set, quoted IDs)',
          code: [
            'venn-beta',
            '  set "Front End"',
            '  set Backend',
            '  union "Front End", Backend',
            'text "Front End" "ui-1"["Design System"]',
            'text "Front End", Backend api1[GraphQL]',
          ].join('\n'),
        },
        {
          name: 'numeric text node IDs (both indented and explicit-set)',
          code: ['venn-beta', '  set A', '    text 101', 'text A 202'].join('\n'),
        },
        {
          name: '<bol> 1-char reset parity: unindented style Alpha fill:red followed by explicit text',
          code: ['venn-beta', '  set Alpha', 'style Alpha fill:red', '  text Alpha item1'].join(
            '\n'
          ),
        },
        {
          name: 'indented style after set followed by explicit text (colon 1-char resets bol)',
          code: [
            'venn-beta',
            '  set Alpha',
            '  style Alpha fill:#ff6b6b',
            '  text Alpha item1["Note"]',
          ].join('\n'),
        },
        {
          name: 'keyword-prefixed identifiers (setAlpha, unionized, styleGuide, textBox) via longest-match',
          code: [
            'venn-beta',
            '  set setAlpha',
            '  set unionized',
            '  set styleGuide',
            '  union setAlpha, unionized',
            '    text textBox["Note"]',
          ].join('\n'),
        },
        {
          name: 'title after set resets <bol> indentMode via Rule 19 first-match so explicit text succeeds',
          code: ['venn-beta', '  set Alpha', '  title My Overview', '  text Alpha item1'].join(
            '\n'
          ),
        },
        {
          name: 'style with trailing semicolon after #hex stripped by encodeEntities',
          code: [
            'venn-beta',
            '  set A',
            '  set B',
            '  style A fill:#ff6b6b;',
            '  style B fill:#333, color:#fff;',
          ].join('\n'),
        },
        {
          name: 'style with rgb, rgba, quoted values, multi-token values, and multi-target',
          code: [
            'venn-beta',
            '  set A',
            '  set B',
            '  union A, B',
            '  style A fill:rgb(255, 0, 128), stroke-width:2',
            '  style B fill:rgba(0, 128, 255, 0.5)',
            '  style A, B color:"#333333", stroke-dasharray:5 5',
          ].join('\n'),
        },
        {
          name: 'full-line %% comments (top-level & indented) and inline %% comments',
          code: [
            '%% top comment',
            'venn-beta %% header comment',
            '  %% indented comment',
            '  set A %% set comment',
            '  set B',
            '  union A, B %% union comment',
            '  style A fill:red %% style comment',
          ].join('\n'),
          headerIdx: 1,
        },
        {
          name: 'bare %% line preserved by cleanupComments and skipped by lexer',
          code: ['venn-beta', '%%', '  set A', '  %%', '  set B'].join('\n'),
        },
        {
          name: 'single-line and multi-line %%{init:{}}%% directives',
          code: [
            '%%{init: {"theme": "forest"}}%% venn-beta',
            '%%{',
            '  init: {',
            '    "theme": "dark"',
            '  }',
            '}%%',
            '  set A',
            '  set B',
            '  union A, B',
          ].join('\n'),
        },
        {
          name: 'YAML frontmatter + comments + whitespace-only lines',
          code: [
            '---',
            'title: Platform Venn',
            'config:',
            '  theme: neutral',
            '---',
            '%% section overview',
            'venn-beta',
            '  set A',
            '    ',
            '    text A1',
            '  set B',
            '  union A, B',
          ].join('\n'),
          headerIdx: 6,
        },
        {
          name: 'multi-line quoted string identifier and multi-line bracket labels',
          code: [
            'venn-beta',
            '  set "Alpha\nLine2"["Label\nLine2"]:10',
            '  set B[Plain\nMultiline]:10',
            '  union "Alpha\nLine2", B',
          ].join('\n'),
        },
        {
          name: 'case-insensitive body keywords',
          code: [
            'venn-beta',
            '  TITLE Overview',
            '  SET A[One]:10',
            '  Set B[Two]:10',
            '  UNION A, B:3',
            'TEXT A note1',
            '  STYLE A fill:green',
          ].join('\n'),
        },
        {
          name: 'empty venn-beta diagram (valid at parse time, fails only at render time)',
          code: 'venn-beta',
        },
        {
          name: 'CRLF line endings and leading blank lines',
          code: '\r\n\r\nvenn-beta\r\n  set A\r\n  set B\r\n  union A, B\r\n',
          headerIdx: 2,
        },
      ];

      for (const tc of validDiagrams) {
        await expect(
          mermaidAPI.parse(tc.code),
          `live parse valid: ${tc.name}`
        ).resolves.toBeTruthy();
        const rawLines = tc.code.replace(/\r\n?/g, '\n').split('\n');
        const scanned = scanVennStructure(rawLines, tc.headerIdx ?? 0);
        expect(scanned.valid, `scanVennStructure valid: ${tc.name}`).toBe(true);
      }
    });

    it('matches live mermaidAPI.parse() failure on 15+ diverse invalid Venn diagrams', async () => {
      const invalidDiagrams: { name: string; code: string; headerIdx?: number }[] = [
        { name: 'wrong header case', code: 'Venn-beta\n  set A' },
        { name: 'glued header suffix', code: 'venn-beta2\n  set A' },
        { name: 'trailing header direction', code: 'venn-beta LR\n  set A' },
        { name: 'set with multiple comma-separated IDs', code: 'venn-beta\n  set A, B' },
        { name: 'union with single ID', code: 'venn-beta\n  union A' },
        { name: 'union with undeclared set', code: 'venn-beta\n  set A\n  union A, B' },
        { name: 'set missing identifier', code: 'venn-beta\n  set :10' },
        { name: 'set non-numeric size', code: 'venn-beta\n  set A:abc' },
        { name: 'unclosed double quote', code: 'venn-beta\n  set "Alpha' },
        { name: 'unclosed plain bracket label', code: 'venn-beta\n  set A[Frontend' },
        { name: 'unclosed quoted bracket label', code: 'venn-beta\n  set A["Frontend]' },
        { name: 'empty bracket label []', code: 'venn-beta\n  set A[]' },
        {
          name: 'numeric text ID with bracket label',
          code: 'venn-beta\n  set A\n    text 101["Label"]',
        },
        {
          name: 'mid-line semicolon after hex color mangled by encodeEntities',
          code: 'venn-beta\n  set A\n  style A fill:#ff6b6b; stroke:#333;',
        },
        { name: 'indented text with 1 arg before any set', code: 'venn-beta\n  text item1' },
        { name: 'full-width colon in set size', code: 'venn-beta\n  set A：10' },
        { name: 'style missing colon', code: 'venn-beta\n  set A\n  style A fill #ff6b6b' },
        {
          name: 'indented 1-arg text after unindented style reset (<bol> reset parity)',
          code: ['venn-beta', '  set Alpha', 'style Alpha fill:red', '  text item1'].join('\n'),
        },
        {
          name: 'indented 1-arg text after indented title reset (<bol> first-match parity)',
          code: ['venn-beta', '  set Alpha', '  title My Overview', '    text item1'].join('\n'),
        },
        {
          name: 'keyword-hyphenated identifier set-1 (Jison first-match + \\b)',
          code: 'venn-beta\n  set set-1',
        },
        {
          name: 'keyword-hyphenated identifier union-1 (Jison first-match + \\b)',
          code: 'venn-beta\n  set union-1',
        },
        {
          name: 'keyword-hyphenated identifier text-1 (Jison first-match + \\b)',
          code: 'venn-beta\n  set text-1',
        },
        {
          name: 'keyword-hyphenated identifier style-1 (Jison first-match + \\b)',
          code: 'venn-beta\n  set style-1',
        },
      ];

      for (const tc of invalidDiagrams) {
        await captureParseError(tc.code);
        const rawLines = tc.code.replace(/\r\n?/g, '\n').split('\n');
        const scanned = scanVennStructure(rawLines, tc.headerIdx ?? 0);
        expect(scanned.valid, `scanVennStructure invalid: ${tc.name}`).toBe(false);
      }
    });
  });

  describe('4. Semantic Line-less Errors (VENN_UNKNOWN_SET, VENN_UNION_SYNTAX, VENN_TEXT_SYNTAX)', () => {
    it('diagnoses VENN_UNKNOWN_SET typo past YAML frontmatter + 2 %% comments with exact col and verified Try:', async () => {
      const code = [
        '---',
        'title: Services',
        '---',
        '%% Comment 1',
        '%% Comment 2',
        'venn-beta',
        '  set Frontend["UI"]:20',
        '  set Backend["API"]:15',
        '  union Frontend, Backnd["Shared"]:5',
      ].join('\n');
      const err = await captureParseError(code);
      expect(err.message).toBe('unknown set identifier: Backnd');
      expect(err.diagnostic?.code).toBe('VENN_UNKNOWN_SET');
      expect(err.diagnostic?.line).toBe(9);
      expect(err.diagnostic?.column).toBe(19);
      expect(err.diagnostic?.hint).toContain('Backend');
      expect(err.diagnostic?.suggestion).toBe('  union Frontend, Backend["Shared"]:5');
      await applySuggestionAndParse(code, 9, err.diagnostic!.suggestion!);
    });

    it('diagnoses VENN_UNKNOWN_SET case mismatch with exact col and verified Try:', async () => {
      const code = ['venn-beta', '  set alpha', '  set beta', '  union Alpha, beta'].join('\n');
      const err = await captureParseError(code);
      expect(err.diagnostic?.code).toBe('VENN_UNKNOWN_SET');
      expect(err.diagnostic?.line).toBe(4);
      expect(err.diagnostic?.column).toBe(9);
      expect(err.diagnostic?.hint).toContain('case-sensitive');
      expect(err.diagnostic?.suggestion).toBe('  union alpha, beta');
      await applySuggestionAndParse(code, 4, err.diagnostic!.suggestion!);
    });

    it('diagnoses VENN_UNKNOWN_SET when a bracket label is used instead of set ID with verified Try:', async () => {
      const code = [
        'venn-beta',
        '  set A["Frontend"]',
        '  set B["Backend"]',
        '  union Frontend, B',
      ].join('\n');
      const err = await captureParseError(code);
      expect(err.diagnostic?.code).toBe('VENN_UNKNOWN_SET');
      expect(err.diagnostic?.line).toBe(4);
      expect(err.diagnostic?.column).toBe(9);
      expect(err.diagnostic?.hint).toContain('set label');
      expect(err.diagnostic?.suggestion).toBe('  union A, B');
      await applySuggestionAndParse(code, 4, err.diagnostic!.suggestion!);
    });

    it('diagnoses VENN_UNKNOWN_SET for quoted set ID typo and preserves quotes cleanly in Try:', async () => {
      const code = [
        'venn-beta',
        '  set "Front End"',
        '  set Backend',
        '  union "Front Ed", Backend',
      ].join('\n');
      const err = await captureParseError(code);
      expect(err.diagnostic?.code).toBe('VENN_UNKNOWN_SET');
      expect(err.diagnostic?.line).toBe(4);
      expect(err.diagnostic?.column).toBe(9);
      expect(err.diagnostic?.suggestion).toBe('  union "Front End", Backend');
      await applySuggestionAndParse(code, 4, err.diagnostic!.suggestion!);
    });

    it('diagnoses VENN_UNKNOWN_SET forward reference with later line hint and omits broken Try:', async () => {
      const code = ['venn-beta', '  set A', '  union A, B', '  set B'].join('\n');
      const err = await captureParseError(code);
      expect(err.diagnostic?.code).toBe('VENN_UNKNOWN_SET');
      expect(err.diagnostic?.line).toBe(3);
      expect(err.diagnostic?.column).toBe(12);
      expect(err.diagnostic?.hint).toContain('line 4');
      expect(err.diagnostic?.suggestion).toBeUndefined();
    });

    it('diagnoses VENN_UNKNOWN_SET when a text node ID is used inside union', async () => {
      const code = ['venn-beta', '  set A', '    text A1', '  set B', '  union A, A1'].join('\n');
      const err = await captureParseError(code);
      expect(err.diagnostic?.code).toBe('VENN_UNKNOWN_SET');
      expect(err.diagnostic?.line).toBe(5);
      expect(err.diagnostic?.column).toBe(12);
      expect(err.diagnostic?.hint).toContain("'text' node");
      expect(err.diagnostic?.hint).toContain('line 3');
      expect(err.diagnostic?.suggestion).toBeUndefined();
    });

    it('diagnoses VENN_UNKNOWN_SET when bare title swallows set A (Rule 26 newline swallow) and blames bare title line', async () => {
      const code = ['venn-beta', '  title', '  set A', '  set B', '  union A, B'].join('\n');
      const err = await captureParseError(code);
      expect(err.diagnostic?.code).toBe('VENN_UNKNOWN_SET');
      expect(err.diagnostic?.line).toBe(5);
      expect(err.diagnostic?.column).toBe(9);
      expect(err.diagnostic?.hint).toContain("bare 'title' on line 2");
      expect(err.diagnostic?.hint).toContain("swallowed 'set A' on line 3");
      expect(err.diagnostic?.suggestion).toBeUndefined();
    });

    it('diagnoses generic undeclared set and omits suggestion on multi-error / ambiguous ties (zero TRY_FAIL)', async () => {
      const genericCode = ['venn-beta', '  set A', '  union A, Z'].join('\n');
      const errGeneric = await captureParseError(genericCode);
      expect(errGeneric.diagnostic?.code).toBe('VENN_UNKNOWN_SET');
      expect(errGeneric.diagnostic?.line).toBe(3);
      expect(errGeneric.diagnostic?.column).toBe(12);
      expect(errGeneric.diagnostic?.suggestion).toBeUndefined();

      // Ambiguous Levenshtein tie (`Cat` vs `Bat` both distance 1 from `Hat`)
      const tieCode = ['venn-beta', '  set Cat', '  set Bat', '  set Dog', '  union Dog, Hat'].join(
        '\n'
      );
      const errTie = await captureParseError(tieCode);
      expect(errTie.diagnostic?.code).toBe('VENN_UNKNOWN_SET');
      expect(errTie.diagnostic?.line).toBe(5);
      expect(errTie.diagnostic?.column).toBe(14);
      expect(errTie.diagnostic?.suggestion).toBeUndefined();

      // Multi-error diagram: second error on line 5 must suppress Try: on line 4
      const multiErr = [
        'venn-beta',
        '  set Frontend',
        '  set Backend',
        '  union Frontend, Backnd',
        '  union Frontend, Missing',
      ].join('\n');
      const errMulti = await captureParseError(multiErr);
      expect(errMulti.diagnostic?.code).toBe('VENN_UNKNOWN_SET');
      expect(errMulti.diagnostic?.line).toBe(4);
      expect(errMulti.diagnostic?.column).toBe(19);
      expect(errMulti.diagnostic?.suggestion).toBeUndefined();
    });

    it('diagnoses VENN_UNION_SYNTAX for single-identifier union (undeclared with indent-preserving Try:, declared with zero TRY_FAIL)', async () => {
      const undeclared = ['venn-beta', '  union A'].join('\n');
      const errUndec = await captureParseError(undeclared);
      expect(errUndec.message).toBe('union requires multiple identifiers');
      expect(errUndec.diagnostic?.code).toBe('VENN_UNION_SYNTAX');
      expect(errUndec.diagnostic?.line).toBe(2);
      expect(errUndec.diagnostic?.column).toBe(3);
      expect(errUndec.diagnostic?.suggestion).toBe('  set A');
      await applySuggestionAndParse(undeclared, 2, errUndec.diagnostic!.suggestion!);

      const withLabelAndSize = [
        '---',
        'title: Single Union',
        '---',
        '%% comment',
        'venn-beta',
        '    union Alpha["First"]:15',
      ].join('\n');
      const errFull = await captureParseError(withLabelAndSize);
      expect(errFull.diagnostic?.code).toBe('VENN_UNION_SYNTAX');
      expect(errFull.diagnostic?.line).toBe(6);
      expect(errFull.diagnostic?.column).toBe(5);
      expect(errFull.diagnostic?.suggestion).toBe('    set Alpha["First"]:15');
      await applySuggestionAndParse(withLabelAndSize, 6, errFull.diagnostic!.suggestion!);

      const alreadyDeclared = ['venn-beta', '  set A', '  union A'].join('\n');
      const errDecl = await captureParseError(alreadyDeclared);
      expect(errDecl.diagnostic?.code).toBe('VENN_UNION_SYNTAX');
      expect(errDecl.diagnostic?.line).toBe(3);
      expect(errDecl.diagnostic?.column).toBe(3);
      expect(errDecl.diagnostic?.hint).toContain('at least two');
      expect(errDecl.diagnostic?.suggestion).toBeUndefined();
    });

    it('diagnoses defensive VENN_TEXT_SYNTAX via buildErrorDiagnostic with exact raw line/col', () => {
      const bare = ['venn-beta', '  text item1'].join('\n');
      const diagBare = buildErrorDiagnostic(new Error('text requires set'), bare, {
        diagramType: 'venn',
      });
      expect(diagBare.code).toBe('VENN_TEXT_SYNTAX');
      expect(diagBare.line).toBe(2);
      expect(diagBare.column).toBe(3);
      expect(diagBare.hint).toContain('preceding');

      const withFm = [
        '---',
        'title: Text Check',
        '---',
        '%% note',
        'venn-beta',
        '    text item1',
      ].join('\n');
      const diagFm = buildErrorDiagnostic(new Error('text requires set'), withFm, {
        diagramType: 'venn',
      });
      expect(diagFm.code).toBe('VENN_TEXT_SYNTAX');
      expect(diagFm.line).toBe(6);
      expect(diagFm.column).toBe(5);
    });
  });

  describe('5. Unclosed Delimiters (VENN_UNCLOSED_DELIMITER)', () => {
    it('diagnoses same-line unclosed double quotes with exact opening column and verified Try:', async () => {
      const cases: {
        name: string;
        code: string;
        line: number;
        col: number;
        expectedSug: string;
      }[] = [
        {
          name: 'unclosed quoted set ID at EOL',
          code: 'venn-beta\n  set "Alpha',
          line: 2,
          col: 7,
          expectedSug: '  set "Alpha"',
        },
        {
          name: 'unclosed quoted set ID before :size',
          code: 'venn-beta\n  set "Alpha:10',
          line: 2,
          col: 7,
          expectedSug: '  set "Alpha":10',
        },
        {
          name: 'unclosed quoted set ID before [Label]',
          code: 'venn-beta\n  set "Alpha[Frontend]',
          line: 2,
          col: 7,
          expectedSug: '  set "Alpha"[Frontend]',
        },
        {
          name: 'unclosed quoted set ID before inline %% comment',
          code: 'venn-beta\n  set "Alpha %% note',
          line: 2,
          col: 7,
          expectedSug: '  set "Alpha" %% note',
        },
      ];

      for (const tc of cases) {
        const err = await captureParseError(tc.code);
        expect(err.diagnostic?.code, tc.name).toBe('VENN_UNCLOSED_DELIMITER');
        expect(err.diagnostic?.line, tc.name).toBe(tc.line);
        expect(err.diagnostic?.column, tc.name).toBe(tc.col);
        expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
        await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
      }
    });

    it('diagnoses unclosed [ and [" bracket labels (same-line and before :size) with verified Try:', async () => {
      const cases: {
        name: string;
        code: string;
        line: number;
        col: number;
        expectedSug: string;
      }[] = [
        {
          name: 'unclosed plain [ at EOL',
          code: 'venn-beta\n  set A[Frontend',
          line: 2,
          col: 8,
          expectedSug: '  set A[Frontend]',
        },
        {
          name: 'unclosed plain [ before :size',
          code: 'venn-beta\n  set A[Frontend: 10',
          line: 2,
          col: 8,
          expectedSug: '  set A[Frontend]: 10',
        },
        {
          name: 'unclosed quoted [" missing both " and ]',
          code: 'venn-beta\n  set A["Frontend',
          line: 2,
          col: 8,
          expectedSug: '  set A["Frontend"]',
        },
        {
          name: 'unclosed quoted [" missing closing ]',
          code: 'venn-beta\n  set A["Frontend"',
          line: 2,
          col: 8,
          expectedSug: '  set A["Frontend"]',
        },
        {
          name: 'unclosed quoted [" missing closing " before ]',
          code: 'venn-beta\n  set A["Frontend]\n  set B\n  union A, B',
          line: 2,
          col: 8,
          expectedSug: '  set A["Frontend"]',
        },
      ];

      for (const tc of cases) {
        const err = await captureParseError(tc.code);
        expect(err.diagnostic?.code, tc.name).toBe('VENN_UNCLOSED_DELIMITER');
        expect(err.diagnostic?.line, tc.name).toBe(tc.line);
        expect(err.diagnostic?.column, tc.name).toBe(tc.col);
        expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
        await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
      }
    });

    it('diagnoses cross-line string and bracket swallow by blaming the opening delimiter line/col with verified Try:', async () => {
      // Cross-line `"` swallow causing syntax error on line 4
      const crossQuoteSyntax = [
        'venn-beta',
        '  set "Alpha',
        '  set B',
        '  set "Gamma"',
        '  union "Alpha", B',
      ].join('\n');
      const errCrossQ = await captureParseError(crossQuoteSyntax);
      expect(errCrossQ.diagnostic?.code).toBe('VENN_UNCLOSED_DELIMITER');
      expect(errCrossQ.diagnostic?.line).toBe(2);
      expect(errCrossQ.diagnostic?.column).toBe(7);
      expect(errCrossQ.diagnostic?.hint).toContain('swallowed text across lines');
      expect(errCrossQ.diagnostic?.suggestion).toBe('  set "Alpha"');
      await applySuggestionAndParse(crossQuoteSyntax, 2, errCrossQ.diagnostic!.suggestion!);

      // Cross-line `[` swallow hiding `set B` and triggering `unknown set identifier: B`
      const crossBracketSwallow = [
        'venn-beta',
        '  set A[Frontend',
        '  set B[Backend]',
        '  union A, B',
      ].join('\n');
      const errCrossB = await captureParseError(crossBracketSwallow);
      expect(errCrossB.message).toBe('unknown set identifier: B');
      expect(errCrossB.diagnostic?.code).toBe('VENN_UNCLOSED_DELIMITER');
      expect(errCrossB.diagnostic?.line).toBe(2);
      expect(errCrossB.diagnostic?.column).toBe(8);
      expect(errCrossB.diagnostic?.hint).toContain('swallowed text across lines');
      expect(errCrossB.diagnostic?.suggestion).toBe('  set A[Frontend]');
      await applySuggestionAndParse(crossBracketSwallow, 2, errCrossB.diagnostic!.suggestion!);
    });
  });

  describe('6. Render-Time Venn Diagnostics (via buildErrorDiagnostic)', () => {
    it('diagnoses VENN_EMPTY_DIAGRAM when 0 sets are declared (bare and past YAML frontmatter)', () => {
      const bare = ['venn-beta', '  title Empty Diagram'].join('\n');
      const diagBare = buildErrorDiagnostic(
        new TypeError("Cannot read properties of undefined (reading 'set')"),
        bare,
        { diagramType: 'venn' }
      );
      expect(diagBare.code).toBe('VENN_EMPTY_DIAGRAM');
      expect(diagBare.line).toBe(1);
      expect(diagBare.column).toBe(1);
      expect(diagBare.hint).toContain("'set'");

      const withFm = ['---', 'title: Empty', '---', '%% nothing here yet', '  venn-beta'].join(
        '\n'
      );
      const diagFm = buildErrorDiagnostic(
        new TypeError("Cannot read properties of undefined (reading 'set')"),
        withFm,
        { diagramType: 'venn' }
      );
      expect(diagFm.code).toBe('VENN_EMPTY_DIAGRAM');
      expect(diagFm.line).toBe(5);
      expect(diagFm.column).toBe(3);
    });

    it('diagnoses VENN_INVALID_SIZE for negative union/set sizes with verified positive Try: and handles impossible positive geometry', async () => {
      const negUnion = [
        '---',
        'title: Overlap',
        '---',
        '%% comment',
        'venn-beta',
        '  set A:20',
        '  set B:15',
        '  union A,B:-5',
      ].join('\n');
      const diagUnion = buildErrorDiagnostic(
        new Error('Initial bisect points must have opposite signs'),
        negUnion,
        { diagramType: 'venn' }
      );
      expect(diagUnion.code).toBe('VENN_INVALID_SIZE');
      expect(diagUnion.line).toBe(8);
      expect(diagUnion.column).toBe(13);
      expect(diagUnion.hint).toContain("'-5'");
      expect(diagUnion.suggestion).toBe('  union A,B:5');
      await applySuggestionAndParse(negUnion, 8, diagUnion.suggestion!);

      const negSet = ['venn-beta', '  set A:-10', '  set B:15', '  union A, B:3'].join('\n');
      const diagSet = buildErrorDiagnostic(
        new Error('Initial bisect points must have opposite signs'),
        negSet,
        { diagramType: 'venn' }
      );
      expect(diagSet.code).toBe('VENN_INVALID_SIZE');
      expect(diagSet.line).toBe(2);
      expect(diagSet.column).toBe(9);
      expect(diagSet.suggestion).toBe('  set A:10');
      await applySuggestionAndParse(negSet, 2, diagSet.suggestion!);

      // Positive but geometrically impossible union (> constituent sets) -> hint without bogus Try:
      const impossiblePos = ['venn-beta', '  set A:5', '  set B:5', '  union A, B:50'].join('\n');
      const diagImpossible = buildErrorDiagnostic(
        new Error('Initial bisect points must have opposite signs'),
        impossiblePos,
        { diagramType: 'venn' }
      );
      expect(diagImpossible.code).toBe('VENN_INVALID_SIZE');
      expect(diagImpossible.suggestion).toBeUndefined();
    });

    it('diagnoses VENN_STYLE_SYNTAX for unsupported color format (named bogus color vs bare hex with verified #hex Try:)', async () => {
      const invalidColor = ['venn-beta', '  set A', '  style A fill:notacolor'].join('\n');
      const diagInvalid = buildErrorDiagnostic(
        new Error('Unsupported color format: "notacolor"'),
        invalidColor,
        { diagramType: 'venn' }
      );
      expect(diagInvalid.code).toBe('VENN_STYLE_SYNTAX');
      expect(diagInvalid.line).toBe(3);
      expect(diagInvalid.column).toBe(16);
      expect(diagInvalid.hint).toContain('notacolor');
      expect(diagInvalid.suggestion).toBeUndefined();

      const bareHex = [
        '---',
        'title: Styling',
        '---',
        'venn-beta',
        '  set A',
        '  style A fill:ff6b6b',
      ].join('\n');
      const diagHex = buildErrorDiagnostic(
        new Error('Unsupported color format: "ff6b6b"'),
        bareHex,
        { diagramType: 'venn' }
      );
      expect(diagHex.code).toBe('VENN_STYLE_SYNTAX');
      expect(diagHex.line).toBe(6);
      expect(diagHex.column).toBe(16);
      expect(diagHex.suggestion).toBe('  style A fill:#ff6b6b');
      await applySuggestionAndParse(bareHex, 6, diagHex.suggestion!);

      const quotedBareHex = ['venn-beta', '  set A', '  style A fill:"ff6b6b"'].join('\n');
      const diagQuotedHex = buildErrorDiagnostic(
        new Error('Unsupported color format: "ff6b6b"'),
        quotedBareHex,
        { diagramType: 'venn' }
      );
      expect(diagQuotedHex.code).toBe('VENN_STYLE_SYNTAX');
      expect(diagQuotedHex.line).toBe(3);
      expect(diagQuotedHex.column).toBe(16);
      expect(diagQuotedHex.suggestion).toBe('  style A fill:"#ff6b6b"');
      await applySuggestionAndParse(quotedBareHex, 3, diagQuotedHex.suggestion!);
    });
  });

  describe('7. 0% TRY_FAIL Guarantee & Zero-FP CJK Check', () => {
    it('parses rich valid CJK Venn diagrams cleanly with zero false positives', async () => {
      const cjkCode = [
        '---',
        'title: 架构总览',
        '---',
        '%% 中文注释：集合与交集（2026）',
        'venn-beta',
        '  title 集合：前后端（2026）',
        '  set A["前端：UI（核心）"]:20',
        '    text A1["组件库：React（v19）"]',
        '  set B[后端：API]:15',
        '    text B1[网关：认证]',
        '  union A, B["共享协议，契约（核心）"]:5',
        '    text AB1["OpenAPI：规范"]',
        '  style A fill:#ff6b6b, color:#222;',
        '  style B fill:rgba(30, 144, 255, 0.5)',
      ].join('\n');

      await expect(mermaidAPI.parse(cjkCode)).resolves.toBeTruthy();
      const scanned = scanVennStructure(cjkCode.split('\n'), 4);
      expect(scanned.valid).toBe(true);
      expect(scanned.setCount).toBe(2);
      expect(scanned.firstError).toBeUndefined();
    });

    it('never emits a broken Try: on live-invalid bodies after <bol> title reset (0% TRY_FAIL)', async () => {
      // Header error + invalid indented text after title reset must NOT emit Try: venn-beta
      const titleResetBodyErr = [
        'venn-beta:',
        '  set Alpha',
        '  title My Overview',
        '    text item1',
      ].join('\n');
      const errTitleReset = await captureParseError(titleResetBodyErr);
      expect(errTitleReset.diagnostic?.code).toBe('VENN_HEADER_SYNTAX');
      expect(errTitleReset.diagnostic?.suggestion).toBeUndefined();
    });

    it('never emits a broken Try: on keyword-hyphenated set IDs (0% TRY_FAIL)', async () => {
      // Header error + invalid keyword-hyphenated set ID must NOT emit Try: venn-beta
      const hyphenBodyErr = 'venn-beta:\n  set set-1';
      const errHyphenBody = await captureParseError(hyphenBodyErr);
      expect(errHyphenBody.diagnostic?.code).toBe('VENN_HEADER_SYNTAX');
      expect(errHyphenBody.diagnostic?.suggestion).toBeUndefined();
    });

    it('quotes keyword-hyphenated canonical IDs ("set-1") in fuzzy VENN_UNKNOWN_SET Try: (0% TRY_FAIL)', async () => {
      // Fuzzy replacement toward quoted keyword-hyphenated ID `"set-1"` MUST keep quotes so Try: parses!
      const quotedHyphenTypo = [
        'venn-beta',
        '  set "set-1"',
        '  set Beta',
        '  union set1, Beta',
      ].join('\n');
      const errQuotedHyphen = await captureParseError(quotedHyphenTypo);
      expect(errQuotedHyphen.diagnostic?.code).toBe('VENN_UNKNOWN_SET');
      expect(errQuotedHyphen.diagnostic?.line).toBe(4);
      expect(errQuotedHyphen.diagnostic?.column).toBe(9);
      expect(errQuotedHyphen.diagnostic?.suggestion).toBe('  union "set-1", Beta');
      await applySuggestionAndParse(quotedHyphenTypo, 4, errQuotedHyphen.diagnostic!.suggestion!);
    });
  });

  describe('8. 40KB+ O(N) ReDoS / DoS Stress Probes (< 150ms)', () => {
    it('completes 40KB+ unclosed delimiters, 2000-line valid scan, and 2000-line style/#hex; flood well under 150ms', () => {
      const unclosedQuote40k = `venn-beta\n  set "${'a'.repeat(45_000)}`;
      const unclosedBracket40k = `venn-beta\n  set A[${'x'.repeat(45_000)}`;
      const unclosedQuotedBracket40k = `venn-beta\n  set A["${'x'.repeat(45_000)}`;

      const validLines2k = ['venn-beta'];
      for (let i = 0; i < 2_000; i++) {
        validLines2k.push(`  set S${i}["Set ${i}"]:10`);
      }

      const styleFloodLines = ['venn-beta', '  set Alpha', '  set Beta'];
      for (let i = 0; i < 2_000; i++) {
        styleFloodLines.push(`  style Alpha fill:#ff6b6b, stroke:#333;`);
      }
      styleFloodLines.push('  union Alpha, Bet');
      const styleFloodCode = styleFloodLines.join('\n');

      const diagProbes: {
        name: string;
        input: string;
        errMsg: string;
        expectedCode: string;
        expectedLine: number;
      }[] = [
        {
          name: '45KB unclosed double quote',
          input: unclosedQuote40k,
          errMsg: 'Lexical error on line 2.',
          expectedCode: 'VENN_UNCLOSED_DELIMITER',
          expectedLine: 2,
        },
        {
          name: '45KB unclosed [ bracket label',
          input: unclosedBracket40k,
          errMsg: 'Lexical error on line 2.',
          expectedCode: 'VENN_UNCLOSED_DELIMITER',
          expectedLine: 2,
        },
        {
          name: '45KB unclosed [" quoted bracket label',
          input: unclosedQuotedBracket40k,
          errMsg: 'Lexical error on line 2.',
          expectedCode: 'VENN_UNCLOSED_DELIMITER',
          expectedLine: 2,
        },
        {
          name: '2000-line style #hex; flood + union unknown set',
          input: styleFloodCode,
          errMsg: 'unknown set identifier: Bet',
          expectedCode: 'VENN_UNKNOWN_SET',
          expectedLine: 2_004,
        },
      ];

      for (const probe of diagProbes) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error(probe.errMsg), probe.input, {
          diagramType: 'venn',
        });
        const elapsed = performance.now() - t0;
        expect(diag.code, probe.name).toBe(probe.expectedCode);
        expect(diag.line, probe.name).toBe(probe.expectedLine);
        expect(elapsed, `${probe.name} took ${elapsed.toFixed(1)}ms`).toBeLessThan(150);
      }

      const tScan0 = performance.now();
      const scanned2k = scanVennStructure(validLines2k, 0);
      const scanElapsed = performance.now() - tScan0;
      expect(scanned2k.valid).toBe(true);
      expect(scanned2k.setCount).toBe(2_000);
      expect(
        scanElapsed,
        `2000-line valid scanVennStructure took ${scanElapsed.toFixed(1)}ms`
      ).toBeLessThan(150);
    });
  });

  describe('9. PR #2Z-1 Audit Regressions (O(N²) DoS Guards, Multi-Line IDs, Embedded-Quote Brackets, Self-Union & Directive Column)', () => {
    it('1. O(N²) DoS regression stress probes complete well under 150ms each', () => {
      const bracketLines20k = `venn-beta\n${'[\n'.repeat(20_000)}`;
      const quotedBracketLines20k = `venn-beta\n${'["\n'.repeat(20_000)}`;
      const bracketRun40k = `venn-beta\n  set A${'['.repeat(40_000)}`;
      const headerRest400k = `venn-beta : set ${'a'.repeat(400_000)}`;

      // Probe 1a: scanVennStructure on 20k `[\n` (~40KB)
      const tScanBrackets0 = performance.now();
      const scannedBrackets = scanVennStructure(bracketLines20k.split('\n'), 0);
      const scanBracketsMs = performance.now() - tScanBrackets0;
      expect(scannedBrackets.valid).toBe(false);
      expect(
        scanBracketsMs,
        `scanVennStructure 20k [\\n took ${scanBracketsMs.toFixed(1)}ms`
      ).toBeLessThan(150);

      // Probe 1b: buildErrorDiagnostic on 20k `[\n` (~40KB)
      const tDiagBrackets0 = performance.now();
      const diagBrackets = buildErrorDiagnostic(
        new Error('Lexical error on line 2.'),
        bracketLines20k,
        { diagramType: 'venn' }
      );
      const diagBracketsMs = performance.now() - tDiagBrackets0;
      expect(diagBrackets.line).toBe(2);
      expect(
        diagBracketsMs,
        `buildErrorDiagnostic 20k [\\n took ${diagBracketsMs.toFixed(1)}ms`
      ).toBeLessThan(150);

      // Probe 2: 20k `["\n` (~60KB)
      const tQuotedBrackets0 = performance.now();
      const diagQuotedBrackets = buildErrorDiagnostic(
        new Error('Lexical error on line 2.'),
        quotedBracketLines20k,
        { diagramType: 'venn' }
      );
      const quotedBracketsMs = performance.now() - tQuotedBrackets0;
      expect(diagQuotedBrackets.line).toBe(2);
      expect(
        quotedBracketsMs,
        `buildErrorDiagnostic 20k ["\\n took ${quotedBracketsMs.toFixed(1)}ms`
      ).toBeLessThan(150);

      // Probe 3: 40k `[` run on single line
      const tBracketRun0 = performance.now();
      const diagBracketRun = buildErrorDiagnostic(
        new Error('Lexical error on line 2.'),
        bracketRun40k,
        { diagramType: 'venn' }
      );
      const bracketRunMs = performance.now() - tBracketRun0;
      expect(diagBracketRun.line).toBe(2);
      expect(
        bracketRunMs,
        `buildErrorDiagnostic 40k [ run took ${bracketRunMs.toFixed(1)}ms`
      ).toBeLessThan(150);

      // Probe 4: 400KB trailing header statement bounded by MAX_SUGGESTION_LENGTH
      const tHeader400k0 = performance.now();
      const diagHeader400k = buildErrorDiagnostic(
        new Error("Parse error on line 1:\nvenn-beta : set ...\nExpecting 'EOF', got 'COLON'"),
        headerRest400k,
        { diagramType: 'venn' }
      );
      const header400kMs = performance.now() - tHeader400k0;
      expect(diagHeader400k.code).toBe('VENN_HEADER_SYNTAX');
      expect(diagHeader400k.line).toBe(1);
      expect(diagHeader400k.column).toBe(11);
      expect(diagHeader400k.suggestion).toBeUndefined();
      expect(
        header400kMs,
        `buildErrorDiagnostic 400KB headerTrailingError took ${header400kMs.toFixed(1)}ms`
      ).toBeLessThan(150);
    });

    it('2. never emits multi-line Try: when fuzzy VENN_UNKNOWN_SET matches a multi-line quoted set ID', async () => {
      const code = 'venn-beta\n  set "Alpha\nB"\n  set C\n  union AlphaB, C';
      const err = await captureParseError(code);
      expect(err.message).toBe('unknown set identifier: AlphaB');
      expect(err.diagnostic?.code).toBe('VENN_UNKNOWN_SET');
      expect(err.diagnostic?.line).toBe(5);
      expect(err.diagnostic?.column).toBe(9);
      expect(err.diagnostic?.suggestion).toBeUndefined();
    });

    it('3. does not misclassify same-line closed brackets containing embedded double quotes as VENN_UNCLOSED_DELIMITER or poison inBracket', async () => {
      const plainWithQuote = 'venn-beta\n  set A[foo"bar]\n  set B';
      const errPlain = await captureParseError(plainWithQuote);
      expect(errPlain.diagnostic?.code).not.toBe('VENN_UNCLOSED_DELIMITER');
      const scannedPlain = scanVennStructure(plainWithQuote.split('\n'), 0);
      expect(scannedPlain.valid).toBe(false);
      expect(scannedPlain.firstUnclosedDelimiter).toBeUndefined();
      expect(scannedPlain.lineContexts[2]?.inBracket).toBe(false);

      const quotedWithInnerQuote = 'venn-beta\n  set A["foo"bar"]\n  set B';
      const errQuoted = await captureParseError(quotedWithInnerQuote);
      expect(errQuoted.diagnostic?.code).not.toBe('VENN_UNCLOSED_DELIMITER');
      const scannedQuoted = scanVennStructure(quotedWithInnerQuote.split('\n'), 0);
      expect(scannedQuoted.valid).toBe(false);
      expect(scannedQuoted.firstUnclosedDelimiter).toBeUndefined();
      expect(scannedQuoted.lineContexts[2]?.inBracket).toBe(false);
    });

    it('4. prevents self-union suggestions on label/case matches and points directive-prefixed VENN_EMPTY_DIAGRAM to venn-beta column', async () => {
      const selfLabelUnion = ['venn-beta', '  set A["Frontend"]', '  union A, Frontend'].join('\n');
      const errSelfLabel = await captureParseError(selfLabelUnion);
      expect(errSelfLabel.diagnostic?.code).toBe('VENN_UNKNOWN_SET');
      expect(errSelfLabel.diagnostic?.line).toBe(3);
      expect(errSelfLabel.diagnostic?.column).toBe(12);
      expect(errSelfLabel.diagnostic?.suggestion).toBeUndefined();

      const selfCaseUnion = ['venn-beta', '  set Alpha', '  union Alpha, alpha'].join('\n');
      const errSelfCase = await captureParseError(selfCaseUnion);
      expect(errSelfCase.diagnostic?.code).toBe('VENN_UNKNOWN_SET');
      expect(errSelfCase.diagnostic?.line).toBe(3);
      expect(errSelfCase.diagnostic?.column).toBe(16);
      expect(errSelfCase.diagnostic?.suggestion).toBeUndefined();

      const dirEmpty = '%%{init:{}}%% venn-beta';
      const diagEmpty = buildErrorDiagnostic(
        new TypeError("Cannot read properties of undefined (reading 'set')"),
        dirEmpty,
        { diagramType: 'venn' }
      );
      expect(diagEmpty.code).toBe('VENN_EMPTY_DIAGRAM');
      expect(diagEmpty.line).toBe(1);
      expect(diagEmpty.column).toBe(15);
    });
  });

  describe('PR #2Z-2 Step 2: Top-6+ Venn Body Syntax, CJK Full-Width & Adversarial Stress Suite', () => {
    describe('10. VENN_UNION_SYNTAX (Math Synonyms, Wrong Separators & Missing Commas)', () => {
      it('diagnoses math synonyms (intersection, overlap, intersect) with exact keyword col and verified Try:', async () => {
        const cases: {
          name: string;
          code: string;
          line: number;
          col: number;
          expectedSug: string;
        }[] = [
          {
            name: 'intersection with bracket label',
            code: [
              'venn-beta',
              '  set Desirable',
              '  set Feasible',
              '  intersection Desirable, Feasible["Buildable"]',
            ].join('\n'),
            line: 4,
            col: 3,
            expectedSug: '  union Desirable, Feasible["Buildable"]',
          },
          {
            name: 'overlap synonym',
            code: ['venn-beta', '  set A', '  set B', '  overlap A, B'].join('\n'),
            line: 4,
            col: 3,
            expectedSug: '  union A, B',
          },
          {
            name: 'intersect synonym with size',
            code: ['venn-beta', '  set A:20', '  set B:15', '  intersect A, B:5'].join('\n'),
            line: 4,
            col: 3,
            expectedSug: '  union A, B:5',
          },
        ];

        for (const tc of cases) {
          const err = await captureParseError(tc.code);
          expect(err.diagnostic?.code, tc.name).toBe('VENN_UNION_SYNTAX');
          expect(err.diagnostic?.line, tc.name).toBe(tc.line);
          expect(err.diagnostic?.column, tc.name).toBe(tc.col);
          expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
          await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
        }
      });

      it('diagnoses wrong union separators (&, &&, +, and, |) with exact separator col and verified Try:', async () => {
        const cases: {
          name: string;
          code: string;
          line: number;
          col: number;
          expectedSug: string;
        }[] = [
          {
            name: 'ampersand &',
            code: ['venn-beta', '  set A', '  set B', '  union A & B'].join('\n'),
            line: 4,
            col: 11,
            expectedSug: '  union A, B',
          },
          {
            name: 'double ampersand &&',
            code: ['venn-beta', '  set A', '  set B', '  union A && B'].join('\n'),
            line: 4,
            col: 11,
            expectedSug: '  union A, B',
          },
          {
            name: 'plus +',
            code: ['venn-beta', '  set A', '  set B', '  union A + B'].join('\n'),
            line: 4,
            col: 11,
            expectedSug: '  union A, B',
          },
          {
            name: 'english word and with bracket label',
            code: ['venn-beta', '  set A', '  set B', '  union A and B["Both"]'].join('\n'),
            line: 4,
            col: 11,
            expectedSug: '  union A, B["Both"]',
          },
          {
            name: 'pipe |',
            code: ['venn-beta', '  set A', '  set B', '  union A | B'].join('\n'),
            line: 4,
            col: 11,
            expectedSug: '  union A, B',
          },
        ];

        for (const tc of cases) {
          const err = await captureParseError(tc.code);
          expect(err.diagnostic?.code, tc.name).toBe('VENN_UNION_SYNTAX');
          expect(err.diagnostic?.line, tc.name).toBe(tc.line);
          expect(err.diagnostic?.column, tc.name).toBe(tc.col);
          expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
          await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
        }

        // Declared set literally named `and` is NOT falsely stripped as a separator
        const declaredAndCode = [
          'venn-beta',
          '  set A',
          '  set and',
          '  set B',
          '  union A and B',
        ].join('\n');
        const errDeclaredAnd = await captureParseError(declaredAndCode);
        expect(errDeclaredAnd.diagnostic?.code).toBe('VENN_UNION_SYNTAX');
        expect(errDeclaredAnd.diagnostic?.suggestion).toBe('  union A, and, B');
        await applySuggestionAndParse(declaredAndCode, 5, errDeclaredAnd.diagnostic!.suggestion!);
      });

      it('diagnoses missing commas between union IDs with exact 2nd-ID col and verified Try:', async () => {
        const cases: {
          name: string;
          code: string;
          line: number;
          col: number;
          expectedSug: string;
        }[] = [
          {
            name: 'two bare IDs without comma',
            code: ['venn-beta', '  set A', '  set B', '  union A B'].join('\n'),
            line: 4,
            col: 11,
            expectedSug: '  union A, B',
          },
          {
            name: 'two bare IDs with bracket label',
            code: ['venn-beta', '  set A', '  set B', '  union A B["Shared"]'].join('\n'),
            line: 4,
            col: 11,
            expectedSug: '  union A, B["Shared"]',
          },
          {
            name: 'two quoted IDs without comma',
            code: ['venn-beta', '  set "Front"', '  set "Back"', '  union "Front" "Back"'].join(
              '\n'
            ),
            line: 4,
            col: 17,
            expectedSug: '  union "Front", "Back"',
          },
        ];

        for (const tc of cases) {
          const err = await captureParseError(tc.code);
          expect(err.diagnostic?.code, tc.name).toBe('VENN_UNION_SYNTAX');
          expect(err.diagnostic?.line, tc.name).toBe(tc.line);
          expect(err.diagnostic?.column, tc.name).toBe(tc.col);
          expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
          await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
        }

        // `union A, B "Shared"` -> unbracketed label on valid comma-separated union IDs
        const unbracketedUnionLbl = [
          'venn-beta',
          '  set A',
          '  set B',
          '  union A, B "Shared"',
        ].join('\n');
        const errUnbracketed = await captureParseError(unbracketedUnionLbl);
        expect(errUnbracketed.diagnostic?.code).toBe('VENN_SET_SYNTAX');
        expect(errUnbracketed.diagnostic?.suggestion).toBe('  union A, B["Shared"]');
        await applySuggestionAndParse(
          unbracketedUnionLbl,
          4,
          errUnbracketed.diagnostic!.suggestion!
        );
      });
    });

    describe('11. VENN_SET_SYNTAX (Multi-Set, Labels, Inverted Order, Unquoted IDs, Sizes & Brackets)', () => {
      it('diagnoses multi-set declarations (set A, B and set A, B, C) at comma col with zero TRY_FAIL', async () => {
        for (const code of ['venn-beta\n  set A, B', 'venn-beta\n  set A, B, C']) {
          const err = await captureParseError(code);
          expect(err.diagnostic?.code, code).toBe('VENN_SET_SYNTAX');
          expect(err.diagnostic?.line, code).toBe(2);
          expect(err.diagnostic?.column, code).toBe(8);
          expect(err.diagnostic?.hint, code).toContain('one set per line');
          expect(err.diagnostic?.suggestion, code).toBeUndefined();
        }
      });

      it('diagnoses missing brackets around set labels with verified Try:', async () => {
        const cases: { name: string; code: string; expectedSug: string }[] = [
          {
            name: 'set A "Alpha"',
            code: 'venn-beta\n  set A "Alpha"',
            expectedSug: '  set A["Alpha"]',
          },
          {
            name: 'set A: "Alpha"',
            code: 'venn-beta\n  set A: "Alpha"',
            expectedSug: '  set A["Alpha"]',
          },
          {
            name: 'set A = "Alpha"',
            code: 'venn-beta\n  set A = "Alpha"',
            expectedSug: '  set A["Alpha"]',
          },
          {
            name: 'set A "Alpha": 20',
            code: 'venn-beta\n  set A "Alpha": 20',
            expectedSug: '  set A["Alpha"]: 20',
          },
        ];

        for (const tc of cases) {
          const err = await captureParseError(tc.code);
          expect(err.diagnostic?.code, tc.name).toBe('VENN_SET_SYNTAX');
          expect(err.diagnostic?.line, tc.name).toBe(2);
          expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
          await applySuggestionAndParse(tc.code, 2, err.diagnostic!.suggestion!);
        }
      });

      it('diagnoses inverted label & size order at opening [ col with verified Try:', async () => {
        const cases: {
          name: string;
          code: string;
          line: number;
          col: number;
          expectedSug: string;
        }[] = [
          {
            name: 'set A:20["Alpha"]',
            code: 'venn-beta\n  set A:20["Alpha"]',
            line: 2,
            col: 11,
            expectedSug: '  set A["Alpha"]:20',
          },
          {
            name: 'set A: 20 ["Alpha"]',
            code: 'venn-beta\n  set A: 20 ["Alpha"]',
            line: 2,
            col: 13,
            expectedSug: '  set A["Alpha"]: 20',
          },
          {
            name: 'union A, B: 5["Both"]',
            code: ['venn-beta', '  set A', '  set B', '  union A, B: 5["Both"]'].join('\n'),
            line: 4,
            col: 16,
            expectedSug: '  union A, B["Both"]: 5',
          },
        ];

        for (const tc of cases) {
          const err = await captureParseError(tc.code);
          expect(err.diagnostic?.code, tc.name).toBe('VENN_SET_SYNTAX');
          expect(err.diagnostic?.line, tc.name).toBe(tc.line);
          expect(err.diagnostic?.column, tc.name).toBe(tc.col);
          expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
          await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
        }
      });

      it('diagnoses unquoted CJK, numeric, reserved-keyword, and keyword-hyphenated set IDs with verified Try:', async () => {
        const cases: { name: string; code: string; expectedSug: string }[] = [
          { name: 'unquoted CJK ID', code: 'venn-beta\n  set 前端', expectedSug: '  set "前端"' },
          {
            name: 'unquoted CJK ID with size',
            code: 'venn-beta\n  set 前端:20',
            expectedSug: '  set "前端":20',
          },
          {
            name: 'unquoted numeric ID',
            code: 'venn-beta\n  set 2024',
            expectedSug: '  set "2024"',
          },
          {
            name: 'reserved keyword Text',
            code: 'venn-beta\n  set Text',
            expectedSug: '  set "Text"',
          },
          {
            name: 'reserved keyword Set',
            code: 'venn-beta\n  set Set',
            expectedSug: '  set "Set"',
          },
          {
            name: 'keyword-hyphenated set-1',
            code: 'venn-beta\n  set set-1',
            expectedSug: '  set "set-1"',
          },
        ];

        for (const tc of cases) {
          const err = await captureParseError(tc.code);
          expect(err.diagnostic?.code, tc.name).toBe('VENN_SET_SYNTAX');
          expect(err.diagnostic?.line, tc.name).toBe(2);
          expect(err.diagnostic?.column, tc.name).toBe(7);
          expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
          await applySuggestionAndParse(tc.code, 2, err.diagnostic!.suggestion!);
        }
      });

      it('diagnoses bad size syntax (%, quoted number, =, units, currency) on set & union with verified Try:', async () => {
        const cases: { name: string; code: string; line: number; expectedSug: string }[] = [
          {
            name: 'set percent',
            code: 'venn-beta\n  set A: 20%',
            line: 2,
            expectedSug: '  set A: 20',
          },
          {
            name: 'set quoted number',
            code: 'venn-beta\n  set A: "20"',
            line: 2,
            expectedSug: '  set A: 20',
          },
          {
            name: 'set equals size',
            code: 'venn-beta\n  set A = 20',
            line: 2,
            expectedSug: '  set A: 20',
          },
          {
            name: 'set px unit',
            code: 'venn-beta\n  set A: 20px',
            line: 2,
            expectedSug: '  set A: 20',
          },
          {
            name: 'set currency prefix',
            code: 'venn-beta\n  set A: $20',
            line: 2,
            expectedSug: '  set A: 20',
          },
          {
            name: 'union percent',
            code: ['venn-beta', '  set A', '  set B', '  union A, B: 10%'].join('\n'),
            line: 4,
            expectedSug: '  union A, B: 10',
          },
          {
            name: 'union equals size',
            code: ['venn-beta', '  set A', '  set B', '  union A, B = 5'].join('\n'),
            line: 4,
            expectedSug: '  union A, B: 5',
          },
        ];

        for (const tc of cases) {
          const err = await captureParseError(tc.code);
          expect(err.diagnostic?.code, tc.name).toBe('VENN_SET_SYNTAX');
          expect(err.diagnostic?.line, tc.name).toBe(tc.line);
          expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
          await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
        }
      });

      it('diagnoses empty bracket labels ([]) and embedded " inside closed same-line brackets with verified Try:', async () => {
        const emptySet = 'venn-beta\n  set A[]';
        const errEmptySet = await captureParseError(emptySet);
        expect(errEmptySet.diagnostic?.code).toBe('VENN_SET_SYNTAX');
        expect(errEmptySet.diagnostic?.line).toBe(2);
        expect(errEmptySet.diagnostic?.column).toBe(8);
        expect(errEmptySet.diagnostic?.suggestion).toBe('  set A');
        await applySuggestionAndParse(emptySet, 2, errEmptySet.diagnostic!.suggestion!);

        const emptyUnion = ['venn-beta', '  set A', '  set B', '  union A, B[]'].join('\n');
        const errEmptyUnion = await captureParseError(emptyUnion);
        expect(errEmptyUnion.diagnostic?.code).toBe('VENN_SET_SYNTAX');
        expect(errEmptyUnion.diagnostic?.line).toBe(4);
        expect(errEmptyUnion.diagnostic?.column).toBe(13);
        expect(errEmptyUnion.diagnostic?.suggestion).toBe('  union A, B');
        await applySuggestionAndParse(emptyUnion, 4, errEmptyUnion.diagnostic!.suggestion!);

        const plainEmbeddedQuote = 'venn-beta\n  set A[foo"bar]\n  set B';
        const errPlainEmb = await captureParseError(plainEmbeddedQuote);
        expect(errPlainEmb.diagnostic?.code).toBe('VENN_SET_SYNTAX');
        expect(errPlainEmb.diagnostic?.line).toBe(2);
        expect(errPlainEmb.diagnostic?.column).toBe(12);
        expect(errPlainEmb.diagnostic?.suggestion).toBe("  set A[foo'bar]");
        await applySuggestionAndParse(plainEmbeddedQuote, 2, errPlainEmb.diagnostic!.suggestion!);

        const quotedEmbeddedQuote = 'venn-beta\n  set A["foo"bar"]\n  set B';
        const errQuotedEmb = await captureParseError(quotedEmbeddedQuote);
        expect(errQuotedEmb.diagnostic?.code).toBe('VENN_SET_SYNTAX');
        expect(errQuotedEmb.diagnostic?.line).toBe(2);
        expect(errQuotedEmb.diagnostic?.column).toBe(13);
        expect(errQuotedEmb.diagnostic?.suggestion).toBe('  set A["foo\'bar"]');
        await applySuggestionAndParse(quotedEmbeddedQuote, 2, errQuotedEmb.diagnostic!.suggestion!);
      });
    });

    describe('12. VENN_TEXT_SYNTAX (Unindented, <bol> Reset, Before Set, Numeric ID & Separators)', () => {
      it('diagnoses unindented col-1 text after set with indent-adding verified Try:', async () => {
        const code = ['venn-beta', '  set A', 'text A1["React"]'].join('\n');
        const err = await captureParseError(code);
        expect(err.diagnostic?.code).toBe('VENN_TEXT_SYNTAX');
        expect(err.diagnostic?.line).toBe(3);
        expect(err.diagnostic?.column).toBe(1);
        expect(err.diagnostic?.suggestion).toBe('  text A1["React"]');
        await applySuggestionAndParse(code, 3, err.diagnostic!.suggestion!);
      });

      it('diagnoses indented text after style or title <bol> Rule 5 reset with explicit-set verified Try:', async () => {
        const afterStyle = [
          'venn-beta',
          '  set A',
          '  style A fill:red',
          '  text A1["React"]',
        ].join('\n');
        const errStyle = await captureParseError(afterStyle);
        expect(errStyle.diagnostic?.code).toBe('VENN_TEXT_SYNTAX');
        expect(errStyle.diagnostic?.line).toBe(4);
        expect(errStyle.diagnostic?.column).toBe(3);
        expect(errStyle.diagnostic?.hint).toContain("'style'");
        expect(errStyle.diagnostic?.suggestion).toBe('  text A A1["React"]');
        await applySuggestionAndParse(afterStyle, 4, errStyle.diagnostic!.suggestion!);

        const afterTitle = ['venn-beta', '  set A', '  title My Chart', '  text A1["React"]'].join(
          '\n'
        );
        const errTitle = await captureParseError(afterTitle);
        expect(errTitle.diagnostic?.code).toBe('VENN_TEXT_SYNTAX');
        expect(errTitle.diagnostic?.line).toBe(4);
        expect(errTitle.diagnostic?.column).toBe(3);
        expect(errTitle.diagnostic?.hint).toContain("'title'");
        expect(errTitle.diagnostic?.suggestion).toBe('  text A A1["React"]');
        await applySuggestionAndParse(afterTitle, 4, errTitle.diagnostic!.suggestion!);
      });

      it('diagnoses indented and bare text declared before any set', async () => {
        for (const [code, col] of [
          ['venn-beta\n  text A1["React"]', 3],
          ['venn-beta\ntext A1["React"]', 1],
        ] as const) {
          const err = await captureParseError(code);
          expect(err.diagnostic?.code, code).toBe('VENN_TEXT_SYNTAX');
          expect(err.diagnostic?.line, code).toBe(2);
          expect(err.diagnostic?.column, code).toBe(col);
          expect(err.diagnostic?.hint, code).toContain("declare a 'set'");
          expect(err.diagnostic?.suggestion, code).toBeUndefined();
        }
      });

      it('diagnoses numeric text IDs with bracket labels and wrong text label separators (: / =) with verified Try:', async () => {
        const cases: { name: string; code: string; line: number; expectedSug: string }[] = [
          {
            name: 'indented numeric text ID with bracket label',
            code: ['venn-beta', '  set A', '  text 1["One"]'].join('\n'),
            line: 3,
            expectedSug: '  text "1"["One"]',
          },
          {
            name: 'explicit numeric text ID with bracket label',
            code: ['venn-beta', '  set A', 'text A 1["One"]'].join('\n'),
            line: 3,
            expectedSug: 'text A "1"["One"]',
          },
          {
            name: 'indented text colon separator',
            code: ['venn-beta', '  set A', '  text A1: "React"'].join('\n'),
            line: 3,
            expectedSug: '  text A1["React"]',
          },
          {
            name: 'indented text equals separator',
            code: ['venn-beta', '  set A', '  text A1 = "React"'].join('\n'),
            line: 3,
            expectedSug: '  text A1["React"]',
          },
          {
            name: 'explicit text colon separator',
            code: ['venn-beta', '  set A', 'text A A1: "React"'].join('\n'),
            line: 3,
            expectedSug: 'text A A1["React"]',
          },
        ];

        for (const tc of cases) {
          const err = await captureParseError(tc.code);
          expect(err.diagnostic?.code, tc.name).toBe('VENN_TEXT_SYNTAX');
          expect(err.diagnostic?.line, tc.name).toBe(tc.line);
          expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
          await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
        }
      });
    });

    describe('13. VENN_STYLE_SYNTAX (Semicolons/#hex;, =, Opacity %, hsl(), classDef/class & Missing Property)', () => {
      it('diagnoses semicolon property separator with #hex; entity mangling at exact raw col 23 and verified Try:', async () => {
        const code = ['venn-beta', '  set A', '  style A fill:#ff6b6b; color:#333;'].join('\n');
        const err = await captureParseError(code);
        expect(err.diagnostic?.code).toBe('VENN_STYLE_SYNTAX');
        expect(err.diagnostic?.line).toBe(3);
        expect(err.diagnostic?.column).toBe(23);
        expect(err.diagnostic?.suggestion).toBe('  style A fill:#ff6b6b, color:#333');
        await applySuggestionAndParse(code, 3, err.diagnostic!.suggestion!);

        // Valid single-trailing-semicolon hex style (stripped by encodeEntities) still parses cleanly (zero FP)
        const validHexSemi = ['venn-beta', '  set A', '  style A fill:#ff6b6b;'].join('\n');
        await expect(mermaidAPI.parse(validHexSemi)).resolves.toBeTruthy();
        expect(scanVennStructure(validHexSemi.split('\n'), 0).valid).toBe(true);
      });

      it('diagnoses trailing ; on non-hex, space-before-hex, and rgb() style lines at exact ; col with verified Try:', async () => {
        const cases: { name: string; code: string; col: number; expectedSug: string }[] = [
          {
            name: 'named color trailing ;',
            code: ['venn-beta', '  set A', '  style A color:red;'].join('\n'),
            col: 20,
            expectedSug: '  style A color:red',
          },
          {
            name: 'space-before-hex trailing ;',
            code: ['venn-beta', '  set A', '  style A fill: #ff6b6b;'].join('\n'),
            col: 24,
            expectedSug: '  style A fill: #ff6b6b',
          },
          {
            name: 'rgb() trailing ;',
            code: ['venn-beta', '  set A', '  style A fill:rgb(255,0,0);'].join('\n'),
            col: 28,
            expectedSug: '  style A fill:rgb(255,0,0)',
          },
          {
            name: 'double trailing ;; after hex color',
            code: ['venn-beta', '  set A', '  style A fill:#ff6b6b;;'].join('\n'),
            col: 23,
            expectedSug: '  style A fill:#ff6b6b',
          },
        ];

        for (const tc of cases) {
          const err = await captureParseError(tc.code);
          expect(err.diagnostic?.code, tc.name).toBe('VENN_STYLE_SYNTAX');
          expect(err.diagnostic?.line, tc.name).toBe(3);
          expect(err.diagnostic?.column, tc.name).toBe(tc.col);
          expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
          await applySuggestionAndParse(tc.code, 3, err.diagnostic!.suggestion!);
        }
      });

      it('diagnoses =, opacity %, unquoted hsl(), missing property name, missing colon, and unsupported classDef/class', async () => {
        const fixableCases: { name: string; code: string; expectedSug: string }[] = [
          {
            name: 'equals instead of colon',
            code: ['venn-beta', '  set A', '  style A fill=#ff6b6b'].join('\n'),
            expectedSug: '  style A fill:#ff6b6b',
          },
          {
            name: 'percentage fill-opacity converted to decimal',
            code: ['venn-beta', '  set A', '  style A fill-opacity:50%'].join('\n'),
            expectedSug: '  style A fill-opacity:0.5',
          },
          {
            name: 'non-opacity percentage wrapped in double quotes',
            code: ['venn-beta', '  set A', '  style A font-size:120%'].join('\n'),
            expectedSug: '  style A font-size:"120%"',
          },
          {
            name: 'unquoted hsl() wrapped in double quotes',
            code: ['venn-beta', '  set A', '  style A fill:hsl(200, 70%, 50%)'].join('\n'),
            expectedSug: '  style A fill:"hsl(200, 70%, 50%)"',
          },
          {
            name: 'missing property name before #hex',
            code: ['venn-beta', '  set A', '  style A #ff6b6b'].join('\n'),
            expectedSug: '  style A fill:#ff6b6b',
          },
          {
            name: 'missing colon between property name and value',
            code: ['venn-beta', '  set A', '  style A fill #ff6b6b'].join('\n'),
            expectedSug: '  style A fill:#ff6b6b',
          },
        ];

        for (const tc of fixableCases) {
          const err = await captureParseError(tc.code);
          expect(err.diagnostic?.code, tc.name).toBe('VENN_STYLE_SYNTAX');
          expect(err.diagnostic?.line, tc.name).toBe(3);
          expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
          await applySuggestionAndParse(tc.code, 3, err.diagnostic!.suggestion!);
        }

        // Unsupported classDef / class
        for (const code of [
          'venn-beta\n  set A\n  classDef highlight fill:#ff6b6b',
          'venn-beta\n  set A\n  class A highlight',
        ]) {
          const err = await captureParseError(code);
          expect(err.diagnostic?.code, code).toBe('VENN_STYLE_SYNTAX');
          expect(err.diagnostic?.line, code).toBe(3);
          expect(err.diagnostic?.column, code).toBe(3);
          expect(err.diagnostic?.hint, code).toContain('not supported');
          expect(err.diagnostic?.suggestion, code).toBeUndefined();
        }
      });
    });

    describe('14. VENN_TITLE_SYNTAX, VENN_TRAILING_SEMICOLON, VENN_COMMENT_SPACING & Single Quotes', () => {
      it('diagnoses title:, #/;, bare title, and unsupported accTitle/accDescr (while preserving valid #35; entity)', async () => {
        const titleColon = 'venn-beta\n  title: My Chart\n  set A';
        const errColon = await captureParseError(titleColon);
        expect(errColon.diagnostic?.code).toBe('VENN_TITLE_SYNTAX');
        expect(errColon.diagnostic?.line).toBe(2);
        expect(errColon.diagnostic?.column).toBe(8);
        expect(errColon.diagnostic?.suggestion).toBe('  title My Chart');
        await applySuggestionAndParse(titleColon, 2, errColon.diagnostic!.suggestion!);

        // `title:` with CJK prose preserves inner Chinese full-width punctuation verbatim
        const titleColonCjk = 'venn-beta\n  title: 团队协作：前后端（2026）\n  set A';
        const errColonCjk = await captureParseError(titleColonCjk);
        expect(errColonCjk.diagnostic?.code).toBe('VENN_TITLE_SYNTAX');
        expect(errColonCjk.diagnostic?.line).toBe(2);
        expect(errColonCjk.diagnostic?.column).toBe(8);
        expect(errColonCjk.diagnostic?.suggestion).toBe('  title 团队协作：前后端（2026）');
        await applySuggestionAndParse(titleColonCjk, 2, errColonCjk.diagnostic!.suggestion!);

        const titleHash = 'venn-beta\n  title Top #1\n  set A';
        const errHash = await captureParseError(titleHash);
        expect(errHash.diagnostic?.code).toBe('VENN_TITLE_SYNTAX');
        expect(errHash.diagnostic?.line).toBe(2);
        expect(errHash.diagnostic?.column).toBe(13);
        expect(errHash.diagnostic?.suggestion).toBe('  title Top No.1');
        await applySuggestionAndParse(titleHash, 2, errHash.diagnostic!.suggestion!);

        const titleSemi = 'venn-beta\n  title A; B\n  set A';
        const errSemi = await captureParseError(titleSemi);
        expect(errSemi.diagnostic?.code).toBe('VENN_TITLE_SYNTAX');
        expect(errSemi.diagnostic?.line).toBe(2);
        expect(errSemi.diagnostic?.column).toBe(10);
        expect(errSemi.diagnostic?.suggestion).toBe('  title A - B');
        await applySuggestionAndParse(titleSemi, 2, errSemi.diagnostic!.suggestion!);

        // Valid encoded numeric entity `#35;` in title parses cleanly with zero FP
        const validEntityTitle = 'venn-beta\n  title Cost #35;1\n  set A';
        await expect(mermaidAPI.parse(validEntityTitle)).resolves.toBeTruthy();
        expect(scanVennStructure(validEntityTitle.split('\n'), 0).valid).toBe(true);

        // Bare `title` at EOF (syntax error) and bare `title` swallowing `set A` before indented `text`
        const bareTitleEof = 'venn-beta\n  title';
        const errBareEof = await captureParseError(bareTitleEof);
        expect(errBareEof.diagnostic?.code).toBe('VENN_TITLE_SYNTAX');
        expect(errBareEof.diagnostic?.line).toBe(2);
        expect(errBareEof.diagnostic?.column).toBe(3);

        const bareTitleSwallow = ['venn-beta', '  title', '  set A', '    text A1'].join('\n');
        const errBareSwallow = await captureParseError(bareTitleSwallow);
        expect(errBareSwallow.diagnostic?.code).toBe('VENN_TITLE_SYNTAX');
        expect(errBareSwallow.diagnostic?.line).toBe(2);
        expect(errBareSwallow.diagnostic?.column).toBe(3);
        expect(errBareSwallow.diagnostic?.hint).toContain('swallowed line 3');

        // Unsupported `accTitle:` / `accDescr:`
        for (const code of [
          'venn-beta\n  accTitle: Venn accessibility\n  set A',
          'venn-beta\n  accDescr: Accessible description\n  set A',
        ]) {
          const err = await captureParseError(code);
          expect(err.diagnostic?.code, code).toBe('VENN_TITLE_SYNTAX');
          expect(err.diagnostic?.line, code).toBe(2);
          expect(err.diagnostic?.column, code).toBe(3);
          expect(err.diagnostic?.hint, code).toContain('not currently supported');
        }
      });

      it('diagnoses trailing semicolons on set, union, and text statements with verified Try:', async () => {
        const cases: {
          name: string;
          code: string;
          line: number;
          col: number;
          expectedSug: string;
        }[] = [
          {
            name: 'set A;',
            code: 'venn-beta\n  set A;',
            line: 2,
            col: 8,
            expectedSug: '  set A',
          },
          {
            name: 'union A, B;',
            code: ['venn-beta', '  set A', '  set B', '  union A, B;'].join('\n'),
            line: 4,
            col: 13,
            expectedSug: '  union A, B',
          },
          {
            name: 'indented text A1;',
            code: ['venn-beta', '  set A', '  text A1;'].join('\n'),
            line: 3,
            col: 10,
            expectedSug: '  text A1',
          },
        ];

        for (const tc of cases) {
          const err = await captureParseError(tc.code);
          expect(err.diagnostic?.code, tc.name).toBe('VENN_TRAILING_SEMICOLON');
          expect(err.diagnostic?.line, tc.name).toBe(tc.line);
          expect(err.diagnostic?.column, tc.name).toBe(tc.col);
          expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
          await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
        }
      });

      it('diagnoses glued inline %% comments (VENN_COMMENT_SPACING) at exact %% col with verified Try:', async () => {
        const cases: {
          name: string;
          code: string;
          line: number;
          col: number;
          expectedSug: string;
        }[] = [
          {
            name: 'set A%%note',
            code: 'venn-beta\n  set A%%note',
            line: 2,
            col: 8,
            expectedSug: '  set A %%note',
          },
          {
            name: 'set A:1%%note',
            code: 'venn-beta\n  set A:1%%note',
            line: 2,
            col: 10,
            expectedSug: '  set A:1 %%note',
          },
          {
            name: 'union A,B%%note',
            code: ['venn-beta', '  set A', '  set B', '  union A,B%%note'].join('\n'),
            line: 4,
            col: 12,
            expectedSug: '  union A,B %%note',
          },
        ];

        for (const tc of cases) {
          const err = await captureParseError(tc.code);
          expect(err.diagnostic?.code, tc.name).toBe('VENN_COMMENT_SPACING');
          expect(err.diagnostic?.line, tc.name).toBe(tc.line);
          expect(err.diagnostic?.column, tc.name).toBe(tc.col);
          expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
          await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
        }

        // Multi-char ID glued to `%%note` parses cleanly in live Mermaid (zero FP)
        const multiCharGlued = 'venn-beta\n  set Alpha%%note';
        await expect(mermaidAPI.parse(multiCharGlued)).resolves.toBeTruthy();
        expect(scanVennStructure(multiCharGlued.split('\n'), 0).valid).toBe(true);
      });

      it('diagnoses single-quoted strings across set, union, text, and style with 0% TRY_FAIL on inner "', async () => {
        const fixableCases: {
          name: string;
          code: string;
          line: number;
          expectedCode: string;
          expectedSug: string;
        }[] = [
          {
            name: "set 'Alpha'",
            code: "venn-beta\n  set 'Alpha'",
            line: 2,
            expectedCode: 'VENN_SET_SYNTAX',
            expectedSug: '  set "Alpha"',
          },
          {
            name: "union 'A', B",
            code: ['venn-beta', '  set A', '  set B', "  union 'A', B"].join('\n'),
            line: 4,
            expectedCode: 'VENN_UNION_SYNTAX',
            expectedSug: '  union "A", B',
          },
          {
            name: "indented text 'A1'",
            code: ['venn-beta', '  set A', "  text 'A1'"].join('\n'),
            line: 3,
            expectedCode: 'VENN_TEXT_SYNTAX',
            expectedSug: '  text "A1"',
          },
          {
            name: "style A fill:'red'",
            code: ['venn-beta', '  set A', "  style A fill:'red'"].join('\n'),
            line: 3,
            expectedCode: 'VENN_STYLE_SYNTAX',
            expectedSug: '  style A fill:"red"',
          },
        ];

        for (const tc of fixableCases) {
          const err = await captureParseError(tc.code);
          expect(err.diagnostic?.code, tc.name).toBe(tc.expectedCode);
          expect(err.diagnostic?.line, tc.name).toBe(tc.line);
          expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
          await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
        }

        // Single quotes inside `[...]` (`set A['Frontend']`) are valid per `venn.jison` Rule 34 (`\[[^\]"]+\]`)
        const bracketSingleQuote = "venn-beta\n  set A['Frontend']";
        await expect(mermaidAPI.parse(bracketSingleQuote)).resolves.toBeTruthy();
        expect(scanVennStructure(bracketSingleQuote.split('\n'), 0).valid).toBe(true);

        // Single-quoted string containing inner `"` emits NO broken Try: (0% TRY_FAIL)
        const innerDouble = "venn-beta\n  set 'a\"b'";
        const errInnerDouble = await captureParseError(innerDouble);
        expect(errInnerDouble.diagnostic?.code).toBe('VENN_SET_SYNTAX');
        expect(errInnerDouble.diagnostic?.line).toBe(2);
        expect(errInnerDouble.diagnostic?.column).toBe(7);
        expect(errInnerDouble.diagnostic?.suggestion).toBeUndefined();
      });
    });

    describe('15. Zero-FP CJK Valid Venn Corpus & Full-Width True Positives (scanVennLineForFullwidth)', () => {
      it('parses 10+ rich valid CJK Venn diagrams cleanly with zero false positives', async () => {
        const validCjkCorpus: { name: string; code: string; headerIdx?: number }[] = [
          {
            name: 'CJK title with full-width colon & parens',
            code: ['venn-beta', '  title 团队协作：前后端交集（2026）', '  set A', '  set B'].join(
              '\n'
            ),
          },
          {
            name: 'quoted CJK bracket labels with full-width colon, parens, comma',
            code: [
              'venn-beta',
              '  set A["前端：UI（React），核心"]:20',
              '  set B["后端：API（Go），服务"]:15',
              '  union A,B["接口：联调（v2）"]:5',
            ].join('\n'),
          },
          {
            name: 'unquoted CJK bracket labels with full-width punctuation',
            code: [
              'venn-beta',
              '  set A[前端：UI（核心）]:20',
              '  set B[后端：API（Go），服务]:15',
              '  union A,B[共享：契约（v2）]:5',
            ].join('\n'),
          },
          {
            name: 'CJK indented text nodes with full-width punctuation inside labels',
            code: [
              'venn-beta',
              '  set A["前端"]:20',
              '    text A1["组件（核心）：按钮，表单"]',
              '    text A2[状态管理：Redux（工具）]',
            ].join('\n'),
          },
          {
            name: 'CJK explicit-set text nodes and quoted CJK set IDs',
            code: [
              'venn-beta',
              '  set "前端团队"["前端：UI（2026）"]:20',
              '  set "后端团队"["后端：API（2026）"]:15',
              '  union "前端团队", "后端团队"["全栈，联调"]:5',
              'text "前端团队" "节点1"["页面：入口"]',
            ].join('\n'),
          },
          {
            name: 'CJK full-line and inline comments containing full-width punctuation and semicolons',
            code: [
              '%% 中文注释：全角（测试），分号；',
              'venn-beta %% 头部注释：版本（beta）；',
              '  %% 缩进注释：集合定义，说明；',
              '  set A["前端"] %% 集合注释：核心；',
              '  set B["后端"]',
            ].join('\n'),
            headerIdx: 1,
          },
          {
            name: 'CJK labels with inline and multiline %%{init:{}}%% directives',
            code: [
              '%%{init: {"theme": "neutral"}}%% venn-beta',
              '  title 研发架构：平台能力（2026）',
              '  set A["数据：湖仓一体（核心）"]:25',
              '  set B["算法：模型推理（GPU）"]:20',
              '  union A,B["特征工程：实时，离线"]:8',
            ].join('\n'),
          },
          {
            name: 'YAML frontmatter with Chinese title + CJK body + styles',
            code: [
              '---',
              'title: 架构交集（2026）',
              '---',
              '%% 注释：样式配置；',
              'venn-beta',
              '  title 团队协作：前后端交集（2026）',
              '  set A["前端：UI（React），核心"]:20',
              '  set B[后端：API（Go），服务]:15',
              '  union A,B["接口：联调（v2）"]:5',
              '  style A fill:#ff6b6b, color:#222;',
            ].join('\n'),
            headerIdx: 4,
          },
          {
            name: 'CJK labels containing paired curly quotes inside double-quoted labels',
            code: [
              'venn-beta',
              '  set A["模块\u201c核心\u201d：前端"]:20',
              '  set B["模块\u201c基础\u201d：后端"]:15',
              '  union A,B["接口\u201c契约\u201d"]:5',
            ].join('\n'),
          },
          {
            name: '3-set CJK Venn with text nodes and rgba styles',
            code: [
              'venn-beta',
              '  title 产品三角：需求、设计、研发（Q4）',
              '  set P["产品：需求（核心）"]:30',
              '    text P1["PRD：评审"]',
              '  set D[设计：交互（体验）]:25',
              '  set E["研发：交付，质量"]:35',
              '  union P,D,E["发布：上线（里程碑）"]:6',
              '  style P fill:rgba(255, 99, 71, 0.4)',
            ].join('\n'),
          },
        ];

        for (const tc of validCjkCorpus) {
          await expect(
            mermaidAPI.parse(tc.code),
            `live valid CJK: ${tc.name}`
          ).resolves.toBeTruthy();
          const scanned = scanVennStructure(tc.code.split('\n'), tc.headerIdx ?? 0);
          expect(scanned.valid, `scanVennStructure valid CJK: ${tc.name}`).toBe(true);
        }
      });

      it('catches the flagship CJK full-width colon at exact line 3, col 14 without touching valid CJK title on line 2', async () => {
        const flagship = [
          'venn-beta',
          '  title 团队协作：前后端交集（2026）',
          '  set A["前端"]：20',
          '  set B["后端"]:15',
          '  union A,B["接口"]:5',
        ].join('\n');
        const err = await captureParseError(flagship);
        expect(err.diagnostic?.code).toBe('FULLWIDTH_PUNCTUATION');
        expect(err.diagnostic?.line).toBe(3);
        expect(err.diagnostic?.column).toBe(14);
        expect(err.diagnostic?.suggestion).toBe('  set A["前端"]:20');
        await applySuggestionAndParse(flagship, 3, err.diagnostic!.suggestion!);
      });

      it('diagnoses all full-width body variants with 100% live-verified Try: and zero TRY_FAIL', async () => {
        const fixableCases: {
          name: string;
          code: string;
          line: number;
          col: number;
          expectedSug: string;
        }[] = [
          {
            name: 'title：项目总览 -> space (NEVER ASCII colon)',
            code: 'venn-beta\n  title：项目总览\n  set A',
            line: 2,
            col: 8,
            expectedSug: '  title 项目总览',
          },
          {
            name: 'title：团队协作：前后端（2026） preserves inner Chinese prose punctuation',
            code: 'venn-beta\n  title：团队协作：前后端（2026）\n  set A',
            line: 2,
            col: 8,
            expectedSug: '  title 团队协作：前后端（2026）',
          },
          {
            name: 'union A，B',
            code: ['venn-beta', '  set A', '  set B', '  union A，B'].join('\n'),
            line: 4,
            col: 10,
            expectedSug: '  union A,B',
          },
          {
            name: 'set A【"前端"】',
            code: 'venn-beta\n  set A【"前端"】',
            line: 2,
            col: 8,
            expectedSug: '  set A["前端"]',
          },
          {
            name: 'set A【前端：核心】 preserving inner Chinese colon',
            code: 'venn-beta\n  set A【前端：核心】',
            line: 2,
            col: 8,
            expectedSug: '  set A[前端：核心]',
          },
          {
            name: 'set “前端” curly double quotes',
            code: 'venn-beta\n  set \u201c前端\u201d',
            line: 2,
            col: 7,
            expectedSug: '  set "前端"',
          },
          {
            name: 'set A； trailing full-width semicolon stripped (NEVER ASCII ;)',
            code: 'venn-beta\n  set A；',
            line: 2,
            col: 8,
            expectedSug: '  set A',
          },
          {
            name: 'style A fill:#ff6b6b；color:#333 -> comma (NOT ;)',
            code: ['venn-beta', '  set A', '  style A fill:#ff6b6b；color:#333'].join('\n'),
            line: 3,
            col: 23,
            expectedSug: '  style A fill:#ff6b6b,color:#333',
          },
          {
            name: 'style A fill:#ff6b6b；color:#333； -> mid comma + strip trailing ；',
            code: ['venn-beta', '  set A', '  style A fill:#ff6b6b；color:#333；'].join('\n'),
            line: 3,
            col: 23,
            expectedSug: '  style A fill:#ff6b6b,color:#333',
          },
          {
            name: 'style A fill:rgb（255，0，0）',
            code: ['venn-beta', '  set A', '  style A fill:rgb（255，0，0）'].join('\n'),
            line: 3,
            col: 19,
            expectedSug: '  style A fill:rgb(255,0,0)',
          },
        ];

        for (const tc of fixableCases) {
          const err = await captureParseError(tc.code);
          expect(err.diagnostic?.code, tc.name).toBe('FULLWIDTH_PUNCTUATION');
          expect(err.diagnostic?.line, tc.name).toBe(tc.line);
          expect(err.diagnostic?.column, tc.name).toBe(tc.col);
          expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
          await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
        }

        // Paired curly quotes inside an unclosed `["...` route to VENN_UNCLOSED_DELIMITER (not FULLWIDTH_PUNCTUATION)
        const pairedCurlyUnclosed = 'venn-beta\n  set A["前端\u201c核心\u201d';
        const errPairedUnclosed = await captureParseError(pairedCurlyUnclosed);
        expect(errPairedUnclosed.diagnostic?.code).toBe('VENN_UNCLOSED_DELIMITER');
        expect(errPairedUnclosed.diagnostic?.line).toBe(2);
        expect(errPairedUnclosed.diagnostic?.column).toBe(8);
        expect(errPairedUnclosed.diagnostic?.suggestion).toBe('  set A["前端\u201c核心\u201d"]');
        await applySuggestionAndParse(
          pairedCurlyUnclosed,
          2,
          errPairedUnclosed.diagnostic!.suggestion!
        );

        // `set 前端：20` (unquoted CJK ID + full-width colon): MUST NEVER emit a broken Try:
        const unquotedCjkFwColon = 'venn-beta\n  set 前端：20';
        const errUnquotedCjkFw = await captureParseError(unquotedCjkFwColon);
        expect(errUnquotedCjkFw.diagnostic?.code).toBe('FULLWIDTH_PUNCTUATION');
        expect(errUnquotedCjkFw.diagnostic?.line).toBe(2);
        expect(errUnquotedCjkFw.diagnostic?.column).toBe(9);
        if (errUnquotedCjkFw.diagnostic?.suggestion !== undefined) {
          await applySuggestionAndParse(
            unquotedCjkFwColon,
            2,
            errUnquotedCjkFw.diagnostic.suggestion
          );
        }

        // YAML frontmatter + comments + full-width offset alignment
        const fmFullwidth = [
          '---',
          'title: 架构总览',
          '---',
          '%% 注释1',
          '%% 注释2',
          'venn-beta',
          '  title 团队协作：前后端交集（2026）',
          '  set A["前端"]：20',
          '  set B["后端"]:15',
          '  union A,B["接口"]:5',
        ].join('\n');
        const errFmFw = await captureParseError(fmFullwidth);
        expect(errFmFw.diagnostic?.code).toBe('FULLWIDTH_PUNCTUATION');
        expect(errFmFw.diagnostic?.line).toBe(8);
        expect(errFmFw.diagnostic?.column).toBe(14);
        expect(errFmFw.diagnostic?.suggestion).toBe('  set A["前端"]:20');
        await applySuggestionAndParse(fmFullwidth, 8, errFmFw.diagnostic!.suggestion!);
      });
    });

    describe('16. PR #2Z-2 40KB+ Adversarial ReDoS / O(N²) / P0-1 DoS Stress Probes (< 150ms)', () => {
      it('completes 6,000-line fullwidth floods and 45KB+ body/style/union/title/fullwidth adversarial probes well under 150ms each', () => {
        const probes: {
          name: string;
          input: string;
          errMsg: string;
          expectedLine: number;
          expectedCode?: string;
        }[] = [
          {
            name: '6000-line fullwidth flood (line-2 fullwidth hit, P0-1 gate)',
            input: `venn-beta\n  set A：10\n${'  set B["测试"]：20\n'.repeat(6_000)}`,
            errMsg: 'Lexical error on line 2.',
            expectedLine: 2,
            expectedCode: 'FULLWIDTH_PUNCTUATION',
          },
          {
            name: '6000-line fullwidth flood after non-fullwidth line-2 error (Step 8 P0-1 gate)',
            input: `venn-beta\n  bad_stmt\n${'  set B["测试"]：20\n'.repeat(6_000)}`,
            errMsg: 'Parse error on line 2:',
            expectedLine: 2,
          },
          {
            name: '45KB unclosed style hsl(',
            input: `venn-beta\n  set A\n  style A fill:hsl(${'1,'.repeat(22_500)}`,
            errMsg: 'Parse error on line 3:',
            expectedLine: 3,
          },
          {
            name: '45KB style semicolon flood (a:b; x 11,000)',
            input: `venn-beta\n  set A\n  style A ${'a:b;'.repeat(11_000)}`,
            errMsg: 'Lexical error on line 3.',
            expectedLine: 3,
            expectedCode: 'VENN_STYLE_SYNTAX',
          },
          {
            name: '45KB union missing-comma flood (A x 22,000)',
            input: `venn-beta\n  set A\n  union ${'A '.repeat(22_000)}`,
            errMsg: 'Parse error on line 3:',
            expectedLine: 3,
            expectedCode: 'VENN_UNION_SYNTAX',
          },
          {
            name: '40KB fullwidth colon flood on set line',
            input: `venn-beta\n  set A${'：'.repeat(20_000)}`,
            errMsg: 'Lexical error on line 2.',
            expectedLine: 2,
            expectedCode: 'FULLWIDTH_PUNCTUATION',
          },
          {
            name: '45KB title with trailing #',
            input: `venn-beta\n  title ${'a'.repeat(45_000)}#`,
            errMsg: 'Lexical error on line 2.',
            expectedLine: 2,
            expectedCode: 'VENN_TITLE_SYNTAX',
          },
        ];

        for (const probe of probes) {
          const t0 = performance.now();
          const diag = buildErrorDiagnostic(new Error(probe.errMsg), probe.input, {
            diagramType: 'venn',
          });
          const elapsed = performance.now() - t0;
          expect(diag.line, probe.name).toBe(probe.expectedLine);
          if (probe.expectedCode !== undefined) {
            expect(diag.code, probe.name).toBe(probe.expectedCode);
          }
          expect(elapsed, `${probe.name} took ${elapsed.toFixed(1)}ms`).toBeLessThan(150);
        }
      });
    });

    describe('17. PR #2Z-2 Round-1 Audit Regressions (CWE-1333 \\u3000 ReDoS, 400KB Bounded Hints, P2 Swallowed-Title Non-Hijack & Title #/; After %%)', () => {
      it('1. CWE-1333 \\u3000 ReDoS probe completes well under 150ms without backtracking hang', () => {
        const fwSpaceFlood = `venn-beta\n${'\u3000'.repeat(45_000)}x`;
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error('Lexical error on line 2.'), fwSpaceFlood, {
          diagramType: 'venn',
        });
        const elapsed = performance.now() - t0;
        expect(diag.code).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line).toBe(2);
        expect(diag.column).toBe(1);
        expect(elapsed, `45K \\u3000 ReDoS probe took ${elapsed.toFixed(1)}ms`).toBeLessThan(150);
      });

      it('2. bounds hint length (< 500) and allocations (< 150ms) on 400KB style %, text numeric ID, and title # floods', () => {
        const boundedProbes: {
          name: string;
          input: string;
          errMsg: string;
          expectedCode: string;
          expectedLine: number;
        }[] = [
          {
            name: '400KB style font-size %',
            input: `venn-beta\n  set A\n  style A font-size:${'1'.repeat(400_000)}%`,
            errMsg: 'Lexical error on line 3.',
            expectedCode: 'VENN_STYLE_SYNTAX',
            expectedLine: 3,
          },
          {
            name: '400KB text numeric ID with bracket label',
            input: `venn-beta\n  set A\n  text A ${'1'.repeat(400_000)}["One"]`,
            errMsg: 'Parse error on line 3:',
            expectedCode: 'VENN_TEXT_SYNTAX',
            expectedLine: 3,
          },
          {
            name: '400KB title # flood',
            input: `venn-beta\n  title ${'#'.repeat(400_000)}\n  set A`,
            errMsg: 'Lexical error on line 2.',
            expectedCode: 'VENN_TITLE_SYNTAX',
            expectedLine: 2,
          },
        ];

        for (const probe of boundedProbes) {
          const t0 = performance.now();
          const diag = buildErrorDiagnostic(new Error(probe.errMsg), probe.input, {
            diagramType: 'venn',
          });
          const elapsed = performance.now() - t0;
          expect(diag.code, probe.name).toBe(probe.expectedCode);
          expect(diag.line, probe.name).toBe(probe.expectedLine);
          expect(diag.hint, probe.name).toBeDefined();
          expect(diag.hint!.length, probe.name).toBeLessThan(500);
          expect(diag.suggestion, probe.name).toBeUndefined();
          expect(elapsed, `${probe.name} took ${elapsed.toFixed(1)}ms`).toBeLessThan(150);
        }
      });

      it('3. P2 swallowedTitleLine never hijacks unrelated downstream syntax errors while still blaming bare title when set A was swallowed', async () => {
        const unrelatedDownstream = ['venn-beta', '  title', '  set A', '  set B:abc'].join('\n');
        const errDownstream = await captureParseError(unrelatedDownstream);
        expect(errDownstream.diagnostic?.code).toBe('VENN_SET_SYNTAX');
        expect(errDownstream.diagnostic?.line).toBe(4);

        const swallowedSetBeforeText = ['venn-beta', '  title', '  set A', '    text A1'].join(
          '\n'
        );
        const errSwallowed = await captureParseError(swallowedSetBeforeText);
        expect(errSwallowed.diagnostic?.code).toBe('VENN_TITLE_SYNTAX');
        expect(errSwallowed.diagnostic?.line).toBe(2);
        expect(errSwallowed.diagnostic?.column).toBe(3);
      });

      it('4. detects disallowed # and ; appearing after %% on title lines at exact raw col with verified Try:', async () => {
        const titleHashAfterPct = ['venn-beta', '  title Overview %% item #1', '  set A'].join(
          '\n'
        );
        const errHash = await captureParseError(titleHashAfterPct);
        expect(errHash.diagnostic?.code).toBe('VENN_TITLE_SYNTAX');
        expect(errHash.diagnostic?.line).toBe(2);
        expect(errHash.diagnostic?.column).toBe(26);
        expect(errHash.diagnostic?.suggestion).toBeDefined();
        await applySuggestionAndParse(titleHashAfterPct, 2, errHash.diagnostic!.suggestion!);

        const titleSemiAfterPct = ['venn-beta', '  title Overview %% note; v2', '  set A'].join(
          '\n'
        );
        const errSemi = await captureParseError(titleSemiAfterPct);
        expect(errSemi.diagnostic?.code).toBe('VENN_TITLE_SYNTAX');
        expect(errSemi.diagnostic?.line).toBe(2);
        expect(errSemi.diagnostic?.column).toBe(25);
        expect(errSemi.diagnostic?.suggestion).toBeDefined();
        await applySuggestionAndParse(titleSemiAfterPct, 2, errSemi.diagnostic!.suggestion!);
      });
    });
  });
});
