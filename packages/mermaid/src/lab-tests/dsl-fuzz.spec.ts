import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Diagram } from '../Diagram.js';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import type { ClassDB } from '../diagrams/class/classDb.js';
import type { ErDB } from '../diagrams/er/erDb.js';
import type { FlowDB } from '../diagrams/flowchart/flowDb.js';
import type { SequenceDB } from '../diagrams/sequence/sequenceDb.js';
import type { StateDB } from '../diagrams/state/stateDb.js';
import { mermaidAPI } from '../mermaidAPI.js';
import { decodeEntities, encodeEntities } from '../utils.js';
import { createSeededRandom } from './benchmarks/perf-baseline.js';

interface GanttDbLike {
  getTasks: () => unknown[];
  getSections: () => string[];
}

const CJK_CHUNK = '简体中文核心引擎日本語パイプライン한국어분산아키텍처';
const ZWJ_EMOJIS = '👨‍👩‍👧‍👦 👩‍💻 🏳️‍🌈 🧑‍🔬';
const RTL_MIX = 'معالجة البيانات العربية עיבוד נתונים בעברית';
const COMBINING_ACCENTS = 'Re\u0301sume\u0301 nai\u0308ve Z\u0301a\u0302l\u0303g\u0304o\u0305';

function makeLongUnicodeLabel(repeatCount: number): string {
  const repeated = CJK_CHUNK.repeat(repeatCount);
  return `${repeated} ${ZWJ_EMOJIS} ${RTL_MIX} ${COMBINING_ACCENTS}`;
}

const MALFORMED_SNIPPETS = [
  '[[[((( {{{',
  ']]]))) }}}',
  '"unclosed double quote',
  '`unclosed backtick',
  'A -->',
  'A -.->',
  'end\nend\nend',
  '%%{init: {{{broken',
  '---\nconfig: [unclosed\n---',
  'subgraph\n  A[unclosed\n',
  ':::missingClass;;;',
  'A["broken \\" quote] --> B(((',
  'loop\n  alt\n    else\n',
  'state Outer {\n  state Inner {\n',
  'class Broken {\n  +unclosed(\n',
  'ENTITY_A ||--o{',
  'task :bad_date, after missing, ???',
  `${ZWJ_EMOJIS} ${RTL_MIX} [[{((`,
] as const;

function generateMalformedInputs(
  header: string,
  diagramTokens: readonly string[],
  seed: number,
  count: number
): string[] {
  const rand = createSeededRandom(seed);
  const inputs: string[] = [];

  for (let idx = 0; idx < count; idx++) {
    const lineCount = 2 + Math.floor(rand() * 5);
    const lines: string[] = [header];
    for (let lineIdx = 0; lineIdx < lineCount; lineIdx++) {
      const snippet = MALFORMED_SNIPPETS[Math.floor(rand() * MALFORMED_SNIPPETS.length)];
      const token = diagramTokens[Math.floor(rand() * diagramTokens.length)];
      lines.push(lineIdx % 2 === 0 ? `  ${token} ${snippet}` : `  ${snippet} ${token}`);
    }
    inputs.push(lines.join('\n'));
  }

  return inputs;
}

