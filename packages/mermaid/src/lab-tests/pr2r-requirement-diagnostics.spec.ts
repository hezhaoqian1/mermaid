import { beforeAll, describe, expect, it } from 'vitest';
import type { DiagnosticError } from '../errorDiagnostics.js';
import {
  buildErrorDiagnostic,
  isRequirementDiagram,
  scanRequirementStructure,
  simulatePatchedRequirement,
} from '../errorDiagnostics.js';
import mermaidAPI from '../mermaidAPI.js';

const parseAndCaptureError = async (code: string) => {
  try {
    await mermaidAPI.parse(code);
  } catch (err) {
    const error = err as DiagnosticError & Error;
    expect(error.diagnostic).toBeDefined();
    return { error, diagnostic: error.diagnostic! };
  }
  throw new Error(`Expected requirementDiagram parse to fail, but it succeeded:\n${code}`);
};

describe('PR #2R-1: requirementDiagram diagnostics foundation', () => {
  beforeAll(() => {
    mermaidAPI.initialize({ startOnLoad: false, securityLevel: 'strict' });
  });

  describe('isRequirementDiagram predicate, Step 4 normalization & lookahead alignment', () => {
    it('identifies requirement diagrams while strictly rejecting error and unrelated words', () => {
      expect(isRequirementDiagram('requirement')).toBe(true);
      expect(isRequirementDiagram('requirementDiagram')).toBe(true);
      expect(isRequirementDiagram(undefined, 'requirementDiagram')).toBe(true);
      expect(isRequirementDiagram(undefined, '  RequirementDiagram')).toBe(true);
      expect(isRequirementDiagram(undefined, '%%{init:{}}%% requirementDiagram')).toBe(true);
      expect(isRequirementDiagram(undefined, 'RequirementsDiagram')).toBe(true);
      expect(isRequirementDiagram(undefined, 'RequirementChart')).toBe(true);
      expect(isRequirementDiagram(undefined, 'ReqDiagram')).toBe(true);
      expect(isRequirementDiagram(undefined, 'requirement')).toBe(true);
      expect(isRequirementDiagram('error', 'requirementDiagram')).toBe(false);
      expect(isRequirementDiagram('flowchart', 'requirementDiagram')).toBe(false);
      expect(isRequirementDiagram(undefined, 'required')).toBe(false);
      expect(isRequirementDiagram(undefined, 'request')).toBe(false);
      expect(isRequirementDiagram(undefined, 'requirementish')).toBe(false);
      expect(isRequirementDiagram(undefined, 'sankey-beta')).toBe(false);
    });

    it('normalizes case-mismatch, typo, and alias requirement headers safely in Step 4', async () => {
      const { diagnostic: dCase } = await parseAndCaptureError(
        'RequirementDiagram\nrequirement r1 {\n  id: 1\n}'
      );
      expect(dCase.code).toBe('HEADER_CASE_MISMATCH');
      expect(dCase.suggestion).toBe('requirementDiagram');

      // Trailing whitespace must be stripped because Jison `\s+` swallows NEWLINE
      const { diagnostic: dCaseSpace } = await parseAndCaptureError(
        'RequirementDiagram   \nrequirement r1 {\n  id: 1\n}'
      );
      expect(dCaseSpace.code).toBe('HEADER_CASE_MISMATCH');
      expect(dCaseSpace.suggestion).toBe('requirementDiagram');

      // Comments on header line are preserved while invalid colon/direction suffixes are stripped
      const { diagnostic: dCaseComment } = await parseAndCaptureError(
        'RequirementDiagram: %% intro\nrequirement r1 {\n  id: 1\n}'
      );
      expect(dCaseComment.code).toBe('HEADER_CASE_MISMATCH');
      expect(dCaseComment.suggestion).toBe('requirementDiagram %% intro');
      await expect(
        mermaidAPI.parse('requirementDiagram %% intro\nrequirement r1 {\n  id: 1\n}')
      ).resolves.toBeTruthy();

      const { diagnostic: dCaseDir } = await parseAndCaptureError(
        'RequirementDiagram TB\nrequirement r1 {\n  id: 1\n}'
      );
      expect(dCaseDir.code).toBe('HEADER_CASE_MISMATCH');
      expect(dCaseDir.suggestion).toBe('requirementDiagram');

      // Inline directive preserves directive with no space before `%%{`
      const { diagnostic: dCaseDirInline } = await parseAndCaptureError(
        'RequirementDiagram %%{init:{}}%%\nrequirement r1 {\n  id: 1\n}'
      );
      expect(dCaseDirInline.code).toBe('HEADER_CASE_MISMATCH');
      expect(dCaseDirInline.suggestion).toBe('requirementDiagram%%{init:{}}%%');
      await expect(
        mermaidAPI.parse('requirementDiagram%%{init:{}}%%\nrequirement r1 {\n  id: 1\n}')
      ).resolves.toBeTruthy();

      const { diagnostic: dTypo } = await parseAndCaptureError(
        'RequirementsDiagram\nrequirement r1 {\n  id: 1\n}'
      );
      expect(dTypo.code).toBe('UNKNOWN_DIAGRAM_TYPO');
      expect(dTypo.suggestion).toBe('requirementDiagram');

      // Includes `ReqDiagram` which must NOT be hijacked by fuzzy `erDiagram` (edit distance 2)
      for (const alias of [
        'Requirement',
        'RequirementChart',
        'Requirement_Diagram',
        'Requirement-Diagram',
        'ReqDiagram',
      ]) {
        const { diagnostic } = await parseAndCaptureError(`${alias}\nrequirement r1 {\n  id: 1\n}`);
        expect(diagnostic.code, `Expected REQ_HEADER_SYNTAX for ${alias}`).toBe(
          'REQ_HEADER_SYNTAX'
        );
        expect(diagnostic.suggestion).toBe('requirementDiagram');
      }
    });

    it('aligns raw lines accurately with isRequirementStatementBoundary without false advance on trailing whitespace', async () => {
      // Top-level bad token past YAML frontmatter, blank lines, and valid block advances to exact offending line
      const topLevelSrc = [
        '---',
        'title: Auth Spec',
        '---',
        '%% header note',
        'requirementDiagram',
        '',
        'requirement r1 {',
        '  id: 1',
        '}',
        '',
        'id: 2',
      ].join('\n');
      const { diagnostic: dTop } = await parseAndCaptureError(topLevelSrc);
      expect(dTop.line).toBe(11);

      // Post-`class r1 c1` statement boundary advances to `id: 1` (line 3), NOT line 2
      const postClassSrc = ['requirementDiagram', 'class r1 c1', 'id: 1'].join('\n');
      const { diagnostic: dPostClass } = await parseAndCaptureError(postClassSrc);
      expect(dPostClass.line).toBe(3);

      // Requirement body bad token advances past blank line to exact line inside block
      const bodySrc = [
        'requirementDiagram',
        'requirement r1 {',
        '  id: 1',
        '',
        '  type: wrong',
        '}',
      ].join('\n');
      const { diagnostic: dBody } = await parseAndCaptureError(bodySrc);
      expect(dBody.line).toBe(5);

      // Trailing whitespace after quoted `id: "1"  ` (`expected` includes `'END_ARROW_L'`) MUST NOT advance to `}`
      const trailingQuotedId = ['requirementDiagram', 'requirement r1 {', '  id: "1"  ', '}'].join(
        '\n'
      );
      const { diagnostic: dTrailId } = await parseAndCaptureError(trailingQuotedId);
      expect(dTrailId.line).toBe(3);

      // Trailing whitespace on header MUST stay on line 1
      const trailingHeader = ['requirementDiagram   ', 'requirement r1 {', '}'].join('\n');
      const { diagnostic: dTrailHeader } = await parseAndCaptureError(trailingHeader);
      expect(dTrailHeader.line).toBe(1);

      // Same-line `<style>` PERCENT error stays on `style` line
      const stylePercent = [
        'requirementDiagram',
        'requirement r1 {',
        '}',
        'style r1 opacity:50%',
      ].join('\n');
      const { diagnostic: dStylePct } = await parseAndCaptureError(stylePercent);
      expect(dStylePct.line).toBe(4);
    });
  });

  describe('scanRequirementStructure & simulatePatchedRequirement exact live parser parity', () => {
    it('agrees with live mermaidAPI.parse() on all valid requirementDiagram forms', async () => {
      const validCases = [
        'requirementDiagram',
        '\uFEFFrequirementDiagram\nrequirement r1 {\n}',
        'requirementdiagram\nrequirement r1 {\n  id: 1\n}',
        'requirementDiagram %% header comment\nrequirement r1 {\n}',
        'requirementDiagram # hash header comment\nrequirement r1 {\n}',
        'requirementDiagram%%{init:{}}%%\nrequirement r1 {\n}',
        '%%{init:{}}%% requirementDiagram\nrequirement r1 {\n}',
        'requirementDiagram\nfunctionalRequirement f1 {\n  id: 1\n  text: Login flow\n  RISK: HIGH\n  verifyMethod: Test\n}',
        'requirementDiagram\ninterfaceRequirement i1 {\n}\nperformanceRequirement p1 {\n}\nphysicalRequirement ph1 {\n}\ndesignConstraint dc1 {\n}',
        'requirementDiagram\nelement e1 {\n  type: simulation\n  docref: docs/spec.md\n}',
        'requirementDiagram\nrequirement my req 1 {\n  id: 123\n  text: say "hi" 50%\n}\nelement 456 {\n}\nmy req 1 - satisfies -> 456',
        'requirementDiagram\nrequirement "my-req" {\n  text: "line 1\ndirection LR"\n}',
        'requirementDiagram\nrequirement r1 {\n  text: "click <a href="https://a.com">here</a>"\n}',
        // Full-width / CJK valid contexts (0% FP allowlist!)
        'requirementDiagram\nrequirement r1：：：c1 {\n  id: 1：主\n  text: Step 1：输入，提交（必选）；say “hi”\n}',
        'requirementDiagram\nrequirement req_需求（v1）：主 {\n}\nelement e1：从 {\n}\nreq_需求（v1）：主 - contains -> e1：从',
        'requirementDiagram\nrequirement r1:::c1, c2 {\n}\nr1：主:::c1（主），c2',
        // Accessibility & direction directives
        'requirementDiagram\naccTitle: direction LR\naccDescr: A description\naccDescr {}\naccDescr {\n  unmatched " quote\n}\ndirection LR',
        // All 7 SysML verbs forward & reverse + same-line statements
        'requirementDiagram\nrequirement a {\n} requirement b {\n} a - contains -> b\na - copies -> b\na - derives -> b\na - satisfies -> b\na - verifies -> b\na - refines -> b\nb <- traces - a',
        'requirementDiagram\nrequirement a {\n}\nrequirement b {\n}\n"a" - contains -> "b" "a" - satisfies -> "b"',
        // Style, classDef, class quirks
        'requirementDiagram\nrequirement r1 {\n}\nstyle r1 fill:#f9f;\nstyle r1 fill:#f9f, stroke:#333;\nstyle r1 fill:red; stroke:blue;',
        'requirementDiagram\nrequirement "my-req" {\n}\nstyle "my-req" fill:#f9f\nclassDef test fill:#ffa,stroke:#000\nclass r1 test\nr1:::"test"',
        'requirementDiagram\nrequirement r1 {\n}\nclass r1\nc1',
      ];

      for (const code of validCases) {
        await expect(mermaidAPI.parse(code), `Expected live pass:\n${code}`).resolves.toBeTruthy();
        const structure = scanRequirementStructure(code.split('\n'), 0);
        expect(structure.valid, `Expected scanner valid=true for:\n${code}`).toBe(true);
      }
    });

    it('agrees with live mermaidAPI.parse() on real requirementDiagram failures and records metadata', async () => {
      const invalidCases = [
        'requirementDiagram   \nrequirement r1 {\n}',
        'requirementDiagram %%{init:{}}%%\nrequirement r1 {\n}',
        'requirementDiagram TB\nrequirement r1 {\n}',
        'requirementDiagram:\nrequirement r1 {\n}',
        '%%\nrequirementDiagram\nrequirement r1 {\n}',
        'requirementDiagram\nrequirement r1 {   \n}',
        'requirementDiagram\nrequirement r1 {\n  risk: high   \n}',
        'requirementDiagram\nrequirement r1 {\n  verifymethod: test   \n}',
        'requirementDiagram\nrequirement r1 {\n  id: "1"   \n}',
        'requirementDiagram\nrequirement r1 {}',
        'requirementDiagram\nrequirement r1 {\n  id: 1 }',
        'requirementDiagram\nrequirement r1 {\n  id: 1',
        'requirementDiagram\ndirection TD',
        'requirementDiagram\nrequirement r1 {\n  text: "direction lr"\n}',
        'requirementDiagram\nrequirement r1 {\n  # direction LR\n}',
        'requirementDiagram\ntitle My Requirements\nrequirement r1 {\n}',
        'requirementDiagram\naccTitle:',
        'requirementDiagram\naccDescr {\n  unclosed',
        'requirementDiagram\nrequirement r1 {\n  text: "unclosed\n}',
        'requirementDiagram\nrequirement r1 {\n  id: ""\n}',
        'requirementDiagram\nrequirement r1 {\n  risk: "high"\n}',
        'requirementDiagram\nrequirement r1 {\n  verifymethod: "test"\n}',
        'requirementDiagram\nrequirement r1 {\n}\nr1:::test',
        'requirementDiagram\nrequirement r1:::test {\n}',
        'requirementDiagram\nrequirement my-req {\n}',
        'requirementDiagram\nrequirement 需求1 {\n}',
        'requirementDiagram\nrequirement r1 {\n  text: 用户登录\n}',
        'requirementDiagram\nrequirement r1 {\n  text: #f9f;\n}',
        'requirementDiagram\nrequirement r1 {\n}\nstyle r1 opacity:50%',
        'requirementDiagram\nrequirement r1 {\n}\nstyle r1 fill: #333;',
        'requirementDiagram\nrequirement r1 {\n}\nstyle r1 fill:#333; stroke:#fff;',
        'requirementDiagram\nrequirement r1 {\n}\nSTYLE r1 fill:#333;',
        'requirementDiagram\nrequirement r1 {\n}\nstyle r1 font-family:"Arial"',
        'requirementDiagram\nrequirement req_登录 {\n}\nstyle req_登录 fill:#f9f',
        'requirementDiagram\nrequirement r1 {\n}\nstyle r1\tfill:#f9f',
        'requirementDiagram\nrequirement r1 {\n}\nstyle r1 fill:rgb(1,2,3)',
        'requirementDiagram\nrequirement r1 {\n}\nstyle r1 stroke-width:2.5px',
        'requirementDiagram\nrequirement "my-req" {\n}\nclass my-req c1',
        'requirementDiagram\nrequirement r1 {\n}\nclass r1 c1 c2',
        'requirementDiagram\nrequirement r1 {\n}\nstyle r1 fill:#f9f,',
        'requirementDiagram\nclass r1\nid: 1',
      ];

      for (const code of invalidCases) {
        await expect(mermaidAPI.parse(code), `Expected live fail:\n${code}`).rejects.toThrow();
        const rawLines = code.split('\n');
        const headerIdx = rawLines.findIndex((l) => /requirement/i.test(l));
        const structure = scanRequirementStructure(rawLines, Math.max(0, headerIdx));
        expect(structure.valid, `Expected scanner valid=false for:\n${code}`).toBe(false);
      }

      // Specific structural metadata checks
      const barePre = scanRequirementStructure(
        ['%%', 'requirementDiagram', 'requirement r1 {', '}'],
        1
      );
      expect(barePre.hasBareCommentBeforeHeader).toBe(true);
      expect(barePre.bareCommentBeforeHeaderLine).toBe(1);

      const unclosedQ = scanRequirementStructure(
        ['requirementDiagram', 'requirement r1 {', '  text: "hi', '}'],
        0
      );
      expect(unclosedQ.unclosedQuote).toEqual({ line: 3, col: 9 });

      const unclosedAcc = scanRequirementStructure(
        ['requirementDiagram', 'accDescr {', '  still open'],
        0
      );
      expect(unclosedAcc.unclosedAccDescr).toEqual({ line: 2, col: 10 });

      const unclosedBlk = scanRequirementStructure(
        ['requirementDiagram', 'requirement r1 {', '  id: 1'],
        0
      );
      expect(unclosedBlk.unclosedBlock).toEqual({
        kind: 'requirement',
        name: 'r1',
        line: 2,
        col: 16,
      });

      // Capitalized `RequirementDiagram` fails case-sensitive detector (`requirementDetector.ts:10`)
      expect(
        scanRequirementStructure(['RequirementDiagram', 'requirement r1 {', '}'], 0).valid
      ).toBe(false);
      expect(
        simulatePatchedRequirement(
          ['RequirementDiagram', 'requirement r1 {', '}'],
          0,
          1,
          'RequirementDiagram'
        )
      ).toBe(false);
      expect(
        scanRequirementStructure(['requirementDIAGRAM', 'requirement r1 {', '}'], 0).valid
      ).toBe(true);

      // Single-line simulator gates both syntax AND clean-render endpoints
      expect(
        simulatePatchedRequirement(
          ['requirementDiagram', 'requirement r1 {', '  risk: "high"', '}'],
          0,
          3,
          '  risk: high'
        )
      ).toBe(true);
      expect(
        simulatePatchedRequirement(
          ['requirementDiagram', 'requirement r1 {', '}', 'r1 - satisfies -> r2'],
          0,
          4,
          'r1 - satisfies -> r2',
          true
        )
      ).toBe(false);
      expect(
        simulatePatchedRequirement(
          [
            'requirementDiagram',
            'requirement r1 {',
            '}',
            'requirement r2 {',
            '}',
            'r1 - satisfies -> R2',
          ],
          0,
          6,
          'r1 - satisfies -> r2',
          true
        )
      ).toBe(true);
    });
  });

  describe('render-crash domain diagnostics (REQ_UNDEFINED_ENDPOINT & REQ_DUPLICATE_NODE_ID)', () => {
    it('diagnoses undefined relationship endpoints across ELK, Dagre, Layered, Grid & cross-engine errors with verified Try', async () => {
      const code = [
        '---',
        'title: System Spec',
        '---',
        '%% relationship typo',
        'requirementDiagram',
        'requirement AuthReq {',
        '  id: 1',
        '}',
        'element LoginService {',
        '  type: service',
        '}',
        'LoginService - satisfies -> authReq',
      ].join('\n');
      await expect(mermaidAPI.parse(code)).resolves.toBeTruthy();

      const layoutErrors = [
        new Error(
          "org.eclipse.elk.graph.json.JsonImportException: Id must be a string or an integer: 'null'."
        ),
        new TypeError("Cannot read properties of undefined (reading 'shape')"),
        new TypeError("Cannot read properties of undefined (reading 'parentId')"),
        new TypeError("Cannot read properties of undefined (reading 'filter')"),
        new Error('GRID_MISSING_ENDPOINT: Missing endpoint for edge "LoginService-authReq-0"'),
        new TypeError("undefined is not an object (evaluating 'node.shape')"),
      ];

      for (const err of layoutErrors) {
        const originalMsg = err.message;
        const diag = buildErrorDiagnostic(err, code, { diagramType: 'requirement' });
        // D-011 non-mutation check
        expect(err.message).toBe(originalMsg);
        expect(diag.code).toBe('REQ_UNDEFINED_ENDPOINT');
        expect(diag.line).toBe(12);
        expect(diag.column).toBe(29);
        expect(diag.hint).toContain("Did you mean 'AuthReq'?");
        expect(diag.suggestion).toBe('LoginService - satisfies -> AuthReq');
      }
    });

    it('detects inline %% / % / # comments absorbed into relationship endpoints while preserving legitimate # node names, mid-line directives, entity offsets, and quoted Try IDs', async () => {
      const elkErr = new Error(
        "org.eclipse.elk.graph.json.JsonImportException: Id must be a string or an integer: 'null'."
      );

      // Inline `%%` and single `%` comments absorbed into unquoted target
      for (const relLine of [
        'e1 - satisfies -> r1 %% inline note',
        'e1 - satisfies -> r1 % note',
      ]) {
        const code = [
          'requirementDiagram',
          'requirement r1 {',
          '}',
          'element e1 {',
          '}',
          relLine,
        ].join('\n');
        await expect(mermaidAPI.parse(code)).resolves.toBeTruthy();
        const diag = buildErrorDiagnostic(elkErr, code, { diagramType: 'requirement' });
        expect(diag.code).toBe('REQ_UNDEFINED_ENDPOINT');
        expect(diag.line).toBe(6);
        expect(diag.column).toBe(19);
        expect(diag.hint).toMatch(/inline comment/i);
        expect(diag.suggestion).toBe('e1 - satisfies -> r1');
      }

      // Legitimate `#` in node name (`Req #1` vs `Req #2`) MUST NOT be hijacked as an inline comment
      const hashNodeCode = [
        'requirementDiagram',
        'requirement Req #1 {',
        '}',
        'element e1 {',
        '}',
        'e1 - satisfies -> Req #2',
      ].join('\n');
      await expect(mermaidAPI.parse(hashNodeCode)).resolves.toBeTruthy();
      const dHashNode = buildErrorDiagnostic(elkErr, hashNodeCode, { diagramType: 'requirement' });
      expect(dHashNode.code).toBe('REQ_UNDEFINED_ENDPOINT');
      expect(dHashNode.hint).toContain("Did you mean 'Req #1'?");
      expect(dHashNode.suggestion).toBe('e1 - satisfies -> Req #1');

      // Exact raw column & Try when preceding `#35;` entity expands or mid-line `%%{init}%%` shrinks the line
      const entityCode = [
        'requirementDiagram',
        'requirement AuthReq {',
        '}',
        'element "e#35;1" {',
        '}',
        '"e#35;1" - satisfies -> authReq',
      ].join('\n');
      await expect(mermaidAPI.parse(entityCode)).resolves.toBeTruthy();
      const dEnt = buildErrorDiagnostic(elkErr, entityCode, { diagramType: 'requirement' });
      expect(dEnt.code).toBe('REQ_UNDEFINED_ENDPOINT');
      expect(dEnt.column).toBe(25);
      expect(dEnt.suggestion).toBe('"e#35;1" - satisfies -> AuthReq');

      const midDirCode = [
        'requirementDiagram',
        'requirement AuthReq {',
        '}',
        'element e1 {',
        '}',
        'e1 %%{init:{}}%% - satisfies -> authReq',
      ].join('\n');
      await expect(mermaidAPI.parse(midDirCode)).resolves.toBeTruthy();
      const dMidDir = buildErrorDiagnostic(elkErr, midDirCode, { diagramType: 'requirement' });
      expect(dMidDir.code).toBe('REQ_UNDEFINED_ENDPOINT');
      expect(dMidDir.column).toBe(33);
      expect(dMidDir.suggestion).toBe('e1 %%{init:{}}%% - satisfies -> AuthReq');

      // Identifiers with leading `title ` or trailing whitespace must stay quoted in Try
      const titleNameCode = [
        'requirementDiagram',
        'requirement "title spec" {',
        '}',
        'element e1 {',
        '}',
        'e1 - satisfies -> "Title spec"',
      ].join('\n');
      await expect(mermaidAPI.parse(titleNameCode)).resolves.toBeTruthy();
      const dTitleName = buildErrorDiagnostic(elkErr, titleNameCode, {
        diagramType: 'requirement',
      });
      expect(dTitleName.suggestion).toBe('e1 - satisfies -> "title spec"');

      const trailingSpaceNameCode = [
        'requirementDiagram',
        'requirement "AuthReq " {',
        '}',
        'element e1 {',
        '}',
        'e1 - satisfies -> authReq',
      ].join('\n');
      await expect(mermaidAPI.parse(trailingSpaceNameCode)).resolves.toBeTruthy();
      const dTrailName = buildErrorDiagnostic(elkErr, trailingSpaceNameCode, {
        diagramType: 'requirement',
      });
      expect(dTrailName.suggestion).toBe('e1 - satisfies -> "AuthReq "');

      // Internal `#entity;` sentinels MUST NEVER leak into hint or Try
      const entityNameCode = [
        'requirementDiagram',
        'requirement "Auth#35;Req" {',
        '}',
        'element e1 {',
        '}',
        'e1 - satisfies -> "auth#35;Req"',
      ].join('\n');
      await expect(mermaidAPI.parse(entityNameCode)).resolves.toBeTruthy();
      const dEntityName = buildErrorDiagnostic(elkErr, entityNameCode, {
        diagramType: 'requirement',
      });
      expect(dEntityName.code).toBe('REQ_UNDEFINED_ENDPOINT');
      expect(dEntityName.hint).toContain("'auth#35;Req'");
      expect(dEntityName.hint).toContain("Did you mean 'Auth#35;Req'?");
      expect(dEntityName.hint).not.toContain('ﬂ°');
      expect(dEntityName.suggestion).toBe('e1 - satisfies -> Auth#35;Req');
      expect(dEntityName.suggestion).not.toContain('ﬂ°');

      // Cross-line relationship maps missing endpoint to exact second line & column
      const crossLineCode = [
        'requirementDiagram',
        'requirement AuthReq {',
        '}',
        'element e1 {',
        '}',
        'e1 - satisfies -> ',
        '  authReq',
      ].join('\n');
      await expect(mermaidAPI.parse(crossLineCode)).resolves.toBeTruthy();
      const dCrossLine = buildErrorDiagnostic(elkErr, crossLineCode, {
        diagramType: 'requirement',
      });
      expect(dCrossLine.code).toBe('REQ_UNDEFINED_ENDPOINT');
      expect(dCrossLine.line).toBe(7);
      expect(dCrossLine.column).toBe(3);
      expect(dCrossLine.suggestion).toBe('AuthReq');
    });

    it('diagnoses Grid layout duplicate requirement + element node ID collision (REQ_DUPLICATE_NODE_ID)', async () => {
      const code = [
        'requirementDiagram',
        'requirement auth {',
        '  id: 1',
        '}',
        'requirement auth {',
        '  id: 2',
        '}',
        'element auth {',
        '  type: module',
        '}',
      ].join('\n');
      await expect(mermaidAPI.parse(code)).resolves.toBeTruthy();

      const scanned = scanRequirementStructure(code.split('\n'), 0);
      expect(scanned.duplicateReqElemCollisions).toHaveLength(1);

      const diag = buildErrorDiagnostic(
        new Error('GRID_INVALID_CONTAINMENT: Duplicate node id "auth"'),
        code,
        { diagramType: 'requirement' }
      );
      expect(diag.code).toBe('REQ_DUPLICATE_NODE_ID');
      expect(diag.line).toBe(8);
      expect(diag.hint).toContain("Duplicate node name 'auth'");
      expect(diag.hint).toContain('line 2');
    });
  });

  describe('O(N) 50KB adversarial performance & prototype-pollution safety', () => {
    it('scans 1000 single-line quoted rels, 50KB fields, and 5000 blocks in under 250ms each', () => {
      const payloads = [
        `requirementDiagram\nrequirement a {\n}\nrequirement b {\n}\n${'"a" - contains -> "b" '.repeat(1000)}`,
        `requirementDiagram\nrequirement r1 {\n  text: ${'a'.repeat(50_000)}\n}`,
        `requirementDiagram\nrequirement r1 {\n  text: "${'x'.repeat(50_000)}"\n}`,
        `requirementDiagram\naccTitle: ${'t'.repeat(50_000)}\nrequirement r1 {\n}`,
        `requirementDiagram\nrequirement r1 {\n}\nstyle r1 ${'fill:#f9f,'.repeat(2000)}stroke:#333`,
        'requirementDiagram\n' +
          Array.from({ length: 2000 }, (_, i) => `requirement r${i} {\n  id: ${i}\n}`).join('\n'),
      ];

      for (const payload of payloads) {
        const rawLines = payload.split('\n');
        const t0 = performance.now();
        const structure = scanRequirementStructure(rawLines, 0);
        simulatePatchedRequirement(rawLines, 0, rawLines.length, '}');
        buildErrorDiagnostic(new Error('Parse error on line 2'), payload, {
          diagramType: 'requirement',
        });
        expect(structure.lineContexts.length).toBe(rawLines.length);
        expect(performance.now() - t0).toBeLessThan(250);
      }
    });

    it('handles prototype-chain requirement/element names (__proto__, constructor, toString) safely', async () => {
      const code = [
        'requirementDiagram',
        'requirement __proto__ {',
        '  id: 1',
        '}',
        'element constructor {',
        '  type: sim',
        '}',
        '__proto__ - satisfies -> constructor',
        'constructor - traces -> toString',
      ].join('\n');
      await expect(mermaidAPI.parse(code)).resolves.toBeTruthy();

      const structure = scanRequirementStructure(code.split('\n'), 0);
      expect(structure.valid).toBe(true);
      expect(structure.requirements.has('__proto__')).toBe(true);
      expect(structure.elements.has('constructor')).toBe(true);
      expect(structure.undefinedEndpoints.map((u) => u.missingName)).toEqual(['toString']);
    });
  });
});

