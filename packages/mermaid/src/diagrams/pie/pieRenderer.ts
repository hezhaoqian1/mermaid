import type d3 from 'd3';
import { arc, pie as d3pie, scaleOrdinal } from 'd3';
import type { MermaidConfig, PieDiagramConfig } from '../../config.type.js';
import { getConfig } from '../../diagram-api/diagramAPI.js';
import type { DrawDefinition, SVG, SVGGroup } from '../../diagram-api/types.js';
import { log } from '../../logger.js';
import { selectSvgElement } from '../../rendering-util/selectSvgElement.js';
import { configureSvgSize } from '../../setupGraphViewbox.js';
import { cleanAndMerge, parseFontSize } from '../../utils.js';
import type { D3Section, PieDB, Sections } from './pieTypes.js';
import { resolvePieSliceLabels, type PieSliceLabelInput } from './pieLabelLayout.js';

const TITLE_EDGE_PAD = 16;
const TOP_EDGE_PAD = 10;
const TITLE_CALLOUT_GAP = 14;
const CALLOUT_LEGEND_GAP = 10;

function safeGetBBox(el: SVGTextElement | null | undefined): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  if (!el || typeof el.getBBox !== 'function') {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  try {
    const bbox = el.getBBox();
    const x = bbox && Number.isFinite(bbox.x) ? bbox.x : 0;
    const y = bbox && Number.isFinite(bbox.y) ? bbox.y : 0;
    const width = bbox && Number.isFinite(bbox.width) && bbox.width > 0 ? bbox.width : 0;
    const height = bbox && Number.isFinite(bbox.height) && bbox.height > 0 ? bbox.height : 0;
    return { x, y, width, height };
  } catch {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
}

function safeBoundingWidth(el: Element | null | undefined): number {
  if (!el || typeof el.getBoundingClientRect !== 'function') {
    return 0;
  }
  try {
    const w = el.getBoundingClientRect().width;
    return Number.isFinite(w) && w > 0 ? w : 0;
  } catch {
    return 0;
  }
}

const createPieArcs = (sections: Sections): d3.PieArcDatum<D3Section>[] => {
  const sum = [...sections.values()].reduce((acc, val) => acc + val, 0);

  const pieData: D3Section[] = [...sections.entries()]
    .map(([label, value]) => ({ label, value }))
    .filter((d) => (d.value / sum) * 100 >= 1); // Remove values < 1%

  const pie: d3.Pie<unknown, D3Section> = d3pie<D3Section>()
    .value((d) => d.value)
    .sort(null);
  return pie(pieData);
};

/**
 * Draws a Pie Chart with the data given in text.
 *
 * @param text - pie chart code
 * @param id - diagram id
 * @param _version - MermaidJS version from package.json.
 * @param diagObj - A standard diagram containing the DB and the text and type etc of the diagram.
 */
export const draw: DrawDefinition = (text, id, _version, diagObj) => {
  log.debug('rendering pie chart\n' + text);
  const db = diagObj.db as PieDB;
  const globalConfig: MermaidConfig = getConfig();
  const pieConfig: Required<PieDiagramConfig> = cleanAndMerge(db.getConfig(), globalConfig.pie);
  const MARGIN = 40;
  const LEGEND_RECT_SIZE = 18;
  const LEGEND_SPACING = 4;
  const height = 450;
  const pieWidth: number = height;
  const svg: SVG = selectSvgElement(id);
  const group: SVGGroup = svg.append('g');
  group.attr('transform', 'translate(' + pieWidth / 2 + ',' + height / 2 + ')');

  const { themeVariables } = globalConfig;
  let [outerStrokeWidth] = parseFontSize(themeVariables.pieOuterStrokeWidth);
  outerStrokeWidth ??= 2;

  const legendPosition = pieConfig.legendPosition;

  const textPosition: number = pieConfig.textPosition;
  const innerHole: number =
    pieConfig.donutHole > 0 && pieConfig.donutHole <= 0.9 ? pieConfig.donutHole : 0;
  const radius: number = Math.min(pieWidth, height) / 2 - MARGIN;
  // Shape helper to build arcs:
  const arcGenerator: d3.Arc<unknown, d3.PieArcDatum<D3Section>> = arc<d3.PieArcDatum<D3Section>>()
    .innerRadius(innerHole * radius)
    .outerRadius(radius);
  const labelArcGenerator: d3.Arc<unknown, d3.PieArcDatum<D3Section>> = arc<
    d3.PieArcDatum<D3Section>
  >()
    .innerRadius(radius * textPosition)
    .outerRadius(radius * textPosition);

  const pie = group.append('g');

  pie
    .append('circle')
    .attr('cx', 0)
    .attr('cy', 0)
    .attr('r', radius + outerStrokeWidth / 2)
    .attr('class', 'pieOuterCircle');

  const sections: Sections = db.getSections();
  const arcs: d3.PieArcDatum<D3Section>[] = createPieArcs(sections);

  const myGeneratedColors = [
    themeVariables.pie1,
    themeVariables.pie2,
    themeVariables.pie3,
    themeVariables.pie4,
    themeVariables.pie5,
    themeVariables.pie6,
    themeVariables.pie7,
    themeVariables.pie8,
    themeVariables.pie9,
    themeVariables.pie10,
    themeVariables.pie11,
    themeVariables.pie12,
  ];
  let sum = 0;
  sections.forEach((section) => {
    sum += section;
  });

  // Filter out arcs that would render as 0%
  const filteredArcs = arcs.filter((datum) => ((datum.data.value / sum) * 100).toFixed(0) !== '0');

  // Set the color scale
  const color: d3.ScaleOrdinal<string, 12, never> = scaleOrdinal(myGeneratedColors).domain([
    ...sections.keys(),
  ]);

  // Build the pie chart: each part of the pie is a path that we build using the arc function.
  pie
    .selectAll('mySlices')
    .data(filteredArcs)
    .enter()
    .append('path')
    .attr('d', arcGenerator)
    .attr('fill', (datum: d3.PieArcDatum<D3Section>) => {
      return color(datum.data.label);
    })
    .attr('class', (datum: d3.PieArcDatum<D3Section>) => {
      let className = 'pieCircle';
      if (pieConfig.highlightSlice === 'hover') {
        className += ' highlightedOnHover';
      } else if (pieConfig.highlightSlice === datum.data.label) {
        className += ' highlighted';
      }
      return className;
    });

  // Now add the section text.
  // Use the centroid method to get the best coordinates.
  const sliceCentroids = filteredArcs.map((datum) => labelArcGenerator.centroid(datum));
  const sliceTextSel = pie
    .selectAll('mySlices')
    .data(filteredArcs)
    .enter()
    .append('text')
    .text((datum: d3.PieArcDatum<D3Section>): string => {
      return ((datum.data.value / sum) * 100).toFixed(0) + '%';
    })
    .attr('transform', (_datum: d3.PieArcDatum<D3Section>, index: number): string => {
      // eslint-disable-next-line @typescript-eslint/restrict-plus-operands
      return 'translate(' + sliceCentroids[index] + ')';
    })
    .style('text-anchor', 'middle')
    .attr('class', 'slice');

  const diagramTitle = db.getDiagramTitle();
  const defaultTitleY = -(height - 50) / 2;
  const titleText = group
    .append('text')
    .text(diagramTitle)
    .attr('x', 0)
    .attr('y', defaultTitleY)
    .attr('class', 'pieTitleText');

  // Add the legends/annotations for each section
  const allSectionData: D3Section[] = [...sections.entries()].map(([label, value]) => ({
    label,
    value,
  }));

  // Draw legend
  const legend = group
    .selectAll('.legend')
    .data(allSectionData)
    .enter()
    .append('g')
    .attr('class', 'legend');

  legend
    .append('rect')
    .attr('width', LEGEND_RECT_SIZE)
    .attr('height', LEGEND_RECT_SIZE)
    .style('fill', (d) => color(d.label))
    .style('stroke', (d) => color(d.label));

  legend
    .append('text')
    .attr('x', LEGEND_RECT_SIZE + LEGEND_SPACING)
    .attr('y', LEGEND_RECT_SIZE - LEGEND_SPACING)
    .text((d) => {
      if (db.getShowData()) {
        return `${d.label} [${d.value}]`;
      }
      return d.label;
    });

  // Single batched DOM read phase (one reflow) for legend widths, slice bounding boxes, and title.
  const legendTextNodes = legend.selectAll('text').nodes() as Element[];
  const longestTextWidth = Math.max(
    0,
    ...legendTextNodes.map((node) => {
      const rectW = safeBoundingWidth(node);
      return rectW > 0 ? rectW : safeGetBBox(node as SVGTextElement).width;
    })
  );
  const sliceTextNodes = sliceTextSel.nodes();
  const sliceBBoxes = sliceTextNodes.map((node) => safeGetBBox(node));
  const titleNode = titleText.node();
  const titleBBox = safeGetBBox(titleNode);
  const titleRectWidth = safeBoundingWidth(titleNode);
  const titleWidth = titleBBox.width > 0 ? titleBBox.width : titleRectWidth;

  // Relocate ONLY colliding thin-slice percentage labels to outer-rim callouts with crisp leaders.
  const sliceInputs: PieSliceLabelInput[] = filteredArcs.map((datum, index) => ({
    startAngle: datum.startAngle,
    endAngle: datum.endAngle,
    defaultX: sliceCentroids[index][0],
    defaultY: sliceCentroids[index][1],
    bboxX: sliceBBoxes[index]?.x ?? 0,
    bboxY: sliceBBoxes[index]?.y ?? 0,
    labelW: sliceBBoxes[index]?.width ?? 0,
    labelH: sliceBBoxes[index]?.height ?? 0,
  }));
  const sliceLayout = resolvePieSliceLabels(sliceInputs, radius);
  const calloutBounds = sliceLayout.calloutBounds;

  if (sliceLayout.anyMoved) {
    const leaderGroup = pie.append('g').attr('class', 'pieCalloutLines');
    const leaderStroke =
      themeVariables.pieSectionTextColor && themeVariables.pieSectionTextColor.trim().length > 0
        ? themeVariables.pieSectionTextColor
        : '#333333';
    for (const [index, placement] of sliceLayout.placements.entries()) {
      if (!placement.moved) {
        continue;
      }
      const textNode = sliceTextNodes[index];
      if (textNode) {
        textNode.setAttribute('transform', `translate(${placement.x},${placement.y})`);
        if (placement.textAnchor) {
          textNode.style.textAnchor = placement.textAnchor;
        }
        textNode.setAttribute('dominant-baseline', 'central');
      }
      if (placement.leaderPoints) {
        const ptsAttr = placement.leaderPoints.map((pt) => `${pt.x},${pt.y}`).join(' ');
        leaderGroup
          .append('polyline')
          .attr('class', 'sliceLeader')
          .attr('points', ptsAttr)
          .attr('fill', 'none')
          .attr('stroke', leaderStroke)
          .attr('stroke-width', 1)
          .attr('stroke-opacity', 0.7);
      }
    }
  }

  const extraLeft = calloutBounds ? Math.max(0, Math.ceil(-radius - calloutBounds.minX)) : 0;
  const extraTop = calloutBounds ? Math.max(0, Math.ceil(-radius - calloutBounds.minY)) : 0;
  const extraBottom = calloutBounds ? Math.max(0, Math.ceil(calloutBounds.maxY - radius)) : 0;

  let chartAndLegendHeight: number = height;
  let chartAndLegendWidth: number = pieWidth + MARGIN;
  let pieShiftX = 0;

  const legendHeight: number = LEGEND_RECT_SIZE + LEGEND_SPACING;
  const totalLegendHeight: number = allSectionData.length * legendHeight;

  switch (legendPosition) {
    case 'center':
      legend.attr('transform', (_datum, index: number): string => {
        const offset: number = (legendHeight * allSectionData.length) / 2;
        const horizontal: number = -longestTextWidth / 2 - (LEGEND_RECT_SIZE + LEGEND_SPACING);
        const vertical: number = index * legendHeight - offset;
        return 'translate(' + horizontal + ',' + vertical + ')';
      });
      break;
    case 'top':
      chartAndLegendHeight += totalLegendHeight + extraTop;

      legend.attr('transform', (_datum, index: number): string => {
        const offset: number = radius;
        const horizontal: number = -longestTextWidth / 2 - (LEGEND_RECT_SIZE + LEGEND_SPACING);
        const vertical: number = index * legendHeight - offset;
        return `translate(${horizontal}, ${vertical})`;
      });
      pie.attr('transform', (): string => {
        return `translate(0, ${totalLegendHeight + legendHeight + extraTop})`;
      });
      break;
    case 'bottom':
      chartAndLegendHeight += totalLegendHeight + extraBottom;

      legend.attr('transform', (_datum, index: number): string => {
        const offset: number = -radius - legendHeight - extraBottom;
        const horizontal: number = -longestTextWidth / 2 - (LEGEND_RECT_SIZE + LEGEND_SPACING);
        const vertical: number = index * legendHeight - offset;
        return 'translate(' + horizontal + ',' + vertical + ')';
      });
      break;
    case 'left':
      pieShiftX = longestTextWidth + LEGEND_RECT_SIZE + LEGEND_SPACING + extraLeft;
      chartAndLegendWidth += pieShiftX;

      legend.attr('transform', (_datum, index: number): string => {
        const offset: number = (legendHeight * allSectionData.length) / 2;
        const horizontal: number = -radius - (LEGEND_RECT_SIZE + LEGEND_SPACING);
        const vertical: number = index * legendHeight - offset;
        return 'translate(' + horizontal + ',' + vertical + ')';
      });
      pie.attr('transform', (): string => {
        return `translate(${pieShiftX}, 0)`;
      });
      break;
    case 'right':
    default: {
      const baseLegendX = 12 * LEGEND_RECT_SIZE;
      const legendShiftX = calloutBounds
        ? Math.max(0, Math.ceil(calloutBounds.maxX + CALLOUT_LEGEND_GAP - baseLegendX))
        : 0;
      chartAndLegendWidth += LEGEND_RECT_SIZE + LEGEND_SPACING + longestTextWidth + legendShiftX;

      legend.attr('transform', (_datum, index: number): string => {
        const offset: number = (legendHeight * allSectionData.length) / 2;
        const horizontal: number = baseLegendX + legendShiftX;
        const vertical: number = index * legendHeight - offset;
        return 'translate(' + horizontal + ',' + vertical + ')';
      });
      break;
    }
  }

  // Extract title ascent/descent relative to defaultTitleY (SVG getBBox().y includes the element's y attribute).
  const rawTitleAscent = defaultTitleY - titleBBox.y;
  const titleAscent =
    titleBBox.height > 0
      ? rawTitleAscent >= 0 && rawTitleAscent <= titleBBox.height * 1.5
        ? rawTitleAscent
        : titleBBox.height * 0.85
      : 0;
  const rawTitleDescent = titleBBox.y + titleBBox.height - defaultTitleY;
  const titleDescent =
    titleBBox.height > 0
      ? rawTitleDescent >= 0 && rawTitleDescent <= titleBBox.height * 1.5
        ? rawTitleDescent
        : titleBBox.height * 0.15
      : 4;

  const sideLegendTall =
    legendPosition === 'right' || legendPosition === 'left' || legendPosition === 'center';

  // Push chart title above any top outer callouts or tall side legends (> 19 items) so they never collide.
  let titleY = defaultTitleY;
  if (diagramTitle) {
    let maxAllowedTitleY = defaultTitleY;
    if (calloutBounds && legendPosition !== 'top' && extraTop > 0) {
      maxAllowedTitleY = Math.min(
        maxAllowedTitleY,
        Math.floor(calloutBounds.minY - TITLE_CALLOUT_GAP - titleDescent)
      );
    }
    if (sideLegendTall && -totalLegendHeight / 2 < defaultTitleY + titleDescent + 4) {
      maxAllowedTitleY = Math.min(
        maxAllowedTitleY,
        Math.floor(-totalLegendHeight / 2 - TITLE_CALLOUT_GAP - titleDescent)
      );
    }
    if (maxAllowedTitleY < titleY) {
      titleY = maxAllowedTitleY;
      titleText.attr('y', titleY);
    }
  }

  // Horizontal content bounds in SVG user coordinates (group is translated by pieWidth/2, height/2).
  const pieCalloutMinSvgX = calloutBounds
    ? pieWidth / 2 + pieShiftX + calloutBounds.minX - TITLE_EDGE_PAD / 2
    : 0;
  const pieCalloutMaxSvgX = calloutBounds
    ? pieWidth / 2 + pieShiftX + calloutBounds.maxX + TITLE_EDGE_PAD / 2
    : chartAndLegendWidth;
  let contentMinX = Math.min(0, pieCalloutMinSvgX);
  let contentMaxX = Math.max(chartAndLegendWidth, pieCalloutMaxSvgX);

  // Centered legends ('top' | 'bottom' | 'center') span [-longestTextWidth/2 - 22, +longestTextWidth/2];
  // expand horizontal bounds ONLY if a wide legend actually overflows [0, chartAndLegendWidth].
  const isCenteredLegend =
    legendPosition === 'top' || legendPosition === 'bottom' || legendPosition === 'center';
  if (isCenteredLegend && longestTextWidth > 0) {
    const legMinSvgX = pieWidth / 2 - longestTextWidth / 2 - (LEGEND_RECT_SIZE + LEGEND_SPACING);
    const legMaxSvgX = pieWidth / 2 + longestTextWidth / 2;
    if (legMinSvgX < 0 || legMaxSvgX > chartAndLegendWidth) {
      contentMinX = Math.min(contentMinX, Math.floor(legMinSvgX - TITLE_EDGE_PAD / 2));
      contentMaxX = Math.max(contentMaxX, Math.ceil(legMaxSvgX + TITLE_EDGE_PAD / 2));
    }
  }

  // Title is centered at pieWidth/2 by default. If a long title overflows the left or right edge
  // (leaving < TITLE_EDGE_PAD margin), center it cleanly over the full chart+legend width and
  // preserve symmetric horizontal padding in viewBox; fitting titles stay 100% untouched.
  let titleLeft = pieWidth / 2 - titleWidth / 2;
  let titleRight = pieWidth / 2 + titleWidth / 2;
  if (
    diagramTitle &&
    titleWidth > 0 &&
    (titleLeft < TITLE_EDGE_PAD || titleRight > contentMaxX - TITLE_EDGE_PAD)
  ) {
    const centeredSvgX = (contentMinX + contentMaxX) / 2;
    const shiftedTitleX = Math.round((centeredSvgX - pieWidth / 2) * 100) / 100;
    titleText.attr('x', shiftedTitleX);
    titleLeft = centeredSvgX - titleWidth / 2 - TITLE_EDGE_PAD;
    titleRight = centeredSvgX + titleWidth / 2 + TITLE_EDGE_PAD;
  }

  const viewBoxX = Math.min(contentMinX, titleLeft);
  const viewBoxRight = Math.max(contentMaxX, titleRight);
  const totalWidth = viewBoxRight - viewBoxX;

  // Expand viewBox vertically ONLY when title ascenders, top/bottom outer callouts, or very tall
  // legends actually clip/touch the default [0, chartAndLegendHeight] bounds (zero drift otherwise).
  const titleTopSvg = titleBBox.height > 0 ? height / 2 + titleY - titleAscent : 999;
  const calloutTopSvg =
    calloutBounds && legendPosition !== 'top' ? height / 2 + calloutBounds.minY : 999;
  const legendTopSvg =
    sideLegendTall && totalLegendHeight > height - 16 ? height / 2 - totalLegendHeight / 2 : 999;
  const minTopSvg = Math.min(titleTopSvg, calloutTopSvg, legendTopSvg);
  const viewBoxY =
    minTopSvg < 2 || (sliceLayout.anyMoved && extraTop > 0 && legendPosition !== 'top')
      ? Math.min(0, Math.floor(minTopSvg - TOP_EDGE_PAD))
      : 0;

  let viewBoxBottom = chartAndLegendHeight;
  if (calloutBounds && legendPosition !== 'bottom' && extraBottom > 0) {
    const pieOffsetY = legendPosition === 'top' ? totalLegendHeight + legendHeight + extraTop : 0;
    const calloutBottomSvg = height / 2 + pieOffsetY + calloutBounds.maxY + TOP_EDGE_PAD;
    if (calloutBottomSvg > viewBoxBottom) {
      viewBoxBottom = Math.ceil(calloutBottomSvg);
    }
  }
  if (sideLegendTall && height / 2 + totalLegendHeight / 2 + TOP_EDGE_PAD > viewBoxBottom) {
    viewBoxBottom = Math.ceil(height / 2 + totalLegendHeight / 2 + TOP_EDGE_PAD);
  }
  const totalHeight = viewBoxBottom - viewBoxY;

  svg.attr('viewBox', `${viewBoxX} ${viewBoxY} ${totalWidth} ${totalHeight}`);
  configureSvgSize(svg, totalHeight, totalWidth, pieConfig.useMaxWidth);
};

export const renderer = { draw };
