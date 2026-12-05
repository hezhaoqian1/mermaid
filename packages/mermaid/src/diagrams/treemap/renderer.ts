import type { Diagram } from '../../Diagram.js';
import type {
  DiagramRenderer,
  DiagramStyleClassDef,
  DrawDefinition,
} from '../../diagram-api/types.js';
import { selectSvgElement } from '../../rendering-util/selectSvgElement.js';
import { setupViewPortForSVG } from '../../rendering-util/setupViewPortForSVG.js';
import { configureSvgSize } from '../../setupGraphViewbox.js';
import type { TreemapDB, TreemapNode } from './types.js';
import { scaleOrdinal, treemap, hierarchy, format, select } from 'd3';
import { styles2String } from '../../rendering-util/rendering-elements/shapes/handDrawnShapeStyles.js';
import { getConfig } from '../../config.js';
import { log } from '../../logger.js';
import type { Node } from '../../rendering-util/types.js';
import {
  computeTreemapLeafLayout,
  estimateTreemapTextWidth,
  truncateTreemapSectionLabel,
  wrapTreemapTextLines,
  type TreemapLeafLayout,
} from './treemapLayout.js';

const DEFAULT_INNER_PADDING = 10; // Default for inner padding between cells/sections
const SECTION_INNER_PADDING = 10; // Default for inner padding between cells/sections
const SECTION_HEADER_HEIGHT = 25;

/**
 * Draws the treemap diagram
 */
