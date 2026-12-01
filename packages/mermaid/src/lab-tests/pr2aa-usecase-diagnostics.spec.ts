// cspell:ignore fullwidth usecases acctitle accdescr Backnd Checkot Custmer fillColor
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
});
