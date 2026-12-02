import { select } from 'd3';
import { getNodeClasses } from '../../rendering-util/rendering-elements/shapes/util.js';
import { decodeEntities } from '../../utils.js';
import type { ClassNode } from './classTypes.js';
import { sanitizeText } from '../../diagram-api/diagramAPI.js';
import { createText } from '../../rendering-util/createText.js';
import fastdom from '../../rendering-util/fastdom.js';
import { configureLabelImages } from '../../rendering-util/rendering-elements/shapes/labelImageUtils.js';
import { hasKatex } from '../common/common.js';
import type { Node } from '../../rendering-util/types.js';
import type { MermaidConfig } from '../../config.type.js';
import type { D3Selection } from '../../types.js';

export interface ClassBoxTextLayout {
  annotationWidth: number;
  annotationHeight: number;
  labelWidth: number;
  labelHeight: number;
  membersWidth: number;
  membersHeight: number;
  methodsWidth: number;
  methodsHeight: number;
  contentWidth: number;
  textPadding: number;
}

type ClassTextNode = Node &
  Partial<Pick<ClassNode, 'text' | 'annotations' | 'members' | 'methods'>>;

interface PendingTextItem {
  section: 'annotation' | 'label' | 'member' | 'method';
  textEl: D3Selection<SVGGElement>;
  textContent: string;
  styles: string[];
  useHtmlLabels: boolean;
  centerHtmlText: boolean;
  createdEl?: SVGElement;
  width: number;
  height: number;
  bboxX: number;
  bboxY: number;
}

