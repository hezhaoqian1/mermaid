// cspell:ignore fullwidth swimlne bata swimlanes flowcharttd
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import type { DiagnosticError, MermaidErrorDiagnostic } from '../errorDiagnostics.js';
import { buildErrorDiagnostic, isSwimlaneDiagram } from '../errorDiagnostics.js';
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
    `Fixed swimlane diagram should parse cleanly:\n${patched}`
  ).resolves.toBeTruthy();
}

describe('PR #2AB Swimlane (`swimlane-beta`) Diagnostics & Adversarial Stress Suite', () => {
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

  describe('1. isSwimlaneDiagram Helper & D-011 Verbatim Error Preservation', () => {
    it('identifies swimlane diagram types and header fallbacks accurately without false positives', () => {
      expect(isSwimlaneDiagram('swimlane')).toBe(true);
      expect(isSwimlaneDiagram('swimlane-beta')).toBe(true);
      expect(isSwimlaneDiagram('  SWIMLANE-BETA  ')).toBe(true);
      expect(isSwimlaneDiagram(undefined, 'swimlane-beta LR')).toBe(true);
      expect(isSwimlaneDiagram('', '  swimlane-betaTD')).toBe(true);
      expect(isSwimlaneDiagram(undefined, 'swimlane-beta')).toBe(true);

      expect(isSwimlaneDiagram('flowchart', 'swimlane-beta LR')).toBe(false);
      expect(isSwimlaneDiagram('flowchart-v2', 'flowchart TD')).toBe(false);
      expect(isSwimlaneDiagram(undefined, 'flowchart TD')).toBe(false);
      expect(isSwimlaneDiagram(undefined, 'swimlane LR')).toBe(false);
      expect(isSwimlaneDiagram(undefined, 'sequenceDiagram')).toBe(false);
    });

    it('preserves Jison and UnknownDiagramError fields verbatim while attaching additive .diagnostic', async () => {
      const bare = ['swimlane-beta LR', '  subgraph Sales', '    A -> B', '  end'].join('\n');
      const withFm = [
        '---',
        'title: Order Swimlane',
        '---',
        '%% Comment line 4',
        'swimlane-beta LR',
        '  subgraph Sales',
        '    A -> B',
        '  end',
      ].join('\n');

      const bareErr = await captureParseError(bare);
      const fmErr = await captureParseError(withFm);

      expect(bareErr.message).toMatch(/^Parse error on line 3:/);
      expect(fmErr.message).toBe(bareErr.message);
      expect(fmErr.str).toBe(bareErr.str);
      expect(fmErr.hash).toEqual(bareErr.hash);

      expect(bareErr.hash).toBeDefined();
      expect(typeof bareErr.hash!.token).toBe('string');
      expect(Array.isArray(bareErr.hash!.expected)).toBe(true);

      const bareDiag = assertValidDiagnostic(bareErr.diagnostic, bare, 'swim-d011-bare');
      const fmDiag = assertValidDiagnostic(fmErr.diagnostic, withFm, 'swim-d011-fm');
      expect(bareDiag.code).toBe('FLOW_SINGLE_DASH_ARROW');
      expect(bareDiag.line).toBe(3);
      expect(fmDiag.code).toBe('FLOW_SINGLE_DASH_ARROW');
      expect(fmDiag.line).toBe(7);

      const unknownInput = ['swimlane LR', '  subgraph Sales', '    A --> B', '  end'].join('\n');
      const unknownErr = await captureParseError(unknownInput);
      expect(unknownErr.name).toBe('UnknownDiagramError');
      expect(unknownErr.message).toMatch(/no diagram type detected/i);
      const unknownDiag = assertValidDiagnostic(
        unknownErr.diagnostic,
        unknownInput,
        'swim-d011-unknown'
      );
      expect(unknownDiag.code).toBe('SWIMLANE_HEADER_SYNTAX');
      expect(unknownDiag.line).toBe(1);
      expect(unknownDiag.suggestion).toBe('swimlane-beta LR');
      await applySuggestionAndVerify(unknownInput, unknownDiag.line, unknownDiag.suggestion);
    });
  });

  describe('2. Swimlane Header Diagnostics (Missing Space, Fullwidth, Aliases, Case, Typos, Direction & Exclusions)', () => {
    const validBody = ['  subgraph Sales', '    A --> B', '  end'].join('\n');

    it('diagnoses HEADER_MISSING_SPACE on fused swimlane-beta directions with live-verified Try:', async () => {
      const cases: readonly [string, string][] = [
        ['swimlane-betaLR', 'swimlane-beta LR'],
        ['swimlane-betaTD', 'swimlane-beta TD'],
        ['swimlane-betaTB', 'swimlane-beta TB'],
        ['swimlane-betaRL', 'swimlane-beta RL'],
        ['swimlane-betaBT', 'swimlane-beta BT'],
      ];

      for (const [hdr, expectedTry] of cases) {
        const input = `${hdr}\n${validBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `swim-missing-space-${hdr}`);
        expect(diag.code, hdr).toBe('HEADER_MISSING_SPACE');
        expect(diag.line, hdr).toBe(1);
        expect(diag.column, hdr).toBe('swimlane-beta'.length + 1);
        expect(diag.suggestion, hdr).toBe(expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses FULLWIDTH_PUNCTUATION on swimlane header variants with live-verified Try:', async () => {
      const cases: readonly [string, string][] = [
        ['swimlane－beta', 'swimlane-beta'],
        ['swimlane—beta LR', 'swimlane-beta LR'],
        ['ｓｗｉｍｌａｎｅ-beta', 'swimlane-beta'],
        ['swimlane：LR', 'swimlane-beta LR'],
        ['swimlane-beta：', 'swimlane-beta'],
        ['swimlane-beta：LR', 'swimlane-beta LR'],
        ['swimlane-beta：horizontal', 'swimlane-beta LR'],
        ['swimlane-beta LR：', 'swimlane-beta LR'],
      ];

      for (const [hdr, expectedTry] of cases) {
        const input = `${hdr}\n${validBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `swim-fw-hdr-${hdr}`);
        expect(diag.code, hdr).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line, hdr).toBe(1);
        expect(diag.suggestion, hdr).toBe(expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses SWIMLANE_HEADER_SYNTAX for spaced headers, single-token aliases, and P0a colons with live-verified Try:', async () => {
      const spacedCases: readonly [string, string][] = [
        ['swimlane beta', 'swimlane-beta'],
        ['swimlanes beta TB', 'swimlane-beta TB'],
        ['swimlane diagram', 'swimlane-beta'],
        ['swimlane chart LR', 'swimlane-beta LR'],
        ['swim lane LR', 'swimlane-beta LR'],
        ['swim lanes vertical', 'swimlane-beta TB'],
      ];

      for (const [hdr, expectedTry] of spacedCases) {
        const input = `${hdr}\n${validBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `swim-spaced-${hdr}`);
        expect(diag.code, hdr).toBe('SWIMLANE_HEADER_SYNTAX');
        expect(diag.line, hdr).toBe(1);
        expect(diag.column, hdr).toBe(1);
        expect(diag.suggestion, hdr).toBe(expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      const aliasTokens: readonly string[] = [
        'swimlane',
        'swimlanes',
        'swimlanes-beta',
        'swimlane_beta',
        'swimlaneBeta',
        'swimlaneDiagram',
        'swimlane-diagram',
        'swimlanesDiagram',
        'swimlaneChart',
      ];

      for (const tok of aliasTokens) {
        const input = `${tok}\n${validBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `swim-alias-${tok}`);
        expect(diag.code, tok).toBe('SWIMLANE_HEADER_SYNTAX');
        expect(diag.line, tok).toBe(1);
        expect(diag.column, tok).toBe(1);
        expect(diag.suggestion, tok).toBe('swimlane-beta');
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      const colonCases: readonly [string, number, string][] = [
        ['swimlane-beta: LR', 14, 'swimlane-beta LR'],
        ['swimlane-beta:', 14, 'swimlane-beta'],
      ];
      for (const [hdr, expectedCol, expectedTry] of colonCases) {
        const input = `${hdr}\n${validBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `swim-colon-${hdr}`);
        expect(diag.code, hdr).toBe('SWIMLANE_HEADER_SYNTAX');
        expect(diag.line, hdr).toBe(1);
        expect(diag.column, hdr).toBe(expectedCol);
        expect(diag.suggestion, hdr).toBe(expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses HEADER_CASE_MISMATCH, UNKNOWN_DIAGRAM_TYPO, and FLOW_INVALID_DIRECTION with live-verified Try:', async () => {
      const caseHeaders: readonly [string, string][] = [
        ['Swimlane-beta LR', 'swimlane-beta LR'],
        ['SWIMLANE-BETA TB', 'swimlane-beta TB'],
        ['Swimlane-beta: LR', 'swimlane-beta LR'],
      ];
      for (const [hdr, expectedTry] of caseHeaders) {
        const input = `${hdr}\n${validBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `swim-case-${hdr}`);
        expect(diag.code, hdr).toBe('HEADER_CASE_MISMATCH');
        expect(diag.line, hdr).toBe(1);
        expect(diag.suggestion, hdr).toBe(expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      const typoHeaders: readonly [string, string][] = [
        ['swimlne-beta LR', 'swimlane-beta LR'],
        ['swimlane-bata TD', 'swimlane-beta TD'],
      ];
      for (const [hdr, expectedTry] of typoHeaders) {
        const input = `${hdr}\n${validBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `swim-typo-${hdr}`);
        expect(diag.code, hdr).toBe('UNKNOWN_DIAGRAM_TYPO');
        expect(diag.line, hdr).toBe(1);
        expect(diag.suggestion, hdr).toBe(expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      const invalidDirections: readonly [string, string][] = [
        ['swimlane-beta UP', 'swimlane-beta BT'],
        ['swimlane-beta horizontal', 'swimlane-beta LR'],
        ['swimlane-beta vertical', 'swimlane-beta TB'],
        ['swimlane-beta lr', 'swimlane-beta LR'],
      ];
      for (const [hdr, expectedTry] of invalidDirections) {
        const input = `${hdr}\n${validBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `swim-dir-${hdr}`);
        expect(diag.code, hdr).toBe('FLOW_INVALID_DIRECTION');
        expect(diag.line, hdr).toBe(1);
        expect(diag.hint, hdr).toMatch(/swimlane direction/i);
        expect(diag.suggestion, hdr).toBe(expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }
    });

    it('never false-positives SWIMLANE_HEADER_SYNTAX or suggests swimlane-beta on ordinary English words', async () => {
      const excludedWords = ['swim', 'swimming', 'swimmer', 'lane', 'lanes', 'airplane'];
      for (const word of excludedWords) {
        const input = `${word}\n  A --> B`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `swim-excl-${word}`);
        expect(diag.code, word).not.toBe('SWIMLANE_HEADER_SYNTAX');
        expect(diag.suggestion ?? '', word).not.toContain('swimlane-beta');
        expect(diag.hint ?? '', word).not.toContain('swimlane-beta');
      }
    });
  });

  describe('3. SWIMLANE_LANE_KEYWORD (Swimlane-Only, 0% TRY_FAIL & Zero-FP)', () => {
    it('diagnoses valid-to-patch lane/swimlane opener forms with live-verified subgraph Try:', async () => {
      const fixableLaneCases: readonly {
        label: string;
        input: string;
        expectedCol: number;
        expectedTry: string;
      }[] = [
        {
          label: 'lane Customer',
          input: ['swimlane-beta', '  lane Customer', '    A --> B', '  end'].join('\n'),
          expectedCol: 3,
          expectedTry: 'subgraph Customer',
        },
        {
          label: 'swimlane Sales',
          input: ['swimlane-beta LR', '  swimlane Sales', '    A --> B', '  end'].join('\n'),
          expectedCol: 3,
          expectedTry: 'subgraph Sales',
        },
        {
          label: 'lane "Customer Portal"',
          input: ['swimlane-beta', '  lane "Customer Portal"', '    A --> B', '  end'].join('\n'),
          expectedCol: 3,
          expectedTry: 'subgraph "Customer Portal"',
        },
        {
          label: 'lane cust [Customer Portal]',
          input: ['swimlane-beta', '  lane cust [Customer Portal]', '    A --> B', '  end'].join(
            '\n'
          ),
          expectedCol: 3,
          expectedTry: 'subgraph cust [Customer Portal]',
        },
        {
          label: 'lane: Customer',
          input: ['swimlane-beta', '  lane: Customer', '    A --> B', '  end'].join('\n'),
          expectedCol: 3,
          expectedTry: 'subgraph Customer',
        },
        {
          label: 'lane Customer { ... end',
          input: ['swimlane-beta', '  lane Customer {', '    A --> B', '  end'].join('\n'),
          expectedCol: 3,
          expectedTry: 'subgraph Customer',
        },
      ];

      for (const tc of fixableLaneCases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `swim-lane-${tc.label}`);
        expect(diag.code, tc.label).toBe('SWIMLANE_LANE_KEYWORD');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.hint, tc.label).toMatch(/subgraph <name> \.{3} end/i);
        expect(diag.suggestion, tc.label).toBe(tc.expectedTry);
        await applySuggestionAndVerify(tc.input, diag.line, diag.suggestion);
      }
    });

    it('omits Try: on all unsafe lane/swimlane constructs to guarantee 0% TRY_FAIL', async () => {
      const unsafeLaneCases: readonly { label: string; input: string }[] = [
        {
          label: 'unclosed-quote-lane',
          input: ['swimlane-beta', '  lane "Customer', '    A --> B', '  end'].join('\n'),
        },
        {
          label: 'missing-matching-end',
          input: ['swimlane-beta', '  lane Customer', '    A --> B'].join('\n'),
        },
        {
          label: 'unquoted-parens-title',
          input: ['swimlane-beta', '  lane Customer (VIP)', '    A --> B', '  end'].join('\n'),
        },
        {
          label: 'reserved-end-title',
          input: ['swimlane-beta', '  lane end', '    A --> B', '  end'].join('\n'),
        },
        {
          label: 'brace-closed-lane',
          input: ['swimlane-beta', '  lane Customer {', '    A --> B', '  }'].join('\n'),
        },
        {
          label: 'multiple-lane-blocks',
          input: [
            'swimlane-beta',
            '  lane Sales',
            '    A --> B',
            '  end',
            '  lane Support',
            '    B --> C',
            '  end',
          ].join('\n'),
        },
        {
          label: 'unquoted-cjk-parens-title',
          input: ['swimlane-beta', '  lane 前端（组）', '    A --> B', '  end'].join('\n'),
        },
      ];

      for (const tc of unsafeLaneCases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(
          err.diagnostic,
          tc.input,
          `swim-lane-unsafe-${tc.label}`
        );
        expect(diag.code, tc.label).toBe('SWIMLANE_LANE_KEYWORD');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.suggestion, `${tc.label} must omit unsafe Try:`).toBeUndefined();
      }
    });

    it('maintains zero false positives on valid lane/swimlane node IDs and on regular flowchart TD', async () => {
      const validLaneNodes = [
        'swimlane-beta',
        '  subgraph Sales',
        '    lane --> B',
        '    swimlane --> C',
        '    lane[My Lane] --> D',
        '    lane & swimlane --> E',
        '  end',
      ].join('\n');
      await expect(mermaidAPI.parse(validLaneNodes)).resolves.toBeTruthy();

      // Regular `flowchart TD` must NOT trigger SWIMLANE_LANE_KEYWORD
      const flowchartLane = ['flowchart TD', '  lane Customer', '  A --> B'].join('\n');
      const err = await captureParseError(flowchartLane);
      const diag = assertValidDiagnostic(err.diagnostic, flowchartLane, 'swim-no-fp-flowchart');
      expect(diag.code).not.toBe('SWIMLANE_LANE_KEYWORD');
    });
  });

  describe('4. Inherited Flowchart Diagnostics + YAML Frontmatter & %% Comment Offsets', () => {
    it('shifts UNCLOSED_SUBGRAPH accurately past YAML frontmatter + 2 %% comments and reports uppercase END & nested counts', async () => {
      const unclosedShifted = [
        '---',
        'title: Support Workflow',
        '---',
        '%% Lane definition starts below',
        '%% Second comment line',
        'swimlane-beta LR',
        '  subgraph Customer',
        '    A[Submit Ticket] --> B[Wait]',
      ].join('\n');
      const e1 = await captureParseError(unclosedShifted);
      const d1 = assertValidDiagnostic(e1.diagnostic, unclosedShifted, 'swim-unclosed-fm-shift');
      expect(d1.code).toBe('UNCLOSED_SUBGRAPH');
      expect(d1.line).toBe(7);
      expect(d1.column).toBe(3);
      expect(d1.suggestion).toBe('end');

      const upperEnd = ['swimlane-beta', '  subgraph Sales', '    A --> B', '  END'].join('\n');
      const eUpper = await captureParseError(upperEnd);
      const dUpper = assertValidDiagnostic(eUpper.diagnostic, upperEnd, 'swim-upper-end');
      expect(dUpper.code).toBe('UNCLOSED_SUBGRAPH');
      expect(dUpper.line).toBe(4);
      expect(dUpper.suggestion).toBe('end');
      await applySuggestionAndVerify(upperEnd, dUpper.line, dUpper.suggestion);

      const nestedUnclosed = [
        'swimlane-beta',
        '  subgraph Outer',
        '    subgraph Inner',
        '      A --> B',
      ].join('\n');
      const eNested = await captureParseError(nestedUnclosed);
      const dNested = assertValidDiagnostic(eNested.diagnostic, nestedUnclosed, 'swim-nested-sg');
      expect(dNested.code).toBe('UNCLOSED_SUBGRAPH');
      expect(dNested.hint).toContain("2 unclosed 'subgraph' blocks in total");
      expect(dNested.suggestion).toBe('end');
    });

    it('inherits extra end, single-dash & reversed arrows, unclosed delimiters, subgraph braces, and style diagnostics cleanly', async () => {
      // Extra `end`
      const extraEnd = ['swimlane-beta', '  subgraph Sales', '    A --> B', '  end', '  end'].join(
        '\n'
      );
      const eExtra = await captureParseError(extraEnd);
      const dExtra = assertValidDiagnostic(eExtra.diagnostic, extraEnd, 'swim-extra-end');
      expect(dExtra.code).toBe('FLOW_EXTRA_END');
      expect(dExtra.line).toBe(5);
      expect(dExtra.column).toBe(3);

      // Single-dash arrow (`A -> B`)
      const singleDash = ['swimlane-beta', '  subgraph Sales', '    A -> B', '  end'].join('\n');
      const eSingle = await captureParseError(singleDash);
      const dSingle = assertValidDiagnostic(eSingle.diagnostic, singleDash, 'swim-single-dash');
      expect(dSingle.code).toBe('FLOW_SINGLE_DASH_ARROW');
      expect(dSingle.line).toBe(3);
      expect(dSingle.suggestion).toBe('A --> B');
      await applySuggestionAndVerify(singleDash, dSingle.line, dSingle.suggestion);

      // Reversed arrow (`A <-- B` -> flipped `B --> A`)
      const reversed = ['swimlane-beta LR', '  subgraph Sales', '    A <-- B', '  end'].join('\n');
      const eRev = await captureParseError(reversed);
      const dRev = assertValidDiagnostic(eRev.diagnostic, reversed, 'swim-reversed-arrow');
      expect(dRev.code).toBe('FLOW_INVALID_ARROW');
      expect(dRev.line).toBe(3);
      expect(dRev.suggestion).toBe('B --> A');
      await applySuggestionAndVerify(reversed, dRev.line, dRev.suggestion);

      // Unclosed bracket, unclosed quote, unclosed pipe
      const unclosedBracket = [
        'swimlane-beta',
        '  subgraph Sales',
        '    A[Start --> B[End]',
        '  end',
      ].join('\n');
      const eBrk = await captureParseError(unclosedBracket);
      const dBrk = assertValidDiagnostic(eBrk.diagnostic, unclosedBracket, 'swim-unclosed-brk');
      expect(dBrk.code).toBe('FLOW_UNCLOSED_BRACKET');
      expect(dBrk.line).toBe(3);
      if (dBrk.suggestion !== undefined) {
        await applySuggestionAndVerify(unclosedBracket, dBrk.line, dBrk.suggestion);
      }

      const unclosedQuote = [
        'swimlane-beta',
        '  subgraph Sales',
        '    A["Start] --> B',
        '  end',
      ].join('\n');
      const eQuote = await captureParseError(unclosedQuote);
      const dQuote = assertValidDiagnostic(eQuote.diagnostic, unclosedQuote, 'swim-unclosed-quote');
      expect(dQuote.code).toBe('FLOW_UNCLOSED_QUOTE');
      expect(dQuote.line).toBe(3);
      if (dQuote.suggestion !== undefined) {
        await applySuggestionAndVerify(unclosedQuote, dQuote.line, dQuote.suggestion);
      }

      const unclosedPipe = [
        'swimlane-beta',
        '  subgraph Sales',
        '    A -->|Approved B',
        '  end',
      ].join('\n');
      const ePipe = await captureParseError(unclosedPipe);
      const dPipe = assertValidDiagnostic(ePipe.diagnostic, unclosedPipe, 'swim-unclosed-pipe');
      expect(dPipe.code).toBe('FLOW_UNCLOSED_PIPE');
      expect(dPipe.line).toBe(3);
      if (dPipe.suggestion !== undefined) {
        await applySuggestionAndVerify(unclosedPipe, dPipe.line, dPipe.suggestion);
      }

      // `subgraph Sales { ... end`
      const sgBrace = ['swimlane-beta', '  subgraph Sales {', '    A --> B', '  end'].join('\n');
      const eBrace = await captureParseError(sgBrace);
      const dBrace = assertValidDiagnostic(eBrace.diagnostic, sgBrace, 'swim-sg-brace');
      expect(dBrace.code).toBe('FLOW_SUBGRAPH_BRACE_SYNTAX');
      expect(dBrace.line).toBe(2);
      expect(dBrace.suggestion).toBe('subgraph Sales');
      await applySuggestionAndVerify(sgBrace, dBrace.line, dBrace.suggestion);

      // Invalid `style` semicolon separator & `=` assignment
      const badStyle = [
        'swimlane-beta',
        '  subgraph Sales',
        '    A --> B',
        '  end',
        '  style A fill:#f9f; stroke:#333;',
      ].join('\n');
      const eStyle = await captureParseError(badStyle);
      const dStyle = assertValidDiagnostic(eStyle.diagnostic, badStyle, 'swim-bad-style');
      expect(dStyle.code).toBe('FLOW_STYLE_SYNTAX');
      expect(dStyle.line).toBe(5);
      expect(dStyle.suggestion).toBe('style A fill:#f9f, stroke:#333');
      await applySuggestionAndVerify(badStyle, dStyle.line, dStyle.suggestion);

      const badStyleEq = [
        'swimlane-beta',
        '  subgraph Sales',
        '    A --> B',
        '  end',
        '  style A color = red',
      ].join('\n');
      const eStyleEq = await captureParseError(badStyleEq);
      const dStyleEq = assertValidDiagnostic(eStyleEq.diagnostic, badStyleEq, 'swim-bad-style-eq');
      expect(dStyleEq.code).toBe('FLOW_STYLE_SYNTAX');
      expect(dStyleEq.line).toBe(5);
      expect(dStyleEq.suggestion).toBe('style A color:red');
      await applySuggestionAndVerify(badStyleEq, dStyleEq.line, dStyleEq.suggestion);
    });
  });

  describe('5. Zero-FP CJK Fullwidth in swimlane-beta', () => {
    it('parses rich valid CJK swimlane labels, titles, and edge pipes with zero false positives', async () => {
      const validCjkSwimlane = [
        'swimlane-beta TB',
        '  subgraph SG1["前端（组）"]',
        '    A["用户（甲）：提交"] -->|"校验，通过"| B["后端（乙）"]',
        '  end',
      ].join('\n');
      await expect(mermaidAPI.parse(validCjkSwimlane)).resolves.toBeTruthy();
    });

    it('pinpoints full-width arrow and full-width pipe with exact CJK visualColumn while preserving valid CJK subgraph titles', async () => {
      const cjkArrow = [
        'swimlane-beta TB',
        '  subgraph SG1["核心域（2026）：主链路"]',
        '    A["前端"] ——> B["后端"]',
        '  end',
      ].join('\n');
      const eArrow = await captureParseError(cjkArrow);
      const dArrow = assertValidDiagnostic(eArrow.diagnostic, cjkArrow, 'swim-cjk-fw-arrow');
      expect(dArrow.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dArrow.line).toBe(3);
      expect(dArrow.column).toBe(13);
      // 4 spaces + `A["` (3) + `前端` (4 display cols) + `"] ` (3) = 14 visual cols before `——>`, so visualColumn = 15
      expect(dArrow.visualColumn).toBe(15);
      expect(dArrow.pointer.indexOf('^')).toBe(14);
      expect(dArrow.hint).not.toContain('核心域');
      expect(dArrow.suggestion).toBe('A["前端"] --> B["后端"]');
      await applySuggestionAndVerify(cjkArrow, dArrow.line, dArrow.suggestion);

      const cjkPipe = [
        'swimlane-beta LR',
        '  subgraph SG1["审核组（主）"]',
        '    A -->｜审核｜ B',
        '  end',
      ].join('\n');
      const ePipe = await captureParseError(cjkPipe);
      const dPipe = assertValidDiagnostic(ePipe.diagnostic, cjkPipe, 'swim-cjk-fw-pipe');
      expect(dPipe.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dPipe.line).toBe(3);
      expect(dPipe.column).toBe(10);
      expect(dPipe.visualColumn).toBe(10);
      expect(dPipe.suggestion).toBe('A -->|审核| B');
      await applySuggestionAndVerify(cjkPipe, dPipe.line, dPipe.suggestion);
    });
  });

  describe('6. Adversarial O(N)/O(L) Stress & Bounded-Hint Probes (< 150ms each, 0% TRY_FAIL)', () => {
    it('completes 45KB lane/header/fullwidth floods and 1,500 lane blocks in < 150ms each with bounded hints', () => {
      // Warm up JIT once
      buildErrorDiagnostic(new Error('Parse error on line 2:'), 'swimlane-beta\n  lane A\n  end', {
        diagramType: 'swimlane',
      });

      const probes: readonly {
        name: string;
        input: string;
        rawError: string;
        diagramType: string | undefined;
        expectedCode: string;
      }[] = [
        {
          name: '45KB lane title flood',
          input: `swimlane-beta\n  lane ${'A'.repeat(45_000)}\n    X --> Y\n  end`,
          rawError: 'Parse error on line 2:',
          diagramType: 'swimlane',
          expectedCode: 'SWIMLANE_LANE_KEYWORD',
        },
        {
          name: '1500 repeated lane blocks',
          input: `swimlane-beta\n${'  lane Sales\n    A --> B\n  end\n'.repeat(1_500)}`,
          rawError: 'Parse error on line 2:',
          diagramType: 'swimlane',
          expectedCode: 'SWIMLANE_LANE_KEYWORD',
        },
        {
          name: '45KB swimlane-beta header noise',
          input: `swimlane-beta ${'X'.repeat(45_000)}\n  subgraph S\n    A --> B\n  end`,
          rawError: 'Parse error on line 1:',
          diagramType: 'swimlane',
          expectedCode: 'FLOW_INVALID_DIRECTION',
        },
        {
          name: '45KB fullwidth arrow / CJK noise',
          input: `swimlane-beta\n  subgraph SG1\n    A["前端"] ${'——'.repeat(11_250)}> B["后端"]\n  end`,
          rawError: 'Parse error on line 3:',
          diagramType: 'swimlane',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
        },
        {
          name: '45KB fullwidth pipe noise',
          input: `swimlane-beta\n  subgraph SG1\n    A -->${'｜'.repeat(22_500)} B\n  end`,
          rawError: 'Parse error on line 3:',
          diagramType: 'swimlane',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
        },
      ];

      for (const probe of probes) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error(probe.rawError), probe.input, {
          diagramType: probe.diagramType,
        });
        const elapsedMs = performance.now() - t0;

        expect(diag.code, probe.name).toBe(probe.expectedCode);
        expect(diag.line, probe.name).toBeGreaterThanOrEqual(1);
        expect((diag.hint ?? '').length, `${probe.name} bounded hint`).toBeLessThan(400);
        expect(diag.suggestion, `${probe.name} must omit unsafe Try:`).toBeUndefined();
        expect(elapsedMs, `${probe.name} took ${elapsedMs.toFixed(1)}ms`).toBeLessThan(150);
      }
    });
  });

  describe('7. PR #2AB Round-1 Audit P1 Regressions', () => {
    it('P1 #1: normalizes HEADER_MISSING_SPACE across flowchart, graph, and swimlane-beta with 0% TRY_FAIL', async () => {
      const cases: readonly { label: string; input: string; expectedTry: string }[] = [
        {
          label: 'flowchart-ascii-colon',
          input: 'flowchartTD:\n  A --> B',
          expectedTry: 'flowchart TD',
        },
        {
          label: 'graph-fw-colon',
          input: 'graphLR：\n  A --> B',
          expectedTry: 'graph LR',
        },
        {
          label: 'flowchart-fw-semi',
          input: 'flowchartTD；\n  A --> B',
          expectedTry: 'flowchart TD',
        },
        {
          label: 'flowchart-lower-dir',
          input: 'flowcharttd\n  A --> B',
          expectedTry: 'flowchart TD',
        },
        {
          label: 'flowchart-inline-stmt',
          input: 'flowchartTD; A --> B',
          expectedTry: 'flowchart TD; A --> B',
        },
        {
          label: 'swimlane-inline-stmt',
          input: 'swimlane-betaLR; A --> B',
          expectedTry: 'swimlane-beta LR; A --> B',
        },
      ];

      for (const tc of cases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `swim-r1-p1-${tc.label}`);
        expect(diag.code, tc.label).toBe('HEADER_MISSING_SPACE');
        expect(diag.line, tc.label).toBe(1);
        expect(diag.suggestion, tc.label).toBe(tc.expectedTry);
        await applySuggestionAndVerify(tc.input, diag.line, diag.suggestion);
      }
    });

    it('P1 #2: preserves valid lane node/edge forms in swimlane-beta without SWIMLANE_LANE_KEYWORD hijack', async () => {
      const validLaneFormCases: readonly { label: string; laneLine: string }[] = [
        { label: 'v11-shape-metadata', laneLine: '    lane @{ shape: rect }' },
        { label: 'edge-id-arrow', laneLine: '    lane e1@--> B' },
        { label: 'circle-inline-edge', laneLine: '    lane o-- hi --o B' },
        { label: 'cross-dotted-inline-edge', laneLine: '    lane x-. hi .-x B' },
        { label: 'class-shorthand', laneLine: '    lane:::cls' },
      ];

      for (const tc of validLaneFormCases) {
        const input = [
          'swimlane-beta',
          '  subgraph Sales',
          tc.laneLine,
          '    A -> B',
          '  end',
        ].join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `swim-r1-p2-${tc.label}`);
        expect(diag.code, tc.label).toBe('FLOW_SINGLE_DASH_ARROW');
        expect(diag.code, tc.label).not.toBe('SWIMLANE_LANE_KEYWORD');
        expect(diag.line, tc.label).toBe(4);
        expect(diag.suggestion, tc.label).toBe('A --> B');
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      const fwArrowAfterMeta = [
        'swimlane-beta',
        '  subgraph Sales',
        '    lane @{ shape: rect } ——> B',
        '  end',
      ].join('\n');
      const errFw = await captureParseError(fwArrowAfterMeta);
      const diagFw = assertValidDiagnostic(
        errFw.diagnostic,
        fwArrowAfterMeta,
        'swim-r1-p2-meta-fw-arrow'
      );
      expect(diagFw.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diagFw.code).not.toBe('SWIMLANE_LANE_KEYWORD');
      expect(diagFw.line).toBe(3);
      expect(diagFw.suggestion).toBe('lane @{ shape: rect } --> B');
      await applySuggestionAndVerify(fwArrowAfterMeta, diagFw.line, diagFw.suggestion);
    });

    it('P1 #3: omits Try: on unsafe SWIMLANE_LANE_KEYWORD titles and when an unrelated subgraph brace defect exists', async () => {
      const unsafeCases: readonly { label: string; input: string }[] = [
        {
          label: 'unquoted-direction-lr',
          input: ['swimlane-beta', '  lane direction LR', '    A --> B', '  end'].join('\n'),
        },
        {
          label: 'quoted-direction-lr',
          input: ['swimlane-beta', '  lane "direction LR"', '    A --> B', '  end'].join('\n'),
        },
        {
          label: 'reserved-default',
          input: ['swimlane-beta', '  lane default', '    A --> B', '  end'].join('\n'),
        },
        {
          label: 'reserved-href-link',
          input: ['swimlane-beta', '  lane href link', '    A --> B', '  end'].join('\n'),
        },
        {
          label: 'trailing-end-word',
          input: ['swimlane-beta', '  lane Customer end', '    A --> B', '  end'].join('\n'),
        },
        {
          label: 'markdown-quote-opener',
          input: ['swimlane-beta', '  lane "`Customer"', '    A --> B', '  end'].join('\n'),
        },
        {
          label: 'unrelated-subgraph-brace',
          input: [
            'swimlane-beta',
            '  lane Sales',
            '    A --> B',
            '  end',
            '  subgraph Other {',
            '    C --> D',
            '  end',
          ].join('\n'),
        },
      ];

      for (const tc of unsafeCases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `swim-r1-p3-${tc.label}`);
        expect(diag.code, tc.label).toBe('SWIMLANE_LANE_KEYWORD');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.suggestion, `${tc.label} must omit unsafe Try:`).toBeUndefined();
      }
    });
  });
});
