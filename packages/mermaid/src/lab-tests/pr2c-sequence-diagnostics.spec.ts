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

  describe('7. PR #2C-2 Hardening: Zero-FP CJK, Participant Config YAML, Arrows, Notes, Branches & Headers', () => {
    async function applySuggestionAndVerify(
      input: string,
      lineNumber: number,
      suggestion: string | undefined
    ): Promise<void> {
      expect(suggestion, `Expected copy-pastable Try: suggestion for:\n${input}`).toBeDefined();
      const lines = input.replace(/\r\n?/g, '\n').split('\n');
      lines[lineNumber - 1] = suggestion!;
      const patched = lines.join('\n');
      await expect(mermaidAPI.parse(patched)).resolves.toBeTruthy();
    }

    it('preserves valid CJK parentheses in actor names and pinpoints only the failing full-width colon', async () => {
      const input = ['sequenceDiagram', '  用户（前端）->>用户（后端）：提交订单'].join('\n');
      const err = await captureParseError(input);
      const diag = assertValidDiagnostic(err.diagnostic, input, 'seq-cjk-parens-fw-colon');

      expect(diag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diag.line).toBe(2);
      expect(diag.column).toBe(18);
      expect(diag.visualColumn).toBe(30);
      expect(diag.hint).toContain("line 2, col 18: full-width '：' -> use ':'");
      expect(diag.hint).not.toContain('（');
      expect(diag.hint).not.toContain('）');
      expect(diag.suggestion).toBe('用户（前端）->>用户（后端）:提交订单');
      await applySuggestionAndVerify(input, diag.line, diag.suggestion);
    });

    it('never false-positives on CJK parentheses in activate/Note lines when Note is missing a colon', async () => {
      const input = [
        'sequenceDiagram',
        '  activate 用户（后端）',
        '  用户（前端）->>用户（后端）: 请求',
        '  Note right of 用户（后端） 漏冒号',
      ].join('\n');
      const err = await captureParseError(input);
      const diag = assertValidDiagnostic(err.diagnostic, input, 'seq-cjk-note-missing-colon');

      expect(diag.code).toBe('SEQ_NOTE_SYNTAX');
      expect(diag.code).not.toBe('FULLWIDTH_PUNCTUATION');
      expect(diag.line).toBe(4);
      expect(diag.suggestion).toBe('Note right of 用户（后端）: 漏冒号');
      await applySuggestionAndVerify(input, diag.line, diag.suggestion);
    });

    it('pinpoints full-width colon on Note and full-width arrows while preserving CJK actor names & multiline accDescr', async () => {
      const noteFwColon = ['sequenceDiagram', '  Note right of 用户（后端）：备注'].join('\n');
      const noteErr = await captureParseError(noteFwColon);
      const noteDiag = assertValidDiagnostic(noteErr.diagnostic, noteFwColon, 'seq-note-fw-colon');
      expect(noteDiag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(noteDiag.line).toBe(2);
      expect(noteDiag.suggestion).toBe('Note right of 用户（后端）:备注');
      await applySuggestionAndVerify(noteFwColon, noteDiag.line, noteDiag.suggestion);

      const fwArrow = ['sequenceDiagram', '  用户（前端）——>>用户（后端）：提交'].join('\n');
      const fwArrowErr = await captureParseError(fwArrow);
      const fwArrowDiag = assertValidDiagnostic(fwArrowErr.diagnostic, fwArrow, 'seq-fw-arrow');
      expect(fwArrowDiag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(fwArrowDiag.line).toBe(2);
      expect(fwArrowDiag.suggestion).toBe('用户（前端）-->>用户（后端）:提交');
      await applySuggestionAndVerify(fwArrow, fwArrowDiag.line, fwArrowDiag.suggestion);

      const accDescrCjk = [
        'sequenceDiagram',
        '  accDescr {',
        '    中文（说明），条目；',
        '  }',
        '  Alice ==> Bob: 登录',
      ].join('\n');
      const accErr = await captureParseError(accDescrCjk);
      const accDiag = assertValidDiagnostic(accErr.diagnostic, accDescrCjk, 'seq-accdescr-no-fp');
      expect(accDiag.code).toBe('SEQ_INVALID_ARROW');
      expect(accDiag.line).toBe(5);

      const headerFw = ['sequenceDiagram：', '  Alice->>Bob: Hi'].join('\n');
      const hdrErr = await captureParseError(headerFw);
      const hdrDiag = assertValidDiagnostic(hdrErr.diagnostic, headerFw, 'seq-header-fw-colon');
      expect(hdrDiag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(hdrDiag.line).toBe(1);
      expect(hdrDiag.suggestion).toBe('sequenceDiagram');
      await applySuggestionAndVerify(headerFw, hdrDiag.line, hdrDiag.suggestion);
    });

    it('diagnoses participant @{...} YAML metadata errors accurately without FRONTMATTER_INVALID_YAML hijack', async () => {
      const fwCommaConfig = [
        'sequenceDiagram',
        '  participant A@{ "type": "actor"， "alias": "订单服务" }',
        '  A->>B: 创建订单',
      ].join('\n');
      const err1 = await captureParseError(fwCommaConfig);
      const d1 = assertValidDiagnostic(err1.diagnostic, fwCommaConfig, 'seq-config-fw-comma');
      expect(d1.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(d1.code).not.toBe('FRONTMATTER_INVALID_YAML');
      expect(d1.line).toBe(2);
      expect(d1.column).toBe(34);
      expect(d1.suggestion).toBe('participant A@{ "type": "actor", "alias": "订单服务" }');
      await applySuggestionAndVerify(fwCommaConfig, d1.line, d1.suggestion);

      const fmWithFwComma = [
        '---',
        'title: Order Flow',
        '---',
        'sequenceDiagram',
        '  participant A@{ "type": "actor"， "alias": "订单服务" }',
        '  A->>B: 创建订单',
      ].join('\n');
      const errFm = await captureParseError(fmWithFwComma);
      const dFm = assertValidDiagnostic(errFm.diagnostic, fmWithFwComma, 'seq-config-fm-fw-comma');
      expect(dFm.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dFm.line).toBe(5);
      expect(dFm.suggestion).toBe('participant A@{ "type": "actor", "alias": "订单服务" }');
      await applySuggestionAndVerify(fmWithFwComma, dFm.line, dFm.suggestion);

      const missingCommaConfig = [
        'sequenceDiagram',
        '  participant A@{ "type": "actor" "alias": "订单服务" }',
        '  A->>B: 创建订单',
      ].join('\n');
      const err2 = await captureParseError(missingCommaConfig);
      const d2 = assertValidDiagnostic(err2.diagnostic, missingCommaConfig, 'seq-config-no-comma');
      expect(d2.code).toBe('SEQ_INVALID_PARTICIPANT_CONFIG');
      expect(d2.line).toBe(2);
      expect(d2.suggestion).toBe('participant A@{ "type": "actor", "alias": "订单服务" }');
      await applySuggestionAndVerify(missingCommaConfig, d2.line, d2.suggestion);

      const emptyConfig = ['sequenceDiagram', '  participant A@{}', '  A->>B: Hi'].join('\n');
      const err3 = await captureParseError(emptyConfig);
      const d3 = assertValidDiagnostic(err3.diagnostic, emptyConfig, 'seq-config-empty');
      expect(d3.code).toBe('SEQ_INVALID_PARTICIPANT_CONFIG');
      expect(d3.line).toBe(2);
      expect(d3.suggestion).toBe('participant A');
      await applySuggestionAndVerify(emptyConfig, d3.line, d3.suggestion);

      const dupBox = [
        'sequenceDiagram',
        '  box Team A',
        '    participant Alice',
        '  end',
        '  box Team B',
        '    participant Alice',
        '  end',
      ].join('\n');
      const errBox = await captureParseError(dupBox);
      const dBox = assertValidDiagnostic(errBox.diagnostic, dupBox, 'seq-dup-box');
      expect(dBox.code).toBe('SEQ_DUPLICATE_BOX_PARTICIPANT');
      expect(dBox.line).toBe(6);

      // True invalid YAML frontmatter on a sequence diagram MUST still report FRONTMATTER_INVALID_YAML
      const badFm = ['---', 'title: [unclosed', '---', 'sequenceDiagram', '  A->>B: Hi'].join('\n');
      const badFmErr = await captureParseError(badFm);
      expect(badFmErr.diagnostic?.code).toBe('FRONTMATTER_INVALID_YAML');
      expect(badFmErr.diagnostic?.line).toBe(3);
    });

    it('diagnoses Flowchart-style and malformed sequence arrows with live-parse-verified Try: suggestions', async () => {
      const fixableArrows: readonly [string, string][] = [
        ['  Alice ==> Bob: 登录请求', 'Alice->>Bob: 登录请求'],
        ['  Alice ===> Bob: 登录请求', 'Alice->>Bob: 登录请求'],
        ['  Alice => Bob: 登录请求', 'Alice->>Bob: 登录请求'],
        ['  Alice ---> Bob: 请求', 'Alice-->Bob: 请求'],
        ['  Alice --->> Bob: 请求', 'Alice-->>Bob: 请求'],
        ['  Alice - >> Bob: 请求', 'Alice->>Bob: 请求'],
        ['  Alice -- >> Bob: 请求', 'Alice-->>Bob: 请求'],
        ['  Alice <--> Bob: 同步', 'Alice<<-->>Bob: 同步'],
      ];
      for (const [badLine, expectedTry] of fixableArrows) {
        const input = `sequenceDiagram\n${badLine}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `arrow-${badLine.trim()}`);
        expect(diag.code).toBe('SEQ_INVALID_ARROW');
        expect(diag.line).toBe(2);
        expect(diag.suggestion).toBe(expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      // Reverse arrows -> hint-only (no broken Try)
      const revInput = 'sequenceDiagram\n  Alice <- Bob: Reply';
      const revErr = await captureParseError(revInput);
      const revDiag = assertValidDiagnostic(revErr.diagnostic, revInput, 'arrow-reverse');
      expect(revDiag.code).toBe('SEQ_INVALID_ARROW');
      expect(revDiag.line).toBe(2);

      // Invalid arrow on line 3 after keyword-named actor line 2 (`rect ->> Bob`) must NOT false-report SEQ_UNCLOSED_BLOCK!
      const rectThenArrow = [
        'sequenceDiagram',
        '  rect ->> Bob: 发起请求',
        '  Alice ==> Bob: 返回结果',
      ].join('\n');
      const raErr = await captureParseError(rectThenArrow);
      const raDiag = assertValidDiagnostic(raErr.diagnostic, rectThenArrow, 'rect-then-bad-arrow');
      expect(raDiag.code).toBe('SEQ_INVALID_ARROW');
      expect(raDiag.line).toBe(3);
      expect(raDiag.suggestion).toBe('Alice->>Bob: 返回结果');

      // Bad arrow + missing colon must not emit an invalid Try:
      const badArrowNoColon = 'sequenceDiagram\n  Alice ==> Bob 漏冒号';
      const bnErr = await captureParseError(badArrowNoColon);
      const bnDiag = assertValidDiagnostic(bnErr.diagnostic, badArrowNoColon, 'arrow-no-colon');
      expect(bnDiag.code).toBe('SEQ_INVALID_ARROW');
      expect(bnDiag.suggestion).toBeUndefined();
    });

    it('diagnoses all common Note syntax mistakes with live-parse-verified Try: suggestions', async () => {
      const fixableNotes: readonly [string, string][] = [
        ['  Note right of Alice 校验参数', 'Note right of Alice: 校验参数'],
        ['  Note left of Alice 校验参数', 'Note left of Alice: 校验参数'],
        ['  Note over Alice, Bob 校验参数', 'Note over Alice, Bob: 校验参数'],
        ['  Note top of Alice: 备注', 'Note over Alice: 备注'],
        ['  Note above Alice: 备注', 'Note over Alice: 备注'],
        ['  Note bottom of Alice: 备注', 'Note over Alice: 备注'],
        ['  Note right Alice: 备注', 'Note right of Alice: 备注'],
        ['  Note left Alice: 备注', 'Note left of Alice: 备注'],
        ['  Note over A, B, C: 跨越三方', 'Note over A, C: 跨越三方'],
      ];
      for (const [badLine, expectedTry] of fixableNotes) {
        const input = `sequenceDiagram\n  Alice->>Bob: 请求\n${badLine}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `note-${badLine.trim()}`);
        expect(diag.code).toBe('SEQ_NOTE_SYNTAX');
        expect(diag.line).toBe(3);
        expect(diag.suggestion).toBe(expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      for (const hintOnly of ['  Note right of: 备注', '  Note: 备注']) {
        const input = `sequenceDiagram\n${hintOnly}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `note-hint-${hintOnly.trim()}`);
        expect(diag.code).toBe('SEQ_NOTE_SYNTAX');
        expect(diag.line).toBe(2);
      }
    });

    it('pinpoints orphan branches, extra end, invalid box contents, and keyword-as-participant on exact lines', async () => {
      const orphanElse = [
        'sequenceDiagram',
        '  Alice->>Bob: 请求',
        '  else 失败',
        '    Bob-->>Alice: 报错',
        '  end',
      ].join('\n');
      const e1 = await captureParseError(orphanElse);
      const d1 = assertValidDiagnostic(e1.diagnostic, orphanElse, 'seq-orphan-else');
      expect(d1.code).toBe('SEQ_UNMATCHED_BRANCH');
      expect(d1.line).toBe(3);
      expect(d1.column).toBe(3);
      expect(d1.hint).toMatch(/'else'.*'alt'/i);

      const elseInLoop = [
        'sequenceDiagram',
        '  loop Retry',
        '    Alice->>Bob: Ping',
        '  else Fail',
        '    Bob-->>Alice: Err',
        '  end',
      ].join('\n');
      const e2 = await captureParseError(elseInLoop);
      const d2 = assertValidDiagnostic(e2.diagnostic, elseInLoop, 'seq-else-in-loop');
      expect(d2.code).toBe('SEQ_UNMATCHED_BRANCH');
      expect(d2.line).toBe(4);
      expect(d2.hint).toContain('loop');

      const andInAlt = [
        'sequenceDiagram',
        '  alt OK',
        '    Alice->>Bob: Go',
        '  and Parallel',
        '    Bob-->>Alice: Done',
        '  end',
      ].join('\n');
      const e3 = await captureParseError(andInAlt);
      const d3 = assertValidDiagnostic(e3.diagnostic, andInAlt, 'seq-and-in-alt');
      expect(d3.code).toBe('SEQ_UNMATCHED_BRANCH');
      expect(d3.line).toBe(4);
      expect(d3.hint).toContain('par');

      const extraEnd = ['sequenceDiagram', '  Alice->>Bob: Hi', '', '  end'].join('\n');
      const e4 = await captureParseError(extraEnd);
      const d4 = assertValidDiagnostic(e4.diagnostic, extraEnd, 'seq-extra-end');
      expect(d4.code).toBe('SEQ_UNMATCHED_END');
      expect(d4.line).toBe(4);
      expect(d4.column).toBe(3);

      const msgInBox = [
        'sequenceDiagram',
        '  box rgb(220,240,255) Frontend',
        '    participant Web',
        '    Web->>API: GET /',
        '  end',
      ].join('\n');
      const e5 = await captureParseError(msgInBox);
      const d5 = assertValidDiagnostic(e5.diagnostic, msgInBox, 'seq-msg-in-box');
      expect(d5.code).toBe('SEQ_BOX_CONTENT_SYNTAX');
      expect(d5.line).toBe(4);

      const rectActor = ['sequenceDiagram', '  rect ->> Bob: 发起请求'].join('\n');
      const e6 = await captureParseError(rectActor);
      const d6 = assertValidDiagnostic(e6.diagnostic, rectActor, 'seq-rect-actor');
      expect(d6.code).toBe('SEQ_KEYWORD_AS_PARTICIPANT');
      expect(d6.line).toBe(2);

      const endActor = ['sequenceDiagram', '  end->>Bob: Done'].join('\n');
      const e7 = await captureParseError(endActor);
      const d7 = assertValidDiagnostic(e7.diagnostic, endActor, 'seq-end-actor');
      expect(d7.code).toBe('SEQ_KEYWORD_AS_PARTICIPANT');
      expect(d7.line).toBe(2);
    });

    it('diagnoses common Sequence header aliases and trailing suffixes with Try: sequenceDiagram', async () => {
      const headers = [
        'sequence',
        'sequence diagram',
        'sequence-diagram',
        'seqDiagram',
        'sequenceChart',
        'sequenceDiagram TD',
        'sequenceDiagram:',
      ];
      for (const hdr of headers) {
        const input = `${hdr}\n  Alice->>Bob: Hi`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `hdr-${hdr}`);
        expect(diag.code).toBe('SEQ_HEADER_SYNTAX');
        expect(diag.line).toBe(1);
        expect(diag.suggestion).toBe('sequenceDiagram');
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }
    });

    it('handles audit P1/P2 regressions: multiline @{...}, # in actor IDs, broken Try guards, frontmatter + diagramType, box-1 isolation, quoted box names, mixed arrows & @｛｝', async () => {
      // P1 #1a: Multiline participant @{ ... } off-by-1 line alignment
      const multiYamlBad = [
        'sequenceDiagram',
        '  participant A@{',
        'type: actor',
        'alias: : bad',
        '  }',
      ].join('\n');
      const mErr = await captureParseError(multiYamlBad);
      const mDiag = assertValidDiagnostic(mErr.diagnostic, multiYamlBad, 'seq-p1-multiline-yaml');
      expect(mDiag.code).toBe('SEQ_INVALID_PARTICIPANT_CONFIG');
      expect(mDiag.line).toBe(4);
      expect(mDiag.sourceLine).toBe('alias: : bad');

      // P1 #1b: Single property line inside multiline @{ ... } with full-width comma
      const multiSinglePropFw = [
        'sequenceDiagram',
        '  participant A@{',
        '    "type": "actor"， "alias": "订单"',
        '  }',
      ].join('\n');
      const mFwErr = await captureParseError(multiSinglePropFw);
      const mFwDiag = assertValidDiagnostic(
        mFwErr.diagnostic,
        multiSinglePropFw,
        'seq-p1-multiline-single-prop-fw'
      );
      expect(mFwDiag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(mFwDiag.line).toBe(3);

      // P1 #1c: >20-line multiline participant Bad@{ ... } after earlier valid participant Valid@{...}
      const longMultiYaml = [
        'sequenceDiagram',
        '  participant Valid@{ "type": "actor" }',
        '  participant Bad@{',
        ...Array.from({ length: 24 }, (_, idx) => `k${idx}: v${idx}`),
        'broken: : val',
        '  }',
      ].join('\n');
      const lmErr = await captureParseError(longMultiYaml);
      const lmDiag = assertValidDiagnostic(
        lmErr.diagnostic,
        longMultiYaml,
        'seq-p1-long-multi-yaml'
      );
      expect(lmDiag.code).toBe('SEQ_INVALID_PARTICIPANT_CONFIG');
      expect(lmDiag.line).toBe(28);
      expect(lmDiag.sourceLine).toBe('broken: : val');

      // P1 #2: Valid `#` inside actor IDs must never trigger false-positive SEQ_MISSING_COLON / SEQ_NOTE_SYNTAX
      const hashActorMsg = ['sequenceDiagram', '  Alice->>User#2: hi', '  Alice ==> Bob: bad'].join(
        '\n'
      );
      const haErr = await captureParseError(hashActorMsg);
      const haDiag = assertValidDiagnostic(haErr.diagnostic, hashActorMsg, 'seq-p1-hash-actor-msg');
      expect(haDiag.code).toBe('SEQ_INVALID_ARROW');
      expect(haDiag.line).toBe(3);

      const hashActorNote = [
        'sequenceDiagram',
        '  Note right of User#1: hi',
        '  Alice ==> Bob: bad',
      ].join('\n');
      const hnErr = await captureParseError(hashActorNote);
      const hnDiag = assertValidDiagnostic(
        hnErr.diagnostic,
        hashActorNote,
        'seq-p1-hash-actor-note'
      );
      expect(hnDiag.code).toBe('SEQ_INVALID_ARROW');
      expect(hnDiag.line).toBe(3);

      // P1 #3: Header case mismatch with trailing suffix & multi-defect inputs must never emit invalid Try:
      for (const caseHdr of ['SequenceDiagram TD', 'SequenceDiagram:', 'sequencediagram;']) {
        const input = `${caseHdr}\n  Alice->>Bob: Hi`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `seq-p1-case-hdr-${caseHdr}`);
        expect(diag.code).toBe('HEADER_CASE_MISMATCH');
        expect(diag.suggestion).toBe('sequenceDiagram');
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      const unfixableTryCases: readonly [string, string][] = [
        ['sequenceDiagram\n  Alice——>>Bob 漏冒号', 'FULLWIDTH_PUNCTUATION'],
        ['sequenceDiagram\n  end——>>Bob: hi', 'FULLWIDTH_PUNCTUATION'],
        ['sequenceDiagram\n  Note right of ：备注', 'FULLWIDTH_PUNCTUATION'],
        ['sequenceDiagram\n  Note over A, B, C：备注', 'FULLWIDTH_PUNCTUATION'],
        ['sequenceDiagram\n  Note top of : 备注', 'SEQ_NOTE_SYNTAX'],
        ['sequenceDiagram\n  Note top of A, B, C: 备注', 'SEQ_NOTE_SYNTAX'],
        ['sequenceDiagram\n  Note right Alice, Bob: 备注', 'SEQ_NOTE_SYNTAX'],
        ['sequenceDiagram\n  Alice ==> : hi', 'SEQ_INVALID_ARROW'],
        ['sequenceDiagram\n  Alice ==> Bob ==> Charlie: hi', 'SEQ_INVALID_ARROW'],
      ];
      for (const [input, expectedCode] of unfixableTryCases) {
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(
          err.diagnostic,
          input,
          `seq-p1-no-bad-try-${expectedCode}`
        );
        expect(diag.code).toBe(expectedCode);
        expect(diag.suggestion, `Must omit invalid Try: for:\n${input}`).toBeUndefined();
      }

      // P1 #4: Invalid YAML frontmatter MUST still report FRONTMATTER_INVALID_YAML even when diagramType is 'sequence'
      const fmDiagDirect = buildErrorDiagnostic(
        Object.assign(new Error('unexpected end of the stream within a flow collection'), {
          name: 'YAMLException',
          mark: { line: 1, column: 16 },
        }),
        ['---', 'title: [unclosed', '---', 'sequenceDiagram', '  A->>B: Hi'].join('\n'),
        { diagramType: 'sequence' }
      );
      expect(fmDiagDirect.code).toBe('FRONTMATTER_INVALID_YAML');
      expect(fmDiagDirect.line).toBe(3);

      // P1 #5: Earlier real box content error must NOT be hijacked by a later `box-1->>` line
      const boxThenBox1 = [
        'sequenceDiagram',
        '  box Team A',
        '    participant Web',
        '    Web->>API: bad',
        '  end',
        '  box-1->>Alice: Hello',
      ].join('\n');
      const bbErr = await captureParseError(boxThenBox1);
      const bbDiag = assertValidDiagnostic(bbErr.diagnostic, boxThenBox1, 'seq-p1-box-isolation');
      expect(bbDiag.code).toBe('SEQ_BOX_CONTENT_SYNTAX');
      expect(bbDiag.line).toBe(4);

      // P2 #1: Duplicate box error when box names contain single quotes
      const quotedDupBox = [
        'sequenceDiagram',
        "  box Team 'A'",
        '    participant Alice',
        '  end',
        "  box Team 'B'",
        '    participant Alice',
        '  end',
      ].join('\n');
      const qbErr = await captureParseError(quotedDupBox);
      const qbDiag = assertValidDiagnostic(qbErr.diagnostic, quotedDupBox, 'seq-p2-quoted-box');
      expect(qbDiag.code).toBe('SEQ_DUPLICATE_BOX_PARTICIPANT');
      expect(qbDiag.line).toBe(6);

      // P2 #2: Mixed ASCII-dash + full-width-angle arrows & outer full-width braces `@｛ ... ｝`
      const mixedArrows: readonly [string, string][] = [
        ['  Alice-》Bob: hi', 'Alice->>Bob: hi'],
        ['  Alice--》Bob: hi', 'Alice-->>Bob: hi'],
        ['  Alice-＞Bob: hi', 'Alice->Bob: hi'],
      ];
      for (const [badLine, expectedTry] of mixedArrows) {
        const input = `sequenceDiagram\n${badLine}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `seq-p2-mixed-${badLine.trim()}`);
        expect(diag.code).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.suggestion).toBe(expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      const fwBracesConfig = [
        'sequenceDiagram',
        '  participant A@｛ "type": "actor"， "alias": "订单（主）" ｝',
        '  A->>B: 创建订单',
      ].join('\n');
      const fbErr = await captureParseError(fwBracesConfig);
      const fbDiag = assertValidDiagnostic(fbErr.diagnostic, fwBracesConfig, 'seq-p2-fw-braces');
      expect(fbDiag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(fbDiag.line).toBe(2);
      expect(fbDiag.suggestion).toBe('participant A@{ "type": "actor", "alias": "订单（主）" }');
      await applySuggestionAndVerify(fwBracesConfig, fbDiag.line, fbDiag.suggestion);
    });

    it('stays strictly O(N) (<100ms) on 48KB adversarial arrows, notes, and nested blocks', () => {
      const probes = [
        `sequenceDiagram\n  Alice ${'-'.repeat(48_000)} Bob: hi`,
        `sequenceDiagram\n  Alice ${'='.repeat(48_000)} Bob: hi`,
        `sequenceDiagram\n  Note right of ${' '.repeat(48_000)}Alice`,
        `sequenceDiagram\n${'  Alice->>Bob: hi\n'.repeat(3_000)}  else stray`,
      ];
      for (const probe of probes) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error('Parse error on line 2:'), probe, {
          diagramType: 'sequence',
        });
        const elapsed = performance.now() - t0;
        expect(diag.line).toBeGreaterThanOrEqual(1);
        expect(elapsed).toBeLessThan(100);
      }
    });
  });

  describe('8. PR #2C-4 (D-023 Sequence Diagram Deep Plain-Language Hardening)', () => {
    async function applySuggestionAndVerify(
      input: string,
      lineNumber: number,
      suggestion: string | undefined
    ): Promise<void> {
      expect(suggestion, `Expected copy-pastable Try: suggestion for:\n${input}`).toBeDefined();
      const lines = input.replace(/\r\n?/g, '\n').split('\n');
      lines[lineNumber - 1] = suggestion!;
      const patched = lines.join('\n');
      await expect(
        mermaidAPI.parse(patched),
        `Fixed sequence diagram should parse cleanly:\n${patched}`
      ).resolves.toBeTruthy();
    }

    it('diagnoses all reversed and bidirectional sequence arrows with exact quoted tokens and live-verified Try: (0% TRY_FAIL)', async () => {
      const reversedCases: readonly {
        line: string;
        token: string;
        expectedTry: string;
      }[] = [
        { line: '  Alice <- Bob: hi', token: '<-', expectedTry: 'Bob ->> Alice: hi' },
        { line: '  Alice <-- Bob: hi', token: '<--', expectedTry: 'Bob -->> Alice: hi' },
        { line: '  Alice <<- Bob: hi', token: '<<-', expectedTry: 'Bob ->> Alice: hi' },
        { line: '  Alice <-x Bob: hi', token: '<-x', expectedTry: 'Bob -x Alice: hi' },
        { line: '  Alice <--x Bob: hi', token: '<--x', expectedTry: 'Bob --x Alice: hi' },
        { line: '  Alice <-) Bob: hi', token: '<-)', expectedTry: 'Bob -) Alice: hi' },
        { line: '  Alice <--) Bob: hi', token: '<--)', expectedTry: 'Bob --) Alice: hi' },
        { line: '  Alice -< Bob: hi', token: '-<', expectedTry: 'Bob ->> Alice: hi' },
        { line: '  Alice --< Bob: hi', token: '--<', expectedTry: 'Bob -->> Alice: hi' },
      ];

      for (const tc of reversedCases) {
        const input = `sequenceDiagram\n${tc.line}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `seq-2c4-rev-${tc.token}`);

        expect(diag.code, tc.line).toBe('SEQ_INVALID_ARROW');
        expect(diag.line, tc.line).toBe(2);
        expect(diag.column, tc.line).toBe(tc.line.indexOf(tc.token) + 1);
        expect(diag.hint, tc.line).toContain(`'${tc.token}'`);
        if (tc.token === '<--') {
          expect(diag.hint, tc.line).not.toContain("'<-'");
        }
        expect(diag.hint, tc.line).toMatch(/left-to-right/i);
        expect(diag.suggestion, tc.line).toBe(tc.expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      // Bidirectional arrows (`<->>`, `<-->`, `<->`, `<-->>`) quote actual token and emit live-valid Try:
      const biCases: readonly {
        line: string;
        token: string;
        expectedTry: string;
      }[] = [
        { line: '  Alice <->> Bob: hi', token: '<->>', expectedTry: 'Alice <<->> Bob: hi' },
        { line: '  Alice <--> Bob: hi', token: '<-->', expectedTry: 'Alice<<-->>Bob: hi' },
        { line: '  Alice <-> Bob: hi', token: '<->', expectedTry: 'Alice <<->> Bob: hi' },
        { line: '  Alice <-->> Bob: hi', token: '<-->>', expectedTry: 'Alice <<-->> Bob: hi' },
      ];

      for (const tc of biCases) {
        const input = `sequenceDiagram\n${tc.line}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `seq-2c4-bi-${tc.token}`);

        expect(diag.code, tc.line).toBe('SEQ_INVALID_ARROW');
        expect(diag.line, tc.line).toBe(2);
        expect(diag.column, tc.line).toBe(tc.line.indexOf(tc.token) + 1);
        expect(diag.hint, tc.line).toContain(`'${tc.token}'`);
        expect(diag.suggestion, tc.line).toBe(tc.expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      // Double-sided / unsafe reversed arrows MUST omit `Try:` (0% TRY_FAIL)
      const unsafeReversed = [
        'sequenceDiagram\n  Alice <--< Bob: hi',
        'sequenceDiagram\n  Alice <- end: hi',
        'sequenceDiagram\n  Alice <<<- Bob: hi',
        'sequenceDiagram\n  Alice <- Bob: a; b',
      ];
      for (const input of unsafeReversed) {
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `seq-2c4-unsafe-${input}`);
        expect(diag.code, input).toBe('SEQ_INVALID_ARROW');
        expect(diag.line, input).toBe(2);
        expect(diag.suggestion, `Must omit unsafe Try: for ${input}`).toBeUndefined();
      }

      // YAML frontmatter line-offset shift on reversed arrow
      const fmReversed = [
        '---',
        'title: Reversed Arrow Offset',
        '---',
        'sequenceDiagram',
        '  Alice <-- Bob: hi',
      ].join('\n');
      const fmErr = await captureParseError(fmReversed);
      const fmDiag = assertValidDiagnostic(fmErr.diagnostic, fmReversed, 'seq-2c4-fm-reversed');
      expect(fmDiag.code).toBe('SEQ_INVALID_ARROW');
      expect(fmDiag.line).toBe(5);
      expect(fmDiag.column).toBe(9);
      expect(fmDiag.hint).toContain("'<--'");
      expect(fmDiag.suggestion).toBe('Bob -->> Alice: hi');
      await applySuggestionAndVerify(fmReversed, fmDiag.line, fmDiag.suggestion);
    });

    it('diagnoses Flowchart pipes, prefix-activation arrows, dotted/incomplete arrows, and missing sender/receiver with 0% TRY_FAIL', async () => {
      // Flowchart `|label|` pipes -> SEQ_INVALID_ARROW (NOT SEQ_MISSING_COLON!), live-verified Try:
      const pipeCases: readonly [string, string][] = [
        ['  Alice ->|hi| Bob', 'Alice ->> Bob: hi'],
        ['  Alice -->|hi| Bob', 'Alice -->> Bob: hi'],
        ['  Alice ->>|hi| Bob', 'Alice ->> Bob: hi'],
        ['  Alice -.->|hi| Bob', 'Alice -->> Bob: hi'],
      ];
      for (const [badLine, expectedTry] of pipeCases) {
        const input = `sequenceDiagram\n${badLine}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `seq-2c4-pipe-${badLine.trim()}`);
        expect(diag.code, badLine).toBe('SEQ_INVALID_ARROW');
        expect(diag.code, badLine).not.toBe('SEQ_MISSING_COLON');
        expect(diag.line, badLine).toBe(2);
        expect(diag.hint, badLine).toMatch(/\|label\|/);
        expect(diag.suggestion, badLine).toBe(expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      // Unsafe pipe variants must omit Try: (0% TRY_FAIL)
      for (const badPipe of [
        'sequenceDiagram\n  Alice ->|hi| end',
        'sequenceDiagram\n  Alice ->>|a; b| Bob',
      ]) {
        const err = await captureParseError(badPipe);
        const diag = assertValidDiagnostic(err.diagnostic, badPipe, `seq-2c4-pipe-unsafe`);
        expect(diag.code, badPipe).toBe('SEQ_INVALID_ARROW');
        expect(diag.suggestion, badPipe).toBeUndefined();
      }

      // Prefix activation `+` placed before arrow (`+>>`, `+-->`, `+->>`) + double-modifier guard
      const prefixActCases: readonly [string, string][] = [
        ['  Alice +>> Bob: hi', 'Alice ->>+ Bob: hi'],
        ['  Alice +--> Bob: hi', 'Alice -->>+ Bob: hi'],
        ['  Alice +->> Bob: hi', 'Alice ->>+ Bob: hi'],
      ];
      for (const [badLine, expectedTry] of prefixActCases) {
        const input = `sequenceDiagram\n${badLine}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `seq-2c4-pact-${badLine.trim()}`);
        expect(diag.code, badLine).toBe('SEQ_INVALID_ARROW');
        expect(diag.line, badLine).toBe(2);
        expect(diag.hint, badLine).toMatch(/after the arrow/i);
        expect(diag.suggestion, badLine).toBe(expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      for (const dblMod of [
        'sequenceDiagram\n  Alice +>>+ Bob: hi',
        'sequenceDiagram\n  Alice +>>- Bob: hi',
      ]) {
        const err = await captureParseError(dblMod);
        const diag = assertValidDiagnostic(err.diagnostic, dblMod, `seq-2c4-dblmod`);
        expect(diag.code, dblMod).toBe('SEQ_INVALID_ARROW');
        expect(diag.suggestion, dblMod).toBeUndefined();
      }

      // Incomplete `--` and PlantUML `..>` / `..>>` dotted arrows
      const dottedAndIncomplete: readonly [string, string][] = [
        ['  Alice -- Bob: hi', 'Alice -->> Bob: hi'],
        ['  Alice ..> Bob: hi', 'Alice -->> Bob: hi'],
        ['  Alice ..>> Bob: hi', 'Alice -->> Bob: hi'],
      ];
      for (const [badLine, expectedTry] of dottedAndIncomplete) {
        const input = `sequenceDiagram\n${badLine}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `seq-2c4-dot-${badLine.trim()}`);
        expect(diag.code, badLine).toBe('SEQ_INVALID_ARROW');
        expect(diag.line, badLine).toBe(2);
        expect(diag.suggestion, badLine).toBe(expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      // Note: `Alice -.-> Bob: hi` is accepted by sequenceDiagram.jison as actor `"Alice -."` + `->` + `Bob`,
      // whereas `Alice -.-> Bob` (no colon) and `Alice -.->|hi| Bob` fail Jison and report SEQ_INVALID_ARROW.
      const dottedNoColon = 'sequenceDiagram\n  Alice -.-> Bob';
      const errDotNoColon = await captureParseError(dottedNoColon);
      const dDotNoColon = assertValidDiagnostic(
        errDotNoColon.diagnostic,
        dottedNoColon,
        'seq-2c4-dotted-nocolon'
      );
      expect(dDotNoColon.code).toBe('SEQ_INVALID_ARROW');
      expect(dDotNoColon.line).toBe(2);
      expect(dDotNoColon.column).toBe(9);
      expect(dDotNoColon.suggestion).toBeUndefined();

      // Missing sender & missing receiver -> SEQ_INVALID_ARROW, plain-language hint, suggestion: undefined
      const missingSenderCases = [
        'sequenceDiagram\n  -> Bob: hi',
        'sequenceDiagram\n  ->> Bob: hi',
      ];
      for (const input of missingSenderCases) {
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `seq-2c4-nosender`);
        expect(diag.code, input).toBe('SEQ_INVALID_ARROW');
        expect(diag.line, input).toBe(2);
        expect(diag.hint, input).toMatch(/missing a sender participant/i);
        expect(diag.suggestion, input).toBeUndefined();
      }

      const missingReceiverCases = [
        'sequenceDiagram\n  Alice ->> : hi',
        'sequenceDiagram\n  Alice -->>',
      ];
      for (const input of missingReceiverCases) {
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `seq-2c4-noreceiver`);
        expect(diag.code, input).toBe('SEQ_INVALID_ARROW');
        expect(diag.line, input).toBe(2);
        expect(diag.hint, input).toMatch(/missing a target participant/i);
        expect(diag.suggestion, input).toBeUndefined();
      }
    });

    it('reports nested unclosed block totals, clean a/an branch grammar, and zero-FP uppercase END', async () => {
      // Single unclosed alt / loop keeps suggestion: 'end' without plural summary
      for (const [kw, body] of [
        ['alt', 'sequenceDiagram\n  alt OK\n    Alice->>Bob: Yes'],
        ['loop', 'sequenceDiagram\n  loop Retry\n    Alice->>Bob: Ping'],
      ] as const) {
        const err = await captureParseError(body);
        const diag = assertValidDiagnostic(err.diagnostic, body, `seq-2c4-single-${kw}`);
        expect(diag.code).toBe('SEQ_UNCLOSED_BLOCK');
        expect(diag.line).toBe(2);
        expect(diag.hint).toContain(`Unclosed '${kw}' block opened on line 2.`);
        expect(diag.hint).not.toContain('unclosed blocks total');
        expect(diag.suggestion).toBe('end');
      }

      // Nested unclosed `loop` inside `alt` (2 unclosed blocks total)
      const nestedAltLoop = [
        'sequenceDiagram',
        '  alt Authorized',
        '    loop Retry',
        '      Alice->>Bob: Call',
      ].join('\n');
      const e1 = await captureParseError(nestedAltLoop);
      const d1 = assertValidDiagnostic(e1.diagnostic, nestedAltLoop, 'seq-2c4-nested-alt-loop');
      expect(d1.code).toBe('SEQ_UNCLOSED_BLOCK');
      expect(d1.line).toBe(3);
      expect(d1.hint).toContain('2 unclosed blocks total');
      expect(d1.hint).toContain("'alt' on line 2");
      expect(d1.hint).toContain("'loop' on line 3");
      expect(d1.suggestion).toBe('end');

      // Nested unclosed `opt` inside `par` (2 unclosed blocks total)
      const nestedParOpt = [
        'sequenceDiagram',
        '  par Parallel',
        '    opt Cache',
        '      Alice->>Bob: Lookup',
      ].join('\n');
      const e2 = await captureParseError(nestedParOpt);
      const d2 = assertValidDiagnostic(e2.diagnostic, nestedParOpt, 'seq-2c4-nested-par-opt');
      expect(d2.code).toBe('SEQ_UNCLOSED_BLOCK');
      expect(d2.line).toBe(3);
      expect(d2.hint).toContain('2 unclosed blocks total');
      expect(d2.hint).toContain("'par' on line 2");
      expect(d2.hint).toContain("'opt' on line 3");
      expect(d2.suggestion).toBe('end');

      // `else` outside `alt` uses grammatical "an 'alt' block" (never "a 'alt' block")
      const elseOutside = ['sequenceDiagram', '  Alice->>Bob: Hi', '  else Fallback'].join('\n');
      const e3 = await captureParseError(elseOutside);
      const d3 = assertValidDiagnostic(e3.diagnostic, elseOutside, 'seq-2c4-else-article');
      expect(d3.code).toBe('SEQ_UNMATCHED_BRANCH');
      expect(d3.line).toBe(3);
      expect(d3.hint).toContain("an 'alt' block");
      expect(d3.hint).not.toContain("a 'alt' block");

      // Valid uppercase `END` closing `loop` parses cleanly (zero FP due to `%options case-insensitive`)
      const upperEnd = [
        'sequenceDiagram',
        '  loop Every 5s',
        '    Alice->>Bob: Heartbeat',
        '  END',
      ].join('\n');
      await expect(mermaidAPI.parse(upperEnd)).resolves.toBeTruthy();
    });

    it('diagnoses participant/actor aliases, reserved keywords, multi-actor left/right notes, activation typos, and create syntax with 0% TRY_FAIL', async () => {
      // 1. `participant A: Alice` & `participant A ==> Alice` -> SEQ_PARTICIPANT_SYNTAX with live-verified Try:
      const participantAliasCases: readonly [string, string][] = [
        ['  participant A: Alice', 'participant A as Alice'],
        ['  participant A ==> Alice', 'participant A as Alice'],
      ];
      for (const [badLine, expectedTry] of participantAliasCases) {
        const input = `sequenceDiagram\n${badLine}\n  A->>Bob: hi`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `seq-2c4-part-${badLine.trim()}`);
        expect(diag.code, badLine).toBe('SEQ_PARTICIPANT_SYNTAX');
        expect(diag.line, badLine).toBe(2);
        expect(diag.suggestion, badLine).toBe(expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      // Valid aliases with `:` / `->` and participant `@{ ... }` metadata MUST parse cleanly (zero FP)
      const validParticipants = [
        'sequenceDiagram\n  participant A as Alice: Admin\n  A->>Bob: hi',
        'sequenceDiagram\n  participant A as Client->Server\n  A->>Bob: hi',
        'sequenceDiagram\n  participant A@{ "type": "boundary" }\n  A->>Bob: hi',
      ];
      for (const valid of validParticipants) {
        await expect(mermaidAPI.parse(valid), valid).resolves.toBeTruthy();
      }

      // 2. Reserved keywords as participant declarations, receivers, or senders -> SEQ_KEYWORD_AS_PARTICIPANT
      const keywordCases: readonly { input: string; expectedLine: number }[] = [
        { input: 'sequenceDiagram\n  participant end\n  Alice->>end: hi', expectedLine: 3 },
        { input: 'sequenceDiagram\n  Alice ->> end: done', expectedLine: 2 },
        { input: 'sequenceDiagram\n  Alice ->> note: hi', expectedLine: 2 },
        { input: 'sequenceDiagram\n  Alice ->> loop: hi', expectedLine: 2 },
        { input: 'sequenceDiagram\n  activate ->> Bob: hi', expectedLine: 2 },
      ];
      for (const tc of keywordCases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `seq-2c4-kw-${tc.input}`);
        expect(diag.code, tc.input).toBe('SEQ_KEYWORD_AS_PARTICIPANT');
        expect(diag.line, tc.input).toBe(tc.expectedLine);
        expect(diag.suggestion, tc.input).toBeUndefined();
      }

      // 3. `Note left of Alice, Bob: hi` & `Note right of Alice, Bob: hi` -> SEQ_NOTE_SYNTAX + live-verified Try:
      const multiSideNotes: readonly [string, string][] = [
        ['  Note left of Alice, Bob: hi', 'Note over Alice, Bob: hi'],
        ['  Note right of Alice, Bob: hi', 'Note over Alice, Bob: hi'],
      ];
      for (const [badNote, expectedTry] of multiSideNotes) {
        const input = `sequenceDiagram\n  Alice->>Bob: req\n${badNote}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `seq-2c4-note-${badNote.trim()}`);
        expect(diag.code, badNote).toBe('SEQ_NOTE_SYNTAX');
        expect(diag.line, badNote).toBe(3);
        expect(diag.suggestion, badNote).toBe(expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      // 4. Activation keyword typos (after activate / ->>+, without active target, and misspelled activate)
      const deactiveAfterActivate = [
        'sequenceDiagram',
        '  activate Bob',
        '  Alice->>Bob: work',
        '  deactive Bob',
      ].join('\n');
      const eDeactOk = await captureParseError(deactiveAfterActivate);
      const dDeactOk = assertValidDiagnostic(
        eDeactOk.diagnostic,
        deactiveAfterActivate,
        'seq-2c4-deactive-after-activate'
      );
      expect(dDeactOk.code).toBe('SEQ_ACTIVATION_SYNTAX');
      expect(dDeactOk.line).toBe(4);
      expect(dDeactOk.suggestion).toBe('deactivate Bob');
      await applySuggestionAndVerify(deactiveAfterActivate, dDeactOk.line, dDeactOk.suggestion);

      const deactiveAfterPlus = ['sequenceDiagram', '  Alice->>+Bob: work', '  deactive Bob'].join(
        '\n'
      );
      const eDeactPlus = await captureParseError(deactiveAfterPlus);
      const dDeactPlus = assertValidDiagnostic(
        eDeactPlus.diagnostic,
        deactiveAfterPlus,
        'seq-2c4-deactive-after-plus'
      );
      expect(dDeactPlus.code).toBe('SEQ_ACTIVATION_SYNTAX');
      expect(dDeactPlus.line).toBe(3);
      expect(dDeactPlus.suggestion).toBe('deactivate Bob');
      await applySuggestionAndVerify(deactiveAfterPlus, dDeactPlus.line, dDeactPlus.suggestion);

      const deactiveWithoutActivate = [
        'sequenceDiagram',
        '  Alice->>Bob: work',
        '  deactive Bob',
      ].join('\n');
      const eDeactNo = await captureParseError(deactiveWithoutActivate);
      const dDeactNo = assertValidDiagnostic(
        eDeactNo.diagnostic,
        deactiveWithoutActivate,
        'seq-2c4-deactive-inactive'
      );
      expect(dDeactNo.code).toBe('SEQ_ACTIVATION_SYNTAX');
      expect(dDeactNo.line).toBe(3);
      expect(dDeactNo.suggestion).toBeUndefined();

      const deactiveAlreadyOff = [
        'sequenceDiagram',
        '  activate Bob',
        '  deactivate Bob',
        '  deactive Bob',
      ].join('\n');
      const eDeactOff = await captureParseError(deactiveAlreadyOff);
      const dDeactOff = assertValidDiagnostic(
        eDeactOff.diagnostic,
        deactiveAlreadyOff,
        'seq-2c4-deactive-already-off'
      );
      expect(dDeactOff.code).toBe('SEQ_ACTIVATION_SYNTAX');
      expect(dDeactOff.line).toBe(4);
      expect(dDeactOff.suggestion).toBeUndefined();

      const activatTypo = ['sequenceDiagram', '  activat Bob', '  Alice->>Bob: work'].join('\n');
      const eAct = await captureParseError(activatTypo);
      const dAct = assertValidDiagnostic(eAct.diagnostic, activatTypo, 'seq-2c4-activat');
      expect(dAct.code).toBe('SEQ_ACTIVATION_SYNTAX');
      expect(dAct.line).toBe(2);
      expect(dAct.suggestion).toBe('activate Bob');
      await applySuggestionAndVerify(activatTypo, dAct.line, dAct.suggestion);

      // 5. `create Alice` & `create Alice as A` + duplicate/mismatched-target zero-TRY_FAIL guards
      const createValid = ['sequenceDiagram', '  create Alice', '  Bob->>Alice: hi'].join('\n');
      const eCr1 = await captureParseError(createValid);
      const dCr1 = assertValidDiagnostic(eCr1.diagnostic, createValid, 'seq-2c4-create-alice');
      expect(dCr1.code).toBe('SEQ_PARTICIPANT_SYNTAX');
      expect(dCr1.line).toBe(2);
      expect(dCr1.suggestion).toBe('create participant Alice');
      await applySuggestionAndVerify(createValid, dCr1.line, dCr1.suggestion);

      const createAlias = ['sequenceDiagram', '  create Alice as A', '  Bob->>Alice: hi'].join(
        '\n'
      );
      const eCr2 = await captureParseError(createAlias);
      const dCr2 = assertValidDiagnostic(eCr2.diagnostic, createAlias, 'seq-2c4-create-alias');
      expect(dCr2.code).toBe('SEQ_PARTICIPANT_SYNTAX');
      expect(dCr2.line).toBe(2);
      expect(dCr2.suggestion).toBe('create participant Alice as A');
      await applySuggestionAndVerify(createAlias, dCr2.line, dCr2.suggestion);

      // Unsafe `create` (already declared earlier OR followed by message to someone else) -> suggestion: undefined
      const createAlreadyDeclared = [
        'sequenceDiagram',
        '  participant Alice',
        '  create Alice',
        '  Bob->>Alice: hi',
      ].join('\n');
      const eCrDup = await captureParseError(createAlreadyDeclared);
      const dCrDup = assertValidDiagnostic(
        eCrDup.diagnostic,
        createAlreadyDeclared,
        'seq-2c4-create-dup'
      );
      expect(dCrDup.code).toBe('SEQ_PARTICIPANT_SYNTAX');
      expect(dCrDup.line).toBe(3);
      expect(dCrDup.suggestion).toBeUndefined();

      const createWrongTarget = ['sequenceDiagram', '  create Alice', '  Bob->>Charlie: hi'].join(
        '\n'
      );
      const eCrWrong = await captureParseError(createWrongTarget);
      const dCrWrong = assertValidDiagnostic(
        eCrWrong.diagnostic,
        createWrongTarget,
        'seq-2c4-create-wrong-target'
      );
      expect(dCrWrong.code).toBe('SEQ_PARTICIPANT_SYNTAX');
      expect(dCrWrong.line).toBe(2);
      expect(dCrWrong.suggestion).toBeUndefined();

      // Standalone `create Alice` without any following message: if a Try: is emitted, it MUST parse cleanly!
      const createStandalone = 'sequenceDiagram\n  create Alice';
      const eCrSolo = await captureParseError(createStandalone);
      const dCrSolo = assertValidDiagnostic(
        eCrSolo.diagnostic,
        createStandalone,
        'seq-2c4-create-standalone'
      );
      expect(dCrSolo.code).toBe('SEQ_PARTICIPANT_SYNTAX');
      expect(dCrSolo.line).toBe(2);
      if (dCrSolo.suggestion !== undefined) {
        await applySuggestionAndVerify(createStandalone, dCrSolo.line, dCrSolo.suggestion);
      }

      // 6. Single-dash `->` and dotted `-->>` arrow-alias forms (`actor A -> Alice`, `participant A -->> Alice`)
      const extraArrowAliases: readonly [string, string][] = [
        ['  actor A -> Alice', 'actor A as Alice'],
        ['  participant A -> Alice', 'participant A as Alice'],
        ['  participant A -->> Alice', 'participant A as Alice'],
      ];
      for (const [badLine, expectedTry] of extraArrowAliases) {
        const input = `sequenceDiagram\n${badLine}\n  A->>Bob: hi`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(
          err.diagnostic,
          input,
          `seq-2c4-part-arrow-${badLine.trim()}`
        );
        expect(diag.code, badLine).toBe('SEQ_PARTICIPANT_SYNTAX');
        expect(diag.line, badLine).toBe(2);
        expect(diag.suggestion, badLine).toBe(expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }
    });

    it('maintains zero false positives across valid Sequence syntax (half-arrows, dotted actors, bidirectional, activation, safe keywords, uppercase END)', async () => {
      const validDiagrams: readonly string[] = [
        'sequenceDiagram\n  Alice -|\\ Bob: hi',
        'sequenceDiagram\n  Alice --|/ Bob: hi',
        'sequenceDiagram\n  Alice /|-- Bob: hi',
        'sequenceDiagram\n  Alice \\|-- Bob: hi',
        'sequenceDiagram\n  service.v2 ->> api.v1: ok',
        'sequenceDiagram\n  Alice <<->> Bob: hi',
        'sequenceDiagram\n  Alice <<-->> Bob: hi',
        'sequenceDiagram\n  Alice ->>+ Bob: hi\n  Bob -->>- Alice: ok',
        'sequenceDiagram\n  participant endNode\n  Alice ->> endNode: ok',
        'sequenceDiagram\n  participant link\n  Alice ->> link: ok',
        'sequenceDiagram\n  loop Retry\n    Alice->>Bob: Ping\n  END',
      ];

      for (const diagram of validDiagrams) {
        await expect(mermaidAPI.parse(diagram), diagram).resolves.toBeTruthy();
      }

      // Valid half-arrows and dotted actors on line 2 must never hijack a real error on line 3
      const halfThenBad = [
        'sequenceDiagram',
        '  Alice -|\\ Bob: hi',
        '  service.v2 ->> api.v1: ok',
        '  Alice <-- Bob: bad',
      ].join('\n');
      const err = await captureParseError(halfThenBad);
      const diag = assertValidDiagnostic(err.diagnostic, halfThenBad, 'seq-2c4-valid-then-bad');
      expect(diag.code).toBe('SEQ_INVALID_ARROW');
      expect(diag.line).toBe(4);
      expect(diag.suggestion).toBe('Bob -->> Alice: bad');
      await applySuggestionAndVerify(halfThenBad, diag.line, diag.suggestion);
    });

    it('completes 5,000-block & 45KB adversarial Sequence probes in < 150ms each with bounded hints and 0% TRY_FAIL', () => {
      const probes: readonly {
        name: string;
        input: string;
        rawError: string;
        expectedCode: string;
        expectSuggestion?: string;
        expectHintContains?: string;
      }[] = [
        {
          name: '5000 nested unclosed loop blocks',
          input: `sequenceDiagram\n${'  loop Retry\n'.repeat(5_000)}`,
          rawError: 'Parse error on line 5001:\n...loop Retry\nExpecting ... got EOF',
          expectedCode: 'SEQ_UNCLOSED_BLOCK',
          expectSuggestion: 'end',
          expectHintContains: '5000 unclosed blocks total',
        },
        {
          name: '45KB arrow noise (<- / -- / | / ..>)',
          input: `sequenceDiagram\n  Alice ${'<- -- | ..> '.repeat(3_750)}Bob: hi`,
          rawError: 'Parse error on line 2:',
          expectedCode: 'SEQ_INVALID_ARROW',
        },
        {
          name: '45KB participant colon flood',
          input: `sequenceDiagram\n  participant A ${':'.repeat(45_000)}`,
          rawError: 'Parse error on line 2:',
          expectedCode: 'SEQ_PARTICIPANT_SYNTAX',
        },
        {
          name: '45KB Note left of multi-actor flood',
          input: `sequenceDiagram\n  Note left of ${'A,'.repeat(22_500)}B: hi`,
          rawError: 'Parse error on line 2:',
          expectedCode: 'SEQ_NOTE_SYNTAX',
        },
        {
          name: '45KB deactive flood',
          input: `sequenceDiagram\n  deactive ${'A'.repeat(45_000)}`,
          rawError: 'Parse error on line 2:',
          expectedCode: 'SEQ_ACTIVATION_SYNTAX',
        },
      ];

      for (const probe of probes) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error(probe.rawError), probe.input, {
          diagramType: 'sequence',
        });
        const elapsedMs = performance.now() - t0;

        expect(diag.code, probe.name).toBe(probe.expectedCode);
        expect(diag.line, probe.name).toBeGreaterThanOrEqual(1);
        expect((diag.hint ?? '').length, `${probe.name} bounded hint`).toBeLessThan(400);
        if (probe.expectHintContains !== undefined) {
          expect(diag.hint, probe.name).toContain(probe.expectHintContains);
        }
        if (probe.expectSuggestion !== undefined) {
          expect(diag.suggestion, probe.name).toBe(probe.expectSuggestion);
        } else {
          expect(diag.suggestion, `${probe.name} must omit Try:`).toBeUndefined();
        }
        expect(elapsedMs, `${probe.name} took ${elapsedMs.toFixed(1)}ms`).toBeLessThan(150);
      }
    });

    it('enforces PR #2C-4 Round-1 P1 regressions: P3f inactive/spaced modifiers, lexer/grammar TRY_FAIL guards, zero earlier-line hijack, and stateful lifecycle guards', async () => {
      // P1 #1: P3f SEQ_MISSING_COLON inactive `-` & spaced `+` / `-` modifiers
      const inactiveMinusNoColon = 'sequenceDiagram\n  Alice ->>- Bob Hello';
      const eInactMin = await captureParseError(inactiveMinusNoColon);
      const dInactMin = assertValidDiagnostic(
        eInactMin.diagnostic,
        inactiveMinusNoColon,
        'seq-r1-p1-inactive-minus'
      );
      expect(dInactMin.code).toBe('SEQ_MISSING_COLON');
      expect(dInactMin.line).toBe(2);
      expect(dInactMin.suggestion).toBeUndefined();

      const activeMinusNoColon = 'sequenceDiagram\n  activate Alice\n  Alice ->>- Bob Hello';
      const eActMin = await captureParseError(activeMinusNoColon);
      const dActMin = assertValidDiagnostic(
        eActMin.diagnostic,
        activeMinusNoColon,
        'seq-r1-p1-active-minus'
      );
      expect(dActMin.code).toBe('SEQ_MISSING_COLON');
      expect(dActMin.line).toBe(3);
      expect(dActMin.suggestion).toBe('Alice ->>- Bob: Hello');
      await applySuggestionAndVerify(activeMinusNoColon, dActMin.line, dActMin.suggestion);

      const spacedPlusNoColon = 'sequenceDiagram\n  Alice ->> + Bob Hello';
      const eSpPlus = await captureParseError(spacedPlusNoColon);
      const dSpPlus = assertValidDiagnostic(
        eSpPlus.diagnostic,
        spacedPlusNoColon,
        'seq-r1-p1-spaced-plus'
      );
      expect(dSpPlus.code).toBe('SEQ_MISSING_COLON');
      expect(dSpPlus.line).toBe(2);
      expect(dSpPlus.hint).toContain('Bob: Hello');
      expect(dSpPlus.hint).not.toContain('+: Bob');
      expect(dSpPlus.column).toBe('  Alice ->> + Bob'.length + 1);
      await applySuggestionAndVerify(spacedPlusNoColon, dSpPlus.line, dSpPlus.suggestion);

      const spacedMinusNoColon = 'sequenceDiagram\n  Alice ->> - Bob Hello';
      const eSpMin = await captureParseError(spacedMinusNoColon);
      const dSpMin = assertValidDiagnostic(
        eSpMin.diagnostic,
        spacedMinusNoColon,
        'seq-r1-p1-spaced-minus'
      );
      expect(dSpMin.code).toBe('SEQ_MISSING_COLON');
      expect(dSpMin.line).toBe(2);
      expect(dSpMin.hint).toContain('Bob: Hello');
      expect(dSpMin.hint).not.toContain('-: Bob');
      expect(dSpMin.column).toBe('  Alice ->> - Bob'.length + 1);
      expect(dSpMin.suggestion).toBeUndefined();

      // P1 #2: 4 lexer/grammar TRY_FAIL guards — ALL must omit unsafe Try:
      const unsafeGuardCases: readonly { label: string; input: string; expectedCode: string }[] = [
        // NUM token guards
        {
          label: 'num-reverse',
          input: 'sequenceDiagram\n  Alice <- 1: hi',
          expectedCode: 'SEQ_INVALID_ARROW',
        },
        {
          label: 'num-dotted',
          input: 'sequenceDiagram\n  1 ..> Bob: hi',
          expectedCode: 'SEQ_INVALID_ARROW',
        },
        {
          label: 'num-pipe',
          input: 'sequenceDiagram\n  1 ->|hi| Bob',
          expectedCode: 'SEQ_INVALID_ARROW',
        },
        {
          label: 'num-decimal-nocolon',
          input: 'sequenceDiagram\n  1.5 ->> Bob Hello',
          expectedCode: 'SEQ_MISSING_COLON',
        },
        // Space-gated keyword guards
        {
          label: 'space-kw-link',
          input: 'sequenceDiagram\n  Alice <- link foo: hi',
          expectedCode: 'SEQ_INVALID_ARROW',
        },
        {
          label: 'space-kw-properties',
          input: 'sequenceDiagram\n  Alice <- properties foo: hi',
          expectedCode: 'SEQ_INVALID_ARROW',
        },
        // `#` comment stripping guard
        {
          label: 'hash-comment-strip',
          input: 'sequenceDiagram\n  Alice +>>#Bob: hi',
          expectedCode: 'SEQ_INVALID_ARROW',
        },
        // `actor()` + `+`/`-` combination guards
        {
          label: 'central-prefix-plus',
          input: 'sequenceDiagram\n  Alice() +>> Bob: hi',
          expectedCode: 'SEQ_INVALID_ARROW',
        },
        {
          label: 'central-plus-nocolon',
          input: 'sequenceDiagram\n  Alice() ->>+ Bob Hello',
          expectedCode: 'SEQ_MISSING_COLON',
        },
        {
          label: 'central-incomplete-minus',
          input: 'sequenceDiagram\n  Alice() -- -Bob: hi',
          expectedCode: 'SEQ_INVALID_ARROW',
        },
      ];

      for (const tc of unsafeGuardCases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `seq-r1-p2-${tc.label}`);
        expect(diag.code, tc.label).toBe(tc.expectedCode);
        expect(diag.line, tc.label).toBe(2);
        expect(diag.suggestion, `${tc.label} must omit unsafe Try:`).toBeUndefined();
      }

      // Control: bare `link` remains a valid participant token (both standalone & flipped Try:)
      const bareLinkRev = 'sequenceDiagram\n  Alice <- link: hi';
      const eBareLink = await captureParseError(bareLinkRev);
      const dBareLink = assertValidDiagnostic(eBareLink.diagnostic, bareLinkRev, 'seq-r1-p2-link');
      expect(dBareLink.code).toBe('SEQ_INVALID_ARROW');
      expect(dBareLink.line).toBe(2);
      expect(dBareLink.suggestion).toBe('link ->> Alice: hi');
      await applySuggestionAndVerify(bareLinkRev, dBareLink.line, dBareLink.suggestion);

      // P1 #3: Earlier-line zero-FP non-hijack via candidateIndices
      const validPipeActor = 'sequenceDiagram\n  Alice ->> |v1| prod: deploy';
      await expect(mermaidAPI.parse(validPipeActor)).resolves.toBeTruthy();

      const pipeActorThenBad = `${validPipeActor}\n  bad ???`;
      const ePipeBad = await captureParseError(pipeActorThenBad);
      const dPipeBad = assertValidDiagnostic(
        ePipeBad.diagnostic,
        pipeActorThenBad,
        'seq-r1-p3-pipe-actor-no-hijack'
      );
      expect(dPipeBad.line).toBe(3);

      const validDashParticipant = 'sequenceDiagram\n  participant -- foo';
      await expect(mermaidAPI.parse(validDashParticipant)).resolves.toBeTruthy();

      const dashParticipantThenBad = `${validDashParticipant}\n  bad ???`;
      const eDashBad = await captureParseError(dashParticipantThenBad);
      const dDashBad = assertValidDiagnostic(
        eDashBad.diagnostic,
        dashParticipantThenBad,
        'seq-r1-p3-dash-participant-no-hijack'
      );
      expect(dDashBad.line).toBe(3);

      // P1 #4: Stateful activation, inline `; deactivate`, flipArrow create-lifecycle, & `link` registration guards
      const loopHeaderPlus = [
        'sequenceDiagram',
        '  loop Alice ->>+ Bob: retry',
        '    Alice->>Bob: work',
        '  end',
        '  deactive Bob',
      ].join('\n');
      const eLoopPlus = await captureParseError(loopHeaderPlus);
      const dLoopPlus = assertValidDiagnostic(
        eLoopPlus.diagnostic,
        loopHeaderPlus,
        'seq-r1-p4-loop-header-plus'
      );
      expect(dLoopPlus.code).toBe('SEQ_ACTIVATION_SYNTAX');
      expect(dLoopPlus.line).toBe(5);
      expect(dLoopPlus.suggestion).toBeUndefined();

      const inlineSemiDeactivate = [
        'sequenceDiagram',
        '  activate Bob',
        '  Alice->>Bob: hi; deactivate Bob',
        '  deactive Bob',
      ].join('\n');
      const eInlineDeact = await captureParseError(inlineSemiDeactivate);
      const dInlineDeact = assertValidDiagnostic(
        eInlineDeact.diagnostic,
        inlineSemiDeactivate,
        'seq-r1-p4-inline-semi-deactivate'
      );
      expect(dInlineDeact.code).toBe('SEQ_ACTIVATION_SYNTAX');
      expect(dInlineDeact.line).toBe(4);
      expect(dInlineDeact.suggestion).toBeUndefined();

      const createBobFlipWrong = [
        'sequenceDiagram',
        '  create participant Bob',
        '  Alice <- Bob: hi',
      ].join('\n');
      const eCrFlipBad = await captureParseError(createBobFlipWrong);
      const dCrFlipBad = assertValidDiagnostic(
        eCrFlipBad.diagnostic,
        createBobFlipWrong,
        'seq-r1-p4-create-flip-mismatch'
      );
      expect(dCrFlipBad.code).toBe('SEQ_INVALID_ARROW');
      expect(dCrFlipBad.line).toBe(3);
      expect(dCrFlipBad.suggestion).toBeUndefined();

      const createAliceFlipOk = [
        'sequenceDiagram',
        '  create participant Alice',
        '  Alice <- Bob: hi',
      ].join('\n');
      const eCrFlipOk = await captureParseError(createAliceFlipOk);
      const dCrFlipOk = assertValidDiagnostic(
        eCrFlipOk.diagnostic,
        createAliceFlipOk,
        'seq-r1-p4-create-flip-ok'
      );
      expect(dCrFlipOk.code).toBe('SEQ_INVALID_ARROW');
      expect(dCrFlipOk.line).toBe(3);
      expect(dCrFlipOk.suggestion).toBe('Bob ->> Alice: hi');
      await applySuggestionAndVerify(createAliceFlipOk, dCrFlipOk.line, dCrFlipOk.suggestion);

      const linkBeforeCreate = [
        'sequenceDiagram',
        '  link Alice: Home @ https://example.com',
        '  create Alice',
        '  Bob->>Alice: hi',
      ].join('\n');
      const eLinkCr = await captureParseError(linkBeforeCreate);
      const dLinkCr = assertValidDiagnostic(
        eLinkCr.diagnostic,
        linkBeforeCreate,
        'seq-r1-p4-link-before-create'
      );
      expect(dLinkCr.code).toBe('SEQ_PARTICIPANT_SYNTAX');
      expect(dLinkCr.line).toBe(3);
      expect(dLinkCr.suggestion).toBeUndefined();
    });
  });
});
