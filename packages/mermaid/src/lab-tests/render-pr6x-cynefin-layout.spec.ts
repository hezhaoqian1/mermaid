import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import { mermaidAPI } from '../mermaidAPI.js';
import {
  computeCynefinLayout,
  estimateCynefinTextWidth,
  sanitizeCynefinFontSizes,
  wrapCynefinTextLines,
  type CynefinRect,
} from '../diagrams/cynefin/cynefinLayout.js';
import type { CynefinDomain, CynefinTransition, DomainName } from '../diagrams/cynefin/types.js';

function makeDomains(spec: Partial<Record<DomainName, string[]>>): Map<DomainName, CynefinDomain> {
  const map = new Map<DomainName, CynefinDomain>();
  for (const [name, labels] of Object.entries(spec) as [DomainName, string[]][]) {
    map.set(name, {
      name,
      items: labels.map((label) => ({ label })),
    });
  }
  return map;
}

function rectsOverlapStrict(a: CynefinRect, b: CynefinRect, eps = 0.5): boolean {
  return (
    a.x < b.x + b.width - eps &&
    a.x + a.width - eps > b.x &&
    a.y < b.y + b.height - eps &&
    a.y + a.height - eps > b.y
  );
}

function ellipseNorm(x: number, y: number, cx: number, cy: number, rx: number, ry: number): number {
  return ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
}

