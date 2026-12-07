import { getConfig } from '../../../diagram-api/diagramAPI.js';
import { getEffectiveHtmlLabels } from '../../../config.js';
import { log } from '../../../logger.js';
import { select } from 'd3';
import rough from 'roughjs';
import { createText } from '../../createText.ts';
import intersectRect from '../intersect/intersect-rect.js';
import { styles2String, userNodeOverrides } from '../shapes/handDrawnShapeStyles.js';
import { stampColorSlot } from '../../../diagrams/common/colorThemeGate.js';

/**
 * Swimlane cluster shape (lane). Extracted from the shared clusters.js so the
 * swimlane-specific rendering lives on its own; registered in the clusters.js
 * shape dispatch table. Supports LR/TB and the handdrawn (rough) look.
 */
export const swimlane = async (parent, node, { variant = 'swimlane' } = {}) => {
  const isPool = variant === 'pool';
  const groupClass = isPool ? 'pool swimlane' : 'swimlane';
  const labelClass = isPool ? 'pool-label swimlane-label' : 'swimlane-label';
  const titleClass = isPool ? 'pool-title swimlane-title' : 'swimlane-title';
  const bodyClass = isPool ? 'pool-body swimlane-body' : 'swimlane-body';
  const siteConfig = getConfig();
  const { theme, themeVariables, handDrawnSeed } = siteConfig;
  const { clusterBkg, clusterBorder, borderColorArray } = themeVariables;
  const laneStroke = clusterBorder;

  const { labelStyles, nodeStyles, borderStyles, backgroundStyles } = styles2String(node);

  // Add outer g element
  const shapeSvg = parent
    .insert('g')
    .attr('class', 'cluster ' + groupClass + ' ' + (node.cssClasses || ''))
    .attr('id', node.domId ?? node.id)
    .attr('data-id', node.id)
    .attr('data-et', 'cluster')
    .attr('data-look', node.look);

  // Per-lane colour slot; a no-op unless the theme carries a palette. The matching
  // `[data-color-id]` rules come from the flowchart stylesheet, which swimlanes reuses.
  stampColorSlot(shapeSvg, node.colorIndex, theme, borderColorArray);

  const useHtmlLabels = getEffectiveHtmlLabels(siteConfig);

  // Determine if this is a horizontal-flow layout (LR: title on left; RL: title on right, rotated)
  const dir = typeof node.direction === 'string' ? node.direction.toUpperCase() : '';
  const isLR = dir === 'LR';
  const isRL = dir === 'RL';
  const isHorizontal = isLR || isRL;

  // Create the label and insert it after the rects
  const labelEl = shapeSvg.insert('g').attr('class', 'cluster-label ' + labelClass);

  const padding = node.padding ?? 0;

  // Wrap along the title's rendered axis (vertical lane height in LR/RL, horizontal lane width in TB/BT)
  // with enough inset so characters never touch lane dividers and TB/BT lanes do not widen past `node.width`.
  const titleAxisLength = isHorizontal ? node.height : node.width;
  const wrapPad = isHorizontal ? 16 : Math.max(16, padding);
  const titleWrapWidth =
    Number.isFinite(titleAxisLength) && titleAxisLength > wrapPad + 40
      ? titleAxisLength - wrapPad
      : node.width;

  const text = await createText(labelEl, node.label, {
    style: node.labelStyle,
    useHtmlLabels,
    isNode: true,
    width: titleWrapWidth,
  });

  // Get the size of the label
  let bbox = text.getBBox();

  if (useHtmlLabels) {
    const div = text.children[0];
    const dv = select(text);
    bbox = div.getBoundingClientRect();
    dv.attr('width', bbox.width);
    dv.attr('height', bbox.height);
  }

  // In LR/RL mode, `bbox.width` lies along the vertical axis after ±90° rotation, so never widen
  // horizontal `width` with it.
  const width =
    !isHorizontal && node.width <= bbox.width + padding ? bbox.width + padding : node.width;
  if (!isHorizontal && node.width <= bbox.width + padding) {
    node.diff = (width - node.width) / 2 - padding;
  } else {
    node.diff = -padding;
  }

  const height = node.height;
  const laneTop = node.y - height / 2;
  const laneBottom = node.y + height / 2;
  const laneLeft = node.x - width / 2;

  // Top of the content area across all lanes, computed in the swimlanes
  // layout write-back. This is the Y of the highest node in the pool.
  const contentTop =
    node.swimlaneContentTop !== undefined ? node.swimlaneContentTop : laneTop + height / 3;

  // Title band sizing - for LR, title is on the left; for RL, on the right; for TB/BT, on top.
  //
  // NOTE: For single-line TB headers we keep 0 vertical padding for fixture parity;
  // multi-line TB/BT headers and LR/RL headers use 4px breathing room.
  const titlePaddingY = isHorizontal ? 4 : bbox.height > 25 ? 4 : 0;
  const layoutTitleBandHeight =
    !isHorizontal &&
    typeof node.swimlaneTitleBandHeight === 'number' &&
    Number.isFinite(node.swimlaneTitleBandHeight)
      ? node.swimlaneTitleBandHeight
      : 0;
  const desiredTitleSize = Math.max(bbox.height + 2 * titlePaddingY, layoutTitleBandHeight);
  const viewportOffsetX = (bbox.x ?? 0) - (bbox.left ?? 0);
  const viewportOffsetY = (bbox.y ?? 0) - (bbox.top ?? 0);

  let titleRect;
  let bodyRect;

  if (isHorizontal) {
    // LR/RL layout: title band is a vertical strip on the left (LR) or right (RL),
    // matching lrTransform's mirrored groupTitleRect.
    const reservedBandWidth =
      node.groupTitleRect &&
      Number.isFinite(node.groupTitleRect.right) &&
      Number.isFinite(node.groupTitleRect.left)
        ? Math.max(0, node.groupTitleRect.right - node.groupTitleRect.left)
        : 0;
    const titleWidth = Math.max(
      desiredTitleSize,
      bbox.height + 2 * titlePaddingY,
      reservedBandWidth
    );
    const bodyWidth = Math.max(0, width - titleWidth);
    const titleX = isRL ? laneLeft + bodyWidth : laneLeft;
    const bodyX = isRL ? laneLeft : laneLeft + titleWidth;

    if (node.look === 'handDrawn') {
      // @ts-ignore TODO: Fix rough typings
      const rc = rough.svg(shapeSvg);
      const titleOptions = userNodeOverrides(node, {
        roughness: 0.7,
        fill: clusterBkg,
        stroke: laneStroke,
        // fillWeight: 3,
        seed: handDrawnSeed,
      });
      const bodyOptions = userNodeOverrides(node, {
        roughness: 0.7,
        fill: 'none',
        stroke: laneStroke,
        seed: handDrawnSeed,
      });

      const roughTitle = rc.rectangle(titleX, laneTop, titleWidth, height, titleOptions);
      // Same classes as the classic look, so CSS can tell the two halves apart.
      titleRect = shapeSvg.insert(() => roughTitle, ':first-child').attr('class', titleClass);
      const roughBody = rc.rectangle(bodyX, laneTop, bodyWidth, height, bodyOptions);
      bodyRect = shapeSvg.insert(() => roughBody, ':first-child').attr('class', bodyClass);

      titleRect.select('path:nth-child(2)').attr('style', borderStyles.join(';'));
      titleRect.select('path').attr('style', backgroundStyles.join(';').replace('fill', 'stroke'));
    } else {
      titleRect = shapeSvg.insert('rect', ':first-child');
      bodyRect = shapeSvg.insert('rect', ':first-child');

      titleRect
        .attr('class', titleClass)
        .attr('style', nodeStyles)
        .attr('x', titleX)
        .attr('y', laneTop)
        .attr('width', titleWidth)
        .attr('height', height)
        .attr('fill', clusterBkg)
        .attr('stroke', laneStroke);

      bodyRect
        .attr('class', bodyClass)
        .attr('style', nodeStyles)
        .attr('x', bodyX)
        .attr('y', laneTop)
        .attr('width', bodyWidth)
        .attr('height', height)
        .attr('fill', 'none')
        .attr('stroke', laneStroke);
    }

    // Position the label: center it within the vertical title band and rotate (-90° on left, +90° on right)
    const labelCenterX = titleX + titleWidth / 2;
    const labelCenterY = node.y;
    const labelRotate = isRL ? 90 : -90;
    labelEl.attr(
      'transform',
      `translate(${labelCenterX}, ${labelCenterY}) rotate(${labelRotate}) translate(${-bbox.width / 2 - viewportOffsetX}, ${-bbox.height / 2 - viewportOffsetY})`
    );
  } else {
    // TB layout (default): title band is a horizontal strip on top
    const headerMaxHeight = Math.max(0, contentTop - laneTop);
    const titleHeight = Math.min(desiredTitleSize, headerMaxHeight);

    // The lane body should visually start exactly where the title band ends
    // so that their borders touch. The vertical gap between the title text
    // and the first row of nodes is then controlled purely by the
    // headerMaxHeight/titleHeight relationship (and thus by titlePaddingY).
    const bodyY = laneTop + titleHeight;
    const contentHeight = Math.max(0, laneBottom - bodyY);

    const x = node.x - width / 2;

    if (node.look === 'handDrawn') {
      // @ts-ignore TODO: Fix rough typings
      const rc = rough.svg(shapeSvg);
      const titleOptions = userNodeOverrides(node, {
        roughness: 0.7,
        fill: clusterBkg,
        stroke: laneStroke,
        fillWeight: 3,
        seed: handDrawnSeed,
      });
      const bodyOptions = userNodeOverrides(node, {
        roughness: 0.7,
        fill: 'none',
        stroke: laneStroke,
        seed: handDrawnSeed,
      });

      const roughTitle = rc.rectangle(x, laneTop, width, titleHeight, titleOptions);
      titleRect = shapeSvg.insert(() => roughTitle, ':first-child').attr('class', titleClass);
      const roughBody = rc.rectangle(x, bodyY, width, contentHeight, bodyOptions);
      bodyRect = shapeSvg.insert(() => roughBody, ':first-child').attr('class', bodyClass);

      titleRect.select('path:nth-child(2)').attr('style', borderStyles.join(';'));
      titleRect.select('path').attr('style', backgroundStyles.join(';').replace('fill', 'stroke'));
    } else {
      titleRect = shapeSvg.insert('rect', ':first-child');
      bodyRect = shapeSvg.insert('rect', ':first-child');

      titleRect
        .attr('class', titleClass)
        .attr('style', nodeStyles)
        .attr('x', x)
        .attr('y', laneTop)
        .attr('width', width)
        .attr('height', titleHeight)
        .attr('fill', clusterBkg)
        .attr('stroke', laneStroke);

      bodyRect
        .attr('class', bodyClass)
        .attr('style', nodeStyles)
        .attr('x', x)
        .attr('y', bodyY)
        .attr('width', width)
        .attr('height', contentHeight)
        .attr('fill', 'none')
        .attr('stroke', laneStroke);
    }

    // Place the label centered within the title band
    const labelX = node.x - bbox.width / 2 - viewportOffsetX;
    const labelY = laneTop + (titleHeight - bbox.height) / 2 - viewportOffsetY;
    labelEl.attr('transform', `translate(${labelX}, ${labelY})`);
  }

  log.trace('Swimlane data ', node, JSON.stringify(node));

  if (labelStyles) {
    const span = labelEl.select('span');
    if (span) {
      span.attr('style', labelStyles);
    }
  }

  node.offsetX = 0;
  node.width = width;
  node.height = height;
  // Used by layout engine to position subgraph in parent
  node.offsetY = bbox.height - padding / 2;

  node.intersect = function (point) {
    return intersectRect(node, point);
  };

  return { cluster: shapeSvg, labelBBox: bbox };
};
