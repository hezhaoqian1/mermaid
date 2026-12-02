import { labelHelper, updateNodeBounds, getNodeClasses } from './util.js';
import intersect from '../intersect/index.js';
import type { Node } from '../../types.js';
import { styles2String, userNodeOverrides } from './handDrawnShapeStyles.js';
import rough from 'roughjs';
import { insertPolygonShape } from './insertPolygonShape.js';
import type { D3Selection } from '../../../types.js';

export const createHexagonPathD = (
  x: number,
  y: number,
  width: number,
  height: number,
  m: number
): string => {
  return [
    `M${x + m},${y}`,
    `L${x + width - m},${y}`,
    `L${x + width},${y - height / 2}`,
    `L${x + width - m},${y - height}`,
    `L${x + m},${y - height}`,
    `L${x},${y - height / 2}`,
    'Z',
  ].join(' ');
};

export async function hexagon<T extends SVGGraphicsElement>(
  parent: D3Selection<T>,
  node: Node
): Promise<D3Selection<SVGGElement>> {
  const { labelStyles, nodeStyles } = styles2String(node);
  const f = node.look === 'neo' ? 3.5 : 4;
  node.labelStyle = labelStyles;
  const nodePadding = node.padding ?? 0;
  const wa = 70;
  const ha = 32;

  const labelPaddingX = node.look === 'neo' ? wa : nodePadding;
  const labelPaddingY = node.look === 'neo' ? ha : nodePadding;
  const explicitWidth =
    typeof node.width === 'number' && Number.isFinite(node.width) && node.width > 0
      ? node.width
      : undefined;
  const explicitHeight =
    typeof node.height === 'number' && Number.isFinite(node.height) && node.height > 0
      ? node.height
      : undefined;

  const labelNode: Node = {
    ...node,
    width:
      explicitWidth !== undefined
        ? Math.max(0, explicitWidth - 2 * ((explicitHeight ?? 0) / f) - labelPaddingX)
        : undefined,
    height: explicitHeight !== undefined ? Math.max(0, explicitHeight - labelPaddingY) : undefined,
  };

  const { shapeSvg, bbox } = await labelHelper(parent, labelNode, getNodeClasses(node));

  const h = Math.max(explicitHeight ?? 0, bbox.height + labelPaddingY);
  const m = h / f;

  const w = Math.max(explicitWidth ?? 0, bbox.width + 2 * m + labelPaddingX);
  const points = [
    { x: m, y: 0 },
    { x: w - m, y: 0 },
    { x: w, y: -h / 2 },
    { x: w - m, y: -h },
    { x: m, y: -h },
    { x: 0, y: -h / 2 },
  ];

  let polygon: D3Selection<SVGGElement> | Awaited<ReturnType<typeof insertPolygonShape>>;
  const { cssStyles } = node;

  if (node.look === 'handDrawn') {
    // @ts-expect-error -- Passing a D3.Selection seems to work for some reason
    const rc = rough.svg(shapeSvg);
    const options = userNodeOverrides(node, {});
    const pathData = createHexagonPathD(0, 0, w, h, m);
    const roughNode = rc.path(pathData, options);

    polygon = shapeSvg
      .insert(() => roughNode, ':first-child')
      .attr('transform', `translate(${-w / 2}, ${h / 2})`);

    if (cssStyles) {
      polygon.attr('style', cssStyles);
    }
  } else {
    polygon = insertPolygonShape(shapeSvg, w, h, points);
  }

  if (nodeStyles) {
    polygon.attr('style', nodeStyles);
  }

  node.width = w;
  node.height = h;

  updateNodeBounds(node, polygon);

  node.intersect = function (point) {
    return intersect.polygon(node, points, point);
  };

  return shapeSvg;
}
