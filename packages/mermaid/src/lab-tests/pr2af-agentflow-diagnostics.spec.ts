// cspell:ignore fullwidth agentflow agentflows agenflow agentflwo refdoc linkstyle acctitle accdescr
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import type { DiagnosticError, MermaidErrorDiagnostic } from '../errorDiagnostics.js';
import { buildErrorDiagnostic, isAgentflowDiagram } from '../errorDiagnostics.js';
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

type AgentflowDiagnosticError = DiagnosticError & {
  str?: unknown;
  hash?: JisonHashLike;
};

async function captureParseError(
  input: string,
  options?: { allowUpstreamTypeError?: boolean }
): Promise<AgentflowDiagnosticError> {
  try {
    await mermaidAPI.parse(input);
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    if (!options?.allowUpstreamTypeError) {
      expect(error).not.toBeInstanceOf(TypeError);
    }
    return error as AgentflowDiagnosticError;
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
    `Fixed agentflow diagram should parse cleanly:\n${patched}`
  ).resolves.toBeTruthy();
}

describe('PR #2AF AgentFlow (`agentflow-beta`) Diagnostics & Adversarial Stress Suite', () => {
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

  describe('1. Valid AgentFlow Zero-FP & isAgentflowDiagram / English Exclusions', () => {
    it('parses valid agentflow-beta diagrams across all directions, shapes, edges, blocks, connectors, linkStyle, comments, directives, frontmatter, and rich CJK', async () => {
      const directions = ['LR', 'RL', 'TB', 'BT', 'TD', 'BR', '<', '>', '^', 'v'];
      for (const dir of directions) {
        await expect(
          mermaidAPI.parse(`agentflow-beta ${dir}\n  a["Start"] --> b["Done"]`),
          `direction-${dir}`
        ).resolves.toBeTruthy();
      }
      await expect(
        mermaidAPI.parse('agentflow-beta   \n  a["Start"] --> b["Done"]'),
        'bare-header-trailing-spaces'
      ).resolves.toBeTruthy();

      const validDiagrams: readonly { label: string; input: string }[] = [
        {
          label: 'full-feature-agentflow',
          input: [
            'agentflow-beta TB',
            '  %% Top body comment (preserved during parsing)',
            '  t1@{ shape: task, label: "Triage Ticket" }',
            '  t2@{ shape: tool, label: "Search Docs" }',
            '  t3@{ shape: input, label: "User Prompt" }',
            '  t4@{ shape: decision, label: "Escalation?" }',
            '  t5@{ shape: refdoc, label: "Policy Guide" }',
            '  t6@{ shape: action, label: "Send Reply" }',
            '  t7@{ shape: round, label: "Legacy Round" }',
            '  t8@{',
            '    shape: tool',
            '    label: "Multi-line Tool"',
            '  }',
            '  connector gh["GitHub"]',
            '  connector\u3000gh2["GitHub Space"]',
            '  connector slack["Slack"]@{ protocol: "mcp" }',
            '  flow research["Research Phase"]',
            '    r1["Gather"] --> r2["Draft"]',
            '  end',
            '  flow\u3000review["Review Phase"]',
            '    rev1["Check"] --> rev2["Approve"]',
            '  end',
            '  global',
            '    mem["Shared Context"]',
            '  end',
            '  t3 --> t1',
            '  t1 -- lookup --> t2',
            '  t1 --ok--> t4',
            '  t2 -.- t5',
            '  t1 & t2 --> t4',
            '  x-->y',
            '  o-->p',
            '  x--x y',
            '  t1 & x-->y',
            '  t1 -->|"a | b"| t6',
            '  t1 -->|line 1',
            '  line 2| t2',
            '  t1 e9@ --> t6',
            '  flag1>Step -> 1] --> flag2>Step; 1]',
            '  flag3>步骤：一] --> t6',
            '  accTitle: Part 1; Part 2',
            '  accDescr: Left; Right',
            '  ml1@{',
            '    shape: task',
            '  } --> ml2',
            '  ml3["line 1',
            '  line 2"] --> ml4',
            '  ml5["line 1',
            '  line 2"]@{ shape: tool }',
            '  t4 -->|ok| t6',
            '  t4 --x t7',
            '  t6 --> t8',
            '  linkStyle 0 stroke:#f00',
          ].join('\n'),
        },
        {
          label: 'frontmatter-directives-comments-and-accessibility',
          input: [
            '---',
            'title: Support Triage AgentFlow',
            '---',
            '%% Comment before directive',
            "%%{init: {'theme': 'forest'}}%%",
            '%%{init: {',
            "  'theme': 'neutral'",
            '}}%%',
            'agentflow-beta LR',
            '  accTitle: Support Triage Workflow',
            '  accDescr: Routes customer tickets through automated triage',
            '  accDescr {',
            '    Multi-line accessibility description',
            '  }',
            '  %% Body comment',
            '  intake["Intake"] --> resolve["Resolve"]',
          ].join('\n'),
        },
        {
          label: 'rich-cjk-valid-agentflow',
          input: [
            'agentflow-beta TB',
            '  accTitle: 审批智能体（2026）：完整流程',
            '  accDescr: 包含人工审核、自动发布与参考规范',
            '  %% 注释：中文全角标点合法（不触发误报）',
            '  审核["人工审核（2026）：高风险"] --> 发布["自动发布，通知群组"]',
            '  审核 -->|通过：正常| 发布',
            '  参考文档@{ shape: refdoc, label: "规范手册（2026）：核心条款，必读" }',
            '  审核 -.- 参考文档',
          ].join('\n'),
        },
      ];

      for (const tc of validDiagrams) {
        await expect(mermaidAPI.parse(tc.input), tc.label).resolves.toBeTruthy();
      }
    });

    it('identifies agentflow diagram types and header fallbacks while excluding other diagrams, error states, and English words', () => {
      expect(isAgentflowDiagram('agentflow')).toBe(true);
      expect(isAgentflowDiagram('agentflow-beta')).toBe(true);
      expect(isAgentflowDiagram('  AGENTFLOW-BETA  ')).toBe(true);
      expect(isAgentflowDiagram(undefined, 'agentflow-beta TB')).toBe(true);
      expect(isAgentflowDiagram('', '  agent flow')).toBe(true);
      expect(isAgentflowDiagram(undefined, 'agentflowDiagram')).toBe(true);
      expect(isAgentflowDiagram(undefined, '%%{init: {}}%% agentflow-beta')).toBe(true);

      expect(isAgentflowDiagram('error', 'agentflow-beta')).toBe(false);
      expect(isAgentflowDiagram('flowchart', 'agentflow-beta')).toBe(false);
      expect(isAgentflowDiagram(undefined, 'flowchart TD')).toBe(false);

      const excludedWords = ['agent', 'agents', 'agency', 'agenda', 'flow', 'flows', 'workflow'];
      for (const word of excludedWords) {
        expect(isAgentflowDiagram(undefined, word), word).toBe(false);
      }
    });

    it('never false-positives AGENTFLOW_HEADER_SYNTAX or suggests agentflow on ordinary English words', async () => {
      const excludedWords = ['agent', 'agents', 'agency', 'agenda', 'flow', 'flows', 'workflow'];
      for (const word of excludedWords) {
        const input = `${word}\n  a --> b`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `agentflow-excluded-${word}`);
        expect(diag.code, word).not.toBe('AGENTFLOW_HEADER_SYNTAX');
        expect(diag.suggestion ?? '', word).not.toMatch(/agentflow/i);
        expect(diag.hint ?? '', word).not.toMatch(/agentflow/i);
      }
    });
  });

  describe('2. Header Variants, Case Mismatch, Aliases, Typos & Fullwidth Headers', () => {
    const validBody = '  a["Start"] --> b["Done"]';

    it('diagnoses HEADER_CASE_MISMATCH on Agentflow-beta and AgentFlow-beta LR with live-verified Try:', async () => {
      const cases: readonly { hdr: string; expectedTry: string }[] = [
        { hdr: 'Agentflow-beta', expectedTry: 'agentflow-beta' },
        { hdr: 'AgentFlow-beta LR', expectedTry: 'agentflow-beta LR' },
      ];

      for (const tc of cases) {
        const input = `${tc.hdr}\n${validBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `agentflow-case-${tc.hdr}`);
        expect(diag.code, tc.hdr).toBe('HEADER_CASE_MISMATCH');
        expect(diag.line, tc.hdr).toBe(1);
        expect(diag.column, tc.hdr).toBe(1);
        expect(diag.suggestion, tc.hdr).toBe(tc.expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses AGENTFLOW_HEADER_SYNTAX across aliases, lowercase direction, trailing colon, and header comments with live-verified Try:', async () => {
      const cases: readonly { hdr: string; expectedCol: number; expectedTry: string }[] = [
        { hdr: 'agentflow TB', expectedCol: 1, expectedTry: 'agentflow-beta TB' },
        { hdr: 'agent-flow LR', expectedCol: 1, expectedTry: 'agentflow-beta LR' },
        { hdr: 'agentflowDiagram', expectedCol: 1, expectedTry: 'agentflow-beta' },
        { hdr: 'agent flow', expectedCol: 1, expectedTry: 'agentflow-beta' },
        { hdr: 'agentflow-beta lr', expectedCol: 16, expectedTry: 'agentflow-beta LR' },
        { hdr: 'agentflow-beta:', expectedCol: 15, expectedTry: 'agentflow-beta' },
        {
          hdr: 'agentflow-beta %% note',
          expectedCol: 16,
          expectedTry: 'agentflow-beta TB %% note',
        },
      ];

      for (const tc of cases) {
        const input = `${tc.hdr}\n${validBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `agentflow-header-${tc.hdr}`);
        expect(diag.code, tc.hdr).toBe('AGENTFLOW_HEADER_SYNTAX');
        expect(diag.line, tc.hdr).toBe(1);
        expect(diag.column, tc.hdr).toBe(tc.expectedCol);
        expect(diag.suggestion, tc.hdr).toBe(tc.expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses UNKNOWN_DIAGRAM_TYPO on agenflow-beta and agentflwo-beta with live-verified Try:', async () => {
      const typoHeaders = ['agenflow-beta', 'agentflwo-beta'];
      for (const hdr of typoHeaders) {
        const input = `${hdr}\n${validBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `agentflow-typo-${hdr}`);
        expect(diag.code, hdr).toBe('UNKNOWN_DIAGRAM_TYPO');
        expect(diag.line, hdr).toBe(1);
        expect(diag.column, hdr).toBe(1);
        expect(diag.suggestion, hdr).toBe('agentflow-beta');
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses FULLWIDTH_PUNCTUATION on fullwidth AgentFlow headers at exact raw columns with live-verified Try:', async () => {
      const fwCases: readonly { label: string; hdr: string; expectedCol: number }[] = [
        { label: 'fw-hyphen', hdr: 'agentflow－beta', expectedCol: 10 },
        { label: 'fw-letters', hdr: 'ａｇｅｎｔｆｌｏｗ-beta', expectedCol: 1 },
        { label: 'fw-trailing-colon', hdr: 'agentflow-beta：', expectedCol: 15 },
      ];

      for (const tc of fwCases) {
        const input = `${tc.hdr}\n${validBody}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(
          err.diagnostic,
          input,
          `agentflow-fw-header-${tc.label}`
        );
        expect(diag.code, tc.label).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line, tc.label).toBe(1);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, tc.label).toBe('agentflow-beta');
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }
    });

    it('omits header Try: when a second body defect would still leave the diagram unparseable (0% TRY_FAIL)', async () => {
      const multiDefectCases: readonly {
        label: string;
        input: string;
        expectedCode: string;
        expectedCol: number;
      }[] = [
        {
          label: 'alias-plus-unclosed-accdescr',
          input: 'agentflow\n  accDescr {',
          expectedCode: 'AGENTFLOW_HEADER_SYNTAX',
          expectedCol: 1,
        },
        {
          label: 'alias-plus-unsupported-edge',
          input: 'agentflow\n  a -.-> b',
          expectedCode: 'AGENTFLOW_HEADER_SYNTAX',
          expectedCol: 1,
        },
        {
          label: 'case-plus-unsupported-edge',
          input: 'Agentflow-beta\n  a -.-> b',
          expectedCode: 'HEADER_CASE_MISMATCH',
          expectedCol: 1,
        },
        {
          label: 'typo-plus-unsupported-edge',
          input: 'agenflow-beta\n  a -.-> b',
          expectedCode: 'UNKNOWN_DIAGRAM_TYPO',
          expectedCol: 1,
        },
        {
          label: 'fw-header-plus-unsupported-edge',
          input: 'agentflow－beta\n  a -.-> b',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedCol: 10,
        },
      ];

      for (const tc of multiDefectCases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `agentflow-omit-${tc.label}`);
        expect(diag.code, tc.label).toBe(tc.expectedCode);
        expect(diag.line, tc.label).toBe(1);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, `${tc.label} must omit unsafe Try:`).toBeUndefined();
      }
    });
  });

  describe('3. Double-Frontmatter-Offset Guard & Metadata YAML / Shape Diagnostics', () => {
    it('prevents double frontmatter offset on positionedShapeError (exact line 6, NOT 9) with live-verified fuzzy Try:', async () => {
      const input = [
        '---',
        'title: Triage Agent',
        '---',
        '%% Comment line 4',
        'agentflow-beta',
        '  intake@{ shape: Task, label: "Triage Ticket" }',
      ].join('\n');

      const err = await captureParseError(input);
      const diag = assertValidDiagnostic(err.diagnostic, input, 'agentflow-double-offset-shape');
      expect(diag.code).toBe('AGENTFLOW_INVALID_SHAPE');
      expect(diag.line).toBe(6);
      expect(diag.column).toBe(19);
      expect(diag.hint).toContain('task');
      expect(diag.suggestion).toBe('  intake@{ shape: task, label: "Triage Ticket" }');
      await applySuggestionAndVerify(input, diag.line, diag.suggestion);
    });

    it('prevents double frontmatter offset and frontmatter hijacking on rethrowMetadataYamlError (exact line 6, NOT 9)', async () => {
      const input = [
        '---',
        'title: Metadata YAML',
        '---',
        '%% Comment line 4',
        'agentflow-beta',
        '  a@{ shape: tool; label: "Search" }',
      ].join('\n');

      const err = await captureParseError(input);
      const diag = assertValidDiagnostic(err.diagnostic, input, 'agentflow-double-offset-yaml');
      expect(diag.code).toBe('AGENTFLOW_METADATA_YAML');
      expect(diag.code).not.toBe('FRONTMATTER_INVALID_YAML');
      expect(diag.line).toBe(6);
      expect(diag.column).toBe(18);
      expect(diag.suggestion).toBe('  a@{ shape: tool, label: "Search" }');
      await applySuggestionAndVerify(input, diag.line, diag.suggestion);
    });

    it('diagnoses missing comma, multi-line equals metadata (live-verified Try:), and unclosed single/multi-line @{ blocks', async () => {
      const missingComma = ['agentflow-beta', '  a@{ shape: tool label: "X" }'].join('\n');
      const eComma = await captureParseError(missingComma);
      const dComma = assertValidDiagnostic(
        eComma.diagnostic,
        missingComma,
        'agentflow-meta-missing-comma'
      );
      expect(dComma.code).toBe('AGENTFLOW_METADATA_YAML');
      expect(dComma.line).toBe(2);
      expect(dComma.column).toBe(19);
      expect(dComma.suggestion).toBe('  a@{ shape: tool, label: "X" }');
      await applySuggestionAndVerify(missingComma, dComma.line, dComma.suggestion);

      // Multi-line `shape = tool` followed by `label: "X"` triggers genuine js-yaml YAMLException -> EQUALS_INSTEAD_OF_COLON
      const multiEquals = [
        'agentflow-beta',
        '  a@{',
        '    shape = tool',
        '    label: "Search"',
        '  }',
      ].join('\n');
      const eMultiEq = await captureParseError(multiEquals);
      const dMultiEq = assertValidDiagnostic(
        eMultiEq.diagnostic,
        multiEquals,
        'agentflow-meta-multi-equals'
      );
      expect(dMultiEq.code).toBe('AGENTFLOW_METADATA_YAML');
      expect(dMultiEq.line).toBe(3);
      expect(dMultiEq.column).toBe(11);
      expect(dMultiEq.suggestion).toBe('    shape: tool');
      await applySuggestionAndVerify(multiEquals, dMultiEq.line, dMultiEq.suggestion);

      // Unclosed single-line & multi-line `@{` inside `flow` (live Jison EOF failure -> AGENTFLOW_UNCLOSED_METADATA)
      const unclosedSingle = ['agentflow-beta', '  flow main', '    a@{ shape: tool'].join('\n');
      const eSingle = await captureParseError(unclosedSingle);
      const dSingle = assertValidDiagnostic(
        eSingle.diagnostic,
        unclosedSingle,
        'agentflow-unclosed-meta-single'
      );
      expect(dSingle.code).toBe('AGENTFLOW_UNCLOSED_METADATA');
      expect(dSingle.line).toBe(3);
      expect(dSingle.column).toBe(6);
      expect(dSingle.suggestion).toBeUndefined();

      const unclosedMulti = ['agentflow-beta', '  flow main', '    a@{', '      shape: tool'].join(
        '\n'
      );
      const eMulti = await captureParseError(unclosedMulti);
      const dMulti = assertValidDiagnostic(
        eMulti.diagnostic,
        unclosedMulti,
        'agentflow-unclosed-meta-multi'
      );
      expect(dMulti.code).toBe('AGENTFLOW_UNCLOSED_METADATA');
      expect(dMulti.line).toBe(3);
      expect(dMulti.column).toBe(6);
      expect(dMulti.suggestion).toBeUndefined();
    });
  });

  describe('4. Top-8 Body Syntax Mistakes & Zero-FP CJK Fullwidth', () => {
    it('diagnoses AGENTFLOW_UNSUPPORTED_EDGE across -.->, ==>, ---, --o, ->, and -. label .-> with live-verified Try:', async () => {
      const cases: readonly {
        label: string;
        line: string;
        expectedCol: number;
        expectedTry: string;
      }[] = [
        {
          label: 'dotted-arrow',
          line: '  draft -.-> guide',
          expectedCol: 9,
          expectedTry: '  draft -.- guide',
        },
        {
          label: 'thick-arrow',
          line: '  a ==> b',
          expectedCol: 5,
          expectedTry: '  a --> b',
        },
        {
          label: 'open-triple-dash',
          line: '  a --- b',
          expectedCol: 5,
          expectedTry: '  a --> b',
        },
        {
          label: 'circle-arrow',
          line: '  a --o b',
          expectedCol: 5,
          expectedTry: '  a --> b',
        },
        {
          label: 'single-dash-arrow',
          line: '  a -> b',
          expectedCol: 5,
          expectedTry: '  a --> b',
        },
        {
          label: 'dotted-split-edge',
          line: '  a -. label .-> b',
          expectedCol: 5,
          expectedTry: '  a -->|label| b',
        },
        {
          label: 'bidirectional-arrow',
          line: '  a <--> b',
          expectedCol: 5,
          expectedTry: '  a --> b',
        },
        {
          label: 'cross-leading-marker-arrow',
          line: '  a x--x b',
          expectedCol: 5,
          expectedTry: '  a --x b',
        },
        {
          label: 'circle-leading-marker-arrow',
          line: '  a o--o b',
          expectedCol: 5,
          expectedTry: '  a --> b',
        },
      ];

      for (const tc of cases) {
        const input = ['agentflow-beta', tc.line].join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `agentflow-edge-${tc.label}`);
        expect(diag.code, tc.label).toBe('AGENTFLOW_UNSUPPORTED_EDGE');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, tc.label).toBe(tc.expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses AGENTFLOW_SUBGRAPH_UNSUPPORTED with live-verified flow replacement Try:', async () => {
      const bareSubgraph = ['agentflow-beta', '  subgraph Research', '    a --> b', '  end'].join(
        '\n'
      );
      const eBare = await captureParseError(bareSubgraph);
      const dBare = assertValidDiagnostic(
        eBare.diagnostic,
        bareSubgraph,
        'agentflow-subgraph-bare'
      );
      expect(dBare.code).toBe('AGENTFLOW_SUBGRAPH_UNSUPPORTED');
      expect(dBare.line).toBe(2);
      expect(dBare.column).toBe(3);
      expect(dBare.suggestion).toBe('  flow Research');
      await applySuggestionAndVerify(bareSubgraph, dBare.line, dBare.suggestion);

      const titledSubgraph = [
        'agentflow-beta',
        '  subgraph research["Research Phase"]',
        '    a --> b',
        '  end',
      ].join('\n');
      const eTitled = await captureParseError(titledSubgraph);
      const dTitled = assertValidDiagnostic(
        eTitled.diagnostic,
        titledSubgraph,
        'agentflow-subgraph-titled'
      );
      expect(dTitled.code).toBe('AGENTFLOW_SUBGRAPH_UNSUPPORTED');
      expect(dTitled.line).toBe(2);
      expect(dTitled.column).toBe(3);
      expect(dTitled.suggestion).toBe('  flow research["Research Phase"]');
      await applySuggestionAndVerify(titledSubgraph, dTitled.line, dTitled.suggestion);
    });

    it('diagnoses AGENTFLOW_UNCLOSED_BLOCK, AGENTFLOW_EXTRA_END, and AGENTFLOW_GLOBAL_SYNTAX', async () => {
      const unclosedFlow = ['agentflow-beta', '  flow main', '    a --> b'].join('\n');
      const eFlow = await captureParseError(unclosedFlow);
      const dFlow = assertValidDiagnostic(
        eFlow.diagnostic,
        unclosedFlow,
        'agentflow-unclosed-flow'
      );
      expect(dFlow.code).toBe('AGENTFLOW_UNCLOSED_BLOCK');
      expect(dFlow.line).toBe(2);
      expect(dFlow.column).toBe(3);
      expect(dFlow.suggestion).toBeUndefined();

      const unclosedGlobal = ['agentflow-beta', '  global', '    g1["Shared"]'].join('\n');
      const eGlobal = await captureParseError(unclosedGlobal);
      const dGlobal = assertValidDiagnostic(
        eGlobal.diagnostic,
        unclosedGlobal,
        'agentflow-unclosed-global'
      );
      expect(dGlobal.code).toBe('AGENTFLOW_UNCLOSED_BLOCK');
      expect(dGlobal.line).toBe(2);
      expect(dGlobal.column).toBe(3);
      expect(dGlobal.suggestion).toBeUndefined();

      const extraEnd = ['agentflow-beta', '  a --> b', '  end'].join('\n');
      const eEnd = await captureParseError(extraEnd);
      const dEnd = assertValidDiagnostic(eEnd.diagnostic, extraEnd, 'agentflow-extra-end');
      expect(dEnd.code).toBe('AGENTFLOW_EXTRA_END');
      expect(dEnd.line).toBe(3);
      expect(dEnd.column).toBe(3);
      expect(dEnd.suggestion).toBeUndefined();

      const invalidGlobal = ['agentflow-beta', '  global myId', '    g1["Shared"]', '  end'].join(
        '\n'
      );
      const eBadGlobal = await captureParseError(invalidGlobal);
      const dBadGlobal = assertValidDiagnostic(
        eBadGlobal.diagnostic,
        invalidGlobal,
        'agentflow-global-id'
      );
      expect(dBadGlobal.code).toBe('AGENTFLOW_GLOBAL_SYNTAX');
      expect(dBadGlobal.line).toBe(2);
      expect(dBadGlobal.column).toBe(10);
      expect(dBadGlobal.suggestion).toBe('  global');
      await applySuggestionAndVerify(invalidGlobal, dBadGlobal.line, dBadGlobal.suggestion);
    });

    it('diagnoses AGENTFLOW_RESERVED_KEYWORD_ID (live-verified Try:) and AGENTFLOW_TITLE_SYNTAX', async () => {
      const reservedCases: readonly {
        label: string;
        line: string;
        expectedCol: number;
        expectedTry: string;
      }[] = [
        {
          label: 'end-as-target-id',
          line: '  a --> end',
          expectedCol: 9,
          expectedTry: '  a --> endNode["end"]',
        },
        {
          label: 'flow-as-node-id',
          line: '  flow["Step"] --> b',
          expectedCol: 3,
          expectedTry: '  flowNode["Step"] --> b',
        },
        {
          label: 'global-as-node-id',
          line: '  global --> b',
          expectedCol: 3,
          expectedTry: '  globalNode["global"] --> b',
        },
        {
          label: 'connector-as-node-id',
          line: '  connector["API"] --> b',
          expectedCol: 3,
          expectedTry: '  connectorNode["API"] --> b',
        },
      ];

      for (const tc of reservedCases) {
        const input = ['agentflow-beta', tc.line].join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `agentflow-reserved-${tc.label}`);
        expect(diag.code, tc.label).toBe('AGENTFLOW_RESERVED_KEYWORD_ID');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, tc.label).toBe(tc.expectedTry);
        await applySuggestionAndVerify(input, diag.line, diag.suggestion);
      }

      const bareTitle = ['agentflow-beta', '  title My Flow', '  a --> b'].join('\n');
      const eTitle = await captureParseError(bareTitle);
      const dTitle = assertValidDiagnostic(eTitle.diagnostic, bareTitle, 'agentflow-bare-title');
      expect(dTitle.code).toBe('AGENTFLOW_TITLE_SYNTAX');
      expect(dTitle.line).toBe(2);
      expect(dTitle.column).toBe(3);
      expect(dTitle.suggestion).toBeUndefined();
    });

    it('diagnoses AGENTFLOW_CONNECTOR_SYNTAX, AGENTFLOW_LINKSTYLE_OUT_OF_BOUNDS, and AGENTFLOW_ACCDESCR_SYNTAX', async () => {
      const badConnector = ['agentflow-beta', '  connector gh("GH")'].join('\n');
      const eConn = await captureParseError(badConnector);
      const dConn = assertValidDiagnostic(
        eConn.diagnostic,
        badConnector,
        'agentflow-connector-parentheses'
      );
      expect(dConn.code).toBe('AGENTFLOW_CONNECTOR_SYNTAX');
      expect(dConn.line).toBe(2);
      expect(dConn.column).toBe(15);
      expect(dConn.suggestion).toBe('  connector gh["GH"]');
      await applySuggestionAndVerify(badConnector, dConn.line, dConn.suggestion);

      const linkStyleOutOfBounds = ['agentflow-beta', '  a --> b', '  linkStyle 5 stroke:red'].join(
        '\n'
      );
      // Upstream v12.3.0 `agentflowDb.ts:825` throws TypeError because Jison passes string `$NUM`
      const eLinkStyle = await captureParseError(linkStyleOutOfBounds, {
        allowUpstreamTypeError: true,
      });
      expect(eLinkStyle).toBeInstanceOf(TypeError);
      const dLinkStyle = assertValidDiagnostic(
        eLinkStyle.diagnostic,
        linkStyleOutOfBounds,
        'agentflow-linkstyle-bounds'
      );
      expect(dLinkStyle.code).toBe('AGENTFLOW_LINKSTYLE_OUT_OF_BOUNDS');
      expect(dLinkStyle.code).not.toBe('FLOW_LINKSTYLE_OOB');
      expect(dLinkStyle.line).toBe(3);
      expect(dLinkStyle.column).toBe(13);
      expect(dLinkStyle.suggestion).toBe('  linkStyle 0 stroke:red');
      await applySuggestionAndVerify(linkStyleOutOfBounds, dLinkStyle.line, dLinkStyle.suggestion);

      // Also verify direct explicit Error message path (numeric `updateLink` / future upstream fix)
      const explicitOobDiag = assertValidDiagnostic(
        buildErrorDiagnostic(
          new Error(
            'The index 5 for linkStyle is out of bounds. Valid indices for linkStyle are between 0 and 0. (Help: Ensure that the index is within the range of existing edges.)'
          ),
          linkStyleOutOfBounds,
          { diagramType: 'agentflow' }
        ),
        linkStyleOutOfBounds,
        'agentflow-linkstyle-explicit-error'
      );
      expect(explicitOobDiag.code).toBe('AGENTFLOW_LINKSTYLE_OUT_OF_BOUNDS');
      expect(explicitOobDiag.line).toBe(3);
      expect(explicitOobDiag.column).toBe(13);
      expect(explicitOobDiag.suggestion).toBe('  linkStyle 0 stroke:red');

      const linkStyleNoEdges = ['agentflow-beta', '  a["Solo"]', '  linkStyle 0 stroke:red'].join(
        '\n'
      );
      const eNoEdges = await captureParseError(linkStyleNoEdges, {
        allowUpstreamTypeError: true,
      });
      expect(eNoEdges).toBeInstanceOf(TypeError);
      const dNoEdges = assertValidDiagnostic(
        eNoEdges.diagnostic,
        linkStyleNoEdges,
        'agentflow-linkstyle-no-edges'
      );
      expect(dNoEdges.code).toBe('AGENTFLOW_LINKSTYLE_OUT_OF_BOUNDS');
      expect(dNoEdges.line).toBe(3);
      expect(dNoEdges.column).toBe(13);
      expect(dNoEdges.hint).not.toContain('and -1');
      expect(dNoEdges.suggestion).toBeUndefined();

      // Unclosed `accDescr {` inside `flow` block (live Jison rejection -> AGENTFLOW_ACCDESCR_SYNTAX)
      const unclosedAccDescr = [
        'agentflow-beta',
        '  flow main',
        '    accDescr {',
        '      a --> b',
        '  end',
      ].join('\n');
      const eAcc = await captureParseError(unclosedAccDescr);
      const dAcc = assertValidDiagnostic(
        eAcc.diagnostic,
        unclosedAccDescr,
        'agentflow-unclosed-accdescr'
      );
      expect(dAcc.code).toBe('AGENTFLOW_ACCDESCR_SYNTAX');
      expect(dAcc.line).toBe(3);
      expect(dAcc.column).toBe(14);
      expect(dAcc.suggestion).toBeUndefined();

      // Trailing invalid token after closed `accDescr { ok }` (`agentflow.jison` parses statements after `}`)
      const trailingAfterAccDescr = ['agentflow-beta', '  accDescr { ok } end'].join('\n');
      const eTrailAcc = await captureParseError(trailingAfterAccDescr);
      const dTrailAcc = assertValidDiagnostic(
        eTrailAcc.diagnostic,
        trailingAfterAccDescr,
        'agentflow-trailing-after-accdescr'
      );
      expect(dTrailAcc.code).toBe('AGENTFLOW_EXTRA_END');
      expect(dTrailAcc.line).toBe(2);
      expect(dTrailAcc.column).toBe(19);
      expect(dTrailAcc.suggestion).toBeUndefined();
    });

    it('pinpoints CJK full-width arrows, curly-quoted metadata, and ideographic space with exact UAX #11 visualColumn and zero false positives', async () => {
      const fwArrowInput = [
        'agentflow-beta',
        '  审核["人工审核（2026）：高风险"]',
        '  发布["自动发布，通知群组"]',
        '  审核 ——> 发布',
      ].join('\n');

      const eArrow = await captureParseError(fwArrowInput);
      const dArrow = assertValidDiagnostic(eArrow.diagnostic, fwArrowInput, 'agentflow-cjk-arrow');
      expect(dArrow.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dArrow.line).toBe(4);
      expect(dArrow.column).toBe(6);
      expect(dArrow.visualColumn).toBe(8);
      expect(dArrow.pointer.indexOf('^')).toBe(7);
      expect(dArrow.hint).toContain('——>');
      expect(dArrow.hint).not.toContain('：');
      expect(dArrow.hint).not.toContain('（');
      expect(dArrow.suggestion).toBe('  审核 --> 发布');
      await applySuggestionAndVerify(fwArrowInput, dArrow.line, dArrow.suggestion);

      // Curly-quote inner CJK preservation inside `@{ ... }` metadata (`，` triggers YAML error, `（核心）` stays intact)
      const curlyMeta = ['agentflow-beta', '  a@{ shape: tool， label: “审核（核心）” }'].join(
        '\n'
      );
      const eCurly = await captureParseError(curlyMeta);
      const dCurly = assertValidDiagnostic(
        eCurly.diagnostic,
        curlyMeta,
        'agentflow-cjk-curly-meta'
      );
      expect(dCurly.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dCurly.line).toBe(2);
      expect(dCurly.column).toBe(18);
      expect(dCurly.suggestion).toBe('  a@{ shape: tool, label: "审核（核心）" }');
      await applySuggestionAndVerify(curlyMeta, dCurly.line, dCurly.suggestion);

      // Curly quotes around shape value (`shape: “tool”` -> `No such shape` -> FULLWIDTH_PUNCTUATION)
      const curlyShape = ['agentflow-beta', '  a@{ shape: “tool” }'].join('\n');
      const eCurlyShape = await captureParseError(curlyShape);
      const dCurlyShape = assertValidDiagnostic(
        eCurlyShape.diagnostic,
        curlyShape,
        'agentflow-cjk-curly-shape'
      );
      expect(dCurlyShape.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dCurlyShape.line).toBe(2);
      expect(dCurlyShape.column).toBe(14);
      expect(dCurlyShape.suggestion).toBe('  a@{ shape: "tool" }');
      await applySuggestionAndVerify(curlyShape, dCurlyShape.line, dCurlyShape.suggestion);

      // Genuine live-rejected fullwidth `\u3000` (inside YAML metadata & after `global`) + fullwidth brackets
      const fwSpaceCases: readonly {
        label: string;
        input: string;
        expectedCol: number;
        expectedTry: string;
      }[] = [
        {
          label: 'yaml-metadata-ideographic-space',
          input: 'agentflow-beta\n  a@{ shape: \u3000tool }',
          expectedCol: 14,
          expectedTry: '  a@{ shape:  tool }',
        },
        {
          label: 'global-trailing-ideographic-space',
          input: 'agentflow-beta\n  global\u3000\n    g1["Shared"]\n  end',
          expectedCol: 9,
          expectedTry: '  global',
        },
        {
          label: 'fullwidth-node-brackets',
          input: 'agentflow-beta\n  a【核心节点】',
          expectedCol: 4,
          expectedTry: '  a[核心节点]',
        },
      ];

      for (const tc of fwSpaceCases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, `agentflow-fw-${tc.label}`);
        expect(diag.code, tc.label).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.column, tc.label).toBe(tc.expectedCol);
        expect(diag.suggestion, tc.label).toBe(tc.expectedTry);
        await applySuggestionAndVerify(tc.input, diag.line, diag.suggestion);
      }

      // Valid `\u3000` in Jison `\s` positions (`connector\u3000gh`, `flow\u3000main`) must NOT mask a later real error
      const validSpaceThenRealErr = [
        'agentflow-beta',
        '  connector\u3000gh["GitHub"]',
        '  a -.-> b',
      ].join('\n');
      const eNoMask = await captureParseError(validSpaceThenRealErr);
      const dNoMask = assertValidDiagnostic(
        eNoMask.diagnostic,
        validSpaceThenRealErr,
        'agentflow-valid-ideographic-no-mask'
      );
      expect(dNoMask.code).toBe('AGENTFLOW_UNSUPPORTED_EDGE');
      expect(dNoMask.line).toBe(3);
      expect(dNoMask.suggestion).toBe('  a -.- b');
      await applySuggestionAndVerify(validSpaceThenRealErr, dNoMask.line, dNoMask.suggestion);

      // Zero-FP parity on single-letter IDs, multi-line metadata/labels, quoted pipe, asymmetric flag, and incomplete statements
      const validPrefixThenErr = [
        'agentflow-beta',
        '  x-->y',
        '  o-->p',
        '  a -->|"a | b"| b',
        '  f1>Step -> 1] --> f2>Step; 1]',
        '  accTitle: Part 1; Part 2',
        '  a --label--> b',
        '  a e1@ --> b',
        '  ml1@{',
        '    shape: task',
        '  } --> ml2',
        '  ml3["line 1',
        '  line 2"] -.-> ml4',
      ].join('\n');
      const eMlEdge = await captureParseError(validPrefixThenErr);
      const dMlEdge = assertValidDiagnostic(
        eMlEdge.diagnostic,
        validPrefixThenErr,
        'agentflow-multiline-label-trailing-edge'
      );
      expect(dMlEdge.code).toBe('AGENTFLOW_UNSUPPORTED_EDGE');
      expect(dMlEdge.line).toBe(13);
      expect(dMlEdge.suggestion).toBe('  line 2"] -.- ml4');
      await applySuggestionAndVerify(validPrefixThenErr, dMlEdge.line, dMlEdge.suggestion);

      const mlLabelBadShape = [
        'agentflow-beta',
        '  ml3["line 1',
        '  line 2"]@{ shape: Task }',
      ].join('\n');
      const eMlShape = await captureParseError(mlLabelBadShape);
      const dMlShape = assertValidDiagnostic(
        eMlShape.diagnostic,
        mlLabelBadShape,
        'agentflow-multiline-label-trailing-shape'
      );
      expect(dMlShape.code).toBe('AGENTFLOW_INVALID_SHAPE');
      expect(dMlShape.line).toBe(3);
      expect(dMlShape.suggestion).toBe('  line 2"]@{ shape: task }');
      await applySuggestionAndVerify(mlLabelBadShape, dMlShape.line, dMlShape.suggestion);

      const mlMetaBadEdge = ['agentflow-beta', '  a@{', '    shape: task', '  } -.-> b'].join('\n');
      const eMlMetaEdge = await captureParseError(mlMetaBadEdge);
      const dMlMetaEdge = assertValidDiagnostic(
        eMlMetaEdge.diagnostic,
        mlMetaBadEdge,
        'agentflow-multiline-meta-trailing-edge'
      );
      expect(dMlMetaEdge.code).toBe('AGENTFLOW_UNSUPPORTED_EDGE');
      expect(dMlMetaEdge.line).toBe(4);
      expect(dMlMetaEdge.suggestion).toBe('  } -.- b');
      await applySuggestionAndVerify(mlMetaBadEdge, dMlMetaEdge.line, dMlMetaEdge.suggestion);

      // Incomplete linkStyle / style / classDef / class / click must suppress header Try: (0% TRY_FAIL)
      const incompleteStmts = [
        'agentflow\n  a --> b\n  linkStyle 0',
        'agentflow\n  a --> b\n  linkStyle foo stroke:red',
        'agentflow\n  style a',
        'agentflow\n  classDef c',
        'agentflow\n  class a',
        'agentflow\n  click a',
        'agentflow\n  a["line 1\n  line 2"] -.-> b',
        'agentflow\n  a["line 1\n  line 2"]@{ shape: Task }',
      ];
      for (const badBody of incompleteStmts) {
        const err = await captureParseError(badBody);
        const diag = assertValidDiagnostic(err.diagnostic, badBody, `agentflow-no-tryfail`);
        expect(diag.code).toBe('AGENTFLOW_HEADER_SYNTAX');
        expect(diag.suggestion, `Must omit unsafe Try: for:\n${badBody}`).toBeUndefined();
      }
    });
  });

  describe('5. D-011 Verbatim Preservation & Adversarial O(N)/O(L) DoS Probes', () => {
    it('preserves verbatim Jison, positionedShapeError, rethrowMetadataYamlError, linkStyle, and UnknownDiagramError fields across bare vs frontmatter', async () => {
      // 1. Jison syntax error (bare vs YAML frontmatter; comments are preserved during parsing)
      const bareSyntax = ['agentflow-beta', '  a -.-> b'].join('\n');
      const fmSyntax = [
        '---',
        'title: D-011 Jison Lock',
        '---',
        'agentflow-beta',
        '  a -.-> b',
      ].join('\n');

      const bareSyntaxErr = await captureParseError(bareSyntax);
      const fmSyntaxErr = await captureParseError(fmSyntax);

      expect(bareSyntaxErr.message).toMatch(/^Parse error on line \d+:/);
      expect(fmSyntaxErr.message).toBe(bareSyntaxErr.message);
      expect(fmSyntaxErr.str).toBe(bareSyntaxErr.str);
      expect(fmSyntaxErr.hash).toEqual(bareSyntaxErr.hash);

      const fmSyntaxDiag = assertValidDiagnostic(
        fmSyntaxErr.diagnostic,
        fmSyntax,
        'agentflow-d011-jison-fm'
      );
      expect(fmSyntaxDiag.code).toBe('AGENTFLOW_UNSUPPORTED_EDGE');
      expect(fmSyntaxDiag.line).toBe(5);
      expect(fmSyntaxDiag.suggestion).toBe('  a -.- b');
      await applySuggestionAndVerify(fmSyntax, fmSyntaxDiag.line, fmSyntaxDiag.suggestion);

      // 2. positionedShapeError verbatim preservation + zero double-offset
      const bareShape = ['agentflow-beta', '  intake@{ shape: Task }'].join('\n');
      const fmShape = [
        '---',
        'title: Shape Lock',
        '---',
        '%% Comment line 4',
        'agentflow-beta',
        '  intake@{ shape: Task }',
      ].join('\n');

      const bareShapeErr = await captureParseError(bareShape);
      const fmShapeErr = await captureParseError(fmShape);
      expect(bareShapeErr.message).toBe('No such shape: Task. Shape names should be lowercase.');
      expect(fmShapeErr.message).toBe(bareShapeErr.message);
      expect(fmShapeErr.hash?.loc?.first_line).toBe(6);

      const fmShapeDiag = assertValidDiagnostic(
        fmShapeErr.diagnostic,
        fmShape,
        'agentflow-d011-shape-fm'
      );
      expect(fmShapeDiag.code).toBe('AGENTFLOW_INVALID_SHAPE');
      expect(fmShapeDiag.line).toBe(6);
      expect(fmShapeDiag.suggestion).toBe('  intake@{ shape: task }');
      await applySuggestionAndVerify(fmShape, fmShapeDiag.line, fmShapeDiag.suggestion);

      // 3. rethrowMetadataYamlError verbatim preservation + zero double-offset
      const fmYaml = [
        '---',
        'title: YAML Lock',
        '---',
        '%% Comment line 4',
        'agentflow-beta',
        '  a@{ shape: tool; label: "Search" }',
      ].join('\n');

      const fmYamlErr = await captureParseError(fmYaml);
      expect(fmYamlErr.name).toBe('YAMLException');
      expect(fmYamlErr.message).toContain('(6:');
      expect(fmYamlErr.hash?.loc?.first_line).toBe(6);

      const fmYamlDiag = assertValidDiagnostic(
        fmYamlErr.diagnostic,
        fmYaml,
        'agentflow-d011-yaml-fm'
      );
      expect(fmYamlDiag.code).toBe('AGENTFLOW_METADATA_YAML');
      expect(fmYamlDiag.line).toBe(6);
      expect(fmYamlDiag.suggestion).toBe('  a@{ shape: tool, label: "Search" }');
      await applySuggestionAndVerify(fmYaml, fmYamlDiag.line, fmYamlDiag.suggestion);

      // 4. linkStyle out-of-bounds verbatim preservation (upstream v12.3.0 TypeError preserved verbatim)
      const bareLink = ['agentflow-beta', '  a --> b', '  linkStyle 5 stroke:red'].join('\n');
      const fmLink = ['---', 'title: LinkStyle Lock', '---', '%% Comment line 4', bareLink].join(
        '\n'
      );

      const bareLinkErr = await captureParseError(bareLink, { allowUpstreamTypeError: true });
      const fmLinkErr = await captureParseError(fmLink, { allowUpstreamTypeError: true });
      expect(bareLinkErr).toBeInstanceOf(TypeError);
      expect(fmLinkErr).toBeInstanceOf(TypeError);
      expect(fmLinkErr.message).toBe(bareLinkErr.message);

      const fmLinkDiag = assertValidDiagnostic(
        fmLinkErr.diagnostic,
        fmLink,
        'agentflow-d011-linkstyle-fm'
      );
      expect(fmLinkDiag.code).toBe('AGENTFLOW_LINKSTYLE_OUT_OF_BOUNDS');
      expect(fmLinkDiag.line).toBe(7);
      expect(fmLinkDiag.suggestion).toBe('  linkStyle 0 stroke:red');
      await applySuggestionAndVerify(fmLink, fmLinkDiag.line, fmLinkDiag.suggestion);

      // 5. UnknownDiagramError verbatim preservation
      const unknownInput = ['agentflow', '  a --> b'].join('\n');
      const unkErr = await captureParseError(unknownInput);
      expect(unkErr.name).toBe('UnknownDiagramError');
      expect(unkErr.message).toMatch(/no diagram type detected/i);
      const unkDiag = assertValidDiagnostic(
        unkErr.diagnostic,
        unknownInput,
        'agentflow-d011-unknown'
      );
      expect(unkDiag.code).toBe('AGENTFLOW_HEADER_SYNTAX');
      expect(unkDiag.suggestion).toBe('agentflow-beta');
      await applySuggestionAndVerify(unknownInput, unkDiag.line, unkDiag.suggestion);
    });

    it('processes 6,000+ line valid CJK and invalid agentflow diagrams (incl. P0-1 fullwidth gate) in < 150ms each without stack overflow', () => {
      // Warm up JIT once
      buildErrorDiagnostic(new Error('Parse error on line 2:'), 'agentflow-beta\n  a -.-> b', {
        diagramType: 'agentflow',
      });

      const sixThousandCjkBody =
        '  审核["人工审核（2026）：高风险"] --> 发布["自动发布，通知群组"]\n'.repeat(6_000);
      const probes: readonly {
        name: string;
        input: string;
        rawError: string;
        expectedCode: string | undefined;
        expectedLine: number;
      }[] = [
        {
          name: '6,001-line valid CJK map fallback (O(1) fullwidth zero-FP)',
          input: `agentflow-beta\n${sixThousandCjkBody}`,
          rawError: 'Parse error on line 2:',
          expectedCode: undefined,
          expectedLine: 2,
        },
        {
          name: '6,002-line diagram with unsupported edge on line 2',
          input: `agentflow-beta\n  a -.-> b\n${sixThousandCjkBody}`,
          rawError: 'Parse error on line 2:',
          expectedCode: 'AGENTFLOW_UNSUPPORTED_EDGE',
          expectedLine: 2,
        },
        {
          name: '6,002-line diagram with CJK fullwidth arrow at tail (P0-1 O(1) firstError gate)',
          input: `agentflow-beta\n${sixThousandCjkBody}  审核 ——> 发布`,
          rawError: 'Parse error on line 6002:',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedLine: 6_002,
        },
        {
          name: '6,002-line diagram with out-of-bounds linkStyle at tail',
          input: `agentflow-beta\n${sixThousandCjkBody}  linkStyle 99999 stroke:red`,
          rawError:
            'The index 99999 for linkStyle is out of bounds. Valid indices for linkStyle are between 0 and 5999.',
          expectedCode: 'AGENTFLOW_LINKSTYLE_OUT_OF_BOUNDS',
          expectedLine: 6_002,
        },
      ];

      for (const probe of probes) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error(probe.rawError), probe.input, {
          diagramType: 'agentflow',
        });
        const elapsedMs = performance.now() - t0;

        expect(diag.code, probe.name).toBe(probe.expectedCode);
        expect(diag.line, probe.name).toBe(probe.expectedLine);
        expect((diag.hint ?? '').length, `${probe.name} bounded hint`).toBeLessThanOrEqual(400);
        expect(diag.suggestion, `${probe.name} (>2000 lines) must omit Try:`).toBeUndefined();
        expect(elapsedMs, `${probe.name} took ${elapsedMs.toFixed(1)}ms`).toBeLessThan(150);
      }
    });

    it('processes 45KB shape Levenshtein, 20KB spaces x 2,000 directives, long labels, fullwidth floods, and header tails in < 150ms each with bounded hints and zero ReDoS', () => {
      const longShape = 'a'.repeat(45_000);
      const probes: readonly {
        name: string;
        input: string;
        rawError: string;
        expectedCode: string;
        expectedLine: number;
      }[] = [
        {
          name: '45KB unknown shape Levenshtein guard',
          input: `agentflow-beta\n  intake@{ shape: "${longShape}" }`,
          rawError: `No such shape: ${longShape}.`,
          expectedCode: 'AGENTFLOW_INVALID_SHAPE',
          expectedLine: 2,
        },
        {
          name: '20KB spaces x 2,000 directives O(L^2) guard',
          input: `agentflow-beta\n${' '.repeat(20_000)}${'%%{init: {}}%%'.repeat(2_000)} a -.-> b`,
          rawError: 'Parse error on line 2:',
          expectedCode: 'AGENTFLOW_UNSUPPORTED_EDGE',
          expectedLine: 2,
        },
        {
          name: '45KB long label followed by unsupported edge',
          input: `agentflow-beta\n  a["${'x'.repeat(45_000)}"] -.-> b`,
          rawError: 'Parse error on line 2:',
          expectedCode: 'AGENTFLOW_UNSUPPORTED_EDGE',
          expectedLine: 2,
        },
        {
          name: '45KB CJK fullwidth arrow flood',
          input: `agentflow-beta\n  审核 ${'——>'.repeat(15_000)} 发布`,
          rawError: 'Parse error on line 2:',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedLine: 2,
        },
        {
          name: '45KB invalid header tail',
          input: `agentflow-beta:${'x'.repeat(45_000)}\n  a --> b`,
          rawError: 'Lexical error on line 1:',
          expectedCode: 'AGENTFLOW_HEADER_SYNTAX',
          expectedLine: 1,
        },
        {
          name: '45KB dotted split flood O(L) guard',
          input: `agentflow-beta\n  a ${'-. '.repeat(15_000)}b`,
          rawError: 'Parse error on line 2:',
          expectedCode: 'AGENTFLOW_SYNTAX_ERROR',
          expectedLine: 2,
        },
        {
          name: '45KB thick split flood O(L) guard',
          input: `agentflow-beta\n  a ${'== '.repeat(15_000)}b`,
          rawError: 'Parse error on line 2:',
          expectedCode: 'AGENTFLOW_SYNTAX_ERROR',
          expectedLine: 2,
        },
        {
          name: '5,000 chained valid arrows ending in bad shape O(L) guard',
          input: `agentflow-beta\n  ${'a --> '.repeat(5_000)}a@{ shape: Task }`,
          rawError: 'No such shape: Task. Shape names should be lowercase.',
          expectedCode: 'AGENTFLOW_INVALID_SHAPE',
          expectedLine: 2,
        },
        {
          name: '15KB inline YAML repeated keys insertMissingCommas O(L) guard',
          input: `agentflow-beta\n  a@{ a:${' b:'.repeat(5_000)} }`,
          rawError: 'missed comma between flow collection entries (2:12)',
          expectedCode: 'AGENTFLOW_METADATA_YAML',
          expectedLine: 2,
        },
        {
          name: '45KB inline YAML oversized block yaml.load cap guard',
          input: `agentflow-beta\n  a@{ a:${' b:'.repeat(15_000)} }`,
          rawError: 'missed comma between flow collection entries (2:12)',
          expectedCode: 'AGENTFLOW_METADATA_YAML',
          expectedLine: 2,
        },
        {
          name: '5,000 metadata blocks after line-2 error early-bailout guard',
          input: `agentflow-beta\n  a -.-> b\n${'  n@{ shape: task }\n'.repeat(5_000)}`,
          rawError: 'Parse error on line 2:',
          expectedCode: 'AGENTFLOW_UNSUPPORTED_EDGE',
          expectedLine: 2,
        },
        {
          name: '45KB space-padded line O(L) isPrecededByNodeToken guard',
          input: `agentflow-beta\n  a${' '.repeat(45_000)}-.-> b`,
          rawError: 'Parse error on line 2:',
          expectedCode: 'AGENTFLOW_UNSUPPORTED_EDGE',
          expectedLine: 2,
        },
        {
          name: '45KB repeated --a split-arrow flood with quoted arrow O(L) guard',
          input: `agentflow-beta\n  a ${'--a '.repeat(15_000)} "-->" b`,
          rawError: 'Parse error on line 2:',
          expectedCode: 'AGENTFLOW_SYNTAX_ERROR',
          expectedLine: 2,
        },
        {
          name: '45KB equals run O(L) guard',
          input: `agentflow-beta\n  a ${'='.repeat(45_000)}`,
          rawError: 'Parse error on line 2:',
          expectedCode: 'AGENTFLOW_SYNTAX_ERROR',
          expectedLine: 2,
        },
        {
          name: '45KB dash run followed by letter O(L) guard',
          input: `agentflow-beta\n  a ${'-'.repeat(45_000)}a`,
          rawError: 'Parse error on line 2:',
          expectedCode: 'AGENTFLOW_SYNTAX_ERROR',
          expectedLine: 2,
        },
        {
          name: '70KB semicolon-chained dotted segments O(L) guard',
          input: `agentflow-beta\n  ${'a -. x;'.repeat(10_000)}`,
          rawError: 'Parse error on line 2:',
          expectedCode: 'AGENTFLOW_SYNTAX_ERROR',
          expectedLine: 2,
        },
        {
          name: '75KB semicolon-chained metadata blocks O(L) lazy-prefix guard',
          input: `agentflow-beta\n  ${'a@{shape:task};'.repeat(5_000)} a -.-> b`,
          rawError: 'Parse error on line 2:',
          expectedCode: 'AGENTFLOW_UNSUPPORTED_EDGE',
          expectedLine: 2,
        },
        {
          name: '64KB semicolon-chained valid style statements O(L) segment-scoped fullwidth guard',
          input: `agentflow-beta\n  ${'style a fill:#f;'.repeat(4_000)} a -.-> b`,
          rawError: 'Parse error on line 2:',
          expectedCode: 'AGENTFLOW_UNSUPPORTED_EDGE',
          expectedLine: 2,
        },
        {
          name: '120KB chained inline accDescr blocks O(1)-stack iterative loop guard',
          input: `agentflow-beta\n  ${'accDescr {} '.repeat(10_000)}a -.-> b`,
          rawError: 'Parse error on line 2:',
          expectedCode: 'AGENTFLOW_UNSUPPORTED_EDGE',
          expectedLine: 2,
        },
        {
          name: '5,000 chained end statements O(1)-stack iterative loop guard',
          input: `agentflow-beta\n${'  flow\n'.repeat(5_000)}  ${'end '.repeat(5_001)}`,
          rawError: 'Parse error on line 5002:',
          expectedCode: 'AGENTFLOW_EXTRA_END',
          expectedLine: 5002,
        },
      ];

      for (const probe of probes) {
        const t0 = performance.now();
        const rawErrObj =
          probe.expectedCode === 'AGENTFLOW_METADATA_YAML'
            ? Object.assign(new Error(probe.rawError), { name: 'YAMLException' })
            : new Error(probe.rawError);
        const diag = buildErrorDiagnostic(rawErrObj, probe.input, {
          diagramType: 'agentflow',
        });
        const elapsedMs = performance.now() - t0;

        expect(diag.code, probe.name).toBe(probe.expectedCode);
        expect(diag.line, probe.name).toBe(probe.expectedLine);
        expect((diag.hint ?? '').length, `${probe.name} bounded hint`).toBeLessThanOrEqual(400);
        expect(diag.suggestion, `${probe.name} must omit unsafe/oversized Try:`).toBeUndefined();
        expect(elapsedMs, `${probe.name} took ${elapsedMs.toFixed(1)}ms`).toBeLessThan(150);
      }

      // Deeply nested YAML flow collection must not overflow js-yaml call stack
      const deepNestInput = `agentflow-beta\n  a@{ a: ${'['.repeat(500)}${']'.repeat(500)} }`;
      const tDeep = performance.now();
      const deepDiag = buildErrorDiagnostic(
        Object.assign(new Error('YAMLException: too deeply nested (2:10)'), {
          name: 'YAMLException',
        }),
        deepNestInput,
        { diagramType: 'agentflow' }
      );
      expect(deepDiag.code).toBe('AGENTFLOW_METADATA_YAML');
      expect(performance.now() - tDeep).toBeLessThan(150);
    });
  });
});
