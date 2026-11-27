import * as graphlib from 'dagre-d3-es/src/graphlib/index.js';
import { layout as dagreLayout } from 'dagre-d3-es/src/dagre/index.js';
import type { MermaidConfig } from '../../config.type.js';
import { Diagram } from '../../Diagram.js';
import { cleanupComments } from '../../diagram-api/comments.js';
import { addDiagrams } from '../../diagram-api/diagram-orchestration.js';
import type { FlowDB } from '../../diagrams/flowchart/flowDb.js';
import { mermaidAPI } from '../../mermaidAPI.js';
import { preprocessDiagram } from '../../preprocess.js';
import { runLayeredLayoutCore } from '../../rendering-util/layout-algorithms/layered/layoutData.js';
import type { Edge, LayoutData, Node } from '../../rendering-util/types.js';
import { encodeEntities } from '../../utils.js';

export type BenchmarkScale = 'compact' | 'full';

export interface BenchmarkProfile {
  scale: BenchmarkScale;
  runs: number;
  flowchartNodes: number;
  sequenceActors: number;
  sequenceMessages: number;
  erEntities: number;
  classCount: number;
  stateCount: number;
  ganttTasks: number;
  hotspotTargetBytes: number;
}

export interface BenchmarkMetric {
  scenario: string;
  detail: string;
  runs: number;
  medianMs: number;
  minMs: number;
  maxMs: number;
}

export interface BenchmarkSuiteResult {
  profile: BenchmarkProfile;
  metrics: BenchmarkMetric[];
}

export const BENCHMARK_PROFILES: Record<BenchmarkScale, BenchmarkProfile> = {
  compact: {
    scale: 'compact',
    runs: 3,
    flowchartNodes: 150,
    sequenceActors: 15,
    sequenceMessages: 120,
    erEntities: 50,
    classCount: 50,
    stateCount: 50,
    ganttTasks: 80,
    hotspotTargetBytes: 20_480,
  },
  full: {
    scale: 'full',
    runs: 7,
    flowchartNodes: 500,
    sequenceActors: 30,
    sequenceMessages: 300,
    erEntities: 100,
    classCount: 100,
    stateCount: 100,
    ganttTasks: 150,
    hotspotTargetBytes: 20_480,
  },
};

const CJK_TERMS = [
  '网关入口',
  '身份鉴权',
  '订单核心',
  '库存锁定',
  '缓存刷新',
  '异步队列',
  '日志审计',
  '风控评估',
] as const;

const ENGLISH_TERMS = [
  'Gateway',
  'Auth',
  'Order',
  'Inventory',
  'Cache',
  'Queue',
  'Audit',
  'Risk',
] as const;

/**
 * Deterministic Mulberry32 pseudo-random generator for reproducible benchmark graphs.
 *
 * @param seed - Unsigned integer seed.
 * @returns Function returning floats in `[0, 1)`.
 */
export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d_2b_79_f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/**
 * Builds a deterministic Flowchart with nested subgraphs, mixed CJK/English labels,
 * class definitions, and approximately 1.4 edges per node.
 *
 * @param nodeCount - Number of leaf vertices.
 * @param seed - Deterministic generator seed.
 * @returns Generated diagram definition and expected counts.
 */
