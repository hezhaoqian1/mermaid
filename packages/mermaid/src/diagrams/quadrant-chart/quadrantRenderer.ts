// @ts-nocheck - don't check until handle it
import { select } from 'd3';
import { getConfig } from '../../diagram-api/diagramAPI.js';
import { log } from '../../logger.js';
import { configureSvgSize } from '../../setupGraphViewbox.js';
import type { Diagram } from '../../Diagram.js';
import type {
  QuadrantBuildType,
  QuadrantLineType,
  QuadrantPointType,
  QuadrantQuadrantsType,
  QuadrantTextType,
  TextHorizontalPos,
  TextVerticalPos,
} from './quadrantBuilder.js';
import {
  clampAxisLabelPosition,
  resolvePointLabelPlacements,
  wrapQuadrantTextLines,
  type PointLabelInput,
  type RectBox,
} from './quadrantLabelLayout.js';

const TITLE_HORIZONTAL_MARGIN = 16;
const QUADRANT_TITLE_HORIZONTAL_MARGIN = 12;

function safeGetBBox(el: SVGTextElement | null | undefined): { width: number; height: number } {
  if (!el || typeof el.getBBox !== 'function') {
    return { width: 0, height: 0 };
  }
  try {
    const bbox = el.getBBox();
    const width = bbox && Number.isFinite(bbox.width) && bbox.width > 0 ? bbox.width : 0;
    const height = bbox && Number.isFinite(bbox.height) && bbox.height > 0 ? bbox.height : 0;
    return { width, height };
  } catch {
    return { width: 0, height: 0 };
  }
}

function renderWrappedTextLines(
  textEl: SVGTextElement,
  lines: readonly string[],
  lineHeight: number
): void {
  const doc = textEl.ownerDocument ?? document;
  textEl.textContent = '';
  for (const [idx, line] of lines.entries()) {
    const tspan = doc.createElementNS('http://www.w3.org/2000/svg', 'tspan');
    tspan.setAttribute('x', '0');
    tspan.setAttribute('dy', idx === 0 ? '0' : String(lineHeight));
    tspan.textContent = line;
    textEl.appendChild(tspan);
  }
}

