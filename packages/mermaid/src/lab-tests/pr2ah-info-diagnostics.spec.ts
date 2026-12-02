// cspell:ignore fullwidth showinfo imfo inffo inbo acctitle accdescr
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import type { DiagnosticError, MermaidErrorDiagnostic } from '../errorDiagnostics.js';
import { buildErrorDiagnostic, isInfoDiagram } from '../errorDiagnostics.js';
import { mermaidAPI } from '../mermaidAPI.js';

type InfoDiagnosticError = DiagnosticError & {
  result?: unknown;
};

async function parseAndDiagnose(input: string): Promise<InfoDiagnosticError> {
  try {
    await mermaidAPI.parse(input);
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(TypeError);
    return error as InfoDiagnosticError;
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

async function applySuggestionAndParse(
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
    `Fixed info diagram should parse cleanly:\n${patched}`
  ).resolves.toBeTruthy();
}

const EXCLUDED_ENGLISH_WORDS: readonly string[] = [
  'into',
  'intro',
  'infer',
  'inflow',
  'index',
  'input',
  'inbox',
  'icon',
  'init',
  'item',
  'idle',
  'idea',
  'iron',
  'iris',
  'only',
  'once',
  'onto',
  'undo',
  'join',
  'json',
  'in',
  'if',
  'on',
  'no',
  'to',
  'hello world',
];

describe('PR #2AH Info (`info`) Diagnostics & Adversarial Stress Suite', () => {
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

  describe('1. Valid Live Info Corpus (Zero-FP) & Detector / English-Word Exclusions', () => {
    it('parses valid info diagrams across bare/inline forms, showInfo, title, accTitle, all 4 accDescr brace forms, comments, directives, frontmatter, and rich CJK', async () => {
      const validDiagrams: readonly { label: string; input: string }[] = [
        {
          label: 'bare-info',
          input: 'info',
        },
        {
          label: 'info-with-showInfo-newline',
          input: ['info', '  showInfo'].join('\n'),
        },
        {
          label: 'inline-info-showInfo',
          input: 'info showInfo',
        },
        {
          label: 'inline-info-title',
          input: 'info title My Info',
        },
        {
          label: 'inline-info-showInfo-title',
          input: 'info showInfo title My Info',
        },
        {
          label: 'full-info-with-frontmatter-directives-and-comments',
          input: [
            '---',
            'title: Frontmatter Info',
            '---',
            '%% Full-line comment before directives',
            "%%{init: {'theme': 'forest'}}%%",
            '%%{init: {',
            "  'theme': 'neutral'",
            '}}%%',
            'info %% inline header comment',
            '  showInfo %% inline showInfo comment',
            '  title Runtime Version Banner',
            '  accTitle: Mermaid Version Info',
            '  accDescr: Displays the active Mermaid version metadata',
          ].join('\n'),
        },
        {
          label: 'accDescr-form-1-inline-percent-inside-braces',
          input: ['info', '  accDescr { foo %% bar }'].join('\n'),
        },
        {
          label: 'accDescr-form-2-apostrophe-and-trailing-comment',
          input: ['info', "  accDescr { Bob's note } %% trailing comment"].join('\n'),
        },
        {
          label: 'accDescr-form-3-multiline-with-commented-close-brace',
          input: [
            'info',
            '  accDescr {',
            '    First line',
            '    %% ignore } here',
            '    Second line',
            '  }',
          ].join('\n'),
        },
        {
          label: 'accDescr-form-4-brace-on-next-line',
          input: ['info', '  accDescr', '  {', '    Multi-line', '  }'].join('\n'),
        },
        {
          label: 'rich-cjk-valid-info',
          input: [
            'info',
            '  showInfo',
            '  %% 注释：中文全角标点合法（不触发误报）',
            '  title 版本信息（2026）：生产环境',
            '  accTitle: 版本信息（2026）',
            '  accDescr: 摘要：包含全角标点，括号（测试）',
          ].join('\n'),
        },
      ];

      for (const tc of validDiagrams) {
        await expect(mermaidAPI.parse(tc.input), tc.label).resolves.toBeTruthy();
      }
    });

    it('identifies info diagram types and header fallbacks while excluding other diagrams and 26 ordinary English words', () => {
      expect(isInfoDiagram('info')).toBe(true);
      expect(isInfoDiagram('  INFO  ')).toBe(true);
      expect(isInfoDiagram(undefined, 'info')).toBe(true);
      expect(isInfoDiagram(undefined, 'info:')).toBe(true);
      expect(isInfoDiagram('', '  info-beta')).toBe(true);
      expect(isInfoDiagram(undefined, '%%{init: {}}%% info')).toBe(true);

      expect(isInfoDiagram('flowchart')).toBe(false);
      expect(isInfoDiagram('unknown')).toBe(false);
      expect(isInfoDiagram('error', 'info')).toBe(false);
      expect(isInfoDiagram(undefined, 'flowchart TD')).toBe(false);

      for (const word of EXCLUDED_ENGLISH_WORDS) {
        expect(isInfoDiagram(undefined, word), word).toBe(false);
      }
    });

    it('never produces INFO_* codes or suggests info on 26 ordinary English words via live mermaidAPI.parse', async () => {
      for (const word of EXCLUDED_ENGLISH_WORDS) {
        const input = `${word}\n  showInfo`;
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `info-excluded-${word}`);
        expect(diag.code ?? '', word).not.toMatch(/^INFO_/);
        expect(diag.suggestion ?? '', word).not.toMatch(/\binfo\b/i);
        expect(diag.hint ?? '', word).not.toMatch(/\binfo\b/i);
      }
    });
  });

  describe('2. Header Diagnostics & 0% TRY_FAIL Multi-Defect Omission', () => {
    const validBody = '  showInfo';

    it('diagnoses INFO_UNSUPPORTED_DIAGRAM on detector-hijacked infographic, information, inform, and informal with Try: omitted', async () => {
      const hijackedHeaders = ['infographic', 'information', 'inform', 'informal'];
      for (const header of hijackedHeaders) {
        const input = `${header}\n  title Sample`;
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `info-unsupported-${header}`);
        expect(diag.code, header).toBe('INFO_UNSUPPORTED_DIAGRAM');
        expect(diag.line, header).toBe(1);
        expect(diag.column, header).toBe(1);
        expect(diag.hint, header).toMatch(/info/i);
        expect(diag.hint, header).toMatch(/version|metadata/i);
        expect(diag.suggestion, `${header} must omit Try:`).toBeUndefined();
      }
    });

    it('diagnoses INFO_HEADER_SYNTAX across colon, semicolon, beta, diagram, and chart header variants with live-verified Try: info', async () => {
      const headerVariants = [
        'info:',
        'info;',
        'info-beta',
        'info_beta',
        'infoBeta',
        'infoDiagram',
        'info-diagram',
        'infoChart',
      ];

      for (const header of headerVariants) {
        const input = `${header}\n${validBody}`;
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `info-header-${header}`);
        expect(diag.code, header).toBe('INFO_HEADER_SYNTAX');
        expect(diag.line, header).toBe(1);
        expect(diag.suggestion, header).toBe('info');
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses HEADER_CASE_MISMATCH on Info, INFO, and Info: with live-verified Try: info', async () => {
      const caseHeaders = ['Info', 'INFO', 'Info:'];
      for (const header of caseHeaders) {
        const input = `${header}\n${validBody}`;
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `info-case-${header}`);
        expect(diag.code, header).toBe('HEADER_CASE_MISMATCH');
        expect(diag.line, header).toBe(1);
        expect(diag.column, header).toBe(1);
        expect(diag.suggestion, header).toBe('info');
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses UNKNOWN_DIAGRAM_TYPO on dist-1 near-miss headers imfo, inffo, and inbo with live-verified Try: info', async () => {
      const typoHeaders = ['imfo', 'inffo', 'inbo'];
      for (const header of typoHeaders) {
        const input = `${header}\n${validBody}`;
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `info-typo-${header}`);
        expect(diag.code, header).toBe('UNKNOWN_DIAGRAM_TYPO');
        expect(diag.line, header).toBe(1);
        expect(diag.column, header).toBe(1);
        expect(diag.suggestion, header).toBe('info');
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses FULLWIDTH_PUNCTUATION on fullwidth info headers at exact raw columns with live-verified Try: info', async () => {
      const fwHeaders: readonly { label: string; header: string; expectedCol: number }[] = [
        { label: 'fullwidth-letters', header: 'ｉｎｆｏ', expectedCol: 1 },
        { label: 'fullwidth-colon', header: 'info：', expectedCol: 5 },
        { label: 'fullwidth-semicolon', header: 'info；', expectedCol: 5 },
      ];

      for (const tc of fwHeaders) {
        const input = `${tc.header}\n${validBody}`;
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `info-fw-header-${tc.label}`);
        expect(diag.code, tc.label).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line, tc.label).toBe(1);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.visualColumn, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, tc.label).toBe('info');
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }
    });

    it('omits unsafe header Try: when a second body defect would still leave the diagram unparseable (0% TRY_FAIL)', async () => {
      const multiDefectCases: readonly {
        label: string;
        input: string;
        expectedCode: string;
        expectedCol?: number;
      }[] = [
        {
          label: 'case-plus-lowercase-showinfo',
          input: 'Info\n  showinfo',
          expectedCode: 'HEADER_CASE_MISMATCH',
          expectedCol: 1,
        },
        {
          label: 'beta-alias-plus-unexpected-version',
          input: 'info-beta\n  version',
          expectedCode: 'INFO_HEADER_SYNTAX',
        },
        {
          label: 'typo-plus-lowercase-showinfo',
          input: 'imfo\n  showinfo',
          expectedCode: 'UNKNOWN_DIAGRAM_TYPO',
          expectedCol: 1,
        },
        {
          label: 'fullwidth-colon-plus-lowercase-showinfo',
          input: 'info：\n  showinfo',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedCol: 5,
        },
      ];

      for (const tc of multiDefectCases) {
        const err = await parseAndDiagnose(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `info-omit-${tc.label}`);
        expect(diag.code, tc.label).toBe(tc.expectedCode);
        expect(diag.line, tc.label).toBe(1);
        if (tc.expectedCol !== undefined) {
          expect(diag.column, tc.label).toBe(tc.expectedCol);
        }
        expect(diag.suggestion, `${tc.label} must omit unsafe Try:`).toBeUndefined();
      }
    });
  });

  describe('3. Body Diagnostics (showInfo, Order, Duplicate, Unexpected & 4-Form accDescr Zero-FP)', () => {
    it('diagnoses INFO_SHOWINFO_SYNTAX across casing, separator, punctuation, and argument variants with indent-preserved live-verified Try: and frontmatter offset', async () => {
      const variants: readonly { label: string; line: string; expectedCol?: number }[] = [
        { label: 'lowercase', line: '  showinfo', expectedCol: 3 },
        { label: 'pascal-case', line: '  ShowInfo', expectedCol: 3 },
        { label: 'screaming-case', line: '  SHOWINFO', expectedCol: 3 },
        { label: 'hyphen', line: '  show-info', expectedCol: 3 },
        { label: 'underscore', line: '  show_info', expectedCol: 3 },
        { label: 'space', line: '  show info', expectedCol: 3 },
        { label: 'trailing-colon', line: '  showInfo:' },
        { label: 'trailing-semicolon', line: '  showInfo;' },
        { label: 'boolean-arg', line: '  showInfo true' },
      ];

      for (const tc of variants) {
        const input = ['info', tc.line].join('\n');
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `info-showinfo-${tc.label}`);
        expect(diag.code, tc.label).toBe('INFO_SHOWINFO_SYNTAX');
        expect(diag.line, tc.label).toBe(2);
        if (tc.expectedCol !== undefined) {
          expect(diag.column, tc.label).toBe(tc.expectedCol);
        }
        expect(diag.suggestion, tc.label).toBe('  showInfo');
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }

      const shifted = [
        '---',
        'title: Info ShowInfo Shift',
        '---',
        '%% Comment line 4',
        'info',
        '  showinfo',
      ].join('\n');
      const eShifted = await parseAndDiagnose(shifted);
      const dShifted = assertValidDiagnostic(
        eShifted.diagnostic,
        shifted,
        'info-showinfo-frontmatter-shift'
      );
      expect(dShifted.code).toBe('INFO_SHOWINFO_SYNTAX');
      expect(dShifted.line).toBe(6);
      expect(dShifted.column).toBe(3);
      expect(dShifted.suggestion).toBe('  showInfo');
      await applySuggestionAndParse(shifted, dShifted.line, dShifted.suggestion);
    });

    it('diagnoses INFO_SHOWINFO_ORDER when showInfo follows title or accTitle (including frontmatter + comment shift) with Try: omitted', async () => {
      const orderCases: readonly { label: string; input: string; expectedLine: number }[] = [
        {
          label: 'after-title',
          input: ['info', '  title Version', '  showInfo'].join('\n'),
          expectedLine: 3,
        },
        {
          label: 'after-accTitle',
          input: ['info', '  accTitle: Version', '  showInfo'].join('\n'),
          expectedLine: 3,
        },
        {
          label: 'after-title-frontmatter-shift',
          input: [
            '---',
            'title: Info Order Shift',
            '---',
            '%% Comment line 4',
            'info',
            '  title Version',
            '  showInfo',
          ].join('\n'),
          expectedLine: 7,
        },
      ];

      for (const tc of orderCases) {
        const err = await parseAndDiagnose(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `info-order-${tc.label}`);
        expect(diag.code, tc.label).toBe('INFO_SHOWINFO_ORDER');
        expect(diag.line, tc.label).toBe(tc.expectedLine);
        expect(diag.column, tc.label).toBe(3);
        expect(diag.suggestion, tc.label).toBeUndefined();
      }
    });

    it('diagnoses INFO_DUPLICATE_SHOWINFO on repeated showInfo (bare and frontmatter-shifted) with Try: omitted', async () => {
      const bare = ['info', '  showInfo', '  showInfo'].join('\n');
      const eBare = await parseAndDiagnose(bare);
      const dBare = assertValidDiagnostic(eBare.diagnostic, bare, 'info-duplicate-bare');
      expect(dBare.code).toBe('INFO_DUPLICATE_SHOWINFO');
      expect(dBare.line).toBe(3);
      expect(dBare.column).toBe(3);
      expect(dBare.suggestion).toBeUndefined();

      const shifted = [
        '---',
        'title: Info Duplicate Shift',
        '---',
        '%% Comment line 4',
        'info',
        '  showInfo',
        '  showInfo',
      ].join('\n');
      const eShifted = await parseAndDiagnose(shifted);
      const dShifted = assertValidDiagnostic(
        eShifted.diagnostic,
        shifted,
        'info-duplicate-frontmatter'
      );
      expect(dShifted.code).toBe('INFO_DUPLICATE_SHOWINFO');
      expect(dShifted.line).toBe(7);
      expect(dShifted.column).toBe(3);
      expect(dShifted.suggestion).toBeUndefined();
    });

    it('diagnoses INFO_UNEXPECTED_STATEMENT on title colon (live-verified Try:), unclosed accDescr {, trailing accDescr text, version, and edges', async () => {
      const titleColon = ['info', '  title: My Title'].join('\n');
      const eTitleColon = await parseAndDiagnose(titleColon);
      const dTitleColon = assertValidDiagnostic(
        eTitleColon.diagnostic,
        titleColon,
        'info-unexpected-title-colon'
      );
      expect(dTitleColon.code).toBe('INFO_UNEXPECTED_STATEMENT');
      expect(dTitleColon.line).toBe(2);
      expect(dTitleColon.suggestion).toBe('  title My Title');
      await applySuggestionAndParse(titleColon, dTitleColon.line, dTitleColon.suggestion);

      const unclosedAccDescr = ['info', '  accDescr {', '    Unclosed description'].join('\n');
      const eUnclosed = await parseAndDiagnose(unclosedAccDescr);
      const dUnclosed = assertValidDiagnostic(
        eUnclosed.diagnostic,
        unclosedAccDescr,
        'info-unexpected-unclosed-accdescr'
      );
      expect(dUnclosed.code).toBe('INFO_UNEXPECTED_STATEMENT');
      expect(dUnclosed.line).toBe(2);
      expect(dUnclosed.suggestion).toBeUndefined();

      const trailingAccDescr = ['info', '  accDescr { ok } extra'].join('\n');
      const eTrailing = await parseAndDiagnose(trailingAccDescr);
      const dTrailing = assertValidDiagnostic(
        eTrailing.diagnostic,
        trailingAccDescr,
        'info-unexpected-trailing-accdescr'
      );
      expect(dTrailing.code).toBe('INFO_UNEXPECTED_STATEMENT');
      expect(dTrailing.line).toBe(2);
      expect(dTrailing.column).toBe(19);
      expect(dTrailing.suggestion).toBeUndefined();

      const unexpectedCases: readonly { label: string; line: string }[] = [
        { label: 'version-keyword', line: '  version' },
        { label: 'flowchart-edge', line: '  A --> B' },
      ];
      for (const tc of unexpectedCases) {
        const input = ['info', tc.line].join('\n');
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `info-unexpected-${tc.label}`);
        expect(diag.code, tc.label).toBe('INFO_UNEXPECTED_STATEMENT');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.column, tc.label).toBe(3);
        expect(diag.suggestion, tc.label).toBeUndefined();
      }
    });

    it('maintains zero false positives across all 4 valid accDescr { ... } forms before a real downstream showinfo error', async () => {
      const cases: readonly { label: string; input: string; expectedLine: number }[] = [
        {
          label: 'form-1-inline-percent-inside-braces',
          input: ['info', '  accDescr { foo %% bar }', '  showinfo'].join('\n'),
          expectedLine: 3,
        },
        {
          label: 'form-2-apostrophe-and-trailing-comment',
          input: ['info', "  accDescr { Bob's note } %% trailing comment", '  showinfo'].join('\n'),
          expectedLine: 3,
        },
        {
          label: 'form-3-multiline-with-commented-close-brace',
          input: [
            'info',
            '  accDescr {',
            '    First line',
            '    %% ignore } here',
            '    Second line',
            '  }',
            '  showinfo',
          ].join('\n'),
          expectedLine: 7,
        },
        {
          label: 'form-4-brace-on-next-line',
          input: ['info', '  accDescr', '  {', '    Multi-line', '  }', '  showinfo'].join('\n'),
          expectedLine: 6,
        },
      ];

      for (const tc of cases) {
        const err = await parseAndDiagnose(tc.input);
        const diag = assertValidDiagnostic(
          err.diagnostic,
          tc.input,
          `info-accdescr-downstream-${tc.label}`
        );
        expect(diag.line, tc.label).toBe(tc.expectedLine);
        expect(diag.column, tc.label).toBe(3);
        expect(['INFO_SHOWINFO_SYNTAX', 'INFO_SHOWINFO_ORDER'], tc.label).toContain(diag.code);
        expect(diag.suggestion, `${tc.label} must omit unsafe Try:`).toBeUndefined();
      }
    });

    it('rejects inline %% comment between bare accDescr and next-line { without TRY_FAIL, and treats showInfoMode as an argument', async () => {
      // Standalone: `cleanupComments()` only strips full-line `%%` comments, never inline `%%`
      const inlineCommentAccDescr = ['info', '  accDescr %% note', '  {', '    Body', '  }'].join(
        '\n'
      );
      const err1 = await parseAndDiagnose(inlineCommentAccDescr);
      const diag1 = assertValidDiagnostic(
        err1.diagnostic,
        inlineCommentAccDescr,
        'info-accdescr-inline-comment-before-brace'
      );
      expect(diag1.code).toBe('INFO_UNEXPECTED_STATEMENT');
      expect(diag1.line).toBe(2);
      expect(diag1.suggestion).toBeUndefined();

      // Multi-defect: patching `info:` -> `info` must NOT emit a failing Try:
      const multiDefect = ['info:', '  accDescr %% note', '  {', '    Body', '  }'].join('\n');
      const err2 = await parseAndDiagnose(multiDefect);
      const diag2 = assertValidDiagnostic(
        err2.diagnostic,
        multiDefect,
        'info-header-colon-plus-accdescr-inline-comment'
      );
      expect(diag2.code).toBe('INFO_HEADER_SYNTAX');
      expect(diag2.line).toBe(1);
      expect(diag2.suggestion).toBeUndefined();

      // Word-boundary check on inline second token starting with `showInfo`
      const prefixedArg = ['info', '  showInfo showInfoMode'].join('\n');
      const err3 = await parseAndDiagnose(prefixedArg);
      const diag3 = assertValidDiagnostic(
        err3.diagnostic,
        prefixedArg,
        'info-showinfo-prefixed-arg'
      );
      expect(diag3.code).toBe('INFO_SHOWINFO_SYNTAX');
      expect(diag3.line).toBe(2);
      expect(diag3.column).toBe(12);
      expect(diag3.suggestion).toBe('  showInfo');
      await applySuggestionAndParse(prefixedArg, diag3.line, diag3.suggestion);
    });
  });

  describe('4. CJK Full-Width Zero-FP & Exact UAX #11 visualColumn', () => {
    it('pinpoints full-width punctuation breaks with exact column, UAX #11 visualColumn, inner CJK preservation, and live-verified Try:', async () => {
      const fwCases: readonly {
        label: string;
        input: string;
        expectedLine: number;
        expectedCol: number;
        expectedVisualCol: number;
        expectedTryPattern: RegExp;
      }[] = [
        {
          label: 'showInfo-fullwidth-colon',
          input: ['info', '  showInfo：'].join('\n'),
          expectedLine: 2,
          expectedCol: 11,
          expectedVisualCol: 11,
          expectedTryPattern: /^ {2}showInfo$/,
        },
        {
          label: 'showInfo-fullwidth-semicolon',
          input: ['info', '  showInfo；'].join('\n'),
          expectedLine: 2,
          expectedCol: 11,
          expectedVisualCol: 11,
          expectedTryPattern: /^ {2}showInfo$/,
        },
        {
          label: 'showInfo-fullwidth-letters',
          input: ['info', '  ｓｈｏｗＩｎｆｏ'].join('\n'),
          expectedLine: 2,
          expectedCol: 3,
          expectedVisualCol: 3,
          expectedTryPattern: /^ {2}showInfo$/,
        },
        {
          label: 'accTitle-fullwidth-colon-preserves-cjk',
          input: ['info', '  accTitle：版本信息（2026）'].join('\n'),
          expectedLine: 2,
          expectedCol: 11,
          expectedVisualCol: 11,
          expectedTryPattern: /^ {2}accTitle:\s*版本信息（2026）$/,
        },
        {
          label: 'accDescr-fullwidth-colon-preserves-cjk',
          input: ['info', '  accDescr：摘要（2026）'].join('\n'),
          expectedLine: 2,
          expectedCol: 11,
          expectedVisualCol: 11,
          expectedTryPattern: /^ {2}accDescr:\s*摘要（2026）$/,
        },
        {
          label: 'title-fullwidth-colon-preserves-cjk',
          input: ['info', '  title：版本（2026）'].join('\n'),
          expectedLine: 2,
          expectedCol: 8,
          expectedVisualCol: 8,
          expectedTryPattern: /^ {2}title 版本（2026）$/,
        },
        {
          label: 'header-ideographic-space-before-showInfo',
          input: 'info\u3000showInfo',
          expectedLine: 1,
          expectedCol: 5,
          expectedVisualCol: 5,
          expectedTryPattern: /^info showInfo$/,
        },
      ];

      for (const tc of fwCases) {
        const err = await parseAndDiagnose(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `info-cjk-${tc.label}`);
        expect(diag.code, tc.label).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line, tc.label).toBe(tc.expectedLine);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.visualColumn, tc.label).toBe(tc.expectedVisualCol);
        expect(diag.pointer.indexOf('^'), tc.label).toBe(tc.expectedVisualCol - 1);
        expect(diag.suggestion, tc.label).toMatch(tc.expectedTryPattern);
        await applySuggestionAndParse(tc.input, diag.line, diag.suggestion);
      }
    });

    it('maintains zero false positives on valid CJK title, accTitle, accDescr, and comments when showinfo fails nearby (plus exact UAX #11 visualColumn shift)', async () => {
      const zeroFpInput = [
        'info',
        '  %% 注释：中文全角标点（合法）',
        '  showinfo',
        '  title 版本信息（2026）：生产环境',
        '  accTitle: 版本信息（2026）',
        '  accDescr: 摘要：包含全角标点，括号（测试）',
      ].join('\n');

      const errZeroFp = await parseAndDiagnose(zeroFpInput);
      const diagZeroFp = assertValidDiagnostic(
        errZeroFp.diagnostic,
        zeroFpInput,
        'info-cjk-zero-fp'
      );
      expect(diagZeroFp.code).toBe('INFO_SHOWINFO_SYNTAX');
      expect(diagZeroFp.code).not.toBe('FULLWIDTH_PUNCTUATION');
      expect(diagZeroFp.line).toBe(3);
      expect(diagZeroFp.column).toBe(3);
      expect(diagZeroFp.suggestion).toBe('  showInfo');
      await applySuggestionAndParse(zeroFpInput, diagZeroFp.line, diagZeroFp.suggestion);

      const visualShiftInput = ['info', '  accDescr { 版本 } extra'].join('\n');
      const errShift = await parseAndDiagnose(visualShiftInput);
      const diagShift = assertValidDiagnostic(
        errShift.diagnostic,
        visualShiftInput,
        'info-cjk-visual-column-shift'
      );
      expect(diagShift.code).toBe('INFO_UNEXPECTED_STATEMENT');
      expect(diagShift.line).toBe(2);
      expect(diagShift.column).toBe(19);
      expect(diagShift.visualColumn).toBe(21);
      expect(diagShift.pointer.indexOf('^')).toBe(20);
      expect(diagShift.suggestion).toBeUndefined();
    });
  });

  describe('5. D-011 Verbatim Preservation & Adversarial O(N)/O(L) DoS Stress', () => {
    it('preserves native MermaidParseError fields verbatim with and without YAML frontmatter, plus verbatim UnknownDiagramError', async () => {
      const bare = ['info', '  showinfo'].join('\n');
      const withFrontmatter = [
        '---',
        'title: Info D-011 Lock',
        '---',
        '%% Comment line 4',
        'info',
        '  showinfo',
      ].join('\n');

      const bareErr = await parseAndDiagnose(bare);
      const frontmatterErr = await parseAndDiagnose(withFrontmatter);

      expect(bareErr.message).toMatch(/^Parsing failed:/);
      expect(frontmatterErr.message).toBe(bareErr.message);
      expect(bareErr.result).toBeDefined();
      expect(frontmatterErr.result).toBeDefined();

      const bareDiag = assertValidDiagnostic(bareErr.diagnostic, bare, 'info-d011-bare');
      const frontmatterDiag = assertValidDiagnostic(
        frontmatterErr.diagnostic,
        withFrontmatter,
        'info-d011-frontmatter'
      );
      expect(bareDiag.code).toBe('INFO_SHOWINFO_SYNTAX');
      expect(bareDiag.line).toBe(2);
      expect(bareDiag.column).toBe(3);
      expect(frontmatterDiag.code).toBe('INFO_SHOWINFO_SYNTAX');
      expect(frontmatterDiag.line).toBe(6);
      expect(frontmatterDiag.column).toBe(3);
      expect(frontmatterDiag.suggestion).toBe('  showInfo');
      await applySuggestionAndParse(
        withFrontmatter,
        frontmatterDiag.line,
        frontmatterDiag.suggestion
      );

      const unknownInput = ['Info', '  showInfo'].join('\n');
      const unknownErr = await parseAndDiagnose(unknownInput);
      expect(unknownErr.name).toBe('UnknownDiagramError');
      expect(unknownErr.message).toMatch(/no diagram type detected/i);
      const unknownDiag = assertValidDiagnostic(
        unknownErr.diagnostic,
        unknownInput,
        'info-d011-unknown'
      );
      expect(unknownDiag.code).toBe('HEADER_CASE_MISMATCH');
      expect(unknownDiag.suggestion).toBe('info');
      await applySuggestionAndParse(unknownInput, unknownDiag.line, unknownDiag.suggestion);
    });

    it('processes 6,000+ line valid CJK accDescr/comments, fail-fast early error, and tail fullwidth error (P0-1 gate) in < 150ms each', () => {
      // Warm up JIT once
      buildErrorDiagnostic(
        new Error('Parsing failed:  Parse error on line 2, column 3: unexpected'),
        'info\n  showinfo',
        { diagramType: 'info' }
      );

      const cjkComments = '  %% 注释：包含全角标点（测试），冒号：分号；\n'.repeat(3_000);
      const cjkAccDescr = '    摘要行：包含中文全角标点（2026），分号；\n'.repeat(3_000);
      const fullwidthJunk = '  showInfo：：：；；；\n'.repeat(6_000);
      const tailCjkComments = '  %% 注释：包含全角标点（测试），冒号：\n'.repeat(6_000);

      const probes: readonly {
        name: string;
        input: string;
        rawError: string;
        expectedCode: string | undefined;
        expectedLine: number;
      }[] = [
        {
          name: '6,004-line valid CJK comments + accDescr fallback (zero-FP)',
          input: `info\n  showInfo\n${cjkComments}  accDescr {\n${cjkAccDescr}  }`,
          rawError: 'Parsing failed:  Parse error on line 2, column 3: unexpected',
          expectedCode: undefined,
          expectedLine: 2,
        },
        {
          name: '6,002-line early showinfo + 6,000 lines fullwidth junk (fail-fast gate)',
          input: `info\n  showinfo\n${fullwidthJunk}`,
          rawError: 'Parsing failed:  Parse error on line 2, column 3: unexpected',
          expectedCode: 'INFO_SHOWINFO_SYNTAX',
          expectedLine: 2,
        },
        {
          name: '6,003-line CJK fullwidth accTitle at tail (P0-1 O(1) firstError gate)',
          input: `info\n  showInfo\n${tailCjkComments}  accTitle：版本信息`,
          rawError: 'Parsing failed:  Parse error on line 6003, column 11: unexpected',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedLine: 6_003,
        },
      ];

      for (const probe of probes) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error(probe.rawError), probe.input, {
          diagramType: 'info',
        });
        const elapsedMs = performance.now() - t0;

        expect(diag.code, probe.name).toBe(probe.expectedCode);
        expect(diag.line, probe.name).toBe(probe.expectedLine);
        expect((diag.hint ?? '').length, `${probe.name} bounded hint`).toBeLessThanOrEqual(400);
        expect(diag.suggestion, `${probe.name} (>2000 lines) must omit Try:`).toBeUndefined();
        expect(elapsedMs, `${probe.name} took ${elapsedMs.toFixed(1)}ms`).toBeLessThan(150);
      }
    });

    it('processes 45KB+ single-line floods and 1,000-directive single-line flood in < 150ms each with bounded hints and omitted oversized Try:', () => {
      const probes: readonly {
        name: string;
        input: string;
        rawError: string;
        expectedCode: string;
        expectedLine: number;
        expectedCol?: number;
        mustOmitTry: boolean;
      }[] = [
        {
          name: '45KB invalid header tail',
          input: `info:${'x'.repeat(45_000)}\n  showInfo`,
          rawError: 'Parsing failed:  Parse error on line 1, column 5: unexpected',
          expectedCode: 'INFO_HEADER_SYNTAX',
          expectedLine: 1,
          mustOmitTry: false,
        },
        {
          name: '45KB CJK fullwidth colon flood',
          input: `info${'：'.repeat(45_000)}\n  showInfo`,
          rawError: 'Parsing failed:  Lexer error on line 1, column 5: unexpected',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedLine: 1,
          mustOmitTry: false,
        },
        {
          name: '45KB showInfo arg flood',
          input: `info\n  showInfo ${'x'.repeat(45_000)}`,
          rawError: 'Parsing failed:  Parse error on line 2, column 12: unexpected',
          expectedCode: 'INFO_SHOWINFO_SYNTAX',
          expectedLine: 2,
          mustOmitTry: false,
        },
        {
          name: '45KB unexpected token flood',
          input: `info\n  ${'unexpectedToken '.repeat(3_000)}`,
          rawError: 'Parsing failed:  Parse error on line 2, column 3: unexpected',
          expectedCode: 'INFO_UNEXPECTED_STATEMENT',
          expectedLine: 2,
          mustOmitTry: true,
        },
        {
          name: '45KB ideographic space flood',
          input: `info${'\u3000'.repeat(45_000)}showInfo`,
          rawError: 'Parsing failed:  Lexer error on line 1, column 5: unexpected',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedLine: 1,
          mustOmitTry: false,
        },
        {
          name: '1,000-directive + 10K-space single-line showinfo flood',
          input: `info\n${'%%{a}%%'.repeat(1_000)}${' '.repeat(10_000)}showinfo`,
          rawError: 'Parsing failed:  Parse error on line 2, column 17001: unexpected',
          expectedCode: 'INFO_SHOWINFO_SYNTAX',
          expectedLine: 2,
          expectedCol: 17_001,
          mustOmitTry: true,
        },
      ];

      for (const probe of probes) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error(probe.rawError), probe.input, {
          diagramType: 'info',
        });
        const elapsedMs = performance.now() - t0;

        expect(diag.code, probe.name).toBe(probe.expectedCode);
        expect(diag.line, probe.name).toBe(probe.expectedLine);
        if (probe.expectedCol !== undefined) {
          expect(diag.column, probe.name).toBe(probe.expectedCol);
        }
        expect((diag.hint ?? '').length, `${probe.name} bounded hint`).toBeLessThanOrEqual(400);
        if (probe.mustOmitTry) {
          expect(diag.suggestion, `${probe.name} must omit oversized Try:`).toBeUndefined();
        } else if (diag.suggestion !== undefined) {
          expect(
            diag.suggestion.length,
            `${probe.name} bounded Try: must stay <= 200 chars`
          ).toBeLessThanOrEqual(200);
        }
        expect(elapsedMs, `${probe.name} took ${elapsedMs.toFixed(1)}ms`).toBeLessThan(150);
      }
    });
  });
});