export function generateFlowchartWorkload(
  nodeCount: number,
  seed = 10_001
): { text: string; nodeCount: number; edgeCount: number; subgraphCount: number } {
  const rand = createSeededRandom(seed);
  const lines: string[] = [
    'flowchart TD',
    '  classDef primary fill:#eef4ff,stroke:#2563eb,color:#1e293b',
    '  classDef accent fill:#ecfdf5,stroke:#059669,color:#064e3b',
    '  classDef warn fill:#fffbeb,stroke:#d97706,color:#78350f',
    '  classDef muted fill:#f8fafc,stroke:#64748b,color:#334155',
  ];
  const classNames = ['primary', 'accent', 'warn', 'muted'] as const;

  const groupSize = Math.max(10, Math.floor(nodeCount / 10));
  const outerGroups = Math.ceil(nodeCount / groupSize);
  let subgraphCount = 0;

  for (let outer = 0; outer < outerGroups; outer++) {
    const start = outer * groupSize;
    const end = Math.min(nodeCount, start + groupSize);
    const mid = start + Math.floor((end - start) / 2);
    const outerLabel = `${ENGLISH_TERMS[outer % ENGLISH_TERMS.length]} ${CJK_TERMS[outer % CJK_TERMS.length]} ${outer}`;
    lines.push(`  subgraph SG_${outer}["${outerLabel}"]`);
    subgraphCount++;

    if (mid > start) {
      lines.push(`    subgraph SG_${outer}_A["子域A ${outer}"]`);
      subgraphCount++;
      for (let idx = start; idx < mid; idx++) {
        const label = `${ENGLISH_TERMS[idx % ENGLISH_TERMS.length]}_${idx} ${CJK_TERMS[idx % CJK_TERMS.length]}`;
        lines.push(`      N${idx}["${label}"]:::${classNames[idx % classNames.length]}`);
      }
      lines.push('    end');
    }

    if (end > mid) {
      lines.push(`    subgraph SG_${outer}_B["子域B ${outer}"]`);
      subgraphCount++;
      for (let idx = mid; idx < end; idx++) {
        const label = `${ENGLISH_TERMS[idx % ENGLISH_TERMS.length]}_${idx} ${CJK_TERMS[idx % CJK_TERMS.length]}`;
        lines.push(`      N${idx}["${label}"]:::${classNames[idx % classNames.length]}`);
      }
      lines.push('    end');
    }

    lines.push('  end');
  }

  const edgeSet = new Set<string>();
  const addEdge = (from: number, to: number): void => {
    if (from === to || from < 0 || to >= nodeCount || from > to) {
      return;
    }
    const key = `${from}-${to}`;
    if (edgeSet.has(key)) {
      return;
    }
    edgeSet.add(key);
    if (edgeSet.size % 5 === 0) {
      lines.push(`  N${from} -->|"步骤 ${edgeSet.size}"| N${to}`);
    } else {
      lines.push(`  N${from} --> N${to}`);
    }
  };

  for (let idx = 1; idx < nodeCount; idx++) {
    const parent = Math.max(0, idx - 1 - Math.floor(rand() * 3));
    addEdge(parent, idx);
  }

  const targetExtras = Math.floor(nodeCount * 0.42);
  let attempts = 0;
  while (edgeSet.size < nodeCount - 1 + targetExtras && attempts < targetExtras * 6) {
    attempts++;
    const from = Math.floor(rand() * (nodeCount - 2));
    const to = Math.min(nodeCount - 1, from + 2 + Math.floor(rand() * 10));
    addEdge(from, to);
  }

  return {
    text: lines.join('\n'),
    nodeCount,
    edgeCount: edgeSet.size,
    subgraphCount,
  };
}

/**
 * Builds a complex Sequence diagram with nested alt/loop/par blocks, balanced
 * activate/deactivate sequences, and CJK notes.
 *
 * @param actorCount - Number of declared participants.
 * @param messageCount - Number of message interactions.
 * @param seed - Deterministic generator seed.
 * @returns Generated diagram definition and expected counts.
 */
