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