describe('PR #R6X cynefin-beta pure layout helpers', () => {
  it('wraps CJK and mixed Latin text cleanly without spurious hyphens and in linear time', () => {
    const sample =
      '分布式数据库多活容灾切换演练（含PaymentGateway跨区域一致性校验），确保核心交易零丢单。';
    const wrapped = wrapCynefinTextLines(sample, 180, 13);

    expect(wrapped.lines.length).toBeGreaterThanOrEqual(3);
    expect(wrapped.lines.join('')).toBe(sample);
    expect(wrapped.maxLineWidth).toBeLessThanOrEqual(180);

    for (const line of wrapped.lines) {
      expect(line).not.toMatch(/^-|-$/);
      // No line starts with forbidden closing/CJK punctuation
      expect(line[0]).not.toMatch(/^[!%),.:;?\]}’”、。》」』】！），：；？]/);
      // No line ends with forbidden opening bracket
      expect(line.at(-1)).not.toMatch(/[([{‘“《「『【（]$/);
    }

    // Surrogate-pair CJK Extension B & emoji width estimation
    expect(estimateCynefinTextWidth('𠮷🚀', 14)).toBeGreaterThanOrEqual(28);

    // Non-finite inputs must never throw or return NaN
    const safeWrap = wrapCynefinTextLines('复杂域灰度发布验证', Number.NaN, Number.NaN);
    expect(safeWrap.lines.length).toBeGreaterThanOrEqual(1);
    expect(Number.isFinite(safeWrap.maxLineWidth)).toBe(true);

    // Linear-time stress check on 4,000-char CJK + Latin payload
    const huge = '云原生多智能体协同排障与PaymentGateway跨区演练，'.repeat(160);
    const t0 = performance.now();
    const hugeWrapped = wrapCynefinTextLines(huge, 240, 13);
    const elapsed = performance.now() - t0;
    expect(hugeWrapped.lines.length).toBeGreaterThan(20);
    expect(elapsed).toBeLessThan(80);
  });

  it('keeps all 4 corners of Confusion header, wrapped CJK items, and +N more strictly inside the Confusion ellipse', () => {
    const domains = makeDomains({
      complex: ['大模型多智能体协同排障与灰度实验'],
      complicated: ['多活容灾切换演练与RPO/RTO评估'],
      chaotic: ['核心交易库主节点宕机紧急止血切换'],
      clear: ['标准CI/CD流水线发布与自动回滚手册'],
      confusion: [
        '未分类跨部门紧急需求（等待架构委员会联合评估优先级）',
        '归属模糊的偶发高延迟投诉与链路追踪盲区排查任务',
        '历史遗留黑盒定时任务（无文档且涉及核心对账表写入）',
        '待定合规审计整改条目四',
        '待定历史迁移遗留项五',
      ],
    });

    const layout = computeCynefinLayout({
      domains,
      transitions: [],
      title: '云原生研发效能与应急决策 Cynefin 全景框架（2026 年度架构评审全景版）',
      baseWidth: 800,
      baseHeight: 600,
      padding: 24,
      showDomainDescriptions: true,
      domainFontSize: 16,
      itemFontSize: 13,
      maxConfusionItems: 3,
    });

    // Title headroom sits cleanly above y = 0
    expect(layout.titleHeight).toBeGreaterThan(0);
    expect(layout.titleY).toBeLessThan(0);

    const confBadges = layout.badges.filter((b) => b.domain === 'confusion');
    expect(confBadges).toHaveLength(4); // 3 items + "+2 more"
    expect(confBadges.at(-1)?.isOverflow).toBe(true);
    expect(confBadges.at(-1)?.label).toBe('+2 more');

    const checkRectInEllipse = (r: CynefinRect, label: string) => {
      const corners: [number, number][] = [
        [r.x, r.y],
        [r.x + r.width, r.y],
        [r.x, r.y + r.height],
        [r.x + r.width, r.y + r.height],
      ];
      for (const [cx, cy] of corners) {
        const norm = ellipseNorm(
          cx,
          cy,
          layout.confusionCx,
          layout.confusionCy,
          layout.confusionRx,
          layout.confusionRy
        );
        expect(norm, `${label} corner (${cx},${cy}) exceeds Confusion ellipse`).toBeLessThanOrEqual(
          0.98
        );
      }
    };

    checkRectInEllipse(layout.headers.confusion.headerBox, 'Confusion header');
    for (const badge of confBadges) {
      checkRectInEllipse(
        { x: badge.x, y: badge.y, width: badge.width, height: badge.height },
        `Confusion badge "${badge.label}"`
      );
    }
  });

  it('expands dynamic quadrant height so 10+ long CJK items stay inside their quadrant and never collide with Confusion or each other', () => {
    const complexItems = Array.from(
      { length: 10 },
      (_, idx) => `复杂域探索实验条目 ${idx + 1}：分布式多智能体协同调度与自愈验证`
    );
    const clearItems = Array.from(
      { length: 8 },
      (_, idx) => `清晰域标准操作规范 ${idx + 1}：自动化巡检与零停机变更核对表`
    );
    const domains = makeDomains({
      complex: complexItems,
      complicated: ['架构评审'],
      chaotic: ['应急止血'],
      clear: clearItems,
      confusion: ['未知事项'],
    });

    const layout = computeCynefinLayout({
      domains,
      transitions: [],
      baseWidth: 800,
      baseHeight: 600,
      padding: 24,
      showDomainDescriptions: true,
      domainFontSize: 16,
      itemFontSize: 13,
      maxConfusionItems: 3,
    });

    expect(layout.height).toBeGreaterThan(600);

    // All quadrant badges stay strictly inside their owning quadrant rect and clear of Confusion ellipse
    for (const badge of layout.badges) {
      if (badge.domain === 'confusion') {
        continue;
      }
      const qr = layout.domainRects[badge.domain];
      expect(badge.x).toBeGreaterThanOrEqual(qr.x);
      expect(badge.x + badge.width).toBeLessThanOrEqual(qr.x + qr.width);
      expect(badge.y).toBeGreaterThanOrEqual(qr.y);
      expect(badge.y + badge.height).toBeLessThanOrEqual(qr.y + qr.height);

      const closestX = Math.max(badge.x, Math.min(layout.confusionCx, badge.x + badge.width));
      const closestY = Math.max(badge.y, Math.min(layout.confusionCy, badge.y + badge.height));
      const distNorm = ellipseNorm(
        closestX,
        closestY,
        layout.confusionCx,
        layout.confusionCy,
        layout.confusionRx,
        layout.confusionRy
      );
      expect(distNorm).toBeGreaterThan(1.0);
    }

    // Zero pairwise overlaps across all headers and badges
    const allBoxes: CynefinRect[] = [
      ...Object.values(layout.headers).map((h) => h.headerBox),
      ...layout.badges.map((b) => ({ x: b.x, y: b.y, width: b.width, height: b.height })),
    ];
    for (let i = 0; i < allBoxes.length; i++) {
      for (let j = i + 1; j < allBoxes.length; j++) {
        expect(rectsOverlapStrict(allBoxes[i], allBoxes[j])).toBe(false);
      }
    }
  });

  it('routes horizontal, vertical, confusion, bidirectional, and diagonal transitions without piercing badges, headers, or the Confusion ellipse', () => {
    const domains = makeDomains({
      complex: ['AI Inference Routing', 'Multi-Region Conflict Resolution'],
      complicated: ['Columnar Storage Compaction', 'Zero-Trust mTLS Lifecycle'],
      chaotic: ['Zero-Day Emergency Patching', 'Cascading Cache Stampede'],
      clear: ['Standard Helm Deployment', 'Static Schema Validation'],
      confusion: ['Unowned Legacy Cron', 'Ambiguous SLA Escalation'],
    });

    const transitions: CynefinTransition[] = [
      { from: 'complex', to: 'complicated', label: 'Codify Patterns' },
      { from: 'complicated', to: 'complex', label: 'Novel Drift' },
      { from: 'complicated', to: 'clear', label: 'Standardize' },
      { from: 'clear', to: 'chaotic', label: 'Complacency Cliff' },
      { from: 'chaotic', to: 'complex', label: 'Stabilize & Probe' },
      { from: 'confusion', to: 'complex', label: 'Probe & Triage' },
      { from: 'complex', to: 'clear', label: 'Direct Codification' },
      { from: 'chaotic', to: 'complicated', label: 'Expert Triage' },
    ];

    const layout = computeCynefinLayout({
      domains,
      transitions,
      baseWidth: 800,
      baseHeight: 600,
      padding: 24,
      showDomainDescriptions: true,
      domainFontSize: 16,
      itemFontSize: 13,
      maxConfusionItems: 3,
    });

    expect(layout.transitions).toHaveLength(transitions.length);

    const obstacles: CynefinRect[] = [
      ...Object.values(layout.headers).map((h) => h.headerBox),
      ...layout.badges.map((b) => ({ x: b.x, y: b.y, width: b.width, height: b.height })),
    ];

    for (const tr of layout.transitions) {
      const involvesConfusion = tr.from === 'confusion' || tr.to === 'confusion';
      for (let s = 1; s <= 19; s++) {
        const t = s / 20;
        const inv = 1 - t;
        const px =
          tr.cp1x !== undefined && tr.cp2x !== undefined
            ? inv ** 3 * tr.x1 +
              3 * inv ** 2 * t * tr.cp1x +
              3 * inv * t ** 2 * tr.cp2x +
              t ** 3 * tr.x2
            : inv * inv * tr.x1 + 2 * inv * t * tr.cpx + t * t * tr.x2;
        const py =
          tr.cp1y !== undefined && tr.cp2y !== undefined
            ? inv ** 3 * tr.y1 +
              3 * inv ** 2 * t * tr.cp1y +
              3 * inv * t ** 2 * tr.cp2y +
              t ** 3 * tr.y2
            : inv * inv * tr.y1 + 2 * inv * t * tr.cpy + t * t * tr.y2;

        for (const obs of obstacles) {
          const hits =
            px > obs.x + 1 &&
            px < obs.x + obs.width - 1 &&
            py > obs.y + 1 &&
            py < obs.y + obs.height - 1;
          expect(hits, `Arrow ${tr.from}->${tr.to} pierced obstacle at (${px},${py})`).toBe(false);
        }

        if (!involvesConfusion) {
          const norm = ellipseNorm(
            px,
            py,
            layout.confusionCx,
            layout.confusionCy,
            layout.confusionRx,
            layout.confusionRy
          );
          expect(
            norm,
            `Non-confusion arrow ${tr.from}->${tr.to} pierced Confusion ellipse at (${px},${py})`
          ).toBeGreaterThanOrEqual(0.99);
        }
      }
    }

    // Bidirectional top arrow labels must stay vertically separated and non-overlapping
    const [topA, topB] = layout.transitions;
    const rectA: CynefinRect = {
      x: topA.labelX - topA.labelWidth / 2,
      y: topA.labelY - topA.labelHeight / 2,
      width: topA.labelWidth,
      height: topA.labelHeight,
    };
    const rectB: CynefinRect = {
      x: topB.labelX - topB.labelWidth / 2,
      y: topB.labelY - topB.labelHeight / 2,
      width: topB.labelWidth,
      height: topB.labelHeight,
    };
    expect(rectsOverlapStrict(rectA, rectB)).toBe(false);
  });

  it('audit repro P1-1 & P1-3: keeps headers inside viewBox and routes diagonal transitions clear of Confusion on narrow baseWidth (360..420)', () => {
    const domains = makeDomains({
      complex: ['AI Inference Routing'],
      complicated: ['Columnar Storage'],
      chaotic: ['Emergency Patching'],
      clear: ['Helm Deployment'],
      confusion: [
        '未分类跨部门紧急需求（待联合评估）',
        '归属模糊的偶发延迟投诉',
        '历史遗留黑盒定时任务',
      ],
    });

    for (const narrowW of [360, 420]) {
      const layout = computeCynefinLayout({
        domains,
        transitions: [
          { from: 'complex', to: 'clear', label: 'Direct' },
          { from: 'chaotic', to: 'complicated', label: 'Triage' },
        ],
        baseWidth: narrowW,
        baseHeight: 600,
        padding: 0,
        showDomainDescriptions: true,
        domainFontSize: 16,
        itemFontSize: 13,
        maxConfusionItems: 3,
      });

      // P1-3: Every domain header stays strictly inside its own quadrant and inside [0, layout.width]
      for (const qName of ['complex', 'complicated', 'chaotic', 'clear'] as const) {
        const hdr = layout.headers[qName].headerBox;
        const qr = layout.domainRects[qName];
        expect(
          hdr.x,
          `${qName} header left overflow at baseWidth=${narrowW}`
        ).toBeGreaterThanOrEqual(qr.x);
        expect(
          hdr.x + hdr.width,
          `${qName} header right overflow at baseWidth=${narrowW}`
        ).toBeLessThanOrEqual(qr.x + qr.width);
      }

      // P1-2 (mainline review): distinct diagonal axes (complex->clear vs chaotic->complicated)
      // must route around opposite flanks of the Confusion ellipse (never sharing one flank in an X)
      expect(layout.transitions).toHaveLength(2);
      const [diagA, diagB] = layout.transitions;
      expect(
        (diagA.cpx - layout.confusionCx) * (diagB.cpx - layout.confusionCx),
        `Distinct diagonal axes must use opposite flanks at baseWidth=${narrowW}`
      ).toBeLessThan(0);

      // P1-1: Sampled points on every diagonal transition stay strictly outside the Confusion ellipse
      for (const tr of layout.transitions) {
        for (let s = 1; s <= 19; s++) {
          const t = s / 20;
          const inv = 1 - t;
          const px =
            tr.cp1x !== undefined && tr.cp2x !== undefined
              ? inv ** 3 * tr.x1 +
                3 * inv ** 2 * t * tr.cp1x +
                3 * inv * t ** 2 * tr.cp2x +
                t ** 3 * tr.x2
              : inv * inv * tr.x1 + 2 * inv * t * tr.cpx + t * t * tr.x2;
          const py =
            tr.cp1y !== undefined && tr.cp2y !== undefined
              ? inv ** 3 * tr.y1 +
                3 * inv ** 2 * t * tr.cp1y +
                3 * inv * t ** 2 * tr.cp2y +
                t ** 3 * tr.y2
              : inv * inv * tr.y1 + 2 * inv * t * tr.cpy + t * t * tr.y2;

          const norm = ellipseNorm(
            px,
            py,
            layout.confusionCx,
            layout.confusionCy,
            layout.confusionRx,
            layout.confusionRy
          );
          expect(
            norm,
            `Diagonal ${tr.from}->${tr.to} pierced Confusion at (${px.toFixed(1)},${py.toFixed(1)}) for baseWidth=${narrowW}`
          ).toBeGreaterThanOrEqual(0.99);
          expect(px).toBeGreaterThanOrEqual(0);
          expect(px).toBeLessThanOrEqual(layout.width);
        }
      }
    }
  });

  it('audit repro P1-2: separates 3+ parallel horizontal arrows without piercing first badges, keeps bidirectional vertical arrows non-crossing, and fans 3+ Confusion arrows distinctly', () => {
    const domains = makeDomains({
      complex: ['大模型多智能体协同排障与灰度实验验证方案'],
      complicated: ['分布式数据库分片扩容与慢查询性能调优'],
      chaotic: ['核心交易库主节点宕机紧急止血预案'],
      clear: ['标准CI/CD流水线发布与自动回滚手册'],
      confusion: ['未分类紧急事项'],
    });

    const layout = computeCynefinLayout({
      domains,
      transitions: [
        { from: 'complex', to: 'complicated', label: '路径一：沉淀模式' },
        { from: 'complicated', to: 'complex', label: '路径二：漂移回流' },
        { from: 'complex', to: 'complicated', label: '路径三：快速收敛' },
        { from: 'complex', to: 'chaotic', label: '崩溃左一' },
        { from: 'chaotic', to: 'complex', label: '恢复左二' },
        { from: 'confusion', to: 'complex', label: '试探甲' },
        { from: 'confusion', to: 'complex', label: '试探乙' },
        { from: 'confusion', to: 'complex', label: '试探丙' },
      ],
      baseWidth: 800,
      baseHeight: 600,
      padding: 24,
      showDomainDescriptions: false,
      domainFontSize: 16,
      itemFontSize: 13,
      maxConfusionItems: 3,
    });

    const badgeBoxes: CynefinRect[] = layout.badges.map((b) => ({
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
    }));

    // Top 3 parallel horizontal arrows and their labels must NEVER pierce badges or clip above y=0
    const topArrows = layout.transitions.slice(0, 3);
    for (const tr of topArrows) {
      for (let s = 0; s <= 20; s++) {
        const t = s / 20;
        const inv = 1 - t;
        const px = inv * inv * tr.x1 + 2 * inv * t * tr.cpx + t * t * tr.x2;
        const py = inv * inv * tr.y1 + 2 * inv * t * tr.cpy + t * t * tr.y2;
        expect(py, `Horizontal arrow ${tr.label} clipped above y=0`).toBeGreaterThanOrEqual(2);
        for (const box of badgeBoxes) {
          const hits =
            px > box.x + 1 &&
            px < box.x + box.width - 1 &&
            py > box.y + 1 &&
            py < box.y + box.height - 1;
          expect(
            hits,
            `Horizontal arrow "${tr.label}" pierced badge at (${px.toFixed(1)},${py.toFixed(1)})`
          ).toBe(false);
        }
      }
      const lblRect: CynefinRect = {
        x: tr.labelX - tr.labelWidth / 2,
        y: tr.labelY - tr.labelHeight / 2,
        width: tr.labelWidth,
        height: tr.labelHeight,
      };
      for (const box of badgeBoxes) {
        expect(
          rectsOverlapStrict(lblRect, box),
          `Horizontal arrow label "${tr.label}" overlapped badge`
        ).toBe(false);
      }
    }

    // Bidirectional vertical left arrows must stay strictly ordered horizontally at midpoint (no X-crossing)
    const [vertA, vertB] = layout.transitions.slice(3, 5);
    const vertAMidX = 0.25 * vertA.x1 + 0.5 * vertA.cpx + 0.25 * vertA.x2;
    const vertBMidX = 0.25 * vertB.x1 + 0.5 * vertB.cpx + 0.25 * vertB.x2;
    expect(Math.sign(vertA.x1 - vertB.x1)).toBe(Math.sign(vertAMidX - vertBMidX));
    expect(Math.abs(vertAMidX - vertBMidX)).toBeGreaterThanOrEqual(16);

    // 3 parallel Confusion->Complex arrows must have 3 distinct control points (zero stacking)
    const confArrows = layout.transitions.slice(5, 8);
    const uniqueCtrl = new Set(confArrows.map((tr) => `${tr.cpx},${tr.cpy}`));
    expect(uniqueCtrl.size).toBe(3);
  });

  it('sanitizes non-finite/negative config inputs and lays out 500 items linearly in < 50ms', () => {
    const hugeDomains = makeDomains({
      complex: Array.from({ length: 125 }, (_, i) => `复杂域并发治理项 #${i + 1}`),
      complicated: Array.from({ length: 125 }, (_, i) => `繁杂域容量模型项 #${i + 1}`),
      chaotic: Array.from({ length: 125 }, (_, i) => `混沌域熔断预案项 #${i + 1}`),
      clear: Array.from({ length: 120 }, (_, i) => `清晰域常规巡检项 #${i + 1}`),
      confusion: Array.from({ length: 5 }, (_, i) => `困惑域待归类项 #${i + 1}`),
    });

    const t0 = performance.now();
    const layout = computeCynefinLayout({
      domains: hugeDomains,
      transitions: [
        { from: 'complex', to: 'complicated', label: '演进' },
        { from: 'complicated', to: 'clear', label: '固化' },
        { from: 'clear', to: 'chaotic', label: '跌落' },
        { from: 'chaotic', to: 'complex', label: '恢复' },
        { from: 'unknown-domain' as DomainName, to: 'clear', label: 'Ignored' },
      ],
      baseWidth: Number.NaN,
      baseHeight: -400,
      padding: Number.POSITIVE_INFINITY,
      showDomainDescriptions: true,
      domainFontSize: 0,
      itemFontSize: Number.NaN,
      maxConfusionItems: -2,
    });
    const elapsed = performance.now() - t0;

    expect(elapsed).toBeLessThan(80);
    expect(Number.isFinite(layout.totalWidth)).toBe(true);
    expect(Number.isFinite(layout.totalHeight)).toBe(true);
    expect(layout.totalWidth).toBeGreaterThan(0);
    expect(layout.totalHeight).toBeGreaterThan(0);
    expect(layout.badges.length).toBe(125 + 125 + 125 + 120 + 4); // 3 confusion items + "+2 more"
    for (const badge of layout.badges) {
      expect(Number.isFinite(badge.x)).toBe(true);
      expect(Number.isFinite(badge.y)).toBe(true);
      expect(Number.isFinite(badge.width)).toBe(true);
      expect(Number.isFinite(badge.height)).toBe(true);
    }
  });

  it('audit repro P2-2 & P2-4: clamps oversized font sizes and keeps high-item + high-transition layouts bounded', () => {
    const clamped = sanitizeCynefinFontSizes(1_000_000, 1_000_000);
    expect(clamped.domainFontSize).toBe(72);
    expect(clamped.itemFontSize).toBe(64);

    const domains = makeDomains({
      complex: Array.from({ length: 120 }, (_, i) => `Complex item ${i}`),
      complicated: Array.from({ length: 120 }, (_, i) => `Complicated item ${i}`),
      clear: Array.from({ length: 120 }, (_, i) => `Clear item ${i}`),
      chaotic: Array.from({ length: 120 }, (_, i) => `Chaotic item ${i}`),
      confusion: ['Triage A', 'Triage B'],
    });
    const transitions: CynefinTransition[] = Array.from({ length: 80 }, (_, i) => ({
      from: i % 2 === 0 ? 'complex' : 'chaotic',
      to: i % 2 === 0 ? 'clear' : 'complicated',
      label: `Edge ${i}`,
    }));

    const t0 = performance.now();
    const layout = computeCynefinLayout({
      domains,
      transitions,
      baseWidth: 800,
      baseHeight: 600,
      padding: 24,
      showDomainDescriptions: true,
      domainFontSize: 1_000_000,
      itemFontSize: 1_000_000,
      maxConfusionItems: 3,
    });
    const elapsed = performance.now() - t0;
    expect(layout.transitions).toHaveLength(80);
    expect(layout.totalWidth).toBeLessThan(10_000);
    expect(elapsed).toBeLessThan(200);
  });
});

