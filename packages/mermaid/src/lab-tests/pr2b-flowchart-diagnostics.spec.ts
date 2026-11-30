// cspell:ignore classdef endnode fullwidth getuser hexagonish lbracket linkstyle lparen lquote mygroup rbracket rparen rquote subproc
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
  expectedSuggestion?: string;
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
    expectedSuggestion: 'end',
  },
  {
    id: 'err-02-flow-single-dash-arrow',
    input: ['flowchart TD', '  A[Start] -> B[End]'].join('\n'),
    expectedCode: 'FLOW_SINGLE_DASH_ARROW',
    expectedLines: [2],
    expectedColumn: 12,
    hintPattern: /-->/,
    expectedSuggestion: 'A[Start] --> B[End]',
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
    expectedSuggestion: 'A[Cart] --> B[Pay]',
    expectedRawMessagePrefix: 'Parse error on line 2:',
  },
  {
    id: 'err-03-flow-unclosed-quote',
    input: ['flowchart TD', '  A["Hello] --> B'].join('\n'),
    expectedCode: 'FLOW_UNCLOSED_QUOTE',
    expectedLines: [2],
    hintPattern: /quote|"/i,
    expectedSuggestion: 'A["Hello"] --> B',
  },
  {
    id: 'err-04-flow-unclosed-bracket',
    input: ['flowchart TD', '  A[Start --> B'].join('\n'),
    expectedCode: 'FLOW_UNCLOSED_BRACKET',
    expectedLines: [2],
    hintPattern: /bracket|\[|]|unclosed/i,
    expectedSuggestion: 'A[Start] --> B',
  },
  {
    id: 'err-08c-header-missing-space-graphTD',
    input: ['graphTD', '  A --> B'].join('\n'),
    expectedCode: 'HEADER_MISSING_SPACE',
    expectedLines: [1],
    hintPattern: /graph TD/,
    expectedSuggestion: 'graph TD',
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
    expectedSuggestion: 'subgraph MyGroup',
  },
  {
    id: 'err-11-flow-unquoted-special-label',
    input: ['flowchart TD', '  A[getUser(id)] --> B[Done]'].join('\n'),
    expectedCode: 'FLOW_UNQUOTED_SPECIAL_LABEL',
    expectedLines: [2],
    hintPattern: /a\["getuser\(id\)"]|quote|"/i,
    expectedSuggestion: 'A["getUser(id)"] --> B[Done]',
  },
  {
    id: 'err-12-flow-reserved-end-keyword',
    input: ['flowchart TD', '  start --> end'].join('\n'),
    expectedCode: 'FLOW_RESERVED_END_KEYWORD',
    expectedLines: [2],
    hintPattern: /\bend\b|endnode\["end"]|reserved/i,
    expectedSuggestion: 'start --> End',
  },
];

interface FullwidthFlowchartCase {
  name: string;
  input: string;
  expectedLine: number;
  expectedColumn: number;
  expectedVisualColumn: number;
  expectedToken: string;
  expectedReplacement: string;
}

