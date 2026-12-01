// cspell:ignore fullwidth redteam
import { describe, it, expect } from 'vitest';
import { buildErrorDiagnostic } from '../errorDiagnostics.js';

describe('Red-Team Audit P0/P1/P2 DoS & Memory Hardening Regressions', () => {
  it('P0-2: prevents O(N^2) and YAML-amplified full-document rescan hang in Kanban scanKanbanLineForFullwidth (< 150ms)', () => {
    const plainFlood = `kanban\n  col\n    a[ok] extra\n${'    t＠{a: 1}\n'.repeat(3_500)}`;
    const t0 = performance.now();
    const d0 = buildErrorDiagnostic(new Error('Parse error on line 3'), plainFlood, {
      diagramType: 'kanban',
    });
    const elapsed0 = performance.now() - t0;
    expect(d0.line).toBe(3);
    expect(elapsed0).toBeLessThan(150);

    const yamlAmplified =
      'kanban\n  col\n' +
      '    y@{a: 1}\n'.repeat(250) +
      '    a[ok] extra\n' +
      '    t＠{a: 1}\n'.repeat(3_000);
    const t1 = performance.now();
    const d1 = buildErrorDiagnostic(new Error('Parse error on line 253'), yamlAmplified, {
      diagramType: 'kanban',
    });
    const elapsed1 = performance.now() - t1;
    expect(d1.line).toBe(253);
    expect(elapsed1).toBeLessThan(150);
  });

  it('P1-1: prevents O(L^2) ReDoS in stateDiagram deriveStateAliasId (< 150ms)', () => {
    const stateReDos = `stateDiagram-v2\n  state "a${'_'.repeat(45_000)}b"\n  a --> b`;
    const t0 = performance.now();
    const d0 = buildErrorDiagnostic(new Error('Parse error on line 2'), stateReDos, {
      diagramType: 'stateDiagram-v2',
    });
    const elapsed0 = performance.now() - t0;
    expect(d0.code).toBe('STATE_ALIAS_SYNTAX');
    expect(d0.line).toBe(2);
    expect(elapsed0).toBeLessThan(150);
  });

  it('P1-2: prevents O(L^2) quadratic space-trim rescans in classDiagram findClassInvalidArrow (< 300ms)', () => {
    const emptyPipe = `classDiagram\n${' '.repeat(80_000)}A ${'-->|| '.repeat(24_000)}B${' '.repeat(80_000)}`;
    const t0 = performance.now();
    const d0 = buildErrorDiagnostic(new Error('Parse error on line 2'), emptyPipe, {
      diagramType: 'class',
      cleanedText: emptyPipe,
    });
    const elapsed0 = performance.now() - t0;
    expect(d0.line).toBe(2);
    expect(elapsed0).toBeLessThan(300);

    const inlineOpen = `classDiagram\nA --${' '.repeat(80_000)}${'--> '.repeat(24_000)}B`;
    const t1 = performance.now();
    const d1 = buildErrorDiagnostic(new Error('Parse error on line 2'), inlineOpen, {
      diagramType: 'class',
      cleanedText: inlineOpen,
    });
    const elapsed1 = performance.now() - t1;
    expect(d1.line).toBe(2);
    expect(elapsed1).toBeLessThan(300);

    // Unicode whitespace bypass probes (NBSP `\u00a0` and Form-Feed `\f` match String.prototype.trim())
    const nbspPipe = `classDiagram\n${' '.repeat(80_000)}A ${'-->|\u00a0| '.repeat(24_000)}B${' '.repeat(80_000)}`;
    const t2 = performance.now();
    const d2 = buildErrorDiagnostic(new Error('Parse error on line 2'), nbspPipe, {
      diagramType: 'class',
      cleanedText: nbspPipe,
    });
    const elapsed2 = performance.now() - t2;
    expect(d2.line).toBe(2);
    expect(elapsed2).toBeLessThan(300);

    const formFeedPipe = `classDiagram\n${' '.repeat(80_000)}A ${'-->|\f| '.repeat(24_000)}B${' '.repeat(80_000)}`;
    const t3 = performance.now();
    const d3 = buildErrorDiagnostic(new Error('Parse error on line 2'), formFeedPipe, {
      diagramType: 'class',
      cleanedText: formFeedPipe,
    });
    const elapsed3 = performance.now() - t3;
    expect(d3.line).toBe(2);
    expect(elapsed3).toBeLessThan(300);

    const nbspInline = `classDiagram\n${'\u00a0'.repeat(80_000)} -- x${' --- '.repeat(24_000)} B`;
    const t4 = performance.now();
    const d4 = buildErrorDiagnostic(new Error('Parse error on line 2'), nbspInline, {
      diagramType: 'class',
      cleanedText: nbspInline,
    });
    const elapsed4 = performance.now() - t4;
    expect(d4.line).toBe(2);
    expect(elapsed4).toBeLessThan(300);
  });
});
