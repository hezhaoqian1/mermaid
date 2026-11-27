import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import process from 'node:process';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import { mermaidAPI } from '../mermaidAPI.js';

interface EquivalenceCase {
  id: string;
  diagramType: string;
  sentinel: string;
  htmlLabels?: boolean;
  source: string;
}

const EQUIVALENCE_CORPUS: readonly EquivalenceCase[] = [
  // --- Flowchart (8 cases) ---
  {
    id: 'eq-01-flow-classic-td',
    diagramType: 'flowchart',
    sentinel: 'Decision',
    source: [
      'graph TD',
      '  A[Start] --> B{Decision}',
      '  B -->|Yes| C((Done))',
      '  B -.->|Retry| D[[Subroutine]]',
      '  D ==> A',
    ].join('\n'),
  },
  {
    id: 'eq-02-flow-v2-lr-html',
    diagramType: 'flowchart',
    sentinel: 'Gateway',
    htmlLabels: true,
    source: [
      'flowchart LR',
      '  classDef hot fill:#eef4ff,stroke:#2563eb,color:#1e293b;',
      '  A["<b>Gateway</b><br/><i>Edge</i>"]:::hot --> B[Service]',
      '  style B fill:#ecfdf5,stroke:#059669;',
    ].join('\n'),
  },
  {
    id: 'eq-03-flow-v2-lr-svgtext',
    diagramType: 'flowchart',
    sentinel: 'Worker',
    htmlLabels: false,
    source: [
      'flowchart LR',
      '  A[Ingest] -->|batch| B(Worker)',
      '  B --> C[(Storage)]',
      '  C --> D([Archive])',
    ].join('\n'),
  },
  {
    id: 'eq-04-flow-subgraphs-nested',
    diagramType: 'flowchart',
    sentinel: 'InnerNode',
    source: [
      'flowchart TD',
      '  subgraph Outer["Outer Region"]',
      '    direction LR',
      '    subgraph Middle["Middle Tier"]',
      '      subgraph Inner["Inner Core"]',
      '        I1[InnerNode] --> I2[Leaf]',
      '      end',
      '    end',
      '    M1[Proxy] --> I1',
      '  end',
      '  Ext[Client] --> M1',
    ].join('\n'),
  },
  {
    id: 'eq-05-flow-markdown-entities',
    diagramType: 'flowchart',
    sentinel: 'EntityNode',
    source: [
      'flowchart TD',
      '  A["`EntityNode **bold** and *italic*`"] --> B["#lt;tag#gt; #amp; #35;42"]',
    ].join('\n'),
  },
  {
    id: 'eq-06-flow-cjk-mixed',
    diagramType: 'flowchart',
    sentinel: '网关入口',
    source: [
      'flowchart TD',
      '  subgraph SG_CJK["多语言核心域 👩‍💻"]',
      '    A["网关入口 日本語パイプライン"] --> B["한국어분산처리 👨‍👩‍👧‍👦"]',
      '  end',
      '  B -->|"校验通过"| C["归档完成"]',
    ].join('\n'),
  },
  {
    id: 'eq-07-flow-frontmatter-comments',
    diagramType: 'flowchart',
    sentinel: 'FrontmatterNode',
    source: [
      '---',
      'title: Frontmatter Flow',
      'config:',
      '  theme: default',
      '---',
      '%% Leading comment',
      'flowchart LR',
      '  %% Edge comment',
      '  A[FrontmatterNode] --> B[Target]',
    ].join('\n'),
  },
  {
    id: 'eq-08-flow-directive-link',
    diagramType: 'flowchart',
    sentinel: 'DocsLink',
    source: [
      '%%{init: {"theme": "forest", "flowchart": {"curve": "linear"}}}%%',
      'flowchart TD',
      '  A[DocsLink] --> B[Reference]',
      '  click A "https://mermaid.js.org" "Mermaid Docs"',
    ].join('\n'),
  },

  // --- Sequence (6 cases) ---
  {
    id: 'eq-09-seq-basic-actors',
    diagramType: 'sequence',
    sentinel: 'Alice',
    source: [
      'sequenceDiagram',
      '  actor U as User',
      '  participant A as Alice',
      '  participant B as Bob',
      '  U->>A: Request',
      '  A-->>B: Forward',
      '  B-xA: Reject',
      '  A-)U: Async Ack',
    ].join('\n'),
  },
  {
    id: 'eq-10-seq-boxes-notes',
    diagramType: 'sequence',
    sentinel: 'Backend',
    source: [
      'sequenceDiagram',
      '  autonumber',
      '  box rgb(230, 240, 255) Frontend',
      '    participant Web',
      '  end',
      '  box rgb(235, 250, 240) Backend',
      '    participant API',
      '    participant DB',
      '  end',
      '  Web->>API: GET /items',
      '  Note right of API: Validate JWT',
      '  API->>DB: SELECT *',
      '  Note over Web,DB: End-to-end trace',
    ].join('\n'),
  },
  {
    id: 'eq-11-seq-alt-loop-opt',
    diagramType: 'sequence',
    sentinel: 'Retry',
    source: [
      'sequenceDiagram',
      '  participant C as Client',
      '  participant S as Server',
      '  loop Retry 3x',
      '    C->>+S: Submit',
      '    alt Valid',
      '      opt Cacheable',
      '        S-->>C: 200 Cached',
      '      end',
      '    else Invalid',
      '      S-->>-C: 400 Error',
      '    end',
      '  end',
    ].join('\n'),
  },
  {
    id: 'eq-12-seq-par-critical-break',
    diagramType: 'sequence',
    sentinel: 'Commit',
    source: [
      'sequenceDiagram',
      '  participant A as Coord',
      '  participant B as Store',
      '  participant C as Audit',
      '  par Broadcast',
      '    critical Commit',
      '      A->>B: Write',
      '    option Timeout',
      '      break Abort',
      '        B-->>A: Rollback',
      '      end',
      '    end',
      '  and Logging',
      '    rect rgb(245, 245, 245)',
      '      A->>C: Log Event',
      '    end',
      '  end',
    ].join('\n'),
  },
  {
    id: 'eq-13-seq-cjk-unicode',
    diagramType: 'sequence',
    sentinel: '订单服务',
    source: [
      'sequenceDiagram',
      '  participant GW as 网关入口 👩‍💻',
      '  participant Ord as 订单服务 日本語',
      '  GW->>+Ord: 创建订单 한국어',
      '  Note over GW,Ord: 校验库存与签名 👨‍👩‍👧‍👦',
      '  Ord-->>-GW: 创建成功',
    ].join('\n'),
  },
  {
    id: 'eq-14-seq-comments-entities',
    diagramType: 'sequence',
    sentinel: 'Portal',
    source: [
      'sequenceDiagram',
      '  %% Participant links and entities',
      '  participant P as Portal',
      '  participant S as Search',
      '  link P: Docs @ https://mermaid.js.org',
      '  P->>S: Query #lt;a#gt; #amp; #35;1',
    ].join('\n'),
  },

  // --- ER (5 cases) ---
  {
    id: 'eq-15-er-basic-relations',
    diagramType: 'er',
    sentinel: 'CUSTOMER',
    source: [
      'erDiagram',
      '  CUSTOMER ||--o{ ORDER : places',
      '  ORDER ||--|{ LINE_ITEM : contains',
      '  PRODUCT }o--|| CATEGORY : belongs_to',
    ].join('\n'),
  },
  {
    id: 'eq-16-er-attributes-keys',
    diagramType: 'er',
    sentinel: 'ACCOUNT',
    source: [
      'erDiagram',
      '  ACCOUNT {',
      '    int id PK "Primary key"',
      '    string email UK "Unique email"',
      '    int org_id FK',
      '  }',
      '  ORG {',
      '    int id PK',
      '    string name',
      '  }',
      '  ORG ||--o{ ACCOUNT : owns',
    ].join('\n'),
  },
  {
    id: 'eq-17-er-subgraphs-nested',
    diagramType: 'er',
    sentinel: 'BILLING',
    source: [
      'erDiagram',
      '  subgraph Commerce["Commerce Domain"]',
      '    subgraph Billing["Billing Subdomain"]',
      '      BILLING {',
      '        int invoice_id PK',
      '      }',
      '    end',
      '    CART {',
      '      int cart_id PK',
      '    }',
      '  end',
      '  CART ||--|| BILLING : generates',
    ].join('\n'),
  },
  {
    id: 'eq-18-er-cjk-aliases',
    diagramType: 'er',
    sentinel: '用户主表',
    source: [
      'erDiagram',
      '  direction LR',
      '  USER["用户主表 👩‍💻"] {',
      '    int uid PK "用户标识 日本語"',
      '  }',
      '  PROFILE["扩展资料 한국어"] {',
      '    string bio "简介 👨‍👩‍👧‍👦"',
      '  }',
      '  USER ||--|| PROFILE : "一对一关联"',
    ].join('\n'),
  },
  {
    id: 'eq-19-er-styles-frontmatter',
    diagramType: 'er',
    sentinel: 'LEDGER',
    source: [
      '---',
      'title: Styled ER',
      '---',
      'erDiagram',
      '  classDef highlight fill:#fef3c7,stroke:#d97706;',
      '  LEDGER ||--o{ ENTRY : records',
      '  class LEDGER highlight',
    ].join('\n'),
  },

  // --- State v2 (5 cases) ---
  {
    id: 'eq-20-state-basic-lifecycle',
    diagramType: 'state',
    sentinel: 'Pending',
    source: [
      'stateDiagram-v2',
      '  [*] --> Pending',
      '  Pending : Awaiting approval',
      '  Pending --> Approved : approve',
      '  Pending --> Rejected : reject',
      '  Approved --> [*]',
      '  Rejected --> [*]',
    ].join('\n'),
  },
  {
    id: 'eq-21-state-composite-nested',
    diagramType: 'state',
    sentinel: 'Running',
    source: [
      'stateDiagram-v2',
      '  [*] --> Outer',
      '  state Outer {',
      '    [*] --> Middle',
      '    state Middle {',
      '      [*] --> Running',
      '      Running --> Paused',
      '      Paused --> Running',
      '    }',
      '    Middle --> [*]',
      '  }',
      '  Outer --> [*]',
    ].join('\n'),
  },
  {
    id: 'eq-22-state-choice-fork-join',
    diagramType: 'state',
    sentinel: 'BranchA',
    source: [
      'stateDiagram-v2',
      '  direction LR',
      '  state if_ok <<choice>>',
      '  state split <<fork>>',
      '  state merge <<join>>',
      '  [*] --> if_ok',
      '  if_ok --> split : ok',
      '  split --> BranchA',
      '  split --> BranchB',
      '  BranchA --> merge',
      '  BranchB --> merge',
      '  merge --> [*]',
    ].join('\n'),
  },
  {
    id: 'eq-23-state-concurrent-notes',
    diagramType: 'state',
    sentinel: 'Active',
    source: [
      'stateDiagram-v2',
      '  state Active {',
      '    [*] --> NumLockOff',
      '    NumLockOff --> NumLockOn',
      '    --',
      '    [*] --> CapsLockOff',
      '    CapsLockOff --> CapsLockOn',
      '  }',
      '  note right of Active : Concurrent keyboard states',
    ].join('\n'),
  },
  {
    id: 'eq-24-state-cjk-styles',
    diagramType: 'state',
    sentinel: '审核中',
    source: [
      'stateDiagram-v2',
      '  classDef accent fill:#e0f2fe,stroke:#0284c7;',
      '  [*] --> Review',
      '  Review : 审核中 日本語 👩‍💻',
      '  Review --> Published : 发布 한국어',
      '  class Review accent',
    ].join('\n'),
  },

  // --- Class (4 cases) ---
  {
    id: 'eq-25-class-hierarchy-members',
    diagramType: 'class',
    sentinel: 'Animal',
    source: [
      'classDiagram',
      '  class Animal {',
      '    +String name',
      '    #int age',
      '    -bool active',
      '    +speak()* void',
      '  }',
      '  class Dog {',
      '    +fetch() String',
      '  }',
      '  Animal <|-- Dog',
    ].join('\n'),
  },
  {
    id: 'eq-26-class-generics-namespaces',
    diagramType: 'class',
    sentinel: 'Repository',
    source: [
      'classDiagram',
      '  namespace Core {',
      '    class Repository~T~ {',
      '      <<interface>>',
      '      +Map~String, List~T~~ index',
      '      +find(String id) T',
      '    }',
      '    class UserRepo {',
      '      +find(String id) User',
      '    }',
      '  }',
      '  Repository <|.. UserRepo',
    ].join('\n'),
  },
  {
    id: 'eq-27-class-notes-cardinality',
    diagramType: 'class',
    sentinel: 'Invoice',
    source: [
      'classDiagram',
      '  Customer "1" --> "*" Invoice : receives',
      '  note for Invoice "Generated monthly"',
      '  link Invoice "https://mermaid.js.org" "Invoice Spec"',
    ].join('\n'),
  },
  {
    id: 'eq-28-class-cjk-labels',
    diagramType: 'class',
    sentinel: '支付引擎',
    source: [
      'classDiagram',
      '  %% CJK class diagram',
      '  class Payment["支付引擎 👩‍💻"] {',
      '    +Decimal amount',
      '    +settle() bool',
      '  }',
      '  class Receipt["电子回单 日本語"]',
      '  Payment --> Receipt : 生成 한국어',
    ].join('\n'),
  },

  // --- Gantt (4 cases, deterministic `todayMarker off`) ---
  {
    id: 'eq-29-gantt-basic-sections',
    diagramType: 'gantt',
    sentinel: 'Roadmap',
    source: [
      'gantt',
      '  title Product Roadmap',
      '  dateFormat YYYY-MM-DD',
      '  todayMarker off',
      '  section Design',
      '    Spec :done, d1, 2026-01-05, 4d',
      '    Review :active, d2, after d1, 2d',
      '  section Build',
      '    Core :crit, b1, after d2, 5d',
    ].join('\n'),
  },
  {
    id: 'eq-30-gantt-milestones-after',
    diagramType: 'gantt',
    sentinel: 'Launch',
    source: [
      'gantt',
      '  dateFormat YYYY-MM-DD',
      '  todayMarker off',
      '  excludes weekends',
      '  tickInterval 1week',
      '  section Release',
      '    Prep :p1, 2026-02-02, 3d',
      '    QA :p2, after p1, 4d',
      '    Launch :milestone, m1, after p2, 0d',
    ].join('\n'),
  },
  {
    id: 'eq-31-gantt-cjk-unicode',
    diagramType: 'gantt',
    sentinel: '研发排期',
    source: [
      'gantt',
      '  title 研发排期 👩‍💻',
      '  dateFormat YYYY-MM-DD',
      '  axisFormat %m-%d',
      '  todayMarker off',
      '  section 架构设计 日本語',
      '    接口评审 :done, c1, 2026-03-02, 3d',
      '  section 验收发布 한국어',
      '    全量上线 👨‍👩‍👧‍👦 :active, c2, after c1, 2d',
    ].join('\n'),
  },
  {
    id: 'eq-32-gantt-frontmatter-comments',
    diagramType: 'gantt',
    sentinel: 'Audit',
    source: [
      '---',
      'displayMode: compact',
      '---',
      'gantt',
      '  %% Compact gantt with safe link',
      '  dateFormat YYYY-MM-DD',
      '  todayMarker off',
      '  section Compliance',
      '    Audit :a1, 2026-04-01, 3d',
      '  click a1 href "https://mermaid.js.org"',
    ].join('\n'),
  },
  {
    id: 'eq-33-flow-html-double-quotes',
    diagramType: 'flowchart',
    sentinel: 'Badge 标签',
    htmlLabels: true,
    source: [
      'flowchart LR',
      '  A["<span class="badge" data-role="ok">Badge 标签</span>"] --> B[Done]',
      '  B --> C["<em title="status">Verified</em>"]',
    ].join('\n'),
  },
];

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d_2b_79_f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function findFirstDiff(expected: string, actual: string): { index: number; summary: string } {
  const limit = Math.min(expected.length, actual.length);
  let diffIdx = 0;
  while (diffIdx < limit && expected[diffIdx] === actual[diffIdx]) {
    diffIdx++;
  }
  const start = Math.max(0, diffIdx - 25);
  const expSnippet = expected.slice(start, diffIdx + 55).replace(/\n/g, '\\n');
  const actSnippet = actual.slice(start, diffIdx + 55).replace(/\n/g, '\\n');
  return {
    index: diffIdx,
    summary: `offset=${diffIdx} (len ${expected.length} vs ${actual.length})\n    expected: ${expSnippet}\n    actual:   ${actSnippet}`,
  };
}

