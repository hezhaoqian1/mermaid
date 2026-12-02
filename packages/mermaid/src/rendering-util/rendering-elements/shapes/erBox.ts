import { updateNodeBounds, getNodeClasses } from './util.js';
import { clearNodeBoundsKnown } from './knownBounds.js';
import intersect from '../intersect/index.js';
import type { Node } from '../../types.js';
import { userNodeOverrides, styles2String } from './handDrawnShapeStyles.js';
import rough from 'roughjs';
import { drawRect } from './drawRect.js';
import { getConfig } from '../../../config.js';
import type { EntityNode } from '../../../diagrams/er/erTypes.js';
import { createText } from '../../createText.js';
import { evaluate, parseGenericTypes } from '../../../diagrams/common/common.js';
import fastdom from '../../fastdom.js';
import { select } from 'd3';
import { calculateTextWidth } from '../../../utils.js';
import type { MermaidConfig } from '../../../config.type.js';
import type { D3Selection } from '../../../types.js';

const COLOR_THEMES = new Set(['redux-color', 'redux-dark-color']);
const REDUX_THEMES = new Set(['redux', 'redux-dark', 'redux-color', 'redux-dark-color']);

// Cap long ER attribute comments so verbose CJK/English descriptions wrap cleanly
// instead of inflating entities into 700px+ wide single-line banners, while short comments stay single-line.
const ER_COMMENT_WRAP_WIDTH = 240;

interface MeasuredCellBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface PendingErText {
  label: D3Selection<SVGGElement>;
  textEl: SVGGraphicsElement;
  useHtmlLabels: boolean;
}

interface PendingErRow {
  typeCell: PendingErText;
  nameCell: PendingErText;
  keysCell: PendingErText;
  commentCell: PendingErText;
}

const toNonNegativeFinite = (value: number): number =>
  Number.isFinite(value) && value > 0 ? value : 0;

/**
 * Convert tilde generics (`Map~String,List~User~~`) and HTML-escape ONLY the
 * `<` / `>` brackets introduced by tilde conversion, preserving authored HTML
 * markup (`<br/>`, inline formatting, or untrusted tags for DOMPurify to strip).
 */
function formatErGenerics(labelText: string): string {
  if (!labelText.includes('~')) {
    return labelText;
  }
  const parsedGeneric = parseGenericTypes(labelText);
  if (parsedGeneric === labelText) {
    return labelText;
  }
  const origChars = [...labelText];
  const parsedChars = [...parsedGeneric];
  const out: string[] = [];
  for (const [i, ch] of parsedChars.entries()) {
    if (origChars[i] === '~' && ch === '<') {
      out.push('&lt;');
    } else if (origChars[i] === '~' && ch === '>') {
      out.push('&gt;');
    } else {
      out.push(ch);
    }
  }
  return out.join('');
}

