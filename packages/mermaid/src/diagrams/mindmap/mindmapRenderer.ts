import type { DrawDefinition } from '../../diagram-api/types.js';
import { log } from '../../logger.js';
import { getDiagramElement } from '../../rendering-util/insertElementsForSize.js';
import { getRegisteredLayoutAlgorithm, render } from '../../rendering-util/render.js';
import { setupViewPortForSVG } from '../../rendering-util/setupViewPortForSVG.js';
import defaultConfig from '../../defaultConfig.js';
import type { MindmapDB } from './mindmapDb.js';
import { getConfig } from '../../config.js';

export const draw: DrawDefinition = async (text, id, _version, diagObj) => {
  log.debug('Rendering mindmap diagram\n' + text);

  // Draw the nodes first to get their dimensions, then update the layout data
  const db = diagObj.db as MindmapDB;

  // The getData method provided in all supported diagrams is used to extract the data from the parsed structure
  // into the Layout data format
  const data4Layout = db.getData();

  // Create the root SVG - the element is the div containing the SVG element
  const svg = getDiagramElement(id, data4Layout.config.securityLevel);

  data4Layout.type = diagObj.type;
  data4Layout.layoutAlgorithm = getRegisteredLayoutAlgorithm(data4Layout.config.layout, {
    fallback: 'cose-bilkent',
  });

  data4Layout.diagramId = id;

  const mm = db.getMindmap();
  if (!mm) {
    return;
  }

  const rawMaxNodeWidth =
    data4Layout.config.mindmap?.maxNodeWidth ?? defaultConfig.mindmap.maxNodeWidth;
  const maxNodeWidth =
    typeof rawMaxNodeWidth === 'number' && Number.isFinite(rawMaxNodeWidth) && rawMaxNodeWidth > 0
      ? rawMaxNodeWidth
      : defaultConfig.mindmap.maxNodeWidth;

  data4Layout.nodes.forEach((node) => {
    const nodeMaxWidth =
      typeof node.width === 'number' && Number.isFinite(node.width) && node.width > 0
        ? node.width
        : maxNodeWidth;
    // Sanitize node.padding up front for ALL shapes (including defaultMindmapNode, hexagon,
    // cloud, and bang) so non-finite mindmap.padding never emits NaN SVG path geometry.
    const safePadding =
      typeof node.padding === 'number' && Number.isFinite(node.padding) && node.padding >= 0
        ? node.padding
        : defaultConfig.mindmap.padding;
    node.padding = safePadding;

    // Preserve mindmap.maxNodeWidth on `wrappingWidth` before clearing `node.width`, so
    // shaped nodes (`rounded`, `rect`, `hexagon`) do not collapse to flowchart's 120px default
    // while short labels remain compact instead of stretching to maxNodeWidth.
    if (node.shape === 'rounded') {
      node.radius = 15;
      node.taper = 15;
      node.stroke = 'none';
      node.wrappingWidth = nodeMaxWidth;
      node.width = 0;
      node.padding = 15;
    } else if (node.shape === 'mindmapCircle' || node.shape === 'circle') {
      // Cap circle label wrapping so long CJK root titles balance cleanly into 2 lines inside
      // a compact circle with comfortable edge clearance instead of grazing the rim.
      node.wrappingWidth = Math.min(nodeMaxWidth, 148);
      node.width = 0;
      node.padding = Math.max(12, safePadding);
    } else if (node.shape === 'rect') {
      node.wrappingWidth = nodeMaxWidth;
      node.width = 0;
      node.padding = 10;
    } else if (node.shape === 'hexagon') {
      node.wrappingWidth = nodeMaxWidth;
      node.width = 0;
      node.height = 0;
    } else {
      node.wrappingWidth = nodeMaxWidth;
      node.width = 0;
    }
  });

  // Use the unified rendering system
  await render(data4Layout, svg);

  // For mindmap, the linearGradient used by the neo theme must live inside <defs>
  // so browsers treat it as a valid SVG paint server (url(#id-gradient) references).
  // render.ts appends it to the SVG root for other diagram types; mindmap adds its
  // own properly-scoped <defs> entry here to avoid relying on that placement.
  const { themeVariables } = getConfig();
  const { useGradient, gradientStart, gradientStop } = themeVariables;
  if (useGradient && gradientStart && gradientStop) {
    const svgId = svg.attr('id');
    const gradient = svg
      .append('defs')
      .append('linearGradient')
      .attr('id', `${svgId}-gradient`)
      .attr('gradientUnits', 'objectBoundingBox')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '100%')
      .attr('y2', '0%');

    gradient
      .append('stop')
      .attr('offset', '0%')
      .attr('stop-color', gradientStart)
      .attr('stop-opacity', 1);
    gradient
      .append('stop')
      .attr('offset', '100%')
      .attr('stop-color', gradientStop)
      .attr('stop-opacity', 1);
  }

  // Setup the view box and size of the svg element using config from data4Layout
  const rawViewBoxPadding = data4Layout.config.mindmap?.padding ?? defaultConfig.mindmap.padding;
  const viewBoxPadding =
    typeof rawViewBoxPadding === 'number' &&
    Number.isFinite(rawViewBoxPadding) &&
    rawViewBoxPadding >= 0
      ? rawViewBoxPadding
      : defaultConfig.mindmap.padding;
  setupViewPortForSVG(
    svg,
    viewBoxPadding,
    'mindmapDiagram',
    data4Layout.config.mindmap?.useMaxWidth ?? defaultConfig.mindmap.useMaxWidth
  );
};

export default {
  draw,
};
