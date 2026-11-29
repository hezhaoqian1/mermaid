// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import mermaidAPI from '../mermaidAPI.js';
import mermaid from '../mermaid.js';
import ganttDb from '../diagrams/gantt/ganttDb.js';
import { log } from '../logger.js';
import {
  buildErrorDiagnostic,
  isGanttDiagram,
  scanGanttDiagramStructure,
  type MermaidErrorDiagnostic,
} from '../errorDiagnostics.js';

interface JisonDiagnosticError extends Error {
  str?: string;
  hash?: Record<string, unknown>;
  diagnostic?: MermaidErrorDiagnostic;
}

async function captureParseError(text: string): Promise<JisonDiagnosticError> {
  try {
    await mermaidAPI.parse(text);
  } catch (error) {
    return error as JisonDiagnosticError;
  }
  throw new Error(`Expected mermaidAPI.parse() to reject for input:\n${text}`);
}

function assertValidDiagnostic(
  diag: MermaidErrorDiagnostic | undefined,
  rawText: string,
  label: string
): MermaidErrorDiagnostic {
  expect(diag, `${label}: diagnostic should be defined`).toBeDefined();
  const d = diag!;
  const lines = rawText.replace(/\r\n?/g, '\n').split('\n');
  expect(d.line, `${label}: line >= 1`).toBeGreaterThanOrEqual(1);
  expect(d.line, `${label}: line <= lines.length`).toBeLessThanOrEqual(lines.length);
  expect(d.column, `${label}: column >= 1`).toBeGreaterThanOrEqual(1);
  expect(d.visualColumn, `${label}: visualColumn >= column`).toBeGreaterThanOrEqual(d.column);
  expect(d.formatted, `${label}: formatted non-empty`).toContain(`line ${d.line}`);
  return d;
}

