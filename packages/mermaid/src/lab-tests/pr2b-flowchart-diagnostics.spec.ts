// cspell:ignore classdef endnode fullwidth getuser lbracket linkstyle lparen lquote mygroup rbracket rparen rquote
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

interface FlowchartMistakeCase {
  id: string;
  input: string;
  expectedCode: string;
  expectedLines: readonly number[];
  expectedColumn?: number;
  hintPattern: RegExp;
  forbiddenText?: string;
  expectedRawMessagePrefix?: string;
}

const FLOWCHART_MISTAKES: readonly FlowchartMistakeCase[] = [
  {
    id: 'err-01-flow-unclosed-subgraph',
    input: ['flowchart TD', '  subgraph Backend', '    A[API] --> B[DB]'].join('\n'),
    expectedCode: 'UNCLOSED_SUBGRAPH',
    expectedLines: [2, 3],
    hintPattern: /line\s+2.*\bend\b|\bend\b.*line\s+2/i,
  },
  {
    id: 'err-02-flow-single-dash-arrow',
    input: ['flowchart TD', '  A[Start] -> B[End]'].join('\n'),
    expectedCode: 'FLOW_SINGLE_DASH_ARROW',
    expectedLines: [2],
    expectedColumn: 12,
    hintPattern: /-->/,
  },
  {
    id: 'err-07b-flow-single-dash-shifted',
    input: [
      '---',
      'title: Checkout Flow',
      'config:',
      '  theme: default',
      '---',
      '%% comment line 6',
      '%% comment line 7',
      'flowchart TD',
      '  A[Cart] -> B[Pay]',
    ].join('\n'),
    expectedCode: 'FLOW_SINGLE_DASH_ARROW',
    expectedLines: [9],
    expectedColumn: 11,
    hintPattern: /-->/,
    expectedRawMessagePrefix: 'Parse error on line 2:',
  },
  {
    id: 'err-03-flow-unclosed-quote',
    input: ['flowchart TD', '  A["Hello] --> B'].join('\n'),
    expectedCode: 'FLOW_UNCLOSED_QUOTE',
    expectedLines: [2],
    hintPattern: /quote|"/i,
  },
  {
    id: 'err-04-flow-unclosed-bracket',
    input: ['flowchart TD', '  A[Start --> B'].join('\n'),
    expectedCode: 'FLOW_UNCLOSED_BRACKET',
    expectedLines: [2],
    hintPattern: /bracket|\[|]|unclosed/i,
  },
  {
    id: 'err-08c-header-missing-space-graphTD',
    input: ['graphTD', '  A --> B'].join('\n'),
    expectedCode: 'HEADER_MISSING_SPACE',
    expectedLines: [1],
    hintPattern: /graph TD/,
  },
  {
    id: 'err-09a-flow-linkstyle-oob',
    input: ['flowchart TD', '  A --> B', '  linkStyle 5 stroke:#ff3'].join('\n'),
    expectedCode: 'FLOW_LINKSTYLE_OOB',
    expectedLines: [3],
    hintPattern: /linkstyle|default|0/i,
  },
  {
    id: 'err-09b-flow-linkstyle-no-edges',
    input: ['flowchart TD', '  A[Solo]', '  linkStyle 0 stroke:#ff3'].join('\n'),
    expectedCode: 'FLOW_LINKSTYLE_NO_EDGES',
    expectedLines: [3],
    hintPattern: /edge|linkstyle/i,
    forbiddenText: 'and -1',
  },
  {
    id: 'err-10-flow-bare-subgraph',
    input: ['flowchart TD', '  subgraph', '    A --> B', '  end'].join('\n'),
    expectedCode: 'FLOW_BARE_SUBGRAPH',
    expectedLines: [2],
    hintPattern: /subgraph\s+mygroup|subgraph.*(?:id|title)/i,
  },
  {
    id: 'err-11-flow-unquoted-special-label',
    input: ['flowchart TD', '  A[getUser(id)] --> B[Done]'].join('\n'),
    expectedCode: 'FLOW_UNQUOTED_SPECIAL_LABEL',
    expectedLines: [2],
    hintPattern: /a\["getuser\(id\)"]|quote|"/i,
  },
  {
    id: 'err-12-flow-reserved-end-keyword',
    input: ['flowchart TD', '  start --> end'].join('\n'),
    expectedCode: 'FLOW_RESERVED_END_KEYWORD',
    expectedLines: [2],
    hintPattern: /\bend\b|endnode\["end"]|reserved/i,
  },
];

