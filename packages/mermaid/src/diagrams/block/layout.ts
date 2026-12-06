import type { BlockDB } from './blockDB.js';
import {
  computeBlockGridPlacements,
  computeNaturalUnitColumnWidth,
  computePerRowHeights,
  computeSpannedChildWidth,
  computeUnitColumnWidth,
  distributeExtraHeightAcrossRows,
  type BlockGridLayoutMeta,
} from './blockLayout.js';
import type { Block } from './blockTypes.js';
import { registerDiagnosticLocation } from '../../errorDiagnostics.js';
import { log } from '../../logger.js';
import { getConfig } from '../../diagram-api/diagramAPI.js';

interface BlockPosition {
  px: number;
  py: number;
}

export function calculateBlockPosition(columns: number, position: number): BlockPosition {
  // log.debug('calculateBlockPosition abc89', columns, position);
  // Ensure that columns is a positive integer
  if (columns === 0 || !Number.isInteger(columns)) {
    throw new Error('Columns must be an integer !== 0.');
  }

  // Ensure that position is a non-negative integer
  if (position < 0 || !Number.isInteger(position)) {
    throw new Error('Position must be a non-negative integer.' + position);
  }

  if (columns < 0) {
    // Auto columns is set
    return { px: position, py: 0 };
  }
  if (columns === 1) {
    // Auto columns is set
    return { px: 0, py: position };
  }
  // Calculate posX and posY
  const px = position % columns;
  const py = Math.floor(position / columns);
  // log.debug('calculateBlockPosition abc89', columns, position, '=> (', px, py, ')');
  return { px, py };
}

function measureNaturalBlockSizes(
  block: Block,
  db: BlockDB,
  padding: number,
  gridMetaMap: WeakMap<Block, BlockGridLayoutMeta>,
  visiting: Set<Block>
): void {
  if (!block.size) {
    block.size = {
      width: 0,
      height: 0,
      x: 0,
      y: 0,
    };
  }

  if (visiting.has(block) || !block.children || block.children.length === 0) {
    return;
  }

  visiting.add(block);
  try {
    // Strictly O(N) bottom-up pass: visit every descendant once.
    for (const child of block.children) {
      measureNaturalBlockSizes(child, db, padding, gridMetaMap, visiting);
    }

    const columns = block.columns ?? -1;
    let grid: Omit<BlockGridLayoutMeta, 'rowHeights'>;
    try {
      grid = computeBlockGridPlacements(block.children, columns);
    } catch (err) {
      const loc = db.getColumnLoc?.(block);
      if (loc && err !== null && typeof err === 'object') {
        registerDiagnosticLocation(err, loc);
      }
      throw err;
    }

    const unitColumnWidth = computeNaturalUnitColumnWidth(block.children, grid.placements, padding);
    const rowHeights = computePerRowHeights(block.children, grid.placements, grid.rowCount);

    let totalRowHeight = 0;
    for (const h of rowHeights) {
      totalRowHeight += h;
    }

    const naturalWidth =
      grid.columnCount > 0
        ? grid.columnCount * unitColumnWidth + (grid.columnCount + 1) * padding
        : 0;
    const naturalHeight = grid.rowCount > 0 ? totalRowHeight + (grid.rowCount + 1) * padding : 0;

    gridMetaMap.set(block, {
      ...grid,
      rowHeights,
    });

    block.size = {
      width: Math.max(naturalWidth, block.size.width || 0),
      height: Math.max(naturalHeight, block.size.height || 0),
      x: 0,
      y: 0,
    };
  } finally {
    visiting.delete(block);
  }
}

function applyAllocatedBlockSizes(
  block: Block,
  targetWidth: number,
  targetHeight: number,
  padding: number,
  gridMetaMap: WeakMap<Block, BlockGridLayoutMeta>,
  visiting: Set<Block>
): void {
  if (!block.size) {
    block.size = { width: 0, height: 0, x: 0, y: 0 };
  }
  if (visiting.has(block)) {
    return;
  }

  const finalWidth = Math.max(block.size.width || 0, targetWidth);
  const finalHeight = Math.max(block.size.height || 0, targetHeight);
  block.size.width = finalWidth;
  block.size.height = finalHeight;
  block.size.x = 0;
  block.size.y = 0;

  const meta = gridMetaMap.get(block);
  if (!meta || !block.children || block.children.length === 0) {
    return;
  }

  const unitColumnWidth = computeUnitColumnWidth(finalWidth, meta.columnCount, padding);
  const allocatedRowHeights = distributeExtraHeightAcrossRows(
    meta.rowHeights,
    finalHeight,
    padding
  );

  visiting.add(block);
  try {
    // Strictly O(N) top-down pass: assign exact spanned width & row height to each child once.
    for (const placement of meta.placements) {
      const child = block.children[placement.index];
      if (!child) {
        continue;
      }
      const childTargetWidth = computeSpannedChildWidth(unitColumnWidth, placement.span, padding);
      const childTargetHeight = allocatedRowHeights[placement.py] ?? 0;
      applyAllocatedBlockSizes(
        child,
        childTargetWidth,
        childTargetHeight,
        padding,
        gridMetaMap,
        visiting
      );
    }
  } finally {
    visiting.delete(block);
  }
}