export function generateSequenceWorkload(
  actorCount: number,
  messageCount: number,
  seed = 20_002
): { text: string; actorCount: number; messageCount: number } {
  const rand = createSeededRandom(seed);
  const lines: string[] = ['sequenceDiagram', '  autonumber'];
  const activeDepth = new Map<string, number>();

  for (let idx = 0; idx < actorCount; idx++) {
    const id = `A${idx}`;
    const alias = `${ENGLISH_TERMS[idx % ENGLISH_TERMS.length]}_${idx} ${CJK_TERMS[idx % CJK_TERMS.length]}`;
    lines.push(`  participant ${id} as ${alias}`);
    activeDepth.set(id, 0);
  }

  const blockSize = 15;
  let emitted = 0;
  let blockIndex = 0;

  while (emitted < messageCount) {
    const remaining = messageCount - emitted;
    const chunk = Math.min(blockSize, remaining);
    const kind = blockIndex % 3;
    blockIndex++;

    if (kind === 0 && chunk >= 6) {
      lines.push(`  loop 批次轮询 ${blockIndex}`);
    } else if (kind === 1 && chunk >= 6) {
      lines.push(`  alt 校验通过 ${blockIndex}`);
    } else if (kind === 2 && chunk >= 6) {
      lines.push(`  par 并行分支 ${blockIndex}`);
    }

    const half = Math.floor(chunk / 2);
    for (let step = 0; step < chunk; step++) {
      if (chunk >= 6 && step === half) {
        if (kind === 1) {
          lines.push(`  else 降级处理 ${blockIndex}`);
        } else if (kind === 2) {
          lines.push(`  and 异步审计 ${blockIndex}`);
        }
      }

      const fromIdx = Math.floor(rand() * actorCount);
      let toIdx = Math.floor(rand() * actorCount);
      if (toIdx === fromIdx) {
        toIdx = (fromIdx + 1) % actorCount;
      }
      const from = `A${fromIdx}`;
      const to = `A${toIdx}`;
      const depthFrom = activeDepth.get(from) ?? 0;
      const depthTo = activeDepth.get(to) ?? 0;

      if (step % 3 === 0 && depthTo < 3) {
        lines.push(
          `    ${from}->>+${to}: 请求_${emitted} ${CJK_TERMS[emitted % CJK_TERMS.length]}`
        );
        activeDepth.set(to, depthTo + 1);
      } else if (step % 3 === 2 && depthFrom > 0) {
        lines.push(`    ${from}-->>-${to}: 响应_${emitted} 完成`);
        activeDepth.set(from, depthFrom - 1);
      } else {
        lines.push(`    ${from}->>${to}: 同步消息_${emitted}`);
      }

      if (emitted % 20 === 0) {
        lines.push(`    Note over ${from},${to}: 中文备注_${emitted} 检查状态与指标`);
      }
      emitted++;
    }

    if (chunk >= 6) {
      lines.push('  end');
    }
  }

  for (const [actorId, depth] of activeDepth.entries()) {
    for (let count = 0; count < depth; count++) {
      lines.push(`  deactivate ${actorId}`);
    }
  }

  return { text: lines.join('\n'), actorCount, messageCount: emitted };
}

/**
 * Builds an Entity Relationship diagram workload.
 *
 * @param entityCount - Number of entities to generate.
 * @param seed - Deterministic generator seed.
 * @returns Generated diagram definition and expected counts.
 */
export function generateErWorkload(
  entityCount: number,
  seed = 30_003
): { text: string; entityCount: number; relationshipCount: number } {
  const rand = createSeededRandom(seed);
  const lines: string[] = ['erDiagram'];

  for (let idx = 0; idx < entityCount; idx++) {
    lines.push(
      `  ENTITY_${idx} {`,
      `    int id_${idx} PK`,
      `    string title_${idx} "实体说明_${CJK_TERMS[idx % CJK_TERMS.length]}"`,
      `    datetime updated_at`,
      '  }'
    );
  }

  let relationshipCount = 0;
  const relSpecs = ['||--o{', '||--|{', '}o--||', '||--||'] as const;
  for (let idx = 1; idx < entityCount; idx++) {
    const parent = Math.max(0, idx - 1 - Math.floor(rand() * 4));
    const rel = relSpecs[idx % relSpecs.length];
    lines.push(`  ENTITY_${parent} ${rel} ENTITY_${idx} : "关联_${idx}"`);
    relationshipCount++;
  }

  return { text: lines.join('\n'), entityCount, relationshipCount };
}

/**
 * Builds a Class diagram workload with namespaces, methods, fields, and relations.
 *
 * @param classCount - Number of classes to generate.
 * @param seed - Deterministic generator seed.
 * @returns Generated diagram definition and expected counts.
 */
export function generateClassWorkload(
  classCount: number,
  seed = 40_004
): { text: string; classCount: number; relationCount: number } {
  const rand = createSeededRandom(seed);
  const lines: string[] = ['classDiagram'];
  const perNamespace = Math.max(5, Math.floor(classCount / 5));

  for (let idx = 0; idx < classCount; idx++) {
    if (idx % perNamespace === 0) {
      if (idx > 0) {
        lines.push('  }');
      }
      lines.push(`  namespace Module_${Math.floor(idx / perNamespace)} {`);
    }
    lines.push(
      `    class Service_${idx} {`,
      `      +String code_${idx}`,
      `      -int counter`,
      `      +execute(List~String~ items) bool`,
      '    }'
    );
  }
  lines.push('  }');

  let relationCount = 0;
  const arrows = ['<|--', '*--', 'o--', '-->'] as const;
  for (let idx = 1; idx < classCount; idx++) {
    const base = Math.max(0, idx - 1 - Math.floor(rand() * 5));
    const arrow = arrows[idx % arrows.length];
    lines.push(`  Service_${base} ${arrow} Service_${idx} : uses_${idx}`);
    relationCount++;
  }

  return { text: lines.join('\n'), classCount, relationCount };
}

