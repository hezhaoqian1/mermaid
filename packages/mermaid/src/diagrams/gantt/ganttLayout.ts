/**
 * Pure, zero-DOM layout helpers for Gantt diagrams (`displayMode: compact` visual-interval
 * row packing, single-source-of-truth task label placement, and vertical marker label staggering).
 */

export type GanttTaskLabelMode = 'inside' | 'outsideLeft' | 'outsideRight';

export interface GanttTaskVisualIntervalInput {
  /** Plot-relative left edge of the task bar (or `centerX - milestoneHalfWidth` for milestones). */
  barStartX: number;
  /** Plot-relative right edge of the task bar (or `centerX + milestoneHalfWidth` for milestones). */
  barEndX: number;
  /** Left plot offset added to convert plot coordinates into SVG coordinates. */
  sidePadding: number;
  /** Measured width of the task label text in SVG user units. */
  textWidth: number;
  /** Whether the task is rendered as a rotated milestone diamond. */
  isMilestone: boolean;
  /** Whether the task carries the bold `.clickable` class. */
  isClickable?: boolean;
  /** Half-width of the rendered rotated milestone diamond (including stroke margin). */
  visualBarHalfWidth?: number;
  /** Right overflow margin threshold (`sidePadding + 0.5 * baseLeftPadding`). */
  rightOverflowThreshold: number;
  /** Target diagram width (`w`). */
  totalWidth: number;
  /** Whether `w > effectiveLeftPadding + baseRightPadding`. */
  hasPositivePlotWidth: boolean;
}

export interface GanttTaskVisualBounds {
  /** SVG-space left edge of the rendered task bar or rotated milestone diamond. */
  visualBarStartX: number;
  /** SVG-space right edge of the rendered task bar or rotated milestone diamond. */
  visualBarEndX: number;
  /** SVG-space left edge of the reserved text label region. */
  labelStartX: number;
  /** SVG-space right edge of the reserved text label region. */
  labelEndX: number;
  /** Whether the task has a non-empty measured label (`textWidth > 0`). */
  hasLabel: boolean;
  /** Whether the label extends outside the task bar bounds. */
  hasExternalLabel: boolean;
  /** Whether the task is a rotated milestone diamond. */
  isMilestone: boolean;
  /** Combined minimum X covering both bar and label. */
  visualStartX: number;
  /** Combined maximum X covering both bar and label. */
  visualEndX: number;
}

export interface GanttTaskVisualInterval extends GanttTaskVisualBounds {
  /** Selected text placement mode matching `ganttRenderer` CSS class assignment. */
  mode: GanttTaskLabelMode;
  /** Exact SVG `x` attribute for the task `<text>` element. */
  labelX: number;
  /** Non-negative finite measured text width. */
  textWidth: number;
}

export interface GanttCompactPackItem {
  /** Caller-supplied unique index identifying the task within the section. */
  index: number;
  /** Task start timestamp in milliseconds (numeric form of `Date`). */
  startTime: number;
  /** Task end timestamp in milliseconds (numeric form of `Date`). */
  endTime: number;
  /** Original declaration/task order used to break timestamp ties deterministically. */
  originalOrder: number;
  /** Optional SVG-space visual bounds; omitted when falling back to pure timestamp packing. */
  visual?: GanttTaskVisualBounds;
}

export interface GanttCompactPackOptions {
  /** Minimum horizontal gap (px) between two labels when at least one is external. */
  labelGap?: number;
  /** Minimum horizontal gap (px) between an external label and another task's bar. */
  barLabelGap?: number;
  /** Minimum horizontal gap (px) separating a milestone diamond from another bar/diamond. */
  milestoneGap?: number;
}

export interface GanttCompactPackResult {
  /** Number of compacted rows consumed by this section (`>= 1` for non-empty input). */
  rowCount: number;
  /** Assigned row index (`orderOffset + rowIndex`) keyed by `item.index`. */
  orders: Map<number, number>;
}

export interface GanttVertLabelEntry {
  /** Caller-supplied index identifying the vertical marker task. */
  index: number;
  /** Final centered SVG `x` coordinate of the `.vertText` element (after left-edge clamping). */
  x: number;
  /** Measured width of the `.vertText` element. */
  width: number;
}

export interface GanttVertStaggerResult {
  /** Assigned vertical lane (`0, 1, 2, ...`) keyed by `entry.index`. */
  lanes: Map<number, number>;
  /** Highest assigned lane index (`0` when all labels fit on one row). */
  maxLane: number;
}