const FULLWIDTH_FLOWCHART_MATRIX: readonly FullwidthFlowchartCase[] = [
  {
    name: 'fullwidth-lparen-line3-col12',
    input: ['flowchart TD', '  A[开始] --> B[处理]', '  用户登录Node1（验证） --> End'].join('\n'),
    expectedLine: 3,
    expectedColumn: 12,
    expectedVisualColumn: 16,
    expectedToken: '（',
    expectedReplacement: '(',
  },
  {
    name: 'fullwidth-rparen',
    input: ['flowchart TD', '  用户A） --> B'].join('\n'),
    expectedLine: 2,
    expectedColumn: 6,
    expectedVisualColumn: 8,
    expectedToken: '）',
    expectedReplacement: ')',
  },
  {
    name: 'fullwidth-lbracket-err05',
    input: ['flowchart TD', '  用户A【登录】 --> 用户B（首页）'].join('\n'),
    expectedLine: 2,
    expectedColumn: 6,
    expectedVisualColumn: 8,
    expectedToken: '【',
    expectedReplacement: '[',
  },
  {
    name: 'fullwidth-rbracket',
    input: ['flowchart TD', '  用户A】 --> B'].join('\n'),
    expectedLine: 2,
    expectedColumn: 6,
    expectedVisualColumn: 8,
    expectedToken: '】',
    expectedReplacement: ']',
  },
  {
    name: 'fullwidth-colon-classdef',
    input: ['flowchart TD', '  classDef err fill：#fee'].join('\n'),
    expectedLine: 2,
    expectedColumn: 20,
    expectedVisualColumn: 20,
    expectedToken: '：',
    expectedReplacement: ':',
  },
  {
    name: 'fullwidth-semicolon',
    input: ['flowchart TD', '  用户A --> B；C --> D'].join('\n'),
    expectedLine: 2,
    expectedColumn: 12,
    expectedVisualColumn: 14,
    expectedToken: '；',
    expectedReplacement: ';',
  },
  {
    name: 'fullwidth-lquote',
    input: ['flowchart TD', '  用户A --> “结束”'].join('\n'),
    expectedLine: 2,
    expectedColumn: 11,
    expectedVisualColumn: 13,
    expectedToken: '“',
    expectedReplacement: '"',
  },
  {
    name: 'fullwidth-rquote',
    input: ['flowchart TD', '  用户A --> ”结束'].join('\n'),
    expectedLine: 2,
    expectedColumn: 11,
    expectedVisualColumn: 13,
    expectedToken: '”',
    expectedReplacement: '"',
  },
  {
    name: 'fullwidth-arrow',
    input: ['flowchart TD', '  用户A ——> 用户B'].join('\n'),
    expectedLine: 2,
    expectedColumn: 7,
    expectedVisualColumn: 9,
    expectedToken: '——>',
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

        if (mistake.expectedSuggestion !== undefined) {
          expect(diag.suggestion, `Suggestion mismatch for ${mistake.id}`).toBe(
            mistake.expectedSuggestion
          );
          expect(diag.formatted).toContain('Try:');
          expect(diag.formatted).toContain(mistake.expectedSuggestion);
        }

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

    it('pinpoints exact line 4 and corrected suggestion when an earlier linkStyle is valid', async () => {
      const multiLinkStyle = [
        'flowchart TD',
        '  A --> B',
        '  linkStyle 0 stroke:#0f0',
        '  linkStyle 5 stroke:#ff3',
      ].join('\n');

      const err = await captureParseError(multiLinkStyle);
      const diag = assertValidDiagnostic(err.diagnostic, multiLinkStyle, 'multi-linkstyle-oob');

      expect(diag.code).toBe('FLOW_LINKSTYLE_OOB');
      expect(diag.line).toBe(4);
      expect(diag.sourceLine).toBe('  linkStyle 5 stroke:#ff3');
      expect(diag.suggestion).toBe('linkStyle 0 stroke:#ff3');
      expect(diag.formatted).toContain('Try:');
      expect(diag.formatted).toContain('linkStyle 0 stroke:#ff3');
    });

    it('closes matching outer delimiters on FLOW_UNCLOSED_QUOTE and compound LIFO shapes on FLOW_UNCLOSED_BRACKET', async () => {
      const quotedParen = ['flowchart TD', '  A["fn(x)] --> B'].join('\n');
      const quoteErr = await captureParseError(quotedParen);
      const quoteDiag = assertValidDiagnostic(
        quoteErr.diagnostic,
        quotedParen,
        'unclosed-quote-matching-delim'
      );
      expect(quoteDiag.code).toBe('FLOW_UNCLOSED_QUOTE');
      expect(quoteDiag.line).toBe(2);
      expect(quoteDiag.suggestion).toBe('A["fn(x)"] --> B');

      const compoundCylinder = ['flowchart TD', '  A[(DB --> B'].join('\n');
      const cylErr = await captureParseError(compoundCylinder);
      const cylDiag = assertValidDiagnostic(
        cylErr.diagnostic,
        compoundCylinder,
        'unclosed-bracket-compound-lifo'
      );
      expect(cylDiag.code).toBe('FLOW_UNCLOSED_BRACKET');
      expect(cylDiag.line).toBe(2);
      expect(cylDiag.suggestion).toBe('A[(DB)] --> B');
    });
  });

  describe('2. First-Class Chinese Full-Width Punctuation & Zero False Positives (D-011 / D-013 / D-014)', () => {
    for (const item of FULLWIDTH_FLOWCHART_MATRIX) {
      it(`pinpoints ${item.name} with CJK-aligned caret and English multi-line replacement hint`, async () => {
        const err = await captureParseError(item.input);
        const diag = assertValidDiagnostic(err.diagnostic, item.input, item.name);

        expect(diag.code).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line).toBe(item.expectedLine);
        expect(diag.column).toBe(item.expectedColumn);
        expect(diag.visualColumn).toBe(item.expectedVisualColumn);
        expect(diag.pointer.indexOf('^')).toBe(item.expectedVisualColumn - 1);

        const expectedLineHint = `line ${item.expectedLine}, col ${item.expectedColumn}: full-width '${item.expectedToken}' -> use '${item.expectedReplacement}'`;
        expect(diag.hint).toContain(expectedLineHint);
        expect(diag.hint).not.toMatch(/第\s*\d+\s*行第\s*\d+\s*列/);
        expect(diag.suggestion).toBeDefined();
        expect(diag.formatted).toContain('Try:');
        expect(diag.formatted).toContain(diag.suggestion!);
      });
    }

    it('lists every full-width issue on its own line and emits copy-pastable suggestion for mixed Chinese flowchart', async () => {
      const mixedInput = [
        'flowchart TD',
        '  A[开始下单] --> B[风控审核]',
        '  用户登录（鉴权）：结果 --> 订单创建',
      ].join('\n');

      const err = await captureParseError(mixedInput);
      const diag = assertValidDiagnostic(err.diagnostic, mixedInput, 'd014-mixed-fullwidth');

      expect(diag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diag.line).toBe(3);
      expect(diag.column).toBe(7);
      expect(diag.visualColumn).toBe(11);
      expect(diag.pointer.indexOf('^')).toBe(10);
      expect(diag.sourceLine).toBe('  用户登录（鉴权）：结果 --> 订单创建');

      const hintLines = (diag.hint ?? '').split('\n').map((line) => line.trim());
      expect(hintLines).toContain("line 3, col 7: full-width '（' -> use '('");
      expect(hintLines).toContain("line 3, col 10: full-width '）' -> use ')'");
      expect(hintLines).toContain("line 3, col 11: full-width '：' -> use ':'");
      expect(diag.hint).not.toMatch(/第\s*\d+\s*行第\s*\d+\s*列/);

      expect(diag.suggestion).toBe('用户登录(鉴权):结果 --> 订单创建');
      expect(diag.formatted).toContain('Try:');
      expect(diag.formatted).toContain('用户登录(鉴权):结果 --> 订单创建');
    });

    it('caps >6 full-width issues with overflow summary and expands errorRenderer SVG viewBox safely', async () => {
      const overflowInput = ['flowchart TD', '  甲（一）【二】：三；四“五” --> 乙'].join('\n');

      const err = await captureParseError(overflowInput);
      const diag = assertValidDiagnostic(err.diagnostic, overflowInput, 'fullwidth-overflow-cap');

      expect(diag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diag.line).toBe(2);

      const hintLines = (diag.hint ?? '').split('\n').map((line) => line.trim());
      const issueLines = hintLines.filter((line) => /^line 2, col \d+: full-width /.test(line));
      expect(issueLines).toHaveLength(6);
      expect(diag.hint).toContain('... and 2 more on line 2');
      expect(diag.suggestion).toBe('甲(一)[二]:三;四"五" --> 乙');

      const container = document.createElement('div');
      document.body.append(container);
      await expect(
        mermaidAPI.render('pr2b-fw-overflow-svg', overflowInput, container)
      ).rejects.toThrow();

      const svgEl = container.querySelector('svg');
      expect(svgEl).not.toBeNull();
      const viewBoxParts = (svgEl!.getAttribute('viewBox') ?? '').trim().split(/\s+/);
      expect(Number(viewBoxParts[3])).toBeGreaterThan(920);

      expect(svgEl!.querySelectorAll('img, script, iframe, foreignObject')).toHaveLength(0);
      const parsedDoc = new DOMParser().parseFromString(container.innerHTML, 'text/html');
      expect(parsedDoc.querySelectorAll('img, script, iframe, foreignObject')).toHaveLength(0);
      for (const el of [...parsedDoc.querySelectorAll('*')]) {
        for (const attr of [...el.attributes]) {
          expect(attr.name.toLowerCase()).not.toMatch(/^on/);
        }
      }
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
      expect((err.diagnostic?.suggestion ?? '').length).toBeLessThanOrEqual(200);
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
      expect((diag.hint ?? '').length).toBeLessThanOrEqual(500);
      expect((diag.suggestion ?? '').length).toBeLessThanOrEqual(200);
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
        expect((probeDiag.hint ?? '').length).toBeLessThanOrEqual(500);
        expect((probeDiag.suggestion ?? '').length).toBeLessThanOrEqual(200);
        expect(probeElapsedMs).toBeLessThan(100);
      }
    });
  });

  describe('4. PR #2B-2 Deep Hardening: Zero-FP CJK, v11 @{...} YAML/Shapes, Arrows, Pipes, Extra End & Headers', () => {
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

    it('never hijacks valid CJK parens inside unclosed shapes, unclosed pipes, or inline edge labels', async () => {
      // Unclosed `[` containing valid CJK parens -> FLOW_UNCLOSED_BRACKET (NOT FULLWIDTH_PUNCTUATION!)
      const unclosedSq = [
        'flowchart TD',
        '  A[用户（前端）] --> B[订单（后端）',
        '  B --> C[完成]',
      ].join('\n');
      const e1 = await captureParseError(unclosedSq);
      const d1 = assertValidDiagnostic(e1.diagnostic, unclosedSq, 'flow-cjk-unclosed-sq');
      expect(d1.code).toBe('FLOW_UNCLOSED_BRACKET');
      expect(d1.line).toBe(2);
      expect(d1.column).toBe(18);
      expect(d1.hint).toContain('line 2, column 18');
      expect(d1.suggestion).toBe('A[用户（前端）] --> B[订单（后端）]');
      await applySuggestionAndVerify(unclosedSq, d1.line, d1.suggestion);

      // Unclosed `(` containing valid CJK parens -> FLOW_UNCLOSED_BRACKET
      const unclosedPar = [
        'flowchart TD',
        '  A[用户（前端）] --> B(订单（后端）',
        '  B --> C',
      ].join('\n');
      const e2 = await captureParseError(unclosedPar);
      const d2 = assertValidDiagnostic(e2.diagnostic, unclosedPar, 'flow-cjk-unclosed-par');
      expect(d2.code).toBe('FLOW_UNCLOSED_BRACKET');
      expect(d2.line).toBe(2);
      expect(d2.suggestion).toBe('A[用户（前端）] --> B(订单（后端）)');
      await applySuggestionAndVerify(unclosedPar, d2.line, d2.suggestion);

      // Unclosed `|` containing valid CJK parens -> FLOW_UNCLOSED_PIPE
      const unclosedPipe = ['flowchart TD', '  A[登录] -->|提交（主） B[完成]'].join('\n');
      const e3 = await captureParseError(unclosedPipe);
      const d3 = assertValidDiagnostic(e3.diagnostic, unclosedPipe, 'flow-cjk-unclosed-pipe');
      expect(d3.code).toBe('FLOW_UNCLOSED_PIPE');
      expect(d3.line).toBe(2);
      expect(d3.column).toBe(12);
      expect(d3.hint).toContain('line 2, column 12');
      expect(d3.suggestion).toBe('A[登录] -->|提交（主）| B[完成]');
      await applySuggestionAndVerify(unclosedPipe, d3.line, d3.suggestion);

      // Valid inline edge label `A -- 标签（主） --> B` MUST NOT hijack next-line arrow error
      const inlineCjk = ['flowchart TD', '  A -- 标签（主） --> B', '  B -> C'].join('\n');
      const e4 = await captureParseError(inlineCjk);
      const d4 = assertValidDiagnostic(e4.diagnostic, inlineCjk, 'flow-cjk-inline-edge-no-hijack');
      expect(d4.code).toBe('FLOW_SINGLE_DASH_ARROW');
      expect(d4.line).toBe(3);
      expect(d4.suggestion).toBe('B --> C');
      await applySuggestionAndVerify(inlineCjk, d4.line, d4.suggestion);

      const inlineCjkEq = ['flowchart TD', '  A -- 标签（主） --> B', '  B => C'].join('\n');
      const e5 = await captureParseError(inlineCjkEq);
      const d5 = assertValidDiagnostic(e5.diagnostic, inlineCjkEq, 'flow-cjk-inline-edge-eq');
      expect(d5.code).toBe('FLOW_INVALID_ARROW');
      expect(d5.line).toBe(3);
      expect(d5.suggestion).toBe('B ==> C');
      await applySuggestionAndVerify(inlineCjkEq, d5.line, d5.suggestion);
    });

    it('catches full-width/mixed arrows, subgraph titles, header full-width colons, and @｛...｝ with live-verified Try:', async () => {
      const arrowCases: readonly [string, string][] = [
        ['  A[登录] －－> B[首页]', 'A[登录] --> B[首页]'],
        ['  A[登录] -》 B[首页]', 'A[登录] --> B[首页]'],
        ['  A[登录] --＞ B[首页]', 'A[登录] --> B[首页]'],
        ['  A[登录] ＝＝> B[首页]', 'A[登录] ==> B[首页]'],
      ];
      for (const [badLine, expectedTry] of arrowCases) {
        const input = `flowchart TD\n${badLine}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(
          err.diagnostic,
          input,
          `flow-fw-arrow-${badLine.trim()}`
        );
        expect(diag.code).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line).toBe(2);
        expect(diag.suggestion).toBe(expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      // Bare `subgraph 用户（组）` must suggest quoted `subgraph "用户（组）"` (NOT invalid `subgraph 用户(组)`)
      const sgFw = ['flowchart TD', '  subgraph 用户（组）', '    A --> B', '  end'].join('\n');
      const sgErr = await captureParseError(sgFw);
      const sgDiag = assertValidDiagnostic(sgErr.diagnostic, sgFw, 'flow-fw-subgraph-title');
      expect(sgDiag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(sgDiag.line).toBe(2);
      expect(sgDiag.suggestion).toBe('subgraph "用户（组）"');
      await applySuggestionAndVerify(sgFw, sgDiag.line, sgDiag.suggestion);

      // Header trailing full-width colon `flowchart TD：` -> `Try: flowchart TD` (NOT invalid `flowchart TD:`)
      const hdrFw = ['flowchart TD：', '  A --> B'].join('\n');
      const hdrErr = await captureParseError(hdrFw);
      const hdrDiag = assertValidDiagnostic(hdrErr.diagnostic, hdrFw, 'flow-fw-header-colon');
      expect(hdrDiag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(hdrDiag.line).toBe(1);
      expect(hdrDiag.suggestion).toBe('flowchart TD');
      await applySuggestionAndVerify(hdrFw, hdrDiag.line, hdrDiag.suggestion);

      // Outer full-width braces `A@｛ ... ｝`
      const fwBraces = ['flowchart TD', '  A@｛ shape: rect， label: "订单（主）" ｝'].join('\n');
      const fbErr = await captureParseError(fwBraces);
      const fbDiag = assertValidDiagnostic(fbErr.diagnostic, fwBraces, 'flow-fw-node-braces');
      expect(fbDiag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(fbDiag.line).toBe(2);
      expect(fbDiag.suggestion).toBe('A@{ shape: rect, label: "订单（主）" }');
      await applySuggestionAndVerify(fwBraces, fbDiag.line, fbDiag.suggestion);
    });

    it('diagnoses v11 A@{...} YAML metadata and unknown shape errors without FRONTMATTER_INVALID_YAML hijack', async () => {
      const fwComma = ['flowchart TD', '  A@{ shape: rect， label: "订单" }'].join('\n');
      const e1 = await captureParseError(fwComma);
      const d1 = assertValidDiagnostic(e1.diagnostic, fwComma, 'flow-yaml-fw-comma');
      expect(d1.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(d1.code).not.toBe('FRONTMATTER_INVALID_YAML');
      expect(d1.line).toBe(2);
      expect(d1.suggestion).toBe('A@{ shape: rect, label: "订单" }');
      await applySuggestionAndVerify(fwComma, d1.line, d1.suggestion);

      const fmFwComma = [
        '---',
        'title: Flow',
        '---',
        'flowchart TD',
        '  A@{ shape: rect， label: "订单" }',
      ].join('\n');
      const eFm = await captureParseError(fmFwComma);
      const dFm = assertValidDiagnostic(eFm.diagnostic, fmFwComma, 'flow-yaml-fm-fw-comma');
      expect(dFm.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dFm.code).not.toBe('FRONTMATTER_INVALID_YAML');
      expect(dFm.line).toBe(5);
      expect(dFm.suggestion).toBe('A@{ shape: rect, label: "订单" }');
      await applySuggestionAndVerify(fmFwComma, dFm.line, dFm.suggestion);

      const missingComma = ['flowchart TD', '  A@{ shape: rect label: "订单" }'].join('\n');
      const e2 = await captureParseError(missingComma);
      const d2 = assertValidDiagnostic(e2.diagnostic, missingComma, 'flow-yaml-missing-comma');
      expect(d2.code).toBe('FLOW_INVALID_NODE_CONFIG');
      expect(d2.line).toBe(2);
      expect(d2.suggestion).toBe('A@{ shape: rect, label: "订单" }');
      await applySuggestionAndVerify(missingComma, d2.line, d2.suggestion);

      // Multiline A@{ ... } YAML error lands on exact line
      const multiYaml = [
        'flowchart TD',
        '  A@{',
        '    shape: rect',
        '    label: : bad',
        '  }',
      ].join('\n');
      const eMulti = await captureParseError(multiYaml);
      const dMulti = assertValidDiagnostic(eMulti.diagnostic, multiYaml, 'flow-yaml-multiline');
      expect(dMulti.code).toBe('FLOW_INVALID_NODE_CONFIG');
      expect(dMulti.line).toBe(4);

      // Unknown shape (uppercase `Rect` -> `rect`, typo `hexagonish` -> exact line)
      const upperShape = ['flowchart TD', '  A@{ shape: Rect, label: "订单" }'].join('\n');
      const e3 = await captureParseError(upperShape);
      const d3 = assertValidDiagnostic(e3.diagnostic, upperShape, 'flow-unknown-shape-case');
      expect(d3.code).toBe('FLOW_UNKNOWN_SHAPE');
      expect(d3.line).toBe(2);
      expect(d3.suggestion).toBe('A@{ shape: rect, label: "订单" }');
      await applySuggestionAndVerify(upperShape, d3.line, d3.suggestion);

      const badShape = ['flowchart TD', '  B@{ shape: hexagonish, label: "订单" }'].join('\n');
      const e4 = await captureParseError(badShape);
      const d4 = assertValidDiagnostic(e4.diagnostic, badShape, 'flow-unknown-shape-other');
      expect(d4.code).toBe('FLOW_UNKNOWN_SHAPE');
      expect(d4.line).toBe(2);

      // Real invalid YAML frontmatter on a flowchart MUST still report FRONTMATTER_INVALID_YAML
      const badFm = ['---', 'title: [unclosed', '---', 'flowchart TD', '  A --> B'].join('\n');
      const badFmErr = await captureParseError(badFm);
      expect(badFmErr.diagnostic?.code).toBe('FRONTMATTER_INVALID_YAML');
      expect(badFmErr.diagnostic?.line).toBe(3);

      // Direct buildErrorDiagnostic with diagramType: 'flowchart-v2' must ALSO keep FRONTMATTER_INVALID_YAML
      const directFmDiag = buildErrorDiagnostic(
        Object.assign(new Error('unexpected end of the stream within a flow collection'), {
          name: 'YAMLException',
          mark: { line: 1, column: 16 },
        }),
        badFm,
        { diagramType: 'flowchart-v2' }
      );
      expect(directFmDiag.code).toBe('FRONTMATTER_INVALID_YAML');
    });

    it('diagnoses header/direction, invalid/dangling arrows, unclosed pipes, extra end, subgraph titles, reserved keywords & style/click', async () => {
      // Header aliases, trailing colons, and invalid directions
      const headerFixes: readonly [string, string, string][] = [
        ['flow TD\n  A --> B', 'FLOW_HEADER_SYNTAX', 'flowchart TD'],
        ['flow chart LR\n  A --> B', 'FLOW_HEADER_SYNTAX', 'flowchart LR'],
        ['flowchart LR:\n  A --> B', 'FLOW_HEADER_SYNTAX', 'flowchart LR'],
        ['flowchart TD: A --> B', 'FLOW_HEADER_SYNTAX', 'flowchart TD; A --> B'],
        ['flowchart UP\n  A --> B', 'FLOW_INVALID_DIRECTION', 'flowchart BT'],
        ['graph UP\n  A --> B', 'FLOW_INVALID_DIRECTION', 'graph BT'],
      ];
      for (const [input, expectedCode, expectedTry] of headerFixes) {
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `flow-hdr-${expectedCode}`);
        expect(diag.code).toBe(expectedCode);
        expect(diag.line).toBe(1);
        expect(diag.suggestion).toBe(expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      // Arrow & pipe mistakes with verified Try:
      const arrowAndPipeFixes: readonly [string, string, string][] = [
        ['flowchart TD\n  A => B', 'FLOW_INVALID_ARROW', 'A ==> B'],
        ['flowchart TD\n  A == B', 'FLOW_INVALID_ARROW', 'A ==> B'],
        ['flowchart TD\n  A -- B', 'FLOW_INVALID_ARROW', 'A --> B'],
        ['flowchart TD\n  o-->B', 'FLOW_INVALID_ARROW', 'o --> B'],
        ['flowchart TD\n  x-->B', 'FLOW_INVALID_ARROW', 'x --> B'],
        ['flowchart TD\n  A -->|label B', 'FLOW_UNCLOSED_PIPE', 'A -->|label| B'],
        ['flowchart TD\n  end --> end', 'FLOW_RESERVED_END_KEYWORD', 'End --> End'],
        [
          'flowchart TD\n  A --> subgraph',
          'FLOW_RESERVED_KEYWORD',
          'A --> subgraphNode["subgraph"]',
        ],
        ['flowchart TD\n  class --> B', 'FLOW_RESERVED_KEYWORD', 'classNode["class"] --> B'],
        ['flowchart TD\n  style --> B', 'FLOW_RESERVED_KEYWORD', 'styleNode["style"] --> B'],
      ];
      for (const [input, expectedCode, expectedTry] of arrowAndPipeFixes) {
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `flow-fix-${expectedCode}`);
        expect(diag.code).toBe(expectedCode);
        expect(diag.line).toBe(2);
        expect(diag.suggestion).toBe(expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      // Dangling arrows missing target node
      for (const dangling of [
        'flowchart TD\n  A -.->',
        'flowchart TD\n  A -- label -->',
        'flowchart TD\n  A---o',
      ]) {
        const err = await captureParseError(dangling);
        const diag = assertValidDiagnostic(err.diagnostic, dangling, `flow-dangling-${dangling}`);
        expect(diag.code).toBe('FLOW_MISSING_EDGE_TARGET');
        expect(diag.line).toBe(2);
      }

      // Extra unmatched `end` (must pinpoint exact L5, NOT L4's valid `end`!)
      const extraEndTop = ['flowchart TD', '  A --> B', '  end'].join('\n');
      const eTop = await captureParseError(extraEndTop);
      const dTop = assertValidDiagnostic(eTop.diagnostic, extraEndTop, 'flow-extra-end-top');
      expect(dTop.code).toBe('FLOW_EXTRA_END');
      expect(dTop.line).toBe(3);

      const extraEndAfterSg = [
        'flowchart TD',
        '  subgraph Foo',
        '    A --> B',
        '  end',
        '  end',
      ].join('\n');
      const eSg = await captureParseError(extraEndAfterSg);
      const dSg = assertValidDiagnostic(eSg.diagnostic, extraEndAfterSg, 'flow-extra-end-after-sg');
      expect(dSg.code).toBe('FLOW_EXTRA_END');
      expect(dSg.line).toBe(5);

      // `subgraph id [Title with (parens)]` with space before `[`
      const sgSpacedParens = [
        'flowchart TD',
        '  subgraph id [Title with (parens)]',
        '    A --> B',
        '  end',
      ].join('\n');
      const eSgP = await captureParseError(sgSpacedParens);
      const dSgP = assertValidDiagnostic(eSgP.diagnostic, sgSpacedParens, 'flow-sg-spaced-parens');
      expect(dSgP.code).toBe('FLOW_UNQUOTED_SPECIAL_LABEL');
      expect(dSgP.line).toBe(2);
      expect(dSgP.suggestion).toBe('subgraph id ["Title with (parens)"]');
      await applySuggestionAndVerify(sgSpacedParens, dSgP.line, dSgP.suggestion);

      // `direction UP` inside subgraph & top-level
      const badDirSub = [
        'flowchart TD',
        '  subgraph G',
        '    direction UP',
        '    A --> B',
        '  end',
      ].join('\n');
      const eDir = await captureParseError(badDirSub);
      const dDir = assertValidDiagnostic(eDir.diagnostic, badDirSub, 'flow-bad-direction-sub');
      expect(dDir.code).toBe('FLOW_INVALID_DIRECTION');
      expect(dDir.line).toBe(3);
      expect(dDir.suggestion).toBe('direction BT');
      await applySuggestionAndVerify(badDirSub, dDir.line, dDir.suggestion);

      // Incomplete `style` / `classDef` / `click`
      const incompleteStmts: readonly [string, string][] = [
        ['flowchart TD\n  A --> B\n  style A', 'FLOW_STYLE_SYNTAX'],
        ['flowchart TD\n  A --> B\n  classDef foo', 'FLOW_STYLE_SYNTAX'],
        ['flowchart TD\n  A --> B\n  click A', 'FLOW_CLICK_SYNTAX'],
      ];
      for (const [input, expectedCode] of incompleteStmts) {
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `flow-stmt-${expectedCode}`);
        expect(diag.code).toBe(expectedCode);
        expect(diag.line).toBe(3);
      }
    });

    it('handles audit P1/P2 regressions: @｛ in labels, no-space inline edges, dual @{...} on one line, shape validation, Subgraph case, multi-defect Try guards & directives', async () => {
      // P1 #1a: `@｛` inside quotes or `[...]` labels must NEVER hijack later errors
      const atInQuotes = ['flowchart TD', '  A["示例@｛说明｝"] --> B', '  C -> D'].join('\n');
      const e1a = await captureParseError(atInQuotes);
      const d1a = assertValidDiagnostic(e1a.diagnostic, atInQuotes, 'flow-p1-at-in-quotes');
      expect(d1a.code).toBe('FLOW_SINGLE_DASH_ARROW');
      expect(d1a.line).toBe(3);

      const atInBracket = ['flowchart TD', '  A[示例@｛说明｝] --> B', '  C -> D'].join('\n');
      const e1a2 = await captureParseError(atInBracket);
      const d1a2 = assertValidDiagnostic(e1a2.diagnostic, atInBracket, 'flow-p1-at-in-bracket');
      expect(d1a2.code).toBe('FLOW_SINGLE_DASH_ARROW');
      expect(d1a2.line).toBe(3);

      // P1 #1b: Valid no-space inline edges `A--标签（主）-->B` / `==` / `-.` must NEVER hijack Step 8
      for (const validEdge of [
        '  A--标签（主）-->B',
        '  A==标签（主）==>B',
        '  A-.标签（主）.->B',
      ]) {
        const input = `flowchart TD\n${validEdge}\n  @@@bad`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(
          err.diagnostic,
          input,
          `flow-p1-nospace-${validEdge.trim()}`
        );
        expect(diag.code).not.toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line).toBe(3);
      }

      // P1 #1c: Incomplete `A -- 标签（主）` / `A == 标签（主）` must report FLOW_INVALID_ARROW (not FULLWIDTH_PUNCTUATION)
      for (const inc of ['flowchart TD\n  A -- 标签（主）', 'flowchart TD\n  A == 标签（主）']) {
        const err = await captureParseError(inc);
        const diag = assertValidDiagnostic(err.diagnostic, inc, `flow-p1-incomplete-${inc}`);
        expect(diag.code).toBe('FLOW_INVALID_ARROW');
        expect(diag.line).toBe(2);
      }

      // P1 #2: Two `@{ ... }` blocks on one line — 2nd block's error must target 2nd block cleanly
      const dualFw = [
        'flowchart TD',
        '  A@{ shape: rect } --> B@{ shape: rect， label: "订单" }',
      ].join('\n');
      const e2a = await captureParseError(dualFw);
      const d2a = assertValidDiagnostic(e2a.diagnostic, dualFw, 'flow-p1-dual-yaml-fw');
      expect(d2a.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(d2a.line).toBe(2);
      expect(d2a.suggestion).toBe('A@{ shape: rect } --> B@{ shape: rect, label: "订单" }');
      await applySuggestionAndVerify(dualFw, d2a.line, d2a.suggestion);

      const dualNoComma = [
        'flowchart TD',
        '  A@{ shape: rect } --> B@{ shape: rect label: "订单" }',
      ].join('\n');
      const e2b = await captureParseError(dualNoComma);
      const d2b = assertValidDiagnostic(e2b.diagnostic, dualNoComma, 'flow-p1-dual-yaml-nocomma');
      expect(d2b.code).toBe('FLOW_INVALID_NODE_CONFIG');
      expect(d2b.line).toBe(2);
      expect(d2b.suggestion).toBe('A@{ shape: rect } --> B@{ shape: rect, label: "订单" }');
      await applySuggestionAndVerify(dualNoComma, d2b.line, d2b.suggestion);

      // P1 #3a: `Image` must NEVER suggest invalid shape `image`
      const imgShape = 'flowchart TD\n  A@{ shape: Image }';
      const e3a = await captureParseError(imgShape);
      const d3a = assertValidDiagnostic(e3a.diagnostic, imgShape, 'flow-p1-no-image-shape');
      expect(d3a.code).toBe('FLOW_UNKNOWN_SHAPE');
      expect(d3a.suggestion).toBeUndefined();

      // P1 #3b: Indented multiline `shape: Rect` omits unindented Try: (never breaks YAML indentation)
      const multiShape = [
        'flowchart TD',
        '  A@{',
        '    label: "订单"',
        '    shape: Rect',
        '  }',
      ].join('\n');
      const e3b = await captureParseError(multiShape);
      const d3b = assertValidDiagnostic(e3b.diagnostic, multiShape, 'flow-p1-multiline-shape');
      expect(d3b.code).toBe('FLOW_UNKNOWN_SHAPE');
      expect(d3b.line).toBe(4);
      expect(d3b.suggestion).toBeUndefined();

      // P1 #3c: `shape: "shape"` pins the value column, not the key column
      const shapeValSelf = 'flowchart TD\n  A@{ shape: "shape", label: "订单" }';
      const e3c = await captureParseError(shapeValSelf);
      const d3c = assertValidDiagnostic(e3c.diagnostic, shapeValSelf, 'flow-p1-shape-self-col');
      expect(d3c.code).toBe('FLOW_UNKNOWN_SHAPE');
      expect(d3c.column).toBeGreaterThan(12);

      // P2 #1: Unknown shape with spaces (`shape: "foo bar"`)
      const spacedShape = 'flowchart TD\n  A@{ shape: "foo bar" }';
      const ep2a = await captureParseError(spacedShape);
      const dp2a = assertValidDiagnostic(ep2a.diagnostic, spacedShape, 'flow-p2-spaced-shape');
      expect(dp2a.code).toBe('FLOW_UNKNOWN_SHAPE');

      // P1 #4: Capitalized valid `Subgraph --> B` followed by extra `end` -> FLOW_EXTRA_END on L3
      const capSubgraph = ['flowchart TD', '  Subgraph --> B', '  end'].join('\n');
      const e4 = await captureParseError(capSubgraph);
      const d4 = assertValidDiagnostic(e4.diagnostic, capSubgraph, 'flow-p1-cap-subgraph-end');
      expect(d4.code).toBe('FLOW_EXTRA_END');
      expect(d4.line).toBe(3);

      // P1 #5: Fixable chained/semicolon cases emit live-verified Try:; multi-defect cases omit Try:
      const fixableP5: readonly [string, string, string][] = [
        [
          'flowchart TD\n  subgraph 用户（组）; A --> B; end',
          'FULLWIDTH_PUNCTUATION',
          'subgraph "用户（组）"; A --> B; end',
        ],
        ['flowchart TD\n  A => B => C', 'FLOW_INVALID_ARROW', 'A ==> B ==> C'],
        ['flowchart TD\n  A -> B -> C', 'FLOW_SINGLE_DASH_ARROW', 'A --> B --> C'],
        ['flowchart TD\n  A---》B', 'FULLWIDTH_PUNCTUATION', 'A--->B'],
      ];
      for (const [input, expectedCode, expectedTry] of fixableP5) {
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `flow-p1-fix5-${expectedCode}`);
        expect(diag.code).toBe(expectedCode);
        expect(diag.suggestion).toBe(expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      const omitTryCases: readonly [string, string][] = [
        ['flowchart TD\n  A@｛ shape: Rect ｝', 'FULLWIDTH_PUNCTUATION'],
        ['flowchart TD\n  A[登录] -》 B[首页', 'FULLWIDTH_PUNCTUATION'],
        ['flowchart TD\n  A[登录] －－>', 'FULLWIDTH_PUNCTUATION'],
        ['flowchart TD\n  A -->|label end', 'FLOW_UNCLOSED_PIPE'],
        ['flowchart TD\n  A == B => C', 'FLOW_INVALID_ARROW'],
        ['flowchart TD\n  A -- B -- C', 'FLOW_INVALID_ARROW'],
        ['flowchart TD\n  A == B == C', 'FLOW_INVALID_ARROW'],
        ['flowchart TD\n  o-->B -> C', 'FLOW_SINGLE_DASH_ARROW'],
        ['flowchart TD\n  A --> class -> B', 'FLOW_SINGLE_DASH_ARROW'],
        ['flowchart TD: A -> B', 'FLOW_HEADER_SYNTAX'],
      ];
      for (const [input, expectedCode] of omitTryCases) {
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(
          err.diagnostic,
          input,
          `flow-p1-omit-try-${expectedCode}`
        );
        expect(diag.code).toBe(expectedCode);
        expect(diag.suggestion, `Must omit invalid Try: for:\n${input}`).toBeUndefined();
      }

      // P2 #2: `o-->C` right after `subgraph ... end` lands on L5
      const oAfterEnd = ['flowchart TD', '  subgraph Foo', '    A --> B', '  end', '  o-->C'].join(
        '\n'
      );
      const ep2b = await captureParseError(oAfterEnd);
      const dp2b = assertValidDiagnostic(ep2b.diagnostic, oAfterEnd, 'flow-p2-o-after-end');
      expect(dp2b.code).toBe('FLOW_INVALID_ARROW');
      expect(dp2b.line).toBe(5);
      expect(dp2b.suggestion).toBe('o --> C');
      await applySuggestionAndVerify(oAfterEnd, dp2b.line, dp2b.suggestion);

      // P2 #3: Leading inline directives on P4 lines (`%%{init: {}}%% ...`)
      const dirArrow = 'flowchart TD\n  %%{init: {}}%% A => B';
      const ep2c = await captureParseError(dirArrow);
      const dp2c = assertValidDiagnostic(ep2c.diagnostic, dirArrow, 'flow-p2-inline-dir-arrow');
      expect(dp2c.code).toBe('FLOW_INVALID_ARROW');
      expect(dp2c.suggestion).toBe('%%{init: {}}%% A ==> B');
      await applySuggestionAndVerify(dirArrow, dp2c.line, dp2c.suggestion);

      const dirStyle = 'flowchart TD\n  %%{init: {}}%% style A';
      const ep2d = await captureParseError(dirStyle);
      const dp2d = assertValidDiagnostic(ep2d.diagnostic, dirStyle, 'flow-p2-inline-dir-style');
      expect(dp2d.code).toBe('FLOW_STYLE_SYNTAX');
    });

    it('stays strictly O(N) (<100ms) on 48KB adversarial flowchart inline edges, pipes, and @{...} blocks', () => {
      // Warm up JIT once
      buildErrorDiagnostic(new Error('Parse error on line 2:'), 'flowchart TD\n  A -- B', {
        diagramType: 'flowchart-v2',
      });
      const probes = [
        `flowchart TD\n  A ${'-- '.repeat(15_000)} B`,
        `flowchart TD\n  A ${'== '.repeat(15_000)} B`,
        `flowchart TD\n  A -->|${'x '.repeat(22_000)} B`,
        `flowchart TD\n${'  A -- 标签（主） --> B\n'.repeat(2_000)}  C => D`,
      ];
      for (const probe of probes) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error('Parse error on line 2:'), probe, {
          diagramType: 'flowchart-v2',
        });
        const elapsed = performance.now() - t0;
        expect(diag.line).toBeGreaterThanOrEqual(1);
        expect(elapsed).toBeLessThan(100);
      }
    });
  });
});