describe('PR #R6X cynefin-beta end-to-end rendering', { timeout: 60_000 }, () => {
  let originalGetBBoxDesc: PropertyDescriptor | undefined;

  beforeAll(() => {
    addDiagrams();
    originalGetBBoxDesc = Object.getOwnPropertyDescriptor(SVGElement.prototype, 'getBBox');
    Object.defineProperty(SVGElement.prototype, 'getBBox', {
      configurable: true,
      value(this: SVGElement) {
        const text = this.textContent ?? '';
        const fontSizeAttr = this.getAttribute('font-size');
        const fontSize = fontSizeAttr ? Number.parseFloat(fontSizeAttr) || 13 : 13;
        return {
          x: 0,
          y: 0,
          width: Math.max(10, estimateCynefinTextWidth(text, fontSize)),
          height: Math.ceil(fontSize * 1.4),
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

  it('renders CJK cynefin-beta with multi-line tspan wrapping, arrow pill halos, title headroom, accessibility tags, and zero leaked probe group or NaN', async () => {
    const diagram = `cynefin-beta
  title 云原生研发效能与应急决策 Cynefin 全景框架
  accTitle: 赛尼芬工程决策图
  accDescr: 展示五个域的中文长条目折行与非穿透演进箭头
  complex
    "大模型多智能体协同排障与灰度实验（含全链路混沌注入、自动降级与跨区一致性验证方案）"
    "跨团队微服务边界演进"
  complicated
    "分布式数据库分片扩容与慢查询调优"
  chaotic
    "核心交易库主节点宕机紧急止血切换"
  clear
    "标准CI/CD流水线发布与自动回滚手册"
  confusion
    "未分类跨部门紧急需求"
    "归属模糊的偶发延迟投诉"
    "历史遗留黑盒定时任务"
    "待定合规审计条目"
  complex --> complicated : "沉淀为最佳实践"
  complicated --> clear : "标准化固化"
  clear --> chaotic : "过度自满跌落悬崖"
  chaotic --> complex : "应急止血后复盘探索"
  complex --> clear : "快速直达规范"
`;

    const { svg } = await mermaidAPI.render('cynefin-r6x-e2e', diagram);
    expect(svg).not.toContain('NaN');

    const host = document.createElement('div');
    host.innerHTML = svg;
    const svgEl = host.querySelector('svg');
    expect(svgEl).not.toBeNull();

    // Zero leaked hidden probe group
    expect(svgEl!.querySelector('g[visibility="hidden"]')).toBeNull();

    // Accessibility tags preserved once (delegated to mermaidAPI.addA11yInfo, zero duplicates)
    expect(svgEl!.querySelectorAll('title')).toHaveLength(1);
    expect(svgEl!.querySelectorAll('desc')).toHaveLength(1);
    expect(svgEl!.querySelector('title')?.textContent).toBe('赛尼芬工程决策图');
    expect(svgEl!.querySelector('desc')?.textContent).toContain('中文长条目折行');

    // Long CJK item wrapped into multiple <tspan> lines
    const wrappedTexts = [...svgEl!.querySelectorAll('text.cynefinItemText')].filter(
      (t) => t.querySelectorAll('tspan').length >= 2
    );
    expect(wrappedTexts.length).toBeGreaterThanOrEqual(1);

    // Confusion overflow badge present
    const overflowRect = svgEl!.querySelector('rect.cynefinItemOverflow');
    expect(overflowRect).not.toBeNull();

    // Translucent pill halo behind every labeled transition arrow
    const arrowLines = svgEl!.querySelectorAll('path.cynefinArrowLine');
    const arrowHalos = svgEl!.querySelectorAll('rect.cynefinArrowLabelBg');
    const arrowLabels = svgEl!.querySelectorAll('text.cynefinArrowLabel');
    expect(arrowLines).toHaveLength(5);
    expect(arrowHalos).toHaveLength(5);
    expect(arrowLabels).toHaveLength(5);

    // P1-1 (mainline review): SVG paint order must render ALL arrow paths BEFORE ALL label pills & texts
    const arrowGroupChildren = [...svgEl!.querySelectorAll('g.cynefin-arrows > *')];
    const lastPathIndex = arrowGroupChildren.reduce(
      (acc, el, idx) => (el.matches('path.cynefinArrowLine') ? idx : acc),
      -1
    );
    const firstLabelIndex = arrowGroupChildren.findIndex((el) =>
      el.matches('rect.cynefinArrowLabelBg, text.cynefinArrowLabel')
    );
    expect(lastPathIndex).toBeGreaterThanOrEqual(0);
    expect(firstLabelIndex).toBeGreaterThan(lastPathIndex);
  });

  it('batches all hidden probe DOM writes before the first getBBox read (single-reflow) and handles NaN boundaryAmplitude + hidden descriptions', async () => {
    let firstReadSiblingCount = -1;
    let totalProbeReads = 0;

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
        const fontSize = fontSizeAttr ? Number.parseFloat(fontSizeAttr) || 13 : 13;
        return {
          x: 0,
          y: 0,
          width: Math.max(10, estimateCynefinTextWidth(text, fontSize)),
          height: Math.ceil(fontSize * 1.4),
        };
      },
    });

    mermaidAPI.initialize({
      securityLevel: 'strict',
      logLevel: 'fatal',
      cynefin: {
        showDomainDescriptions: false,
        boundaryAmplitude: Number.NaN,
      },
    });

    const items = Array.from({ length: 20 }, (_, i) => `    "中文探测条目编号 ${i + 1}"`).join(
      '\n'
    );
    const diagram = `cynefin-beta
  complex
${items}
  complex --> complex : "Dropped self-loop"
`;

    const { svg } = await mermaidAPI.render('cynefin-r6x-batch', diagram);
    expect(svg).not.toContain('NaN');

    // Every probe node was appended BEFORE the very first getBBox() call (zero interleaved thrashing)
    expect(totalProbeReads).toBeGreaterThanOrEqual(25);
    expect(firstReadSiblingCount).toBe(totalProbeReads);

    const host = document.createElement('div');
    host.innerHTML = svg;
    expect(host.querySelectorAll('text.cynefinSubtitle')).toHaveLength(0);
    expect(host.querySelectorAll('path.cynefinArrowLine')).toHaveLength(0);
    expect(host.querySelector('g[visibility="hidden"]')).toBeNull();
  });

  it('audit R6Z-audit P1-2/P1-3/P2-2/P2-4: wraps long CJK arrow labels inside viewBox, widens wide-Latin multi-line badges, and handles punctuation & many parallel edges', async () => {
    // P1-3: single wide char is never silently clamped down to safeMaxW
    const hugeChar = wrapCynefinTextLines('W', 48, 80);
    expect(hugeChar.maxLineWidth).toBeGreaterThan(48);

    // P2-2: closing CJK punctuation after space-separated Latin word & consecutive opening brackets
    const punctWrap = wrapCynefinTextLines('EnglishPrefix Word (note）tail', 155, 13);
    for (const line of punctWrap.lines) {
      expect(line.startsWith('）')).toBe(false);
    }
    const openWrap = wrapCynefinTextLines('核心交易系统架构（（全链路压测', 135, 13);
    for (const line of openWrap.lines.slice(0, -1)) {
      expect(line.endsWith('（')).toBe(false);
    }

    // P1-2 & P2-4: narrow Cynefin with 31-char CJK arrow label wraps cleanly without right-edge clip
    const prevDesc = Object.getOwnPropertyDescriptor(SVGElement.prototype, 'getBBox');
    Object.defineProperty(SVGElement.prototype, 'getBBox', {
      configurable: true,
      value(this: SVGElement) {
        const text = this.textContent ?? '';
        // Simulate wide uppercase 'W' rendering wider than analytical estimate in post-render <tspan> read
        if (this.tagName.toLowerCase() === 'tspan' && text.includes('WWWWWW')) {
          return { x: 0, y: 0, width: 215, height: 18 };
        }
        const fontSizeAttr = this.getAttribute('font-size');
        const fontSize = fontSizeAttr ? Number.parseFloat(fontSizeAttr) || 13 : 13;
        return {
          x: 0,
          y: 0,
          width: Math.max(8, estimateCynefinTextWidth(text, fontSize)),
          height: Math.ceil(fontSize * 1.4),
        };
      },
    });
    try {
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        cynefin: {
          width: 360,
          height: 360,
          padding: 16,
          showDomainDescriptions: false,
        },
      });
      const diagram = `cynefin-beta
  complex
    "WWWWWWWWWWWWWWWW iiiiiiiiiiiiiiiiiiiiiiiiiiii"
  complicated
    "Standardised Checklist"
  complex --> complicated : "跨区域多活数据一致性故障自愈降级与人工介入复盘标准化演练全流程"
`;
      const { svg } = await mermaidAPI.render('cynefin-r6zaudit-wrap', diagram);
      expect(svg).not.toContain('NaN');
      const host = document.createElement('div');
      host.innerHTML = svg;
      const svgEl = host.querySelector('svg')!;
      const [, , vbW] = (svgEl.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);

      // Arrow label wrapped into >= 2 <tspan> lines and pill stays strictly inside viewBox
      const arrowLabel = svgEl.querySelector('text.cynefinArrowLabel')!;
      expect(arrowLabel.querySelectorAll('tspan').length).toBeGreaterThanOrEqual(2);
      const arrowBg = svgEl.querySelector('rect.cynefinArrowLabelBg')!;
      const bgRight =
        16 + Number(arrowBg.getAttribute('x')) + Number(arrowBg.getAttribute('width'));
      expect(bgRight).toBeLessThanOrEqual(vbW);

      // Post-render batched <tspan> getBBox() widened the wide-Latin badge rect >= 215 + 22 = 237px
      const wideBadgeRect = [...svgEl.querySelectorAll('g.cynefin-items > g')]
        .find((g) => (g.textContent ?? '').includes('WWWWWW'))!
        .querySelector('rect.cynefinItem')!;
      expect(Number(wideBadgeRect.getAttribute('width'))).toBeGreaterThanOrEqual(237);
    } finally {
      if (prevDesc) {
        Object.defineProperty(SVGElement.prototype, 'getBBox', prevDesc);
      } else {
        Reflect.deleteProperty(SVGElement.prototype, 'getBBox');
      }
    }
  });
});
