import { describe, expect, it } from 'vitest';
import mermaidAPI from '../mermaidAPI.js';
import type { DiagnosticError, MermaidErrorDiagnostic } from '../errorDiagnostics.js';
import {
  buildErrorDiagnostic,
  isJourneyDiagram,
  scanJourneyStructure,
  simulatePatchedJourney,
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
  throw new Error(`Expected journey parse to fail, but it succeeded:\n${code}`);
};

describe('PR #2N-1: journey diagnostics foundation', () => {
  describe('isJourneyDiagram predicate & Step 4 header normalization', () => {
    it('identifies journey diagrams while strictly rejecting error and unrelated words', () => {
      expect(isJourneyDiagram('journey')).toBe(true);
      expect(isJourneyDiagram('JOURNEY')).toBe(true);
      expect(isJourneyDiagram('error', 'journey')).toBe(false);
      expect(isJourneyDiagram('flowchart', 'journey')).toBe(false);
      expect(isJourneyDiagram(undefined, 'journey')).toBe(true);
      expect(isJourneyDiagram(undefined, '  journey')).toBe(true);
      expect(isJourneyDiagram(undefined, '%%{init: {}}%% journey')).toBe(true);
      expect(isJourneyDiagram(undefined, 'journey%%comment')).toBe(true);
      expect(isJourneyDiagram(undefined, 'journey#hash')).toBe(true);
      expect(isJourneyDiagram(undefined, 'journeyChart')).toBe(true);
      expect(isJourneyDiagram(undefined, 'userJourney')).toBe(true);
      expect(isJourneyDiagram(undefined, 'user-journey')).toBe(true);
      expect(isJourneyDiagram(undefined, 'user_journey')).toBe(true);
      expect(isJourneyDiagram(undefined, 'journey:')).toBe(true);
      expect(isJourneyDiagram(undefined, 'journeys')).toBe(false);
      expect(isJourneyDiagram(undefined, 'flowchart TD')).toBe(false);
    });

    it('normalizes case-mismatch and typo journey headers safely in Step 4', async () => {
      const { diagnostic: d1 } = await parseAndCaptureError('Journey\n  Make tea: 5: Me');
      expect(d1.code).toBe('HEADER_CASE_MISMATCH');
      expect(d1.line).toBe(1);
      expect(d1.column).toBe(1);
      expect(d1.suggestion).toBe('journey');
      await expect(mermaidAPI.parse(`${d1.suggestion}\n  Make tea: 5: Me`)).resolves.toBeTruthy();

      const { diagnostic: d2 } = await parseAndCaptureError('JOURNEY TD\n  Make tea: 5: Me');
      expect(d2.code).toBe('HEADER_CASE_MISMATCH');
      expect(d2.suggestion).toBe('journey');
      await expect(mermaidAPI.parse(`${d2.suggestion}\n  Make tea: 5: Me`)).resolves.toBeTruthy();

      const { diagnostic: d3 } = await parseAndCaptureError('Journey:%% flow\n  Make tea: 5: Me');
      expect(d3.code).toBe('HEADER_CASE_MISMATCH');
      expect(d3.suggestion).toBe('journey %% flow');
      await expect(mermaidAPI.parse(`${d3.suggestion}\n  Make tea: 5: Me`)).resolves.toBeTruthy();

      const { diagnostic: d3b } = await parseAndCaptureError('Journey # flow\n  Make tea: 5: Me');
      expect(d3b.code).toBe('HEADER_CASE_MISMATCH');
      expect(d3b.suggestion).toBe('journey # flow');
      await expect(mermaidAPI.parse(`${d3b.suggestion}\n  Make tea: 5: Me`)).resolves.toBeTruthy();

      const { diagnostic: d4 } = await parseAndCaptureError(
        'Journey: %%{init: {}}%% bad\n  Make tea: 5: Me'
      );
      expect(d4.code).toBe('HEADER_CASE_MISMATCH');
      expect(d4.suggestion).toBeUndefined();
    });

    it('aligns journey lookahead accurately at statement boundaries vs missing taskData', async () => {
      const { diagnostic: orphanColon } = await parseAndCaptureError(
        'journey\n  Make tea: 5: Me\n  : 5: Me'
      );
      expect(orphanColon.line).toBe(3);
      expect(orphanColon.column).toBe(3);

      const { diagnostic: straySemi } = await parseAndCaptureError(
        'journey\n  Make tea: 5: Me\n  ;bad'
      );
      expect(straySemi.line).toBe(3);
      expect(straySemi.column).toBe(3);

      const { diagnostic: missingData } = await parseAndCaptureError(
        'journey\n  Make tea\n  Make coffee: 5: Me'
      );
      expect(missingData.line).toBe(2);
    });
  });

  describe('scanJourneyStructure & simulatePatchedJourney exact live parser parity', () => {
    it('agrees with live mermaidAPI.parse() on all valid journey forms', async () => {
      const validCases = [
        'journey',
        'journey\n  title My working day\n  section Go to work\n    Make tea: 5: Me',
        'journey\n  Make tea: 5',
        'journey\n  Make tea: 5: Me, Cat',
        'journey Make tea: 5: Me',
        'journey#comment\n  Make tea: 5: Me',
        'journey%%comment\n  Make tea: 5: Me',
        'journey-foo: 5: Me',
        'journey\n  journeyChart: 5: Me',
        'journey\n  a%% comment\n  Make tea: 5: Me',
        'journey\n  accDescr {}',
        'journey\n  # hash comment\n  %% percent comment\n  Make tea: 5 # trailing hash',
        'journey\n  Make tea: 5: Me %% inline comment',
        'journey\n  accTitle: Daily Commute\n  accDescr: Key steps\n  Make tea: 5: Me',
        'journey\n  accDescr {\n    Multi-line\n    note\n  }\n  Make tea: 5: Me',
        'journey\n  accDescr\n  {\n    Next-line brace\n  }\n  Make tea: 5: Me',
        'journey\n  title\n  My day\n  section\n  Phase 1\n  Make tea: 5: Me',
        'journey\n  title\n  %% comment\n  My day\n  Make tea: 5: Me',
        'journey\n  accTitle   \n  : My Title\n  accDescr   \n  : My Desc\n  Make tea: 5: Me',
        'journey\n  accTitle:\n  My Title\n  Make tea: 5: Me',
        'journey\n  accDescr:\n\n  My Desc\n  Make tea: 5: Me',
        'journey\n  accTitle:\n  # comment\n  Make tea: 5: Me',
        'journey\n  accTitle\n  :\n  My Title\n  Make tea: 5: Me',
      ];

      for (const code of validCases) {
        await expect(mermaidAPI.parse(code), `Expected live pass:\n${code}`).resolves.toBeTruthy();
        const structure = scanJourneyStructure(code.split('\n'), 0);
        expect(structure.valid, `Expected scanner valid=true for:\n${code}`).toBe(true);
      }
    });

    it('agrees with live mermaidAPI.parse() on real journey failures and records structural metadata', async () => {
      const invalidCases = [
        'journeyChart\n  Make tea: 5: Me',
        'journeyChart: 5: Me',
        'journey:\n  Make tea: 5: Me',
        'journey TD\n  Make tea: 5: Me',
        'journey\n  journey to work: 5: Me',
        'journey\n  journey: 5: Me',
        'journey\n  title \n  My day',
        'journey\n  section \n  Phase 1',
        'journey\n  title\n\n  My day',
        'journey\n  section Go to work\n    Make tea',
        'journey\n  Make tea:',
        'journey\n  Make tea; 5: Me',
        'journey\n  Make tea: 5: Me;',
        'journey\n  title My; day\n  Make tea: 5: Me',
        'journey\n  section Phase 1: Morning\n  Make tea: 5: Me',
        'journey\n  section\n  Make tea: 5: Me',
        'journey\n  Make tea\n  : 5: Me',
        'journey\n  : 5: Me',
        'journey\n  Make tea %% comment',
        'journey\n  accDescr',
        'journey\n  accTitle:',
        'journey\n  accDescr:',
        'journey\n  accDescr {\n    unclosed\n  Make tea: 5: Me',
      ];

      for (const code of invalidCases) {
        await expect(mermaidAPI.parse(code), `Expected live fail:\n${code}`).rejects.toThrow();
        const structure = scanJourneyStructure(code.split('\n'), 0);
        expect(structure.valid, `Expected scanner valid=false for:\n${code}`).toBe(false);
      }

      const missingData = scanJourneyStructure(['journey', '  Make tea'], 0);
      expect(missingData.firstMissingTaskData).toEqual({ line: 2, col: 3 });

      const semi = scanJourneyStructure(['journey', '  Make tea: 5: Me;'], 0);
      expect(semi.firstInvalidSemicolon).toEqual({ line: 2, col: 18 });

      const secColon = scanJourneyStructure(['journey', '  section Phase 1: Morning'], 0);
      expect(secColon.firstUnexpectedTaskData).toEqual({ line: 2, col: 18 });

      const unclosedAcc = scanJourneyStructure(['journey', '  accDescr {', '    desc'], 0);
      expect(unclosedAcc.unclosedAccDescrLine).toBe(2);

      // Leading comments, CRLF & missing-header rejection
      expect(scanJourneyStructure(['%% intro', 'journey', '  Make tea: 5: Me'], 0).valid).toBe(
        true
      );
      expect(scanJourneyStructure(['journey\r', '  Make tea: 5: Me\r'], 0).valid).toBe(true);
      expect(scanJourneyStructure(['%% only comment'], 0).valid).toBe(false);
      expect(scanJourneyStructure([''], 0).valid).toBe(false);
      expect(scanJourneyStructure(['journey'], 5).valid).toBe(false);
    });

    it('gates single-line Try patches accurately via simulatePatchedJourney', () => {
      expect(
        simulatePatchedJourney(['journey', '  Make tea: 5: Me;'], 0, 2, '  Make tea: 5: Me')
      ).toBe(true);
      expect(
        simulatePatchedJourney(['journey', '  section P1: Morning'], 0, 2, '  section P1 - Morning')
      ).toBe(true);
      expect(simulatePatchedJourney(['journey', '  Make tea'], 0, 2, '  Make tea: 5')).toBe(true);
      expect(simulatePatchedJourney(['journey', '  Make tea'], 0, 2, '  Make tea:')).toBe(false);
      expect(simulatePatchedJourney(['journeyChart', '  Make tea: 5: Me'], 0, 1, 'journey')).toBe(
        true
      );
    });
  });

  describe('O(N) 50KB adversarial performance & prototype-pollution safety', () => {
    it('scans and simulates 5 adversarial 50KB journey payloads in under 250ms each', () => {
      const payloads = [
        'journey\n' + Array.from({ length: 2000 }, (_, i) => `  Task ${i}: 5: User`).join('\n'),
        `journey\n  ${'x'.repeat(50_000)}: 5: Me`,
        `journey\n  Task: ${'5:'.repeat(24_000)};`,
        `journey\n  ${' '.repeat(45_000)}Make tea`,
        'journey\n  accDescr {\n' +
          Array.from({ length: 1500 }, (_, i) => `    line ${i}`).join('\n'),
        `journey\n  ${'（'.repeat(45_000)}：5：用户`,
        `journey\n  ${'a'.repeat(48_000)} - 5`,
      ];

      for (const payload of payloads) {
        const rawLines = payload.split('\n');
        const t0 = performance.now();
        const structure = scanJourneyStructure(rawLines, 0);
        simulatePatchedJourney(rawLines, 0, rawLines.length, '  Fixed: 5: Me');
        buildErrorDiagnostic(new Error('Parse error on line 2'), payload, {
          diagramType: 'journey',
        });
        expect(structure.lineContexts.length).toBe(rawLines.length);
        expect(performance.now() - t0).toBeLessThan(250);
      }
    });

    it('handles prototype-chain task and section names safely', async () => {
      const code = ['journey', '  section __proto__', '  constructor: 5: prototype, toString'].join(
        '\n'
      );
      await expect(mermaidAPI.parse(code)).resolves.toBeTruthy();
      const structure = scanJourneyStructure(code.split('\n'), 0);
      expect(structure.valid).toBe(true);
      expect(structure.taskCount).toBe(1);
    });
  });
});

