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
      const diagMultiPrev = buildErrorDiagnostic(syntheticMultilinePrev, 'pie\n  "A"', {
        diagramType: 'pie',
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
      expect(coDiag.column).toBe(12);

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
      expect(dupDiag.column).toBe(10);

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
      expect(mgDiag.column).toBe(9);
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
      expect(cpDiag.column).toBe(19);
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

  describe('4. PR #2J-2 Top 6 User-Visible gitGraph Detectors & Audited Zero-FP CJK Full-Width', () => {
    it('diagnoses GIT_HEADER_SYNTAX variants (incl. Flagship compare-25 with YAML frontmatter)', async () => {
      // Flagship compare-25: missing colon after LR + YAML frontmatter
      const compare25 = [
        '---',
        'title: Release Workflow',
        '---',
        'gitGraph LR',
        '  %% Initial commits on main',
        '  commit id: "init"',
        '  branch release',
        '  commit id: "rc-1"',
      ].join('\n');
      const err25 = await captureParseError(compare25);
      const diag25 = assertValidDiagnostic(err25.diagnostic, compare25, 'compare-25');
      expect(diag25.code).toBe('GIT_HEADER_SYNTAX');
      expect(diag25.line).toBe(4);
      expect(diag25.column).toBe(10);
      expect(diag25.visualColumn).toBe(10);
      expect(diag25.suggestion).toBe('gitGraph LR:');

      const cases: [string, string | undefined][] = [
        ['gitGraph: LR:\n  commit', 'gitGraph LR:'],
        ['gitGraph RL:\n  commit', undefined],
        ['gitGraph TD:\n  commit', 'gitGraph TB:'],
        ['gitGraph lr:\n  commit', 'gitGraph LR:'],
        ['gitGraphLR:\n  commit', 'gitGraph LR:'],
        ['gitGraph;\n  commit', 'gitGraph'],
        ['gitGraph LR；\n  commit', 'gitGraph LR:'],
        ['gitGraphDiagram\n  commit', 'gitGraph'],
      ];
      for (const [src, expectedTry] of cases) {
        const err = await captureParseError(src);
        const diag = assertValidDiagnostic(err.diagnostic, src, `header:${src.split('\n')[0]}`);
        expect(diag.code).toBe('GIT_HEADER_SYNTAX');
        expect(diag.line).toBe(1);
        expect(diag.suggestion).toBe(expectedTry);
      }
    });

    it('diagnoses GIT_COMMIT_SYNTAX variants (incl. Flagship compare-26, multi-attr, order, separators)', async () => {
      // Flagship compare-26: cherry-pick missing `id:` + comment line shift
      const compare26 = [
        'gitGraph',
        '  commit id: "init"',
        '  branch feature',
        '  commit id: "feat-1"',
        '  checkout main',
        '  %% Apply fix onto main',
        '  cherry-pick "feat-1"',
      ].join('\n');
      const err26 = await captureParseError(compare26);
      const diag26 = assertValidDiagnostic(err26.diagnostic, compare26, 'compare-26');
      expect(diag26.code).toBe('GIT_COMMIT_SYNTAX');
      expect(diag26.line).toBe(7);
      expect(diag26.column).toBe(15);
      expect(diag26.suggestion).toBe('cherry-pick id: "feat-1"');

      // Multi-attr normalization in one pass (`commit id: c1 tag: v1`, `id="c1"`, `id : "c1"`, lowercase `type:`)
      const multiAttr = 'gitGraph\n  commit id: c1 tag: v1 type: highlight';
      const dMulti = assertValidDiagnostic(
        (await captureParseError(multiAttr)).diagnostic,
        multiAttr,
        'multi-attr'
      );
      expect(dMulti.code).toBe('GIT_COMMIT_SYNTAX');
      expect(dMulti.suggestion).toBe('commit id: "c1" tag: "v1" type: HIGHLIGHT');

      const eqAttr = 'gitGraph\n  commit id="c1" tag="v1"';
      const dEq = assertValidDiagnostic(
        (await captureParseError(eqAttr)).diagnostic,
        eqAttr,
        'eq-attr'
      );
      expect(dEq.code).toBe('GIT_COMMIT_SYNTAX');
      expect(dEq.suggestion).toBe('commit id: "c1" tag: "v1"');

      const spacedColon = 'gitGraph\n  commit id : "c1"';
      const dSpaced = assertValidDiagnostic(
        (await captureParseError(spacedColon)).diagnostic,
        spacedColon,
        'spaced-colon'
      );
      expect(dSpaced.code).toBe('GIT_COMMIT_SYNTAX');
      expect(dSpaced.suggestion).toBe('commit id: "c1"');
      expect(dSpaced.endColumn).toBeUndefined();

      // Spaced full-width colon yields from Step 6 to Step 7 and normalizes cleanly
      const spacedFwColon = 'gitGraph\n  commit id ： "c1"';
      const dSpacedFw = assertValidDiagnostic(
        (await captureParseError(spacedFwColon)).diagnostic,
        spacedFwColon,
        'spaced-fw-colon'
      );
      expect(dSpacedFw.code).toBe('GIT_COMMIT_SYNTAX');
      expect(dSpacedFw.suggestion).toBe('commit id: "c1"');

      // Synonyms + uppercase keys
      const syn = 'gitGraph\n  commit ID: "c1" tags: "v1" message: "hello"';
      const dSyn = assertValidDiagnostic((await captureParseError(syn)).diagnostic, syn, 'syn');
      expect(dSyn.code).toBe('GIT_COMMIT_SYNTAX');
      expect(dSyn.suggestion).toBe('commit id: "c1" tag: "v1" msg: "hello"');

      // Unquoted bare commit label
      const bareCommit = 'gitGraph\n  commit initial setup';
      const dBare = assertValidDiagnostic(
        (await captureParseError(bareCommit)).diagnostic,
        bareCommit,
        'bare-commit'
      );
      expect(dBare.code).toBe('GIT_COMMIT_SYNTAX');
      expect(dBare.suggestion).toBe('commit id: "initial setup"');

      // Illegal commas (ASCII & full-width) & trailing semicolons (ASCII & full-width)
      const fwComma = 'gitGraph\n  commit id: "c1"， tag: "v1"；';
      const dFwComma = assertValidDiagnostic(
        (await captureParseError(fwComma)).diagnostic,
        fwComma,
        'fw-comma-semi'
      );
      expect(dFwComma.code).toBe('GIT_COMMIT_SYNTAX');
      expect(dFwComma.suggestion).toBe('commit id: "c1" tag: "v1"');

      // Quoted / leading-zero `order:` gated by semantic simulation!
      const orderOk = 'gitGraph\n  commit\n  branch dev order: "01"';
      const dOrdOk = assertValidDiagnostic(
        (await captureParseError(orderOk)).diagnostic,
        orderOk,
        'order-ok'
      );
      expect(dOrdOk.code).toBe('GIT_COMMIT_SYNTAX');
      expect(dOrdOk.suggestion).toBe('branch dev order: 1');

      const orderDupMain = 'gitGraph\n  commit\n  branch main order: "1"';
      const dOrdDup = assertValidDiagnostic(
        (await captureParseError(orderDupMain)).diagnostic,
        orderDupMain,
        'order-dup-main'
      );
      expect(dOrdDup.code).toBe('GIT_COMMIT_SYNTAX');
      // Suppressed because `branch main order: 1` fails semantic simulation (duplicate main branch)!
      expect(dOrdDup.suggestion).toBeUndefined();

      // Negative `order:`, unknown `type:`, unsupported attr, unclosed quote, multi-statement -> suppress Try
      for (const bad of [
        'gitGraph\n  commit\n  branch dev order: -1',
        'gitGraph\n  commit type: UNKNOWN',
        'gitGraph\n  commit\n  branch dev\n  commit\n  checkout main\n  merge dev msg: "hi"',
        'gitGraph\n  commit id: "unclosed',
        'gitGraph\n  commit id: "c1" branch dev',
      ]) {
        const d = assertValidDiagnostic((await captureParseError(bad)).diagnostic, bad, bad);
        expect(d.code).toBe('GIT_COMMIT_SYNTAX');
        expect(d.suggestion).toBeUndefined();
      }
    });

    it('diagnoses GIT_BRANCH_STATE_ERROR across all checkout, branch, and merge AST throws', async () => {
      // Flagship compare-27: unknown branch checkout with typo -> fuzzy match `develop`
      const typoDev = 'dev' + 'lop';
      const compare27 = [
        'gitGraph',
        '  commit id: "init"',
        '  branch develop',
        '  commit id: "dev-1"',
        '  checkout main',
        '  %% Switch back to develop',
        `  checkout ${typoDev}`,
        '  commit id: "dev-2"',
      ].join('\n');
      const err27 = await captureParseError(compare27);
      const diag27 = assertValidDiagnostic(err27.diagnostic, compare27, 'compare-27');
      expect(diag27.code).toBe('GIT_BRANCH_STATE_ERROR');
      expect(diag27.line).toBe(7);
      expect(diag27.column).toBe(12);
      expect(diag27.suggestion).toBe('checkout develop');

      // Out-of-order checkout before declaration -> cites declaration line and suppresses fuzzy Try
      const outOfOrder = [
        'gitGraph',
        '  commit',
        '  branch dev1',
        '  checkout testBranch',
        '  branch testBranch',
      ].join('\n');
      const dOrder = assertValidDiagnostic(
        (await captureParseError(outOfOrder)).diagnostic,
        outOfOrder,
        'out-of-order'
      );
      expect(dOrder.code).toBe('GIT_BRANCH_STATE_ERROR');
      expect(dOrder.line).toBe(4);
      expect(dOrder.hint).toContain('line 5');
      expect(dOrder.suggestion).toBeUndefined();

      // Short branch name (`v2` vs `v1`) does not falsely fuzzy-match
      const shortNoFuzzy = 'gitGraph\n  commit\n  branch v1\n  checkout v2';
      const dShort = assertValidDiagnostic(
        (await captureParseError(shortNoFuzzy)).diagnostic,
        shortNoFuzzy,
        'short-no-fuzzy'
      );
      expect(dShort.code).toBe('GIT_BRANCH_STATE_ERROR');
      expect(dShort.suggestion).toBeUndefined();

      // Duplicate branch -> gated `checkout` suggestion (suppressed if `order:` present)
      const dupBranch = 'gitGraph\n  commit\n  branch dev\n  commit\n  checkout main\n  branch dev';
      const dDup = assertValidDiagnostic(
        (await captureParseError(dupBranch)).diagnostic,
        dupBranch,
        'dup-branch'
      );
      expect(dDup.code).toBe('GIT_BRANCH_STATE_ERROR');
      expect(dDup.line).toBe(6);
      expect(dDup.hint).toContain('line 3');
      expect(dDup.suggestion).toBe('checkout dev');

      const dupOrder = 'gitGraph\n  commit\n  branch dev\n  branch dev order: 2';
      const dDupOrd = assertValidDiagnostic(
        (await captureParseError(dupOrder)).diagnostic,
        dupOrder,
        'dup-branch-order'
      );
      expect(dDupOrd.code).toBe('GIT_BRANCH_STATE_ERROR');
      expect(dDupOrd.suggestion).toBeUndefined();

      // Merge unknown branch with fuzzy match preserving trailing attributes
      const mergeTypo = [
        'gitGraph',
        '  commit id: "c1"',
        '  branch develop',
        '  commit id: "d1"',
        '  checkout main',
        `  merge ${typoDev} tag: "v1.0"`,
      ].join('\n');
      const dMgTypo = assertValidDiagnostic(
        (await captureParseError(mergeTypo)).diagnostic,
        mergeTypo,
        'merge-typo'
      );
      expect(dMgTypo.code).toBe('GIT_BRANCH_STATE_ERROR');
      expect(dMgTypo.line).toBe(6);
      expect(dMgTypo.suggestion).toBe('merge develop tag: "v1.0"');

      // Merge self, inherited-parent self, empty current branch, same head, duplicate custom id
      const mergeCases: [string, string][] = [
        ['gitGraph\n  commit\n  merge main', 'into itself'],
        ['gitGraph\n  commit\n  branch dev\n  merge main', 'diverging from'],
        ['gitGraph\n  branch dev\n  merge main', 'no commits'],
        ['gitGraph\n  commit\n  branch dev\n  checkout main\n  merge dev', 'same commit'],
        [
          'gitGraph\n  commit id: "c1"\n  branch dev\n  commit id: "d1"\n  checkout main\n  merge dev id: "c1"',
          'already exists',
        ],
      ];
      for (const [src, hintPart] of mergeCases) {
        const d = assertValidDiagnostic((await captureParseError(src)).diagnostic, src, hintPart);
        expect(d.code).toBe('GIT_BRANCH_STATE_ERROR');
        expect(d.hint).toContain(hintPart);
        expect(d.suggestion).toBeUndefined();
      }
    });

    it('diagnoses GIT_CHERRYPICK_ERROR with semantic parent gating and comment-safe insertion', async () => {
      // Bare cherry-pick
      const bareCp = 'gitGraph\n  commit id: "c1"\n  cherry-pick';
      const dBareCp = assertValidDiagnostic(
        (await captureParseError(bareCp)).diagnostic,
        bareCp,
        'bare-cp'
      );
      expect(dBareCp.code).toBe('GIT_CHERRYPICK_ERROR');
      expect(dBareCp.suggestion).toBeUndefined();

      // Unknown cherry-pick id fuzzy match
      const typoId = 'fet-1';
      const unknownCp = [
        'gitGraph',
        '  commit id: "init"',
        '  branch feature',
        '  commit id: "feat-1"',
        '  checkout main',
        `  cherry-pick id: "${typoId}"`,
      ].join('\n');
      const dUnkCp = assertValidDiagnostic(
        (await captureParseError(unknownCp)).diagnostic,
        unknownCp,
        'unknown-cp'
      );
      expect(dUnkCp.code).toBe('GIT_CHERRYPICK_ERROR');
      expect(dUnkCp.line).toBe(6);
      expect(dUnkCp.suggestion).toBe('cherry-pick id: "feat-1"');

      // Merge commit missing `parent:` inserts `parent:` BEFORE trailing `%%` comment
      const cpMerge = [
        'gitGraph',
        '  commit id: "c1"',
        '  branch dev',
        '  commit id: "d1"',
        '  checkout main',
        '  merge dev id: "m1"',
        '  checkout dev',
        '  cherry-pick id: "m1" %% port merge',
      ].join('\n');
      const dCpMerge = assertValidDiagnostic(
        (await captureParseError(cpMerge)).diagnostic,
        cpMerge,
        'cp-merge-comment'
      );
      expect(dCpMerge.code).toBe('GIT_CHERRYPICK_ERROR');
      expect(dCpMerge.line).toBe(8);
      expect(dCpMerge.suggestion).toBe('cherry-pick id: "m1" parent: "c1" %% port merge');

      // Merge commit missing `parent:` on SAME branch -> semantic gate suppresses broken Try!
      const cpMergeSameBranch = [
        'gitGraph',
        '  commit id: "c1"',
        '  branch dev',
        '  commit id: "d1"',
        '  checkout main',
        '  merge dev id: "m1"',
        '  cherry-pick id: "m1"',
      ].join('\n');
      const dCpSame = assertValidDiagnostic(
        (await captureParseError(cpMergeSameBranch)).diagnostic,
        cpMergeSameBranch,
        'cp-merge-same-branch'
      );
      expect(dCpSame.code).toBe('GIT_CHERRYPICK_ERROR');
      expect(dCpSame.suggestion).toBeUndefined();

      // Invalid `parent:` with unambiguous single explicit parent -> gated Try
      const cpBadParent = [
        'gitGraph',
        '  commit id: "c1"',
        '  branch dev',
        '  commit id: "d1"',
        '  checkout main',
        '  cherry-pick id: "d1" parent: "wrong"',
      ].join('\n');
      const dBadP = assertValidDiagnostic(
        (await captureParseError(cpBadParent)).diagnostic,
        cpBadParent,
        'cp-bad-parent'
      );
      expect(dBadP.code).toBe('GIT_CHERRYPICK_ERROR');
      expect(dBadP.suggestion).toBe('cherry-pick id: "d1" parent: "c1"');

      // Same branch & empty current branch
      const cpOnSame = 'gitGraph\n  commit id: "c1"\n  cherry-pick id: "c1"';
      expect((await captureParseError(cpOnSame)).diagnostic?.code).toBe('GIT_CHERRYPICK_ERROR');
      expect((await captureParseError(cpOnSame)).diagnostic?.suggestion).toBeUndefined();

      const cpEmptyCurr = [
        'gitGraph',
        '  branch dev',
        '  commit id: "d1"',
        '  checkout main',
        '  cherry-pick id: "d1"',
      ].join('\n');
      const dEmptyCurr = assertValidDiagnostic(
        (await captureParseError(cpEmptyCurr)).diagnostic,
        cpEmptyCurr,
        'cp-empty-curr'
      );
      expect(dEmptyCurr.code).toBe('GIT_CHERRYPICK_ERROR');
      expect(dEmptyCurr.suggestion).toBeUndefined();
    });

    it('diagnoses GIT_BRANCH_NAME_SYNTAX and GIT_UNKNOWN_COMMAND variants cleanly', async () => {
      const branchCases: [string, string | undefined][] = [
        ['gitGraph\n  commit\n  checkout -b feature', 'branch feature'],
        ['gitGraph\n  commit\n  switch -c my-feat', 'branch my-feat'],
        ['gitGraph\n  commit\n  branch 0.1', 'branch "0.1"'],
        ['gitGraph\n  commit\n  branch 10.2', 'branch "10.2"'],
        ['gitGraph\n  commit\n  branch 2026.1', 'branch "2026.1"'],
        ['gitGraph\n  commit\n  branch 123', 'branch "123"'],
        ['gitGraph\n  commit\n  branch title1', 'branch "title1"'],
        ['gitGraph\n  commit\n  branch commit', 'branch "commit"'],
        ['gitGraph\n  commit\n  branch 发布分支', 'branch "发布分支"'],
        ['gitGraph\n  commit\n  branch my feature', 'branch "my feature"'],
        ['gitGraph\n  commit\n  branch', undefined],
      ];
      for (const [src, expectedTry] of branchCases) {
        const d = assertValidDiagnostic((await captureParseError(src)).diagnostic, src, src);
        expect(d.code).toBe('GIT_BRANCH_NAME_SYNTAX');
        expect(d.suggestion).toBe(expectedTry);
      }

      const typoBrach = 'bra' + 'ch';
      const typoCherry = 'cherry' + 'pick';
      const unknownCases: [string, string | undefined][] = [
        ['gitGraph\n  accDescr {\n    unclosed overview', '}'],
        ['gitGraph\n  title: Release Plan\n  commit', 'title Release Plan'],
        ['gitGraph\n  title：发布流程\n  commit', 'title 发布流程'],
        ['gitGraph\n  git commit id: "c1"', 'commit id: "c1"'],
        ['gitGraph\n  COMMIT id: "c1"', 'commit id: "c1"'],
        [`gitGraph\n  commit\n  ${typoBrach} dev`, 'branch dev'],
        [
          `gitGraph\n  commit id: "c1"\n  branch dev\n  commit id: "d1"\n  checkout main\n  ${typoCherry} id: "d1"`,
          'cherry-pick id: "d1"',
        ],
        ['gitGraph\n  commit\n  tag v1.0', undefined],
        ['gitGraph\n  commit\n  revert c1', undefined],
        ['gitGraph\n  commit\n  rebase main', undefined],
      ];
      for (const [src, expectedTry] of unknownCases) {
        const d = assertValidDiagnostic((await captureParseError(src)).diagnostic, src, src);
        expect(d.code).toBe('GIT_UNKNOWN_COMMAND');
        expect(d.suggestion).toBe(expectedTry);
      }
    });

    it('enforces audited zero-FP gitGraph CJK full-width rules (incl. Flagship compare-28 & all 4 live bug fixes)', async () => {
      // Flagship compare-28: preserves CJK `title`, quoted CJK, and inner `：` inside full-width quotes!
      const compare28 = [
        'gitGraph',
        '  title 发布流程（2026）：主干',
        '  commit id: "初始化：主干（v1）"',
        '  branch feature',
        '  commit id: "需求（一期）" tag：“发布：v1”',
      ].join('\n');
      const err28 = await captureParseError(compare28);
      const diag28 = assertValidDiagnostic(err28.diagnostic, compare28, 'compare-28');
      expect(diag28.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diag28.line).toBe(5);
      expect(diag28.column).toBe(26);
      expect(diag28.visualColumn).toBe(32);
      expect(diag28.hint).toContain('col 26');
      expect(diag28.hint).toContain('col 27');
      expect(diag28.hint).toContain('col 33');
      expect(diag28.suggestion).toBe('commit id: "需求（一期）" tag:"发布：v1"');

      // Live Bug #1 fix: CJK `title` MUST NOT hijack a real syntax error on line 3!
      const cjkTitleZeroFp = ['gitGraph', '  title 发布流程（2026）：主干', '  commit id: c1'].join(
        '\n'
      );
      const dTitleFp = assertValidDiagnostic(
        (await captureParseError(cjkTitleZeroFp)).diagnostic,
        cjkTitleZeroFp,
        'cjk-title-zero-fp'
      );
      expect(dTitleFp.code).toBe('GIT_COMMIT_SYNTAX');
      expect(dTitleFp.line).toBe(3);
      expect(dTitleFp.suggestion).toBe('commit id: "c1"');

      // Mixed full-width + ASCII quotes -> valid balanced Try
      const mixedQuote = 'gitGraph\n  commit id: “需求：v1"';
      const dMixed = assertValidDiagnostic(
        (await captureParseError(mixedQuote)).diagnostic,
        mixedQuote,
        'mixed-quote'
      );
      expect(dMixed.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dMixed.suggestion).toBe('commit id: "需求：v1"');

      // `accTitle：` / `accDescr ｛...｝` / standalone `｝` closing unclosed `accDescr {`
      const accTitleFw = 'gitGraph\n  accTitle：主干发布（2026）\n  commit';
      const dAccT = assertValidDiagnostic(
        (await captureParseError(accTitleFw)).diagnostic,
        accTitleFw,
        'acc-title-fw'
      );
      expect(dAccT.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dAccT.suggestion).toBe('accTitle:主干发布（2026）');

      const accDescrFw = 'gitGraph\n  accDescr ｛ 说明（一） ｝\n  commit';
      const dAccD = assertValidDiagnostic(
        (await captureParseError(accDescrFw)).diagnostic,
        accDescrFw,
        'acc-descr-fw'
      );
      expect(dAccD.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dAccD.suggestion).toBe('accDescr { 说明（一） }');

      const accUnclosedFw = 'gitGraph\n  accDescr {\n    说明\n  ｝\n  commit';
      const dAccClose = assertValidDiagnostic(
        (await captureParseError(accUnclosedFw)).diagnostic,
        accUnclosedFw,
        'acc-close-fw'
      );
      expect(dAccClose.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dAccClose.line).toBe(4);
      expect(dAccClose.suggestion).toBe('}');

      // Header full-width `：` & inline header statement full-width
      const hdrFw = 'gitGraph LR：\n  commit';
      const dHdrFw = assertValidDiagnostic(
        (await captureParseError(hdrFw)).diagnostic,
        hdrFw,
        'hdr-fw'
      );
      expect(dHdrFw.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dHdrFw.suggestion).toBe('gitGraph LR:');

      const inlineFw = 'gitGraph LR: commit id：“c1”';
      const dInlineFw = assertValidDiagnostic(
        (await captureParseError(inlineFw)).diagnostic,
        inlineFw,
        'inline-fw'
      );
      expect(dInlineFw.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dInlineFw.suggestion).toBe('gitGraph LR: commit id:"c1"');
    });

    it('round-trips Try suggestions cleanly through mermaidAPI.parse across all 6 detectors, CJK, and Flagship compare-25..28', async () => {
      const typoDev = 'dev' + 'lop';
      const typoBrach = 'bra' + 'ch';
      const fixtures: string[] = [
        // compare-25
        '---\ntitle: Release Workflow\n---\ngitGraph LR\n  %% init\n  commit id: "init"\n  branch release\n  commit id: "rc-1"',
        // compare-26
        'gitGraph\n  commit id: "init"\n  branch feature\n  commit id: "feat-1"\n  checkout main\n  %% apply\n  cherry-pick "feat-1"',
        // compare-27
        `gitGraph\n  commit id: "init"\n  branch develop\n  commit id: "dev-1"\n  checkout main\n  %% switch\n  checkout ${typoDev}\n  commit id: "dev-2"`,
        // compare-28
        'gitGraph\n  title 发布流程（2026）：主干\n  commit id: "初始化：主干（v1）"\n  branch feature\n  commit id: "需求（一期）" tag：“发布：v1”',
        // Header variants
        'gitGraph: TB:\n  commit',
        'gitGraph TD:\n  commit',
        'gitGraphLR:\n  commit',
        'gitGraph;\n  commit',
        // Commit/attr variants
        'gitGraph\n  commit id: c1 tag: v1 type: highlight',
        'gitGraph\n  commit id="c1" tag="v1"',
        'gitGraph\n  commit id : "c1"',
        'gitGraph\n  commit initial setup',
        'gitGraph\n  commit id: "c1"， tag: "v1"；',
        'gitGraph\n  commit\n  branch dev order: "02"',
        // Domain variants
        'gitGraph\n  commit\n  branch dev\n  commit\n  checkout main\n  branch dev',
        `gitGraph\n  commit id: "c1"\n  branch develop\n  commit id: "d1"\n  checkout main\n  merge ${typoDev} tag: "v1"`,
        'gitGraph\n  commit id: "c1"\n  branch dev\n  commit id: "d1"\n  checkout main\n  merge dev id: "m1"\n  checkout dev\n  cherry-pick id: "m1" %% port',
        // Branch name variants
        'gitGraph\n  commit\n  checkout -b feature',
        'gitGraph\n  commit\n  branch 10.2',
        'gitGraph\n  commit\n  branch my feature',
        // Unknown command variants
        'gitGraph\n  title: Release Plan\n  commit',
        'gitGraph\n  git commit id: "c1"',
        `gitGraph\n  commit\n  ${typoBrach} dev`,
        // Full-width variants
        'gitGraph LR：\n  commit',
        'gitGraph\n  accTitle：发布图\n  commit',
        'gitGraph\n  accDescr ｛ 说明 ｝\n  commit',
      ];

      for (const src of fixtures) {
        const err = await captureParseError(src);
        const diag = assertValidDiagnostic(err.diagnostic, src, `rt:${src.slice(0, 32)}`);
        expect(diag.suggestion, `Expected Try suggestion for:\n${src}`).toBeDefined();
        const lines = src.split('\n');
        lines[diag.line - 1] = diag.suggestion!;
        const patched = lines.join('\n');
        const parsed = await mermaidAPI.parse(patched);
        expect(parsed.diagramType, `Round-trip failed for patched:\n${patched}`).toBe('gitGraph');
      }
    });

    it('handles 4x50KB adversarial gitGraph diagnostics inputs in strictly O(N) (< 250ms each)', () => {
      // 1. 50KB branch name in checkout (guards against O(|a|*|b|) Levenshtein CPU DoS)
      const hugeBranch = 'b'.repeat(50_000);
      const doc1 = `gitGraph\n  commit\n  branch ${'a'.repeat(50_000)}\n  checkout ${hugeBranch}`;
      const t1 = performance.now();
      const d1 = buildErrorDiagnostic(
        new Error(
          `Trying to checkout branch which is not yet created. (Help try using "branch ${hugeBranch}")`
        ),
        doc1,
        { diagramType: 'gitGraph' }
      );
      expect(performance.now() - t1).toBeLessThan(250);
      expect(d1.code).toBe('GIT_BRANCH_STATE_ERROR');
      expect(d1.suggestion).toBeUndefined();

      // 2. 50KB full-width colon & quote flood in scanGitGraphLineForFullWidth
      const doc2 = `gitGraph\n  commit id: "${'中'.repeat(25_000)}" tag：${'：“'.repeat(12_500)}`;
      const t2 = performance.now();
      const d2 = buildErrorDiagnostic(
        {
          message: 'Parsing failed',
          result: { lexerErrors: [{ line: 2, column: 10 }], parserErrors: [] },
        },
        doc2,
        { diagramType: 'gitGraph' }
      );
      expect(performance.now() - t2).toBeLessThan(250);
      expect(d2.code).toBe('FULLWIDTH_PUNCTUATION');

      // 3. 50KB commit attribute flood with commas/unquoted words
      const doc3 = `gitGraph\n  commit id: ${'x '.repeat(25_000)}`;
      const t3 = performance.now();
      const d3 = buildErrorDiagnostic(
        {
          message: 'Parsing failed',
          result: {
            lexerErrors: [],
            parserErrors: [{ token: { startLine: 2, startColumn: 14, endLine: 2, endColumn: 15 } }],
          },
        },
        doc3,
        { diagramType: 'gitGraph' }
      );
      expect(performance.now() - t3).toBeLessThan(250);
      expect(d3.code).toBe('GIT_COMMIT_SYNTAX');

      // 4. 50KB+ multi-line diagram with 1,500 commits + Step 5 domain error
      const lines4 = ['gitGraph', '  commit id: "c0"'];
      for (let i = 1; i <= 1500; i++) {
        lines4.push(`  commit id: "commit_${i}_padding_text"`);
      }
      lines4.push('  checkout unknown_branch');
      const doc4 = lines4.join('\n');
      expect(doc4.length).toBeGreaterThan(50_000);
      const t4 = performance.now();
      const d4 = buildErrorDiagnostic(
        new Error(
          'Trying to checkout branch which is not yet created. (Help try using "branch unknown_branch")'
        ),
        doc4,
        { diagramType: 'gitGraph' }
      );
      expect(performance.now() - t4).toBeLessThan(250);
      expect(d4.code).toBe('GIT_BRANCH_STATE_ERROR');

      // 5. P0-1 Red-Team Regression: 50KB whitespace header line must NOT trigger O(N^2) ReDoS
      const doc5 = `gitGraph${' '.repeat(49_980)}!`;
      const t5 = performance.now();
      const d5 = buildErrorDiagnostic(
        {
          message: 'Parsing failed',
          result: { lexerErrors: [{ line: 1, column: 49_989 }], parserErrors: [] },
        },
        doc5,
        { diagramType: 'gitGraph' }
      );
      expect(performance.now() - t5).toBeLessThan(100);
      expect(d5.code).toBe('GIT_HEADER_SYNTAX');
      expect(d5.column).toBe(49_989);
    });

    it('enforces PR #2J-2 audit & red-team regressions (valid inline headers, spaced title :, accDescr extra, 22-digit order)', async () => {
      // P1-4: Valid `gitGraph LR:` / `TB:` inline headers diagnose the inline body rather than blaming valid `LR:`
      const typoCommit = 'com' + 'it';
      for (const [src, expectedCol, expectedTry] of [
        [`gitGraph LR: ${typoCommit}`, 14, 'gitGraph LR: commit'],
        ['gitGraph LR: git commit', 14, 'gitGraph LR: commit'],
        ['gitGraph TB: COMMIT', 14, 'gitGraph TB: commit'],
        ['gitGraph LR: tag v1.0', 14, undefined],
        ['gitGraph LR: title：我的图', 19, 'gitGraph LR: title 我的图'],
      ] as [string, number, string | undefined][]) {
        const d = assertValidDiagnostic((await captureParseError(src)).diagnostic, src, src);
        expect(d.code).toBe('GIT_UNKNOWN_COMMAND');
        expect(d.line).toBe(1);
        expect(d.column).toBe(expectedCol);
        expect(d.suggestion).toBe(expectedTry);
      }

      // 796e4ec2 P1 #2: Valid `title : Release Plan` does NOT trigger prior-line false positive
      const badCmd = 'bad' + 'cmd';
      const validSpacedTitle = `gitGraph\n  title : Release Plan\n  ${badCmd}`;
      const dSpacedTitle = assertValidDiagnostic(
        (await captureParseError(validSpacedTitle)).diagnostic,
        validSpacedTitle,
        'valid-spaced-title'
      );
      expect(dSpacedTitle.line).toBe(3);
      expect(dSpacedTitle.code).not.toBe('GIT_UNKNOWN_COMMAND');

      // 796e4ec2 P1 #3: `accDescr ｛ 说明 ｝ extra` suppresses invalid Try
      const accExtra = 'gitGraph\n  accDescr ｛ 说明 ｝ extra\n  commit';
      const dAccExtra = assertValidDiagnostic(
        (await captureParseError(accExtra)).diagnostic,
        accExtra,
        'acc-extra'
      );
      expect(dAccExtra.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dAccExtra.suggestion).toBeUndefined();

      // 796e4ec2 P2 #1 & #2: inline header full-width accTitle & comment-guarded accDescr closing brace
      const inlineAccTitle = 'gitGraph accTitle：发布图';
      const dInlineAcc = assertValidDiagnostic(
        (await captureParseError(inlineAccTitle)).diagnostic,
        inlineAccTitle,
        'inline-acc-title'
      );
      expect(dInlineAcc.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dInlineAcc.suggestion).toBe('gitGraph accTitle:发布图');

      const accCommentBrace = 'gitGraph\n  accDescr ｛ 说明 ｝ %% note ｝\n  commit';
      const dAccComment = assertValidDiagnostic(
        (await captureParseError(accCommentBrace)).diagnostic,
        accCommentBrace,
        'acc-comment-brace'
      );
      expect(dAccComment.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dAccComment.suggestion).toBe('accDescr { 说明 } %% note ｝');

      // P2-2: Valid 22-digit `order:` integer does NOT false-positive with `1e+21`
      const bigOrder = `gitGraph\n  branch dev order: 1000000000000000000000\n  ${badCmd}`;
      const dBigOrd = assertValidDiagnostic(
        (await captureParseError(bigOrder)).diagnostic,
        bigOrder,
        'big-order-int'
      );
      expect(dBigOrd.line).toBe(3);
      expect(dBigOrd.code).not.toBe('GIT_COMMIT_SYNTAX');

      // R2-P1-2 & R3-P2-1: Colon+semicolon headers and unrecognized tokens after valid colon headers report GIT_HEADER_SYNTAX cleanly
      for (const [src, expectedCol, expectedTry] of [
        ['gitGraph:;\n  commit', 10, 'gitGraph'],
        ['gitGraph:；\n  commit', 10, 'gitGraph'],
        ['gitGraph: ;\n  commit', 11, 'gitGraph'],
        ['gitGraph LR:;\n  commit', 13, 'gitGraph LR:'],
        ['gitGraph LR:；\n  commit', 13, 'gitGraph LR:'],
        ['gitGraph LR: ;;\n  commit', 14, 'gitGraph LR:'],
        ['gitGraph TB: ；；\n  commit', 14, 'gitGraph TB:'],
        ['gitGraph: LR:;\n  commit', 9, 'gitGraph LR:'],
        ['gitGraph: foo\n  commit', 11, undefined],
        ['gitGraph LR: LR:\n  commit', 14, undefined],
      ] as [string, number, string | undefined][]) {
        const d = assertValidDiagnostic((await captureParseError(src)).diagnostic, src, src);
        expect(d.code, src).toBe('GIT_HEADER_SYNTAX');
        expect(d.line, src).toBe(1);
        expect(d.column, src).toBe(expectedCol);
        expect(d.suggestion, src).toBe(expectedTry);
      }

      // R3-P1-1: Valid inline headers do NOT hijack line-2 errors or Step-8 full-width `｝` yields
      const inlineValidLine2Err = `gitGraph LR: commit id: "c1"\n  ${badCmd}`;
      const dLine2 = assertValidDiagnostic(
        (await captureParseError(inlineValidLine2Err)).diagnostic,
        inlineValidLine2Err,
        'inline-valid-line2-err'
      );
      expect(dLine2.line).toBe(2);
      expect(dLine2.code).not.toBe('GIT_HEADER_SYNTAX');

      const inlineAccFw1 = 'gitGraph LR: accDescr {\n  hello\n｝';
      const dInlineAccFw1 = assertValidDiagnostic(
        (await captureParseError(inlineAccFw1)).diagnostic,
        inlineAccFw1,
        'inline-acc-fw-1'
      );
      expect(dInlineAccFw1.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dInlineAccFw1.line).toBe(3);
      expect(dInlineAccFw1.suggestion).toBe('}');

      const inlineAccFw2 = 'gitGraph: commit\n  accDescr {\n  hello\n｝';
      const dInlineAccFw2 = assertValidDiagnostic(
        (await captureParseError(inlineAccFw2)).diagnostic,
        inlineAccFw2,
        'inline-acc-fw-2'
      );
      expect(dInlineAccFw2.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dInlineAccFw2.line).toBe(4);
      expect(dInlineAccFw2.suggestion).toBe('}');
    });
  });
});