const draw: DrawDefinition = (_text, id, _version, diagram: Diagram) => {
  const treemapDb = diagram.db as TreemapDB;
  const config = treemapDb.getConfig();
  const treemapInnerPadding = config.padding ?? DEFAULT_INNER_PADDING;
  const title = treemapDb.getDiagramTitle();
  const root = treemapDb.getRoot();
  const { themeVariables } = getConfig();
  if (!root) {
    return;
  }

  // Define dimensions
  const svg = selectSvgElement(id);
  // Use config dimensions or defaults
  const width = config.nodeWidth ? config.nodeWidth * SECTION_INNER_PADDING : 960;
  const height = config.nodeHeight ? config.nodeHeight * SECTION_INNER_PADDING : 500;

  // Format for displaying values
  let valueFormat: (value: number) => string;
  try {
    // Handle special format patterns
    const formatStr = config.valueFormat || ',';

    // Handle special cases that aren't directly supported by D3 format
    if (formatStr === '$0,0') {
      // Currency with thousands separator
      valueFormat = (value: number) => '$' + format(',')(value);
    } else if (formatStr.startsWith('$') && formatStr.includes(',')) {
      // Other dollar formats with commas
      const precision = /\.\d+/.exec(formatStr);
      const precisionStr = precision ? precision[0] : '';
      valueFormat = (value: number) => '$' + format(',' + precisionStr)(value);
    } else if (formatStr.startsWith('$')) {
      // Simple dollar sign prefix
      const restOfFormat = formatStr.substring(1);
      valueFormat = (value: number) => '$' + format(restOfFormat || '')(value);
    } else {
      // Standard D3 format
      valueFormat = format(formatStr);
    }
  } catch (error) {
    log.error('Error creating format function:', error);
    // Fallback to default format
    valueFormat = format(',');
  }

  // Create the hierarchical structure & layout first so we can batch-measure all text in 1 reflow.
  const hierarchyRoot = hierarchy<TreemapNode>(root)
    .sum((d) => d.value ?? 0)
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));

  const treemapLayout = treemap<TreemapNode>()
    .size([width, height])
    .paddingTop((d) =>
      d.children && d.children.length > 0 ? SECTION_HEADER_HEIGHT + SECTION_INNER_PADDING : 0
    )
    .paddingInner(treemapInnerPadding)
    .paddingLeft((d) => (d.children && d.children.length > 0 ? SECTION_INNER_PADDING : 0))
    .paddingRight((d) => (d.children && d.children.length > 0 ? SECTION_INNER_PADDING : 0))
    .paddingBottom((d) => (d.children && d.children.length > 0 ? SECTION_INNER_PADDING : 0))
    .round(true);

  const treemapData = treemapLayout(hierarchyRoot);
  const branchNodes = treemapData.descendants().filter((d) => d.children && d.children.length > 0);
  const leafNodes = treemapData.leaves();

  // Batch-measure section headers, section values, title, and sample leaves in a single hidden <g>.
  const measuredWidths = new Map<string, number>();
  const measureQueue: {
    key: string;
    text: string;
    fontSize: number;
    fontWeight?: string;
    fontStyle?: string;
    calibrate: boolean;
  }[] = [];
  const seenKeys = new Set<string>();
  const enqueueMeasure = (
    text: string,
    fontSize: number,
    options: { fontWeight?: string; fontStyle?: string; calibrate?: boolean } = {}
  ) => {
    if (!text) {
      return;
    }
    const key = `${fontSize}|${options.fontWeight ?? ''}|${options.fontStyle ?? ''}|${text}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      measureQueue.push({
        key,
        text,
        fontSize,
        fontWeight: options.fontWeight,
        fontStyle: options.fontStyle,
        calibrate: options.calibrate ?? false,
      });
    }
  };

  if (title) {
    enqueueMeasure(title, 14, { calibrate: true });
  }
  for (const sec of branchNodes) {
    if (sec.depth === 0) {
      continue;
    }
    enqueueMeasure(sec.data.name, 12, { fontWeight: 'bold' });
    if (config.showValues !== false && sec.value) {
      enqueueMeasure(valueFormat(sec.value), 10, { fontStyle: 'italic' });
    }
  }
  // Sample up to 12 leaf names + values to calibrate font width ratio precisely without overhead.
  for (const leaf of leafNodes.slice(0, 12)) {
    enqueueMeasure(leaf.data.name, 14, { calibrate: true });
    if (config.showValues !== false && leaf.value) {
      enqueueMeasure(valueFormat(leaf.value), 12, { calibrate: true });
    }
  }

  let fontCalibrationRatio = 1;
  if (measureQueue.length > 0 && typeof svg.append === 'function') {
    const measureGroup = svg.append('g').attr('visibility', 'hidden');
    try {
      const textNodes = measureQueue.map((item) => {
        const el = measureGroup.append('text').attr('font-size', item.fontSize).text(item.text);
        if (item.fontWeight) {
          el.attr('font-weight', item.fontWeight);
        }
        if (item.fontStyle) {
          el.attr('font-style', item.fontStyle);
        }
        return el.node();
      });
      let calibratedMeasured = 0;
      let calibratedEstimated = 0;
      for (const [idx, node] of textNodes.entries()) {
        const item = measureQueue[idx];
        const estimated = estimateTreemapTextWidth(item.text, item.fontSize, 1);
        let measured = 0;
        if (node && typeof node.getComputedTextLength === 'function') {
          try {
            const len = node.getComputedTextLength();
            if (Number.isFinite(len) && len > 0) {
              measured = len;
            }
          } catch {
            // Fall back to proportional estimate below.
          }
        }
        measuredWidths.set(item.key, measured > 0 ? measured : estimated);
        if (item.calibrate && measured > 0 && estimated > 0) {
          calibratedMeasured += measured;
          calibratedEstimated += estimated;
        }
      }
      if (calibratedMeasured > 0 && calibratedEstimated > 0) {
        fontCalibrationRatio = calibratedMeasured / calibratedEstimated;
      }
    } finally {
      measureGroup.remove();
    }
  }

  const getMeasuredWidth = (
    text: string,
    fontSize: number,
    fontWeight = '',
    fontStyle = ''
  ): number => {
    const key = `${fontSize}|${fontWeight}|${fontStyle}|${text}`;
    return (
      measuredWidths.get(key) ?? estimateTreemapTextWidth(text, fontSize, fontCalibrationRatio)
    );
  };

  // Compute wrapped title lines if title exceeds diagram width.
  const TITLE_FONT_SIZE = 14;
  const TITLE_LINE_HEIGHT = 20;
  const maxTitleWidth = Math.max(120, width - 24);
  const titleLines = title
    ? wrapTreemapTextLines(title, getMeasuredWidth(title, TITLE_FONT_SIZE), maxTitleWidth)
    : [];
  const titleHeight =
    titleLines.length > 1 ? titleLines.length * TITLE_LINE_HEIGHT + 12 : title ? 30 : 0;

  const svgWidth = width;
  const svgHeight = height + titleHeight;

  // Set the SVG size
  svg.attr('viewBox', `0 0 ${svgWidth} ${svgHeight}`);
  configureSvgSize(svg, svgHeight, svgWidth, config.useMaxWidth);

  // Create color scale
  const colorScale = scaleOrdinal<string>().range([
    'transparent',
    themeVariables.cScale0,
    themeVariables.cScale1,
    themeVariables.cScale2,
    themeVariables.cScale3,
    themeVariables.cScale4,
    themeVariables.cScale5,
    themeVariables.cScale6,
    themeVariables.cScale7,
    themeVariables.cScale8,
    themeVariables.cScale9,
    themeVariables.cScale10,
    themeVariables.cScale11,
  ]);
  const colorScalePeer = scaleOrdinal<string>().range([
    'transparent',
    themeVariables.cScalePeer0,
    themeVariables.cScalePeer1,
    themeVariables.cScalePeer2,
    themeVariables.cScalePeer3,
    themeVariables.cScalePeer4,
    themeVariables.cScalePeer5,
    themeVariables.cScalePeer6,
    themeVariables.cScalePeer7,
    themeVariables.cScalePeer8,
    themeVariables.cScalePeer9,
    themeVariables.cScalePeer10,
    themeVariables.cScalePeer11,
  ]);
  const colorScaleLabel = scaleOrdinal<string>().range([
    themeVariables.cScaleLabel0,
    themeVariables.cScaleLabel1,
    themeVariables.cScaleLabel2,
    themeVariables.cScaleLabel3,
    themeVariables.cScaleLabel4,
    themeVariables.cScaleLabel5,
    themeVariables.cScaleLabel6,
    themeVariables.cScaleLabel7,
    themeVariables.cScaleLabel8,
    themeVariables.cScaleLabel9,
    themeVariables.cScaleLabel10,
    themeVariables.cScaleLabel11,
  ]);

  // Draw the title if it exists
  if (title && titleLines.length > 0) {
    const titleEl = svg
      .append('text')
      .attr('x', svgWidth / 2)
      .attr('y', titleHeight / 2)
      .attr('class', 'treemapTitle')
      .attr('text-anchor', 'middle')
      .attr('dominant-baseline', 'middle');
    if (titleLines.length === 1) {
      titleEl.text(titleLines[0]);
    } else {
      const startY = titleHeight / 2 - ((titleLines.length - 1) * TITLE_LINE_HEIGHT) / 2;
      for (const [lineIdx, line] of titleLines.entries()) {
        titleEl
          .append('tspan')
          .attr('x', svgWidth / 2)
          .attr('y', startY + lineIdx * TITLE_LINE_HEIGHT)
          .text(line);
      }
    }
  }

  // Create a main container for the treemap, translated below the title
  const g = svg
    .append('g')
    .attr('transform', `translate(0, ${titleHeight})`)
    .attr('class', 'treemapContainer');

  // Draw section nodes (branches - nodes with children)
  const sections = g
    .selectAll('.treemapSection')
    .data(branchNodes)
    .enter()
    .append('g')
    .attr('class', 'treemapSection')
    .attr('transform', (d) => `translate(${d.x0},${d.y0})`);

  // Add section header background
  sections
    .append('rect')
    .attr('width', (d) => d.x1 - d.x0)
    .attr('height', SECTION_HEADER_HEIGHT)
    .attr('class', 'treemapSectionHeader')
    .attr('fill', 'none')
    .attr('fill-opacity', 0.6)
    .attr('stroke-width', 0.6)
    .attr('style', (d) => {
      // Hide the label for the root section
      if (d.depth === 0) {
        return 'display: none;';
      }
      return '';
    });

  // Add clip paths for section headers to prevent text overflow
  sections
    .append('clipPath')
    .attr('id', (_d, i) => `clip-section-${id}-${i}`)
    .append('rect')
    .attr('width', (d) => Math.max(0, d.x1 - d.x0 - 12)) // 6px padding on each side
    .attr('height', SECTION_HEADER_HEIGHT);

  sections
    .append('rect')
    .attr('width', (d) => d.x1 - d.x0)
    .attr('height', (d) => d.y1 - d.y0)
    .attr('class', (_d, i) => {
      return `treemapSection section${i}`;
    })
    .attr('fill', (d) => colorScale(d.data.name))
    .attr('fill-opacity', 0.6)
    .attr('stroke', (d) => colorScalePeer(d.data.name))
    .attr('stroke-width', 2.0)
    .attr('stroke-opacity', 0.4)
    .attr('style', (d) => {
      // Hide the label for the root section
      if (d.depth === 0) {
        return 'display: none;';
      }
      const styles = styles2String({ cssCompiledStyles: d.data.cssCompiledStyles } as Node);
      return styles.nodeStyles + ';' + styles.borderStyles.join(';');
    });
  // Add section labels (truncated analytically with actual measured value widths, zero reflow loops)
  sections
    .append('text')
    .attr('class', 'treemapSectionLabel')
    .attr('x', 6) // Keep original left padding
    .attr('y', SECTION_HEADER_HEIGHT / 2)
    .attr('dominant-baseline', 'middle')
    .text((d) => {
      if (d.depth === 0) {
        return '';
      }
      const totalHeaderWidth = d.x1 - d.x0;
      const labelXPosition = 6;
      let spaceForTextContent: number;
      if (config.showValues !== false && d.value) {
        const valueText = valueFormat(d.value);
        const valueEndsAtXRelative = totalHeaderWidth - 10;
        const measuredValueWidth = getMeasuredWidth(valueText, 10, '', 'italic');
        const gapBetweenLabelAndValue = 10;
        const labelMustEndBeforeX =
          valueEndsAtXRelative - measuredValueWidth - gapBetweenLabelAndValue;
        spaceForTextContent = labelMustEndBeforeX - labelXPosition;
      } else {
        const labelOwnRightPadding = 6;
        spaceForTextContent = totalHeaderWidth - labelXPosition - labelOwnRightPadding;
      }
      const actualAvailableWidth = Math.max(0, spaceForTextContent);
      const measuredHeaderWidth = getMeasuredWidth(d.data.name, 12, 'bold');
      return truncateTreemapSectionLabel(
        d.data.name,
        actualAvailableWidth,
        12,
        fontCalibrationRatio,
        measuredHeaderWidth
      );
    })
    .attr('font-weight', 'bold')
    .attr('clip-path', (_d, i) => `url(#clip-section-${id}-${i})`) // Apply clip-path to prevent overflow
    .attr('style', (d) => {
      // Hide the label for the root section
      if (d.depth === 0) {
        return 'display: none;';
      }
      const labelStyles =
        'dominant-baseline: middle; font-size: 12px; fill:' +
        colorScaleLabel(d.data.name) +
        '; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;';
      const styles = styles2String({ cssCompiledStyles: d.data.cssCompiledStyles } as Node);
      return labelStyles + styles.labelStyles.replace('color:', 'fill:');
    });

  // Add section values if enabled
  if (config.showValues !== false) {
    sections
      .append('text')
      .attr('class', 'treemapSectionValue')
      .attr('x', (d) => d.x1 - d.x0 - 10)
      .attr('y', SECTION_HEADER_HEIGHT / 2)
      .attr('text-anchor', 'end')
      .attr('dominant-baseline', 'middle')
      .text((d) => (d.value ? valueFormat(d.value) : ''))
      .attr('font-style', 'italic')
      .attr('style', (d) => {
        // Hide the value for the root section
        if (d.depth === 0) {
          return 'display: none;';
        }
        const labelStyles =
          'text-anchor: end; dominant-baseline: middle; font-size: 10px; fill:' +
          colorScaleLabel(d.data.name) +
          '; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;';
        const styles = styles2String({ cssCompiledStyles: d.data.cssCompiledStyles } as Node);
        return labelStyles + styles.labelStyles.replace('color:', 'fill:');
      });
  }

  // Draw the leaf nodes
  const isComplexTreemap = leafNodes.length > 20;

  const baseLabelFontSize = isComplexTreemap ? 16 : 38;
  const baseValueFontSize = isComplexTreemap ? 14 : 28;
  const minLabelFontSize = isComplexTreemap ? 6 : 8;
  const minValueFontSize = isComplexTreemap ? 4 : 6;
  const labelPadding = isComplexTreemap ? 3 : 5;
  const spacingBetweenLabelAndValue = isComplexTreemap ? 2 : 3;

  // Analytically compute optimal multi-line wrap, font size & centered vertical positions (0 reflows).
  const leafLayouts: TreemapLeafLayout[] = leafNodes.map((d) =>
    computeTreemapLeafLayout({
      label: d.data.name,
      valueText: d.value ? valueFormat(d.value) : '',
      nodeWidth: d.x1 - d.x0,
      nodeHeight: d.y1 - d.y0,
      showValue: config.showValues !== false,
      baseLabelFontSize,
      baseValueFontSize,
      minLabelFontSize,
      minValueFontSize,
      padding: labelPadding,
      spacing: spacingBetweenLabelAndValue,
      calibrationRatio: fontCalibrationRatio,
    })
  );

  // Leaves use a translucent pastel tint (fill-opacity 0.3) over the canvas background,
  // so themeVariables.textColor ensures consistent WCAG contrast across all sections & themes.
  const defaultLeafTextColor = themeVariables.textColor ?? '#333333';

  const cell = g
    .selectAll('.treemapLeafGroup')
    .data(leafNodes)
    .enter()
    .append('g')
    .attr('class', (d, i) => {
      return `treemapNode treemapLeafGroup leaf${i}${d.data.classSelector ? ` ${d.data.classSelector}` : ''}x`;
    })
    .attr('transform', (d) => `translate(${d.x0},${d.y0})`);

  // Add rectangle for each leaf node
  cell
    .append('rect')
    .attr('width', (d) => d.x1 - d.x0)
    .attr('height', (d) => d.y1 - d.y0)
    .attr('class', 'treemapLeaf')
    .attr('fill', (d) => {
      // Leaves inherit color from their immediate parent section's name.
      // If a leaf is the root itself (no parent), it uses its own name.
      return d.parent ? colorScale(d.parent.data.name) : colorScale(d.data.name);
    })
    .attr('style', (d) => {
      const styles = styles2String({ cssCompiledStyles: d.data.cssCompiledStyles } as Node);
      return styles.nodeStyles;
    })
    .attr('fill-opacity', 0.3)
    .attr('stroke', (d) => {
      // Leaves inherit color from their immediate parent section's name.
      // If a leaf is the root itself (no parent), it uses its own name.
      return d.parent ? colorScale(d.parent.data.name) : colorScale(d.data.name);
    })
    .attr('stroke-width', 3.0);

  // Add clip paths to prevent text from extending outside nodes
  cell
    .append('clipPath')
    .attr('id', (_d, i) => `clip-${id}-${i}`)
    .append('rect')
    .attr('width', (d) => Math.max(0, d.x1 - d.x0 - 4))
    .attr('height', (d) => Math.max(0, d.y1 - d.y0 - 4));

  // Add node labels with multi-line <tspan> wrapping & clipping
  cell
    .append('text')
    .attr('class', 'treemapLabel')
    .attr('x', (d) => (d.x1 - d.x0) / 2)
    .attr('y', (_d, i) => {
      const layout = leafLayouts[i];
      return layout.labelBlockTopY + layout.labelLineHeight / 2;
    })
    .attr('style', (d, i) => {
      const layout = leafLayouts[i];
      const displayStyle = layout.visible ? '' : ' display: none;';
      const labelStyles =
        `text-anchor: middle; dominant-baseline: middle; font-size: ${layout.labelFontSize}px; fill: ${defaultLeafTextColor};` +
        displayStyle;
      const styles = styles2String({ cssCompiledStyles: d.data.cssCompiledStyles } as Node);
      return labelStyles + styles.labelStyles.replace('color:', 'fill:');
    })
    .attr('clip-path', (_d, i) => `url(#clip-${id}-${i})`)
    .each(function (d, i) {
      const self = select(this);
      const layout = leafLayouts[i];
      if (!layout.visible || layout.lines.length === 0) {
        self.text('');
        return;
      }
      if (layout.lines.length === 1) {
        self.text(layout.lines[0]);
        return;
      }
      const centerX = (d.x1 - d.x0) / 2;
      for (const [lineIdx, line] of layout.lines.entries()) {
        self
          .append('tspan')
          .attr('x', centerX)
          .attr(
            'y',
            layout.labelBlockTopY + lineIdx * layout.labelLineHeight + layout.labelLineHeight / 2
          )
          .text(line);
      }
    });

  // Add node values with clipping
  if (config.showValues !== false) {
    cell
      .append('text')
      .attr('class', 'treemapValue')
      .attr('x', (d) => (d.x1 - d.x0) / 2)
      .attr('y', (_d, i) => leafLayouts[i].valueY)
      .attr('style', (d, i) => {
        const layout = leafLayouts[i];
        const displayStyle = layout.visible && layout.showValue ? '' : ' display: none;';
        const labelStyles =
          `text-anchor: middle; dominant-baseline: hanging; font-size: ${layout.valueFontSize}px; fill: ${defaultLeafTextColor};` +
          displayStyle;
        const styles = styles2String({ cssCompiledStyles: d.data.cssCompiledStyles } as Node);
        return labelStyles + styles.labelStyles.replace('color:', 'fill:');
      })
      .attr('clip-path', (_d, i) => `url(#clip-${id}-${i})`)
      .text((d, i) => {
        const layout = leafLayouts[i];
        return layout.visible && layout.showValue && d.value ? valueFormat(d.value) : '';
      });
  }
  const diagramPadding = config.diagramPadding ?? 8;
  setupViewPortForSVG(svg, diagramPadding, 'flowchart', config?.useMaxWidth || false);
};

const getClasses = function (
  _text: string,
  diagramObj: Pick<Diagram, 'db'>
): Map<string, DiagramStyleClassDef> {
  return (diagramObj.db as TreemapDB).getClasses();
};
export const renderer: DiagramRenderer = { draw, getClasses };
