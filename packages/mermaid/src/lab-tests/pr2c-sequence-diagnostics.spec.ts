// cspell:ignore fullwidth
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import type { DiagnosticError, MermaidErrorDiagnostic } from '../errorDiagnostics.js';
import { buildErrorDiagnostic } from '../errorDiagnostics.js';
import { mermaidAPI } from '../mermaidAPI.js';

interface JisonHashLike {
  text?: unknown;
  token?: unknown;
  line?: unknown;
  loc?: {
    first_line?: unknown;
    last_line?: unknown;
    first_column?: unknown;
    last_column?: unknown;
  };
  expected?: unknown;
}

type JisonDiagnosticError = DiagnosticError & {
  str?: unknown;
  hash?: JisonHashLike;
};

async function captureParseError(input: string): Promise<JisonDiagnosticError> {
  try {
    await mermaidAPI.parse(input);
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(TypeError);
    return error as JisonDiagnosticError;
  }
  throw new Error(`Expected mermaidAPI.parse() to reject for input:\n${input}`);
}

function assertValidDiagnostic(
  diag: MermaidErrorDiagnostic | undefined,
  rawInput: string,
  contextId: string
): MermaidErrorDiagnostic {
  expect(diag, `Expected diagnostic object on error for ${contextId}`).toBeDefined();
  const resolved = diag!;
  const rawLines = rawInput.replace(/\r\n?/g, '\n').split('\n');

  expect(resolved.line, `Invalid line for ${contextId}`).toBeGreaterThanOrEqual(1);
  expect(resolved.line, `Line out of range for ${contextId}`).toBeLessThanOrEqual(rawLines.length);
  expect(resolved.column, `Invalid column for ${contextId}`).toBeGreaterThanOrEqual(1);
  expect(resolved.visualColumn, `Invalid visualColumn for ${contextId}`).toBeGreaterThanOrEqual(
    resolved.column
  );
  expect(resolved.sourceLine, `sourceLine mismatch for ${contextId}`).toBe(
    rawLines[resolved.line - 1]
  );

  expect(resolved.pointer, `Missing caret in pointer for ${contextId}`).toContain('^');
  expect(resolved.pointer.indexOf('^'), `Pointer visual alignment mismatch for ${contextId}`).toBe(
    resolved.visualColumn - 1
  );
  expect(resolved.pointer).toMatch(/^\s*\^[\^~]*$/);

  expect(resolved.formatted).toContain(String(resolved.line));
  expect(resolved.formatted).toContain(resolved.sourceLine);
  expect(resolved.formatted).toContain('^');
  expect(resolved.formatted).not.toContain('[object Object]');
  expect(resolved.message).not.toContain('[object Object]');

  return resolved;
}

