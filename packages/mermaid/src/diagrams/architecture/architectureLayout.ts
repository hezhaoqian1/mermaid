export interface ArchitectureBounds {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface ArchitectureLabelSize {
  width: number;
  height: number;
  bottomExtent: number;
}

export interface ArchitectureServiceExtent {
  id: string;
  x: number;
  y: number;
  iconSize: number;
  labelWidth: number;
  labelHeight: number;
  parentId?: string;
}

export interface ArchitectureGroupNodeSpec {
  id: string;
  parentId?: string;
  hasIcon: boolean;
  title?: string;
  labelWidth?: number;
  labelHeight?: number;
}

export interface ArchitectureGroupBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  topPadding: number;
  bottomPadding: number;
}

export interface ArchitectureGroupShift {
  groupId: string;
  dx: number;
  dy: number;
}

export interface ArchitectureTextEstimate {
  width: number;
  height: number;
  lines: number;
}

function safeNonNegative(value: number | undefined, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function isWideCharacter(code: number): boolean {
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0x9fff) ||
    (code >= 0xac00 && code <= 0xd7af) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe10 && code <= 0xfe6f) ||
    (code >= 0xff01 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6)
  );
}

function measureTextLineWidth(line: string, fontSize: number): number {
  let width = 0;
  for (let i = 0; i < line.length; i++) {
    const code = line.charCodeAt(i);
    if (isWideCharacter(code)) {
      width += fontSize * 1.02;
    } else if (
      code === 0x20 ||
      code === 0x69 ||
      code === 0x6c ||
      code === 0x49 ||
      code === 0x31 ||
      code === 0x2e ||
      code === 0x2c ||
      code === 0x3a ||
      code === 0x3b ||
      code === 0x21 ||
      code === 0x7c ||
      code === 0x27
    ) {
      width += fontSize * 0.36;
    } else if ((code >= 0x41 && code <= 0x5a) || code === 0x57 || code === 0x4d) {
      width += fontSize * 0.68;
    } else {
      width += fontSize * 0.58;
    }
  }
  return width;
}

/**
 * Estimates rendered SVG text bounds analytically in O(L) time without DOM measurements.
 * Used for pre-layout group title sizing and as a jsdom fallback when `getBBox()` is zero.
 */
export function estimateArchitectureTextSize(
  text: string | undefined,
  fontSize: number,
  maxWidth: number
): ArchitectureTextEstimate {
  const safeFontSize = Math.max(8, safeNonNegative(fontSize, 16));
  const trimmed = (text ?? '').trim();
  if (!trimmed) {
    return { width: 0, height: 0, lines: 0 };
  }

  const explicitLines = trimmed.split(/\r?\n|<br\s*\/?>/i);
  const safeMaxWidth =
    Number.isFinite(maxWidth) && maxWidth > 0 ? Math.max(safeFontSize * 2, maxWidth) : 0;

  let totalLines = 0;
  let widestLine = 0;

  for (const rawLine of explicitLines) {
    const lineWidth = measureTextLineWidth(rawLine.trim(), safeFontSize);
    if (safeMaxWidth > 0 && lineWidth > safeMaxWidth) {
      const wrappedCount = Math.max(1, Math.ceil(lineWidth / (safeMaxWidth * 0.92)));
      totalLines += wrappedCount;
      const effectiveWidth = Math.min(lineWidth, safeMaxWidth);
      if (effectiveWidth > widestLine) {
        widestLine = effectiveWidth;
      }
    } else {
      totalLines += 1;
      if (lineWidth > widestLine) {
        widestLine = lineWidth;
      }
    }
  }

  const lineHeight = safeFontSize * 1.38;
  const height =
    totalLines === 1 ? Math.ceil(safeFontSize * 1.45) : Math.ceil(totalLines * lineHeight);

  return {
    width: Math.ceil(widestLine),
    height,
    lines: totalLines,
  };
}

