// cspell:ignore eventmodeling eventmodelling eventmodling evntmodeling eventmodelin fullwidth readmodel timeframe resetframe jsobj figma acctitle accdescr foobar
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import type { DiagnosticError, MermaidErrorDiagnostic } from '../errorDiagnostics.js';
import { buildErrorDiagnostic, isEventModelingDiagram } from '../errorDiagnostics.js';
import { mermaidAPI } from '../mermaidAPI.js';

type EventModelingDiagnosticError = DiagnosticError & {
  result?: unknown;
};

async function parseAndDiagnose(input: string): Promise<EventModelingDiagnosticError> {
  try {
    await mermaidAPI.parse(input);
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(TypeError);
    return error as EventModelingDiagnosticError;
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
  await assertParsesCleanly(patched, `Fixed eventmodeling diagram:\n${patched}`);
}

const EXCLUDED_ENGLISH_WORDS: readonly string[] = [
  'event',
  'events',
  'model',
  'models',
  'modeling',
  'modelling',
  'modern',
  'evening',
  'hello world',
];

describe('PR #2AI Event Modeling (`eventmodeling`) Diagnostics & Adversarial Stress Suite', () => {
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

  describe('1. Valid Zero-FP Corpus & Diagram Identification', () => {
    it('parses valid eventmodeling diagrams across all 9 entity types, frames, inline/block data, 8 backtick types, gwt, 3 comment styles, directives, frontmatter, accDescr, and rich CJK', async () => {
      const validDiagrams: readonly { label: string; input: string }[] = [
        {
          label: 'all-entity-types-frames-qualified-names-and-data-refs',
          input: [
            'eventmodeling',
            '  entity Cart.Order',
            '  tf 01 ui CartUI',
            '  tf 02 cmd Inventory.AddItem ->> 01 [[AddItemData]]',
            '  tf 03 evt Inventory.ItemAdded ->> 02',
            '  tf 04 rmo CartView ->> 03',
            '  tf 05 pcr StockSync ->> 03',
            '  timeframe 06 command CheckoutCmd ->> 01 ->> 04',
            '  rf 07 readmodel SummaryView ->> 03',
            '  resetframe 08 event OrderPlaced ->> 06',
            '  rf 09 processor NotifyWorker ->> 08',
            'data AddItemData',
            '{',
            '  productId: 7',
            '}',
          ].join('\n'),
        },
        {
          label: 'inline-data-and-all-8-backtick-data-types',
          input: [
            'eventmodeling',
            '  tf 01 cmd AddItem { productId: 7 }',
            '  tf 02 ui CartUI "中文说明（测试）"',
            "  tf 03 rmo CartView '单引号：ok'",
            '  tf 04 evt ItemAdded `json` { "k": "值：1" }',
            '  tf 05 cmd SaveObj `jsobj` { count: 2 }',
            '  tf 06 ui ScreenRef `figma` "https://figma.example/file"',
            '  tf 07 ui Wireframe `salt` "{+ Button }"',
            '  tf 08 rmo DocsLink `uri` "https://example.com/docs"',
            '  tf 09 evt Notes `md` "**中文**：支持全角（标点）"',
            '  tf 10 ui Banner `html` "<div>提示：完成</div>"',
            "  tf 11 pcr Worker `text` '纯文本：处理完成'",
          ].join('\n'),
        },
        {
          label: 'multiline-data-and-note-blocks-with-cjk-and-empty-body',
          input: [
            'eventmodeling',
            '  tf 01 ui CartUI',
            'data SameLineBrace {',
            '  productId: 7',
            '  note: "中文：说明（2026），测试；ok"',
            '}',
            'data NextLineBrace',
            '{',
            '  amount: 42',
            '}',
            'data EmptyBody {',
            '  ',
            '}',
            'note 01 {',
            '  First line',
            '  中文：说明（测试）',
            '}',
            'note 01 `md`',
            '{',
            '  中文：说明',
            '}',
          ].join('\n'),
        },
        {
          label: 'single-line-and-multiline-gwt',
          input: [
            'eventmodeling',
            '  tf 01 ui CartUI',
            '  tf 02 cmd AddItem',
            '  gwt 01 given evt A when cmd B then evt C',
            '  gwt 02',
            '    given evt A',
            '    then rmo B',
          ].join('\n'),
        },
        {
          label: 'frontmatter-directives-3-comment-styles-and-cjk-accessibility',
          input: [
            '---',
            'title: 中文前置标题（2026）：生产',
            '---',
            '%% 中文：前置注释',
            "%%{init: {'theme': 'forest'}}%%",
            'eventmodeling title 中文标题（2026）：生产',
            '  %% 中文：主体百分号注释',
            '  // 中文：单行斜杠注释',
            '  /* 多行中文：注释',
            '     第二行：全角标点（合法） */',
            '  tf 01 ui CartUI',
            '  tf 02 cmd AddItem ->> 01',
          ].join('\n'),
        },
        {
          label: 'inline-header-accTitle-and-accDescr-colon',
          input: ['eventmodeling accTitle: 中文无障碍：标题', '  tf 01 ui CartUI'].join('\n'),
        },
        {
          label: 'accDescr-brace-form-inline-percent',
          input: ['eventmodeling accDescr { foo %% bar }', '  tf 01 ui CartUI'].join('\n'),
        },
        {
          label: 'accDescr-brace-form-apostrophe-and-trailing-comment',
          input: ["eventmodeling accDescr { Bob's note } %% trailing", '  tf 01 ui CartUI'].join(
            '\n'
          ),
        },
        {
          label: 'accDescr-brace-form-next-line',
          input: [
            'eventmodeling accDescr',
            '  {',
            '    Multi-line',
            '  }',
            '  tf 01 ui CartUI',
          ].join('\n'),
        },
      ];

      for (const tc of validDiagrams) {
        await assertParsesCleanly(tc.input, tc.label);
      }
    });

    it('identifies eventmodeling diagram types and header fallbacks while excluding other diagrams and ordinary English words', () => {
      expect(isEventModelingDiagram('eventmodeling')).toBe(true);
      expect(isEventModelingDiagram('  EVENTMODELING  ')).toBe(true);
      expect(isEventModelingDiagram(undefined, 'eventmodeling')).toBe(true);
      expect(isEventModelingDiagram(undefined, 'eventmodeling:')).toBe(true);
      expect(isEventModelingDiagram('', '  event-modeling')).toBe(true);
      expect(isEventModelingDiagram('', '  event modeling')).toBe(true);
      expect(isEventModelingDiagram(undefined, '%%{init: {}}%% eventmodeling')).toBe(true);

      expect(isEventModelingDiagram('flowchart')).toBe(false);
      expect(isEventModelingDiagram('unknown')).toBe(false);
      expect(isEventModelingDiagram('error', 'eventmodeling')).toBe(false);
      expect(isEventModelingDiagram(undefined, 'flowchart TD')).toBe(false);

      for (const word of EXCLUDED_ENGLISH_WORDS) {
        expect(isEventModelingDiagram(undefined, word), word).toBe(false);
      }
    });

    it('never produces EM_* codes or suggests eventmodeling on ordinary English words via live mermaidAPI.parse', async () => {
      for (const word of EXCLUDED_ENGLISH_WORDS) {
        const input = `${word}\n  tf 01 ui CartUI`;
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `em-excluded-${word}`);
        expect(diag.code ?? '', word).not.toMatch(/^EM_/);
        expect(diag.suggestion ?? '', word).not.toMatch(/eventmodeling/i);
        expect(diag.hint ?? '', word).not.toMatch(/eventmodeling/i);
      }
    });
  });

  describe('2. Header Diagnostics & 0% TRY_FAIL Suppression', () => {
    const validBody = '  tf 01 ui CartUI';

    it('diagnoses HEADER_CASE_MISMATCH on EventModeling, eventModeling, and EVENTMODELING with live-verified Try: eventmodeling', async () => {
      const caseHeaders = ['EventModeling', 'eventModeling', 'EVENTMODELING'];
      for (const header of caseHeaders) {
        const input = `${header}\n${validBody}`;
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `em-case-${header}`);
        expect(diag.code, header).toBe('HEADER_CASE_MISMATCH');
        expect(diag.line, header).toBe(1);
        expect(diag.column, header).toBe(1);
        expect(diag.suggestion, header).toBe('eventmodeling');
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses EM_HEADER_SYNTAX across suffix, separator, spelling, and spaced header aliases with live-verified Try: eventmodeling', async () => {
      const aliasHeaders = [
        'eventmodeling-beta',
        'eventmodeling:',
        'eventmodeling;',
        'event-modeling',
        'event_modeling',
        'event-model',
        'eventmodelling',
        'event modeling',
      ];
      for (const header of aliasHeaders) {
        const input = `${header}\n${validBody}`;
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `em-header-${header}`);
        expect(diag.code, header).toBe('EM_HEADER_SYNTAX');
        expect(diag.line, header).toBe(1);
        expect(diag.suggestion, header).toBe('eventmodeling');
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses UNKNOWN_DIAGRAM_TYPO on near-miss headers eventmodling, evntmodeling, and eventmodelin with live-verified Try: eventmodeling', async () => {
      const typoHeaders = ['eventmodling', 'evntmodeling', 'eventmodelin'];
      for (const header of typoHeaders) {
        const input = `${header}\n${validBody}`;
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `em-typo-${header}`);
        expect(diag.code, header).toBe('UNKNOWN_DIAGRAM_TYPO');
        expect(diag.line, header).toBe(1);
        expect(diag.column, header).toBe(1);
        expect(diag.suggestion, header).toBe('eventmodeling');
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses FULLWIDTH_PUNCTUATION on fullwidth eventmodeling headers at exact columns with live-verified Try: eventmodeling', async () => {
      const fwHeaders: readonly { label: string; header: string; expectedCol: number }[] = [
        { label: 'fullwidth-colon', header: 'eventmodeling：', expectedCol: 14 },
        { label: 'fullwidth-letters', header: 'ｅｖｅｎｔｍｏｄｅｌｉｎｇ', expectedCol: 1 },
        { label: 'fullwidth-hyphen', header: 'event－modeling', expectedCol: 6 },
      ];
      for (const tc of fwHeaders) {
        const input = `${tc.header}\n${validBody}`;
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `em-fw-header-${tc.label}`);
        expect(diag.code, tc.label).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line, tc.label).toBe(1);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.visualColumn, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, tc.label).toBe('eventmodeling');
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
          label: 'colon-header-plus-bad-frame-id',
          input: ['eventmodeling:', '  tf f1 evt Start'].join('\n'),
          expectedCode: 'EM_HEADER_SYNTAX',
        },
        {
          label: 'case-header-plus-bad-frame-id',
          input: ['EventModeling', '  tf f1 evt Start'].join('\n'),
          expectedCode: 'HEADER_CASE_MISMATCH',
          expectedCol: 1,
        },
        {
          label: 'typo-header-plus-bad-frame-id',
          input: ['eventmodling', '  tf f1 evt Start'].join('\n'),
          expectedCode: 'UNKNOWN_DIAGRAM_TYPO',
          expectedCol: 1,
        },
        {
          label: 'fullwidth-header-plus-bad-frame-id',
          input: ['eventmodeling：', '  tf f1 evt Start'].join('\n'),
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedCol: 14,
        },
      ];

      for (const tc of multiDefectCases) {
        const err = await parseAndDiagnose(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `em-omit-${tc.label}`);
        expect(diag.code, tc.label).toBe(tc.expectedCode);
        expect(diag.line, tc.label).toBe(1);
        if (tc.expectedCol !== undefined) {
          expect(diag.column, tc.label).toBe(tc.expectedCol);
        }
        expect(diag.suggestion, `${tc.label} must omit unsafe Try:`).toBeUndefined();
      }
    });
  });

  describe('3. Runtime Duplicate Frame ID (`EM_DUPLICATE_FRAME_ID`) & Frontmatter/Comment Line Parity', () => {
    it('anchors duplicate tf/rf frame IDs at exact raw line and column past comments and YAML frontmatter, choosing next unused 2-digit ID with verbatim error message', async () => {
      const dupBare = ['eventmodeling', '  tf 01 ui CartUI', '  tf 01 cmd AddItem'].join('\n');
      const eBare = await parseAndDiagnose(dupBare);
      expect(eBare.message).toContain('Duplicate event modeling frame ID "01"');
      const dBare = assertValidDiagnostic(eBare.diagnostic, dupBare, 'em-dup-bare');
      expect(dBare.code).toBe('EM_DUPLICATE_FRAME_ID');
      expect(dBare.line).toBe(3);
      expect(dBare.column).toBe(6);
      expect(dBare.suggestion).toBe('  tf 02 cmd AddItem');
      await applySuggestionAndParse(dupBare, dBare.line, dBare.suggestion);

      const dupRfComment = [
        'eventmodeling',
        '  tf 01 ui CartUI',
        '  %% comment line',
        '  rf 01 evt ItemAdded',
      ].join('\n');
      const eRf = await parseAndDiagnose(dupRfComment);
      expect(eRf.message).toContain('Duplicate event modeling frame ID "01"');
      const dRf = assertValidDiagnostic(eRf.diagnostic, dupRfComment, 'em-dup-rf-comment');
      expect(dRf.code).toBe('EM_DUPLICATE_FRAME_ID');
      expect(dRf.line).toBe(4);
      expect(dRf.column).toBe(6);
      expect(dRf.suggestion).toBe('  rf 02 evt ItemAdded');
      await applySuggestionAndParse(dupRfComment, dRf.line, dRf.suggestion);

      const dupSkipUsed = [
        'eventmodeling',
        '  tf 01 ui CartUI',
        '  tf 02 cmd AddItem',
        '  tf 01 evt ItemAdded',
      ].join('\n');
      const eSkip = await parseAndDiagnose(dupSkipUsed);
      expect(eSkip.message).toContain('Duplicate event modeling frame ID "01"');
      const dSkip = assertValidDiagnostic(eSkip.diagnostic, dupSkipUsed, 'em-dup-skip-02');
      expect(dSkip.code).toBe('EM_DUPLICATE_FRAME_ID');
      expect(dSkip.line).toBe(4);
      expect(dSkip.column).toBe(6);
      expect(dSkip.suggestion).toBe('  tf 03 evt ItemAdded');
      await applySuggestionAndParse(dupSkipUsed, dSkip.line, dSkip.suggestion);

      const dupFrontmatter = [
        '---',
        'title: Duplicate Frame Shift',
        '---',
        '%% header comment',
        'eventmodeling',
        '  /* multi-line',
        '     block comment */',
        '  // single-line comment',
        '  tf 01 ui CartUI',
        '  %% preserved comment',
        '  rf 01 cmd AddItem',
      ].join('\n');
      const eFm = await parseAndDiagnose(dupFrontmatter);
      expect(eFm.message).toContain('Duplicate event modeling frame ID "01"');
      const dFm = assertValidDiagnostic(eFm.diagnostic, dupFrontmatter, 'em-dup-frontmatter');
      expect(dFm.code).toBe('EM_DUPLICATE_FRAME_ID');
      expect(dFm.line).toBe(11);
      expect(dFm.column).toBe(6);
      expect(dFm.suggestion).toBe('  rf 02 cmd AddItem');
      await applySuggestionAndParse(dupFrontmatter, dFm.line, dFm.suggestion);
    });

    it('omits unsafe single-line Try: when three frames share the same duplicate ID (0% TRY_FAIL)', async () => {
      const tripleDup = ['eventmodeling', '  tf 01 ui A', '  tf 01 cmd B', '  tf 01 evt C'].join(
        '\n'
      );
      const err = await parseAndDiagnose(tripleDup);
      expect(err.message).toContain('Duplicate event modeling frame ID "01"');
      const diag = assertValidDiagnostic(err.diagnostic, tripleDup, 'em-dup-triple');
      expect(diag.code).toBe('EM_DUPLICATE_FRAME_ID');
      expect(diag.line).toBe(3);
      expect(diag.column).toBe(6);
      expect(diag.suggestion).toBeUndefined();
    });
  });

  describe('4. Top Body Diagnostics (All 9 Categories, Live-Verified 0% TRY_FAIL)', () => {
    it('diagnoses EM_FRAME_ID_SYNTAX on non-numeric, 4-digit, and missing frame IDs (plus frontmatter shift) with live-verified Try:', async () => {
      const frameIdCases: readonly { label: string; line: string }[] = [
        { label: 'alphanumeric-id', line: '  tf f1 evt Start' },
        { label: 'four-digit-id', line: '  tf 1000 evt Start' },
        { label: 'missing-id', line: '  tf evt Start' },
      ];

      for (const tc of frameIdCases) {
        const input = ['eventmodeling', tc.line].join('\n');
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `em-fid-${tc.label}`);
        expect(diag.code, tc.label).toBe('EM_FRAME_ID_SYNTAX');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.column, tc.label).toBe(6);
        expect(diag.suggestion, tc.label).toBe('  tf 01 evt Start');
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }

      const shifted = [
        '---',
        'title: Frame ID Shift',
        '---',
        '%% comment line 4',
        'eventmodeling',
        '  tf f1 evt Start',
      ].join('\n');
      const eShifted = await parseAndDiagnose(shifted);
      const dShifted = assertValidDiagnostic(eShifted.diagnostic, shifted, 'em-fid-frontmatter');
      expect(dShifted.code).toBe('EM_FRAME_ID_SYNTAX');
      expect(dShifted.line).toBe(6);
      expect(dShifted.column).toBe(6);
      expect(dShifted.suggestion).toBe('  tf 01 evt Start');
      await applySuggestionAndParse(shifted, dShifted.line, dShifted.suggestion);
    });

    it('diagnoses EM_ENTITY_TYPE_SYNTAX across all 10 casing and alias variants with live-verified Try:', async () => {
      const typeCases: readonly { bad: string; expectedPattern: RegExp }[] = [
        { bad: 'Command', expectedPattern: /^ {2}tf 01 (?:cmd|command) AddItem$/ },
        { bad: 'UI', expectedPattern: /^ {2}tf 01 ui AddItem$/ },
        { bad: 'Event', expectedPattern: /^ {2}tf 01 (?:evt|event) AddItem$/ },
        { bad: 'ReadModel', expectedPattern: /^ {2}tf 01 (?:rmo|readmodel) AddItem$/ },
        { bad: 'read-model', expectedPattern: /^ {2}tf 01 (?:rmo|readmodel) AddItem$/ },
        { bad: 'view', expectedPattern: /^ {2}tf 01 (?:rmo|readmodel) AddItem$/ },
        { bad: 'screen', expectedPattern: /^ {2}tf 01 ui AddItem$/ },
        { bad: 'Processor', expectedPattern: /^ {2}tf 01 (?:pcr|processor) AddItem$/ },
        { bad: 'automation', expectedPattern: /^ {2}tf 01 (?:pcr|processor) AddItem$/ },
        { bad: 'proc', expectedPattern: /^ {2}tf 01 (?:pcr|processor) AddItem$/ },
      ];

      for (const tc of typeCases) {
        const input = ['eventmodeling', `  tf 01 ${tc.bad} AddItem`].join('\n');
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `em-type-${tc.bad}`);
        expect(diag.code, tc.bad).toBe('EM_ENTITY_TYPE_SYNTAX');
        expect(diag.line, tc.bad).toBe(2);
        expect(diag.column, tc.bad).toBe(9);
        expect(diag.suggestion, tc.bad).toMatch(tc.expectedPattern);
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses EM_ARROW_SYNTAX on bad arrows (live-verified Try:) and invalid source frame targets (Try: omitted)', async () => {
      const arrowVariants = ['->', '-->', '=>'];
      for (const arrow of arrowVariants) {
        const input = [
          'eventmodeling',
          '  tf 01 ui CartUI',
          `  tf 02 cmd AddItem ${arrow} 01`,
        ].join('\n');
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `em-arrow-${arrow}`);
        expect(diag.code, arrow).toBe('EM_ARROW_SYNTAX');
        expect(diag.line, arrow).toBe(3);
        expect(diag.column, arrow).toBe(21);
        expect(diag.suggestion, arrow).toBe('  tf 02 cmd AddItem ->> 01');
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }

      const invalidTargets: readonly { label: string; target: string }[] = [
        { label: 'name-target', target: 'CartUI' },
        { label: 'four-digit-target', target: '1000' },
      ];
      for (const tc of invalidTargets) {
        const input = [
          'eventmodeling',
          '  tf 01 ui CartUI',
          `  tf 02 cmd AddItem ->> ${tc.target}`,
        ].join('\n');
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `em-arrow-target-${tc.label}`);
        expect(diag.code, tc.label).toBe('EM_ARROW_SYNTAX');
        expect(diag.line, tc.label).toBe(3);
        expect(diag.suggestion, `${tc.label} must omit Try:`).toBeUndefined();
      }
    });

    it('diagnoses EM_DATA_BLOCK_SYNTAX on single-line data/note blocks, indented/trailing close brace, unclosed {, multi-line inline {, and invalid backtick types', async () => {
      const singleLineData = ['eventmodeling', 'data AddItem { a: 1 }'].join('\n');
      const eSingleData = await parseAndDiagnose(singleLineData);
      const dSingleData = assertValidDiagnostic(
        eSingleData.diagnostic,
        singleLineData,
        'em-data-block-single-line-data'
      );
      expect(dSingleData.code).toBe('EM_DATA_BLOCK_SYNTAX');
      expect(dSingleData.line).toBe(2);
      expect(dSingleData.suggestion).toBeUndefined();

      const singleLineNote = ['eventmodeling', '  tf 01 ui CartUI', 'note 01 { hi }'].join('\n');
      const eSingleNote = await parseAndDiagnose(singleLineNote);
      const dSingleNote = assertValidDiagnostic(
        eSingleNote.diagnostic,
        singleLineNote,
        'em-data-block-single-line-note'
      );
      expect(dSingleNote.code).toBe('EM_DATA_BLOCK_SYNTAX');
      expect(dSingleNote.line).toBe(3);
      expect(dSingleNote.suggestion).toBeUndefined();

      const indentedClose = ['eventmodeling', 'data AddItem {', '  a: 1', '  }'].join('\n');
      const eIndented = await parseAndDiagnose(indentedClose);
      const dIndented = assertValidDiagnostic(
        eIndented.diagnostic,
        indentedClose,
        'em-data-block-indented-close'
      );
      expect(dIndented.code).toBe('EM_DATA_BLOCK_SYNTAX');
      if (dIndented.suggestion !== undefined) {
        await applySuggestionAndParse(indentedClose, dIndented.line, dIndented.suggestion);
      }

      const trailingClose = ['eventmodeling', 'data AddItem {', '  a: 1', '} extra'].join('\n');
      const eTrailing = await parseAndDiagnose(trailingClose);
      const dTrailing = assertValidDiagnostic(
        eTrailing.diagnostic,
        trailingClose,
        'em-data-block-trailing-close'
      );
      expect(dTrailing.code).toBe('EM_DATA_BLOCK_SYNTAX');
      if (dTrailing.suggestion !== undefined) {
        await applySuggestionAndParse(trailingClose, dTrailing.line, dTrailing.suggestion);
      }

      const unclosedData = ['eventmodeling', 'data AddItem {', '  a: 1'].join('\n');
      const eUnclosed = await parseAndDiagnose(unclosedData);
      const dUnclosed = assertValidDiagnostic(
        eUnclosed.diagnostic,
        unclosedData,
        'em-data-block-unclosed'
      );
      expect(dUnclosed.code).toBe('EM_DATA_BLOCK_SYNTAX');
      expect(dUnclosed.line).toBe(2);
      expect(dUnclosed.suggestion).toBeUndefined();

      const multiLineInline = ['eventmodeling', '  tf 01 cmd Add {', '  a: 1', '}'].join('\n');
      const eMultiInline = await parseAndDiagnose(multiLineInline);
      const dMultiInline = assertValidDiagnostic(
        eMultiInline.diagnostic,
        multiLineInline,
        'em-data-block-multiline-inline'
      );
      expect(dMultiInline.code).toBe('EM_DATA_BLOCK_SYNTAX');
      expect(dMultiInline.line).toBe(2);
      expect(dMultiInline.suggestion).toBeUndefined();

      const fixableBacktickCases: readonly {
        label: string;
        input: string;
        expectedLine: number;
        expectedTry: string;
      }[] = [
        {
          label: 'markdown-to-md',
          input: ['eventmodeling', 'data AddItem `markdown`', '{', '  hi', '}'].join('\n'),
          expectedLine: 2,
          expectedTry: 'data AddItem `md`',
        },
        {
          label: 'txt-to-text',
          input: ['eventmodeling', 'data AddItem `txt`', '{', '  hi', '}'].join('\n'),
          expectedLine: 2,
          expectedTry: 'data AddItem `text`',
        },
        {
          label: 'url-to-uri',
          input: ['eventmodeling', 'data AddItem `url`', '{', '  https://example.com', '}'].join(
            '\n'
          ),
          expectedLine: 2,
          expectedTry: 'data AddItem `uri`',
        },
        {
          label: 'uppercase-JSON-to-json',
          input: ['eventmodeling', '  tf 01 cmd Add `JSON` { "a": 1 }'].join('\n'),
          expectedLine: 2,
          expectedTry: '  tf 01 cmd Add `json` { "a": 1 }',
        },
      ];

      for (const tc of fixableBacktickCases) {
        const err = await parseAndDiagnose(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `em-backtick-${tc.label}`);
        expect(diag.code, tc.label).toBe('EM_DATA_BLOCK_SYNTAX');
        expect(diag.line, tc.label).toBe(tc.expectedLine);
        expect(diag.suggestion, tc.label).toBe(tc.expectedTry);
        await applySuggestionAndParse(tc.input, diag.line, diag.suggestion);
      }

      const yamlBacktick = ['eventmodeling', 'data AddItem `yaml`', '{', '  a: 1', '}'].join('\n');
      const eYaml = await parseAndDiagnose(yamlBacktick);
      const dYaml = assertValidDiagnostic(eYaml.diagnostic, yamlBacktick, 'em-backtick-yaml');
      expect(dYaml.code).toBe('EM_DATA_BLOCK_SYNTAX');
      expect(dYaml.line).toBe(2);
      expect(dYaml.suggestion).toBeUndefined();
    });

    it('diagnoses EM_DATA_REF_SYNTAX on single-bracket and unclosed data refs with live-verified Try:', async () => {
      const refCases: readonly { label: string; line: string }[] = [
        { label: 'single-brackets', line: '  tf 01 cmd AddItem [AddItemData]' },
        { label: 'unclosed-double-brackets', line: '  tf 01 cmd AddItem [[AddItemData]' },
      ];

      for (const tc of refCases) {
        const input = ['eventmodeling', tc.line].join('\n');
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `em-data-ref-${tc.label}`);
        expect(diag.code, tc.label).toBe('EM_DATA_REF_SYNTAX');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.column, tc.label).toBe(21);
        expect(diag.suggestion, tc.label).toBe('  tf 01 cmd AddItem [[AddItemData]]');
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses EM_ENTITY_ID_SYNTAX on hyphenated ASCII (live-verified Try:), quoted, and CJK entity IDs (Try: omitted)', async () => {
      const hyphenated = ['eventmodeling', '  tf 01 cmd Add-Item'].join('\n');
      const eHyphen = await parseAndDiagnose(hyphenated);
      const dHyphen = assertValidDiagnostic(eHyphen.diagnostic, hyphenated, 'em-eid-hyphen');
      expect(dHyphen.code).toBe('EM_ENTITY_ID_SYNTAX');
      expect(dHyphen.line).toBe(2);
      expect(dHyphen.suggestion).toBe('  tf 01 cmd Add_Item');
      await applySuggestionAndParse(hyphenated, dHyphen.line, dHyphen.suggestion);

      const quotedId = ['eventmodeling', '  tf 01 cmd "Add Item"'].join('\n');
      const eQuoted = await parseAndDiagnose(quotedId);
      const dQuoted = assertValidDiagnostic(eQuoted.diagnostic, quotedId, 'em-eid-quoted');
      expect(dQuoted.code).toBe('EM_ENTITY_ID_SYNTAX');
      expect(dQuoted.line).toBe(2);
      expect(dQuoted.suggestion).toBeUndefined();

      const cjkId = ['eventmodeling', '  tf 01 cmd 下单'].join('\n');
      const eCjk = await parseAndDiagnose(cjkId);
      const dCjk = assertValidDiagnostic(eCjk.diagnostic, cjkId, 'em-eid-cjk');
      expect(dCjk.code).toBe('EM_ENTITY_ID_SYNTAX');
      expect(dCjk.line).toBe(2);
      expect(dCjk.suggestion).toBeUndefined();
    });

    it('diagnoses EM_FRAME_KEYWORD_SYNTAX across TF, RF, TimeFrame, time-frame, and reset_frame with live-verified Try:', async () => {
      const kwCases: readonly { bad: string; expectedPattern: RegExp }[] = [
        { bad: 'TF', expectedPattern: /^ {2}tf 01 ui CartUI$/ },
        { bad: 'RF', expectedPattern: /^ {2}rf 01 ui CartUI$/ },
        { bad: 'TimeFrame', expectedPattern: /^ {2}(?:tf|timeframe) 01 ui CartUI$/ },
        { bad: 'time-frame', expectedPattern: /^ {2}(?:tf|timeframe) 01 ui CartUI$/ },
        { bad: 'reset_frame', expectedPattern: /^ {2}(?:rf|resetframe) 01 ui CartUI$/ },
      ];

      for (const tc of kwCases) {
        const input = ['eventmodeling', `  ${tc.bad} 01 ui CartUI`].join('\n');
        const err = await parseAndDiagnose(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `em-frame-kw-${tc.bad}`);
        expect(diag.code, tc.bad).toBe('EM_FRAME_KEYWORD_SYNTAX');
        expect(diag.line, tc.bad).toBe(2);
        expect(diag.column, tc.bad).toBe(3);
        expect(diag.suggestion, tc.bad).toMatch(tc.expectedPattern);
        await applySuggestionAndParse(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses EM_GWT_SYNTAX on missing given, missing then, and invalid gwt frame ID', async () => {
      const missingGiven = [
        'eventmodeling',
        '  tf 01 ui CartUI',
        '  gwt 01 when evt A then evt B',
      ].join('\n');
      const eMissingGiven = await parseAndDiagnose(missingGiven);
      const dMissingGiven = assertValidDiagnostic(
        eMissingGiven.diagnostic,
        missingGiven,
        'em-gwt-missing-given'
      );
      expect(dMissingGiven.code).toBe('EM_GWT_SYNTAX');
      expect(dMissingGiven.line).toBe(3);
      expect(dMissingGiven.suggestion).toBeUndefined();

      const missingThen = ['eventmodeling', '  tf 01 ui CartUI', '  gwt 01 given evt A'].join('\n');
      const eMissingThen = await parseAndDiagnose(missingThen);
      const dMissingThen = assertValidDiagnostic(
        eMissingThen.diagnostic,
        missingThen,
        'em-gwt-missing-then'
      );
      expect(dMissingThen.code).toBe('EM_GWT_SYNTAX');
      expect(dMissingThen.line).toBe(3);
      expect(dMissingThen.suggestion).toBeUndefined();

      const badFrameId = [
        'eventmodeling',
        '  tf 01 ui CartUI',
        '  gwt bad given evt A then evt B',
      ].join('\n');
      const eBadId = await parseAndDiagnose(badFrameId);
      const dBadId = assertValidDiagnostic(eBadId.diagnostic, badFrameId, 'em-gwt-bad-frame-id');
      expect(dBadId.code).toBe('EM_GWT_SYNTAX');
      expect(dBadId.line).toBe(3);
      if (dBadId.suggestion !== undefined) {
        await applySuggestionAndParse(badFrameId, dBadId.line, dBadId.suggestion);
      }
    });

    it('diagnoses EM_UNEXPECTED_STATEMENT on inline title colon (live-verified Try:), newline-shadowed metadata, unclosed /*, unclosed accDescr {, inline accDescr %% note, and unknown keyword', async () => {
      // Inline on the `eventmodeling` header line: removing `:` yields a live-valid diagram!
      const titleColon = ['eventmodeling title: Order Flow', '  tf 01 ui CartUI'].join('\n');
      const eTitleColon = await parseAndDiagnose(titleColon);
      const dTitleColon = assertValidDiagnostic(
        eTitleColon.diagnostic,
        titleColon,
        'em-unexpected-title-colon'
      );
      expect(dTitleColon.code).toBe('EM_UNEXPECTED_STATEMENT');
      expect(dTitleColon.line).toBe(1);
      expect(dTitleColon.suggestion).toBe('eventmodeling title Order Flow');
      await applySuggestionAndParse(titleColon, dTitleColon.line, dTitleColon.suggestion);

      // Standalone newline-shadowed `title` / `accTitle` / `accDescr` (upstream EM_ID precedes EM_TITLE):
      // Must explain the Mermaid v12.3.0 quirk clearly and omit unsafe single-line Try: (0% TRY_FAIL).
      for (const metaLine of ['  title Order Flow', '  accTitle: Order Flow', '  accDescr: Desc']) {
        const shadowed = ['eventmodeling', metaLine, '  tf 01 ui CartUI'].join('\n');
        const eShadowed = await parseAndDiagnose(shadowed);
        const dShadowed = assertValidDiagnostic(
          eShadowed.diagnostic,
          shadowed,
          `em-shadowed-meta-${metaLine.trim()}`
        );
        expect(dShadowed.code).toBe('EM_UNEXPECTED_STATEMENT');
        expect(dShadowed.line).toBe(2);
        expect(dShadowed.column).toBe(3);
        expect(dShadowed.hint).toContain('frontmatter');
        expect(dShadowed.suggestion).toBeUndefined();
      }

      const unclosedBlockComment = [
        'eventmodeling',
        '  /* unclosed block comment',
        '  tf 01 ui CartUI',
      ].join('\n');
      const eBlockComment = await parseAndDiagnose(unclosedBlockComment);
      const dBlockComment = assertValidDiagnostic(
        eBlockComment.diagnostic,
        unclosedBlockComment,
        'em-unexpected-unclosed-comment'
      );
      expect(dBlockComment.code).toBe('EM_UNEXPECTED_STATEMENT');
      expect(dBlockComment.line).toBe(2);
      expect(dBlockComment.suggestion).toBeUndefined();

      const unclosedAccDescr = ['eventmodeling accDescr {', '  Unclosed description'].join('\n');
      const eAccDescr = await parseAndDiagnose(unclosedAccDescr);
      const dAccDescr = assertValidDiagnostic(
        eAccDescr.diagnostic,
        unclosedAccDescr,
        'em-unexpected-unclosed-accdescr'
      );
      expect(dAccDescr.code).toBe('EM_UNEXPECTED_STATEMENT');
      expect(dAccDescr.line).toBe(1);
      expect(dAccDescr.suggestion).toBeUndefined();

      const inlineAccDescrComment = [
        'eventmodeling accDescr %% note',
        '  {',
        '    Body',
        '  }',
      ].join('\n');
      const eInlineAcc = await parseAndDiagnose(inlineAccDescrComment);
      const dInlineAcc = assertValidDiagnostic(
        eInlineAcc.diagnostic,
        inlineAccDescrComment,
        'em-unexpected-accdescr-inline-comment'
      );
      expect(dInlineAcc.code).toBe('EM_UNEXPECTED_STATEMENT');
      expect(dInlineAcc.line).toBe(1);
      expect(dInlineAcc.suggestion).toBeUndefined();

      const unknownStmt = ['eventmodeling', '  foobar 01 ui CartUI'].join('\n');
      const eUnknown = await parseAndDiagnose(unknownStmt);
      const dUnknown = assertValidDiagnostic(
        eUnknown.diagnostic,
        unknownStmt,
        'em-unexpected-unknown-keyword'
      );
      expect(dUnknown.code).toBe('EM_UNEXPECTED_STATEMENT');
      expect(dUnknown.line).toBe(2);
      expect(dUnknown.column).toBe(3);
      expect(dUnknown.suggestion).toBeUndefined();
    });
  });

  describe('5. CJK Full-Width Zero-FP & Exact UAX #11 visualColumn', () => {
    it('pinpoints full-width punctuation breaks with exact line, column, UAX #11 visualColumn, inner CJK preservation, and live-verified Try:', async () => {
      const fwCases: readonly {
        label: string;
        input: string;
        expectedLine: number;
        expectedCol: number;
        expectedVisualCol: number;
        expectedTryPattern: RegExp;
      }[] = [
        {
          label: 'fullwidth-arrow',
          input: ['eventmodeling', '  tf 01 ui CartUI', '  tf 02 cmd AddItem ——> 01'].join('\n'),
          expectedLine: 3,
          expectedCol: 21,
          expectedVisualCol: 21,
          expectedTryPattern: /^ {2}tf 02 cmd AddItem ->> 01$/,
        },
        {
          label: 'fullwidth-data-ref-brackets',
          input: ['eventmodeling', '  tf 01 cmd AddItem 【【AddItemData】】'].join('\n'),
          expectedLine: 2,
          expectedCol: 21,
          expectedVisualCol: 21,
          expectedTryPattern: /^ {2}tf 01 cmd AddItem \[\[AddItemData]]$/,
        },
        {
          label: 'fullwidth-inline-braces',
          input: ['eventmodeling', '  tf 01 cmd AddItem ｛ a: 1 ｝'].join('\n'),
          expectedLine: 2,
          expectedCol: 21,
          expectedVisualCol: 21,
          expectedTryPattern: /^ {2}tf 01 cmd AddItem { a: 1 }$/,
        },
        {
          label: 'fullwidth-curly-quotes-preserve-inner-cjk',
          input: ['eventmodeling', '  tf 01 cmd AddItem “中文：提示（2026）”'].join('\n'),
          expectedLine: 2,
          expectedCol: 21,
          expectedVisualCol: 21,
          expectedTryPattern: /^ {2}tf 01 cmd AddItem "中文：提示（2026）"$/,
        },
        {
          label: 'fullwidth-dot-in-qualified-name',
          input: ['eventmodeling', '  tf 01 cmd Cart。AddItem'].join('\n'),
          expectedLine: 2,
          expectedCol: 17,
          expectedVisualCol: 17,
          expectedTryPattern: /^ {2}tf 01 cmd Cart\.AddItem$/,
        },
        {
          label: 'ideographic-space-after-inline-title',
          input: 'eventmodeling title\u3000订单流程（2026）',
          expectedLine: 1,
          expectedCol: 20,
          expectedVisualCol: 20,
          expectedTryPattern: /^eventmodeling title 订单流程（2026）$/,
        },
      ];

      for (const tc of fwCases) {
        const err = await parseAndDiagnose(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `em-cjk-${tc.label}`);
        expect(diag.code, tc.label).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line, tc.label).toBe(tc.expectedLine);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.visualColumn, tc.label).toBe(tc.expectedVisualCol);
        expect(diag.pointer.indexOf('^'), tc.label).toBe(tc.expectedVisualCol - 1);
        expect(diag.suggestion, tc.label).toMatch(tc.expectedTryPattern);
        await applySuggestionAndParse(tc.input, diag.line, diag.suggestion);
      }
    });

    it('maintains zero false positives across all CJK safe zones when a downstream structural error occurs, and computes exact UAX #11 visualColumn shift', async () => {
      const zeroFpInput = [
        '---',
        'title: 中文前置标题（2026）：订单系统',
        '---',
        'eventmodeling title 中文标题（2026）：订单系统',
        '  %% 百分号注释：中文全角标点（合法）',
        '  // 斜杠注释：中文标点，合法；',
        '  /* 块注释：中文标点（2026）：ok */',
        '  tf 01 ui CartUI "内联说明：支持全角（2026），合法"',
        'data CartData {',
        '  label: "数据块：中文全角标点（2026），合法；"',
        '}',
        '  tf 02 Command AddItem',
      ].join('\n');

      const errZeroFp = await parseAndDiagnose(zeroFpInput);
      const diagZeroFp = assertValidDiagnostic(
        errZeroFp.diagnostic,
        zeroFpInput,
        'em-cjk-zero-fp-downstream'
      );
      expect(diagZeroFp.code).toBe('EM_ENTITY_TYPE_SYNTAX');
      expect(diagZeroFp.code).not.toBe('FULLWIDTH_PUNCTUATION');
      expect(diagZeroFp.line).toBe(12);
      expect(diagZeroFp.column).toBe(9);
      expect(diagZeroFp.suggestion).toMatch(/^ {2}tf 02 (?:cmd|command) AddItem$/);
      await applySuggestionAndParse(zeroFpInput, diagZeroFp.line, diagZeroFp.suggestion);

      const visualShiftInput = 'eventmodeling accDescr { 订单流程 } extra';
      const errShift = await parseAndDiagnose(visualShiftInput);
      const diagShift = assertValidDiagnostic(
        errShift.diagnostic,
        visualShiftInput,
        'em-cjk-visual-column-shift'
      );
      expect(diagShift.code).toBe('EM_UNEXPECTED_STATEMENT');
      expect(diagShift.line).toBe(1);
      expect(diagShift.column).toBe(33);
      expect(diagShift.visualColumn).toBe(37);
      expect(diagShift.pointer.indexOf('^')).toBe(36);
      expect(diagShift.suggestion).toBeUndefined();
    });
  });

  describe('6. D-011 Verbatim Preservation & Adversarial O(N)/O(L) Stress Suite', () => {
    it('preserves native MermaidParseError, Duplicate frame ID Error, and UnknownDiagramError fields verbatim with and without YAML frontmatter', async () => {
      const bareParse = ['eventmodeling', '  tf 01 Command AddItem'].join('\n');
      const fmParse = [
        '---',
        'title: EventModeling D-011 Parse',
        '---',
        'eventmodeling',
        '  tf 01 Command AddItem',
      ].join('\n');

      const bareParseErr = await parseAndDiagnose(bareParse);
      const fmParseErr = await parseAndDiagnose(fmParse);
      expect(bareParseErr.message).toMatch(/^Parsing failed:/);
      expect(fmParseErr.message).toBe(bareParseErr.message);
      expect(bareParseErr.result).toBeDefined();
      expect(fmParseErr.result).toBeDefined();

      const bareParseDiag = assertValidDiagnostic(
        bareParseErr.diagnostic,
        bareParse,
        'em-d011-parse-bare'
      );
      const fmParseDiag = assertValidDiagnostic(
        fmParseErr.diagnostic,
        fmParse,
        'em-d011-parse-frontmatter'
      );
      expect(bareParseDiag.code).toBe('EM_ENTITY_TYPE_SYNTAX');
      expect(bareParseDiag.line).toBe(2);
      expect(fmParseDiag.code).toBe('EM_ENTITY_TYPE_SYNTAX');
      expect(fmParseDiag.line).toBe(5);
      await applySuggestionAndParse(fmParse, fmParseDiag.line, fmParseDiag.suggestion);

      const bareDup = ['eventmodeling', '  tf 01 ui CartUI', '  tf 01 cmd AddItem'].join('\n');
      const fmDup = [
        '---',
        'title: EventModeling D-011 Dup',
        '---',
        'eventmodeling',
        '  tf 01 ui CartUI',
        '  tf 01 cmd AddItem',
      ].join('\n');

      const bareDupErr = await parseAndDiagnose(bareDup);
      const fmDupErr = await parseAndDiagnose(fmDup);
      expect(bareDupErr.message).toContain('Duplicate event modeling frame ID "01"');
      expect(fmDupErr.message).toBe(bareDupErr.message);

      const bareDupDiag = assertValidDiagnostic(bareDupErr.diagnostic, bareDup, 'em-d011-dup-bare');
      const fmDupDiag = assertValidDiagnostic(
        fmDupErr.diagnostic,
        fmDup,
        'em-d011-dup-frontmatter'
      );
      expect(bareDupDiag.code).toBe('EM_DUPLICATE_FRAME_ID');
      expect(bareDupDiag.line).toBe(3);
      expect(fmDupDiag.code).toBe('EM_DUPLICATE_FRAME_ID');
      expect(fmDupDiag.line).toBe(6);
      expect(fmDupDiag.suggestion).toBe('  tf 02 cmd AddItem');
      await applySuggestionAndParse(fmDup, fmDupDiag.line, fmDupDiag.suggestion);

      const unknownInput = ['EventModeling', '  tf 01 ui CartUI'].join('\n');
      const unknownErr = await parseAndDiagnose(unknownInput);
      expect(unknownErr.name).toBe('UnknownDiagramError');
      expect(unknownErr.message).toMatch(/no diagram type detected/i);
      const unknownDiag = assertValidDiagnostic(
        unknownErr.diagnostic,
        unknownInput,
        'em-d011-unknown'
      );
      expect(unknownDiag.code).toBe('HEADER_CASE_MISMATCH');
      expect(unknownDiag.suggestion).toBe('eventmodeling');
      await applySuggestionAndParse(unknownInput, unknownDiag.line, unknownDiag.suggestion);
    });

    it('processes 5,000+ line valid CJK comments/data blocks, fail-fast early error, and tail fullwidth error (P0-1 gate) in < 150ms each', () => {
      // Warm up JIT once
      buildErrorDiagnostic(
        new Error('Parsing failed:  Parse error on line 2, column 9: unexpected'),
        'eventmodeling\n  tf 01 Command AddItem',
        { diagramType: 'eventmodeling' }
      );

      const cjkChunk = [
        '  %% 中文注释：全角标点（2026）',
        '  // 单行注释：中文标点，合法',
        '  /* 块注释：中文标点；合法 */',
        'data BlockData {',
        '  label: "中文数据块：内容（2026）"',
        '}',
        '',
      ].join('\n');
      const cjkLines = cjkChunk.repeat(850);
      const fullwidthJunk = '  tf 02 cmd AddItem ——> 01；\n'.repeat(5_000);

      const probes: readonly {
        name: string;
        input: string;
        rawError: string;
        expectedCode: string;
        expectedLine: number;
      }[] = [
        {
          name: '5,103-line valid CJK comments + data blocks + tail entity type error',
          input: `eventmodeling\n  tf 01 ui CartUI\n${cjkLines}  tf 02 Command AddItem`,
          rawError: 'Parsing failed:  Parse error on line 5103, column 9: unexpected',
          expectedCode: 'EM_ENTITY_TYPE_SYNTAX',
          expectedLine: 5_103,
        },
        {
          name: '5,002-line early syntax error + 5,000 lines tail fullwidth (P0-1 O(1) gate)',
          input: `eventmodeling\n  tf 01 Command AddItem\n${fullwidthJunk}`,
          rawError: 'Parsing failed:  Parse error on line 2, column 9: unexpected',
          expectedCode: 'EM_ENTITY_TYPE_SYNTAX',
          expectedLine: 2,
        },
        {
          name: '5,103-line valid CJK comments + data blocks + tail fullwidth arrow (P0-1 gate)',
          input: `eventmodeling\n  tf 01 ui CartUI\n${cjkLines}  tf 02 cmd AddItem ——> 01`,
          rawError: 'Parsing failed:  Lexer error on line 5103, column 21: unexpected',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedLine: 5_103,
        },
      ];

      for (const probe of probes) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error(probe.rawError), probe.input, {
          diagramType: 'eventmodeling',
        });
        const elapsedMs = performance.now() - t0;

        expect(diag.code, probe.name).toBe(probe.expectedCode);
        expect(diag.line, probe.name).toBe(probe.expectedLine);
        expect((diag.hint ?? '').length, `${probe.name} bounded hint`).toBeLessThanOrEqual(400);
        expect(diag.suggestion, `${probe.name} (>2000 lines) must omit Try:`).toBeUndefined();
        expect(elapsedMs, `${probe.name} took ${elapsedMs.toFixed(1)}ms`).toBeLessThan(150);
      }
    });

    it('processes 45KB+ single-line floods (unclosed data, unclosed /*, fullwidth colon, hyphenated ID, -> arrow) in < 150ms each with bounded hints and omitted oversized Try:', () => {
      const arrowFlood = '-> 01 '.repeat(7_500);
      const probes: readonly {
        name: string;
        input: string;
        rawError: string;
        expectedCode: string;
        expectedLine: number;
        mustOmitTry: boolean;
      }[] = [
        {
          name: '45KB unclosed data block',
          input: `eventmodeling\ndata BigData {\n  ${'x'.repeat(45_000)}`,
          rawError: 'Parsing failed:  Lexer error on line 2, column 14: unexpected',
          expectedCode: 'EM_DATA_BLOCK_SYNTAX',
          expectedLine: 2,
          mustOmitTry: true,
        },
        {
          name: '45KB unclosed block comment',
          input: `eventmodeling\n/* ${'a'.repeat(45_000)}`,
          rawError: 'Parsing failed:  Lexer error on line 2, column 1: unexpected',
          expectedCode: 'EM_UNEXPECTED_STATEMENT',
          expectedLine: 2,
          mustOmitTry: true,
        },
        {
          name: '45KB fullwidth colon header flood',
          input: `eventmodeling${'：'.repeat(45_000)}\n  tf 01 ui CartUI`,
          rawError: 'Parsing failed:  Lexer error on line 1, column 14: unexpected',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedLine: 1,
          mustOmitTry: false,
        },
        {
          name: '45KB hyphenated ID flood',
          input: `eventmodeling\n  tf 01 cmd ${'a-'.repeat(22_500)}b`,
          rawError: 'Parsing failed:  Lexer error on line 2, column 14: unexpected',
          expectedCode: 'EM_ENTITY_ID_SYNTAX',
          expectedLine: 2,
          mustOmitTry: true,
        },
        {
          name: '45KB single-dash arrow flood',
          input: `eventmodeling\n  tf 01 ui CartUI\n  tf 02 cmd AddItem ${arrowFlood}`,
          rawError: 'Parsing failed:  Lexer error on line 3, column 21: unexpected',
          expectedCode: 'EM_ARROW_SYNTAX',
          expectedLine: 3,
          mustOmitTry: true,
        },
      ];

      for (const probe of probes) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error(probe.rawError), probe.input, {
          diagramType: 'eventmodeling',
        });
        const elapsedMs = performance.now() - t0;

        expect(diag.code, probe.name).toBe(probe.expectedCode);
        expect(diag.line, probe.name).toBe(probe.expectedLine);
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

    it('lazily scans 450K-newline early-error input in < 150ms without allocating per-line contexts (P2 #1)', () => {
      const input = `eventmodeling\n  tf 01 Command X${'\n'.repeat(450_000)}`;
      const t0 = performance.now();
      const diag = buildErrorDiagnostic(
        new Error('Parsing failed: Parse error on line 2, column 9: unexpected'),
        input,
        { diagramType: 'eventmodeling' }
      );
      const elapsedMs = performance.now() - t0;

      expect(diag.code).toBe('EM_ENTITY_TYPE_SYNTAX');
      expect(diag.line).toBe(2);
      expect(diag.column).toBe(9);
      expect(diag.suggestion).toBeUndefined();
      expect(elapsedMs, `450K-newline lazy scan took ${elapsedMs.toFixed(1)}ms`).toBeLessThan(150);
    });

    it('bounds scanEmTokenFullwidth on a 450KB fullwidth token flood (< 150ms) and reports overflow summary on 20 runs (P2 #2)', () => {
      const flood450k = `eventmodeling\n  tf 01 ui ${'Ａ'.repeat(450_000)}`;
      const t0 = performance.now();
      const diagFlood = buildErrorDiagnostic(
        new Error('Parsing failed: Lexer error on line 2, column 12: unexpected'),
        flood450k,
        { diagramType: 'eventmodeling' }
      );
      const elapsedMs = performance.now() - t0;

      expect(diagFlood.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diagFlood.line).toBe(2);
      expect((diagFlood.hint ?? '').length).toBeLessThanOrEqual(400);
      expect(diagFlood.suggestion).toBeUndefined();
      expect(elapsedMs, `450KB fullwidth token flood took ${elapsedMs.toFixed(1)}ms`).toBeLessThan(
        150
      );

      const twentyRuns = `eventmodeling\n  tf 01 ui ${'Ａa'.repeat(20)}`;
      const diagOverflow = buildErrorDiagnostic(
        new Error('Parsing failed: Lexer error on line 2, column 12: unexpected'),
        twentyRuns,
        { diagramType: 'eventmodeling' }
      );
      expect(diagOverflow.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diagOverflow.line).toBe(2);
      expect(diagOverflow.hint).toContain('and 14 more on line 2');
    });

    it('preserves non-empty truncated excerpt in > 160-char eventmodeling: header hint while omitting oversized Try: (P2 #3)', () => {
      const longHeader = `eventmodeling:${'x'.repeat(200)}\n  tf 01 ui CartUI`;
      const diag = buildErrorDiagnostic(
        new Error('No diagram type detected matching given configuration for text'),
        longHeader
      );

      expect(diag.code).toBe('EM_HEADER_SYNTAX');
      expect(diag.line).toBe(1);
      expect(diag.hint ?? '').not.toContain("character ''");
      expect(diag.hint ?? '').toContain(':');
      expect(diag.suggestion).toBeUndefined();
    });
  });

  describe('7. Round-1 Audit Regressions (P0 #1–#4 & P1 #5 Grammar-Parity Edge Cases)', () => {
    it('rejects reserved Langium keywords as EM_ID (zero TRY_FAIL + standalone EM_ENTITY_ID_SYNTAX) while allowing dotted segments like Cart.title', async () => {
      const multiDefectCases: readonly {
        label: string;
        input: string;
        expectedCode: string;
        expectedLine: number;
        expectedCol: number;
      }[] = [
        {
          label: 'bad-entity-type-plus-reserved-text-id',
          input: ['eventmodeling', '  tf 01 Command text'].join('\n'),
          expectedCode: 'EM_ENTITY_TYPE_SYNTAX',
          expectedLine: 2,
          expectedCol: 9,
        },
        {
          label: 'bad-data-ref-plus-reserved-data-id',
          input: ['eventmodeling', '  tf 01 cmd AddItem [data]'].join('\n'),
          expectedCode: 'EM_DATA_REF_SYNTAX',
          expectedLine: 2,
          expectedCol: 21,
        },
        {
          label: 'header-case-plus-reserved-json-data-name',
          input: ['EventModeling', 'data json {', '  a: 1', '}'].join('\n'),
          expectedCode: 'HEADER_CASE_MISMATCH',
          expectedLine: 1,
          expectedCol: 1,
        },
      ];

      for (const tc of multiDefectCases) {
        const err = await parseAndDiagnose(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `em-r1-p0-1-${tc.label}`);
        expect(diag.code, tc.label).toBe(tc.expectedCode);
        expect(diag.line, tc.label).toBe(tc.expectedLine);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, `${tc.label} must omit unsafe Try:`).toBeUndefined();
      }

      const standaloneReservedCases: readonly {
        label: string;
        input: string;
        expectedCol: number;
      }[] = [
        {
          label: 'reserved-event-id',
          input: ['eventmodeling', '  tf 01 evt event'].join('\n'),
          expectedCol: 13,
        },
        {
          label: 'reserved-json-data-name',
          input: ['eventmodeling', 'data json {', '  a: 1', '}'].join('\n'),
          expectedCol: 6,
        },
        {
          label: 'reserved-title-id',
          input: ['eventmodeling', '  tf 01 ui title'].join('\n'),
          expectedCol: 12,
        },
      ];

      for (const tc of standaloneReservedCases) {
        const err = await parseAndDiagnose(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `em-r1-p0-1-${tc.label}`);
        expect(diag.code, tc.label).toBe('EM_ENTITY_ID_SYNTAX');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, `${tc.label} must omit Try:`).toBeUndefined();
      }

      await assertParsesCleanly(
        ['eventmodeling', '  tf 01 ui Cart.title'].join('\n'),
        'em-r1-p0-1-valid-dotted-Cart.title'
      );
    });

    it('handles glued header comments: accepts eventmodeling%%comment, diagnoses glued // and /* with live-verified Try:, and suppresses multi-defect Try:', async () => {
      await assertParsesCleanly(
        ['eventmodeling%%comment', '  tf 01 ui CartUI'].join('\n'),
        'em-r1-p0-2-valid-glued-percent-comment'
      );

      const gluedSlash = ['eventmodeling//comment', '  tf 01 ui CartUI'].join('\n');
      const eSlash = await parseAndDiagnose(gluedSlash);
      const dSlash = assertValidDiagnostic(eSlash.diagnostic, gluedSlash, 'em-r1-p0-2-glued-slash');
      expect(dSlash.code).toBe('EM_HEADER_SYNTAX');
      expect(dSlash.line).toBe(1);
      expect(dSlash.column).toBe(14);
      expect(dSlash.suggestion).toBe('eventmodeling //comment');
      await applySuggestionAndParse(gluedSlash, dSlash.line, dSlash.suggestion);

      const gluedBlock = ['eventmodeling/*comment*/', '  tf 01 ui CartUI'].join('\n');
      const eBlock = await parseAndDiagnose(gluedBlock);
      const dBlock = assertValidDiagnostic(eBlock.diagnostic, gluedBlock, 'em-r1-p0-2-glued-block');
      expect(dBlock.code).toBe('EM_HEADER_SYNTAX');
      expect(dBlock.line).toBe(1);
      expect(dBlock.column).toBe(14);
      expect(dBlock.suggestion).toBe('eventmodeling /*comment*/');
      await applySuggestionAndParse(gluedBlock, dBlock.line, dBlock.suggestion);

      const multiDefect = ['eventmodeling//comment', '  tf 01 Command AddItem'].join('\n');
      const eMulti = await parseAndDiagnose(multiDefect);
      const dMulti = assertValidDiagnostic(
        eMulti.diagnostic,
        multiDefect,
        'em-r1-p0-2-glued-slash-multi-defect'
      );
      expect(dMulti.code).toBe('EM_HEADER_SYNTAX');
      expect(dMulti.line).toBe(1);
      expect(dMulti.column).toBe(14);
      expect(dMulti.suggestion).toBeUndefined();
    });

    it('handles valid col-1 } followed by statement or multi-line /* ... */ comment without false positives and tracks downstream errors and duplicates', async () => {
      await assertParsesCleanly(
        ['eventmodeling', 'data D1 {', '  a: 1', '} tf 01 ui CartUI'].join('\n'),
        'em-r1-p0-3-valid-close-brace-statement'
      );

      await assertParsesCleanly(
        [
          'eventmodeling',
          'data D1 {',
          '  a: 1',
          '} /* multi',
          '   comment */',
          '  tf 01 ui CartUI',
        ].join('\n'),
        'em-r1-p0-3-valid-close-brace-ml-comment'
      );

      const downstreamErr = [
        'eventmodeling',
        'data D1 {',
        '  a: 1',
        '} tf 01 ui CartUI',
        '  tf 02 Command AddItem',
      ].join('\n');
      const eDown = await parseAndDiagnose(downstreamErr);
      const dDown = assertValidDiagnostic(
        eDown.diagnostic,
        downstreamErr,
        'em-r1-p0-3-downstream-entity-type'
      );
      expect(dDown.code).toBe('EM_ENTITY_TYPE_SYNTAX');
      expect(dDown.line).toBe(5);
      expect(dDown.column).toBe(9);
      await applySuggestionAndParse(downstreamErr, dDown.line, dDown.suggestion);

      const dupAfterBrace = [
        'eventmodeling',
        'data D1 {',
        '  a: 1',
        '} tf 01 ui CartUI',
        '  tf 01 cmd AddItem',
      ].join('\n');
      const eDup = await parseAndDiagnose(dupAfterBrace);
      const dDup = assertValidDiagnostic(
        eDup.diagnostic,
        dupAfterBrace,
        'em-r1-p0-3-dup-after-brace'
      );
      expect(dDup.code).toBe('EM_DUPLICATE_FRAME_ID');
      expect(dDup.line).toBe(5);
      expect(dDup.column).toBe(6);
      expect(dDup.suggestion).toBe('  tf 02 cmd AddItem');
      await applySuggestionAndParse(dupAfterBrace, dDup.line, dDup.suggestion);
    });

    it('handles valid indented title after col-1 } newline and after inline /* note */ with zero false positives on downstream errors', async () => {
      await assertParsesCleanly(
        [
          'eventmodeling',
          'data D1 {',
          '  a: 1',
          '}',
          '  title Order Flow',
          '  tf 01 ui CartUI',
        ].join('\n'),
        'em-r1-p0-4-valid-title-after-close-brace'
      );

      await assertParsesCleanly(
        ['eventmodeling', '  /* note */ title Order Flow', '  tf 01 ui CartUI'].join('\n'),
        'em-r1-p0-4-valid-title-after-inline-comment'
      );

      const afterBraceErr = [
        'eventmodeling',
        'data D1 {',
        '  a: 1',
        '}',
        '  title Order Flow',
        '  tf 01 Command AddItem',
      ].join('\n');
      const eAfterBrace = await parseAndDiagnose(afterBraceErr);
      const dAfterBrace = assertValidDiagnostic(
        eAfterBrace.diagnostic,
        afterBraceErr,
        'em-r1-p0-4-downstream-after-brace-title'
      );
      expect(dAfterBrace.code).toBe('EM_ENTITY_TYPE_SYNTAX');
      expect(dAfterBrace.line).toBe(6);
      expect(dAfterBrace.column).toBe(9);
      await applySuggestionAndParse(afterBraceErr, dAfterBrace.line, dAfterBrace.suggestion);

      const afterCommentErr = [
        'eventmodeling',
        '  /* note */ title Order Flow',
        '  tf 01 Command AddItem',
      ].join('\n');
      const eAfterComment = await parseAndDiagnose(afterCommentErr);
      const dAfterComment = assertValidDiagnostic(
        eAfterComment.diagnostic,
        afterCommentErr,
        'em-r1-p0-4-downstream-after-comment-title'
      );
      expect(dAfterComment.code).toBe('EM_ENTITY_TYPE_SYNTAX');
      expect(dAfterComment.line).toBe(3);
      expect(dAfterComment.column).toBe(9);
      await applySuggestionAndParse(afterCommentErr, dAfterComment.line, dAfterComment.suggestion);
    });

    it('handles multi-line tf/rf continuations cleanly and catches raw { trailing comments after inline /* note */ without TRY_FAIL', async () => {
      const validMultilineFrame = [
        'eventmodeling',
        '  tf 01 ui CartUI',
        '  tf 02 cmd AddItem',
        '    ->> 01',
        '    [[AddItemData]]',
        '  data AddItemData {',
        '    productId: 7',
        '}',
      ].join('\n');
      await assertParsesCleanly(validMultilineFrame, 'em-r1-p1-5-valid-multiline-frame');

      const multilineWithDownstreamErr = [
        'eventmodeling',
        '  tf 01 ui CartUI',
        '  tf 02 cmd AddItem',
        '    ->> 01',
        '    [[AddItemData]]',
        '  data AddItemData {',
        '    productId: 7',
        '}',
        '  tf 03 Command Bad',
      ].join('\n');
      const eMultiFrame = await parseAndDiagnose(multilineWithDownstreamErr);
      const dMultiFrame = assertValidDiagnostic(
        eMultiFrame.diagnostic,
        multilineWithDownstreamErr,
        'em-r1-p1-5-multiline-frame-downstream-err'
      );
      expect(dMultiFrame.code).toBe('EM_ENTITY_TYPE_SYNTAX');
      expect(dMultiFrame.line).toBe(9);
      expect(dMultiFrame.column).toBe(9);
      await applySuggestionAndParse(
        multilineWithDownstreamErr,
        dMultiFrame.line,
        dMultiFrame.suggestion
      );

      const rawBraceComment = [
        'eventmodeling',
        '  /* note */ data D1 { %% bad',
        '  a: 1',
        '}',
      ].join('\n');
      const eRawBrace = await parseAndDiagnose(rawBraceComment);
      const dRawBrace = assertValidDiagnostic(
        eRawBrace.diagnostic,
        rawBraceComment,
        'em-r1-p1-5-raw-brace-comment'
      );
      expect(dRawBrace.code).toBe('EM_DATA_BLOCK_SYNTAX');
      expect(dRawBrace.line).toBe(2);
      expect(dRawBrace.suggestion).toBeUndefined();

      const multiDefectCmdFirst = [
        'eventmodeling',
        '  tf 01 Command AddItem',
        '  /* note */ data D1 { %% bad',
        '  a: 1',
        '}',
      ].join('\n');
      const eCmdFirst = await parseAndDiagnose(multiDefectCmdFirst);
      const dCmdFirst = assertValidDiagnostic(
        eCmdFirst.diagnostic,
        multiDefectCmdFirst,
        'em-r1-p1-5-multi-defect-cmd-first'
      );
      expect(dCmdFirst.code).toBe('EM_ENTITY_TYPE_SYNTAX');
      expect(dCmdFirst.line).toBe(2);
      expect(dCmdFirst.suggestion).toBeUndefined();

      const multiDefectDataFirst = [
        'eventmodeling',
        '  /* note */ data D1 { %% bad',
        '  a: 1',
        '}',
        '  tf 01 Command AddItem',
      ].join('\n');
      const eDataFirst = await parseAndDiagnose(multiDefectDataFirst);
      const dDataFirst = assertValidDiagnostic(
        eDataFirst.diagnostic,
        multiDefectDataFirst,
        'em-r1-p1-5-multi-defect-data-first'
      );
      expect(dDataFirst.code).toBe('EM_DATA_BLOCK_SYNTAX');
      expect(dDataFirst.line).toBe(2);
      expect(dDataFirst.suggestion).toBeUndefined();
    });
  });
});
