import { beforeEach, describe, expect, it, vi } from 'vitest';
import { select } from 'd3';
import { reset, setConfig } from '../config.js';
import { ClassDB } from '../diagrams/class/classDb.js';
import { ClassMember } from '../diagrams/class/classTypes.js';
import { parseGenericTypes } from '../diagrams/common/common.js';
import { classBox } from '../rendering-util/rendering-elements/shapes/classBox.js';
import { hasKnownNodeBounds } from '../rendering-util/rendering-elements/shapes/knownBounds.js';
import fastdom from '../rendering-util/fastdom.js';
import type { Node } from '../rendering-util/types.js';
import type { ClassNode } from '../diagrams/class/classTypes.js';
import classUnifiedRenderer from '../diagrams/class/classRenderer-v3-unified.js';
import * as renderModule from '../rendering-util/render.js';
import * as setupViewPortModule from '../rendering-util/setupViewPortForSVG.js';
import utils from '../utils.js';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';

function createMockClassNode(overrides: Partial<ClassNode> = {}): Node {
  const base: ClassNode = {
    id: 'OrderRepo',
    type: '用户订单',
    label: '订单支付与风控核心仓库',
    text: '订单支付与风控核心仓库&lt;用户订单&gt;',
    shape: 'classBox',
    cssClasses: 'default',
    annotations: ['interface', 'deprecated'],
    members: [
      new ClassMember('+String user_first_name_label', 'attribute'),
      new ClassMember('# String protected_token', 'attribute'),
    ],
    methods: [
      new ClassMember(
        '+Map~String, List~用户订单~~ 查询订单详情并计算汇总金额(String 用户编号)',
        'method'
      ),
    ],
    styles: [],
    domId: 'classId-OrderRepo-0',
    ...overrides,
  };
  return base as unknown as Node;
}

function estimateTextWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    width += /[\u3000-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch) ? 14 : 8;
  }
  return Math.max(width, text.length > 0 ? 12 : 0);
}

function installDeterministicMeasurementMocks() {
  const rectSpy = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      const rawText = (this.textContent ?? '').trim();
      const lines = rawText ? rawText.split('\n') : [];
      const width =
        lines.length === 0 ? 0 : Math.max(...lines.map((line) => estimateTextWidth(line)));
      const height = rawText.length > 0 ? Math.max(20, lines.length * 20) : 0;
      return {
        x: 0,
        y: 0,
        width,
        height,
        top: 0,
        left: 0,
        bottom: height,
        right: width,
        toJSON: () => ({}),
      };
    });

  const proto = SVGElement.prototype as unknown as Record<string, unknown>;
  const prevBBox = Object.getOwnPropertyDescriptor(proto, 'getBBox');
  const prevTextLen = Object.getOwnPropertyDescriptor(proto, 'getComputedTextLength');

  Object.defineProperty(proto, 'getBBox', {
    configurable: true,
    writable: true,
    value: function (this: SVGElement) {
      const rawText = (this.textContent ?? '').trim();
      if (rawText.length > 0) {
        return { x: 0, y: 0, width: estimateTextWidth(rawText), height: 20 };
      }
      // RoughJS handDrawn containers hold vector <path> geometry with empty textContent.
      if (this.tagName.toLowerCase() === 'path' || this.querySelector('path')) {
        return { x: -60, y: -40, width: 120, height: 80 };
      }
      return { x: 0, y: 0, width: 0, height: 0 };
    },
  });

  Object.defineProperty(proto, 'getComputedTextLength', {
    configurable: true,
    writable: true,
    value: function (this: SVGElement) {
      return estimateTextWidth((this.textContent ?? '').trim());
    },
  });

  return () => {
    rectSpy.mockRestore();
    if (prevBBox) {
      Object.defineProperty(proto, 'getBBox', prevBBox);
    } else {
      delete proto.getBBox;
    }
    if (prevTextLen) {
      Object.defineProperty(proto, 'getComputedTextLength', prevTextLen);
    } else {
      delete proto.getComputedTextLength;
    }
  };
}

