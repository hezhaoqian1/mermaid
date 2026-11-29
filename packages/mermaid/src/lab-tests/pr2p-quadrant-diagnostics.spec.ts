import { describe, expect, it } from 'vitest';
import mermaidAPI from '../mermaidAPI.js';
import type { DiagnosticError, MermaidErrorDiagnostic } from '../errorDiagnostics.js';
import {
  buildErrorDiagnostic,
  isQuadrantDiagram,
  scanQuadrantStructure,
  simulatePatchedQuadrant,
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
  throw new Error(`Expected quadrantChart parse to fail, but it succeeded:\n${code}`);
};

describe('PR #2P-1: quadrantChart diagnostics foundation', () => {
  describe('isQuadrantDiagram predicate, Step 4 normalization, lookahead & @loc style positioning', () => {
    it('identifies quadrantChart diagrams while strictly rejecting error and unrelated words', () => {
      expect(isQuadrantDiagram('quadrantChart')).toBe(true);
      expect(isQuadrantDiagram('QUADRANTCHART')).toBe(true);
      expect(isQuadrantDiagram('quadrant')).toBe(true);
      expect(isQuadrantDiagram('error', 'quadrantChart')).toBe(false);
      expect(isQuadrantDiagram('flowchart', 'quadrantChart')).toBe(false);
      expect(isQuadrantDiagram(undefined, 'quadrantChart')).toBe(true);
      expect(isQuadrantDiagram(undefined, '  quadrantChart')).toBe(true);
      expect(isQuadrantDiagram(undefined, '%%{init: {}}%% quadrantChart')).toBe(true);
      expect(isQuadrantDiagram(undefined, 'quadrantChart%%comment')).toBe(true);
      expect(isQuadrantDiagram(undefined, 'quadrant-chart')).toBe(true);
      expect(isQuadrantDiagram(undefined, 'quadrant_chart')).toBe(true);
      expect(isQuadrantDiagram(undefined, 'quadrantCharts')).toBe(false);
      expect(isQuadrantDiagram(undefined, 'flowchart TD')).toBe(false);
    });

    it('normalizes case-mismatch and typo quadrantChart headers safely in Step 4', async () => {
      const { diagnostic: d1 } = await parseAndCaptureError(
        'QuadrantChart\n  Campaign A: [0.5, 0.5]'
      );
      expect(d1.code).toBe('HEADER_CASE_MISMATCH');
      expect(d1.line).toBe(1);
      expect(d1.column).toBe(1);
      expect(d1.suggestion).toBe('quadrantChart');
      await expect(
        mermaidAPI.parse(`${d1.suggestion}\n  Campaign A: [0.5, 0.5]`)
      ).resolves.toBeTruthy();

      const { diagnostic: d2 } = await parseAndCaptureError(
        'QUADRANTCHART TD\n  Campaign A: [0.5, 0.5]'
      );
      expect(d2.code).toBe('HEADER_CASE_MISMATCH');
      expect(d2.suggestion).toBe('quadrantChart');
      await expect(
        mermaidAPI.parse(`${d2.suggestion}\n  Campaign A: [0.5, 0.5]`)
      ).resolves.toBeTruthy();

      const { diagnostic: d3 } = await parseAndCaptureError(
        'quadrant-chart\n  Campaign A: [0.5, 0.5]'
      );
      expect(d3.code).toBe('UNKNOWN_DIAGRAM_TYPO');
      expect(d3.suggestion).toBe('quadrantChart');
      await expect(
        mermaidAPI.parse(`${d3.suggestion}\n  Campaign A: [0.5, 0.5]`)
      ).resolves.toBeTruthy();

      const { diagnostic: d4 } = await parseAndCaptureError(
        'QuadrantChart: %%{init: {}}%% bad\n  Campaign A: [0.5, 0.5]'
      );
      expect(d4.code).toBe('HEADER_CASE_MISMATCH');
      expect(d4.suggestion).toBeUndefined();
    });

    it('attaches exact @loc coordinates to quadrantDb parseStyles errors without mutating error.message (D-011)', async () => {
      const pointStyleCode = [
        '---',
        'title: Strategy',
        '---',
        'quadrantChart',
        '  %% Invalid color style',
        '  Campaign A: [0.5, 0.5] color: red',
      ].join('\n');
      const { error: e1, diagnostic: d1 } = await parseAndCaptureError(pointStyleCode);
      expect(e1.message).toBe('value for color red is invalid, please use a valid hex code');
      expect(d1.line).toBe(6);
      expect(d1.column).toBe(26);

      const classStyleCode = [
        'quadrantChart',
        '  classDef hot fill: #ff0000',
        '  Campaign A:::hot: [0.5, 0.5]',
      ].join('\n');
      const { error: e2, diagnostic: d2 } = await parseAndCaptureError(classStyleCode);
      expect(e2.message).toBe('style named fill is not supported.');
      expect(d2.line).toBe(2);
      expect(d2.column).toBe(16);
    });

    it('aligns lookahead cleanly at statement boundaries', async () => {
      // Unindented rejected token right after NEWLINE exercises isQuadrantStatementBoundary lookahead advance
      const { diagnostic: dUnindented } = await parseAndCaptureError(
        'quadrantChart\n  Campaign A: [0.5, 0.5]\n: bad'
      );
      expect(dUnindented.line).toBe(3);
      expect(dUnindented.column).toBe(1);

      const { diagnostic: dIndented } = await parseAndCaptureError(
        'quadrantChart\n  Campaign A: [0.5, 0.5]\n  : bad'
      );
      expect(dIndented.line).toBe(3);
    });
  });

  describe('scanQuadrantStructure & simulatePatchedQuadrant exact live parser parity', () => {
    it('agrees with live mermaidAPI.parse() on all valid quadrantChart forms', async () => {
      const validCases = [
        'quadrantChart',
        'quadrantChart\n  title Reach and engagement\n  x-axis Low Reach --> High Reach\n  y-axis Low Engagement --> High Engagement\n  quadrant-1 We should expand\n  quadrant-2 Need to promote\n  quadrant-3 Re-evaluate\n  quadrant-4 May be improved\n  Campaign A: [0.3, 0.6]\n  Campaign B: [0.45, 0.23]',
        'quadrantChart\n  Campaign A: [0, 1]\n  Campaign B: [1, 0]',
        'quadrantChart\n  Campaign A: [0.5, 0.5] radius: 10, color: #ff0000, stroke-color: #00ff00, stroke-width: 2px',
        'quadrantChart\n  classDef cls1 color: #ff0000, radius: 10\n  Campaign A:::cls1: [0.5, 0.5]',
        'quadrantChart\n  classDef cls-1 color: #abc, stroke-width: 4px\n  Campaign A: [0.5, 0.5]',
        'quadrantChart\n  x-axis Low ---> High\n  y-axis Low -->\n  x-axis Single',
        'quadrantChart\n  title 中文标题（2026年）\n  x-axis 低覆盖 --> 高覆盖\n  y-axis 低互动 --> 高互动\n  quadrant-1 重点扩展\n  项目（一）: [0.8, 0.9]',
        'quadrantChart\n  "Project (A)": [0.5, 0.5]\n  "`Bold Point`": [0.2, 0.8]',
        'quadrantChart\n  Campaign A: [0.5, 0.5]; Campaign B: [0.2, 0.8]',
        'quadrantChart\n  accTitle: Chart\n  accDescr: Desc\n  Campaign A: [0.5, 0.5]',
        'quadrantChart\n  accTitle:\n  My Title\n  accDescr:\n  My Desc\n  Campaign A: [0.5, 0.5]',
        'quadrantChart\n  accDescr {\n    Multi\n  }\n  Campaign A: [0.5, 0.5]',
        'quadrantChart\n  title\n  Campaign A: [0.5, 0.5]',
        'quadrantChart\n  title "unclosed\n  Campaign A: [0.5, 0.5]',
        'quadrantChart\n  "Line 1\n  Line 2": [0.5, 0.5]',
        'quadrantChart\n  x-axis "Left 1\n  Left 2" --> "Right"\n  Campaign A: [0.5, 0.5]',
        // P1 #3: space/tab before ::: and tab before -->
        'quadrantChart\n  classDef cls1 color: #ff0000\n  Campaign A :::cls1: [0.5, 0.5]',
        'quadrantChart\n  classDef cls1 color: #ff0000\n  Campaign A\t:::cls1: [0.5, 0.5]',
        'quadrantChart\n  x-axis Low\t--> High',
        // P1 #4: non-reserved word continuations & classDef tab / multi-space after id
        'quadrantChart\n  classDef\tcls1  color: #ff0000\n  My titled: [0.5, 0.5]\n  My title1: [0.4, 0.4]\n  My subtitle: [0.3, 0.3]\n  Myx-axis: [0.2, 0.2]\n  My quadrant-5: [0.1, 0.1]\n  x-axis Low classDefs High',
        // P1 #5: quoted STR/MD_STR continuation + multi-line MD_STR + zero-token empty quotes
        'quadrantChart\n  "Campaign" A: [0.5, 0.5]',
        'quadrantChart\n  x-axis "Low" Reach --> High',
        'quadrantChart\n  "`Bold`" A: [0.5, 0.5]',
        'quadrantChart\n  "A" "": [0.5, 0.5]',
        'quadrantChart\n  "`Line 1\n  Line 2`" tail: [0.5, 0.5]',
        'quadrantChart\n  "``" A: [0.5, 0.5]',
        'quadrantChart\n  x-axis ""Low',
        // P1 #6: accDescr empty inline, semicolon, and Rule 16/17 comment endings
        'quadrantChart\n  accDescr {} A: [0.5, 0.5]',
        'quadrantChart\n  accDescr { hi }; A: [0.5, 0.5]',
        'quadrantChart\n  accDescr { hi } %% ok\n  A: [0.5, 0.5]',
        'quadrantChart\n  accDescr {\n    hi\n  }; A: [0.5, 0.5]',
        // P2: multi-line point coordinates & extra colon segment in style
        'quadrantChart\n  A: [\n    0.5,\n    0.5\n  ]',
        'quadrantChart\n  A: [0.5, 0.5] color: #fff:extra',
      ];

      for (const code of validCases) {
        await expect(mermaidAPI.parse(code), `Expected live pass:\n${code}`).resolves.toBeTruthy();
        const structure = scanQuadrantStructure(code.split('\n'), 0);
        expect(structure.valid, `Expected scanner valid=true for:\n${code}`).toBe(true);
      }
    });

    it('agrees with live mermaidAPI.parse() on real quadrantChart failures and records structural metadata', async () => {
      const invalidCases = [
        'quadrantChart TD\n  Campaign A: [0.5, 0.5]',
        'quadrantChart:\n  Campaign A: [0.5, 0.5]',
        'quadrantChart\n  Campaign A: [0.5, 0.5]\n  quadrantChart',
        'quadrantChart\n  Campaign A: [1.0, 0.5]',
        'quadrantChart\n  Campaign A: [1.5, 0.5]',
        'quadrantChart\n  Campaign A: [50, 80]',
        'quadrantChart\n  Campaign A: [-0.2, 0.5]',
        'quadrantChart\n  Campaign A: [.5, 0.5]',
        'quadrantChart\n  Campaign A: [01, 0.5]',
        'quadrantChart\n  Campaign A: [0.5]',
        'quadrantChart\n  Campaign A: [0.5, 0.5, 0.5]',
        'quadrantChart\n  Campaign A: []',
        'quadrantChart\n  Campaign A [0.5, 0.5]',
        'quadrantChart\n  Campaign A: (0.5, 0.5)',
        'quadrantChart\n  Campaign A: [0.5, 0.5\n  Campaign B: [0.2, 0.8]',
        'quadrantChart\n  x-axis Low -> High',
        'quadrantChart\n  x-axis',
        'quadrantChart\n  quadrant-1: Expand',
        'quadrantChart\n  quadrant-5 Extra',
        'quadrantChart\n  quadrant 1 Expand',
        'quadrantChart\n  Project (A): [0.5, 0.5]',
        'quadrantChart\n  Campaign A: [0.5, 0.5] color: red',
        'quadrantChart\n  Campaign A: [0.5, 0.5] stroke-width: 2',
        'quadrantChart\n  Campaign A: [0.5, 0.5] radius: big',
        'quadrantChart\n  Campaign A: [0.5, 0.5] fill: #ff0000',
        'quadrantChart\n  Campaign A: [0.5, 0.5] radius: 10,',
        'quadrantChart\n  classDef cls1 fill: #ff0000',
        'quadrantChart\n  classDef cls1',
        'quadrantChart\n  Campaign A:::cls-1: [0.5, 0.5]',
        'quadrantChart\n  accDescr {\n    Unclosed\n  Campaign A: [0.5, 0.5]',
        'quadrantChart\n  accTitle:',
        'quadrantChart\n  x-axis "unclosed\n  Campaign A: [0.5, 0.5]',
        // P1 #2: lowercase header rejected by case-sensitive quadrantDetector
        'quadrantchart\n  A: [0.5, 0.5]',
        'quadrantChartX\n  A: [0.5, 0.5]',
        // P1 #3: tabs after x-axis/quadrant-1/--> and trailing tab after point
        'quadrantChart\n  x-axis\tLow --> High',
        'quadrantChart\n  quadrant-1\tExpand',
        'quadrantChart\n  x-axis Low -->\tHigh',
        'quadrantChart\n  x-axis "" Low',
        'quadrantChart\n  A: [0.5, 0.5]\t\n  B: [0.2, 0.3]',
        // P1 #4: classDef double-space/underscore/reserved id & reserved keywords in text
        'quadrantChart\n  classDef  cls1 color: #ff0000',
        'quadrantChart\n  classDef cls_1 color: #ff0000',
        'quadrantChart\n  classDef title color: #ff0000',
        'quadrantChart\n  My title: [0.5, 0.5]',
        'quadrantChart\n  x-axis Low classDef High',
        'quadrantChart\n  quadrant-1 My quadrant-2',
        'quadrantChart\n  My x-axis: [0.5, 0.5]',
        'quadrantChart\n  My-x-axis: [0.5, 0.5]',
        'quadrantChart\n  My quadrantChart: [0.5, 0.5]',
        'quadrantChart\n  My quadrantChartX: [0.5, 0.5]',
        // P1 #5: second quoted string in text & embedded quote/backtick in md_string
        'quadrantChart\n  "Campaign" "A": [0.5, 0.5]',
        'quadrantChart\n  "`a"b`": [0.5, 0.5]',
        'quadrantChart\n  "`a`b`": [0.5, 0.5]',
        'quadrantChart\n  "`Line 1\n  bad " quote`": [0.5, 0.5]',
        // P1 #6: accDescr non-empty trailing statement / spaces without semicolon
        'quadrantChart\n  accDescr { hi } A: [0.5, 0.5]',
        'quadrantChart\n  accDescr { hi }   \n  A: [0.5, 0.5]',
        'quadrantChart\n  accDescr { hi } ; A: [0.5, 0.5]',
        'quadrantChart\n  accDescr {\n    hi\n  } A: [0.5, 0.5]',
      ];

      for (const code of invalidCases) {
        await expect(mermaidAPI.parse(code), `Expected live fail:\n${code}`).rejects.toThrow();
        const structure = scanQuadrantStructure(code.split('\n'), 0);
        expect(structure.valid, `Expected scanner valid=false for:\n${code}`).toBe(false);
      }

      const unclosedAcc = scanQuadrantStructure(['quadrantChart', '  accDescr {', '    desc'], 0);
      expect(unclosedAcc.unclosedAccDescrLine).toBe(2);

      const unclosedQ = scanQuadrantStructure(
        ['quadrantChart', '  x-axis "unclosed', '  Campaign A: [0.5, 0.5]'],
        0
      );
      expect(unclosedQ.unclosedQuoteLine).toBe(2);

      // Leading comments, CRLF, missing-header rejection
      expect(scanQuadrantStructure(['%% intro', 'quadrantChart', '  A: [0.5, 0.5]'], 0).valid).toBe(
        true
      );
      expect(scanQuadrantStructure(['quadrantChart\r', '  A: [0.5, 0.5]\r'], 0).valid).toBe(true);
      expect(scanQuadrantStructure(['%% only comment'], 0).valid).toBe(false);
      expect(scanQuadrantStructure([''], 0).valid).toBe(false);
      expect(scanQuadrantStructure(['quadrantChart'], 5).valid).toBe(false);
    });

    it('gates single-line Try patches accurately via simulatePatchedQuadrant', () => {
      expect(
        simulatePatchedQuadrant(['quadrantChart', '  A: [1.0, 0.5]'], 0, 2, '  A: [1, 0.5]')
      ).toBe(true);
      expect(
        simulatePatchedQuadrant(
          ['quadrantChart', '  A: [0.5, 0.5] stroke-width: 2'],
          0,
          2,
          '  A: [0.5, 0.5] stroke-width: 2px'
        )
      ).toBe(true);
      expect(
        simulatePatchedQuadrant(
          ['quadrantChart', '  A: [0.5, 0.5] stroke-width: 2'],
          0,
          2,
          '  A: [0.5, 0.5] stroke-width: bad'
        )
      ).toBe(false);
      expect(
        simulatePatchedQuadrant(
          ['quadrantChart', '  x-axis Low -> High'],
          0,
          2,
          '  x-axis Low --> High'
        )
      ).toBe(true);
    });
  });

  describe('O(N) 50KB adversarial performance & prototype-pollution safety', () => {
    it('scans and simulates 6 adversarial 50KB quadrantChart payloads in under 250ms each', () => {
      const payloads = [
        'quadrantChart\n' +
          Array.from({ length: 2000 }, (_, i) => `  Point ${i}: [0.5, 0.5]`).join('\n'),
        `quadrantChart\n  "${'x'.repeat(50_000)}": [0.5, 0.5]`,
        `quadrantChart\n  ${'a'.repeat(50_000)}: [0.5, 0.5]`,
        `quadrantChart\n  A: [0.5, 0.5] ${'radius: 10, '.repeat(3000)}radius: 10`,
        `quadrantChart\n  ${' '.repeat(45_000)}A: [1.5, 0.5]`,
        `quadrantChart\n  x-axis Low ${' '.repeat(45_000)} --> High\n  A: [0.5, 0.5]`,
        'quadrantChart\n  accDescr {\n' +
          Array.from({ length: 1500 }, (_, i) => `    line ${i}`).join('\n'),
      ];

      for (const payload of payloads) {
        const rawLines = payload.split('\n');
        const t0 = performance.now();
        const structure = scanQuadrantStructure(rawLines, 0);
        simulatePatchedQuadrant(rawLines, 0, rawLines.length, '  A: [0.5, 0.5]');
        buildErrorDiagnostic(new Error('Parse error on line 2'), payload, {
          diagramType: 'quadrantChart',
        });
        expect(structure.lineContexts.length).toBe(rawLines.length);
        expect(performance.now() - t0).toBeLessThan(250);
      }
    });

    it('handles prototype-chain point and class names safely', async () => {
      const code = [
        'quadrantChart',
        '  classDef constructor color: #ff0000',
        '  __proto__:::constructor: [0.5, 0.5]',
      ].join('\n');
      await expect(mermaidAPI.parse(code)).resolves.toBeTruthy();
      const structure = scanQuadrantStructure(code.split('\n'), 0);
      expect(structure.valid).toBe(true);
      expect(structure.pointCount).toBe(1);
    });
  });
});
