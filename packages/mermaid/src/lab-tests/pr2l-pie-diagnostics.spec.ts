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
});
