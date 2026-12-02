// cspell:ignore fullwidth cynefin cynfin cynefn cynefine bata complx chaotc aporia acctitle accdescr
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import type { DiagnosticError, MermaidErrorDiagnostic } from '../errorDiagnostics.js';
import { buildErrorDiagnostic, isCynefinDiagram } from '../errorDiagnostics.js';
import { mermaidAPI } from '../mermaidAPI.js';

type CynefinDiagnosticError = DiagnosticError & {
  result?: unknown;
};

async function parseAndDiagnose(input: string): Promise<CynefinDiagnosticError> {
  try {
    await mermaidAPI.parse(input);
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(TypeError);
    return error as CynefinDiagnosticError;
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
    `Fixed cynefin diagram should parse cleanly:\n${patched}`
  ).resolves.toBeTruthy();
}

describe('PR #2AG Cynefin (`cynefin-beta`) Diagnostics & Adversarial Stress Suite', () => {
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

  describe('1. Valid Live Cynefin Corpus (Zero-FP) & Detector / English Exclusions', () => {
    it('parses valid cynefin-beta diagrams across all 5 domains, header forms, quotes, transitions, comments, directives, frontmatter, and rich CJK', async () => {
      const validDiagrams: readonly { label: string; input: string }[] = [
        {
          label: 'empty-cynefin-beta',
          input: 'cynefin-beta',
        },
        {
          label: 'colon-terminated-header',
          input: ['cynefin-beta:', '  complex', '    "Probe and sense"'].join('\n'),
        },
        {
          label: 'inline-header-domain-and-item',
          input: 'cynefin-beta complex "A"',
        },
        {
          label: 'valid-accdescr-inline-percent-and-apostrophe',
          input: [
            'cynefin-beta',
            '  accDescr { foo %% bar }',
            "  accDescr { Bob's note } %% trailing comment",
            '  complex',
            '    "Probe"',
          ].join('\n'),
        },
        {
          label: 'valid-accdescr-multiline-comment-brace-and-newline-open',
          input: [
            'cynefin-beta',
            '  accDescr {',
            '    Line 1',
            '    %% note: ignore } here',
            '    Line 2',
            '  }',
            '  accDescr',
            '  {',
            '    Multi-line after newline',
            '  }',
            '  clear',
            '    "Checklist"',
          ].join('\n'),
        },
        {
          label: 'full-five-domain-diagram',
          input: [
            'cynefin-beta',
            '  title Cynefin Framework Overview',
            '  accTitle: Cynefin Accessibility Title',
            '  accDescr: Decision-making framework across five domains',
            '  accDescr {',
            '    Multi-line accessibility description for Cynefin',
            '  }',
            '  %% Full-line comment',
            '  complex "Item 1" "Item 2" %% inline domain comment',
            '    "Escaped \\"quote\\" item"',
            "    'Single-quoted item'",
            "    'It\\'s escaped'",
            '  complicated',
            '    "Architecture review"',
            '  clear',
            '    "Standard operating checklists"',
            '  chaotic',
            '    "Production outage triage"',
            '  confusion',
            '    "Unclassified incident"',
            '  complex --> complicated',
            '  complicated --> clear : "Standardize"',
            "  clear --> chaotic : 'Complacency'",
            '  complex --> complex',
          ].join('\n'),
        },
        {
          label: 'frontmatter-and-directives',
          input: [
            '---',
            'title: Frontmatter Cynefin',
            '---',
            '%% Comment before directives',
            "%%{init: {'theme': 'forest'}}%%",
            '%%{init: {',
            "  'theme': 'neutral'",
            '}}%%',
            'cynefin-beta',
            '  complex',
            '    "Experiment safely"',
            '  clear',
            '    "Follow checklist"',
            '  complex --> clear : "Codify"',
          ].join('\n'),
        },
        {
          label: 'rich-cjk-valid-cynefin',
          input: [
            'cynefin-beta',
            '  title 赛尼芬框架（2026）：演进分析',
            '  accTitle: 赛尼芬地图：无障碍标题',
            '  accDescr: 复杂域到清晰域的演化路径（含混沌与困惑）',
            '  %% 注释：中文全角标点合法（不触发误报）',
            '  complex',
            '    "复杂域：探索（2026），灰度发布；状态"',
            '  complicated',
            "    '繁杂域：专家分析（架构评审），根因定位'",
            '  complex --> complicated : "模式收敛：沉淀规范（阶段一）"',
          ].join('\n'),
        },
      ];

      for (const tc of validDiagrams) {
        await expect(mermaidAPI.parse(tc.input), tc.label).resolves.toBeTruthy();
      }
    });

    it('identifies cynefin diagram types and header fallbacks while excluding other diagrams and English words', () => {
      expect(isCynefinDiagram('cynefin')).toBe(true);
      expect(isCynefinDiagram('cynefin-beta')).toBe(true);
      expect(isCynefinDiagram('  CYNEFIN-BETA  ')).toBe(true);
      expect(isCynefinDiagram(undefined, 'cynefin-beta')).toBe(true);
      expect(isCynefinDiagram(undefined, 'cynefin-beta:')).toBe(true);
      expect(isCynefinDiagram('', '  cynefin beta')).toBe(true);
      expect(isCynefinDiagram(undefined, '%%{init: {}}%% cynefin-beta')).toBe(true);

      expect(isCynefinDiagram('flowchart')).toBe(false);
      expect(isCynefinDiagram('unknown')).toBe(false);
      expect(isCynefinDiagram('error', 'cynefin-beta')).toBe(false);
      expect(isCynefinDiagram(undefined, 'flowchart TD')).toBe(false);

      const excludedWords = [
        'cynic',
        'cynical',
        'cynicism',
        'define',
        'defined',
        'refine',
        'finite',
        'infinite',
        'confine',
        'hello world',
      ];
      for (const word of excludedWords) {
        expect(isCynefinDiagram(undefined, word), word).toBe(false);
      }
    });

    it('never produces CYNEFIN_* codes or suggests cynefin-beta on ordinary English words', async () => {
      const excludedWords = [
        'cynic',
        'cynical',
        'cynicism',
        'define',
        'defined',
        'refine',
        'finite',
        'infinite',
        'confine',
        'hello world',
      ];
      for (const word of excludedWords) {
        const input = `${word}\ncomplex\n  "Probe"`;
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `cynefin-excluded-${word}`);
        expect(diag.code ?? '', word).not.toMatch(/^CYNEFIN_/);
        expect(diag.suggestion ?? '', word).not.toMatch(/cynefin/i);
        expect(diag.hint ?? '', word).not.toMatch(/cynefin/i);
      }
    });
  });

  describe('2. Header Diagnostics (Case, Aliases, Typos, Fullwidth & 0% TRY_FAIL Omission)', () => {
    const validBody = ['complex', '  "Probe and sense"'].join('\n');

    it('diagnoses HEADER_CASE_MISMATCH on Cynefin-beta, CYNEFIN-BETA, and Cynefin-beta: with live-verified Try:', async () => {
      const caseHeaders = ['Cynefin-beta', 'CYNEFIN-BETA', 'Cynefin-beta:'];
      for (const header of caseHeaders) {
        const input = `${header}\n${validBody}`;
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `cynefin-case-${header}`);
        expect(diag.code, header).toBe('HEADER_CASE_MISMATCH');
        expect(diag.line, header).toBe(1);
        expect(diag.column, header).toBe(1);
        expect(diag.suggestion, header).toMatch(/^cynefin-beta:?$/);
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses CYNEFIN_HEADER_SYNTAX across aliases, trailing semicolon, direction suffix, and malformed colon suffix', async () => {
      const fixableHeaders = [
        'cynefin',
        'cynefin_beta',
        'cynefinDiagram',
        'cynefin-framework',
        'cynefin beta',
        'cynefin-beta;',
        'cynefin-beta LR',
      ];

      for (const header of fixableHeaders) {
        const input = `${header}\n${validBody}`;
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `cynefin-header-${header}`);
        expect(diag.code, header).toBe('CYNEFIN_HEADER_SYNTAX');
        expect(diag.line, header).toBe(1);
        expect(diag.suggestion, header).toBe('cynefin-beta');
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }

      const colonSuffixInput = `cynefin-beta:foo\n${validBody}`;
      const eColonSuffix = await parseAndDiagnose(colonSuffixInput);
      const dColonSuffix = assertValidDiagnostic(
        eColonSuffix.diagnostic,
        colonSuffixInput,
        'cynefin-header-colon-foo'
      );
      expect(dColonSuffix.code).toBe('CYNEFIN_HEADER_SYNTAX');
      expect(dColonSuffix.line).toBe(1);
      expect(dColonSuffix.column).toBe(14);
      if (dColonSuffix.suggestion !== undefined) {
        await applySuggestionAndParse(colonSuffixInput, dColonSuffix.line, dColonSuffix.suggestion);
      }
    });

    it('diagnoses UNKNOWN_DIAGRAM_TYPO on near-miss Cynefin headers with live-verified Try:', async () => {
      const typoHeaders = ['cynfin-beta', 'cynefn-beta', 'cynefine-beta', 'cynefin-bata'];
      for (const header of typoHeaders) {
        const input = `${header}\n${validBody}`;
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `cynefin-typo-${header}`);
        expect(diag.code, header).toBe('UNKNOWN_DIAGRAM_TYPO');
        expect(diag.line, header).toBe(1);
        expect(diag.column, header).toBe(1);
        expect(diag.suggestion, header).toBe('cynefin-beta');
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses FULLWIDTH_PUNCTUATION on fullwidth Cynefin headers at exact columns with live-verified Try:', async () => {
      const fwCases: readonly { label: string; header: string; expectedCol: number }[] = [
        { label: 'fullwidth-hyphen', header: 'cynefin－beta', expectedCol: 8 },
        { label: 'em-dash', header: 'cynefin—beta', expectedCol: 8 },
        { label: 'fullwidth-letters', header: 'ｃｙｎｅｆｉｎ-beta', expectedCol: 1 },
        { label: 'fullwidth-colon', header: 'cynefin-beta：', expectedCol: 13 },
      ];

      for (const tc of fwCases) {
        const input = `${tc.header}\n${validBody}`;
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `cynefin-fw-header-${tc.label}`);
        expect(diag.code, tc.label).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line, tc.label).toBe(1);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, tc.label).toMatch(/^cynefin-beta:?$/);
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }
    });

    it('omits unsafe header Try: when a second body defect would still leave the diagram unparseable (0% TRY_FAIL)', async () => {
      const multiDefectCases: readonly {
        label: string;
        input: string;
        expectedCode: string;
        expectedCol: number;
      }[] = [
        {
          label: 'alias-plus-domain-colon',
          input: 'cynefin\n  complex:\n    "A"',
          expectedCode: 'CYNEFIN_HEADER_SYNTAX',
          expectedCol: 1,
        },
        {
          label: 'case-plus-domain-colon',
          input: 'Cynefin-beta\n  complex:\n    "A"',
          expectedCode: 'HEADER_CASE_MISMATCH',
          expectedCol: 1,
        },
        {
          label: 'typo-plus-domain-colon',
          input: 'cynfin-beta\n  complex:\n    "A"',
          expectedCode: 'UNKNOWN_DIAGRAM_TYPO',
          expectedCol: 1,
        },
        {
          label: 'fullwidth-header-plus-domain-colon',
          input: 'cynefin－beta\n  complex:\n    "A"',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedCol: 8,
        },
      ];

      for (const tc of multiDefectCases) {
        const err = await parseAndDiagnose(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `cynefin-omit-${tc.label}`);
        expect(diag.code, tc.label).toBe(tc.expectedCode);
        expect(diag.line, tc.label).toBe(1);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, `${tc.label} must omit unsafe Try:`).toBeUndefined();
      }
    });
  });

  describe('3. All 7 Body Diagnostic Categories (Live-Verified Try: + Frontmatter/Comment Offsets)', () => {
    it('diagnoses CYNEFIN_INVALID_DOMAIN on legacy aliases, uppercase names, close typos, transition endpoints, and frontmatter-shifted lines', async () => {
      const domainCases: readonly { bad: string; fixed: string }[] = [
        { bad: 'simple', fixed: 'clear' },
        { bad: 'obvious', fixed: 'clear' },
        { bad: 'disorder', fixed: 'confusion' },
        { bad: 'confused', fixed: 'confusion' },
        { bad: 'aporia', fixed: 'confusion' },
        { bad: 'Complex', fixed: 'complex' },
        { bad: 'CHAOTIC', fixed: 'chaotic' },
        { bad: 'complx', fixed: 'complex' },
        { bad: 'chaotc', fixed: 'chaotic' },
      ];

      for (const tc of domainCases) {
        const input = ['cynefin-beta', `  ${tc.bad}`, '    "Sample item"'].join('\n');
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `cynefin-domain-${tc.bad}`);
        expect(diag.code, tc.bad).toBe('CYNEFIN_INVALID_DOMAIN');
        expect(diag.line, tc.bad).toBe(2);
        expect(diag.column, tc.bad).toBe(3);
        expect(diag.suggestion, tc.bad).toBe(`  ${tc.fixed}`);
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }

      const leftTransition = ['cynefin-beta', '  obvious --> complex'].join('\n');
      const eLeft = await parseAndDiagnose(leftTransition);
      const dLeft = assertValidDiagnostic(
        eLeft.diagnostic,
        leftTransition,
        'cynefin-domain-transition-left'
      );
      expect(dLeft.code).toBe('CYNEFIN_INVALID_DOMAIN');
      expect(dLeft.line).toBe(2);
      expect(dLeft.column).toBe(3);
      expect(dLeft.suggestion).toBe('  clear --> complex');
      await applySuggestionAndParse(leftTransition, dLeft.line, dLeft.suggestion);

      const rightTransition = ['cynefin-beta', '  complex --> Disorder'].join('\n');
      const eRight = await parseAndDiagnose(rightTransition);
      const dRight = assertValidDiagnostic(
        eRight.diagnostic,
        rightTransition,
        'cynefin-domain-transition-right'
      );
      expect(dRight.code).toBe('CYNEFIN_INVALID_DOMAIN');
      expect(dRight.line).toBe(2);
      expect(dRight.column).toBe(15);
      expect(dRight.suggestion).toBe('  complex --> confusion');
      await applySuggestionAndParse(rightTransition, dRight.line, dRight.suggestion);

      const shifted = [
        '---',
        'title: Cynefin Shift',
        '---',
        '%% Comment line 4',
        'cynefin-beta',
        '  obvious',
        '    "Checklists"',
      ].join('\n');
      const eShifted = await parseAndDiagnose(shifted);
      const dShifted = assertValidDiagnostic(
        eShifted.diagnostic,
        shifted,
        'cynefin-domain-frontmatter-shift'
      );
      expect(dShifted.code).toBe('CYNEFIN_INVALID_DOMAIN');
      expect(dShifted.line).toBe(6);
      expect(dShifted.column).toBe(3);
      expect(dShifted.suggestion).toBe('  clear');
      await applySuggestionAndParse(shifted, dShifted.line, dShifted.suggestion);

      // P1 #3: legacy/case domain with `:`/`：` + inline quoted item (outside & inside domain block)
      const inlineDelimCases: readonly {
        label: string;
        input: string;
        expectedLine: number;
        expectedTry: string;
      }[] = [
        {
          label: 'legacy-colon-inline-quoted',
          input: ['cynefin-beta', '  simple: "SOP"'].join('\n'),
          expectedLine: 2,
          expectedTry: '  clear "SOP"',
        },
        {
          label: 'uppercase-colon-inline-quoted-inside-domain',
          input: ['cynefin-beta', '  complex', '    "Initial"', '  Complex: "Probe"'].join('\n'),
          expectedLine: 4,
          expectedTry: '  complex "Probe"',
        },
        {
          label: 'legacy-fullwidth-colon-inline-quoted-inside-domain',
          input: ['cynefin-beta', '  complex', '    "Initial"', '  simple： "SOP"'].join('\n'),
          expectedLine: 4,
          expectedTry: '  clear "SOP"',
        },
      ];
      for (const tc of inlineDelimCases) {
        const err = await parseAndDiagnose(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, tc.label);
        expect(diag.code, tc.label).toBe('CYNEFIN_INVALID_DOMAIN');
        expect(diag.line, tc.label).toBe(tc.expectedLine);
        expect(diag.suggestion, tc.label).toBe(tc.expectedTry);
        await applySuggestionAndParse(tc.input, diag.line, diag.suggestion);
      }

      // P0 #1 zero-FP: all 4 valid accDescr { ... } forms before a real downstream syntax error
      const accDescrDownstream = [
        'cynefin-beta',
        '  accDescr { foo %% bar }',
        "  accDescr { Bob's note } %% trailing comment",
        '  accDescr {',
        '    Line 1',
        '    %% note: ignore } here',
        '    Line 2',
        '  }',
        '  accDescr',
        '  {',
        '    Next line brace',
        '  }',
        '  complex:',
        '    "Item"',
      ].join('\n');
      const eAccDown = await parseAndDiagnose(accDescrDownstream);
      const dAccDown = assertValidDiagnostic(
        eAccDown.diagnostic,
        accDescrDownstream,
        'cynefin-accdescr-zero-fp-downstream'
      );
      expect(dAccDown.code).toBe('CYNEFIN_DOMAIN_COLON');
      expect(dAccDown.line).toBe(13);
      expect(dAccDown.suggestion).toBe('  complex');
      await applySuggestionAndParse(accDescrDownstream, dAccDown.line, dAccDown.suggestion);
    });

    it('diagnoses CYNEFIN_DOMAIN_COLON with indent preservation and YAML frontmatter + comment offset', async () => {
      const colonCases: readonly { domain: string; expectedCol: number }[] = [
        { domain: 'complex', expectedCol: 10 },
        { domain: 'clear', expectedCol: 8 },
        { domain: 'chaotic', expectedCol: 10 },
      ];

      for (const tc of colonCases) {
        const input = ['cynefin-beta', `  ${tc.domain}:`, '    "Item"'].join('\n');
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `cynefin-colon-${tc.domain}`);
        expect(diag.code, tc.domain).toBe('CYNEFIN_DOMAIN_COLON');
        expect(diag.line, tc.domain).toBe(2);
        expect(diag.column, tc.domain).toBe(tc.expectedCol);
        expect(diag.suggestion, tc.domain).toBe(`  ${tc.domain}`);
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }

      const shifted = [
        '---',
        'title: Domain Colon Offset',
        '---',
        '%% Comment line 4',
        'cynefin-beta',
        '  complex:',
        '    "Probe"',
      ].join('\n');
      const eShifted = await parseAndDiagnose(shifted);
      const dShifted = assertValidDiagnostic(
        eShifted.diagnostic,
        shifted,
        'cynefin-colon-frontmatter'
      );
      expect(dShifted.code).toBe('CYNEFIN_DOMAIN_COLON');
      expect(dShifted.line).toBe(6);
      expect(dShifted.column).toBe(10);
      expect(dShifted.suggestion).toBe('  complex');
      await applySuggestionAndParse(shifted, dShifted.line, dShifted.suggestion);
    });

    it('diagnoses CYNEFIN_UNQUOTED_ITEM for bare and bulleted items preserving exact leading indent', async () => {
      const itemCases: readonly {
        label: string;
        domain: string;
        line: string;
        expectedTry: string;
      }[] = [
        {
          label: 'bare-item',
          domain: 'complex',
          line: '  Microservices',
          expectedTry: '  "Microservices"',
        },
        {
          label: 'dash-bullet-item',
          domain: 'chaotic',
          line: '  - Run chaos test',
          expectedTry: '  "Run chaos test"',
        },
        {
          label: 'star-bullet-item',
          domain: 'complex',
          line: '  * Probe sense respond',
          expectedTry: '  "Probe sense respond"',
        },
      ];

      for (const tc of itemCases) {
        const input = ['cynefin-beta', tc.domain, tc.line].join('\n');
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `cynefin-unquoted-${tc.label}`);
        expect(diag.code, tc.label).toBe('CYNEFIN_UNQUOTED_ITEM');
        expect(diag.line, tc.label).toBe(3);
        expect(diag.column, tc.label).toBeGreaterThanOrEqual(3);
        expect(diag.suggestion, tc.label).toBe(tc.expectedTry);
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }

      const shifted = [
        '---',
        'title: Unquoted Item Offset',
        '---',
        '%% Comment line 4',
        'cynefin-beta',
        '  complex',
        '    Microservices',
      ].join('\n');
      const eShifted = await parseAndDiagnose(shifted);
      const dShifted = assertValidDiagnostic(
        eShifted.diagnostic,
        shifted,
        'cynefin-unquoted-frontmatter'
      );
      expect(dShifted.code).toBe('CYNEFIN_UNQUOTED_ITEM');
      expect(dShifted.line).toBe(7);
      expect(dShifted.column).toBe(5);
      expect(dShifted.suggestion).toBe('    "Microservices"');
      await applySuggestionAndParse(shifted, dShifted.line, dShifted.suggestion);
    });

    it('diagnoses CYNEFIN_TRANSITION_SYNTAX across bad arrows, pipe labels, unquoted labels, empty labels, missing target, and trailing semicolon', async () => {
      const exactCases: readonly {
        label: string;
        line: string;
        expectedCol: number;
        expectedTry: string;
      }[] = [
        {
          label: 'single-dash-arrow',
          line: '  complex -> complicated',
          expectedCol: 11,
          expectedTry: '  complex --> complicated',
        },
        {
          label: 'thick-arrow',
          line: '  complex ==> complicated',
          expectedCol: 11,
          expectedTry: '  complex --> complicated',
        },
        {
          label: 'dotted-arrow',
          line: '  complex -.-> complicated',
          expectedCol: 11,
          expectedTry: '  complex --> complicated',
        },
        {
          label: 'trailing-semicolon',
          line: '  complex --> clear;',
          expectedCol: 20,
          expectedTry: '  complex --> clear',
        },
      ];

      for (const tc of exactCases) {
        const input = ['cynefin-beta', tc.line].join('\n');
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `cynefin-transition-${tc.label}`);
        expect(diag.code, tc.label).toBe('CYNEFIN_TRANSITION_SYNTAX');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, tc.label).toBe(tc.expectedTry);
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }

      const labelCases: readonly { label: string; line: string }[] = [
        { label: 'pipe-label', line: '  complex -->|Pattern| complicated' },
        { label: 'unquoted-label', line: '  complex --> complicated : Pattern' },
      ];
      for (const tc of labelCases) {
        const input = ['cynefin-beta', tc.line].join('\n');
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `cynefin-transition-${tc.label}`);
        expect(diag.code, tc.label).toBe('CYNEFIN_TRANSITION_SYNTAX');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.suggestion, tc.label).toMatch(/^ {2}complex --> complicated\s*:\s*"Pattern"$/);
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }

      const emptyLabel = ['cynefin-beta', '  complex --> complicated :'].join('\n');
      const eEmptyLabel = await parseAndDiagnose(emptyLabel);
      const dEmptyLabel = assertValidDiagnostic(
        eEmptyLabel.diagnostic,
        emptyLabel,
        'cynefin-transition-empty-label'
      );
      expect(dEmptyLabel.code).toBe('CYNEFIN_TRANSITION_SYNTAX');
      expect(dEmptyLabel.line).toBe(2);
      expect(dEmptyLabel.column).toBe(27);
      expect(dEmptyLabel.suggestion).toBe('  complex --> complicated');
      await applySuggestionAndParse(emptyLabel, dEmptyLabel.line, dEmptyLabel.suggestion);

      const missingTarget = ['cynefin-beta', '  complex -->'].join('\n');
      const eMissingTarget = await parseAndDiagnose(missingTarget);
      const dMissingTarget = assertValidDiagnostic(
        eMissingTarget.diagnostic,
        missingTarget,
        'cynefin-transition-missing-target'
      );
      expect(dMissingTarget.code).toBe('CYNEFIN_TRANSITION_SYNTAX');
      expect(dMissingTarget.line).toBe(2);
      expect(dMissingTarget.column).toBe(11);
      expect(dMissingTarget.suggestion).toBeUndefined();
    });

    it('diagnoses CYNEFIN_UNCLOSED_STRING on items and transition labels with live-verified Try:', async () => {
      const unclosedItem = ['cynefin-beta', 'complex', '  "Investigate root cause'].join('\n');
      const eItem = await parseAndDiagnose(unclosedItem);
      const dItem = assertValidDiagnostic(eItem.diagnostic, unclosedItem, 'cynefin-unclosed-item');
      expect(dItem.code).toBe('CYNEFIN_UNCLOSED_STRING');
      expect(dItem.line).toBe(3);
      expect(dItem.column).toBe(3);
      expect(dItem.suggestion).toBe('  "Investigate root cause"');
      await applySuggestionAndParse(unclosedItem, dItem.line, dItem.suggestion);

      const unclosedLabel = ['cynefin-beta', 'complex --> clear : "Done'].join('\n');
      const eLabel = await parseAndDiagnose(unclosedLabel);
      const dLabel = assertValidDiagnostic(
        eLabel.diagnostic,
        unclosedLabel,
        'cynefin-unclosed-transition-label'
      );
      expect(dLabel.code).toBe('CYNEFIN_UNCLOSED_STRING');
      expect(dLabel.line).toBe(2);
      expect(dLabel.column).toBe(21);
      expect(dLabel.suggestion).toBe('complex --> clear : "Done"');
      await applySuggestionAndParse(unclosedLabel, dLabel.line, dLabel.suggestion);
    });

    it('diagnoses CYNEFIN_ORPHAN_ITEM before any domain block listing all 5 domains with Try: omitted', async () => {
      const orphan = ['cynefin-beta', '  "Orphan"'].join('\n');
      const err = await parseAndDiagnose(orphan);
      const diag = assertValidDiagnostic(err.diagnostic, orphan, 'cynefin-orphan-item');
      expect(diag.code).toBe('CYNEFIN_ORPHAN_ITEM');
      expect(diag.line).toBe(2);
      expect(diag.column).toBe(3);
      for (const domain of ['complex', 'complicated', 'clear', 'chaotic', 'confusion']) {
        expect(diag.hint, `hint should list ${domain}`).toContain(domain);
      }
      expect(diag.suggestion).toBeUndefined();
    });

    it('diagnoses CYNEFIN_BLOCK_SYNTAX across braces, stray end, subgraph, title colon, unclosed accDescr, and trailing semicolon', async () => {
      const bracedPair = ['cynefin-beta', 'complex {', '  "Probe"', '}'].join('\n');
      const eBracedPair = await parseAndDiagnose(bracedPair);
      const dBracedPair = assertValidDiagnostic(
        eBracedPair.diagnostic,
        bracedPair,
        'cynefin-block-braced-pair'
      );
      expect(dBracedPair.code).toBe('CYNEFIN_BLOCK_SYNTAX');
      expect(dBracedPair.line).toBe(2);
      expect(dBracedPair.column).toBe(9);
      expect(dBracedPair.suggestion).toBeUndefined();

      const openBraceOnly = ['cynefin-beta', 'complex {', '  "Probe"'].join('\n');
      const eOpenBrace = await parseAndDiagnose(openBraceOnly);
      const dOpenBrace = assertValidDiagnostic(
        eOpenBrace.diagnostic,
        openBraceOnly,
        'cynefin-block-open-brace'
      );
      expect(dOpenBrace.code).toBe('CYNEFIN_BLOCK_SYNTAX');
      expect(dOpenBrace.line).toBe(2);
      expect(dOpenBrace.column).toBe(9);
      expect(dOpenBrace.suggestion).toBe('complex');
      await applySuggestionAndParse(openBraceOnly, dOpenBrace.line, dOpenBrace.suggestion);

      const strayCloseBrace = ['cynefin-beta', 'complex', '  "Probe"', '}'].join('\n');
      const eStrayBrace = await parseAndDiagnose(strayCloseBrace);
      const dStrayBrace = assertValidDiagnostic(
        eStrayBrace.diagnostic,
        strayCloseBrace,
        'cynefin-block-stray-brace'
      );
      expect(dStrayBrace.code).toBe('CYNEFIN_BLOCK_SYNTAX');
      expect(dStrayBrace.line).toBe(4);
      expect(dStrayBrace.column).toBe(1);
      expect(dStrayBrace.suggestion).toBeUndefined();

      const strayEnd = ['cynefin-beta', 'complex', '  "Probe"', 'end'].join('\n');
      const eStrayEnd = await parseAndDiagnose(strayEnd);
      const dStrayEnd = assertValidDiagnostic(
        eStrayEnd.diagnostic,
        strayEnd,
        'cynefin-block-stray-end'
      );
      expect(dStrayEnd.code).toBe('CYNEFIN_BLOCK_SYNTAX');
      expect(dStrayEnd.line).toBe(4);
      expect(dStrayEnd.column).toBe(1);
      expect(dStrayEnd.suggestion).toBeUndefined();

      const subgraphInput = [
        'cynefin-beta',
        'subgraph Research',
        '  complex',
        '    "Probe"',
        'end',
      ].join('\n');
      const eSubgraph = await parseAndDiagnose(subgraphInput);
      const dSubgraph = assertValidDiagnostic(
        eSubgraph.diagnostic,
        subgraphInput,
        'cynefin-block-subgraph'
      );
      expect(dSubgraph.code).toBe('CYNEFIN_BLOCK_SYNTAX');
      expect(dSubgraph.line).toBe(2);
      expect(dSubgraph.column).toBe(1);
      expect(dSubgraph.suggestion).toBeUndefined();

      const titleColon = ['cynefin-beta', 'title: Cynefin Map', 'complex', '  "Probe"'].join('\n');
      const eTitleColon = await parseAndDiagnose(titleColon);
      const dTitleColon = assertValidDiagnostic(
        eTitleColon.diagnostic,
        titleColon,
        'cynefin-block-title-colon'
      );
      expect(dTitleColon.code).toBe('CYNEFIN_BLOCK_SYNTAX');
      expect(dTitleColon.line).toBe(2);
      expect(dTitleColon.column).toBe(6);
      expect(dTitleColon.suggestion).toBe('title Cynefin Map');
      await applySuggestionAndParse(titleColon, dTitleColon.line, dTitleColon.suggestion);

      const unclosedAccDescr = ['cynefin-beta', 'accDescr {', '  Unclosed description'].join('\n');
      const eAccDescr = await parseAndDiagnose(unclosedAccDescr);
      const dAccDescr = assertValidDiagnostic(
        eAccDescr.diagnostic,
        unclosedAccDescr,
        'cynefin-block-unclosed-accdescr'
      );
      expect(dAccDescr.code).toBe('CYNEFIN_BLOCK_SYNTAX');
      expect(dAccDescr.line).toBe(2);
      expect(dAccDescr.column).toBe(10);
      expect(dAccDescr.suggestion).toBeUndefined();

      const trailingSemi = ['cynefin-beta', 'complex', '  "Item";'].join('\n');
      const eSemi = await parseAndDiagnose(trailingSemi);
      const dSemi = assertValidDiagnostic(
        eSemi.diagnostic,
        trailingSemi,
        'cynefin-block-trailing-semicolon'
      );
      expect(dSemi.code).toBe('CYNEFIN_BLOCK_SYNTAX');
      expect(dSemi.line).toBe(3);
      expect(dSemi.column).toBe(9);
      expect(dSemi.suggestion).toBe('  "Item"');
      await applySuggestionAndParse(trailingSemi, dSemi.line, dSemi.suggestion);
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
          label: 'domain-fullwidth-colon',
          input: ['cynefin-beta', '  complex：', '    "复杂域：探索（2026）"'].join('\n'),
          expectedLine: 2,
          expectedCol: 10,
          expectedVisualCol: 10,
          expectedTryPattern: /^ {2}complex$/,
        },
        {
          label: 'transition-fullwidth-arrow',
          input: ['cynefin-beta', '  title 赛尼芬框架（2026）：流转', '  complex ——> clear'].join(
            '\n'
          ),
          expectedLine: 3,
          expectedCol: 11,
          expectedVisualCol: 11,
          expectedTryPattern: /^ {2}complex --> clear$/,
        },
        {
          label: 'transition-fullwidth-colon',
          input: ['cynefin-beta', '  complex --> clear："流转（阶段一）"'].join('\n'),
          expectedLine: 2,
          expectedCol: 20,
          expectedVisualCol: 20,
          expectedTryPattern: /^ {2}complex --> clear\s*:\s*"流转（阶段一）"$/,
        },
        {
          label: 'curly-quotes-preserve-inner-cjk',
          input: ['cynefin-beta', '  complex', '    “探索（2026）：灰度”'].join('\n'),
          expectedLine: 3,
          expectedCol: 5,
          expectedVisualCol: 5,
          expectedTryPattern: /^ {4}"探索（2026）：灰度"$/,
        },
        {
          label: 'ideographic-space-after-domain',
          input: ['cynefin-beta', '  complex\u3000"探索"'].join('\n'),
          expectedLine: 2,
          expectedCol: 10,
          expectedVisualCol: 10,
          expectedTryPattern: /^ {2}complex "探索"$/,
        },
        {
          label: 'cjk-item-trailing-fullwidth-semicolon-visual-shift',
          input: [
            'cynefin-beta',
            '  title 赛尼芬（2026）：完整视图',
            '  complex',
            '    "探索"；',
          ].join('\n'),
          expectedLine: 4,
          expectedCol: 9,
          expectedVisualCol: 11,
          expectedTryPattern: /^ {4}"探索"$/,
        },
        {
          label: 'cjk-item-ideographic-space-visual-shift',
          input: ['cynefin-beta', '  complex "探索"\u3000"灰度"'].join('\n'),
          expectedLine: 2,
          expectedCol: 15,
          expectedVisualCol: 17,
          expectedTryPattern: /^ {2}complex "探索" "灰度"$/,
        },
      ];

      for (const tc of fwCases) {
        const err = await parseAndDiagnose(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `cynefin-cjk-${tc.label}`);
        expect(diag.code, tc.label).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line, tc.label).toBe(tc.expectedLine);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.visualColumn, tc.label).toBe(tc.expectedVisualCol);
        expect(diag.pointer.indexOf('^'), tc.label).toBe(tc.expectedVisualCol - 1);
        expect(diag.suggestion, tc.label).toMatch(tc.expectedTryPattern);
        await applySuggestionAndParse(tc.input, diag.line, diag.suggestion);
      }
    });

    it('maintains zero false positives on valid CJK title, comments, and quoted strings when a structural error occurs nearby', async () => {
      const input = [
        'cynefin-beta',
        '  title 赛尼芬框架（2026）：演进分析',
        '  %% 注释：中文全角标点（合法）',
        '  complex:',
        '    "复杂域：探索（2026），灰度发布；状态"',
      ].join('\n');

      const err = await parseAndDiagnose(input);
      const diag = assertValidDiagnostic(err.diagnostic, input, 'cynefin-cjk-zero-fp');
      expect(diag.code).toBe('CYNEFIN_DOMAIN_COLON');
      expect(diag.code).not.toBe('FULLWIDTH_PUNCTUATION');
      expect(diag.line).toBe(4);
      expect(diag.column).toBe(10);
      expect(diag.suggestion).toBe('  complex');
      await applySuggestionAndParse(input, diag.line, diag.suggestion);
    });
  });

  describe('5. D-011 Verbatim Preservation & Adversarial O(N)/O(L) DoS Stress', () => {
    it('preserves native MermaidParseError fields verbatim with and without YAML frontmatter, plus verbatim UnknownDiagramError', async () => {
      const bare = ['cynefin-beta', '  complex:', '    "Probe"'].join('\n');
      const withFm = [
        '---',
        'title: Cynefin D-011 Lock',
        '---',
        '%% Comment line 4',
        'cynefin-beta',
        '  complex:',
        '    "Probe"',
      ].join('\n');

      const bareErr = await parseAndDiagnose(bare);
      const fmErr = await parseAndDiagnose(withFm);

      expect(bareErr.message).toMatch(/^Parsing failed:/);
      expect(fmErr.message).toBe(bareErr.message);
      expect(bareErr.result).toBeDefined();
      expect(fmErr.result).toBeDefined();

      const bareDiag = assertValidDiagnostic(bareErr.diagnostic, bare, 'cynefin-d011-bare');
      const fmDiag = assertValidDiagnostic(fmErr.diagnostic, withFm, 'cynefin-d011-frontmatter');
      expect(bareDiag.code).toBe('CYNEFIN_DOMAIN_COLON');
      expect(bareDiag.line).toBe(2);
      expect(fmDiag.code).toBe('CYNEFIN_DOMAIN_COLON');
      expect(fmDiag.line).toBe(6);
      expect(fmDiag.suggestion).toBe('  complex');
      await applySuggestionAndParse(withFm, fmDiag.line, fmDiag.suggestion);

      const unknownInput = ['cynefin', 'complex', '  "Probe"'].join('\n');
      const unknownErr = await parseAndDiagnose(unknownInput);
      expect(unknownErr.name).toBe('UnknownDiagramError');
      expect(unknownErr.message).toMatch(/no diagram type detected/i);
      const unknownDiag = assertValidDiagnostic(
        unknownErr.diagnostic,
        unknownInput,
        'cynefin-d011-unknown'
      );
      expect(unknownDiag.code).toBe('CYNEFIN_HEADER_SYNTAX');
      expect(unknownDiag.suggestion).toBe('cynefin-beta');
      await applySuggestionAndParse(unknownInput, unknownDiag.line, unknownDiag.suggestion);
    });

    it('processes 6,000+ line valid CJK and invalid Cynefin diagrams (incl. P0-1 fullwidth gate) in < 150ms each without stack overflow', () => {
      // Warm up JIT once
      buildErrorDiagnostic(
        new Error('Parsing failed:  Parse error on line 2, column 8: unexpected'),
        'cynefin-beta\ncomplex:\n  "Probe"',
        { diagramType: 'cynefin' }
      );

      const sixThousandCjkItems = '  "复杂域：探索（2026），灰度发布"\n'.repeat(6_000);
      const probes: readonly {
        name: string;
        input: string;
        rawError: string;
        expectedCode: string | undefined;
        expectedLine: number;
      }[] = [
        {
          name: '6,002-line valid CJK Cynefin fallback (O(1) fullwidth zero-FP)',
          input: `cynefin-beta\ncomplex\n${sixThousandCjkItems}`,
          rawError: 'Parsing failed:  Parse error on line 2, column 1: unexpected',
          expectedCode: undefined,
          expectedLine: 2,
        },
        {
          name: '6,003-line invalid domain on line 2',
          input: `cynefin-beta\nobvious\n${sixThousandCjkItems}`,
          rawError: 'Parsing failed:  Parse error on line 2, column 1: unexpected',
          expectedCode: 'CYNEFIN_INVALID_DOMAIN',
          expectedLine: 2,
        },
        {
          name: '6,003-line CJK fullwidth semicolon at tail (P0-1 O(1) firstError gate)',
          input: `cynefin-beta\ncomplex\n${sixThousandCjkItems}  "探索"；`,
          rawError: 'Parsing failed:  Parse error on line 6003, column 7: unexpected',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedLine: 6_003,
        },
        {
          name: '6,003-line unquoted item at tail',
          input: `cynefin-beta\ncomplex\n${sixThousandCjkItems}  Microservices`,
          rawError: 'Parsing failed:  Parse error on line 6003, column 3: unexpected',
          expectedCode: 'CYNEFIN_UNQUOTED_ITEM',
          expectedLine: 6_003,
        },
      ];

      for (const probe of probes) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error(probe.rawError), probe.input, {
          diagramType: 'cynefin',
        });
        const elapsedMs = performance.now() - t0;

        expect(diag.code, probe.name).toBe(probe.expectedCode);
        expect(diag.line, probe.name).toBe(probe.expectedLine);
        expect((diag.hint ?? '').length, `${probe.name} bounded hint`).toBeLessThanOrEqual(400);
        expect(diag.suggestion, `${probe.name} (>2000 lines) must omit Try:`).toBeUndefined();
        expect(elapsedMs, `${probe.name} took ${elapsedMs.toFixed(1)}ms`).toBeLessThan(150);
      }
    });

    it('processes 45KB+ single-line floods (unquoted item, unclosed string, CJK fullwidth arrow/space, header tail, dash/equals) in < 150ms each', () => {
      const probes: readonly {
        name: string;
        input: string;
        rawError: string;
        expectedCode: string;
        expectedLine: number;
        expectedSuggestion?: string;
      }[] = [
        {
          name: '45KB unquoted item',
          input: `cynefin-beta\ncomplex\n  ${'ItemWord '.repeat(5_000)}`,
          rawError: 'Parsing failed:  Parse error on line 3, column 3: unexpected',
          expectedCode: 'CYNEFIN_UNQUOTED_ITEM',
          expectedLine: 3,
        },
        {
          name: '45KB unclosed string',
          input: `cynefin-beta\ncomplex\n  "${'A'.repeat(45_000)}`,
          rawError: 'Parsing failed:  Lexer error on line 3, column 3: unexpected',
          expectedCode: 'CYNEFIN_UNCLOSED_STRING',
          expectedLine: 3,
        },
        {
          name: '45KB CJK fullwidth arrow flood',
          input: `cynefin-beta\ncomplex ${'——>'.repeat(15_000)} clear`,
          rawError: 'Parsing failed:  Lexer error on line 2, column 9: unexpected',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedLine: 2,
        },
        {
          name: '45KB CJK ideographic space flood',
          input: `cynefin-beta\ncomplex${'\u3000'.repeat(45_000)}"探索"`,
          rawError: 'Parsing failed:  Lexer error on line 2, column 8: unexpected',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedLine: 2,
        },
        {
          name: '45KB invalid header tail',
          input: `cynefin-beta:${'x'.repeat(45_000)}\ncomplex\n  "A"`,
          rawError: 'Parsing failed:  Parse error on line 1, column 14: unexpected',
          expectedCode: 'CYNEFIN_HEADER_SYNTAX',
          expectedLine: 1,
          expectedSuggestion: 'cynefin-beta',
        },
        {
          name: '45KB dash arrow flood',
          input: `cynefin-beta\ncomplex ${'-'.repeat(45_000)}> clear`,
          rawError: 'Parsing failed:  Lexer error on line 2, column 9: unexpected',
          expectedCode: 'CYNEFIN_TRANSITION_SYNTAX',
          expectedLine: 2,
          expectedSuggestion: 'complex --> clear',
        },
        {
          name: '45KB equals arrow flood',
          input: `cynefin-beta\ncomplex ${'='.repeat(45_000)}> clear`,
          rawError: 'Parsing failed:  Lexer error on line 2, column 9: unexpected',
          expectedCode: 'CYNEFIN_TRANSITION_SYNTAX',
          expectedLine: 2,
          expectedSuggestion: 'complex --> clear',
        },
        {
          name: 'single-line directive + 10,000 repeated complex words O(L) zero-slice guard',
          input: `cynefin-beta\n${'%%{a}%%'.repeat(1_000)}${'complex '.repeat(10_000)}complex:`,
          rawError: 'Parsing failed:  Parse error on line 2, column 87008: unexpected',
          expectedCode: 'CYNEFIN_DOMAIN_COLON',
          expectedLine: 2,
        },
        {
          name: '6,000-line post-error fullwidth arrow flood fail-fast firstError guard',
          input: `cynefin-beta\ncomplex:\n${'  complex ——> clear\n'.repeat(6_000)}`,
          rawError: 'Parsing failed:  Parse error on line 2, column 8: unexpected',
          expectedCode: 'CYNEFIN_DOMAIN_COLON',
          expectedLine: 2,
        },
      ];

      for (const probe of probes) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error(probe.rawError), probe.input, {
          diagramType: 'cynefin',
        });
        const elapsedMs = performance.now() - t0;

        expect(diag.code, probe.name).toBe(probe.expectedCode);
        expect(diag.line, probe.name).toBe(probe.expectedLine);
        expect((diag.hint ?? '').length, `${probe.name} bounded hint`).toBeLessThanOrEqual(400);
        if (probe.expectedSuggestion !== undefined) {
          expect(diag.suggestion, `${probe.name} bounded Try:`).toBe(probe.expectedSuggestion);
          expect(
            (diag.suggestion ?? '').length,
            `${probe.name} Try: must stay <= 200 chars`
          ).toBeLessThanOrEqual(200);
        } else {
          expect(diag.suggestion, `${probe.name} must omit oversized Try:`).toBeUndefined();
        }
        expect(elapsedMs, `${probe.name} took ${elapsedMs.toFixed(1)}ms`).toBeLessThan(150);
      }
    });
  });
});