const applyLineSuggestion = (code: string, lineNumber: number, suggestion: string): string => {
  const lines = code.split('\n');
  lines[lineNumber - 1] = suggestion;
  return lines.join('\n');
};

describe('PR #2N-2: journey common mistakes & zero-FP CJK full-width diagnostics', () => {
  describe('JOURNEY_HEADER_SYNTAX', () => {
    it('diagnoses invalid journey headers, unsupported directions, and duplicate keywords with round-trip Try', async () => {
      const cases = [
        { code: 'journeyChart\n  Make tea: 5: Me', expectedSuggestion: 'journey' },
        { code: 'journeyDiagram\n  Make tea: 5: Me', expectedSuggestion: 'journey' },
        { code: 'userJourney\n  Make tea: 5: Me', expectedSuggestion: 'journey' },
        { code: 'user-journey\n  Make tea: 5: Me', expectedSuggestion: 'journey' },
        { code: 'user_journey\n  Make tea: 5: Me', expectedSuggestion: 'journey' },
        { code: 'journey:\n  Make tea: 5: Me', expectedSuggestion: 'journey' },
        { code: 'journey;\n  Make tea: 5: Me', expectedSuggestion: 'journey' },
        { code: 'journey: TD\n  Make tea: 5: Me', expectedSuggestion: 'journey' },
        { code: 'journey TD\n  Make tea: 5: Me', expectedSuggestion: 'journey' },
        { code: 'journey LR # note\n  Make tea: 5: Me', expectedSuggestion: 'journey # note' },
        { code: 'journey journey\n  Make tea: 5: Me', expectedSuggestion: 'journey' },
        {
          code: '  %%{init: {}}%% journey:\n  Make tea: 5: Me',
          expectedSuggestion: '%%{init: {}}%% journey',
        },
      ];

      for (const { code, expectedSuggestion } of cases) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, code).toBe('JOURNEY_HEADER_SYNTAX');
        expect(diagnostic.line, code).toBe(1);
        expect(diagnostic.suggestion, code).toBe(expectedSuggestion);
        const patched = applyLineSuggestion(code, diagnostic.line, diagnostic.suggestion!);
        await expect(mermaidAPI.parse(patched), `Patched:\n${patched}`).resolves.toBeTruthy();
      }

      // Non-destructive on stray non-direction tokens after `journey:`
      const { diagnostic: stray } = await parseAndCaptureError('journey: My Title\n  Make tea: 5');
      expect(stray.code).toBe('JOURNEY_HEADER_SYNTAX');
      expect(stray.suggestion).toBeUndefined();
    });

    it('diagnoses unclosed accDescr blocks, reserved body journey keyword, and incomplete directives', async () => {
      const { diagnostic: unclosed } = await parseAndCaptureError(
        'journey\n  accDescr {\n    Core checkout flow\n  Make tea: 5: Me'
      );
      expect(unclosed.code).toBe('JOURNEY_HEADER_SYNTAX');
      expect(unclosed.line).toBe(2);
      expect(unclosed.column).toBe(12);
      expect(unclosed.hint).toMatch(/Unclosed 'accDescr {' block opened on line 2/);

      const { diagnostic: bodyJourney } = await parseAndCaptureError(
        'journey\n  journey to work: 5: Me'
      );
      expect(bodyJourney.code).toBe('JOURNEY_HEADER_SYNTAX');
      expect(bodyJourney.line).toBe(2);
      expect(bodyJourney.hint).toMatch(/reserved keyword 'journey'/);

      const { diagnostic: bareTitle } = await parseAndCaptureError('journey\n  title \n  My day');
      expect(bareTitle.code).toBe('JOURNEY_HEADER_SYNTAX');
      expect(bareTitle.line).toBe(2);

      const { diagnostic: eofAcc } = await parseAndCaptureError('journey\n  accTitle:');
      expect(eofAcc.code).toBe('JOURNEY_HEADER_SYNTAX');
      expect(eofAcc.line).toBe(2);
      expect(eofAcc.hint).toMatch(/'accTitle' requires a value/);
    });
  });

  describe('JOURNEY_SEMICOLON_NOT_ALLOWED', () => {
    it('diagnoses trailing and separator semicolons with live round-trip Try suggestions', async () => {
      const fixableCases = [
        {
          code: 'journey\n  section Morning\n    Make tea: 5: Me;',
          line: 3,
          col: 20,
          expectedSuggestion: 'Make tea: 5: Me',
        },
        {
          code: 'journey\n  Make tea: 5: Me;;',
          line: 2,
          col: 18,
          expectedSuggestion: 'Make tea: 5: Me',
        },
        {
          code: 'journey\n  Make tea: 5: Me; # ok',
          line: 2,
          col: 18,
          expectedSuggestion: 'Make tea: 5: Me # ok',
        },
        {
          code: 'journey\n  title My working day;\n  Make tea: 5: Me',
          line: 2,
          col: 23,
          expectedSuggestion: 'title My working day',
        },
        {
          code: 'journey\n  section Go to work;\n  Make tea: 5: Me',
          line: 2,
          col: 21,
          expectedSuggestion: 'section Go to work',
        },
        {
          code: 'journey Make tea: 5: Me;',
          line: 1,
          col: 24,
          expectedSuggestion: 'journey Make tea: 5: Me',
        },
        {
          code: 'journey\n  Make tea; 5: Me',
          line: 2,
          col: 11,
          expectedSuggestion: 'Make tea: 5: Me',
        },
        {
          code: 'journey\n  Make tea; 5; Me',
          line: 2,
          col: 11,
          expectedSuggestion: 'Make tea: 5: Me',
        },
        {
          code: 'journey\n  Make tea: 5; Me',
          line: 2,
          col: 14,
          expectedSuggestion: 'Make tea: 5: Me',
        },
        {
          code: 'journey\n  Make tea; 5',
          line: 2,
          col: 11,
          expectedSuggestion: 'Make tea: 5',
        },
      ];

      for (const { code, line, col, expectedSuggestion } of fixableCases) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, code).toBe('JOURNEY_SEMICOLON_NOT_ALLOWED');
        expect(diagnostic.line, code).toBe(line);
        expect(diagnostic.column, code).toBe(col);
        expect(diagnostic.suggestion, code).toBe(expectedSuggestion);
        const patched = applyLineSuggestion(code, diagnostic.line, diagnostic.suggestion!);
        await expect(mermaidAPI.parse(patched), `Patched:\n${patched}`).resolves.toBeTruthy();
      }

      // Non-fixable single-line semicolon errors must NEVER emit broken Try suggestions
      const nonFixable = [
        'journey\n  title My; day\n  Make tea: 5: Me',
        'journey\n  Make tea: 5: Me; Drink tea: 4: Me',
        'journey\n  Make tea: 5: Me\n  ;bad',
        'journey\n  Make tea;',
      ];
      for (const code of nonFixable) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, code).toBe('JOURNEY_SEMICOLON_NOT_ALLOWED');
        expect(diagnostic.suggestion, code).toBeUndefined();
      }
    });
  });

  describe('JOURNEY_SECTION_COLON', () => {
    it('diagnoses colons inside section headers and bare section cross-line traps', async () => {
      const code1 = 'journey\n  section Phase 1: Morning\n    Make tea: 5: Me';
      const { diagnostic: d1 } = await parseAndCaptureError(code1);
      expect(d1.code).toBe('JOURNEY_SECTION_COLON');
      expect(d1.line).toBe(2);
      expect(d1.column).toBe(18);
      expect(d1.suggestion).toBe('section Phase 1 - Morning');
      await expect(
        mermaidAPI.parse(applyLineSuggestion(code1, d1.line, d1.suggestion!))
      ).resolves.toBeTruthy();

      const code2 = 'journey\n  section Phase 1:\n    Make tea: 5: Me';
      const { diagnostic: d2 } = await parseAndCaptureError(code2);
      expect(d2.code).toBe('JOURNEY_SECTION_COLON');
      expect(d2.suggestion).toBe('section Phase 1');
      await expect(
        mermaidAPI.parse(applyLineSuggestion(code2, d2.line, d2.suggestion!))
      ).resolves.toBeTruthy();

      const code3 = 'journey\n  section\n  Make tea: 5: Me';
      const { diagnostic: d3 } = await parseAndCaptureError(code3);
      expect(d3.code).toBe('JOURNEY_SECTION_COLON');
      expect(d3.line).toBe(3);
      expect(d3.column).toBe(11);
      expect(d3.hint).toMatch(/bare 'section' keyword on line 2/);
    });
  });

  describe('JOURNEY_MISSING_SCORE', () => {
    it('diagnoses missing score past frontmatter, trailing colon, orphan colon, split lines, wrong separators, and %% comments', async () => {
      const fmCode = [
        '---',
        'title: Commute',
        '---',
        'journey',
        '  %% Morning routine',
        '  section Go to work',
        '    Make tea',
      ].join('\n');
      const { diagnostic: dFm } = await parseAndCaptureError(fmCode);
      expect(dFm.code).toBe('JOURNEY_MISSING_SCORE');
      expect(dFm.line).toBe(7);
      expect(dFm.column).toBe(5);
      expect(dFm.hint).toMatch(/missing ': <score>'/);

      const { diagnostic: dTrail } = await parseAndCaptureError('journey\n  Make tea:');
      expect(dTrail.code).toBe('JOURNEY_MISSING_SCORE');
      expect(dTrail.line).toBe(2);
      expect(dTrail.column).toBe(11);

      const { diagnostic: dOrphan } = await parseAndCaptureError(
        'journey\n  Make tea: 5: Me\n  : 5: Me'
      );
      expect(dOrphan.code).toBe('JOURNEY_MISSING_SCORE');
      expect(dOrphan.line).toBe(3);
      expect(dOrphan.column).toBe(3);
      expect(dOrphan.hint).toMatch(/missing a task name before ':'/);

      const { diagnostic: dSplit } = await parseAndCaptureError('journey\n  Make tea\n  : 5: Me');
      expect(dSplit.code).toBe('JOURNEY_MISSING_SCORE');
      expect(dSplit.line).toBe(2);
      expect(dSplit.hint).toMatch(/same line/);
      expect(dSplit.suggestion).toBeUndefined();

      const wrongSepCases = [
        { code: 'journey\n  Make tea - 5', col: 12, expected: 'Make tea: 5' },
        { code: 'journey\n  Make tea = 5', col: 12, expected: 'Make tea: 5' },
        { code: 'journey\n  Make tea, 5', col: 11, expected: 'Make tea: 5' },
        { code: 'journey\n  Make tea = -1', col: 12, expected: 'Make tea: -1' },
      ];
      for (const { code, col, expected } of wrongSepCases) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, code).toBe('JOURNEY_MISSING_SCORE');
        expect(diagnostic.line, code).toBe(2);
        expect(diagnostic.column, code).toBe(col);
        expect(diagnostic.suggestion, code).toBe(expected);
        await expect(
          mermaidAPI.parse(applyLineSuggestion(code, diagnostic.line, diagnostic.suggestion!))
        ).resolves.toBeTruthy();
      }

      // Hyphenated task name (`Step-2`) must NOT be misclassified as wrong `-` separator
      const { diagnostic: dHyphen } = await parseAndCaptureError('journey\n  Step-2');
      expect(dHyphen.code).toBe('JOURNEY_MISSING_SCORE');
      expect(dHyphen.suggestion).toBeUndefined();

      const { diagnostic: dPct } = await parseAndCaptureError('journey\n  Make tea %% comment');
      expect(dPct.code).toBe('JOURNEY_MISSING_SCORE');
      expect(dPct.line).toBe(2);
      expect(dPct.hint).toMatch(/before '%%'/);
    });
  });

  describe('Zero-FP CJK full-width diagnostics', () => {
    it('fixes full-width colons, commas, header marks, and accDescr braces while preserving valid Chinese text', async () => {
      const cjkTask = [
        'journey',
        '  title 用户下单旅程（2026年）',
        '  section 浏览商品',
        '    查看详情：5：用户',
      ].join('\n');
      const { diagnostic: dTask } = await parseAndCaptureError(cjkTask);
      expect(dTask.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dTask.line).toBe(4);
      expect(dTask.column).toBe(9);
      expect(dTask.visualColumn).toBe(13);
      expect(dTask.suggestion).toBe('查看详情: 5: 用户');
      await expect(
        mermaidAPI.parse(applyLineSuggestion(cjkTask, dTask.line, dTask.suggestion!))
      ).resolves.toBeTruthy();

      const cjkActors = 'journey\n  查看详情：5：用户，客服';
      const { diagnostic: dActors } = await parseAndCaptureError(cjkActors);
      expect(dActors.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dActors.suggestion).toBe('查看详情: 5: 用户, 客服');
      await expect(
        mermaidAPI.parse(applyLineSuggestion(cjkActors, dActors.line, dActors.suggestion!))
      ).resolves.toBeTruthy();

      // 3rd `：` after `，` in actors must stay monotonic & never corrupt or truncate the actor text
      const cjkActorsExtraColon = 'journey\n  查看详情：5：用户，客服：备注';
      const { diagnostic: dActorsExtra } = await parseAndCaptureError(cjkActorsExtraColon);
      expect(dActorsExtra.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dActorsExtra.suggestion).toBe('查看详情: 5: 用户, 客服：备注');
      await expect(
        mermaidAPI.parse(
          applyLineSuggestion(cjkActorsExtraColon, dActorsExtra.line, dActorsExtra.suggestion!)
        )
      ).resolves.toBeTruthy();

      // Glued `title：` / `section：` must emit full-width diagnostic (not JOURNEY_MISSING_SCORE)
      for (const { code, expected } of [
        { code: 'journey\n  title：我的旅程\n  Make tea: 5: Me', expected: 'title 我的旅程' },
        { code: 'journey\n  section：第一阶段\n  Make tea: 5: Me', expected: 'section 第一阶段' },
      ]) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, code).toBe('FULLWIDTH_PUNCTUATION');
        expect(diagnostic.line, code).toBe(2);
        expect(diagnostic.suggestion, code).toBe(expected);
        await expect(
          mermaidAPI.parse(applyLineSuggestion(code, diagnostic.line, diagnostic.suggestion!))
        ).resolves.toBeTruthy();
      }

      const cjkScoreOnly = 'journey\n  查看详情：5';
      const { diagnostic: dScoreOnly } = await parseAndCaptureError(cjkScoreOnly);
      expect(dScoreOnly.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dScoreOnly.suggestion).toBe('查看详情: 5');
      await expect(
        mermaidAPI.parse(applyLineSuggestion(cjkScoreOnly, dScoreOnly.line, dScoreOnly.suggestion!))
      ).resolves.toBeTruthy();

      const cjkHeader = 'journey：\n  Make tea: 5: Me';
      const { diagnostic: dHdr } = await parseAndCaptureError(cjkHeader);
      expect(dHdr.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dHdr.line).toBe(1);
      expect(dHdr.column).toBe(8);
      expect(dHdr.suggestion).toBe('journey');
      await expect(
        mermaidAPI.parse(applyLineSuggestion(cjkHeader, dHdr.line, dHdr.suggestion!))
      ).resolves.toBeTruthy();

      const cjkAccCases = [
        {
          code: 'journey\n  accTitle：用户旅程\n  Make tea: 5: Me',
          line: 2,
          expected: 'accTitle:用户旅程',
        },
        {
          code: 'journey\n  accDescr ｛ 单行说明 ｝\n  Make tea: 5: Me',
          line: 2,
          expected: 'accDescr { 单行说明 }',
        },
        {
          code: 'journey\n  accDescr {\n    用户下单核心路径（2026）\n  ｝\n  Make tea: 5: Me',
          line: 4,
          expected: '}',
        },
        {
          code: 'journey\n  accDescr { 核心路径 ｝\n  Make tea: 5: Me',
          line: 2,
          expected: 'accDescr { 核心路径 }',
        },
      ];
      for (const { code, line, expected } of cjkAccCases) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, code).toBe('FULLWIDTH_PUNCTUATION');
        expect(diagnostic.line, code).toBe(line);
        expect(diagnostic.suggestion, code).toBe(expected);
        await expect(
          mermaidAPI.parse(applyLineSuggestion(code, diagnostic.line, diagnostic.suggestion!))
        ).resolves.toBeTruthy();
      }
    });

    it('never false-positives on balanced CJK wrappers, Chinese parens, or prose colons', async () => {
      // Balanced `｛注｝` inside unclosed `accDescr {` must fall through to unclosed block diagnostic
      const { diagnostic: balancedAcc } = await parseAndCaptureError(
        'journey\n  accDescr {\n    核心流程｛注｝\n  Make tea: 5: Me'
      );
      expect(balancedAcc.code).toBe('JOURNEY_HEADER_SYNTAX');
      expect(balancedAcc.line).toBe(2);

      // Chinese parens inside task missing score -> JOURNEY_MISSING_SCORE (not full-width)
      const { diagnostic: cjkParens } = await parseAndCaptureError(
        'journey\n  title 用户下单旅程（2026年）\n  查看详情（移动端）'
      );
      expect(cjkParens.code).toBe('JOURNEY_MISSING_SCORE');
      expect(cjkParens.line).toBe(3);

      // Full-width `：` inside parens on task missing score -> JOURNEY_MISSING_SCORE
      const { diagnostic: colonInParens } =
        await parseAndCaptureError('journey\n  查看详情（步骤：1）');
      expect(colonInParens.code).toBe('JOURNEY_MISSING_SCORE');

      // Full-width `：` inside valid task name + trailing ASCII `;` -> JOURNEY_SEMICOLON_NOT_ALLOWED
      const semiWithCjkColon = 'journey\n  查看详情（步骤：1）: 5: 用户;';
      const { diagnostic: dSemi } = await parseAndCaptureError(semiWithCjkColon);
      expect(dSemi.code).toBe('JOURNEY_SEMICOLON_NOT_ALLOWED');
      expect(dSemi.suggestion).toBe('查看详情（步骤：1）: 5: 用户');
      await expect(
        mermaidAPI.parse(applyLineSuggestion(semiWithCjkColon, dSemi.line, dSemi.suggestion!))
      ).resolves.toBeTruthy();

      // Prose `备注：记得加上评分` (non-numeric single `：`) -> JOURNEY_MISSING_SCORE
      const { diagnostic: proseColon } =
        await parseAndCaptureError('journey\n  备注：记得加上评分');
      expect(proseColon.code).toBe('JOURNEY_MISSING_SCORE');
    });
  });

  describe('D-011 additive-only contract & XML/length hint sanitization', () => {
    it('preserves original error message/hash while sanitizing noncharacters and bounding long hints', async () => {
      const code = `journey\n  ${'A'.repeat(400)}\uFFFE`;
      const { error, diagnostic } = await parseAndCaptureError(code);
      expect(error.message).toMatch(/parse error/i);
      expect(diagnostic.code).toBe('JOURNEY_MISSING_SCORE');
      expect(diagnostic.hint).toBeDefined();
      expect(diagnostic.hint!.includes('\uFFFE')).toBe(false);
      expect(diagnostic.hint!.length).toBeLessThan(180);
    });
  });
});