export async function erBox<T extends SVGGraphicsElement>(parent: D3Selection<T>, node: Node) {
  // Treat node as entityNode for certain entityNode checks
  const entityNode = node as unknown as EntityNode;
  if (entityNode.alias) {
    node.label = entityNode.alias;
  }
  const { theme, themeVariables } = getConfig();
  const { rowEven, rowOdd, nodeBorder, borderColorArray } = themeVariables;

  // Background shapes are drawn to fill in the background color and cover up the ER diagram edge markers.
  // Draw background shape once.
  if (node.look === 'handDrawn') {
    const { themeVariables } = getConfig();
    const { background } = themeVariables;
    const backgroundNode = {
      ...node,
      id: node.id + '-background',
      domId: (node.domId || node.id) + '-background',
      look: 'default',
      cssStyles: ['stroke: none', `fill: ${background}`],
    };
    await erBox(parent, backgroundNode);
  }

  const config = getConfig();
  const useHtmlLabels = evaluate(config.htmlLabels);
  node.useHtmlLabels = config.htmlLabels;
  let PADDING =
    typeof config.er?.diagramPadding === 'number' &&
    Number.isFinite(config.er.diagramPadding) &&
    config.er.diagramPadding >= 0
      ? config.er.diagramPadding
      : 10;
  let TEXT_PADDING =
    typeof config.er?.entityPadding === 'number' &&
    Number.isFinite(config.er.entityPadding) &&
    config.er.entityPadding >= 0
      ? config.er.entityPadding
      : 6;

  const { cssStyles } = node;
  const { labelStyles, nodeStyles } = styles2String(node);
  const attributes = Array.isArray(entityNode.attributes) ? entityNode.attributes : [];

  // Draw rect if no attributes are found
  if (attributes.length === 0 && node.label) {
    const options = {
      rx: 0,
      ry: 0,
      labelPaddingX: PADDING,
      labelPaddingY: PADDING * 1.5,
      classes: '',
    };
    const minEntityWidth =
      typeof config.er?.minEntityWidth === 'number' &&
      Number.isFinite(config.er.minEntityWidth) &&
      config.er.minEntityWidth >= 0
        ? config.er.minEntityWidth
        : 100;
    // Set minimum width
    if (calculateTextWidth(node.label, config) + options.labelPaddingX * 2 < minEntityWidth) {
      node.width = minEntityWidth;
    }
    const shapeSvg = await drawRect(parent, node, options);
    if (theme != null && COLOR_THEMES.has(theme) && borderColorArray?.length) {
      const colorIndex = entityNode.colorIndex ?? 0;
      shapeSvg.attr('data-color-id', `color-${colorIndex % borderColorArray.length}`);
    }

    // Center single-line and wrapped multi-line SVG labels cleanly inside the entity rect
    if (!useHtmlLabels) {
      const labelGroup = shapeSvg.select<SVGGElement>('g.label');
      const textElement = shapeSvg.select<SVGTextElement>('text');
      const textNode = textElement.node();
      if (textNode) {
        textElement.attr('text-anchor', 'middle');
        textElement.selectAll('tspan.text-outer-tspan').attr('text-anchor', 'middle');
        if (typeof textNode.getBBox === 'function') {
          const bbox = await fastdom.measure(() => textNode.getBBox());
          const bboxX = Number.isFinite(bbox.x) ? bbox.x : 0;
          const bboxW = toNonNegativeFinite(bbox.width);
          const bboxY = Number.isFinite(bbox.y) ? bbox.y : 0;
          const bboxH = toNonNegativeFinite(bbox.height);
          if (!labelGroup.empty()) {
            labelGroup.attr('transform', `translate(0, ${-bboxH / 2 - bboxY})`);
          }
          textElement.attr('transform', `translate(${-(bboxX + bboxW / 2)}, 0)`);
        }
      }
    }
    return shapeSvg;
  }

  if (!useHtmlLabels) {
    PADDING *= 1.25;
    TEXT_PADDING *= 1.25;
  }

  let cssClasses = getNodeClasses(node);
  if (!cssClasses) {
    cssClasses = 'node default';
  }

  const shapeSvg = parent
    // @ts-ignore Ignore .insert on SVGAElement
    .insert('g')
    .attr('class', cssClasses)
    .attr('id', node.domId || node.id);

  const commentWrapWidth =
    config.markdownAutoWrap === false ? Number.POSITIVE_INFINITY : ER_COMMENT_WRAP_WIDTH;

  // Phase 1a: Synchronously insert all <g class="label ..."> wrappers in canonical DOM order
  // (header first, then row-by-row type/name/keys/comment) before any await so concurrent
  // createText calls collapse htmlLabels: true fastdom.measure flushes from O(R) into O(1).
  const nameGroup = createErLabelGroup(shapeSvg, ['name'], labelStyles);
  const rowGroups = attributes.map(() => ({
    typeGroup: createErLabelGroup(shapeSvg, ['attribute-type'], labelStyles),
    nameGroup: createErLabelGroup(shapeSvg, ['attribute-name'], labelStyles),
    keysGroup: createErLabelGroup(shapeSvg, ['attribute-keys'], labelStyles),
    commentGroup: createErLabelGroup(shapeSvg, ['attribute-comment'], labelStyles),
  }));

  // Phase 1b: Populate all label elements concurrently before measuring in a single batch.
  const [namePending, pendingRows] = await Promise.all([
    populateErText(nameGroup, node.label ?? '', config, {
      style: labelStyles,
      center: true,
      wrapWidth: Number.POSITIVE_INFINITY,
      useHtmlLabels,
    }),
    Promise.all(
      attributes.map(async (attribute, i): Promise<PendingErRow> => {
        const groups = rowGroups[i];
        const [typeCell, nameCell, keysCell, commentCell] = await Promise.all([
          populateErText(groups.typeGroup, attribute.type ?? '', config, {
            style: labelStyles,
            center: false,
            wrapWidth: Number.POSITIVE_INFINITY,
            useHtmlLabels,
          }),
          populateErText(groups.nameGroup, attribute.name ?? '', config, {
            style: labelStyles,
            center: false,
            wrapWidth: Number.POSITIVE_INFINITY,
            useHtmlLabels,
          }),
          populateErText(groups.keysGroup, (attribute.keys ?? []).join(), config, {
            style: labelStyles,
            center: false,
            wrapWidth: Number.POSITIVE_INFINITY,
            useHtmlLabels,
          }),
          populateErText(groups.commentGroup, attribute.comment ?? '', config, {
            style: labelStyles,
            center: false,
            wrapWidth: commentWrapWidth,
            useHtmlLabels,
          }),
        ]);
        return { typeCell, nameCell, keysCell, commentCell };
      })
    ),
  ]);

  // Phase 2: Batch all DOM geometry reads in a single fastdom.measure pass.
  const measured = await fastdom.measure(() => ({
    nameBox: measurePendingText(namePending),
    rows: pendingRows.map((row) => ({
      typeBox: measurePendingText(row.typeCell),
      nameBox: measurePendingText(row.nameCell),
      keysBox: measurePendingText(row.keysCell),
      commentBox: measurePendingText(row.commentCell),
    })),
  }));

  // Apply foreignObject dimensions after all reads complete (write phase).
  if (useHtmlLabels) {
    applyHtmlTextDimensions(namePending, measured.nameBox);
    for (const [i, row] of pendingRows.entries()) {
      const m = measured.rows[i];
      applyHtmlTextDimensions(row.typeCell, m.typeBox);
      applyHtmlTextDimensions(row.nameCell, m.nameBox);
      applyHtmlTextDimensions(row.keysCell, m.keysBox);
      applyHtmlTextDimensions(row.commentCell, m.commentBox);
    }
  }

  const nameBox = measured.nameBox;
  const nameHeight = nameBox.height + TEXT_PADDING;
  let yOffset = 0;
  const rows: { yOffset: number; rowHeight: number }[] = [];
  let maxTypeWidth = 0;
  let maxNameWidth = 0;
  let maxKeysWidth = 0;
  let maxCommentWidth = 0;
  let keysPresent = true;
  let commentPresent = true;

  for (const m of measured.rows) {
    maxTypeWidth = Math.max(maxTypeWidth, m.typeBox.width + PADDING);
    maxNameWidth = Math.max(maxNameWidth, m.nameBox.width + PADDING);
    maxKeysWidth = Math.max(maxKeysWidth, m.keysBox.width + PADDING);
    maxCommentWidth = Math.max(maxCommentWidth, m.commentBox.width + PADDING);

    const rowHeight =
      Math.max(m.typeBox.height, m.nameBox.height, m.keysBox.height, m.commentBox.height) +
      TEXT_PADDING;
    rows.push({ yOffset, rowHeight });
    yOffset += rowHeight;
  }

  let totalWidthSections = 4;
  if (maxKeysWidth <= PADDING) {
    keysPresent = false;
    maxKeysWidth = 0;
    totalWidthSections--;
  }
  if (maxCommentWidth <= PADDING) {
    commentPresent = false;
    maxCommentWidth = 0;
    totalWidthSections--;
  }

  // Add extra padding to attribute components when the entity title is wider than all columns combined
  const headerMinWidth = nameBox.width + PADDING * 2;
  const colsWidth = maxTypeWidth + maxNameWidth + maxKeysWidth + maxCommentWidth;
  if (headerMinWidth > colsWidth && totalWidthSections > 0) {
    const difference = headerMinWidth - colsWidth;
    maxTypeWidth += difference / totalWidthSections;
    maxNameWidth += difference / totalWidthSections;
    if (maxKeysWidth > 0) {
      maxKeysWidth += difference / totalWidthSections;
    }
    if (maxCommentWidth > 0) {
      maxCommentWidth += difference / totalWidthSections;
    }
  }

  const maxWidth = maxTypeWidth + maxNameWidth + maxKeysWidth + maxCommentWidth;

  // @ts-ignore TODO: Fix rough typings
  const rc = rough.svg(shapeSvg);
  const options = userNodeOverrides(node, {});

  if (node.look !== 'handDrawn') {
    options.roughness = 0;
    options.fillStyle = 'solid';
  }

  const totalRowsHeight = rows.reduce((sum, row) => sum + row.rowHeight, 0);
  const explicitW = typeof node?.width === 'number' && Number.isFinite(node.width) ? node.width : 0;
  const explicitH =
    typeof node?.height === 'number' && Number.isFinite(node.height) ? node.height : 0;
  const w = Math.max(headerMinWidth, explicitW, maxWidth);
  const h = Math.max(totalRowsHeight + nameHeight, explicitH);
  const x = -w / 2;
  const y = -h / 2;

  // Position every attribute cell directly via its stored group reference (avoids matching nested <g> descendants)
  for (const [i, row] of pendingRows.entries()) {
    const rowMeta = rows[i];
    const m = measured.rows[i];
    const baseRowY = y + nameHeight + rowMeta.yOffset + TEXT_PADDING / 2;
    positionCell(row.typeCell, m.typeBox, x + PADDING / 2, baseRowY, useHtmlLabels);
    positionCell(row.nameCell, m.nameBox, x + PADDING / 2 + maxTypeWidth, baseRowY, useHtmlLabels);
    positionCell(
      row.keysCell,
      m.keysBox,
      x + PADDING / 2 + maxTypeWidth + maxNameWidth,
      baseRowY,
      useHtmlLabels
    );
    positionCell(
      row.commentCell,
      m.commentBox,
      x + PADDING / 2 + maxTypeWidth + maxNameWidth + maxKeysWidth,
      baseRowY,
      useHtmlLabels
    );
  }

  // Center the entity name header cleanly in both HTML and SVG export modes
  const nameTranslateX = useHtmlLabels ? -nameBox.width / 2 : -(nameBox.x + nameBox.width / 2);
  const nameTranslateY = y + TEXT_PADDING / 2 - (useHtmlLabels ? 0 : nameBox.y);
  namePending.label.attr('transform', `translate(${nameTranslateX}, ${nameTranslateY})`);

  if (theme != null && COLOR_THEMES.has(theme) && borderColorArray?.length) {
    const colorIndex = entityNode.colorIndex ?? 0;
    shapeSvg.attr('data-color-id', `color-${colorIndex % borderColorArray.length}`);
  }
  // Draw outer rect
  const roughRect = rc.rectangle(x, y, w, h, options);
  const rect = shapeSvg
    .insert(() => roughRect, ':first-child')
    .attr('class', 'outer-path')
    .attr('style', (cssStyles ?? []).join(''));

  // Draw alternating row background rects
  for (const [i, row] of rows.entries()) {
    const contentRowIndex = i + 1; // Adjusted index to skip the header (name) row
    const isEven = contentRowIndex % 2 === 0 && row.yOffset !== 0;
    const rowRect = rc.rectangle(x, nameHeight + y + row.yOffset, w, row.rowHeight, {
      ...options,
      fill: isEven ? rowEven : rowOdd,
      stroke: nodeBorder,
    });
    shapeSvg
      .insert(() => rowRect, 'g.label')
      .attr('style', (cssStyles ?? []).join(''))
      .attr('class', `row-rect-${isEven ? 'even' : 'odd'}`);
  }

  // Draw divider lines (single horizontal header separator + vertical column dividers)
  if (rows.length > 0) {
    const thickness = 0.0001;

    // 1. Top horizontal divider separating header from attributes
    let points = lineToPolygon(x, nameHeight + y, w + x, nameHeight + y, thickness);
    let roughLine = rc.polygon(
      points.map((p) => [p.x, p.y]),
      options
    );
    shapeSvg.insert(() => roughLine).attr('class', 'divider');

    // 2. First vertical divider (type | name)
    points = lineToPolygon(maxTypeWidth + x, nameHeight + y, maxTypeWidth + x, h + y, thickness);
    roughLine = rc.polygon(
      points.map((p) => [p.x, p.y]),
      options
    );
    shapeSvg.insert(() => roughLine).attr('class', 'divider');

    // 3. Second vertical divider (name | keys)
    if (keysPresent) {
      const xCoord = maxTypeWidth + maxNameWidth + x;
      points = lineToPolygon(xCoord, nameHeight + y, xCoord, h + y, thickness);
      roughLine = rc.polygon(
        points.map((p) => [p.x, p.y]),
        options
      );
      shapeSvg.insert(() => roughLine).attr('class', 'divider');
    }

    // 4. Third vertical divider (keys | comment)
    if (commentPresent) {
      const xCoord = maxTypeWidth + maxNameWidth + maxKeysWidth + x;
      points = lineToPolygon(xCoord, nameHeight + y, xCoord, h + y, thickness);
      roughLine = rc.polygon(
        points.map((p) => [p.x, p.y]),
        options
      );
      shapeSvg.insert(() => roughLine).attr('class', 'divider');
    }
  }

  if (node.look === 'handDrawn') {
    updateNodeBounds(node, rect);
    clearNodeBoundsKnown(node);
  } else {
    updateNodeBounds(node, rect, { width: w, height: h });
  }

  if (nodeStyles && node.look !== 'handDrawn') {
    if (theme != null && REDUX_THEMES.has(theme)) {
      shapeSvg.selectAll('path').attr('style', nodeStyles);
    } else {
      const allStyle = nodeStyles.split(';');
      const strokeStyles = allStyle
        ?.filter((e) => e.includes('stroke'))
        ?.map((s) => `${s}`)
        .join('; ');
      shapeSvg.selectAll('path').attr('style', strokeStyles ?? '');
      shapeSvg.selectAll('.row-rect-even path').attr('style', nodeStyles);
    }
  }

  node.intersect = function (point) {
    return intersect.rect(node, point);
  };
  return shapeSvg;
}