interface FullwidthFlowchartCase {
  name: string;
  input: string;
  expectedLine: number;
  expectedColumn: number;
  expectedVisualColumn: number;
  expectedReplacement: string;
}

const FULLWIDTH_FLOWCHART_MATRIX: readonly FullwidthFlowchartCase[] = [
  {
    name: 'fullwidth-lparen-line3-col12',
    input: ['flowchart TD', '  A[开始] --> B[处理]', '  用户登录Node1（验证） --> End'].join('\n'),
    expectedLine: 3,
    expectedColumn: 12,
    expectedVisualColumn: 16,
    expectedReplacement: '(',
  },
  {
    name: 'fullwidth-rparen',
    input: ['flowchart TD', '  用户A） --> B'].join('\n'),
    expectedLine: 2,
    expectedColumn: 6,
    expectedVisualColumn: 8,
    expectedReplacement: ')',
  },
  {
    name: 'fullwidth-lbracket-err05',
    input: ['flowchart TD', '  用户A【登录】 --> 用户B（首页）'].join('\n'),
    expectedLine: 2,
    expectedColumn: 6,
    expectedVisualColumn: 8,
    expectedReplacement: '[',
  },
  {
    name: 'fullwidth-rbracket',
    input: ['flowchart TD', '  用户A】 --> B'].join('\n'),
    expectedLine: 2,
    expectedColumn: 6,
    expectedVisualColumn: 8,
    expectedReplacement: ']',
  },
  {
    name: 'fullwidth-colon-classdef',
    input: ['flowchart TD', '  classDef err fill：#fee'].join('\n'),
    expectedLine: 2,
    expectedColumn: 20,
    expectedVisualColumn: 20,
    expectedReplacement: ':',
  },
  {
    name: 'fullwidth-semicolon',
    input: ['flowchart TD', '  用户A --> B；C --> D'].join('\n'),
    expectedLine: 2,
    expectedColumn: 12,
    expectedVisualColumn: 14,
    expectedReplacement: ';',
  },
  {
    name: 'fullwidth-lquote',
    input: ['flowchart TD', '  用户A --> “结束”'].join('\n'),
    expectedLine: 2,
    expectedColumn: 11,
    expectedVisualColumn: 13,
    expectedReplacement: '"',
  },
  {
    name: 'fullwidth-rquote',
    input: ['flowchart TD', '  用户A --> ”结束'].join('\n'),
    expectedLine: 2,
    expectedColumn: 11,
    expectedVisualColumn: 13,
    expectedReplacement: '"',
  },
  {
    name: 'fullwidth-arrow',
    input: ['flowchart TD', '  用户A ——> 用户B'].join('\n'),
    expectedLine: 2,
    expectedColumn: 7,
    expectedVisualColumn: 9,
    expectedReplacement: '-->',
  },
];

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