describe('PR #2I-1 Gantt Diagnostics Foundation, ganttDb Hardening & D-011 Contract Lock', () => {
  beforeEach(() => {
    mermaidAPI.reset();
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' });
    ganttDb.clear();
  });

  describe('1. D-011 Downstream Compatibility & Exact Source Coordinates', () => {
    it('preserves error.message, error.str, error.hash, and parseError(err, hash) untouched for Jison & ganttDb errors', async () => {
      const missingColon = [
        '---',
        'displayMode: compact',
        '---',
        'gantt',
        '  %% Q2 roadmap',
        '  dateFormat YYYY-MM-DD',
        '  section Engineering',
        '  Design API 2026-04-01, 5d',
      ].join('\n');

      const parseErrorCalls: { err: unknown; hash: unknown }[] = [];
      mermaid.parseError = (err, hash) => {
        parseErrorCalls.push({ err, hash });
      };

      let caught: JisonDiagnosticError | undefined;
      try {
        await mermaid.parse(missingColon);
      } catch (err) {
        caught = err as JisonDiagnosticError;
      } finally {
        mermaid.parseError = undefined;
      }

      expect(caught).toBeDefined();
      expect(parseErrorCalls).toHaveLength(1);
      expect(caught!.message).toContain('Parse error on line');
      expect(caught!.message).not.toContain('Hint:');
      expect(caught!.message).not.toContain('Try:');
      if (caught!.str !== undefined) {
        expect(caught!.str).not.toContain('Hint:');
      }
      expect(caught!.hash).toBeDefined();
      expect(parseErrorCalls[0].hash ?? caught!.hash).toBeDefined();

      const diag = assertValidDiagnostic(caught!.diagnostic, missingColon, 'jison-d011');
      expect(diag.line).toBe(8);
      expect(diag.diagramType).toBe('gantt');

      // Domain error (`Invalid date:202304`) preserves exact upstream message & adds diagnostic location without mutating error.hash
      const invalidDate = [
        '---',
        'title: Schedule',
        '---',
        'gantt',
        '  %% comment line',
        '  dateFormat YYYYMMDD',
        '  section Build',
        '  Compile :c1, 202304, 1d',
      ].join('\n');

      const dateErr = await captureParseError(invalidDate);
      expect(dateErr.message).toBe('Invalid date:202304');
      expect(dateErr.hash).toBeUndefined();
      const dateDiag = assertValidDiagnostic(dateErr.diagnostic, invalidDate, 'ganttdb-d011');
      expect(dateDiag.line).toBe(8);
      expect(dateDiag.column).toBe(16);
      expect(dateDiag.diagramType).toBe('gantt');
    });

    it('uses statement-boundary-gated advanceLookahead so bare click stays on line 2 while leading colon / bare date advances', async () => {
      // Bare `click a1` followed by a valid task MUST stay on line 2 (NOT jump to line 3!)
      const bareClick = ['gantt', '  click a1', '  Design API :a1, 2026-01-01, 3d'].join('\n');
      const clickErr = await captureParseError(bareClick);
      const clickDiag = assertValidDiagnostic(clickErr.diagnostic, bareClick, 'bare-click');
      expect(clickDiag.line).toBe(2);

      // Leading colon `:a1, 2026-04-01, 5d` at statement boundary advances onto line 3
      const leadingColon = ['gantt', '  dateFormat YYYY-MM-DD', '  :a1, 2026-04-01, 5d'].join('\n');
      const colonErr = await captureParseError(leadingColon);
      const colonDiag = assertValidDiagnostic(colonErr.diagnostic, leadingColon, 'leading-colon');
      expect(colonDiag.line).toBe(3);

      // Bare ISO date `2026-04-01` at statement boundary advances onto line 3
      const bareDate = ['gantt', '  dateFormat YYYY-MM-DD', '  2026-04-01'].join('\n');
      const bareErr = await captureParseError(bareDate);
      const bareDiag = assertValidDiagnostic(bareErr.diagnostic, bareDate, 'bare-date');
      expect(bareDiag.line).toBe(3);
    });
  });

  describe('2. ganttDb Crash Guards, validate() Memoization, taskDb Reset & topAxis Fix', () => {
    it('replaces TypeError crashes on malformed tasks with clear located errors during mermaidAPI.parse()', async () => {
      // Tag-only task (`:done`) previously threw TypeError: Cannot read properties of undefined (reading 'match')
      const tagOnly = 'gantt\n  dateFormat YYYY-MM-DD\n  Compile :done';
      const tagErr = await captureParseError(tagOnly);
      expect(tagErr).not.toBeInstanceOf(TypeError);
      expect(tagErr.message).toContain('missing start date and duration after tags');
      const tagDiag = assertValidDiagnostic(tagErr.diagnostic, tagOnly, 'tag-only');
      expect(tagDiag.line).toBe(3);

      // Whitespace-only after `:` (`Compile :   `)
      const blankMeta = 'gantt\n  dateFormat YYYY-MM-DD\n  Compile :   ';
      const blankErr = await captureParseError(blankMeta);
      expect(blankErr).not.toBeInstanceOf(TypeError);
      expect(blankErr.message).toContain('missing start date and duration');
      expect(assertValidDiagnostic(blankErr.diagnostic, blankMeta, 'blank-meta').line).toBe(3);

      // First task omitting start date (`:3d`) previously threw TypeError: reading 'endTime'
      const firstNoStart = 'gantt\n  dateFormat YYYY-MM-DD\n  Init :3d';
      const firstErr = await captureParseError(firstNoStart);
      expect(firstErr).not.toBeInstanceOf(TypeError);
      expect(firstErr.message).toContain('first task cannot omit a start date');
      expect(assertValidDiagnostic(firstErr.diagnostic, firstNoStart, 'first-no-start').line).toBe(
        3
      );

      // >3 fields (`:complete, b1, 2026-06-01, 3d`) previously threw TypeError: reading 'type'
      const tooMany = [
        'gantt',
        '  dateFormat YYYY-MM-DD',
        '  section Delivery',
        '  Build pipeline :complete, b1, 2026-06-01, 3d',
      ].join('\n');
      const manyErr = await captureParseError(tooMany);
      expect(manyErr).not.toBeInstanceOf(TypeError);
      expect(manyErr.message).toContain('expected 1 to 3 comma-separated fields');
      expect(assertValidDiagnostic(manyErr.diagnostic, tooMany, 'too-many-fields').line).toBe(4);
    });

    it('caps fixTaskDates iterations on all-days-excluded charts and registers exact task line', async () => {
      const allExcluded = [
        'gantt',
        '  dateFormat YYYY-MM-DD',
        '  excludes sunday monday tuesday wednesday thursday friday saturday',
        '  Blocked Task :b1, 2026-01-01, 3d',
      ].join('\n');
      const err = await captureParseError(allExcluded);
      expect(err.message).toContain('10,000 iterations');
      const diag = assertValidDiagnostic(err.diagnostic, allExcluded, 'all-excluded');
      expect(diag.line).toBe(4);
    });

    it('fixes gantt.jison topAxis crash (yy.TopAxis -> yy.enableTopAxis) and resets taskDb cleanly in clear()', async () => {
      const withTopAxis = [
        'gantt',
        '  topAxis',
        '  dateFormat YYYY-MM-DD',
        '  Task A :a1, 2026-01-01, 2d',
      ].join('\n');
      const res = await mermaidAPI.parse(withTopAxis);
      expect(res.diagramType).toBe('gantt');
      expect(ganttDb.topAxisEnabled()).toBe(true);

      // Cross-diagram taskDb isolation: task ID `leaked_id` from diagram 1 MUST NOT resolve in diagram 2
      ganttDb.clear();
      ganttDb.setDateFormat('YYYY-MM-DD');
      ganttDb.addTask('D1 Task', 'leaked_id, 2026-01-01, 3d');
      expect(ganttDb.findTaskById('leaked_id')).toBeDefined();

      ganttDb.clear();
      ganttDb.setDateFormat('YYYY-MM-DD');
      ganttDb.addTask('D2 Task', 'fresh_id, 2026-02-01, 2d');
      expect(ganttDb.findTaskById('leaked_id')).toBeUndefined();
      expect(ganttDb.findTaskById('__proto__')).toBeUndefined();
      expect(ganttDb.findTaskById('constructor')).toBeUndefined();
    });

    it('memoizes getTasks() via validate() so mermaidAPI.parse() + getTasks() does not duplicate log.warn', async () => {
      const warnSpy = vi.spyOn(log, 'warn').mockImplementation(() => undefined);
      try {
        const withUnknownAfter = [
          'gantt',
          '  dateFormat YYYY-MM-DD',
          '  Task A :a1, 2026-01-01, 2d',
          '  Task B :b1, after missing_task, 1d',
        ].join('\n');
        await mermaidAPI.parse(withUnknownAfter);
        expect(warnSpy).toHaveBeenCalledTimes(1);
        ganttDb.getTasks();
        expect(warnSpy).toHaveBeenCalledTimes(1);
      } finally {
        warnSpy.mockRestore();
      }
    });
  });

  describe('3. isGanttDiagram & scanGanttDiagramStructure (O(N) + Multi-Line States)', () => {
    it('identifies gantt diagrams accurately and rejects error/unrelated diagram types', () => {
      expect(isGanttDiagram('gantt')).toBe(true);
      expect(isGanttDiagram('GANTT')).toBe(true);
      expect(isGanttDiagram(undefined, 'gantt')).toBe(true);
      expect(isGanttDiagram(undefined, '  %%{init:{}}%% gantt')).toBe(true);
      expect(isGanttDiagram(undefined, 'ganttDiagram')).toBe(true);
      expect(isGanttDiagram(undefined, 'gantt;')).toBe(true);
      expect(isGanttDiagram('error', 'gantt')).toBe(false);
      expect(isGanttDiagram('flowchart', 'gantt')).toBe(false);
      expect(isGanttDiagram(undefined, 'ganttify something')).toBe(false);
      expect(isGanttDiagram(undefined, 'stateDiagram-v2')).toBe(false);
    });

    it('tracks diagram-wide lastDateFormat, excludesLines, tasks, explicitTaskIds, accDescr, and click states', () => {
      const raw = [
        '---',
        'title: Plan',
        '---',
        'gantt',
        '  dateFormat YYYY/MM/DD',
        '  accDescr {',
        '    multi-line description',
        '  }',
        '  excludes weekends',
        '  section Core',
        '  Design :done, a1, 2026-01-01, 3d',
        '  Build  :2026-01-04, 2d',
        '  dateFormat YYYY-MM-DD',
        '  excludes 2026-01-05',
        '  click a1 href "https://example.com" call onTask(1, 2)',
      ];
      const struct = scanGanttDiagramStructure(raw, 3);
      expect(struct.lastDateFormat).toBe('YYYY-MM-DD');
      expect(struct.excludesLines).toEqual([9, 14]);
      expect(struct.tasks).toHaveLength(2);
      expect(struct.tasks[0]).toMatchObject({ line: 11, id: 'a1', hasExplicitId: true });
      expect(struct.tasks[1]).toMatchObject({ line: 12, id: 'task1', hasExplicitId: false });
      expect(struct.explicitTaskIds.get('a1')).toBe(11);
      expect(struct.explicitTaskIds.has('task1')).toBe(false);
      expect(struct.lineContexts[6].inAccDescr).toBe(true);
      expect(struct.lineContexts[7].inAccDescr).toBe(true);
      expect(struct.lineContexts[8].inAccDescr).toBe(false);
      expect(struct.lineContexts[11].prevTask?.id).toBe('a1');
      expect(struct.unclosedAccDescrLine).toBeUndefined();
      expect(struct.unclosedClickHrefLine).toBeUndefined();
      expect(struct.unclosedClickCallLine).toBeUndefined();
      expect(struct.unclosedClickArgsLine).toBeUndefined();
    });

    it('tracks unclosed accDescr and click href/call/args accurately (including multi-line closure)', () => {
      const unclosedAcc = ['gantt', '  accDescr {', '    still open'];
      expect(scanGanttDiagramStructure(unclosedAcc, 0).unclosedAccDescrLine).toBe(2);

      const unclosedHref = ['gantt', '  click a1 href "https://example.com'];
      expect(scanGanttDiagramStructure(unclosedHref, 0).unclosedClickHrefLine).toBe(2);

      const multiLineClosedHref = ['gantt', '  click a1 href "https://example.com', '  /path"'];
      expect(
        scanGanttDiagramStructure(multiLineClosedHref, 0).unclosedClickHrefLine
      ).toBeUndefined();

      const unclosedCall = ['gantt', '  click a1 call myHandler'];
      expect(scanGanttDiagramStructure(unclosedCall, 0).unclosedClickCallLine).toBe(2);

      const unclosedArgs = ['gantt', '  click a1 call myHandler(1, 2'];
      expect(scanGanttDiagramStructure(unclosedArgs, 0).unclosedClickArgsLine).toBe(2);
    });

    it('scans and builds diagnostics in strictly O(N) (< 250ms) on 50KB+ adversarial Gantt inputs', () => {
      const lines = ['gantt', '  dateFormat YYYY-MM-DD', '  section Stress'];
      for (let i = 0; i < 1500; i++) {
        lines.push(`  Task ${i} :done, crit, t${i}, 2026-01-01, 2d`);
      }
      lines.push('  click t0 ' + 'x'.repeat(20_000));
      const payload = lines.join('\n');
      expect(payload.length).toBeGreaterThan(50_000);

      const t0 = performance.now();
      const struct = scanGanttDiagramStructure(lines, 0);
      const diag = buildErrorDiagnostic(new Error('Parse error on line 1504'), payload, {
        diagramType: 'gantt',
      });
      const elapsed = performance.now() - t0;

      expect(struct.tasks).toHaveLength(1500);
      expect(diag.line).toBe(1504);
      expect(elapsed).toBeLessThan(250);
    });
  });

  describe('4. PR #2I-2 Top 6 User-Visible Gantt Diagnostics & Audited Zero-FP CJK Full-Width', () => {
    it('diagnoses GANTT_MISSING_COLON (missing :, empty :, leading :, bare ISO date, trailing ;/#)', async () => {
      // Flagship Case 1: missing `:` + YAML frontmatter + comment offset
      const flagship1 = [
        '---',
        'displayMode: compact',
        '---',
        'gantt',
        '  %% Q2 Backend Roadmap',
        '  dateFormat YYYY-MM-DD',
        '  section Engineering',
        '  Design API 2026-04-01, 5d',
      ].join('\n');
      const err1 = await captureParseError(flagship1);
      const diag1 = assertValidDiagnostic(err1.diagnostic, flagship1, 'flagship-1');
      expect(diag1.code).toBe('GANTT_MISSING_COLON');
      expect(diag1.line).toBe(8);
      expect(diag1.column).toBe(14);
      expect(diag1.suggestion).toBe('Design API :2026-04-01, 5d');

      // Empty metadata `Design API :`
      const emptyMeta = 'gantt\n  dateFormat YYYY-MM-DD\n  Design API :';
      const emptyErr = await captureParseError(emptyMeta);
      const emptyDiag = assertValidDiagnostic(emptyErr.diagnostic, emptyMeta, 'empty-colon');
      expect(emptyDiag.code).toBe('GANTT_MISSING_COLON');
      expect(emptyDiag.line).toBe(3);
      expect(emptyDiag.suggestion).toBe('Design API :2026-01-01, 3d');

      // `Design API :;` MUST suppress suggestion (never emit broken `Design API :`)
      const semiEmpty = 'gantt\n  dateFormat YYYY-MM-DD\n  Design API :;';
      const semiErr = await captureParseError(semiEmpty);
      const semiDiag = assertValidDiagnostic(semiErr.diagnostic, semiEmpty, 'colon-semi');
      expect(semiDiag.code).toBe('GANTT_MISSING_COLON');
      expect(semiDiag.suggestion).toBeUndefined();

      // Leading colon `:a1, 2026-04-01, 5d`
      const leadingColon = 'gantt\n  dateFormat YYYY-MM-DD\n  :a1, 2026-04-01, 5d';
      const leadErr = await captureParseError(leadingColon);
      const leadDiag = assertValidDiagnostic(leadErr.diagnostic, leadingColon, 'leading-colon');
      expect(leadDiag.code).toBe('GANTT_MISSING_COLON');
      expect(leadDiag.line).toBe(3);
      expect(leadDiag.suggestion).toBe('Task name :a1, 2026-04-01, 5d');

      // Bare ISO date `2026-04-01`
      const bareDate = 'gantt\n  dateFormat YYYY-MM-DD\n  2026-04-01';
      const bareErr = await captureParseError(bareDate);
      const bareDiag = assertValidDiagnostic(bareErr.diagnostic, bareDate, 'bare-date');
      expect(bareDiag.code).toBe('GANTT_MISSING_COLON');
      expect(bareDiag.line).toBe(3);
      expect(bareDiag.suggestion).toBe('Task name :2026-04-01, 3d');

      // Trailing `;` after valid task metadata
      const trailingSemi = 'gantt\n  dateFormat YYYY-MM-DD\n  Design API :a1, 2026-04-01, 5d;';
      const tsErr = await captureParseError(trailingSemi);
      const tsDiag = assertValidDiagnostic(tsErr.diagnostic, trailingSemi, 'trailing-semi');
      expect(tsDiag.code).toBe('GANTT_MISSING_COLON');
      expect(tsDiag.suggestion).toBe('Design API :a1, 2026-04-01, 5d');
    });

    it('diagnoses GANTT_INVALID_DATE (format mismatch, milestone missing 0d, ID w/o start, after slips, trailing comma, title colon)', async () => {
      // Flagship Case 2: DD-MM-YYYY `15-05-2026` under `YYYY-MM-DD`
      const flagship2 = [
        'gantt',
        '  title Release Schedule',
        '  dateFormat YYYY-MM-DD',
        '  section QA',
        '  Integration tests :qa1, 2026-05-01, 4d',
        '  Security audit    :qa2, 15-05-2026, 3d',
      ].join('\n');
      const err2 = await captureParseError(flagship2);
      const diag2 = assertValidDiagnostic(err2.diagnostic, flagship2, 'flagship-2');
      expect(diag2.code).toBe('GANTT_INVALID_DATE');
      expect(diag2.line).toBe(6);
      expect(diag2.column).toBe(27);
      expect(diag2.hint).toContain('YYYY-MM-DD');
      expect(diag2.suggestion).toBe('Security audit    :qa2, 2026-05-15, 3d');

      // Ambiguous or impossible dates MUST suppress Try
      const impossible = 'gantt\n  dateFormat YYYY-MM-DD\n  Bad :a1, 2026-13-01, 3d';
      const impErr = await captureParseError(impossible);
      const impDiag = assertValidDiagnostic(impErr.diagnostic, impossible, 'impossible-date');
      expect(impDiag.code).toBe('GANTT_INVALID_DATE');
      expect(impDiag.suggestion).toBeUndefined();

      // CJK date `2026年5月15日` -> unambiguous ISO rewrite
      const cjkDate = 'gantt\n  dateFormat YYYY-MM-DD\n  评审 :a1, 2026年5月15日, 3d';
      const cdErr = await captureParseError(cjkDate);
      const cdDiag = assertValidDiagnostic(cdErr.diagnostic, cjkDate, 'cjk-date');
      expect(cdDiag.code).toBe('GANTT_INVALID_DATE');
      expect(cdDiag.suggestion).toBe('评审 :a1, 2026-05-15, 3d');

      // Milestone with ID missing duration (`milestone, m1, 2026-01-10`)
      const msNoDur = 'gantt\n  dateFormat YYYY-MM-DD\n  Launch :milestone, m1, 2026-01-10';
      const msErr = await captureParseError(msNoDur);
      const msDiag = assertValidDiagnostic(msErr.diagnostic, msNoDur, 'milestone-no-dur');
      expect(msDiag.code).toBe('GANTT_INVALID_DATE');
      expect(msDiag.suggestion).toBe('Launch :milestone, m1, 2026-01-10, 0d');

      // Explicit ID without start date (`t2, 3d`) -> uses prevTask explicit ID
      const idNoStart =
        'gantt\n  dateFormat YYYY-MM-DD\n  Step 1 :t1, 2026-01-01, 2d\n  Step 2 :t2, 3d';
      const idErr = await captureParseError(idNoStart);
      const idDiag = assertValidDiagnostic(idErr.diagnostic, idNoStart, 'id-no-start');
      expect(idDiag.code).toBe('GANTT_INVALID_DATE');
      expect(idDiag.suggestion).toBe('Step 2 :t2, after t1, 3d');

      // Uppercase `After t1` and missing space before ID
      const upperAfter =
        'gantt\n  dateFormat YYYY-MM-DD\n  Step 1 :t1, 2026-01-01, 2d\n  Step 2 :t2, After t1, 3d';
      const uaErr = await captureParseError(upperAfter);
      const uaDiag = assertValidDiagnostic(uaErr.diagnostic, upperAfter, 'upper-after');
      expect(uaDiag.code).toBe('GANTT_INVALID_DATE');
      expect(uaDiag.suggestion).toBe('Step 2 :t2, after t1, 3d');

      const gluedAfter =
        'gantt\n  dateFormat YYYY-MM-DD\n  Step 1 :t1, 2026-01-01, 2d\n  Step 2 :t2, ' +
        'after' +
        't1, 3d';
      const gaErr = await captureParseError(gluedAfter);
      const gaDiag = assertValidDiagnostic(gaErr.diagnostic, gluedAfter, 'glued-after');
      expect(gaDiag.code).toBe('GANTT_INVALID_DATE');
      expect(gaDiag.suggestion).toBe('Step 2 :t2, after t1, 3d');

      // Trailing comma (`2026-01-01, 3d,`)
      const trailComma = 'gantt\n  dateFormat YYYY-MM-DD\n  Step 1 :2026-01-01, 3d,';
      const tcErr = await captureParseError(trailComma);
      const tcDiag = assertValidDiagnostic(tcErr.diagnostic, trailComma, 'trailing-comma-2f');
      expect(tcDiag.code).toBe('GANTT_INVALID_DATE');
      expect(tcDiag.suggestion).toBe('Step 1 :2026-01-01, 3d');

      // Stray `:` in task title (`Phase 1: Auth :done, 3d` after prior task -> `Invalid date:Auth :done`)
      const titleColon = [
        'gantt',
        '  dateFormat YYYY-MM-DD',
        '  Init :i1, 2026-01-01, 2d',
        '  Phase 1: Auth :done, 3d',
      ].join('\n');
      const tcolErr = await captureParseError(titleColon);
      const tcolDiag = assertValidDiagnostic(tcolErr.diagnostic, titleColon, 'title-colon');
      expect(tcolDiag.code).toBe('GANTT_INVALID_DATE');
      expect(tcolDiag.line).toBe(4);
      expect(tcolDiag.column).toBe(10);
      expect(tcolDiag.suggestion).toBe('Phase 1 - Auth :done, 3d');
    });

    it('diagnoses GANTT_INVALID_TASK_TAG and GANTT_TASK_METADATA_SYNTAX with strict round-trip gating', async () => {
      // Flagship Case 3: synonym `complete`
      const flagship3 = [
        'gantt',
        '  dateFormat YYYY-MM-DD',
        '  section Delivery',
        '  Build pipeline :complete, b1, 2026-06-01, 3d',
        '  Deploy service :b2, after b1, 2d',
      ].join('\n');
      const err3 = await captureParseError(flagship3);
      const diag3 = assertValidDiagnostic(err3.diagnostic, flagship3, 'flagship-3');
      expect(diag3.code).toBe('GANTT_INVALID_TASK_TAG');
      expect(diag3.line).toBe(4);
      expect(diag3.column).toBe(19);
      expect(diag3.suggestion).toBe('Build pipeline :done, b1, 2026-06-01, 3d');

      // Uppercase `DONE` with full fields -> valid Try; on 1st task without start date (`DONE, 3d`) -> MUST suppress Try!
      const upperTagValid = 'gantt\n  dateFormat YYYY-MM-DD\n  Build :DONE, b1, 2026-06-01, 3d';
      const utvErr = await captureParseError(upperTagValid);
      const utvDiag = assertValidDiagnostic(utvErr.diagnostic, upperTagValid, 'upper-tag-valid');
      expect(utvDiag.code).toBe('GANTT_INVALID_TASK_TAG');
      expect(utvDiag.suggestion).toBe('Build :done, b1, 2026-06-01, 3d');

      const upperTagFirstNoStart = 'gantt\n  dateFormat YYYY-MM-DD\n  Deploy :DONE, 3d';
      const utnErr = await captureParseError(upperTagFirstNoStart);
      const utnDiag = assertValidDiagnostic(
        utnErr.diagnostic,
        upperTagFirstNoStart,
        'upper-no-start'
      );
      expect(utnDiag.code).toBe('GANTT_INVALID_TASK_TAG');
      expect(utnDiag.suggestion).toBeUndefined();

      // Out-of-order tag (`d1, done, 2026-01-01, 3d` -> Try; `d1, done, 3d` -> MUST suppress Try!)
      const misorderedValid = 'gantt\n  dateFormat YYYY-MM-DD\n  Deploy :d1, done, 2026-01-01, 3d';
      const mvErr = await captureParseError(misorderedValid);
      const mvDiag = assertValidDiagnostic(mvErr.diagnostic, misorderedValid, 'misordered-valid');
      expect(mvDiag.code).toBe('GANTT_INVALID_TASK_TAG');
      expect(mvDiag.suggestion).toBe('Deploy :done, d1, 2026-01-01, 3d');

      const misorderedNoStart =
        'gantt\n  dateFormat YYYY-MM-DD\n  Prev :p1, 2026-01-01, 2d\n  Deploy :d1, done, 3d';
      const mnErr = await captureParseError(misorderedNoStart);
      const mnDiag = assertValidDiagnostic(
        mnErr.diagnostic,
        misorderedNoStart,
        'misordered-no-start'
      );
      expect(mnDiag.code).toBe('GANTT_INVALID_TASK_TAG');
      expect(mnDiag.suggestion).toBeUndefined();

      // Tag-only (`Compile :done`) & 1st-task-no-start (`Init :3d`) & comma-separated `after a1, b1`
      const tagOnly = 'gantt\n  dateFormat YYYY-MM-DD\n  Compile :done';
      const toErr = await captureParseError(tagOnly);
      const toDiag = assertValidDiagnostic(toErr.diagnostic, tagOnly, 'tag-only-diag');
      expect(toDiag.code).toBe('GANTT_TASK_METADATA_SYNTAX');
      expect(toDiag.suggestion).toBe('Compile :done, 2026-01-01, 3d');

      const firstNoStart = 'gantt\n  dateFormat YYYY-MM-DD\n  Init :3d';
      const fnErr = await captureParseError(firstNoStart);
      const fnDiag = assertValidDiagnostic(fnErr.diagnostic, firstNoStart, 'first-no-start-diag');
      expect(fnDiag.code).toBe('GANTT_TASK_METADATA_SYNTAX');
      expect(fnDiag.suggestion).toBe('Init :2026-01-01, 3d');

      const commaAfter = [
        'gantt',
        '  dateFormat YYYY-MM-DD',
        '  A :a1, 2026-01-01, 2d',
        '  B :b1, 2026-01-02, 2d',
        '  C :c1, after a1, b1, 3d',
      ].join('\n');
      const caErr = await captureParseError(commaAfter);
      const caDiag = assertValidDiagnostic(caErr.diagnostic, commaAfter, 'comma-after');
      expect(caDiag.code).toBe('GANTT_TASK_METADATA_SYNTAX');
      expect(caDiag.suggestion).toBe('C :c1, after a1 b1, 3d');
    });

    it('diagnoses GANTT_HEADER_SYNTAX, GANTT_DIRECTIVE_SYNTAX, GANTT_CLICK_SYNTAX, and GANTT_EXCLUDES_ALL_DATES', async () => {
      // Header syntax (`ganttDiagram`, `gantt;`, `gantt 甘特图`)
      for (const badHdr of [
        'ganttDiagram\n  dateFormat YYYY-MM-DD',
        'gantt;\n  dateFormat YYYY-MM-DD',
        'gantt 甘特图\n  dateFormat YYYY-MM-DD',
      ]) {
        const err = await captureParseError(badHdr);
        const diag = assertValidDiagnostic(err.diagnostic, badHdr, badHdr.split('\n')[0]);
        expect(diag.code).toBe('GANTT_HEADER_SYNTAX');
        expect(diag.line).toBe(1);
        expect(diag.suggestion).toBe('gantt');
      }

      // Directive colon (`section: Phase 1`, `dateFormat： YYYY-MM-DD`), typos (`exclude`, `weekend sunday`, `weekday mon`), unclosed `accDescr {`
      const dirCases: readonly { name: string; raw: string; expectedTry?: string }[] = [
        { name: 'section-colon', raw: 'gantt\n  section: Phase 1', expectedTry: 'section Phase 1' },
        {
          name: 'dateformat-fullwidth-colon',
          raw: 'gantt\n  dateFormat： YYYY-MM-DD',
          expectedTry: 'dateFormat YYYY-MM-DD',
        },
        {
          name: 'typo-exclude',
          raw: 'gantt\n  exclude weekends',
          expectedTry: 'excludes weekends',
        },
        { name: 'weekend-sunday', raw: 'gantt\n  weekend sunday', expectedTry: 'weekend saturday' },
        { name: 'weekday-mon', raw: 'gantt\n  weekday mon', expectedTry: 'weekday monday' },
        {
          name: 'unclosed-accdescr',
          raw: 'gantt\n  accDescr {\n    overview',
          expectedTry: '}',
        },
      ];
      for (const tc of dirCases) {
        const err = await captureParseError(tc.raw);
        const diag = assertValidDiagnostic(err.diagnostic, tc.raw, tc.name);
        expect(diag.code, `${tc.name} code`).toBe('GANTT_DIRECTIVE_SYNTAX');
        expect(diag.suggestion, `${tc.name} Try`).toBe(tc.expectedTry);
      }

      // Click syntax (bare `click a1` + next line, unquoted/single-quoted href, missing href, flowchart callback, trailing _blank, comma+space, unclosed href/call/args)
      const clickCases: readonly {
        name: string;
        raw: string;
        expectedLine: number;
        expectedTry?: string;
      }[] = [
        {
          name: 'bare-click-next-line',
          raw: 'gantt\n  click a1\n  Task A :a1, 2026-01-01, 2d',
          expectedLine: 2,
          expectedTry: undefined,
        },
        {
          name: 'unquoted-href',
          raw: 'gantt\n  Task A :a1, 2026-01-01, 2d\n  click a1 href https://example.com',
          expectedLine: 3,
          expectedTry: 'click a1 href "https://example.com"',
        },
        {
          name: 'single-quoted-href',
          raw: "gantt\n  Task A :a1, 2026-01-01, 2d\n  click a1 href 'https://example.com'",
          expectedLine: 3,
          expectedTry: 'click a1 href "https://example.com"',
        },
        {
          name: 'missing-href-kw',
          raw: 'gantt\n  Task A :a1, 2026-01-01, 2d\n  click a1 "https://example.com"',
          expectedLine: 3,
          expectedTry: 'click a1 href "https://example.com"',
        },
        {
          name: 'flowchart-callback',
          raw: 'gantt\n  Task A :a1, 2026-01-01, 2d\n  click a1 myCallback',
          expectedLine: 3,
          expectedTry: 'click a1 call myCallback()',
        },
        {
          name: 'trailing-blank',
          raw: 'gantt\n  Task A :a1, 2026-01-01, 2d\n  click a1 href "https://example.com" _blank',
          expectedLine: 3,
          expectedTry: 'click a1 href "https://example.com"',
        },
        {
          name: 'comma-space-ids',
          raw: 'gantt\n  Task A :a1, 2026-01-01, 2d\n  click a1, a2 href "https://example.com"',
          expectedLine: 3,
          expectedTry: 'click a1,a2 href "https://example.com"',
        },
        {
          name: 'unclosed-href-quote',
          raw: 'gantt\n  Task A :a1, 2026-01-01, 2d\n  click a1 href "https://example.com',
          expectedLine: 3,
          expectedTry: undefined,
        },
        {
          name: 'unclosed-call-args',
          raw: 'gantt\n  Task A :a1, 2026-01-01, 2d\n  click a1 call fn(1, 2',
          expectedLine: 3,
          expectedTry: undefined,
        },
      ];
      for (const tc of clickCases) {
        const err = await captureParseError(tc.raw);
        const diag = assertValidDiagnostic(err.diagnostic, tc.raw, tc.name);
        expect(diag.code, `${tc.name} code`).toBe('GANTT_CLICK_SYNTAX');
        expect(diag.line, `${tc.name} line`).toBe(tc.expectedLine);
        expect(diag.suggestion, `${tc.name} Try`).toBe(tc.expectedTry);
      }

      // GANTT_EXCLUDES_ALL_DATES
      const allExcl = [
        'gantt',
        '  dateFormat YYYY-MM-DD',
        '  excludes sunday monday tuesday wednesday thursday friday saturday',
        '  Blocked :b1, 2026-01-01, 3d',
      ].join('\n');
      const exErr = await captureParseError(allExcl);
      const exDiag = assertValidDiagnostic(exErr.diagnostic, allExcl, 'excludes-all');
      expect(exDiag.code).toBe('GANTT_EXCLUDES_ALL_DATES');
      expect(exDiag.line).toBe(4);
      expect(exDiag.suggestion).toBeUndefined();
    });

    it('applies audited zero-FP Gantt CJK full-width rules (preserving titles/sections/parens, HH:mm, accDescr ｝)', async () => {
      // Flagship Case 4: full-width `：` & `，` while preserving `（2026）` and `（一期）`
      const flagship4 = [
        'gantt',
        '  dateFormat YYYY-MM-DD',
        '  title 研发排期（2026）',
        '  section 架构设计',
        '  需求评审（一期） ：a1， 2026-07-01， 3d',
      ].join('\n');
      const err4 = await captureParseError(flagship4);
      const diag4 = assertValidDiagnostic(err4.diagnostic, flagship4, 'flagship-4');
      expect(diag4.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diag4.line).toBe(5);
      expect(diag4.column).toBe(12);
      expect(diag4.visualColumn).toBe(20);
      expect(diag4.suggestion).toBe('需求评审（一期） :a1, 2026-07-01, 3d');

      // ASCII `:` with full-width `，` -> Step 5 yields to Step 6 full-width punctuation
      const fullwidthCommaOnly = [
        'gantt',
        '  dateFormat YYYY-MM-DD',
        '  需求评审（一期） :a1， 2026-07-01， 3d',
      ].join('\n');
      const fwcErr = await captureParseError(fullwidthCommaOnly);
      const fwcDiag = assertValidDiagnostic(fwcErr.diagnostic, fullwidthCommaOnly, 'fw-comma-only');
      expect(fwcDiag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(fwcDiag.line).toBe(3);
      expect(fwcDiag.suggestion).toBe('需求评审（一期） :a1, 2026-07-01, 3d');

      // `dateFormat HH:mm` with CJK title containing `：` AND time `09：00，10：30`
      const hhmmCjk = ['gantt', '  dateFormat HH:mm', '  晨会：站会 ：m1，09：00，10：30'].join(
        '\n'
      );
      const hhErr = await captureParseError(hhmmCjk);
      const hhDiag = assertValidDiagnostic(hhErr.diagnostic, hhmmCjk, 'hhmm-cjk');
      expect(hhDiag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(hhDiag.suggestion).toBe('晨会：站会 :m1,09:00,10:30');

      // Full-width `accTitle ：标题` (previously skipped by hasFreeTextDeclarations!)
      const accTitleFw = 'gantt\n  accTitle ：研发排期\n  dateFormat YYYY-MM-DD';
      const atErr = await captureParseError(accTitleFw);
      const atDiag = assertValidDiagnostic(atErr.diagnostic, accTitleFw, 'acctitle-fw');
      expect(atDiag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(atDiag.suggestion).toBe('accTitle :研发排期');

      // Full-width closing `｝` inside `accDescr { ... ｝` far before EOF -> Step 7 yields to Step 8!
      const accDescrCloseFw = [
        'gantt',
        '  accDescr {',
        '    研发说明（第一版）',
        '  ｝',
        '  dateFormat YYYY-MM-DD',
        '  section Core',
        '  Task A :a1, 2026-01-01, 2d',
      ].join('\n');
      const acfErr = await captureParseError(accDescrCloseFw);
      const acfDiag = assertValidDiagnostic(
        acfErr.diagnostic,
        accDescrCloseFw,
        'accdescr-close-fw'
      );
      expect(acfDiag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(acfDiag.line).toBe(4);
      expect(acfDiag.suggestion).toBe('}');

      // Zero-FP: valid CJK title/section/task-name with `（...）` followed by unrelated error MUST NOT trigger full-width punctuation
      const cjkTitleThenErr = [
        'gantt',
        '  title 研发排期（2026）',
        '  section 架构设计（一期）',
        '  dateFormat YYYY-MM-DD',
        '  需求评审（一期） :a1, 2026-07-01, 3d',
        '  Build :complete, b1, 2026-07-04, 2d',
      ].join('\n');
      const zErr = await captureParseError(cjkTitleThenErr);
      const zDiag = assertValidDiagnostic(zErr.diagnostic, cjkTitleThenErr, 'cjk-zero-fp');
      expect(zDiag.code).toBe('GANTT_INVALID_TASK_TAG');
      expect(zDiag.line).toBe(6);
    });

    it('round-trips Try suggestions cleanly through mermaidAPI.parse across all PR #2I-2 detectors & all 4 Flagship fixtures', async () => {
      const roundTripCases: readonly { name: string; raw: string; expectedCode: string }[] = [
        {
          name: 'flagship-1-missing-colon',
          raw: '---\ndisplayMode: compact\n---\ngantt\n  %% Q2 Backend Roadmap\n  dateFormat YYYY-MM-DD\n  section Engineering\n  Design API 2026-04-01, 5d',
          expectedCode: 'GANTT_MISSING_COLON',
        },
        {
          name: 'flagship-2-invalid-date',
          raw: 'gantt\n  title Release Schedule\n  dateFormat YYYY-MM-DD\n  section QA\n  Integration tests :qa1, 2026-05-01, 4d\n  Security audit    :qa2, 15-05-2026, 3d',
          expectedCode: 'GANTT_INVALID_DATE',
        },
        {
          name: 'flagship-3-invalid-tag',
          raw: 'gantt\n  dateFormat YYYY-MM-DD\n  section Delivery\n  Build pipeline :complete, b1, 2026-06-01, 3d\n  Deploy service :b2, after b1, 2d',
          expectedCode: 'GANTT_INVALID_TASK_TAG',
        },
        {
          name: 'flagship-4-cjk-fullwidth',
          raw: 'gantt\n  dateFormat YYYY-MM-DD\n  title 研发排期（2026）\n  section 架构设计\n  需求评审（一期） ：a1， 2026-07-01， 3d',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
        },
        {
          name: 'empty-colon-task',
          raw: 'gantt\n  dateFormat YYYY-MM-DD\n  Design API :',
          expectedCode: 'GANTT_MISSING_COLON',
        },
        {
          name: 'trailing-semi-task',
          raw: 'gantt\n  dateFormat YYYY-MM-DD\n  Design API :a1, 2026-04-01, 5d;',
          expectedCode: 'GANTT_MISSING_COLON',
        },
        {
          name: 'milestone-missing-0d',
          raw: 'gantt\n  dateFormat YYYY-MM-DD\n  Launch :milestone, m1, 2026-01-10',
          expectedCode: 'GANTT_INVALID_DATE',
        },
        {
          name: 'id-no-start',
          raw: 'gantt\n  dateFormat YYYY-MM-DD\n  Step 1 :t1, 2026-01-01, 2d\n  Step 2 :t2, 3d',
          expectedCode: 'GANTT_INVALID_DATE',
        },
        {
          name: 'upper-after',
          raw: 'gantt\n  dateFormat YYYY-MM-DD\n  Step 1 :t1, 2026-01-01, 2d\n  Step 2 :t2, After t1, 3d',
          expectedCode: 'GANTT_INVALID_DATE',
        },
        {
          name: 'title-colon',
          raw: 'gantt\n  dateFormat YYYY-MM-DD\n  Init :i1, 2026-01-01, 2d\n  Phase 1: Auth :done, 3d',
          expectedCode: 'GANTT_INVALID_DATE',
        },
        {
          name: 'title-colon-4-fields',
          raw: 'gantt\n  dateFormat YYYY-MM-DD\n  Phase 1: Auth :done, a1, 2026-01-01, 3d',
          expectedCode: 'GANTT_TASK_METADATA_SYNTAX',
        },
        {
          name: 'misordered-tag',
          raw: 'gantt\n  dateFormat YYYY-MM-DD\n  Deploy :d1, done, 2026-01-01, 3d',
          expectedCode: 'GANTT_INVALID_TASK_TAG',
        },
        {
          name: 'comma-after-ids',
          raw: 'gantt\n  dateFormat YYYY-MM-DD\n  A :a1, 2026-01-01, 2d\n  B :b1, 2026-01-02, 2d\n  C :c1, after a1, b1, 3d',
          expectedCode: 'GANTT_TASK_METADATA_SYNTAX',
        },
        {
          name: 'header-ganttdiagram',
          raw: 'ganttDiagram\n  dateFormat YYYY-MM-DD\n  A :a1, 2026-01-01, 2d',
          expectedCode: 'GANTT_HEADER_SYNTAX',
        },
        {
          name: 'section-colon',
          raw: 'gantt\n  section: Phase 1\n  A :a1, 2026-01-01, 2d',
          expectedCode: 'GANTT_DIRECTIVE_SYNTAX',
        },
        {
          name: 'weekend-sunday',
          raw: 'gantt\n  weekend sunday\n  dateFormat YYYY-MM-DD\n  A :a1, 2026-01-01, 2d',
          expectedCode: 'GANTT_DIRECTIVE_SYNTAX',
        },
        {
          name: 'click-unquoted-href',
          raw: 'gantt\n  dateFormat YYYY-MM-DD\n  A :a1, 2026-01-01, 2d\n  click a1 href https://example.com',
          expectedCode: 'GANTT_CLICK_SYNTAX',
        },
        {
          name: 'click-flowchart-callback',
          raw: 'gantt\n  dateFormat YYYY-MM-DD\n  A :a1, 2026-01-01, 2d\n  click a1 myFn',
          expectedCode: 'GANTT_CLICK_SYNTAX',
        },
        {
          name: 'hhmm-cjk-fullwidth',
          raw: 'gantt\n  dateFormat HH:mm\n  晨会：站会 ：m1，09：00，10：30',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
        },
      ];

      for (const tc of roundTripCases) {
        const err = await captureParseError(tc.raw);
        const diag = assertValidDiagnostic(err.diagnostic, tc.raw, tc.name);
        expect(diag.code, `${tc.name} code`).toBe(tc.expectedCode);
        expect(diag.suggestion, `${tc.name} Try`).toBeDefined();

        const lines = tc.raw.split('\n');
        const origLine = lines[diag.line - 1];
        const indent = origLine.slice(0, origLine.length - origLine.trimStart().length);
        lines[diag.line - 1] = `${indent}${diag.suggestion!}`;
        const patched = lines.join('\n');
        const parsed = await mermaidAPI.parse(patched);
        expect(parsed.diagramType, `${tc.name} round-trip`).toBe('gantt');
      }
    });

    it('avoids false positives on Weekend/Include/Exclude task names and closed duplicate click clauses, and stays strictly O(N) on 50KB adversarial inputs', async () => {
      // Zero-FP: task names starting with `Weekend`/`Include`/`Exclude`/`Weekday` MUST NOT trigger GANTT_DIRECTIVE_SYNTAX
      const taskKeywordCases: readonly { name: string; raw: string; expectedTry: string }[] = [
        {
          name: 'weekend-task-trailing-semi',
          raw: 'gantt\n  dateFormat YYYY-MM-DD\n  Weekend deploy :a1, 2026-01-01, 2d;',
          expectedTry: 'Weekend deploy :a1, 2026-01-01, 2d',
        },
        {
          name: 'include-task-trailing-semi',
          raw: 'gantt\n  dateFormat YYYY-MM-DD\n  Include tests :a1, 2026-01-01, 2d;',
          expectedTry: 'Include tests :a1, 2026-01-01, 2d',
        },
        {
          name: 'weekend-task-missing-colon',
          raw: 'gantt\n  dateFormat YYYY-MM-DD\n  Weekend deploy 2026-01-01, 2d',
          expectedTry: 'Weekend deploy :2026-01-01, 2d',
        },
        {
          name: 'exclude-task-missing-colon',
          raw: 'gantt\n  dateFormat YYYY-MM-DD\n  Exclude legacy 2026-01-01, 2d',
          expectedTry: 'Exclude legacy :2026-01-01, 2d',
        },
      ];
      for (const tc of taskKeywordCases) {
        const err = await captureParseError(tc.raw);
        const diag = assertValidDiagnostic(err.diagnostic, tc.raw, tc.name);
        expect(diag.code, `${tc.name} code`).toBe('GANTT_MISSING_COLON');
        expect(diag.suggestion, `${tc.name} Try`).toBe(tc.expectedTry);
      }

      // Zero-FP: closed duplicate `href` MUST NOT claim unclosed quote; bare `click a1, a2` suppresses incomplete Try
      const dupHref =
        'gantt\n  dateFormat YYYY-MM-DD\n  Task A :a1, 2026-01-01, 2d\n  click a1 href "https://a.com" href "https://b.com"';
      const dhErr = await captureParseError(dupHref);
      const dhDiag = assertValidDiagnostic(dhErr.diagnostic, dupHref, 'dup-href');
      expect(dhDiag.code).toBe('GANTT_CLICK_SYNTAX');
      expect(dhDiag.hint).not.toContain('Unclosed');

      const bareMultiClick = 'gantt\n  dateFormat YYYY-MM-DD\n  click a1, a2';
      const bmErr = await captureParseError(bareMultiClick);
      const bmDiag = assertValidDiagnostic(bmErr.diagnostic, bareMultiClick, 'bare-multi-click');
      expect(bmDiag.code).toBe('GANTT_CLICK_SYNTAX');
      expect(bmDiag.suggestion).toBeUndefined();

      // Strictly O(N) (< 250ms each) on all 4 50KB adversarial inputs
      const adversarialInputs = [
        `gantt\n  dateFormat YYYY-MM-DD\n  任务${'：'.repeat(50_000)}`,
        `gantt\n  dateFormat YYYY-MM-DD\n  ${' '.repeat(50_000)}x`,
        `gantt\n  dateFormat YYYY-MM-DD\n  Task ${'after a '.repeat(6_000)}`,
        `gantt\n  dateFormat YYYY-MM-DD\n  ${'done, '.repeat(8_000)}`,
      ];
      for (const payload of adversarialInputs) {
        expect(payload.length).toBeGreaterThan(45_000);
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error('Parse error on line 3'), payload, {
          diagramType: 'gantt',
        });
        const elapsed = performance.now() - t0;
        expect(diag.line).toBe(3);
        expect(elapsed).toBeLessThan(250);
      }
    });
  });
});