function positionCell(
  cell: PendingErText,
  box: MeasuredCellBox,
  targetX: number,
  targetY: number,
  useHtmlLabels: boolean
): void {
  const tx = targetX - (useHtmlLabels ? 0 : box.x);
  const ty = targetY - (useHtmlLabels ? 0 : box.y);
  cell.label.attr('transform', `translate(${tx}, ${ty})`);
}

function measurePendingText(pending: PendingErText): MeasuredCellBox {
  if (pending.useHtmlLabels) {
    const div = pending.textEl.children[0] as HTMLElement | undefined;
    const rect = div
      ? div.getBoundingClientRect()
      : typeof pending.textEl.getBBox === 'function'
        ? pending.textEl.getBBox()
        : { width: 0, height: 0 };
    return {
      x: 0,
      y: 0,
      width: toNonNegativeFinite(rect.width),
      height: toNonNegativeFinite(rect.height),
    };
  }
  const bbox =
    typeof pending.textEl.getBBox === 'function'
      ? pending.textEl.getBBox()
      : { x: 0, y: 0, width: 0, height: 0 };
  return {
    x: Number.isFinite(bbox.x) ? bbox.x : 0,
    y: Number.isFinite(bbox.y) ? bbox.y : 0,
    width: toNonNegativeFinite(bbox.width),
    height: toNonNegativeFinite(bbox.height),
  };
}

