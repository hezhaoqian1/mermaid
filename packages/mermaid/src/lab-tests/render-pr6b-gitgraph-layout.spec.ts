import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reset, setConfig } from '../config.js';
import { diagram as gitGraphDiagram } from '../diagrams/git/gitGraphDiagram.js';
import type { Diagram } from '../Diagram.js';

function estimateTextWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    width += /[\u3000-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch) ? 14 : 7;
  }
  return width;
}

function installSvgBBoxMock(forceNaN = false) {
  const proto = SVGElement.prototype as unknown as Record<string, unknown>;
  const prevBBox = Object.getOwnPropertyDescriptor(proto, 'getBBox');

  Object.defineProperty(proto, 'getBBox', {
    configurable: true,
    writable: true,
    value: function (this: SVGElement) {
      if (forceNaN) {
        return { x: Number.NaN, y: Number.NaN, width: Number.NaN, height: Number.NaN };
      }
      const tag = this.tagName.toLowerCase();
      if (tag === 'text') {
        const w = estimateTextWidth((this.textContent ?? '').trim());
        return { x: 0, y: 0, width: w, height: 14 };
      }
      if (tag === 'rect') {
        return {
          x: Number(this.getAttribute('x') ?? 0),
          y: Number(this.getAttribute('y') ?? 0),
          width: Number(this.getAttribute('width') ?? 0),
          height: Number(this.getAttribute('height') ?? 0),
        };
      }
      return { x: 0, y: 0, width: 600, height: 300 };
    },
  });

  return () => {
    if (prevBBox) {
      Object.defineProperty(proto, 'getBBox', prevBBox);
    } else {
      delete proto.getBBox;
    }
  };
}

async function renderGitGraph(id: string, source: string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('id', id);
  document.body.appendChild(svg);
  gitGraphDiagram.db.clear?.();
  await gitGraphDiagram.parser.parse(source);
  await gitGraphDiagram.renderer.draw(source, id, '1.0', {
    db: gitGraphDiagram.db,
  } as unknown as Diagram);
  return svg;
}

function parsePolygonXRange(points: string | null): { minX: number; maxX: number } {
  const coords = (points ?? '')
    .trim()
    .split(/\s+/)
    .map((pair) => Number(pair.split(',')[0]))
    .filter((n) => Number.isFinite(n));
  return {
    minX: Math.min(...coords),
    maxX: Math.max(...coords),
  };
}

