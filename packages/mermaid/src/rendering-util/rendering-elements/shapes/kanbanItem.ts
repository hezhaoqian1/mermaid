import { labelHelper, insertLabel, updateNodeBounds, getNodeClasses } from './util.js';
import intersect from '../intersect/index.js';
import type { Node, KanbanNode, ShapeRenderOptions } from '../../types.js';
import { createRoundedRectPathD } from './roundedRectPath.js';
import { userNodeOverrides, styles2String } from './handDrawnShapeStyles.js';
import rough from 'roughjs';
import type { D3Selection } from '../../../types.js';
import { formatUrl } from '../../../utils.js';
import {
  computeKanbanCardInnerWidth,
  computeKanbanCardLayout,
} from '../../../diagrams/kanban/kanbanLayout.js';

const colorFromPriority = (priority: NonNullable<KanbanNode['priority']>) => {
  switch (priority) {
    case 'Very High':
      return 'red';
    case 'High':
      return 'orange';
    case 'Medium':
      return null; // no stroke
    case 'Low':
      return 'blue';
    case 'Very Low':
      return 'lightblue';
  }
};
export async function kanbanItem<T extends SVGGraphicsElement>(
  parent: D3Selection<T>,
  // Omit the 'shape' prop since otherwise, it causes a TypeScript circular dependency error
  kanbanNode: Omit<Node, 'shape'> | Omit<KanbanNode, 'level' | 'shape'>,
  { config }: ShapeRenderOptions
) {
  const { labelStyles, nodeStyles } = styles2String(kanbanNode);
  kanbanNode.labelStyle = labelStyles || '';

  const labelPaddingX = 10;
  const labelPaddingY = 10;
  const orgWidth = kanbanNode.width;
  const totalWidth = kanbanNode.width ?? 200;
  const priority =
    'priority' in kanbanNode && kanbanNode.priority ? kanbanNode.priority : undefined;
  const { innerWidth } = computeKanbanCardInnerWidth(totalWidth, Boolean(priority), labelPaddingX);
  kanbanNode.width = innerWidth;

  const {
    shapeSvg,
    bbox,
    label: labelElTitle,
  } = await labelHelper(parent, kanbanNode, getNodeClasses(kanbanNode));

  const ticketText =
    'ticket' in kanbanNode && kanbanNode.ticket ? String(kanbanNode.ticket).trim() : '';
  const assignedText =
    'assigned' in kanbanNode && kanbanNode.assigned ? String(kanbanNode.assigned).trim() : '';

  let ticketUrl = '';
  let link;

  if (ticketText && config?.kanban?.ticketBaseUrl) {
    const rawTicketUrl = config.kanban.ticketBaseUrl.replace('#TICKET#', ticketText);
    const formattedTicketUrl = formatUrl(rawTicketUrl, config);
    const isBlockedUrl =
      !formattedTicketUrl ||
      (config.securityLevel !== 'loose' &&
        formattedTicketUrl === 'about:blank' &&
        rawTicketUrl.trim().toLowerCase() !== 'about:blank');
    if (!isBlockedUrl) {
      ticketUrl = formattedTicketUrl;
      const target = config.securityLevel === 'sandbox' ? '_top' : '_blank';
      link = shapeSvg
        .insert<SVGAElement>('svg:a', ':first-child')
        .attr('class', 'kanban-ticket-link')
        .attr('xlink:href', ticketUrl)
        .attr('target', target);
      if (target === '_blank') {
        link.attr('rel', 'noopener');
      }
    }
  }

  const options = {
    useHtmlLabels: kanbanNode.useHtmlLabels,
    labelStyle: kanbanNode.labelStyle ?? '',
    width: innerWidth,
    img: kanbanNode.img,
    padding: kanbanNode.padding ?? 8,
    centerLabel: false,
  };
  let labelEl;
  let bbox2: DOMRect = {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    toJSON: () => ({}),
  };
  if (ticketText) {
    if (link) {
      ({ label: labelEl, bbox: bbox2 } = await insertLabel(link, ticketText, options));
    } else {
      ({ label: labelEl, bbox: bbox2 } = await insertLabel(shapeSvg, ticketText, options));
    }
  }
  let labelElAssigned;
  let bboxAssigned: DOMRect = {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    toJSON: () => ({}),
  };
  if (assignedText) {
    ({ label: labelElAssigned, bbox: bboxAssigned } = await insertLabel(
      shapeSvg,
      assignedText,
      options
    ));
  }
  kanbanNode.width = orgWidth;

  const layout = computeKanbanCardLayout({
    cardWidth: totalWidth,
    minCardHeight: kanbanNode?.height ?? 0,
    hasPriority: Boolean(priority),
    titleWidth: bbox.width,
    titleHeight: bbox.height,
    hasTicket: Boolean(ticketText),
    ticketWidth: bbox2.width,
    ticketHeight: bbox2.height,
    hasAssigned: Boolean(assignedText),
    assignedWidth: bboxAssigned.width,
    assignedHeight: bboxAssigned.height,
    paddingX: labelPaddingX,
    paddingY: labelPaddingY,
  });

  const localOriginX = (box: DOMRect): number => {
    const { x: boxX } = box;
    return !('left' in box) && Number.isFinite(boxX) ? boxX : 0;
  };
  const localOriginY = (box: DOMRect): number => {
    const { y: boxY } = box;
    return !('left' in box) && Number.isFinite(boxY) ? boxY : 0;
  };

  const totalHeight = layout.totalHeight;
  const x = -layout.totalWidth / 2;
  const y = -totalHeight / 2;
  labelElTitle.attr(
    'transform',
    `translate(${layout.titleX - localOriginX(bbox)}, ${layout.titleY - localOriginY(bbox)})`
  );
  if (labelEl) {
    labelEl.attr(
      'transform',
      `translate(${layout.ticketX - localOriginX(bbox2)}, ${layout.ticketY - localOriginY(bbox2)})`
    );
  }
  if (labelElAssigned) {
    labelElAssigned.attr(
      'transform',
      `translate(${layout.assignedX - localOriginX(bboxAssigned)}, ${layout.assignedY - localOriginY(bboxAssigned)})`
    );
  }

  let rect;

  const { rx, ry } = kanbanNode;
  const { cssStyles } = kanbanNode;

  if (kanbanNode.look === 'handDrawn') {
    // @ts-ignore TODO: Fix rough typings
    const rc = rough.svg(shapeSvg);
    const options = userNodeOverrides(kanbanNode, {});

    const roughNode =
      rx || ry
        ? rc.path(createRoundedRectPathD(x, y, totalWidth, totalHeight, rx || 0), options)
        : rc.rectangle(x, y, totalWidth, totalHeight, options);

    rect = shapeSvg.insert(() => roughNode, ':first-child');
    rect.attr('class', 'basic label-container').attr('style', cssStyles ? cssStyles : null);
  } else {
    rect = shapeSvg.insert('rect', ':first-child');

    rect
      .attr('class', 'basic label-container __APA__')
      .attr('style', nodeStyles)
      .attr('rx', rx ?? 5)
      .attr('ry', ry ?? 5)
      .attr('x', x)
      .attr('y', y)
      .attr('width', totalWidth)
      .attr('height', totalHeight);

    const priorityColor = priority ? colorFromPriority(priority) : null;
    if (priorityColor) {
      const line = shapeSvg.append('line');
      const lineX = x + 2;

      const y1 = y + Math.floor((rx ?? 0) / 2);
      const y2 = y + totalHeight - Math.floor((rx ?? 0) / 2);
      line
        .attr('x1', lineX)
        .attr('y1', y1)
        .attr('x2', lineX)
        .attr('y2', y2)
        .attr('stroke-width', '4')
        .attr('stroke', priorityColor);
    }
  }

  updateNodeBounds(
    kanbanNode,
    rect,
    kanbanNode.look === 'handDrawn' ? undefined : { width: layout.totalWidth, height: totalHeight }
  );
  kanbanNode.height = totalHeight;

  kanbanNode.intersect = function (point) {
    return intersect.rect(kanbanNode, point);
  };

  return shapeSvg;
}
