import { beforeEach, describe, expect, it, vi } from 'vitest';
import { select } from 'd3';
import { getConfig, reset, setConfig } from '../config.js';
import type { Node } from '../rendering-util/types.js';
import type { EntityNode } from '../diagrams/er/erTypes.js';
import { erBox } from '../rendering-util/rendering-elements/shapes/erBox.js';
import { hasKnownNodeBounds } from '../rendering-util/rendering-elements/shapes/knownBounds.js';
import fastdom from '../rendering-util/fastdom.js';

function estimateLineWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    width += /[\u3000-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch) ? 14 : 8;
  }
  return width;
}

function measureMultilineText(
  raw: string,
  maxWidth = Number.POSITIVE_INFINITY
): { width: number; height: number } {
  const lines = raw
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) {
    return { width: 0, height: 0 };
  }
  let totalLines = 0;
  let widest = 0;
  for (const line of lines) {
    const rawW = estimateLineWidth(line);
    if (Number.isFinite(maxWidth) && maxWidth > 0 && rawW > maxWidth) {
      totalLines += Math.ceil(rawW / maxWidth);
      widest = Math.max(widest, maxWidth);
    } else {
      totalLines += 1;
      widest = Math.max(widest, rawW);
    }
  }
  return { width: widest, height: totalLines * 20 };
}

function extractLinesFromElement(el: Element): string[] {
  const tspans = [...el.querySelectorAll('tspan.text-outer-tspan')];
  if (tspans.length > 0) {
    return tspans.map((t) => (t.textContent ?? '').trim()).filter(Boolean);
  }
  const html = el.innerHTML ?? '';
  if (/<br\s*\/?>/i.test(html)) {
    return html
      .split(/<br\s*\/?>/i)
      .map((part) => part.replace(/<[^>]+>/g, '').trim())
      .filter(Boolean);
  }
  const txt = (el.textContent ?? '').trim();
  return txt ? [txt] : [];
}

function parseTranslate(transform: string | null): { x: number; y: number } {
  const match = /translate\(\s*([^\s),]+)[\s,]+([^\s)]+)\s*\)/.exec(transform ?? '');
  return {
    x: match ? Number(match[1]) : 0,
    y: match ? Number(match[2]) : 0,
  };
}

