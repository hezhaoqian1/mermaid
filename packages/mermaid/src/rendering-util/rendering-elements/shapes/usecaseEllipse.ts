import rough from 'roughjs';
import { evaluate } from '../../../config.js';
import { getConfig } from '../../../diagram-api/diagramAPI.js';
import { stampColorSlot } from '../../../diagrams/common/colorThemeGate.js';
import type { Bounds, D3Selection, Point } from '../../../types.js';
import type { Node } from '../../types.js';
import intersect from '../intersect/index.js';
import { styles2String, userNodeOverrides } from './handDrawnShapeStyles.js';
import { getNodeClasses, labelHelper, updateNodeBounds } from './util.js';

const ELLIPSE_CORNER_MARGIN_X = 4;
const ELLIPSE_CORNER_MARGIN_Y = 3;
const ELLIPSE_MAX_CORNER_NORM = 0.96;

/**
 * Expands ellipse radii proportionally only when a multi-line label's four corners
 * would otherwise poke outside the ellipse arc (`hypot(halfW / rx, halfH / ry) > 0.96`).
 * Labels whose corners already sit inside the ellipse keep their exact original radii untouched.
 */
export function ensureEllipseContainsLabel(
  baseRadiusX: number,
  baseRadiusY: number,
  labelWidth: number,
  labelHeight: number
): { radiusX: number; radiusY: number } {
  if (
    !Number.isFinite(baseRadiusX) ||
    !Number.isFinite(baseRadiusY) ||
    baseRadiusX <= 0 ||
    baseRadiusY <= 0 ||
    !Number.isFinite(labelWidth) ||
    !Number.isFinite(labelHeight) ||
    labelWidth <= 0 ||
    labelHeight <= 0
  ) {
    return { radiusX: baseRadiusX, radiusY: baseRadiusY };
  }
  const halfW = labelWidth / 2 + ELLIPSE_CORNER_MARGIN_X;
  const halfH = labelHeight / 2 + ELLIPSE_CORNER_MARGIN_Y;
  const cornerNorm = Math.hypot(halfW / baseRadiusX, halfH / baseRadiusY);
  if (!Number.isFinite(cornerNorm) || cornerNorm <= ELLIPSE_MAX_CORNER_NORM) {
    return { radiusX: baseRadiusX, radiusY: baseRadiusY };
  }
  const scale = cornerNorm / ELLIPSE_MAX_CORNER_NORM;
  return {
    radiusX: Math.ceil(baseRadiusX * scale),
    radiusY: Math.ceil(baseRadiusY * scale),
  };
}

export async function usecaseEllipse<T extends SVGGraphicsElement>(
  parent: D3Selection<T>,
  node: Node
) {
  const { labelStyles, nodeStyles } = styles2String(node);
  node.labelStyle = labelStyles;
  const useHtmlLabels = node.useHtmlLabels || evaluate(getConfig()?.htmlLabels);
  if (!useHtmlLabels) {
    node.centerLabel = true;
  }
  const { shapeSvg, bbox, halfPadding } = await labelHelper(parent, node, getNodeClasses(node));

  // Per-item colour slot. A no-op unless the active theme carries a palette; `usecase/styles.ts`
  // defines the matching `[data-color-id]` rules.
  const { theme, themeVariables } = getConfig();
  stampColorSlot(shapeSvg, node.colorIndex, theme, themeVariables.borderColorArray);

  // Calculate ellipse dimensions with padding and 4-corner containment for tall multi-line labels
  const padding = halfPadding ?? 10;
  // Same air above and below the label as beside it: a flatter oval leaves no
  // room on its sides for the markers of several associations.
  const { radiusX, radiusY } = ensureEllipseContainsLabel(
    bbox.width / 2 + padding * 2,
    bbox.height / 2 + padding * 2,
    bbox.width,
    bbox.height
  );

  let ellipseElem;
  const { cssStyles } = node;

  if (node.look === 'handDrawn') {
    // @ts-expect-error -- Passing a D3.Selection seems to work for some reason
    const rc = rough.svg(shapeSvg);
    const options = userNodeOverrides(node, {});
    const roughNode = rc.ellipse(0, 0, radiusX * 2, radiusY * 2, options);

    ellipseElem = shapeSvg.insert(() => roughNode, ':first-child');
    ellipseElem.attr('class', 'basic label-container');

    if (cssStyles) {
      ellipseElem.attr('style', cssStyles);
    }
  } else {
    ellipseElem = shapeSvg
      .insert('ellipse', ':first-child')
      .attr('class', 'basic label-container')
      .attr('style', nodeStyles)
      .attr('rx', radiusX)
      .attr('ry', radiusY)
      .attr('cx', 0)
      .attr('cy', 0);
  }

  node.width = radiusX * 2;
  node.height = radiusY * 2;

  updateNodeBounds(node, ellipseElem);

  node.calcIntersect = function (bounds: Bounds, point: Point) {
    const rx = bounds.width / 2;
    const ry = bounds.height / 2;
    return intersect.ellipse(bounds, rx, ry, point);
  };

  node.intersect = function (point) {
    return intersect.ellipse(node, radiusX, radiusY, point);
  };

  return shapeSvg;
}
