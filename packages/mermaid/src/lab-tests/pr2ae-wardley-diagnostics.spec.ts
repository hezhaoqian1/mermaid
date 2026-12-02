// cspell:ignore fullwidth wardley wardleys wardly wardely Kettel deaccelerator deaccelerators acctitle accdescr Standardising
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import type { DiagnosticError, MermaidErrorDiagnostic } from '../errorDiagnostics.js';
import { buildErrorDiagnostic, isWardleyDiagram } from '../errorDiagnostics.js';
import { mermaidAPI } from '../mermaidAPI.js';

type WardleyDiagnosticError = DiagnosticError & {
  result?: unknown;
};

async function captureParseError(input: string): Promise<WardleyDiagnosticError> {
  try {
    await mermaidAPI.parse(input);
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(TypeError);
    return error as WardleyDiagnosticError;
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

async function applySuggestionAndVerify(
  input: string,
  lineNumber: number,
  suggestion: string | undefined
): Promise<void> {
  expect(suggestion, `Expected copy-pastable Try: suggestion for:\n${input}`).toBeDefined();
  const lines = input.replace(/\r\n?/g, '\n').split('\n');
  lines[lineNumber - 1] = suggestion!;
  const patched = lines.join('\n');
  await expect(
    mermaidAPI.parse(patched),
    `Fixed wardley diagram should parse cleanly:\n${patched}`
  ).resolves.toBeTruthy();
}

describe('PR #2AE Wardley (`wardley-beta`) Diagnostics & Adversarial Stress Suite', () => {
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

  describe('1. Valid Wardley Maps Zero-FP & isWardleyDiagram / English Exclusions', () => {
    it('parses valid wardley-beta maps covering all grammar features, percentages, forward pipelines, directives, frontmatter, and rich CJK', async () => {
      const validDiagrams: readonly { label: string; input: string }[] = [
        {
          label: 'full-feature-wardley-map',
          input: [
            'wardley-beta',
            '  title Tea Shop Value Chain',
            '  accTitle: Tea Shop Accessibility Title',
            '  accDescr: Evolution map from customer need to utility power',
            '  size [1200, 900]',
            '  evolution Genesis@0.25 -> Custom@0.50 -> Product@0.75 -> Commodity@1.0',
            '  anchor Customer [0.95, 0.63]',
            '  pipeline Kettle {',
            '    component "Campfire Kettle" [0.35] label [-60, 35]',
            '    component "Electric Kettle" [0.68]',
            '  }',
            '  component Cup [0.79, 0.61] label [10, -20] (build) inertia',
            '  component Tea [0.63, 0.81] (market)',
            '  component "Hot Water" [0.52, 0.80] (outsource)',
            '  component Kettle [0.45, 0.50] (buy) (inertia)',
            '  component Power [0.10, 0.70]',
            '  evolve Kettle 0.62',
            '  Customer -> Cup',
            '  Cup --> Tea; CJK link label：说明',
            '  Cup -.-> "Hot Water"',
            '  "Hot Water" +\'heat\'<> Kettle',
            '  Customer +> Cup',
            '  Kettle -> Power',
            '  note "Standardising power speeds evolution" [0.30, 0.49]',
            '  annotations [0.15, 0.08]',
            '  annotation 1, [0.45, 0.50] "Kettle shifts toward product"',
            '  accelerator "Grid Automation" [0.25, 0.60]',
            '  deaccelerator "Legacy Wiring" [0.20, 0.40]',
          ].join('\n'),
        },
        {
          label: 'dual-label-evolution-stages',
          input: [
            'wardley-beta',
            '  evolution Genesis / Concept -> Custom / Emerging -> Product / Converging -> Commodity / Accepted',
            '  component Platform [0.50, 0.50]',
          ].join('\n'),
        },
        {
          label: 'percentage-coordinates-up-to-100',
          input: [
            'wardley-beta',
            '  component Metric [50.0, 75.0]',
            '  component Border [1.5, 50.0]',
            '  annotations [50, 75]',
            '  annotation 1, [50, 75] "Integer coordinates valid on annotations"',
          ].join('\n'),
        },
        {
          label: 'inline-header-title',
          input: ['wardley-beta title Inline Wardley Map', '  component Cup [0.79, 0.61]'].join(
            '\n'
          ),
        },
        {
          label: 'inline-header-component',
          input: 'wardley-beta component Solo [0.50, 0.50]',
        },
        {
          label: 'frontmatter-comments-and-directives',
          input: [
            '---',
            'title: Frontmatter Tea Shop',
            '---',
            '%% Top comment before directives',
            "%%{init: {'theme': 'forest'}}%%",
            '%%{init: {',
            "  'theme': 'neutral'",
            '}}%%',
            'wardley-beta',
            '  %% Body comment',
            '  component Cup [0.79, 0.61]',
            '  component Tea [0.63, 0.81]',
            '  Cup -> Tea',
          ].join('\n'),
        },
        {
          label: 'full-cjk-valid-map',
          input: [
            'wardley-beta',
            '  title 茶馆战略演进图（2026）：核心路径',
            '  accTitle: 茶馆地图：无障碍标题',
            '  accDescr: 客户到茶杯的价值链（含电力、热水）',
            '  %% 注释：中文全角标点合法（不触发误报）',
            '  anchor "客户：核心（2026）" [0.95, 0.63]',
            '  component "茶杯" [0.79, 0.61]',
            '  component "热水" [0.52, 0.80] (outsource)',
            '  "客户：核心（2026）" -> "茶杯"; 依赖：高频（核心）',
            '  "茶杯" +\'数据：流\'> "热水"',
            '  note "电力标准化：加速演进（注意）" [0.30, 0.49]',
            '  annotations [0.15, 0.08]',
            '  annotation 1, [0.60, 0.65] "关键洞察：成本下降"',
          ].join('\n'),
        },
      ];

      for (const tc of validDiagrams) {
        await expect(mermaidAPI.parse(tc.input), tc.label).resolves.toBeTruthy();
      }
    });

    it('identifies wardley diagram types and header fallbacks while excluding other diagrams, error states, and English words', () => {
      expect(isWardleyDiagram('wardley')).toBe(true);
      expect(isWardleyDiagram('wardley-beta')).toBe(true);
      expect(isWardleyDiagram('  WARDLEY-BETA  ')).toBe(true);
      expect(isWardleyDiagram(undefined, 'wardley-beta')).toBe(true);
      expect(isWardleyDiagram('', '  wardley map')).toBe(true);
      expect(isWardleyDiagram(undefined, 'wardleyMap')).toBe(true);
      expect(isWardleyDiagram(undefined, '%%{init: {}}%% wardley-beta')).toBe(true);

      expect(isWardleyDiagram('error', 'wardley-beta')).toBe(false);
      expect(isWardleyDiagram('flowchart', 'wardley-beta')).toBe(false);
      expect(isWardleyDiagram(undefined, 'flowchart TD')).toBe(false);

      const excludedWords = [
        'ward',
        'warden',
        'wardrobe',
        'hardly',
        'warmly',
        'wildly',
        'worldly',
        'weakly',
        'widely',
        'weirdly',
      ];
      for (const word of excludedWords) {
        expect(isWardleyDiagram(undefined, word), word).toBe(false);
      }
    });

    it('never false-positives WARDLEY_HEADER_SYNTAX or suggests wardley on ordinary English words', async () => {
      const excludedWords = [
        'ward',
        'warden',
        'wardrobe',
        'hardly',
        'warmly',
        'wildly',
        'worldly',
        'weakly',
        'widely',
        'weirdly',
      ];
      for (const word of excludedWords) {
        const input = `${word}\n  component Cup [0.79, 0.61]`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `wardley-excluded-${word}`);
        expect(diag.code, word).not.toBe('WARDLEY_HEADER_SYNTAX');
        expect(diag.suggestion ?? '', word).not.toMatch(/wardley/i);
        expect(diag.hint ?? '', word).not.toMatch(/wardley/i);
      }
    });
  });

  describe('2. Header Variants, Case Mismatch, Aliases, Typos & Fullwidth Headers', () => {
    const validBody = ['  anchor Customer [0.95, 0.63]', '  component Cup [0.79, 0.61]'].join('\n');

    it('diagnoses HEADER_CASE_MISMATCH on Wardley-beta and WARDLEY-BETA (entering Langium) with live-verified Try:', async () => {
      const caseHeaders = ['Wardley-beta', 'WARDLEY-BETA'];
      for (const hdr of caseHeaders) {
        const input = `${hdr}\n${validBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `wardley-case-${hdr}`);
        expect(diag.code, hdr).toBe('HEADER_CASE_MISMATCH');
        expect(diag.line, hdr).toBe(1);
        expect(diag.column, hdr).toBe(1);
        expect(diag.suggestion, hdr).toBe('wardley-beta');
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      const shifted = [
        '---',
        'title: Case Shift',
        '---',
        '%% Comment line 4',
        'Wardley-beta',
        '  component Cup [0.79, 0.61]',
      ].join('\n');
      const eShifted = await captureParseError(shifted);
      const dShifted = assertValidDiagnostic(eShifted.diagnostic, shifted, 'wardley-case-fm');
      expect(dShifted.code).toBe('HEADER_CASE_MISMATCH');
      expect(dShifted.line).toBe(5);
      expect(dShifted.column).toBe(1);
      expect(dShifted.suggestion).toBe('wardley-beta');
      await applySuggestionAndVerify(shifted, dShifted.line, dShifted.suggestion);
    });

    it('diagnoses WARDLEY_HEADER_SYNTAX across aliases and trailing colon/semicolon with live-verified Try:', async () => {
      const cases: readonly { hdr: string; expectedCol: number }[] = [
        { hdr: 'wardley', expectedCol: 1 },
        { hdr: 'wardleyMap', expectedCol: 1 },
        { hdr: 'wardley-map', expectedCol: 1 },
        { hdr: 'wardley map', expectedCol: 1 },
        { hdr: 'wardley diagram', expectedCol: 1 },
        { hdr: 'wardley-beta:', expectedCol: 13 },
        { hdr: 'wardley-beta;', expectedCol: 13 },
      ];

      for (const tc of cases) {
        const input = `${tc.hdr}\n${validBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `wardley-alias-${tc.hdr}`);
        expect(diag.code, tc.hdr).toBe('WARDLEY_HEADER_SYNTAX');
        expect(diag.line, tc.hdr).toBe(1);
        expect(diag.column, tc.hdr).toBe(tc.expectedCol);
        expect(diag.suggestion, tc.hdr).toBe('wardley-beta');
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses UNKNOWN_DIAGRAM_TYPO on wardly-beta and wardely-beta with live-verified Try:', async () => {
      const typoHeaders = ['wardly-beta', 'wardely-beta'];
      for (const hdr of typoHeaders) {
        const input = `${hdr}\n${validBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `wardley-typo-${hdr}`);
        expect(diag.code, hdr).toBe('UNKNOWN_DIAGRAM_TYPO');
        expect(diag.line, hdr).toBe(1);
        expect(diag.column, hdr).toBe(1);
        expect(diag.suggestion, hdr).toBe('wardley-beta');
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses FULLWIDTH_PUNCTUATION on fullwidth Wardley headers at exact raw columns with live-verified Try:', async () => {
      const fwCases: readonly { label: string; hdr: string; expectedCol: number }[] = [
        { label: 'fw-hyphen', hdr: 'wardley－beta', expectedCol: 8 },
        { label: 'fw-letters', hdr: 'ｗａｒｄｌｅｙ-beta', expectedCol: 1 },
        { label: 'fw-trailing-colon', hdr: 'wardley-beta：', expectedCol: 13 },
      ];

      for (const tc of fwCases) {
        const input = `${tc.hdr}\n${validBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `wardley-fw-header-${tc.label}`);
        expect(diag.code, tc.label).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line, tc.label).toBe(1);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, tc.label).toBe('wardley-beta');
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }
    });

    it('omits header Try: when a second body defect would still prevent parsing (0% TRY_FAIL)', async () => {
      const multiDefectCases: readonly {
        label: string;
        input: string;
        expectedCode: string;
        expectedCol: number;
      }[] = [
        {
          label: 'alias-plus-int-coordinate',
          input: 'wardley\n  anchor Customer [1, 0.90]',
          expectedCode: 'WARDLEY_HEADER_SYNTAX',
          expectedCol: 1,
        },
        {
          label: 'case-plus-int-coordinate',
          input: 'Wardley-beta\n  anchor Customer [1, 0.90]',
          expectedCode: 'HEADER_CASE_MISMATCH',
          expectedCol: 1,
        },
        {
          label: 'typo-plus-int-coordinate',
          input: 'wardly-beta\n  anchor Customer [1, 0.90]',
          expectedCode: 'UNKNOWN_DIAGRAM_TYPO',
          expectedCol: 1,
        },
        {
          label: 'fw-header-plus-int-coordinate',
          input: 'wardley－beta\n  anchor Customer [1, 0.90]',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedCol: 8,
        },
      ];

      for (const tc of multiDefectCases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `wardley-omit-${tc.label}`);
        expect(diag.code, tc.label).toBe(tc.expectedCode);
        expect(diag.line, tc.label).toBe(1);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, `${tc.label} must omit unsafe Try:`).toBeUndefined();
      }
    });
  });

  describe('3. Line-Less Semantic Errors (Zero-WeakMap Recovery Past Frontmatter & Comments)', () => {
    it('recovers exact line/col and fuzzy Try: for WARDLEY_PIPELINE_UNDEFINED_PARENT past YAML frontmatter and %% comments', async () => {
      const fuzzyInput = [
        '---',
        'title: Tea Shop Pipeline',
        '---',
        '%% Comment line 4',
        '%% Comment line 5',
        'wardley-beta',
        '  component Kettle [0.45, 0.50]',
        '  pipeline Kettel {',
        '    component Campfire [0.35]',
        '  }',
      ].join('\n');

      const fuzzyErr = await captureParseError(fuzzyInput);
      const fuzzyDiag = assertValidDiagnostic(
        fuzzyErr.diagnostic,
        fuzzyInput,
        'wardley-pipe-missing-fuzzy'
      );
      expect(fuzzyDiag.code).toBe('WARDLEY_PIPELINE_UNDEFINED_PARENT');
      expect(fuzzyDiag.line).toBe(8);
      expect(fuzzyDiag.column).toBe(12);
      expect(fuzzyDiag.hint).toContain('Kettle');
      expect(fuzzyDiag.suggestion).toBe('  pipeline Kettle {');
      await applySuggestionAndVerify(fuzzyInput, fuzzyDiag.line, fuzzyDiag.suggestion);

      const noMatchInput = [
        '---',
        'title: Tea Shop Pipeline',
        '---',
        '%% Comment line 4',
        '%% Comment line 5',
        'wardley-beta',
        '  component Kettle [0.45, 0.50]',
        '  pipeline CompletelyMissing {',
        '    component Campfire [0.35]',
        '  }',
      ].join('\n');

      const noMatchErr = await captureParseError(noMatchInput);
      const noMatchDiag = assertValidDiagnostic(
        noMatchErr.diagnostic,
        noMatchInput,
        'wardley-pipe-missing-no-match'
      );
      expect(noMatchDiag.code).toBe('WARDLEY_PIPELINE_UNDEFINED_PARENT');
      expect(noMatchDiag.line).toBe(8);
      expect(noMatchDiag.column).toBe(12);
      expect(noMatchDiag.suggestion).toBeUndefined();
    });

    it('recovers exact line/col for WARDLEY_OUT_OF_RANGE_COORDINATE (> 100) past YAML frontmatter and %% comments (Try: omitted)', async () => {
      const visOutOfRange = [
        '---',
        'title: Range Check',
        '---',
        '%% Comment line 4',
        'wardley-beta',
        '  component Kettle [120.0, 0.50]',
      ].join('\n');

      const visErr = await captureParseError(visOutOfRange);
      const visDiag = assertValidDiagnostic(
        visErr.diagnostic,
        visOutOfRange,
        'wardley-range-visibility'
      );
      expect(visDiag.code).toBe('WARDLEY_OUT_OF_RANGE_COORDINATE');
      expect(visDiag.line).toBe(6);
      expect(visDiag.column).toBe(21);
      expect(visDiag.hint).toContain('120.0');
      expect(visDiag.suggestion).toBeUndefined();

      const evoOutOfRange = [
        '---',
        'title: Range Check',
        '---',
        '%% Comment line 4',
        'wardley-beta',
        '  component Kettle [0.50, 105.0]',
      ].join('\n');

      const evoErr = await captureParseError(evoOutOfRange);
      const evoDiag = assertValidDiagnostic(
        evoErr.diagnostic,
        evoOutOfRange,
        'wardley-range-evolution'
      );
      expect(evoDiag.code).toBe('WARDLEY_OUT_OF_RANGE_COORDINATE');
      expect(evoDiag.line).toBe(6);
      expect(evoDiag.column).toBe(27);
      expect(evoDiag.hint).toContain('105.0');
      expect(evoDiag.suggestion).toBeUndefined();
    });
  });

  describe('4. Top-8 Body Syntax Mistakes & Zero-FP CJK Fullwidth', () => {
    it('diagnoses WARDLEY_COORDINATE_SYNTAX for integers, leading dots, parentheses, and integer evolve targets with live-verified Try:', async () => {
      const cases: readonly {
        label: string;
        input: string;
        expectedLine: number;
        expectedCol: number;
        expectedTry: string;
      }[] = [
        {
          label: 'integer-coordinate',
          input: ['wardley-beta', '  anchor Customer [1, 0.90]'].join('\n'),
          expectedLine: 2,
          expectedCol: 20,
          expectedTry: '  anchor Customer [1.0, 0.90]',
        },
        {
          label: 'leading-dot-coordinates',
          input: ['wardley-beta', '  component Cup [.5, .7]'].join('\n'),
          expectedLine: 2,
          expectedCol: 18,
          expectedTry: '  component Cup [0.5, 0.7]',
        },
        {
          label: 'parenthesis-coordinates',
          input: ['wardley-beta', '  component Cup (0.5, 0.7)'].join('\n'),
          expectedLine: 2,
          expectedCol: 17,
          expectedTry: '  component Cup [0.5, 0.7]',
        },
        {
          label: 'evolve-integer-target',
          input: ['wardley-beta', '  component Power [0.10, 0.70]', '  evolve Power 1'].join('\n'),
          expectedLine: 3,
          expectedCol: 16,
          expectedTry: '  evolve Power 1.0',
        },
      ];

      for (const tc of cases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(
          err.diagnostic,
          tc.input,
          `wardley-coordinate-${tc.label}`
        );
        expect(diag.code, tc.label).toBe('WARDLEY_COORDINATE_SYNTAX');
        expect(diag.line, tc.label).toBe(tc.expectedLine);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, tc.label).toBe(tc.expectedTry);
        await applySuggestionAndVerify(tc.input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses WARDLEY_NOTE_UNQUOTED and WARDLEY_UNQUOTED_NAME for unquoted notes, annotations, CJK, dotted names, and reserved prefixes with live-verified Try:', async () => {
      const cases: readonly {
        label: string;
        input: string;
        expectedCode: 'WARDLEY_NOTE_UNQUOTED' | 'WARDLEY_UNQUOTED_NAME';
        expectedCol: number;
        expectedTry: string;
      }[] = [
        {
          label: 'unquoted-note',
          input: ['wardley-beta', '  note Standardising power speeds evolution [0.30, 0.49]'].join(
            '\n'
          ),
          expectedCode: 'WARDLEY_NOTE_UNQUOTED',
          expectedCol: 8,
          expectedTry: '  note "Standardising power speeds evolution" [0.30, 0.49]',
        },
        {
          label: 'unquoted-annotation',
          input: ['wardley-beta', '  annotation 1,[0.50, 0.50] Key note'].join('\n'),
          expectedCode: 'WARDLEY_UNQUOTED_NAME',
          expectedCol: 29,
          expectedTry: '  annotation 1,[0.50, 0.50] "Key note"',
        },
        {
          label: 'unquoted-cjk-component',
          input: ['wardley-beta', '  component 茶杯 [0.79, 0.61]'].join('\n'),
          expectedCode: 'WARDLEY_UNQUOTED_NAME',
          expectedCol: 13,
          expectedTry: '  component "茶杯" [0.79, 0.61]',
        },
        {
          label: 'unquoted-dotted-component',
          input: ['wardley-beta', '  component Node.js [0.50, 0.60]'].join('\n'),
          expectedCode: 'WARDLEY_UNQUOTED_NAME',
          expectedCol: 13,
          expectedTry: '  component "Node.js" [0.50, 0.60]',
        },
        {
          label: 'unquoted-reserved-prefix',
          input: ['wardley-beta', '  component market [0.50, 0.60]'].join('\n'),
          expectedCode: 'WARDLEY_UNQUOTED_NAME',
          expectedCol: 13,
          expectedTry: '  component "market" [0.50, 0.60]',
        },
      ];

      for (const tc of cases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(
          err.diagnostic,
          tc.input,
          `wardley-unquoted-${tc.label}`
        );
        expect(diag.code, tc.label).toBe(tc.expectedCode);
        expect(diag.line, tc.label).toBe(2);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, tc.label).toBe(tc.expectedTry);
        await applySuggestionAndVerify(tc.input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses WARDLEY_PIPELINE_SYNTAX across unclosed, empty, 2D child (live-verified Try:), range brackets, and one-line pipelines', async () => {
      const unclosed = [
        'wardley-beta',
        '  component Kettle [0.45, 0.50]',
        '  pipeline Kettle {',
        '    component Campfire [0.35]',
      ].join('\n');
      const eUnclosed = await captureParseError(unclosed);
      const dUnclosed = assertValidDiagnostic(eUnclosed.diagnostic, unclosed, 'wardley-pipe-open');
      expect(dUnclosed.code).toBe('WARDLEY_PIPELINE_SYNTAX');
      expect(dUnclosed.line).toBe(3);
      expect(dUnclosed.column).toBe(3);
      expect(dUnclosed.suggestion).toBeUndefined();

      const emptyPipe = [
        'wardley-beta',
        '  component Kettle [0.45, 0.50]',
        '  pipeline Kettle {',
        '  }',
      ].join('\n');
      const eEmpty = await captureParseError(emptyPipe);
      const dEmpty = assertValidDiagnostic(eEmpty.diagnostic, emptyPipe, 'wardley-pipe-empty');
      expect(dEmpty.code).toBe('WARDLEY_PIPELINE_SYNTAX');
      expect(dEmpty.line).toBe(3);
      expect(dEmpty.column).toBe(3);
      expect(dEmpty.suggestion).toBeUndefined();

      const child2d = [
        'wardley-beta',
        '  component Kettle [0.45, 0.50]',
        '  pipeline Kettle {',
        '    component Campfire [0.45, 0.35]',
        '  }',
      ].join('\n');
      const e2d = await captureParseError(child2d);
      const d2d = assertValidDiagnostic(e2d.diagnostic, child2d, 'wardley-pipe-2d-child');
      expect(d2d.code).toBe('WARDLEY_PIPELINE_SYNTAX');
      expect(d2d.line).toBe(4);
      expect(d2d.column).toBe(24);
      expect(d2d.suggestion).toBe('    component Campfire [0.35]');
      await applySuggestionAndVerify(child2d, d2d.line, d2d.suggestion);

      const rangeBrackets = [
        'wardley-beta',
        '  component Kettle [0.45, 0.50]',
        '  pipeline Kettle [0.15, 0.65]',
      ].join('\n');
      const eRange = await captureParseError(rangeBrackets);
      const dRange = assertValidDiagnostic(eRange.diagnostic, rangeBrackets, 'wardley-pipe-range');
      expect(dRange.code).toBe('WARDLEY_PIPELINE_SYNTAX');
      expect(dRange.line).toBe(3);
      expect(dRange.column).toBe(19);
      expect(dRange.suggestion).toBeUndefined();

      const oneLine = [
        'wardley-beta',
        '  component Kettle [0.45, 0.50]',
        '  pipeline Kettle { component Campfire [0.35] }',
      ].join('\n');
      const eOneLine = await captureParseError(oneLine);
      const dOneLine = assertValidDiagnostic(eOneLine.diagnostic, oneLine, 'wardley-pipe-one-line');
      expect(dOneLine.code).toBe('WARDLEY_PIPELINE_SYNTAX');
      expect(dOneLine.line).toBe(3);
      expect(dOneLine.column).toBe(21);
      expect(dOneLine.suggestion).toBeUndefined();
    });

    it('diagnoses WARDLEY_ANNOTATION_SYNTAX and WARDLEY_DECORATOR_SYNTAX with live-verified Try:', async () => {
      const missingComma = ['wardley-beta', '  annotation 1 [0.50, 0.50] "x"'].join('\n');
      const eComma = await captureParseError(missingComma);
      const dComma = assertValidDiagnostic(
        eComma.diagnostic,
        missingComma,
        'wardley-annotation-comma'
      );
      expect(dComma.code).toBe('WARDLEY_ANNOTATION_SYNTAX');
      expect(dComma.line).toBe(2);
      expect(dComma.column).toBe(16);
      expect(dComma.suggestion).toBe('  annotation 1, [0.50, 0.50] "x"');
      await applySuggestionAndVerify(missingComma, dComma.line, dComma.suggestion);

      const upperDecorator = ['wardley-beta', '  component Power [0.50, 0.50] (Build)'].join('\n');
      const eUpper = await captureParseError(upperDecorator);
      const dUpper = assertValidDiagnostic(
        eUpper.diagnostic,
        upperDecorator,
        'wardley-decorator-case'
      );
      expect(dUpper.code).toBe('WARDLEY_DECORATOR_SYNTAX');
      expect(dUpper.line).toBe(2);
      expect(dUpper.column).toBe(32);
      expect(dUpper.suggestion).toBe('  component Power [0.50, 0.50] (build)');
      await applySuggestionAndVerify(upperDecorator, dUpper.line, dUpper.suggestion);

      const wrongOrder = ['wardley-beta', '  component Power [0.50, 0.50] (inertia) (build)'].join(
        '\n'
      );
      const eOrder = await captureParseError(wrongOrder);
      const dOrder = assertValidDiagnostic(
        eOrder.diagnostic,
        wrongOrder,
        'wardley-decorator-order'
      );
      expect(dOrder.code).toBe('WARDLEY_DECORATOR_SYNTAX');
      expect(dOrder.line).toBe(2);
      expect(dOrder.column).toBe(32);
      expect(dOrder.suggestion).toBe('  component Power [0.50, 0.50] (build) (inertia)');
      await applySuggestionAndVerify(wrongOrder, dOrder.line, dOrder.suggestion);
    });

    it('diagnoses WARDLEY_LINK_SYNTAX, WARDLEY_EVOLUTION_SYNTAX, WARDLEY_TREND_SYNTAX, and unclosed strings with live-verified Try:', async () => {
      const linkPrefix = [
        'wardley-beta',
        '  component Cup [0.79, 0.61]',
        '  component Kettle [0.45, 0.50]',
      ];

      const linkCases: readonly {
        label: string;
        line: string;
        expectedCol: number;
        expectedTry: string;
      }[] = [
        {
          label: 'double-quoted-flow',
          line: '  Cup +"data"> Kettle',
          expectedCol: 7,
          expectedTry: "  Cup +'data'> Kettle",
        },
        {
          label: 'invalid-thick-arrow',
          line: '  Cup ==> Kettle',
          expectedCol: 7,
          expectedTry: '  Cup -> Kettle',
        },
        {
          label: 'invalid-bidirectional-arrow',
          line: '  Cup <-> Kettle',
          expectedCol: 7,
          expectedTry: '  Cup +<> Kettle',
        },
        {
          label: 'trailing-semicolon',
          line: '  Cup -> Kettle;',
          expectedCol: 16,
          expectedTry: '  Cup -> Kettle',
        },
      ];

      for (const tc of linkCases) {
        const input = [...linkPrefix, tc.line].join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `wardley-link-${tc.label}`);
        expect(diag.code, tc.label).toBe('WARDLEY_LINK_SYNTAX');
        expect(diag.line, tc.label).toBe(4);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, tc.label).toBe(tc.expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      const evoComma = [
        'wardley-beta',
        '  evolution Genesis, Custom, Product, Commodity',
        '  component Cup [0.79, 0.61]',
      ].join('\n');
      const eEvo = await captureParseError(evoComma);
      const dEvo = assertValidDiagnostic(eEvo.diagnostic, evoComma, 'wardley-evo-comma');
      expect(dEvo.code).toBe('WARDLEY_EVOLUTION_SYNTAX');
      expect(dEvo.line).toBe(2);
      expect(dEvo.column).toBe(20);
      expect(dEvo.suggestion).toBe('  evolution Genesis -> Custom -> Product -> Commodity');
      await applySuggestionAndVerify(evoComma, dEvo.line, dEvo.suggestion);

      const dashedTrend = [
        'wardley-beta',
        '  component Kettle [0.45, 0.35]',
        '  Kettle -.- (0.62, 0.43)',
      ].join('\n');
      const eTrend = await captureParseError(dashedTrend);
      const dTrend = assertValidDiagnostic(eTrend.diagnostic, dashedTrend, 'wardley-trend-dashed');
      expect(dTrend.code).toBe('WARDLEY_TREND_SYNTAX');
      expect(dTrend.line).toBe(3);
      expect(dTrend.column).toBe(10);
      expect(dTrend.suggestion).toBe('  evolve Kettle 0.62');
      await applySuggestionAndVerify(dashedTrend, dTrend.line, dTrend.suggestion);

      const unclosedStr = ['wardley-beta', '  component "Cup of Tea [0.50, 0.50]'].join('\n');
      const eUnclosed = await captureParseError(unclosedStr);
      const dUnclosed = assertValidDiagnostic(
        eUnclosed.diagnostic,
        unclosedStr,
        'wardley-unclosed-string'
      );
      expect(dUnclosed.code).toBe('WARDLEY_UNQUOTED_NAME');
      expect(dUnclosed.line).toBe(2);
      expect(dUnclosed.column).toBe(13);
      expect(dUnclosed.hint).toContain('Unclosed double quote');
      expect(dUnclosed.suggestion).toBeUndefined();
    });

    it('pinpoints CJK full-width comma in coordinates with exact visualColumn and zero false positives on valid Chinese punctuation', async () => {
      const input = [
        'wardley-beta',
        '  title 茶馆演进图（2026）：战略视角',
        '  anchor "客户：核心" [0.95, 0.63]',
        '  component "茶杯" [0.79，0.61]',
        '  component "热水" [0.52, 0.80]',
        '  "客户：核心" -> "茶杯"; 依赖：高频',
        '  "茶杯" +\'数据：流\'> "热水"',
      ].join('\n');

      const err = await captureParseError(input);
      const diag = assertValidDiagnostic(err.diagnostic, input, 'wardley-cjk-fw-comma');
      expect(diag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diag.line).toBe(4);
      expect(diag.column).toBe(23);
      expect(diag.visualColumn).toBe(25);
      expect(diag.pointer.indexOf('^')).toBe(24);
      expect(diag.hint).toContain('，');
      expect(diag.hint).not.toContain('：');
      expect(diag.suggestion).toBe('  component "茶杯" [0.79,0.61]');
      await applySuggestionAndVerify(input, diag.line, diag.suggestion);
    });
  });

  describe('5. D-011 Verbatim Preservation & Adversarial O(N)/O(L) DoS Probes', () => {
    it('preserves verbatim original error messages across Langium MermaidParseError, both wardleyParser.ts runtime throws, and UnknownDiagramError', async () => {
      // 1. Langium MermaidParseError (bare vs YAML frontmatter + comment)
      const bareSyntax = ['wardley-beta', '  anchor Customer [1, 0.90]'].join('\n');
      const fmSyntax = [
        '---',
        'title: D-011 Langium Lock',
        '---',
        '%% Comment line 4',
        'wardley-beta',
        '  anchor Customer [1, 0.90]',
      ].join('\n');

      const bareSyntaxErr = await captureParseError(bareSyntax);
      const fmSyntaxErr = await captureParseError(fmSyntax);

      expect(bareSyntaxErr.message).toMatch(/^Parsing failed:/);
      expect(fmSyntaxErr.message).toBe(bareSyntaxErr.message);
      expect(bareSyntaxErr.result).toBeDefined();
      expect(fmSyntaxErr.result).toBeDefined();

      const bareSyntaxDiag = assertValidDiagnostic(
        bareSyntaxErr.diagnostic,
        bareSyntax,
        'wardley-d011-langium-bare'
      );
      const fmSyntaxDiag = assertValidDiagnostic(
        fmSyntaxErr.diagnostic,
        fmSyntax,
        'wardley-d011-langium-fm'
      );
      expect(bareSyntaxDiag.code).toBe('WARDLEY_COORDINATE_SYNTAX');
      expect(bareSyntaxDiag.line).toBe(2);
      expect(fmSyntaxDiag.code).toBe('WARDLEY_COORDINATE_SYNTAX');
      expect(fmSyntaxDiag.line).toBe(6);
      expect(fmSyntaxDiag.suggestion).toBe('  anchor Customer [1.0, 0.90]');
      await applySuggestionAndVerify(fmSyntax, fmSyntaxDiag.line, fmSyntaxDiag.suggestion);

      // 2. Runtime throw #1: undefined pipeline parent
      const barePipe = [
        'wardley-beta',
        '  component Kettle [0.45, 0.50]',
        '  pipeline Kettel {',
        '    component Campfire [0.35]',
        '  }',
      ].join('\n');
      const fmPipe = ['---', 'title: Pipe Lock', '---', '%% Comment', barePipe].join('\n');

      const barePipeErr = await captureParseError(barePipe);
      const fmPipeErr = await captureParseError(fmPipe);
      expect(barePipeErr.message).toBe(
        'Pipeline "Kettel" must reference an existing component with coordinates.'
      );
      expect(fmPipeErr.message).toBe(barePipeErr.message);
      const fmPipeDiag = assertValidDiagnostic(
        fmPipeErr.diagnostic,
        fmPipe,
        'wardley-d011-pipe-fm'
      );
      expect(fmPipeDiag.code).toBe('WARDLEY_PIPELINE_UNDEFINED_PARENT');
      expect(fmPipeDiag.line).toBe(7);
      expect(fmPipeDiag.suggestion).toBe('  pipeline Kettle {');
      await applySuggestionAndVerify(fmPipe, fmPipeDiag.line, fmPipeDiag.suggestion);

      // 3. Runtime throw #2: out-of-range coordinate (> 100)
      const bareRange = ['wardley-beta', '  component Kettle [120.0, 0.50]'].join('\n');
      const fmRange = ['---', 'title: Range Lock', '---', '%% Comment', bareRange].join('\n');

      const bareRangeErr = await captureParseError(bareRange);
      const fmRangeErr = await captureParseError(fmRange);
      expect(bareRangeErr.message).toBe(
        'Component "Kettle" visibility must be between 0-1 (decimal) or 0-100 (percentage). Received: 120'
      );
      expect(fmRangeErr.message).toBe(bareRangeErr.message);
      const fmRangeDiag = assertValidDiagnostic(
        fmRangeErr.diagnostic,
        fmRange,
        'wardley-d011-range-fm'
      );
      expect(fmRangeDiag.code).toBe('WARDLEY_OUT_OF_RANGE_COORDINATE');
      expect(fmRangeDiag.line).toBe(6);
      expect(fmRangeDiag.column).toBe(21);
      expect(fmRangeDiag.suggestion).toBeUndefined();

      // 4. UnknownDiagramError verbatim preservation
      const unknownInput = ['wardley', '  component Cup [0.79, 0.61]'].join('\n');
      const unkErr = await captureParseError(unknownInput);
      expect(unkErr.name).toBe('UnknownDiagramError');
      expect(unkErr.message).toMatch(/no diagram type detected/i);
      const unkDiag = assertValidDiagnostic(
        unkErr.diagnostic,
        unknownInput,
        'wardley-d011-unknown'
      );
      expect(unkDiag.code).toBe('WARDLEY_HEADER_SYNTAX');
      expect(unkDiag.suggestion).toBe('wardley-beta');
      await applySuggestionAndVerify(unknownInput, unkDiag.line, unkDiag.suggestion);
    });

    it('processes 6,000+ line valid CJK and invalid wardley maps (incl. P0-1 fullwidth gate) in < 150ms each without stack overflow', () => {
      // Warm up JIT once
      buildErrorDiagnostic(
        new Error('Parsing failed:  Parse error on line 2, column 20: unexpected'),
        'wardley-beta\n  anchor Customer [1, 0.90]',
        { diagramType: 'wardley' }
      );

      const sixThousandCjkBody = '  component "茶杯：核心" [0.50, 0.50]\n'.repeat(6_000);
      const probes: readonly {
        name: string;
        input: string;
        rawError: string;
        expectedCode: string | undefined;
        expectedLine: number;
      }[] = [
        {
          name: '6,002-line valid CJK map fallback (O(1) fullwidth zero-FP)',
          input: `wardley-beta\n  title 茶馆演进图（2026）：压测\n${sixThousandCjkBody}`,
          rawError: 'Parsing failed:  Parse error on line 2, column 1: unexpected',
          expectedCode: undefined,
          expectedLine: 2,
        },
        {
          name: '6,002-line map with integer coordinate on line 2',
          input: `wardley-beta\n  anchor Customer [1, 0.90]\n${sixThousandCjkBody}`,
          rawError: 'Parsing failed:  Parse error on line 2, column 20: unexpected',
          expectedCode: 'WARDLEY_COORDINATE_SYNTAX',
          expectedLine: 2,
        },
        {
          name: '6,002-line map with fullwidth comma at tail (P0-1 O(1) firstError gate)',
          input: `wardley-beta\n${sixThousandCjkBody}  component "茶杯" [0.79，0.61]`,
          rawError: 'Parsing failed:  Parse error on line 6002, column 23: unexpected',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedLine: 6_002,
        },
        {
          name: '6,005-line map with line-less undefined pipeline parent at tail',
          input: `wardley-beta\n  component Kettle [0.45, 0.50]\n${sixThousandCjkBody}  pipeline Kettel {\n    component Campfire [0.35]\n  }`,
          rawError: 'Pipeline "Kettel" must reference an existing component with coordinates.',
          expectedCode: 'WARDLEY_PIPELINE_UNDEFINED_PARENT',
          expectedLine: 6_003,
        },
      ];

      for (const probe of probes) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error(probe.rawError), probe.input, {
          diagramType: 'wardley',
        });
        const elapsedMs = performance.now() - t0;

        expect(diag.code, probe.name).toBe(probe.expectedCode);
        expect(diag.line, probe.name).toBe(probe.expectedLine);
        expect((diag.hint ?? '').length, `${probe.name} bounded hint`).toBeLessThanOrEqual(400);
        expect(diag.suggestion, `${probe.name} (>2000 lines) must omit Try:`).toBeUndefined();
        expect(elapsedMs, `${probe.name} took ${elapsedMs.toFixed(1)}ms`).toBeLessThan(150);
      }
    });

    it('processes 45KB long lines, unclosed quotes, directives, fullwidth floods, and header tails in < 150ms each with bounded hints and zero ReDoS', () => {
      const probes: readonly {
        name: string;
        input: string;
        rawError: string;
        expectedCode: string;
        expectedSuggestion?: string;
      }[] = [
        {
          name: '45KB unclosed quoted component name',
          input: `wardley-beta\n  component "${'A'.repeat(45_000)}`,
          rawError: 'Parsing failed:  Lexer error on line 2, column 13: unexpected',
          expectedCode: 'WARDLEY_UNQUOTED_NAME',
        },
        {
          name: '45KB unquoted note text',
          input: `wardley-beta\n  note ${'word '.repeat(9_000)}[0.30, 0.49]`,
          rawError: 'Parsing failed:  Parse error on line 2, column 8: unexpected',
          expectedCode: 'WARDLEY_NOTE_UNQUOTED',
        },
        {
          name: '45KB inline directive followed by integer coordinate',
          input: `wardley-beta\n%%{init: {"k": "${'x'.repeat(45_000)}"}}%%\n  anchor Customer [1, 0.90]`,
          rawError: 'Parsing failed:  Parse error on line 3, column 20: unexpected',
          expectedCode: 'WARDLEY_COORDINATE_SYNTAX',
          expectedSuggestion: '  anchor Customer [1.0, 0.90]',
        },
        {
          name: '45KB CJK fullwidth comma flood outside quotes',
          input: `wardley-beta\n  component "茶杯" [0.79${'，'.repeat(45_000)}0.61]`,
          rawError: 'Parsing failed:  Lexer error on line 2, column 23: unexpected',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
        },
        {
          name: '45KB invalid header tail',
          input: `wardley-beta:${'x'.repeat(45_000)}\n  component Cup [0.50, 0.50]`,
          rawError: 'Parsing failed:  Lexer error on line 1, column 13: unexpected',
          expectedCode: 'WARDLEY_HEADER_SYNTAX',
        },
      ];

      for (const probe of probes) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error(probe.rawError), probe.input, {
          diagramType: 'wardley',
        });
        const elapsedMs = performance.now() - t0;

        expect(diag.code, probe.name).toBe(probe.expectedCode);
        expect(diag.line, probe.name).toBeGreaterThanOrEqual(1);
        expect((diag.hint ?? '').length, `${probe.name} bounded hint`).toBeLessThanOrEqual(400);
        if (probe.expectedSuggestion !== undefined) {
          expect(diag.suggestion, `${probe.name} safe short Try:`).toBe(probe.expectedSuggestion);
        } else {
          expect(diag.suggestion, `${probe.name} must omit unsafe/oversized Try:`).toBeUndefined();
        }
        expect(elapsedMs, `${probe.name} took ${elapsedMs.toFixed(1)}ms`).toBeLessThan(150);
      }
    });
  });

  describe('6. PR #2AE Round-1 Audit Regressions & DoS Guards', () => {
    it('P0 #1: guards against 45KB pipeline parent Levenshtein DoS (< 150ms) and omits Try: on ambiguous ties', async () => {
      const longParentA = 'A'.repeat(45_000);
      const longParentB = `${'A'.repeat(44_999)}B`;
      const longPipeInput = [
        'wardley-beta',
        `  component "${longParentA}" [0.50, 0.50]`,
        `  pipeline "${longParentB}" {`,
        '    component Child [0.30]',
        '  }',
      ].join('\n');

      const t0 = performance.now();
      const longDiag = buildErrorDiagnostic(
        new Error(
          `Pipeline "${longParentB}" must reference an existing component with coordinates.`
        ),
        longPipeInput,
        { diagramType: 'wardley' }
      );
      const elapsedMs = performance.now() - t0;

      expect(longDiag.code).toBe('WARDLEY_PIPELINE_UNDEFINED_PARENT');
      expect(longDiag.line).toBe(3);
      expect(longDiag.column).toBe(12);
      expect(longDiag.suggestion).toBeUndefined();
      expect((longDiag.hint ?? '').length).toBeLessThanOrEqual(400);
      expect(elapsedMs, `45KB pipeline parent took ${elapsedMs.toFixed(1)}ms`).toBeLessThan(150);

      const tieInput = [
        'wardley-beta',
        '  component Kaa [0.50, 0.50]',
        '  component Kab [0.50, 0.50]',
        '  pipeline Kac {',
        '    component Child [0.30]',
        '  }',
      ].join('\n');
      const tieErr = await captureParseError(tieInput);
      const tieDiag = assertValidDiagnostic(tieErr.diagnostic, tieInput, 'wardley-r1-pipe-tie');
      expect(tieDiag.code).toBe('WARDLEY_PIPELINE_UNDEFINED_PARENT');
      expect(tieDiag.line).toBe(4);
      expect(tieDiag.column).toBe(12);
      expect(tieDiag.hint).not.toContain('Did you mean');
      expect(tieDiag.suggestion).toBeUndefined();
    });

    it('P0 #2: defends against 20KB spaces x 2,000 directives O(L^2) DoS (< 150ms) and preserves exact col/spaces on leading directive', async () => {
      const dirFloodInput = `wardley-beta\n${' '.repeat(20_000)}${'%%{init: {}}%%'.repeat(2_000)} anchor Customer [1, 0.90]`;
      const t0 = performance.now();
      const floodDiag = buildErrorDiagnostic(
        new Error('Parsing failed:  Parse error on line 2, column 48019: unexpected'),
        dirFloodInput,
        { diagramType: 'wardley' }
      );
      const elapsedMs = performance.now() - t0;

      expect(floodDiag.code).toBe('WARDLEY_COORDINATE_SYNTAX');
      expect(floodDiag.line).toBe(2);
      expect(floodDiag.column).toBe(48_019);
      expect(floodDiag.suggestion).toBeUndefined();
      expect((floodDiag.hint ?? '').length).toBeLessThanOrEqual(400);
      expect(
        elapsedMs,
        `20KB spaces x 2000 directives took ${elapsedMs.toFixed(1)}ms`
      ).toBeLessThan(150);

      const leadingDirInput = ['wardley-beta', '  %%{init: {}}%% anchor Customer [1, 0.90]'].join(
        '\n'
      );
      const dirErr = await captureParseError(leadingDirInput);
      const dirDiag = assertValidDiagnostic(
        dirErr.diagnostic,
        leadingDirInput,
        'wardley-r1-leading-directive'
      );
      expect(dirDiag.code).toBe('WARDLEY_COORDINATE_SYNTAX');
      expect(dirDiag.line).toBe(2);
      expect(dirDiag.column).toBe(35);
      expect(dirDiag.suggestion).toBe('  %%{init: {}}%% anchor Customer [1.0, 0.90]');
      await applySuggestionAndVerify(leadingDirInput, dirDiag.line, dirDiag.suggestion);
    });

    it('P0 #3: rejects unclosed accDescr { and trailing junk after accDescr { ... } (0% TRY_FAIL + WARDLEY_ACCDESCR_SYNTAX)', async () => {
      const aliasCases: readonly { label: string; input: string }[] = [
        { label: 'unclosed-accdescr', input: 'wardley\n  accDescr {' },
        { label: 'single-line-accdescr-junk', input: 'wardley\n  accDescr { ok } junk' },
        { label: 'multiline-accdescr-junk', input: 'wardley\n  accDescr {\n  ok\n} junk' },
      ];

      for (const tc of aliasCases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `wardley-r1-${tc.label}`);
        expect(diag.code, tc.label).toBe('WARDLEY_HEADER_SYNTAX');
        expect(diag.line, tc.label).toBe(1);
        expect(diag.column, tc.label).toBe(1);
        expect(diag.suggestion, `${tc.label} must omit unsafe Try:`).toBeUndefined();
      }

      const syntaxCases: readonly {
        label: string;
        input: string;
        expectedLine: number;
        expectedCol: number;
      }[] = [
        {
          label: 'unclosed-accdescr-syntax',
          input: 'wardley-beta\n  accDescr {',
          expectedLine: 2,
          expectedCol: 12,
        },
        {
          label: 'single-line-accdescr-junk-syntax',
          input: 'wardley-beta\n  accDescr { ok } junk',
          expectedLine: 2,
          expectedCol: 19,
        },
        {
          label: 'multiline-accdescr-junk-syntax',
          input: 'wardley-beta\n  accDescr {\n  ok\n} junk',
          expectedLine: 4,
          expectedCol: 3,
        },
      ];

      for (const tc of syntaxCases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `wardley-r1-${tc.label}`);
        expect(diag.code, tc.label).toBe('WARDLEY_ACCDESCR_SYNTAX');
        expect(diag.line, tc.label).toBe(tc.expectedLine);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, tc.label).toBeUndefined();
      }
    });

    it('P0 #4 & #5: preserves inner CJK punctuation in curly quotes + ideographic space, and handles chained links, trailing tokens, and toPort', async () => {
      const fwCases: readonly {
        label: string;
        input: string;
        expectedCol: number;
        expectedTry: string;
      }[] = [
        {
          label: 'curly-quotes-preserve-cjk-parentheses',
          input: 'wardley-beta\n  component “茶杯（核心）” [0.79，0.61]',
          expectedCol: 13,
          expectedTry: '  component "茶杯（核心）" [0.79,0.61]',
        },
        {
          label: 'curly-quotes-preserve-cjk-semicolon',
          input: 'wardley-beta\n  component “茶杯；核心” [0.79，0.61]',
          expectedCol: 13,
          expectedTry: '  component "茶杯；核心" [0.79,0.61]',
        },
        {
          label: 'ideographic-space-between-keyword-and-name',
          input: 'wardley-beta\n  component\u3000Cup [0.79, 0.61]',
          expectedCol: 12,
          expectedTry: '  component Cup [0.79, 0.61]',
        },
      ];

      for (const tc of fwCases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `wardley-r1-${tc.label}`);
        expect(diag.code, tc.label).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, tc.label).toBe(tc.expectedTry);
        await applySuggestionAndVerify(tc.input, diag.line, diag.suggestion);
      }

      const chainedLink = [
        'wardley-beta',
        '  component Cup [0.50, 0.50]',
        '  component Tea [0.40, 0.50]',
        '  component Power [0.20, 0.80]',
        '  Cup -> Tea -> Power',
      ].join('\n');
      const eChain = await captureParseError(chainedLink);
      const dChain = assertValidDiagnostic(
        eChain.diagnostic,
        chainedLink,
        'wardley-r1-chained-link'
      );
      expect(dChain.code).toBe('WARDLEY_LINK_SYNTAX');
      expect(dChain.line).toBe(5);
      expect(dChain.column).toBe(14);
      expect(dChain.suggestion).toBeUndefined();

      const trailingGarbage = [
        'wardley-beta',
        '  component Cup [0.50, 0.50]',
        '  component Tea [0.40, 0.50]',
        '  "Cup" -> "Tea" extra',
      ].join('\n');
      const eExtra = await captureParseError(trailingGarbage);
      const dExtra = assertValidDiagnostic(
        eExtra.diagnostic,
        trailingGarbage,
        'wardley-r1-link-trailing'
      );
      expect(dExtra.code).toBe('WARDLEY_LINK_SYNTAX');
      expect(dExtra.line).toBe(4);
      expect(dExtra.column).toBe(18);
      expect(dExtra.suggestion).toBeUndefined();

      const cjkWithToPort = [
        'wardley-beta',
        '  component "茶杯" [0.79, 0.61]',
        '  component "热水" [0.50, 0.50]',
        '  茶杯 -> 热水 +>',
      ].join('\n');
      const ePort = await captureParseError(cjkWithToPort);
      const dPort = assertValidDiagnostic(ePort.diagnostic, cjkWithToPort, 'wardley-r1-link-port');
      expect(dPort.code).toBe('WARDLEY_UNQUOTED_NAME');
      expect(dPort.line).toBe(4);
      expect(dPort.column).toBe(3);
      expect(dPort.suggestion).toBe('  "茶杯" -> "热水" +>');
      await applySuggestionAndVerify(cjkWithToPort, dPort.line, dPort.suggestion);
    });

    it('P1 #6-#8 & P2 #9: guards duplicate clauses, evolution exact col, evolve brackets/parentheses, LEADING_ZERO hint, and quote-aware evolution arrows', async () => {
      // P1 #6: Duplicate component clauses must omit Try: (never silently drop `(build)`)
      const dupClause = ['wardley-beta', '  component Power [0.50, 0.50] (build) (buy)'].join('\n');
      const eDup = await captureParseError(dupClause);
      const dDup = assertValidDiagnostic(eDup.diagnostic, dupClause, 'wardley-r1-duplicate-clause');
      expect(dDup.code).toBe('WARDLEY_DECORATOR_SYNTAX');
      expect(dDup.line).toBe(2);
      expect(dDup.column).toBe(40);
      expect(dDup.suggestion).toBeUndefined();

      // P1 #7: `evolution` stage leading-whitespace exact column (`1` at col 31, NOT `@` at col 30)
      const evoBoundary = ['wardley-beta', '  evolution Genesis -> Custom@1 -> Product'].join('\n');
      const eEvoBound = await captureParseError(evoBoundary);
      const dEvoBound = assertValidDiagnostic(
        eEvoBound.diagnostic,
        evoBoundary,
        'wardley-r1-evolution-boundary-col'
      );
      expect(dEvoBound.code).toBe('WARDLEY_COORDINATE_SYNTAX');
      expect(dEvoBound.line).toBe(2);
      expect(dEvoBound.column).toBe(31);
      expect(dEvoBound.suggestion).toBe('  evolution Genesis -> Custom@1.0 -> Product');
      await applySuggestionAndVerify(evoBoundary, dEvoBound.line, dEvoBound.suggestion);

      // P1 #8: `evolve Kettle (0.62)` and `evolve Kettle [ 0.62 ]`
      const evolveWrapperCases: readonly { label: string; line: string }[] = [
        { label: 'evolve-parentheses', line: '  evolve Kettle (0.62)' },
        { label: 'evolve-spaced-brackets', line: '  evolve Kettle [ 0.62 ]' },
      ];
      for (const tc of evolveWrapperCases) {
        const input = ['wardley-beta', '  component Kettle [0.43, 0.35]', tc.line].join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `wardley-r1-${tc.label}`);
        expect(diag.code, tc.label).toBe('WARDLEY_COORDINATE_SYNTAX');
        expect(diag.line, tc.label).toBe(3);
        expect(diag.column, tc.label).toBe(17);
        expect(diag.suggestion, tc.label).toBe('  evolve Kettle 0.62');
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      // P2 #9a: `LEADING_ZERO` hint on `size [0800, 600]`
      const leadingZeroSize = ['wardley-beta', '  size [0800, 600]'].join('\n');
      const eZero = await captureParseError(leadingZeroSize);
      const dZero = assertValidDiagnostic(
        eZero.diagnostic,
        leadingZeroSize,
        'wardley-r1-leading-zero'
      );
      expect(dZero.code).toBe('WARDLEY_COORDINATE_SYNTAX');
      expect(dZero.line).toBe(2);
      expect(dZero.column).toBe(9);
      expect(dZero.hint).toMatch(/leading zero/i);
      expect(dZero.hint).not.toContain('[0.5, 0.7]');
      expect(dZero.suggestion).toBe('  size [800, 600]');
      await applySuggestionAndVerify(leadingZeroSize, dZero.line, dZero.suggestion);

      // P2 #9b: Quote-aware `evolution` arrow replacement preserving `"A --> B"` verbatim
      const quotedEvoArrow = [
        'wardley-beta',
        '  evolution "A --> B" --> Custom -> Product -> Commodity',
      ].join('\n');
      const eQuotedEvo = await captureParseError(quotedEvoArrow);
      const dQuotedEvo = assertValidDiagnostic(
        eQuotedEvo.diagnostic,
        quotedEvoArrow,
        'wardley-r1-quoted-evolution-arrow'
      );
      expect(dQuotedEvo.code).toBe('WARDLEY_EVOLUTION_SYNTAX');
      expect(dQuotedEvo.line).toBe(2);
      expect(dQuotedEvo.column).toBe(23);
      expect(dQuotedEvo.suggestion).toBe('  evolution "A --> B" -> Custom -> Product -> Commodity');
      await applySuggestionAndVerify(quotedEvoArrow, dQuotedEvo.line, dQuotedEvo.suggestion);
    });
  });
});