const applyRequirementSuggestionAndVerify = async (
  code: string,
  line: number,
  suggestion: string | undefined
): Promise<string> => {
  expect(suggestion, `Expected verified Try suggestion for:\n${code}`).toBeDefined();
  const lines = code.split('\n');
  lines[line - 1] = suggestion!;
  const patched = lines.join('\n');
  await expect(
    mermaidAPI.parse(patched),
    `Patched requirementDiagram must pass live mermaidAPI.parse():\n${patched}`
  ).resolves.toBeTruthy();
  return patched;
};

describe('PR #2R-2: requirementDiagram common mistake detectors & zero-FP CJK full-width rules', () => {
  beforeAll(() => {
    mermaidAPI.initialize({ startOnLoad: false, securityLevel: 'strict' });
  });

  describe('headers, trailing whitespace, EOF unclosed blocks/strings/accDescr & direction/title', () => {
    it('detects bare %% before header, invalid lowercase headers, and trailing whitespace swallowing NEWLINE', async () => {
      const { diagnostic: dBare } = await parseAndCaptureError(
        '%%\nrequirementDiagram\nrequirement r1 {\n}'
      );
      expect(dBare.code).toBe('REQ_HEADER_SYNTAX');
      expect(dBare.line).toBe(1);

      const trailHeader = 'requirementDiagram   \nrequirement r1 {\n}';
      const { diagnostic: dTrailH } = await parseAndCaptureError(trailHeader);
      expect(dTrailH.code).toBe('REQ_TRAILING_WHITESPACE_NEWLINE');
      expect(dTrailH.line).toBe(1);
      expect(dTrailH.column).toBe(19);
      await applyRequirementSuggestionAndVerify(trailHeader, dTrailH.line, dTrailH.suggestion);

      const dirSpaceHeader = 'requirementDiagram %%{init:{}}%%\nrequirement r1 {\n}';
      const { diagnostic: dDirSpH } = await parseAndCaptureError(dirSpaceHeader);
      expect(dDirSpH.code).toBe('REQ_TRAILING_WHITESPACE_NEWLINE');
      expect(dDirSpH.line).toBe(1);
      expect(dDirSpH.suggestion).toBe('requirementDiagram%%{init:{}}%%');
      await applyRequirementSuggestionAndVerify(dirSpaceHeader, dDirSpH.line, dDirSpH.suggestion);

      for (const badH of [
        'requirementDiagram TB\nrequirement r1 {\n}',
        'requirementDiagram:\nrequirement r1 {\n}',
        'requirementChart\nrequirement r1 {\n}',
        'requirement\nrequirement r1 {\n}',
      ]) {
        const { diagnostic } = await parseAndCaptureError(badH);
        expect(diagnostic.code, `Expected REQ_HEADER_SYNTAX for:\n${badH}`).toBe(
          'REQ_HEADER_SYNTAX'
        );
        expect(diagnostic.line).toBe(1);
        await applyRequirementSuggestionAndVerify(badH, diagnostic.line, diagnostic.suggestion);
      }

      // Trailing whitespace on `{`, quoted field, `risk:`, and `verifymethod:`
      const trailLines = [
        'requirementDiagram\nrequirement r1 {   \n}',
        'requirementDiagram\nrequirement r1 {\n  id: "1"   \n}',
        'requirementDiagram\nrequirement r1 {\n  risk: high   \n}',
        'requirementDiagram\nrequirement r1 {\n  verifymethod: test   \n}',
      ];
      for (const code of trailLines) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, `Expected REQ_TRAILING_WHITESPACE_NEWLINE for:\n${code}`).toBe(
          'REQ_TRAILING_WHITESPACE_NEWLINE'
        );
        await applyRequirementSuggestionAndVerify(code, diagnostic.line, diagnostic.suggestion);
      }
    });

    it('detects unclosed block, unclosed string, unclosed accDescr {, escaped quote, empty accTitle, title & direction hijack', async () => {
      const { diagnostic: dUnclosedBlk } = await parseAndCaptureError(
        'requirementDiagram\nrequirement r1 {\n  id: 1'
      );
      expect(dUnclosedBlk.code).toBe('REQ_UNCLOSED_BLOCK');
      expect(dUnclosedBlk.line).toBe(2);

      const { diagnostic: dUnclosedStr } = await parseAndCaptureError(
        'requirementDiagram\nrequirement r1 {\n  text: "hello\n}'
      );
      expect(dUnclosedStr.code).toBe('REQ_UNCLOSED_STRING');
      expect(dUnclosedStr.line).toBe(3);

      const { diagnostic: dUnclosedAcc } = await parseAndCaptureError(
        'requirementDiagram\naccDescr {\n  unclosed'
      );
      expect(dUnclosedAcc.code).toBe('REQ_UNCLOSED_ACCDESCR');
      expect(dUnclosedAcc.line).toBe(2);

      const { diagnostic: dEmptyAcc } = await parseAndCaptureError('requirementDiagram\naccTitle:');
      expect(dEmptyAcc.code).toBe('REQ_EMPTY_ACC_DIRECTIVE');
      expect(dEmptyAcc.line).toBe(2);

      const { diagnostic: dEscQ } = await parseAndCaptureError(
        'requirementDiagram\nrequirement r1 {\n  text: "say \\"hi\\""\n}'
      );
      expect(dEscQ.code).toBe('REQ_ESCAPED_QUOTE');
      expect(dEscQ.line).toBe(3);

      const dirTd = 'requirementDiagram\ndirection TD\nrequirement r1 {\n}';
      const { diagnostic: dDirTd } = await parseAndCaptureError(dirTd);
      expect(dDirTd.code).toBe('REQ_INVALID_DIRECTION');
      expect(dDirTd.line).toBe(2);
      expect(dDirTd.suggestion).toBe('direction TB');
      await applyRequirementSuggestionAndVerify(dirTd, dDirTd.line, dDirTd.suggestion);

      const { diagnostic: dHijack } = await parseAndCaptureError(
        'requirementDiagram\nrequirement r1 {\n  text: "move direction lr now"\n}'
      );
      expect(dHijack.code).toBe('REQ_DIRECTION_HIJACK');
      expect(dHijack.line).toBe(3);

      const titleCode = 'requirementDiagram\ntitle System Requirements\nrequirement r1 {\n}';
      const { diagnostic: dTitle } = await parseAndCaptureError(titleCode);
      expect(dTitle.code).toBe('REQ_TITLE_UNSUPPORTED');
      expect(dTitle.line).toBe(2);
      expect(dTitle.suggestion).toBe('accTitle: System Requirements');
      await applyRequirementSuggestionAndVerify(titleCode, dTitle.line, dTitle.suggestion);
    });
  });

  describe('block, field, enum, relationship & unquoted identifier mistakes', () => {
    it('detects block type aliases, missing/same-line braces, nested blocks, and stray closing braces', async () => {
      const snakeType = 'requirementDiagram\nfunctional_requirement f1 {\n  id: 1\n}';
      const { diagnostic: dSnake } = await parseAndCaptureError(snakeType);
      expect(dSnake.code).toBe('REQ_INVALID_BLOCK_TYPE');
      expect(dSnake.suggestion).toBe('functionalRequirement f1 {');
      await applyRequirementSuggestionAndVerify(snakeType, dSnake.line, dSnake.suggestion);

      const { diagnostic: dSingleEmpty } = await parseAndCaptureError(
        'requirementDiagram\nrequirement r1 {}'
      );
      expect(dSingleEmpty.code).toBe('REQ_BLOCK_SYNTAX');

      const { diagnostic: dMissingName } = await parseAndCaptureError(
        'requirementDiagram\nrequirement {\n  id: 1\n}'
      );
      expect(dMissingName.code).toBe('REQ_BLOCK_SYNTAX');

      const { diagnostic: dSameLineClose } = await parseAndCaptureError(
        'requirementDiagram\nrequirement r1 {\n  id: 1 }'
      );
      expect(dSameLineClose.code).toBe('REQ_BLOCK_SYNTAX');
      expect(dSameLineClose.line).toBe(3);

      const { diagnostic: dStrayClose } = await parseAndCaptureError(
        'requirementDiagram\nrequirement r1 {\n}\n}'
      );
      expect(dStrayClose.code).toBe('REQ_BLOCK_SYNTAX');
      expect(dStrayClose.line).toBe(4);
    });

    it('detects field typos, cross-block fields, missing colons, empty values, and quoted/invalid risk & verifymethod enums', async () => {
      const fieldFixes = [
        {
          code: 'requirementDiagram\nrequirement r1 {\n  verify_method: test\n}',
          wantCode: 'REQ_INVALID_FIELD',
          wantTry: 'verifymethod: test',
        },
        {
          code: 'requirementDiagram\nelement e1 {\n  doc_ref: spec.md\n}',
          wantCode: 'REQ_INVALID_FIELD',
          wantTry: 'docref: spec.md',
        },
        {
          code: 'requirementDiagram\nrequirement r1 {\n  id = 1\n}',
          wantCode: 'REQ_FIELD_SYNTAX',
          wantTry: 'id: 1',
        },
        {
          code: 'requirementDiagram\nrequirement r1 {\n  risk: "high"\n}',
          wantCode: 'REQ_INVALID_RISK',
          wantTry: 'risk: high',
        },
        {
          code: 'requirementDiagram\nrequirement r1 {\n  risk: med\n}',
          wantCode: 'REQ_INVALID_RISK',
          wantTry: 'risk: medium',
        },
        {
          code: 'requirementDiagram\nrequirement r1 {\n  verifymethod: "test"\n}',
          wantCode: 'REQ_INVALID_VERIFY_METHOD',
          wantTry: 'verifymethod: test',
        },
        {
          code: 'requirementDiagram\nrequirement r1 {\n  verifymethod: demo\n}',
          wantCode: 'REQ_INVALID_VERIFY_METHOD',
          wantTry: 'verifymethod: demonstration',
        },
      ];
      for (const { code, wantCode, wantTry } of fieldFixes) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, `Expected ${wantCode} for:\n${code}`).toBe(wantCode);
        expect(diagnostic.line).toBe(3);
        expect(diagnostic.suggestion).toBe(wantTry);
        await applyRequirementSuggestionAndVerify(code, diagnostic.line, diagnostic.suggestion);
      }

      const { diagnostic: dCrossReq } = await parseAndCaptureError(
        'requirementDiagram\nrequirement r1 {\n  type: sim\n}'
      );
      expect(dCrossReq.code).toBe('REQ_INVALID_FIELD');
      expect(dCrossReq.hint).toContain("'element' blocks");

      const { diagnostic: dCrossElem } = await parseAndCaptureError(
        'requirementDiagram\nelement e1 {\n  risk: high\n}'
      );
      expect(dCrossElem.code).toBe('REQ_INVALID_FIELD');
      expect(dCrossElem.hint).toContain("'requirement' blocks");

      const { diagnostic: dEmptyQ } = await parseAndCaptureError(
        'requirementDiagram\nrequirement r1 {\n  id: ""\n}'
      );
      expect(dEmptyQ.code).toBe('REQ_FIELD_SYNTAX');
    });

    it('detects unquoted non-ASCII, special chars, and reserved keyword collisions (including r1:::test)', async () => {
      const quoteFixes = [
        {
          code: 'requirementDiagram\nrequirement 需求1 {\n}',
          wantCode: 'REQ_UNQUOTED_NON_ASCII',
          wantTry: 'requirement "需求1" {',
        },
        {
          code: 'requirementDiagram\nrequirement r1 {\n  text: 用户必须登录\n}',
          wantCode: 'REQ_UNQUOTED_NON_ASCII',
          wantTry: 'text: "用户必须登录"',
        },
        {
          code: 'requirementDiagram\nrequirement my-req {\n}',
          wantCode: 'REQ_UNQUOTED_SPECIAL_CHAR',
          wantTry: 'requirement "my-req" {',
        },
        {
          code: 'requirementDiagram\nrequirement r1 {\n  text: A ——> B\n}',
          wantCode: 'REQ_UNQUOTED_SPECIAL_CHAR',
          wantTry: 'text: "A ——> B"',
        },
        {
          code: 'requirementDiagram\nrequirement r1 {\n  text: #f9f;\n}',
          wantCode: 'REQ_UNQUOTED_SPECIAL_CHAR',
          wantTry: 'text: "#f9f;"',
        },
        {
          code: 'requirementDiagram\nrequirement r1 {\n  text: title foo\n}',
          wantCode: 'REQ_UNQUOTED_KEYWORD_COLLISION',
          wantTry: 'text: "title foo"',
        },
        {
          code: 'requirementDiagram\nrequirement r1 {\n}\nr1:::test',
          wantCode: 'REQ_UNQUOTED_KEYWORD_COLLISION',
          wantTry: 'r1:::"test"',
        },
        {
          code: 'requirementDiagram\nrequirement r1:::test {\n}',
          wantCode: 'REQ_UNQUOTED_KEYWORD_COLLISION',
          wantTry: 'requirement r1:::"test" {',
        },
        {
          code: 'requirementDiagram\nrequirement "my-req" {\n}\nelement e1 {\n}\nmy-req - satisfies -> e1',
          wantCode: 'REQ_UNQUOTED_SPECIAL_CHAR',
          wantTry: '"my-req" - satisfies -> e1',
        },
        {
          code: 'requirementDiagram\nrequirement "需求1" {\n}\nelement "元素1" {\n}\n需求1 - satisfies -> 元素1',
          wantCode: 'REQ_UNQUOTED_NON_ASCII',
          wantTry: '"需求1" - satisfies -> "元素1"',
        },
      ];
      for (const { code, wantCode, wantTry } of quoteFixes) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, `Expected ${wantCode} for:\n${code}`).toBe(wantCode);
        expect(diagnostic.suggestion).toBe(wantTry);
        await applyRequirementSuggestionAndVerify(code, diagnostic.line, diagnostic.suggestion);
      }
    });

    it('detects relationship arrow and verb mistakes with verified Try suggestions', async () => {
      const relFixes = [
        {
          code: 'requirementDiagram\nrequirement r1 {\n}\nelement e1 {\n}\ne1 - satisfy -> r1',
          wantTry: 'e1 - satisfies -> r1',
        },
        {
          code: 'requirementDiagram\nrequirement r1 {\n}\nelement e1 {\n}\ne1 -- satisfies --> r1',
          wantTry: 'e1 - satisfies -> r1',
        },
        {
          code: 'requirementDiagram\nrequirement r1 {\n}\nelement e1 {\n}\ne1 -->|satisfies| r1',
          wantTry: 'e1 - satisfies -> r1',
        },
        {
          code: 'requirementDiagram\nrequirement r1 {\n}\nelement e1 {\n}\nr1 <- satisfy - e1',
          wantTry: 'r1 <- satisfies - e1',
        },
      ];
      for (const { code, wantTry } of relFixes) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code).toBe('REQ_INVALID_RELATIONSHIP');
        expect(diagnostic.suggestion).toBe(wantTry);
        await applyRequirementSuggestionAndVerify(code, diagnostic.line, diagnostic.suggestion);
      }

      const { diagnostic: dBareArrow } = await parseAndCaptureError(
        'requirementDiagram\nrequirement r1 {\n}\nelement e1 {\n}\ne1 --> r1'
      );
      expect(dBareArrow.code).toBe('REQ_INVALID_RELATIONSHIP');
      expect(dBareArrow.suggestion).toBeUndefined();
    });

    it('detects <style> mistakes (%, #hex; space/multi-semicolon, quoted CSS values, ASCII-prefixed CJK, tabs, class lists, ::)', async () => {
      const styleFixes = [
        {
          code: 'requirementDiagram\nrequirement r1 {\n}\nstyle r1 fill: #333;',
          wantCode: 'REQ_STYLE_SYNTAX',
          wantTry: 'style r1 fill:#333',
        },
        {
          code: 'requirementDiagram\nrequirement r1 {\n}\nstyle r1 fill:#333; stroke:#fff;',
          wantCode: 'REQ_STYLE_SYNTAX',
          wantTry: 'style r1 fill:#333,stroke:#fff',
        },
        {
          code: 'requirementDiagram\nrequirement r1 {\n}\nSTYLE r1 fill:#333;',
          wantCode: 'REQ_STYLE_SYNTAX',
          wantTry: 'style r1 fill:#333',
        },
        {
          code: 'requirementDiagram\nrequirement r1 {\n}\nstyle r1 font-family:"Arial"',
          wantCode: 'REQ_STYLE_SYNTAX',
          wantTry: 'style r1 font-family:Arial',
        },
        {
          code: 'requirementDiagram\nrequirement req_登录 {\n}\nstyle req_登录 fill:#f9f',
          wantCode: 'REQ_UNQUOTED_NON_ASCII',
          wantTry: 'style "req_登录" fill:#f9f',
        },
        {
          code: 'requirementDiagram\nrequirement r1 {\n}\nstyle r1\tfill:#f9f',
          wantCode: 'REQ_STYLE_SYNTAX',
          wantTry: 'style r1 fill:#f9f',
        },
        {
          code: 'requirementDiagram\nrequirement "my-req" {\n}\nclass my-req c1',
          wantCode: 'REQ_STYLE_SYNTAX',
          wantTry: 'class "my-req" c1',
        },
        {
          code: 'requirementDiagram\nrequirement r1 {\n}\nclass r1 c1 c2',
          wantCode: 'REQ_STYLE_SYNTAX',
          wantTry: 'class r1 c1,c2',
        },
        {
          code: 'requirementDiagram\nrequirement r1 {\n}\nstyle r1 fill:#f9f,',
          wantCode: 'REQ_STYLE_SYNTAX',
          wantTry: 'style r1 fill:#f9f',
        },
        {
          code: 'requirementDiagram\nrequirement r1 {\n}\nr1::c1',
          wantCode: 'REQ_STYLE_SYNTAX',
          wantTry: 'r1:::c1',
        },
      ];
      for (const { code, wantCode, wantTry } of styleFixes) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, `Expected ${wantCode} for:\n${code}`).toBe(wantCode);
        expect(diagnostic.suggestion).toBe(wantTry);
        await applyRequirementSuggestionAndVerify(code, diagnostic.line, diagnostic.suggestion);
      }

      for (const unfixableStyle of [
        'requirementDiagram\nrequirement r1 {\n}\nstyle r1 opacity:50%',
        'requirementDiagram\nrequirement r1 {\n}\nstyle r1 stroke-width:2.5px',
        'requirementDiagram\nrequirement r1 {\n}\nstyle r1 fill:rgb(1,2,3)',
        'requirementDiagram\nclass r1\nid: 1',
      ]) {
        const { diagnostic } = await parseAndCaptureError(unfixableStyle);
        expect(diagnostic.code, `Expected REQ_STYLE_SYNTAX for:\n${unfixableStyle}`).toBe(
          'REQ_STYLE_SYNTAX'
        );
      }
    });
  });

  describe('zero-FP CJK full-width diagnostics', () => {
    it('detects genuinely invalid full-width punctuation across headers, braces, field colons, styles, and standalone arrows', async () => {
      const fwCases = [
        {
          code: 'requirementDiagram：\nrequirement r1 {\n}',
          wantLine: 1,
          wantTry: 'requirementDiagram',
        },
        {
          code: 'requirementDiagram\nrequirement r1 {\n  id：1\n}',
          wantLine: 3,
          wantTry: 'id:1',
        },
        {
          code: 'requirementDiagram\nrequirement r1 {\n  text： “用户登录”\n}',
          wantLine: 3,
          wantTry: 'text: "用户登录"',
        },
        {
          code: 'requirementDiagram\nrequirement r1 ｛\n  id: 1\n}',
          wantLine: 2,
          wantTry: 'requirement r1 {',
        },
        {
          code: 'requirementDiagram\nrequirement r1 {\n  id: 1\n｝',
          wantLine: 4,
          wantTry: '}',
        },
        {
          code: 'requirementDiagram\nrequirement r1 {\n}\nstyle r1 fill：＃f9f，stroke：＃333',
          wantLine: 4,
          wantTry: 'style r1 fill:#f9f,stroke:#333',
        },
        {
          code: 'requirementDiagram\nrequirement a {\n}\nelement b {\n}\nb － satisfies －＞ a',
          wantLine: 6,
          wantTry: 'b - satisfies -> a',
        },
      ];
      for (const { code, wantLine, wantTry } of fwCases) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, `Expected FULLWIDTH_PUNCTUATION for:\n${code}`).toBe(
          'FULLWIDTH_PUNCTUATION'
        );
        expect(diagnostic.line).toBe(wantLine);
        expect(diagnostic.suggestion).toBe(wantTry);
        await applyRequirementSuggestionAndVerify(code, diagnostic.line, diagnostic.suggestion);
      }
    });

    it('preserves 0% false positives on valid CJK/full-width requirement r1：：：c1 {, ASCII-prefixed fields, quotes & accDescr {', async () => {
      // Valid full-width punctuation inside `requirement r1：：：c1 {`, fields, and `accDescr {`
      // MUST NOT be blamed when a later ASCII error occurs!
      const validCjkContext = [
        'requirementDiagram',
        '%% 中文注释（2026年）：校验规则',
        'accTitle: 需求图（第一期）',
        'accDescr {',
        '  包含“全角”和未闭合引号 "',
        '}',
        'requirement r1：：：c1 {',
        '  id: 1：主',
        '  text: Step 1：输入，提交（必选）；say “hi”',
        '  risk: "high"',
        '}',
      ].join('\n');
      const { diagnostic } = await parseAndCaptureError(validCjkContext);
      expect(diagnostic.code).toBe('REQ_INVALID_RISK');
      expect(diagnostic.line).toBe(10);
      expect(diagnostic.suggestion).toBe('risk: high');
    });

    it('diagnoses mixed full-width/ASCII arrows while keeping 0% FP on req_a－1 - satisfy -> e1', async () => {
      const mixedCases = [
        {
          code: 'requirementDiagram\nrequirement a {\n}\nelement b {\n}\nb － satisfies -> a',
          wantTry: 'b - satisfies -> a',
        },
        {
          code: 'requirementDiagram\nrequirement a {\n}\nelement b {\n}\na <- traces － b',
          wantTry: 'a <- traces - b',
        },
      ];
      for (const { code, wantTry } of mixedCases) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code).toBe('FULLWIDTH_PUNCTUATION');
        expect(diagnostic.line).toBe(6);
        expect(diagnostic.suggestion).toBe(wantTry);
        await applyRequirementSuggestionAndVerify(code, diagnostic.line, diagnostic.suggestion);
      }

      // ASCII-prefixed identifier with full-width `－` + wrong verb must blame the verb, NOT full-width `－`
      const verbErr =
        'requirementDiagram\nrequirement req_a－1 {\n}\nelement e1 {\n}\nreq_a－1 - satisfy -> e1';
      const { diagnostic: verbDiag } = await parseAndCaptureError(verbErr);
      expect(verbDiag.code).toBe('REQ_INVALID_RELATIONSHIP');
      expect(verbDiag.line).toBe(6);
      expect(verbDiag.suggestion).toBe('req_a－1 - satisfies -> e1');
      await applyRequirementSuggestionAndVerify(verbErr, verbDiag.line, verbDiag.suggestion);
    });
  });

  describe('Pre-commit audit regression guards (P1 & P2 edge cases)', () => {
    it('does not falsely blame closing } after unhandled syntax errors inside a block', async () => {
      const unhandledCases = [
        'requirementDiagram\nrequirement r1 {\n  foo bar\n}',
        'requirementDiagram\nrequirement r1 {\n  123\n}',
        'requirementDiagram\nrequirement r1 {\n  text: "hello" world\n}',
        'requirementDiagram\nelement e1 {\n  foo bar\n}',
        'requirementDiagram\nrequirement r1 {\n  id：用户1\n}',
      ];
      for (const code of unhandledCases) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.line, `Must blame line 3, not closing } on line 4:\n${code}`).toBe(3);
        expect(diagnostic.code).not.toBe('REQ_BLOCK_SYNTAX');
      }
    });

    it('handles <style> leading tab indent, quoted IDs with %/(/#entity;, class #333;, and multi-node class lists accurately', async () => {
      // Leading tab indent before `style` is valid in INITIAL -> must blame `opacity:50%`, not leading tab
      const leadTab = 'requirementDiagram\nrequirement r1 {\n}\n\tstyle r1 opacity:50%';
      const { diagnostic: dTab } = await parseAndCaptureError(leadTab);
      expect(dTab.code).toBe('REQ_STYLE_SYNTAX');
      expect(dTab.line).toBe(4);
      expect(dTab.hint).toContain("'%'");
      expect(dTab.column).toBe(leadTab.split('\n')[3].indexOf('%') + 1);

      // Quoted `%`, `(`, `#35;` inside node IDs must be skipped -> blame actual `2.5px` error
      const quotedIdCases = [
        'requirementDiagram\nrequirement "50% load" {\n}\nstyle "50% load" stroke-width:2.5px',
        'requirementDiagram\nrequirement "req(1)" {\n}\nstyle "req(1)" fill:#f9f,stroke-width:2.5px',
        'requirementDiagram\nrequirement "r#35;1" {\n}\nstyle "r#35;1" stroke-width:2.5px',
      ];
      for (const code of quotedIdCases) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code).toBe('REQ_STYLE_SYNTAX');
        expect(diagnostic.line).toBe(4);
        expect(diagnostic.hint).toContain("'.'");
        expect(diagnostic.column).toBe(code.split('\n')[3].indexOf('.') + 1);
      }

      // `class r1 #333;` must NEVER rewrite `class` into `style`
      const classHash = 'requirementDiagram\nrequirement r1 {\n}\nclass r1 #333;';
      const { diagnostic: dClassHash } = await parseAndCaptureError(classHash);
      expect(dClassHash.suggestion ?? '').not.toMatch(/^style\b/i);

      // Comma-separated node list with space-separated classes preserves node list (`Try: class r1, r2 c1,c2`)
      const multiNodeClass =
        'requirementDiagram\nrequirement r1 {\n}\nrequirement r2 {\n}\nclass r1, r2 c1 c2';
      const { diagnostic: dMulti } = await parseAndCaptureError(multiNodeClass);
      expect(dMulti.code).toBe('REQ_STYLE_SYNTAX');
      expect(dMulti.line).toBe(6);
      expect(dMulti.suggestion).toBe('class r1, r2 c1,c2');
      await applyRequirementSuggestionAndVerify(multiNodeClass, dMulti.line, dMulti.suggestion);
    });

    it('diagnoses empty quoted relationship endpoints cleanly without blaming valid sibling endpoints', async () => {
      const emptyLeft = 'requirementDiagram\nrequirement r1 {\n}\n"" - satisfies -> r1';
      const { diagnostic: dLeft } = await parseAndCaptureError(emptyLeft);
      expect(dLeft.code).toBe('REQ_INVALID_RELATIONSHIP');
      expect(dLeft.line).toBe(4);
      expect(dLeft.column).toBe(1);
      expect(dLeft.hint).toContain('""');

      const emptyRight = 'requirementDiagram\nelement e1 {\n}\ne1 - satisfies -> ""';
      const { diagnostic: dRight } = await parseAndCaptureError(emptyRight);
      expect(dRight.code).toBe('REQ_INVALID_RELATIONSHIP');
      expect(dRight.line).toBe(4);
      expect(dRight.column).toBe(19);
      expect(dRight.hint).toContain('""');
    });

    it('strips full-width ｛ from requirement 需求1 ｛ instead of embedding ｛ in the quoted ID', async () => {
      const fwNonAsciiDecl = 'requirementDiagram\nrequirement 需求1 ｛\n  id: 1\n}';
      const { diagnostic } = await parseAndCaptureError(fwNonAsciiDecl);
      expect(diagnostic.code).toBe('REQ_BLOCK_SYNTAX');
      expect(diagnostic.line).toBe(2);
      expect(diagnostic.suggestion).toBe('requirement "需求1" {');
      await applyRequirementSuggestionAndVerify(
        fwNonAsciiDecl,
        diagnostic.line,
        diagnostic.suggestion
      );
    });

    it('handles unclosed-block comment lines with }, single-line non-empty blocks, = with URL colons, and same-line multi-statement errors', async () => {
      // Comment ending in `}` inside unclosed block must still report REQ_UNCLOSED_BLOCK on opener line
      const commentBrace = 'requirementDiagram\nrequirement r1 {\n  %% note: foo}\n  id: 1';
      const { diagnostic: dComment } = await parseAndCaptureError(commentBrace);
      expect(dComment.code).toBe('REQ_UNCLOSED_BLOCK');
      expect(dComment.line).toBe(2);

      // Single-line non-empty block (`requirement r1 { id: 1 }`)
      const oneLineBlock = 'requirementDiagram\nrequirement r1 { id: 1 }';
      const { diagnostic: dOneLine } = await parseAndCaptureError(oneLineBlock);
      expect(dOneLine.code).toBe('REQ_BLOCK_SYNTAX');
      expect(dOneLine.line).toBe(2);

      // `=` assignment whose RHS contains `:` (e.g., URL) produces valid quoted `Try:`
      const eqUrl = 'requirementDiagram\nrequirement r1 {\n  text = https://a.com\n}';
      const { diagnostic: dEqUrl } = await parseAndCaptureError(eqUrl);
      expect(dEqUrl.code).toBe('REQ_FIELD_SYNTAX');
      expect(dEqUrl.line).toBe(3);
      expect(dEqUrl.suggestion).toBe('text: "https://a.com"');
      await applyRequirementSuggestionAndVerify(eqUrl, dEqUrl.line, dEqUrl.suggestion);

      // Same-line valid statement followed by invalid statement still diagnoses the failing verb
      const sameLineMulti =
        'requirementDiagram\nrequirement a {\n}\nrequirement b {\n}\n"a" - contains -> "b" "a" - satisfy -> "b"';
      const { diagnostic: dSameLine } = await parseAndCaptureError(sameLineMulti);
      expect(dSameLine.code).toBe('REQ_INVALID_RELATIONSHIP');
      expect(dSameLine.line).toBe(6);
    });
  });

  describe('O(N) ReDoS resilience on adversarial 50KB mistake inputs', () => {
    it('diagnoses 50KB space-padded, arrow-free, curly-quote, and style-heavy invalid lines in under 250ms each', () => {
      const adversarial = [
        `requirementDiagram\na${' '.repeat(45_000)}b`,
        `requirementDiagram\n${'a - '.repeat(10_000)}b`,
        `requirementDiagram\nrequirement r1 {\n  text: ${'a'.repeat(45_000)}:\n}`,
        `requirementDiagram\nrequirement r1 {\n  text: "${'”'.repeat(50_000)}"   \n}`,
        `requirementDiagram\nclass r1,${' '.repeat(45_000)}r2 c1 c2`,
        `requirementDiagram\nstyle r1 ${'：'.repeat(20_000)}`,
      ];
      for (const payload of adversarial) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error('Parse error on line 2'), payload, {
          diagramType: 'requirement',
        });
        expect(diag.line).toBeGreaterThanOrEqual(1);
        expect(performance.now() - t0).toBeLessThan(250);
      }
    });
  });
});
