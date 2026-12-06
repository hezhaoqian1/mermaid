import { getConfig as getCommonConfig } from '../../config.js';
import type { TreeViewDiagramConfig } from '../../config.type.js';
import type { DiagramRenderer, DrawDefinition } from '../../diagram-api/types.js';
import { log } from '../../logger.js';
import { getIconSVG, registerIconPacks } from '../../rendering-util/icons.js';
import { selectSvgElement } from '../../rendering-util/selectSvgElement.js';
import { configureSvgSize } from '../../setupGraphViewbox.js';
import { getNodeIcon, treeViewIcons } from './icons.js';
import {
  computeTreeViewLayout,
  parseTreeViewFontSizePx,
  TREEVIEW_ICON_SIZE,
  treeViewLabelKey,
} from './treeViewLayout.js';
import type { D3SVGElement, Node, TreeViewDB, TreeViewDiagramStyles } from './types.js';

registerIconPacks([
  {
    name: treeViewIcons.prefix,
    icons: treeViewIcons,
  },
]);

interface ResolvedIconsResult {
  iconSvgByKey: Map<string, string>;
  iconKeyByNodeId: Map<number, string>;
  iconPresenceByNodeId: Map<number, boolean>;
}

/**
 * Resolves unique icon names once per diagram (deduplicating O(N) nodes down to U unique icons)
 * using an iterative stack traversal safe against deep nesting or cyclic references.
 */
const resolveNodeIcons = async (
  root: Node,
  config: Required<TreeViewDiagramConfig>
): Promise<ResolvedIconsResult> => {
  const uniqueIcons = new Set<string>();
  const iconKeyByNodeId = new Map<number, string>();
  const iconPresenceByNodeId = new Map<number, boolean>();
  const visited = new Set<Node>();
  const stack: Node[] = [root];

  while (stack.length > 0) {
    const node = stack.pop()!;
    if (!node || visited.has(node)) {
      continue;
    }
    visited.add(node);
    const icon = getNodeIcon(node, config);
    if (icon) {
      uniqueIcons.add(icon);
      iconKeyByNodeId.set(node.id, icon);
      iconPresenceByNodeId.set(node.id, true);
    } else {
      iconPresenceByNodeId.set(node.id, false);
    }
    const children = Array.isArray(node.children) ? node.children : [];
    for (let i = children.length - 1; i >= 0; i--) {
      stack.push(children[i]);
    }
  }

  const iconEntries = await Promise.all(
    [...uniqueIcons].map(async (iconKey) => ({
      iconKey,
      svg: await getIconSVG(iconKey, {
        height: TREEVIEW_ICON_SIZE,
        width: TREEVIEW_ICON_SIZE,
      }),
    }))
  );

  const iconSvgByKey = new Map<string, string>();
  for (const { iconKey, svg } of iconEntries) {
    iconSvgByKey.set(iconKey, svg);
  }

  return { iconSvgByKey, iconKeyByNodeId, iconPresenceByNodeId };
};

interface BatchedMeasurements {
  labelWidths: Map<string, number>;
  descriptionWidths: Map<string, number>;
  labelHeight?: number;
  descriptionHeight?: number;
}

/**
 * Single-reflow batched measurement pass inside a temporary hidden `<g visibility="hidden">` probe group.
 * Writes all unique label and description `<text>` elements first, then reads `getBBox()` in a single
 * read pass, and guarantees DOM cleanup in `finally`.
 */
