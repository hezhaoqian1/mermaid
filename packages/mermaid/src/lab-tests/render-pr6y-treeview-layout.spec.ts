import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import { mermaidAPI } from '../mermaidAPI.js';
import { detectIcon, getNodeIcon } from '../diagrams/treeView/icons.js';
import {
  computeTreeViewLayout,
  estimateTreeViewTextWidth,
  parseTreeViewFontSizePx,
  TREEVIEW_ICON_SIZE,
  treeViewLabelKey,
  wrapTreeViewDescription,
} from '../diagrams/treeView/treeViewLayout.js';
import type { Node, NodeType } from '../diagrams/treeView/types.js';

function makeNode(
  id: number,
  name: string,
  nodeType: NodeType,
  opts: {
    level?: number;
    cssClass?: string;
    icon?: string;
    description?: string;
    children?: Node[];
  } = {}
): Node {
  return {
    id,
    level: opts.level ?? 0,
    name,
    nodeType,
    cssClass: opts.cssClass,
    icon: opts.icon,
    description: opts.description,
    children: opts.children ?? [],
  };
}

describe('PR #R6Y treeView-beta pure layout helpers', () => {
  it('wraps pure CJK, mixed CJK+Latin, and CJK/ASCII bracketed punctuation cleanly in O(L) time with zero spurious hyphens', () => {
    // 1. Pure CJK long description (zero ASCII, zero spaces)
    const pureCjk =
      '分布式订单履约中心核心状态机与异步补偿编排引擎负责处理全链路库存预占扣减释放以及高并发场景下的资金安全对账核销流程';
    const pureWrapped = wrapTreeViewDescription(pureCjk, 340, 16);
    expect(pureWrapped.lines.length).toBeGreaterThanOrEqual(3);
    expect(pureWrapped.lines.join('')).toBe(pureCjk);
    for (const line of pureWrapped.lines) {
      expect(line).not.toContain('-');
      expect(line.length).toBeGreaterThanOrEqual(4);
    }

    // 2. Mixed CJK + Latin identifiers (keeps English tokens atomic without mid-word breaks)
    const mixedCjkLatin =
      '核心订单服务通过 OrderSagaOrchestrator 与 PaymentGatewayAdapter 协同消费 Kafka 队列并在 RedisCluster 写入幂等键';
    const mixedWrapped = wrapTreeViewDescription(mixedCjkLatin, 360, 16);
    expect(mixedWrapped.lines.length).toBeGreaterThanOrEqual(2);
    const joinedMixed = mixedWrapped.lines.join(' ');
    for (const token of [
      'OrderSagaOrchestrator',
      'PaymentGatewayAdapter',
      'Kafka',
      'RedisCluster',
    ]) {
      expect(
        mixedWrapped.lines.some((line) => line.includes(token)),
        `Expected atomic Latin token "${token}" not to be split across lines: ${JSON.stringify(mixedWrapped.lines)}`
      ).toBe(true);
    }
    expect(joinedMixed).not.toMatch(/-\s/);

    // 3. CJK with CJK and ASCII brackets and punctuation (strict no-line-start / no-line-end rules)
    const bracketedCjk =
      '金融合规审计模块（含《网络安全法》与《数据安全法》条目核对）、【高危操作拦截】与「异常流水自动冻结」；支持(v3.2)[严格模式]：确保零遗漏！';
    const bracketWrapped = wrapTreeViewDescription(bracketedCjk, 340, 16);
    expect(bracketWrapped.lines.length).toBeGreaterThanOrEqual(3);
    expect(bracketWrapped.lines.join('')).toBe(bracketedCjk);
    for (const line of bracketWrapped.lines) {
      expect(line).not.toMatch(/^-|-$/);
      expect(line[0]).not.toMatch(/^[!%),.:;?\]}’”、。》」』】！），：；？]/);
      expect(line.at(-1)).not.toMatch(/[([{‘“《「『【（]$/);
    }

    // 4. Long URL breaks cleanly on delimiter boundaries without overflowing width
    const urlSample =
      '设备指纹风险画像核验模块，详情见 https://internal.risk-platform.example.com/docs/fingerprint-v3-spec';
    const urlWrapped = wrapTreeViewDescription(urlSample, 360, 16);
    expect(urlWrapped.lines.length).toBeGreaterThanOrEqual(2);
    expect(urlWrapped.maxLineWidth).toBeLessThanOrEqual(385);

    // 5. Explicit multiline newlines (\n, \r\n, and bare \r) preserved without stack overflow
    const multiPara = wrapTreeViewDescription(
      '第一段说明\n第二段说明\r第三段说明\r\n第四段说明',
      400,
      16
    );
    expect(multiPara.lines).toEqual(['第一段说明', '第二段说明', '第三段说明', '第四段说明']);

    // Consecutive opening quotes/brackets must not be left dangling at line end
    const consecutiveOpen = wrapTreeViewDescription(
      '核心支付对账系统说明文字测试“（重要规则与容灾演练条目）”，请严格核对。',
      220,
      16
    );
    for (const line of consecutiveOpen.lines) {
      expect(line.at(-1)).not.toMatch(/[([{‘“《「『【（]$/);
    }

    // 6. Surrogate-pair CJK Extension B & emoji width estimation
    expect(estimateTreeViewTextWidth('𠮷🚀', 16)).toBeGreaterThanOrEqual(32);

    // 7. Font size parser sanitization
    expect(parseTreeViewFontSizePx('20px')).toBe(20);
    expect(parseTreeViewFontSizePx('1.5rem')).toBe(24);
    expect(parseTreeViewFontSizePx('12pt')).toBe(16);
    expect(parseTreeViewFontSizePx(18)).toBe(18);
    expect(parseTreeViewFontSizePx('NaNpx')).toBe(16);
    expect(parseTreeViewFontSizePx('-10px')).toBe(16);
    expect(parseTreeViewFontSizePx(Number.NaN)).toBe(16);

    // 8. Linear-time O(L) stress test on 4,000-char payload
    const huge = '分布式链路追踪异步批量导出器与PaymentGateway背压保护，'.repeat(140);
    const t0 = performance.now();
    const hugeWrapped = wrapTreeViewDescription(huge, 420, 16);
    const elapsed = performance.now() - t0;
    expect(hugeWrapped.lines.length).toBeGreaterThan(20);
    expect(elapsed).toBeLessThan(80);
  });

  it('eliminates root negative-X stub, aligns highlight right edges uniformly, centers icons, and syncs vertical trunks to firstLineCenterY', () => {
    const leafA = makeNode(4, 'OrderSagaOrchestrator.ts', 'file', {
      cssClass: 'highlight',
      description:
        '核心订单履约分布式事务编排器，负责支付回调验签、库存预占释放、幂等去重与超时自动补偿调度策略执行',
    });
    const leafB = makeNode(5, 'CompensationWorker.ts', 'file', {
      description:
        '异步补偿消费工作线程，按指数退避策略重试失败的扣款/回滚子事务并上报死信告警与监控大盘',
    });
    const dirSaga = makeNode(3, 'saga', 'directory', {
      children: [leafA, leafB],
    });
    const dirApp = makeNode(2, 'cloud-commerce-platform', 'directory', {
      cssClass: 'highlight',
      description:
        '电商核心分布式平台主仓库，包含订单履约、多渠道支付结算、库存一致性校验与全链路可观测基础设施',
      children: [dirSaga],
    });
    const readme = makeNode(6, 'README.md', 'file', {
      cssClass: 'highlight',
      description: '架构总览与一键启动指南',
    });
    const root = makeNode(0, '/', 'directory', {
      children: [dirApp, readme],
    });

    const iconPresence = new Map<number, boolean>([
      [0, true],
      [2, true],
      [3, true],
      [4, true],
      [5, true],
      [6, true],
    ]);

    const layout = computeTreeViewLayout({
      root,
      config: {
        paddingX: 5,
        paddingY: 5,
        rowIndent: 24,
        lineThickness: 3,
        showIcons: true,
        useMaxWidth: true,
      },
      fontSizePx: 16,
      iconPresenceByNodeId: iconPresence,
    });

    // Zero dangling negative-X root connector stub
    for (const connector of layout.connectors) {
      expect(connector.x1).toBeGreaterThanOrEqual(0);
      expect(connector.x2).toBeGreaterThanOrEqual(0);
    }

    // All rows stack strictly monotonically with zero vertical overlap
    for (let i = 1; i < layout.rows.length; i++) {
      const prev = layout.rows[i - 1];
      const curr = layout.rows[i];
      expect(curr.y).toBeGreaterThanOrEqual(prev.y + prev.height);
    }

    // Wrapped multi-line description expands row height beyond single-line row height
    const sagaLeafRow = layout.rows.find((r) => r.node.id === 4)!;
    expect(sagaLeafRow.descriptionLines.length).toBeGreaterThanOrEqual(2);
    expect(sagaLeafRow.height).toBeGreaterThan(sagaLeafRow.firstLineRowHeight);

    // Every icon is centered to sub-pixel precision on its row's firstLineCenterY
    for (const row of layout.rows) {
      expect(Math.abs(row.iconY + TREEVIEW_ICON_SIZE / 2 - row.firstLineCenterY)).toBeLessThan(
        0.01
      );
    }

    // All highlight rects share the EXACT same right edge (0px staircase drift) and fit inside viewBox
    const highlightList = [...layout.highlightRects.values()];
    expect(highlightList).toHaveLength(3);
    const rightEdges = highlightList.map((r) => r.x + r.width);
    expect(Math.max(...rightEdges) - Math.min(...rightEdges)).toBe(0);
    for (const rect of highlightList) {
      expect(rect.x).toBeGreaterThanOrEqual(layout.viewBoxMinX);
      expect(rect.x + rect.width).toBeLessThanOrEqual(layout.viewBoxMinX + layout.viewBoxWidth);
      expect(rect.y + rect.height).toBeLessThanOrEqual(layout.viewBoxMinY + layout.viewBoxHeight);
    }

    // Vertical trunk of dirSaga terminates at leafB.firstLineCenterY + lineThickness/2 (NOT leafB mid-height)
    const dirSagaRow = layout.rows.find((r) => r.node.id === 3)!;
    const leafBRow = layout.rows.find((r) => r.node.id === 5)!;
    const sagaTrunk = layout.connectors.find(
      (c) =>
        c.x1 === c.x2 &&
        c.x1 === dirSagaRow.x + 5 &&
        c.y1 === dirSagaRow.y + dirSagaRow.firstLineRowHeight
    );
    expect(sagaTrunk).toBeDefined();
    expect(sagaTrunk!.y2).toBeCloseTo(leafBRow.firstLineCenterY + 1.5, 5);

    // Highlighted parent dirApp starts its vertical trunk at dirApp.y + dirApp.height (below highlight box)
    const dirAppRow = layout.rows.find((r) => r.node.id === 2)!;
    const appTrunk = layout.connectors.find((c) => c.x1 === c.x2 && c.x1 === dirAppRow.x + 5);
    expect(appTrunk).toBeDefined();
    expect(appTrunk!.y1).toBe(dirAppRow.y + dirAppRow.height);
  });

  it('handles 500-level deep nesting, cyclic references, non-finite config, and 1,000-node layout in < 80ms', () => {
    // 1. 500-level deep chain (iterative traversal must not overflow stack)
    const deepRoot = makeNode(0, '/', 'directory');
    let cursor = deepRoot;
    for (let d = 1; d <= 500; d++) {
      const next = makeNode(d, `level-${d}`, d === 500 ? 'file' : 'directory');
      cursor.children.push(next);
      cursor = next;
    }
    // Inject a cycle back to root to verify cycle guard terminates cleanly
    cursor.children.push(deepRoot);

    const deepLayout = computeTreeViewLayout({
      root: deepRoot,
      config: {
        paddingX: Number.NaN,
        paddingY: -5,
        rowIndent: 0,
        lineThickness: Number.POSITIVE_INFINITY,
        useWidth: -100,
      },
      fontSizePx: Number.NaN,
    });

    expect(deepLayout.rows).toHaveLength(501);
    expect(Number.isFinite(deepLayout.viewBoxWidth)).toBe(true);
    expect(Number.isFinite(deepLayout.viewBoxHeight)).toBe(true);
    expect(Number.isFinite(deepLayout.viewBoxMinX)).toBe(true);

    // 2. 1,000-node CJK tree performance check
    const bigRoot = makeNode(0, '/', 'directory', { description: '千节点企业目录树压测根' });
    let nextId = 1;
    for (let m = 0; m < 25; m++) {
      const mod = makeNode(nextId++, `module-${m}`, 'directory', {
        description: `业务模块 ${m} 核心领域模型与路由服务`,
      });
      bigRoot.children.push(mod);
      for (let f = 0; f < 39; f++) {
        mod.children.push(
          makeNode(nextId++, `Service_${m}_${f}.ts`, 'file', {
            cssClass: f === 0 ? 'highlight' : undefined,
            description:
              f % 2 === 0
                ? `模块 ${m} 处理器 ${f}：负责分布式事件编排、幂等校验与超时自动重试`
                : undefined,
          })
        );
      }
    }

    const t0 = performance.now();
    const bigLayout = computeTreeViewLayout({
      root: bigRoot,
      config: { paddingX: 5, paddingY: 5, rowIndent: 12, lineThickness: 1 },
      fontSizePx: 16,
    });
    const elapsed = performance.now() - t0;

    expect(bigLayout.rows).toHaveLength(1001);
    expect(elapsed).toBeLessThan(80);
  });
});

describe('PR #R6Y treeView-beta end-to-end rendering', { timeout: 60_000 }, () => {
  let originalGetBBoxDesc: PropertyDescriptor | undefined;

  beforeAll(() => {
    addDiagrams();
    originalGetBBoxDesc = Object.getOwnPropertyDescriptor(SVGElement.prototype, 'getBBox');
    Object.defineProperty(SVGElement.prototype, 'getBBox', {
      configurable: true,
      value(this: SVGElement) {
        const text = this.textContent ?? '';
        const fontSizeAttr = this.getAttribute('font-size');
        const fontSize = fontSizeAttr ? Number.parseFloat(fontSizeAttr) || 16 : 16;
        const isBold = this.getAttribute('font-weight') === 'bold';
        return {
          x: 0,
          y: 0,
          width: estimateTreeViewTextWidth(text, fontSize, isBold),
          height: Math.ceil(fontSize * 1.38),
        };
      },
    });
  });

  afterAll(() => {
    if (originalGetBBoxDesc) {
      Object.defineProperty(SVGElement.prototype, 'getBBox', originalGetBBoxDesc);
    } else {
      Reflect.deleteProperty(SVGElement.prototype, 'getBBox');
    }
    mermaidAPI.globalReset();
  });

  beforeEach(() => {
    document.body.innerHTML = '';
    mermaidAPI.initialize({
      securityLevel: 'strict',
      logLevel: 'fatal',
    });
  });

  it('renders deeply nested CJK treeView with wrapped tspan descriptions, uniform highlight rects, zero root negative-X stub, zero leaked probe, and zero viewBox clip', async () => {
    mermaidAPI.initialize({
      securityLevel: 'strict',
      logLevel: 'fatal',
      treeView: {
        showIcons: true,
        lineThickness: 3,
        rowIndent: 20,
      },
    });

    const diagram = `treeView-beta
    accTitle: 核心电商平台代码仓库结构
    accDescr: 展示多层目录嵌套、长中文注释折行与统一对齐的高亮行
    "cloud-commerce-platform/" :::highlight ## 电商核心分布式平台主仓库，包含订单履约、多渠道支付结算、库存一致性校验与全链路可观测基础设施
        "packages/"
            "order-orchestrator/"
                "src/"
                    "OrderSagaOrchestrator.ts" :::highlight ## 核心订单履约分布式事务编排器，负责支付回调验签、库存预占释放、幂等去重与超时自动补偿调度
                    "DeviceFingerprintGuard.ts" ## 设备指纹风险画像核验模块，详情见 https://internal.risk-platform.example.com/docs/fingerprint-v3-spec
        "README.md" :::highlight ## 架构总览与本地开发环境一键启动指南
`;

    const { svg } = await mermaidAPI.render('treeview-r6y-e2e', diagram);
    expect(svg).not.toContain('NaN');

    const host = document.createElement('div');
    host.innerHTML = svg;
    const svgEl = host.querySelector('svg');
    expect(svgEl).not.toBeNull();

    // Zero leaked hidden probe group
    expect(svgEl!.querySelector('g[visibility="hidden"]')).toBeNull();

    // Accessibility tags preserved (exactly 1 <title> and 1 <desc>, never duplicated alongside mermaidAPI)
    expect(svgEl!.querySelectorAll('title')).toHaveLength(1);
    expect(svgEl!.querySelectorAll('desc')).toHaveLength(1);
    expect(svgEl!.querySelector('title')?.textContent).toBe('核心电商平台代码仓库结构');
    expect(svgEl!.querySelector('desc')?.textContent).toContain('长中文注释折行');

    // Long CJK & URL descriptions wrapped into multiple <tspan> lines
    const wrappedDescs = [...svgEl!.querySelectorAll('text.treeView-node-description')].filter(
      (t) => t.querySelectorAll('tspan').length >= 2
    );
    expect(wrappedDescs.length).toBeGreaterThanOrEqual(3);

    // Zero dangling negative-X root line
    const lines = [...svgEl!.querySelectorAll('line.treeView-node-line')];
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(Number(line.getAttribute('x1'))).toBeGreaterThanOrEqual(0);
      expect(Number(line.getAttribute('x2'))).toBeGreaterThanOrEqual(0);
    }

    // All highlight rects share identical right edge and sit strictly inside viewBox
    const vbParts = (svgEl!.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
    expect(vbParts).toHaveLength(4);
    const [vbX, vbY, vbW, vbH] = vbParts;
    const hlRects = [...svgEl!.querySelectorAll('rect.treeView-highlight-bg')];
    expect(hlRects).toHaveLength(3);
    const rightEdges = hlRects.map(
      (r) => Number(r.getAttribute('x')) + Number(r.getAttribute('width'))
    );
    expect(Math.max(...rightEdges) - Math.min(...rightEdges)).toBe(0);
    for (const r of hlRects) {
      const rx = Number(r.getAttribute('x'));
      const ry = Number(r.getAttribute('y'));
      const rw = Number(r.getAttribute('width'));
      const rh = Number(r.getAttribute('height'));
      expect(rx).toBeGreaterThanOrEqual(vbX);
      expect(rx + rw).toBeLessThanOrEqual(vbX + vbW);
      expect(ry).toBeGreaterThanOrEqual(vbY);
      expect(ry + rh).toBeLessThanOrEqual(vbY + vbH);
    }
  });

  it('batches all hidden probe DOM writes before the first getBBox read (single-reflow) and sanitizes NaN theme fontSize', async () => {
    let firstReadSiblingCount = -1;
    let totalProbeReads = 0;
    const prevGetBBoxDesc = Object.getOwnPropertyDescriptor(SVGElement.prototype, 'getBBox');

    Object.defineProperty(SVGElement.prototype, 'getBBox', {
      configurable: true,
      value(this: SVGElement) {
        if (this.parentElement?.getAttribute('visibility') === 'hidden') {
          totalProbeReads++;
          if (firstReadSiblingCount === -1) {
            firstReadSiblingCount = this.parentElement.children.length;
          }
        }
        const text = this.textContent ?? '';
        const fontSizeAttr = this.getAttribute('font-size');
        const fontSize = fontSizeAttr ? Number.parseFloat(fontSizeAttr) || 16 : 16;
        return {
          x: 0,
          y: 0,
          width: estimateTreeViewTextWidth(text, fontSize, false),
          height: Math.ceil(fontSize * 1.38),
        };
      },
    });

    try {
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        treeView: {
          showIcons: true,
          lineThickness: Number.NaN,
        },
        themeVariables: {
          treeView: {
            labelFontSize: 'NaNpx',
          },
        },
      });

      const lines = ['treeView-beta', '    "root-app/"'];
      for (let i = 1; i <= 30; i++) {
        lines.push(`        "service-file-${i}.ts" ## 服务组件 ${i} 说明文档`);
      }

      const { svg } = await mermaidAPI.render('treeview-r6y-batch', lines.join('\n'));
      expect(svg).not.toContain('NaN');
      expect(totalProbeReads).toBeGreaterThanOrEqual(60);
      // Every probe <text> node was appended BEFORE the first getBBox() call (zero interleaved reflow thrashing)
      expect(firstReadSiblingCount).toBe(totalProbeReads);

      const host = document.createElement('div');
      host.innerHTML = svg;
      expect(host.querySelector('g[visibility="hidden"]')).toBeNull();
    } finally {
      if (prevGetBBoxDesc) {
        Object.defineProperty(SVGElement.prototype, 'getBBox', prevGetBBoxDesc);
      } else {
        Reflect.deleteProperty(SVGElement.prototype, 'getBBox');
      }
    }
  });

  it('audit repro P1-1 & P2-2: expands highlight rects and viewBox to contain real wrapped wide-Latin/CJK tspan width without clipping or orphan closing punctuation', async () => {
    // P2-2: closing CJK punctuation after a space-separated Latin word must not orphan at line start
    const punctWrapped = wrapTreeViewDescription('EnglishPrefix Word (note）', 180, 16);
    for (const line of punctWrapped.lines) {
      expect(line[0]).not.toMatch(/^[!%),.:;?\]}’”、。》」』】！），：；？]/);
    }

    // P1-1: simulate real browser italic wide-glyph rendering where wrapped <text> with <tspan>
    // renders wider (e.g. 510px) than analytical pre-wrap estimate (~420px)
    const prevGetBBoxDesc = Object.getOwnPropertyDescriptor(SVGElement.prototype, 'getBBox');
    Object.defineProperty(SVGElement.prototype, 'getBBox', {
      configurable: true,
      value(this: SVGElement) {
        const tspans = this.querySelectorAll('tspan');
        if (tspans.length > 1) {
          // Simulate wide italic uppercase line rendering wider than estimated
          return { x: 0, y: 0, width: 510, height: tspans.length * 23 };
        }
        const text = this.textContent ?? '';
        const fontSizeAttr = this.getAttribute('font-size');
        const fontSize = fontSizeAttr ? Number.parseFloat(fontSizeAttr) || 16 : 16;
        return {
          x: 0,
          y: 0,
          width: estimateTreeViewTextWidth(text, fontSize, false),
          height: Math.ceil(fontSize * 1.38),
        };
      },
    });

    try {
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        treeView: { showIcons: true, lineThickness: 2 },
      });

      const diagram = `treeView-beta
    "services/"
        "GatewaySync.ts" :::highlight ## WWW_MMM_ORDER_GATEWAY_SYNC_PROTOCOL_V3 与分布式事务多活容灾切换核心引擎调度服务
        "HealthCheck.ts" :::highlight ## 健康检查探针
`;

      const { svg } = await mermaidAPI.render('treeview-r6y-p1-wide-italic', diagram);
      const host = document.createElement('div');
      host.innerHTML = svg;
      const svgEl = host.querySelector('svg')!;
      const [vbX, , vbW] = (svgEl.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);

      const descEl = [...svgEl.querySelectorAll('text.treeView-node-description')].find(
        (t) => t.querySelectorAll('tspan').length > 1
      );
      expect(descEl).toBeDefined();
      const descX = Number(descEl!.getAttribute('x'));
      const renderedDescRight = descX + 510;

      // Both highlight rects must expand uniformly to enclose the true 510px wrapped description
      const hlRects = [...svgEl.querySelectorAll('rect.treeView-highlight-bg')];
      expect(hlRects).toHaveLength(2);
      const rightEdges = hlRects.map(
        (r) => Number(r.getAttribute('x')) + Number(r.getAttribute('width'))
      );
      expect(Math.max(...rightEdges) - Math.min(...rightEdges)).toBe(0);
      expect(rightEdges[0]).toBeGreaterThanOrEqual(renderedDescRight + 5);
      expect(vbX + vbW).toBeGreaterThanOrEqual(rightEdges[0] + 1);
    } finally {
      if (prevGetBBoxDesc) {
        Object.defineProperty(SVGElement.prototype, 'getBBox', prevGetBBoxDesc);
      } else {
        Reflect.deleteProperty(SVGElement.prototype, 'getBBox');
      }
    }
  });

  it('audit repro P1-1 & P1-3: falls back to estimated label width when hidden getBBox returns 0 and guards Object.prototype filenames', async () => {
    // P1-3: Prototype keys like "constructor" / "model.constructor" must never return Function objects or throw.
    expect(detectIcon('constructor', { filenameIcons: {} })).toBeUndefined();
    expect(detectIcon('toString', { filenameIcons: {} })).toBeUndefined();
    expect(detectIcon('model.constructor', { extensionIcons: {} })).toBeUndefined();
    const protoNode = makeNode(99, 'constructor', 'file', { level: 1 });
    expect(
      getNodeIcon(protoNode, {
        showIcons: true,
        defaultIconPack: '',
        filenameIcons: {},
        extensionIcons: {},
      })
    ).toBe('mermaid-treeview:file');

    // P1-1 unit: zero measured width on non-empty labels must fall back to analytical width.
    const child = makeNode(2, 'errorDiagnostics.ts', 'file', {
      level: 1,
      description: 'Structured parser diagnostics',
    });
    const root = makeNode(1, 'packages/', 'directory', { level: 0, children: [child] });
    const zeroMap = new Map<string, number>([
      [treeViewLabelKey(root), 0],
      [treeViewLabelKey(child), 0],
    ]);
    const layout = computeTreeViewLayout({
      root,
      config: { rowIndent: 10, paddingX: 5, paddingY: 5, lineThickness: 1, showIcons: false },
      fontSizePx: 16,
      measuredLabelWidths: zeroMap,
    });
    expect(layout.descriptionX).toBeGreaterThan(layout.rows[1].labelX + 100);
    expect(layout.viewBoxWidth).toBeGreaterThan(350);

    // P1-1 + P1-3 E2E under hidden-tab zero-size getBBox().
    const prevGetBBoxDesc = Object.getOwnPropertyDescriptor(SVGElement.prototype, 'getBBox');
    Object.defineProperty(SVGElement.prototype, 'getBBox', {
      configurable: true,
      value() {
        return { x: 0, y: 0, width: 0, height: 0 } as DOMRect;
      },
    });
    try {
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        treeView: { showIcons: true, filenameIcons: {}, extensionIcons: {} },
      });
      const { svg } = await mermaidAPI.render(
        'treeview-r6y-hidden-zero-bbox',
        `treeView-beta
    "packages/"
        "constructor" ## Prototype-safe filename
        "errorDiagnostics.ts" ## Structured parser diagnostics
`
      );
      const host = document.createElement('div');
      host.innerHTML = svg;
      const svgEl = host.querySelector('svg')!;
      const [, , vbW] = (svgEl.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
      expect(vbW).toBeGreaterThan(350);
      const labelEl = [...svgEl.querySelectorAll('text.treeView-node-label')].find(
        (el) => el.textContent === 'errorDiagnostics.ts'
      );
      const descEl = [...svgEl.querySelectorAll('text.treeView-node-description')].find((el) =>
        el.textContent?.includes('Structured parser')
      );
      expect(labelEl).toBeDefined();
      expect(descEl).toBeDefined();
      expect(Number(descEl!.getAttribute('x'))).toBeGreaterThan(
        Number(labelEl!.getAttribute('x')) + 100
      );
    } finally {
      if (prevGetBBoxDesc) {
        Object.defineProperty(SVGElement.prototype, 'getBBox', prevGetBBoxDesc);
      } else {
        Reflect.deleteProperty(SVGElement.prototype, 'getBBox');
      }
    }
  });
});
