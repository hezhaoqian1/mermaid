// cspell:ignore fullwidth redteam acctitle
import { describe, it, expect } from 'vitest';
import {
  attachFrontmatterYamlDiagnostic,
  buildErrorDiagnostic,
  type DiagnosticError,
} from '../errorDiagnostics.js';
import { wrapErrorMessage } from '../diagrams/error/errorRenderer.js';

describe('Red-Team Audit P0/P1/P2 DoS & Memory Hardening Regressions', () => {
  it('P0-1: prevents O(N^2) full-document rescan hang in Packet scanPacketLineForFullwidth (< 150ms)', () => {
    const blockFlood = `packet\nfoo\n${'+8："a"\n'.repeat(6_000)}`;
    const t0 = performance.now();
    const d0 = buildErrorDiagnostic(new Error('Parse error on line 2'), blockFlood, {
      diagramType: 'packet',
    });
    const elapsed0 = performance.now() - t0;
    expect(d0.line).toBe(2);
    expect(elapsed0).toBeLessThan(150);

    const accFlood = `packet\nfoo\n${'accTitle：a\n'.repeat(4_000)}`;
    const t1 = performance.now();
    const d1 = buildErrorDiagnostic(new Error('Parse error on line 2'), accFlood, {
      diagramType: 'packet',
    });
    const elapsed1 = performance.now() - t1;
    expect(d1.line).toBe(2);
    expect(elapsed1).toBeLessThan(150);
  });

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

  it('P2-1: enforces MAX_DIAGNOSTIC_RAW_TEXT_LENGTH in attachFrontmatterYamlDiagnostic, bounds huge sourceLine/pointer/formatted, preserves UTF-16 surrogate pairs, and short-circuits errorRenderer wrapping', () => {
    // 1. 1MB frontmatter bypass must be bounded cleanly (< 100ms, no 12MB allocation!)
    const hugeFm = `---\ntitle: ${'中'.repeat(1_000_000)}\n---\nflowchart TD\nA-->B`;
    const t0 = performance.now();
    const fmErr = attachFrontmatterYamlDiagnostic(
      new Error('bad indentation') as DiagnosticError,
      hugeFm,
      2,
      1_000_008
    );
    const elapsed0 = performance.now() - t0;
    expect(fmErr.diagnostic).toBeDefined();
    expect(fmErr.diagnostic!.sourceLine.length).toBeLessThanOrEqual(4_200);
    expect(fmErr.diagnostic!.pointer.length).toBeLessThanOrEqual(8_400);
    expect(fmErr.diagnostic!.formatted.length).toBeLessThanOrEqual(16_000);
    expect(elapsed0).toBeLessThan(100);

    // 2. 490KB single-line CJK error at col 490,002 must bound sourceLine AND 980KB pointer blowup
    const hugeSingleLine = `flowchart TD\n  ${'中'.repeat(490_000)}`;
    const cjkErr = Object.assign(new Error('Parse error on line 2'), {
      hash: { loc: { first_line: 2, last_line: 2, first_column: 490_001, last_column: 490_002 } },
    });
    const t1 = performance.now();
    const d1 = buildErrorDiagnostic(cjkErr, hugeSingleLine, {
      diagramType: 'flowchart',
    });
    const elapsed1 = performance.now() - t1;
    expect(d1.line).toBe(2);
    expect(d1.column).toBe(490_002);
    expect(d1.sourceLine.length).toBeLessThanOrEqual(4_200);
    expect(d1.pointer.length).toBeLessThanOrEqual(8_400);
    expect(d1.formatted.length).toBeLessThanOrEqual(16_000);
    expect(elapsed1).toBeLessThan(1_000);

    // 3. Windowing around an Astral-plane emoji line must never split UTF-16 surrogate pairs
    const emojiLine = `flowchart TD\n  ${'😀'.repeat(25_000)}`;
    const emojiErr = Object.assign(new Error('Parse error on line 2'), {
      hash: { loc: { first_line: 2, last_line: 2, first_column: 10_001, last_column: 10_002 } },
    });
    const dEmoji = buildErrorDiagnostic(emojiErr, emojiLine, { diagramType: 'flowchart' });
    expect(dEmoji.column).toBe(10_002);
    let loneSurrogates = 0;
    for (let i = 0; i < dEmoji.sourceLine.length; i++) {
      const code = dEmoji.sourceLine.charCodeAt(i);
      if (code >= 0xd800 && code <= 0xdbff) {
        const next = i + 1 < dEmoji.sourceLine.length ? dEmoji.sourceLine.charCodeAt(i + 1) : 0;
        if (next >= 0xdc00 && next <= 0xdfff) {
          i++;
        } else {
          loneSurrogates++;
        }
      } else if (code >= 0xdc00 && code <= 0xdfff) {
        loneSurrogates++;
      }
    }
    expect(loneSurrogates).toBe(0);

    // 4. 490KB message in errorRenderer wrapErrorMessage must short-circuit past MAX_LINES (< 30ms)
    const hugeMsg = 'a '.repeat(245_000);
    const t2 = performance.now();
    const wrapped = wrapErrorMessage(hugeMsg);
    const elapsed2 = performance.now() - t2;
    expect(wrapped).toHaveLength(4);
    expect(wrapped[3].endsWith('...')).toBe(true);
    expect(elapsed2).toBeLessThan(30);
  });
});