/**
 * Computes the visual bounding box of a single rendered architecture service (icon + wrapped
 * label hanging below the icon) in SVG coordinates, where the service icon spans
 * `[x, x + iconSize] x [y, y + iconSize]` and its label is centered horizontally at
 * `x + iconSize / 2` starting at `y + iconSize`.
 */
export function computeServiceVisualBounds(service: ArchitectureServiceExtent): ArchitectureBounds {
  const iconSize = Math.max(16, safeNonNegative(service.iconSize, 80));
  const labelWidth = safeNonNegative(service.labelWidth, 0);
  const labelHeight = safeNonNegative(service.labelHeight, 0);
  const extraHalfWidth = Math.max(0, (labelWidth - iconSize) / 2);

  return {
    x1: service.x - extraHalfWidth,
    y1: service.y,
    x2: service.x + iconSize + extraHalfWidth,
    y2: service.y + iconSize + (labelHeight > 0 ? labelHeight + 4 : 0),
  };
}

/**
 * Computes tight, non-overflowing SVG bounding boxes for all architecture groups bottom-up,
 * ensuring every group fully encloses all descendant service multi-line labels, child groups,
 * and its own icon + title without right-edge or bottom-edge overflow.
 */
export function computeArchitectureGroupBoxes(
  groups: readonly ArchitectureGroupNodeSpec[],
  services: readonly ArchitectureServiceExtent[],
  padding: number,
  iconSize: number,
  fontSize = 16
): Map<string, ArchitectureGroupBox> {
  const safePadding = Math.max(16, safeNonNegative(padding, 40));
  const safeIconSize = Math.max(16, safeNonNegative(iconSize, 80));
  const safeFontSize = Math.max(8, safeNonNegative(fontSize, 16));
  const groupIconSize = safePadding * 0.75;

  const groupMap = new Map<string, ArchitectureGroupNodeSpec>();
  const childGroupsByParent = new Map<string, string[]>();
  const servicesByParent = new Map<string, ArchitectureServiceExtent[]>();

  for (const group of groups) {
    groupMap.set(group.id, group);
    if (group.parentId) {
      const list = childGroupsByParent.get(group.parentId);
      if (list) {
        list.push(group.id);
      } else {
        childGroupsByParent.set(group.parentId, [group.id]);
      }
    }
  }

  for (const service of services) {
    if (!service.parentId) {
      continue;
    }
    const list = servicesByParent.get(service.parentId);
    if (list) {
      list.push(service);
    } else {
      servicesByParent.set(service.parentId, [service]);
    }
  }

  const boxes = new Map<string, ArchitectureGroupBox>();
  const visiting = new Set<string>();

  const resolveGroup = (groupId: string): ArchitectureGroupBox | null => {
    const cached = boxes.get(groupId);
    if (cached) {
      return cached;
    }
    if (visiting.has(groupId)) {
      return null;
    }
    const group = groupMap.get(groupId);
    if (!group) {
      return null;
    }
    visiting.add(groupId);

    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;

    const memberServices = servicesByParent.get(groupId) ?? [];
    for (const service of memberServices) {
      const bounds = computeServiceVisualBounds(service);
      if (bounds.x1 < minX) {
        minX = bounds.x1;
      }
      if (bounds.y1 < minY) {
        minY = bounds.y1;
      }
      if (bounds.x2 > maxX) {
        maxX = bounds.x2;
      }
      if (bounds.y2 > maxY) {
        maxY = bounds.y2;
      }
    }

    const childGroupIds = childGroupsByParent.get(groupId) ?? [];
    for (const childId of childGroupIds) {
      const childBox = resolveGroup(childId);
      if (!childBox) {
        continue;
      }
      if (childBox.x < minX) {
        minX = childBox.x;
      }
      if (childBox.y < minY) {
        minY = childBox.y;
      }
      if (childBox.x + childBox.width > maxX) {
        maxX = childBox.x + childBox.width;
      }
      if (childBox.y + childBox.height > maxY) {
        maxY = childBox.y + childBox.height;
      }
    }

    visiting.delete(groupId);

    const sidePadding = Math.max(20, Math.round(safePadding * 0.6));
    const hasContent = Number.isFinite(minX) && Number.isFinite(minY);
    const contentWidth = hasContent
      ? maxX - minX + sidePadding * 2
      : safeIconSize + safePadding * 2;
    const iconAllowance = group.hasIcon ? 8 + groupIconSize + 8 : 10;
    const rightMargin = 12;
    const maxPreferredWidth = Math.max(contentWidth, safeIconSize * 4.75);

    // Determine single-line or wrapped group header dimensions.
    let measuredLabelWidth = safeNonNegative(group.labelWidth, 0);
    let measuredLabelHeight = safeNonNegative(group.labelHeight, 0);
    if (group.title && measuredLabelWidth <= 0) {
      const singleLine = estimateArchitectureTextSize(
        group.title,
        safeFontSize,
        Number.POSITIVE_INFINITY
      );
      // Apply a small font-metric safety factor so wide proportional fonts never clip.
      const paddedSingleLineWidth = Math.ceil(singleLine.width * 1.08);
      const maxSingleLineBudget = Math.max(48, maxPreferredWidth - iconAllowance - rightMargin);
      if (paddedSingleLineWidth <= maxSingleLineBudget) {
        measuredLabelWidth = paddedSingleLineWidth;
        measuredLabelHeight = singleLine.height;
      } else {
        const wrapped = estimateArchitectureTextSize(
          group.title,
          safeFontSize,
          maxSingleLineBudget
        );
        measuredLabelWidth = Math.min(maxSingleLineBudget, Math.ceil(wrapped.width * 1.04));
        measuredLabelHeight = wrapped.height;
      }
    }

    const headerWidthNeeded = iconAllowance + measuredLabelWidth + rightMargin;
    const width = Math.max(contentWidth, headerWidthNeeded);
    const titleBlockHeight = Math.max(group.hasIcon ? groupIconSize : 0, measuredLabelHeight);
    const topPadding = Math.max(safePadding, Math.ceil(titleBlockHeight + 20));
    const bottomPadding = Math.max(20, Math.round(safePadding * 0.55));

    if (!hasContent) {
      const emptyHeight = Math.max(
        safeIconSize + safePadding * 2,
        topPadding + Math.round(safeIconSize * 0.5) + bottomPadding
      );
      const emptyBox: ArchitectureGroupBox = {
        id: groupId,
        x: 0,
        y: 0,
        width,
        height: emptyHeight,
        topPadding,
        bottomPadding,
      };
      boxes.set(groupId, emptyBox);
      return emptyBox;
    }

    const extraWidth = Math.max(0, width - contentWidth);

    const x = minX - sidePadding - extraWidth / 2;
    const y = minY - topPadding;
    const height = maxY - minY + topPadding + bottomPadding;

    const resolved: ArchitectureGroupBox = {
      id: groupId,
      x,
      y,
      width,
      height,
      topPadding,
      bottomPadding,
    };
    boxes.set(groupId, resolved);
    return resolved;
  };

  for (const group of groups) {
    resolveGroup(group.id);
  }

  return boxes;
}