export interface GanttVertBottomLayoutInput {
  /** Grid base height `h` prior to vertical marker bottom expansion. */
  baseHeight: number;
  /** `conf.gridLineStartPadding` (sanitized non-negative). */
  gridLineStartPadding: number;
  /** Actual displayed row count (`tasksWithoutVert.length` in normal mode, compacted rows in compact mode). */
  totalRowCount: number;
  /** Row stride (`barHeight + barGap`, sanitized non-negative). */
  rowGap: number;
  /** Task bar height (`conf.barHeight`, sanitized non-negative). */
  barHeight: number;
  /** Highest staggered label lane (`0` for a single row of marker labels). */
  maxLane: number;
  /** Maximum measured `.vertText` bounding-box height (px). */
  maxVertTextHeight: number;
  /** Maximum measured `.vertText` descent below the text baseline (px). */
  maxVertDescent: number;
  /** Bottom padding below the lowest `.vertText` descender (px). */
  bottomMargin?: number;
  /** Whether at least one vertical marker has a non-empty label. */
  hasVisibleLabels: boolean;
}

export interface GanttVertBottomLayoutResult {
  /** Height attribute for each vertical marker `rect.vert`. */
  vertRectHeight: number;
  /** Baseline `y` coordinate for lane-0 `.vertText` labels. */
  baseVertY: number;
  /** Vertical step between consecutive staggered `.vertText` lanes. */
  vertLineStep: number;
  /** Expanded diagram height (`>= baseHeight`) containing all vertical marker lines and labels. */
  finalHeight: number;
}

const DEFAULT_LABEL_GAP = 10;
const DEFAULT_BAR_LABEL_GAP = 8;
const DEFAULT_MILESTONE_GAP = 4;
const DEFAULT_VERT_LABEL_GAP = 10;
const DEFAULT_VERT_TEXT_HEIGHT = 18;
const DEFAULT_VERT_BOTTOM_MARGIN = 8;
const AXIS_BOTTOM_OFFSET = 50;
const AXIS_TICK_CLEARANCE = 18;