describe('PR #2C Sequence Diagram Diagnostics Suite', () => {
  beforeAll(() => {
    addDiagrams();
  });

  afterAll(() => {
    mermaidAPI.globalReset();
  });

  beforeEach(() => {
    document.body.innerHTML = '';
    mermaidAPI.initialize({
      securityLevel: 'strict',
      logLevel: 'fatal',
      suppressErrorRendering: false,
    });
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  describe('1. SEQ_DEACTIVATE_INACTIVE (err-13)', () => {
    it('reports exact line and column for deactivate on an inactive participant instead of hardcoded 1:1', async () => {
      const input = [
        'sequenceDiagram',
        '  participant Alice',
        '  participant Bob',
        '  deactivate Bob',
      ].join('\n');

      const err = await captureParseError(input);
      expect(err.message).toContain('Trying to inactivate an inactive participant (Bob)');

      const diag = assertValidDiagnostic(err.diagnostic, input, 'err-13-deactivate');
      expect(diag.code).toBe('SEQ_DEACTIVATE_INACTIVE');
      expect(diag.line).toBe(4);
      expect(diag.column).toBe(3);
      expect(diag.sourceLine).toBe('  deactivate Bob');
      expect(diag.hint).toMatch(/activate\s+bob/i);
      expect(diag.hint).toMatch(/line\s+4|before/i);
      expect(diag.formatted).toContain(diag.hint!);
    });

    it('shifts SEQ_DEACTIVATE_INACTIVE diagnostic line accurately across YAML frontmatter and %% comments', async () => {
      const input = [
        '---',
        'title: Auth Flow',
        '---',
        '%% comment line 4',
        'sequenceDiagram',
        '  participant Alice',
        '  participant Bob',
        '  deactivate Bob',
      ].join('\n');

      const err = await captureParseError(input);
      expect(err.message).toContain('Trying to inactivate an inactive participant (Bob)');

      const diag = assertValidDiagnostic(err.diagnostic, input, 'err-13-deactivate-shifted');
      expect(diag.code).toBe('SEQ_DEACTIVATE_INACTIVE');
      expect(diag.line).toBe(8);
      expect(diag.column).toBe(3);
      expect(diag.sourceLine).toBe('  deactivate Bob');
      expect(diag.hint).toMatch(/activate\s+bob/i);
    });

    it('reports real line for shorthand - deactivation on an inactive participant', async () => {
      const input = [
        'sequenceDiagram',
        '  participant Alice',
        '  participant Bob',
        '  Bob-->>-Alice: Reply',
      ].join('\n');

      const err = await captureParseError(input);
      expect(err.message).toContain('Trying to inactivate an inactive participant (Bob)');

      const diag = assertValidDiagnostic(err.diagnostic, input, 'err-13-shorthand-deactivate');
      expect(diag.code).toBe('SEQ_DEACTIVATE_INACTIVE');
      expect(diag.line).toBe(4);
      expect(diag.sourceLine).toBe('  Bob-->>-Alice: Reply');
      expect(diag.hint).toMatch(/activate\s+bob/i);
    });
  });

  describe('2. SEQ_MISSING_COLON (err-14) & Zero-False-Positive Chinese Aliases', () => {
    it('diagnoses missing colon in sequence messages with concrete Alice->>Bob: Hello there hint', async () => {
      const input = ['sequenceDiagram', '  Alice->>Bob Hello there'].join('\n');

      const err = await captureParseError(input);
      const diag = assertValidDiagnostic(err.diagnostic, input, 'err-14-missing-colon');

      expect(diag.code).toBe('SEQ_MISSING_COLON');
      expect(diag.line).toBe(2);
      expect(diag.sourceLine).toBe('  Alice->>Bob Hello there');
      expect(diag.hint).toContain('Alice->>Bob: Hello there');
      expect(diag.suggestion).toBe('Alice->>Bob: Hello there');
      expect(diag.formatted).toContain(diag.hint!);
      expect(diag.formatted).toContain('Try:');
      expect(diag.formatted).toContain('Alice->>Bob: Hello there');
    });

    it('does not falsely flag valid Chinese parentheses in participant aliases when a later message lacks a colon', async () => {
      const input = ['sequenceDiagram', '  participant A as 用户（甲）', '  A->>B 缺冒号'].join(
        '\n'
      );

      const err = await captureParseError(input);
      const diag = assertValidDiagnostic(err.diagnostic, input, 'err-14-cjk-alias-no-fp');

      expect(diag.line).toBe(3);
      expect(diag.sourceLine).toBe('  A->>B 缺冒号');
      expect(diag.code).toBe('SEQ_MISSING_COLON');
      expect(diag.code).not.toBe('FULLWIDTH_PUNCTUATION');
    });

    it('does not falsely blame participant aliases containing arrows as SEQ_MISSING_COLON', async () => {
      const input = [
        'sequenceDiagram',
        '  participant A as Client->Server',
        '  Note right of Alice',
      ].join('\n');

      const err = await captureParseError(input);
      const diag = assertValidDiagnostic(err.diagnostic, input, 'err-14-arrow-alias-no-fp');

      expect(diag.line).toBe(3);
      expect(diag.sourceLine).toBe('  Note right of Alice');
      expect(diag.code).not.toBe('SEQ_MISSING_COLON');
    });
  });

  describe('3. SEQ_CREATE_DESTROY_MISMATCH (err-15a & err-15b)', () => {
    it('names the created participant Bob (never "undefined") and points to exact line 4', async () => {
      const input = [
        'sequenceDiagram',
        '  participant Alice',
        '  create participant Bob',
        '  Alice->>Charlie: Wrong target',
      ].join('\n');

      const err = await captureParseError(input);
      expect(err.message).toContain('Bob');
      expect(err.message).not.toContain('undefined');

      const diag = assertValidDiagnostic(err.diagnostic, input, 'err-15a-create-mismatch');
      expect(diag.code).toBe('SEQ_CREATE_DESTROY_MISMATCH');
      expect(diag.line).toBe(4);
      expect(diag.sourceLine).toBe('  Alice->>Charlie: Wrong target');
      expect(diag.hint).toContain('Bob');
      expect(diag.message).not.toContain('undefined');
      expect(diag.formatted).not.toContain('undefined');
    });

    it('names the destroyed participant Bob (never "undefined") and points to exact line 4', async () => {
      const input = [
        'sequenceDiagram',
        '  participant Alice',
        '  destroy Bob',
        '  Alice->>Charlie: Wrong target',
      ].join('\n');

      const err = await captureParseError(input);
      expect(err.message).toContain('Bob');
      expect(err.message).not.toContain('undefined');

      const diag = assertValidDiagnostic(err.diagnostic, input, 'err-15b-destroy-mismatch');
      expect(diag.code).toBe('SEQ_CREATE_DESTROY_MISMATCH');
      expect(diag.line).toBe(4);
      expect(diag.sourceLine).toBe('  Alice->>Charlie: Wrong target');
      expect(diag.hint).toContain('Bob');
      expect(diag.message).not.toContain('undefined');
      expect(diag.formatted).not.toContain('undefined');
    });

    it('reports exact line 3 on duplicate create participant while preserving native duplicate-actor message', async () => {
      const input = [
        'sequenceDiagram',
        '  participant Bob',
        '  create participant Bob',
        '  Alice->>Bob: Hi',
      ].join('\n');

      const err = await captureParseError(input);
      expect(err.message).toContain('It is not possible to have actors with the same id');

      const diag = assertValidDiagnostic(err.diagnostic, input, 'err-15-duplicate-create-line3');
      expect(diag.line).toBe(3);
      expect(diag.sourceLine).toBe('  create participant Bob');
    });
  });

  describe('4. SEQ_UNCLOSED_BLOCK (err-16: loop, alt, opt)', () => {
    const unclosedBlocks: readonly {
      name: string;
      keyword: string;
      input: string;
      expectedLines: readonly number[];
    }[] = [
      {
        name: 'unclosed-loop',
        keyword: 'loop',
        input: ['sequenceDiagram', '  loop Every 5s', '    Alice->>Bob: Heartbeat'].join('\n'),
        expectedLines: [2, 3],
      },
      {
        name: 'unclosed-alt',
        keyword: 'alt',
        input: [
          'sequenceDiagram',
          '  alt Success',
          '    Alice->>Bob: OK',
          '  else Failure',
          '    Alice->>Bob: Retry',
        ].join('\n'),
        expectedLines: [2, 5],
      },
      {
        name: 'unclosed-opt',
        keyword: 'opt',
        input: ['sequenceDiagram', '  opt Cache hit', '    Alice->>Bob: Fast path'].join('\n'),
        expectedLines: [2, 3],
      },
    ];

    for (const block of unclosedBlocks) {
      it(`reports SEQ_UNCLOSED_BLOCK naming opening line 2 and 'end' for ${block.name}`, async () => {
        const err = await captureParseError(block.input);
        const diag = assertValidDiagnostic(err.diagnostic, block.input, block.name);

        expect(diag.code).toBe('SEQ_UNCLOSED_BLOCK');
        expect(block.expectedLines.includes(diag.line)).toBe(true);
        expect(diag.hint).toMatch(/line\s+2/i);
        expect(diag.hint).toMatch(/\bend\b/i);
        expect(diag.hint?.toLowerCase()).toContain(block.keyword);
        expect(diag.suggestion).toBe('end');
        expect(diag.formatted).toContain(diag.hint!);
        expect(diag.formatted).toContain('Try:');
      });
    }

    it('does not emit SEQ_UNCLOSED_BLOCK for hyphenated box-* actors or end lines with inline %% comments', async () => {
      const hyphenActor = [
        'sequenceDiagram',
        '  box-1->>Alice: Hello',
        '  Note right of Alice',
      ].join('\n');
      const hyphenErr = await captureParseError(hyphenActor);
      const hyphenDiag = assertValidDiagnostic(
        hyphenErr.diagnostic,
        hyphenActor,
        'err-16-hyphen-box-actor-no-fp'
      );
      expect(hyphenDiag.line).toBe(2);
      expect(hyphenDiag.code).not.toBe('SEQ_UNCLOSED_BLOCK');

      const inlineCommentEnd = [
        'sequenceDiagram',
        '  loop Every 5s',
        '    Alice->>Bob: Ping',
        '  end %% close loop',
        '  Note right of Alice',
      ].join('\n');
      const endErr = await captureParseError(inlineCommentEnd);
      const endDiag = assertValidDiagnostic(
        endErr.diagnostic,
        inlineCommentEnd,
        'err-16-end-inline-comment-no-fp'
      );
      expect(endDiag.line).toBe(5);
      expect(endDiag.code).not.toBe('SEQ_UNCLOSED_BLOCK');
    });
  });

  describe('5. Chinese Full-Width Colon in Sequence Diagrams (D-014)', () => {
    it('pinpoints full-width colon in Alice->>Bob：你好 with English multi-line hint and copy-pastable suggestion', async () => {
      const input = ['sequenceDiagram', '  Alice->>Bob：你好'].join('\n');
      const err = await captureParseError(input);
      const diag = assertValidDiagnostic(err.diagnostic, input, 'seq-fullwidth-colon-ascii-actors');

      expect(diag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diag.line).toBe(2);
      expect(diag.column).toBe(14);
      expect(diag.visualColumn).toBe(14);
      expect(diag.pointer.indexOf('^')).toBe(13);
      expect(diag.hint).toContain("line 2, col 14: full-width '：' -> use ':'");
      expect(diag.hint).not.toMatch(/第\s*\d+\s*行第\s*\d+\s*列/);
      expect(diag.suggestion).toBe('Alice->>Bob:你好');
      expect(diag.formatted).toContain('Try:');
      expect(diag.formatted).toContain('Alice->>Bob:你好');
    });

    it('aligns CJK visual-width caret accurately on 用户->>系统：提交订单 with copy-pastable suggestion', async () => {
      const input = ['sequenceDiagram', '  用户->>系统：提交订单'].join('\n');
      const err = await captureParseError(input);
      const diag = assertValidDiagnostic(err.diagnostic, input, 'seq-fullwidth-colon-cjk-actors');

      expect(diag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diag.line).toBe(2);
      expect(diag.column).toBe(10);
      expect(diag.visualColumn).toBe(14);
      expect(diag.pointer.indexOf('^')).toBe(13);
      expect(diag.hint).toContain("line 2, col 10: full-width '：' -> use ':'");
      expect(diag.hint).not.toMatch(/第\s*\d+\s*行第\s*\d+\s*列/);
      expect(diag.suggestion).toBe('用户->>系统:提交订单');
      expect(diag.formatted).toContain('Try:');
      expect(diag.formatted).toContain('用户->>系统:提交订单');
    });

    it('ignores valid Chinese labels in loop/create headers while catching full-width colon after hyphenated actors', async () => {
      const loopChinese = [
        'sequenceDiagram',
        '  loop 重试（最多3次）',
        '    Alice->>Bob 缺冒号',
        '  end',
      ].join('\n');
      const loopErr = await captureParseError(loopChinese);
      const loopDiag = assertValidDiagnostic(loopErr.diagnostic, loopChinese, 'seq-loop-cjk-no-fp');
      expect(loopDiag.line).toBe(3);
      expect(loopDiag.sourceLine).toBe('    Alice->>Bob 缺冒号');
      expect(loopDiag.code).toBe('SEQ_MISSING_COLON');
      expect(loopDiag.code).not.toBe('FULLWIDTH_PUNCTUATION');

      const createChinese = [
        'sequenceDiagram',
        '  create participant B as 用户（乙）',
        '  Alice->>B 缺冒号',
      ].join('\n');
      const createErr = await captureParseError(createChinese);
      const createDiag = assertValidDiagnostic(
        createErr.diagnostic,
        createChinese,
        'seq-create-cjk-no-fp'
      );
      expect(createDiag.line).toBe(3);
      expect(createDiag.sourceLine).toBe('  Alice->>B 缺冒号');
      expect(createDiag.code).toBe('SEQ_MISSING_COLON');
      expect(createDiag.code).not.toBe('FULLWIDTH_PUNCTUATION');

      const hyphenColon = ['sequenceDiagram', '  actor-1->>Bob：你好'].join('\n');
      const hyphenErr = await captureParseError(hyphenColon);
      const hyphenDiag = assertValidDiagnostic(
        hyphenErr.diagnostic,
        hyphenColon,
        'seq-hyphen-actor-fullwidth-colon'
      );
      expect(hyphenDiag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(hyphenDiag.line).toBe(2);
      expect(hyphenDiag.column).toBe(16);
      expect(hyphenDiag.visualColumn).toBe(16);
      expect(hyphenDiag.pointer.indexOf('^')).toBe(15);
      expect(hyphenDiag.hint).toContain("line 2, col 16: full-width '：' -> use ':'");
      expect(hyphenDiag.hint).not.toMatch(/第\s*\d+\s*行第\s*\d+\s*列/);
      expect(hyphenDiag.suggestion).toBe('actor-1->>Bob:你好');
      expect(hyphenDiag.formatted).toContain('Try:');
      expect(hyphenDiag.formatted).toContain('actor-1->>Bob:你好');
    });
  });

  describe('6. Downstream D-011 Contract Lock & 50KB Sequence O(N) DoS Budget', () => {
    it('keeps Jison Sequence error.message, error.str, and error.hash byte-identical across bare vs frontmatter', async () => {
      const bareInput = ['sequenceDiagram', '  Alice->>Bob Hello there'].join('\n');
      const fmInput = [
        '---',
        'title: Seq Lock',
        '---',
        'sequenceDiagram',
        '  Alice->>Bob Hello there',
      ].join('\n');

      const bareErr = await captureParseError(bareInput);
      const fmErr = await captureParseError(fmInput);

      expect(bareErr.message).toMatch(/^Parse error on line 2:/);
      expect(fmErr.message).toBe(bareErr.message);
      expect(fmErr.str).toBe(bareErr.str);
      expect(fmErr.hash).toEqual(bareErr.hash);

      expect(bareErr.hash).toBeDefined();
      expect(typeof bareErr.hash!.text).toBe('string');
      expect(typeof bareErr.hash!.token).toBe('string');
      expect(typeof bareErr.hash!.line).toBe('number');
      expect(Array.isArray(bareErr.hash!.expected)).toBe(true);
      expect(bareErr.hash!.loc).toBeDefined();
      expect(typeof bareErr.hash!.loc!.first_line).toBe('number');
      expect(typeof bareErr.hash!.loc!.first_column).toBe('number');

      expect(bareErr.diagnostic?.code).toBe('SEQ_MISSING_COLON');
      expect(bareErr.diagnostic?.line).toBe(2);
      expect(fmErr.diagnostic?.code).toBe('SEQ_MISSING_COLON');
      expect(fmErr.diagnostic?.line).toBe(5);
    });

    it('processes 50KB adversarial Sequence inputs in strictly O(N) time (<100ms) with bounded hints', () => {
      // Warm up JIT once.
      buildErrorDiagnostic(new Error('Parse error on line 2:'), 'sequenceDiagram\n  loop x', {
        diagramType: 'sequence',
      });

      const probes = [
        `sequenceDiagram\n${' '.repeat(25_000)}Alice`,
        `sequenceDiagram\n${'  loop x\n'.repeat(5_000)}`,
      ];

      for (const probe of probes) {
        const started = performance.now();
        const diag = buildErrorDiagnostic(new Error('Parse error on line 2:'), probe, {
          diagramType: 'sequence',
        });
        const elapsedMs = performance.now() - started;

        expect(Number.isFinite(diag.line)).toBe(true);
        expect(diag.line).toBeGreaterThanOrEqual(1);
        expect((diag.hint ?? '').length).toBeLessThan(400);
        expect((diag.suggestion ?? '').length).toBeLessThanOrEqual(200);
        expect(elapsedMs).toBeLessThan(100);
      }
    });
  });
});