describe('Multi-Diagram DSL Fuzzing & Boundary Suite', () => {
  beforeAll(() => {
    addDiagrams();
  });

  afterAll(() => {
    mermaidAPI.globalReset();
  });

  beforeEach(() => {
    mermaidAPI.initialize({
      securityLevel: 'strict',
      maxTextSize: 200_000,
      logLevel: 'fatal',
    });
  });

  describe('Extreme valid boundaries across all 6 core diagram types', () => {
    it('Flowchart: parses ultra-long CJK/ZWJ/RTL/entity labels and 8-level nested subgraphs', async () => {
      const longLabel = makeLongUnicodeLabel(25);
      expect(longLabel.length).toBeGreaterThan(700);

      const lines: string[] = ['flowchart TD'];
      const depth = 8;
      for (let level = 0; level < depth; level++) {
        lines.push(
          `${'  '.repeat(level + 1)}subgraph SG_${level}["层级_${level} ${ZWJ_EMOJIS} #lt;域#gt;"]`
        );
        lines.push(
          `${'  '.repeat(level + 2)}N_${level}["节点_${level}: ${level === 0 ? longLabel : `${CJK_CHUNK} #amp; #35;${level}`}"]`
        );
      }
      for (let level = depth - 1; level >= 0; level--) {
        lines.push(`${'  '.repeat(level + 1)}end`);
      }
      for (let level = 1; level < depth; level++) {
        lines.push(`  N_${level - 1} -->|"过渡_${level} #lt;ok#gt;"| N_${level}`);
      }

      const source = lines.join('\n');
      const parsed = await mermaidAPI.parse(source);
      expect(parsed.diagramType).toBe('flowchart-v2');

      const diagram = await Diagram.fromText(source);
      const flowDb = diagram.db as FlowDB;
      expect(flowDb.getVertices().size).toBe(depth);
      expect(flowDb.getSubGraphs()).toHaveLength(depth);
      expect(flowDb.getEdges()).toHaveLength(depth - 1);

      const firstVertex = flowDb.getVertices().get('N_0');
      expect(firstVertex?.text).toContain('简体中文核心引擎');
      expect(firstVertex?.text).toContain('👨‍👩‍👧‍👦');
      expect(firstVertex?.text).toContain('معالجة');

      const secondVertex = flowDb.getVertices().get('N_1');
      const decoded = decodeEntities(secondVertex?.text ?? '');
      expect(decoded).toContain('&amp;');
      expect(decoded).toContain('&#35;');
    });

    it('Sequence: parses deeply nested loop/alt/opt/par/critical/break blocks with CJK, ZWJ emoji, and balanced activations', async () => {
      const longMsg = makeLongUnicodeLabel(18);
      const source = [
        'sequenceDiagram',
        '  autonumber',
        `  participant GW as 网关服务 ${ZWJ_EMOJIS}`,
        '  participant Auth as 鉴权中心 日本語',
        '  participant Core as 核心引擎 한국어',
        '  participant DB as 存储层 معالجة',
        '  loop 重试循环 3次',
        '    GW->>+Auth: 发起鉴权 #lt;token#gt;',
        '    alt 令牌有效',
        '      opt 命中灰度路由',
        '        par 并行处理分支',
        `          Auth->>+Core: ${longMsg}`,
        '          critical 事务提交',
        '            Core->>+DB: 写入主库',
        '            DB-->>-Core: 提交成功',
        '          option 写入超时',
        '            break 触发熔断保护',
        '              Core-->>Auth: 熔断响应 #35;503',
        '            end',
        '          end',
        '          Core-->>-Auth: 处理完成',
        '        and 异步审计分支',
        '          Note over GW,DB: 多语言备注 👩‍💻 עיבוד נתונים',
        '        end',
        '      end',
        '    else 令牌失效',
        '      Auth-->>GW: 拒绝访问 #amp; 记录告警',
        '    end',
        '    deactivate Auth',
        '  end',
      ].join('\n');

      const parsed = await mermaidAPI.parse(source);
      expect(parsed.diagramType).toBe('sequence');

      const diagram = await Diagram.fromText(source);
      const seqDb = diagram.db as SequenceDB;
      const messages = seqDb.getMessages();
      expect(seqDb.getActors().size).toBe(4);
      expect(messages.length).toBeGreaterThanOrEqual(20);
      expect(messages.some((msg) => msg.type === seqDb.LINETYPE.AUTONUMBER)).toBe(true);
      expect(messages.some((msg) => msg.type === seqDb.LINETYPE.LOOP_START)).toBe(true);
      expect(messages.some((msg) => msg.type === seqDb.LINETYPE.ALT_START)).toBe(true);
      expect(messages.some((msg) => msg.type === seqDb.LINETYPE.OPT_START)).toBe(true);
      expect(messages.some((msg) => msg.type === seqDb.LINETYPE.PAR_START)).toBe(true);
      expect(messages.some((msg) => msg.type === seqDb.LINETYPE.CRITICAL_START)).toBe(true);
      expect(messages.some((msg) => msg.type === seqDb.LINETYPE.BREAK_START)).toBe(true);
      expect(messages.some((msg) => msg.type === seqDb.LINETYPE.NOTE)).toBe(true);
    });

    it('ER: parses 5-level nested subgraphs with long CJK/unicode entity comments and relationships', async () => {
      const longComment = makeLongUnicodeLabel(16);
      const lines: string[] = ['erDiagram'];
      const depth = 5;

      for (let level = 0; level < depth; level++) {
        lines.push(`${'  '.repeat(level + 1)}subgraph SG_ER_${level}["数据域_${level}"]`);
        lines.push(`${'  '.repeat(level + 2)}ENT_${level} {`);
        lines.push(`${'  '.repeat(level + 3)}int id_${level} PK`);
        lines.push(
          `${'  '.repeat(level + 3)}string desc_${level} "${level === 0 ? longComment : `${CJK_CHUNK} ${ZWJ_EMOJIS}`}"`
        );
        lines.push(`${'  '.repeat(level + 2)}}`);
      }
      for (let level = depth - 1; level >= 0; level--) {
        lines.push(`${'  '.repeat(level + 1)}end`);
      }
      for (let level = 1; level < depth; level++) {
        lines.push(`  ENT_${level - 1} ||--o{ ENT_${level} : "关联关系_${level} 👩‍💻"`);
      }

      const source = lines.join('\n');
      const parsed = await mermaidAPI.parse(source);
      expect(parsed.diagramType).toBe('er');

      const diagram = await Diagram.fromText(source);
      const erDb = diagram.db as ErDB;
      expect(erDb.getEntities().size).toBe(depth);
      expect(erDb.getRelationships()).toHaveLength(depth - 1);
    });

    it('State v2: parses 6-level nested composite states with concurrent dividers and unicode descriptions', async () => {
      const longDesc = makeLongUnicodeLabel(16);
      const lines: string[] = ['stateDiagram-v2', '  [*] --> Level_0'];
      const depth = 6;

      for (let level = 0; level < depth; level++) {
        lines.push(`${'  '.repeat(level + 1)}state Level_${level} {`);
        lines.push(`${'  '.repeat(level + 2)}[*] --> Leaf_${level}`);
        lines.push(
          `${'  '.repeat(level + 2)}Leaf_${level} : ${level === 0 ? longDesc : `状态_${level} ${ZWJ_EMOJIS}`}`
        );
        if (level < depth - 1) {
          lines.push(`${'  '.repeat(level + 2)}Leaf_${level} --> Level_${level + 1}`);
        }
      }
      lines.push(`${'  '.repeat(depth + 1)}--`);
      lines.push(`${'  '.repeat(depth + 1)}[*] --> ParallelLeaf`);
      lines.push(`${'  '.repeat(depth + 1)}ParallelLeaf : 并行子状态 한국어`);
      lines.push(`${'  '.repeat(depth + 1)}ParallelLeaf --> [*]`);
      for (let level = depth - 1; level >= 0; level--) {
        lines.push(`${'  '.repeat(level + 1)}}`);
      }
      lines.push('  Level_0 --> [*]');

      const source = lines.join('\n');
      const parsed = await mermaidAPI.parse(source);
      expect(parsed.diagramType).toBe('stateDiagram');

      const diagram = await Diagram.fromText(source);
      const stateDb = diagram.db as StateDB;
      const data = stateDb.getData();
      expect(data.nodes.length).toBeGreaterThanOrEqual(depth * 2);
      expect(data.edges.length).toBeGreaterThanOrEqual(depth);
    });

    it('Class: parses namespaces, deeply nested generics, annotations, CJK labels, and notes', async () => {
      const longNote = makeLongUnicodeLabel(16);
      const source = [
        'classDiagram',
        '  namespace PlatformCore {',
        '    class Repository~T~ {',
        '      <<interface>>',
        '      +Map~String, List~T~~ cache',
        '      +findAll(String query) List~T~',
        '    }',
        '    class OrderRepo["订单仓储 👩‍💻"] {',
        '      -int retries',
        '      +save(Order entity) bool',
        '    }',
        '  }',
        '  namespace DomainModel {',
        '    class Order["订单实体 日本語"] {',
        '      +String id',
        '      +Decimal amount',
        '    }',
        '    class AuditRecord["审计记录 한국어"] {',
        '      +DateTime createdAt',
        '    }',
        '  }',
        '  Repository <|.. OrderRepo : 实现',
        '  OrderRepo --> Order : 持久化',
        '  Order *-- AuditRecord : 包含',
        `  note for Order "${longNote}"`,
      ].join('\n');

      const parsed = await mermaidAPI.parse(source);
      expect(parsed.diagramType).toBe('classDiagram');

      const diagram = await Diagram.fromText(source);
      const classDb = diagram.db as ClassDB;
      expect(classDb.getClasses().size).toBe(4);
      expect(classDb.getRelations()).toHaveLength(3);
      expect(classDb.getNotes().size).toBe(1);
    });

    it('Gantt: parses CJK/ZWJ sections, milestones, excludes, tickInterval, and 20-task after chains', async () => {
      const longTask = `${CJK_CHUNK.repeat(10)} ${ZWJ_EMOJIS}`;
      const lines: string[] = [
        'gantt',
        `  title 全球发布计划 ${ZWJ_EMOJIS} ${RTL_MIX}`,
        '  dateFormat YYYY-MM-DD',
        '  tickInterval 1week',
        '  excludes weekends',
        '  section 架构设计 日本語',
        `    ${longTask} :done, t0, 2026-02-02, 3d`,
      ];

      for (let idx = 1; idx < 20; idx++) {
        if (idx === 10) {
          lines.push('  section 压测验收 한국어');
        }
        if (idx % 7 === 0) {
          lines.push(`    关键里程碑_${idx} :milestone, t${idx}, after t${idx - 1}, 0d`);
        } else {
          lines.push(`    执行任务_${idx} :active, t${idx}, after t${idx - 1}, 2d`);
        }
      }

      const source = lines.join('\n');
      const parsed = await mermaidAPI.parse(source);
      expect(parsed.diagramType).toBe('gantt');

      const diagram = await Diagram.fromText(source);
      const ganttDb = diagram.db as unknown as GanttDbLike;
      expect(ganttDb.getSections()).toHaveLength(2);
      expect(ganttDb.getTasks()).toHaveLength(20);
    });

    it('handles CRLF line endings, comments, trailing semicolons, and entity encode/decode round-trip', async () => {
      const crlfDiagram = [
        '%% Leading comment line',
        'flowchart LR;',
        '  %% Mid-diagram comment',
        '  A["#lt;tag#gt; #amp; #35;42"] --> B["中文结束"];',
      ].join('\r\n');

      const parsed = await mermaidAPI.parse(crlfDiagram);
      expect(parsed.diagramType).toBe('flowchart-v2');

      const encoded = encodeEntities('Label #lt;script#gt; #amp; #35;99;');
      expect(encoded).not.toContain('#lt;');
      expect(decodeEntities(encoded)).toBe('Label &lt;script&gt; &amp; &#35;99;');
    });

    it('rejects empty, whitespace-only, and comment-only inputs cleanly', async () => {
      const empties = ['', '   \n\t\r\n  ', '%% only a comment\n%% second comment\n'];
      for (const input of empties) {
        const suppressed = await mermaidAPI.parse(input, { suppressErrors: true });
        expect(suppressed).toBe(false);
        await expect(mermaidAPI.parse(input)).rejects.toThrow();
      }
    });
  });

  describe('Seeded malformed fuzz bombardment & parser recovery across all 6 core diagrams', () => {
    const diagramSuites: {
      name: string;
      header: string;
      tokens: readonly string[];
      seed: number;
      guaranteedInvalid: string;
      recoveryDiagram: string;
      expectedType: string;
      assertRecoveryDb: (db: unknown) => void;
    }[] = [
      {
        name: 'flowchart',
        header: 'flowchart TD',
        tokens: ['A[ok]', '-->', 'subgraph', 'end', 'style A fill:#f00', 'B((x))'],
        seed: 11_001,
        guaranteedInvalid: 'flowchart TD\n  A[unclosed --> (((\n  subgraph\n',
        recoveryDiagram: 'flowchart TD\n  R1[Start] --> R2[End]\n  R2 --> R3[Done]',
        expectedType: 'flowchart-v2',
        assertRecoveryDb: (db) => {
          const flowDb = db as FlowDB;
          expect(flowDb.getVertices().size).toBe(3);
          expect(flowDb.getEdges()).toHaveLength(2);
        },
      },
      {
        name: 'sequenceDiagram',
        header: 'sequenceDiagram',
        tokens: ['Alice->>Bob:', 'activate Alice', 'deactivate Ghost', 'alt', 'else', 'end'],
        seed: 22_002,
        guaranteedInvalid: 'sequenceDiagram\n  Alice->>Bob: hi\n  deactivate NeverActivated\n',
        recoveryDiagram:
          'sequenceDiagram\n  participant A\n  participant B\n  A->>+B: ping\n  B-->>-A: pong',
        expectedType: 'sequence',
        assertRecoveryDb: (db) => {
          const seqDb = db as SequenceDB;
          expect(seqDb.getActors().size).toBe(2);
          expect(seqDb.getMessages().length).toBeGreaterThanOrEqual(2);
        },
      },
      {
        name: 'erDiagram',
        header: 'erDiagram',
        tokens: ['USER ||--o{ ORDER :', 'USER {', 'int id PK', '}', 'subgraph SG'],
        seed: 33_003,
        guaranteedInvalid: 'erDiagram\n  USER ||--o{\n  BROKEN { int\n',
        recoveryDiagram: 'erDiagram\n  USER ||--o{ ORDER : places\n  ORDER ||--|{ ITEM : has',
        expectedType: 'er',
        assertRecoveryDb: (db) => {
          const erDb = db as ErDB;
          expect(erDb.getEntities().size).toBe(3);
          expect(erDb.getRelationships()).toHaveLength(2);
        },
      },
      {
        name: 'stateDiagram-v2',
        header: 'stateDiagram-v2',
        tokens: ['[*] --> S1', 'state Composite {', '}', '--', 'note right of S1'],
        seed: 44_004,
        guaranteedInvalid: 'stateDiagram-v2\n  state Broken {\n    [*] --> (((\n',
        recoveryDiagram: 'stateDiagram-v2\n  [*] --> Idle\n  Idle --> Active\n  Active --> [*]',
        expectedType: 'stateDiagram',
        assertRecoveryDb: (db) => {
          const stateDb = db as StateDB;
          const data = stateDb.getData();
          expect(data.nodes.length).toBeGreaterThanOrEqual(4);
          expect(data.edges.length).toBeGreaterThanOrEqual(3);
        },
      },
      {
        name: 'classDiagram',
        header: 'classDiagram',
        tokens: ['class Foo {', '}', 'Foo <|-- Bar', 'namespace NS {', '+method()'],
        seed: 55_005,
        guaranteedInvalid: 'classDiagram\n  class Broken {\n    +bad((((\n  namespace {\n',
        recoveryDiagram: 'classDiagram\n  class Animal\n  class Dog\n  Animal <|-- Dog',
        expectedType: 'classDiagram',
        assertRecoveryDb: (db) => {
          const classDb = db as ClassDB;
          expect(classDb.getClasses().size).toBe(2);
          expect(classDb.getRelations()).toHaveLength(1);
        },
      },
      {
        name: 'gantt',
        header: 'gantt\n  dateFormat YYYY-MM-DD',
        tokens: ['section S1', 'Task :t1, 2026-01-01, 2d', 'after missing', 'milestone', 'click'],
        seed: 66_006,
        guaranteedInvalid: 'gantt\n  dateFormat YYYY-MM-DD\n  :::invalid_token{{{\n',
        recoveryDiagram:
          'gantt\n  dateFormat YYYY-MM-DD\n  section Recovery\n  Task1 :r1, 2026-01-01, 2d\n  Task2 :r2, after r1, 3d',
        expectedType: 'gantt',
        assertRecoveryDb: (db) => {
          const ganttDb = db as GanttDbLike;
          expect(ganttDb.getSections()).toHaveLength(1);
          expect(ganttDb.getTasks()).toHaveLength(2);
        },
      },
    ];

    for (const suite of diagramSuites) {
      it(`${suite.name}: handles 16 seeded malformed fuzz inputs without hanging and recovers cleanly`, async () => {
        const malformedInputs = generateMalformedInputs(suite.header, suite.tokens, suite.seed, 16);

        const started = performance.now();
        let rejectedCount = 0;

        for (const payload of malformedInputs) {
          const result = await mermaidAPI.parse(payload, { suppressErrors: true });
          if (result === false) {
            rejectedCount++;
          } else {
            expect(typeof result.diagramType).toBe('string');
          }
        }

        const elapsedMs = performance.now() - started;
        expect(elapsedMs).toBeLessThan(5_000);
        expect(rejectedCount).toBeGreaterThan(0);

        // Guaranteed invalid input must throw when suppressErrors is omitted.
        await expect(mermaidAPI.parse(suite.guaranteedInvalid)).rejects.toThrow();

        // Parser and DB recovery invariant after fuzz bombardment.
        const recoveredParse = await mermaidAPI.parse(suite.recoveryDiagram);
        expect(recoveredParse.diagramType).toBe(suite.expectedType);

        const recoveredDiagram = await Diagram.fromText(suite.recoveryDiagram);
        suite.assertRecoveryDb(recoveredDiagram.db);
      });
    }
  });

  it('maintains sequential cross-diagram parsing stability across all 6 core types', async () => {
    const flow = await Diagram.fromText('flowchart LR\n  A --> B');
    expect((flow.db as FlowDB).getVertices().size).toBe(2);

    const seq = await Diagram.fromText('sequenceDiagram\n  Alice->>Bob: hello');
    expect((seq.db as SequenceDB).getActors().size).toBe(2);

    const er = await Diagram.fromText('erDiagram\n  A ||--o{ B : rel');
    expect((er.db as ErDB).getEntities().size).toBe(2);

    const state = await Diagram.fromText('stateDiagram-v2\n  [*] --> Ready\n  Ready --> [*]');
    expect((state.db as StateDB).getData().nodes.length).toBeGreaterThanOrEqual(3);

    const cls = await Diagram.fromText('classDiagram\n  A <|-- B');
    expect((cls.db as ClassDB).getClasses().size).toBe(2);

    const gantt = await Diagram.fromText(
      'gantt\n  dateFormat YYYY-MM-DD\n  section S\n  T1 :a, 2026-01-01, 1d'
    );
    expect((gantt.db as unknown as GanttDbLike).getTasks()).toHaveLength(1);

    // Return to flowchart and ensure counts start fresh.
    const flowAgain = await Diagram.fromText('flowchart TD\n  X --> Y\n  Y --> Z');
    expect((flowAgain.db as FlowDB).getVertices().size).toBe(3);
    expect((flowAgain.db as FlowDB).getEdges()).toHaveLength(2);
  });
});