const toNonNegativeOrDefault = (value: number | undefined, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;

const hasFiniteVisualBounds = (bounds: GanttTaskVisualBounds): boolean =>
  Number.isFinite(bounds.visualBarStartX) &&
  Number.isFinite(bounds.visualBarEndX) &&
  Number.isFinite(bounds.labelStartX) &&
  Number.isFinite(bounds.labelEndX) &&
  Number.isFinite(bounds.visualStartX) &&
  Number.isFinite(bounds.visualEndX);

/**
 * Computes exact task label placement (`mode`, `labelX`) and SVG-space visual bounds
 * for a non-vert Gantt task or milestone.
 *
 * Uses the exact same overflow arithmetic as `ganttRenderer` so compact-mode row packing
 * and final SVG `<text>` placement never disagree.
 */
export function computeTaskVisualInterval(
  input: GanttTaskVisualIntervalInput
): GanttTaskVisualInterval {
  const {
    barStartX,
    barEndX,
    sidePadding,
    isMilestone,
    isClickable = false,
    visualBarHalfWidth,
    rightOverflowThreshold,
    totalWidth,
    hasPositivePlotWidth,
  } = input;

  const safeTextWidth =
    Number.isFinite(input.textWidth) && input.textWidth > 0 ? input.textWidth : 0;
  const barSpan = barEndX - barStartX;

  let labelX: number;
  let mode: GanttTaskLabelMode;

  if ((isMilestone && safeTextWidth > 0) || safeTextWidth > barSpan) {
    const overflowsRight = barEndX + safeTextWidth + rightOverflowThreshold > totalWidth;
    const fitsOutsideLeft = !hasPositivePlotWidth || barStartX - 5 >= safeTextWidth;
    if (overflowsRight && fitsOutsideLeft) {
      labelX = barStartX + sidePadding - 5;
      mode = 'outsideLeft';
    } else {
      labelX = barEndX + sidePadding + 5;
      mode = 'outsideRight';
    }
  } else {
    labelX = barSpan / 2 + barStartX + sidePadding;
    mode = 'inside';
  }

  let visualBarStartX: number;
  let visualBarEndX: number;
  if (isMilestone) {
    const centerSvgX = sidePadding + 0.5 * (barStartX + barEndX);
    const halfSpan = Math.max(
      0.5 * Math.abs(barSpan),
      toNonNegativeOrDefault(visualBarHalfWidth, 0)
    );
    visualBarStartX = centerSvgX - halfSpan;
    visualBarEndX = centerSvgX + halfSpan;
  } else {
    visualBarStartX = sidePadding + Math.min(barStartX, barEndX);
    visualBarEndX = sidePadding + Math.max(barStartX, barEndX);
  }

  // Reserve a small visual buffer for final CSS italic/bold styles applied in Phase 3
  // without altering the mode/labelX decision derived from the unstyled Phase 2 width.
  const italicSlack = isMilestone && safeTextWidth > 0 ? Math.ceil(safeTextWidth * 0.05) + 4 : 0;
  const boldSlack = isClickable && safeTextWidth > 0 ? Math.ceil(safeTextWidth * 0.08) + 2 : 0;
  const reservedTextWidth = safeTextWidth + italicSlack + boldSlack;

  let labelStartX = labelX;
  let labelEndX = labelX;
  let hasExternalLabel = false;
  const hasLabel = safeTextWidth > 0;

  if (hasLabel) {
    if (mode === 'outsideLeft') {
      labelStartX = labelX - reservedTextWidth;
      labelEndX = labelX;
      hasExternalLabel = true;
    } else if (mode === 'outsideRight') {
      labelStartX = labelX;
      labelEndX = labelX + reservedTextWidth;
      hasExternalLabel = true;
    } else {
      labelStartX = labelX - reservedTextWidth / 2;
      labelEndX = labelX + reservedTextWidth / 2;
      hasExternalLabel = reservedTextWidth > visualBarEndX - visualBarStartX;
    }
  }

  const visualStartX = hasLabel ? Math.min(visualBarStartX, labelStartX) : visualBarStartX;
  const visualEndX = hasLabel ? Math.max(visualBarEndX, labelEndX) : visualBarEndX;

  return {
    mode,
    labelX,
    textWidth: safeTextWidth,
    visualBarStartX,
    visualBarEndX,
    labelStartX,
    labelEndX,
    hasLabel,
    hasExternalLabel,
    isMilestone,
    visualStartX,
    visualEndX,
  };
}

interface PlacedVisualEntry {
  bounds: GanttTaskVisualBounds;
  prefixMaxRight: number;
}

interface CompactRowState {
  maxEndTime: number;
  entries: PlacedVisualEntry[];
}

const visualBoundsCollide = (
  a: GanttTaskVisualBounds,
  b: GanttTaskVisualBounds,
  labelGap: number,
  barLabelGap: number,
  milestoneGap: number
): boolean => {
  if (a.hasLabel && b.hasLabel) {
    const requiredLabelGap = a.hasExternalLabel || b.hasExternalLabel ? labelGap : 0;
    if (
      a.labelEndX + requiredLabelGap > b.labelStartX &&
      b.labelEndX + requiredLabelGap > a.labelStartX
    ) {
      return true;
    }
  }

  if (
    a.hasExternalLabel &&
    a.labelEndX + barLabelGap > b.visualBarStartX &&
    b.visualBarEndX + barLabelGap > a.labelStartX
  ) {
    return true;
  }

  if (
    b.hasExternalLabel &&
    b.labelEndX + barLabelGap > a.visualBarStartX &&
    a.visualBarEndX + barLabelGap > b.labelStartX
  ) {
    return true;
  }

  if (a.isMilestone || b.isMilestone) {
    if (
      a.visualBarEndX + milestoneGap > b.visualBarStartX &&
      b.visualBarEndX + milestoneGap > a.visualBarStartX
    ) {
      return true;
    }
  } else if (a.visualBarEndX > b.visualBarStartX && b.visualBarEndX > a.visualBarStartX) {
    return true;
  }

  return false;
};

const canPlaceVisualOnRow = (
  entries: readonly PlacedVisualEntry[],
  candidate: GanttTaskVisualBounds,
  labelGap: number,
  barLabelGap: number,
  milestoneGap: number
): boolean => {
  const maxGap = Math.max(labelGap, barLabelGap, milestoneGap);
  for (let i = entries.length - 1; i >= 0; i--) {
    const placed = entries[i];
    if (placed.prefixMaxRight + maxGap <= candidate.visualStartX) {
      break;
    }
    if (visualBoundsCollide(placed.bounds, candidate, labelGap, barLabelGap, milestoneGap)) {
      return false;
    }
  }
  return true;
};

/**
 * Packs tasks within a single Gantt section for `displayMode: compact`.
 *
 * Each task is placed into the lowest row `j` whose timestamps do not overlap AND
 * (when visual bounds are supplied) whose bars, rotated milestone diamonds, and external
 * labels (both `outsideRight` and backward-extending `outsideLeft`) maintain full clearance.
 * Touching back-to-back tasks whose labels fit inside their bars remain compacted on one row.
 */
export function packCompactGanttSection(
  items: readonly GanttCompactPackItem[],
  orderOffset: number,
  options?: GanttCompactPackOptions
): GanttCompactPackResult {
  const orders = new Map<number, number>();
  if (items.length === 0) {
    return { rowCount: 0, orders };
  }

  const safeOffset = Number.isFinite(orderOffset) ? orderOffset : 0;
  const labelGap = toNonNegativeOrDefault(options?.labelGap, DEFAULT_LABEL_GAP);
  const barLabelGap = toNonNegativeOrDefault(options?.barLabelGap, DEFAULT_BAR_LABEL_GAP);
  const milestoneGap = toNonNegativeOrDefault(options?.milestoneGap, DEFAULT_MILESTONE_GAP);

  const prepared = items.map((item) => {
    const hasFiniteTimes = Number.isFinite(item.startTime) && Number.isFinite(item.endTime);
    return {
      item,
      hasFiniteTimes,
      effectiveStart: hasFiniteTimes ? Math.min(item.startTime, item.endTime) : item.startTime,
      effectiveEnd: hasFiniteTimes ? Math.max(item.startTime, item.endTime) : item.endTime,
    };
  });

  prepared.sort((a, b) => {
    const aFinite = Number.isFinite(a.effectiveStart);
    const bFinite = Number.isFinite(b.effectiveStart);
    if (aFinite && bFinite && a.effectiveStart !== b.effectiveStart) {
      return a.effectiveStart - b.effectiveStart;
    }
    if (aFinite !== bFinite) {
      return aFinite ? -1 : 1;
    }
    const aOrder = Number.isFinite(a.item.originalOrder) ? a.item.originalOrder : 0;
    const bOrder = Number.isFinite(b.item.originalOrder) ? b.item.originalOrder : 0;
    if (aOrder !== bOrder) {
      return aOrder - bOrder;
    }
    return a.item.index - b.item.index;
  });

  const rows: CompactRowState[] = [];

  for (const { item, hasFiniteTimes, effectiveStart, effectiveEnd } of prepared) {
    const visual = item.visual && hasFiniteVisualBounds(item.visual) ? item.visual : undefined;
    let assignedRow = -1;

    if (hasFiniteTimes) {
      for (const [rowIdx, row] of rows.entries()) {
        if (effectiveStart < row.maxEndTime) {
          continue;
        }
        if (
          visual &&
          !canPlaceVisualOnRow(row.entries, visual, labelGap, barLabelGap, milestoneGap)
        ) {
          continue;
        }
        row.maxEndTime = Math.max(row.maxEndTime, effectiveEnd);
        if (visual) {
          const prevMax =
            row.entries.length > 0 ? row.entries[row.entries.length - 1].prefixMaxRight : -Infinity;
          row.entries.push({
            bounds: visual,
            prefixMaxRight: Math.max(prevMax, visual.visualEndX),
          });
        }
        assignedRow = rowIdx;
        break;
      }
    }

    if (assignedRow === -1) {
      assignedRow = rows.length;
      rows.push({
        maxEndTime: hasFiniteTimes ? effectiveEnd : Infinity,
        entries: visual ? [{ bounds: visual, prefixMaxRight: visual.visualEndX }] : [],
      });
    }

    orders.set(item.index, safeOffset + assignedRow);
  }

  return { rowCount: rows.length, orders };
}

/**
 * Assigns minimum non-overlapping vertical lanes (`0, 1, 2, ...`) to centered `.vertText`
 * vertical marker labels via greedy left-endpoint interval graph coloring.
 */
export function staggerGanttVertLabels(
  entries: readonly GanttVertLabelEntry[],
  gapPx = DEFAULT_VERT_LABEL_GAP
): GanttVertStaggerResult {
  const lanes = new Map<number, number>();
  if (entries.length === 0) {
    return { lanes, maxLane: 0 };
  }

  const safeGap = toNonNegativeOrDefault(gapPx, DEFAULT_VERT_LABEL_GAP);
  const active: { index: number; x: number; left: number; right: number }[] = [];

  for (const entry of entries) {
    if (!Number.isFinite(entry.x) || !Number.isFinite(entry.width) || entry.width <= 0) {
      lanes.set(entry.index, 0);
      continue;
    }
    const halfWidth = entry.width / 2;
    active.push({
      index: entry.index,
      x: entry.x,
      left: entry.x - halfWidth,
      right: entry.x + halfWidth,
    });
  }

  active.sort((a, b) => a.left - b.left || a.x - b.x || a.index - b.index);

  const laneMaxRight: number[] = [];
  let maxLane = 0;

  for (const item of active) {
    let assigned = -1;
    for (const [laneIdx, rightEdge] of laneMaxRight.entries()) {
      if (item.left >= rightEdge + safeGap) {
        laneMaxRight[laneIdx] = item.right;
        assigned = laneIdx;
        break;
      }
    }
    if (assigned === -1) {
      assigned = laneMaxRight.length;
      laneMaxRight.push(item.right);
    }
    if (assigned > maxLane) {
      maxLane = assigned;
    }
    lanes.set(item.index, assigned);
  }

  return { lanes, maxLane };
}

/**
 * Computes the vertical marker line height (`rect.vert`) from the actual displayed row count.
 */
export function computeGanttVertRectHeight(
  totalRowCount: number,
  rowGap: number,
  barHeight: number
): number {
  const safeRowCount = toNonNegativeOrDefault(totalRowCount, 0);
  const safeRowGap = toNonNegativeOrDefault(rowGap, 24);
  const safeBarHeight = toNonNegativeOrDefault(barHeight, 20);
  return safeRowCount * safeRowGap + safeBarHeight * 2;
}

/**
 * Computes the vertical marker line height, lane-0 label baseline Y, lane stride,
 * and final SVG height needed so compact-mode or staggered `.vertText` markers never
 * clip outside the Gantt `viewBox`.
 */
export function computeGanttVertBottomLayout(
  input: GanttVertBottomLayoutInput
): GanttVertBottomLayoutResult {
  const safeBaseHeight = toNonNegativeOrDefault(input.baseHeight, 0);
  const safeGridPad = toNonNegativeOrDefault(input.gridLineStartPadding, 35);
  const safeRowCount = toNonNegativeOrDefault(input.totalRowCount, 0);
  const safeRowGap = toNonNegativeOrDefault(input.rowGap, 24);
  const safeBarHeight = toNonNegativeOrDefault(input.barHeight, 20);
  const safeMaxLane = toNonNegativeOrDefault(input.maxLane, 0);
  const safeBottomMargin = toNonNegativeOrDefault(input.bottomMargin, DEFAULT_VERT_BOTTOM_MARGIN);

  const textHeight =
    Number.isFinite(input.maxVertTextHeight) && input.maxVertTextHeight > 0
      ? input.maxVertTextHeight
      : DEFAULT_VERT_TEXT_HEIGHT;
  const minDescent = Math.ceil(textHeight * 0.25);
  const rawDescent =
    Number.isFinite(input.maxVertDescent) && input.maxVertDescent > 0
      ? input.maxVertDescent
      : minDescent;
  const descent = Math.min(textHeight, Math.max(minDescent, rawDescent));
  const ascent = Math.max(12, Math.ceil(textHeight - Math.min(textHeight, rawDescent)));

  const vertRectHeight = computeGanttVertRectHeight(safeRowCount, safeRowGap, safeBarHeight);
  const vertRectBottom = safeGridPad + vertRectHeight;

  const legacyBaseVertY = safeGridPad + safeRowCount * safeRowGap + 60;
  const axisBottomTickClearY = safeBaseHeight - AXIS_BOTTOM_OFFSET + AXIS_TICK_CLEARANCE + ascent;
  const rectClearY = vertRectBottom + ascent + 4;
  const baseVertY = Math.max(legacyBaseVertY, axisBottomTickClearY, rectClearY);

  const vertLineStep = Math.max(20, Math.ceil(textHeight + 4));

  const minHeightForRect = Math.ceil(vertRectBottom + 4);
  const minHeightForLabels = input.hasVisibleLabels
    ? Math.ceil(baseVertY + safeMaxLane * vertLineStep + descent + safeBottomMargin)
    : 0;
  const finalHeight = Math.max(safeBaseHeight, minHeightForRect, minHeightForLabels);

  return {
    vertRectHeight,
    baseVertY,
    vertLineStep,
    finalHeight,
  };
}