/**
 * Builds a nested State diagram (v2) workload with composite states and transitions.
 *
 * @param stateCount - Number of leaf states to generate.
 * @returns Generated diagram definition and expected state count.
 */
export function generateStateWorkload(stateCount: number): {
  text: string;
  stateCount: number;
} {
  const lines: string[] = ['stateDiagram-v2', '  [*] --> Group_0'];
  const perGroup = 10;
  const groups = Math.ceil(stateCount / perGroup);

  for (let groupIdx = 0; groupIdx < groups; groupIdx++) {
    const start = groupIdx * perGroup;
    const end = Math.min(stateCount, start + perGroup);
    const mid = start + Math.floor((end - start) / 2);

    lines.push(`  state Group_${groupIdx} {`);
    lines.push(`    [*] --> S_${start}`);
    lines.push(`    state SubGroup_${groupIdx} {`);
    for (let idx = start; idx < mid; idx++) {
      lines.push(`      S_${idx} : 状态_${idx} ${CJK_TERMS[idx % CJK_TERMS.length]}`);
      if (idx > start) {
        lines.push(`      S_${idx - 1} --> S_${idx} : 迁移_${idx}`);
      }
    }
    lines.push('    }');

    for (let idx = mid; idx < end; idx++) {
      lines.push(`    S_${idx} : 节点_${idx}`);
      if (idx > mid) {
        lines.push(`    S_${idx - 1} --> S_${idx} : 下一步`);
      }
    }
    if (mid > start && end > mid) {
      lines.push(`    SubGroup_${groupIdx} --> S_${mid} : 完成子阶段`);
    }
    lines.push(`    S_${end - 1} --> [*]`);
    lines.push('  }');

    if (groupIdx > 0) {
      lines.push(`  Group_${groupIdx - 1} --> Group_${groupIdx} : 阶段切换_${groupIdx}`);
    }
  }

  lines.push(`  Group_${groups - 1} --> [*]`);
  return { text: lines.join('\n'), stateCount };
}

/**
 * Builds a Gantt chart workload with multiple sections, dependencies, and milestones.
 *
 * @param taskCount - Number of tasks to generate.
 * @returns Generated diagram definition and expected task count.
 */
export function generateGanttWorkload(taskCount: number): {
  text: string;
  taskCount: number;
} {
  const lines: string[] = [
    'gantt',
    '  title 研发迭代排期规划',
    '  dateFormat YYYY-MM-DD',
    '  excludes weekends',
  ];

  const sectionSize = 15;
  for (let idx = 0; idx < taskCount; idx++) {
    if (idx % sectionSize === 0) {
      const sectionNum = Math.floor(idx / sectionSize) + 1;
      lines.push(`  section 阶段_${sectionNum}_${CJK_TERMS[sectionNum % CJK_TERMS.length]}`);
    }
    const id = `t${idx}`;
    const label = `任务_${idx}_${ENGLISH_TERMS[idx % ENGLISH_TERMS.length]}`;
    if (idx === 0) {
      lines.push(`    ${label} :done, ${id}, 2026-01-05, 3d`);
    } else if (idx % 12 === 0) {
      lines.push(`    里程碑_${idx} :milestone, ${id}, after t${idx - 1}, 0d`);
    } else if (idx % 5 === 0) {
      lines.push(`    ${label} :crit, active, ${id}, after t${idx - 1}, 4d`);
    } else {
      lines.push(`    ${label} :${id}, after t${idx - 1}, 2d`);
    }
  }

  return { text: lines.join('\n'), taskCount };
}

/**
 * Builds a realistic ~20KB normal diagram string containing comments, style lines,
 * entity codes, HTML tags, and CJK labels for micro-hotspot benchmarking.
 *
 * @param targetBytes - Target approximate character length.
 * @returns Normal diagram text of at least `targetBytes` characters.
 */