function applyHtmlTextDimensions(pending: PendingErText, box: MeasuredCellBox): void {
  const dv = select(pending.textEl);
  dv.attr('width', box.width);
  dv.attr('height', box.height);
}

function createErLabelGroup<T extends SVGGraphicsElement>(
  shapeSvg: D3Selection<T>,
  classes: string[],
  style: string
): D3Selection<SVGGElement> {
  return shapeSvg
    .insert('g')
    .attr('class', `label ${classes.join(' ')}`)
    .attr('transform', 'translate(0, 0)')
    .attr('style', style) as unknown as D3Selection<SVGGElement>;
}

// Helper function to populate a pre-created label group without triggering immediate ER box measurement
async function populateErText(
  label: D3Selection<SVGGElement>,
  labelText: string,
  config: MermaidConfig,
  {
    style = '',
    center = false,
    wrapWidth = Number.POSITIVE_INFINITY,
    useHtmlLabels = true,
  }: {
    style?: string;
    center?: boolean;
    wrapWidth?: number;
    useHtmlLabels?: boolean;
  }
): Promise<PendingErText> {
  const effectiveText = labelText ? formatErGenerics(labelText) : labelText;

  const textEl = label.node()!.appendChild(
    await createText(
      label,
      effectiveText,
      {
        width: wrapWidth,
        style,
        useHtmlLabels,
      },
      config
    )
  ) as SVGGraphicsElement;

  if (useHtmlLabels) {
    const div = textEl.children[0] as HTMLDivElement | undefined;
    if (div) {
      div.style.textAlign = center ? 'center' : 'start';
    }
  } else if (center) {
    const textSel = select(textEl);
    textSel.attr('text-anchor', 'middle');
    textSel.selectAll('tspan.text-outer-tspan').attr('text-anchor', 'middle');
  }

  return { label, textEl, useHtmlLabels };
}

function lineToPolygon(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  thickness: number
): { x: number; y: number }[] {
  if (x1 === x2) {
    // Vertical line
    return [
      { x: x1 - thickness / 2, y: y1 },
      { x: x1 + thickness / 2, y: y1 },
      { x: x2 + thickness / 2, y: y2 },
      { x: x2 - thickness / 2, y: y2 },
    ];
  }
  // Horizontal line (ER dividers are always axis-aligned)
  return [
    { x: x1, y: y1 - thickness / 2 },
    { x: x1, y: y1 + thickness / 2 },
    { x: x2, y: y2 + thickness / 2 },
    { x: x2, y: y2 - thickness / 2 },
  ];
}
