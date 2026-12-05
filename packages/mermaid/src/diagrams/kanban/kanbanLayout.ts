export interface KanbanCardLayoutInput {
  cardWidth: number;
  minCardHeight?: number;
  hasPriority: boolean;
  titleWidth: number;
  titleHeight: number;
  hasTicket: boolean;
  ticketWidth: number;
  ticketHeight: number;
  hasAssigned: boolean;
  assignedWidth: number;
  assignedHeight: number;
  paddingX?: number;
  paddingY?: number;
}

export interface KanbanCardLayoutResult {
  totalWidth: number;
  totalHeight: number;
  leftPad: number;
  rightPad: number;
  innerWidth: number;
  titleX: number;
  titleY: number;
  ticketX: number;
  ticketY: number;
  assignedX: number;
  assignedY: number;
  stackMetadata: boolean;
}

export interface KanbanColumnMetricsInput {
  sectionWidth: number;
  padding: number;
  titleTopMargin: number;
  maxLabelHeight: number;
}

export interface KanbanColumnMetrics {
  sectionWidth: number;
  columnGap: number;
  cardWidth: number;
  rectTopY: number;
  cardsStartY: number;
  minEmptyHeight: number;
}

function safeNonNegative(value: number | undefined, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}

/**
 * Computes exact horizontal padding and inner text wrapping width for a Kanban card,
 * reserving extra left clearance when a left-edge priority bar is painted.
 */
export function computeKanbanCardInnerWidth(
  cardWidth: number,
  hasPriority: boolean,
  paddingX = 10
): { leftPad: number; rightPad: number; innerWidth: number } {
  const safeWidth = safeNonNegative(cardWidth, 185);
  const safePadX = Math.max(6, safeNonNegative(paddingX, 10));
  const leftPad = hasPriority ? Math.max(12, safePadX + 2) : safePadX;
  const rightPad = safePadX;
  const innerWidth = Math.max(24, safeWidth - leftPad - rightPad);
  return { leftPad, rightPad, innerWidth };
}

/**
 * Computes exact, collision-free card geometry for a Kanban item containing a wrapped
 * title and optional `ticket` and `assigned` metadata fields.
 *
 * Unlike upstream's half-height adjustment (`metaHeight / 2`) and unchecked right-edge
 * placement, this reserves the full metadata height plus vertical breathing room and
 * automatically stacks `assigned` below `ticket` whenever both cannot share one row
 * with at least `8px` horizontal clearance.
 */
export function computeKanbanCardLayout(input: KanbanCardLayoutInput): KanbanCardLayoutResult {
  const totalWidth = Math.max(48, safeNonNegative(input.cardWidth, 185));
  const minCardHeight = safeNonNegative(input.minCardHeight, 0);
  const paddingY = Math.max(8, safeNonNegative(input.paddingY, 10));
  const { leftPad, rightPad, innerWidth } = computeKanbanCardInnerWidth(
    totalWidth,
    input.hasPriority,
    input.paddingX ?? 10
  );

  const titleHeight = safeNonNegative(input.titleHeight, 0);
  const ticketWidth = input.hasTicket ? safeNonNegative(input.ticketWidth, 0) : 0;
  const ticketHeight = input.hasTicket ? safeNonNegative(input.ticketHeight, 0) : 0;
  const assignedWidth = input.hasAssigned ? safeNonNegative(input.assignedWidth, 0) : 0;
  const assignedHeight = input.hasAssigned ? safeNonNegative(input.assignedHeight, 0) : 0;

  const hasAnyMeta =
    (input.hasTicket && ticketHeight > 0) || (input.hasAssigned && assignedHeight > 0);
  const metaGapTop = hasAnyMeta ? 8 : 0;
  const metaColGap = 8;
  const metaRowGap = 4;

  const bothMeta = input.hasTicket && ticketHeight > 0 && input.hasAssigned && assignedHeight > 0;
  const stackMetadata = bothMeta && ticketWidth + assignedWidth + metaColGap > innerWidth;

  let metaHeight = 0;
  if (bothMeta) {
    metaHeight = stackMetadata
      ? ticketHeight + metaRowGap + assignedHeight
      : Math.max(ticketHeight, assignedHeight);
  } else if (input.hasTicket && ticketHeight > 0) {
    metaHeight = ticketHeight;
  } else if (input.hasAssigned && assignedHeight > 0) {
    metaHeight = assignedHeight;
  }

  const contentHeight = titleHeight + metaGapTop + metaHeight;
  const totalHeight = Math.max(contentHeight + paddingY * 2, minCardHeight);

  const leftEdge = -totalWidth / 2 + leftPad;
  const rightEdge = totalWidth / 2 - rightPad;
  const topEdge = -totalHeight / 2 + paddingY;

  const titleX = leftEdge;
  const titleY = topEdge;
  const ticketX = leftEdge;
  const ticketY = topEdge + titleHeight + metaGapTop;
  const assignedX = Math.max(leftEdge, rightEdge - assignedWidth);
  const assignedY = stackMetadata ? ticketY + ticketHeight + metaRowGap : ticketY;

  return {
    totalWidth,
    totalHeight,
    leftPad,
    rightPad,
    innerWidth,
    titleX,
    titleY,
    ticketX,
    ticketY,
    assignedX,
    assignedY,
    stackMetadata,
  };
}

