import type { Diagram } from '../../Diagram.js';
import { getConfig, defaultConfig } from '../../diagram-api/diagramAPI.js';
import {
  select as d3select,
  scaleOrdinal as d3scaleOrdinal,
  schemeTableau10 as d3schemeTableau10,
} from 'd3';
import type { SankeyNode as d3SankeyNode } from 'd3-sankey';
import {
  sankey as d3Sankey,
  sankeyLinkHorizontal as d3SankeyLinkHorizontal,
  sankeyLeft as d3SankeyLeft,
  sankeyRight as d3SankeyRight,
  sankeyCenter as d3SankeyCenter,
  sankeyJustify as d3SankeyJustify,
} from 'd3-sankey';
import { setupGraphViewbox } from '../../setupGraphViewbox.js';
import { Uid } from '../../rendering-util/uid.js';
import type { SankeyNodeAlignment } from '../../config.type.js';
import type { SankeyLabelPlacement } from './sankeyLayout.js';
import {
  computeSankeyLabelPlacements,
  estimateSankeyTextWidth,
  formatSankeyValue,
} from './sankeyLayout.js';

/** d3-sankey computes `layer` at runtime but it's not in the type definitions */
interface SankeyNodeWithLayer extends d3SankeyNode<{ id: string }, Record<string, unknown>> {
  layer?: number;
}

// Map config options to alignment functions
const alignmentsMap: Record<
  SankeyNodeAlignment,
  (node: d3SankeyNode<object, object>, n: number) => number
> = {
  left: d3SankeyLeft,
  right: d3SankeyRight,
  center: d3SankeyCenter,
  justify: d3SankeyJustify,
};

/**
 * Finds the layer of the central node (node with maximum value).
 * Used to determine smart label positioning.
 *
 * @param nodes - Array of nodes with layer information
 * @returns The layer number of the central (max value) node
 */
const findCentralNodeLayer = (nodes: SankeyNodeWithLayer[]): number => {
  let maxValue = 0;
  let centralLayer = 0;

  for (const node of nodes) {
    const value = node.value ?? 0;
    if (value > maxValue) {
      maxValue = value;
      centralLayer = node.layer ?? 0;
    }
  }

  return centralLayer;
};

/**
 * Draws Sankey diagram.
 *
 * @param text - The text of the diagram
 * @param id - The id of the diagram which will be used as a DOM element id¨
 * @param _version - Mermaid version from package.json
 * @param diagObj - A standard diagram containing the db and the text and type etc of the diagram
 */
