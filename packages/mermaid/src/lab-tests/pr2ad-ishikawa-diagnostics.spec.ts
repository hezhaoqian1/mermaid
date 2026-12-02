// cspell:ignore fullwidth ishikawa ishikawas ishikwa ishikari fishbone fishbones herringbone herringbones
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import type { DiagnosticError, MermaidErrorDiagnostic } from '../errorDiagnostics.js';
import { buildErrorDiagnostic, isIshikawaDiagram } from '../errorDiagnostics.js';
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

type IshikawaDiagnosticError = DiagnosticError & {
  str?: unknown;
  hash?: JisonHashLike;
};

async function captureParseError(input: string): Promise<IshikawaDiagnosticError> {
  try {
    await mermaidAPI.parse(input);
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(TypeError);
    return error as IshikawaDiagnosticError;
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
    `Fixed ishikawa diagram should parse cleanly:\n${patched}`
  ).resolves.toBeTruthy();
}

describe('PR #2AD Ishikawa (`ishikawa` / `ishikawa-beta`) Diagnostics & Adversarial Stress Suite', () => {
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

  describe('1. Valid Ishikawa Zero-FP & Diagram Detection', () => {
    it('parses valid ishikawa / ishikawa-beta diagrams including CJK fullwidth punctuation, case-insensitive headers, directives, comments, and blank lines', async () => {
      const validDiagrams: readonly { label: string; input: string }[] = [
        {
          label: 'cjk-deep-hierarchy-beta',
          input: [
            'ishikawa-beta',
            '产品缺陷',
            '    人（操作员）：技能不足',
            '        新员工培训不足，考核缺失',
            '    机：设备老化、精度下降',
            '        主轴磨损（超期服役）',
            '    法：SOP缺失？',
          ].join('\n'),
        },
        {
          label: 'ishikawa-no-trailing-newline',
          input: ['ishikawa', 'Blurry Photo', '    Hardware', '        Dirty Lens'].join('\n'),
        },
        {
          label: 'uppercase-ishikawa-beta-header',
          input: [
            'ISHIKAWA-BETA',
            'Late Delivery',
            '    Logistics',
            '        Route Congestion',
          ].join('\n'),
        },
        {
          label: 'mixed-case-ishikawa-header',
          input: ['Ishikawa', 'Service Outage', '    Database', '        Lock Contention'].join(
            '\n'
          ),
        },
        {
          label: 'leading-single-line-directive',
          input: [
            "%%{init: {'theme': 'forest'}}%%",
            'ishikawa-beta',
            'Root Effect',
            '    Cause A',
          ].join('\n'),
        },
        {
          label: 'leading-multiline-directive',
          input: [
            '%%{init: {',
            "  'theme': 'neutral'",
            '}}%%',
            'ishikawa-beta',
            'Root Effect',
            '    Cause A',
          ].join('\n'),
        },
        {
          label: 'comments-and-blank-lines-between-nodes',
          input: [
            '%% Top comment',
            'ishikawa-beta',
            'Root Effect',
            '%% Mid comment',
            '',
            '    Category A',
            '        Sub-cause 1',
            '',
            '    Category B',
          ].join('\n'),
        },
      ];

      for (const tc of validDiagrams) {
        await expect(mermaidAPI.parse(tc.input), tc.label).resolves.toBeTruthy();
      }
    });

    it('identifies ishikawa diagram types and header fallbacks while excluding non-ishikawa words and error states', () => {
      expect(isIshikawaDiagram('ishikawa')).toBe(true);
      expect(isIshikawaDiagram('ishikawa-beta')).toBe(true);
      expect(isIshikawaDiagram('  ISHIKAWA-BETA  ')).toBe(true);
      expect(isIshikawaDiagram(undefined, 'ishikawa-beta')).toBe(true);
      expect(isIshikawaDiagram('', '  ISHIKAWA')).toBe(true);
      expect(isIshikawaDiagram(undefined, 'fishbone diagram')).toBe(true);
      expect(isIshikawaDiagram(undefined, 'cause & effect')).toBe(true);
      expect(isIshikawaDiagram(undefined, '%%{init: {}}%% ishikawa-beta')).toBe(true);

      expect(isIshikawaDiagram('error', 'ishikawa-beta')).toBe(false);
      expect(isIshikawaDiagram('flowchart', 'ishikawa-beta')).toBe(false);
      expect(isIshikawaDiagram(undefined, 'flowchart TD')).toBe(false);
      expect(isIshikawaDiagram(undefined, 'fish')).toBe(false);
      expect(isIshikawaDiagram(undefined, 'fishing')).toBe(false);
      expect(isIshikawaDiagram(undefined, 'herring')).toBe(false);
      expect(isIshikawaDiagram(undefined, 'cause')).toBe(false);
      expect(isIshikawaDiagram(undefined, 'effect')).toBe(false);
      expect(isIshikawaDiagram(undefined, 'ishikari')).toBe(false);
    });

    it('never false-positives ISHIKAWA_HEADER_SYNTAX or suggests ishikawa on ordinary English/proper words', async () => {
      const excludedWords = ['fish', 'fishing', 'herring', 'cause', 'effect', 'ishikari'];
      for (const word of excludedWords) {
        const input = `${word}\nRoot Effect\n    Cause A`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `ish-excl-${word}`);
        expect(diag.code, word).not.toBe('ISHIKAWA_HEADER_SYNTAX');
        expect(diag.suggestion ?? '', word).not.toMatch(/ishikawa/i);
        expect(diag.hint ?? '', word).not.toMatch(/ishikawa/i);
      }
    });
  });

  describe('2. Header Aliases, Typos, Fullwidth Headers & 0% TRY_FAIL Multi-Defect Omission', () => {
    const validBody = ['Root Effect', '    People', '        Training Gap'].join('\n');

    it('diagnoses ISHIKAWA_HEADER_SYNTAX across single-token and spaced aliases with live-verified Try:', async () => {
      const aliasHeaders = [
        'fishbone',
        'fishbone-beta',
        'fishbone diagram',
        'fishboneDiagram',
        'herringbone',
        'herringbone diagram',
        'cause-effect',
        'cause and effect diagram',
        'ishikawaDiagram',
        'ishikawa_beta',
      ];

      for (const hdr of aliasHeaders) {
        const input = `${hdr}\n${validBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `ish-alias-${hdr}`);
        expect(diag.code, hdr).toBe('ISHIKAWA_HEADER_SYNTAX');
        expect(diag.line, hdr).toBe(1);
        expect(diag.column, hdr).toBe(1);
        expect(diag.suggestion, hdr).toBe('ishikawa-beta');
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses UNKNOWN_DIAGRAM_TYPO on near-miss ishikawa headers with live-verified Try:', async () => {
      const typoCases: readonly [string, string][] = [
        ['ishikwa-beta', 'ishikawa-beta'],
        ['ishikwa', 'ishikawa'],
      ];

      for (const [hdr, expectedTry] of typoCases) {
        const input = `${hdr}\n${validBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `ish-typo-${hdr}`);
        expect(diag.code, hdr).toBe('UNKNOWN_DIAGRAM_TYPO');
        expect(diag.line, hdr).toBe(1);
        expect(diag.column, hdr).toBe(1);
        expect(diag.suggestion, hdr).toBe(expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses FULLWIDTH_PUNCTUATION on rejected fullwidth ishikawa/fishbone headers at exact raw columns with live-verified Try:', async () => {
      const fwCases: readonly {
        label: string;
        hdr: string;
        expectedCol: number;
        expectedTry: string;
      }[] = [
        {
          label: 'fw-ishikawa-beta',
          hdr: 'ｉｓｈｉｋａｗａ-beta',
          expectedCol: 1,
          expectedTry: 'ishikawa-beta',
        },
        {
          label: 'fw-ishikawa',
          hdr: 'ｉｓｈｉｋａｗａ',
          expectedCol: 1,
          expectedTry: 'ishikawa',
        },
        {
          label: 'mixed-fw-ishikawa-beta',
          hdr: 'ishikawａ-beta',
          expectedCol: 8,
          expectedTry: 'ishikawa-beta',
        },
        {
          label: 'fw-fishbone',
          hdr: 'ｆｉｓｈｂｏｎｅ',
          expectedCol: 1,
          expectedTry: 'ishikawa-beta',
        },
        {
          label: 'fw-dash-fishbone-beta',
          hdr: 'fishbone－beta',
          expectedCol: 9,
          expectedTry: 'ishikawa-beta',
        },
        {
          label: 'fw-colon-fishbone',
          hdr: 'fishbone：',
          expectedCol: 9,
          expectedTry: 'ishikawa-beta',
        },
      ];

      for (const tc of fwCases) {
        const input = `${tc.hdr}\n${validBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `ish-fw-${tc.label}`);
        expect(diag.code, tc.label).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line, tc.label).toBe(1);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, tc.label).toBe(tc.expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }
    });

    it('omits header Try: when fixing the header alone would still leave the diagram unparseable (0% TRY_FAIL)', async () => {
      const unfixableHeaderCases: readonly {
        label: string;
        input: string;
        expectedCode: string;
      }[] = [
        {
          label: 'fishbone-with-blank-line',
          input: 'fishbone\n\nRoot',
          expectedCode: 'ISHIKAWA_HEADER_SYNTAX',
        },
        {
          label: 'empty-fishbone',
          input: 'fishbone',
          expectedCode: 'ISHIKAWA_HEADER_SYNTAX',
        },
        {
          label: 'typo-with-blank-line',
          input: 'ishikwa-beta\n\nRoot',
          expectedCode: 'UNKNOWN_DIAGRAM_TYPO',
        },
        {
          label: 'fw-header-with-blank-line',
          input: 'ｉｓｈｉｋａｗａ-beta\n\nRoot',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
        },
      ];

      for (const tc of unfixableHeaderCases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `ish-omit-${tc.label}`);
        expect(diag.code, tc.label).toBe(tc.expectedCode);
        expect(diag.line, tc.label).toBe(1);
        expect(diag.suggestion, `${tc.label} must omit unsafe Try:`).toBeUndefined();
      }
    });
  });

  describe('3. Body & Structural Mistakes (Live Parity + CJK Zero-FP)', () => {
    it('diagnoses ISHIKAWA_HEADER_TRAILING_SPACE for ASCII spaces, fullwidth ideographic space, and inline directive gap with live-verified Try:', async () => {
      const cases: readonly {
        label: string;
        input: string;
        expectedCol: number;
        expectedTry: string;
      }[] = [
        {
          label: 'trailing-ascii-spaces',
          input: 'ishikawa-beta   \nRoot\n    Cause A',
          expectedCol: 14,
          expectedTry: 'ishikawa-beta',
        },
        {
          label: 'trailing-ideographic-space',
          input: 'ishikawa-beta\u3000\nRoot\n    Cause A',
          expectedCol: 14,
          expectedTry: 'ishikawa-beta',
        },
        {
          label: 'space-before-inline-directive',
          input: "ishikawa-beta %%{init: {'theme': 'forest'}}%%\nRoot\n    Cause A",
          expectedCol: 14,
          expectedTry: "ishikawa-beta%%{init: {'theme': 'forest'}}%%",
        },
      ];

      for (const tc of cases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `ish-hdr-ws-${tc.label}`);
        expect(diag.code, tc.label).toBe('ISHIKAWA_HEADER_TRAILING_SPACE');
        expect(diag.line, tc.label).toBe(1);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, tc.label).toBe(tc.expectedTry);
        await applySuggestionAndVerify(tc.input, diag.line, diag.suggestion);
      }

      const multilineDirHeader = [
        '%%{init: {',
        "  'theme': 'dark'",
        '}}%% ishikawa-beta   ',
        'Root',
        '    Cause A',
      ].join('\n');
      const eMulti = await captureParseError(multilineDirHeader);
      const dMulti = assertValidDiagnostic(
        eMulti.diagnostic,
        multilineDirHeader,
        'ish-hdr-ws-multiline-dir'
      );
      expect(dMulti.code).toBe('ISHIKAWA_HEADER_TRAILING_SPACE');
      expect(dMulti.line).toBe(3);
      expect(dMulti.column).toBe(19);
      expect(dMulti.suggestion).toBe('}}%% ishikawa-beta');
      await applySuggestionAndVerify(multilineDirHeader, dMulti.line, dMulti.suggestion);
    });

    it('diagnoses ISHIKAWA_BLANK_LINE_AFTER_HEADER for blank, spaces-only, directive-only, and frontmatter-shifted lines (Try: omitted)', async () => {
      const cases: readonly {
        label: string;
        input: string;
        expectedLine: number;
        expectDirectiveHint?: boolean;
      }[] = [
        {
          label: 'blank-line',
          input: 'ishikawa-beta\n\nRoot\n    Cause A',
          expectedLine: 2,
        },
        {
          label: 'spaces-only-line',
          input: 'ishikawa-beta\n    \nRoot\n    Cause A',
          expectedLine: 2,
        },
        {
          label: 'directive-only-line',
          input: "ishikawa-beta\n%%{init: {'theme': 'neutral'}}%%\nRoot\n    Cause A",
          expectedLine: 2,
          expectDirectiveHint: true,
        },
        {
          label: 'frontmatter-and-comment-shifted',
          input: [
            '---',
            'title: Root Cause Analysis',
            '---',
            '%% Comment line 4',
            'ishikawa-beta',
            '',
            'Root Effect',
            '    Cause A',
          ].join('\n'),
          expectedLine: 6,
        },
      ];

      for (const tc of cases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `ish-blank-${tc.label}`);
        expect(diag.code, tc.label).toBe('ISHIKAWA_BLANK_LINE_AFTER_HEADER');
        expect(diag.line, tc.label).toBe(tc.expectedLine);
        expect(diag.column, tc.label).toBe(1);
        if (tc.expectDirectiveHint) {
          expect(diag.hint, tc.label).toContain('%%{...}%%');
        }
        expect(diag.suggestion, tc.label).toBeUndefined();
      }
    });

    it('diagnoses ISHIKAWA_EMPTY_DIAGRAM when no root effect or cause nodes follow the header (Try: omitted)', async () => {
      // Live parity: `ishikawa-beta\n%% only comment` actually parses validly because
      // `cleanupComments` preserves the `\n` before the stripped comment and `Diagram.fromText`
      // appends `\n`, forming `ishikawa-beta\n\n` (`ISHIKAWA SPACELINE EOF`).
      await expect(mermaidAPI.parse('ishikawa-beta\n%% only comment')).resolves.toBeTruthy();

      const emptyCases: readonly { label: string; input: string; expectedLine: number }[] = [
        { label: 'bare-ishikawa-beta', input: 'ishikawa-beta', expectedLine: 1 },
        { label: 'bare-ishikawa', input: 'ishikawa', expectedLine: 1 },
        {
          label: 'leading-comment-then-bare-header',
          input: '%% lead comment\nishikawa-beta',
          expectedLine: 2,
        },
        {
          label: 'frontmatter-then-bare-header',
          input: '---\ntitle: Fishbone\n---\nishikawa-beta',
          expectedLine: 4,
        },
      ];

      for (const tc of emptyCases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `ish-empty-${tc.label}`);
        expect(diag.code, tc.label).toBe('ISHIKAWA_EMPTY_DIAGRAM');
        expect(diag.line, tc.label).toBe(tc.expectedLine);
        expect(diag.column, tc.label).toBe(1);
        expect(diag.suggestion, tc.label).toBeUndefined();
      }
    });

    it('diagnoses ISHIKAWA_RESERVED_KEYWORD_NODE with indent-preserving Try: for body labels and omits Try: for duplicate headers', async () => {
      const asciiNode = ['ishikawa-beta', 'Root Effect', '    Ishikawa method'].join('\n');
      const eAscii = await captureParseError(asciiNode);
      const dAscii = assertValidDiagnostic(eAscii.diagnostic, asciiNode, 'ish-res-ascii-body');
      expect(dAscii.code).toBe('ISHIKAWA_RESERVED_KEYWORD_NODE');
      expect(dAscii.line).toBe(3);
      expect(dAscii.column).toBe(5);
      expect(dAscii.suggestion).toBe('    "Ishikawa method"');
      await applySuggestionAndVerify(asciiNode, dAscii.line, dAscii.suggestion);

      const cjkNode = [
        'ishikawa-beta',
        '产品缺陷',
        '    方法（流程）',
        '        Ishikawa方法：根因复盘',
      ].join('\n');
      const eCjk = await captureParseError(cjkNode);
      const dCjk = assertValidDiagnostic(eCjk.diagnostic, cjkNode, 'ish-res-cjk-body');
      expect(dCjk.code).toBe('ISHIKAWA_RESERVED_KEYWORD_NODE');
      expect(dCjk.code).not.toBe('FULLWIDTH_PUNCTUATION');
      expect(dCjk.line).toBe(4);
      expect(dCjk.column).toBe(9);
      expect(dCjk.suggestion).toBe('        "Ishikawa方法：根因复盘"');
      await applySuggestionAndVerify(cjkNode, dCjk.line, dCjk.suggestion);

      const dupOnHeader = ['ishikawa-beta ishikawa-beta', 'Root Effect'].join('\n');
      const eDupHdr = await captureParseError(dupOnHeader);
      const dDupHdr = assertValidDiagnostic(eDupHdr.diagnostic, dupOnHeader, 'ish-res-dup-hdr');
      expect(dDupHdr.code).toBe('ISHIKAWA_RESERVED_KEYWORD_NODE');
      expect(dDupHdr.line).toBe(1);
      expect(dDupHdr.column).toBe(15);
      expect(dDupHdr.suggestion).toBeUndefined();

      const dupInBody = ['ishikawa-beta', 'Root Effect', 'ishikawa-beta'].join('\n');
      const eDupBody = await captureParseError(dupInBody);
      const dDupBody = assertValidDiagnostic(eDupBody.diagnostic, dupInBody, 'ish-res-dup-body');
      expect(dDupBody.code).toBe('ISHIKAWA_RESERVED_KEYWORD_NODE');
      expect(dDupBody.line).toBe(3);
      expect(dDupBody.column).toBe(1);
      expect(dDupBody.suggestion).toBeUndefined();

      const multilineDirBody = [
        'ishikawa-beta',
        'Root',
        '%%{init: {',
        "  'theme': 'dark'",
        '}}%%    Ishikawa method',
      ].join('\n');
      const eMultiBody = await captureParseError(multilineDirBody);
      const dMultiBody = assertValidDiagnostic(
        eMultiBody.diagnostic,
        multilineDirBody,
        'ish-res-multiline-dir-body'
      );
      expect(dMultiBody.code).toBe('ISHIKAWA_RESERVED_KEYWORD_NODE');
      expect(dMultiBody.line).toBe(5);
      expect(dMultiBody.column).toBe(9);
      expect(dMultiBody.suggestion).toBe('}}%%    "Ishikawa method"');
      await applySuggestionAndVerify(multilineDirBody, dMultiBody.line, dMultiBody.suggestion);

      const literalCloseDirInNode = ['ishikawa-beta', 'Root', '    Ishikawa foo }%%'].join('\n');
      const eLitClose = await captureParseError(literalCloseDirInNode);
      const dLitClose = assertValidDiagnostic(
        eLitClose.diagnostic,
        literalCloseDirInNode,
        'ish-res-literal-close-dir'
      );
      expect(dLitClose.code).toBe('ISHIKAWA_RESERVED_KEYWORD_NODE');
      expect(dLitClose.line).toBe(3);
      expect(dLitClose.column).toBe(5);
      expect(dLitClose.suggestion).toBe('    "Ishikawa foo }%%"');
      await applySuggestionAndVerify(literalCloseDirInNode, dLitClose.line, dLitClose.suggestion);
    });

    it('diagnoses ISHIKAWA_COMMENT_BLANK_LINE for bare %% (indent-preserving Try:) and malformed %%{ (Try: omitted)', async () => {
      const bareComment = ['ishikawa-beta', 'Root Effect', '    %%', '', '    Cause A'].join('\n');
      const eBare = await captureParseError(bareComment);
      const dBare = assertValidDiagnostic(eBare.diagnostic, bareComment, 'ish-cmt-bare-blank');
      expect(dBare.code).toBe('ISHIKAWA_COMMENT_BLANK_LINE');
      expect(dBare.line).toBe(3);
      expect(dBare.column).toBe(5);
      expect(dBare.suggestion).toBe('    %% comment');
      await applySuggestionAndVerify(bareComment, dBare.line, dBare.suggestion);

      // Live parity: `    %%{\n\n    Cause A` is swallowed to EOF by `directiveRegex`'s optional
      // closing `(?:}%%)?` because `Cause` starts with `\w`, so Mermaid accepts it. A malformed
      // `%%{` followed by non-`\w` (e.g. `%%{!}`) survives both `removeDirectives` and
      // `cleanupComments`, then triggers the exact Jison SPACELINE + SPACELINE parse error.
      const directiveSwallowed = [
        'ishikawa-beta',
        'Root Effect',
        '    %%{',
        '',
        '    Cause A',
      ].join('\n');
      await expect(mermaidAPI.parse(directiveSwallowed)).resolves.toBeTruthy();

      const malformedDir = ['ishikawa-beta', 'Root Effect', '    %%{!}', '', '    Cause A'].join(
        '\n'
      );
      const eMal = await captureParseError(malformedDir);
      const dMal = assertValidDiagnostic(eMal.diagnostic, malformedDir, 'ish-cmt-malformed-dir');
      expect(dMal.code).toBe('ISHIKAWA_COMMENT_BLANK_LINE');
      expect(dMal.line).toBe(3);
      expect(dMal.column).toBe(5);
      expect(dMal.suggestion).toBeUndefined();
    });

    it('maintains zero false positives on CJK body fullwidth punctuation when a structural error occurs nearby', async () => {
      const cjkWithBlank = [
        'ishikawa-beta',
        '',
        '产品缺陷',
        '    人（操作员）：技能不足',
        '    机：设备老化、精度下降',
      ].join('\n');
      const err = await captureParseError(cjkWithBlank);
      const diag = assertValidDiagnostic(err.diagnostic, cjkWithBlank, 'ish-cjk-no-fp-blank');
      expect(diag.code).toBe('ISHIKAWA_BLANK_LINE_AFTER_HEADER');
      expect(diag.code).not.toBe('FULLWIDTH_PUNCTUATION');
      expect(diag.line).toBe(2);
      expect(diag.column).toBe(1);
      expect(diag.suggestion).toBeUndefined();
    });
  });

  describe('4. D-011 Verbatim Preservation & Adversarial O(N)/O(L) Performance Probes', () => {
    it('preserves original Jison error fields byte-identically across bare vs frontmatter and verbatim UnknownDiagramError', async () => {
      const bare = ['ishikawa-beta', '', 'Root Effect', '    Cause A'].join('\n');
      const withFm = [
        '---',
        'title: Ishikawa Contract Lock',
        '---',
        '%% Comment line 4',
        'ishikawa-beta',
        '',
        'Root Effect',
        '    Cause A',
      ].join('\n');

      const bareErr = await captureParseError(bare);
      const fmErr = await captureParseError(withFm);

      expect(bareErr.message).toMatch(/^Parse error on line \d+:/);
      expect(fmErr.message).toBe(bareErr.message);
      expect(fmErr.str).toBe(bareErr.str);
      expect(fmErr.hash).toEqual(bareErr.hash);

      const bareDiag = assertValidDiagnostic(bareErr.diagnostic, bare, 'ish-d011-bare');
      const fmDiag = assertValidDiagnostic(fmErr.diagnostic, withFm, 'ish-d011-fm');
      expect(bareDiag.code).toBe('ISHIKAWA_BLANK_LINE_AFTER_HEADER');
      expect(bareDiag.line).toBe(2);
      expect(fmDiag.code).toBe('ISHIKAWA_BLANK_LINE_AFTER_HEADER');
      expect(fmDiag.line).toBe(6);

      const unknownInput = ['fishbone', 'Root Effect', '    Cause A'].join('\n');
      const unkErr = await captureParseError(unknownInput);
      expect(unkErr.name).toBe('UnknownDiagramError');
      expect(unkErr.message).toMatch(/no diagram type detected/i);
      const unkDiag = assertValidDiagnostic(unkErr.diagnostic, unknownInput, 'ish-d011-unknown');
      expect(unkDiag.code).toBe('ISHIKAWA_HEADER_SYNTAX');
      expect(unkDiag.suggestion).toBe('ishikawa-beta');
      await applySuggestionAndVerify(unknownInput, unkDiag.line, unkDiag.suggestion);
    });

    it('processes 20,000+ line valid and invalid ishikawa diagrams in < 150ms each without stack overflow', () => {
      // Warm up JIT once
      buildErrorDiagnostic(
        new Error('Parse error on line 2:'),
        'ishikawa-beta\n\nRoot\n    Cause',
        { diagramType: 'ishikawa' }
      );

      const twentyThousandValidBody = `Root Effect\n${'    Cause Node\n'.repeat(20_000)}`;
      const probes: readonly {
        name: string;
        input: string;
        rawError: string;
        expectedCode: string | undefined;
        expectedLine: number;
      }[] = [
        {
          name: '20,002-line valid ishikawa fallback diagnostic',
          input: `ishikawa-beta\n${twentyThousandValidBody}`,
          rawError: 'Parse error on line 2:',
          expectedCode: undefined,
          expectedLine: 2,
        },
        {
          name: '20,002-line trailing space on header',
          input: `ishikawa-beta   \n${twentyThousandValidBody}`,
          rawError: 'Parse error on line 2:',
          expectedCode: 'ISHIKAWA_HEADER_TRAILING_SPACE',
          expectedLine: 1,
        },
        {
          name: '20,003-line blank line after header',
          input: `ishikawa-beta\n\n${twentyThousandValidBody}`,
          rawError: 'Parse error on line 3:',
          expectedCode: 'ISHIKAWA_BLANK_LINE_AFTER_HEADER',
          expectedLine: 2,
        },
        {
          name: '20,003-line reserved keyword at tail',
          input: `ishikawa-beta\n${twentyThousandValidBody}    Ishikawa tail`,
          rawError: 'Parse error on line 20003:',
          expectedCode: 'ISHIKAWA_RESERVED_KEYWORD_NODE',
          expectedLine: 20_003,
        },
      ];

      for (const probe of probes) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error(probe.rawError), probe.input, {
          diagramType: 'ishikawa',
        });
        const elapsedMs = performance.now() - t0;

        expect(diag.code, probe.name).toBe(probe.expectedCode);
        expect(diag.line, probe.name).toBe(probe.expectedLine);
        expect((diag.hint ?? '').length, `${probe.name} bounded hint`).toBeLessThanOrEqual(400);
        expect(diag.suggestion, `${probe.name} (>2000 lines) must omit Try:`).toBeUndefined();
        expect(elapsedMs, `${probe.name} took ${elapsedMs.toFixed(1)}ms`).toBeLessThan(150);
      }
    });

    it('processes 45KB long cause, directive, and CJK lines in < 150ms each with bounded hints and zero ReDoS', () => {
      const probes: readonly {
        name: string;
        input: string;
        rawError: string;
        expectedCode: string;
        expectedSuggestion?: string;
      }[] = [
        {
          name: '45KB long cause node followed by reserved keyword',
          input: `ishikawa-beta\n${'A'.repeat(45_000)}\n    Ishikawa ${'B'.repeat(45_000)}`,
          rawError: 'Parse error on line 3:',
          expectedCode: 'ISHIKAWA_RESERVED_KEYWORD_NODE',
        },
        {
          name: '45KB header trailing spaces',
          input: `ishikawa-beta${' '.repeat(45_000)}\nRoot\n    Cause`,
          rawError: 'Parse error on line 2:',
          expectedCode: 'ISHIKAWA_HEADER_TRAILING_SPACE',
          expectedSuggestion: 'ishikawa-beta',
        },
        {
          name: '45KB inline directive on header with leading space',
          input: `ishikawa-beta %%{init: {"k": "${'x'.repeat(45_000)}"}}%%\nRoot\n    Cause`,
          rawError: 'Parse error on line 2:',
          expectedCode: 'ISHIKAWA_HEADER_TRAILING_SPACE',
        },
        {
          name: '45KB CJK fullwidth body after blank line',
          input: `ishikawa-beta\n\n产品缺陷\n    ${'人（操作员）：'.repeat(6_500)}`,
          rawError: 'Parse error on line 3:',
          expectedCode: 'ISHIKAWA_BLANK_LINE_AFTER_HEADER',
        },
      ];

      for (const probe of probes) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error(probe.rawError), probe.input, {
          diagramType: 'ishikawa',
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
});
