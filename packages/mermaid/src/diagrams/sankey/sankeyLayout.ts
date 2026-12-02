export interface SankeyLayoutNodeInput {
  id: string;
  value: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  layer?: number;
}

export interface SankeyLabelLayoutOptions {
  width: number;
  height: number;
  labelStyle: string;
  centralNodeLayer: number;
  showValues: boolean;
  prefix: string;
  suffix: string;
  fontSize?: number;
  valueFontSize?: number;
  labelGap?: number;
  measureWidth?: (text: string, fontSize: number) => number;
}

export interface SankeyLabelPlacement {
  x: number;
  y: number;
  anchor: 'start' | 'end';
  titleLines: string[];
  valueLine?: string;
  fontSize: number;
  valueFontSize: number;
  titleLineHeight: number;
  valueLineHeight: number;
  blockHeight: number;
}

const DEFAULT_FONT_SIZE = 14;
const DEFAULT_VALUE_FONT_SIZE = 12;
const DEFAULT_LABEL_GAP = 6;
const MIN_VERTICAL_GAP = 4;
const CORRIDOR_SAFETY_MARGIN = 10;
const MIN_WRAP_WIDTH = 72;
const SHARED_CORRIDOR_GAP = 16;

const CJK_WIDE_RE = /[\u3000-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/;
const NARROW_ASCII_RE = /[ ',.1:;Ifijlrt]/;
const UPPER_OR_WIDE_ASCII_RE = /[#%&@MW]/;

function charWidthRatio(ch: string): number {
  if (CJK_WIDE_RE.test(ch)) {
    return 1.0;
  }
  if (NARROW_ASCII_RE.test(ch)) {
    return 0.34;
  }
  if (UPPER_OR_WIDE_ASCII_RE.test(ch)) {
    return 0.78;
  }
  return 0.56;
}

export function estimateSankeyTextWidth(text: string, fontSize: number): number {
  if (!text || !Number.isFinite(fontSize) || fontSize <= 0) {
    return 0;
  }
  let sum = 0;
  for (const ch of [...text]) {
    sum += charWidthRatio(ch);
  }
  return sum * fontSize;
}

export function formatSankeyValue(value: number, prefix: string, suffix: string): string {
  const safeValue = Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
  return `${prefix}${safeValue}${suffix}`;
}

/**
 * Wraps a Sankey node title within `maxWidth` using balanced word-aware breaks.
 * Returns `[text]` untouched when it already fits (strict zero-drift fast path).
 */
export function wrapSankeyLabelLines(
  text: string,
  measuredWidth: number,
  maxWidth: number
): string[] {
  if (
    !text?.trim() ||
    !Number.isFinite(measuredWidth) ||
    !Number.isFinite(maxWidth) ||
    maxWidth <= 0 ||
    measuredWidth <= maxWidth
  ) {
    return text ? [text] : [];
  }

  const chars = [...text];
  if (chars.length <= 1) {
    return [text];
  }

  let totalRaw = 0;
  for (const ch of chars) {
    totalRaw += charWidthRatio(ch);
  }
  if (totalRaw <= 0) {
    return [text];
  }
  const scale = measuredWidth / totalRaw;
  const measureLocal = (segment: string): number => {
    let sum = 0;
    for (const ch of [...segment]) {
      sum += charWidthRatio(ch) * scale;
    }
    return sum;
  };

  // Tokenize into words/punctuation chunks separated by whitespace (and split CJK per-char).
  interface Token {
    text: string;
    width: number;
    isSpace: boolean;
  }

  const tokens: Token[] = [];
  let idx = 0;
  while (idx < chars.length) {
    const ch = chars[idx];
    if (/\s/.test(ch)) {
      tokens.push({ text: ch, width: charWidthRatio(ch) * scale, isSpace: true });
      idx++;
    } else if (CJK_WIDE_RE.test(ch)) {
      tokens.push({ text: ch, width: charWidthRatio(ch) * scale, isSpace: false });
      idx++;
    } else {
      let end = idx + 1;
      while (end < chars.length && !/\s/.test(chars[end]) && !CJK_WIDE_RE.test(chars[end])) {
        // Allow clean break right after a hyphen or slash inside long compound identifiers.
        const prev = chars[end - 1];
        if ((prev === '-' || prev === '/') && end - idx > 1) {
          break;
        }
        end++;
      }
      const word = chars.slice(idx, end).join('');
      tokens.push({ text: word, width: measureLocal(word), isSpace: false });
      idx = end;
    }
  }

  // Split any single over-wide token so no line ever exceeds maxWidth.
  const flatTokens: Token[] = [];
  for (const token of tokens) {
    if (token.width <= maxWidth || token.text.length <= 1) {
      flatTokens.push(token);
      continue;
    }
    let chunk = '';
    let chunkWidth = 0;
    for (const ch of [...token.text]) {
      const charWidth = charWidthRatio(ch) * scale;
      if (chunk.length > 0 && chunkWidth + charWidth > maxWidth) {
        flatTokens.push({ text: chunk, width: chunkWidth, isSpace: false });
        chunk = ch;
        chunkWidth = charWidth;
      } else {
        chunk += ch;
        chunkWidth += charWidth;
      }
    }
    if (chunk.length > 0) {
      flatTokens.push({ text: chunk, width: chunkWidth, isSpace: false });
    }
  }

  const estimatedLines = Math.max(2, Math.ceil(measuredWidth / maxWidth));
  if (estimatedLines === 2 && flatTokens.length >= 2) {
    // O(T) prefix-width scan to find the most balanced 2-line split whose both halves fit maxWidth.
    const tokenCount = flatTokens.length;
    const prefixWidths = new Float64Array(tokenCount + 1);
    const prevNonSpace = new Int32Array(tokenCount);
    const nextNonSpace = new Int32Array(tokenCount);

    let lastNonSpaceSeen = -1;
    for (let i = 0; i < tokenCount; i++) {
      prefixWidths[i + 1] = prefixWidths[i] + flatTokens[i].width;
      if (!flatTokens[i].isSpace) {
        lastNonSpaceSeen = i;
      }
      prevNonSpace[i] = lastNonSpaceSeen;
    }

    let nextNonSpaceSeen = tokenCount;
    for (let i = tokenCount - 1; i >= 0; i--) {
      if (!flatTokens[i].isSpace) {
        nextNonSpaceSeen = i;
      }
      nextNonSpace[i] = nextNonSpaceSeen;
    }

    const firstNonSpace = nextNonSpace[0];
    const lastNonSpace = prevNonSpace[tokenCount - 1];
    let bestLeftEnd = -1;
    let bestRightStart = -1;
    let bestMaxHalf = Infinity;

    if (firstNonSpace < lastNonSpace) {
      for (let i = firstNonSpace; i < lastNonSpace; i++) {
        const leftEnd = prevNonSpace[i];
        const rightStart = nextNonSpace[i + 1];
        if (leftEnd < firstNonSpace || rightStart > lastNonSpace || leftEnd >= rightStart) {
          continue;
        }
        const leftW = prefixWidths[leftEnd + 1] - prefixWidths[firstNonSpace];
        const rightW = prefixWidths[lastNonSpace + 1] - prefixWidths[rightStart];
        if (leftW <= maxWidth && rightW <= maxWidth) {
          const worst = Math.max(leftW, rightW);
          if (worst < bestMaxHalf) {
            bestMaxHalf = worst;
            bestLeftEnd = leftEnd;
            bestRightStart = rightStart;
          }
        }
      }
    }

    if (bestLeftEnd >= firstNonSpace && bestRightStart <= lastNonSpace) {
      const leftText = flatTokens
        .slice(firstNonSpace, bestLeftEnd + 1)
        .map((t) => t.text)
        .join('')
        .trim();
      const rightText = flatTokens
        .slice(bestRightStart, lastNonSpace + 1)
        .map((t) => t.text)
        .join('')
        .trim();
      if (leftText && rightText) {
        return [leftText, rightText];
      }
    }
  }

  const balancedTarget = Math.min(maxWidth, (measuredWidth / estimatedLines) * 1.15);

  const lines: Token[][] = [];
  let current: Token[] = [];
  let currentWidth = 0;
  let remainingWidth = measuredWidth;

  for (const token of flatTokens) {
    remainingWidth -= token.width;
    if (current.length === 0 && token.isSpace) {
      continue;
    }
    const lineLimit = remainingWidth > balancedTarget * 0.35 ? balancedTarget : maxWidth;
    if (current.length > 0 && currentWidth + token.width > lineLimit) {
      while (current.length > 0 && current[current.length - 1].isSpace) {
        current.pop();
      }
      if (current.length > 0) {
        lines.push(current);
      }
      current = [];
      currentWidth = 0;
      if (!token.isSpace) {
        current.push(token);
        currentWidth = token.width;
      }
    } else {
      current.push(token);
      currentWidth += token.width;
    }
  }

  while (current.length > 0 && current[current.length - 1].isSpace) {
    current.pop();
  }
  if (current.length > 0) {
    lines.push(current);
  }

  const result = lines
    .map((line) =>
      line
        .map((t) => t.text)
        .join('')
        .trim()
    )
    .filter(Boolean);
  return result.length > 0 ? result : [text];
}

interface ColumnBucket {
  x0: number;
  x1: number;
  nodeIndices: number[];
}

function buildColumns(nodes: readonly SankeyLayoutNodeInput[]): {
  columns: ColumnBucket[];
  nodeColumnIndex: number[];
} {
  const columns: ColumnBucket[] = [];
  const nodeColumnIndex = Array.from<number>({ length: nodes.length }).fill(0);
  if (nodes.length === 0) {
    return { columns, nodeColumnIndex };
  }

  // O(N log N) sort by x0 followed by a single linear merge pass into column buckets.
  const order = Array.from({ length: nodes.length }, (_, idx) => idx);
  order.sort((a, b) => {
    const ax = Number.isFinite(nodes[a].x0) ? nodes[a].x0 : 0;
    const bx = Number.isFinite(nodes[b].x0) ? nodes[b].x0 : 0;
    return ax - bx || a - b;
  });

  for (const idx of order) {
    const node = nodes[idx];
    const x0 = Number.isFinite(node.x0) ? node.x0 : 0;
    const x1 = Number.isFinite(node.x1) ? node.x1 : x0;
    const lastCol = columns.at(-1);
    if (lastCol && Math.abs(x0 - lastCol.x0) <= 2) {
      lastCol.x1 = Math.max(lastCol.x1, x1);
      lastCol.nodeIndices.push(idx);
      nodeColumnIndex[idx] = columns.length - 1;
    } else {
      const colIdx = columns.length;
      columns.push({ x0, x1, nodeIndices: [idx] });
      nodeColumnIndex[idx] = colIdx;
    }
  }

  return { columns, nodeColumnIndex };
}

interface VerticalLabelEntry {
  nodeIndex: number;
  targetY: number;
  halfHeight: number;
}

/**
 * Resolves 1D vertical overlaps for labels sharing a column+side lane while keeping
 * non-overlapping labels strictly at their original `(y0 + y1) / 2` center.
 */
export function resolveSankeyColumnLabelYs(
  entries: readonly VerticalLabelEntry[],
  canvasHeight: number,
  minGap = MIN_VERTICAL_GAP
): Map<number, number> {
  const result = new Map<number, number>();
  if (entries.length === 0) {
    return result;
  }

  const sorted = [...entries].sort((a, b) => a.targetY - b.targetY || a.nodeIndex - b.nodeIndex);
  let hasOverlap = false;
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (curr.targetY - curr.halfHeight < prev.targetY + prev.halfHeight + minGap) {
      hasOverlap = true;
      break;
    }
  }

  if (!hasOverlap) {
    for (const entry of sorted) {
      result.set(entry.nodeIndex, entry.targetY);
    }
    return result;
  }

  const ys = sorted.map((e) => e.targetY);
  // Forward sweep: push overlapping neighbors downward.
  for (let i = 1; i < sorted.length; i++) {
    const minY = ys[i - 1] + sorted[i - 1].halfHeight + minGap + sorted[i].halfHeight;
    if (ys[i] < minY) {
      ys[i] = minY;
    }
  }

  // Gentle upward relaxation if the bottom cluster pushed past the bottom of the canvas:
  // tighten only the colliding bottom cluster so isolated upper labels stay anchored.
  const maxBottom = Number.isFinite(canvasHeight) && canvasHeight > 0 ? canvasHeight : Infinity;
  const lastIdx = sorted.length - 1;
  const bottomOverflow = ys[lastIdx] + sorted[lastIdx].halfHeight - maxBottom;
  if (bottomOverflow > 0) {
    ys[lastIdx] = Math.max(sorted[lastIdx].halfHeight, maxBottom - sorted[lastIdx].halfHeight);
    for (let i = lastIdx - 1; i >= 0; i--) {
      const maxY = ys[i + 1] - sorted[i + 1].halfHeight - minGap - sorted[i].halfHeight;
      if (ys[i] > maxY) {
        ys[i] = maxY;
      }
    }
    // If tightening pushed the top label above y=0, clamp top back to halfHeight and sweep down.
    if (ys[0] < sorted[0].halfHeight) {
      ys[0] = sorted[0].halfHeight;
      for (let i = 1; i < sorted.length; i++) {
        const minY = ys[i - 1] + sorted[i - 1].halfHeight + minGap + sorted[i].halfHeight;
        if (ys[i] < minY) {
          ys[i] = minY;
        }
      }
    }
  }

  for (const [i, entry] of sorted.entries()) {
    result.set(entry.nodeIndex, ys[i]);
  }
  return result;
}

/**
 * Computes collision-free Sankey node label placements across all columns:
 * - Renders `showValues` values on a dedicated second line via `<tspan>` instead of raw `\n`.
 * - Eliminates head-on shared-corridor collisions in dense `legacy` graphs while preserving
 *   strict zero-drift for short non-colliding graphs.
 * - Wraps interior labels to stay strictly inside their column corridor (zero node-bar hits).
 * - Resolves vertical collisions for densely stacked narrow-band nodes.
 */
export function computeSankeyLabelPlacements(
  nodes: readonly SankeyLayoutNodeInput[],
  options: SankeyLabelLayoutOptions
): SankeyLabelPlacement[] {
  if (nodes.length === 0) {
    return [];
  }

  const fontSize =
    Number.isFinite(options.fontSize) && (options.fontSize ?? 0) > 0
      ? options.fontSize!
      : DEFAULT_FONT_SIZE;
  const valueFontSize =
    Number.isFinite(options.valueFontSize) && (options.valueFontSize ?? 0) > 0
      ? options.valueFontSize!
      : DEFAULT_VALUE_FONT_SIZE;
  const labelGap =
    Number.isFinite(options.labelGap) && (options.labelGap ?? 0) >= 0
      ? options.labelGap!
      : DEFAULT_LABEL_GAP;
  const measureWidth = options.measureWidth ?? estimateSankeyTextWidth;
  const titleLineHeight = Math.round(fontSize * 1.2);
  const valueLineHeight = Math.round(valueFontSize * 1.25);

  const { columns, nodeColumnIndex } = buildColumns(nodes);
  const colCount = columns.length;

  const titleWidths = nodes.map((n) => measureWidth(n.id, fontSize));
  const valueTexts = nodes.map((n) =>
    options.showValues ? formatSankeyValue(n.value, options.prefix, options.suffix) : undefined
  );
  const valueWidths = valueTexts.map((v) => (v ? measureWidth(v, valueFontSize) : 0));
  const fullLabelWidths = nodes.map((_, i) => Math.max(titleWidths[i], valueWidths[i]));

  // Step 1: Determine initial anchor side per node (matching upstream legacy / outlined rules).
  const initialSides: ('left' | 'right')[] = nodes.map((node) => {
    if (options.labelStyle === 'outlined') {
      const layer = node.layer ?? 0;
      return layer < options.centralNodeLayer ? 'left' : 'right';
    }
    return node.x0 < options.width / 2 ? 'right' : 'left';
  });

  // Step 2: Detect head-on shared-corridor collisions in legacy mode with >= 3 columns.
  const sides = [...initialSides];
  if (options.labelStyle !== 'outlined' && colCount >= 3) {
    let hasSharedCorridorCollision = false;
    for (let c = 0; c < colCount - 1; c++) {
      const leftCol = columns[c];
      const rightCol = columns[c + 1];
      const corridorWidth = rightCol.x0 - leftCol.x1 - 2 * labelGap;
      let maxFromLeft = 0;
      let maxFromRight = 0;
      for (const idx of leftCol.nodeIndices) {
        if (sides[idx] === 'right' && fullLabelWidths[idx] > maxFromLeft) {
          maxFromLeft = fullLabelWidths[idx];
        }
      }
      for (const idx of rightCol.nodeIndices) {
        if (sides[idx] === 'left' && fullLabelWidths[idx] > maxFromRight) {
          maxFromRight = fullLabelWidths[idx];
        }
      }
      if (
        maxFromLeft > 0 &&
        maxFromRight > 0 &&
        maxFromLeft + maxFromRight + SHARED_CORRIDOR_GAP > corridorWidth
      ) {
        hasSharedCorridorCollision = true;
        break;
      }
    }

    if (hasSharedCorridorCollision) {
      // Assign every column its own dedicated right-facing lane (col 0..K-2 own their corridor;
      // rightmost column K-1 sits cleanly in the exterior right margin with zero opposing labels).
      for (let i = 0; i < sides.length; i++) {
        sides[i] = 'right';
      }
    }
  }

  // Step 3: Precompute per-column opposing-side presence in O(N) for O(1) corridor checks.
  const colHasLeft = Array.from<boolean>({ length: colCount }).fill(false);
  const colHasRight = Array.from<boolean>({ length: colCount }).fill(false);
  for (let i = 0; i < nodes.length; i++) {
    if (sides[i] === 'left') {
      colHasLeft[nodeColumnIndex[i]] = true;
    } else {
      colHasRight[nodeColumnIndex[i]] = true;
    }
  }

  const placements: SankeyLabelPlacement[] = [];
  const laneBuckets = new Map<string, VerticalLabelEntry[]>();

  for (const [i, node] of nodes.entries()) {
    const colIdx = nodeColumnIndex[i];
    const side = sides[i];
    const anchor: 'start' | 'end' = side === 'right' ? 'start' : 'end';
    const x = side === 'right' ? node.x1 + labelGap : node.x0 - labelGap;

    let maxCorridorWidth = Infinity;
    if (side === 'right' && colIdx < colCount - 1) {
      const nextCol = columns[colIdx + 1];
      const rawCorridor = nextCol.x0 - node.x1 - 2 * labelGap;
      const opposingInNextCol = colHasLeft[colIdx + 1];
      maxCorridorWidth = opposingInNextCol
        ? Math.max(MIN_WRAP_WIDTH, Math.floor((rawCorridor - SHARED_CORRIDOR_GAP) / 2))
        : Math.max(MIN_WRAP_WIDTH, Math.floor(rawCorridor - CORRIDOR_SAFETY_MARGIN));
    } else if (side === 'left' && colIdx > 0) {
      const prevCol = columns[colIdx - 1];
      const rawCorridor = node.x0 - prevCol.x1 - 2 * labelGap;
      const opposingInPrevCol = colHasRight[colIdx - 1];
      maxCorridorWidth = opposingInPrevCol
        ? Math.max(MIN_WRAP_WIDTH, Math.floor((rawCorridor - SHARED_CORRIDOR_GAP) / 2))
        : Math.max(MIN_WRAP_WIDTH, Math.floor(rawCorridor - CORRIDOR_SAFETY_MARGIN));
    }

    const titleLines =
      Number.isFinite(maxCorridorWidth) && titleWidths[i] > maxCorridorWidth
        ? wrapSankeyLabelLines(node.id, titleWidths[i], maxCorridorWidth)
        : [node.id];

    const valueLine = valueTexts[i];
    const blockHeight =
      titleLines.length * titleLineHeight + (valueLine !== undefined ? valueLineHeight : 0);
    const targetY =
      ((Number.isFinite(node.y0) ? node.y0 : 0) + (Number.isFinite(node.y1) ? node.y1 : 0)) / 2;

    placements.push({
      x,
      y: targetY,
      anchor,
      titleLines,
      valueLine,
      fontSize,
      valueFontSize,
      titleLineHeight,
      valueLineHeight,
      blockHeight,
    });

    const laneKey = `${colIdx}:${side}`;
    let lane = laneBuckets.get(laneKey);
    if (!lane) {
      lane = [];
      laneBuckets.set(laneKey, lane);
    }
    lane.push({
      nodeIndex: i,
      targetY,
      halfHeight: blockHeight / 2,
    });
  }

  // Step 4: Resolve vertical collisions within each column+side lane.
  for (const laneEntries of laneBuckets.values()) {
    const resolvedYs = resolveSankeyColumnLabelYs(laneEntries, options.height, MIN_VERTICAL_GAP);
    for (const [nodeIdx, y] of resolvedYs.entries()) {
      placements[nodeIdx].y = y;
    }
  }

  return placements;
}