export function generateNormalHotspotText(targetBytes = 20_480): string {
  const lines: string[] = [
    '---',
    'title: 性能基准常规图谱',
    '---',
    '%%{init: {"theme": "default"}}%%',
    'flowchart LR',
    '  classDef nodeStyle fill:#f1f5f9,stroke:#334155,color:#0f172a;',
  ];
  let idx = 0;
  let totalLength = lines.join('\n').length;

  while (totalLength < targetBytes) {
    const commentLine = `  %% 注释行 ${idx}: 常规业务处理链路节点定义与校验说明`;
    const nodeLine = `  Node_${idx}["<span class="badge">${ENGLISH_TERMS[idx % ENGLISH_TERMS.length]}_${idx} #lt;${CJK_TERMS[idx % CJK_TERMS.length]}#gt; #35;${idx}</span>"]`;
    const edgeLine =
      idx > 0 ? `  Node_${idx - 1} -->|"事件_${idx}"| Node_${idx}` : `  Node_${idx}:::nodeStyle`;
    const styleLine = `  style Node_${idx} fill:#e2e8f0,stroke:#475569;`;
    lines.push(commentLine, nodeLine, edgeLine, styleLine);
    totalLength += commentLine.length + nodeLine.length + edgeLine.length + styleLine.length + 4;
    idx++;
  }

  return lines.join('\n');
}

interface MeasuredFlowchartSpec {
  nodes: Node[];
  edges: Edge[];
  direction: string;
  config: MermaidConfig;
}

function buildMeasuredSpec(flowDb: FlowDB, seed = 50_005): MeasuredFlowchartSpec {
  const data = flowDb.getData();
  const rand = createSeededRandom(seed);
  const measuredNodes: Node[] = data.nodes.map((node) => {
    if (node.isGroup) {
      return {
        ...node,
        labelBBox: { width: 96, height: 22 },
      };
    }
    return {
      ...node,
      shape: node.shape ?? 'squareRect',
      width: 72 + Math.floor(rand() * 72),
      height: 38 + Math.floor(rand() * 24),
    };
  });

  const measuredEdges: Edge[] = data.edges.map((edge) => ({
    ...edge,
    ...(edge.label ? { width: 48, height: 20 } : {}),
  }));

  return {
    nodes: measuredNodes,
    edges: measuredEdges,
    direction: flowDb.getDirection() ?? 'TB',
    config: data.config,
  };
}

function cloneForLayered(spec: MeasuredFlowchartSpec): LayoutData {
  return {
    nodes: spec.nodes.map((node) => ({
      ...node,
      ...(node.labelBBox ? { labelBBox: { ...node.labelBBox } } : {}),
    })),
    edges: spec.edges.map((edge) => ({ ...edge })),
    config: spec.config,
    direction: spec.direction,
    nodeSpacing: 50,
    rankSpacing: 50,
    layoutAlgorithm: 'layered',
  };
}

function buildDagreGraph(spec: MeasuredFlowchartSpec): graphlib.Graph {
  const graph = new graphlib.Graph({ multigraph: true, compound: true });
  graph.setGraph({
    rankdir: spec.direction,
    nodesep: 50,
    ranksep: 50,
    marginx: 8,
    marginy: 8,
  });
  graph.setDefaultEdgeLabel(() => ({}));

  for (const node of spec.nodes) {
    if (node.isGroup) {
      graph.setNode(node.id, { clusterLabelPos: 'top' });
    } else {
      graph.setNode(node.id, {
        width: node.width ?? 100,
        height: node.height ?? 44,
      });
    }
  }
  for (const node of spec.nodes) {
    if (node.parentId) {
      graph.setParent(node.id, node.parentId);
    }
  }
  for (const edge of spec.edges) {
    if (!edge.start || !edge.end) {
      continue;
    }
    graph.setEdge(
      edge.start,
      edge.end,
      edge.label
        ? { width: edge.width ?? 48, height: edge.height ?? 20, labelpos: 'c' }
        : { width: 0, height: 0 },
      edge.id
    );
  }
  return graph;
}