const measureTreeViewTexts = (
  svg: D3SVGElement<SVGSVGElement>,
  root: Node,
  fontSizePx: number
): BatchedMeasurements => {
  const labelWidths = new Map<string, number>();
  const descriptionWidths = new Map<string, number>();
  let labelHeight: number | undefined;
  let descriptionHeight: number | undefined;

  const uniqueLabels = new Map<string, { text: string; isDir: boolean }>();
  const uniqueDescriptions = new Set<string>();

  const visited = new Set<Node>();
  const stack: Node[] = [root];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (!node || visited.has(node)) {
      continue;
    }
    visited.add(node);
    const key = treeViewLabelKey(node);
    if (!uniqueLabels.has(key)) {
      uniqueLabels.set(key, { text: node.name, isDir: node.nodeType === 'directory' });
    }
    const trimmedDescription = node.description?.trim();
    if (trimmedDescription) {
      uniqueDescriptions.add(trimmedDescription);
    }
    const children = Array.isArray(node.children) ? node.children : [];
    for (let i = children.length - 1; i >= 0; i--) {
      stack.push(children[i]);
    }
  }

  const probeGroup = svg.append('g').attr('visibility', 'hidden');
  try {
    const labelProbeNodes: { key: string; text: string; node: SVGTextElement | null }[] = [];
    for (const [key, entry] of uniqueLabels) {
      const el = probeGroup
        .append('text')
        .attr(
          'class',
          entry.isDir ? 'treeView-node-label treeView-node-dir' : 'treeView-node-label'
        )
        .attr('font-size', `${fontSizePx}px`)
        .text(entry.text);
      if (entry.isDir) {
        el.attr('font-weight', 'bold');
      }
      labelProbeNodes.push({ key, text: entry.text, node: el.node() });
    }

    const descriptionProbeNodes: { text: string; node: SVGTextElement | null }[] = [];
    for (const descriptionText of uniqueDescriptions) {
      const el = probeGroup
        .append('text')
        .attr('class', 'treeView-node-description')
        .attr('font-size', `${fontSizePx}px`)
        .attr('font-style', 'italic')
        .text(descriptionText);
      descriptionProbeNodes.push({ text: descriptionText, node: el.node() });
    }

    // Batched read pass (zero interleaved writes)
    for (const { key, text, node } of labelProbeNodes) {
      if (node && typeof node.getBBox === 'function') {
        try {
          const bbox = node.getBBox();
          // Ignore `0` width returned by hidden/detached containers (`display: none`)
          // for non-empty labels so layout falls back to `estimateTreeViewTextWidth`.
          if (
            Number.isFinite(bbox.width) &&
            bbox.width >= 0 &&
            (bbox.width > 0 || text.length === 0)
          ) {
            labelWidths.set(key, bbox.width);
          }
          if (
            Number.isFinite(bbox.height) &&
            bbox.height > 0 &&
            (labelHeight === undefined || bbox.height > labelHeight)
          ) {
            labelHeight = bbox.height;
          }
        } catch {
          // Fall back to analytical width/height estimator in computeTreeViewLayout
        }
      }
    }

    for (const { text, node } of descriptionProbeNodes) {
      if (node && typeof node.getBBox === 'function') {
        try {
          const bbox = node.getBBox();
          if (Number.isFinite(bbox.width) && bbox.width > 0) {
            descriptionWidths.set(text, bbox.width);
          }
          if (
            Number.isFinite(bbox.height) &&
            bbox.height > 0 &&
            (descriptionHeight === undefined || bbox.height > descriptionHeight)
          ) {
            descriptionHeight = bbox.height;
          }
        } catch {
          // Fall back to analytical estimator
        }
      }
    }
  } finally {
    probeGroup.remove();
  }

  return { labelWidths, descriptionWidths, labelHeight, descriptionHeight };
};

