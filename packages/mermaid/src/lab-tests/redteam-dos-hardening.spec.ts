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
});
