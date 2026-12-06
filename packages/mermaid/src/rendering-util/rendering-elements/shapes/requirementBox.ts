import { select } from 'd3';
import rough from 'roughjs';
import { getEffectiveHtmlLabels } from '../../../config.js';
import { getConfig, sanitizeText } from '../../../diagram-api/diagramAPI.js';
import {
  computeRequirementBoxLayout,
  DEFAULT_REQUIREMENT_MAX_CONTENT_WIDTH,
  estimateRequirementTextSize,
  type RequirementRowMetrics,
} from '../../../diagrams/requirement/requirementLayout.js';
import type { Element, Requirement } from '../../../diagrams/requirement/types.js';
import type { Bounds, D3Selection, Point } from '../../../types.js';
import { decodeEntities } from '../../../utils.js';
import { createText } from '../../createText.js';
import fastdom from '../../fastdom.js';
import type { Node } from '../../types.js';
import intersect from '../intersect/index.js';
import { styles2String, userNodeOverrides } from './handDrawnShapeStyles.js';
import { getNodeClasses, updateNodeBounds } from './util.js';

type TextAlignment = 'center' | 'start';

interface RenderedRequirementRow {
  el: D3Selection<SVGGElement>;
  metrics: RequirementRowMetrics;
}

export async function requirementBox<T extends SVGGraphicsElement>(
  parent: D3Selection<T>,
  node: Node
) {
  const { labelStyles, nodeStyles } = styles2String(node);
  node.labelStyle = labelStyles;
  const requirementNode = node as unknown as Requirement;
  const elementNode = node as unknown as Element;
  const isRequirementNode = 'verifyMethod' in node;
  const classes = getNodeClasses(node);
  const config = getConfig();
  const { themeVariables } = config;
  const { borderColorArray, requirementEdgeLabelBackground } = themeVariables;
  const maxContentWidth = DEFAULT_REQUIREMENT_MAX_CONTENT_WIDTH;

  // Add outer g element
  const shapeSvg = parent
    .insert('g')
    .attr('class', classes)
    .attr('id', node.domId ?? node.id);

  const stereotypeText = isRequirementNode
    ? `&lt;&lt;${requirementNode.type}&gt;&gt;`
    : '&lt;&lt;Element&gt;&gt;';
  const nameStyle = node.labelStyle
    ? `${node.labelStyle}; font-weight: bold;`
    : 'font-weight: bold;';
  const rawBodyFields: string[] = (
    isRequirementNode
      ? [
          requirementNode.requirementId ? `ID: ${requirementNode.requirementId}` : '',
          requirementNode.text ? `Text: ${requirementNode.text}` : '',
          requirementNode.risk ? `Risk: ${requirementNode.risk}` : '',
          requirementNode.verifyMethod ? `Verification: ${requirementNode.verifyMethod}` : '',
        ]
      : [
          elementNode.type ? `Type: ${elementNode.type}` : '',
          elementNode.docRef ? `Doc Ref: ${elementNode.docRef}` : '',
        ]
  ).filter(Boolean);

  // Launch all header and body row renders concurrently so fastdom.measure batches DOM reads
  // across every row of every card in O(1) reflow passes instead of 6*N sequential flushes.
  const [stereotypeRow, nameRow, ...rawBodyRows] = await Promise.all([
    addText(shapeSvg, stereotypeText, node.labelStyle, 'center', maxContentWidth),
    addText(shapeSvg, requirementNode.name ?? '', nameStyle, 'center', maxContentWidth),
    ...rawBodyFields.map((fieldText) =>
      addText(shapeSvg, fieldText, node.labelStyle, 'start', maxContentWidth)
    ),
  ]);

  const headerRows: RenderedRequirementRow[] = [stereotypeRow, nameRow].filter(
    (row): row is RenderedRequirementRow => row !== null
  );
  const bodyRows: RenderedRequirementRow[] = rawBodyRows.filter(
    (row): row is RenderedRequirementRow => row !== null
  );

  const layout = computeRequirementBoxLayout(
    headerRows.map((row) => row.metrics),
    bodyRows.map((row) => row.metrics),
    {
      horizontalPadding: 18,
      verticalPadding: 14,
      headerRowGap: 4,
      headerBodyGap: 20,
      bodyRowGap: 6,
      minWidth: config.requirement?.rect_min_width,
    }
  );

  // Setup roughjs
  // @ts-ignore TODO: Fix rough typings
  const rc = rough.svg(shapeSvg);
  const options = userNodeOverrides(node, {});

  if (node.look !== 'handDrawn') {
    options.roughness = 0;
    options.fillStyle = 'solid';
  }

  // Create and center rectangle
  const roughRect = rc.rectangle(
    layout.boxX,
    layout.boxY,
    layout.totalWidth,
    layout.totalHeight,
    options
  );

  const rect = shapeSvg.insert(() => roughRect, ':first-child');
  rect.attr('class', 'basic label-container outer-path').attr('style', nodeStyles);

  if (borderColorArray?.length) {
    const colorIndex = node.colorIndex ?? 0;
    shapeSvg.attr('data-color-id', `color-${colorIndex % borderColorArray.length}`);
  }

  for (const [i, headerRow] of headerRows.entries()) {
    const placement = layout.headerPlacements[i];
    headerRow.el.attr('transform', `translate(${placement.translateX}, ${placement.translateY})`);
  }

  for (const [i, bodyRow] of bodyRows.entries()) {
    const placement = layout.bodyPlacements[i];
    bodyRow.el.attr('transform', `translate(${placement.translateX}, ${placement.translateY})`);
  }

  // Insert divider line cleanly centered in the gap between header and body rows
  if (layout.dividerY !== null) {
    const lineY = layout.dividerY;
    let roughLine: SVGGElement;
    if (node.look === 'neo') {
      const thickness = 0.001;
      const polygonPoints: [number, number][] = [
        [layout.boxX, lineY],
        [layout.boxX + layout.totalWidth, lineY],
        [layout.boxX + layout.totalWidth, lineY + thickness],
        [layout.boxX, lineY + thickness],
      ];
      roughLine = rc.polygon(polygonPoints, options);
    } else {
      roughLine = rc.line(layout.boxX, lineY, layout.boxX + layout.totalWidth, lineY, options);
    }
    const dividerLine = shapeSvg.insert(() => roughLine);
    dividerLine.attr('class', 'divider');
  }

  updateNodeBounds(
    node,
    rect,
    node.look !== 'handDrawn' ? { width: layout.totalWidth, height: layout.totalHeight } : undefined
  );
  if (!Number.isFinite(node.width) || (node.width ?? 0) <= 0) {
    node.width = layout.totalWidth;
  }
  if (!Number.isFinite(node.height) || (node.height ?? 0) <= 0) {
    node.height = layout.totalHeight;
  }

  node.calcIntersect = function (bounds: Bounds, point: Point) {
    return intersect.rect(bounds, point);
  };
  node.intersect = function (point) {
    return intersect.rect(node, point);
  };

  if (
    nodeStyles &&
    node.look !== 'handDrawn' &&
    (requirementEdgeLabelBackground || borderColorArray?.length)
  ) {
    shapeSvg.selectAll('path').attr('style', nodeStyles);
  }

  return shapeSvg;
}