function summarizeSamples(scenario: string, detail: string, samples: number[]): BenchmarkMetric {
  const sorted = [...samples].sort((left, right) => left - right);
  const medianMs = sorted[Math.floor(sorted.length / 2)] ?? 0;
  return {
    scenario,
    detail,
    runs: samples.length,
    medianMs,
    minMs: sorted[0] ?? 0,
    maxMs: sorted.at(-1) ?? 0,
  };
}

function timeSync<T = undefined>(
  scenario: string,
  detail: string,
  runs: number,
  fn: (input: T) => void,
  setup?: () => T
): BenchmarkMetric {
  fn(setup ? setup() : (undefined as T));
  const samples: number[] = [];
  for (let iteration = 0; iteration < runs; iteration++) {
    const prepared = setup ? setup() : (undefined as T);
    const started = performance.now();
    fn(prepared);
    samples.push(performance.now() - started);
  }
  return summarizeSamples(scenario, detail, samples);
}

async function timeAsync(
  scenario: string,
  detail: string,
  runs: number,
  fn: () => Promise<void>
): Promise<BenchmarkMetric> {
  await fn();
  const samples: number[] = [];
  for (let iteration = 0; iteration < runs; iteration++) {
    const started = performance.now();
    await fn();
    samples.push(performance.now() - started);
  }
  return summarizeSamples(scenario, detail, samples);
}

/**
 * Executes the complete multi-diagram parse, layout, and micro-hotspot benchmark suite.
 *
 * @param profileOverride - Optional profile overrides (defaults to `'compact'`).
 * @returns Collected median/min/max timing metrics.
 */