function installMeasurementMocks(svgBBoxY = -2, onHtmlRead?: () => void) {
  const rectSpy = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      onHtmlRead?.();
      const lines = extractLinesFromElement(this);
      const explicitWidth = this.style.width ? Number.parseFloat(this.style.width) : Number.NaN;
      const limit = Number.isFinite(explicitWidth) && explicitWidth > 0 ? explicitWidth : Infinity;
      const { width, height } = measureMultilineText(lines.join('\n'), limit);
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
      const tag = this.tagName.toLowerCase();
      if (tag === 'rect') {
        return {
          x: Number(this.getAttribute('x') ?? 0),
          y: Number(this.getAttribute('y') ?? 0),
          width: Number(this.getAttribute('width') ?? 0),
          height: Number(this.getAttribute('height') ?? 0),
        };
      }
      const lines = extractLinesFromElement(this);
      const { width, height } = measureMultilineText(lines.join('\n'));
      if (width === 0 && (tag === 'path' || this.querySelector('path'))) {
        return { x: -80, y: -40, width: 160, height: 80 };
      }
      const anchor = this.getAttribute('text-anchor');
      const x = anchor === 'middle' ? -width / 2 : 0;
      return { x, y: width > 0 ? svgBBoxY : 0, width, height };
    },
  });

  Object.defineProperty(proto, 'getComputedTextLength', {
    configurable: true,
    writable: true,
    value: function (this: SVGElement) {
      return estimateLineWidth((this.textContent ?? '').trim());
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

function createEntityNode(overrides: Partial<EntityNode & Node> = {}): Node {
  return {
    id: 'entity-ORDER_DETAIL-0',
    domId: 'entity-ORDER_DETAIL-0',
    label: 'ORDER_DETAIL',
    shape: 'erBox',
    attributes: [
      {
        type: 'varchar(64)',
        name: 'order_id',
        keys: ['PK'],
        comment: '订单主键',
      },
    ],
    ...overrides,
  } as unknown as Node;
}

function createSvgParent() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  document.body.appendChild(svg);
  return { svg, parent: select(svg) };
}

describe('PR #R5B ER diagram CJK layout, wrapping, generic DOM & SVG centering', () => {
  beforeEach(() => {
    reset();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('centers multi-line CJK entity headers in both HTML and SVG export modes', async () => {
    const restore = installMeasurementMocks(-3);
    try {
      // 1. HTML labels mode
      setConfig({ htmlLabels: true, securityLevel: 'strict' });
      const { svg: htmlSvg, parent: htmlParent } = createSvgParent();
      const htmlNode = createEntityNode({
        label: 'ORDER_DETAIL<br/>跨境电商履约订单明细',
      });
      await erBox(htmlParent, htmlNode);

      const htmlNameGroup = htmlSvg.querySelector('g.label.name')!;
      const htmlNameDiv = htmlNameGroup.querySelector<HTMLDivElement>('foreignObject > div')!;
      expect(htmlNameDiv).not.toBeNull();
      expect(htmlNameDiv.style.textAlign).toBe('center');

      const htmlNameFo = htmlNameGroup.querySelector('foreignObject')!;
      const htmlNameWidth = Number(htmlNameFo.getAttribute('width'));
      const htmlTranslate = parseTranslate(htmlNameGroup.getAttribute('transform'));
      expect(htmlTranslate.x).toBeCloseTo(-htmlNameWidth / 2, 1);

      // Attribute cells remain start-aligned
      const htmlCommentDiv = htmlSvg.querySelector<HTMLDivElement>(
        'g.label.attribute-comment foreignObject > div'
      )!;
      expect(htmlCommentDiv.style.textAlign).toBe('start');

      // 2. SVG labels mode (htmlLabels: false)
      setConfig({ htmlLabels: false, securityLevel: 'strict' });
      const { svg: svgEl, parent: svgParent } = createSvgParent();
      const svgNode = createEntityNode({
        id: 'entity-ORDER_DETAIL-svg',
        domId: 'entity-ORDER_DETAIL-svg',
        label: 'ORDER_DETAIL<br/>跨境电商履约订单明细',
      });
      await erBox(svgParent, svgNode);

      const svgNameGroup = svgEl.querySelector('g.label.name')!;
      const svgNameText = svgNameGroup.querySelector('text')!;
      expect(svgNameText.getAttribute('text-anchor')).toBe('middle');
      const outerTspans = [...svgNameText.querySelectorAll('tspan.text-outer-tspan')];
      expect(outerTspans.length).toBeGreaterThanOrEqual(2);
      for (const tspan of outerTspans) {
        expect(tspan.getAttribute('text-anchor')).toBe('middle');
      }

      // Centered text with bbox.x = -w/2 yields translateX === 0 and compensates negative bbox.y (-3)
      const svgTranslate = parseTranslate(svgNameGroup.getAttribute('transform'));
      expect(svgTranslate.x).toBeCloseTo(0, 1);
      const entityPadding = getConfig().er?.entityPadding ?? 6;
      const expectedY = -svgNode.height! / 2 + (entityPadding * 1.25) / 2 - -3;
      expect(svgTranslate.y).toBeCloseTo(expectedY, 1);
    } finally {
      restore();
    }
  });

  it('wraps long CJK attribute comments while keeping short comments single-line in HTML and SVG modes', async () => {
    const restore = installMeasurementMocks(-2);
    try {
      const longComment =
        '跨境履约全链路状态描述，包含报关清关审核、海外仓分拣打包与尾程派送签收完整追踪说明';
      const shortComment = '订单状态';

      // HTML mode
      setConfig({ htmlLabels: true, securityLevel: 'strict' });
      const { svg: htmlSvg, parent: htmlParent } = createSvgParent();
      const htmlNode = createEntityNode({
        attributes: [
          { type: 'varchar(32)', name: 'status', keys: ['PK'], comment: shortComment },
          { type: 'text', name: 'fulfillment_note', keys: [], comment: longComment },
        ],
      });
      await erBox(htmlParent, htmlNode);

      const commentDivs = [
        ...htmlSvg.querySelectorAll('g.label.attribute-comment foreignObject > div'),
      ] as HTMLDivElement[];
      expect(commentDivs).toHaveLength(2);
      // Short comment does not wrap to 240px table layout
      expect(commentDivs[0].style.width).toBe('');
      // Long comment wraps at ER_COMMENT_WRAP_WIDTH (240px)
      expect(commentDivs[1].style.width).toBe('240px');
      expect(commentDivs[1].style.textAlign).toBe('start');
      // Entity width stays bounded instead of ballooning past 700px
      expect(htmlNode.width!).toBeLessThan(620);

      // SVG mode
      setConfig({ htmlLabels: false, securityLevel: 'strict' });
      const { svg: svgEl, parent: svgParent } = createSvgParent();
      const svgNode = createEntityNode({
        id: 'entity-wrap-svg',
        domId: 'entity-wrap-svg',
        attributes: [
          { type: 'varchar(32)', name: 'status', keys: ['PK'], comment: shortComment },
          { type: 'text', name: 'fulfillment_note', keys: [], comment: longComment },
        ],
      });
      await erBox(svgParent, svgNode);

      const svgCommentGroups = [...svgEl.querySelectorAll('g.label.attribute-comment')];
      expect(svgCommentGroups).toHaveLength(2);
      expect(svgCommentGroups[0].querySelectorAll('tspan.text-outer-tspan').length).toBe(1);
      expect(
        svgCommentGroups[1].querySelectorAll('tspan.text-outer-tspan').length
      ).toBeGreaterThanOrEqual(2);
      expect(svgNode.width!).toBeLessThan(640);

      // Respect markdownAutoWrap: false (long comments remain single-line in both HTML & SVG)
      setConfig({ htmlLabels: true, markdownAutoWrap: false, securityLevel: 'strict' });
      const { svg: noWrapHtmlSvg, parent: noWrapHtmlParent } = createSvgParent();
      await erBox(
        noWrapHtmlParent,
        createEntityNode({
          id: 'entity-nowrap-html',
          domId: 'entity-nowrap-html',
          attributes: [{ type: 'text', name: 'note', keys: [], comment: longComment }],
        })
      );
      const noWrapDiv = noWrapHtmlSvg.querySelector<HTMLDivElement>(
        'g.label.attribute-comment foreignObject > div'
      )!;
      expect(noWrapDiv.style.width).toBe('');

      setConfig({ htmlLabels: false, markdownAutoWrap: false, securityLevel: 'strict' });
      const { svg: noWrapSvg, parent: noWrapSvgParent } = createSvgParent();
      await erBox(
        noWrapSvgParent,
        createEntityNode({
          id: 'entity-nowrap-svg',
          domId: 'entity-nowrap-svg',
          attributes: [{ type: 'text', name: 'note', keys: [], comment: longComment }],
        })
      );
      expect(
        noWrapSvg.querySelectorAll('g.label.attribute-comment tspan.text-outer-tspan')
      ).toHaveLength(1);
    } finally {
      restore();
    }
  });

  it('preserves .nodeLabel DOM, <br/> line breaks, and strict DOMPurify stripping when mixed with generics', async () => {
    const restore = installMeasurementMocks(-2);
    try {
      setConfig({ htmlLabels: true, securityLevel: 'strict' });
      const { svg, parent } = createSvgParent();
      const node = createEntityNode({
        label: 'ORDER_CACHE~Order~<br/>订单缓存表',
        attributes: [
          {
            type: 'Map~String,List~User~~',
            name: 'user_map',
            keys: [],
            comment: '~img src=x onerror=alert(1)~',
          },
          {
            type: 'List~Order~',
            name: 'orders',
            keys: ['FK'],
            comment: '返回：List~Order~<br/>含主子订单明细',
          },
          {
            type: 'varchar',
            name: 'audit_payload',
            keys: [],
            comment: '<script>alert(1)</script><img src=x onerror=alert(1)> Map~K,V~',
          },
        ],
      });
      await erBox(parent, node);

      // Header with generic + <br/> keeps multi-line break and renders <Order> cleanly
      const headerGroup = svg.querySelector('g.label.name')!;
      expect(headerGroup.querySelectorAll('br').length).toBeGreaterThanOrEqual(1);
      expect(headerGroup.textContent).toContain('ORDER_CACHE<Order>');
      expect(headerGroup.textContent).toContain('订单缓存表');
      expect(headerGroup.textContent).not.toContain('<br/>');

      const typeSpans = [...svg.querySelectorAll('g.label.attribute-type span.nodeLabel')];
      expect(typeSpans).toHaveLength(3);
      expect(typeSpans[0].textContent?.trim()).toBe('Map<String,List<User>>');
      expect(typeSpans[1].textContent?.trim()).toBe('List<Order>');

      const commentGroups = [...svg.querySelectorAll('g.label.attribute-comment')];
      // Row 0: tilde-converted generic never parses into an <img>
      expect(commentGroups[0].querySelectorAll('img')).toHaveLength(0);
      expect(commentGroups[0].textContent?.trim()).toBe('<img src=x onerror=alert(1)>');

      // Row 1: generic + <br/> in comment keeps line break and renders List<Order>
      expect(commentGroups[1].querySelectorAll('br').length).toBeGreaterThanOrEqual(1);
      expect(commentGroups[1].textContent).toContain('返回：List<Order>');
      expect(commentGroups[1].textContent).toContain('含主子订单明细');
      expect(commentGroups[1].textContent).not.toContain('<br/>');

      // Row 2: combined <script> + <img onerror=...> + Map~K,V~ in SAME comment strips script/onerror
      // without leaking literal <script> text, while keeping Map<K,V> intact inside .nodeLabel
      expect(svg.querySelectorAll('script')).toHaveLength(0);
      expect(svg.querySelectorAll('[onerror]')).toHaveLength(0);
      expect(commentGroups[2].querySelector('span.nodeLabel')).not.toBeNull();
      expect(commentGroups[2].textContent).not.toContain('<script>');
      expect(commentGroups[2].textContent).not.toContain('alert(1)');
      expect(commentGroups[2].textContent).toContain('Map<K,V>');

      // SVG export mode: generic + <br/> preserves multi-line tspan elements and decodes <Order> / <User>
      setConfig({ htmlLabels: false, securityLevel: 'strict' });
      const { svg: svgOnly, parent: svgParent } = createSvgParent();
      await erBox(
        svgParent,
        createEntityNode({
          id: 'entity-generic-svg',
          domId: 'entity-generic-svg',
          label: 'ORDER_CACHE~Order~<br/>订单缓存表',
          attributes: [
            {
              type: 'Map~String,List~User~~',
              name: 'user_map',
              keys: [],
              comment: '返回：List~Order~<br/>含主子订单明细',
            },
          ],
        })
      );
      const svgHeaderTspans = [
        ...svgOnly.querySelectorAll('g.label.name tspan.text-outer-tspan'),
      ].map((t) => (t.textContent ?? '').trim());
      expect(svgHeaderTspans).toEqual(['ORDER_CACHE<Order>', '订单缓存表']);

      const svgTypeText = svgOnly.querySelector('g.label.attribute-type text')!;
      expect(svgTypeText.textContent?.trim()).toBe('Map<String,List<User>>');
      expect(svgTypeText.querySelectorAll('tspan').length).toBeGreaterThan(0);

      const svgCommentTspans = [
        ...svgOnly.querySelectorAll('g.label.attribute-comment tspan.text-outer-tspan'),
      ].map((t) => (t.textContent ?? '').trim());
      expect(svgCommentTspans).toEqual(['返回：List<Order>', '含主子订单明细']);
    } finally {
      restore();
    }
  });

  it('batches htmlLabels: true cell writes before the first reflow read and preserves canonical DOM order', async () => {
    const { svg, parent } = createSvgParent();
    let foreignObjectsAtFirstRead = -1;
    const restore = installMeasurementMocks(-2, () => {
      if (foreignObjectsAtFirstRead === -1) {
        foreignObjectsAtFirstRead = svg.querySelectorAll('foreignObject').length;
      }
    });
    try {
      setConfig({ htmlLabels: true, securityLevel: 'strict' });

      const node = createEntityNode({
        id: 'entity-html-batch',
        domId: 'entity-html-batch',
        label: 'ORDER_BATCH',
        attributes: [
          { type: 'bigint', name: 'id', keys: ['PK'], comment: '主键' },
          { type: 'varchar', name: 'sku', keys: ['UK'], comment: '商品编码' },
          { type: 'int', name: 'qty', keys: [], comment: '数量' },
          { type: 'decimal', name: 'amount', keys: [], comment: '金额' },
        ],
      });
      await erBox(parent, node);

      // All 1 + 4*4 = 17 cell foreignObjects must already be in the DOM before the first getBoundingClientRect()
      expect(foreignObjectsAtFirstRead).toBe(17);

      // Canonical DOM order: name first, then row-by-row type/name/keys/comment
      const labelClasses = [...svg.querySelectorAll('g.label')].map((el) =>
        el.getAttribute('class')
      );
      expect(labelClasses).toEqual([
        'label name',
        'label attribute-type',
        'label attribute-name',
        'label attribute-keys',
        'label attribute-comment',
        'label attribute-type',
        'label attribute-name',
        'label attribute-keys',
        'label attribute-comment',
        'label attribute-type',
        'label attribute-name',
        'label attribute-keys',
        'label attribute-comment',
        'label attribute-type',
        'label attribute-name',
        'label attribute-keys',
        'label attribute-comment',
      ]);
    } finally {
      restore();
    }
  });

  it('batches SVG cell measurements into a single fastdom.measure pass and draws a single top divider', async () => {
    const restore = installMeasurementMocks(-2);
    try {
      setConfig({ htmlLabels: false, securityLevel: 'strict' });
      const measureSpy = vi.spyOn(fastdom, 'measure');
      const { svg, parent } = createSvgParent();

      const node = createEntityNode({
        attributes: [
          { type: 'bigint', name: 'id', keys: ['PK'], comment: '主键' },
          { type: 'varchar', name: 'sku', keys: ['UK'], comment: '商品编码' },
          { type: 'int', name: 'qty', keys: [], comment: '数量' },
          { type: 'decimal', name: 'amount', keys: [], comment: '金额' },
          { type: 'timestamp', name: 'created_at', keys: [], comment: '创建时间' },
        ],
      });
      await erBox(parent, node);

      // All 1 header + 5*4 = 21 cells measured in exactly 1 batched fastdom.measure call
      expect(measureSpy).toHaveBeenCalledTimes(1);

      // Dividers: 1 top horizontal + 3 vertical (type|name, name|keys, keys|comment) = 4 total
      const dividers = [...svg.querySelectorAll('g.divider')];
      expect(dividers).toHaveLength(4);

      // Non-handDrawn marks exact knownBounds; handDrawn clears knownBounds
      expect(hasKnownNodeBounds(node)).toBe(true);

      const { parent: handParent } = createSvgParent();
      const handNode = createEntityNode({
        id: 'entity-handdrawn',
        domId: 'entity-handdrawn',
        look: 'handDrawn',
      });
      await erBox(handParent, handNode);
      expect(hasKnownNodeBounds(handNode)).toBe(false);
    } finally {
      restore();
    }
  });

  it('centers attribute-less ER entities under htmlLabels: false and handles edge inputs safely', async () => {
    const restore = installMeasurementMocks(-4);
    try {
      setConfig({ htmlLabels: false, securityLevel: 'strict' });

      // Attribute-less entity with multi-line CJK label (even if centerLabel is set)
      const { svg, parent } = createSvgParent();
      const attrLessNode = createEntityNode({
        id: 'entity-attrless',
        domId: 'entity-attrless',
        label: 'AUDIT_LOG<br/>审计日志归档表',
        attributes: [],
        centerLabel: true,
      });
      await erBox(parent, attrLessNode);

      const textEl = svg.querySelector('text')!;
      expect(textEl.getAttribute('text-anchor')).toBe('middle');
      const tspans = [...textEl.querySelectorAll('tspan.text-outer-tspan')];
      expect(tspans.length).toBeGreaterThanOrEqual(2);
      for (const tspan of tspans) {
        expect(tspan.getAttribute('text-anchor')).toBe('middle');
      }

      const labelGroup = svg.querySelector('g.label')!;
      const groupPos = parseTranslate(labelGroup.getAttribute('transform'));
      const textPos = parseTranslate(textEl.getAttribute('transform'));
      expect(groupPos.x).toBe(0);
      expect(textPos.x).toBeCloseTo(0, 1);
      // Compensates bbox.y = -4 vertically: -(40/2) - (-4) = -16
      expect(groupPos.y).toBeCloseTo(-16, 1);
      expect(Number.isNaN(groupPos.y)).toBe(false);

      // Defensive edge case: undefined attributes, empty label, negative/NaN ER config padding
      setConfig({
        htmlLabels: false,
        securityLevel: 'strict',
        er: {
          diagramPadding: -10,
          entityPadding: Number.NaN,
          minEntityWidth: -50,
        },
      });
      const { svg: edgeSvg, parent: edgeParent } = createSvgParent();
      const emptyNode = {
        id: 'entity-empty',
        domId: 'entity-empty',
        label: '',
        shape: 'erBox',
      } as unknown as Node;
      await expect(erBox(edgeParent, emptyNode)).resolves.toBeDefined();
      // Empty attribute table draws zero interior dividers and zero NaN transforms
      expect(edgeSvg.querySelectorAll('g.divider')).toHaveLength(0);
      expect(edgeSvg.innerHTML).not.toContain('NaN');
    } finally {
      restore();
    }
  });
});
