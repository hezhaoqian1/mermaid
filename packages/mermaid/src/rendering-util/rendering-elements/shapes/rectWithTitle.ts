import type { Node } from '../../types.js';
import { select } from 'd3';
import { updateNodeBounds } from './util.js';
import createLabel from '../createLabel.js';
import intersect from '../intersect/index.js';
import { styles2String, userNodeOverrides } from './handDrawnShapeStyles.js';
import rough from 'roughjs';
import { getConfig } from '../../../diagram-api/diagramAPI.js';
import { createRoundedRectPathD } from './roundedRectPath.js';
import { log } from '../../../logger.js';
import type { D3Selection } from '../../../types.js';
import { getEffectiveHtmlLabels } from '../../../config.js';
import fastdom from '../../fastdom.js';

const toNonNegativeFinite = (value: number): number =>
  Number.isFinite(value) && value > 0 ? value : 0;

export async function rectWithTitle<T extends SVGGraphicsElement>(
  parent: D3Selection<T>,
  node: Node
) {
  const { labelStyles, nodeStyles } = styles2String(node);
  node.labelStyle = labelStyles;
  let classes;
  if (!node.cssClasses) {
    classes = 'node default';
  } else {
    classes = 'node ' + node.cssClasses;
  }

  // Add outer g element
  const shapeSvg = parent
    // @ts-ignore - d3 typings are not correct
    .insert('g')
    .attr('class', classes)
    .attr('id', node.domId || node.id);

  // Create the title label and insert it after the rect
  const g = shapeSvg.insert('g');

  const label = shapeSvg.insert('g').attr('class', 'label').attr('style', nodeStyles);

  const description = node.description;

  const title = node.label;

  const useHtmlLabels = getEffectiveHtmlLabels(getConfig());
  const text = await createLabel(label, title, node.labelStyle, true, true);
  log.info('Text 2', description);
  const textRows = description || [];
  const descr = await createLabel(
    label,
    Array.isArray(textRows) ? textRows.join('<br/>') : textRows,
    node.labelStyle,
    true,
    true
  );

  if (useHtmlLabels) {
    const titleDiv = text.children[0] as HTMLElement | undefined;
    if (titleDiv) {
      titleDiv.style.textAlign = 'center';
    }
  } else {
    const titleTextSel = select(text);
    titleTextSel.attr('text-anchor', 'middle');
    titleTextSel.selectAll('tspan.text-outer-tspan').attr('text-anchor', 'middle');
  }

  const { titleBox, descrBox } = await fastdom.measure(() => {
    if (useHtmlLabels) {
      const titleDiv = text.children[0] as HTMLElement | undefined;
      const descrDiv = descr.children[0] as HTMLElement | undefined;
      const titleMeasured = titleDiv ? titleDiv.getBoundingClientRect() : text.getBBox();
      const descrMeasured = descrDiv ? descrDiv.getBoundingClientRect() : descr.getBBox();
      return {
        titleBox: {
          x: 0,
          y: 0,
          width: toNonNegativeFinite(titleMeasured.width),
          height: toNonNegativeFinite(titleMeasured.height),
        },
        descrBox: {
          x: 0,
          y: 0,
          width: toNonNegativeFinite(descrMeasured.width),
          height: toNonNegativeFinite(descrMeasured.height),
        },
      };
    }
    const titleMeasured = text.getBBox();
    const descrMeasured = descr.getBBox();
    return {
      titleBox: {
        x: Number.isFinite(titleMeasured.x) ? titleMeasured.x : 0,
        y: Number.isFinite(titleMeasured.y) ? titleMeasured.y : 0,
        width: toNonNegativeFinite(titleMeasured.width),
        height: toNonNegativeFinite(titleMeasured.height),
      },
      descrBox: {
        x: Number.isFinite(descrMeasured.x) ? descrMeasured.x : 0,
        y: Number.isFinite(descrMeasured.y) ? descrMeasured.y : 0,
        width: toNonNegativeFinite(descrMeasured.width),
        height: toNonNegativeFinite(descrMeasured.height),
      },
    };
  });

  if (useHtmlLabels) {
    select(text).attr('width', titleBox.width).attr('height', titleBox.height);
    select(descr).attr('width', descrBox.width).attr('height', descrBox.height);
  }

  const basePadding = Number.isFinite(node.padding) ? (node.padding ?? 0) : 0;
  const padX = Math.max(basePadding, 16);
  const padY = Math.max(basePadding, 12);
  const dividerGap = 6;
  const contentWidth = Math.max(titleBox.width, descrBox.width);
  const totalWidth = contentWidth + padX;
  const totalHeight = titleBox.height + dividerGap * 2 + descrBox.height + padY;
  const x = -totalWidth / 2;
  const y = -totalHeight / 2;
  const dividerY = y + padY / 2 + titleBox.height + dividerGap;

  select(text).attr(
    'transform',
    `translate(${-titleBox.width / 2 - titleBox.x}, ${y + padY / 2 - titleBox.y})`
  );
  select(descr).attr(
    'transform',
    `translate(${-descrBox.width / 2 - descrBox.x}, ${dividerY + dividerGap - descrBox.y})`
  );
  label.attr('transform', 'translate(0, 0)');

  let rect;
  let innerLine;
  if (node.look === 'handDrawn') {
    // @ts-ignore No typings for rough
    const rc = rough.svg(shapeSvg);
    const options = userNodeOverrides(node, {});
    const roughNode = rc.path(
      createRoundedRectPathD(x, y, totalWidth, totalHeight, node.rx || 0),
      options
    );

    const roughLine = rc.line(x, dividerY, x + totalWidth, dividerY, options);

    innerLine = shapeSvg.insert(() => {
      log.debug('Rough node insert CXC', roughNode);
      return roughLine;
    }, ':first-child');
    rect = shapeSvg.insert(() => {
      log.debug('Rough node insert CXC', roughNode);
      return roughNode;
    }, ':first-child');
  } else {
    rect = g.insert('rect', ':first-child');
    innerLine = g.insert('line');
    rect
      .attr('class', 'outer title-state')
      .attr('style', nodeStyles)
      .attr('x', x)
      .attr('y', y)
      .attr('width', totalWidth)
      .attr('height', totalHeight);

    innerLine
      .attr('class', 'divider')
      .attr('x1', x)
      .attr('x2', x + totalWidth)
      .attr('y1', dividerY)
      .attr('y2', dividerY);
  }
  updateNodeBounds(
    node,
    rect,
    node.look === 'handDrawn' ? undefined : { width: totalWidth, height: totalHeight }
  );

  node.intersect = function (point) {
    return intersect.rect(node, point);
  };

  return shapeSvg;
}
