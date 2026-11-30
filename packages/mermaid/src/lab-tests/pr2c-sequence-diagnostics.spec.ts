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
});