export async function runPerfBaseline(
  profileOverride: Partial<BenchmarkProfile> & { scale?: BenchmarkScale } = {}
): Promise<BenchmarkSuiteResult> {
  const baseProfile = BENCHMARK_PROFILES[profileOverride.scale ?? 'compact'];
  const profile: BenchmarkProfile = {
    ...baseProfile,
    ...profileOverride,
  };

  addDiagrams();
  mermaidAPI.initialize({
    securityLevel: 'strict',
    maxTextSize: 200_000,
    maxEdges: Math.max(500, profile.flowchartNodes * 2),
    logLevel: 'fatal',
  });

  try {
    const flowchart = generateFlowchartWorkload(profile.flowchartNodes);
    const sequence = generateSequenceWorkload(profile.sequenceActors, profile.sequenceMessages);
    const er = generateErWorkload(profile.erEntities);
    const classDiag = generateClassWorkload(profile.classCount);
    const stateDiag = generateStateWorkload(profile.stateCount);
    const ganttDiag = generateGanttWorkload(profile.ganttTasks);
    const normalHotspot = generateNormalHotspotText(profile.hotspotTargetBytes);

    const metrics: BenchmarkMetric[] = [];

    let parsedFlowDb: FlowDB | undefined;
    metrics.push(
      await timeAsync(
        `Flowchart Parse (${flowchart.nodeCount}N/${flowchart.edgeCount}E)`,
        `${flowchart.subgraphCount} subgraphs, ${flowchart.text.length} chars`,
        profile.runs,
        async () => {
          const diagram = await Diagram.fromText(flowchart.text);
          parsedFlowDb = diagram.db as FlowDB;
        }
      )
    );

    if (!parsedFlowDb) {
      throw new Error('Flowchart parse did not produce FlowDB instance');
    }
    const activeFlowDb = parsedFlowDb;

    let lastFlowNodeCount = 0;
    metrics.push(
      timeSync(
        `Flowchart flowDb.getData() (${flowchart.nodeCount}N)`,
        `${flowchart.edgeCount} edges + ${flowchart.subgraphCount} subgraphs`,
        profile.runs,
        () => {
          const data = activeFlowDb.getData();
          lastFlowNodeCount = data.nodes.length;
        }
      )
    );
    if (lastFlowNodeCount < flowchart.nodeCount) {
      throw new Error(`Expected >= ${flowchart.nodeCount} nodes from flowDb.getData()`);
    }

    const measuredSpec = buildMeasuredSpec(activeFlowDb);

    // Verify layout correctness before timing to guard against silent no-ops.
    const layeredProbe = cloneForLayered(measuredSpec);
    runLayeredLayoutCore(layeredProbe);
    const unplacedLeaf = layeredProbe.nodes.some(
      (node) => !node.isGroup && typeof node.x !== 'number'
    );
    const unroutedEdge = layeredProbe.edges.some((edge) => (edge.points?.length ?? 0) < 2);
    if (unplacedLeaf || unroutedEdge) {
      throw new Error('Layered layout left nodes unplaced or edges unrouted');
    }

    metrics.push(
      timeSync(
        `Flowchart Layout layered (${flowchart.nodeCount}N/${flowchart.edgeCount}E)`,
        'runLayeredLayoutCore headless',
        profile.runs,
        (layoutData) => {
          runLayeredLayoutCore(layoutData);
        },
        () => cloneForLayered(measuredSpec)
      )
    );

    metrics.push(
      timeSync(
        `Flowchart Layout dagre (${flowchart.nodeCount}N/${flowchart.edgeCount}E)`,
        'dagreLayout compound graph headless',
        profile.runs,
        (graph) => {
          dagreLayout(graph, {});
        },
        () => buildDagreGraph(measuredSpec)
      )
    );

    metrics.push(
      await timeAsync(
        `Sequence Parse (${sequence.actorCount}A/${sequence.messageCount}M)`,
        `nested alt/loop/par, ${sequence.text.length} chars`,
        profile.runs,
        async () => {
          await Diagram.fromText(sequence.text);
        }
      )
    );

    metrics.push(
      await timeAsync(
        `ER Parse (${er.entityCount} entities)`,
        `${er.relationshipCount} relations, ${er.text.length} chars`,
        profile.runs,
        async () => {
          await Diagram.fromText(er.text);
        }
      )
    );

    metrics.push(
      await timeAsync(
        `Class Parse (${classDiag.classCount} classes)`,
        `${classDiag.relationCount} relations, ${classDiag.text.length} chars`,
        profile.runs,
        async () => {
          await Diagram.fromText(classDiag.text);
        }
      )
    );

    metrics.push(
      await timeAsync(
        `State Parse (${stateDiag.stateCount} nested states)`,
        `composite states, ${stateDiag.text.length} chars`,
        profile.runs,
        async () => {
          await Diagram.fromText(stateDiag.text);
        }
      )
    );

    metrics.push(
      await timeAsync(
        `Gantt Parse (${ganttDiag.taskCount} tasks)`,
        `after chains & milestones, ${ganttDiag.text.length} chars`,
        profile.runs,
        async () => {
          await Diagram.fromText(ganttDiag.text);
        }
      )
    );

    const hotspotRuns = Math.max(profile.runs, 7);
    metrics.push(
      timeSync(
        'Micro: encodeEntities (20KB normal)',
        `${normalHotspot.length} chars`,
        hotspotRuns,
        () => {
          encodeEntities(normalHotspot);
        }
      )
    );

    metrics.push(
      timeSync(
        'Micro: cleanupComments (20KB normal)',
        `${normalHotspot.length} chars`,
        hotspotRuns,
        () => {
          cleanupComments(normalHotspot);
        }
      )
    );

    metrics.push(
      timeSync(
        'Micro: preprocessDiagram (20KB normal)',
        `${normalHotspot.length} chars`,
        hotspotRuns,
        () => {
          preprocessDiagram(normalHotspot);
        }
      )
    );

    return { profile, metrics };
  } finally {
    mermaidAPI.globalReset();
  }
}

/**
 * Formats benchmark results into an aligned Markdown table suitable for baseline tracking.
 *
 * @param result - Completed benchmark suite output.
 * @returns Multi-line Markdown summary string.
 */
export function formatBenchmarkTable(result: BenchmarkSuiteResult): string {
  const header = [
    `Mermaid Performance Baseline (scale=${result.profile.scale}, runs=${result.profile.runs} after 1 warmup)`,
    '| Scenario | Detail | Runs | Median (ms) | Min (ms) | Max (ms) |',
    '|---|---|---:|---:|---:|---:|',
  ];
  const rows = result.metrics.map(
    (metric) =>
      `| ${metric.scenario} | ${metric.detail} | ${metric.runs} | ${metric.medianMs.toFixed(2)} | ${metric.minMs.toFixed(2)} | ${metric.maxMs.toFixed(2)} |`
  );
  return [...header, ...rows].join('\n');
}
