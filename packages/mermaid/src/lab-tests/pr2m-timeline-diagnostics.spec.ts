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

  describe('PR #2M-2: timeline top mistake detectors & zero-FP CJK full-width rules', () => {
    const applyLinePatch = (code: string, line: number, replacement: string): string => {
      const lines = code.split('\n');
      lines[line - 1] = replacement;
      return lines.join('\n');
    };

    it('diagnoses TIMELINE_EVENT_BEFORE_PERIOD across orphan events, inline section colons & bare section traps (flagship #37)', async () => {
      // Flagship #37: orphan `: Event` past YAML frontmatter & comment
      const orphanWithFm = [
        '---',
        'title: Product Launch',
        '---',
        'timeline',
        '  title Roadmap',
        '  %% Event placed before any time period',
        '  section Q1',
        '  : Kickoff Meeting',
        '  2026 : GA Release',
      ].join('\n');
      const { error: e1, diagnostic: d1 } = await parseAndCaptureError(orphanWithFm);
      expect(e1).not.toBeInstanceOf(TypeError);
      expect(d1.code).toBe('TIMELINE_EVENT_BEFORE_PERIOD');
      expect(d1.line).toBe(8);
      expect(d1.column).toBe(3);
      expect(d1.hint).toContain('time period');

      // `section Q1 : Phase 1` -> replaces `: ` with ` - ` and round-trips cleanly
      const sectionColon = 'timeline\n  section Q1 : Phase 1\n  2026 : Launch';
      const { diagnostic: d2 } = await parseAndCaptureError(sectionColon);
      expect(d2.code).toBe('TIMELINE_EVENT_BEFORE_PERIOD');
      expect(d2.line).toBe(2);
      expect(d2.column).toBe(14);
      expect(d2.suggestion).toBe('section Q1 - Phase 1');
      await expect(
        mermaidAPI.parse(applyLinePatch(sectionColon, d2.line, `  ${d2.suggestion}`))
      ).resolves.toBeTruthy();

      // Bare `section` on line 2 consumed `2026` on line 3
      const bareSectionTrap = 'timeline\n  section\n  2026 : Launch';
      const { diagnostic: d3 } = await parseAndCaptureError(bareSectionTrap);
      expect(d3.code).toBe('TIMELINE_EVENT_BEFORE_PERIOD');
      expect(d3.hint).toContain("bare 'section' keyword on line 2");

      // Header stray colon (`timeline:\n  2024 : Launch`) -> TIMELINE_HEADER_SYNTAX with `Try: timeline`
      const headerColon = 'timeline:\n  2024 : Launch';
      const { diagnostic: d4 } = await parseAndCaptureError(headerColon);
      expect(d4.code).toBe('TIMELINE_HEADER_SYNTAX');
      expect(d4.line).toBe(1);
      expect(d4.column).toBe(9);
      expect(d4.suggestion).toBe('timeline');
      await expect(
        mermaidAPI.parse(applyLinePatch(headerColon, d4.line, d4.suggestion!))
      ).resolves.toBeTruthy();
    });

    it('diagnoses TIMELINE_COLON_SPACING for missing space after :, trailing :, section:Event & period timestamps (flagship #38 & #39)', async () => {
      const spacingCases = [
        {
          code: 'timeline\n  title Release History\n  2024 :Launch\n  2025 : Scale',
          line: 3,
          col: 8,
          expected: '2024 : Launch',
        },
        { code: 'timeline\n  2024:Launch', line: 2, col: 7, expected: '2024: Launch' },
        {
          code: 'timeline\n  2024 :Launch at 10:30',
          line: 2,
          col: 8,
          expected: '2024 : Launch at 10:30',
        },
        {
          code: 'timeline\n  2024:1st Release',
          line: 2,
          col: 7,
          expected: '2024: 1st Release',
        },
        { code: 'timeline\n  2024\n  :Launch', line: 3, col: 3, expected: ': Launch' },
        { code: 'timeline\n  2024 :', line: 2, col: 8, expected: '2024' },
        { code: 'timeline\n  2024 : Event :', line: 2, col: 16, expected: '2024 : Event' },
        { code: 'timeline\n  2024 : : Launch', line: 2, col: 8, expected: '2024 : Launch' },
        {
          code: 'timeline\n  2024 : Event : : Ev2',
          line: 2,
          col: 16,
          expected: '2024 : Event : Ev2',
        },
        { code: 'timeline\n  2024 : :', line: 2, col: 8, expected: '2024' },
        {
          code: 'timeline\n  section Q1:Phase 1\n  2024 : Launch',
          line: 2,
          col: 13,
          expected: 'section Q1 - Phase 1',
        },
      ];

      for (const tc of spacingCases) {
        const { diagnostic } = await parseAndCaptureError(tc.code);
        expect(diagnostic.code, `expected TIMELINE_COLON_SPACING for:\n${tc.code}`).toBe(
          'TIMELINE_COLON_SPACING'
        );
        expect(diagnostic.line).toBe(tc.line);
        expect(diagnostic.column).toBe(tc.col);
        expect(diagnostic.suggestion).toBe(tc.expected);
        await expect(
          mermaidAPI.parse(applyLinePatch(tc.code, diagnostic.line, `  ${diagnostic.suggestion}`))
        ).resolves.toBeTruthy();
      }

      // Timestamp & time range inside time period (`10:30 : Launch`, `09:00 : Standup`, `10:30-11:00 : Standup`)
      for (const tsCode of [
        'timeline\n  10:30 : Launch',
        'timeline\n  09:00 : Standup',
        'timeline\n  10:30-11:00 : Standup',
      ]) {
        const { diagnostic } = await parseAndCaptureError(tsCode);
        expect(diagnostic.code).toBe('TIMELINE_COLON_SPACING');
        expect(diagnostic.line).toBe(2);
        expect(diagnostic.hint).toContain('#58;');
        expect(diagnostic.suggestion).toBeUndefined();
      }
    });

    it('diagnoses TIMELINE_HEADER_SYNTAX for glued headers, directive colons & unclosed accDescr blocks', async () => {
      const headerCases = [
        { code: 'timelineChart\n  2024 : Launch', line: 1, expected: 'timeline' },
        { code: 'timeline:\n', line: 1, expected: 'timeline' },
        { code: 'timeline: LR\n  2024 : Launch', line: 1, expected: 'timeline LR' },
        { code: 'timeline\n  title:History\n  2024 : Launch', line: 2, expected: 'title History' },
        {
          code: 'timeline\n  section:Phase 1\n  2024 : Launch',
          line: 2,
          expected: 'section Phase 1',
        },
      ];
      for (const tc of headerCases) {
        const { diagnostic } = await parseAndCaptureError(tc.code);
        expect(diagnostic.code, `expected TIMELINE_HEADER_SYNTAX for:\n${tc.code}`).toBe(
          'TIMELINE_HEADER_SYNTAX'
        );
        expect(diagnostic.line).toBe(tc.line);
        expect(diagnostic.suggestion).toBe(tc.expected);
        await expect(
          mermaidAPI.parse(applyLinePatch(tc.code, diagnostic.line, diagnostic.suggestion!))
        ).resolves.toBeTruthy();
      }

      const unclosedAcc = await parseAndCaptureError(
        'timeline\n  accDescr {\n    Product history\n  2024 : Launch'
      );
      expect(unclosedAcc.diagnostic.code).toBe('TIMELINE_HEADER_SYNTAX');
      expect(unclosedAcc.diagnostic.line).toBe(2);
      expect(unclosedAcc.diagnostic.hint).toContain('accDescr {');
    });

    it('protects valid Chinese timeline titles/periods/events with zero FP and fixes full-width accDescr closer (flagship #40)', async () => {
      // Valid Chinese parens in title & event must NEVER hijack the real error on line 4!
      const cjkNoHijack = [
        'timeline',
        '  title 产品演进（2026年）',
        '  2024 : 正式发布（第一版）',
        '  2025 :国际化扩展（海外）',
      ].join('\n');
      const { diagnostic: d1 } = await parseAndCaptureError(cjkNoHijack);
      expect(d1.code).toBe('TIMELINE_COLON_SPACING');
      expect(d1.line).toBe(4);
      expect(d1.column).toBe(8);
      expect(d1.suggestion).toBe('2025 : 国际化扩展（海外）');
      await expect(
        mermaidAPI.parse(applyLinePatch(cjkNoHijack, d1.line, `  ${d1.suggestion}`))
      ).resolves.toBeTruthy();

      // Flagship #40: full-width `｝` closing `accDescr {` while preserving Chinese title & body parens!
      const cjkAccClose = [
        'timeline',
        '  title 产品演进（2026年）',
        '  accDescr {',
        '    核心里程碑（第一期）',
        '  ｝',
        '  2024 : 正式发布',
      ].join('\n');
      const { diagnostic: d2 } = await parseAndCaptureError(cjkAccClose);
      expect(d2.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(d2.line).toBe(5);
      expect(d2.column).toBe(3);
      expect(d2.suggestion).toBe('}');
      await expect(
        mermaidAPI.parse(applyLinePatch(cjkAccClose, d2.line, `  ${d2.suggestion}`))
      ).resolves.toBeTruthy();

      // Single-line `accDescr { 核心里程碑 ｝` & end-of-line `    核心里程碑｝`
      const singleLineFullClose = 'timeline\n  accDescr { 核心里程碑 ｝\n  2024 : 正式发布';
      const { diagnostic: d3 } = await parseAndCaptureError(singleLineFullClose);
      expect(d3.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(d3.line).toBe(2);
      expect(d3.suggestion).toBe('accDescr { 核心里程碑 }');
      await expect(
        mermaidAPI.parse(applyLinePatch(singleLineFullClose, d3.line, `  ${d3.suggestion}`))
      ).resolves.toBeTruthy();

      const eolFullClose = 'timeline\n  accDescr {\n    核心里程碑｝\n  2024 : 正式发布';
      const { diagnostic: d4 } = await parseAndCaptureError(eolFullClose);
      expect(d4.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(d4.line).toBe(3);
      expect(d4.suggestion).toBe('核心里程碑}');
      await expect(
        mermaidAPI.parse(applyLinePatch(eolFullClose, d4.line, `    ${d4.suggestion}`))
      ).resolves.toBeTruthy();

      // Balanced Chinese prose `｛注｝` inside unclosed accDescr must NOT falsely blame `｝`
      const balancedProse = 'timeline\n  accDescr {\n    里程碑｛注｝\n  2024 : 正式发布';
      const { diagnostic: d5 } = await parseAndCaptureError(balancedProse);
      expect(d5.code).toBe('TIMELINE_HEADER_SYNTAX');
      expect(d5.line).toBe(2);
    });

    it('keeps full PR #2M-2 buildErrorDiagnostic strictly O(N) on 50KB adversarial inputs (< 250ms)', () => {
      const payloads = [
        `timeline\n  ${'a'.repeat(50_000)}:Event`,
        `timeline\n  ${'9'.repeat(45_000)}:30 : Launch`,
        `timeline\n  accDescr {\n${'    line\n'.repeat(2000)}`,
        `timeline\n  section ${' '.repeat(45_000)}:Phase`,
      ];
      for (const payload of payloads) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error('Parse error on line 2'), payload, {
          diagramType: 'timeline',
        });
        expect(diag.line).toBeGreaterThanOrEqual(1);
        expect(performance.now() - t0).toBeLessThan(250);
      }
    });
  });
});