describe('PR #R6B GitGraph (LR & TB) CJK label, branch box & tag collision avoidance', () => {
  beforeEach(() => {
    reset();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('expands LR branch row spacing, shifts branch boxes left of commit-0 rotated label, and separates adjacent wide tags', async () => {
    const restore = installSvgBBoxMock();
    try {
      setConfig({
        gitGraph: { rotateCommitLabel: true, showBranches: true, showCommitLabel: true },
      });
      const svg = await renderGitGraph(
        'git-lr-cjk',
        `gitGraph
    commit id: "初始化跨境订单核心仓库"
    branch "支付风控重构分支"
    checkout "支付风控重构分支"
    commit id: "接入多渠道支付路由引擎" tag: "v1.2.0-风控灰度"
    commit id: "补齐异常回滚幂等校验" tag: "v1.2.1-幂等补丁"
    checkout main
    commit id: "修复分布式库存并发扣减"
    merge "支付风控重构分支" id: "合并支付风控特性主干" tag: "v1.3.0-正式上线"`
      );

      // 1. Branch row separation must exceed legacy 90px to clear rotated CJK labels + lower branch tags
      const branchLines = [...svg.querySelectorAll('line.branch')];
      expect(branchLines).toHaveLength(2);
      const mainY = Number(branchLines[0].getAttribute('y1'));
      const featY = Number(branchLines[1].getAttribute('y1'));
      expect(featY - mainY).toBeGreaterThan(135);

      // 2. Branch label boxes must shift further left than default right edge (-35) so commit 0's rotated label clears them
      const branchRects = [...svg.querySelectorAll('rect.branchLabelBkg')];
      expect(branchRects).toHaveLength(2);
      const rect0X = Number(branchRects[0].getAttribute('x'));
      const rect0W = Number(branchRects[0].getAttribute('width'));
      // LR applies translate(-19, ...) on branchLabelBkg
      const rect0RightEdge = rect0X + rect0W - 19;
      expect(rect0RightEdge).toBeLessThan(-60);

      // 3. Adjacent wide tags on branch 1 must not overlap horizontally
      const tagPolys = [...svg.querySelectorAll('polygon.tag-label-bkg')];
      expect(tagPolys).toHaveLength(3);
      const tag0Range = parsePolygonXRange(tagPolys[0].getAttribute('points'));
      const tag1Range = parsePolygonXRange(tagPolys[1].getAttribute('points'));
      expect(tag1Range.minX).toBeGreaterThan(tag0Range.maxX + 6);
    } finally {
      restore();
    }
  });

  it('preserves exact legacy 90px row spacing, 50px commit step, and -35px branch box edge for short ASCII LR diagrams', async () => {
    const restore = installSvgBBoxMock();
    try {
      setConfig({
        gitGraph: { rotateCommitLabel: true, showBranches: true, showCommitLabel: true },
      });
      const svg = await renderGitGraph(
        'git-lr-ascii',
        `gitGraph
    commit id: "c1"
    branch develop
    checkout develop
    commit id: "c2"
    commit id: "c3"`
      );

      const branchLines = [...svg.querySelectorAll('line.branch')];
      expect(branchLines).toHaveLength(2);
      const y0 = Number(branchLines[0].getAttribute('y1'));
      const y1 = Number(branchLines[1].getAttribute('y1'));
      expect(y1 - y0).toBe(90);

      const branchRect = svg.querySelector('rect.branchLabelBkg')!;
      const rightEdge =
        Number(branchRect.getAttribute('x')) + Number(branchRect.getAttribute('width')) - 19;
      expect(rightEdge).toBe(-35);

      const bullets = [...svg.querySelectorAll('circle.commit')];
      expect(bullets).toHaveLength(3);
      const cx0 = Number(bullets[0].getAttribute('cx'));
      const cx1 = Number(bullets[1].getAttribute('cx'));
      const cx2 = Number(bullets[2].getAttribute('cx'));
      expect(cx1 - cx0).toBe(50);
      expect(cx2 - cx1).toBe(50);
    } finally {
      restore();
    }
  });

  it('separates adjacent wide horizontal commit labels when rotateCommitLabel is false', async () => {
    const restore = installSvgBBoxMock();
    try {
      setConfig({
        gitGraph: { rotateCommitLabel: false, showBranches: true, showCommitLabel: true },
      });
      const svg = await renderGitGraph(
        'git-lr-horizontal',
        `gitGraph
    commit id: "初始化订单核心服务仓库"
    commit id: "接入多通道支付路由引擎"`
      );

      const labelRects = [...svg.querySelectorAll('rect.commit-label-bkg')];
      expect(labelRects).toHaveLength(2);
      const r0Right =
        Number(labelRects[0].getAttribute('x')) + Number(labelRects[0].getAttribute('width'));
      const r1Left = Number(labelRects[1].getAttribute('x'));
      expect(r1Left).toBeGreaterThan(r0Right + 6);
    } finally {
      restore();
    }
  });

  it('prevents branch header overlap and tag/label collisions in vertical TB GitGraphs with long CJK names', async () => {
    const restore = installSvgBBoxMock();
    try {
      setConfig({
        gitGraph: { rotateCommitLabel: true, showBranches: true, showCommitLabel: true },
      });
      const svg = await renderGitGraph(
        'git-tb-cjk',
        `gitGraph TB:
    commit id: "初始化跨境订单主干仓库"
    branch "海外仓智能分单核心分支"
    checkout "海外仓智能分单核心分支"
    commit id: "上线多仓库存路由与自动分单服务" tag: "v2.0-海外仓"
    branch "跨境支付清结算对账分支"
    checkout "跨境支付清结算对账分支"
    commit id: "接入多通道支付路由与核销引擎" tag: "v2.1-清结算"`
      );

      const branchRects = [...svg.querySelectorAll('rect.branchLabelBkg')];
      expect(branchRects).toHaveLength(3);
      for (let i = 0; i < branchRects.length - 1; i++) {
        const curRight =
          Number(branchRects[i].getAttribute('x')) + Number(branchRects[i].getAttribute('width'));
        const nextLeft = Number(branchRects[i + 1].getAttribute('x'));
        expect(nextLeft).toBeGreaterThanOrEqual(curRight + 14);
      }

      // Branch 1 -> Branch 2 column gap clears both Branch 1's tag and Branch 2's long CJK commit label
      const branchLines = [...svg.querySelectorAll('line.branch')];
      const x1 = Number(branchLines[1].getAttribute('x1'));
      const x2 = Number(branchLines[2].getAttribute('x1'));
      expect(x2 - x1).toBeGreaterThan(220);
    } finally {
      restore();
    }
  });

  it('accounts for stacked multi-tags and stays NaN-free when getBBox returns non-finite dimensions', async () => {
    const restoreNormal = installSvgBBoxMock(false);
    try {
      setConfig({
        gitGraph: { rotateCommitLabel: true, showBranches: true, showCommitLabel: true },
      });
      const svgSingle = await renderGitGraph(
        'git-lr-1tag',
        `gitGraph
    commit id: "核心交易链路改造"
    branch feat
    checkout feat
    commit id: "c1" tag: "v1"`
      );
      const svgMulti = await renderGitGraph(
        'git-lr-3tags',
        `gitGraph
    commit id: "核心交易链路改造"
    branch feat
    checkout feat
    commit id: "c1" tag: "v1" tag: "v2" tag: "v3"`
      );
      const singleLines = [...svgSingle.querySelectorAll('line.branch')];
      const multiLines = [...svgMulti.querySelectorAll('line.branch')];
      const singleGap =
        Number(singleLines[1].getAttribute('y1')) - Number(singleLines[0].getAttribute('y1'));
      const multiGap =
        Number(multiLines[1].getAttribute('y1')) - Number(multiLines[0].getAttribute('y1'));
      expect(multiGap - singleGap).toBeGreaterThanOrEqual(35);
    } finally {
      restoreNormal();
    }

    const restoreNaN = installSvgBBoxMock(true);
    try {
      const svgNaN = await renderGitGraph(
        'git-nan-bbox',
        `gitGraph
    commit id: "safe-commit"
    branch feat
    checkout feat
    commit id: "feat-commit" tag: "v1"`
      );
      expect(svgNaN.querySelectorAll('circle.commit')).toHaveLength(2);
      // Layout positions must remain finite even under NaN getBBox
      const lines = [...svgNaN.querySelectorAll('line.branch')];
      for (const l of lines) {
        expect(Number.isFinite(Number(l.getAttribute('y1')))).toBe(true);
        expect(Number.isFinite(Number(l.getAttribute('x2')))).toBe(true);
      }
    } finally {
      restoreNaN();
    }
  });

  it('shifts LR branch boxes for 5-char CJK commit-0 top-left corner, handles TB/BT parallelCommits, showCommitLabel: false, showBranches: false, redux, and cleans up on getBBox throw', async () => {
    const restore = installSvgBBoxMock(false);
    try {
      // 1. P1-1: 5-char CJK ("初始化服务", width=70) top-left corner reaches ~-47.45, past -35
      setConfig({
        gitGraph: { rotateCommitLabel: true, showBranches: true, showCommitLabel: true },
      });
      const svgShortCjk = await renderGitGraph(
        'git-lr-5cjk',
        `gitGraph
    commit id: "初始化服务"
    branch feat
    checkout feat
    commit id: "c1"`
      );
      const rect0 = svgShortCjk.querySelector('rect.branchLabelBkg')!;
      const rightEdge5 = Number(rect0.getAttribute('x')) + Number(rect0.getAttribute('width')) - 19;
      expect(rightEdge5).toBeLessThanOrEqual(-59);

      // 2. P1-2: TB & BT parallelCommits: true where |seqA - seqB| >= 4 still aligns vertically
      setConfig({
        gitGraph: {
          rotateCommitLabel: true,
          showBranches: true,
          showCommitLabel: true,
          parallelCommits: true,
        },
      });
      const parallelSrc = (orientation: 'TB' | 'BT') => `gitGraph ${orientation}:
    commit id: "root"
    branch b1
    checkout b1
    commit id: "b1-1" tag: "v1.0-超长并行标签"
    commit id: "b1-2"
    commit id: "b1-3"
    commit id: "b1-4"
    checkout main
    branch b2
    checkout b2
    commit id: "并发行首超长中文提交说明测试"`;

      const svgTbPar = await renderGitGraph('git-tb-par', parallelSrc('TB'));
      const tbParLines = [...svgTbPar.querySelectorAll('line.branch')];
      expect(
        Number(tbParLines[2].getAttribute('x1')) - Number(tbParLines[1].getAttribute('x1'))
      ).toBeGreaterThan(220);

      const svgBtPar = await renderGitGraph('git-bt-par', parallelSrc('BT'));
      const btParLines = [...svgBtPar.querySelectorAll('line.branch')];
      expect(
        Number(btParLines[2].getAttribute('x1')) - Number(btParLines[1].getAttribute('x1'))
      ).toBeGreaterThan(220);

      // 3. P2-1: showCommitLabel: false + 3 stacked tags clears upper branch's r=10 bullet
      setConfig({
        gitGraph: { rotateCommitLabel: false, showBranches: true, showCommitLabel: false },
      });
      const svgNoLabels = await renderGitGraph(
        'git-lr-nolabels-3tags',
        `gitGraph
    commit id: "c0"
    branch feat
    checkout feat
    commit id: "c1" tag: "v1" tag: "v2" tag: "v3"`
      );
      const noLabelLines = [...svgNoLabels.querySelectorAll('line.branch')];
      const noLabelGap =
        Number(noLabelLines[1].getAttribute('y1')) - Number(noLabelLines[0].getAttribute('y1'));
      expect(noLabelGap).toBeGreaterThanOrEqual(90);

      // 4. P2-2: showBranches: false skips hidden header width in TB spacing
      setConfig({
        gitGraph: { rotateCommitLabel: true, showBranches: false, showCommitLabel: true },
      });
      const svgHiddenBranches = await renderGitGraph(
        'git-tb-nobranches',
        `gitGraph TB:
    commit id: "c0"
    branch "极其冗长的隐藏中文分支名称测试不会撑大间距"
    checkout "极其冗长的隐藏中文分支名称测试不会撑大间距"
    commit id: "c1"`
      );
      const hiddenCircles = [...svgHiddenBranches.querySelectorAll('circle.commit')];
      expect(hiddenCircles).toHaveLength(2);
      // Without branch boxes, spacing stays at baseStep (~104px) rather than inflating past 220px
      expect(
        Number(hiddenCircles[1].getAttribute('cx')) - Number(hiddenCircles[0].getAttribute('cx'))
      ).toBeLessThan(150);

      // 5. P2-2: redux theme + rotateCommitLabel: false shifts tall branch box away from wide commit-0 label
      setConfig({
        theme: 'redux',
        gitGraph: { rotateCommitLabel: false, showBranches: true, showCommitLabel: true },
      });
      const svgRedux = await renderGitGraph(
        'git-lr-redux-horiz',
        `gitGraph
    commit id: "超长水平提交标签避免撞到高分支盒"`
      );
      const reduxRect = svgRedux.querySelector('rect.branchLabelBkg')!;
      const reduxRightEdge =
        Number(reduxRect.getAttribute('x')) + Number(reduxRect.getAttribute('width')) - 19;
      const reduxLabelRect = svgRedux.querySelector('rect.commit-label-bkg')!;
      const reduxLabelLeft = Number(reduxLabelRect.getAttribute('x'));
      expect(reduxRightEdge).toBeLessThanOrEqual(reduxLabelLeft - 10);
    } finally {
      restore();
    }

    // 6. P2-2: throwing getBBox() leaves zero leaked measurement <g> nodes
    const proto = SVGElement.prototype as unknown as Record<string, unknown>;
    const prevBBox = Object.getOwnPropertyDescriptor(proto, 'getBBox');
    Object.defineProperty(proto, 'getBBox', {
      configurable: true,
      writable: true,
      value: () => {
        throw new Error('NS_ERROR_FAILURE');
      },
    });
    try {
      setConfig({
        gitGraph: { rotateCommitLabel: true, showBranches: true, showCommitLabel: true },
      });
      const throwSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      throwSvg.setAttribute('id', 'git-throw-bbox');
      document.body.appendChild(throwSvg);
      gitGraphDiagram.db.clear?.();
      await gitGraphDiagram.parser.parse(`gitGraph
    commit id: "c0"`);
      expect(() =>
        gitGraphDiagram.renderer.draw(`gitGraph\n commit id: "c0"`, 'git-throw-bbox', '1.0', {
          db: gitGraphDiagram.db,
        } as unknown as Diagram)
      ).toThrow('NS_ERROR_FAILURE');
      expect(throwSvg.querySelectorAll('g.commit-labels')).toHaveLength(0);
      expect(throwSvg.querySelectorAll('g.branchLabel')).toHaveLength(0);

      // Also verify branch pre-measurement try/finally cleanup when commit label measurement is skipped
      setConfig({
        gitGraph: { rotateCommitLabel: true, showBranches: true, showCommitLabel: false },
      });
      expect(() =>
        gitGraphDiagram.renderer.draw(`gitGraph\n commit id: "c0"`, 'git-throw-bbox', '1.0', {
          db: gitGraphDiagram.db,
        } as unknown as Diagram)
      ).toThrow('NS_ERROR_FAILURE');
      expect(throwSvg.querySelectorAll('g.branchLabel')).toHaveLength(0);
    } finally {
      if (prevBBox) {
        Object.defineProperty(proto, 'getBBox', prevBBox);
      } else {
        delete proto.getBBox;
      }
    }
  });

  it('7. TB large multi-commit graph (400 tagged + 400 labeled adjacent commits) scales without O(N^2) blowup', async () => {
    const restore = installSvgBBoxMock();
    try {
      setConfig({
        gitGraph: {
          rotateCommitLabel: true,
          showBranches: true,
          showCommitLabel: true,
          parallelCommits: true,
        },
      });
      const lines: string[] = ['gitGraph TB:', '    commit id: "root"', '    branch b1'];
      lines.push('    checkout b1');
      for (let i = 0; i < 400; i++) {
        lines.push(`    commit id: "t${i}" tag: "版本标签${i}"`);
      }
      lines.push('    checkout main', '    branch b2', '    checkout b2');
      for (let i = 0; i < 400; i++) {
        lines.push(`    commit id: "长中文提交记录说明${i}"`);
      }
      const src = lines.join('\n');

      gitGraphDiagram.db.clear?.();
      await gitGraphDiagram.parser.parse(src);

      const svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svgEl.setAttribute('id', 'git-tb-large-400x400');
      document.body.appendChild(svgEl);

      const t0 = performance.now();
      await gitGraphDiagram.renderer.draw(src, 'git-tb-large-400x400', '1.0', {
        db: gitGraphDiagram.db,
      } as unknown as Diagram);
      const drawMs = performance.now() - t0;

      const branchLines = [...svgEl.querySelectorAll('line.branch')];
      expect(branchLines).toHaveLength(3);
      const gapB1B2 =
        Number(branchLines[2].getAttribute('x1')) - Number(branchLines[1].getAttribute('x1'));
      // Overlapping b1 tags and b2 CJK labels must expand the column step well beyond default ~97px
      expect(gapB1B2).toBeGreaterThanOrEqual(218);

      // Must produce the exact same column gap as a minimal 2-commit reference with identical max-width spans
      const refSrc = `gitGraph TB:
    commit id: "root"
    branch b1
    checkout b1
    commit id: "t399" tag: "版本标签399"
    checkout main
    branch b2
    checkout b2
    commit id: "长中文提交记录说明399"`;
      const svgRef = await renderGitGraph('git-tb-large-ref', refSrc);
      const refLines = [...svgRef.querySelectorAll('line.branch')];
      const gapRef =
        Number(refLines[2].getAttribute('x1')) - Number(refLines[1].getAttribute('x1'));
      expect(gapB1B2).toBe(gapRef);

      // Even including jsdom SVG DOM creation for 801 commits, sweep-line keeps draw comfortably fast
      expect(drawMs).toBeLessThan(3000);
    } finally {
      restore();
    }
  });
});