function parseTranslate(transform: string | null): { x: number; y: number } {
  const match = /translate\(\s*([\d.-]+)\s*,\s*([\d.-]+)\s*\)/.exec(transform ?? '');
  if (!match) {
    return { x: 0, y: 0 };
  }
  return { x: Number(match[1]), y: Number(match[2]) };
}

function parseRectWidthHeight(pathD: string | null): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  const match =
    /m\s*([\d.-]+)\s+([\d.-]+)\s+l\s*([\d.-]+)\s+([\d.-]+)\s+l\s*([\d.-]+)\s+([\d.-]+)/i.exec(
      pathD ?? ''
    );
  if (!match) {
    throw new Error(`Unexpected classBox path d="${pathD}"`);
  }
  const x1 = Number(match[1]);
  const y1 = Number(match[2]);
  const x2 = Number(match[3]);
  const y3 = Number(match[6]);
  return { x: x1, y: y1, width: x2 - x1, height: y3 - y1 };
}

function parseDividerY(pathD: string | null): number {
  const match = /m\s*[\d.-]+\s+([\d.-]+)\s+c/i.exec(pathD ?? '');
  if (!match) {
    throw new Error(`Unexpected divider path d="${pathD}"`);
  }
  return Number(match[1]);
}

describe('PR #R4A — Class Box Layout, Multi-Annotations, Nested Generics & Config', () => {
  beforeEach(() => {
    reset();
    setConfig({
      securityLevel: 'strict',
      htmlLabels: true,
      class: { padding: 12, hideEmptyMembersBox: false },
    });
  });

  describe('1. Multi-annotation, symmetric padding, divider clearance & fastdom batching', () => {
    it.each([
      ['htmlLabels: true', true],
      ['htmlLabels: false', false],
    ])(
      'renders 0, 1, and 3 stacked annotations symmetrically with zero divider collisions (%s)',
      async (_label, htmlLabels) => {
        const restore = installDeterministicMeasurementMocks();
        try {
          setConfig({
            securityLevel: 'strict',
            htmlLabels,
            class: { padding: 12, hideEmptyMembersBox: false },
          });

          const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          for (const annotations of [[], ['interface'], ['interface', 'deprecated', '核心服务']]) {
            const parent = select(
              svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'g'))
            );
            const node = createMockClassNode({
              id: `Repo_${annotations.length}`,
              annotations,
            });
            const measureSpy = vi.spyOn(fastdom, 'measure');
            const shapeEl = await classBox(parent, node);
            const measureCalls = measureSpy.mock.calls.length;
            measureSpy.mockRestore();

            // Batching check: classBox + textHelper runs at most 1 batched fastdom.measure pass
            // beyond createText's own per-HTML-span measures (for SVG labels, strictly 1 measure call).
            if (!htmlLabels) {
              expect(measureCalls).toBe(1);
            }

            const annoNodes = shapeEl
              .selectAll('.annotation-group .nodeLabel, .annotation-group text')
              .nodes();
            expect(annoNodes.length).toBe(annotations.length);

            const annoGroup = shapeEl.select('.annotation-group');
            const labelGroup = shapeEl.select('.label-group');
            const membersGroup = shapeEl.select('.members-group');
            const methodsGroup = shapeEl.select('.methods-group');

            // Verify stacked annotations have strictly non-overlapping Y coordinates.
            if (annotations.length > 1) {
              const ys = shapeEl
                .selectAll('.annotation-group > g.label')
                .nodes()
                .map((el) => parseTranslate((el as Element).getAttribute('transform')).y);
              for (let i = 1; i < ys.length; i++) {
                expect(ys[i]).toBeGreaterThanOrEqual(ys[i - 1] + 20);
              }
            }

            const bgPath = shapeEl.select('.basic.label-container > path').attr('d');
            const rect = parseRectWidthHeight(bgPath);
            expect(rect.width).toBeCloseTo(node.width ?? 0, 1);
            expect(rect.height).toBeCloseTo(node.height ?? 0, 1);

            // Symmetric horizontal padding: members/methods start at -contentWidth/2 = rect.x + PADDING
            const membersPos = parseTranslate(membersGroup.attr('transform'));
            const methodsPos = parseTranslate(methodsGroup.attr('transform'));
            expect(membersPos.x).toBeCloseTo(rect.x + 12, 1);
            expect(methodsPos.x).toBeCloseTo(rect.x + 12, 1);

            // Box width is strictly driven by max compartment width + 2 * PADDING (no +labelW/2 bloat)
            const expectedMaxMethodW = estimateTextWidth(
              '+Map<String, List<用户订单>> 查询订单详情并计算汇总金额(String 用户编号)'
            );
            expect(rect.width).toBeCloseTo(expectedMaxMethodW + 24, 1);

            // Dividers maintain >= GAP (12px) clearance from header, members, and methods
            const dividers = shapeEl.selectAll('.divider > path').nodes();
            expect(dividers.length).toBe(2);
            const firstDivY = parseDividerY((dividers[0] as Element).getAttribute('d'));
            const secondDivY = parseDividerY((dividers[1] as Element).getAttribute('d'));
            const labelY = parseTranslate(labelGroup.attr('transform')).y;
            const annoY = parseTranslate(annoGroup.attr('transform')).y;
            if (annotations.length > 0) {
              expect(labelY).toBeGreaterThanOrEqual(annoY + annotations.length * 20);
            }
            expect(firstDivY - (labelY + 20)).toBeGreaterThanOrEqual(11.9);
            expect(membersPos.y - firstDivY).toBeGreaterThanOrEqual(11.9);
            expect(secondDivY - (membersPos.y + 40)).toBeGreaterThanOrEqual(11.9);
            expect(methodsPos.y - secondDivY).toBeGreaterThanOrEqual(11.9);
          }
        } finally {
          restore();
        }
      }
    );

    it('handles empty/degenerate compartments and handDrawn vs classic knownBounds cleanly', async () => {
      const restore = installDeterministicMeasurementMocks();
      try {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');

        // Members-only + hideEmptyMembersBox: true => 1 divider or 2 dividers with valid finite bounds
        setConfig({
          securityLevel: 'strict',
          htmlLabels: true,
          class: { padding: 12, hideEmptyMembersBox: true },
        });
        const emptyBoth = createMockClassNode({
          id: 'EmptyBoth',
          label: '',
          text: '',
          annotations: [],
          members: [],
          methods: [],
        });
        const emptyEl = await classBox(
          select(svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'g'))),
          emptyBoth
        );
        expect(Number.isFinite(emptyBoth.width)).toBe(true);
        expect(Number.isFinite(emptyBoth.height)).toBe(true);
        expect(emptyBoth.width).toBeGreaterThan(0);
        expect(emptyBoth.height).toBeGreaterThan(0);
        expect(emptyEl.selectAll('.divider').nodes().length).toBe(0);
        expect(hasKnownNodeBounds(emptyBoth)).toBe(true);

        // hideEmptyMembersBox: false renders 2 dividers even when members/methods are empty
        setConfig({
          securityLevel: 'strict',
          htmlLabels: true,
          class: { padding: 12, hideEmptyMembersBox: false },
        });
        const emptyVisible = createMockClassNode({
          id: 'EmptyVisible',
          annotations: [],
          members: [],
          methods: [],
        });
        const visibleEl = await classBox(
          select(svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'g'))),
          emptyVisible
        );
        expect(visibleEl.selectAll('.divider').nodes().length).toBe(2);
        expect(hasKnownNodeBounds(emptyVisible)).toBe(true);

        // handDrawn must NOT mark knownBoundsNodes
        const handDrawnNode = createMockClassNode({
          id: 'HandDrawnRepo',
        });
        handDrawnNode.look = 'handDrawn';
        await classBox(
          select(svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'g'))),
          handDrawnNode
        );
        expect(hasKnownNodeBounds(handDrawnNode)).toBe(false);
        expect(handDrawnNode.width).toBeGreaterThan(0);
        expect(handDrawnNode.height).toBeGreaterThan(0);
      } finally {
        restore();
      }
    });
  });

  describe('2. parseGenericTypes nested, prose, CJK, O(L) & strict XSS matrix', () => {
    it('parses balanced nested CJK/ASCII generics and preserves prose/stray tildes', () => {
      expect(parseGenericTypes('Map~String, List~用户订单~~')).toBe('Map<String, List<用户订单>>');
      expect(parseGenericTypes('Map~K, Tuple~List~A~, Set~B~~~')).toBe(
        'Map<K, Tuple<List<A>, Set<B>>>'
      );
      expect(parseGenericTypes('Map~K, V~ fn(List~A~ a, Set~B~ b)')).toBe(
        'Map<K, V> fn(List<A> a, Set<B> b)'
      );
      expect(parseGenericTypes('Map~String, List~?~~')).toBe('Map<String, List<?>>');
      expect(parseGenericTypes('Map~String, List~?~~~')).toBe('Map<String, List<?>>~');
      expect(parseGenericTypes('Map~String, List~? extends Number~~')).toBe(
        'Map<String, List<? extends Number>>'
      );
      expect(parseGenericTypes('~Map~K, List~V~~')).toBe('~Map<K, List<V>>');
      expect(parseGenericTypes('a ~ b')).toBe('a ~ b');
      expect(parseGenericTypes('a ~ b ~ c')).toBe('a ~ b ~ c');
      expect(parseGenericTypes('~unclosed')).toBe('~unclosed');
      expect(parseGenericTypes('List~T~foo ~5')).toBe('List<T>foo ~5');
      expect(parseGenericTypes('List~订单~数量 ~10')).toBe('List<订单>数量 ~10');
    });

    it('runs in strictly linear O(L) time on 10,000 tildes and keeps XSS payloads escaped in ClassMember & classBox', async () => {
      const adversarial = '~'.repeat(10_000);
      const started = performance.now();
      const result = parseGenericTypes(adversarial);
      const elapsed = performance.now() - started;
      expect(result.length).toBe(10_000);
      expect(elapsed).toBeLessThan(100);

      const xssMember = new ClassMember('+img~src=x onerror=alert(1)~', 'attribute');
      expect(xssMember.text).not.toContain('<img');
      expect(xssMember.text).toContain('&lt;');
      expect(xssMember.text).toContain('&gt;');

      // End-to-end strict DOM rendering check: neither member nor class generic injects an <img> element.
      const restore = installDeterministicMeasurementMocks();
      try {
        setConfig({
          securityLevel: 'strict',
          htmlLabels: true,
          class: { padding: 12, hideEmptyMembersBox: false },
        });
        const db = new ClassDB();
        db.addClass('Img~src=x onerror=alert(1)~');
        const cls = db.getClass('Img');
        expect(cls.text).not.toContain('<');
        expect(cls.text).toContain('&lt;');

        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        const parent = select(
          svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'g'))
        );
        const node = createMockClassNode({
          id: 'XssRepo',
          text: cls.text,
          annotations: [],
          members: [xssMember],
          methods: [],
        });
        const shapeEl = await classBox(parent, node);
        expect(shapeEl.selectAll('img').nodes().length).toBe(0);
        expect(shapeEl.selectAll('[onerror]').nodes().length).toBe(0);
        const renderedHtml = shapeEl.node()?.innerHTML ?? '';
        expect(renderedHtml).not.toContain('<img');
        expect(renderedHtml).not.toContain('<src=');
        expect(renderedHtml).toContain('&lt;src=x onerror=alert(1)&gt;');
      } finally {
        restore();
      }
    });
  });

  describe('3. ClassDB nested class-level generics & setClassLabel safety', () => {
    it('preserves nested class-level generics, escapes < and > in text, and guards missing classes', () => {
      const db = new ClassDB();
      db.addClass('OrderRepo~用户订单~');
      db.setClassLabel('OrderRepo', '订单支付与风控核心仓库');
      const repo = db.getClass('OrderRepo');
      expect(repo.label).toBe('订单支付与风控核心仓库');
      expect(repo.type).toBe('用户订单');
      expect(repo.text).toBe('订单支付与风控核心仓库&lt;用户订单&gt;');

      db.addClass('Cache~Map~String, List~User~~~');
      const cache = db.getClass('Cache');
      expect(cache.type).toBe('Map<String, List<User>>');
      expect(cache.text).toBe('Cache&lt;Map&lt;String, List&lt;User&gt;&gt;&gt;');

      db.setClassLabel('Cache', '缓存仓库');
      expect(cache.text).toBe('缓存仓库&lt;Map&lt;String, List&lt;User&gt;&gt;&gt;');

      // Missing class ID must not throw
      expect(() => db.setClassLabel('NonExistentClass', '未知类')).not.toThrow();
    });
  });

  describe('4. classRenderer-v3-unified config.class precedence', () => {
    it('prefers config.class over config.state, falls back to config.state, and preserves legacy defaults', async () => {
      addDiagrams();
      interface CapturedLayout {
        nodeSpacing?: number;
        rankSpacing?: number;
        diagramPadding?: number;
        titleTopMargin?: number;
        useMaxWidth?: boolean;
      }
      const capturedLayouts: CapturedLayout[] = [];
      let currentEntry: CapturedLayout = {};

      const renderSpy = vi.spyOn(renderModule, 'render').mockImplementation((layoutData) => {
        currentEntry = {
          nodeSpacing: layoutData.nodeSpacing,
          rankSpacing: layoutData.rankSpacing,
        };
        return Promise.resolve();
      });
      const titleSpy = vi
        .spyOn(utils, 'insertTitle')
        .mockImplementation((_parent, _cssClass, titleTopMargin) => {
          currentEntry.titleTopMargin = titleTopMargin;
        });
      const viewportSpy = vi
        .spyOn(setupViewPortModule, 'setupViewPortForSVG')
        .mockImplementation((_svg, padding, _cssClass, useMaxWidth) => {
          currentEntry.diagramPadding = padding;
          currentEntry.useMaxWidth = useMaxWidth;
          capturedLayouts.push(currentEntry);
        });

      const createdSvgs: SVGSVGElement[] = [];
      const createSvgHost = (id: string) => {
        const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        el.setAttribute('id', id);
        document.body.appendChild(el);
        createdSvgs.push(el);
      };

      try {
        const db = new ClassDB();
        db.addClass('Alpha');
        const diagObj = { db, type: 'class' } as Parameters<typeof classUnifiedRenderer.draw>[3];

        // 1) Explicit config.class overrides config.state
        reset();
        setConfig({
          class: {
            nodeSpacing: 88,
            rankSpacing: 77,
            diagramPadding: 16,
            titleTopMargin: 40,
            useMaxWidth: false,
          },
          state: {
            nodeSpacing: 33,
            rankSpacing: 22,
            titleTopMargin: 19,
            useMaxWidth: true,
          },
        });
        createSvgHost('c1');
        await classUnifiedRenderer.draw('classDiagram\nclass Alpha', 'c1', '12.3.0', diagObj);

        // 2) Unset config.class spacing falls back to config.state for backward compatibility
        reset();
        setConfig({
          state: { nodeSpacing: 33, rankSpacing: 22 },
        });
        createSvgHost('c2');
        await classUnifiedRenderer.draw('classDiagram\nclass Alpha', 'c2', '12.3.0', diagObj);

        // 3) Neither set preserves exact legacy defaults (50, 50, 8, 25, true)
        reset();
        createSvgHost('c3');
        await classUnifiedRenderer.draw('classDiagram\nclass Alpha', 'c3', '12.3.0', diagObj);

        expect(capturedLayouts).toEqual([
          {
            nodeSpacing: 88,
            rankSpacing: 77,
            diagramPadding: 16,
            titleTopMargin: 40,
            useMaxWidth: false,
          },
          {
            nodeSpacing: 33,
            rankSpacing: 22,
            diagramPadding: 8,
            titleTopMargin: 25,
            useMaxWidth: true,
          },
          {
            nodeSpacing: 50,
            rankSpacing: 50,
            diagramPadding: 8,
            titleTopMargin: 25,
            useMaxWidth: true,
          },
        ]);
      } finally {
        renderSpy.mockRestore();
        titleSpy.mockRestore();
        viewportSpy.mockRestore();
        for (const el of createdSvgs) {
          el.remove();
        }
      }
    });
  });
});