describe('PR #2B Flowchart Common Mistakes & Chinese Full-Width Diagnostics', () => {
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

  describe('1. Flowchart Common Mistakes Catalog', () => {
    for (const mistake of FLOWCHART_MISTAKES) {
      it(`diagnoses ${mistake.id} (${mistake.expectedCode}) cleanly`, async () => {
        const err = await captureParseError(mistake.input);
        const diag = assertValidDiagnostic(err.diagnostic, mistake.input, mistake.id);

        expect(diag.code).toBe(mistake.expectedCode);
        const expectedLineList = mistake.expectedLines.join(', ');
        expect(
          mistake.expectedLines.includes(diag.line),
          `Expected line in [${expectedLineList}] for ${mistake.id}, got ${diag.line}`
        ).toBe(true);

        if (mistake.expectedColumn !== undefined) {
          expect(diag.column, `Column mismatch for ${mistake.id}`).toBe(mistake.expectedColumn);
        }

        expect(diag.hint, `Expected actionable hint for ${mistake.id}`).toBeDefined();
        expect(diag.hint).toMatch(mistake.hintPattern);
        expect(diag.formatted).toContain(diag.hint!);

        if (mistake.forbiddenText) {
          expect(err.message).not.toContain(mistake.forbiddenText);
          expect(diag.message).not.toContain(mistake.forbiddenText);
          expect(diag.formatted).not.toContain(mistake.forbiddenText);
        }

        if (mistake.expectedRawMessagePrefix) {
          expect(err.message).toContain(mistake.expectedRawMessagePrefix);
        }
      });
    }

    it('preserves native out-of-bounds message text for linkStyle while avoiding TypeError', async () => {
      const oobInput = ['flowchart TD', '  A --> B', '  linkStyle 5 stroke:#ff3'].join('\n');
      const oobErr = await captureParseError(oobInput);
      expect(oobErr.message).toContain('out of bounds');
      expect(oobErr.message).toContain('linkStyle');
      expect(oobErr.diagnostic?.code).toBe('FLOW_LINKSTYLE_OOB');
      expect(oobErr.diagnostic?.line).toBe(3);

      const noEdgesInput = ['flowchart TD', '  A[Solo]', '  linkStyle 0 stroke:#ff3'].join('\n');
      const noEdgesErr = await captureParseError(noEdgesInput);
      expect(noEdgesErr.message).not.toContain('and -1');
      expect(noEdgesErr.message).toMatch(/no edges|0 edges/i);
      expect(noEdgesErr.diagnostic?.code).toBe('FLOW_LINKSTYLE_NO_EDGES');
      expect(noEdgesErr.diagnostic?.line).toBe(3);
    });

    it('reports FLOW_UNCLOSED_BRACKET at C[End on multi-node & chains without false special-label match', async () => {
      const chainInput = ['flowchart TD', '  A[Start] & B[Middle] --> C[End'].join('\n');
      const err = await captureParseError(chainInput);
      const diag = assertValidDiagnostic(err.diagnostic, chainInput, 'multi-node-amp-unclosed');

      expect(diag.code).toBe('FLOW_UNCLOSED_BRACKET');
      expect(diag.code).not.toBe('FLOW_UNQUOTED_SPECIAL_LABEL');
      expect(diag.line).toBe(2);
      // Must point at `C[End` (col 28..29), never earlier closed nodes `A[Start]` or `B[Middle]`.
      expect(diag.column).toBeGreaterThanOrEqual(28);
      expect(diag.column).toBeLessThanOrEqual(29);
    });
  });

  describe('2. First-Class Chinese Full-Width Punctuation & Zero False Positives (D-011 / D-013)', () => {
    for (const item of FULLWIDTH_FLOWCHART_MATRIX) {
      it(`pinpoints ${item.name} with CJK-aligned caret and Chinese ASCII replacement hint`, async () => {
        const err = await captureParseError(item.input);
        const diag = assertValidDiagnostic(err.diagnostic, item.input, item.name);

        expect(diag.code).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line).toBe(item.expectedLine);
        expect(diag.column).toBe(item.expectedColumn);
        expect(diag.visualColumn).toBe(item.expectedVisualColumn);
        expect(diag.pointer.indexOf('^')).toBe(item.expectedVisualColumn - 1);

        const expectedLoc = `第 ${item.expectedLine} 行第 ${item.expectedColumn} 列是全角`;
        expect(diag.hint).toContain(expectedLoc);
        expect(diag.hint).toContain(`请改成半角 ${item.expectedReplacement}`);
      });
    }

    it('guides replacing BOTH full-width （ and ： on the D-013 mixed Chinese flowchart line', async () => {
      const mixedInput = [
        'flowchart TD',
        '  A[开始下单] --> B[风控审核]',
        '  用户登录（鉴权）：结果 --> 订单创建',
      ].join('\n');

      const err = await captureParseError(mixedInput);
      const diag = assertValidDiagnostic(err.diagnostic, mixedInput, 'd013-mixed-fullwidth');

      expect(diag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diag.line).toBe(3);
      expect(diag.column).toBe(7);
      expect(diag.visualColumn).toBe(11);
      expect(diag.pointer.indexOf('^')).toBe(10);
      expect(diag.sourceLine).toBe('  用户登录（鉴权）：结果 --> 订单创建');
      expect(diag.hint).toContain('第 3 行第 7 列是全角');
      expect(diag.hint).toContain('请改成半角 (');
      expect(diag.hint).toContain('：');
      expect(diag.hint).toContain(':');
    });

    it('does not falsely flag valid Chinese punctuation inside flowchart node labels when a later line fails', async () => {
      const input = ['flowchart TD', '  A(步骤：一) --> B', '  E -> F'].join('\n');
      const err = await captureParseError(input);
      const diag = assertValidDiagnostic(err.diagnostic, input, 'cjk-valid-node-label');

      expect(diag.line).toBe(3);
      expect(diag.sourceLine).toBe('  E -> F');
      expect(diag.code).toBe('FLOW_SINGLE_DASH_ARROW');
      expect(diag.code).not.toBe('FULLWIDTH_PUNCTUATION');
    });

    it('does not falsely flag valid Chinese punctuation inside flowchart edge labels when a later line fails', async () => {
      const input = ['flowchart TD', '  A -->|标签：通过| B', '  E -> F'].join('\n');
      const err = await captureParseError(input);
      const diag = assertValidDiagnostic(err.diagnostic, input, 'cjk-valid-edge-label');

      expect(diag.line).toBe(3);
      expect(diag.sourceLine).toBe('  E -> F');
      expect(diag.code).toBe('FLOW_SINGLE_DASH_ARROW');
      expect(diag.code).not.toBe('FULLWIDTH_PUNCTUATION');
    });

    it('does not falsely flag valid Chinese smart quotes inside [...] labels when a later line fails', async () => {
      const input = ['flowchart TD', '  A[点击“确定”] --> B', '  C -> D'].join('\n');
      const err = await captureParseError(input);
      const diag = assertValidDiagnostic(err.diagnostic, input, 'cjk-valid-smart-quotes-label');

      expect(diag.line).toBe(3);
      expect(diag.sourceLine).toBe('  C -> D');
      expect(diag.code).toBe('FLOW_SINGLE_DASH_ARROW');
      expect(diag.code).not.toBe('FULLWIDTH_PUNCTUATION');
    });
  });

  describe('3. Downstream Compatibility Lock & Adversarial ReDoS Budget', () => {
    it('keeps Jison Flowchart error.message, error.str, and error.hash intact while attaching diagnostic', async () => {
      const bareInput = ['flowchart TD', '  A -> B'].join('\n');
      const fmInput = ['---', 'title: Flow Lock', '---', 'flowchart TD', '  A -> B'].join('\n');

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

      expect(bareErr.diagnostic?.code).toBe('FLOW_SINGLE_DASH_ARROW');
      expect(bareErr.diagnostic?.line).toBe(2);
      expect(fmErr.diagnostic?.code).toBe('FLOW_SINGLE_DASH_ARROW');
      expect(fmErr.diagnostic?.line).toBe(5);
    });

    it('diagnoses ~50KB adversarial Flowchart inputs in strictly linear time (<100ms)', async () => {
      // Warm up JIT once.
      await captureParseError('flowchart TD\n  A[Start --> B');

      // 47KB unclosed bracket line (stays under default 50KB maxTextSize so Jison + diagnostics scan all 47KB).
      const adversarialFlow = `flowchart TD\n  A[${'a'.repeat(47_000)} -> B`;
      expect(adversarialFlow.length).toBeLessThanOrEqual(50_000);
      expect(adversarialFlow.length).toBeGreaterThan(45_000);

      const parseStart = performance.now();
      const err = await captureParseError(adversarialFlow);
      const parseElapsedMs = performance.now() - parseStart;
      expect(err.diagnostic?.line).toBe(2);
      expect(parseElapsedMs).toBeLessThan(100);

      // Direct 50KB full-width & bracket scan through buildErrorDiagnostic.
      const giantRaw = `flowchart TD\n  ${'（'.repeat(50_000)}`;
      expect(giantRaw.length).toBeGreaterThan(50_000);
      const diagStart = performance.now();
      const diag = buildErrorDiagnostic(new Error('Lexical error on line 2.'), giantRaw, {
        diagramType: 'flowchart-v2',
      });
      const diagElapsedMs = performance.now() - diagStart;

      expect(diag.line).toBe(2);
      expect(diag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diagElapsedMs).toBeLessThan(100);

      // Additional 50KB O(N) bracket-nesting & unquoted-label DoS probes.
      const bracketProbes = [
        `flowchart TD\n  ${'['.repeat(48_000)}`,
        `flowchart TD\n  ${'a['.repeat(20_000)}]`,
      ];
      for (const probe of bracketProbes) {
        const probeStart = performance.now();
        const probeDiag = buildErrorDiagnostic(new Error('Parse error on line 2:'), probe, {
          diagramType: 'flowchart-v2',
        });
        const probeElapsedMs = performance.now() - probeStart;

        expect(probeDiag.line).toBe(2);
        expect(probeElapsedMs).toBeLessThan(100);
      }
    });
  });
});