function setBlockSizes(
  block: Block,
  db: BlockDB,
  padding = 8
): WeakMap<Block, BlockGridLayoutMeta> {
  const gridMetaMap = new WeakMap<Block, BlockGridLayoutMeta>();
  measureNaturalBlockSizes(block, db, padding, gridMetaMap, new Set<Block>());
  if (block.size) {
    applyAllocatedBlockSizes(
      block,
      block.size.width,
      block.size.height,
      padding,
      gridMetaMap,
      new Set<Block>()
    );
  }
  return gridMetaMap;
}

function layoutBlocks(
  block: Block,
  db: BlockDB,
  padding = 8,
  gridMetaMap?: WeakMap<Block, BlockGridLayoutMeta>,
  visiting: Set<Block> = new Set<Block>()
) {
  log.debug(
    `abc85 layout blocks (=>layoutBlocks) ${block.id} x: ${block?.size?.x} y: ${block?.size?.y} width: ${block?.size?.width}`
  );
  if (visiting.has(block) || !block.children || block.children.length === 0) {
    return;
  }

  const columns = block.columns ?? -1;
  let placements = gridMetaMap?.get(block)?.placements;
  if (!placements) {
    try {
      placements = computeBlockGridPlacements(block.children, columns).placements;
    } catch (err) {
      const loc = db.getColumnLoc?.(block);
      if (loc && err !== null && typeof err === 'object') {
        registerDiagnosticLocation(err, loc);
      }
      throw err;
    }
  }

  // Pre-compute per-row max heights using the exact same sanitized placements as sizing.
  const rowHeights = new Map<number, number>();
  for (const placement of placements) {
    const child = block.children[placement.index];
    if (!child?.size) {
      continue;
    }
    const currentMax = rowHeights.get(placement.py) ?? 0;
    if (child.size.height > currentMax) {
      rowHeights.set(placement.py, child.size.height);
    }
  }

  const rowYOffsets = new Map<number, number>();
  let offset = 0;
  const rows = [...rowHeights.keys()].sort((a, b) => a - b);
  for (const row of rows) {
    rowYOffsets.set(row, offset);
    offset += (rowHeights.get(row) ?? 0) + padding;
  }

  const getRowStartX = () =>
    block.id !== 'root' && block.size ? block.size.x - block.size.width / 2 : -padding;
  let startingPosX = getRowStartX();
  let rowPos = 0;

  visiting.add(block);
  try {
    for (const placement of placements) {
      const child = block.children[placement.index];
      if (!child?.size) {
        continue;
      }
      const { width, height } = child.size;
      if (placement.py !== rowPos) {
        rowPos = placement.py;
        startingPosX = getRowStartX();
      }
      if (block.size) {
        const halfWidth = width / 2;
        child.size.x = startingPosX + padding + halfWidth;
        startingPosX = child.size.x + halfWidth;

        const rowYOffset = rowYOffsets.get(placement.py) ?? 0;
        const rowHeight = rowHeights.get(placement.py) ?? height;
        child.size.y = block.size.y - block.size.height / 2 + rowYOffset + rowHeight / 2 + padding;
      }
      if (child.children && child.children.length > 0) {
        layoutBlocks(child, db, padding, gridMetaMap, visiting);
      }
    }
  } finally {
    visiting.delete(block);
  }
}

function findBounds(
  block: Block,
  { minX, minY, maxX, maxY } = { minX: 0, minY: 0, maxX: 0, maxY: 0 },
  visiting: Set<Block> = new Set<Block>()
) {
  if (visiting.has(block)) {
    return { minX, minY, maxX, maxY };
  }
  if (block.size && block.id !== 'root') {
    const { x, y, width, height } = block.size;
    if (
      Number.isFinite(x) &&
      Number.isFinite(y) &&
      Number.isFinite(width) &&
      Number.isFinite(height)
    ) {
      if (x - width / 2 < minX) {
        minX = x - width / 2;
      }
      if (y - height / 2 < minY) {
        minY = y - height / 2;
      }
      if (x + width / 2 > maxX) {
        maxX = x + width / 2;
      }
      if (y + height / 2 > maxY) {
        maxY = y + height / 2;
      }
    }
  }
  if (block.children) {
    visiting.add(block);
    try {
      for (const child of block.children) {
        ({ minX, minY, maxX, maxY } = findBounds(child, { minX, minY, maxX, maxY }, visiting));
      }
    } finally {
      visiting.delete(block);
    }
  }
  return { minX, minY, maxX, maxY };
}

export function layout(db: BlockDB) {
  const root = db.getBlock('root');
  if (!root) {
    return;
  }

  const rawPadding = getConfig()?.block?.padding;
  const padding =
    typeof rawPadding === 'number' && Number.isFinite(rawPadding) && rawPadding >= 0
      ? rawPadding
      : 8;
  const gridMetaMap = setBlockSizes(root, db, padding);
  layoutBlocks(root, db, padding, gridMetaMap);
  log.debug('getBlocks', root.id, root.size);

  const { minX, minY, maxX, maxY } = findBounds(root);

  const height = maxY - minY;
  const width = maxX - minX;
  return { x: minX, y: minY, width, height };
}
