// cspell:ignore fullwidth usecases acctitle accdescr Backnd Checkot Custmer fillColor skinparam allowmixing newpage plantuml
import { beforeAll, describe, expect, it } from 'vitest';
import mermaid from '../mermaid.js';
import { mermaidAPI } from '../mermaidAPI.js';
import { UsecaseJsonError } from '../diagrams/usecase/parser/usecaseJson.js';
import {
  buildErrorDiagnostic,
  isUsecaseDiagram,
  scanUsecaseStructure,
  type DiagnosticError,
} from '../errorDiagnostics.js';

type CapturedDiagnosticError = DiagnosticError & { hash?: unknown; line?: number; column?: number };

const captureParseError = async (code: string): Promise<CapturedDiagnosticError> => {
  try {
    await mermaidAPI.parse(code);
  } catch (err) {
    return err as CapturedDiagnosticError;
  }
  throw new Error(`Expected parse error for input:\n${code}`);
};

const applySuggestionAndParse = async (
  code: string,
  lineNum: number,
  suggestion: string
): Promise<void> => {
  const lines = code.replace(/\r\n?/g, '\n').split('\n');
  lines[lineNum - 1] = suggestion;
  const fixed = lines.join('\n');
  await expect(
    mermaidAPI.parse(fixed),
    `Fixed diagram should parse cleanly:\n${fixed}`
  ).resolves.toBeTruthy();
};

