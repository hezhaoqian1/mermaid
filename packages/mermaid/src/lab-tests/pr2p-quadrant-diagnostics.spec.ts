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
      expect(d1.column).toBe(33);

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

  describe('PR #2P-2: quadrantChart common mistake diagnostics & zero-FP CJK full-width rules', () => {
    const applySuggestionAndVerify = async (
      source: string,
      line: number,
      suggestion: string | undefined
    ): Promise<void> => {
      expect(suggestion).toBeTruthy();
      const lines = source.split('\n');
      const indent = /^[\t ]*/.exec(lines[line - 1] ?? '')?.[0] ?? '';
      lines[line - 1] = `${indent}${suggestion}`;
      await expect(mermaidAPI.parse(lines.join('\n'))).resolves.toBeTruthy();
    };

    it('diagnoses quadrantDb parseStyles domain errors (stroke-width, radius, named colors, CSS aliases, trailing tab) with exact @loc', async () => {
      const swSrc = [
        '---',
        'title: Priority Matrix',
        '---',
        '%% comment line',
        'quadrantChart',
        '  Campaign A: [0.5, 0.5] radius: 10, stroke-width: 2',
      ].join('\n');
      const { diagnostic: dSw } = await parseAndCaptureError(swSrc);
      expect(dSw.code).toBe('QUADRANT_INVALID_STYLE');
      expect(dSw.line).toBe(6);
      expect(dSw.column).toBe(52);
      expect(dSw.hint).toMatch(/stroke-width.*pixel/i);
      await applySuggestionAndVerify(swSrc, dSw.line, dSw.suggestion);

      const radSrc = 'quadrantChart\n  Campaign A: [0.5, 0.5] radius: 10px';
      const { diagnostic: dRad } = await parseAndCaptureError(radSrc);
      expect(dRad.code).toBe('QUADRANT_INVALID_STYLE');
      expect(dRad.line).toBe(2);
      expect(dRad.suggestion).toBe('Campaign A: [0.5, 0.5] radius: 10');
      await applySuggestionAndVerify(radSrc, dRad.line, dRad.suggestion);

      const colorSrc = 'quadrantChart\n  Campaign A: [0.5, 0.5] color: red';
      const { diagnostic: dColor } = await parseAndCaptureError(colorSrc);
      expect(dColor.code).toBe('QUADRANT_INVALID_STYLE');
      expect(dColor.line).toBe(2);
      expect(dColor.hint).toMatch(/#ff0000/i);
      await applySuggestionAndVerify(colorSrc, dColor.line, dColor.suggestion);

      const fillSrc =
        'quadrantChart\n  classDef cls1 fill: #ff0000\n  Campaign A:::cls1: [0.5, 0.5]';
      const { diagnostic: dFill } = await parseAndCaptureError(fillSrc);
      expect(dFill.code).toBe('QUADRANT_INVALID_STYLE');
      expect(dFill.line).toBe(2);
      expect(dFill.column).toBe(17);
      expect(dFill.hint).toMatch(/color/i);
      await applySuggestionAndVerify(fillSrc, dFill.line, dFill.suggestion);

      // Alias with invalid value (`fill: red`) must NOT emit a broken Try suggestion
      const { diagnostic: dFillRed } = await parseAndCaptureError(
        'quadrantChart\n  Campaign A: [0.5, 0.5] fill: red'
      );
      expect(dFillRed.code).toBe('QUADRANT_INVALID_STYLE');
      expect(dFillRed.suggestion).toBeUndefined();

      // Unsupported non-alias property (`opacity`) & prototype key (`toString`)
      const { diagnostic: dProto } = await parseAndCaptureError(
        'quadrantChart\n  Campaign A: [0.5, 0.5] toString: 10'
      );
      expect(dProto.code).toBe('QUADRANT_INVALID_STYLE');
      expect(dProto.suggestion).toBeUndefined();

      // Trailing tab after point coordinates
      const tabSrc = 'quadrantChart\n  Campaign A: [0.5, 0.5]\t\n  Campaign B: [0.2, 0.8]';
      const { diagnostic: dTab } = await parseAndCaptureError(tabSrc);
      expect(dTab.code).toBe('QUADRANT_INVALID_STYLE');
      expect(dTab.line).toBe(2);
      await applySuggestionAndVerify(tabSrc, dTab.line, dTab.suggestion);
    });

    it('diagnoses invalid point coordinates (1.0, .5, 01, 0-100 scale, %, negative, >1, arity, empty) with frontmatter alignment', async () => {
      const fmCoordSrc = [
        '---',
        'title: Roadmap',
        '---',
        '%% Q3 data',
        'quadrantChart',
        '  x-axis Low Reach --> High Reach',
        '  y-axis Low Impact --> High Impact',
        '  Campaign A: [1.0, 0.5]',
      ].join('\n');
      const { diagnostic: dOneDec } = await parseAndCaptureError(fmCoordSrc);
      expect(dOneDec.code).toBe('QUADRANT_INVALID_COORD');
      expect(dOneDec.line).toBe(8);
      expect(dOneDec.column).toBe(16);
      expect(dOneDec.suggestion).toBe('Campaign A: [1, 0.5]');
      await applySuggestionAndVerify(fmCoordSrc, dOneDec.line, dOneDec.suggestion);

      const dotSrc = 'quadrantChart\n  Campaign A: [.5, 0.5]';
      const { diagnostic: dDot } = await parseAndCaptureError(dotSrc);
      expect(dDot.code).toBe('QUADRANT_INVALID_COORD');
      expect(dDot.suggestion).toBe('Campaign A: [0.5, 0.5]');
      await applySuggestionAndVerify(dotSrc, dDot.line, dDot.suggestion);

      const zeroSrc = 'quadrantChart\n  Campaign A: [01, 0.5]';
      const { diagnostic: dZero } = await parseAndCaptureError(zeroSrc);
      expect(dZero.code).toBe('QUADRANT_INVALID_COORD');
      expect(dZero.suggestion).toBe('Campaign A: [1, 0.5]');
      await applySuggestionAndVerify(zeroSrc, dZero.line, dZero.suggestion);

      const pct100Src = 'quadrantChart\n  Campaign A: [50, 80]';
      const { diagnostic: dPct100 } = await parseAndCaptureError(pct100Src);
      expect(dPct100.code).toBe('QUADRANT_INVALID_COORD');
      expect(dPct100.hint).toMatch(/0 and 1/i);
      expect(dPct100.suggestion).toBe('Campaign A: [0.5, 0.8]');
      await applySuggestionAndVerify(pct100Src, dPct100.line, dPct100.suggestion);

      const pctSignSrc = 'quadrantChart\n  Campaign A: [50%, 100%]';
      const { diagnostic: dPctSign } = await parseAndCaptureError(pctSignSrc);
      expect(dPctSign.code).toBe('QUADRANT_INVALID_COORD');
      expect(dPctSign.suggestion).toBe('Campaign A: [0.5, 1]');
      await applySuggestionAndVerify(pctSignSrc, dPctSign.line, dPctSign.suggestion);

      // Out-of-range (>1 with fractional peer) & negative must NOT suggest bogus /100 conversion
      const { diagnostic: dOver } = await parseAndCaptureError(
        'quadrantChart\n  Campaign A: [1.5, 0.5]'
      );
      expect(dOver.code).toBe('QUADRANT_INVALID_COORD');
      expect(dOver.column).toBe(16);
      expect(dOver.suggestion).toBeUndefined();

      const { diagnostic: dNeg } = await parseAndCaptureError(
        'quadrantChart\n  Campaign A: [-0.2, 0.5]'
      );
      expect(dNeg.code).toBe('QUADRANT_INVALID_COORD');
      expect(dNeg.hint).toMatch(/negative/i);
      expect(dNeg.suggestion).toBeUndefined();

      const { diagnostic: dSingle } = await parseAndCaptureError(
        'quadrantChart\n  Campaign A: [0.5]'
      );
      expect(dSingle.code).toBe('QUADRANT_INVALID_COORD');
      expect(dSingle.hint).toMatch(/exactly two/i);

      const { diagnostic: dTriple } = await parseAndCaptureError(
        'quadrantChart\n  Campaign A: [0.5, 0.5, 0.5]'
      );
      expect(dTriple.code).toBe('QUADRANT_INVALID_COORD');
      expect(dTriple.hint).toMatch(/found 3/i);

      const { diagnostic: dEmpty } = await parseAndCaptureError('quadrantChart\n  Campaign A: []');
      expect(dEmpty.code).toBe('QUADRANT_INVALID_COORD');
      expect(dEmpty.hint).toMatch(/empty/i);
    });

    it('diagnoses point, classDef, axis arrow, stray colon, section, unquoted label, header, comment, and unclosed block mistakes', async () => {
      const missingColonSrc = 'quadrantChart\n  Campaign A [0.5, 0.5]';
      const { diagnostic: dMissingColon } = await parseAndCaptureError(missingColonSrc);
      expect(dMissingColon.code).toBe('QUADRANT_POINT_SYNTAX');
      await applySuggestionAndVerify(missingColonSrc, dMissingColon.line, dMissingColon.suggestion);

      const parenSrc = 'quadrantChart\n  Campaign A: (0.5, 0.5)';
      const { diagnostic: dParen } = await parseAndCaptureError(parenSrc);
      expect(dParen.code).toBe('QUADRANT_POINT_SYNTAX');
      await applySuggestionAndVerify(parenSrc, dParen.line, dParen.suggestion);

      const unclosedBracketSrc = 'quadrantChart\n  Campaign A: [0.5, 0.5\n  Campaign B: [0.2, 0.8]';
      const { diagnostic: dUnclosedBr } = await parseAndCaptureError(unclosedBracketSrc);
      expect(dUnclosedBr.code).toBe('QUADRANT_POINT_SYNTAX');
      expect(dUnclosedBr.line).toBe(2);
      await applySuggestionAndVerify(unclosedBracketSrc, dUnclosedBr.line, dUnclosedBr.suggestion);

      const hyphenClsSrc = 'quadrantChart\n  Campaign A:::cls-1: [0.5, 0.5]';
      const { diagnostic: dHyphenCls } = await parseAndCaptureError(hyphenClsSrc);
      expect(dHyphenCls.code).toBe('QUADRANT_POINT_SYNTAX');
      await applySuggestionAndVerify(hyphenClsSrc, dHyphenCls.line, dHyphenCls.suggestion);

      const trailCommaSrc = 'quadrantChart\n  Campaign A: [0.5, 0.5] radius: 10,';
      const { diagnostic: dTrailComma } = await parseAndCaptureError(trailCommaSrc);
      expect(dTrailComma.code).toBe('QUADRANT_POINT_SYNTAX');
      await applySuggestionAndVerify(trailCommaSrc, dTrailComma.line, dTrailComma.suggestion);

      const cdDoubleSpSrc = 'quadrantChart\n  classDef  cls1 color: #ff0000';
      const { diagnostic: dCdSp } = await parseAndCaptureError(cdDoubleSpSrc);
      expect(dCdSp.code).toBe('QUADRANT_POINT_SYNTAX');
      await applySuggestionAndVerify(cdDoubleSpSrc, dCdSp.line, dCdSp.suggestion);

      const cdUnderSrc = 'quadrantChart\n  classDef cls_1 color: #ff0000';
      const { diagnostic: dCdUnder } = await parseAndCaptureError(cdUnderSrc);
      expect(dCdUnder.code).toBe('QUADRANT_POINT_SYNTAX');
      await applySuggestionAndVerify(cdUnderSrc, dCdUnder.line, dCdUnder.suggestion);

      const { diagnostic: dBareCd } = await parseAndCaptureError('quadrantChart\n  classDef cls1');
      expect(dBareCd.code).toBe('QUADRANT_POINT_SYNTAX');

      const arrowSrc = 'quadrantChart\n  x-axis Low Reach -> High Reach\n  Campaign A: [0.5, 0.5]';
      const { diagnostic: dArrow } = await parseAndCaptureError(arrowSrc);
      expect(dArrow.code).toBe('QUADRANT_AXIS_ARROW');
      expect(dArrow.line).toBe(2);
      expect(dArrow.column).toBe(20);
      await applySuggestionAndVerify(arrowSrc, dArrow.line, dArrow.suggestion);

      const { diagnostic: dBareAxis } = await parseAndCaptureError('quadrantChart\n  x-axis');
      expect(dBareAxis.code).toBe('QUADRANT_AXIS_ARROW');

      const tabAxisSrc = 'quadrantChart\n  x-axis\tLow --> High';
      const { diagnostic: dTabAxis } = await parseAndCaptureError(tabAxisSrc);
      expect(dTabAxis.code).toBe('QUADRANT_AXIS_ARROW');
      await applySuggestionAndVerify(tabAxisSrc, dTabAxis.line, dTabAxis.suggestion);

      const strayColonSrc = 'quadrantChart\n  quadrant-1: We should expand';
      const { diagnostic: dStrayColon } = await parseAndCaptureError(strayColonSrc);
      expect(dStrayColon.code).toBe('QUADRANT_STRAY_COLON');
      await applySuggestionAndVerify(strayColonSrc, dStrayColon.line, dStrayColon.suggestion);

      const { diagnostic: dQuad5 } = await parseAndCaptureError(
        'quadrantChart\n  quadrant-5 Extra'
      );
      expect(dQuad5.code).toBe('QUADRANT_SECTION_SYNTAX');

      const quadSpaceSrc = 'quadrantChart\n  quadrant 1 Expand';
      const { diagnostic: dQuadSpace } = await parseAndCaptureError(quadSpaceSrc);
      expect(dQuadSpace.code).toBe('QUADRANT_SECTION_SYNTAX');
      await applySuggestionAndVerify(quadSpaceSrc, dQuadSpace.line, dQuadSpace.suggestion);

      const unquotedPtSrc = 'quadrantChart\n  Project (A): [0.5, 0.5]';
      const { diagnostic: dUnquotedPt } = await parseAndCaptureError(unquotedPtSrc);
      expect(dUnquotedPt.code).toBe('QUADRANT_UNQUOTED_TEXT');
      await applySuggestionAndVerify(unquotedPtSrc, dUnquotedPt.line, dUnquotedPt.suggestion);

      const unquotedAxisSrc = 'quadrantChart\n  x-axis Low (0) ---> High (10)';
      const { diagnostic: dUnquotedAxis } = await parseAndCaptureError(unquotedAxisSrc);
      expect(dUnquotedAxis.code).toBe('QUADRANT_UNQUOTED_TEXT');
      await applySuggestionAndVerify(unquotedAxisSrc, dUnquotedAxis.line, dUnquotedAxis.suggestion);

      const unquotedKwSrc = 'quadrantChart\n  My title: [0.5, 0.5]';
      const { diagnostic: dUnquotedKw } = await parseAndCaptureError(unquotedKwSrc);
      expect(dUnquotedKw.code).toBe('QUADRANT_UNQUOTED_TEXT');
      await applySuggestionAndVerify(unquotedKwSrc, dUnquotedKw.line, dUnquotedKw.suggestion);

      const headerDirSrc = 'quadrantChart TD\n  Campaign A: [0.5, 0.5]';
      const { diagnostic: dHeaderDir } = await parseAndCaptureError(headerDirSrc);
      expect(dHeaderDir.code).toBe('QUADRANT_HEADER_SYNTAX');
      await applySuggestionAndVerify(headerDirSrc, dHeaderDir.line, dHeaderDir.suggestion);

      const headerColonSrc = 'quadrantChart:\n  Campaign A: [0.5, 0.5]';
      const { diagnostic: dHeaderColon } = await parseAndCaptureError(headerColonSrc);
      expect(dHeaderColon.code).toBe('QUADRANT_HEADER_SYNTAX');
      await applySuggestionAndVerify(headerColonSrc, dHeaderColon.line, dHeaderColon.suggestion);

      const { diagnostic: dDupHeader } = await parseAndCaptureError(
        'quadrantChart\n  Campaign A: [0.5, 0.5]\n  quadrantChart'
      );
      expect(dDupHeader.code).toBe('QUADRANT_HEADER_SYNTAX');
      expect(dDupHeader.line).toBe(3);

      const commentSrc = 'quadrantChart\n  // intro comment\n  Campaign A: [0.5, 0.5]';
      const { diagnostic: dComment } = await parseAndCaptureError(commentSrc);
      expect(dComment.code).toBe('QUADRANT_COMMENT_SYNTAX');
      await applySuggestionAndVerify(commentSrc, dComment.line, dComment.suggestion);

      const unclosedStrSrc = 'quadrantChart\n  x-axis "Low\n  Campaign A: [0.5, 0.5]';
      const { diagnostic: dUnclosedStr } = await parseAndCaptureError(unclosedStrSrc);
      expect(dUnclosedStr.code).toBe('QUADRANT_UNCLOSED_STRING');
      expect(dUnclosedStr.line).toBe(2);
      await applySuggestionAndVerify(unclosedStrSrc, dUnclosedStr.line, dUnclosedStr.suggestion);

      const { diagnostic: dUnclosedAcc } = await parseAndCaptureError(
        'quadrantChart\n  accDescr {\n    Unclosed\n  Campaign A: [0.5, 0.5]'
      );
      expect(dUnclosedAcc.code).toBe('QUADRANT_UNCLOSED_ACCDESCR');
      expect(dUnclosedAcc.line).toBe(2);
    });

    it('detects structural full-width CJK punctuation with zero false positives on valid Chinese labels & parens', async () => {
      // Flagship CJK case: valid Chinese parens in title & point name are preserved; structural `：` `【` `，` `】` fixed
      const cjkPointSrc = [
        'quadrantChart',
        '  title 产品象限（2026年）',
        '  x-axis 低覆盖 --> 高覆盖',
        '  y-axis 低互动 --> 高互动',
        '  quadrant-1 重点扩展（核心）',
        '  项目（一）：【0.8，0.9】',
      ].join('\n');
      const { diagnostic: dCjkPoint } = await parseAndCaptureError(cjkPointSrc);
      expect(dCjkPoint.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dCjkPoint.line).toBe(6);
      expect(dCjkPoint.column).toBe(8);
      expect(dCjkPoint.suggestion).toBe('项目（一）: [0.8, 0.9]');
      await applySuggestionAndVerify(cjkPointSrc, dCjkPoint.line, dCjkPoint.suggestion);

      // Zero-FP: Chinese parens on a failing coordinate line must route to QUADRANT_INVALID_COORD, not full-width
      const cjkCoordErrSrc = [
        'quadrantChart',
        '  title 产品象限（2026年）',
        '  项目（一）: [1.0, 0.9]',
      ].join('\n');
      const { diagnostic: dCjkCoord } = await parseAndCaptureError(cjkCoordErrSrc);
      expect(dCjkCoord.code).toBe('QUADRANT_INVALID_COORD');
      expect(dCjkCoord.line).toBe(3);
      expect(dCjkCoord.suggestion).toBe('项目（一）: [1, 0.9]');
      await applySuggestionAndVerify(cjkCoordErrSrc, dCjkCoord.line, dCjkCoord.suggestion);

      // Zero-FP: valid `title：中文标题`, `quadrant-1：重点扩展`, and `quadrant-2 “重点（一）”` must NOT trigger full-width on unrelated error
      const cjkValidLinesSrc = [
        'quadrantChart',
        '  title：产品象限（2026年）',
        '  quadrant-1：重点扩展',
        '  quadrant-2 “重点（一）”',
        '  x-axis 低覆盖 -> 高覆盖',
      ].join('\n');
      const { diagnostic: dCjkValidLines } = await parseAndCaptureError(cjkValidLinesSrc);
      expect(dCjkValidLines.code).toBe('QUADRANT_AXIS_ARROW');
      expect(dCjkValidLines.line).toBe(5);
      await applySuggestionAndVerify(
        cjkValidLinesSrc,
        dCjkValidLines.line,
        dCjkValidLines.suggestion
      );

      // Full-width `classDef：`, axis arrow `—>`, style `：` / `，`, full-width quotes, header `：`, accDescr `｝`
      const cjkClassDefColon = 'quadrantChart\n  classDef：cls1 color: #ff0000';
      const { diagnostic: dClassDefColon } = await parseAndCaptureError(cjkClassDefColon);
      expect(dClassDefColon.code).toBe('FULLWIDTH_PUNCTUATION');
      await applySuggestionAndVerify(
        cjkClassDefColon,
        dClassDefColon.line,
        dClassDefColon.suggestion
      );

      const cjkArrow = 'quadrantChart\n  x-axis 低覆盖 —> 高覆盖';
      const { diagnostic: dCjkArrow } = await parseAndCaptureError(cjkArrow);
      expect(dCjkArrow.code).toBe('FULLWIDTH_PUNCTUATION');
      await applySuggestionAndVerify(cjkArrow, dCjkArrow.line, dCjkArrow.suggestion);

      const cjkStyle = 'quadrantChart\n  项目A: [0.5, 0.5] color：#ff0000，radius：10';
      const { diagnostic: dCjkStyle } = await parseAndCaptureError(cjkStyle);
      expect(dCjkStyle.code).toBe('FULLWIDTH_PUNCTUATION');
      await applySuggestionAndVerify(cjkStyle, dCjkStyle.line, dCjkStyle.suggestion);

      const cjkQuotes = 'quadrantChart\n  “Project (A)”: [0.5, 0.5]';
      const { diagnostic: dCjkQuotes } = await parseAndCaptureError(cjkQuotes);
      expect(dCjkQuotes.code).toBe('FULLWIDTH_PUNCTUATION');
      await applySuggestionAndVerify(cjkQuotes, dCjkQuotes.line, dCjkQuotes.suggestion);

      const cjkHeader = 'quadrantChart：\n  项目A: [0.5, 0.5]';
      const { diagnostic: dCjkHeader } = await parseAndCaptureError(cjkHeader);
      expect(dCjkHeader.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dCjkHeader.line).toBe(1);
      await applySuggestionAndVerify(cjkHeader, dCjkHeader.line, dCjkHeader.suggestion);

      const cjkAccClose =
        'quadrantChart\n  accDescr {\n    产品象限（说明）\n  ｝\n  项目A: [0.5, 0.5]';
      const { diagnostic: dCjkAcc } = await parseAndCaptureError(cjkAccClose);
      expect(dCjkAcc.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dCjkAcc.line).toBe(4);
      await applySuggestionAndVerify(cjkAccClose, dCjkAcc.line, dCjkAcc.suggestion);
    });

    it('guards against silent Try corruption, CJK curly-quote hijacks, quote-unaware scans, unbounded hints, inline directives, and case-mismatched style keys', async () => {
      // P1 #1: mixed normalized + `%` coordinates never divide already-normalized peer by 100
      for (const [src, expectedTry] of [
        ['quadrantChart\n  Campaign A: [0.5, 50%]', 'Campaign A: [0.5, 0.5]'],
        ['quadrantChart\n  Campaign A: [50%, 0.8]', 'Campaign A: [0.5, 0.8]'],
        ['quadrantChart\n  Campaign A: [1, 50%]', 'Campaign A: [1, 0.5]'],
        ['quadrantChart\n  Campaign A: [50, 80%]', 'Campaign A: [0.5, 0.8]'],
      ] as const) {
        const { diagnostic } = await parseAndCaptureError(src);
        expect(diagnostic.code).toBe('QUADRANT_INVALID_COORD');
        expect(diagnostic.suggestion).toBe(expectedTry);
        await applySuggestionAndVerify(src, diagnostic.line, diagnostic.suggestion);
      }
      const { diagnostic: dBadMix } = await parseAndCaptureError(
        'quadrantChart\n  Campaign A: [1.5, 50%]'
      );
      expect(dBadMix.code).toBe('QUADRANT_INVALID_COORD');
      expect(dBadMix.suggestion).toBeUndefined();

      // P1 #2: semicolon-separated statements are preserved outside quoted axis/quadrant labels
      for (const [src, expectedTry] of [
        [
          'quadrantChart\n  x-axis Low --> High (10); A: [0.5, 0.5]',
          'x-axis Low --> "High (10)"; A: [0.5, 0.5]',
        ],
        [
          'quadrantChart\n  quadrant-1 Expand (A); B: [0.5, 0.5]',
          'quadrant-1 "Expand (A)"; B: [0.5, 0.5]',
        ],
        ['quadrantChart\n  x-axis Low (1); A: [0.5, 0.5]', 'x-axis "Low (1)"; A: [0.5, 0.5]'],
      ] as const) {
        const { diagnostic } = await parseAndCaptureError(src);
        expect(diagnostic.code).toBe('QUADRANT_UNQUOTED_TEXT');
        expect(diagnostic.suggestion).toBe(expectedTry);
        await applySuggestionAndVerify(src, diagnostic.line, diagnostic.suggestion);
      }

      // P1 #3: valid CJK curly quotes `“`/`”` never hijack failing lines into unfixable full-width
      const curlyCoordSrc = 'quadrantChart\n  项目“核心”: [1.0, 0.5]';
      const { diagnostic: dCurlyCoord } = await parseAndCaptureError(curlyCoordSrc);
      expect(dCurlyCoord.code).toBe('QUADRANT_INVALID_COORD');
      expect(dCurlyCoord.suggestion).toBe('项目“核心”: [1, 0.5]');
      await applySuggestionAndVerify(curlyCoordSrc, dCurlyCoord.line, dCurlyCoord.suggestion);

      const curlyArrowSrc = 'quadrantChart\n  x-axis “低” -> “高”';
      const { diagnostic: dCurlyArrow } = await parseAndCaptureError(curlyArrowSrc);
      expect(dCurlyArrow.code).toBe('QUADRANT_AXIS_ARROW');
      expect(dCurlyArrow.suggestion).toBe('x-axis “低” --> “高”');
      await applySuggestionAndVerify(curlyArrowSrc, dCurlyArrow.line, dCurlyArrow.suggestion);

      const curlyMixedStructSrc = 'quadrantChart\n  项目“核心”：【0.8，0.9】';
      const { diagnostic: dCurlyMixed } = await parseAndCaptureError(curlyMixedStructSrc);
      expect(dCurlyMixed.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dCurlyMixed.suggestion).toBe('项目“核心”: [0.8, 0.9]');
      await applySuggestionAndVerify(curlyMixedStructSrc, dCurlyMixed.line, dCurlyMixed.suggestion);

      // P1 #4: bounded hints on 400-char user inputs + XML-unsafe `\uFFFE` non-mutation
      for (const longSrc of [
        `quadrantChart${'A'.repeat(400)}\n  A: [0.5, 0.5]`,
        `quadrantChart\n  quadrant-1: ${'A'.repeat(400)}`,
        `quadrantChart\n  A: [${'9'.repeat(400)}, 0.5]`,
        `quadrantChart\n  A: [0.5, 0.5] ${'k'.repeat(400)}: 10`,
      ]) {
        const { diagnostic } = await parseAndCaptureError(longSrc);
        expect((diagnostic.hint ?? '').length).toBeLessThan(220);
      }
      const { error: xmlErr, diagnostic: dXmlUnsafe } = await parseAndCaptureError(
        'quadrantChart\n  quadrant-1: bad\uFFFElabel'
      );
      expect(xmlErr.message).toMatch(/parse error/i);
      expect(dXmlUnsafe.code).toBe('QUADRANT_STRAY_COLON');
      expect(dXmlUnsafe.hint).not.toContain('\uFFFE');

      // P1 #5: quote-aware `-->\t` & space+tab after `-->`, plus quote-aware `: (...)`
      const quotedTabArrowSrc = 'quadrantChart\n  x-axis "a-->\tb" -> c';
      const { diagnostic: dQuotedTab } = await parseAndCaptureError(quotedTabArrowSrc);
      expect(dQuotedTab.code).toBe('QUADRANT_AXIS_ARROW');
      expect(dQuotedTab.suggestion).toBe('x-axis "a-->\tb" --> c');
      await applySuggestionAndVerify(quotedTabArrowSrc, dQuotedTab.line, dQuotedTab.suggestion);

      const spaceTabArrowSrc = 'quadrantChart\n  x-axis Low --> \tHigh';
      const { diagnostic: dSpaceTab } = await parseAndCaptureError(spaceTabArrowSrc);
      expect(dSpaceTab.code).toBe('QUADRANT_AXIS_ARROW');
      expect(dSpaceTab.suggestion).toBe('x-axis Low --> High');
      await applySuggestionAndVerify(spaceTabArrowSrc, dSpaceTab.line, dSpaceTab.suggestion);

      const { diagnostic: dQuotedParen } = await parseAndCaptureError(
        'quadrantChart\n  "Note: (a, b)"'
      );
      expect(dQuotedParen.code).not.toBe('QUADRANT_POINT_SYNTAX');

      // P2: inline directive prefix & case-mismatched canonical style key
      const inlineDirSrc = 'quadrantChart\n  %%{init: {}}%% x-axis Low -> High';
      const { diagnostic: dInlineDir } = await parseAndCaptureError(inlineDirSrc);
      expect(dInlineDir.code).toBe('QUADRANT_AXIS_ARROW');
      await applySuggestionAndVerify(inlineDirSrc, dInlineDir.line, dInlineDir.suggestion);

      const caseStyleSrc = 'quadrantChart\n  Campaign A: [0.5, 0.5] Color: #ff0000';
      const { diagnostic: dCaseStyle } = await parseAndCaptureError(caseStyleSrc);
      expect(dCaseStyle.code).toBe('QUADRANT_INVALID_STYLE');
      expect(dCaseStyle.suggestion).toBe('Campaign A: [0.5, 0.5] color: #ff0000');
      await applySuggestionAndVerify(caseStyleSrc, dCaseStyle.line, dCaseStyle.suggestion);
    });
  });
});