/**
 * Computes safe finite column spacing, card start Y (strictly below the tallest multi-line
 * section header), and minimum column height for a Kanban board.
 */
export function computeKanbanColumnMetrics(input: KanbanColumnMetricsInput): KanbanColumnMetrics {
  const sectionWidth = Math.max(100, safeNonNegative(input.sectionWidth, 200));
  const padding = Math.max(6, safeNonNegative(input.padding, 10));
  const columnGap = Math.max(12, padding);
  const cardWidth = Math.max(48, sectionWidth - 1.5 * padding);
  const rectTopY = (-sectionWidth * 3) / 2;
  const safeTopMargin = Math.max(8, safeNonNegative(input.titleTopMargin, 8));
  const safeMaxLabelHeight = Math.max(25, safeNonNegative(input.maxLabelHeight, 25));
  const headerBottomGap = Math.max(10, padding);
  const cardsStartY = rectTopY + safeTopMargin + safeMaxLabelHeight + headerBottomGap;
  const minEmptyHeight = Math.max(50, safeTopMargin + safeMaxLabelHeight + headerBottomGap + 36);

  return {
    sectionWidth,
    columnGap,
    cardWidth,
    rectTopY,
    cardsStartY,
    minEmptyHeight,
  };
}

/**
 * Computes the horizontal center X of column `index` (0-based) with clean inter-column gap.
 */
export function computeKanbanColumnCenterX(
  columnIndex: number,
  sectionWidth: number,
  columnGap: number
): number {
  const safeIndex = Math.max(0, Math.floor(safeNonNegative(columnIndex, 0)));
  const safeWidth = Math.max(100, safeNonNegative(sectionWidth, 200));
  const safeGap = Math.max(0, safeNonNegative(columnGap, 12));
  return safeWidth + safeIndex * (safeWidth + safeGap);
}

/**
 * Computes the exact final column box height needed to enclose all positioned cards with
 * balanced bottom padding while never shrinking below `minEmptyHeight`.
 */
export function computeKanbanColumnHeight(
  rectTopY: number,
  lastCardBottomY: number | null,
  bottomPadding: number,
  minEmptyHeight: number
): number {
  const safeBottomPad = Math.max(6, safeNonNegative(bottomPadding, 10));
  const safeMinHeight = Math.max(50, safeNonNegative(minEmptyHeight, 50));
  if (lastCardBottomY === null || !Number.isFinite(lastCardBottomY) || !Number.isFinite(rectTopY)) {
    return safeMinHeight;
  }
  return Math.max(safeMinHeight, Math.ceil(lastCardBottomY - rectTopY + safeBottomPad));
}