export const draw = (txt: string, id: string, _version: string, diagObj: Diagram) => {
  function getDominantBaseLine(horizontalPos: TextHorizontalPos) {
    return horizontalPos === 'top' ? 'hanging' : 'middle';
  }

  function getTextAnchor(verticalPos: TextVerticalPos) {
    return verticalPos === 'left' ? 'start' : 'middle';
  }

  function getTransformation(data: { x: number; y: number; rotation: number }) {
    return `translate(${data.x}, ${data.y}) rotate(${data.rotation || 0})`;
  }

  const conf = getConfig();

  log.debug('Rendering quadrant chart\n' + txt);

  const securityLevel = conf.securityLevel;
  // Handle root and Document for when rendering in sandbox mode
  let sandboxElement;
  if (securityLevel === 'sandbox') {
    sandboxElement = select('#i' + id);
  }
  const root =
    securityLevel === 'sandbox'
      ? select(sandboxElement.nodes()[0].contentDocument.body)
      : select('body');

  const svg = root.select(`[id="${id}"]`);

  const group = svg.append('g').attr('class', 'main');

  const width = conf.quadrantChart?.chartWidth ?? 500;
  const height = conf.quadrantChart?.chartHeight ?? 500;

  configureSvgSize(svg, height, width, conf.quadrantChart?.useMaxWidth ?? true);

  svg.attr('viewBox', '0 0 ' + width + ' ' + height);

  // @ts-ignore: TODO Fix ts errors
  diagObj.db.setHeight(height);
  // @ts-ignore: TODO Fix ts errors
  diagObj.db.setWidth(width);

  // @ts-ignore: TODO Fix ts errors
  const quadrantData: QuadrantBuildType = diagObj.db.getQuadrantData();

  const quadrantsGroup = group.append('g').attr('class', 'quadrants');
  const borderGroup = group.append('g').attr('class', 'border');
  const dataPointGroup = group.append('g').attr('class', 'data-points');
  const labelGroup = group.append('g').attr('class', 'labels');
  const titleGroup = group.append('g').attr('class', 'title');

  const titleTextSel = quadrantData.title
    ? titleGroup
        .append('text')
        .attr('x', 0)
        .attr('y', 0)
        .attr('fill', quadrantData.title.fill)
        .attr('font-size', quadrantData.title.fontSize)
        .attr('dominant-baseline', getDominantBaseLine(quadrantData.title.horizontalPos))
        .attr('text-anchor', getTextAnchor(quadrantData.title.verticalPos))
        .attr('transform', getTransformation(quadrantData.title))
        .text(quadrantData.title.text)
    : null;

  if (quadrantData.borderLines) {
    borderGroup
      .selectAll('line')
      .data(quadrantData.borderLines)
      .enter()
      .append('line')
      .attr('x1', (data: QuadrantLineType) => data.x1)
      .attr('y1', (data: QuadrantLineType) => data.y1)
      .attr('x2', (data: QuadrantLineType) => data.x2)
      .attr('y2', (data: QuadrantLineType) => data.y2)
      .style('stroke', (data: QuadrantLineType) => data.strokeFill)
      .style('stroke-width', (data: QuadrantLineType) => data.strokeWidth);
  }

  const quadrants = quadrantsGroup
    .selectAll('g.quadrant')
    .data(quadrantData.quadrants)
    .enter()
    .append('g')
    .attr('class', 'quadrant');

  quadrants
    .append('rect')
    .attr('x', (data: QuadrantQuadrantsType) => data.x)
    .attr('y', (data: QuadrantQuadrantsType) => data.y)
    .attr('width', (data: QuadrantQuadrantsType) => data.width)
    .attr('height', (data: QuadrantQuadrantsType) => data.height)
    .attr('fill', (data: QuadrantQuadrantsType) => data.fill);

  const quadrantTextSel = quadrants
    .append('text')
    .attr('x', 0)
    .attr('y', 0)
    .attr('fill', (data: QuadrantQuadrantsType) => data.text.fill)
    .attr('font-size', (data: QuadrantQuadrantsType) => data.text.fontSize)
    .attr('dominant-baseline', (data: QuadrantQuadrantsType) =>
      getDominantBaseLine(data.text.horizontalPos)
    )
    .attr('text-anchor', (data: QuadrantQuadrantsType) => getTextAnchor(data.text.verticalPos))
    .attr('transform', (data: QuadrantQuadrantsType) => getTransformation(data.text))
    .text((data: QuadrantQuadrantsType) => data.text.text);

  const labels = labelGroup
    .selectAll('g.label')
    .data(quadrantData.axisLabels)
    .enter()
    .append('g')
    .attr('class', 'label');

  const axisTextSel = labels
    .append('text')
    .attr('x', 0)
    .attr('y', 0)
    .text((data: QuadrantTextType) => data.text)
    .attr('fill', (data: QuadrantTextType) => data.fill)
    .attr('font-size', (data: QuadrantTextType) => data.fontSize)
    .attr('dominant-baseline', (data: QuadrantTextType) => getDominantBaseLine(data.horizontalPos))
    .attr('text-anchor', (data: QuadrantTextType) => getTextAnchor(data.verticalPos))
    .attr('transform', (data: QuadrantTextType) => getTransformation(data));

  const dataPoints = dataPointGroup
    .selectAll('g.data-point')
    .data(quadrantData.points)
    .enter()
    .append('g')
    .attr('class', 'data-point');

  dataPoints
    .append('circle')
    .attr('cx', (data: QuadrantPointType) => data.x)
    .attr('cy', (data: QuadrantPointType) => data.y)
    .attr('r', (data: QuadrantPointType) => data.radius)
    .attr('fill', (data: QuadrantPointType) => data.fill)
    .attr('stroke', (data: QuadrantPointType) => data.strokeColor)
    .attr('stroke-width', (data: QuadrantPointType) => data.strokeWidth);

  const pointTextSel = dataPoints
    .append('text')
    .attr('x', 0)
    .attr('y', 0)
    .text((data: QuadrantPointType) => data.text.text)
    .attr('fill', (data: QuadrantPointType) => data.text.fill)
    .attr('font-size', (data: QuadrantPointType) => data.text.fontSize)
    .attr('dominant-baseline', (data: QuadrantPointType) =>
      getDominantBaseLine(data.text.horizontalPos)
    )
    .attr('text-anchor', (data: QuadrantPointType) => getTextAnchor(data.text.verticalPos))
    .attr('transform', (data: QuadrantPointType) => getTransformation(data.text));

  // Batched DOM read phase (single reflow) for title wrapping, quadrant header
  // wrapping, axis edge clamping, and data-point label collision avoidance.
  const titleNode = titleTextSel ? (titleTextSel.node() as SVGTextElement | null) : null;
  const titleBBox = safeGetBBox(titleNode);
  const quadrantTextNodes = quadrantTextSel.nodes() as SVGTextElement[];
  const quadrantBBoxes = quadrantTextNodes.map((node) => safeGetBBox(node));
  const axisTextNodes = axisTextSel.nodes() as SVGTextElement[];
  const axisBBoxes = axisTextNodes.map((node) => safeGetBBox(node));
  const pointTextNodes = pointTextSel.nodes() as SVGTextElement[];
  const pointBBoxes = pointTextNodes.map((node) => safeGetBBox(node));

  // 1. Wrap long chart title if it exceeds the viewBox width and expand chart height cleanly.
  let extraTitleHeight = 0;
  if (
    quadrantData.title &&
    titleNode &&
    Number.isFinite(width) &&
    width > TITLE_HORIZONTAL_MARGIN &&
    titleBBox.width > width - TITLE_HORIZONTAL_MARGIN
  ) {
    const titleLines = wrapQuadrantTextLines(
      quadrantData.title.text,
      titleBBox.width,
      width - TITLE_HORIZONTAL_MARGIN
    );
    if (titleLines.length > 1) {
      const titleFontSize =
        Number.isFinite(quadrantData.title.fontSize) && quadrantData.title.fontSize > 0
          ? quadrantData.title.fontSize
          : 20;
      const lineHeight = Math.max(1, Math.round(titleFontSize * 1.25));
      renderWrappedTextLines(titleNode, titleLines, lineHeight);
      extraTitleHeight = (titleLines.length - 1) * lineHeight;
    }
  }

  const finalHeight = height + extraTitleHeight;
  if (extraTitleHeight > 0) {
    const shiftDown = `translate(0, ${extraTitleHeight})`;
    quadrantsGroup.attr('transform', shiftDown);
    borderGroup.attr('transform', shiftDown);
    dataPointGroup.attr('transform', shiftDown);
    labelGroup.attr('transform', shiftDown);
    svg.attr('viewBox', '0 0 ' + width + ' ' + finalHeight);
    configureSvgSize(svg, finalHeight, width, conf.quadrantChart?.useMaxWidth ?? true);
  }

  // 2. Wrap overflowing quadrant headers inside their quadrant rect and collect header obstacle boxes.
  const quadrantTitleBoxes: RectBox[] = [];
  for (const [i, quadrant] of quadrantData.quadrants.entries()) {
    const qNode = quadrantTextNodes[i];
    const qBox = quadrantBBoxes[i];
    if (!qNode || !quadrant.text.text || qBox.width <= 0) {
      continue;
    }
    const maxQuadTextW = Math.max(0, quadrant.width - QUADRANT_TITLE_HORIZONTAL_MARGIN);
    const quadFontSize =
      Number.isFinite(quadrant.text.fontSize) && quadrant.text.fontSize > 0
        ? quadrant.text.fontSize
        : 16;
    let finalW = qBox.width;
    let finalH = qBox.height || quadFontSize * 1.2;

    if (maxQuadTextW > 0 && qBox.width > maxQuadTextW) {
      const lines = wrapQuadrantTextLines(quadrant.text.text, qBox.width, maxQuadTextW);
      if (lines.length > 1) {
        const lineHeight = Math.max(1, Math.round(quadFontSize * 1.25));
        renderWrappedTextLines(qNode, lines, lineHeight);
        finalW = Math.min(maxQuadTextW, qBox.width);
        finalH = (lines.length - 1) * lineHeight + (qBox.height || quadFontSize);
        if (quadrant.text.horizontalPos === 'middle') {
          const textY = quadrant.text.y - ((lines.length - 1) * lineHeight) / 2;
          qNode.setAttribute(
            'transform',
            getTransformation({ x: quadrant.text.x, y: textY, rotation: quadrant.text.rotation })
          );
        }
      }
    }

    const boxTop =
      quadrant.text.horizontalPos === 'middle' ? quadrant.text.y - finalH / 2 : quadrant.text.y;
    quadrantTitleBoxes.push({
      x1: quadrant.text.x - finalW / 2,
      y1: boxTop,
      x2: quadrant.text.x + finalW / 2,
      y2: boxTop + finalH,
    });
  }

  // 3. Clamp overflowing axis labels inside viewBox margins.
  for (const [i, axisLabel] of quadrantData.axisLabels.entries()) {
    const aNode = axisTextNodes[i];
    const aBox = axisBBoxes[i];
    if (!aNode || aBox.width <= 0) {
      continue;
    }
    const clamped = clampAxisLabelPosition(
      axisLabel.x,
      axisLabel.y,
      aBox.width,
      aBox.height,
      axisLabel.rotation,
      axisLabel.verticalPos,
      width,
      height
    );
    if (clamped.changed) {
      aNode.setAttribute(
        'transform',
        getTransformation({ x: clamped.x, y: clamped.y, rotation: axisLabel.rotation })
      );
    }
  }

  // 4. Resolve clustered / boundary / large-radius data-point label collisions cleanly.
  if (quadrantData.points.length > 0 && quadrantData.quadrants.length > 0) {
    let plotLeft = Number.POSITIVE_INFINITY;
    let plotTop = Number.POSITIVE_INFINITY;
    let plotRight = Number.NEGATIVE_INFINITY;
    let plotBottom = Number.NEGATIVE_INFINITY;
    for (const q of quadrantData.quadrants) {
      if (q.x < plotLeft) {
        plotLeft = q.x;
      }
      if (q.y < plotTop) {
        plotTop = q.y;
      }
      if (q.x + q.width > plotRight) {
        plotRight = q.x + q.width;
      }
      if (q.y + q.height > plotBottom) {
        plotBottom = q.y + q.height;
      }
    }

    const rawPointTextPadding = conf.quadrantChart?.pointTextPadding;
    const pointTextPadding =
      Number.isFinite(rawPointTextPadding) && rawPointTextPadding >= 0 ? rawPointTextPadding : 5;
    const labelInputs: PointLabelInput[] = quadrantData.points.map((pt, i) => ({
      x: pt.x,
      y: pt.y,
      radius: pt.radius,
      defaultLabelX: pt.text.x,
      defaultLabelY: pt.text.y,
      labelW: pointBBoxes[i]?.width ?? 0,
      labelH: pointBBoxes[i]?.height ?? 0,
      textPadding: pointTextPadding,
    }));

    const placements = resolvePointLabelPlacements(
      labelInputs,
      { x1: plotLeft, y1: plotTop, x2: plotRight, y2: plotBottom },
      quadrantTitleBoxes
    );

    for (const [i, placement] of placements.entries()) {
      const pNode = pointTextNodes[i];
      if (placement.moved && pNode) {
        pNode.setAttribute(
          'transform',
          getTransformation({
            x: placement.x,
            y: placement.y,
            rotation: quadrantData.points[i].text.rotation,
          })
        );
      }
    }
  }
};

export default {
  draw,
};
