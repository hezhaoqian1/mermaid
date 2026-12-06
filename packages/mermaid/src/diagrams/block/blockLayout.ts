import type { Block } from './blockTypes.js';

export interface BlockChildPlacement {
  index: number;
  px: number;
  py: number;
  span: number;
}

export interface BlockGridLayoutMeta {
  placements: BlockChildPlacement[];
  columnCount: number;
  rowCount: number;
  rowHeights: number[];
}

export interface Point2D {
  x: number;
  y: number;
}

/**
 * Computes exact grid cell placements, column count, and row count for a composite block's
 * children in O(C) time, accounting for every child's `widthInColumns` span (including auto
 * columns `< 0`, single column `= 1`, and fixed column grids `> 1`).
 */
export function computeBlockGridPlacements(
  children: readonly Block[],
  columns: number
): Omit<BlockGridLayoutMeta, 'rowHeights'> {
  if (columns === 0 || !Number.isInteger(columns)) {
    throw new Error('Columns must be an integer !== 0.');
  }

  const placements: BlockChildPlacement[] = [];
  if (children.length === 0) {
    return { placements, columnCount: 0, rowCount: 0 };
  }

  if (columns < 0) {
    let columnPos = 0;
    for (const [i, child] of children.entries()) {
      const requested = child.widthInColumns ?? 1;
      const span = Number.isFinite(requested) && requested >= 1 ? Math.floor(requested) : 1;
      placements.push({ index: i, px: columnPos, py: 0, span });
      columnPos += span;
    }
    return { placements, columnCount: Math.max(1, columnPos), rowCount: 1 };
  }

  if (columns === 1) {
    for (let i = 0; i < children.length; i++) {
      placements.push({ index: i, px: 0, py: i, span: 1 });
    }
    return { placements, columnCount: 1, rowCount: children.length };
  }

  let columnPos = 0;
  for (const [i, child] of children.entries()) {
    const requested = child.widthInColumns ?? 1;
    const rawSpan = Number.isFinite(requested) && requested >= 1 ? Math.floor(requested) : 1;
    const remaining = columns - (columnPos % columns);
    const span = Math.min(rawSpan, remaining);
    const px = columnPos % columns;
    const py = Math.floor(columnPos / columns);
    placements.push({ index: i, px, py, span });
    columnPos += span;
  }

  const rowCount = Math.max(1, Math.ceil(columnPos / columns));
  const columnCount = rowCount <= 1 ? Math.max(1, columnPos) : columns;
  return { placements, columnCount, rowCount };
}

/**
 * Computes the exact width of a child spanning `span` columns inside a grid whose single-column
 * slot width is `unitColumnWidth` with inter-column `padding`.
 */
export function computeSpannedChildWidth(
  unitColumnWidth: number,
  span: number,
  padding: number
): number {
  const safeSpan = Math.max(1, Math.floor(span));
  const safeUnit = Number.isFinite(unitColumnWidth) && unitColumnWidth > 0 ? unitColumnWidth : 0;
  const safePadding = Number.isFinite(padding) && padding >= 0 ? padding : 0;
  return safeUnit * safeSpan + safePadding * (safeSpan - 1);
}

/**
 * Computes the single-column slot width inside a composite of `compositeWidth` across
 * `columnCount` columns with `padding` between columns and outer walls.
 */
export function computeUnitColumnWidth(
  compositeWidth: number,
  columnCount: number,
  padding: number
): number {
  if (columnCount <= 0 || !Number.isFinite(compositeWidth)) {
    return 0;
  }
  const safePadding = Number.isFinite(padding) && padding >= 0 ? padding : 0;
  return Math.max(0, (compositeWidth - (columnCount + 1) * safePadding) / columnCount);
}

/**
 * Computes per-row natural heights so sleek 1-row banner composites are never inflated to match
 * tall multi-row composites in unrelated rows, while space-only rows take a compact single-row
 * spacer height.
 */
export function computePerRowHeights(
  children: readonly Block[],
  placements: readonly BlockChildPlacement[],
  rowCount: number
): number[] {
  const rowHeights = new Array<number>(rowCount).fill(0);
  const rowHasNonSpace = new Array<boolean>(rowCount).fill(false);

  for (const placement of placements) {
    const child = children[placement.index];
    if (!child || child.type === 'space') {
      continue;
    }
    const h = child.size?.height ?? 0;
    if (Number.isFinite(h) && h > rowHeights[placement.py]) {
      rowHeights[placement.py] = h;
    }
    rowHasNonSpace[placement.py] = true;
  }

  let minNonSpaceRowHeight = Number.POSITIVE_INFINITY;
  for (let r = 0; r < rowCount; r++) {
    if (rowHasNonSpace[r] && rowHeights[r] > 0 && rowHeights[r] < minNonSpaceRowHeight) {
      minNonSpaceRowHeight = rowHeights[r];
    }
  }
  const spacerHeight = Number.isFinite(minNonSpaceRowHeight) ? minNonSpaceRowHeight : 42;

  for (let r = 0; r < rowCount; r++) {
    if (!rowHasNonSpace[r]) {
      rowHeights[r] = spacerHeight;
    }
  }

  return rowHeights;
}

