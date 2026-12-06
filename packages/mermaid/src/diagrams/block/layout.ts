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
  gridMetaMap: WeakMap<Block, BlockGridLayoutMeta>
): void {
  if (!block.size) {
    block.size = {
      width: 0,
      height: 0,
      x: 0,
      y: 0,
    };
  }

  if (!block.children || block.children.length === 0) {
    return;
  }

  // Strictly O(N) bottom-up pass: visit every descendant once.
  for (const child of block.children) {
    measureNaturalBlockSizes(child, db, padding, gridMetaMap);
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
}

function applyAllocatedBlockSizes(
  block: Block,
  targetWidth: number,
  targetHeight: number,
  padding: number,
  gridMetaMap: WeakMap<Block, BlockGridLayoutMeta>
): void {
  if (!block.size) {
    block.size = { width: 0, height: 0, x: 0, y: 0 };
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

  // Strictly O(N) top-down pass: assign exact spanned width & row height to each child once.
  for (const placement of meta.placements) {
    const child = block.children[placement.index];
    if (!child) {
      continue;
    }
    const childTargetWidth = computeSpannedChildWidth(unitColumnWidth, placement.span, padding);
    const childTargetHeight = allocatedRowHeights[placement.py] ?? 0;
    applyAllocatedBlockSizes(child, childTargetWidth, childTargetHeight, padding, gridMetaMap);
  }
}

function setBlockSizes(block: Block, db: BlockDB, padding = 8) {
  const gridMetaMap = new WeakMap<Block, BlockGridLayoutMeta>();
  measureNaturalBlockSizes(block, db, padding, gridMetaMap);
  if (block.size) {
    applyAllocatedBlockSizes(block, block.size.width, block.size.height, padding, gridMetaMap);
  }
}

function layoutBlocks(block: Block, db: BlockDB, padding = 8) {
  log.debug(
    `abc85 layout blocks (=>layoutBlocks) ${block.id} x: ${block?.size?.x} y: ${block?.size?.y} width: ${block?.size?.width}`
  );
  const columns = block.columns ?? -1;
  log.debug('layoutBlocks columns abc95', block.id, '=>', columns, block);
  if (
    block.children && // find max width of children
    block.children.length > 0
  ) {
    const width = block?.children[0]?.size?.width ?? 0;
    const widthOfChildren = block.children.length * width + (block.children.length - 1) * padding;

    log.debug('widthOfChildren 88', widthOfChildren, 'posX');

    // Pre-compute per-row max heights so y-positioning accounts for rows of different heights
    const rowHeights = new Map<number, number>();
    {
      let colPos = 0;
      for (const child of block.children) {
        if (!child.size) {
          continue;
        }
        let py: number;
        try {
          ({ py } = calculateBlockPosition(columns, colPos));
        } catch (err) {
          const loc = db.getColumnLoc?.(block);
          if (loc && err !== null && typeof err === 'object') {
            registerDiagnosticLocation(err, loc);
          }
          throw err;
        }
        const currentMax = rowHeights.get(py) ?? 0;
        if (child.size.height > currentMax) {
          rowHeights.set(py, child.size.height);
        }
        let filled = child?.widthInColumns ?? 1;
        if (columns > 0) {
          filled = Math.min(filled, columns - (colPos % columns));
        }
        colPos += filled;
      }
    }
    const rowYOffsets = new Map<number, number>();
    {
      let offset = 0;
      const rows = [...rowHeights.keys()].sort((a, b) => a - b);
      for (const row of rows) {
        rowYOffsets.set(row, offset);
        offset += (rowHeights.get(row) ?? 0) + padding;
      }
    }

    // let first = true;
    let columnPos = 0;
    log.debug('abc91 block?.size?.x', block.id, block?.size?.x);
    const getRowStartX = () =>
      block.id !== 'root' && block.size ? block.size.x - block.size.width / 2 : -padding;
    let startingPosX = getRowStartX();
    let rowPos = 0;
    for (const child of block.children) {
      const parent = block;

      if (!child.size) {
        continue;
      }
      const { width, height } = child.size;
      let px: number;
      let py: number;
      try {
        ({ px, py } = calculateBlockPosition(columns, columnPos));
      } catch (err) {
        const loc = db.getColumnLoc?.(block);
        if (loc && err !== null && typeof err === 'object') {
          registerDiagnosticLocation(err, loc);
        }
        throw err;
      }
      if (py != rowPos) {
        rowPos = py;
        startingPosX = getRowStartX();
        log.debug('New row in layout for block', block.id, ' and child ', child.id, rowPos);
      }
      log.debug(
        `abc89 layout blocks (child) id: ${child.id} Pos: ${columnPos} (px, py) ${px},${py} (${parent?.size?.x},${parent?.size?.y}) parent: ${parent.id} width: ${width}${padding}`
      );
      if (parent.size) {
        const halfWidth = width / 2;
        child.size.x = startingPosX + padding + halfWidth;

        // cspell:ignore pyid
        log.debug(
          `abc91 layout blocks (calc) px, pyid:${
            child.id
          } startingPos=X${startingPosX} new startingPosX${
            child.size.x
          } ${halfWidth} padding=${padding} width=${width} halfWidth=${halfWidth} => x:${
            child.size.x
          } y:${child.size.y} ${child.widthInColumns} (width * (child?.w || 1)) / 2 ${
            (width * (child?.widthInColumns ?? 1)) / 2
          }`
        );

        startingPosX = child.size.x + halfWidth;

        const rowYOffset = rowYOffsets.get(py) ?? 0;
        const rowHeight = rowHeights.get(py) ?? height;
        child.size.y =
          parent.size.y - parent.size.height / 2 + rowYOffset + rowHeight / 2 + padding;

        log.debug(
          `abc88 layout blocks (calc) px, pyid:${
            child.id
          }startingPosX${startingPosX}${padding}${halfWidth}=>x:${child.size.x}y:${child.size.y}${
            child.widthInColumns
          }(width * (child?.w || 1)) / 2${(width * (child?.widthInColumns ?? 1)) / 2}`
        );
      }
      if (child.children) {
        layoutBlocks(child, db, padding);
      }
      let columnsFilled = child?.widthInColumns ?? 1;
      if (columns > 0) {
        // Make sure overflowing lines do not affect later lines
        columnsFilled = Math.min(columnsFilled, columns - (columnPos % columns));
      }
      columnPos += columnsFilled;
      log.debug('abc88 columnsPos', child, columnPos);
    }
  }
  log.debug(
    `layout blocks (<==layoutBlocks) ${block.id} x: ${block?.size?.x} y: ${block?.size?.y} width: ${block?.size?.width}`
  );
}

function findBounds(
  block: Block,
  { minX, minY, maxX, maxY } = { minX: 0, minY: 0, maxX: 0, maxY: 0 }
) {
  if (block.size && block.id !== 'root') {
    const { x, y, width, height } = block.size;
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
  if (block.children) {
    for (const child of block.children) {
      ({ minX, minY, maxX, maxY } = findBounds(child, { minX, minY, maxX, maxY }));
    }
  }
  return { minX, minY, maxX, maxY };
}

export function layout(db: BlockDB) {
  const root = db.getBlock('root');
  if (!root) {
    return;
  }

  const padding = getConfig()?.block?.padding ?? 8;
  setBlockSizes(root, db, padding);
  layoutBlocks(root, db, padding);
  // Position blocks relative to parents
  // positionBlock(root, root, db);
  log.debug('getBlocks', JSON.stringify(root, null, 2));

  const { minX, minY, maxX, maxY } = findBounds(root);

  const height = maxY - minY;
  const width = maxX - minX;
  return { x: minX, y: minY, width, height };
}