export const draw = function (text: string, id: string, _version: string, diagObj: Diagram): void {
  // Get Sankey config
  const { securityLevel, sankey: conf } = getConfig();
  const defaultSankeyConfig = defaultConfig.sankey!;

  // TODO:
  // This code repeats for every diagram
  // Figure out what is happening there, probably it should be separated
  // The main thing is svg object that is a d3 wrapper for svg operations
  //
  let sandboxElement: any;
  if (securityLevel === 'sandbox') {
    sandboxElement = d3select('#i' + id);
  }
  const root =
    securityLevel === 'sandbox'
      ? d3select(sandboxElement.nodes()[0].contentDocument.body)
      : d3select('body');
  // @ts-ignore TODO root.select is not callable
  const svg = securityLevel === 'sandbox' ? root.select(`[id="${id}"]`) : d3select(`[id="${id}"]`);

  // Establish svg dimensions and get width and height
  //
  const width = conf?.width ?? defaultSankeyConfig.width!;
  const height = conf?.height ?? defaultSankeyConfig.height!;
  const useMaxWidth = conf?.useMaxWidth ?? defaultSankeyConfig.useMaxWidth!;
  const nodeAlignment = conf?.nodeAlignment ?? defaultSankeyConfig.nodeAlignment!;
  const prefix = conf?.prefix ?? defaultSankeyConfig.prefix!;
  const suffix = conf?.suffix ?? defaultSankeyConfig.suffix!;
  const showValues = conf?.showValues ?? defaultSankeyConfig.showValues!;

  // New config options with defaults
  const nodeWidth = conf?.nodeWidth ?? defaultSankeyConfig.nodeWidth ?? 10;
  const nodePadding = conf?.nodePadding ?? defaultSankeyConfig.nodePadding ?? 12;
  const labelStyle = conf?.labelStyle ?? defaultSankeyConfig.labelStyle ?? 'legacy';
  const nodeColors: Record<string, string> = conf?.nodeColors ?? {};

  // Prepare data for construction based on diagObj.db
  // This must be a mutable object with `nodes` and `links` properties:
  //
  //    {
  //      "nodes": [ { "id": "Alice" }, { "id": "Bob" }, { "id": "Carol" } ],
  //      "links": [ { "source": "Alice", "target": "Bob", "value": 23 }, { "source": "Bob", "target": "Carol", "value": 43 } ]
  //    }
  //
  // @ts-ignore TODO: db should be coerced to sankey DB type
  const graph = diagObj.db.getGraph();

  if (!graph || !Array.isArray(graph.nodes) || graph.nodes.length === 0) {
    setupGraphViewbox(undefined, svg, 8, useMaxWidth);
    return;
  }

  // Get alignment function (prototype-safe lookup)
  const nodeAlign = Object.prototype.hasOwnProperty.call(alignmentsMap, nodeAlignment)
    ? alignmentsMap[nodeAlignment]
    : d3SankeyJustify;

  // Construct and configure a Sankey generator
  // That will be a function that calculates nodes and links dimensions
  //
  const sankey = d3Sankey()
    .nodeId((d: any) => d.id) // we use 'id' property to identify node
    .nodeWidth(nodeWidth)
    .nodePadding(nodePadding + (showValues ? 15 : 0))
    .nodeAlign(nodeAlign)
    .extent([
      [0, 0],
      [width, height],
    ]);

  // Compute the Sankey layout: calculate nodes and links positions
  // Our `graph` object will be mutated by this and enriched with other properties
  //
  sankey(graph);

  // Find central node layer for smart label positioning
  const centralNodeLayer = findCentralNodeLayer(graph.nodes);

  // Get color scheme for the graph (fallback for nodes without custom colors)
  const colorScheme = d3scaleOrdinal(d3schemeTableau10);

  /**
   * Gets the color for a node, using custom nodeColors config if available,
   * otherwise falling back to the default color scheme.
   *
   * @param nodeId - The ID of the node
   * @returns The color for the node
   */
  const getNodeColor = (nodeId: string): string => {
    return Object.prototype.hasOwnProperty.call(nodeColors, nodeId)
      ? nodeColors[nodeId]
      : colorScheme(nodeId);
  };

  // Creates the paths that represent the links (painted beneath nodes & labels for legibility).
  const link = svg
    .append('g')
    .attr('class', 'links')
    .attr('fill', 'none')
    .attr('stroke-opacity', 0.5)
    .selectAll('.link')
    .data(graph.links)
    .join('g')
    .attr('class', 'link')
    .style('mix-blend-mode', 'multiply');

  const linkColor = conf?.linkColor ?? 'gradient';

  if (linkColor === 'gradient') {
    const gradient = link
      .append('linearGradient')
      .attr('id', (d: any) => (d.uid = Uid.next('linearGradient-')).id)
      .attr('gradientUnits', 'userSpaceOnUse')
      .attr('x1', (d: any) => d.source.x1)
      .attr('x2', (d: any) => d.target.x0);

    gradient
      .append('stop')
      .attr('offset', '0%')
      .attr('stop-color', (d: any) => getNodeColor(d.source.id));

    gradient
      .append('stop')
      .attr('offset', '100%')
      .attr('stop-color', (d: any) => getNodeColor(d.target.id));
  }

  let coloring: any;
  switch (linkColor) {
    case 'gradient':
      coloring = (d: any) => d.uid;
      break;
    case 'source':
      coloring = (d: any) => getNodeColor(d.source.id);
      break;
    case 'target':
      coloring = (d: any) => getNodeColor(d.target.id);
      break;
    default:
      coloring = linkColor;
  }

  link
    .append('path')
    .attr('d', d3SankeyLinkHorizontal())
    .attr('stroke', coloring)
    .attr('stroke-width', (d: any) => Math.max(1, d.width));

  // Create rectangles for nodes
  svg
    .append('g')
    .attr('class', 'nodes')
    .selectAll('.node')
    .data(graph.nodes)
    .join('g')
    .attr('class', 'node')
    .attr('id', (d: any) => (d.uid = Uid.next('node-')).id)
    .attr('transform', function (d: any) {
      return 'translate(' + d.x0 + ',' + d.y0 + ')';
    })
    .attr('x', (d: any) => d.x0)
    .attr('y', (d: any) => d.y0)
    .append('rect')
    .attr('height', (d: any) => {
      return Math.max(0, d.y1 - d.y0);
    })
    .attr('width', (d: any) => Math.max(0, d.x1 - d.x0))
    .attr('fill', (d: any) => getNodeColor(d.id));

  // Batch-measure all node titles & formatted values in a single hidden SVG group (<= 1 reflow).
  const LABEL_FONT_SIZE = 14;
  const VALUE_FONT_SIZE = 12;
  const measuredWidthCache = new Map<string, number>();
  const tmpMeasureGroup = svg.append('g').attr('visibility', 'hidden').attr('class', 'node-labels');
  try {
    const uniqueInputs: { key: string; text: string; fontSize: number }[] = [];
    const seenKeys = new Set<string>();
    const enqueueMeasure = (labelText: string, fontSize: number) => {
      const key = `${fontSize}\0${labelText}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        uniqueInputs.push({ key, text: labelText, fontSize });
      }
    };
    for (const node of graph.nodes as SankeyNodeWithLayer[]) {
      enqueueMeasure(node.id, LABEL_FONT_SIZE);
      if (showValues) {
        enqueueMeasure(formatSankeyValue(node.value ?? 0, prefix, suffix), VALUE_FONT_SIZE);
      }
    }
    const textNodes = uniqueInputs.map((item) =>
      tmpMeasureGroup.append('text').attr('font-size', item.fontSize).text(item.text).node()
    );
    for (const [idx, el] of textNodes.entries()) {
      const item = uniqueInputs[idx];
      let measured = 0;
      if (el && typeof el.getBBox === 'function') {
        try {
          const bbox = el.getBBox();
          if (bbox && Number.isFinite(bbox.width) && bbox.width > 0) {
            measured = bbox.width;
          }
        } catch {
          // Fall back to proportional width estimate below.
        }
      }
      measuredWidthCache.set(
        item.key,
        measured > 0 ? measured : estimateSankeyTextWidth(item.text, item.fontSize)
      );
    }
  } finally {
    tmpMeasureGroup.remove();
  }

  const measureLabelWidth = (labelText: string, fontSize: number): number => {
    const cached = measuredWidthCache.get(`${fontSize}\0${labelText}`);
    return cached ?? estimateSankeyTextWidth(labelText, fontSize);
  };

  const placements: SankeyLabelPlacement[] = computeSankeyLabelPlacements(
    (graph.nodes as SankeyNodeWithLayer[]).map((node) => ({
      id: node.id,
      value: node.value ?? 0,
      x0: node.x0 ?? 0,
      x1: node.x1 ?? 0,
      y0: node.y0 ?? 0,
      y1: node.y1 ?? 0,
      layer: node.layer,
    })),
    {
      width,
      height,
      labelStyle,
      centralNodeLayer,
      showValues,
      prefix,
      suffix,
      fontSize: LABEL_FONT_SIZE,
      valueFontSize: VALUE_FONT_SIZE,
      measureWidth: measureLabelWidth,
    }
  );

  // Create labels for nodes (painted above links & nodes so text stays legible).
  const labelsGroup = svg
    .append('g')
    .attr('class', 'node-labels')
    .attr('font-size', LABEL_FONT_SIZE);

  const appendLabel = (className?: string) =>
    labelsGroup
      .selectAll(className ? `.${className}` : 'text')
      .data(placements)
      .join('text')
      .attr('class', className ?? null)
      .attr('x', (placement: SankeyLabelPlacement) => placement.x)
      .attr('y', (placement: SankeyLabelPlacement) => placement.y)
      .attr('text-anchor', (placement: SankeyLabelPlacement) => placement.anchor)
      .each(function (this: SVGTextElement, placement: SankeyLabelPlacement) {
        const textEl = d3select(this);
        const hasMultipleLines =
          placement.titleLines.length > 1 || placement.valueLine !== undefined;
        if (!hasMultipleLines) {
          textEl.attr('dy', '0.35em').text(placement.titleLines[0] ?? '');
          return;
        }
        textEl.attr('dominant-baseline', 'middle');
        const topY = placement.y - placement.blockHeight / 2;
        for (const [lineIdx, line] of placement.titleLines.entries()) {
          textEl
            .append('tspan')
            .attr('x', placement.x)
            .attr('y', topY + lineIdx * placement.titleLineHeight + placement.titleLineHeight / 2)
            .attr('font-size', placement.fontSize)
            .text(line);
        }
        if (placement.valueLine !== undefined) {
          textEl
            .append('tspan')
            .attr('class', 'sankey-value-label')
            .attr('x', placement.x)
            .attr(
              'y',
              topY +
                placement.titleLines.length * placement.titleLineHeight +
                placement.valueLineHeight / 2
            )
            .attr('font-size', placement.valueFontSize)
            .text(placement.valueLine);
        }
      });

  if (labelStyle === 'outlined') {
    appendLabel('sankey-label-bg');
    appendLabel('sankey-label-fg');
  } else {
    appendLabel();
  }

  setupGraphViewbox(undefined, svg, 8, useMaxWidth);
};

export default {
  draw,
};