function normalizeDimension(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

function normalizeCoord(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

// Creates the shapeSvg and inserts text with consistent horizontal/vertical origins.
export async function textHelper<T extends SVGGraphicsElement>(
  parent: D3Selection<T>,
  node: ClassTextNode,
  config: MermaidConfig,
  useHtmlLabels: boolean,
  GAP = config.class?.padding ?? 12
): Promise<{
  shapeSvg: D3Selection<SVGGElement>;
  bbox: { x: number; y: number; width: number; height: number };
  layout: ClassBoxTextLayout;
}> {
  const TEXT_PADDING = !useHtmlLabels ? 3 : 0;
  const shapeSvg = parent
    .insert('g')
    .attr('class', getNodeClasses(node))
    .attr('id', node.domId || node.id);

  const annotationGroup = shapeSvg.insert('g').attr('class', 'annotation-group text');
  const labelGroup = shapeSvg.insert('g').attr('class', 'label-group text');
  const membersGroup = shapeSvg.insert('g').attr('class', 'members-group text');
  const methodsGroup = shapeSvg.insert('g').attr('class', 'methods-group text');

  // Synchronously create all label wrappers in canonical DOM order BEFORE any await so
  // concurrent createText calls preserve exact DOM child ordering.
  const items: PendingTextItem[] = [];
  const enqueueItem = (
    parentGroup: D3Selection<SVGGElement>,
    section: PendingTextItem['section'],
    rawText: string,
    styles: string[],
    centerHtmlText: boolean
  ) => {
    let textContent = rawText;
    let itemUseHtmlLabels = useHtmlLabels;
    if (!itemUseHtmlLabels && textContent.startsWith('\\')) {
      textContent = textContent.substring(1);
    }
    if (hasKatex(textContent)) {
      itemUseHtmlLabels = true;
    }
    const textEl = parentGroup.insert('g').attr('class', 'label').attr('style', styles.join('; '));
    items.push({
      section,
      textEl,
      textContent,
      styles,
      useHtmlLabels: itemUseHtmlLabels,
      centerHtmlText,
      width: 0,
      height: 0,
      bboxX: 0,
      bboxY: 0,
    });
  };

  for (const annotation of node.annotations ?? []) {
    enqueueItem(annotationGroup, 'annotation', `«${annotation}»`, [], true);
  }

  const labelText = 'text' in node && node.text !== undefined ? node.text : (node.label ?? '');
  enqueueItem(labelGroup, 'label', labelText, ['font-weight: bolder'], true);

  for (const member of node.members ?? []) {
    enqueueItem(membersGroup, 'member', member.text ?? '', [member.parseClassifier()], false);
  }

  for (const method of node.methods ?? []) {
    enqueueItem(methodsGroup, 'method', method.text ?? '', [method.parseClassifier()], false);
  }

  // Pass width: Number.POSITIVE_INFINITY so createText never triggers synchronous
  // document.body SVG mount/unmount via calculateTextWidth or unintended wrapping.
  await Promise.all(
    items.map(async (item) => {
      const text = await createText(
        item.textEl,
        sanitizeText(decodeEntities(item.textContent)),
        {
          width: Number.POSITIVE_INFINITY,
          classes: 'markdown-node-label',
          useHtmlLabels: item.useHtmlLabels,
        },
        config
      );
      item.createdEl = text;

      if (item.useHtmlLabels) {
        const div = text.children[0] as HTMLElement | undefined;
        if (div) {
          if (item.centerHtmlText) {
            div.style.textAlign = 'center';
          }
          await configureLabelImages(div);
        }
      } else {
        // Undo font-weight normal
        if (item.styles.includes('font-weight: bolder')) {
          select(text).selectAll('tspan').attr('font-weight', '');
        }

        const textChild = text.children[0];
        if (textChild) {
          if (
            item.textContent.length > 0 &&
            (text.textContent === '' || (text.textContent?.includes('&gt') ?? false))
          ) {
            const decoded = item.textContent.replaceAll('&gt;', '>').replaceAll('&lt;', '<');
            let fixed = decoded.trim();
            // Text was improperly removed due to spaces (preserve one space if present after visibility prefix)
            if (decoded.length > 2 && decoded[1] === ' ' && fixed[1] !== ' ') {
              fixed = fixed[0] + ' ' + fixed.substring(1);
            }
            textChild.textContent = fixed;
          }

          // To support empty boxes
          if (textChild.textContent === 'undefined') {
            textChild.textContent = '';
          }
        }
      }
    })
  );

  // Batch all layout measurements in a single fastdom.measure pass so concurrent
  // class boxes share one browser reflow instead of thrashing read/write per member.
  await fastdom.measure(() => {
    for (const item of items) {
      if (!item.createdEl) {
        continue;
      }
      if (item.useHtmlLabels) {
        const div = item.createdEl.children[0] as HTMLElement | undefined;
        const rect = div?.getBoundingClientRect();
        item.width = normalizeDimension(rect?.width);
        item.height = normalizeDimension(rect?.height);
        item.bboxX = 0;
        item.bboxY = 0;
      } else {
        const svgEl = item.createdEl as SVGGraphicsElement;
        const rawBBox = typeof svgEl.getBBox === 'function' ? svgEl.getBBox() : undefined;
        item.width = normalizeDimension(rawBBox?.width);
        item.height = normalizeDimension(rawBBox?.height);
        item.bboxX = normalizeCoord(rawBBox?.x);
        item.bboxY = normalizeCoord(rawBBox?.y);
      }
    }
  });

  // Apply foreignObject dimensions after the measure pass so writes never interleave reads.
  for (const item of items) {
    if (item.useHtmlLabels && item.createdEl) {
      select(item.createdEl).attr('width', item.width).attr('height', item.height);
    }
  }

  const annotationItems = items.filter((item) => item.section === 'annotation');
  const labelItem = items.find((item) => item.section === 'label');
  const memberItems = items.filter((item) => item.section === 'member');
  const methodItems = items.filter((item) => item.section === 'method');

  const stackSection = (
    sectionItems: PendingTextItem[],
    centerEachItem: boolean
  ): { width: number; height: number } => {
    let maxWidth = 0;
    for (const item of sectionItems) {
      if (item.width > maxWidth) {
        maxWidth = item.width;
      }
    }
    let yOffset = 0;
    for (const [i, item] of sectionItems.entries()) {
      if (i > 0) {
        yOffset += TEXT_PADDING;
      }
      const xOffset = centerEachItem ? (maxWidth - item.width) / 2 : 0;
      const tx = xOffset - item.bboxX;
      const ty = yOffset - item.bboxY;
      item.textEl.attr('transform', `translate(${tx}, ${ty})`);
      yOffset += item.height;
    }
    return { width: maxWidth, height: yOffset };
  };

  const { width: annotationWidth, height: annotationHeight } = stackSection(annotationItems, true);
  let labelWidth = 0;
  let labelHeight = 0;
  if (labelItem) {
    labelWidth = labelItem.width;
    labelHeight = labelItem.height;
    labelItem.textEl.attr('transform', `translate(${-labelItem.bboxX}, ${-labelItem.bboxY})`);
  }
  const { width: membersWidth, height: membersHeight } = stackSection(memberItems, false);
  const { width: methodsWidth, height: methodsHeight } = stackSection(methodItems, false);

  const contentWidth = Math.max(annotationWidth, labelWidth, membersWidth, methodsWidth);
  const headerGap = annotationHeight > 0 && labelHeight > 0 ? TEXT_PADDING : 0;
  const headerHeight = annotationHeight + headerGap + labelHeight;
  const effectiveMembersHeight = membersHeight > 0 ? membersHeight : GAP / 2;
  const membersY = headerHeight + GAP * 2;
  const methodsY = headerHeight + effectiveMembersHeight + GAP * 4;
  const totalContentHeight =
    methodItems.length > 0
      ? methodsY + methodsHeight
      : memberItems.length > 0
        ? membersY + membersHeight
        : headerHeight;

  // Set consistent centered horizontal origins for headers and left-aligned origins at -contentWidth/2
  // for members/methods so shapeSvg has zero X-origin mismatch even before classBox wraps it.
  annotationGroup.attr('transform', `translate(${-annotationWidth / 2}, 0)`);
  labelGroup.attr('transform', `translate(${-labelWidth / 2}, ${annotationHeight + headerGap})`);
  membersGroup.attr('transform', `translate(${-contentWidth / 2}, ${membersY})`);
  methodsGroup.attr('transform', `translate(${-contentWidth / 2}, ${methodsY})`);

  const layout: ClassBoxTextLayout = {
    annotationWidth,
    annotationHeight,
    labelWidth,
    labelHeight,
    membersWidth,
    membersHeight,
    methodsWidth,
    methodsHeight,
    contentWidth,
    textPadding: TEXT_PADDING,
  };

  return {
    shapeSvg,
    bbox: { x: -contentWidth / 2, y: 0, width: contentWidth, height: totalContentHeight },
    layout,
  };
}
