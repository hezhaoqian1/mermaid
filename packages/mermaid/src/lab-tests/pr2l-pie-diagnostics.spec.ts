import { describe, expect, it } from 'vitest';
import mermaidAPI from '../mermaidAPI.js';
import type { DiagnosticError, MermaidErrorDiagnostic } from '../errorDiagnostics.js';
import {
  buildErrorDiagnostic,
  isPieDiagram,
  scanPieStructure,
  simulatePatchedPie,
} from '../errorDiagnostics.js';

const parseAndCaptureError = async (
  code: string
): Promise<{ error: DiagnosticError; diagnostic: MermaidErrorDiagnostic }> => {
  try {
    await mermaidAPI.parse(code);
  } catch (err) {
    const error = err as DiagnosticError;
    expect(error.diagnostic).toBeDefined();
    return { error, diagnostic: error.diagnostic! };
  }
  throw new Error(`Expected pie parse to fail, but it succeeded:\n${code}`);
};

describe('PR #2L-1: pie diagnostics foundation', () => {
  describe('isPieDiagram predicate & Step 4 header normalization', () => {
    it('identifies pie diagrams while strictly rejecting error and unrelated words', () => {
      expect(isPieDiagram('pie')).toBe(true);
      expect(isPieDiagram('PIE')).toBe(true);
      expect(isPieDiagram('error', 'pie')).toBe(false);
      expect(isPieDiagram('flowchart', 'pie')).toBe(false);
      expect(isPieDiagram(undefined, 'pie')).toBe(true);
      expect(isPieDiagram(undefined, '  pie showData')).toBe(true);
      expect(isPieDiagram(undefined, '%%{init: {}}%% pie')).toBe(true);
      expect(isPieDiagram(undefined, 'pieChart')).toBe(true);
      expect(isPieDiagram(undefined, 'pie-chart')).toBe(true);
      expect(isPieDiagram(undefined, 'pieDiagram')).toBe(true);
      expect(isPieDiagram(undefined, 'pie:')).toBe(true);
      expect(isPieDiagram(undefined, 'piece')).toBe(false);
      expect(isPieDiagram(undefined, 'flowchart TD')).toBe(false);
    });

    it('normalizes case-mismatch and typo pie headers safely in Step 4', async () => {
      const { diagnostic: d1 } = await parseAndCaptureError('Pie\n  "A" : 50');
      expect(d1.code).toBe('HEADER_CASE_MISMATCH');
      expect(d1.line).toBe(1);
      expect(d1.column).toBe(1);
      expect(d1.suggestion).toBe('pie');

      const { diagnostic: d2 } = await parseAndCaptureError('PIE showdata\n  "A" : 50');
      expect(d2.code).toBe('HEADER_CASE_MISMATCH');
      expect(d2.suggestion).toBe('pie showData');
      await expect(mermaidAPI.parse(`${d2.suggestion}\n  "A" : 50`)).resolves.toBeTruthy();

      const { diagnostic: d3 } = await parseAndCaptureError('Pie title Sales\n  "A" : 50');
      expect(d3.code).toBe('HEADER_CASE_MISMATCH');
      expect(d3.suggestion).toBe('pie title Sales');
      await expect(mermaidAPI.parse(`${d3.suggestion}\n  "A" : 50`)).resolves.toBeTruthy();

      const { diagnostic: d4 } = await parseAndCaptureError('Pie:%% comment\n  "A" : 50');
      expect(d4.code).toBe('HEADER_CASE_MISMATCH');
      expect(d4.suggestion).toBe('pie %% comment');
      await expect(mermaidAPI.parse(`${d4.suggestion}\n  "A" : 50`)).resolves.toBeTruthy();

      const { diagnostic: d5 } = await parseAndCaptureError('Pie: %%{init: {}}%% bad\n  "A" : 50');
      expect(d5.code).toBe('HEADER_CASE_MISMATCH');
      expect(d5.suggestion).toBeUndefined();

      const { diagnostic: d6 } = await parseAndCaptureError('Pie showdata title Q1\n  "A" : 50');
      expect(d6.code).toBe('HEADER_CASE_MISMATCH');
      expect(d6.suggestion).toBe('pie showData title Q1');
      await expect(mermaidAPI.parse(`${d6.suggestion}\n  "A" : 50`)).resolves.toBeTruthy();
    });
  });

  describe('D-011 lock & exact Langium $cstNode location wiring for negative slice values', () => {
    it('preserves exact pieDb negative-value error message without synthetic error.hash and pins exact value coordinates across frontmatter, comments & accDescr', async () => {
      const code = [
        '---',
        'title: Budget Share',
        '---',
        'pie showData',
        '  accTitle: Budget breakdown',
        '  accDescr {',
        '    Quarterly spending',
        '  }',
        '  %% Invalid negative slice below',
        '  "Infra" : 60',
        '  "Refunds" : -15.5',
        '  "Ops" : 25',
      ].join('\n');

      const { error, diagnostic } = await parseAndCaptureError(code);
      expect(error.message).toBe(
        '"Refunds" has invalid value: -15.5. Negative values are not allowed in pie charts. All slice values must be >= 0.'
      );
      expect('hash' in error).toBe(false);
      expect(diagnostic.line).toBe(11);
      expect(diagnostic.column).toBe(15);
      expect(diagnostic.sourceLine).toBe('  "Refunds" : -15.5');
    });

    it('pins exact value line & column for multi-line quoted labels with negative values', async () => {
      const code = ['pie', '  "Line 1', 'Line 2" : -42'].join('\n');
      const { error, diagnostic } = await parseAndCaptureError(code);
      expect(error.message).toContain('Negative values are not allowed in pie charts');
      expect(diagnostic.line).toBe(3);
      expect(diagnostic.column).toBe(11);
    });

    it('pins exact value coordinates even when a duplicate label carries a negative value', async () => {
      const code = ['pie', '  "A" : 40', '  "A" : -5'].join('\n');
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.line).toBe(3);
      expect(diagnostic.column).toBe(9);
    });
  });

  describe('scanPieStructure & simulatePatchedPie exact parser parity', () => {
    it('agrees with live mermaidAPI.parse() on all valid pie chart forms', async () => {
      const validCases = [
        'pie',
        'pie showData',
        'pie title My Chart\n  "A" : 50',
        'pie showData title My Chart\n  "A" : 50',
        'pie "A" : 50',
        "pie\n  'SingleQuoted' : 42.5",
        'pie\n  "A" : 0\n  "B" : 0.5\n  "C" : 00.5',
        'pie\n  "A" : 10 %% inline comment',
        'pie\n  title : Spaced Colon\n  "A" : 10',
        'pie\n  "A" : 10\n  "A" : 20',
        'pie\n  "Line1\nLine2" : 10',
        'pie\n  "Esc\\"Quote" : 10',
        'pie title 销售分布（2026年）\n  accTitle: 销售\n  accDescr {\n    第一季度\n  }\n  "苹果" : 40',
      ];

      for (const code of validCases) {
        await expect(mermaidAPI.parse(code)).resolves.toBeTruthy();
        const structure = scanPieStructure(code.split('\n'), 0);
        expect(structure.valid, `Expected scanner valid=true for:\n${code}`).toBe(true);
      }
    });

    it('agrees with live mermaidAPI.parse() on real pie failures and records exact structural metadata', async () => {
      const invalidCases = [
        'pie:\n  "A" : 10',
        'pie ;\n  "A" : 10',
        'pieChart\n  "A" : 10',
        'pie chart\n  "A" : 10',
        'pie TD\n  "A" : 10',
        'pie showdata\n  "A" : 10',
        'pie show_data\n  "A" : 10',
        'pie show data\n  "A" : 10',
        'pie\n  showData\n  "A" : 10',
        'pie\n  title: Glued Colon\n  "A" : 10',
        'pie\n  Apples : 45',
        'pie\n  "Apples" 45',
        'pie\n  "Apples" = 45',
        'pie\n  "Apples" -> 45',
        'pie\n  "Apples" : 45%',
        'pie\n  "Apples" : 1,200',
        'pie\n  "Apples" : $100',
        'pie\n  "Apples" : .5',
        'pie\n  "Apples" : 5.',
        'pie\n  "Apples" : 05',
        'pie\n  "Apples" : +45',
        'pie\n  "Apples" : 1e3',
        'pie\n  "Apples" : "45"',
        'pie\n  "Apples" : 45;',
        'pie\n  "Apples" : 45,',
        'pie\n  "Apples" : -10',
        'pie\n  "Unclosed : 45',
        'pie\n  accDescr {\n    desc\n  "A" : 10',
      ];

      for (const code of invalidCases) {
        await expect(mermaidAPI.parse(code), `Expected live fail:\n${code}`).rejects.toThrow();
        const structure = scanPieStructure(code.split('\n'), 0);
        expect(structure.valid, `Expected scanner valid=false for:\n${code}`).toBe(false);
      }

      const neg = scanPieStructure(['pie', '  "Apples" : -10'], 0);
      expect(neg.firstNegativeSection).toEqual({
        line: 2,
        valueLine: 2,
        valueCol: 14,
        label: 'Apples',
        value: -10,
      });

      const unclosedAcc = scanPieStructure(['pie', '  accDescr {', '    desc'], 0);
      expect(unclosedAcc.unclosedAccDescrLine).toBe(2);

      const unclosedStr = scanPieStructure(['pie', '  "Unclosed : 45'], 0);
      expect(unclosedStr.unclosedString).toEqual({ line: 2, col: 3, quote: '"' });
    });

    it('gates single-line Try patches accurately via simulatePatchedPie', () => {
      expect(simulatePatchedPie(['pie', '  "Apples" : 45%'], 0, 2, '  "Apples" : 45')).toBe(true);
      expect(simulatePatchedPie(['pie', '  "Apples" : 45%'], 0, 2, '  "Apples" : -45')).toBe(false);
      expect(
        simulatePatchedPie(['pie', '  Apples : 45', '  Oranges : 55'], 0, 2, '  "Apples" : 45')
      ).toBe(false);
      expect(simulatePatchedPie(['pieChart', '  "A" : 50'], 0, 1, 'pie')).toBe(true);
    });
  });

  describe('O(N) 50KB adversarial performance & prototype-pollution safety', () => {
    it('scans and simulates 5 adversarial 50KB pie payloads in under 250ms each', () => {
      const payloads = [
        'pie\n' + Array.from({ length: 2000 }, (_, i) => `  "Slice ${i}" : ${i + 1}`).join('\n'),
        `pie\n  "${'x'.repeat(50_000)}" : 10`,
        `pie\n  ${'a'.repeat(50_000)} : 10`,
        `pie\n  "A" : ${'9'.repeat(45_000)}%`,
        'pie\n  accDescr {\n' + Array.from({ length: 1500 }, (_, i) => `    line ${i}`).join('\n'),
      ];

      for (const payload of payloads) {
        const rawLines = payload.split('\n');
        const t0 = performance.now();
        const structure = scanPieStructure(rawLines, 0);
        simulatePatchedPie(rawLines, 0, rawLines.length, '  "Fixed" : 10');
        buildErrorDiagnostic(new Error('Lexer error on line 2'), payload, { diagramType: 'pie' });
        expect(structure.lineContexts.length).toBe(rawLines.length);
        expect(performance.now() - t0).toBeLessThan(250);
      }
    });

    it('handles prototype-chain slice labels safely', async () => {
      const code = [
        'pie',
        '  "__proto__" : 40',
        '  "constructor" : 30',
        '  "prototype" : 20',
        '  "toString" : 10',
      ].join('\n');
      await expect(mermaidAPI.parse(code)).resolves.toBeTruthy();
      const structure = scanPieStructure(code.split('\n'), 0);
      expect(structure.valid).toBe(true);
      expect(structure.sections.map((s) => s.label)).toEqual([
        '__proto__',
        'constructor',
        'prototype',
        'toString',
      ]);
    });
  });

  describe('Red-team & audit regressions (P0 ReDoS, CST leaf spans, #entity; offset, header normalization & scanner parity)', () => {
    it('P0-1: locates negative value after 45,000-newline multi-line label in O(N) without ReDoS (< 500ms)', async () => {
      const doc = `pie\n  "${'\n'.repeat(45_000)}" : -1\n`;
      const t0 = performance.now();
      const { error, diagnostic } = await parseAndCaptureError(doc);
      const elapsed = performance.now() - t0;

      expect(elapsed).toBeLessThan(500);
      expect(error.message).toContain('-1');
      expect(diagnostic.line).toBe(45_002);
      expect(diagnostic.column).toBe(5);
      expect(diagnostic.endColumn).toBe(7);

      // Unmatched entity-sentinel prefix flood (`ﬂ°` repeated 22,000 times + trailing `¶ß`) stays strictly O(N)
      const entityFlood = `pie\n  "${'ﬂ°'.repeat(22_000)}¶ß" : -1\n`;
      const t1 = performance.now();
      const { diagnostic: dFlood } = await parseAndCaptureError(entityFlood);
      expect(performance.now() - t1).toBeLessThan(500);
      expect(dFlood.line).toBe(2);
      expect(dFlood.column).toBe(44_010);
    });

    it('P1-4: aligns exact negative value line/col/endColumn past bare %% lines, inline %% comments, and #entity; labels', async () => {
      // Bare `%%` line after multi-line negative slice (absorbed by Langium EOL)
      const multiBareComment = [
        'pie',
        '  "Line 1',
        '  Line 2" : -15.5',
        '  %%',
        '  "Ops" : 25',
      ].join('\n');
      const { diagnostic: d1 } = await parseAndCaptureError(multiBareComment);
      expect(d1.line).toBe(3);
      expect(d1.column).toBe(13);
      expect(d1.endColumn).toBe(18);

      // Bare `%%` line after single-line negative slice
      const singleBareComment = ['pie', '  "Refunds" : -15.5', '  %%', '  "Ops" : 25'].join('\n');
      const { diagnostic: d2 } = await parseAndCaptureError(singleBareComment);
      expect(d2.line).toBe(2);
      expect(d2.column).toBe(15);
      expect(d2.endColumn).toBe(20);

      // Inline `%%` comment must NOT widen endColumn
      const inlineComment = 'pie\n  "Refunds" : -15.5 %% quarterly refund';
      const { diagnostic: d3 } = await parseAndCaptureError(inlineComment);
      expect(d3.line).toBe(2);
      expect(d3.column).toBe(15);
      expect(d3.endColumn).toBe(20);

      // `#entity;` encoding (`#amp;` +2, `#35;` +3) must NOT push column past EOL
      const entitySingle = 'pie\n  "A #amp; B #35; C" : -15.5';
      const { diagnostic: d4 } = await parseAndCaptureError(entitySingle);
      expect(d4.line).toBe(2);
      expect(d4.column).toBe(24);
      expect(d4.endColumn).toBe(29);

      const entityMulti = 'pie\n  "Line #amp; 1\n  Line #35; 2" : -15.5';
      const { diagnostic: d5 } = await parseAndCaptureError(entityMulti);
      expect(d5.line).toBe(3);
      expect(d5.column).toBe(18);
      expect(d5.endColumn).toBe(23);
    });

    it('P1-2: lowercases mixed-case Title/TITLE after showData in HEADER_CASE_MISMATCH Try suggestions', async () => {
      for (const badHeader of [
        'Pie showdata TITLE Q1',
        'Pie showdata Title Q1',
        'Pie show_data TITLE Q1',
      ]) {
        const doc = `${badHeader}\n  "A" : 50`;
        const { diagnostic } = await parseAndCaptureError(doc);
        expect(diagnostic.code).toBe('HEADER_CASE_MISMATCH');
        expect(diagnostic.suggestion).toBe('pie showData title Q1');
        await expect(
          mermaidAPI.parse(`${diagnostic.suggestion}\n  "A" : 50`)
        ).resolves.toBeTruthy();
      }
    });

    it('covers scanPieStructure leading comments, missing-header inputs, multi-line accDescr, trailing backslash, CRLF, indented directive col & isPieDiagram pie%%comment', async () => {
      // Leading comments/blank lines + missing-header rejection
      expect(scanPieStructure(['%% intro', 'pie', '  "A" : 50'], 0).valid).toBe(true);
      expect(scanPieStructure(['', '  %%{init: {}}%%', 'pie', '  "A" : 50'], 0).valid).toBe(true);
      expect(scanPieStructure(['%% only comment'], 0).valid).toBe(false);
      expect(scanPieStructure([''], 0).valid).toBe(false);
      expect(scanPieStructure(['pie'], 5).valid).toBe(false);

      // Multi-line `accDescr\n{ ... }` matches live Langium
      const multiAcc = 'pie\n  accDescr\n  {\n    multi line brace\n  }\n  "A" : 10';
      await expect(mermaidAPI.parse(multiAcc)).resolves.toBeTruthy();
      expect(scanPieStructure(multiAcc.split('\n'), 0).valid).toBe(true);
      expect(
        simulatePatchedPie(
          ['pie', '  accDescr', '  {', '    desc', '  }', '  "A" : 10%'],
          0,
          6,
          '  "A" : 10'
        )
      ).toBe(true);
      expect(scanPieStructure(['pie', '  accDescr', '  "A" : 10'], 0).valid).toBe(false);

      // Trailing lone `\` vs escaped `\\` in multi-line string
      const loneBackslash = 'pie\n  "Line 1\\\nLine 2" : 10';
      await expect(mermaidAPI.parse(loneBackslash)).rejects.toThrow();
      expect(scanPieStructure(loneBackslash.split('\n'), 0).valid).toBe(false);

      const doubleBackslash = 'pie\n  "Line 1\\\\\nLine 2" : 10';
      await expect(mermaidAPI.parse(doubleBackslash)).resolves.toBeTruthy();
      expect(scanPieStructure(doubleBackslash.split('\n'), 0).valid).toBe(true);

      // Indented inline directive column offset
      const indentedDir = scanPieStructure(['pie', '  %%{init: {}}%% "Refunds" : -10'], 0);
      expect(indentedDir.firstNegativeSection?.valueCol).toBe(30);

      // Unnormalized CRLF trailing `\r`
      expect(scanPieStructure(['pie\r', '  "A" : 10   \r'], 0).valid).toBe(true);

      // `isPieDiagram` with `pie%%comment`
      expect(isPieDiagram(undefined, 'pie%%comment')).toBe(true);
      expect(isPieDiagram(undefined, 'piece')).toBe(false);
      expect(isPieDiagram('error', 'pie%%comment')).toBe(false);
    });
  });

  describe('PR #2L-2: pie top mistake detectors & zero-FP CJK full-width rules', () => {
    const applyLinePatch = (code: string, line: number, replacement: string): string => {
      const lines = code.split('\n');
      lines[line - 1] = replacement;
      return lines.join('\n');
    };

    it('diagnoses PIE_NEGATIVE_VALUE with exact CST span and live-verified Try suggestion (flagship #33)', async () => {
      const code = [
        '---',
        'title: Budget Share',
        '---',
        'pie showData',
        '  %% Invalid negative slice below',
        '  "Infra" : 60',
        '  "Refunds" : -15.5',
        '  "Ops" : 25',
      ].join('\n');
      const { error, diagnostic } = await parseAndCaptureError(code);
      expect(error.message).toContain('Negative values are not allowed in pie charts');
      expect(diagnostic.code).toBe('PIE_NEGATIVE_VALUE');
      expect(diagnostic.line).toBe(7);
      expect(diagnostic.column).toBe(15);
      expect(diagnostic.endColumn).toBe(20);
      expect(diagnostic.suggestion).toBe('"Refunds" : 15.5');
      await expect(
        mermaidAPI.parse(applyLinePatch(code, diagnostic.line, `  ${diagnostic.suggestion}`))
      ).resolves.toBeTruthy();

      // Multiple negative slices: keeps PIE_NEGATIVE_VALUE but omits invalid single-line Try
      const twoNeg = 'pie\n  "A" : -10\n  "B" : -20';
      const { diagnostic: d2 } = await parseAndCaptureError(twoNeg);
      expect(d2.code).toBe('PIE_NEGATIVE_VALUE');
      expect(d2.line).toBe(2);
      expect(d2.suggestion).toBeUndefined();
    });

    it('diagnoses PIE_UNQUOTED_LABEL for colon and wrong-separator slices (flagship #34)', async () => {
      const cases = [
        { code: 'pie\n  Apples : 45\n  "Oranges" : 55', line: 2, expected: '"Apples" : 45' },
        {
          code: 'pie\n  North America : 32.5%\n  "EMEA" : 67.5',
          line: 2,
          expected: '"North America" : 32.5',
        },
        { code: 'pie\n  Revenue = $1,200\n  "Cost" : 800', line: 2, expected: '"Revenue" : 1200' },
        { code: 'pie\n  Apples -> 45', line: 2, expected: '"Apples" : 45' },
        { code: 'pie\n  Apples - 45', line: 2, expected: '"Apples" : 45' },
        // Chinese unquoted label with valid Chinese parens must NOT trigger CJK FP!
        { code: 'pie\n  苹果（红富士） : 40', line: 2, expected: '"苹果（红富士）" : 40' },
      ];
      for (const tc of cases) {
        const { diagnostic } = await parseAndCaptureError(tc.code);
        expect(diagnostic.code, `expected PIE_UNQUOTED_LABEL for:\n${tc.code}`).toBe(
          'PIE_UNQUOTED_LABEL'
        );
        expect(diagnostic.line).toBe(tc.line);
        expect(diagnostic.suggestion).toBe(tc.expected);
        await expect(
          mermaidAPI.parse(applyLinePatch(tc.code, diagnostic.line, `  ${diagnostic.suggestion}`))
        ).resolves.toBeTruthy();
      }
    });

    it('diagnoses PIE_INVALID_VALUE across %, commas, currency, leading zero/dot/plus, scientific, quoted & missing values (flagship #35)', async () => {
      const fixableCases = [
        { code: 'pie\n  "Mobile" : 45%\n  "Desktop" : 55', expected: '"Mobile" : 45' },
        { code: 'pie\n  "Revenue" : 1,200', expected: '"Revenue" : 1200' },
        { code: 'pie\n  "Sales" : $100', expected: '"Sales" : 100' },
        { code: 'pie\n  "Cost" : 100 USD', expected: '"Cost" : 100' },
        { code: 'pie\n  "Small" : .5', expected: '"Small" : 0.5' },
        { code: 'pie\n  "Whole" : 5.', expected: '"Whole" : 5' },
        { code: 'pie\n  "Padded" : 05', expected: '"Padded" : 5' },
        { code: 'pie\n  "Gain" : +45', expected: '"Gain" : 45' },
        { code: 'pie\n  "Large" : 1e3', expected: '"Large" : 1000' },
        { code: 'pie\n  "Quoted" : "45"', expected: '"Quoted" : 45' },
        { code: 'pie\n  "Semi" : 45;', expected: '"Semi" : 45' },
      ];
      for (const tc of fixableCases) {
        const { diagnostic } = await parseAndCaptureError(tc.code);
        expect(diagnostic.code, `expected PIE_INVALID_VALUE for:\n${tc.code}`).toBe(
          'PIE_INVALID_VALUE'
        );
        expect(diagnostic.line).toBe(2);
        expect(diagnostic.suggestion).toBe(tc.expected);
        await expect(
          mermaidAPI.parse(applyLinePatch(tc.code, diagnostic.line, `  ${diagnostic.suggestion}`))
        ).resolves.toBeTruthy();
      }

      const unfixable = ['pie\n  "Apples" :', 'pie\n  "Apples" : forty'];
      for (const code of unfixable) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code).toBe('PIE_INVALID_VALUE');
        expect(diagnostic.suggestion).toBeUndefined();
      }
    });

    it('diagnoses PIE_MISSING_COLON and wrong separators on quoted labels', async () => {
      const cases = [
        { code: 'pie\n  "Apples" 45', expected: '"Apples" : 45' },
        { code: 'pie\n  "Apples" = 45', expected: '"Apples" : 45' },
        { code: 'pie\n  "Apples" -> 45%', expected: '"Apples" : 45' },
        { code: 'pie\n  "Apples" , 45', expected: '"Apples" : 45' },
      ];
      for (const tc of cases) {
        const { diagnostic } = await parseAndCaptureError(tc.code);
        expect(diagnostic.code).toBe('PIE_MISSING_COLON');
        expect(diagnostic.suggestion).toBe(tc.expected);
        await expect(
          mermaidAPI.parse(applyLinePatch(tc.code, diagnostic.line, `  ${diagnostic.suggestion}`))
        ).resolves.toBeTruthy();
      }

      const loneLabel = await parseAndCaptureError('pie\n  "Apples"');
      expect(loneLabel.diagnostic.code).toBe('PIE_MISSING_COLON');
      expect(loneLabel.diagnostic.suggestion).toBeUndefined();
    });

    it('diagnoses PIE_HEADER_SYNTAX and PIE_UNCLOSED_STRING cleanly', async () => {
      const headerCases = [
        { code: 'pie:\n  "A" : 50', line: 1, expected: 'pie' },
        { code: 'pie TD\n  "A" : 50', line: 1, expected: 'pie' },
        { code: 'pieChart\n  "A" : 50', line: 1, expected: 'pie' },
        { code: 'pie showdata\n  "A" : 50', line: 1, expected: 'pie showData' },
        { code: 'pie show_data title Q1\n  "A" : 50', line: 1, expected: 'pie showData title Q1' },
        { code: 'pie title: Q1\n  "A" : 50', line: 1, expected: 'pie title Q1' },
        { code: 'pie showData TITLE Q1\n  "A" : 50', line: 1, expected: 'pie showData title Q1' },
        { code: 'pie\n  title: Q1\n  "A" : 50', line: 2, expected: 'title Q1' },
        { code: 'pie\n  Title Q1\n  "A" : 50', line: 2, expected: 'title Q1' },
        { code: 'pie\n  accTitle My Chart\n  "A" : 50', line: 2, expected: 'accTitle: My Chart' },
        { code: 'pie\n  acctitle: My Chart\n  "A" : 50', line: 2, expected: 'accTitle: My Chart' },
      ];
      for (const tc of headerCases) {
        const { diagnostic } = await parseAndCaptureError(tc.code);
        expect(diagnostic.code, `expected PIE_HEADER_SYNTAX for:\n${tc.code}`).toBe(
          'PIE_HEADER_SYNTAX'
        );
        expect(diagnostic.line).toBe(tc.line);
        expect(diagnostic.suggestion).toBe(tc.expected);
        await expect(
          mermaidAPI.parse(applyLinePatch(tc.code, diagnostic.line, diagnostic.suggestion!))
        ).resolves.toBeTruthy();
      }

      const bodyShowData = await parseAndCaptureError('pie\n  showData\n  "A" : 50');
      expect(bodyShowData.diagnostic.code).toBe('PIE_HEADER_SYNTAX');
      expect(bodyShowData.diagnostic.line).toBe(2);

      const unclosedAcc = await parseAndCaptureError('pie\n  accDescr {\n    desc\n  "A" : 50');
      expect(unclosedAcc.diagnostic.code).toBe('PIE_HEADER_SYNTAX');
      expect(unclosedAcc.diagnostic.line).toBe(2);

      const unclosedStr = await parseAndCaptureError('pie\n  "Apples : 45');
      expect(unclosedStr.diagnostic.code).toBe('PIE_UNCLOSED_STRING');
      expect(unclosedStr.diagnostic.line).toBe(2);
      expect(unclosedStr.diagnostic.column).toBe(3);
      expect(unclosedStr.diagnostic.suggestion).toBe('"Apples" : 45');
      await expect(
        mermaidAPI.parse(
          applyLinePatch('pie\n  "Apples : 45', 2, `  ${unclosedStr.diagnostic.suggestion}`)
        )
      ).resolves.toBeTruthy();
    });

    it('fixes live CJK FP hijack on Chinese titles and detects full-width pie delimiters accurately (flagship #36)', async () => {
      // Previously hijacked on line 1 `（` by generic full-width scanner!
      const cjkTitleWithPct = 'pie title 销售分布（2026年）\n  "苹果" : 40%\n  "橙子" : 60';
      const { diagnostic: dPct } = await parseAndCaptureError(cjkTitleWithPct);
      expect(dPct.code).toBe('PIE_INVALID_VALUE');
      expect(dPct.line).toBe(2);
      expect(dPct.suggestion).toBe('"苹果" : 40');
      await expect(
        mermaidAPI.parse(applyLinePatch(cjkTitleWithPct, dPct.line, `  ${dPct.suggestion}`))
      ).resolves.toBeTruthy();

      // Valid Chinese parens inside quoted label must NOT trigger CJK FP
      const cjkQuotedWithPct = 'pie\n  "苹果（红富士）：一等品" : 40%';
      const { diagnostic: dQuoted } = await parseAndCaptureError(cjkQuotedWithPct);
      expect(dQuoted.code).toBe('PIE_INVALID_VALUE');
      expect(dQuoted.suggestion).toBe('"苹果（红富士）：一等品" : 40');

      const cjkCases = [
        {
          code: 'pie title 销售分布（2026年）\n  "苹果" ： 40\n  "橙子" : 60',
          line: 2,
          expected: '"苹果" : 40',
        },
        { code: 'pie\n  “苹果” ： 40\n  "橙子" : 60', line: 2, expected: '"苹果" : 40' },
        { code: "pie\n  ‘苹果’ ： 40\n  '橙子' : 60", line: 2, expected: "'苹果' : 40" },
        { code: 'pie\n  "苹果” : 40', line: 2, expected: '"苹果" : 40' },
        { code: 'pie\n  "苹果" : ４０', line: 2, expected: '"苹果" : 40' },
        { code: 'pie\n  "苹果" ： 40％', line: 2, expected: '"苹果" : 40' },
        { code: 'pie\n  "苹果" : 40；', line: 2, expected: '"苹果" : 40' },
        { code: 'pie\n  苹果 ： 40', line: 2, expected: '"苹果" : 40' },
        { code: 'pie\n  title：销售分布\n  "苹果" : 40', line: 2, expected: 'title 销售分布' },
        {
          code: 'pie\n  accTitle：销售分布\n  "苹果" : 40',
          line: 2,
          expected: 'accTitle: 销售分布',
        },
        {
          code: 'pie\n  accDescr ｛季度占比｝\n  "苹果" : 40',
          line: 2,
          expected: 'accDescr {季度占比}',
        },
        { code: 'pie：\n  "苹果" : 40', line: 1, expected: 'pie' },
        { code: 'pie “苹果” ： 40', line: 1, expected: 'pie "苹果" : 40' },
      ];
      for (const tc of cjkCases) {
        const { diagnostic } = await parseAndCaptureError(tc.code);
        expect(diagnostic.code, `expected FULLWIDTH_PUNCTUATION for:\n${tc.code}`).toBe(
          'FULLWIDTH_PUNCTUATION'
        );
        expect(diagnostic.line).toBe(tc.line);
        expect(diagnostic.suggestion).toBe(tc.expected);
        await expect(
          mermaidAPI.parse(applyLinePatch(tc.code, diagnostic.line, diagnostic.suggestion!)),
          `round-trip failed for:\n${tc.code} -> ${diagnostic.suggestion}`
        ).resolves.toBeTruthy();
      }
    });

    it('keeps full PR #2L-2 buildErrorDiagnostic strictly O(N) on 50KB adversarial inputs (< 250ms)', () => {
      const payloads = [
        `pie\n  ${'a '.repeat(25_000)}`,
        `pie\n  "A" : ${' '.repeat(45_000)}!`,
        `pie\n  accTitle${' '.repeat(45_000)}{`,
        `pie\n  ${'“'.repeat(25_000)} : 40`,
      ];
      for (const payload of payloads) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error('Lexer error on line 2'), payload, {
          diagramType: 'pie',
        });
        expect(diag.line).toBeGreaterThanOrEqual(1);
        expect(performance.now() - t0).toBeLessThan(250);
      }
    });

    it('guards audit edge cases (Title-prefix slices, non-destructive header suffix, CJK directive colons, multi-space accDescr, multi-slice unclosed quote, digit ideographic period & spaced pie full-width colon)', async () => {
      // P1 #1: `Titles : 45` must be PIE_UNQUOTED_LABEL, never hijacked as `title s : 45`
      const titleSlice = await parseAndCaptureError('pie\n  Titles : 45\n  "Other" : 55');
      expect(titleSlice.diagnostic.code).toBe('PIE_UNQUOTED_LABEL');
      expect(titleSlice.diagnostic.suggestion).toBe('"Titles" : 45');
      const titlebar = await parseAndCaptureError('pie Titlebar\n  "A" : 45');
      expect(titlebar.diagnostic.suggestion).toBeUndefined();

      // P1 #2: `pie: title My Sales` / `pie: showData` must NOT emit destructive `Try: pie`
      for (const destructiveHeader of [
        'pie: title My Sales\n  "A" : 50',
        'pie: showData\n  "A" : 50',
        'pie chart showData\n  "A" : 50',
      ]) {
        const res = await parseAndCaptureError(destructiveHeader);
        expect(res.diagnostic.code).toBe('PIE_HEADER_SYNTAX');
        expect(res.diagnostic.suggestion).toBeUndefined();
      }

      // P1 #3: directive mistakes containing CJK `：` + trailing number must NOT become pie slices
      const dirCjkTitle = await parseAndCaptureError('pie\n  title: 季度：2026\n  "苹果" : 40');
      expect(dirCjkTitle.diagnostic.code).toBe('PIE_HEADER_SYNTAX');
      expect(dirCjkTitle.diagnostic.suggestion).toBe('title 季度：2026');
      const dirCjkAcc = await parseAndCaptureError('pie\n  accTitle 季度：2026\n  "苹果" : 40');
      expect(dirCjkAcc.diagnostic.code).toBe('PIE_HEADER_SYNTAX');
      expect(dirCjkAcc.diagnostic.suggestion).toBe('accTitle: 季度：2026');

      // P1 #4: multi-space `accDescr   { desc } extra` must NOT turn into single-line `accDescr:`
      const multiSpaceAcc = await parseAndCaptureError(
        'pie\n  accDescr   { desc } extra\n  "A" : 40'
      );
      expect(multiSpaceAcc.diagnostic.suggestion).not.toBe('accDescr:  { desc } extra');

      // P2 #1: multi-slice unclosed quote & inline header unclosed quote
      const multiUnclosed = await parseAndCaptureError('pie\n  "Apples : 45\n  "Oranges" : 55');
      expect(multiUnclosed.diagnostic.code).toBe('PIE_UNCLOSED_STRING');
      expect(multiUnclosed.diagnostic.line).toBe(2);
      expect(multiUnclosed.diagnostic.suggestion).toBe('"Apples" : 45');
      const inlineUnclosed = await parseAndCaptureError('pie "Apples : 45');
      expect(inlineUnclosed.diagnostic.code).toBe('PIE_UNCLOSED_STRING');
      expect(inlineUnclosed.diagnostic.suggestion).toBe('pie "Apples" : 45');

      // P2 #2: `40。5` converts ideographic period between digits to decimal `.` (never `405`)
      const dotDecimal = await parseAndCaptureError('pie\n  "苹果" : 40。5');
      expect(dotDecimal.diagnostic.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dotDecimal.diagnostic.suggestion).toBe('"苹果" : 40.5');

      // P2 #3: spaced `pie ：` and `pie showData ：`
      const spacedPieColon = await parseAndCaptureError('pie ：\n  "苹果" : 40');
      expect(spacedPieColon.diagnostic.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(spacedPieColon.diagnostic.suggestion).toBe('pie');
      const spacedShowColon = await parseAndCaptureError('pie showData ：\n  "苹果" : 40');
      expect(spacedShowColon.diagnostic.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(spacedShowColon.diagnostic.suggestion).toBe('pie showData');
    });
  });
});