describe('PR #2AA-1: Use Case (`usecase-beta`) Diagnostics Infrastructure & Structural/Semantic Foundation', () => {
  beforeAll(() => {
    mermaidAPI.initialize({ startOnLoad: false, securityLevel: 'strict' });
  });

  describe('1. D-011 Verbatim Error Preservation & All 4 extractParserPosition Frontmatter/Comment Offset Fixes', () => {
    it('preserves verbatim Chevrotain Lexer error and maps exact raw (line, column) bare and past YAML frontmatter + 2 %% comments', async () => {
      const bare = ['usecase-beta', '  actor Customer', '  UC1("Checkout)'].join('\n');
      const errBare = await captureParseError(bare);
      expect(errBare.message).toMatch(
        /^Error lexing usecase diagram:.*at line 3, column 7 \[\d+,\d+\)/
      );
      expect(errBare.hash).toBeUndefined();
      expect(errBare.diagnostic).toBeDefined();
      expect(errBare.diagnostic?.code).toBe('USECASE_DELIMITERS_OR_SEMANTIC_CONFLICT');
      expect(errBare.diagnostic?.line).toBe(3);
      expect(errBare.diagnostic?.column).toBe(7);

      const withFm = [
        '---',
        'title: Online Store',
        '---',
        '%% Comment line 1',
        '%% Comment line 2',
        'usecase-beta',
        '  actor Customer',
        '  UC1("Checkout)',
      ].join('\n');
      const errFm = await captureParseError(withFm);
      expect(errFm.message).toMatch(
        /^Error lexing usecase diagram:.*at line 3, column 7 \[\d+,\d+\)/
      );
      expect(errFm.hash).toBeUndefined();
      expect(errFm.diagnostic?.code).toBe('USECASE_DELIMITERS_OR_SEMANTIC_CONFLICT');
      expect(errFm.diagnostic?.line).toBe(8);
      expect(errFm.diagnostic?.column).toBe(7);
      expect(errFm.diagnostic?.suggestion).toBe('  UC1("Checkout")');
      await applySuggestionAndParse(withFm, 8, errFm.diagnostic!.suggestion!);
    });

    it('preserves verbatim Chevrotain Parser error on flagship relationship inside systemBoundary past 4-line YAML frontmatter + 2 %% comments (exact raw line 12, col 12)', async () => {
      const flagship = [
        '---',
        'title: Online Store',
        'displayMode: compact',
        '---',
        '%% Primary actors',
        '%% System scope',
        'usecase-beta',
        '  actor Customer',
        '  systemBoundary Store',
        '    Checkout',
        '    Payment',
        '  Customer --> Checkout',
        '  end',
      ].join('\n');
      const err = await captureParseError(flagship);
      // Original Chevrotain parser message preserved verbatim (shifted cleaned line, NOT raw line 12!)
      expect(err.message).toMatch(
        /^Error parsing usecase diagram:[\S\s]*at line \d+, column 12 \[\d+,\d+\)/
      );
      expect(err.message).not.toContain('at line 12,');
      expect(err.diagnostic).toBeDefined();
      expect(err.diagnostic?.code).toBe('USECASE_BOUNDARY_SYNTAX');
      expect(err.diagnostic?.line).toBe(12);
      expect(err.diagnostic?.column).toBe(12);
      expect(err.diagnostic?.hint).toContain('line 9');

      // Bare version without frontmatter or comments
      const bare = [
        'usecase-beta',
        '  actor Customer',
        '  systemBoundary Store',
        '    Checkout',
        '  Customer --> Checkout',
        '  end',
      ].join('\n');
      const errBare = await captureParseError(bare);
      expect(errBare.message).toMatch(
        /^Error parsing usecase diagram:[\S\s]*at line 5, column 12 \[\d+,\d+\)/
      );
      expect(errBare.diagnostic?.code).toBe('USECASE_BOUNDARY_SYNTAX');
      expect(errBare.diagnostic?.line).toBe(5);
      expect(errBare.diagnostic?.column).toBe(12);
    });

    it('preserves verbatim usecaseModelBuilder semantic & conflict errors past frontmatter + comments and anchors on FIRST (offending) line', async () => {
      const conflictWithFm = [
        '---',
        'title: Conflict Test',
        '---',
        '%% Comment 1',
        '%% Comment 2',
        'usecase-beta',
        '  actor Customer',
        '  Checkout("Checkout")',
        '  Customer("Wrong Kind")',
      ].join('\n');
      const errConflict = await captureParseError(conflictWithFm);
      expect(errConflict.message).toMatch(
        /^ID 'Customer' is declared as both actor and usecase at line 4, column 3 \[\d+,\d+\); previous declaration at line 2, column 9 \[\d+,\d+\)$/
      );
      expect(errConflict.diagnostic?.code).toBe('USECASE_DELIMITERS_OR_SEMANTIC_CONFLICT');
      // Anchors on offending declaration (raw line 9, col 3), NOT previous declaration (raw line 7, col 9)!
      expect(errConflict.diagnostic?.line).toBe(9);
      expect(errConflict.diagnostic?.column).toBe(3);

      // Single-location semantic error past frontmatter + comments
      const semanticWithFm = [
        '---',
        'title: Note Target',
        '---',
        '%% Note section',
        '%% Second comment',
        'usecase-beta',
        '  actor Customer',
        '  note for Custmer "VIP buyer"',
      ].join('\n');
      const errSemantic = await captureParseError(semanticWithFm);
      expect(errSemantic.message).toMatch(
        /^Note target 'Custmer' is unresolved at line 3, column 12 \[\d+,\d+\)$/
      );
      expect(errSemantic.diagnostic?.code).toBe('USECASE_DELIMITERS_OR_SEMANTIC_CONFLICT');
      expect(errSemantic.diagnostic?.line).toBe(8);
      expect(errSemantic.diagnostic?.column).toBe(12);
      expect(errSemantic.diagnostic?.suggestion).toBe('  note for Customer "VIP buyer"');
      await applySuggestionAndParse(semanticWithFm, 8, errSemantic.diagnostic!.suggestion!);
    });

    it('preserves verbatim UsecaseJsonError fields (name, message, line, column) and maps exact raw coordinates past frontmatter + comments', async () => {
      const jsonWithFm = [
        '---',
        'title: Payload',
        '---',
        '%% Comment 1',
        '%% Comment 2',
        'usecase-beta',
        '  json OrderData@{ "id": 1, }',
      ].join('\n');
      const err = await captureParseError(jsonWithFm);
      expect(err.name).toBe('UsecaseJsonError');
      expect(err.message).toMatch(/^Invalid JSON:.*\(line 2, column \d+\)$/);
      expect(err.line).toBe(2);
      expect(err.diagnostic?.code).toBe('USECASE_DELIMITERS_OR_SEMANTIC_CONFLICT');
      expect(err.diagnostic?.line).toBe(7);
      expect(err.diagnostic?.column).toBe(err.column);
      expect(err.diagnostic?.suggestion).toBe('  json OrderData@{ "id": 1 }');
      await applySuggestionAndParse(jsonWithFm, 7, err.diagnostic!.suggestion!);
    });

    it('clamps EOF on unclosed systemBoundary past frontmatter + comments and blames opening systemBoundary (line, col)', async () => {
      const unclosedWithFm = [
        '---',
        'title: Boundary Scope',
        '---',
        '%% Comment 1',
        '%% Comment 2',
        'usecase-beta',
        '  systemBoundary Store',
        '    Checkout',
        '    Payment',
      ].join('\n');
      const err = await captureParseError(unclosedWithFm);
      expect(err.message).toMatch(/^Error parsing usecase diagram:/);
      expect(err.diagnostic?.code).toBe('USECASE_BOUNDARY_SYNTAX');
      expect(err.diagnostic?.line).toBe(7);
      expect(err.diagnostic?.column).toBe(3);
      expect(err.diagnostic?.hint).toContain('line 7');
    });

    it('keeps mermaid.parseError(err, hash) callback contract untouched for usecase-beta errors', async () => {
      const originalParseError = mermaid.parseError;
      const calls: { err: unknown; hash: unknown }[] = [];

      mermaid.setParseErrorHandler((err: unknown, hash: unknown) => {
        calls.push({ err, hash });
      });

      try {
        const input = [
          '---',
          'title: Callback Check',
          '---',
          '%% comment',
          'usecase-beta',
          '  actor Customer',
          '  Customer ..> : include Checkout',
        ].join('\n');

        let caught: CapturedDiagnosticError | undefined;
        try {
          await mermaid.parse(input);
        } catch (err) {
          caught = err as CapturedDiagnosticError;
        }
        expect(caught).toBeInstanceOf(Error);
        expect(calls).toHaveLength(1);
        expect(calls[0].err).toBe(caught);
        expect(caught?.message).toMatch(
          /^include relationship requires use-case endpoints at line 3,/
        );
        expect(caught?.diagnostic?.code).toBe('USECASE_INCLUDE_EXTEND_SYNTAX');
        expect(caught?.diagnostic?.line).toBe(7);
      } finally {
        mermaid.parseError = originalParseError;
      }
    });
  });

  describe('2. Header Policy, Aliases, Case, Full-Width, Trailing Noise, Inline Direction & English Exclusions', () => {
    it('guards isUsecaseDiagram strictly against error type, unrelated diagram types, and all colliding English words', () => {
      expect(isUsecaseDiagram('usecase', 'usecase-beta')).toBe(true);
      expect(isUsecaseDiagram('usecase-beta', 'usecase-beta')).toBe(true);
      expect(isUsecaseDiagram('usecase', undefined)).toBe(true);
      expect(isUsecaseDiagram('usecase-beta', undefined)).toBe(true);
      expect(isUsecaseDiagram(undefined, 'usecase-beta')).toBe(true);
      expect(isUsecaseDiagram(undefined, '  usecase-beta')).toBe(true);
      expect(isUsecaseDiagram(undefined, '%%{init:{}}%% usecase-beta')).toBe(true);
      expect(isUsecaseDiagram(undefined, 'usecaseDiagram')).toBe(true);
      expect(isUsecaseDiagram(undefined, 'use case')).toBe(true);
      expect(isUsecaseDiagram(undefined, 'use-case')).toBe(true);

      expect(isUsecaseDiagram('error', 'usecase-beta')).toBe(false);
      expect(isUsecaseDiagram('flowchart', 'usecase-beta')).toBe(false);
      expect(isUsecaseDiagram('venn', 'usecase-beta')).toBe(false);
      expect(isUsecaseDiagram(undefined, 'flowchart TD')).toBe(false);

      const englishExclusions = [
        'use',
        'used',
        'user',
        'users',
        'useful',
        'using',
        'usage',
        'usual',
        'usurp',
        'case',
        'cases',
        'casing',
      ];
      for (const word of englishExclusions) {
        expect(isUsecaseDiagram('usecase', word), `usecase + ${word}`).toBe(false);
        expect(isUsecaseDiagram('usecase-beta', word), `usecase-beta + ${word}`).toBe(false);
        expect(isUsecaseDiagram(undefined, word), `undefined + ${word}`).toBe(false);
      }
    });

    it('never hijacks excluded English words into Use Case header diagnostics during live parse', async () => {
      const englishWords = [
        'use',
        'used',
        'user',
        'users',
        'useful',
        'using',
        'usage',
        'usual',
        'usurp',
        'case',
        'cases',
        'casing',
      ];
      for (const word of englishWords) {
        const err = await captureParseError(`${word}\n  actor Customer`);
        expect(err.diagnostic?.code, word).not.toBe('USECASE_HEADER_SYNTAX');
        if (err.diagnostic?.code === 'UNKNOWN_DIAGRAM_TYPO') {
          expect(err.diagnostic?.suggestion, word).not.toBe('usecase-beta');
        }
      }
    });

    it('diagnoses aliases, case mismatch, full-width, trailing punctuation, and inline comments with 100% live-verified Try:', async () => {
      const cases: {
        header: string;
        expectedCode: string;
        expectedCol: number;
        expectedSug: string;
      }[] = [
        {
          header: 'usecase',
          expectedCode: 'USECASE_HEADER_SYNTAX',
          expectedCol: 1,
          expectedSug: 'usecase-beta',
        },
        {
          header: 'usecases',
          expectedCode: 'USECASE_HEADER_SYNTAX',
          expectedCol: 1,
          expectedSug: 'usecase-beta',
        },
        {
          header: 'usecaseDiagram',
          expectedCode: 'USECASE_HEADER_SYNTAX',
          expectedCol: 1,
          expectedSug: 'usecase-beta',
        },
        {
          header: 'use-case',
          expectedCode: 'USECASE_HEADER_SYNTAX',
          expectedCol: 1,
          expectedSug: 'usecase-beta',
        },
        {
          header: 'use case',
          expectedCode: 'USECASE_HEADER_SYNTAX',
          expectedCol: 1,
          expectedSug: 'usecase-beta',
        },
        {
          header: 'usecase beta',
          expectedCode: 'USECASE_HEADER_SYNTAX',
          expectedCol: 1,
          expectedSug: 'usecase-beta',
        },
        {
          header: 'usecase_beta',
          expectedCode: 'USECASE_HEADER_SYNTAX',
          expectedCol: 1,
          expectedSug: 'usecase-beta',
        },
        {
          header: 'Usecase-beta',
          expectedCode: 'HEADER_CASE_MISMATCH',
          expectedCol: 1,
          expectedSug: 'usecase-beta',
        },
        {
          header: 'USECASE-BETA',
          expectedCode: 'HEADER_CASE_MISMATCH',
          expectedCol: 1,
          expectedSug: 'usecase-beta',
        },
        {
          header: 'usecase－beta',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedCol: 8,
          expectedSug: 'usecase-beta',
        },
        {
          header: 'ｕｓｅｃａｓｅ－ｂｅｔａ',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedCol: 1,
          expectedSug: 'usecase-beta',
        },
        {
          header: 'usecase-beta：',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedCol: 13,
          expectedSug: 'usecase-beta',
        },
        {
          header: 'usecase-beta；',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedCol: 13,
          expectedSug: 'usecase-beta',
        },
        {
          header: 'usecase-beta:',
          expectedCode: 'USECASE_HEADER_SYNTAX',
          expectedCol: 13,
          expectedSug: 'usecase-beta',
        },
        {
          header: 'usecase-beta;',
          expectedCode: 'USECASE_HEADER_SYNTAX',
          expectedCol: 13,
          expectedSug: 'usecase-beta',
        },
        {
          header: 'usecase-beta %% note',
          expectedCode: 'USECASE_HEADER_SYNTAX',
          expectedCol: 14,
          expectedSug: 'usecase-beta',
        },
      ];

      for (const tc of cases) {
        const code = `${tc.header}\n  actor Customer\n  Customer --> Checkout`;
        const err = await captureParseError(code);
        expect(err.diagnostic?.code, tc.header).toBe(tc.expectedCode);
        expect(err.diagnostic?.line, tc.header).toBe(1);
        expect(err.diagnostic?.column, tc.header).toBe(tc.expectedCol);
        expect(err.diagnostic?.suggestion, tc.header).toBe(tc.expectedSug);
        await applySuggestionAndParse(code, 1, err.diagnostic!.suggestion!);
      }

      // Zero TRY_FAIL when a second error exists in the diagram body
      const headerPlusBodyErr = 'usecase-beta:\n  systemBoundary Store\n    Checkout';
      const errMulti = await captureParseError(headerPlusBodyErr);
      expect(errMulti.diagnostic?.code).toBe('USECASE_HEADER_SYNTAX');
      expect(errMulti.diagnostic?.suggestion).toBeUndefined();
    });

    it('explains direction <DIR> on line 2 and omits single-line Try: for inline direction headers so direction is never dropped', async () => {
      const dirCases: { header: string; expectedCode: string; dir: string }[] = [
        { header: 'usecase-beta LR', expectedCode: 'USECASE_HEADER_SYNTAX', dir: 'LR' },
        { header: 'usecase-beta direction LR', expectedCode: 'USECASE_HEADER_SYNTAX', dir: 'LR' },
        { header: 'usecase TD', expectedCode: 'USECASE_HEADER_SYNTAX', dir: 'TD' },
        { header: 'Usecase-beta LR', expectedCode: 'HEADER_CASE_MISMATCH', dir: 'LR' },
        { header: 'usecase-beta：LR', expectedCode: 'FULLWIDTH_PUNCTUATION', dir: 'LR' },
        { header: 'usecase-beta；LR', expectedCode: 'FULLWIDTH_PUNCTUATION', dir: 'LR' },
        { header: 'usecase：LR', expectedCode: 'FULLWIDTH_PUNCTUATION', dir: 'LR' },
      ];

      for (const tc of dirCases) {
        const code = `${tc.header}\n  actor Customer\n  Customer --> Checkout`;
        const err = await captureParseError(code);
        expect(err.diagnostic?.code, tc.header).toBe(tc.expectedCode);
        expect(err.diagnostic?.line, tc.header).toBe(1);
        expect(err.diagnostic?.hint, tc.header).toContain(`direction ${tc.dir}`);
        expect(err.diagnostic?.suggestion, tc.header).toBeUndefined();
      }
    });
  });

  describe('3. Live-Parity Matrix (scanUsecaseStructure vs real mermaidAPI.parse)', () => {
    it('matches live mermaidAPI.parse() on 22+ diverse valid usecase-beta diagrams (zero false positives)', async () => {
      const validDiagrams: { name: string; code: string; headerIdx?: number }[] = [
        {
          name: 'basic actors and comma-separated actor list',
          code: ['usecase-beta', '  actor Customer, Admin', '  actor Guest("Guest User")'].join(
            '\n'
          ),
        },
        {
          name: 'ellipse (...) and rectangular [...] use cases plus bare use cases',
          code: [
            'usecase-beta',
            '  UC1(Browse Catalog)',
            '  UC2[Manage Inventory]',
            '  Checkout',
          ].join('\n'),
        },
        {
          name: 'plain double/single quoted strings and multi-line markdown strings',
          code: [
            'usecase-beta',
            '  actor "Customer Service"',
            "  actor 'Field Agent'",
            '  UC1("`Checkout\n**Fast Track**`")',
            '  "Customer Service" --> UC1',
          ].join('\n'),
        },
        {
          name: 'single-line and multi-line @{ ... } metadata (actor, usecase, boundary, standalone override)',
          code: [
            'usecase-beta',
            '  actor Normal@{ type: normal, icon: "user" }',
            '  actor Hollow@{',
            '    type: hollow,',
            '    business: true,',
            '  }',
            '  Biz(Process Refund)@{ business: true }',
            '  systemBoundary sb1["Core Store"]@{ type: package }',
            '    Checkout',
            '  end',
            '  Normal@{ icon: "person" }',
          ].join('\n'),
        },
        {
          name: '<<stereotype>> and :::class suffixes in canonical order',
          code: [
            'usecase-beta',
            '  actor User@{ type: hollow } <<primary>> :::vip,active',
            '  UC1("Place Order")@{ business: true } <<core>> :::highlight',
            '  classDef vip fill:#ffd,stroke:#aa0',
            '  classDef active stroke-width:2px',
            '  classDef highlight fill:#eef',
            '  User --> UC1',
          ].join('\n'),
        },
        {
          name: 'systemBoundary with bare ID, bracket label, quoted title, actors and use cases',
          code: [
            'usecase-beta',
            '  systemBoundary "Online Store"',
            '    actor Clerk("Store Clerk")',
            '    Checkout("Checkout")',
            '    Payment[Payment Gateway]',
            '  end',
            '  Clerk --> Checkout',
          ].join('\n'),
        },
        {
          name: 'all relationship arrow operators (-->, <--, --, --o, --x, o--, x--, --|>, include, extend)',
          code: [
            'usecase-beta',
            '  actor User',
            '  actor Admin',
            '  Admin --|> User',
            '  User --> UC1',
            '  UC2 <-- User',
            '  User -- UC3',
            '  User --o UC4',
            '  User --x UC5',
            '  UC6 o-- User',
            '  UC7 x-- User',
            '  UC1 ..> : include UC2',
            '  UC3 ..> : EXTEND UC1',
          ].join('\n'),
        },
        {
          name: 'labeled relationships across forward, backward, markerless, circle and cross arrows',
          code: [
            'usecase-beta',
            '  actor Customer',
            '  Customer -- "places order" --> Checkout',
            '  Customer --initiates--> Login',
            '  Customer <-- "notifies" -- Checkout',
            '  Customer -- "views" -- Catalog',
            '  Customer -- "monitors" --o Status',
            '  Customer -- "cancels" --x Order',
            '  Status o-- "reports" -- Customer',
            '  Order x-- "blocks" -- Customer',
          ].join('\n'),
        },
        {
          name: 'explicit edge ID with animation metadata and inline actor relationship',
          code: [
            'usecase-beta',
            '  actor Customer e1@ --> Checkout',
            '  e1@{ animate: true, animation: fast }',
          ].join('\n'),
        },
        {
          name: 'note for actors and use cases (quoted, markdown, and unquoted text)',
          code: [
            'usecase-beta',
            '  actor Customer',
            '  Checkout("Checkout")',
            '  note for Customer "Primary external buyer"',
            '  note for Checkout "`Requires **3DS** verification`"',
            '  note for Checkout Runs inside transaction',
          ].join('\n'),
        },
        {
          name: 'json table declarations (single-line, multi-line nested, :::class) and valid solid arrows',
          code: [
            'usecase-beta',
            '  Checkout("Checkout")',
            '  json Config@{ "currency": "USD", "retries": 3 }:::dataCls',
            '  json OrderSchema@{',
            '    "orderId": "ORD-1",',
            '    "meta": { "source": "web" }',
            '  }',
            '  classDef dataCls fill:#f0f8ff,stroke:#4682b4',
            '  Checkout --> Config',
            '  OrderSchema <-- Checkout',
            '  Checkout -- OrderSchema',
          ].join('\n'),
        },
        {
          name: 'accTitle, single-line accDescr, and multi-line accDescr block',
          code: [
            'usecase-beta',
            '  accTitle: E-Commerce Checkout',
            '  accDescr: High-level customer checkout flows',
            '  accDescr {',
            '    Multi-line accessibility description',
            '    covering checkout and payment',
            '  }',
            '  actor Customer',
            '  Customer --> Checkout',
          ].join('\n'),
        },
        {
          name: 'direction statements (LR, TD, TB, BT, RL)',
          code: [
            'usecase-beta',
            '  direction LR',
            '  actor Customer',
            '  Customer --> Checkout',
          ].join('\n'),
        },
        {
          name: 'classDef, class (multi-target & multi-class), and style (including #hex; stripped by encodeEntities)',
          code: [
            'usecase-beta',
            '  actor Customer',
            '  Checkout("Checkout")',
            '  Payment("Payment")',
            '  classDef primary,accent fill:#f9f,stroke:#333,stroke-width:1.5px',
            '  class Checkout,Payment primary,accent',
            '  style Checkout fill:#c33;',
            '  style Payment color:#fff,font-family:Arial\\,sans-serif,--pad:4px',
          ].join('\n'),
        },
        {
          name: 'valid CJK inside all 7 safe zones (labels, edges, notes, stereotypes, JSON, acc, comments)',
          code: [
            '%% 中文注释：核心用例（2026）；',
            'usecase-beta',
            '  accTitle: 电商系统：结账流程（2026）',
            '  accDescr: 客户与支付网关交互：高可用，低延迟',
            '  actor Customer("客户：VIP（企业）") <<外部：用户>>',
            '  systemBoundary Store["商城系统（核心）"]',
            '    UC1("结账：提交订单（含税）")',
            '    UC2[支付：第三方网关，风控]',
            '  end',
            '  json Payload@{ "说明": "结账：成功（2026）；状态正常" }',
            '  Customer -- "提交：订单（同步）" --> UC1',
            '  UC1 ..> : include UC2',
            '  UC1 --> Payload',
            '  note for UC1 备注：必须校验库存（实时），不可超卖；',
          ].join('\n'),
          headerIdx: 1,
        },
        {
          name: 'whole-line %% comments (top-level, indented, inside boundary) and bare %% lines',
          code: [
            '%% top comment',
            'usecase-beta',
            '  %% indented comment',
            '%%',
            '  actor Customer',
            '  systemBoundary Store',
            '    %% inside boundary comment',
            '    Checkout',
            '  end',
            '  Customer --> Checkout',
          ].join('\n'),
          headerIdx: 1,
        },
        {
          name: 'single-line and multi-line %%{init:{}}%% directives',
          code: [
            '%%{init: {"theme": "neutral"}}%% usecase-beta',
            '%%{',
            '  init: {',
            '    "theme": "forest"',
            '  }',
            '}%%',
            '  actor Customer',
            '  Customer --> Checkout',
          ].join('\n'),
        },
        {
          name: 'YAML frontmatter + comments + usecase-beta',
          code: [
            '---',
            'title: Platform Use Cases',
            'config:',
            '  theme: default',
            '---',
            '%% Frontmatter followed by comment',
            'usecase-beta',
            '  actor Customer',
            '  Customer --> Checkout',
          ].join('\n'),
          headerIdx: 6,
        },
        {
          name: 'HTML tags with double-quoted attributes inside quoted labels',
          code: [
            'usecase-beta',
            '  UC1("<span style="color:red">Express Checkout</span>")',
            '  UC2["<span style="font-weight:bold">Audit Log</span>"]',
          ].join('\n'),
        },
        {
          name: 'numeric and alphanumeric IDs (1, 1mg)',
          code: ['usecase-beta', '  actor 1', '  1 --> 1mg'].join('\n'),
        },
        {
          name: 'empty usecase-beta diagram',
          code: 'usecase-beta',
        },
        {
          name: 'CRLF line endings and leading blank lines',
          code: '\r\n\r\nusecase-beta\r\n  actor Customer\r\n  Customer --> Checkout\r\n',
          headerIdx: 2,
        },
      ];

      for (const tc of validDiagrams) {
        await expect(
          mermaidAPI.parse(tc.code),
          `live parse valid: ${tc.name}`
        ).resolves.toBeTruthy();
        const rawLines = tc.code.replace(/\r\n?/g, '\n').split('\n');
        const scanned = scanUsecaseStructure(rawLines, tc.headerIdx ?? 0);
        expect(scanned.valid, `scanUsecaseStructure valid: ${tc.name}`).toBe(true);
      }
    });

    it('matches live mermaidAPI.parse() failure on 18+ diverse invalid usecase-beta diagrams', async () => {
      const invalidDiagrams: { name: string; code: string; headerIdx?: number }[] = [
        { name: 'wrong header case', code: 'Usecase-beta\n  actor Customer' },
        { name: 'inline direction on header', code: 'usecase-beta LR\n  actor Customer' },
        {
          name: 'unclosed systemBoundary',
          code: 'usecase-beta\n  systemBoundary Store\n    Checkout',
        },
        { name: 'extra stray end', code: 'usecase-beta\n  actor Customer\n  end' },
        {
          name: 'nested systemBoundary',
          code: 'usecase-beta\n  systemBoundary Outer\n    systemBoundary Inner\n      UC1\n    end\n  end',
        },
        {
          name: 'systemBoundary with {',
          code: 'usecase-beta\n  systemBoundary Store {\n    Checkout\n  end',
        },
        {
          name: 'relationship inside systemBoundary',
          code: 'usecase-beta\n  actor Customer\n  systemBoundary Store\n    Checkout\n    Customer --> Checkout\n  end',
        },
        { name: 'unclosed double quote', code: 'usecase-beta\n  UC1("Checkout)' },
        { name: 'unclosed single quote', code: "usecase-beta\n  UC1('Checkout)" },
        { name: 'unclosed markdown string', code: 'usecase-beta\n  UC1("`Checkout)' },
        { name: 'unclosed paren', code: 'usecase-beta\n  UC1(Checkout' },
        { name: 'unclosed bracket', code: 'usecase-beta\n  UC1[Checkout' },
        { name: 'unclosed metadata @{', code: 'usecase-beta\n  actor User@{ type: hollow' },
        { name: 'unclosed stereotype <<', code: 'usecase-beta\n  actor User <<primary' },
        {
          name: 'invalid JSON trailing comma',
          code: 'usecase-beta\n  json Data@{ "a": 1, }',
        },
        { name: 'unclosed json @{', code: 'usecase-beta\n  json Data@{ "a": 1' },
        {
          name: 'include with actor endpoint',
          code: 'usecase-beta\n  actor Customer\n  Customer ..> : include Checkout',
        },
        {
          name: 'invalid actor metadata key',
          code: 'usecase-beta\n  actor U@{ fillColor: "#fff" }',
        },
        {
          name: 'incompatible icon + hollow actor metadata',
          code: 'usecase-beta\n  actor U@{ icon: "user", type: hollow }',
        },
        {
          name: 'rectangular business use case conflict',
          code: 'usecase-beta\n  UC1[Rect]@{ business: true }',
        },
        { name: 'forbidden PlantUML package statement', code: 'usecase-beta\n  package Store' },
        { name: 'inline %% comment on actor line', code: 'usecase-beta\n  actor User %% note' },
        {
          name: 'CJK generated ID collision',
          code: 'usecase-beta\n  actor "客户"\n  actor "客服"',
        },
        {
          name: 'unresolved note target',
          code: 'usecase-beta\n  actor Customer\n  note for Unknown "hi"',
        },
        {
          name: 'JSON circle arrow disallowed',
          code: 'usecase-beta\n  Checkout\n  json Data@{ "a": 1 }\n  Checkout --o Data',
        },
      ];

      for (const tc of invalidDiagrams) {
        await captureParseError(tc.code);
        const rawLines = tc.code.replace(/\r\n?/g, '\n').split('\n');
        const scanned = scanUsecaseStructure(rawLines, tc.headerIdx ?? 0);
        expect(scanned.valid, `scanUsecaseStructure invalid: ${tc.name}`).toBe(false);
      }
    });
  });

  describe('4. Boundary Diagnostics (USECASE_BOUNDARY_SYNTAX)', () => {
    it('diagnoses unclosed systemBoundary (bare and past YAML frontmatter + comments) blaming exact opening line/col', async () => {
      const bare = ['usecase-beta', '  systemBoundary Store', '    Checkout'].join('\n');
      const errBare = await captureParseError(bare);
      expect(errBare.diagnostic?.code).toBe('USECASE_BOUNDARY_SYNTAX');
      expect(errBare.diagnostic?.line).toBe(2);
      expect(errBare.diagnostic?.column).toBe(3);

      const withFm = [
        '---',
        'title: Unclosed Boundary',
        '---',
        '%% Comment 1',
        '%% Comment 2',
        'usecase-beta',
        '    systemBoundary "Checkout Flow"',
        '      Pay',
      ].join('\n');
      const errFm = await captureParseError(withFm);
      expect(errFm.diagnostic?.code).toBe('USECASE_BOUNDARY_SYNTAX');
      expect(errFm.diagnostic?.line).toBe(7);
      expect(errFm.diagnostic?.column).toBe(5);
      expect(errFm.diagnostic?.hint).toContain('line 7');
    });

    it('diagnoses extra end, nested systemBoundary, and systemBoundary Store { (with verified Try:)', async () => {
      const extraEnd = ['usecase-beta', '  actor Customer', '  end'].join('\n');
      const errExtra = await captureParseError(extraEnd);
      expect(errExtra.diagnostic?.code).toBe('USECASE_BOUNDARY_SYNTAX');
      expect(errExtra.diagnostic?.line).toBe(3);
      expect(errExtra.diagnostic?.column).toBe(3);

      const nested = [
        'usecase-beta',
        '  systemBoundary Outer',
        '    systemBoundary Inner',
        '      Checkout',
        '    end',
        '  end',
      ].join('\n');
      const errNested = await captureParseError(nested);
      expect(errNested.diagnostic?.code).toBe('USECASE_BOUNDARY_SYNTAX');
      expect(errNested.diagnostic?.line).toBe(3);
      expect(errNested.diagnostic?.column).toBe(5);
      expect(errNested.diagnostic?.hint).toContain('line 2');

      const withBrace = ['usecase-beta', '  systemBoundary Store {', '    Checkout', '  end'].join(
        '\n'
      );
      const errBrace = await captureParseError(withBrace);
      expect(errBrace.diagnostic?.code).toBe('USECASE_BOUNDARY_SYNTAX');
      expect(errBrace.diagnostic?.line).toBe(2);
      expect(errBrace.diagnostic?.column).toBe(24);
      expect(errBrace.diagnostic?.suggestion).toBe('  systemBoundary Store');
      await applySuggestionAndParse(withBrace, 2, errBrace.diagnostic!.suggestion!);

      // Closing `}` instead of `end` must NOT emit a broken Try: (0% TRY_FAIL)
      const braceAndCloseBrace = [
        'usecase-beta',
        '  systemBoundary Store {',
        '    Checkout',
        '  }',
      ].join('\n');
      const errBraceClose = await captureParseError(braceAndCloseBrace);
      expect(errBraceClose.diagnostic?.code).toBe('USECASE_BOUNDARY_SYNTAX');
      expect(errBraceClose.diagnostic?.line).toBe(2);
      expect(errBraceClose.diagnostic?.column).toBe(24);
      expect(errBraceClose.diagnostic?.suggestion).toBeUndefined();
    });

    it('diagnoses all disallowed statements inside systemBoundary at exact raw (line, col)', async () => {
      const cases: { name: string; stmt: string; expectedCol: number; expectedHintPart: string }[] =
        [
          {
            name: 'relationship',
            stmt: '    Customer --> Checkout',
            expectedCol: 14,
            expectedHintPart: 'relationships are not allowed',
          },
          {
            name: 'inline actor relationship',
            stmt: '    actor Admin --> Checkout',
            expectedCol: 17,
            expectedHintPart: 'relationships are not allowed',
          },
          {
            name: 'note for',
            stmt: '    note for Checkout "Note"',
            expectedCol: 5,
            expectedHintPart: "'note' statements are not allowed",
          },
          {
            name: 'json declaration',
            stmt: '    json Payload@{ "a": 1 }',
            expectedCol: 5,
            expectedHintPart: "'json' statements are not allowed",
          },
          {
            name: 'direction LR',
            stmt: '    direction LR',
            expectedCol: 5,
            expectedHintPart: "'direction' statements are not allowed",
          },
          {
            name: 'style',
            stmt: '    style Checkout fill:#f9f',
            expectedCol: 5,
            expectedHintPart: "'style' statements are not allowed",
          },
          {
            name: 'classDef',
            stmt: '    classDef hi fill:#f9f',
            expectedCol: 5,
            expectedHintPart: "'classDef' statements are not allowed",
          },
          {
            name: 'class',
            stmt: '    class Checkout hi',
            expectedCol: 5,
            expectedHintPart: "'class' statements are not allowed",
          },
        ];

      for (const tc of cases) {
        const code = [
          'usecase-beta',
          '  actor Customer',
          '  systemBoundary Store',
          '    Checkout',
          tc.stmt,
          '  end',
        ].join('\n');
        const err = await captureParseError(code);
        expect(err.diagnostic?.code, tc.name).toBe('USECASE_BOUNDARY_SYNTAX');
        expect(err.diagnostic?.line, tc.name).toBe(5);
        expect(err.diagnostic?.column, tc.name).toBe(tc.expectedCol);
        expect(err.diagnostic?.hint, tc.name).toContain(tc.expectedHintPart);
      }
    });

    it('does not let EOF unclosed systemBoundary clobber earlier errors inside the boundary (unclosed quote, disallowed relationship, nested boundary)', async () => {
      const quoteInUnclosed = ['usecase-beta', '  systemBoundary Store', '    UC1("Checkout)'].join(
        '\n'
      );
      const errQuote = await captureParseError(quoteInUnclosed);
      expect(errQuote.diagnostic?.code).toBe('USECASE_DELIMITERS_OR_SEMANTIC_CONFLICT');
      expect(errQuote.diagnostic?.line).toBe(3);
      expect(errQuote.diagnostic?.column).toBe(9);
      // Still unclosed boundary after fixing line 3, so Try: must NOT be emitted (0% TRY_FAIL)
      expect(errQuote.diagnostic?.suggestion).toBeUndefined();

      const relInUnclosed = [
        'usecase-beta',
        '  actor Customer',
        '  systemBoundary Store',
        '    Checkout',
        '    Customer --> Checkout',
      ].join('\n');
      const errRel = await captureParseError(relInUnclosed);
      expect(errRel.diagnostic?.code).toBe('USECASE_BOUNDARY_SYNTAX');
      expect(errRel.diagnostic?.line).toBe(5);
      expect(errRel.diagnostic?.column).toBe(14);
      expect(errRel.diagnostic?.hint).toContain('relationships are not allowed');

      const nestedUnclosed = [
        'usecase-beta',
        '  systemBoundary Outer',
        '    systemBoundary Inner',
        '      Checkout',
      ].join('\n');
      const errNested = await captureParseError(nestedUnclosed);
      expect(errNested.diagnostic?.code).toBe('USECASE_BOUNDARY_SYNTAX');
      expect(errNested.diagnostic?.line).toBe(3);
      expect(errNested.diagnostic?.column).toBe(5);
      expect(errNested.diagnostic?.hint).toContain('nested');
    });
  });

  describe('5. Delimiters, JSON, Metadata, Include/Extend & Semantic Conflicts', () => {
    it('diagnoses all 9 unclosed delimiters blaming exact opening (line, col) with verified Try: where emitted', async () => {
      const cases: {
        name: string;
        code: string;
        line: number;
        col: number;
        expectedSug?: string;
      }[] = [
        {
          name: 'unclosed double quote "',
          code: 'usecase-beta\n  UC1("Checkout)',
          line: 2,
          col: 7,
          expectedSug: '  UC1("Checkout")',
        },
        {
          name: "unclosed single quote '",
          code: "usecase-beta\n  UC1('Checkout)",
          line: 2,
          col: 7,
          expectedSug: "  UC1('Checkout')",
        },
        {
          name: "apostrophe inside unquoted label (User's Order)",
          code: "usecase-beta\n  UC1(User's Order)",
          line: 2,
          col: 11,
          expectedSug: '  UC1("User\'s Order")',
        },
        {
          name: "apostrophe inside unquoted rectangular label [User's Order]",
          code: "usecase-beta\n  UC1[User's Order]",
          line: 2,
          col: 11,
          expectedSug: '  UC1["User\'s Order"]',
        },
        {
          name: "apostrophe inside unquoted actor label (User's Order)",
          code: "usecase-beta\n  actor U(User's Order)",
          line: 2,
          col: 15,
          expectedSug: '  actor U("User\'s Order")',
        },
        {
          name: 'unclosed markdown string "`',
          code: 'usecase-beta\n  UC1("`Checkout)',
          line: 2,
          col: 7,
          expectedSug: '  UC1("`Checkout`")',
        },
        {
          name: 'unclosed paren (',
          code: 'usecase-beta\n  UC1(Checkout',
          line: 2,
          col: 6,
          expectedSug: '  UC1(Checkout)',
        },
        {
          name: 'unclosed bracket [',
          code: 'usecase-beta\n  UC1[Checkout',
          line: 2,
          col: 6,
          expectedSug: '  UC1[Checkout]',
        },
        {
          name: 'unclosed metadata @{',
          code: 'usecase-beta\n  actor User@{ type: hollow',
          line: 2,
          col: 13,
          expectedSug: '  actor User@{ type: hollow }',
        },
        {
          name: 'unclosed stereotype <<',
          code: 'usecase-beta\n  actor User <<primary',
          line: 2,
          col: 14,
          expectedSug: '  actor User <<primary>>',
        },
        {
          name: 'unclosed json @{',
          code: 'usecase-beta\n  json Data@{ "a": 1',
          line: 2,
          col: 13,
          expectedSug: '  json Data@{ "a": 1 }',
        },
        {
          name: 'unclosed accDescr {',
          code: 'usecase-beta\n  accDescr {\n    Overview text',
          line: 2,
          col: 12,
        },
      ];

      for (const tc of cases) {
        const err = await captureParseError(tc.code);
        expect(err.diagnostic?.code, tc.name).toBe('USECASE_DELIMITERS_OR_SEMANTIC_CONFLICT');
        expect(err.diagnostic?.line, tc.name).toBe(tc.line);
        expect(err.diagnostic?.column, tc.name).toBe(tc.col);
        if (tc.expectedSug !== undefined) {
          expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
          await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
        } else {
          expect(err.diagnostic?.suggestion, tc.name).toBeUndefined();
        }
      }
    });

    it('diagnoses UsecaseJsonError (trailing comma, single quotes, unquoted keys, non-object root) with verified Try:', async () => {
      const fixableCases: {
        name: string;
        code: string;
        expectedHintPart: string;
        expectedSug: string;
      }[] = [
        {
          name: 'trailing comma single-line',
          code: 'usecase-beta\n  json Data@{ "name": "Store", }',
          expectedHintPart: 'trailing commas',
          expectedSug: '  json Data@{ "name": "Store" }',
        },
        {
          name: 'single quotes in JSON',
          code: "usecase-beta\n  json Data@{ 'name': 'Store' }",
          expectedHintPart: 'double quotes',
          expectedSug: '  json Data@{ "name": "Store" }',
        },
        {
          name: 'unquoted JSON object key',
          code: 'usecase-beta\n  json Data@{ name: "Store" }',
          expectedHintPart: 'wrapped in double quotes',
          expectedSug: '  json Data@{ "name": "Store" }',
        },
      ];

      for (const tc of fixableCases) {
        const err = await captureParseError(tc.code);
        expect(err.name, tc.name).toBe('UsecaseJsonError');
        expect(err.diagnostic?.code, tc.name).toBe('USECASE_DELIMITERS_OR_SEMANTIC_CONFLICT');
        expect(err.diagnostic?.line, tc.name).toBe(2);
        expect(err.diagnostic?.hint, tc.name).toContain(tc.expectedHintPart);
        expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
        await applySuggestionAndParse(tc.code, 2, err.diagnostic!.suggestion!);
      }

      // Multi-line trailing comma -> accurate hint, NO broken single-line Try:
      const multiLineComma = ['usecase-beta', '  json Data@{', '    "name": "Store",', '  }'].join(
        '\n'
      );
      const errMulti = await captureParseError(multiLineComma);
      expect(errMulti.name).toBe('UsecaseJsonError');
      expect(errMulti.diagnostic?.code).toBe('USECASE_DELIMITERS_OR_SEMANTIC_CONFLICT');
      expect(errMulti.diagnostic?.line).toBe(4);
      expect(errMulti.diagnostic?.hint).toContain('trailing commas');
      expect(errMulti.diagnostic?.suggestion).toBeUndefined();

      // Multi-line indented unquoted JSON key -> accurate hint + live-verified single-line Try:
      const multiLineUnquotedKey = [
        'usecase-beta',
        '  json Data@{',
        '    name: "Store"',
        '  }',
      ].join('\n');
      const errMultiKey = await captureParseError(multiLineUnquotedKey);
      expect(errMultiKey.name).toBe('UsecaseJsonError');
      expect(errMultiKey.diagnostic?.code).toBe('USECASE_DELIMITERS_OR_SEMANTIC_CONFLICT');
      expect(errMultiKey.diagnostic?.line).toBe(3);
      expect(errMultiKey.diagnostic?.hint).toContain('wrapped in double quotes');
      expect(errMultiKey.diagnostic?.suggestion).toBe('    "name": "Store"');
      await applySuggestionAndParse(multiLineUnquotedKey, 3, errMultiKey.diagnostic!.suggestion!);

      // Non-object root (`[1, 2]`) via UsecaseJsonError in buildErrorDiagnostic (past frontmatter)
      const nonObjCode = [
        '---',
        'title: Non-object JSON',
        '---',
        '%% comment',
        'usecase-beta',
        '  json Data@[1, 2]',
      ].join('\n');
      const nonObjDiag = buildErrorDiagnostic(
        new UsecaseJsonError('JSON value must have an object root', 2, 13),
        nonObjCode,
        { diagramType: 'usecase', cleanedText: 'usecase-beta\n  json Data@[1, 2]' }
      );
      expect(nonObjDiag.code).toBe('USECASE_DELIMITERS_OR_SEMANTIC_CONFLICT');
      expect(nonObjDiag.line).toBe(6);
      expect(nonObjDiag.column).toBe(13);
      expect(nonObjDiag.hint).toContain('JSON object');
    });

    it('diagnoses CJK generated-ID "__" collision advising explicit ASCII IDs at exact raw (line, col)', async () => {
      const code = ['usecase-beta', '  actor "客户"', '  actor "客服"'].join('\n');
      const err = await captureParseError(code);
      expect(err.diagnostic?.code).toBe('USECASE_DELIMITERS_OR_SEMANTIC_CONFLICT');
      expect(err.diagnostic?.line).toBe(3);
      // `usecase.visitor.ts:908-919` trims opening `"` so PlainString span starts on first inner char (`客` at col 10)
      expect(err.diagnostic?.column).toBe(10);
      expect(err.diagnostic?.hint).toContain("'__'");
      expect(err.diagnostic?.hint).toContain('explicit ASCII IDs');
    });

    it('diagnoses unresolved note, class, style, and metadata targets with typo fuzzy Try: (and omits suggestion when unknown)', async () => {
      const noteTypo = ['usecase-beta', '  actor Customer', '  note for Custmer "Important"'].join(
        '\n'
      );
      const errNote = await captureParseError(noteTypo);
      expect(errNote.diagnostic?.code).toBe('USECASE_DELIMITERS_OR_SEMANTIC_CONFLICT');
      expect(errNote.diagnostic?.line).toBe(3);
      expect(errNote.diagnostic?.column).toBe(12);
      expect(errNote.diagnostic?.suggestion).toBe('  note for Customer "Important"');
      await applySuggestionAndParse(noteTypo, 3, errNote.diagnostic!.suggestion!);

      const classTypo = [
        'usecase-beta',
        '  Checkout("Checkout")',
        '  classDef hi fill:#ff0',
        '  class Checkot hi',
      ].join('\n');
      const errClass = await captureParseError(classTypo);
      expect(errClass.diagnostic?.code).toBe('USECASE_DELIMITERS_OR_SEMANTIC_CONFLICT');
      expect(errClass.diagnostic?.line).toBe(4);
      expect(errClass.diagnostic?.column).toBe(9);
      expect(errClass.diagnostic?.suggestion).toBe('  class Checkout hi');
      await applySuggestionAndParse(classTypo, 4, errClass.diagnostic!.suggestion!);

      const styleTypo = [
        'usecase-beta',
        '  Checkout("Checkout")',
        '  style Checkot fill:#f9f',
      ].join('\n');
      const errStyle = await captureParseError(styleTypo);
      expect(errStyle.diagnostic?.code).toBe('USECASE_DELIMITERS_OR_SEMANTIC_CONFLICT');
      expect(errStyle.diagnostic?.line).toBe(3);
      expect(errStyle.diagnostic?.column).toBe(9);
      expect(errStyle.diagnostic?.suggestion).toBe('  style Checkout fill:#f9f');
      await applySuggestionAndParse(styleTypo, 3, errStyle.diagnostic!.suggestion!);

      const metaTypo = ['usecase-beta', '  actor Customer', '  Custmer@{ type: hollow }'].join(
        '\n'
      );
      const errMeta = await captureParseError(metaTypo);
      expect(errMeta.diagnostic?.code).toBe('USECASE_METADATA_SYNTAX');
      expect(errMeta.diagnostic?.line).toBe(3);
      expect(errMeta.diagnostic?.column).toBe(3);
      expect(errMeta.diagnostic?.suggestion).toBe('  Customer@{ type: hollow }');
      await applySuggestionAndParse(metaTypo, 3, errMeta.diagnostic!.suggestion!);

      // Completely unknown target omits suggestion
      const unknownTarget = ['usecase-beta', '  actor Customer', '  note for ZZZ "Hi"'].join('\n');
      const errUnknown = await captureParseError(unknownTarget);
      expect(errUnknown.diagnostic?.code).toBe('USECASE_DELIMITERS_OR_SEMANTIC_CONFLICT');
      expect(errUnknown.diagnostic?.suggestion).toBeUndefined();
    });

    it('diagnoses include/extend with actor endpoint (USECASE_INCLUDE_EXTEND_SYNTAX) and invalid/incompatible metadata (USECASE_METADATA_SYNTAX)', async () => {
      const incActor = [
        'usecase-beta',
        '  actor Customer',
        '  Checkout("Checkout")',
        '  Customer ..> : include Checkout',
      ].join('\n');
      const errInc = await captureParseError(incActor);
      expect(errInc.diagnostic?.code).toBe('USECASE_INCLUDE_EXTEND_SYNTAX');
      expect(errInc.diagnostic?.line).toBe(4);
      expect(errInc.diagnostic?.column).toBe(12);

      const extActor = [
        'usecase-beta',
        '  actor Customer',
        '  Checkout("Checkout")',
        '  Checkout ..> : extend Customer',
      ].join('\n');
      const errExt = await captureParseError(extActor);
      expect(errExt.diagnostic?.code).toBe('USECASE_INCLUDE_EXTEND_SYNTAX');
      expect(errExt.diagnostic?.line).toBe(4);
      expect(errExt.diagnostic?.column).toBe(12);

      const metaCases: { name: string; code: string; line: number; col: number }[] = [
        {
          name: 'invalid actor metadata property fillColor',
          code: 'usecase-beta\n  actor U@{ fillColor: "#fff" }',
          line: 2,
          col: 13,
        },
        {
          name: 'incompatible icon + hollow actor metadata',
          code: 'usecase-beta\n  actor U@{ icon: "user", type: hollow }',
          line: 2,
          col: 9,
        },
        {
          name: 'business actor with awesome geometry',
          code: 'usecase-beta\n  actor U@{ type: awesome, business: true }',
          line: 2,
          col: 9,
        },
        {
          name: 'rectangular business use case',
          code: 'usecase-beta\n  UC1[Rect]@{ business: true }',
          line: 2,
          col: 3,
        },
      ];

      for (const tc of metaCases) {
        const err = await captureParseError(tc.code);
        expect(err.diagnostic?.code, tc.name).toBe('USECASE_METADATA_SYNTAX');
        expect(err.diagnostic?.line, tc.name).toBe(tc.line);
        expect(err.diagnostic?.column, tc.name).toBe(tc.col);
      }
    });
  });

  describe('6. Zero-FP CJK Check & 40KB+ / 20K-Line O(N) Stress Probes (< 150ms)', () => {
    it('parses rich valid CJK usecase-beta diagrams cleanly with zero false positives', async () => {
      const cjkCode = [
        '---',
        'title: 电商结账架构（2026）',
        '---',
        '%% 中文注释：用例与边界（全角：测试，分号；）',
        'usecase-beta',
        '  direction LR',
        '  accTitle: 结账系统：核心路径（2026）',
        '  accDescr {',
        '    描述：支持多种支付方式，含风控校验；',
        '  }',
        '  actor Customer("客户：VIP（企业）") <<外部：角色>>',
        '  actor Gateway("支付网关")@{ type: hollow }',
        '  systemBoundary Store["电商平台：核心交易（v2）"]@{ type: package }',
        '    UC1("结账：提交订单（含税）")',
        '    UC2("支付：扣款，回调")',
        '    UC3[风控：反欺诈审核]',
        '  end',
        '  json OrderPayload@{ "状态": "已支付：成功（2026）；", "金额": 199 }',
        '  Customer -- "发起：结账（同步）" --> UC1',
        '  UC1 ..> : include UC2',
        '  UC3 ..> : extend UC2',
        '  UC2 --> Gateway',
        '  UC2 --> OrderPayload',
        '  note for UC1 备注：订单提交后需实时锁定库存（15分钟）；',
        '  style UC1 fill:#e8f4fd,stroke:#1976d2;',
      ].join('\n');

      await expect(mermaidAPI.parse(cjkCode)).resolves.toBeTruthy();
      const scanned = scanUsecaseStructure(cjkCode.split('\n'), 4);
      expect(scanned.valid).toBe(true);
      expect(scanned.firstError).toBeUndefined();
      expect(scanned.actors.size).toBe(2);
      expect(scanned.useCases.size).toBe(3);
      expect(scanned.boundaries.size).toBe(1);
      expect(scanned.jsonNodes.size).toBe(1);
    });

    it('completes 45KB unclosed delimiters, 20K-line floods, 2000-line valid scan, and 400KB header tail well under 150ms each', () => {
      const unclosedDouble45k = `usecase-beta\n  UC1("${'a'.repeat(45_000)}`;
      const unclosedMarkdown45k = `usecase-beta\n  UC1("\`${'a'.repeat(45_000)}`;
      const parenLines20k = `usecase-beta\n${'(\n'.repeat(20_000)}`;
      const boundaryLines20k = `usecase-beta\n${'systemBoundary A\n'.repeat(20_000)}`;
      const headerTail400k = `usecase-beta : ${'a'.repeat(400_000)}`;

      const validLines2k = ['usecase-beta', '  actor Customer'];
      for (let i = 0; i < 2_000; i++) {
        validLines2k.push(`  UC${i}("Use Case ${i}")`);
      }

      // 1. 45KB unclosed `"`
      const tDouble0 = performance.now();
      const diagDouble = buildErrorDiagnostic(
        new Error('Error lexing usecase diagram: unexpected character at line 2, column 7 [19,20)'),
        unclosedDouble45k,
        { diagramType: 'usecase' }
      );
      const doubleMs = performance.now() - tDouble0;
      expect(diagDouble.code).toBe('USECASE_DELIMITERS_OR_SEMANTIC_CONFLICT');
      expect(diagDouble.line).toBe(2);
      expect(doubleMs, `45KB unclosed " took ${doubleMs.toFixed(1)}ms`).toBeLessThan(150);

      // 2. 45KB unclosed `` "` ``
      const tMd0 = performance.now();
      const diagMd = buildErrorDiagnostic(
        new Error('Error parsing usecase diagram: unexpected token at line 2, column 7 [19,21)'),
        unclosedMarkdown45k,
        { diagramType: 'usecase' }
      );
      const mdMs = performance.now() - tMd0;
      expect(diagMd.code).toBe('USECASE_DELIMITERS_OR_SEMANTIC_CONFLICT');
      expect(diagMd.line).toBe(2);
      expect(mdMs, `45KB unclosed "\` took ${mdMs.toFixed(1)}ms`).toBeLessThan(150);

      // 3a. 20K-line `(\n` flood via scanUsecaseStructure
      const tScanParen0 = performance.now();
      const scanParen = scanUsecaseStructure(parenLines20k.split('\n'), 0);
      const scanParenMs = performance.now() - tScanParen0;
      expect(scanParen.valid).toBe(false);
      expect(
        scanParenMs,
        `scanUsecaseStructure 20K (\\n took ${scanParenMs.toFixed(1)}ms`
      ).toBeLessThan(150);

      // 3b. 20K-line `(\n` flood via buildErrorDiagnostic
      const tDiagParen0 = performance.now();
      const diagParen = buildErrorDiagnostic(
        new Error('Error parsing usecase diagram: unexpected token at line 2, column 1 [13,14)'),
        parenLines20k,
        { diagramType: 'usecase' }
      );
      const diagParenMs = performance.now() - tDiagParen0;
      expect(diagParen.line).toBe(2);
      expect(
        diagParenMs,
        `buildErrorDiagnostic 20K (\\n took ${diagParenMs.toFixed(1)}ms`
      ).toBeLessThan(150);

      // 4. 20K-line `systemBoundary A\n` flood
      const tBd0 = performance.now();
      const diagBd = buildErrorDiagnostic(
        new Error('Error parsing usecase diagram: unexpected token at line 3, column 1 [30,44)'),
        boundaryLines20k,
        { diagramType: 'usecase' }
      );
      const bdMs = performance.now() - tBd0;
      expect(diagBd.code).toBe('USECASE_BOUNDARY_SYNTAX');
      expect(diagBd.line).toBe(3);
      expect(bdMs, `20K systemBoundary A\\n took ${bdMs.toFixed(1)}ms`).toBeLessThan(150);

      // 5. 2,000-line valid usecase-beta diagram
      const tValid2k0 = performance.now();
      const scanned2k = scanUsecaseStructure(validLines2k, 0);
      const valid2kMs = performance.now() - tValid2k0;
      expect(scanned2k.valid).toBe(true);
      expect(scanned2k.useCases.size).toBe(2_000);
      expect(
        valid2kMs,
        `2000-line valid scanUsecaseStructure took ${valid2kMs.toFixed(1)}ms`
      ).toBeLessThan(150);

      // 6. 400KB `usecase-beta : ` header tail
      const tHdr400k0 = performance.now();
      const diagHdr400k = buildErrorDiagnostic(
        new Error('Error parsing usecase diagram: unexpected token at line 1, column 14 [13,14)'),
        headerTail400k,
        { diagramType: 'usecase' }
      );
      const hdr400kMs = performance.now() - tHdr400k0;
      expect(diagHdr400k.code).toBe('USECASE_HEADER_SYNTAX');
      expect(diagHdr400k.line).toBe(1);
      expect(diagHdr400k.column).toBe(14);
      expect(diagHdr400k.suggestion).toBeUndefined();
      expect(hdr400kMs, `400KB usecase-beta : tail took ${hdr400kMs.toFixed(1)}ms`).toBeLessThan(
        150
      );
    });
  });

  describe('7. Round-1 Audit Regressions (CWE-1333 ReDoS, Stereotype, Metadata Comma, Position Spoofing)', () => {
    it('completes 100KB whitespace-flood UsecaseJsonError message well under 150ms (P0 CWE-1333)', () => {
      const floodErr: Error & { line?: number; column?: number } = new Error(
        `Invalid JSON: ${' '.repeat(100_000)}!`
      );
      floodErr.name = 'UsecaseJsonError';
      floodErr.line = 2;
      floodErr.column = 14;

      const t0 = performance.now();
      const diag = buildErrorDiagnostic(floodErr, 'usecase-beta\n  json Data@{ bad }', {
        diagramType: 'usecase',
      });
      const elapsedMs = performance.now() - t0;

      expect(diag.code).toBe('USECASE_DELIMITERS_OR_SEMANTIC_CONFLICT');
      expect(diag.line).toBe(2);
      expect(diag.column).toBe(14);
      expect(
        elapsedMs,
        `100KB whitespace-flood UsecaseJsonError took ${elapsedMs.toFixed(1)}ms`
      ).toBeLessThan(150);
    });

    it('rejects closed whitespace-only stereotype <<   >> without false unclosed-stereotype hint, while still catching genuinely unclosed <<Core', async () => {
      const emptyStereo = 'usecase-beta\n  actor Customer <<   >>';
      const errEmpty = await captureParseError(emptyStereo);
      const scannedEmpty = scanUsecaseStructure(emptyStereo.split('\n'), 0);
      expect(scannedEmpty.valid).toBe(false);
      expect(scannedEmpty.firstUnclosedDelimiter).toBeUndefined();
      expect((errEmpty.diagnostic?.hint ?? '').toLowerCase()).not.toContain('unclosed stereotype');

      const unclosedStereo = 'usecase-beta\n  actor Customer <<Core';
      const errUnclosed = await captureParseError(unclosedStereo);
      expect(errUnclosed.diagnostic?.code).toBe('USECASE_DELIMITERS_OR_SEMANTIC_CONFLICT');
      expect(errUnclosed.diagnostic?.line).toBe(2);
      expect(errUnclosed.diagnostic?.column).toBe(18);
      expect(errUnclosed.diagnostic?.hint).toContain('unclosed stereotype');
      expect(errUnclosed.diagnostic?.suggestion).toBe('  actor Customer <<Core>>');
      await applySuggestionAndParse(unclosedStereo, 2, errUnclosed.diagnostic!.suggestion!);
    });

    it('maintains live-parity for newline-before-comma in metadata (invalid) vs inline trailing comma (valid)', async () => {
      const newlineBeforeComma = [
        'usecase-beta',
        '  actor A@{',
        '    type: hollow',
        '    ,',
        '  }',
      ].join('\n');
      await captureParseError(newlineBeforeComma);
      const scannedBad = scanUsecaseStructure(newlineBeforeComma.split('\n'), 0);
      expect(scannedBad.valid).toBe(false);

      const inlineTrailingComma = ['usecase-beta', '  actor A@{', '    type: hollow,', '  }'].join(
        '\n'
      );
      await expect(mermaidAPI.parse(inlineTrailingComma)).resolves.toBeTruthy();
      const scannedGood = scanUsecaseStructure(inlineTrailingComma.split('\n'), 0);
      expect(scannedGood.valid).toBe(true);
    });

    it('resists extractParserPosition 2c spoofing in metadata keys (bare & past frontmatter+comment) and anchors (label "...") conflicts on offending line', async () => {
      const spoofBare = 'usecase-beta\n  actor Customer@{ "at line 99, column 99 [0,1)": true }';
      const errBare = await captureParseError(spoofBare);
      // `usecase.visitor.ts:908-919` trims opening `"` on PlainString so real span starts on `a` at col 21
      expect(errBare.message).toMatch(/at line 2, column 21 \[\d+,\d+\)$/);
      expect(errBare.diagnostic?.code).toBe('USECASE_METADATA_SYNTAX');
      expect(errBare.diagnostic?.line).toBe(2);
      expect(errBare.diagnostic?.column).toBe(21);

      const spoofWithFm = [
        '---',
        'title: Spoof Guard',
        '---',
        '%% comment line',
        'usecase-beta',
        '  actor Customer@{ "at line 99, column 99 [0,1)": true }',
      ].join('\n');
      const errFm = await captureParseError(spoofWithFm);
      expect(errFm.message).toMatch(/at line 2, column 21 \[\d+,\d+\)$/);
      expect(errFm.diagnostic?.code).toBe('USECASE_METADATA_SYNTAX');
      expect(errFm.diagnostic?.line).toBe(6);
      expect(errFm.diagnostic?.column).toBe(21);

      const labelConflictWithFm = [
        '---',
        'title: Label Conflict',
        '---',
        '%% comment line',
        'usecase-beta',
        '  actor "A-B"',
        '  actor "A B"',
      ].join('\n');
      const errConflict = await captureParseError(labelConflictWithFm);
      expect(errConflict.message).toContain('(label "A B"); previous declaration at line 2,');
      expect(errConflict.diagnostic?.code).toBe('USECASE_DELIMITERS_OR_SEMANTIC_CONFLICT');
      expect(errConflict.diagnostic?.line).toBe(7);
      expect(errConflict.diagnostic?.column).toBe(10);
    });
  });

  describe('PR #2AA-2 Step 2: Top-8 Use Case Body Syntax, 7-Safe-Zone CJK Full-Width & Adversarial Stress Suite', () => {
    describe('8. USECASE_PLANTUML_SYNTAX (Containers, Directives, Aliases, :Actor:, Directional Arrows & Notes)', () => {
      it('diagnoses PlantUML containers (package/rectangle/boundary) and directives (skinparam/allowmixing/newpage)', async () => {
        const cases: { name: string; code: string }[] = [
          {
            name: 'package container',
            code: ['usecase-beta', '  package "Auth" {', '    Login', '  }'].join('\n'),
          },
          {
            name: 'rectangle container',
            code: ['usecase-beta', '  rectangle "Auth" {', '    Login', '  }'].join('\n'),
          },
          {
            name: 'boundary container',
            code: ['usecase-beta', '  boundary "Auth" {', '    Login', '  }'].join('\n'),
          },
          {
            name: 'skinparam directive',
            code: 'usecase-beta\n  skinparam backgroundColor #fff\n  actor Customer',
          },
          {
            name: 'allowmixing directive',
            code: 'usecase-beta\n  allowmixing\n  actor Customer',
          },
          {
            name: 'newpage directive',
            code: 'usecase-beta\n  newpage\n  actor Customer',
          },
        ];

        for (const tc of cases) {
          const err = await captureParseError(tc.code);
          expect(err.diagnostic?.code, tc.name).toBe('USECASE_PLANTUML_SYNTAX');
          expect(err.diagnostic?.line, tc.name).toBe(2);
          expect(err.diagnostic?.column, tc.name).toBe(3);
          expect(err.diagnostic?.suggestion, tc.name).toBeUndefined();
        }
      });

      it('diagnoses PlantUML usecase/actor aliases, :Actor:, direction keywords, directional arrows, and notes with 100% live-verified Try:', async () => {
        const cases: {
          name: string;
          code: string;
          line: number;
          col: number;
          expectedSug: string;
        }[] = [
          {
            name: 'usecase "Login" as UC1',
            code: 'usecase-beta\n  usecase "Login" as UC1',
            line: 2,
            col: 3,
            expectedSug: '  UC1("Login")',
          },
          {
            name: 'usecase (Login) as UC1',
            code: 'usecase-beta\n  usecase (Login) as UC1',
            line: 2,
            col: 3,
            expectedSug: '  UC1("Login")',
          },
          {
            name: 'actor User as U1',
            code: 'usecase-beta\n  actor User as U1',
            line: 2,
            col: 14,
            expectedSug: '  actor U1("User")',
          },
          {
            name: 'actor "Customer" as C1',
            code: 'usecase-beta\n  actor "Customer" as C1',
            line: 2,
            col: 20,
            expectedSug: '  actor C1("Customer")',
          },
          {
            name: ':Customer: standalone actor',
            code: 'usecase-beta\n  :Customer:',
            line: 2,
            col: 3,
            expectedSug: '  actor Customer',
          },
          {
            name: ':Customer: --> Checkout inline actor',
            code: 'usecase-beta\n  :Customer: --> Checkout',
            line: 2,
            col: 3,
            expectedSug: '  actor Customer --> Checkout',
          },
          {
            name: 'left to right direction',
            code: 'usecase-beta\n  left to right direction\n  actor Customer',
            line: 2,
            col: 3,
            expectedSug: '  direction LR',
          },
          {
            name: 'top to bottom direction',
            code: 'usecase-beta\n  top to bottom direction\n  actor Customer',
            line: 2,
            col: 3,
            expectedSug: '  direction TB',
          },
          {
            name: 'directional arrow -right->',
            code: 'usecase-beta\n  A -right-> B',
            line: 2,
            col: 5,
            expectedSug: '  A --> B',
          },
          {
            name: 'directional arrow -left->',
            code: 'usecase-beta\n  A -left-> B',
            line: 2,
            col: 5,
            expectedSug: '  A --> B',
          },
          {
            name: 'directional arrow -up->',
            code: 'usecase-beta\n  A -up-> B',
            line: 2,
            col: 5,
            expectedSug: '  A --> B',
          },
          {
            name: 'directional arrow -down->',
            code: 'usecase-beta\n  A -down-> B',
            line: 2,
            col: 5,
            expectedSug: '  A --> B',
          },
          {
            name: 'directional arrow -r->',
            code: 'usecase-beta\n  A -r-> B',
            line: 2,
            col: 5,
            expectedSug: '  A --> B',
          },
          {
            name: 'note left of Login : text',
            code: 'usecase-beta\n  Login("Login")\n  note left of Login : Check MFA',
            line: 3,
            col: 8,
            expectedSug: '  note for Login "Check MFA"',
          },
          {
            name: 'note right of Login "text"',
            code: 'usecase-beta\n  Login("Login")\n  note right of Login "Must verify"',
            line: 3,
            col: 8,
            expectedSug: '  note for Login "Must verify"',
          },
          {
            name: 'note top of Login : text',
            code: 'usecase-beta\n  Login("Login")\n  note top of Login : Audit trail',
            line: 3,
            col: 8,
            expectedSug: '  note for Login "Audit trail"',
          },
        ];

        for (const tc of cases) {
          const err = await captureParseError(tc.code);
          expect(err.diagnostic?.code, tc.name).toBe('USECASE_PLANTUML_SYNTAX');
          expect(err.diagnostic?.line, tc.name).toBe(tc.line);
          expect(err.diagnostic?.column, tc.name).toBe(tc.col);
          expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
          await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
        }
      });
    });

    describe('9. USECASE_INCLUDE_EXTEND_SYNTAX (Flagship #3, PlantUML Suffix, Dashed Pipe, Missing Colon, Extra Angles/Dots)', () => {
      it('diagnoses Flagship #3 (Checkout ..> Payment : <<include>>) at exact line 7, col 14 with live-verified Try:', async () => {
        const flagship3 = [
          'usecase-beta',
          'direction LR',
          'actor Customer',
          'Customer --> Checkout',
          'Checkout("Checkout")',
          'Payment("Payment")',
          'Checkout ..> Payment : <<include>>',
        ].join('\n');

        const err = await captureParseError(flagship3);
        expect(err.diagnostic?.code).toBe('USECASE_INCLUDE_EXTEND_SYNTAX');
        expect(err.diagnostic?.line).toBe(7);
        expect(err.diagnostic?.column).toBe(14);
        expect(err.diagnostic?.suggestion).toBe('Checkout ..> : include Payment');
        await applySuggestionAndParse(flagship3, 7, err.diagnostic!.suggestion!);
      });

      it('diagnoses PlantUML suffixes, Flowchart dashed pipes, missing colon, extra angle brackets, and extra dots with 100% live-verified Try:', async () => {
        const cases: { name: string; lineText: string; col: number; expectedSug: string }[] = [
          {
            name: 'trailing : include',
            lineText: '  Checkout ..> Payment : include',
            col: 16,
            expectedSug: '  Checkout ..> : include Payment',
          },
          {
            name: 'trailing : extend',
            lineText: '  Checkout ..> Payment : extend',
            col: 16,
            expectedSug: '  Checkout ..> : extend Payment',
          },
          {
            name: 'trailing : <<extend>>',
            lineText: '  Checkout ..> Payment : <<extend>>',
            col: 16,
            expectedSug: '  Checkout ..> : extend Payment',
          },
          {
            name: 'Flowchart dashed pipe -.->|include|',
            lineText: '  Checkout -.->|include| Payment',
            col: 12,
            expectedSug: '  Checkout ..> : include Payment',
          },
          {
            name: 'Flowchart dashed pipe -.->|<<extend>>|',
            lineText: '  Checkout -.->|<<extend>>| Payment',
            col: 12,
            expectedSug: '  Checkout ..> : extend Payment',
          },
          {
            name: 'missing colon ..> include',
            lineText: '  Checkout ..> include Payment',
            col: 16,
            expectedSug: '  Checkout ..> : include Payment',
          },
          {
            name: 'missing colon ..> extend',
            lineText: '  Checkout ..> extend Payment',
            col: 16,
            expectedSug: '  Checkout ..> : extend Payment',
          },
          {
            name: 'extra angle brackets ..> : <<include>>',
            lineText: '  Checkout ..> : <<include>> Payment',
            col: 18,
            expectedSug: '  Checkout ..> : include Payment',
          },
          {
            name: 'extra dots ...> : include',
            lineText: '  Checkout ...> : include Payment',
            col: 12,
            expectedSug: '  Checkout ..> : include Payment',
          },
        ];

        for (const tc of cases) {
          const code = [
            'usecase-beta',
            '  Checkout("Checkout")',
            '  Payment("Payment")',
            tc.lineText,
          ].join('\n');
          const err = await captureParseError(code);
          expect(err.diagnostic?.code, tc.name).toBe('USECASE_INCLUDE_EXTEND_SYNTAX');
          expect(err.diagnostic?.line, tc.name).toBe(4);
          expect(err.diagnostic?.column, tc.name).toBe(tc.col);
          expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
          await applySuggestionAndParse(code, 4, err.diagnostic!.suggestion!);
        }
      });
    });

    describe('10. USECASE_ARROW_SYNTAX (Flagship #4, Pipe Labels, Single-Dash, Unsupported, Over-Long, Chained & Multi-Actor)', () => {
      it('diagnoses Flagship #4 (Customer -->|places order| Checkout) at exact line 5, col 13 with live-verified Try:', async () => {
        const flagship4 = [
          'usecase-beta',
          'direction LR',
          'actor Customer',
          'Checkout("Checkout")',
          'Customer -->|places order| Checkout',
        ].join('\n');

        const err = await captureParseError(flagship4);
        expect(err.diagnostic?.code).toBe('USECASE_ARROW_SYNTAX');
        expect(err.diagnostic?.line).toBe(5);
        expect(err.diagnostic?.column).toBe(13);
        expect(err.diagnostic?.suggestion).toBe('Customer -- "places order" --> Checkout');
        await applySuggestionAndParse(flagship4, 5, err.diagnostic!.suggestion!);
      });

      it('diagnoses Flowchart pipe labels, single-dash, unsupported, and over-long labeled arrows with 100% live-verified Try: (while keeping valid ---> zero-FP)', async () => {
        // Confirm valid long unlabeled solid arrow `A ---> B` (`ForwardSolid = /--+>/`) and valid
        // `--|places order|-->` (`|` is valid `CssPunctuation` / `LabelText`) parse cleanly (zero FP)
        for (const validArrowCode of [
          'usecase-beta\n  A ---> B',
          'usecase-beta\n  actor Customer\n  Customer --|places order|--> Checkout',
        ]) {
          await expect(mermaidAPI.parse(validArrowCode), validArrowCode).resolves.toBeTruthy();
          expect(scanUsecaseStructure(validArrowCode.split('\n'), 0).valid, validArrowCode).toBe(
            true
          );
        }

        const cases: {
          name: string;
          code: string;
          line: number;
          col: number;
          expectedSug: string;
        }[] = [
          {
            name: 'triple-dash mid-pipe ---|places order|-->',
            code: 'usecase-beta\n  actor Customer\n  Customer ---|places order|--> Checkout',
            line: 3,
            col: 15,
            expectedSug: '  Customer -- "places order" --> Checkout',
          },
          {
            name: 'backward pipe <--|places order|',
            code: 'usecase-beta\n  actor Customer\n  Customer <--|places order| Checkout',
            line: 3,
            col: 15,
            expectedSug: '  Customer <-- "places order" -- Checkout',
          },
          {
            name: 'circle pipe --o|monitors|',
            code: 'usecase-beta\n  actor Customer\n  Customer --o|monitors| Status',
            line: 3,
            col: 15,
            expectedSug: '  Customer -- "monitors" --o Status',
          },
          {
            name: 'cross pipe --x|cancels|',
            code: 'usecase-beta\n  actor Customer\n  Customer --x|cancels| Order',
            line: 3,
            col: 15,
            expectedSug: '  Customer -- "cancels" --x Order',
          },
          {
            name: 'single-dash ->',
            code: 'usecase-beta\n  A -> B',
            line: 2,
            col: 5,
            expectedSug: '  A --> B',
          },
          {
            name: 'single-dash <-',
            code: 'usecase-beta\n  A <- B',
            line: 2,
            col: 5,
            expectedSug: '  A <-- B',
          },
          {
            name: 'unsupported dashed -.->',
            code: 'usecase-beta\n  A -.-> B',
            line: 2,
            col: 5,
            expectedSug: '  A --> B',
          },
          {
            name: 'unsupported thick ==>',
            code: 'usecase-beta\n  A ==> B',
            line: 2,
            col: 5,
            expectedSug: '  A --> B',
          },
          {
            name: 'unsupported bidirectional <-->',
            code: 'usecase-beta\n  A <--> B',
            line: 2,
            col: 5,
            expectedSug: '  A --> B',
          },
          {
            name: 'over-long forward circle ---o',
            code: 'usecase-beta\n  A ---o B',
            line: 2,
            col: 5,
            expectedSug: '  A --o B',
          },
          {
            name: 'over-long forward cross ---x',
            code: 'usecase-beta\n  A ---x B',
            line: 2,
            col: 5,
            expectedSug: '  A --x B',
          },
          {
            name: 'over-long backward circle o---',
            code: 'usecase-beta\n  A o--- B',
            line: 2,
            col: 5,
            expectedSug: '  A o-- B',
          },
          {
            name: 'over-long backward cross x---',
            code: 'usecase-beta\n  A x--- B',
            line: 2,
            col: 5,
            expectedSug: '  A x-- B',
          },
          {
            name: 'over-long generalization ---|>',
            code: 'usecase-beta\n  A ---|> B',
            line: 2,
            col: 5,
            expectedSug: '  A --|> B',
          },
          {
            name: 'over-long labeled forward --- "label" -->',
            code: 'usecase-beta\n  A --- "label" --> B',
            line: 2,
            col: 5,
            expectedSug: '  A -- "label" --> B',
          },
          {
            name: 'over-long labeled backward <--- "label" --',
            code: 'usecase-beta\n  A <--- "label" -- B',
            line: 2,
            col: 5,
            expectedSug: '  A <-- "label" -- B',
          },
        ];

        for (const tc of cases) {
          const err = await captureParseError(tc.code);
          expect(err.diagnostic?.code, tc.name).toBe('USECASE_ARROW_SYNTAX');
          expect(err.diagnostic?.line, tc.name).toBe(tc.line);
          expect(err.diagnostic?.column, tc.name).toBe(tc.col);
          expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
          await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
        }
      });

      it('diagnoses chained relationships (A --> B --> C) and multi-actor inline relationships (actor A, B --> C) at exact col with no single-line Try:', async () => {
        const chained = 'usecase-beta\n  A --> B --> C';
        const errChained = await captureParseError(chained);
        expect(errChained.diagnostic?.code).toBe('USECASE_ARROW_SYNTAX');
        expect(errChained.diagnostic?.line).toBe(2);
        expect(errChained.diagnostic?.column).toBe(11);
        expect(errChained.diagnostic?.suggestion).toBeUndefined();

        const multiActor = 'usecase-beta\n  actor A, B --> C';
        const errMulti = await captureParseError(multiActor);
        expect(errMulti.diagnostic?.code).toBe('USECASE_ARROW_SYNTAX');
        expect(errMulti.diagnostic?.line).toBe(2);
        expect(errMulti.diagnostic?.column).toBe(14);
        expect(errMulti.diagnostic?.suggestion).toBeUndefined();
      });
    });

    describe('11. USECASE_METADATA_SYNTAX & USECASE_BOUNDARY_SYNTAX (Suffix Order, = Inside @{...}, Missing Boundary ID)', () => {
      it('diagnoses wrong suffix order and = inside single-line & multiline @{ ... } with 100% live-verified Try: (and omits Try: when bare ID triggers isMetadataAssignment)', async () => {
        const cases: {
          name: string;
          code: string;
          line: number;
          col: number;
          expectedSug: string;
        }[] = [
          {
            name: 'labeled usecase stereotype before metadata',
            code: 'usecase-beta\n  Login("Login") <<Core>>@{ business: true }',
            line: 2,
            col: 26,
            expectedSug: '  Login("Login")@{ business: true } <<Core>>',
          },
          {
            name: 'actor stereotype before metadata',
            code: 'usecase-beta\n  actor U <<Core>>@{ type: hollow }',
            line: 2,
            col: 19,
            expectedSug: '  actor U@{ type: hollow } <<Core>>',
          },
          {
            name: 'labeled usecase class suffix before metadata',
            code: 'usecase-beta\n  classDef cls fill:#eef\n  Login("Login"):::cls@{ business: true }',
            line: 3,
            col: 23,
            expectedSug: '  Login("Login")@{ business: true }:::cls',
          },
          {
            name: 'systemBoundary class suffix before metadata',
            code: [
              'usecase-beta',
              '  classDef cls fill:#eef',
              '  systemBoundary A:::cls@{ type: package }',
              '    UC1',
              '  end',
            ].join('\n'),
            line: 3,
            col: 25,
            expectedSug: '  systemBoundary A@{ type: package }:::cls',
          },
          {
            name: 'class suffix before stereotype',
            code: 'usecase-beta\n  classDef cls fill:#eef\n  Login:::cls <<Core>>',
            line: 3,
            col: 15,
            expectedSug: '  Login <<Core>>:::cls',
          },
          {
            name: 'single-line = inside @{ ... }',
            code: 'usecase-beta\n  actor U@{ type = hollow }',
            line: 2,
            col: 18,
            expectedSug: '  actor U@{ type : hollow }',
          },
          {
            name: 'multiline = inside @{ ... }',
            code: ['usecase-beta', '  actor U@{', '    type = hollow', '  }'].join('\n'),
            line: 3,
            col: 10,
            expectedSug: '    type: hollow',
          },
        ];

        for (const tc of cases) {
          const err = await captureParseError(tc.code);
          expect(err.diagnostic?.code, tc.name).toBe('USECASE_METADATA_SYNTAX');
          expect(err.diagnostic?.line, tc.name).toBe(tc.line);
          expect(err.diagnostic?.column, tc.name).toBe(tc.col);
          expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
          await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
        }

        // Bare top-level `Login@{ ... } <<Core>>` / `Login@{ ... }:::cls` is rejected by
        // `usecase.parser.ts:167` (`isMetadataAssignment()` takes precedence over `entityStatement`),
        // so `evaluateUsecasePatchedLine` MUST omit `Try:` to maintain 0% TRY_FAIL!
        await captureParseError('usecase-beta\n  Login@{ business: true } <<Core>>');
        const bareMetaGuardCases: { name: string; code: string; line: number; col: number }[] = [
          {
            name: 'bare stereotype before metadata (isMetadataAssignment guard)',
            code: 'usecase-beta\n  Login <<Core>>@{ business: true }',
            line: 2,
            col: 17,
          },
          {
            name: 'bare class suffix before metadata (isMetadataAssignment guard)',
            code: 'usecase-beta\n  classDef cls fill:#eef\n  Login:::cls@{ business: true }',
            line: 3,
            col: 14,
          },
        ];
        for (const tc of bareMetaGuardCases) {
          const err = await captureParseError(tc.code);
          expect(err.diagnostic?.code, tc.name).toBe('USECASE_METADATA_SYNTAX');
          expect(err.diagnostic?.line, tc.name).toBe(tc.line);
          expect(err.diagnostic?.column, tc.name).toBe(tc.col);
          expect(err.diagnostic?.suggestion, tc.name).toBeUndefined();
        }
      });

      it('diagnoses systemBoundary [Title] and systemBoundary (Title) missing identifier with live-verified Try:', async () => {
        const bracketCode = ['usecase-beta', '  systemBoundary [Title]', '    UC1', '  end'].join(
          '\n'
        );
        const errBracket = await captureParseError(bracketCode);
        expect(errBracket.diagnostic?.code).toBe('USECASE_BOUNDARY_SYNTAX');
        expect(errBracket.diagnostic?.line).toBe(2);
        expect(errBracket.diagnostic?.column).toBe(18);
        expect(errBracket.diagnostic?.suggestion).toBe('  systemBoundary "Title"');
        await applySuggestionAndParse(bracketCode, 2, errBracket.diagnostic!.suggestion!);

        const parenCode = ['usecase-beta', '  systemBoundary (Title)', '    UC1', '  end'].join(
          '\n'
        );
        const errParen = await captureParseError(parenCode);
        expect(errParen.diagnostic?.code).toBe('USECASE_BOUNDARY_SYNTAX');
        expect(errParen.diagnostic?.line).toBe(2);
        expect(errParen.diagnostic?.column).toBe(18);
        expect(errParen.diagnostic?.suggestion).toBe('  systemBoundary "Title"');
        await applySuggestionAndParse(parenCode, 2, errParen.diagnostic!.suggestion!);
      });
    });

    describe('12. USECASE_COMMENT_OR_SEPARATOR_SYNTAX (Inline %%, // & #, style/classDef #hex; Semicolons, Trailing ; & Multi-Stmt)', () => {
      it('diagnoses inline %% comments (including apostrophe inside comment), // and # comments with live-verified Try:', async () => {
        const cases: {
          name: string;
          code: string;
          line: number;
          col: number;
          expectedSug: string;
        }[] = [
          {
            name: 'inline %% after actor',
            code: 'usecase-beta\n  actor User %% note',
            line: 2,
            col: 14,
            expectedSug: '  actor User',
          },
          {
            name: "inline %% containing apostrophe (does not hijack to unclosed ')",
            code: "usecase-beta\n  actor User %% user's note",
            line: 2,
            col: 14,
            expectedSug: '  actor User',
          },
          {
            name: 'inline %% after quoted usecase label',
            code: 'usecase-beta\n  Checkout("Pay") %% note',
            line: 2,
            col: 19,
            expectedSug: '  Checkout("Pay")',
          },
          {
            name: '// comment line',
            code: 'usecase-beta\n  // actors\n  actor Customer',
            line: 2,
            col: 3,
            expectedSug: '  %% actors',
          },
          {
            name: '# comment line',
            code: 'usecase-beta\n  # actors\n  actor Customer',
            line: 2,
            col: 3,
            expectedSug: '  %% actors',
          },
        ];

        for (const tc of cases) {
          const err = await captureParseError(tc.code);
          expect(err.diagnostic?.code, tc.name).toBe('USECASE_COMMENT_OR_SEPARATOR_SYNTAX');
          expect(err.diagnostic?.line, tc.name).toBe(tc.line);
          expect(err.diagnostic?.column, tc.name).toBe(tc.col);
          expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
          await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
        }
      });

      it('diagnoses style/classDef ; separators (including #hex; encodeEntities mangling), trailing ;, and multi-statement lines (keeping valid style fill:#c33; zero-FP)', async () => {
        // Confirm valid `style Checkout fill:#c33;` remains ZERO FP
        const validStyleTrailingSemi = [
          'usecase-beta',
          '  Checkout("Checkout")',
          '  style Checkout fill:#c33;',
        ].join('\n');
        await expect(mermaidAPI.parse(validStyleTrailingSemi)).resolves.toBeTruthy();
        expect(scanUsecaseStructure(validStyleTrailingSemi.split('\n'), 0).valid).toBe(true);

        const fixableCases: {
          name: string;
          code: string;
          line: number;
          col: number;
          expectedSug: string;
        }[] = [
          {
            name: 'style with #hex; internal semicolon + trailing semicolon',
            code: [
              'usecase-beta',
              '  Checkout("Checkout")',
              '  style Checkout fill:#c33; stroke-width:2px;',
            ].join('\n'),
            line: 3,
            col: 27,
            expectedSug: '  style Checkout fill:#c33, stroke-width:2px',
          },
          {
            name: 'classDef with #hex; internal semicolon + trailing semicolon',
            code: 'usecase-beta\n  classDef hot fill:#f96; stroke:#333;',
            line: 2,
            col: 25,
            expectedSug: '  classDef hot fill:#f96, stroke:#333',
          },
          {
            name: 'trailing semicolon on non-hex style',
            code: ['usecase-beta', '  Checkout("Checkout")', '  style Checkout stroke:red;'].join(
              '\n'
            ),
            line: 3,
            col: 28,
            expectedSug: '  style Checkout stroke:red',
          },
          {
            name: 'trailing semicolon on space-before-hex style',
            code: ['usecase-beta', '  Checkout("Checkout")', '  style Checkout fill: #c33;'].join(
              '\n'
            ),
            line: 3,
            col: 28,
            expectedSug: '  style Checkout fill: #c33',
          },
          {
            name: 'trailing semicolon on actor statement',
            code: 'usecase-beta\n  actor User;',
            line: 2,
            col: 13,
            expectedSug: '  actor User',
          },
          {
            name: 'trailing semicolon on relationship statement',
            code: 'usecase-beta\n  Customer --> Checkout;',
            line: 2,
            col: 24,
            expectedSug: '  Customer --> Checkout',
          },
        ];

        for (const tc of fixableCases) {
          const err = await captureParseError(tc.code);
          expect(err.diagnostic?.code, tc.name).toBe('USECASE_COMMENT_OR_SEPARATOR_SYNTAX');
          expect(err.diagnostic?.line, tc.name).toBe(tc.line);
          expect(err.diagnostic?.column, tc.name).toBe(tc.col);
          expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
          await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
        }

        const multiStmt = 'usecase-beta\n  actor A actor B';
        const errMulti = await captureParseError(multiStmt);
        expect(errMulti.diagnostic?.code).toBe('USECASE_COMMENT_OR_SEPARATOR_SYNTAX');
        expect(errMulti.diagnostic?.line).toBe(2);
        expect(errMulti.diagnostic?.column).toBe(11);
        expect(errMulti.diagnostic?.suggestion).toBeUndefined();
      });
    });

    describe('13. USECASE_DELIMITERS_OR_SEMANTIC_CONFLICT (Empty Stereotypes & Bare Non-ASCII/CJK Identifiers)', () => {
      it('diagnoses empty <<>> and whitespace-only <<   >> stereotypes at col of << with live-verified Try:', async () => {
        for (const lineText of ['  actor Customer <<>>', '  actor Customer <<   >>']) {
          const code = `usecase-beta\n${lineText}`;
          const err = await captureParseError(code);
          expect(err.diagnostic?.code, lineText).toBe('USECASE_DELIMITERS_OR_SEMANTIC_CONFLICT');
          expect(err.diagnostic?.line, lineText).toBe(2);
          expect(err.diagnostic?.column, lineText).toBe(18);
          expect(err.diagnostic?.hint, lineText).toContain('cannot be empty');
          expect(err.diagnostic?.suggestion, lineText).toBe('  actor Customer');
          await applySuggestionAndParse(code, 2, err.diagnostic!.suggestion!);
        }
      });

      it('diagnoses bare unquoted non-ASCII/CJK identifiers with exact col and zero TRY_FAIL', async () => {
        const fixableCases: { name: string; code: string; col: number; expectedSug: string }[] = [
          {
            name: 'bare CJK actor',
            code: 'usecase-beta\n  actor 客户',
            col: 9,
            expectedSug: '  actor "客户"',
          },
          {
            name: 'bare CJK standalone use case',
            code: 'usecase-beta\n  结账',
            col: 3,
            expectedSug: '  "结账"',
          },
          {
            name: 'bare CJK relationship (distinct generated IDs)',
            code: 'usecase-beta\n  客户 --> 支付结算',
            col: 3,
            expectedSug: '  "客户" --> "支付结算"',
          },
        ];

        for (const tc of fixableCases) {
          const err = await captureParseError(tc.code);
          expect(err.diagnostic?.code, tc.name).toBe('USECASE_DELIMITERS_OR_SEMANTIC_CONFLICT');
          expect(err.diagnostic?.line, tc.name).toBe(2);
          expect(err.diagnostic?.column, tc.name).toBe(tc.col);
          expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
          await applySuggestionAndParse(tc.code, 2, err.diagnostic!.suggestion!);
        }

        // Same-length bare CJK endpoints (`客户 --> 结账`) would both normalize to `__` if quoted;
        // verify exact col and that any emitted suggestion (or undefined) strictly upholds 0% TRY_FAIL!
        const sameLenRel = 'usecase-beta\n  客户 --> 结账';
        const errSameLen = await captureParseError(sameLenRel);
        expect(errSameLen.diagnostic?.code).toBe('USECASE_DELIMITERS_OR_SEMANTIC_CONFLICT');
        expect(errSameLen.diagnostic?.line).toBe(2);
        expect(errSameLen.diagnostic?.column).toBe(3);
        if (errSameLen.diagnostic?.suggestion !== undefined) {
          await applySuggestionAndParse(sameLenRel, 2, errSameLen.diagnostic.suggestion);
        }
      });
    });

    describe('14. 7-Safe-Zone Zero-FP Valid CJK Corpus & Full-Width True Positives (Flagship #2 + All Variants)', () => {
      it('parses comprehensive 7-safe-zone valid CJK usecase-beta corpus with zero false positives', async () => {
        const sevenSafeZoneCorpus = [
          '---',
          'title: 电商用例：架构总览（2026）；',
          '---',
          '%% 中文：测试（1），全角分号；',
          '%%{init: {"theme": "neutral"}}%%',
          'usecase-beta',
          '  direction LR',
          '  accTitle: 标题：核心（2026）',
          '  accDescr: 描述：说明，汇总',
          '  accDescr {',
          '    多行：说明（A），补充；',
          '  }',
          '  actor Customer("客户：VIP")',
          "  actor Agent('测试：单引号')",
          '  UC0("`粗体：测试（1）`")',
          '  Checkout(结账：确认（2026）) <<核心：支付>>',
          '  Report[报表：季度，汇总]',
          '  json Data@{ "键": "值：测试（1）" }',
          '  Customer -- 下单：确认（VIP） --> Checkout',
          '  Agent --> Report',
          '  Checkout --> Data',
          '  note for Checkout 需要登录：验证（必填）',
        ].join('\n');

        await expect(mermaidAPI.parse(sevenSafeZoneCorpus)).resolves.toBeTruthy();
        const scanned = scanUsecaseStructure(sevenSafeZoneCorpus.split('\n'), 5);
        expect(scanned.valid).toBe(true);
        expect(scanned.firstError).toBeUndefined();
      });

      it('diagnoses Flagship #2 CJK full-width arrow at exact line 4, col 11 with zero FP on line 3 CJK label and live-verified Try:', async () => {
        const flagship2 = [
          'usecase-beta',
          'direction LR',
          'actor User("客户：VIP")',
          'UC1("结账") ——> UC2("支付")',
        ].join('\n');

        const err = await captureParseError(flagship2);
        expect(err.diagnostic?.code).toBe('FULLWIDTH_PUNCTUATION');
        expect(err.diagnostic?.line).toBe(4);
        expect(err.diagnostic?.column).toBe(11);
        expect(err.diagnostic?.suggestion).toBe('UC1("结账") --> UC2("支付")');
        await applySuggestionAndParse(flagship2, 4, err.diagnostic!.suggestion!);

        // Same flagship shifted past YAML frontmatter + 2 %% comments -> exact raw line 9, col 11
        const flagship2WithFm = [
          '---',
          'title: 中文用例（2026）',
          '---',
          '%% 注释一：流程',
          '%% 注释二：付款',
          'usecase-beta',
          'direction LR',
          'actor User("客户：VIP")',
          'UC1("结账") ——> UC2("支付")',
        ].join('\n');
        const errFm = await captureParseError(flagship2WithFm);
        expect(errFm.diagnostic?.code).toBe('FULLWIDTH_PUNCTUATION');
        expect(errFm.diagnostic?.line).toBe(9);
        expect(errFm.diagnostic?.column).toBe(11);
        expect(errFm.diagnostic?.suggestion).toBe('UC1("结账") --> UC2("支付")');
        await applySuggestionAndParse(flagship2WithFm, 9, errFm.diagnostic!.suggestion!);
      });

      it('diagnoses all full-width arrow, delimiter, metadata, separator, and ideographic-space variants with 100% live-verified Try: (0% TRY_FAIL)', async () => {
        const cases: {
          name: string;
          code: string;
          line: number;
          col: number;
          expectedSug: string;
        }[] = [
          {
            name: 'single em-dash arrow —>',
            code: 'usecase-beta\n  UC1("结账") —> UC2("支付")',
            line: 2,
            col: 13,
            expectedSug: '  UC1("结账") --> UC2("支付")',
          },
          {
            name: 'full-width hyphens －－>',
            code: 'usecase-beta\n  UC1("结账") －－> UC2("支付")',
            line: 2,
            col: 13,
            expectedSug: '  UC1("结账") --> UC2("支付")',
          },
          {
            name: 'full-width backward arrow <——',
            code: 'usecase-beta\n  UC1("结账") <—— UC2("支付")',
            line: 2,
            col: 13,
            expectedSug: '  UC1("结账") <-- UC2("支付")',
          },
          {
            name: 'full-width dependency arrow 。。>',
            code: 'usecase-beta\n  UC1("结账") 。。> : include UC2',
            line: 2,
            col: 13,
            expectedSug: '  UC1("结账") ..> : include UC2',
          },
          {
            name: 'full-width parens UC1（"结账"）',
            code: 'usecase-beta\n  UC1（"结账"）',
            line: 2,
            col: 6,
            expectedSug: '  UC1("结账")',
          },
          {
            name: 'CJK lenticular brackets Report【报表：汇总】 preserving inner ：',
            code: 'usecase-beta\n  Report【报表：汇总】',
            line: 2,
            col: 9,
            expectedSug: '  Report[报表：汇总]',
          },
          {
            name: 'smart quotes actor “客户”',
            code: 'usecase-beta\n  actor “客户”',
            line: 2,
            col: 9,
            expectedSug: '  actor "客户"',
          },
          {
            name: 'full-width metadata actor U＠｛type：hollow｝',
            code: 'usecase-beta\n  actor U＠｛type：hollow｝',
            line: 2,
            col: 10,
            expectedSug: '  actor U@{type:hollow}',
          },
          {
            name: 'full-width comma actor A，B',
            code: 'usecase-beta\n  actor A，B',
            line: 2,
            col: 10,
            expectedSug: '  actor A,B',
          },
          {
            name: 'full-width accTitle：订单',
            code: 'usecase-beta\n  accTitle：订单',
            line: 2,
            col: 11,
            expectedSug: '  accTitle:订单',
          },
          {
            name: 'full-width colon in include Checkout ..> ：include Payment',
            code: 'usecase-beta\n  Checkout ..> ：include Payment',
            line: 2,
            col: 16,
            expectedSug: '  Checkout ..> :include Payment',
          },
          {
            name: 'trailing full-width semicolon actor User；',
            code: 'usecase-beta\n  actor User；',
            line: 2,
            col: 13,
            expectedSug: '  actor User',
          },
          {
            name: 'full-width semicolon in style -> ASCII comma (never ASCII ;)',
            code: [
              'usecase-beta',
              '  Checkout("Checkout")',
              '  style Checkout fill:#c33；stroke-width:2px',
            ].join('\n'),
            line: 3,
            col: 27,
            expectedSug: '  style Checkout fill:#c33,stroke-width:2px',
          },
          {
            name: 'leading full-width space \\u3000',
            code: 'usecase-beta\n\u3000\u3000actor Customer',
            line: 2,
            col: 1,
            expectedSug: '  actor Customer',
          },
        ];

        for (const tc of cases) {
          const err = await captureParseError(tc.code);
          expect(err.diagnostic?.code, tc.name).toBe('FULLWIDTH_PUNCTUATION');
          expect(err.diagnostic?.line, tc.name).toBe(tc.line);
          expect(err.diagnostic?.column, tc.name).toBe(tc.col);
          expect(err.diagnostic?.suggestion, tc.name).toBe(tc.expectedSug);
          await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
        }
      });
    });

    describe('15. PR #2AA-2 45KB / 6,000-Line / 400KB Adversarial ReDoS & P0-1 DoS Stress Probes (< 150ms)', () => {
      it('completes 6,000-line fullwidth floods (direct hit & P0-1 O(1) gate) and 45KB \\u3000 flood well under 150ms each', () => {
        const fwFlood6k = `usecase-beta\n${'  UC1("a") ——> UC2("b")\n'.repeat(6_000)}`;
        const tFw0 = performance.now();
        const diagFw = buildErrorDiagnostic(
          new Error('Error lexing usecase diagram: unexpected char at line 2, column 12 [25,26)'),
          fwFlood6k,
          { diagramType: 'usecase' }
        );
        const fwMs = performance.now() - tFw0;
        expect(diagFw.code).toBe('FULLWIDTH_PUNCTUATION');
        expect(diagFw.line).toBe(2);
        expect(fwMs, `6000-line fullwidth hit took ${fwMs.toFixed(1)}ms`).toBeLessThan(150);

        // P0-1 O(1) gate: line 2 has a non-fullwidth error followed by 6,000 fullwidth lines
        const p01Flood6k = `usecase-beta\n  actor User %% inline\n${'  UC1("a") ——> UC2("b")\n'.repeat(6_000)}`;
        const tP01 = performance.now();
        const diagP01 = buildErrorDiagnostic(
          new Error('Error parsing usecase diagram: unexpected token at line 2, column 14 [26,28)'),
          p01Flood6k,
          { diagramType: 'usecase' }
        );
        const p01Ms = performance.now() - tP01;
        expect(diagP01.code).toBe('USECASE_COMMENT_OR_SEPARATOR_SYNTAX');
        expect(diagP01.line).toBe(2);
        expect(p01Ms, `6000-line P0-1 O(1) gate took ${p01Ms.toFixed(1)}ms`).toBeLessThan(150);

        // 45KB ideographic space \u3000 flood
        const ideographic45k = `usecase-beta\n${'\u3000'.repeat(45_000)}x`;
        const tIdeo0 = performance.now();
        const diagIdeo = buildErrorDiagnostic(
          new Error('Error lexing usecase diagram: unexpected char at line 2, column 1 [13,14)'),
          ideographic45k,
          { diagramType: 'usecase' }
        );
        const ideoMs = performance.now() - tIdeo0;
        expect(diagIdeo.code).toBe('FULLWIDTH_PUNCTUATION');
        expect(diagIdeo.line).toBe(2);
        expect(diagIdeo.column).toBe(1);
        expect(ideoMs, `45KB \\u3000 flood took ${ideoMs.toFixed(1)}ms`).toBeLessThan(150);
      });

      it('completes 45KB and 7.5KB single-line unclosed ( / [ / << / @{ / | floods and 400KB style/arrow floods well under 150ms each with bounded hints', () => {
        const unclosedFloods: { name: string; body: string }[] = [
          { name: '45KB unclosed (', body: '('.repeat(45_000) },
          { name: '45KB unclosed [', body: '['.repeat(45_000) },
          { name: '45KB unclosed <<', body: '<<'.repeat(22_500) },
          { name: '45KB unclosed @{', body: '@{'.repeat(22_500) },
          { name: '45KB unclosed -->|', body: '-->|'.repeat(11_250) },
          // Below 8,192-char cutoff so `scanUsecaseBodyLineTopLevel` & `scanUsecaseLineForFullwidth` `noMore*` latches execute directly
          { name: '7.5KB unclosed （ + |', body: `${'（'.repeat(3_500)}${'-->|'.repeat(500)}` },
          {
            name: '7.5KB unclosed @{ + << + ( + [',
            body: `${'@{'.repeat(1_000)}${'<<'.repeat(1_000)}${'('.repeat(1_500)}${'['.repeat(1_500)}`,
          },
        ];

        for (const tc of unclosedFloods) {
          const input = `usecase-beta\n  ${tc.body}`;
          const t0 = performance.now();
          const diag = buildErrorDiagnostic(
            new Error(
              'Error parsing usecase diagram: unexpected token at line 2, column 3 [15,16)'
            ),
            input,
            { diagramType: 'usecase' }
          );
          const ms = performance.now() - t0;
          expect((diag.hint ?? '').length, `${tc.name} hint bounded`).toBeLessThan(500);
          expect(ms, `${tc.name} took ${ms.toFixed(1)}ms`).toBeLessThan(150);
        }

        // 400KB style Checkout a:b;... flood
        const style400k = `usecase-beta\n  style Checkout ${'a:b;'.repeat(100_000)}`;
        const tStyle0 = performance.now();
        const diagStyle = buildErrorDiagnostic(
          new Error('Error parsing usecase diagram: unexpected token at line 2, column 21 [34,35)'),
          style400k,
          { diagramType: 'usecase' }
        );
        const styleMs = performance.now() - tStyle0;
        expect(diagStyle.suggestion).toBeUndefined();
        expect((diagStyle.hint ?? '').length).toBeLessThan(500);
        expect(styleMs, `400KB style flood took ${styleMs.toFixed(1)}ms`).toBeLessThan(150);

        // 400KB chained arrows A --> --> ... flood
        const arrows400k = `usecase-beta\n  A ${'--> '.repeat(100_000)}`;
        const tArr0 = performance.now();
        const diagArr = buildErrorDiagnostic(
          new Error('Error parsing usecase diagram: unexpected token at line 2, column 9 [22,25)'),
          arrows400k,
          { diagramType: 'usecase' }
        );
        const arrMs = performance.now() - tArr0;
        expect(diagArr.suggestion).toBeUndefined();
        expect((diagArr.hint ?? '').length).toBeLessThan(500);
        expect(arrMs, `400KB chained arrows flood took ${arrMs.toFixed(1)}ms`).toBeLessThan(150);
      });
    });

    describe('16. PR #2AA-2 Round-1 Audit Regressions (O(L) Semicolon Flood, Per-Entity Suffix Order, CSS --var, Reserved Target, Inline Directive)', () => {
      it('completes 200KB fullwidth ； + trailing-space and ASCII ; + trailing-space floods well under 150ms each (P0 O(L^2) fix)', () => {
        const fwSemiFlood = `usecase-beta\n  actor A\n  style A ${'；'.repeat(100_000)}${' '.repeat(100_000)}`;
        const tFw0 = performance.now();
        const diagFw = buildErrorDiagnostic(
          new Error('Error lexing usecase diagram: unexpected char at line 3, column 11 [33,34)'),
          fwSemiFlood,
          { diagramType: 'usecase' }
        );
        const fwMs = performance.now() - tFw0;
        expect(diagFw.code).toBe('FULLWIDTH_PUNCTUATION');
        expect(diagFw.line).toBe(3);
        expect(diagFw.column).toBe(11);
        expect(diagFw.suggestion).toBeUndefined();
        expect(fwMs, `200KB ； + space flood took ${fwMs.toFixed(1)}ms`).toBeLessThan(150);

        const asciiSemiFlood200k = `usecase-beta\n  actor A\n  style A ${';'.repeat(100_000)}${' '.repeat(100_000)}`;
        const tAsc200 = performance.now();
        const diagAsc200 = buildErrorDiagnostic(
          new Error('Error parsing usecase diagram: unexpected token at line 3, column 11 [33,34)'),
          asciiSemiFlood200k,
          { diagramType: 'usecase' }
        );
        const asc200Ms = performance.now() - tAsc200;
        expect(diagAsc200.suggestion).toBeUndefined();
        expect((diagAsc200.hint ?? '').length).toBeLessThan(500);
        expect(asc200Ms, `200KB ; + space flood took ${asc200Ms.toFixed(1)}ms`).toBeLessThan(150);

        // Under 8,192-char cutoff so 10a's O(L) backward scan executes directly
        const asciiSemiFlood7k = `usecase-beta\n  actor A\n  style A ${';'.repeat(3_500)}${' '.repeat(3_500)}`;
        const tAsc7k = performance.now();
        const diagAsc7k = buildErrorDiagnostic(
          new Error('Error parsing usecase diagram: unexpected token at line 3, column 11 [33,34)'),
          asciiSemiFlood7k,
          { diagramType: 'usecase' }
        );
        const asc7kMs = performance.now() - tAsc7k;
        expect(diagAsc7k.code).toBe('USECASE_COMMENT_OR_SEPARATOR_SYNTAX');
        expect(diagAsc7k.line).toBe(3);
        expect(diagAsc7k.column).toBe(11);
        expect(diagAsc7k.suggestion).toBeUndefined();
        expect(asc7kMs, `7KB ; + space 10a scan took ${asc7kMs.toFixed(1)}ms`).toBeLessThan(150);
      });

      it('scopes suffix ordering per entity so cross-entity suffixes never hijack arrow or separator diagnostics (P1)', async () => {
        const crossArrow = [
          'usecase-beta',
          '  classDef vip fill:#ffd',
          '  actor User <<primary>> :::vip -> UC1("Pay")@{ business: true }',
        ].join('\n');
        const errArrow = await captureParseError(crossArrow);
        expect(errArrow.diagnostic?.code).toBe('USECASE_ARROW_SYNTAX');
        expect(errArrow.diagnostic?.line).toBe(3);
        expect(errArrow.diagnostic?.column).toBe(33);
        expect(errArrow.diagnostic?.suggestion).toBe(
          '  actor User <<primary>> :::vip --> UC1("Pay")@{ business: true }'
        );
        await applySuggestionAndParse(crossArrow, 3, errArrow.diagnostic!.suggestion!);

        const crossArrowStereo = [
          'usecase-beta',
          '  classDef vip fill:#ffd',
          '  actor User:::vip -> Admin <<core>>',
        ].join('\n');
        const errArrowStereo = await captureParseError(crossArrowStereo);
        expect(errArrowStereo.diagnostic?.code).toBe('USECASE_ARROW_SYNTAX');
        expect(errArrowStereo.diagnostic?.line).toBe(3);
        expect(errArrowStereo.diagnostic?.column).toBe(20);
        expect(errArrowStereo.diagnostic?.suggestion).toBe('  actor User:::vip --> Admin <<core>>');
        await applySuggestionAndParse(crossArrowStereo, 3, errArrowStereo.diagnostic!.suggestion!);

        // Note: `actor User:::vip, Admin@{...}` is inherently invalid in `usecase.parser.ts:557-564`
        // (`classSuffix`'s greedy `MANY(Comma Identifier)` consumes `, Admin` as a class name).
        // Cross-entity comma tests use `<<primary>>` before `,` so removing `;` is genuinely valid!
        const crossCommaMeta = 'usecase-beta\n  actor User <<primary>>, Admin@{ type: hollow };';
        const errCommaMeta = await captureParseError(crossCommaMeta);
        expect(errCommaMeta.diagnostic?.code).toBe('USECASE_COMMENT_OR_SEPARATOR_SYNTAX');
        expect(errCommaMeta.diagnostic?.line).toBe(2);
        expect(errCommaMeta.diagnostic?.column).toBe(49);
        expect(errCommaMeta.diagnostic?.suggestion).toBe(
          '  actor User <<primary>>, Admin@{ type: hollow }'
        );
        await applySuggestionAndParse(crossCommaMeta, 2, errCommaMeta.diagnostic!.suggestion!);

        const crossCommaStereo = 'usecase-beta\n  actor User <<primary>>, Admin <<core>>;';
        const errCommaStereo = await captureParseError(crossCommaStereo);
        expect(errCommaStereo.diagnostic?.code).toBe('USECASE_COMMENT_OR_SEPARATOR_SYNTAX');
        expect(errCommaStereo.diagnostic?.line).toBe(2);
        expect(errCommaStereo.diagnostic?.column).toBe(41);
        expect(errCommaStereo.diagnostic?.suggestion).toBe(
          '  actor User <<primary>>, Admin <<core>>'
        );
        await applySuggestionAndParse(crossCommaStereo, 2, errCommaStereo.diagnostic!.suggestion!);
      });

      it('handles CSS custom properties (--var) on style/classDef without misdiagnosing arrows, while keeping style_node relationships intact (P1)', async () => {
        const cssVarSemi = [
          'usecase-beta',
          '  Checkout',
          '  style Checkout --pad:4px; --gap:8px',
        ].join('\n');
        const errSemi = await captureParseError(cssVarSemi);
        expect(errSemi.diagnostic?.code).toBe('USECASE_COMMENT_OR_SEPARATOR_SYNTAX');
        expect(errSemi.diagnostic?.line).toBe(3);
        expect(errSemi.diagnostic?.column).toBe(27);
        expect(errSemi.diagnostic?.suggestion).toBe('  style Checkout --pad:4px, --gap:8px');
        await applySuggestionAndParse(cssVarSemi, 3, errSemi.diagnostic!.suggestion!);

        const cssVarFwSemi = [
          'usecase-beta',
          '  Checkout',
          '  style Checkout --pad:4px；--gap:8px',
        ].join('\n');
        const errFwSemi = await captureParseError(cssVarFwSemi);
        expect(errFwSemi.diagnostic?.code).toBe('FULLWIDTH_PUNCTUATION');
        expect(errFwSemi.diagnostic?.line).toBe(3);
        expect(errFwSemi.diagnostic?.column).toBe(27);
        expect(errFwSemi.diagnostic?.suggestion).toBe('  style Checkout --pad:4px,--gap:8px');
        await applySuggestionAndParse(cssVarFwSemi, 3, errFwSemi.diagnostic!.suggestion!);

        // In `usecase.parser.ts:626-663`, `style Checkout --pad:4px --gap:8px` is valid (zero FP),
        // while `style Checkout --pad:4px, --gap` fails cleanly without misdiagnosing chained arrows!
        const cssVarSpaceValid = [
          'usecase-beta',
          '  Checkout',
          '  style Checkout --pad:4px --gap:8px',
        ].join('\n');
        await expect(mermaidAPI.parse(cssVarSpaceValid)).resolves.toBeTruthy();
        expect(scanUsecaseStructure(cssVarSpaceValid.split('\n'), 0).valid).toBe(true);

        const cssVarMissingVal = [
          'usecase-beta',
          '  Checkout',
          '  style Checkout --pad:4px, --gap',
        ].join('\n');
        const errMissingVal = await captureParseError(cssVarMissingVal);
        expect(errMissingVal.diagnostic?.code).not.toBe('USECASE_ARROW_SYNTAX');
        expect((errMissingVal.diagnostic?.hint ?? '').toLowerCase()).not.toContain(
          'chained relationships'
        );

        const styleNodeRel = 'usecase-beta\n  style_node -> Checkout';
        const errStyleNode = await captureParseError(styleNodeRel);
        expect(errStyleNode.diagnostic?.code).toBe('USECASE_ARROW_SYNTAX');
        expect(errStyleNode.diagnostic?.line).toBe(2);
        expect(errStyleNode.diagnostic?.column).toBe(14);
        expect(errStyleNode.diagnostic?.suggestion).toBe('  style_node --> Checkout');
        await applySuggestionAndParse(styleNodeRel, 2, errStyleNode.diagnostic!.suggestion!);
      });

      it('does not misdiagnose reserved keyword relationship target (Customer --> end) as multiple statements on one line (P1)', async () => {
        const reservedTarget = 'usecase-beta\n  Customer --> end';
        const err = await captureParseError(reservedTarget);
        expect(err.diagnostic?.code).not.toBe('USECASE_COMMENT_OR_SEPARATOR_SYNTAX');
        expect((err.diagnostic?.hint ?? '').toLowerCase()).not.toContain(
          'allows only one statement per line'
        );
      });

      it('preserves safe zones and style/arrow fullwidth detection after leading %%{init:{}}%% inline directives (P2)', async () => {
        const directiveNoteInBoundary = [
          'usecase-beta',
          '  systemBoundary Store',
          '    Checkout',
          '    %%{init:{}}%% note for Checkout 备注：必填',
          '  end',
        ].join('\n');
        const errNote = await captureParseError(directiveNoteInBoundary);
        expect(errNote.diagnostic?.code).toBe('USECASE_BOUNDARY_SYNTAX');
        expect(errNote.diagnostic?.line).toBe(4);

        const directiveStyleFw = [
          'usecase-beta',
          '  Checkout',
          '  %%{init:{}}%% style Checkout fill:#c33；stroke:red',
        ].join('\n');
        const errStyleFw = await captureParseError(directiveStyleFw);
        expect(errStyleFw.diagnostic?.code).toBe('FULLWIDTH_PUNCTUATION');
        expect(errStyleFw.diagnostic?.line).toBe(3);
        expect(errStyleFw.diagnostic?.column).toBe(41);
        expect(errStyleFw.diagnostic?.suggestion).toBe(
          '  %%{init:{}}%% style Checkout fill:#c33,stroke:red'
        );
        await applySuggestionAndParse(directiveStyleFw, 3, errStyleFw.diagnostic!.suggestion!);

        const directiveFwArrow = 'usecase-beta\n  %%{init:{}}%% UC1("结账") ——> UC2("支付")';
        const errFwArrow = await captureParseError(directiveFwArrow);
        expect(errFwArrow.diagnostic?.code).toBe('FULLWIDTH_PUNCTUATION');
        expect(errFwArrow.diagnostic?.line).toBe(2);
        expect(errFwArrow.diagnostic?.column).toBe(27);
        expect(errFwArrow.diagnostic?.suggestion).toBe(
          '  %%{init:{}}%% UC1("结账") --> UC2("支付")'
        );
        await applySuggestionAndParse(directiveFwArrow, 2, errFwArrow.diagnostic!.suggestion!);
      });
    });
  });
});
