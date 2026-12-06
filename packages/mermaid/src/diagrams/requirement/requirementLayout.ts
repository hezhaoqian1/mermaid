export interface RequirementRowMetrics {
  width: number;
  height: number;
  localX: number;
  localY: number;
}

export interface RequirementRowPlacement {
  topY: number;
  width: number;
  height: number;
  localX: number;
  localY: number;
  translateX: number;
  translateY: number;
}

export interface RequirementBoxLayout {
  totalWidth: number;
  totalHeight: number;
  boxX: number;
  boxY: number;
  dividerY: number | null;
  headerPlacements: RequirementRowPlacement[];
  bodyPlacements: RequirementRowPlacement[];
}

export const DEFAULT_REQUIREMENT_MAX_CONTENT_WIDTH = 360;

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

/**
 * Estimates single-line or wrapped text dimensions in O(L) time without DOM queries.
 * Used for jsdom fallback when `getBoundingClientRect()` / `getBBox()` returns zero dimensions.
 */
export function estimateRequirementTextSize(
  text: string,
  fontSize = 16,
  maxWidth = DEFAULT_REQUIREMENT_MAX_CONTENT_WIDTH
): { width: number; height: number } {
  const safeFont = Math.max(8, safeNonNegative(fontSize, 16));
  const trimmed = text.trim();
  if (!trimmed) {
    return { width: 0, height: 0 };
  }

  const lines = trimmed.split(/\r?\n|<br\s*\/?>/i);
  const safeMaxWidth =
    Number.isFinite(maxWidth) && maxWidth > 0 ? Math.max(safeFont * 4, maxWidth) : 0;

  let widestLine = 0;
  let totalLines = 0;
  for (const rawLine of lines) {
    let lineWidth = 0;
    const clean = rawLine
      .trim()
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&amp;/gi, '&');
    for (let i = 0; i < clean.length; i++) {
      const code = clean.charCodeAt(i);
      lineWidth += isWideCharacter(code) ? safeFont * 1.02 : safeFont * 0.56;
    }
    if (safeMaxWidth > 0 && lineWidth > safeMaxWidth) {
      const wrapped = Math.max(1, Math.ceil(lineWidth / (safeMaxWidth * 0.92)));
      totalLines += wrapped;
      const effective = Math.min(lineWidth, safeMaxWidth);
      if (effective > widestLine) {
        widestLine = effective;
      }
    } else {
      totalLines += 1;
      if (lineWidth > widestLine) {
        widestLine = lineWidth;
      }
    }
  }

  return {
    width: Math.ceil(widestLine),
    height: Math.ceil(totalLines * safeFont * 1.45),
  };
}

/**
 * Computes the wrapping width ceiling for a single requirement/element field so short fields
 * stay single-line (zero drift) while long CJK/English descriptions wrap cleanly instead of
 * stretching boxes into ultra-wide billboards.
 */
export function computeRequirementWrapWidth(
  measuredSingleLineWidth: number,
  maxContentWidth = DEFAULT_REQUIREMENT_MAX_CONTENT_WIDTH
): number {
  const safeMax = Math.max(
    160,
    safeNonNegative(maxContentWidth, DEFAULT_REQUIREMENT_MAX_CONTENT_WIDTH)
  );
  const safeMeasured = safeNonNegative(measuredSingleLineWidth, 0);
  if (safeMeasured <= 0) {
    return safeMax;
  }
  if (safeMeasured <= safeMax) {
    // Allow generous headroom so short labels never wrap spuriously due to metric variance.
    return Math.min(safeMax, Math.ceil(safeMeasured + 32));
  }
  return safeMax;
}

/**
 * Computes exact top-down non-overlapping placements for requirement/element header rows,
 * divider line, and body rows. Eliminates multi-line `-height / 2` upward collisions,
 * divider hits, and `htmlLabels: false` horizontal misalignments in O(R) time.
 */