export interface ArchitecturePoint {
  x: number;
  y: number;
}

/**
 * Computes the exact SVG port coordinate of a service or junction node from its Cytoscape
 * position `(pos.x, pos.y)` and port direction (`L`/`R`/`T`/`B`), where the node icon spans
 * `[pos.x, pos.x + iconSize] x [pos.y, pos.y + iconSize]`.
 *
 * Computing endpoints directly from live node positions avoids Cytoscape's stale vs flushed
 * `rscratch` race after post-layout group overlap shifts.
 */
export function computeArchitecturePortPoint(
  nodePos: ArchitecturePoint,
  dir: 'L' | 'R' | 'T' | 'B',
  iconSize: number
): ArchitecturePoint {
  const safeIcon = Math.max(16, safeNonNegative(iconSize, 80));
  const half = safeIcon / 2;
  const x = Number.isFinite(nodePos.x) ? nodePos.x : 0;
  const y = Number.isFinite(nodePos.y) ? nodePos.y : 0;
  switch (dir) {
    case 'L':
      return { x, y: y + half };
    case 'R':
      return { x: x + safeIcon, y: y + half };
    case 'T':
      return { x: x + half, y };
    case 'B':
      return { x: x + half, y: y + safeIcon };
  }
}

/**
 * Computes deterministic non-overlapping subtree translations `(dx, dy)` for sibling
 * top-level architecture groups whose tight visual boxes overlap after force-directed
 * layout (e.g. when `fcose` pulls connected cross-group services closer than `2 * padding`).
 */