/**
 * Distributes extra allocated vertical height evenly across rows while NEVER crushing any row
 * below its natural minimum height.
 */
export function distributeExtraHeightAcrossRows(
  rowHeights: readonly number[],
  targetHeight: number,
  padding: number
): number[] {
  if (rowHeights.length === 0) {
    return [];
  }
  const safePadding = Number.isFinite(padding) && padding >= 0 ? padding : 0;
  let naturalSum = 0;
  for (const h of rowHeights) {
    naturalSum += h;
  }
  const naturalTotal = naturalSum + (rowHeights.length + 1) * safePadding;
  if (!Number.isFinite(targetHeight) || targetHeight <= naturalTotal) {
    return [...rowHeights];
  }
  const extraPerRow = (targetHeight - naturalTotal) / rowHeights.length;
  return rowHeights.map((h) => h + extraPerRow);
}

/**
 * Computes the natural single-column unit width required to fit every non-space child in its
 * assigned span without shrinking any child below its measured natural width.
 */
export function computeNaturalUnitColumnWidth(
  children: readonly Block[],
  placements: readonly BlockChildPlacement[],
  padding: number
): number {
  const safePadding = Number.isFinite(padding) && padding >= 0 ? padding : 0;
  let maxUnitWidth = 0;
  for (const placement of placements) {
    const child = children[placement.index];
    if (!child || child.type === 'space') {
      continue;
    }
    const w = child.size?.width ?? 0;
    if (!Number.isFinite(w) || w <= 0) {
      continue;
    }
    const span = Math.max(1, placement.span);
    const neededUnit = Math.max(0, (w - safePadding * (span - 1)) / span);
    if (neededUnit > maxUnitWidth) {
      maxUnitWidth = neededUnit;
    }
  }
  return maxUnitWidth;
}

/**
 * Computes the midpoint of an edge between two blocks using their facing boundary intersection
 * points when available, so edge labels between uneven-height blocks sit cleanly in the visible
 * gap rather than colliding with the taller block's border.
 */
export function computeBlockEdgeMidpoint(
  startCenter: Point2D,
  endCenter: Point2D,
  startIntersect?: (point: Point2D) => Point2D,
  endIntersect?: (point: Point2D) => Point2D
): Point2D {
  let anchorStart = startCenter;
  let anchorEnd = endCenter;
  if (typeof startIntersect === 'function') {
    const hit = startIntersect(endCenter);
    if (hit && Number.isFinite(hit.x) && Number.isFinite(hit.y)) {
      anchorStart = hit;
    }
  }
  if (typeof endIntersect === 'function') {
    const hit = endIntersect(startCenter);
    if (hit && Number.isFinite(hit.x) && Number.isFinite(hit.y)) {
      anchorEnd = hit;
    }
  }
  return {
    x: (anchorStart.x + anchorEnd.x) / 2,
    y: (anchorStart.y + anchorEnd.y) / 2,
  };
}

/**
 * Computes a bounded wrapping width for block labels so a single unbroken 35+ char CJK label
 * wraps cleanly instead of exploding an entire multi-column grid into a 2,000px billboard.
 *
 * Returning the exact same inner wrap limit across Pass 1 (measurement) and Pass 2 (positioned
 * rendering) — combined with `layout.ts` never shrinking a block below its Pass-1 size — guarantees
 * `bbox2 === bbox1` and zero horizontal inflation or spurious re-wrapping across all block shapes.
 */
export function computeBlockWrappingWidth(
  widthInColumns: number | undefined,
  baseWrappingWidth = 260,
  maxColumns?: number
): number {
  let safeSpan =
    typeof widthInColumns === 'number' && Number.isFinite(widthInColumns) && widthInColumns >= 1
      ? Math.floor(widthInColumns)
      : 1;
  if (
    typeof maxColumns === 'number' &&
    Number.isInteger(maxColumns) &&
    maxColumns >= 1 &&
    safeSpan > maxColumns
  ) {
    safeSpan = maxColumns;
  }
  const safeBase =
    typeof baseWrappingWidth === 'number' &&
    Number.isFinite(baseWrappingWidth) &&
    baseWrappingWidth > 0
      ? baseWrappingWidth
      : 260;
  return safeBase * safeSpan;
}
