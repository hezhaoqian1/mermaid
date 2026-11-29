import { describe, expect, it } from 'vitest';
import mermaidAPI from '../mermaidAPI.js';
import type { DiagnosticError, MermaidErrorDiagnostic } from '../errorDiagnostics.js';
import {
  buildErrorDiagnostic,
  isXyChartDiagram,
  scanXyChartStructure,
  simulatePatchedXyChart,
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
  throw new Error(`Expected xychart parse to fail, but it succeeded:\n${code}`);
};

describe('PR #2O-1: xychart diagnostics foundation', () => {
  describe('isXyChartDiagram predicate, Step 4 header normalization, & lookahead alignment', () => {
    it('identifies xychart / xychart-beta diagrams while strictly rejecting error and unrelated words', () => {
      expect(isXyChartDiagram('xychart')).toBe(true);
      expect(isXyChartDiagram('xychart-beta')).toBe(true);
      expect(isXyChartDiagram('XYCHART')).toBe(true);
      expect(isXyChartDiagram('error', 'xychart-beta')).toBe(false);
      expect(isXyChartDiagram('flowchart', 'xychart-beta')).toBe(false);
      expect(isXyChartDiagram(undefined, 'xychart-beta')).toBe(true);
      expect(isXyChartDiagram(undefined, '  xychart horizontal')).toBe(true);
      expect(isXyChartDiagram(undefined, '%%{init: {}}%% xychart-beta')).toBe(true);
      expect(isXyChartDiagram(undefined, 'xychart-beta%%comment')).toBe(true);
      expect(isXyChartDiagram(undefined, 'xychartChart')).toBe(true);
      expect(isXyChartDiagram(undefined, 'xy-chart')).toBe(true);
      expect(isXyChartDiagram(undefined, 'xy_chart')).toBe(true);
      expect(isXyChartDiagram(undefined, 'xycharts')).toBe(false);
      expect(isXyChartDiagram(undefined, 'flowchart TD')).toBe(false);
    });

    it('normalizes case-mismatch and typo xychart headers safely in Step 4', async () => {
      const { diagnostic: d1 } = await parseAndCaptureError('XYChart-beta\n  bar [1, 2]');
      expect(d1.code).toBe('HEADER_CASE_MISMATCH');
      expect(d1.line).toBe(1);
      expect(d1.column).toBe(1);
      expect(d1.suggestion).toBe('xychart-beta');
      await expect(mermaidAPI.parse(`${d1.suggestion}\n  bar [1, 2]`)).resolves.toBeTruthy();

      const { diagnostic: d2 } = await parseAndCaptureError('XYChart HORIZONTAL\n  bar [1, 2]');
      expect(d2.code).toBe('HEADER_CASE_MISMATCH');
      expect(d2.suggestion).toBe('xychart horizontal');
      await expect(mermaidAPI.parse(`${d2.suggestion}\n  bar [1, 2]`)).resolves.toBeTruthy();

      const { diagnostic: d3 } = await parseAndCaptureError('XYChart-beta:%% rev\n  bar [1, 2]');
      expect(d3.code).toBe('HEADER_CASE_MISMATCH');
      expect(d3.suggestion).toBe('xychart-beta %% rev');
      await expect(mermaidAPI.parse(`${d3.suggestion}\n  bar [1, 2]`)).resolves.toBeTruthy();

      const { diagnostic: d4 } = await parseAndCaptureError('xychrt-beta TD\n  bar [1, 2]');
      expect(d4.code).toBe('UNKNOWN_DIAGRAM_TYPO');
      expect(d4.suggestion).toBe('xychart-beta');
      await expect(mermaidAPI.parse(`${d4.suggestion}\n  bar [1, 2]`)).resolves.toBeTruthy();

      const { diagnostic: d5 } = await parseAndCaptureError(
        'XYChart-beta: %%{init: {}}%% bad\n  bar [1, 2]'
      );
      expect(d5.code).toBe('HEADER_CASE_MISMATCH');
      expect(d5.suggestion).toBeUndefined();
    });

    it('aligns xychart lookahead at statement boundaries vs unclosed brackets', async () => {
      const { diagnostic: colonErr } = await parseAndCaptureError(
        'xychart-beta\n  bar [10, 20]\n  : bad'
      );
      expect(colonErr.line).toBe(3);
      expect(colonErr.column).toBe(3);

      const { diagnostic: unclosed } = await parseAndCaptureError(
        'xychart-beta\n  bar [10, 20\n  line [1, 2]'
      );
      expect(unclosed.line).toBe(2);
    });
  });

  describe('scanXyChartStructure & simulatePatchedXyChart exact live parser parity', () => {
    it('agrees with live mermaidAPI.parse() on all valid xychart forms', async () => {
      const validCases = [
        'xychart-beta',
        'xychart',
        'xychart-beta horizontal\n  bar [1, 2]',
        'xychart-beta vertical\n  line [1, 2]',
        'xychart-beta HORIZONTAL\n  bar [1, 2]',
        'xychart-beta; bar [1, 2]',
        'xychart-beta horizontal bar [1, 2]',
        'xychart-beta%%comment\n  bar [1, 2]',
        'xychart-beta\n  xychart-beta\n  bar [1, 2]',
        'xychart-beta\n  title "Sales Revenue"\n  x-axis [jan, feb, mar]\n  y-axis "Revenue (in $)" 4000 --> 11000\n  bar [5000, 6000, 7500]\n  line [5000, 6000, 7500]',
        'xychart-beta\n  title "`Bold Title`"\n  x-axis "Months" ["一月", "二月"]\n  y-axis -5.5 --> +10.5\n  bar "Sales" [.5, -1.5]\n  line "Trend" [10 "ten", 20 "twenty"]',
        'xychart-beta\n  x-axis [1, 1.5, -2, a-b, c_d, e+f, g#1]\n  bar [10, 20, 30, 40, 50, 60, 70]',
        'xychart-beta\n  x-axis "Only Title"\n  y-axis "Only Y"\n  bar [1, 2]',
        'xychart-beta\n  x-axis 1 --> 10\n  bar [5, 10]; line [3, 8]',
        'xychart-beta\n  title "Sales" bar [1, 2]',
        'xychart-beta\n  x-axis 0 --> 10 bar [1, 2]',
        'xychart-beta\n  a%% comment\n  bar [1, 2]',
        'xychart-beta\n  accTitle: Revenue Chart\n  accDescr: Monthly split\n  bar [1, 2]',
        'xychart-beta\n  accTitle:\n  My Title\n  accDescr:\n  My Desc\n  bar [1, 2]',
        'xychart-beta\n  accTitle:',
        'xychart-beta\n  accDescr {}',
        'xychart-beta\n  accDescr {\n    Multi-line\n    note\n  }\n  bar [1, 2]',
        'xychart-beta\n  accDescr {\n    unclosed\n  bar [1, 2]',
        'xychart-beta\n  title "Line 1\n  Line 2"\n  bar [1, 2]',
        'xychart-beta\n  title "`Line 1\n  Line 2`"\n  bar [1, 2]',
        'xychart-beta\n  title "``"\n  bar [1, 2]',
        'xychart-beta\n  bar "Line 1\n  Line 2" [1, 2]',
        'xychart-beta\n  x-axis ["Line 1\n  Line 2", "Feb"]\n  bar [1, 2]',
        'xychart-beta\n  bar [10 "Line 1\n  Line 2", 20]',
        'xychart-beta\n  x-axis "" [a, b]\n  bar [1, 2]',
        'xychart-beta\n  x-axis "" 0 --> 10\n  y-axis "" 0 --> 10\n  bar "" [10 "", 20]',
      ];

      for (const code of validCases) {
        await expect(mermaidAPI.parse(code), `Expected live pass:\n${code}`).resolves.toBeTruthy();
        const structure = scanXyChartStructure(code.split('\n'), 0);
        expect(structure.valid, `Expected scanner valid=true for:\n${code}`).toBe(true);
      }
    });

    it('agrees with live mermaidAPI.parse() on real xychart failures and records structural metadata', async () => {
      const invalidCases = [
        'xychartChart\n  bar [1, 2]',
        'xychart-beta-extra\n  bar [1, 2]',
        'xychart-beta TD\n  bar [1, 2]',
        'xychart-beta:\n  bar [1, 2]',
        'xychart-beta\n  bar [1, 2]\n  xychart-beta',
        'xychart-beta\n  # hash comment\n  bar [1, 2]',
        'xychart-beta\n  title Sales (USD)\n  bar [1, 2]',
        'xychart-beta\n  title 销售趋势\n  bar [1, 2]',
        'xychart-beta\n  title\n  Sales',
        'xychart-beta\n  title ""\n  bar [1, 2]',
        'xychart-beta\n  x-axis [""]\n  bar [1]',
        'xychart-beta\n  x-axis [a, ""]\n  bar [1, 2]',
        'xychart-beta\n  y-axis ""\n  bar [1]',
        'xychart-beta\n  title vertically\n  bar [1]',
        'xychart-beta\n  title horizontally\n  bar [1]',
        'xychart-beta\n  x-axis [vertical1]\n  bar [1]',
        'xychart-beta\n  x-axis [horizontal_a]\n  bar [1]',
        'xychart-beta verticalfoo\n  bar [1]',
        'xychart-beta\n  title "unclosed\n  bar [1, 2]',
        'xychart-beta\n  title "`unclosed\n  bar [1, 2]',
        'xychart-beta\n  title "a" "b"',
        'xychart-beta\n  x-axis [一月, 二月]\n  bar [1, 2]',
        'xychart-beta\n  x-axis [bar, line]\n  bar [1, 2]',
        'xychart-beta\n  x-axis [vertical, horizontal]\n  bar [1, 2]',
        'xychart-beta\n  x-axis [foo-bar]\n  bar [1]',
        'xychart-beta\n  x-axis 2024 [jan, feb]\n  bar [1, 2]',
        'xychart-beta\n  x-axis 0',
        'xychart-beta\n  x-axis []',
        'xychart-beta\n  x-axis [jan, feb,]',
        'xychart-beta\n  x-axis [\n    a,\n    b\n  ]',
        'xychart-beta\n  y-axis 0 -> 100',
        'xychart-beta\n  y-axis [Low, High]',
        'xychart-beta\n  y-axis 0',
        'xychart-beta\n  y-axis',
        'xychart-beta\n  bar: [10, 20]',
        'xychart-beta\n  bar [10, 20,]',
        'xychart-beta\n  bar []',
        'xychart-beta\n  bar [10 20]',
        'xychart-beta\n  bar [10, "20"]',
        'xychart-beta\n  bar [10, N/A]',
        'xychart-beta\n  bar [10, 20\n  line [1, 2]',
        'xychart-beta\n  bar [\n    10,\n    20\n  ]',
        'xychart-beta\n  bar [10, 20] extra',
        'xychart-beta\n  bar "Line 1\n  Line 2"\n  line [1, 2]',
      ];

      for (const code of invalidCases) {
        await expect(mermaidAPI.parse(code), `Expected live fail:\n${code}`).rejects.toThrow();
        const structure = scanXyChartStructure(code.split('\n'), 0);
        expect(structure.valid, `Expected scanner valid=false for:\n${code}`).toBe(false);
      }

      const unclosedQuote = scanXyChartStructure(
        ['xychart-beta', '  title "unclosed', '  bar [1, 2]'],
        0
      );
      expect(unclosedQuote.unclosedQuoteLine).toBe(2);

      const unclosedAcc = scanXyChartStructure(
        ['xychart-beta', '  accDescr {', '    desc', '  bar [1, 2]'],
        0
      );
      expect(unclosedAcc.unclosedAccDescrLine).toBe(2);
      expect(unclosedAcc.plotCount).toBe(0);
      expect(unclosedAcc.valid).toBe(true);

      // Leading comments, CRLF, missing-header rejection
      expect(scanXyChartStructure(['%% intro', 'xychart-beta', '  bar [1, 2]'], 0).valid).toBe(
        true
      );
      expect(scanXyChartStructure(['xychart-beta\r', '  bar [1, 2]\r'], 0).valid).toBe(true);
      expect(scanXyChartStructure(['%% only comment'], 0).valid).toBe(false);
      expect(scanXyChartStructure([''], 0).valid).toBe(false);
      expect(scanXyChartStructure(['xychart-beta'], 5).valid).toBe(false);
    });

    it('gates single-line Try patches accurately via simulatePatchedXyChart', () => {
      expect(
        simulatePatchedXyChart(
          ['xychart-beta', '  y-axis 0 -> 100', '  bar [10, 20]'],
          0,
          2,
          '  y-axis 0 --> 100'
        )
      ).toBe(true);
      expect(
        simulatePatchedXyChart(['xychart-beta', '  bar: [10, 20]'], 0, 2, '  bar [10, 20]')
      ).toBe(true);
      expect(
        simulatePatchedXyChart(['xychart-beta', '  bar [10, 20,]'], 0, 2, '  bar [10, 20]')
      ).toBe(true);
      expect(simulatePatchedXyChart(['xychart-beta', '  bar [10, 20,]'], 0, 2, '  bar []')).toBe(
        false
      );
      expect(
        simulatePatchedXyChart(
          ['xychart-beta', '  title 销售趋势', '  bar [1, 2]'],
          0,
          2,
          '  title "销售趋势"'
        )
      ).toBe(true);
    });
  });

  describe('O(N) 50KB adversarial performance & prototype-pollution safety', () => {
    it('scans and simulates 6 adversarial 50KB xychart payloads in under 250ms each', () => {
      const payloads = [
        `xychart-beta\n  bar [${Array.from({ length: 8000 }, (_, i) => String(i)).join(', ')}]`,
        `xychart-beta\n  x-axis [${Array.from({ length: 4000 }, (_, i) => `"cat${i}"`).join(', ')}]\n  bar [1, 2]`,
        `xychart-beta\n  title "${'x'.repeat(50_000)}"\n  bar [1, 2]`,
        `xychart-beta\n  title "${'x'.repeat(50_000)}`,
        `xychart-beta\n  ${' '.repeat(45_000)}bar [10, 20,]`,
        `xychart-beta\n  y-axis ${'0 '.repeat(12_000)}-> 100`,
        `xychart-beta\n  bar 【${'10，'.repeat(10_000)}20】`,
        'xychart-beta\n' + Array.from({ length: 2000 }, () => '  bar [1, 2, 3]').join('\n'),
      ];

      for (const payload of payloads) {
        const rawLines = payload.split('\n');
        const t0 = performance.now();
        const structure = scanXyChartStructure(rawLines, 0);
        simulatePatchedXyChart(rawLines, 0, rawLines.length, '  bar [1, 2]');
        buildErrorDiagnostic(new Error('Parse error on line 2'), payload, {
          diagramType: 'xychart',
        });
        expect(structure.lineContexts.length).toBe(rawLines.length);
        expect(performance.now() - t0).toBeLessThan(250);
      }
    });

    it('handles prototype-chain labels safely', async () => {
      const code = [
        'xychart-beta',
        '  title "__proto__"',
        '  x-axis [constructor, prototype, toString]',
        '  bar [1, 2, 3]',
      ].join('\n');
      await expect(mermaidAPI.parse(code)).resolves.toBeTruthy();
      const structure = scanXyChartStructure(code.split('\n'), 0);
      expect(structure.valid).toBe(true);
      expect(structure.plotCount).toBe(1);
    });
  });
});

