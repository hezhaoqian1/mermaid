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
      expect(dateDiag.column).toBe(11);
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
});