export function resolveTopLevelGroupOverlaps(
  topLevelBoxes: readonly ArchitectureGroupBox[],
  minGap = 32
): Map<string, ArchitectureGroupShift> {
  const safeGap = Math.max(8, safeNonNegative(minGap, 32));
  const shifts = new Map<string, ArchitectureGroupShift>();
  if (topLevelBoxes.length <= 1) {
    return shifts;
  }

  // Filter finite boxes and sort with a strict weak ordering for deterministic separation.
  const working = topLevelBoxes
    .filter(
      (box) =>
        Number.isFinite(box.x) &&
        Number.isFinite(box.y) &&
        Number.isFinite(box.width) &&
        Number.isFinite(box.height) &&
        box.width >= 0 &&
        box.height >= 0
    )
    .map((box) => ({
      id: box.id,
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
      dx: 0,
      dy: 0,
    }))
    .sort((a, b) => a.x - b.x || a.y - b.y || a.id.localeCompare(b.id));

  if (working.length <= 1) {
    return shifts;
  }

  // Bounded relaxation passes with exact directional clearance (clears even fully contained boxes in 1 pass).
  // For large group counts (> 120), use X sweep-line pruning + pair budget to avoid O(G^2) hangs while
  // keeping normal diagrams (<= 120 top-level groups) bit-for-bit identical.
  const isLargeGroupSet = working.length > 120;
  const maxPasses = isLargeGroupSet ? 2 : 6;
  const maxPairChecks = 50_000;
  let pairChecks = 0;

  for (let pass = 0; pass < maxPasses; pass++) {
    if (isLargeGroupSet && pass > 0) {
      working.sort((a, b) => a.x - b.x || a.y - b.y || a.id.localeCompare(b.id));
    }
    // Since boxes only ever shift right (pushX >= 0), passStartX is non-decreasing and
    // working[k].x >= passStartX[k] >= passStartX[j] for every k >= j.
    const passStartX = isLargeGroupSet ? working.map((item) => item.x) : undefined;
    let moved = false;
    let budgetExceeded = false;
    for (let i = 0; i < working.length; i++) {
      const a = working[i];
      for (let j = i + 1; j < working.length; j++) {
        const b = working[j];
        if (passStartX) {
          if (passStartX[j] >= a.x + a.width + safeGap) {
            break;
          }
          pairChecks++;
          if (pairChecks > maxPairChecks) {
            budgetExceeded = true;
            break;
          }
        }

        const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) + safeGap;
        const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) + safeGap;

        if (overlapX > 0 && overlapY > 0) {
          const aCx = a.x + a.width / 2;
          const aCy = a.y + a.height / 2;
          const bCx = b.x + b.width / 2;
          const bCy = b.y + b.height / 2;

          // Compute exact distance required to completely clear the sibling on each axis.
          const pushX = Math.ceil(
            bCx >= aCx ? a.x + a.width + safeGap - b.x : b.x + b.width + safeGap - a.x
          );
          const pushY = Math.ceil(
            bCy >= aCy ? a.y + a.height + safeGap - b.y : b.y + b.height + safeGap - a.y
          );

          if (pushX <= pushY) {
            if (bCx >= aCx) {
              b.x += pushX;
              b.dx += pushX;
            } else {
              a.x += pushX;
              a.dx += pushX;
            }
          } else {
            if (bCy >= aCy) {
              b.y += pushY;
              b.dy += pushY;
            } else {
              a.y += pushY;
              a.dy += pushY;
            }
          }
          moved = true;
        }
      }
      if (budgetExceeded) {
        break;
      }
    }
    if (!moved || budgetExceeded) {
      break;
    }
  }

  for (const item of working) {
    if (item.dx !== 0 || item.dy !== 0) {
      shifts.set(item.id, { groupId: item.id, dx: item.dx, dy: item.dy });
    }
  }
  return shifts;
}

