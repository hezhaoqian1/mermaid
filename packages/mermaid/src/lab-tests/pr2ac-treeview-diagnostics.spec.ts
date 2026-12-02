// cspell:ignore fullwidth treeview treeviews treeViw treView bata acctitle accdescr
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import type { DiagnosticError, MermaidErrorDiagnostic } from '../errorDiagnostics.js';
import { buildErrorDiagnostic, isTreeViewDiagram } from '../errorDiagnostics.js';
import { mermaidAPI } from '../mermaidAPI.js';

type TreeViewDiagnosticError = DiagnosticError & {
  result?: unknown;
};

async function captureParseError(input: string): Promise<TreeViewDiagnosticError> {
  try {
    await mermaidAPI.parse(input);
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(TypeError);
    return error as TreeViewDiagnosticError;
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
    `Fixed treeView diagram should parse cleanly:\n${patched}`
  ).resolves.toBeTruthy();
}

describe('PR #2AC TreeView (`treeView-beta`) Diagnostics & Adversarial Stress Suite', () => {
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

  describe('1. Diagram Detection & D-011 Verbatim Preservation', () => {
    it('identifies treeView diagram types and header fallbacks while excluding other diagrams and English words', () => {
      expect(isTreeViewDiagram('treeView')).toBe(true);
      expect(isTreeViewDiagram('treeView-beta')).toBe(true);
      expect(isTreeViewDiagram('  TREEVIEW-BETA  ')).toBe(true);
      expect(isTreeViewDiagram(undefined, 'treeView-beta')).toBe(true);
      expect(isTreeViewDiagram('', '  treeView-beta:')).toBe(true);
      expect(isTreeViewDiagram(undefined, 'tree view beta')).toBe(true);
      expect(isTreeViewDiagram(undefined, '%%{init: {}}%% treeView-beta')).toBe(true);

      expect(isTreeViewDiagram('error', 'treeView-beta')).toBe(false);
      expect(isTreeViewDiagram('flowchart', 'treeView-beta')).toBe(false);
      expect(isTreeViewDiagram(undefined, 'flowchart TD')).toBe(false);
      expect(isTreeViewDiagram(undefined, 'treemap-beta')).toBe(false);
      expect(isTreeViewDiagram(undefined, 'tree')).toBe(false);
      expect(isTreeViewDiagram(undefined, 'preview')).toBe(false);
    });

    it('preserves Langium MermaidParseError fields verbatim bare vs YAML frontmatter with additive .diagnostic', async () => {
      const bare = ['treeView-beta', '    src/', '        App.tsx icon("logos:react")'].join('\n');
      const withFm = [
        '---',
        'title: Repo Tree',
        '---',
        '%% Comment line 4',
        'treeView-beta',
        '    src/',
        '        App.tsx icon("logos:react")',
      ].join('\n');

      const bareErr = await captureParseError(bare);
      const fmErr = await captureParseError(withFm);

      expect(bareErr.message.length).toBeGreaterThan(0);
      expect(fmErr.message).toBe(bareErr.message);
      expect(bareErr.result).toBeDefined();
      expect(fmErr.result).toBeDefined();

      const bareDiag = assertValidDiagnostic(bareErr.diagnostic, bare, 'tv-d011-langium-bare');
      const fmDiag = assertValidDiagnostic(fmErr.diagnostic, withFm, 'tv-d011-langium-fm');
      expect(bareDiag.code).toBe('TREEVIEW_ICON_SYNTAX');
      expect(bareDiag.line).toBe(3);
      expect(fmDiag.code).toBe('TREEVIEW_ICON_SYNTAX');
      expect(fmDiag.line).toBe(7);
      expect(fmDiag.suggestion).toBe('        App.tsx icon(logos:react)');
      await applySuggestionAndVerify(withFm, fmDiag.line, fmDiag.suggestion);
    });

    it('preserves boxDrawingPreprocessor Error("Line N: ...") and UnknownDiagramError verbatim with additive .diagnostic', async () => {
      const mixedBox = ['treeView-beta', 'src/', '├── components/', '    index.ts'].join('\n');
      const boxErr = await captureParseError(mixedBox);
      expect(boxErr.message).toMatch(/^Line 4:\s*Unexpected indentation without box-drawing/);
      const boxDiag = assertValidDiagnostic(boxErr.diagnostic, mixedBox, 'tv-d011-box');
      expect(boxDiag.code).toBe('TREEVIEW_BOXDRAWING_SYNTAX');
      expect(boxDiag.line).toBe(4);
      expect(boxDiag.column).toBe(1);
      expect(boxDiag.suggestion).toBe('    ├── index.ts');
      await applySuggestionAndVerify(mixedBox, boxDiag.line, boxDiag.suggestion);

      const unknownHdr = ['treeView', '    src/', '        index.ts'].join('\n');
      const unkErr = await captureParseError(unknownHdr);
      expect(unkErr.name).toBe('UnknownDiagramError');
      expect(unkErr.message).toMatch(/no diagram type detected/i);
      const unkDiag = assertValidDiagnostic(unkErr.diagnostic, unknownHdr, 'tv-d011-unknown');
      expect(unkDiag.code).toBe('TREEVIEW_HEADER_SYNTAX');
      expect(unkDiag.line).toBe(1);
      expect(unkDiag.suggestion).toBe('treeView-beta');
      await applySuggestionAndVerify(unknownHdr, unkDiag.line, unkDiag.suggestion);
    });
  });

  describe('2. Header Suite & English Zero-FP Exclusions', () => {
    const validBody = ['    src/', '        index.ts'].join('\n');

    it('diagnoses TREEVIEW_HEADER_SYNTAX for spaced headers with live-verified Try: treeView-beta', async () => {
      const spacedHeaders = ['treeView beta', 'tree view', 'tree view beta', 'treeView diagram'];
      for (const hdr of spacedHeaders) {
        const input = `${hdr}\n${validBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `tv-hdr-spaced-${hdr}`);
        expect(diag.code, hdr).toBe('TREEVIEW_HEADER_SYNTAX');
        expect(diag.line, hdr).toBe(1);
        expect(diag.column, hdr).toBe(1);
        expect(diag.suggestion, hdr).toBe('treeView-beta');
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses TREEVIEW_HEADER_SYNTAX for single-token aliases with live-verified Try: treeView-beta', async () => {
      const aliasHeaders = [
        'treeView',
        'treeview',
        'tree-view',
        'tree_view',
        'tree-view-beta',
        'treeViewBeta',
      ];
      for (const hdr of aliasHeaders) {
        const input = `${hdr}\n${validBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `tv-hdr-alias-${hdr}`);
        expect(diag.code, hdr).toBe('TREEVIEW_HEADER_SYNTAX');
        expect(diag.line, hdr).toBe(1);
        expect(diag.column, hdr).toBe(1);
        expect(diag.suggestion, hdr).toBe('treeView-beta');
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }
    });

    it('accepts leading whitespace before treeView-beta without hijacking later errors and diagnoses attached punctuation', async () => {
      // `cleanupComments` trims leading whitespace before `treeView-beta`, so indented headers are valid.
      await expect(mermaidAPI.parse(`  treeView-beta\n${validBody}`)).resolves.toBeTruthy();

      // Ensure leading spaces before `treeView-beta` do NOT hijack a real downstream error.
      const indentedWithErr = [
        '  treeView-beta',
        '    src/',
        '        App.tsx icon("logos:react")',
      ].join('\n');
      const errInd = await captureParseError(indentedWithErr);
      const diagInd = assertValidDiagnostic(
        errInd.diagnostic,
        indentedWithErr,
        'tv-hdr-indented-nonhijack'
      );
      expect(diagInd.code).toBe('TREEVIEW_ICON_SYNTAX');
      expect(diagInd.line).toBe(3);
      await applySuggestionAndVerify(indentedWithErr, diagInd.line, diagInd.suggestion);

      const cases: readonly { label: string; hdr: string; expectedCol: number }[] = [
        { label: 'attached-colon', hdr: 'treeView-beta:', expectedCol: 14 },
        { label: 'attached-semi', hdr: 'treeView-beta;', expectedCol: 14 },
      ];
      for (const tc of cases) {
        const input = `${tc.hdr}\n${validBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `tv-hdr-${tc.label}`);
        expect(diag.code, tc.label).toBe('TREEVIEW_HEADER_SYNTAX');
        expect(diag.line, tc.label).toBe(1);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, tc.label).toBe('treeView-beta');
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses HEADER_CASE_MISMATCH, UNKNOWN_DIAGRAM_TYPO, and FULLWIDTH_PUNCTUATION headers with live-verified Try:', async () => {
      for (const hdr of ['treeview-beta', 'TreeView-beta', 'TREEVIEW-BETA']) {
        const input = `${hdr}\n${validBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `tv-hdr-case-${hdr}`);
        expect(diag.code, hdr).toBe('HEADER_CASE_MISMATCH');
        expect(diag.line, hdr).toBe(1);
        expect(diag.suggestion, hdr).toBe('treeView-beta');
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      for (const hdr of ['treeViw-beta', 'treView-beta', 'treeView-bata']) {
        const input = `${hdr}\n${validBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `tv-hdr-typo-${hdr}`);
        expect(diag.code, hdr).toBe('UNKNOWN_DIAGRAM_TYPO');
        expect(diag.line, hdr).toBe(1);
        expect(diag.suggestion, hdr).toBe('treeView-beta');
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      const fwHeaders = [
        'treeView－beta',
        'treeView—beta',
        'ｔｒｅｅＶｉｅｗ-beta',
        'treeView-beta：',
      ];
      for (const hdr of fwHeaders) {
        const input = `${hdr}\n${validBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `tv-hdr-fw-${hdr}`);
        expect(diag.code, hdr).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line, hdr).toBe(1);
        expect(diag.suggestion, hdr).toBe('treeView-beta');
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }
    });

    it('never false-positives TREEVIEW_HEADER_SYNTAX or suggests treeView-beta on colliding English words', async () => {
      const excludedWords = [
        'tree',
        'trees',
        'treetop',
        'view',
        'views',
        'viewer',
        'review',
        'preview',
        'overview',
        'interview',
      ];
      for (const word of excludedWords) {
        const input = `${word}\n    src/`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `tv-excl-${word}`);
        expect(diag.code, word).not.toBe('TREEVIEW_HEADER_SYNTAX');
        expect(diag.suggestion ?? '', word).not.toContain('treeView-beta');
        expect(diag.hint ?? '', word).not.toContain('treeView-beta');
      }
    });
  });

  describe('3. Frontmatter + Comments + Box-Drawing Skipped-Line (`│`) Remapping', () => {
    it('remaps Langium errors accurately past YAML frontmatter, %% comments, and skipped │ lines', async () => {
      const input = [
        '---',
        'title: Project Tree',
        '---',
        '%% Comment line 4',
        '%% Comment line 5',
        'treeView-beta',
        'src/',
        '├── components/',
        '│',
        '└── App.tsx icon("logos:react")',
      ].join('\n');

      const err = await captureParseError(input);
      const diag = assertValidDiagnostic(err.diagnostic, input, 'tv-remap-langium-bar');
      expect(diag.code).toBe('TREEVIEW_ICON_SYNTAX');
      expect(diag.line).toBe(10);
      expect(diag.column).toBe(13);
      expect(diag.sourceLine).toBe('└── App.tsx icon("logos:react")');
      expect(diag.suggestion).toBe('└── App.tsx icon(logos:react)');
      await applySuggestionAndVerify(input, diag.line, diag.suggestion);
    });

    it('remaps boxDrawingPreprocessor mixed-indent errors accurately past YAML frontmatter, %% comments, and skipped │ lines', async () => {
      const input = [
        '---',
        'title: Box Tree',
        '---',
        '%% Comment line 4',
        'treeView-beta',
        'src/',
        '├── components/',
        '│',
        '    index.ts',
      ].join('\n');

      const err = await captureParseError(input);
      const diag = assertValidDiagnostic(err.diagnostic, input, 'tv-remap-box-mixed');
      expect(diag.code).toBe('TREEVIEW_BOXDRAWING_SYNTAX');
      expect(diag.line).toBe(9);
      expect(diag.column).toBe(1);
      expect(diag.sourceLine).toBe('    index.ts');
      expect(diag.suggestion).toBe('    ├── index.ts');
      await applySuggestionAndVerify(input, diag.line, diag.suggestion);
    });
  });

  describe('4. Top-7 Body Syntax Mistakes & 0% TRY_FAIL Multi-Defect Guards', () => {
    it('diagnoses TREEVIEW_BOXDRAWING_SYNTAX (mixed indent, empty box node, indented multiline accDescr conflict)', async () => {
      const mixedIndent = ['treeView-beta', 'src/', '├── components/', '    Button.tsx'].join('\n');
      const eMixed = await captureParseError(mixedIndent);
      const dMixed = assertValidDiagnostic(eMixed.diagnostic, mixedIndent, 'tv-box-mixed');
      expect(dMixed.code).toBe('TREEVIEW_BOXDRAWING_SYNTAX');
      expect(dMixed.line).toBe(4);
      expect(dMixed.column).toBe(1);
      expect(dMixed.suggestion).toBe('    ├── Button.tsx');
      await applySuggestionAndVerify(mixedIndent, dMixed.line, dMixed.suggestion);

      const emptyNode = ['treeView-beta', 'src/', '├── '].join('\n');
      const eEmpty = await captureParseError(emptyNode);
      const dEmpty = assertValidDiagnostic(eEmpty.diagnostic, emptyNode, 'tv-box-empty');
      expect(dEmpty.code).toBe('TREEVIEW_BOXDRAWING_SYNTAX');
      expect(dEmpty.line).toBe(3);
      expect(dEmpty.column).toBe(1);
      expect(dEmpty.suggestion).toBeUndefined();

      const accDescrConflict = [
        'treeView-beta',
        'accDescr {',
        '  Indented accessibility description',
        '}',
        'src/',
        '└── index.ts',
      ].join('\n');
      const eAcc = await captureParseError(accDescrConflict);
      const dAcc = assertValidDiagnostic(eAcc.diagnostic, accDescrConflict, 'tv-box-accdescr');
      expect(dAcc.code).toBe('TREEVIEW_BOXDRAWING_SYNTAX');
      expect(dAcc.line).toBe(3);
      expect(dAcc.column).toBe(1);
      expect(dAcc.hint).toContain('accDescr');
      expect(dAcc.suggestion).toBeUndefined();
    });

    it('diagnoses TREEVIEW_ICON_SYNTAX variants with live-verified Try: and omits Try: on unfixable forms', async () => {
      const fixableIcons: readonly { label: string; line: string; expectedTry: string }[] = [
        {
          label: 'quoted-icon',
          line: '    App.tsx icon("logos:react")',
          expectedTry: '    App.tsx icon(logos:react)',
        },
        {
          label: 'spaced-icon',
          line: '    App.tsx icon( logos:react )',
          expectedTry: '    App.tsx icon(logos:react)',
        },
        {
          label: 'unclosed-icon',
          line: '    App.tsx icon(logos:react',
          expectedTry: '    App.tsx icon(logos:react)',
        },
        {
          label: 'slash-icon',
          line: '    App.tsx icon(logos/react)',
          expectedTry: '    App.tsx icon(logos:react)',
        },
        {
          label: 'missing-space-icon',
          line: '    "App.tsx"icon(logos:react)',
          expectedTry: '    "App.tsx" icon(logos:react)',
        },
      ];

      for (const tc of fixableIcons) {
        const input = ['treeView-beta', 'src/', tc.line].join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `tv-icon-${tc.label}`);
        expect(diag.code, tc.label).toBe('TREEVIEW_ICON_SYNTAX');
        expect(diag.line, tc.label).toBe(3);
        expect(diag.suggestion, tc.label).toBe(tc.expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      const unfixableIcons: readonly { label: string; input: string; expectedLine: number }[] = [
        {
          label: 'trailing-colon',
          input: ['treeView-beta', 'src/', '    App.tsx icon(logos:)'].join('\n'),
          expectedLine: 3,
        },
        {
          label: 'extra-colon',
          input: ['treeView-beta', 'src/', '    App.tsx icon(logos:react:extra)'].join('\n'),
          expectedLine: 3,
        },
        {
          label: 'standalone-icon',
          input: ['treeView-beta', '    icon(logos:react)'].join('\n'),
          expectedLine: 2,
        },
      ];
      for (const tc of unfixableIcons) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `tv-icon-${tc.label}`);
        expect(diag.code, tc.label).toBe('TREEVIEW_ICON_SYNTAX');
        expect(diag.line, tc.label).toBe(tc.expectedLine);
        expect(diag.suggestion, `${tc.label} must omit Try:`).toBeUndefined();
      }
    });

    it('diagnoses TREEVIEW_TITLE_SYNTAX (title.tsx/title/ prefix steal preserving indent, metadata after nodes, bare treeView-beta node)', async () => {
      const titleFile = ['treeView-beta', '    src/', '        title.tsx'].join('\n');
      const eTitleFile = await captureParseError(titleFile);
      const dTitleFile = assertValidDiagnostic(eTitleFile.diagnostic, titleFile, 'tv-title-file');
      expect(dTitleFile.code).toBe('TREEVIEW_TITLE_SYNTAX');
      expect(dTitleFile.line).toBe(3);
      expect(dTitleFile.column).toBe(9);
      expect(dTitleFile.suggestion).toBe('        "title.tsx"');
      await applySuggestionAndVerify(titleFile, dTitleFile.line, dTitleFile.suggestion);

      const titleDir = ['treeView-beta', '    src/', '        title/'].join('\n');
      const eTitleDir = await captureParseError(titleDir);
      const dTitleDir = assertValidDiagnostic(eTitleDir.diagnostic, titleDir, 'tv-title-dir');
      expect(dTitleDir.code).toBe('TREEVIEW_TITLE_SYNTAX');
      expect(dTitleDir.line).toBe(3);
      expect(dTitleDir.suggestion).toBe('        "title/"');
      await applySuggestionAndVerify(titleDir, dTitleDir.line, dTitleDir.suggestion);

      const titleInBox = ['treeView-beta', 'src/', '└── title.tsx'].join('\n');
      const eTitleBox = await captureParseError(titleInBox);
      const dTitleBox = assertValidDiagnostic(eTitleBox.diagnostic, titleInBox, 'tv-title-box');
      expect(dTitleBox.code).toBe('TREEVIEW_TITLE_SYNTAX');
      expect(dTitleBox.line).toBe(3);
      expect(dTitleBox.suggestion).toBe('└── "title.tsx"');
      await applySuggestionAndVerify(titleInBox, dTitleBox.line, dTitleBox.suggestion);

      const misplacedMeta: readonly { label: string; line: string }[] = [
        { label: 'title-after-nodes', line: 'title Late Title' },
        { label: 'acctitle-after-nodes', line: 'accTitle: Late AccTitle' },
        { label: 'accdescr-after-nodes', line: 'accDescr: Late AccDescr' },
      ];
      for (const tc of misplacedMeta) {
        const input = ['treeView-beta', '    src/', tc.line].join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `tv-meta-${tc.label}`);
        expect(diag.code, tc.label).toBe('TREEVIEW_TITLE_SYNTAX');
        expect(diag.line, tc.label).toBe(3);
        expect(diag.suggestion, tc.label).toBeUndefined();
      }

      const bareHdrNode = ['treeView-beta', '    src/', '        treeView-beta'].join('\n');
      const eBareHdr = await captureParseError(bareHdrNode);
      const dBareHdr = assertValidDiagnostic(eBareHdr.diagnostic, bareHdrNode, 'tv-bare-hdr-node');
      expect(dBareHdr.code).toBe('TREEVIEW_TITLE_SYNTAX');
      expect(dBareHdr.line).toBe(3);
      expect(dBareHdr.suggestion).toBe('        "treeView-beta"');
      await applySuggestionAndVerify(bareHdrNode, dBareHdr.line, dBareHdr.suggestion);
    });

    it('diagnoses TREEVIEW_UNCLOSED_QUOTE for double/single quotes including before icon(...) and :::cls annotations', async () => {
      const cases: readonly { label: string; input: string; expectedTry: string }[] = [
        {
          label: 'unclosed-double-quote',
          input: ['treeView-beta', '    "src/', '        index.ts'].join('\n'),
          expectedTry: '    "src/"',
        },
        {
          label: 'unclosed-single-quote',
          input: ['treeView-beta', "    'utils/", '        helper.ts'].join('\n'),
          expectedTry: "    'utils/'",
        },
        {
          label: 'unclosed-before-icon',
          input: ['treeView-beta', '    "App.tsx icon(logos:react)'].join('\n'),
          expectedTry: '    "App.tsx" icon(logos:react)',
        },
        {
          label: 'unclosed-before-class',
          input: ['treeView-beta', '    "App.tsx :::highlight'].join('\n'),
          expectedTry: '    "App.tsx" :::highlight',
        },
      ];

      for (const tc of cases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `tv-quote-${tc.label}`);
        expect(diag.code, tc.label).toBe('TREEVIEW_UNCLOSED_QUOTE');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.column, tc.label).toBe(5);
        expect(diag.suggestion, tc.label).toBe(tc.expectedTry);
        await applySuggestionAndVerify(tc.input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses TREEVIEW_CLASS_SYNTAX (missing space before :::/##, invalid class names, standalone annotations)', async () => {
      const fixableClassCases: readonly { label: string; line: string; expectedTry: string }[] = [
        {
          label: 'missing-space-class',
          line: '    "App.tsx":::highlight',
          expectedTry: '    "App.tsx" :::highlight',
        },
        {
          label: 'missing-space-desc',
          line: '    "App.tsx"##Main entry',
          expectedTry: '    "App.tsx" ##Main entry',
        },
      ];
      for (const tc of fixableClassCases) {
        const input = ['treeView-beta', tc.line].join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `tv-cls-${tc.label}`);
        expect(diag.code, tc.label).toBe('TREEVIEW_CLASS_SYNTAX');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.suggestion, tc.label).toBe(tc.expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      const unfixableClassCases: readonly { label: string; line: string }[] = [
        { label: 'empty-class', line: '    "App.tsx" :::' },
        { label: 'digit-class', line: '    "App.tsx" :::123' },
        { label: 'non-ascii-class', line: '    "App.tsx" :::样式' },
        { label: 'standalone-class', line: '    :::highlight' },
        { label: 'standalone-desc', line: '    ## Orphan description' },
      ];
      for (const tc of unfixableClassCases) {
        const input = ['treeView-beta', tc.line].join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `tv-cls-${tc.label}`);
        expect(diag.code, tc.label).toBe('TREEVIEW_CLASS_SYNTAX');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.suggestion, `${tc.label} must omit Try:`).toBeUndefined();
      }
    });

    it('diagnoses TREEVIEW_TRAILING_WHITESPACE (trailing spaces, blank whitespace lines, indented %%, spaces before inline %%)', async () => {
      const fixableWsCases: readonly {
        label: string;
        input: string;
        expectedLine: number;
        expectedTry: string;
      }[] = [
        {
          label: 'trailing-after-header',
          input: ['treeView-beta   ', '    src/'].join('\n'),
          expectedLine: 1,
          expectedTry: 'treeView-beta',
        },
        {
          label: 'trailing-after-quote',
          input: ['treeView-beta', '    "src/"   ', '        "index.ts"'].join('\n'),
          expectedLine: 2,
          expectedTry: '    "src/"',
        },
        {
          label: 'trailing-after-class',
          input: ['treeView-beta', '    src/ :::folder   ', '        index.ts'].join('\n'),
          expectedLine: 2,
          expectedTry: '    src/ :::folder',
        },
        {
          label: 'trailing-after-icon',
          input: ['treeView-beta', '    App.tsx icon(logos:react)   ', '    index.ts'].join('\n'),
          expectedLine: 2,
          expectedTry: '    App.tsx icon(logos:react)',
        },
        {
          label: 'indented-bare-comment',
          input: ['treeView-beta', '    %%', '    src/'].join('\n'),
          expectedLine: 2,
          expectedTry: '%%',
        },
      ];

      // Full-line indented `%% text` comments are stripped by `cleanupComments` and must NOT hijack later errors.
      await expect(
        mermaidAPI.parse(['treeView-beta', '    %% Indented comment', '    src/'].join('\n'))
      ).resolves.toBeTruthy();
      const indentedCmtWithErr = [
        'treeView-beta',
        '    %% Indented comment',
        '    App.tsx icon("logos:react")',
      ].join('\n');
      const errCmt = await captureParseError(indentedCmtWithErr);
      const diagCmt = assertValidDiagnostic(
        errCmt.diagnostic,
        indentedCmtWithErr,
        'tv-ws-indented-cmt-nonhijack'
      );
      expect(diagCmt.code).toBe('TREEVIEW_ICON_SYNTAX');
      expect(diagCmt.line).toBe(3);
      await applySuggestionAndVerify(indentedCmtWithErr, diagCmt.line, diagCmt.suggestion);

      for (const tc of fixableWsCases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `tv-ws-${tc.label}`);
        expect(diag.code, tc.label).toBe('TREEVIEW_TRAILING_WHITESPACE');
        expect(diag.line, tc.label).toBe(tc.expectedLine);
        expect(diag.suggestion, tc.label).toBe(tc.expectedTry);
        await applySuggestionAndVerify(tc.input, diag.line, diag.suggestion);
      }

      const blankWsLine = ['treeView-beta', '    src/', '   ', '        index.ts'].join('\n');
      const eBlank = await captureParseError(blankWsLine);
      const dBlank = assertValidDiagnostic(eBlank.diagnostic, blankWsLine, 'tv-ws-blank');
      expect(dBlank.code).toBe('TREEVIEW_TRAILING_WHITESPACE');
      expect(dBlank.line).toBe(3);
      expect(dBlank.suggestion).toBeUndefined();

      const inlineCommentWs = [
        'treeView-beta',
        '    "src/" %% inline comment',
        '    "index.ts"',
      ].join('\n');
      const eInline = await captureParseError(inlineCommentWs);
      const dInline = assertValidDiagnostic(
        eInline.diagnostic,
        inlineCommentWs,
        'tv-ws-inline-cmt'
      );
      expect(dInline.code).toBe('TREEVIEW_TRAILING_WHITESPACE');
      expect(dInline.line).toBe(2);
      expect(dInline.suggestion).toBeUndefined();
    });

    it('omits unsafe Try: on multi-defect TreeView inputs to guarantee 0% TRY_FAIL', async () => {
      const multiDefectCases: readonly { label: string; input: string; expectedCode: string }[] = [
        {
          label: 'icon-plus-unclosed-quote',
          input: ['treeView-beta', '    App.tsx icon("logos:react")', '    "unclosed'].join('\n'),
          expectedCode: 'TREEVIEW_ICON_SYNTAX',
        },
        {
          label: 'bad-header-plus-bad-icon',
          input: ['treeView', '    App.tsx icon("logos:react")'].join('\n'),
          expectedCode: 'TREEVIEW_HEADER_SYNTAX',
        },
        {
          label: 'mixed-indent-plus-empty-box',
          input: ['treeView-beta', 'src/', '    index.ts', '└── '].join('\n'),
          expectedCode: 'TREEVIEW_BOXDRAWING_SYNTAX',
        },
      ];

      for (const tc of multiDefectCases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `tv-multi-${tc.label}`);
        expect(diag.code, tc.label).toBe(tc.expectedCode);
        expect(diag.suggestion, `${tc.label} must omit unsafe Try:`).toBeUndefined();
      }
    });
  });

  describe('5. CJK Zero-FP & Full-Width Pinpointing', () => {
    it('parses rich valid CJK treeView-beta in both indentation mode and box-drawing mode with zero false positives', async () => {
      const validIndentCjk = [
        'treeView-beta',
        'title 项目目录（核心）：2026',
        'accTitle: 前端项目结构（主干）',
        'accDescr: 包含源码、配置与文档（中文：完整说明）',
        '%% 注释：中文全角标点（合法）',
        '    源码（核心）：主目录/ ## 核心源码，包含组件与工具',
        '        "前端（组件）：入口.tsx" icon(logos:react) :::highlight ## 主入口（重要）',
      ].join('\n');
      await expect(mermaidAPI.parse(validIndentCjk)).resolves.toBeTruthy();

      const validBoxCjk = [
        'treeView-beta',
        'title 盒式目录（2026）',
        '%% 盒式树形结构（合法）',
        '项目根目录（核心）：主干/',
        '├── 前端（组件）/ ## 视图层，负责交互',
        '│   └── "订单（详情）.tsx" icon(logos:react) ## 订单页',
        '└── 文档（说明）.md ## 说明：架构与接口',
      ].join('\n');
      await expect(mermaidAPI.parse(validBoxCjk)).resolves.toBeTruthy();
    });

    it('pinpoints full-width errors with exact column, CJK visualColumn, and live-verified Try:', async () => {
      const fixableFwCases: readonly {
        label: string;
        input: string;
        expectedLine: number;
        expectedCol: number;
        expectedVisualCol: number;
        expectedTry: string;
      }[] = [
        {
          label: 'icon-fw-colon',
          input: ['treeView-beta', '    前端 icon(logos：react)'].join('\n'),
          expectedLine: 2,
          expectedCol: 18,
          expectedVisualCol: 20,
          expectedTry: '    前端 icon(logos:react)',
        },
        {
          label: 'icon-fw-close-paren',
          input: ['treeView-beta', '    前端 icon(logos:react）'].join('\n'),
          expectedLine: 2,
          expectedCol: 24,
          expectedVisualCol: 26,
          expectedTry: '    前端 icon(logos:react)',
        },
        {
          label: 'icon-fw-hyphen',
          input: ['treeView-beta', '    前端 icon(logos－react)'].join('\n'),
          expectedLine: 2,
          expectedCol: 18,
          expectedVisualCol: 20,
          expectedTry: '    前端 icon(logos-react)',
        },
        {
          label: 'mismatched-fw-quote',
          input: ['treeView-beta', '    "前端组件”'].join('\n'),
          expectedLine: 2,
          expectedCol: 10,
          expectedVisualCol: 14,
          expectedTry: '    "前端组件"',
        },
        {
          label: 'class-fw-colon-fixable',
          input: ['treeView-beta', '    "前端" :::：highlight'].join('\n'),
          expectedLine: 2,
          expectedCol: 13,
          expectedVisualCol: 15,
          expectedTry: '    "前端" :::highlight',
        },
        {
          label: 'header-fw-colon',
          input: ['treeView-beta：', '    前端/'].join('\n'),
          expectedLine: 1,
          expectedCol: 14,
          expectedVisualCol: 14,
          expectedTry: 'treeView-beta',
        },
      ];

      for (const tc of fixableFwCases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `tv-fw-${tc.label}`);
        expect(diag.code, tc.label).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line, tc.label).toBe(tc.expectedLine);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.visualColumn, tc.label).toBe(tc.expectedVisualCol);
        expect(diag.pointer.indexOf('^'), tc.label).toBe(tc.expectedVisualCol - 1);
        expect(diag.suggestion, tc.label).toBe(tc.expectedTry);
        await applySuggestionAndVerify(tc.input, diag.line, diag.suggestion);
      }

      // Bare `:::：` leaves an empty class name if `：` is stripped, so Try: MUST be omitted (0% TRY_FAIL)
      const bareFwClass = ['treeView-beta', '    "前端" :::：'].join('\n');
      const eBareFw = await captureParseError(bareFwClass);
      const dBareFw = assertValidDiagnostic(eBareFw.diagnostic, bareFwClass, 'tv-fw-class-bare');
      expect(dBareFw.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dBareFw.line).toBe(2);
      expect(dBareFw.column).toBe(13);
      expect(dBareFw.visualColumn).toBe(15);
      expect(dBareFw.suggestion).toBeUndefined();
    });
  });

  describe('6. Adversarial O(N)/O(L) Stress & ReDoS Probes', () => {
    it('completes 45KB BARE_NAME/fullwidth/icon floods, 2,500-node tree, and deep box nesting in < 150ms each with bounded hints', () => {
      // Warm up JIT once
      buildErrorDiagnostic(
        new Error('Parse error on line 2:'),
        'treeView-beta\n    App.tsx icon("logos:react")',
        { diagramType: 'treeView' }
      );

      const deepBoxLines = [
        'treeView-beta',
        'src/',
        ...Array.from({ length: 120 }, (_, idx) => `${'│   '.repeat(idx)}├── level${idx}/`),
        '    mixed.ts',
      ];

      const probes: readonly {
        name: string;
        input: string;
        rawError: string;
        expectedCode: string;
        expectSuggestion: string | undefined;
      }[] = [
        {
          name: '45KB BARE_NAME + trailing spaces (upstream ReDoS guard)',
          input: `treeView-beta\n    ${'a'.repeat(45_000)}${' '.repeat(2_000)}\n    App.tsx icon("logos:react")`,
          rawError: 'Parse error on line 3:',
          expectedCode: 'TREEVIEW_ICON_SYNTAX',
          expectSuggestion: '    App.tsx icon(logos:react)',
        },
        {
          name: '45KB quoted trailing whitespace flood',
          input: `treeView-beta\n    "${'a'.repeat(45_000)}"${' '.repeat(2_000)}\n    child.ts`,
          rawError: 'Parse error on line 2:',
          expectedCode: 'TREEVIEW_TRAILING_WHITESPACE',
          expectSuggestion: undefined,
        },
        {
          name: '45KB fullwidth icon flood (P0-1 O(1) gate)',
          input: `treeView-beta\n    App.tsx icon(${'：'.repeat(45_000)})`,
          rawError: 'Parse error on line 2:',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectSuggestion: undefined,
        },
        {
          name: '2500-node tree (> MAX_TREEVIEW_PATCH_LINES)',
          input: `treeView-beta\n${'    node.ts\n'.repeat(2_500)}    App.tsx icon("logos:react")`,
          rawError: 'Parse error on line 2502:',
          expectedCode: 'TREEVIEW_ICON_SYNTAX',
          expectSuggestion: undefined,
        },
        {
          name: '45KB unclosed icon flood',
          input: `treeView-beta\n    App.tsx icon(${'a'.repeat(45_000)}`,
          rawError: 'Parse error on line 2:',
          expectedCode: 'TREEVIEW_ICON_SYNTAX',
          expectSuggestion: undefined,
        },
        {
          name: 'deep 120-level box-drawing nesting with mixed indent',
          input: deepBoxLines.join('\n'),
          rawError: `Line ${deepBoxLines.length}: Unexpected indentation without box-drawing characters.`,
          expectedCode: 'TREEVIEW_BOXDRAWING_SYNTAX',
          expectSuggestion: '    ├── mixed.ts',
        },
      ];

      for (const probe of probes) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error(probe.rawError), probe.input, {
          diagramType: 'treeView',
        });
        const elapsedMs = performance.now() - t0;

        expect(diag.code, probe.name).toBe(probe.expectedCode);
        expect(diag.line, probe.name).toBeGreaterThanOrEqual(1);
        expect((diag.hint ?? '').length, `${probe.name} bounded hint`).toBeLessThanOrEqual(400);
        expect(diag.suggestion, probe.name).toBe(probe.expectSuggestion);
        expect(elapsedMs, `${probe.name} took ${elapsedMs.toFixed(1)}ms`).toBeLessThan(150);
      }
    });
  });

  describe('7. PR #2AC Round-1 Audit P0/P2 Regressions & DoS Guards', () => {
    it('P0 #1 & #2: defends against O(L^2) space-filled icon(...) and O(N^2) unclosed accDescr { floods (< 150ms each)', () => {
      const spaceIconInput = `treeView-beta\n    App.tsx icon(${' '.repeat(45_000)}a)`;
      const tIcon0 = performance.now();
      const dIcon = buildErrorDiagnostic(new Error('Parse error on line 2:'), spaceIconInput, {
        diagramType: 'treeView',
      });
      const iconMs = performance.now() - tIcon0;
      expect(dIcon.code).toBe('TREEVIEW_ICON_SYNTAX');
      expect(dIcon.line).toBe(2);
      expect((dIcon.hint ?? '').length).toBeLessThanOrEqual(400);
      expect(dIcon.suggestion).toBe('    App.tsx icon(a)');
      expect(iconMs, `45KB space-filled icon took ${iconMs.toFixed(1)}ms`).toBeLessThan(150);

      const accDescrFlood = `treeView-beta\n${'accDescr {\n'.repeat(5_000)}    App.tsx icon("bad")`;
      const tAcc0 = performance.now();
      const dAcc = buildErrorDiagnostic(new Error('Parse error on line 5002:'), accDescrFlood, {
        diagramType: 'treeView',
      });
      const accMs = performance.now() - tAcc0;
      expect(dAcc.code).toBe('TREEVIEW_ICON_SYNTAX');
      expect(dAcc.line).toBe(5002);
      expect((dAcc.hint ?? '').length).toBeLessThanOrEqual(400);
      expect(dAcc.suggestion).toBeUndefined();
      expect(accMs, `5,000 unclosed accDescr lines took ${accMs.toFixed(1)}ms`).toBeLessThan(150);

      // R2 P0: 15,000 chained `accDescr{}` blocks on a single line must never overflow V8 stack
      const chainedAccDescr = `treeView-beta\n${'accDescr{}'.repeat(15_000)} icon("bad")`;
      const tChain0 = performance.now();
      const dChain = buildErrorDiagnostic(new Error('Parse error on line 2:'), chainedAccDescr, {
        diagramType: 'treeView',
      });
      const chainMs = performance.now() - tChain0;
      expect(dChain.code).toBe('TREEVIEW_ICON_SYNTAX');
      expect(dChain.line).toBe(2);
      expect((dChain.hint ?? '').length).toBeLessThanOrEqual(400);
      expect(chainMs, `15,000 chained accDescr{} took ${chainMs.toFixed(1)}ms`).toBeLessThan(150);
    });

    it('P0 #3 & #4: guarantees 0% TRY_FAIL on first-node title... tails and accDescr { ... } closing-brace tails', async () => {
      const badHdrTitleTail = ['treeView', '    title.tsx icon("logos:react")'].join('\n');
      const eHdrTitle = await captureParseError(badHdrTitleTail);
      const dHdrTitle = assertValidDiagnostic(
        eHdrTitle.diagnostic,
        badHdrTitleTail,
        'tv-r1-p03-hdr-title-tail'
      );
      expect(dHdrTitle.code).toBe('TREEVIEW_HEADER_SYNTAX');
      expect(dHdrTitle.line).toBe(1);
      expect(dHdrTitle.suggestion).toBeUndefined();

      const indentTitleIcon = ['treeView-beta', '    title.tsx icon("logos:react")'].join('\n');
      const eIndTitle = await captureParseError(indentTitleIcon);
      const dIndTitle = assertValidDiagnostic(
        eIndTitle.diagnostic,
        indentTitleIcon,
        'tv-r1-p03-indent-title-icon'
      );
      expect(dIndTitle.code).toBe('TREEVIEW_ICON_SYNTAX');
      expect(dIndTitle.line).toBe(2);
      expect(dIndTitle.suggestion).toBe('    title.tsx icon(logos:react)');
      await applySuggestionAndVerify(indentTitleIcon, dIndTitle.line, dIndTitle.suggestion);

      const boxTitleFwIcon = ['treeView-beta', '├── title.tsx icon(logos：react)'].join('\n');
      const eBoxTitle = await captureParseError(boxTitleFwIcon);
      const dBoxTitle = assertValidDiagnostic(
        eBoxTitle.diagnostic,
        boxTitleFwIcon,
        'tv-r1-p03-box-title-fw-icon'
      );
      expect(dBoxTitle.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dBoxTitle.line).toBe(2);
      expect(dBoxTitle.suggestion).toBe('├── title.tsx icon(logos:react)');
      await applySuggestionAndVerify(boxTitleFwIcon, dBoxTitle.line, dBoxTitle.suggestion);

      const accDescrIconTail = ['treeView', 'accDescr { ok } icon("bad")'].join('\n');
      const eAccIcon = await captureParseError(accDescrIconTail);
      const dAccIcon = assertValidDiagnostic(
        eAccIcon.diagnostic,
        accDescrIconTail,
        'tv-r1-p04-accdescr-icon-tail'
      );
      expect(dAccIcon.code).toBe('TREEVIEW_HEADER_SYNTAX');
      expect(dAccIcon.line).toBe(1);
      expect(dAccIcon.suggestion).toBeUndefined();

      const accDescrCommentTail = ['treeView', 'accDescr { ok } %% comment', '    src/'].join('\n');
      const eAccCmt = await captureParseError(accDescrCommentTail);
      const dAccCmt = assertValidDiagnostic(
        eAccCmt.diagnostic,
        accDescrCommentTail,
        'tv-r1-p04-accdescr-comment-tail'
      );
      expect(dAccCmt.code).toBe('TREEVIEW_HEADER_SYNTAX');
      expect(dAccCmt.line).toBe(1);
      expect(dAccCmt.suggestion).toBeUndefined();
    });

    it('P0 #5-#9 & P2 #10: enforces live-parity non-hijack on comments, blank ws, unclosed accDescr, inline header content, attached %%, and multiline quote tails', async () => {
      // P0 #5: Indented comment with trailing space (`    %% `) is stripped cleanly (no hijack)
      const trailingSpaceCmt = ['treeView-beta', '    %% ', '    App.tsx icon("logos:react")'].join(
        '\n'
      );
      const eP5 = await captureParseError(trailingSpaceCmt);
      const dP5 = assertValidDiagnostic(eP5.diagnostic, trailingSpaceCmt, 'tv-r1-p05-cmt-space');
      expect(dP5.code).toBe('TREEVIEW_ICON_SYNTAX');
      expect(dP5.line).toBe(3);
      expect(dP5.suggestion).toBe('    App.tsx icon(logos:react)');
      await applySuggestionAndVerify(trailingSpaceCmt, dP5.line, dP5.suggestion);

      // P0 #6: Blank whitespace line before stripped `    %% section` must not hijack line 5
      const blankBeforeCmt = [
        'treeView-beta',
        '    src/',
        '   ',
        '    %% section',
        '    App.tsx icon("logos:react")',
      ].join('\n');
      const eP6 = await captureParseError(blankBeforeCmt);
      const dP6 = assertValidDiagnostic(eP6.diagnostic, blankBeforeCmt, 'tv-r1-p06-blank-cmt');
      expect(dP6.code).toBe('TREEVIEW_ICON_SYNTAX');
      expect(dP6.line).toBe(5);
      expect(dP6.suggestion).toBe('    App.tsx icon(logos:react)');
      await applySuggestionAndVerify(blankBeforeCmt, dP6.line, dP6.suggestion);

      // P0 #7: Unclosed `accDescr {` parses as a valid BARE_NAME node (no hijack + 0% TRY_FAIL)
      const unclosedAccDescrValid = [
        'treeView-beta',
        'src/',
        'accDescr {',
        '    App.tsx icon("logos:react")',
      ].join('\n');
      const eP7a = await captureParseError(unclosedAccDescrValid);
      const dP7a = assertValidDiagnostic(
        eP7a.diagnostic,
        unclosedAccDescrValid,
        'tv-r1-p07-unclosed-accdescr'
      );
      expect(dP7a.code).toBe('TREEVIEW_ICON_SYNTAX');
      expect(dP7a.line).toBe(4);
      expect(dP7a.suggestion).toBe('    App.tsx icon(logos:react)');
      await applySuggestionAndVerify(unclosedAccDescrValid, dP7a.line, dP7a.suggestion);

      const unclosedAccDescrLateTitle = ['treeView', 'accDescr {', 'title Late'].join('\n');
      const eP7b = await captureParseError(unclosedAccDescrLateTitle);
      const dP7b = assertValidDiagnostic(
        eP7b.diagnostic,
        unclosedAccDescrLateTitle,
        'tv-r1-p07-accdescr-late-title'
      );
      expect(dP7b.code).toBe('TREEVIEW_HEADER_SYNTAX');
      expect(dP7b.line).toBe(1);
      expect(dP7b.suggestion).toBeUndefined();

      // P0 #8: Extra text after `treeView-beta ` is lexed as `BARE_NAME` by Chevrotain LONGER_ALT,
      // so both inline title and inline node on line 1 fail as `TREEVIEW_HEADER_SYNTAX` (0% TRY_FAIL).
      const inlineHdrTitle = [
        'treeView-beta title My Title',
        'accTitle: T',
        '    App.tsx icon("logos:react")',
      ].join('\n');
      const eP8a = await captureParseError(inlineHdrTitle);
      const dP8a = assertValidDiagnostic(eP8a.diagnostic, inlineHdrTitle, 'tv-r1-p08-hdr-title');
      expect(dP8a.code).toBe('TREEVIEW_HEADER_SYNTAX');
      expect(dP8a.line).toBe(1);
      expect(dP8a.suggestion).toBeUndefined();

      const inlineHdrNode = 'treeView-beta App.tsx icon("logos:react")';
      const eP8b = await captureParseError(inlineHdrNode);
      const dP8b = assertValidDiagnostic(eP8b.diagnostic, inlineHdrNode, 'tv-r1-p08-hdr-node');
      expect(dP8b.code).toBe('TREEVIEW_HEADER_SYNTAX');
      expect(dP8b.line).toBe(1);
      expect(dP8b.suggestion).toBeUndefined();

      // P0 #9: Attached `%%` inline comment immediately after QUOTED_NAME parses validly (zero hijack)
      const attachedCmtValid = ['treeView-beta', '    "App.tsx"%% note icon("bad")'].join('\n');
      await expect(mermaidAPI.parse(attachedCmtValid)).resolves.toBeTruthy();

      const attachedCmtThenBad = [
        'treeView-beta',
        '    "App.tsx"%% note icon("bad")',
        '    index.ts icon("bad")',
      ].join('\n');
      const eP9 = await captureParseError(attachedCmtThenBad);
      const dP9 = assertValidDiagnostic(
        eP9.diagnostic,
        attachedCmtThenBad,
        'tv-r1-p09-attached-cmt'
      );
      expect(dP9.code).toBe('TREEVIEW_ICON_SYNTAX');
      expect(dP9.line).toBe(3);
      expect(dP9.suggestion).toBe('    index.ts icon(bad)');
      await applySuggestionAndVerify(attachedCmtThenBad, dP9.line, dP9.suggestion);

      // P2 #10: Multiline QUOTED_NAME close-line annotation tail
      const multilineQuoteTail = ['treeView-beta', '    "hello', '    world" icon("bad")'].join(
        '\n'
      );
      const eP10 = await captureParseError(multilineQuoteTail);
      const dP10 = assertValidDiagnostic(
        eP10.diagnostic,
        multilineQuoteTail,
        'tv-r1-p10-multiline-quote-tail'
      );
      expect(dP10.code).toBe('TREEVIEW_ICON_SYNTAX');
      expect(dP10.line).toBe(3);
      expect(dP10.suggestion).toBe('    world" icon(bad)');
      await applySuggestionAndVerify(multilineQuoteTail, dP10.line, dP10.suggestion);
    });
  });
});