async function addText<T extends SVGGraphicsElement>(
  parentGroup: D3Selection<T>,
  inputText: string,
  style = '',
  alignment: TextAlignment = 'center',
  maxContentWidth = DEFAULT_REQUIREMENT_MAX_CONTENT_WIDTH
): Promise<RenderedRequirementRow | null> {
  if (inputText === '') {
    return null;
  }
  const textEl = parentGroup.insert('g').attr('class', 'label').attr('style', style);
  const config = getConfig();
  const useHtmlLabels = getEffectiveHtmlLabels(config);
  const fontSize =
    typeof config.requirement?.fontSize === 'number' && config.requirement.fontSize > 0
      ? config.requirement.fontSize
      : typeof config.fontSize === 'number' && config.fontSize > 0
        ? config.fontSize
        : 16;

  const decodedText = decodeEntities(inputText);
  // Passing maxContentWidth directly avoids spawning a temporary SVG per field for
  // calculateTextWidth while preserving single-line rendering for all short fields.
  const wrapWidth = maxContentWidth;

  const text = await createText(
    textEl,
    sanitizeText(decodedText),
    {
      width: wrapWidth,
      classes: 'markdown-node-label',
      useHtmlLabels,
      style,
    },
    config
  );

  let width = 0;
  let height = 0;
  let localX = 0;
  let localY = 0;

  if (!useHtmlLabels) {
    const textElSvg =
      text.tagName.toLowerCase() === 'text' ? text : (text.querySelector('text') ?? text);
    const anchor = alignment === 'start' ? 'start' : 'middle';
    textElSvg.setAttribute('text-anchor', anchor);

    // Normalize CSS `color:` to SVG `fill:` when style does not already declare fill.
    let svgStyle = style;
    if (
      svgStyle &&
      /(?:^|;)\s*color\s*:/i.test(svgStyle) &&
      !/(?:^|;)\s*fill\s*:/i.test(svgStyle)
    ) {
      svgStyle = svgStyle.replace(/(^|;\s*)color(\s*:)/gi, '$1fill$2');
    }

    const textSpans = [...textElSvg.querySelectorAll('tspan')];
    for (const span of textSpans) {
      span.setAttribute('text-anchor', anchor);
      if (svgStyle) {
        span.setAttribute('style', svgStyle);
      }
    }

    try {
      const rawBox = await fastdom.measure(() => (textElSvg as SVGGraphicsElement).getBBox());
      if (
        rawBox &&
        Number.isFinite(rawBox.width) &&
        Number.isFinite(rawBox.height) &&
        rawBox.width > 0 &&
        rawBox.height > 0
      ) {
        width = Math.ceil(rawBox.width);
        height = Math.ceil(rawBox.height);
        localX = Number.isFinite(rawBox.x) ? rawBox.x : 0;
        localY = Number.isFinite(rawBox.y) ? rawBox.y : 0;
      }
    } catch {
      // Fallback handled below when running in jsdom
    }
    if (width <= 0 || height <= 0) {
      const estimated = estimateRequirementTextSize(decodedText, fontSize, wrapWidth);
      width = estimated.width;
      height = estimated.height;
      localX = alignment === 'start' ? 0 : -width / 2;
      localY = 0;
    }
  } else {
    const div = text.children[0];
    const dv = select(text);

    if (div && alignment === 'start') {
      select(div).style('text-align', 'left');
    }
    const rawRect = div ? await fastdom.measure(() => div.getBoundingClientRect()) : undefined;
    if (
      rawRect &&
      Number.isFinite(rawRect.width) &&
      Number.isFinite(rawRect.height) &&
      rawRect.width > 0 &&
      rawRect.height > 0
    ) {
      width = Math.ceil(rawRect.width);
      height = Math.ceil(rawRect.height);
    } else {
      const estimated = estimateRequirementTextSize(decodedText, fontSize, wrapWidth);
      width = estimated.width;
      height = estimated.height;
    }
    dv.attr('width', width);
    dv.attr('height', height);
  }

  return {
    el: textEl,
    metrics: {
      width,
      height,
      localX,
      localY,
    },
  };
}