const applyLineSuggestion = (code: string, lineNumber: number, suggestion: string): string => {
  const lines = code.split('\n');
  lines[lineNumber - 1] = suggestion;
  return lines.join('\n');
};

describe('PR #2O-2: xychart common mistakes & zero-FP CJK full-width diagnostics', () => {
  describe('XYCHART_HEADER_SYNTAX & XYCHART_NO_PLOT', () => {
    it('diagnoses invalid headers, stray header colons, and unsupported orientations with round-trip Try', async () => {
      const cases = [
        { code: 'xychartChart\n  bar [1, 2]', expected: 'xychart-beta' },
        { code: 'xychart-beta-extra\n  bar [1, 2]', expected: 'xychart-beta' },
        { code: 'xychart-beta:\n  bar [1, 2]', expected: 'xychart-beta' },
        { code: 'xychart-beta: horizontal\n  bar [1, 2]', expected: 'xychart-beta horizontal' },
        { code: 'xychart-beta TD\n  bar [1, 2]', expected: 'xychart-beta' },
        { code: 'xychart-beta landscape\n  bar [1, 2]', expected: 'xychart-beta horizontal' },
        { code: 'xychart-beta portrait\n  bar [1, 2]', expected: 'xychart-beta vertical' },
        {
          code: '  %%{init: {}}%% xychart-beta:\n  bar [1, 2]',
          expected: '%%{init: {}}%% xychart-beta',
        },
      ];

      for (const { code, expected } of cases) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, code).toBe('XYCHART_HEADER_SYNTAX');
        expect(diagnostic.line, code).toBe(1);
        expect(diagnostic.suggestion, code).toBe(expected);
        await expect(
          mermaidAPI.parse(applyLineSuggestion(code, diagnostic.line, diagnostic.suggestion!))
        ).resolves.toBeTruthy();
      }

      // Hyphen/underscore typos (`xy-chart`, `xy_chart`) are normalized cleanly in Step 4
      for (const code of ['xy-chart\n  bar [1, 2]', 'xy_chart\n  bar [1, 2]']) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, code).toBe('UNKNOWN_DIAGRAM_TYPO');
        expect(diagnostic.suggestion, code).toBe('xychart');
        await expect(
          mermaidAPI.parse(applyLineSuggestion(code, diagnostic.line, diagnostic.suggestion!))
        ).resolves.toBeTruthy();
      }

      // Non-destructive on stray unknown tokens
      const { diagnostic: stray } = await parseAndCaptureError(
        'xychart-beta: foo bar\n  bar [1, 2]'
      );
      expect(stray.code).toBe('XYCHART_HEADER_SYNTAX');
      expect(stray.suggestion).toBeUndefined();

      // Duplicate header after body
      const { diagnostic: dup } = await parseAndCaptureError(
        'xychart-beta\n  bar [1, 2]\n  xychart-beta'
      );
      expect(dup.code).toBe('XYCHART_HEADER_SYNTAX');
      expect(dup.line).toBe(3);
    });

    it('diagnoses render-time No Plot to render domain errors and swallowed plots inside unclosed accDescr', () => {
      const noPlotCode = 'xychart-beta\n  x-axis [jan, feb]\n  y-axis 0 --> 100';
      const d1 = buildErrorDiagnostic(
        new Error('No Plot to render, please provide a plot with some data'),
        noPlotCode,
        { diagramType: 'xychart' }
      );
      expect(d1.code).toBe('XYCHART_NO_PLOT');
      expect(d1.line).toBe(1);
      expect(d1.hint).toMatch(/bar \[\.{3}]|line \[\.{3}]/);

      const unclosedAccCode = 'xychart-beta\n  accDescr {\n    Overview\n  bar [10, 20]';
      const d2 = buildErrorDiagnostic(
        new Error('No Plot to render, please provide a plot with some data'),
        unclosedAccCode,
        { diagramType: 'xychart' }
      );
      expect(d2.code).toBe('XYCHART_HEADER_SYNTAX');
      expect(d2.line).toBe(2);
      expect(d2.hint).toMatch(/Unclosed 'accDescr {' block/);

      const cjkAccCloseCode = 'xychart-beta\n  accDescr {\n    销售趋势\n  ｝\n  bar [10, 20]';
      const d3 = buildErrorDiagnostic(
        new Error('No Plot to render, please provide a plot with some data'),
        cjkAccCloseCode,
        { diagramType: 'xychart' }
      );
      expect(d3.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(d3.line).toBe(4);
      expect(d3.column).toBe(3);
      expect(d3.suggestion).toBe('}');
    });
  });

  describe('XYCHART_UNCLOSED_STRING, XYCHART_COMMENT_SYNTAX, XYCHART_STRAY_COLON, XYCHART_Y_AXIS_BAND', () => {
    it('diagnoses unclosed quotes, hash comments, stray colons, and y-axis bands accurately', async () => {
      const unclosed = 'xychart-beta\n  title "Sales Revenue\n  bar [10, 20]';
      const { diagnostic: dQ } = await parseAndCaptureError(unclosed);
      expect(dQ.code).toBe('XYCHART_UNCLOSED_STRING');
      expect(dQ.line).toBe(2);
      expect(dQ.column).toBe(9);
      expect(dQ.suggestion).toBe('title "Sales Revenue"');
      await expect(
        mermaidAPI.parse(applyLineSuggestion(unclosed, dQ.line, dQ.suggestion!))
      ).resolves.toBeTruthy();

      const hashComment = 'xychart-beta\n  # Monthly sales\n  bar [10, 20]';
      const { diagnostic: dHash } = await parseAndCaptureError(hashComment);
      expect(dHash.code).toBe('XYCHART_COMMENT_SYNTAX');
      expect(dHash.line).toBe(2);
      expect(dHash.column).toBe(3);
      expect(dHash.suggestion).toBe('%% Monthly sales');
      await expect(
        mermaidAPI.parse(applyLineSuggestion(hashComment, dHash.line, dHash.suggestion!))
      ).resolves.toBeTruthy();

      const strayColonCases = [
        { code: 'xychart-beta\n  bar: [10, 20]', col: 6, expected: 'bar [10, 20]' },
        { code: 'xychart-beta\n  line: [10, 20]', col: 7, expected: 'line [10, 20]' },
        {
          code: 'xychart-beta\n  x-axis: [jan, feb]\n  bar [1, 2]',
          col: 9,
          expected: 'x-axis [jan, feb]',
        },
        {
          code: 'xychart-beta\n  y-axis: 0 --> 100\n  bar [1, 2]',
          col: 9,
          expected: 'y-axis 0 --> 100',
        },
        { code: 'xychart-beta\n  title: "Sales"\n  bar [1, 2]', col: 8, expected: 'title "Sales"' },
      ];
      for (const { code, col, expected } of strayColonCases) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, code).toBe('XYCHART_STRAY_COLON');
        expect(diagnostic.line, code).toBe(2);
        expect(diagnostic.column, code).toBe(col);
        expect(diagnostic.suggestion, code).toBe(expected);
        await expect(
          mermaidAPI.parse(applyLineSuggestion(code, diagnostic.line, diagnostic.suggestion!))
        ).resolves.toBeTruthy();
      }

      const { diagnostic: dYBand } = await parseAndCaptureError(
        'xychart-beta\n  y-axis [Low, Medium, High]\n  bar [1, 2, 3]'
      );
      expect(dYBand.code).toBe('XYCHART_Y_AXIS_BAND');
      expect(dYBand.line).toBe(2);
      expect(dYBand.column).toBe(10);
      expect(dYBand.hint).toMatch(/horizontal/);
    });
  });

  describe('XYCHART_RANGE_ARROW & XYCHART_ARRAY_SYNTAX', () => {
    it('diagnoses wrong range arrows and incomplete ranges with round-trip Try', async () => {
      const arrowCases = [
        {
          code: '---\ntitle: Sales\n---\nxychart-beta\n  %% Single-dash arrow\n  y-axis "Revenue" 0 -> 100\n  bar [40, 80]',
          line: 6,
          col: 22,
          expected: 'y-axis "Revenue" 0 --> 100',
        },
        {
          code: 'xychart-beta\n  x-axis 0 -> 10\n  bar [1, 2]',
          line: 2,
          col: 12,
          expected: 'x-axis 0 --> 10',
        },
        {
          code: 'xychart-beta\n  y-axis 0 ---> 100\n  bar [1, 2]',
          line: 2,
          col: 12,
          expected: 'y-axis 0 --> 100',
        },
        {
          code: 'xychart-beta\n  y-axis 0 ----> 100\n  bar [1, 2]',
          line: 2,
          col: 12,
          expected: 'y-axis 0 --> 100',
        },
        {
          code: 'xychart-beta\n  y-axis 0 => 100\n  bar [1, 2]',
          line: 2,
          col: 12,
          expected: 'y-axis 0 --> 100',
        },
        {
          code: 'xychart-beta\n  y-axis 0..100\n  bar [1, 2]',
          line: 2,
          col: 11,
          expected: 'y-axis 0 --> 100',
        },
        {
          code: 'xychart-beta\n  y-axis 0 - 100\n  bar [1, 2]',
          line: 2,
          col: 12,
          expected: 'y-axis 0 --> 100',
        },
        {
          code: 'xychart-beta\n  y-axis 0 to 100\n  bar [1, 2]',
          line: 2,
          col: 12,
          expected: 'y-axis 0 --> 100',
        },
      ];
      for (const { code, line, col, expected } of arrowCases) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, code).toBe('XYCHART_RANGE_ARROW');
        expect(diagnostic.line, code).toBe(line);
        expect(diagnostic.column, code).toBe(col);
        expect(diagnostic.suggestion, code).toBe(expected);
        await expect(
          mermaidAPI.parse(applyLineSuggestion(code, diagnostic.line, diagnostic.suggestion!))
        ).resolves.toBeTruthy();
      }

      const { diagnostic: dIncomp } = await parseAndCaptureError('xychart-beta\n  y-axis 0');
      expect(dIncomp.code).toBe('XYCHART_RANGE_ARROW');
      expect(dIncomp.line).toBe(2);
    });

    it('diagnoses array trailing commas, missing commas, non-numeric items, unclosed and multi-line brackets', async () => {
      const fixableArrayCases = [
        { code: 'xychart-beta\n  bar [10, 20,]', expected: 'bar [10, 20]' },
        { code: 'xychart-beta\n  x-axis [jan, feb,]\n  bar [1, 2]', expected: 'x-axis [jan, feb]' },
        { code: 'xychart-beta\n  bar [10 20 30]', expected: 'bar [10, 20, 30]' },
        { code: 'xychart-beta\n  bar [10, "20", 30]', expected: 'bar [10, 20, 30]' },
        { code: 'xychart-beta\n  bar [10%, 20%]', expected: 'bar [10, 20]' },
        { code: 'xychart-beta\n  bar [$10, $20]', expected: 'bar [10, 20]' },
        { code: 'xychart-beta\n  bar [10, 20\n  line [1, 2]', expected: 'bar [10, 20]' },
        {
          code: 'xychart-beta\n  bar [10, 20\n  %% comment ]\n  line [1, 2]',
          expected: 'bar [10, 20]',
        },
      ];
      for (const { code, expected } of fixableArrayCases) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, code).toBe('XYCHART_ARRAY_SYNTAX');
        expect(diagnostic.line, code).toBe(2);
        expect(diagnostic.suggestion, code).toBe(expected);
        await expect(
          mermaidAPI.parse(applyLineSuggestion(code, diagnostic.line, diagnostic.suggestion!))
        ).resolves.toBeTruthy();
      }

      const nonFixableArrayCases = [
        'xychart-beta\n  bar []',
        'xychart-beta\n  x-axis []',
        'xychart-beta\n  bar [10, , 20]',
        'xychart-beta\n  x-axis [a, , b]\n  bar [1, 2]',
        'xychart-beta\n  bar [10, N/A, 30]',
        'xychart-beta\n  bar [\n    10,\n    20\n  ]',
        'xychart-beta\n  x-axis [\n    a,\n    b\n  ]',
        'xychart-beta\n  bar [10, 20] extra',
        'xychart-beta\n  bar',
      ];
      for (const code of nonFixableArrayCases) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, code).toBe('XYCHART_ARRAY_SYNTAX');
        expect(diagnostic.suggestion, code).toBeUndefined();
      }
    });
  });

  describe('XYCHART_UNQUOTED_TEXT & Zero-FP CJK full-width diagnostics', () => {
    it('diagnoses unquoted CJK, special punctuation, and reserved keywords with round-trip Try', async () => {
      const unquotedCases = [
        {
          code: 'xychart-beta\n  title Sales (USD)\n  bar [1, 2]',
          expected: 'title "Sales (USD)"',
        },
        {
          code: 'xychart-beta\n  title Sales (USD)%% note\n  bar [1, 2]',
          expected: 'title "Sales (USD)" %% note',
        },
        {
          code: 'xychart-beta\n  title 销售趋势（2026年）\n  bar [1, 2]',
          expected: 'title "销售趋势（2026年）"',
        },
        { code: 'xychart-beta\n  title 销售，趋势\n  bar [1, 2]', expected: 'title "销售，趋势"' },
        { code: 'xychart-beta\n  title 季度；总结\n  bar [1, 2]', expected: 'title "季度；总结"' },
        {
          code: 'xychart-beta\n  y-axis 销售，收入 0 --> 100\n  bar [1, 2]',
          expected: 'y-axis "销售，收入" 0 --> 100',
        },
        { code: 'xychart-beta\n  title vertically\n  bar [1, 2]', expected: 'title "vertically"' },
        {
          code: 'xychart-beta\n  y-axis Revenue (in $) 4000 --> 11000\n  bar [5000, 8000]',
          expected: 'y-axis "Revenue (in $)" 4000 --> 11000',
        },
        {
          code: 'xychart-beta\n  y-axis 销售额（万元） 0 --> 100\n  bar [40, 80]',
          expected: 'y-axis "销售额（万元）" 0 --> 100',
        },
        {
          code: 'xychart-beta\n  x-axis [一月, 二月, 三月]\n  bar [10, 20, 30]',
          expected: 'x-axis ["一月", "二月", "三月"]',
        },
        {
          code: 'xychart-beta\n  x-axis 月份 [一月, 二月]\n  bar [10, 20]',
          expected: 'x-axis "月份" ["一月", "二月"]',
        },
        {
          code: 'xychart-beta\n  x-axis [bar, line, vertical1]\n  bar [1, 2, 3]',
          expected: 'x-axis ["bar", "line", "vertical1"]',
        },
        {
          code: 'xychart-beta\n  x-axis 2024 [jan, feb]\n  bar [1, 2]',
          expected: 'x-axis "2024" [jan, feb]',
        },
        {
          code: 'xychart-beta\n  bar 销售额 [10, 20]',
          expected: 'bar "销售额" [10, 20]',
        },
      ];
      for (const { code, expected } of unquotedCases) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, code).toBe('XYCHART_UNQUOTED_TEXT');
        expect(diagnostic.line, code).toBe(2);
        expect(diagnostic.suggestion, code).toBe(expected);
        await expect(
          mermaidAPI.parse(applyLineSuggestion(code, diagnostic.line, diagnostic.suggestion!))
        ).resolves.toBeTruthy();
      }

      // Empty `""` labels in required positions
      for (const code of [
        'xychart-beta\n  title ""\n  bar [1, 2]',
        'xychart-beta\n  x-axis [a, ""]\n  bar [1, 2]',
        'xychart-beta\n  y-axis ""\n  bar [1, 2]',
      ]) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, code).toBe('XYCHART_UNQUOTED_TEXT');
        expect(diagnostic.suggestion, code).toBeUndefined();
      }
    });

    it('fixes full-width brackets, commas, quotes, colons, and arrows while preserving valid CJK strings', async () => {
      const cjkShowcase = [
        'xychart-beta',
        '  title "季度销售趋势（2026年）"',
        '  x-axis ["一月（Q1）", "二月", "三月"]',
        '  y-axis "销售额（万元）" 0 --> 100',
        '  bar 【45，68，92】',
      ].join('\n');
      const { diagnostic: dShow } = await parseAndCaptureError(cjkShowcase);
      expect(dShow.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dShow.line).toBe(5);
      expect(dShow.column).toBe(7);
      expect(dShow.suggestion).toBe('bar [45, 68, 92]');
      await expect(
        mermaidAPI.parse(applyLineSuggestion(cjkShowcase, dShow.line, dShow.suggestion!))
      ).resolves.toBeTruthy();

      const cjkCases = [
        {
          code: 'xychart-beta\n  title “销售趋势（2026年）”\n  bar [10, 20]',
          line: 2,
          expected: 'title "销售趋势（2026年）"',
        },
        {
          code: 'xychart-beta\n  title "销售趋势”\n  bar [10, 20]',
          line: 2,
          expected: 'title "销售趋势"',
        },
        {
          code: 'xychart-beta\n  bar 【10，20】%% note',
          line: 2,
          expected: 'bar [10, 20] %% note',
        },
        {
          code: 'xychart-beta\n  bar [10, 20]；line [15, 25]',
          line: 2,
          expected: 'bar [10, 20];line [15, 25]',
        },
        {
          code: 'xychart-beta\n  x-axis ["一月（Q1）"，"二月"]\n  bar [10, 20]',
          line: 2,
          expected: 'x-axis ["一月（Q1）", "二月"]',
        },
        {
          code: 'xychart-beta\n  bar：[10, 20]',
          line: 2,
          expected: 'bar [10, 20]',
        },
        {
          code: 'xychart-beta\n  y-axis 0 —> 100\n  bar [10, 20]',
          line: 2,
          expected: 'y-axis 0 --> 100',
        },
        {
          code: 'xychart-beta：\n  bar [10, 20]',
          line: 1,
          expected: 'xychart-beta',
        },
        {
          code: 'xychart-beta\n  accTitle：销售图表\n  bar [10, 20]',
          line: 2,
          expected: 'accTitle:销售图表',
        },
      ];
      for (const { code, line, expected } of cjkCases) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, code).toBe('FULLWIDTH_PUNCTUATION');
        expect(diagnostic.line, code).toBe(line);
        expect(diagnostic.suggestion, code).toBe(expected);
        await expect(
          mermaidAPI.parse(applyLineSuggestion(code, diagnostic.line, diagnostic.suggestion!))
        ).resolves.toBeTruthy();
      }
    });
  });

  describe('D-011 additive-only contract & XML/length hint sanitization', () => {
    it('preserves original error message while sanitizing noncharacters and bounding long hints', async () => {
      const code = `xychart-beta\n  title ${'A'.repeat(400)}\uFFFE (bad)\n  bar [1, 2]`;
      const { error, diagnostic } = await parseAndCaptureError(code);
      expect(error.message).toMatch(/lexical error|parse error/i);
      expect(diagnostic.code).toBe('XYCHART_UNQUOTED_TEXT');
      expect(diagnostic.hint).toBeDefined();
      expect(diagnostic.hint!.includes('\uFFFE')).toBe(false);
      expect(diagnostic.hint!.length).toBeLessThan(200);
    });
  });
});
