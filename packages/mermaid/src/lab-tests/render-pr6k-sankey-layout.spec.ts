import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import {
  computeSankeyLabelPlacements,
  estimateSankeyTextWidth,
  formatSankeyValue,
  resolveSankeyColumnLabelYs,
  wrapSankeyLabelLines,
} from '../diagrams/sankey/sankeyLayout.js';
import { mermaidAPI } from '../mermaidAPI.js';

describe('PR #R6K: Sankey layout, tspan value rendering, paint order & prototype safety', () => {
  let originalGetBBox: PropertyDescriptor | undefined;

  beforeAll(() => {
    addDiagrams();
    originalGetBBox = Object.getOwnPropertyDescriptor(Element.prototype, 'getBBox');
    Object.defineProperty(Element.prototype, 'getBBox', {
      configurable: true,
      writable: true,
      value(this: Element) {
        const text = this.textContent ?? '';
        const attrSize = this.getAttribute('font-size');
        const fontSize = attrSize && Number.isFinite(Number(attrSize)) ? Number(attrSize) : 14;
        const lines = this.querySelectorAll('tspan');
        if (lines.length > 1) {
          let maxW = 0;
          for (const line of lines) {
            const lineSizeAttr = line.getAttribute('font-size');
            const lineSize =
              lineSizeAttr && Number.isFinite(Number(lineSizeAttr))
                ? Number(lineSizeAttr)
                : fontSize;
            maxW = Math.max(maxW, estimateSankeyTextWidth(line.textContent ?? '', lineSize));
          }
          return { x: 0, y: 0, width: maxW, height: lines.length * 17 };
        }
        return {
          x: 0,
          y: 0,
          width: estimateSankeyTextWidth(text, fontSize),
          height: Math.round(fontSize * 1.2),
        };
      },
    });
  });

  afterAll(() => {
    mermaidAPI.globalReset();
    if (originalGetBBox) {
      Object.defineProperty(Element.prototype, 'getBBox', originalGetBBox);
    } else {
      Reflect.deleteProperty(Element.prototype, 'getBBox');
    }
  });

  beforeEach(() => {
    document.body.innerHTML = '';
    mermaidAPI.initialize({
      securityLevel: 'strict',
      logLevel: 'fatal',
    });
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  describe('sankeyLayout pure geometry helpers', () => {
    it('keeps fitting labels untouched and splits 2-line titles evenly without orphans', () => {
      expect(wrapSankeyLabelLines('Electricity', 72, 160)).toEqual(['Electricity']);
      expect(wrapSankeyLabelLines('', 0, 100)).toEqual([]);
      expect(wrapSankeyLabelLines('Grid', Number.NaN, 100)).toEqual(['Grid']);

      const text = 'Media Transcoding Delivery Hub';
      const fullWidth = estimateSankeyTextWidth(text, 14);
      const lines = wrapSankeyLabelLines(text, fullWidth, 165);
      expect(lines).toEqual(['Media Transcoding', 'Delivery Hub']);

      // Unbreakable long token still splits safely below maxWidth.
      const unbreakable = 'SuperLongUnbrokenIdentifierTokenName';
      const unbreakableWidth = estimateSankeyTextWidth(unbreakable, 14);
      const splitLines = wrapSankeyLabelLines(unbreakable, unbreakableWidth, 110);
      expect(splitLines.length).toBeGreaterThanOrEqual(2);
      expect(splitLines.join('')).toBe(unbreakable);
    });

    it('resolves stacked narrow-band vertical collisions while keeping well-spaced labels zero-drift', () => {
      const wellSpaced = resolveSankeyColumnLabelYs(
        [
          { nodeIndex: 0, targetY: 40, halfHeight: 15 },
          { nodeIndex: 1, targetY: 120, halfHeight: 15 },
          { nodeIndex: 2, targetY: 200, halfHeight: 15 },
        ],
        400,
        4
      );
      expect(wellSpaced.get(0)).toBe(40);
      expect(wellSpaced.get(1)).toBe(120);
      expect(wellSpaced.get(2)).toBe(200);

      const crowded = resolveSankeyColumnLabelYs(
        [
          { nodeIndex: 0, targetY: 340, halfHeight: 16 },
          { nodeIndex: 1, targetY: 350, halfHeight: 16 },
          { nodeIndex: 2, targetY: 360, halfHeight: 16 },
          { nodeIndex: 3, targetY: 370, halfHeight: 16 },
        ],
        400,
        4
      );
      const ys = [0, 1, 2, 3].map((idx) => crowded.get(idx)!);
      for (let i = 1; i < ys.length; i++) {
        expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(36 - 0.01);
      }
      // Upward relaxation keeps the cluster closer to canvas bounds.
      expect(ys[3] + 16).toBeLessThanOrEqual(410);
    });

    it('preserves short legacy side anchors and eliminates head-on collisions on dense 4-column graphs', () => {
      const shortNodes = [
        { id: 'Coal', value: 50, x0: 0, x1: 10, y0: 0, y1: 100, layer: 0 },
        { id: 'Power', value: 50, x0: 295, x1: 305, y0: 0, y1: 100, layer: 1 },
        { id: 'Home', value: 50, x0: 590, x1: 600, y0: 0, y1: 100, layer: 2 },
      ];
      const shortPlacements = computeSankeyLabelPlacements(shortNodes, {
        width: 600,
        height: 400,
        labelStyle: 'legacy',
        centralNodeLayer: 0,
        showValues: false,
        prefix: '',
        suffix: '',
      });
      expect(shortPlacements[0].anchor).toBe('start');
      expect(shortPlacements[1].anchor).toBe('start');
      expect(shortPlacements[2].anchor).toBe('end');
      expect(shortPlacements.every((p) => p.titleLines.length === 1)).toBe(true);

      const denseNodes = [
        { id: 'Global Edge Ingress Gateway', value: 600, x0: 0, x1: 10, y0: 0, y1: 160, layer: 0 },
        {
          id: 'Multi-Region Core Routing Mesh',
          value: 820,
          x0: 197,
          x1: 207,
          y0: 0,
          y1: 200,
          layer: 1,
        },
        {
          id: 'Cross-Border Settlement Engine',
          value: 380,
          x0: 393,
          x1: 403,
          y0: 0,
          y1: 120,
          layer: 2,
        },
        {
          id: 'Core Ledger Persistence Store',
          value: 470,
          x0: 590,
          x1: 600,
          y0: 0,
          y1: 160,
          layer: 3,
        },
      ];
      const densePlacements = computeSankeyLabelPlacements(denseNodes, {
        width: 600,
        height: 400,
        labelStyle: 'legacy',
        centralNodeLayer: 1,
        showValues: true,
        prefix: '',
        suffix: 'k',
      });
      // Every column receives its own dedicated right-facing lane, eliminating head-on collisions.
      expect(densePlacements.every((p) => p.anchor === 'start')).toBe(true);
      // Interior columns wrap to fit strictly inside their corridor (~174px).
      expect(densePlacements[0].titleLines.length).toBeGreaterThanOrEqual(2);
      expect(densePlacements[1].titleLines.length).toBeGreaterThanOrEqual(2);
      expect(densePlacements[2].titleLines.length).toBeGreaterThanOrEqual(2);
      // Exterior rightmost column stays unwrapped on 1 crisp title line + 1 value line.
      expect(densePlacements[3].titleLines).toEqual(['Core Ledger Persistence Store']);
      expect(densePlacements[3].valueLine).toBe('470k');
      expect(formatSankeyValue(Number.NaN, '$', 'M')).toBe('$0M');
    });

    it('runs linear-time 2-line wrapping on 2000-char text and 500x500 bipartite layout well under 100ms', () => {
      // 2,000-char text where estimatedLines === 2 exercises the O(T) prefix-width balanced splitter.
      const words = Array.from({ length: 200 }, (_, i) => `segment${i}`).join(' ');
      expect(words.length).toBeGreaterThanOrEqual(1900);
      const fullWidth = estimateSankeyTextWidth(words, 14);

      const t0 = performance.now();
      const wrapped = wrapSankeyLabelLines(words, fullWidth, fullWidth * 0.6);
      const wrapMs = performance.now() - t0;
      expect(wrapped.length).toBe(2);
      expect(wrapMs).toBeLessThan(100);

      // 500x500 bipartite graph + 500-column chain verifying O(N log N) buildColumns & O(1) opposing lookup.
      const bipartiteNodes = [
        ...Array.from({ length: 500 }, (_, i) => ({
          id: `Source_${i}`,
          value: 10,
          x0: 0,
          x1: 10,
          y0: i * 10,
          y1: i * 10 + 8,
          layer: 0,
        })),
        ...Array.from({ length: 500 }, (_, i) => ({
          id: `Target_${i}`,
          value: 10,
          x0: 590,
          x1: 600,
          y0: i * 10,
          y1: i * 10 + 8,
          layer: 1,
        })),
      ];

      const chainNodes = Array.from({ length: 500 }, (_, i) => ({
        id: `Col_${i}`,
        value: 10,
        x0: i * 100,
        x1: i * 100 + 10,
        y0: 0,
        y1: 20,
        layer: i,
      }));

      const t1 = performance.now();
      const biPlacements = computeSankeyLabelPlacements(bipartiteNodes, {
        width: 600,
        height: 5000,
        labelStyle: 'legacy',
        centralNodeLayer: 0,
        showValues: true,
        prefix: '',
        suffix: '',
      });
      const chainPlacements = computeSankeyLabelPlacements(chainNodes, {
        width: 50000,
        height: 200,
        labelStyle: 'legacy',
        centralNodeLayer: 0,
        showValues: false,
        prefix: '',
        suffix: '',
      });
      const layoutMs = performance.now() - t1;

      expect(biPlacements).toHaveLength(1000);
      expect(chainPlacements).toHaveLength(500);
      expect(layoutMs).toBeLessThan(100);
    });
  });

  describe('Sankey end-to-end rendering', () => {
    it('renders showValues on dedicated <tspan> lines, paints links beneath labels, and removes temporary measure group', async () => {
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        sankey: {
          showValues: true,
          suffix: 'k req/s',
        },
      });
      const code = [
        'sankey-beta',
        'Global Edge Ingress Gateway,Multi-Region Core Routing Mesh,420',
        'Multi-Region Core Routing Mesh,Cross-Border Settlement Engine,380',
        'Multi-Region Core Routing Mesh,Real-Time Fraud Risk Pipeline,40',
        'Cross-Border Settlement Engine,Core Ledger Persistence Store,320',
        'Cross-Border Settlement Engine,Customs & Tax Async Queue,60',
        'Real-Time Fraud Risk Pipeline,Live Rule Alerting Event Bus,40',
      ].join('\n');

      const { svg } = await mermaidAPI.render('pr6k-sankey-legacy', code);
      expect(svg).not.toContain('NaN');

      const host = document.createElement('div');
      host.innerHTML = svg;
      const svgEl = host.querySelector('svg')!;

      // Temporary hidden measurement group must not remain in final SVG.
      expect(svgEl.querySelector('g[visibility="hidden"]')).toBeNull();

      // Paint order: .links precedes .nodes which precedes .node-labels.
      const childClasses = [...svgEl.children].map((c) => c.getAttribute('class') ?? '');
      const linksIdx = childClasses.indexOf('links');
      const nodesIdx = childClasses.indexOf('nodes');
      const labelsIdx = childClasses.indexOf('node-labels');
      expect(linksIdx).toBeGreaterThanOrEqual(0);
      expect(nodesIdx).toBeGreaterThan(linksIdx);
      expect(labelsIdx).toBeGreaterThan(nodesIdx);

      // Every label renders value on its own <tspan class="sankey-value-label"> (not raw \n).
      const labelEls = [...svgEl.querySelectorAll('.node-labels text')];
      expect(labelEls.length).toBe(7);
      for (const label of labelEls) {
        const spans = label.querySelectorAll('tspan');
        expect(spans.length).toBeGreaterThanOrEqual(2);
        const valueSpan = label.querySelector('tspan.sankey-value-label');
        expect(valueSpan).not.toBeNull();
        expect(valueSpan!.textContent).toContain('k req/s');
      }
    });

    it('aligns outlined bg and fg <tspan> layers identically across stacked narrow branches', async () => {
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        sankey: {
          labelStyle: 'outlined',
          showValues: true,
          prefix: '$',
          suffix: 'M',
        },
      });
      const code = [
        'sankey-beta',
        'Annual Engineering Budget Pool,Core Infrastructure & Failover,480',
        'Core Infrastructure & Failover,Global Cloud Compute Capacity,260',
        'Core Infrastructure & Failover,Container Orchestration & APM,140',
        'Core Infrastructure & Failover,Security & Compliance Audits,50',
        'Core Infrastructure & Failover,Disaster Recovery Automation,30',
      ].join('\n');

      const { svg } = await mermaidAPI.render('pr6k-sankey-outlined', code);
      const host = document.createElement('div');
      host.innerHTML = svg;
      const bgLabels = [...host.querySelectorAll('.node-labels text.sankey-label-bg')];
      const fgLabels = [...host.querySelectorAll('.node-labels text.sankey-label-fg')];
      expect(bgLabels.length).toBe(6);
      expect(fgLabels.length).toBe(6);

      for (const [i, bgLabel] of bgLabels.entries()) {
        expect(bgLabel.getAttribute('x')).toBe(fgLabels[i].getAttribute('x'));
        expect(bgLabel.getAttribute('y')).toBe(fgLabels[i].getAttribute('y'));
        expect(bgLabel.getAttribute('text-anchor')).toBe(fgLabels[i].getAttribute('text-anchor'));
        const bgSpans = bgLabel.querySelectorAll('tspan');
        const fgSpans = fgLabels[i].querySelectorAll('tspan');
        expect(bgSpans.length).toBe(fgSpans.length);
        for (const [k, bgSpan] of bgSpans.entries()) {
          expect(bgSpan.getAttribute('y')).toBe(fgSpans[k].getAttribute('y'));
          expect(bgSpan.textContent).toBe(fgSpans[k].textContent);
        }
      }
    });

    it('keeps short showValues:false labels zero-drift without <tspan> and guards prototype nodeColors keys', async () => {
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        sankey: {
          showValues: false,
          nodeColors: {
            Alpha: '#123456',
          },
        },
      });
      const code = ['sankey-beta', 'Alpha,toString,20', 'toString,constructor,15'].join('\n');

      const { svg } = await mermaidAPI.render('pr6k-sankey-proto-safe', code);
      const host = document.createElement('div');
      host.innerHTML = svg;

      // Short labels with showValues:false stay plain single-line <text> (zero <tspan>).
      const labels = [...host.querySelectorAll('.node-labels text')];
      expect(labels.length).toBe(3);
      for (const label of labels) {
        expect(label.querySelectorAll('tspan').length).toBe(0);
      }

      // Prototype keys (toString, constructor) must receive valid palette color strings, never functions.
      const rects = [...host.querySelectorAll('.nodes rect')];
      expect(rects.length).toBe(3);
      expect(rects[0].getAttribute('fill')).toBe('#123456');
      for (const rect of rects) {
        const fill = rect.getAttribute('fill') ?? '';
        expect(fill).toMatch(/^#[\dA-Fa-f]{3,8}$/);
      }
    });
  });
});