const draw: DrawDefinition = async (text, id, _ver, diagObj) => {
  log.debug('Rendering treeView diagram\n' + text);

  const db = diagObj.db as TreeViewDB;
  const root = db.getRoot();
  const config = db.getConfig();

  const themeVars = getCommonConfig().themeVariables as
    | { treeView?: TreeViewDiagramStyles }
    | undefined;
  const fontSizePx = parseTreeViewFontSizePx(themeVars?.treeView?.labelFontSize, 16);

  const svg = selectSvgElement(id);

  const { iconSvgByKey, iconKeyByNodeId, iconPresenceByNodeId } = await resolveNodeIcons(
    root,
    config
  );
  const measured = measureTreeViewTexts(svg, root, fontSizePx);

  const computed = computeTreeViewLayout({
    root,
    config,
    fontSizePx,
    iconPresenceByNodeId,
    measuredLabelWidths: measured.labelWidths,
    measuredDescriptionWidths: measured.descriptionWidths,
    measuredLabelHeight: measured.labelHeight,
    measuredDescriptionHeight: measured.descriptionHeight,
  });

  const treeElem = svg.append('g').attr('class', 'tree-view');

  const wrappedDescriptionNodes: SVGTextElement[] = [];
  const highlightRectElements: {
    element: D3SVGElement<SVGRectElement>;
    x: number;
    minWidth: number;
  }[] = [];

  // Render rows (highlights, centered icons, labels, and wrapped multi-line descriptions)
  for (const row of computed.rows) {
    const nodeGroup = treeElem.append('g');

    const highlightRect = row.highlightRect;
    if (highlightRect) {
      const rectEl = nodeGroup
        .append('rect')
        .attr('x', highlightRect.x)
        .attr('y', highlightRect.y)
        .attr('width', highlightRect.width)
        .attr('height', highlightRect.height)
        .attr('rx', 3)
        .attr('class', 'treeView-highlight-bg');
      highlightRectElements.push({
        element: rectEl,
        x: highlightRect.x,
        minWidth: row.width,
      });
    }

    if (row.showIcon) {
      const iconKey = iconKeyByNodeId.get(row.node.id);
      nodeGroup
        .append('g')
        .attr('class', 'treeView-node-icon')
        .attr('transform', `translate(${row.iconX}, ${row.iconY})`)
        .html(iconKey ? (iconSvgByKey.get(iconKey) ?? '') : '');
    }

    let cssClasses = 'treeView-node-label';
    if (row.node.nodeType === 'directory') {
      cssClasses += ' treeView-node-dir';
    }
    if (row.node.cssClass) {
      cssClasses += ` ${row.node.cssClass}`;
    }

    nodeGroup
      .append('text')
      .text(row.node.name)
      .attr('x', row.labelX)
      .attr('y', row.firstLineCenterY)
      .attr('dominant-baseline', 'central')
      .attr('class', cssClasses);

    if (row.descriptionLines.length > 0) {
      const descriptionElement = nodeGroup
        .append('text')
        .attr('x', computed.descriptionX)
        .attr('y', row.firstLineCenterY)
        .attr('dominant-baseline', 'central')
        .attr('class', 'treeView-node-description');

      if (row.descriptionLines.length === 1) {
        descriptionElement.text(row.descriptionLines[0]);
      } else {
        row.descriptionLines.forEach((line, index) => {
          descriptionElement
            .append('tspan')
            .attr('x', computed.descriptionX)
            .attr('y', row.firstLineCenterY + index * row.descriptionLineHeight)
            .attr('dominant-baseline', 'central')
            .text(line);
        });
        const node = descriptionElement.node();
        if (node) {
          wrappedDescriptionNodes.push(node);
        }
      }
    }
  }

  // Render tree connector lines cleanly aligned to first-line center lines (zero root negative-X stub)
  for (const connector of computed.connectors) {
    treeElem
      .append('line')
      .attr('x1', connector.x1)
      .attr('y1', connector.y1)
      .attr('x2', connector.x2)
      .attr('y2', connector.y2)
      .attr('stroke-width', computed.lineThickness)
      .attr('class', 'treeView-node-line');
  }

  // Single batched read pass on wrapped multi-line descriptions to guard against italic wide-glyph overflow
  let finalViewBoxWidth = computed.viewBoxWidth;
  if (wrappedDescriptionNodes.length > 0) {
    let actualContentRight = computed.contentRightEdge;
    for (const node of wrappedDescriptionNodes) {
      if (typeof node.getBBox === 'function') {
        try {
          const bbox = node.getBBox();
          if (Number.isFinite(bbox.width) && bbox.width > 0) {
            const renderedRight = computed.descriptionX + Math.ceil(bbox.width) + computed.paddingX;
            if (renderedRight > actualContentRight) {
              actualContentRight = renderedRight;
            }
          }
        } catch {
          // Keep precomputed width
        }
      }
    }

    if (actualContentRight > computed.contentRightEdge) {
      const hasHighlights = highlightRectElements.length > 0;
      const uniformHighlightRight = hasHighlights
        ? Math.ceil(actualContentRight + 8)
        : Math.ceil(actualContentRight);
      for (const item of highlightRectElements) {
        item.element.attr('width', Math.max(item.minWidth, uniformHighlightRight - item.x));
      }
      const rightMostContent = hasHighlights
        ? uniformHighlightRight + 1
        : Math.ceil(actualContentRight);
      finalViewBoxWidth = Math.max(
        computed.viewBoxWidth,
        rightMostContent + computed.edgePad - computed.viewBoxMinX
      );
    }
  }

  svg.attr(
    'viewBox',
    `${computed.viewBoxMinX} ${computed.viewBoxMinY} ${finalViewBoxWidth} ${computed.viewBoxHeight}`
  );
  configureSvgSize(svg, computed.viewBoxHeight, finalViewBoxWidth, computed.useMaxWidth);
};

const renderer: DiagramRenderer = {
  draw,
};

export default renderer;
