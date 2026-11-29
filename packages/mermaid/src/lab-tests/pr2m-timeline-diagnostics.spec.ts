import { describe, expect, it } from 'vitest';
import mermaidAPI from '../mermaidAPI.js';
import type { DiagnosticError, MermaidErrorDiagnostic } from '../errorDiagnostics.js';
import {
  buildErrorDiagnostic,
  isTimelineDiagram,
  scanTimelineStructure,
  simulatePatchedTimeline,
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
  throw new Error(`Expected timeline parse to fail, but it succeeded:\n${code}`);
};

describe('PR #2M-1: timeline diagnostics foundation', () => {
  describe('isTimelineDiagram predicate & Step 4 header normalization', () => {
    it('identifies timeline diagrams while strictly rejecting error and unrelated words', () => {
      expect(isTimelineDiagram('timeline')).toBe(true);
      expect(isTimelineDiagram('TIMELINE')).toBe(true);
      expect(isTimelineDiagram('error', 'timeline')).toBe(false);
      expect(isTimelineDiagram('flowchart', 'timeline')).toBe(false);
      expect(isTimelineDiagram(undefined, 'timeline')).toBe(true);
      expect(isTimelineDiagram(undefined, '  timeline TD')).toBe(true);
      expect(isTimelineDiagram(undefined, '%%{init: {}}%% timeline LR')).toBe(true);
      expect(isTimelineDiagram(undefined, 'timeline%%comment')).toBe(true);
      expect(isTimelineDiagram(undefined, 'timeline#hash')).toBe(true);
      expect(isTimelineDiagram(undefined, 'timelineChart')).toBe(true);
      expect(isTimelineDiagram(undefined, 'timeline:')).toBe(true);
      expect(isTimelineDiagram(undefined, 'timelines')).toBe(false);
      expect(isTimelineDiagram(undefined, 'flowchart TD')).toBe(false);
    });

    it('normalizes case-mismatch and typo timeline headers safely in Step 4', async () => {
      const { diagnostic: d1 } = await parseAndCaptureError('Timeline\n  2024 : Launch');
      expect(d1.code).toBe('HEADER_CASE_MISMATCH');
      expect(d1.line).toBe(1);
      expect(d1.column).toBe(1);
      expect(d1.suggestion).toBe('timeline');
      await expect(mermaidAPI.parse(`${d1.suggestion}\n  2024 : Launch`)).resolves.toBeTruthy();

      const { diagnostic: d2 } = await parseAndCaptureError('TIMELINE td\n  2024 : Launch');
      expect(d2.code).toBe('HEADER_CASE_MISMATCH');
      expect(d2.suggestion).toBe('timeline TD');
      await expect(mermaidAPI.parse(`${d2.suggestion}\n  2024 : Launch`)).resolves.toBeTruthy();

      const { diagnostic: d3 } = await parseAndCaptureError('Timeline LR %% flow\n  2024 : Launch');
      expect(d3.code).toBe('HEADER_CASE_MISMATCH');
      expect(d3.suggestion).toBe('timeline LR %% flow');
      await expect(mermaidAPI.parse(`${d3.suggestion}\n  2024 : Launch`)).resolves.toBeTruthy();

      const { diagnostic: d4 } = await parseAndCaptureError('Timeline:%% note\n  2024 : Launch');
      expect(d4.code).toBe('HEADER_CASE_MISMATCH');
      expect(d4.suggestion).toBe('timeline %% note');
      await expect(mermaidAPI.parse(`${d4.suggestion}\n  2024 : Launch`)).resolves.toBeTruthy();

      const { diagnostic: d5 } = await parseAndCaptureError(
        'Timeline: %%{init: {}}%% bad\n  2024 : Launch'
      );
      expect(d5.code).toBe('HEADER_CASE_MISMATCH');
      expect(d5.suggestion).toBeUndefined();
    });
  });

  describe('Live TypeError crash fix in timelineDb.addEvent, @1 loc & lookahead alignment', () => {
    it('fixes live TypeError crash on orphan : Event before any period across frontmatter & comments without synthetic error.hash', async () => {
      const code = [
        '---',
        'title: Product Launch',
        '---',
        'timeline',
        '  title Roadmap',
        '  %% Orphan event below before any period',
        '  section Q1',
        '  : Kickoff Meeting',
        '  2026 : GA Release',
      ].join('\n');

      const { error, diagnostic } = await parseAndCaptureError(code);
      expect(error).not.toBeInstanceOf(TypeError);
      expect(error.message).toBe('Cannot add a timeline event before any time period is defined.');
      expect('hash' in error).toBe(false);
      expect(diagnostic.line).toBe(8);
      expect(diagnostic.column).toBe(3);
      expect(diagnostic.sourceLine).toBe('  : Kickoff Meeting');
    });

    it('fixes all live addEvent TypeError crash triggers (header colon, inline section colon, direct orphan event)', async () => {
      const crashCases = [
        { code: 'timeline\n  : Launch', line: 2, col: 3 },
        { code: 'timeline\n  section Q1 : Phase 1', line: 2, col: 14 },
        { code: 'timeline:\n  2024 : Launch', line: 1, col: 9 },
        { code: 'timeline : My Event', line: 1, col: 10 },
      ];
      for (const tc of crashCases) {
        const { error, diagnostic } = await parseAndCaptureError(tc.code);
        expect(error, `must not throw TypeError for:\n${tc.code}`).not.toBeInstanceOf(TypeError);
        expect('hash' in error).toBe(false);
        expect(diagnostic.line).toBe(tc.line);
        expect(diagnostic.column).toBe(tc.col);
      }
    });

    it('advances Jison lookahead line cleanly when :Event without space follows a prior period', async () => {
      const code = 'timeline\n  2024\n  :Launch';
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.line).toBe(3);
      expect(diagnostic.column).toBe(3);
    });
  });

  describe('scanTimelineStructure & simulatePatchedTimeline exact live parser parity', () => {
    it('agrees with live mermaidAPI.parse() on all valid timeline forms', async () => {
      const validCases = [
        'timeline',
        'timeline LR',
        'timeline td',
        'timeline\n  title Product History\n  section Phase 1\n  2024 : Launch',
        'timeline\n  2024: Event 1 : Event 2\n       : Event 3',
        'timeline\n  2024 : 10:30 Meeting\n  2025 : http://example.com',
        'timeline\n  # hash comment\n  %% percent comment\n  2024 : Launch',
        'timeline\n  accTitle: Company History\n  accDescr: Key milestones\n  2024 : Founded',
        'timeline\n  accDescr {\n    Multi-line\n    accessibility note\n  }\n  2024 : Founded',
        'timeline\n  accDescr\n  {\n    Next-line brace\n  }\n  2024 : Founded',
        'timeline\n  accDescr {}\n  2024 : Founded',
        'timeline\n  2024 :   ',
        'timeline\n  title: History',
        'timeline\n  2024 :\n  2025 : Event',
        'timeline\n  2024 : Event :\n  2025 : Ev',
        'timeline\n  2024 %% comment',
        'timeline#hash\n  2024 : Launch',
      ];

      for (const code of validCases) {
        await expect(mermaidAPI.parse(code), `Expected live pass:\n${code}`).resolves.toBeTruthy();
        const structure = scanTimelineStructure(code.split('\n'), 0);
        expect(structure.valid, `Expected scanner valid=true for:\n${code}`).toBe(true);
      }
    });

    it('agrees with live mermaidAPI.parse() on real timeline failures and records structural metadata', async () => {
      const invalidCases = [
        'timelineChart\n  2024 : Launch',
        'timeline:\n  2024 : Launch',
        'timeline : My Event',
        'timeline\n  : Launch',
        'timeline\n  section Q1\n  : Launch',
        'timeline\n  section Q1 : Phase 1',
        'timeline\n  section Q1:Phase 1',
        'timeline\n  2024 :Launch',
        'timeline\n  2024:Launch',
        'timeline\n  2024 :',
        'timeline\n  2024 : Event :',
        'timeline\n  10:30 : Launch',
        'timeline\n  2024\n  :Launch',
        'timeline\n  title:History',
        'timeline\n  accDescr {\n    unclosed',
        'timeline\n  2024 %% comment :bad',
        'timeline:\n',
        'timeline\n  section\n  2024 : Launch',
        'timeline\n  title\n  2024 : Launch\n  : Orphan',
        'timeline\n  accDescr\n  : Ev\n  : Orphan',
        'timeline\n  accTitle\n  : Title\n  : Orphan',
      ];

      for (const code of invalidCases) {
        await expect(mermaidAPI.parse(code), `Expected live fail:\n${code}`).rejects.toThrow();
        const structure = scanTimelineStructure(code.split('\n'), 0);
        expect(structure.valid, `Expected scanner valid=false for:\n${code}`).toBe(false);
      }

      const orphan = scanTimelineStructure(['timeline', '  : Launch'], 0);
      expect(orphan.firstOrphanEvent).toEqual({ line: 2, col: 3 });

      const badColon = scanTimelineStructure(['timeline', '  2024 :Launch'], 0);
      expect(badColon.firstInvalidColon).toEqual({ line: 2, col: 8 });

      const trailingColonEof = scanTimelineStructure(['timeline:', ''], 0);
      expect(trailingColonEof.firstInvalidColon).toEqual({ line: 1, col: 9 });
      expect(trailingColonEof.firstOrphanEvent).toBeUndefined();

      const unclosedAcc = scanTimelineStructure(['timeline', '  accDescr {', '    desc'], 0);
      expect(unclosedAcc.unclosedAccDescrLine).toBe(2);

      // Leading comments, directives, CRLF & missing-header rejection
      expect(scanTimelineStructure(['%% intro', 'timeline', '  2024 : Launch'], 0).valid).toBe(
        true
      );
      expect(scanTimelineStructure(['timeline\r', '  2024 : Launch\r'], 0).valid).toBe(true);
      expect(scanTimelineStructure(['%% only comment'], 0).valid).toBe(false);
      expect(scanTimelineStructure([''], 0).valid).toBe(false);
      expect(scanTimelineStructure(['timeline'], 5).valid).toBe(false);
    });

    it('gates single-line Try patches accurately via simulatePatchedTimeline', () => {
      expect(simulatePatchedTimeline(['timeline', '  2024 :Launch'], 0, 2, '  2024 : Launch')).toBe(
        true
      );
      expect(simulatePatchedTimeline(['timeline', '  : Launch'], 0, 2, '  2024 : Launch')).toBe(
        true
      );
      expect(simulatePatchedTimeline(['timeline', '  : Launch'], 0, 2, '  : Still Orphan')).toBe(
        false
      );
      expect(simulatePatchedTimeline(['timelineChart', '  2024 : Launch'], 0, 1, 'timeline')).toBe(
        true
      );
    });
  });

  describe('O(N) 50KB adversarial performance & prototype-pollution safety', () => {
    it('scans and simulates 5 adversarial 50KB timeline payloads in under 250ms each', () => {
      const payloads = [
        'timeline\n' + Array.from({ length: 2000 }, (_, i) => `  20${i} : Event ${i}`).join('\n'),
        `timeline\n  ${'x'.repeat(50_000)} : Launch`,
        `timeline\n  2024 : ${'a:'.repeat(24_000)}`,
        `timeline\n  ${' '.repeat(45_000)}:Launch`,
        'timeline\n  accDescr {\n' +
          Array.from({ length: 1500 }, (_, i) => `    line ${i}`).join('\n'),
      ];

      for (const payload of payloads) {
        const rawLines = payload.split('\n');
        const t0 = performance.now();
        const structure = scanTimelineStructure(rawLines, 0);
        simulatePatchedTimeline(rawLines, 0, rawLines.length, '  2024 : Fixed');
        buildErrorDiagnostic(new Error('Parse error on line 2'), payload, {
          diagramType: 'timeline',
        });
        expect(structure.lineContexts.length).toBe(rawLines.length);
        expect(performance.now() - t0).toBeLessThan(250);
      }
    });

    it('handles prototype-chain period and section names safely', async () => {
      const code = ['timeline', '  section __proto__', '  constructor : prototype : toString'].join(
        '\n'
      );
      await expect(mermaidAPI.parse(code)).resolves.toBeTruthy();
      const structure = scanTimelineStructure(code.split('\n'), 0);
      expect(structure.valid).toBe(true);
      expect(structure.periodCount).toBe(1);
    });
  });
});