export function computeRequirementBoxLayout(
  headerRows: readonly RequirementRowMetrics[],
  bodyRows: readonly RequirementRowMetrics[],
  options?: {
    horizontalPadding?: number;
    verticalPadding?: number;
    headerRowGap?: number;
    headerBodyGap?: number;
    bodyRowGap?: number;
    minWidth?: number;
  }
): RequirementBoxLayout {
  const horizontalPadding = Math.max(8, safeNonNegative(options?.horizontalPadding, 18));
  const verticalPadding = Math.max(8, safeNonNegative(options?.verticalPadding, 14));
  const headerRowGap = safeNonNegative(options?.headerRowGap, 4);
  const headerBodyGap = Math.max(12, safeNonNegative(options?.headerBodyGap, 20));
  const bodyRowGap = safeNonNegative(options?.bodyRowGap, 6);
  const minWidth = safeNonNegative(options?.minWidth, 0);

  const sanitizedHeaders: RequirementRowMetrics[] = headerRows.map((row) => ({
    width: safeNonNegative(row.width, 0),
    height: safeNonNegative(row.height, 0),
    localX: Number.isFinite(row.localX) ? row.localX : 0,
    localY: Number.isFinite(row.localY) ? row.localY : 0,
  }));
  const sanitizedBodies: RequirementRowMetrics[] = bodyRows.map((row) => ({
    width: safeNonNegative(row.width, 0),
    height: safeNonNegative(row.height, 0),
    localX: Number.isFinite(row.localX) ? row.localX : 0,
    localY: Number.isFinite(row.localY) ? row.localY : 0,
  }));

  let maxContentWidth = 0;
  for (const row of sanitizedHeaders) {
    if (row.width > maxContentWidth) {
      maxContentWidth = row.width;
    }
  }
  for (const row of sanitizedBodies) {
    if (row.width > maxContentWidth) {
      maxContentWidth = row.width;
    }
  }

  const totalWidth = Math.max(minWidth, Math.ceil(maxContentWidth + horizontalPadding * 2));

  let cursorY = verticalPadding;
  const headerTopOffsets: number[] = [];
  for (let i = 0; i < sanitizedHeaders.length; i++) {
    headerTopOffsets.push(cursorY);
    cursorY += sanitizedHeaders[i].height;
    if (i < sanitizedHeaders.length - 1) {
      cursorY += headerRowGap;
    }
  }

  let dividerOffsetY: number | null = null;
  const bodyTopOffsets: number[] = [];
  if (sanitizedBodies.length > 0) {
    dividerOffsetY = cursorY + headerBodyGap / 2;
    cursorY += headerBodyGap;
    for (let i = 0; i < sanitizedBodies.length; i++) {
      bodyTopOffsets.push(cursorY);
      cursorY += sanitizedBodies[i].height;
      if (i < sanitizedBodies.length - 1) {
        cursorY += bodyRowGap;
      }
    }
  }

  const totalHeight = Math.ceil(cursorY + verticalPadding);
  const boxX = -totalWidth / 2;
  const boxY = -totalHeight / 2;
  const dividerY = dividerOffsetY !== null ? boxY + dividerOffsetY : null;

  const headerPlacements: RequirementRowPlacement[] = [];
  for (const [i, row] of sanitizedHeaders.entries()) {
    const topY = boxY + headerTopOffsets[i];
    // Center header row horizontally at x = 0 regardless of local text-anchor origin.
    const targetLeft = -row.width / 2;
    headerPlacements.push({
      topY,
      width: row.width,
      height: row.height,
      localX: row.localX,
      localY: row.localY,
      translateX: targetLeft - row.localX,
      translateY: topY - row.localY,
    });
  }

  const bodyPlacements: RequirementRowPlacement[] = [];
  const bodyTargetLeft = boxX + horizontalPadding;
  for (const [i, row] of sanitizedBodies.entries()) {
    const topY = boxY + bodyTopOffsets[i];
    bodyPlacements.push({
      topY,
      width: row.width,
      height: row.height,
      localX: row.localX,
      localY: row.localY,
      translateX: bodyTargetLeft - row.localX,
      translateY: topY - row.localY,
    });
  }

  return {
    totalWidth,
    totalHeight,
    boxX,
    boxY,
    dividerY,
    headerPlacements,
    bodyPlacements,
  };
}
