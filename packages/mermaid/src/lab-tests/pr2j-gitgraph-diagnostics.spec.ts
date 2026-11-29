// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import mermaidAPI from '../mermaidAPI.js';
import mermaid from '../mermaid.js';
import {
  buildErrorDiagnostic,
  formatGitGraphBranchRef,
  isGitGraphDiagram,
  isValidUnquotedGitGraphRef,
  scanGitGraphStructure,
  simulateGitGraphStateBefore,
  simulatePatchedGitGraph,
  tokenizeGitGraphLine,
  type MermaidErrorDiagnostic,
} from '../errorDiagnostics.js';

interface DiagnosticErrorLike extends Error {
  str?: string;
  hash?: Record<string, unknown>;
  result?: {
    lexerErrors?: unknown[];
    parserErrors?: unknown[];
  };
  diagnostic?: MermaidErrorDiagnostic;
}

async function captureParseError(text: string): Promise<DiagnosticErrorLike> {
  try {
    await mermaidAPI.parse(text);
  } catch (error) {
    return error as DiagnosticErrorLike;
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
  if (d.endLine !== undefined) {
    expect(d.endLine, `${label}: endLine >= line`).toBeGreaterThanOrEqual(d.line);
  }
  if (d.endColumn !== undefined && (d.endLine === undefined || d.endLine === d.line)) {
    expect(d.endColumn, `${label}: endColumn >= column`).toBeGreaterThanOrEqual(d.column);
  }
  expect(d.formatted, `${label}: formatted non-empty`).toContain(`line ${d.line}`);
  return d;
}

describe('PR #2J-1 gitGraph Diagnostics Foundation, Langium Position Fix & D-011 Contract Lock', () => {
  beforeEach(() => {
    mermaidAPI.reset();
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' });
  });

  describe('1. All-Langium extractLangiumPosition Fix (error.result, previousToken, earliest-line, span guard)', () => {
    it('unwraps MermaidParseError.result with exact frontmatter/comment remapping and preserves D-011 untouched', async () => {
      const headerMissingColon = [
        '---',
        'title: Release Workflow',
        '---',
        'gitGraph LR',
        '  %% Initial commits on main',
        '  commit id: "init"',
        '  branch release',
        '  commit id: "rc-1"',
      ].join('\n');

      const parseErrorCalls: unknown[] = [];
      mermaid.parseError = (err) => {
        parseErrorCalls.push(err);
      };

      let caught: DiagnosticErrorLike | undefined;
      try {
        await mermaid.parse(headerMissingColon);
      } catch (err) {
        caught = err as DiagnosticErrorLike;
      } finally {
        mermaid.parseError = undefined;
      }

      expect(caught).toBeDefined();
      expect(parseErrorCalls).toHaveLength(1);
      expect(caught!.message).toContain('Parsing failed:');
      expect(caught!.message).not.toContain('Hint:');
      expect(caught!.message).not.toContain('Try:');
      expect(caught!.result).toBeDefined();

      const diag = assertValidDiagnostic(caught!.diagnostic, headerMissingColon, 'langium-d011');
      expect(diag.line).toBe(4);
      expect(diag.column).toBe(10);
      expect(diag.diagramType).toBe('gitGraph');
    });

    it('prefers earliest line between lexerErrors[0] and parserErrors[0], falls back to previousToken on EOF, and prevents inverted spans', () => {
      const raw = [
        'gitGraph',
        '  commit id: c1',
        '  commit',
        '  branch dev',
        '  commit id: @bad',
      ].join('\n');

      // Parser error on line 2 + lexer error on line 5 -> MUST report line 2 (earliest!), not line 5
      const syntheticEarliest = {
        message:
          'Parsing failed: Lexer error on line 5, column 14 ... Parse error on line 2, column 14',
        result: {
          lexerErrors: [{ line: 5, column: 14 }],
          parserErrors: [{ token: { startLine: 2, startColumn: 14, endLine: 2, endColumn: 15 } }],
        },
      };
      const diagEarliest = buildErrorDiagnostic(syntheticEarliest, raw, {
        diagramType: 'gitGraph',
      });
      expect(diagEarliest.line).toBe(2);
      expect(diagEarliest.column).toBe(14);

      // Same-line tie-break -> prefers lexerErrors[0]
      const syntheticTie = {
        message: 'Parsing failed',
        result: {
          lexerErrors: [{ line: 5, column: 14 }],
          parserErrors: [{ token: { startLine: 5, startColumn: 10, endLine: 5, endColumn: 12 } }],
        },
      };
      const diagTie = buildErrorDiagnostic(syntheticTie, raw, { diagramType: 'gitGraph' });
      expect(diagTie.line).toBe(5);
      expect(diagTie.column).toBe(14);

      // Chevrotain EOF token (`startLine: -1`) -> falls back cleanly to `previousToken`
      const eofRaw = 'gitGraph\n  checkout';
      const syntheticEof = {
        message: 'Parsing failed: Parse error on line ?, column ?: Expecting token',
        result: {
          lexerErrors: [],
          parserErrors: [
            {
              token: { startLine: -1, startColumn: Number.NaN },
              previousToken: { startLine: 2, startColumn: 3, endLine: 2, endColumn: 10 },
            },
          ],
        },
      };
      const diagEof = buildErrorDiagnostic(syntheticEof, eofRaw, { diagramType: 'gitGraph' });
      expect(diagEof.line).toBe(2);
      expect(diagEof.column).toBe(11);

      // Multiline previousToken without endColumn does not borrow startColumn from an earlier line
      const syntheticMultilinePrev = {
        message: 'Parsing failed',
        result: {
          lexerErrors: [],
          parserErrors: [
            {
              token: { startLine: -1, startColumn: Number.NaN },
              previousToken: { startLine: 1, startColumn: 9, endLine: 2 },
            },
          ],
        },
      };
      const diagMultiPrev = buildErrorDiagnostic(syntheticMultilinePrev, eofRaw, {
        diagramType: 'gitGraph',
      });
      expect(diagMultiPrev.line).toBe(2);
      expect(diagMultiPrev.column).toBe(1);

      // Span inversion guard: `endColumn < startColumn` is omitted cleanly
      const syntheticInverted = {
        message: 'Parsing failed',
        result: {
          lexerErrors: [],
          parserErrors: [{ token: { startLine: 2, startColumn: 14, endLine: 2, endColumn: 11 } }],
        },
      };
      const diagInv = buildErrorDiagnostic(syntheticInverted, raw, { diagramType: 'gitGraph' });
      expect(diagInv.line).toBe(2);
      expect(diagInv.column).toBe(14);
      expect(diagInv.endColumn).toBeUndefined();
    });
  });

  describe('2. Exact $cstNode Location Wiring for All gitGraphAst Semantic Throws (D-011)', () => {
    it('locates checkout, duplicate branch, merge, and cherry-pick AST throws past frontmatter & comments without mutating error.message/hash', async () => {
      // Unknown branch checkout (gitGraphAst.ts:372, carries error.hash without loc)
      const unknownCheckout = [
        '---',
        'title: Flow',
        '---',
        'gitGraph',
        '  commit id: "init"',
        '  branch develop',
        '  %% Switch back',
        '  checkout devlop',
      ].join('\n');
      const coErr = await captureParseError(unknownCheckout);
      expect(coErr.message).toContain('Trying to checkout branch which is not yet created');
      expect(coErr.hash).toBeDefined();
      expect(coErr.hash?.loc).toBeUndefined();
      const coDiag = assertValidDiagnostic(coErr.diagnostic, unknownCheckout, 'ast-checkout');
      expect(coDiag.line).toBe(8);
      expect(coDiag.column).toBe(3);

      // Duplicate branch (gitGraphAst.ts:141, NO error.hash)
      const dupBranch = [
        'gitGraph',
        '  commit',
        '  branch dev',
        '  %% duplicate below',
        '  branch dev',
      ].join('\n');
      const dupErr = await captureParseError(dupBranch);
      expect(dupErr.message).toContain('Trying to create an existing branch');
      expect(dupErr.hash).toBeUndefined();
      const dupDiag = assertValidDiagnostic(dupErr.diagnostic, dupBranch, 'ast-dup-branch');
      expect(dupDiag.line).toBe(5);
      expect(dupDiag.column).toBe(3);

      // Merge self / nonexistent / duplicate id (gitGraphAst.ts:171-225)
      const mergeMissing = [
        'gitGraph',
        '  commit id: "c1"',
        '  merge ghost %% trailing comment',
      ].join('\n');
      const mgErr = await captureParseError(mergeMissing);
      expect(mgErr.message).toContain('Branch to be merged (ghost) does not exist');
      const mgDiag = assertValidDiagnostic(mgErr.diagnostic, mergeMissing, 'ast-merge');
      expect(mgDiag.line).toBe(3);
      expect(mgDiag.column).toBe(3);
      expect(mgDiag.endColumn).toBe(14);

      // Cherry-pick missing parent on merge commit (gitGraphAst.ts:302, NO error.hash)
      const cpMergeNoParent = [
        'gitGraph',
        '  commit id: "c1"',
        '  branch dev',
        '  commit id: "d1"',
        '  checkout main',
        '  merge dev id: "m1"',
        '  checkout dev',
        '  cherry-pick id: "m1"',
      ].join('\n');
      const cpErr = await captureParseError(cpMergeNoParent);
      expect(cpErr.message).toContain('an immediate parent commit must be specified');
      expect(cpErr.hash).toBeUndefined();
      const cpDiag = assertValidDiagnostic(cpErr.diagnostic, cpMergeNoParent, 'ast-cp-merge');
      expect(cpDiag.line).toBe(8);
      expect(cpDiag.column).toBe(3);
    });
  });

  describe('3. Step 4 normalizeGitGraphHeaderRest, isGitGraphDiagram, isValidUnquotedGitGraphRef & O(N) Scanner/Simulator', () => {
    it('normalizes gitGraph header case/typo suggestions in Step 4 so Try suggestions include required trailing colon', async () => {
      const caseLr = 'gitgraph LR\n  commit';
      const errCase = await captureParseError(caseLr);
      const diagCase = assertValidDiagnostic(errCase.diagnostic, caseLr, 'step4-case-lr');
      expect(diagCase.code).toBe('HEADER_CASE_MISMATCH');
      expect(diagCase.suggestion).toBe('gitGraph LR:');

      const typoLr = 'git-graph LR\n  commit';
      const errTypo = await captureParseError(typoLr);
      const diagTypo = assertValidDiagnostic(errTypo.diagnostic, typoLr, 'step4-typo-lr');
      expect(diagTypo.code).toBe('UNKNOWN_DIAGRAM_TYPO');
      expect(diagTypo.suggestion).toBe('gitGraph LR:');

      const caseTd = 'gitgraph TD\n  commit';
      const errTd = await captureParseError(caseTd);
      expect(errTd.diagnostic?.suggestion).toBe('gitGraph TB:');

      // Unsupported direction RL suppresses Try
      const caseRl = 'gitgraph RL:\n  commit';
      const errRl = await captureParseError(caseRl);
      expect(errRl.diagnostic?.suggestion).toBeUndefined();

      // Inline directive with trailing invalid tokens suppresses Try rather than emitting invalid header
      const caseDirGarbage = 'gitgraph %%{init:{}}%% bad\n  commit';
      const errDirGarbage = await captureParseError(caseDirGarbage);
      expect(errDirGarbage.diagnostic?.code).toBe('HEADER_CASE_MISMATCH');
      expect(errDirGarbage.diagnostic?.suggestion).toBeUndefined();

      // Round-trip verify Step 4 Try suggestion!
      expect((await mermaidAPI.parse(`${diagCase.suggestion!}\n  commit`)).diagramType).toBe(
        'gitGraph'
      );
    });

    it('matches Chevrotain lexer precedence exactly in isValidUnquotedGitGraphRef (incl. INT backtracking)', () => {
      // Valid unquoted refs
      for (const ok of [
        'develop',
        'feature/auth-v2',
        'release_1.2.3',
        '1.0',
        '1.0.1',
        '9.a',
        'Title',
        'TITLE',
        'id',
        'msg',
        'tag',
        'type',
        'order',
        'parent',
        'true',
        'false',
        'accTitle',
        'accDescr',
      ]) {
        expect(isValidUnquotedGitGraphRef(ok), `expected valid unquoted: ${ok}`).toBe(true);
        expect(formatGitGraphBranchRef(ok)).toBe(ok);
      }

      // Must be quoted (INT backtracking, reserved keywords, title*, invalid chars/ends, CJK)
      for (const bad of [
        '0.1',
        '0.0.1',
        '10.0',
        '10.2',
        '2026.1',
        '12.3.4',
        '123',
        '1a',
        '0',
        'commit',
        'branch',
        'merge',
        'checkout',
        'switch',
        'cherry-pick',
        'gitGraph',
        'LR',
        'TB',
        'BT',
        'NORMAL',
        'REVERSE',
        'HIGHLIGHT',
        'title',
        'title1',
        'title_branch',
        'feat/',
        'feat.',
        '-feat',
        'feat@1',
        '主干',
        'my feature',
      ]) {
        expect(isValidUnquotedGitGraphRef(bad), `expected quoted required: ${bad}`).toBe(false);
        expect(formatGitGraphBranchRef(bad)).toBe(`"${bad}"`);
      }
    });

    it('identifies gitGraph diagrams strictly and scans/simulates events in O(N)', () => {
      expect(isGitGraphDiagram('gitGraph')).toBe(true);
      expect(isGitGraphDiagram('gitgraph')).toBe(true);
      expect(isGitGraphDiagram(undefined, 'gitGraph LR:')).toBe(true);
      expect(isGitGraphDiagram(undefined, '%%{init:{}}%% gitGraph；')).toBe(true);
      expect(isGitGraphDiagram('error', 'gitGraph')).toBe(false);
      expect(isGitGraphDiagram('flowchart', 'gitGraph')).toBe(false);
      expect(isGitGraphDiagram(undefined, 'gitGraphify')).toBe(false);

      const raw = [
        '---',
        'config:',
        '  gitGraph:',
        '    mainBranchName: trunk',
        '---',
        'gitGraph LR: commit id: "c0"',
        '  accDescr {',
        '    overview',
        '  }',
        '  branch dev',
        '  commit id: "d1"',
        '  checkout trunk',
        '  merge dev id: "m1"',
        '  checkout dev',
        '  cherry-pick id: "m1"',
      ];
      const struct = scanGitGraphStructure(raw, 5);
      expect(struct.mainBranchName).toBe('trunk');
      expect(
        scanGitGraphStructure(
          ["%%{init: {'gitGraph': {'mainBranchName': 'release'}}}%%", 'gitGraph', '  commit'],
          0
        ).mainBranchName
      ).toBe('release');
      expect(struct.allDeclaredBranches.get('dev')).toBe(10);
      expect(struct.lineContexts[7].inAccDescr).toBe(true);
      expect(struct.lineContexts[8].inAccDescr).toBe(true);
      expect(struct.lineContexts[9].inAccDescr).toBe(false);
      expect(struct.unclosedAccDescrLine).toBeUndefined();

      const beforeLine15 = simulateGitGraphStateBefore(struct, 15);
      expect(beforeLine15.currBranch).toBe('dev');
      expect(beforeLine15.commits.get('m1')?.isMerge).toBe(true);
      expect(beforeLine15.commits.get('m1')?.parents).toEqual(['c0', 'd1']);

      // Without `parent:`, line 15 fails simulation; with valid `parent: "c0"`, passes!
      expect(simulatePatchedGitGraph(struct, 15, { kind: 'cherry-pick', line: 15, id: 'm1' })).toBe(
        false
      );
      expect(
        simulatePatchedGitGraph(struct, 15, {
          kind: 'cherry-pick',
          line: 15,
          id: 'm1',
          parent: 'c0',
        })
      ).toBe(true);

      // Tokenizer skips inline directives & trailing comments while keeping quoted `%%`,
      // and splits unquoted keyword:value pairs (`type:NORMAL`, `order:1`, `type:HIGHLIGHT`)
      const tokRes = tokenizeGitGraphLine('  commit id: "a%%b" %% trailing');
      expect(tokRes.tokens.map((t) => t.value)).toEqual(['commit', 'id:', 'a%%b']);
      expect(tokRes.commentIdx).toBe(20);
      expect(tokRes.unclosedQuoteIdx).toBe(-1);

      const compactLines = [
        "%%{init: {'gitGraph': {'mainBranchName': 'release'}}}%%",
        "%% comment %%{init: {'gitGraph': {'mainBranchName': 'fake'}}}%%",
        'gitGraph LR:commit id:"init" type:NORMAL',
        '  branch feature order:1',
        '  commit id:"f1"',
        '  checkout release',
        '  merge feature type:HIGHLIGHT',
      ];
      const compactStruct = scanGitGraphStructure(compactLines, 0);
      expect(compactStruct.mainBranchName).toBe('release');
      expect(compactStruct.allDeclaredBranches.get('feature')).toBe(4);
      expect(compactStruct.events.map((e) => e.kind)).toEqual([
        'commit',
        'branch',
        'commit',
        'checkout',
        'merge',
      ]);
      const compactSim = simulateGitGraphStateBefore(compactStruct, compactLines.length + 1);
      expect(compactSim.currBranch).toBe('release');
      expect(compactSim.branches.has('feature')).toBe(true);
      expect(compactSim.commits.has('init')).toBe(true);

      // `gitGraph:commit ...` without space after colon is also captured
      const noSpaceColonStruct = scanGitGraphStructure(['gitGraph:commit id:"c1"'], 0);
      expect(noSpaceColonStruct.events).toHaveLength(1);
      expect(noSpaceColonStruct.events[0]).toMatchObject({ kind: 'commit', id: 'c1', line: 1 });
    });

    it('scans and simulates 50KB+ adversarial gitGraph inputs in strictly O(N) (< 250ms)', () => {
      const lines = ['gitGraph', '  commit id: "c0"'];
      for (let i = 1; i <= 1500; i++) {
        lines.push(`  commit id: "commit_${i}_padding_text"`);
      }
      lines.push(`  checkout ${'a'.repeat(10_000)}`);
      const payload = lines.join('\n');
      expect(payload.length).toBeGreaterThan(50_000);

      const t0 = performance.now();
      const struct = scanGitGraphStructure(lines, 0);
      const sim = simulateGitGraphStateBefore(struct, lines.length);
      const ok = simulatePatchedGitGraph(struct, lines.length, {
        kind: 'checkout',
        line: lines.length,
        branch: 'main',
      });
      const elapsed = performance.now() - t0;

      expect(struct.events).toHaveLength(1502);
      expect(sim.commits.size).toBe(1501);
      expect(ok).toBe(true);
      expect(elapsed).toBeLessThan(250);
    });
  });
});