/**
 * Computes safe edge label wrapping width with a readable minimum floor so labels on short
 * edges never collapse into 1-character vertical strips.
 */
export function computeArchitectureEdgeLabelWidth(
  axis: 'X' | 'Y' | 'XY',
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  iconSize: number
): number {
  const safeIcon = Math.max(24, safeNonNegative(iconSize, 80));
  const minWidth = Math.max(64, safeIcon * 0.9);
  const rawSpan =
    axis === 'X'
      ? Math.abs(startX - endX) - 16
      : axis === 'Y'
        ? Math.abs(startY - endY) / 1.4
        : Math.abs(startX - endX) / 1.8;
  return Math.max(minWidth, Number.isFinite(rawSpan) ? rawSpan : minWidth);
}

/**
 * Computes safe cross-group and same-group ideal edge lengths for `fcose` layout,
 * ensuring multi-line service labels and group padding have enough space to prevent
 * adjacent group overlaps and vertical service-label collisions.
 */
export function computeArchitectureEdgeSpacing(
  iconSize: number,
  padding: number,
  idealEdgeLengthMultiplier: number,
  maxServiceLabelHeight: number
): {
  sameGroupIdealLength: number;
  sameGroupVerticalGap: number;
  crossGroupIdealLength: number;
  crossGroupHorizontalGap: number;
} {
  const safeIcon = Math.max(24, safeNonNegative(iconSize, 80));
  const safePadding = Math.max(16, safeNonNegative(padding, 40));
  const safeMultiplier =
    Number.isFinite(idealEdgeLengthMultiplier) && idealEdgeLengthMultiplier > 0
      ? idealEdgeLengthMultiplier
      : 2;
  const safeLabelHeight = safeNonNegative(maxServiceLabelHeight, 0);

  const baseSameGroup = safeMultiplier * safeIcon;
  // Only expand vertical spacing when multi-line labels exceed a standard 1-line label (~28px).
  const extraVertical = Math.max(0, Math.ceil(safeLabelHeight - 28));
  const sameGroupIdealLength = baseSameGroup;
  const sameGroupVerticalGap = baseSameGroup + extraVertical;
  // Cross-group edges must bridge both groups' border padding cleanly.
  const crossGroupIdealLength = Math.max(0.5 * safeIcon, safePadding * 2 + 32);
  const crossGroupHorizontalGap = Math.max(baseSameGroup, baseSameGroup + safePadding * 2);

  return {
    sameGroupIdealLength,
    sameGroupVerticalGap,
    crossGroupIdealLength,
    crossGroupHorizontalGap,
  };
}

/**
 * Singularity-free vector projection for Cytoscape 90-degree bent (`segments`) edges.
 * Guards against vertical edges (`source.x === target.x`), zero-length edges, and floating-point
 * cancellation under `Math.sqrt`, never returning `NaN` or `Infinity`.
 */
export function computeArchitectureSegmentWeights(
  source: { x: number; y: number },
  target: { x: number; y: number },
  pointX: number,
  pointY: number
): { distances: number; weights: number } {
  const dx = target.x - source.x;
  const dy = target.y - source.y;
  const distSquared = dx * dx + dy * dy;
  if (!Number.isFinite(distSquared) || distSquared <= 1e-9) {
    return { distances: 0, weights: 0.5 };
  }
  const distance = Math.sqrt(distSquared);
  const px = pointX - source.x;
  const py = pointY - source.y;
  const cross = dx * py - dy * px;
  const dot = dx * px + dy * py;
  const distances = cross / distance;
  const weights = dot / distSquared;
  return {
    distances: Number.isFinite(distances) ? distances : 0,
    weights: Number.isFinite(weights) ? weights : 0.5,
  };
}
