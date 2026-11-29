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
