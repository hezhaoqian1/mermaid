import { updateNodeBounds } from './util.js';
import { clearNodeBoundsKnown } from './knownBounds.js';
import { getConfig } from '../../../diagram-api/diagramAPI.js';
import type { Node } from '../../types.js';
import type { ClassNode } from '../../../diagrams/class/classTypes.js';
import rough from 'roughjs';
import { styles2String, userNodeOverrides } from './handDrawnShapeStyles.js';
import intersect from '../intersect/index.js';
import { textHelper } from '../../../diagrams/class/shapeUtil.js';
import { evaluate } from '../../../diagrams/common/common.js';
import fastdom from '../../fastdom.js';
import type { D3Selection } from '../../../types.js';
import { stampColorSlot } from '../../../diagrams/common/colorThemeGate.js';

export async function classBox<T extends SVGGraphicsElement>(
  parent: D3Selection<T>,
  node: Node
): Promise<D3Selection<SVGGElement>> {
  const config = getConfig();
  const { theme, themeVariables } = config;
  const { useGradient, borderColorArray } = themeVariables;
  const PADDING = config.class?.padding ?? 12;
  const GAP = PADDING;
  const useHtmlLabels = node.useHtmlLabels ?? evaluate(config.htmlLabels) ?? true;
  // Treat node as classNode
  const classNode = node as unknown as ClassNode;
  classNode.annotations = classNode.annotations ?? [];
  classNode.members = classNode.members ?? [];
  classNode.methods = classNode.methods ?? [];

  const { shapeSvg, layout } = await textHelper(parent, node, config, useHtmlLabels, GAP);

  stampColorSlot(shapeSvg, node.colorIndex, theme, borderColorArray);

  const { labelStyles, nodeStyles } = styles2String(node);
  node.labelStyle = labelStyles;

  node.cssStyles = classNode.styles || '';

  const styles = classNode.styles?.join(';') || nodeStyles || '';

  if (!node.cssStyles) {
    node.cssStyles = styles.replaceAll('!important', '').split(';');
  }

  const hasMembers = classNode.members.length > 0;
  const hasMethods = classNode.methods.length > 0;
  const renderExtraBox = !hasMembers && !hasMethods && !config.class?.hideEmptyMembersBox;
  const hasCompartments = hasMembers || hasMethods || renderExtraBox;

  const explicitWidth =
    typeof node.width === 'number' && Number.isFinite(node.width) && node.width > 0
      ? node.width
      : 0;
  const explicitHeight =
    typeof node.height === 'number' && Number.isFinite(node.height) && node.height > 0
      ? node.height
      : 0;

  // Symmetric horizontal sizing: true content width = max(annotations, label, members, methods),
  // with equal PADDING on both left and right sides.
  const contentWidth = Math.max(explicitWidth, layout.contentWidth);
  const rectW = contentWidth + 2 * PADDING;
  const rectX = -rectW / 2;
  const contentLeftX = -contentWidth / 2;

  // Exact top-down compartment layout relative to top border (0), ensuring strict >= GAP
  // separation between every text block and every divider line regardless of font/CJK/line count.
  const headerGap = layout.annotationHeight > 0 && layout.labelHeight > 0 ? layout.textPadding : 0;
  const headerHeight = layout.annotationHeight + headerGap + layout.labelHeight;
  const emptyCompartmentHeight = Math.max(GAP * 1.5, 12);

  let annoYRel = PADDING;
  let labelYRel = PADDING + layout.annotationHeight + headerGap;
  let firstLineYRel = 0;
  let membersYRel = 0;
  let secondLineYRel = 0;
  let methodsYRel = 0;
  let naturalHeight: number;

  if (!hasCompartments) {
    naturalHeight = PADDING + headerHeight + PADDING;
  } else {
    firstLineYRel = PADDING + headerHeight + GAP;
    if (hasMembers) {
      membersYRel = firstLineYRel + GAP;
      secondLineYRel = membersYRel + layout.membersHeight + GAP;
    } else {
      membersYRel = firstLineYRel;
      secondLineYRel = firstLineYRel + emptyCompartmentHeight;
    }
    if (hasMethods) {
      methodsYRel = secondLineYRel + GAP;
      naturalHeight = methodsYRel + layout.methodsHeight + PADDING;
    } else {
      methodsYRel = secondLineYRel;
      naturalHeight = secondLineYRel + emptyCompartmentHeight;
    }
  }

  const rectH = Math.max(explicitHeight > 0 ? explicitHeight + 2 * PADDING : 0, naturalHeight);
  const rectY = -rectH / 2;

  if (!hasCompartments && rectH > naturalHeight) {
    const extraY = (rectH - naturalHeight) / 2;
    annoYRel += extraY;
    labelYRel += extraY;
  }

  // Setup roughjs using the actual SVGElement node so roughjs binds its ownerDocument cleanly.
  const rc = rough.svg(shapeSvg.node() as unknown as SVGSVGElement);
  const options = userNodeOverrides(node, {});

  if (node.look !== 'handDrawn') {
    options.roughness = 0;
    options.fillStyle = 'solid';
  }

  // Create and center outer rectangle at (-rectW/2, -rectH/2).
  const roughRect = rc.rectangle(rectX, rectY, rectW, rectH, options);
  const rect = shapeSvg.insert(() => roughRect, ':first-child');
  rect.attr('class', 'basic label-container outer-path');

  // Position all four text groups directly from exact analytical bounds (zero getBBox/getComputedStyle).
  shapeSvg
    .select('.annotation-group')
    .attr('transform', `translate(${-layout.annotationWidth / 2}, ${rectY + annoYRel})`);
  shapeSvg
    .select('.label-group')
    .attr('transform', `translate(${-layout.labelWidth / 2}, ${rectY + labelYRel})`);
  shapeSvg
    .select('.members-group')
    .attr('transform', `translate(${contentLeftX}, ${rectY + membersYRel})`);
  shapeSvg
    .select('.methods-group')
    .attr('transform', `translate(${contentLeftX}, ${rectY + methodsYRel})`);

  // For plain rects (roughness: 0), bounds equal [rectX, rectX + rectW] x [rectY, rectY + rectH]
  // analytically; only hand-drawn roughjs strokes need a batched getBBox() read.
  const rectBBox =
    node.look === 'handDrawn'
      ? await fastdom.measure(() => rect.node()!.getBBox())
      : { x: rectX, y: rectY, width: rectW, height: rectH };

  // Render divider lines.
  // Line y-values are offset by 0.001 so gradient stroke can apply.
  // If y-values are the same then the height of the bounding box is zero and it doesn't work.
  if (hasCompartments) {
    const dividerClass = `divider${node.look === 'neo' && !useGradient ? ' neo-line' : ''}`;

    // First divider (under header)
    const firstLineY = rectY + firstLineYRel;
    const roughFirstLine = rc.line(
      rectBBox.x,
      firstLineY,
      rectBBox.x + rectBBox.width,
      firstLineY + 0.001,
      options
    );
    shapeSvg
      .insert(() => roughFirstLine)
      .attr('class', dividerClass)
      .attr('style', styles);

    // Second divider (under members)
    const secondLineY = rectY + secondLineYRel;
    const roughSecondLine = rc.line(
      rectBBox.x,
      secondLineY,
      rectBBox.x + rectBBox.width,
      secondLineY + 0.001,
      options
    );
    shapeSvg
      .insert(() => roughSecondLine)
      .attr('class', dividerClass)
      .attr('style', styles);
  }

  /// Apply styles ///
  if (classNode.look !== 'handDrawn') {
    shapeSvg.selectAll('path').attr('style', styles);
  }
  // Apply other styles like stroke-width and stroke-dasharray to border (not background of shape)
  rect.select(':nth-child(2)').attr('style', styles);
  // Divider lines
  shapeSvg.selectAll('.divider').select('path').attr('style', styles);
  // Text elements
  if (node.labelStyle) {
    shapeSvg.selectAll('span').attr('style', node.labelStyle);
  } else {
    shapeSvg.selectAll('span').attr('style', styles);
  }
  // SVG text uses fill not color
  if (!useHtmlLabels) {
    // We just want to apply color to the text
    const colorRegex = RegExp(/color\s*:\s*([^;]*)/);
    const match = colorRegex.exec(styles);
    if (match) {
      const colorStyle = match[0].replace('color', 'fill');
      shapeSvg.selectAll('tspan').attr('style', colorStyle);
    } else if (labelStyles) {
      const match = colorRegex.exec(labelStyles);
      if (match) {
        const colorStyle = match[0].replace('color', 'fill');
        shapeSvg.selectAll('tspan').attr('style', colorStyle);
      }
    }
  }

  if (node.look === 'handDrawn') {
    node.width = rectBBox.width;
    node.height = rectBBox.height;
    clearNodeBoundsKnown(node);
  } else {
    updateNodeBounds(node, rect, { width: rectBBox.width, height: rectBBox.height });
  }
  node.intersect = function (point) {
    return intersect.rect(node, point);
  };

  return shapeSvg;
}
