import type { Node, RectOptions } from '../../types.js';
import { drawRect } from './drawRect.js';
import { labelHelper, updateNodeBounds } from './util.js';
import intersect from '../intersect/index.js';
import type { D3Selection } from '../../../types.js';

export async function roundedRect<T extends SVGGraphicsElement>(
  parent: D3Selection<T>,
  node: Node
) {
  const options = {
    rx: 5,
    ry: 5,
    classes: '',
    labelPaddingX: (node?.padding || 0) * 1,
    labelPaddingY: (node?.padding || 0) * 1,
  } as RectOptions;

  return drawRect(parent, node, options);
}

export async function labelRect<T extends SVGGraphicsElement>(parent: D3Selection<T>, node: Node) {
  const { shapeSvg, bbox, label } = await labelHelper(parent, node, 'label');

  // log.trace('Classes = ', node.class);
  // add the rect
  const rect = shapeSvg.insert('rect', ':first-child');

  // For HTML labels (which render their own `.labelBkg` div), non-edge-label dummy nodes
  // (e.g. Dagre self-loop dummies), and shared grid/ddlt edge-label nodes (whose diagram
  // stylesheets only style `.edgeLabel .label rect` rather than direct-child `rect.label-rect-bg`),
  // keep the legacy invisible 0.1×0.1 rect for zero cross-diagram SVG drift.
  // Only opt-in pure-SVG edge-label nodes (`maskSvgEdgeLabel: true`, e.g. swimlane-beta)
  // size a `.label-rect-bg` backdrop so the underlying edge path does not strike through text.
  const isSvgTextLabel = label.select('foreignObject').empty();
  if (
    node.isEdgeLabel &&
    node.maskSvgEdgeLabel === true &&
    isSvgTextLabel &&
    Number.isFinite(bbox.width) &&
    bbox.width > 0 &&
    Number.isFinite(bbox.height) &&
    bbox.height > 0
  ) {
    const padX = 4;
    const padY = 2;
    rect
      .attr('class', 'label-rect-bg')
      .attr('x', -(bbox.width / 2) - padX)
      .attr('y', -(bbox.height / 2) - padY)
      .attr('width', bbox.width + padX * 2)
      .attr('height', bbox.height + padY * 2)
      .attr('rx', 2)
      .attr('ry', 2);
  } else {
    const totalWidth = 0.1;
    const totalHeight = 0.1;
    rect.attr('width', totalWidth).attr('height', totalHeight);
  }
  shapeSvg.attr('class', 'label edgeLabel');
  label.attr(
    'transform',
    `translate(${-(bbox.width / 2) - (bbox.x - (bbox.left ?? 0))}, ${-(bbox.height / 2) - (bbox.y - (bbox.top ?? 0))})`
  );

  // if (node.props) {
  //   const propKeys = new Set(Object.keys(node.props));
  //   if (node.props.borders) {
  //     applyNodePropertyBorders(rect, node.borders, totalWidth, totalHeight);
  //     propKeys.delete('borders');
  //   }
  //   propKeys.forEach((propKey) => {
  //     log.warn(`Unknown node property ${propKey}`);
  //   });
  // }

  updateNodeBounds(node, rect);
  // node.width = 1;
  // node.height = 1;

  node.intersect = function (point) {
    return intersect.rect(node, point);
  };

  return shapeSvg;
}