describe('Before vs After SVG Equivalence Harness (33-Diagram Multi-Type Corpus)', () => {
  let originalGetBBox: PropertyDescriptor | undefined;
  let originalGetComputedTextLength: PropertyDescriptor | undefined;
  let originalImageComplete: PropertyDescriptor | undefined;
  let originalMathRandom: () => number;

  beforeAll(() => {
    addDiagrams();
    originalMathRandom = Math.random;
    originalGetBBox = Object.getOwnPropertyDescriptor(Element.prototype, 'getBBox');
    originalGetComputedTextLength = Object.getOwnPropertyDescriptor(
      Element.prototype,
      'getComputedTextLength'
    );
    originalImageComplete = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'complete');

    Object.defineProperty(Element.prototype, 'getBBox', {
      configurable: true,
      writable: true,
      value: () => ({ x: 0, y: 0, width: 120, height: 40 }),
    });
    Object.defineProperty(Element.prototype, 'getComputedTextLength', {
      configurable: true,
      writable: true,
      value: () => 80,
    });
    Object.defineProperty(HTMLImageElement.prototype, 'complete', {
      configurable: true,
      get: () => true,
    });
  });

  afterAll(() => {
    Math.random = originalMathRandom;
    mermaidAPI.globalReset();
    if (originalGetBBox) {
      Object.defineProperty(Element.prototype, 'getBBox', originalGetBBox);
    } else {
      Reflect.deleteProperty(Element.prototype, 'getBBox');
    }
    if (originalGetComputedTextLength) {
      Object.defineProperty(
        Element.prototype,
        'getComputedTextLength',
        originalGetComputedTextLength
      );
    } else {
      Reflect.deleteProperty(Element.prototype, 'getComputedTextLength');
    }
    if (originalImageComplete) {
      Object.defineProperty(HTMLImageElement.prototype, 'complete', originalImageComplete);
    } else {
      Reflect.deleteProperty(HTMLImageElement.prototype, 'complete');
    }
  });

  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  async function renderCorpus(): Promise<Record<string, string>> {
    const rendered: Record<string, string> = {};
    for (const [index, testCase] of EQUIVALENCE_CORPUS.entries()) {
      Math.random = createSeededRng(0x5a17 + index * 997);
      mermaidAPI.initialize({
        securityLevel: 'strict',
        deterministicIds: true,
        deterministicIDSeed: 'svg-eq-seed',
        logLevel: 'fatal',
        flowchart: { htmlLabels: testCase.htmlLabels ?? true },
      });
      const { svg } = await mermaidAPI.render(testCase.id, testCase.source);
      expect(svg, `Case ${testCase.id} must emit <svg>`).toContain('<svg');
      expect(svg, `Case ${testCase.id} must not render syntax error`).not.toContain(
        'Syntax error in text'
      );
      expect(svg, `Case ${testCase.id} must contain sentinel "${testCase.sentinel}"`).toContain(
        testCase.sentinel
      );
      rendered[testCase.id] = svg;
    }
    return rendered;
  }

  it('renders all 33 normal diagrams across all 6 core types and enforces SVG equivalence / determinism', async () => {
    expect(EQUIVALENCE_CORPUS.length).toBeGreaterThanOrEqual(30);

    const mode = process.env.SVG_EQ_MODE;
    const baselinePath = process.env.SVG_EQ_BASELINE_PATH;
    const allowlist = new Set(
      (process.env.SVG_EQ_ALLOWLIST ?? '')
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean)
    );

    const rendered = await renderCorpus();

    if (mode === 'capture') {
      if (!baselinePath) {
        throw new Error('SVG_EQ_BASELINE_PATH is required when SVG_EQ_MODE=capture');
      }
      mkdirSync(dirname(baselinePath), { recursive: true });
      writeFileSync(baselinePath, JSON.stringify(rendered, null, 2), 'utf8');
      process.stdout.write(
        `\n[svg-equivalence] Captured ${Object.keys(rendered).length} baseline SVGs to ${baselinePath}\n`
      );
      expect(existsSync(baselinePath)).toBe(true);
      return;
    }

    if (mode === 'compare') {
      if (!baselinePath || !existsSync(baselinePath)) {
        throw new Error(
          `SVG_EQ_BASELINE_PATH must point to an existing baseline JSON when SVG_EQ_MODE=compare (got: ${baselinePath ?? 'undefined'})`
        );
      }
      const baseline = JSON.parse(readFileSync(baselinePath, 'utf8')) as Record<string, string>;
      let identicalCount = 0;
      const unexpectedDiffs: string[] = [];
      const allowlistedDiffs: string[] = [];

      for (const testCase of EQUIVALENCE_CORPUS) {
        const expectedSvg = baseline[testCase.id];
        const actualSvg = rendered[testCase.id];
        if (expectedSvg === actualSvg) {
          identicalCount++;
          continue;
        }
        const diffDetail =
          expectedSvg === undefined
            ? 'missing from baseline'
            : findFirstDiff(expectedSvg, actualSvg).summary;
        const entry = `- ${testCase.id}: ${diffDetail}`;
        if (allowlist.has(testCase.id)) {
          allowlistedDiffs.push(entry);
        } else {
          unexpectedDiffs.push(entry);
        }
      }

      const summaryLines = [
        `\n[svg-equivalence] Byte-for-byte identical: ${identicalCount} / ${EQUIVALENCE_CORPUS.length}`,
        ...(allowlistedDiffs.length > 0
          ? [
              `[svg-equivalence] Allowlisted diffs (${allowlistedDiffs.length}):`,
              ...allowlistedDiffs,
            ]
          : []),
        ...(unexpectedDiffs.length > 0
          ? [`[svg-equivalence] UNEXPECTED diffs (${unexpectedDiffs.length}):`, ...unexpectedDiffs]
          : []),
        '',
      ];
      process.stdout.write(summaryLines.join('\n'));

      expect(unexpectedDiffs).toEqual([]);
      return;
    }

    // Default CI mode: verify deterministic re-render stability on representative diagrams.
    const stabilityIds = new Set([
      'eq-01-flow-classic-td',
      'eq-06-flow-cjk-mixed',
      'eq-11-seq-alt-loop-opt',
      'eq-15-er-basic-relations',
      'eq-29-gantt-basic-sections',
      'eq-33-flow-html-double-quotes',
    ]);
    for (const [index, testCase] of EQUIVALENCE_CORPUS.entries()) {
      if (!stabilityIds.has(testCase.id)) {
        continue;
      }
      Math.random = createSeededRng(0x5a17 + index * 997);
      mermaidAPI.initialize({
        securityLevel: 'strict',
        deterministicIds: true,
        deterministicIDSeed: 'svg-eq-seed',
        logLevel: 'fatal',
        flowchart: { htmlLabels: testCase.htmlLabels ?? true },
      });
      const { svg: secondSvg } = await mermaidAPI.render(testCase.id, testCase.source);
      expect(secondSvg, `Deterministic re-render mismatch for ${testCase.id}`).toBe(
        rendered[testCase.id]
      );
    }
  });
});
