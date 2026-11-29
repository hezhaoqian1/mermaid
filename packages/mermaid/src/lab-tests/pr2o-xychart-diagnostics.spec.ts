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
