export interface RectBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface PointLabelInput {
  x: number;
  y: number;
  radius: number;
  defaultLabelX: number;
  defaultLabelY: number;
  labelW: number;
  labelH: number;
  textPadding: number;
}

export interface PointLabelPlacement {
  x: number;
  y: number;
  moved: boolean;
}

export interface AxisClampResult {
  x: number;
  y: number;
  changed: boolean;
}

export interface AxisLabelInput {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  rotation: number;
  verticalPos: 'left' | 'center' | 'right';
}

export interface AxisLabelResolved {
  x: number;
  y: number;
  lines: string[];
  changed: boolean;
}

const CLOSING_PUNCTUATION = new Set([
  '）',
  ')',
  '】',
  ']',
  '》',
  '〉',
  '」',
  '』',
  '”',
  '’',
  '，',
  ',',
  '。',
  '.',
  '、',
  '：',
  ':',
  '；',
  ';',
  '！',
  '!',
  '？',
  '?',
  '%',
  '％',
]);

const OPENING_PUNCTUATION = new Set(['（', '(', '【', '[', '《', '〈', '「', '『', '“', '‘']);
const MAX_BOUND_PUNCTUATION = 2;

const CJK_WIDE_RE = /[\u3000-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/;
const NARROW_ASCII_RE = /[ ,.1:;Ifijlrt]/;
const ASCII_WORD_CHAR_RE = /[\w-]/;

const PLOT_EDGE_PADDING = 4;
const AXIS_PAIR_GAP = 10;
const LABEL_SEPARATION = 2;
const DOT_CLEARANCE = 2;
const GRID_CELL_SIZE = 64;
const MIN_GRID_CELL_SIZE = 16;
const MAX_GRID_CELLS_PER_AXIS = 16;
const MAX_CELLS_PER_INSERT = 25;
const MAX_ITEMS_PER_CELL = 48;
const PACKED_COORD_LIMIT = 1_000_000;
const PACKED_COORD_OFFSET = 1_048_576;
const PACKED_COORD_STRIDE = 2_097_152;

function charWeight(ch: string): number {
  if (CJK_WIDE_RE.test(ch)) {
    return 1;
  }
  if (NARROW_ASCII_RE.test(ch)) {
    return 0.35;
  }
  return 0.58;
}

/**
 * Splits `text` into balanced lines fitting within `maxWidth` using per-character
 * weights calibrated against the real measured single-line width `measuredWidth`.
 * Returns `[text]` untouched when the text already fits (strict zero-drift fast path).
 */
export function wrapQuadrantTextLines(
  text: string,
  measuredWidth: number,
  maxWidth: number
): string[] {
  if (
    !text?.trim() ||
    !Number.isFinite(measuredWidth) ||
    !Number.isFinite(maxWidth) ||
    measuredWidth <= maxWidth ||
    maxWidth <= 0
  ) {
    return text ? [text] : [];
  }

  const chars = [...text];
  if (chars.length <= 1) {
    return [text];
  }

  const rawWeights = chars.map(charWeight);
  const totalRaw = rawWeights.reduce((acc, w) => acc + w, 0);
  if (totalRaw <= 0) {
    return [text];
  }
  const scale = measuredWidth / totalRaw;
  const widths = rawWeights.map((w) => w * scale);

  // Target a balanced split across the minimum required number of lines so a
  // slightly overflowing title breaks evenly (e.g. 14 + 12) instead of 24 + 2.
  const estLineCount = Math.max(2, Math.ceil(measuredWidth / maxWidth));
  const balancedTarget = Math.min(maxWidth, (measuredWidth / estLineCount) * 1.12);

  // Tokenize into indivisible ASCII words and single CJK / space / punctuation graphemes.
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
      tokens.push({ text: ch, width: widths[idx], isSpace: true });
      idx++;
    } else if (ASCII_WORD_CHAR_RE.test(ch)) {
      let end = idx + 1;
      let w = widths[idx];
      while (end < chars.length && ASCII_WORD_CHAR_RE.test(chars[end])) {
        w += widths[end];
        end++;
      }
      tokens.push({ text: chars.slice(idx, end).join(''), width: w, isSpace: false });
      idx = end;
    } else {
      tokens.push({ text: ch, width: widths[idx], isSpace: false });
      idx++;
    }
  }

  // Split any single over-wide ASCII token at character granularity so it never overflows maxWidth.
  const flatTokens: Token[] = [];
  for (const tok of tokens) {
    if (tok.width <= maxWidth || tok.text.length <= 1) {
      flatTokens.push(tok);
      continue;
    }
    let chunk = '';
    let chunkW = 0;
    for (const ch of [...tok.text]) {
      const cw = charWeight(ch) * scale;
      if (chunk.length > 0 && chunkW + cw > maxWidth) {
        flatTokens.push({ text: chunk, width: chunkW, isSpace: false });
        chunk = ch;
        chunkW = cw;
      } else {
        chunk += ch;
        chunkW += cw;
      }
    }
    if (chunk.length > 0) {
      flatTokens.push({ text: chunk, width: chunkW, isSpace: false });
    }
  }

  const lines: Token[][] = [];
  let current: Token[] = [];
  let currentW = 0;
  let remainingW = measuredWidth;

  for (let i = 0; i < flatTokens.length; i++) {
    const tok = flatTokens[i];
    remainingW -= tok.width;
    if (current.length === 0 && tok.isSpace) {
      continue;
    }
    const lineLimit = remainingW > balancedTarget * 0.35 ? balancedTarget : maxWidth;
    if (current.length > 0 && currentW + tok.width > lineLimit) {
      // If breaking early for balance and the immediately following token opens a parenthetical
      // group (e.g. `（...）` or `(...)`), keep this token on the current line so the break lands
      // cleanly before the opening bracket rather than stranding one character before it.
      // Never leave an opening bracket itself at the end of a line (e.g. paired `（【`).
      const nextTok = i + 1 < flatTokens.length ? flatTokens[i + 1] : undefined;
      if (
        !tok.isSpace &&
        !(tok.text.length === 1 && OPENING_PUNCTUATION.has(tok.text)) &&
        lineLimit < maxWidth &&
        currentW + tok.width <= maxWidth &&
        nextTok &&
        nextTok.text.length === 1 &&
        OPENING_PUNCTUATION.has(nextTok.text)
      ) {
        current.push(tok);
        lines.push(current);
        current = [];
        currentW = 0;
        continue;
      }
      // Line-start rule: avoid starting the next line with closing punctuation (including paired
      // CJK closing marks like `），` or `）。`) while never exceeding `maxWidth`.
      if (tok.text.length === 1 && CLOSING_PUNCTUATION.has(tok.text)) {
        if (currentW + tok.width <= maxWidth) {
          current.push(tok);
          currentW += tok.width;
          let absorbed = 1;
          while (
            absorbed < MAX_BOUND_PUNCTUATION &&
            i + 1 < flatTokens.length &&
            flatTokens[i + 1].text.length === 1 &&
            CLOSING_PUNCTUATION.has(flatTokens[i + 1].text) &&
            currentW + flatTokens[i + 1].width <= maxWidth
          ) {
            i++;
            const extra = flatTokens[i];
            remainingW -= extra.width;
            current.push(extra);
            currentW += extra.width;
            absorbed++;
          }
          lines.push(current);
          current = [];
          currentW = 0;
          continue;
        }
        // `currentW + tok.width > maxWidth`: carry trailing closing punctuation plus one anchor
        // token (and any newly exposed trailing opening brackets) onto the next line so the
        // current line strictly stays `<= maxWidth` and the next line never opens with closing punctuation.
        const carried: Token[] = [];
        let carriedW = 0;
        if (current.length > 1) {
          while (
            current.length > 1 &&
            carried.length < MAX_BOUND_PUNCTUATION + 1 &&
            !current[current.length - 1].isSpace &&
            carriedW + current[current.length - 1].width + tok.width <= maxWidth
          ) {
            const pulled = current.pop()!;
            carried.unshift(pulled);
            carriedW += pulled.width;
            if (!(pulled.text.length === 1 && CLOSING_PUNCTUATION.has(pulled.text))) {
              break;
            }
          }
          while (
            current.length > 1 &&
            carried.length < MAX_BOUND_PUNCTUATION + 2 &&
            current[current.length - 1].text.length === 1 &&
            OPENING_PUNCTUATION.has(current[current.length - 1].text) &&
            carriedW + current[current.length - 1].width + tok.width <= maxWidth
          ) {
            const openTok = current.pop()!;
            carried.unshift(openTok);
            carriedW += openTok.width;
          }
        }
        while (current.length > 0 && current[current.length - 1].isSpace) {
          current.pop();
        }
        if (current.length > 0) {
          lines.push(current);
        }
        current = [...carried, tok];
        currentW = carriedW + tok.width;
        continue;
      }
      // Line-end rule: pull trailing opening brackets onto the next line.
      const carried: Token[] = [];
      while (
        current.length > 1 &&
        carried.length < MAX_BOUND_PUNCTUATION &&
        current[current.length - 1].text.length === 1 &&
        OPENING_PUNCTUATION.has(current[current.length - 1].text)
      ) {
        carried.unshift(current.pop()!);
      }
      while (current.length > 0 && current[current.length - 1].isSpace) {
        current.pop();
      }
      if (current.length > 0) {
        lines.push(current);
      }
      current = [...carried];
      currentW = carried.reduce((acc, t) => acc + t.width, 0);
      if (!tok.isSpace) {
        current.push(tok);
        currentW += tok.width;
      }
    } else {
      current.push(tok);
      currentW += tok.width;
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

function overlapArea(a: RectBox, b: RectBox): number {
  const ix = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
  if (!(ix > 0)) {
    return 0;
  }
  const iy = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
  return iy > 0 ? ix * iy : 0;
}

function overflowOutsideBounds(box: RectBox, bounds: RectBox): number {
  const ovL = Math.max(0, bounds.x1 - box.x1);
  const ovR = Math.max(0, box.x2 - bounds.x2);
  const ovT = Math.max(0, bounds.y1 - box.y1);
  const ovB = Math.max(0, box.y2 - bounds.y2);
  return ovL + ovR + ovT + ovB;
}

class SpatialGrid {
  private readonly cellSize: number;
  private readonly cells = new Map<number, number[]>();
  private readonly farCells = new Map<string, number[]>();
  private readonly oversized: number[] = [];
  private readonly seenStamp: Int32Array;
  private queryStamp = 0;
  private gridMinCx = Infinity;
  private gridMaxCx = -Infinity;
  private gridMinCy = Infinity;
  private gridMaxCy = -Infinity;

  constructor(cellSize: number, capacity: number) {
    this.cellSize = Math.max(MIN_GRID_CELL_SIZE, cellSize);
    this.seenStamp = new Int32Array(Math.max(1, capacity));
  }

  private getRawCellBounds(
    box: RectBox
  ): { minCx: number; maxCx: number; minCy: number; maxCy: number } | null {
    if (
      !Number.isFinite(box.x1) ||
      !Number.isFinite(box.y1) ||
      !Number.isFinite(box.x2) ||
      !Number.isFinite(box.y2) ||
      box.x1 > box.x2 ||
      box.y1 > box.y2
    ) {
      return null;
    }
    const inv = 1 / this.cellSize;
    const minCx = Math.floor(box.x1 * inv);
    const maxCx = Math.floor(box.x2 * inv);
    const minCy = Math.floor(box.y1 * inv);
    const maxCy = Math.floor(box.y2 * inv);
    if (
      !Number.isSafeInteger(minCx) ||
      !Number.isSafeInteger(maxCx) ||
      !Number.isSafeInteger(minCy) ||
      !Number.isSafeInteger(maxCy)
    ) {
      return null;
    }
    return { minCx, maxCx, minCy, maxCy };
  }

  private getBucket(cx: number, cy: number, create: boolean): number[] | undefined {
    if (
      cx >= -PACKED_COORD_LIMIT &&
      cx <= PACKED_COORD_LIMIT &&
      cy >= -PACKED_COORD_LIMIT &&
      cy <= PACKED_COORD_LIMIT
    ) {
      const key = (cx + PACKED_COORD_OFFSET) * PACKED_COORD_STRIDE + (cy + PACKED_COORD_OFFSET);
      let bucket = this.cells.get(key);
      if (!bucket && create) {
        bucket = [];
        this.cells.set(key, bucket);
      }
      return bucket;
    }
    const farKey = `${cx},${cy}`;
    let bucket = this.farCells.get(farKey);
    if (!bucket && create) {
      bucket = [];
      this.farCells.set(farKey, bucket);
    }
    return bucket;
  }

  insert(id: number, box: RectBox): void {
    const bounds = this.getRawCellBounds(box);
    if (!bounds) {
      return;
    }
    const spanX = bounds.maxCx - bounds.minCx + 1;
    const spanY = bounds.maxCy - bounds.minCy + 1;
    if (
      spanX > MAX_GRID_CELLS_PER_AXIS + 1 ||
      spanY > MAX_GRID_CELLS_PER_AXIS + 1 ||
      spanX * spanY > MAX_CELLS_PER_INSERT
    ) {
      if (this.oversized.length < MAX_ITEMS_PER_CELL) {
        this.oversized.push(id);
      }
      return;
    }
    if (bounds.minCx < this.gridMinCx) {
      this.gridMinCx = bounds.minCx;
    }
    if (bounds.maxCx > this.gridMaxCx) {
      this.gridMaxCx = bounds.maxCx;
    }
    if (bounds.minCy < this.gridMinCy) {
      this.gridMinCy = bounds.minCy;
    }
    if (bounds.maxCy > this.gridMaxCy) {
      this.gridMaxCy = bounds.maxCy;
    }
    for (let cx = bounds.minCx; cx <= bounds.maxCx; cx++) {
      for (let cy = bounds.minCy; cy <= bounds.maxCy; cy++) {
        const bucket = this.getBucket(cx, cy, true)!;
        if (bucket.length < MAX_ITEMS_PER_CELL) {
          bucket.push(id);
        }
      }
    }
  }

  query(box: RectBox, out: number[]): void {
    out.length = 0;
    const bounds = this.getRawCellBounds(box);
    if (!bounds) {
      return;
    }
    if (this.queryStamp >= 0x7fffffff) {
      this.seenStamp.fill(0);
      this.queryStamp = 0;
    }
    const stamp = ++this.queryStamp;
    const seen = this.seenStamp;
    for (const id of this.oversized) {
      if (seen[id] !== stamp) {
        seen[id] = stamp;
        out.push(id);
      }
    }
    if (this.cells.size === 0 && this.farCells.size === 0) {
      return;
    }
    const startCx = Math.max(bounds.minCx, this.gridMinCx);
    const endCx = Math.min(bounds.maxCx, this.gridMaxCx, startCx + MAX_GRID_CELLS_PER_AXIS);
    const startCy = Math.max(bounds.minCy, this.gridMinCy);
    const endCy = Math.min(bounds.maxCy, this.gridMaxCy, startCy + MAX_GRID_CELLS_PER_AXIS);
    if (startCx > endCx || startCy > endCy) {
      return;
    }
    for (let cx = startCx; cx <= endCx; cx++) {
      for (let cy = startCy; cy <= endCy; cy++) {
        const bucket = this.getBucket(cx, cy, false);
        if (!bucket) {
          continue;
        }
        for (const id of bucket) {
          if (seen[id] !== stamp) {
            seen[id] = stamp;
            out.push(id);
          }
        }
      }
    }
  }
}

function makeLabelBox(cx: number, topY: number, w: number, h: number): RectBox {
  return {
    x1: cx - w / 2,
    y1: topY,
    x2: cx + w / 2,
    y2: topY + h,
  };
}

function clampFinite(value: number, min: number, max: number): number {
  if (min <= max) {
    return Math.max(min, Math.min(max, value));
  }
  return (min + max) / 2;
}

/**
 * Resolves data-point label overlaps against neighboring dots, other point labels,
 * quadrant headers, own oversized dots (`radius > textPadding`), and plot edges.
 *
 * Points whose default placement has zero conflicts stay untouched (`moved: false`)
 * to preserve byte-identical SVG output on well-spaced charts.
 * Uses a 2D spatial grid so collision lookups stay O(1) amortized on dense charts.
 */
export function resolvePointLabelPlacements(
  points: readonly PointLabelInput[],
  plotBounds: RectBox,
  quadrantTitleBoxes: readonly RectBox[] = []
): PointLabelPlacement[] {
  const n = points.length;
  if (n === 0) {
    return [];
  }

  const placements: PointLabelPlacement[] = points.map((pt) => ({
    x: pt.defaultLabelX,
    y: pt.defaultLabelY,
    moved: false,
  }));

  if (
    !Number.isFinite(plotBounds.x1) ||
    !Number.isFinite(plotBounds.y1) ||
    !Number.isFinite(plotBounds.x2) ||
    !Number.isFinite(plotBounds.y2) ||
    plotBounds.x1 > plotBounds.x2 ||
    plotBounds.y1 > plotBounds.y2
  ) {
    return placements;
  }

  const safeBounds: RectBox = {
    x1: plotBounds.x1 + PLOT_EDGE_PADDING,
    y1: plotBounds.y1 + PLOT_EDGE_PADDING,
    x2: plotBounds.x2 - PLOT_EDGE_PADDING,
    y2: plotBounds.y2 - PLOT_EDGE_PADDING,
  };

  const validQuadBoxes = quadrantTitleBoxes.filter(
    (qt) =>
      Number.isFinite(qt.x1) &&
      Number.isFinite(qt.y1) &&
      Number.isFinite(qt.x2) &&
      Number.isFinite(qt.y2) &&
      qt.x1 <= qt.x2 &&
      qt.y1 <= qt.y2
  );

  const radii: number[] = points.map((pt) =>
    Number.isFinite(pt.radius) && pt.radius >= 0 ? pt.radius : 5
  );
  const textPaddings: number[] = points.map((pt) =>
    Number.isFinite(pt.textPadding) && pt.textPadding >= 0 ? pt.textPadding : 5
  );

  const dotBoxes: RectBox[] = points.map((pt, i) => {
    const r = radii[i];
    return {
      x1: pt.x - r - DOT_CLEARANCE,
      y1: pt.y - r - DOT_CLEARANCE,
      x2: pt.x + r + DOT_CLEARANCE,
      y2: pt.y + r + DOT_CLEARANCE,
    };
  });

  const defaultBoxes: (RectBox | null)[] = points.map((pt) => {
    if (
      !Number.isFinite(pt.x) ||
      !Number.isFinite(pt.y) ||
      !Number.isFinite(pt.defaultLabelX) ||
      !Number.isFinite(pt.defaultLabelY) ||
      !Number.isFinite(pt.labelW) ||
      !Number.isFinite(pt.labelH) ||
      pt.labelW <= 0 ||
      pt.labelH <= 0
    ) {
      return null;
    }
    return makeLabelBox(pt.defaultLabelX, pt.defaultLabelY, pt.labelW, pt.labelH);
  });

  const plotW = Math.max(1, plotBounds.x2 - plotBounds.x1);
  const plotH = Math.max(1, plotBounds.y2 - plotBounds.y1);
  const rawCellSize =
    Number.isFinite(plotW) && Number.isFinite(plotH) && Number.isFinite(plotW * plotH)
      ? Math.round(Math.sqrt((plotW * plotH) / Math.max(1, n)))
      : GRID_CELL_SIZE;
  const adaptiveCellSize = Math.max(MIN_GRID_CELL_SIZE, Math.min(GRID_CELL_SIZE, rawCellSize));

  const dotGrid = new SpatialGrid(adaptiveCellSize, n);
  const defaultLabelGrid = new SpatialGrid(adaptiveCellSize, n);
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(points[i].x) && Number.isFinite(points[i].y)) {
      dotGrid.insert(i, dotBoxes[i]);
    }
    const db = defaultBoxes[i];
    if (db) {
      defaultLabelGrid.insert(i, db);
    }
  }

  const queryBuf: number[] = [];
  const hasConflict: boolean[] = Array.from({ length: n }, () => false);

  for (let i = 0; i < n; i++) {
    const box = defaultBoxes[i];
    if (!box) {
      continue;
    }
    // 1. Own circle intrusion (only when radius > textPadding; default r=5 with pad=5 stays 0px drift)
    if (radii[i] > textPaddings[i]) {
      hasConflict[i] = true;
      continue;
    }
    // 2. Plot border overflow
    if (overflowOutsideBounds(box, safeBounds) > 0.5) {
      hasConflict[i] = true;
      continue;
    }
    // 3. Quadrant title overlap
    let hitQuad = false;
    for (const qt of validQuadBoxes) {
      if (overlapArea(box, qt) > 1) {
        hitQuad = true;
        break;
      }
    }
    if (hitQuad) {
      hasConflict[i] = true;
      continue;
    }
    // 4. Other point's dot overlap
    dotGrid.query(box, queryBuf);
    let hitDot = false;
    for (const j of queryBuf) {
      if (j !== i && overlapArea(box, dotBoxes[j]) > 1) {
        hitDot = true;
        break;
      }
    }
    if (hitDot) {
      hasConflict[i] = true;
      continue;
    }
    // 5. Other point's default label overlap
    defaultLabelGrid.query(box, queryBuf);
    for (const j of queryBuf) {
      const otherBox = defaultBoxes[j];
      if (j !== i && otherBox && overlapArea(box, otherBox) > 1) {
        hasConflict[i] = true;
        break;
      }
    }
  }

  const placedBoxes: (RectBox | null)[] = Array.from({ length: n }, () => null);
  const placedGrid = new SpatialGrid(adaptiveCellSize, n);

  // Pass 1: Lock all conflict-free points at exact default positions.
  const conflictingIndices: number[] = [];
  for (let i = 0; i < n; i++) {
    const db = defaultBoxes[i];
    if (!db) {
      continue;
    }
    if (!hasConflict[i]) {
      placedBoxes[i] = db;
      placedGrid.insert(i, db);
    } else {
      conflictingIndices.push(i);
    }
  }

  // Pass 2: Place conflicting points top-to-bottom so upper points naturally flip above their dot.
  conflictingIndices.sort((a, b) =>
    points[a].y !== points[b].y
      ? points[a].y - points[b].y
      : points[a].x !== points[b].x
        ? points[a].x - points[b].x
        : a - b
  );

  for (const i of conflictingIndices) {
    const pt = points[i];
    const w = pt.labelW;
    const h = pt.labelH;
    // Leave clean breathing room beyond both radius and hanging-baseline em-box leading (~3px)
    const gap = Math.max(textPaddings[i] + 3, radii[i] + 4);
    const minCx = safeBounds.x1 + w / 2;
    const maxCx = safeBounds.x2 - w / 2;
    const minTopY = safeBounds.y1;
    const maxTopY = safeBounds.y2 - h;
    const clampedCx = clampFinite(pt.x, minCx, maxCx);
    const centeredY = clampFinite(pt.y - h / 2, minTopY, maxTopY);
    const stackStep = h + 4;

    interface Candidate {
      cx: number;
      topY: number;
      pref: number;
    }

    const candidates: Candidate[] = [
      // Primary 4 cardinal anchors
      { cx: clampedCx, topY: pt.y + gap, pref: 0 },
      { cx: clampedCx, topY: pt.y - gap - h, pref: 1 },
      { cx: pt.x + gap + w / 2, topY: centeredY, pref: 2 },
      { cx: pt.x - gap - w / 2, topY: centeredY, pref: 2.5 },
      // Diagonal anchors (helpful for crowded 3-4 point clusters)
      { cx: clampFinite(pt.x + gap + w / 2, minCx, maxCx), topY: pt.y - gap - h, pref: 4 },
      { cx: clampFinite(pt.x - gap - w / 2, minCx, maxCx), topY: pt.y - gap - h, pref: 4.5 },
      { cx: clampFinite(pt.x + gap + w / 2, minCx, maxCx), topY: pt.y + gap, pref: 5 },
      { cx: clampFinite(pt.x - gap - w / 2, minCx, maxCx), topY: pt.y + gap, pref: 5.5 },
      // Secondary stacked vertical & lateral shifts for tight multi-point clusters
      { cx: clampedCx, topY: pt.y - gap - h - stackStep, pref: 8 },
      { cx: clampedCx, topY: pt.y + gap + stackStep, pref: 8.5 },
      {
        cx: clampFinite(pt.x + gap + w / 2, minCx, maxCx),
        topY: clampFinite(centeredY + stackStep, minTopY, maxTopY),
        pref: 10,
      },
      {
        cx: clampFinite(pt.x - gap - w / 2, minCx, maxCx),
        topY: clampFinite(centeredY + stackStep, minTopY, maxTopY),
        pref: 10.5,
      },
      {
        cx: clampFinite(pt.x + gap + w / 2, minCx, maxCx),
        topY: clampFinite(centeredY - stackStep, minTopY, maxTopY),
        pref: 11,
      },
      {
        cx: clampFinite(pt.x - gap - w / 2, minCx, maxCx),
        topY: clampFinite(centeredY - stackStep, minTopY, maxTopY),
        pref: 11.5,
      },
      { cx: clampedCx, topY: pt.y - gap - h - stackStep * 2, pref: 14 },
      { cx: clampedCx, topY: pt.y + gap + stackStep * 2, pref: 14.5 },
    ];

    let bestCandidate = candidates[0];
    let bestScore = Number.POSITIVE_INFINITY;
    let bestBox = makeLabelBox(bestCandidate.cx, bestCandidate.topY, w, h);

    for (const candidate of candidates) {
      if (candidate.pref >= bestScore) {
        break;
      }
      const box = makeLabelBox(candidate.cx, candidate.topY, w, h);
      const paddedBox: RectBox = {
        x1: box.x1 - LABEL_SEPARATION,
        y1: box.y1 - LABEL_SEPARATION,
        x2: box.x2 + LABEL_SEPARATION,
        y2: box.y2 + LABEL_SEPARATION,
      };

      let score = candidate.pref;
      score += overflowOutsideBounds(box, safeBounds) * 600;
      if (score >= bestScore) {
        continue;
      }

      // Penalize overlapping ANY point's dot (including own dot!)
      dotGrid.query(paddedBox, queryBuf);
      for (const j of queryBuf) {
        score += overlapArea(paddedBox, dotBoxes[j]) * 1000;
        if (score >= bestScore) {
          break;
        }
      }
      if (score >= bestScore) {
        continue;
      }

      // Penalize overlapping already-placed labels
      placedGrid.query(paddedBox, queryBuf);
      for (const j of queryBuf) {
        const pb = placedBoxes[j];
        if (pb) {
          score += overlapArea(paddedBox, pb) * 500;
          if (score >= bestScore) {
            break;
          }
        }
      }
      if (score >= bestScore) {
        continue;
      }

      // Penalize overlapping quadrant headers
      for (const qt of validQuadBoxes) {
        score += overlapArea(paddedBox, qt) * 400;
      }

      // Mild proximity tie-breaker
      const dist = Math.hypot(candidate.cx - pt.x, candidate.topY + h / 2 - pt.y);
      score += dist * 0.05;

      if (score < bestScore) {
        bestScore = score;
        bestCandidate = candidate;
        bestBox = box;
      }
    }

    if (Number.isFinite(bestCandidate.cx) && Number.isFinite(bestCandidate.topY)) {
      const moved =
        Math.abs(bestCandidate.cx - pt.defaultLabelX) > 0.25 ||
        Math.abs(bestCandidate.topY - pt.defaultLabelY) > 0.25;
      placements[i] = {
        x: Math.round(bestCandidate.cx * 100) / 100,
        y: Math.round(bestCandidate.topY * 100) / 100,
        moved,
      };
      placedBoxes[i] = bestBox;
      placedGrid.insert(i, bestBox);
    }
  }

  return placements;
}

/**
 * Clamps an axis label's anchor inside the chart viewBox margins only if its
 * rendered extent overflows past `[4, chartWidth - 4]` / `[4, chartHeight - 4]`.
 */
export function clampAxisLabelPosition(
  x: number,
  y: number,
  width: number,
  height: number,
  rotation: number,
  verticalPos: 'left' | 'center' | 'right',
  chartWidth: number,
  chartHeight: number
): AxisClampResult {
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    !Number.isFinite(chartWidth) ||
    !Number.isFinite(chartHeight) ||
    width <= 0 ||
    height <= 0 ||
    chartWidth <= PLOT_EDGE_PADDING * 2 ||
    chartHeight <= PLOT_EDGE_PADDING * 2
  ) {
    return { x, y, changed: false };
  }

  const pad = PLOT_EDGE_PADDING;
  // Matches quadrantRenderer's getTextAnchor: 'left' -> 'start', all others -> 'middle'
  if (rotation === 0) {
    const anchorOffset = verticalPos === 'left' ? 0 : width / 2;
    const clampedX = clampFinite(x, pad + anchorOffset, chartWidth - pad - width + anchorOffset);
    if (Math.abs(clampedX - x) > 0.5) {
      return { x: Math.round(clampedX * 100) / 100, y, changed: true };
    }
    return { x, y, changed: false };
  }

  // -90deg rotated Y-axis label: width extends along Y (upward for text-anchor=start, centered for middle)
  if (rotation === -90) {
    const topOffset = verticalPos === 'left' ? width : width / 2;
    const clampedY = clampFinite(y, pad + topOffset, chartHeight - pad - width + topOffset);
    if (Math.abs(clampedY - y) > 0.5) {
      return { x, y: Math.round(clampedY * 100) / 100, changed: true };
    }
  }

  return { x, y, changed: false };
}

function estimateMaxWrappedLineWidth(
  fullText: string,
  measuredWidth: number,
  lines: readonly string[]
): number {
  if (lines.length <= 1) {
    return measuredWidth;
  }
  let totalRaw = 0;
  for (const ch of [...fullText]) {
    totalRaw += charWeight(ch);
  }
  if (totalRaw <= 0) {
    return measuredWidth;
  }
  const scale = measuredWidth / totalRaw;
  let maxW = 0;
  for (const line of lines) {
    let w = 0;
    for (const ch of [...line]) {
      w += charWeight(ch) * scale;
    }
    if (w > maxW) {
      maxW = w;
    }
  }
  return maxW;
}

function separateIntervalPair(
  posA: number,
  wA: number,
  posB: number,
  wB: number,
  minBound: number,
  maxBound: number
): { posA: number; posB: number } {
  const overlap = posA + wA / 2 + AXIS_PAIR_GAP - (posB - wB / 2);
  if (overlap <= 0) {
    return { posA, posB };
  }
  const slackA = Math.max(0, posA - wA / 2 - minBound);
  const slackB = Math.max(0, maxBound - (posB + wB / 2));
  let shiftA = Math.min(slackA, overlap / 2);
  let shiftB = Math.min(slackB, overlap / 2);
  let rem = overlap - shiftA - shiftB;
  if (rem > 0) {
    const extraA = Math.min(slackA - shiftA, rem);
    shiftA += extraA;
    rem -= extraA;
    const extraB = Math.min(slackB - shiftB, rem);
    shiftB += extraB;
  }
  return { posA: posA - shiftA, posB: posB + shiftB };
}

/**
 * Resolves axis label clamping and opposing-pair collision avoidance (separating
 * within available axis slack first, or wrapping into balanced lines when the pair
 * physically exceeds the axis span). Non-colliding labels stay strictly untouched.
 */
export function resolveAxisLabels(
  labels: readonly AxisLabelInput[],
  chartWidth: number,
  chartHeight: number,
  plotBounds?: RectBox
): AxisLabelResolved[] {
  const results: AxisLabelResolved[] = labels.map((label) => {
    const clamped = clampAxisLabelPosition(
      label.x,
      label.y,
      label.width,
      label.height,
      label.rotation,
      label.verticalPos,
      chartWidth,
      chartHeight
    );
    return {
      x: clamped.x,
      y: clamped.y,
      lines: [label.text],
      changed: clamped.changed,
    };
  });

  const resolvePair = (
    indices: number[],
    axis: 'x' | 'y',
    minBound: number,
    maxBound: number
  ): void => {
    if (indices.length !== 2) {
      return;
    }
    const spanLen = maxBound - minBound;
    if (!Number.isFinite(spanLen) || spanLen <= AXIS_PAIR_GAP + 24) {
      return;
    }
    const getPos = (idx: number) => (axis === 'x' ? results[idx].x : results[idx].y);
    const getOrigPos = (idx: number) => (axis === 'x' ? labels[idx].x : labels[idx].y);
    const [idxA, idxB] =
      getPos(indices[0]) <= getPos(indices[1])
        ? [indices[0], indices[1]]
        : [indices[1], indices[0]];

    const labelA = labels[idxA];
    const labelB = labels[idxB];
    let posA = getPos(idxA);
    let posB = getPos(idxB);
    let wA = labelA.width;
    let wB = labelB.width;

    // Fast path: non-colliding pair -> preserve exact single-label positions (0px drift).
    if (posA + wA / 2 + AXIS_PAIR_GAP <= posB - wB / 2) {
      return;
    }

    let linesA = results[idxA].lines;
    let linesB = results[idxB].lines;

    if (wA + wB + AXIS_PAIR_GAP <= spanLen) {
      // Both labels fit single-line on this axis: push apart cleanly within bounds.
      const sep = separateIntervalPair(posA, wA, posB, wB, minBound, maxBound);
      posA = sep.posA;
      posB = sep.posB;
    } else {
      // Single-line sum exceeds axis span: wrap overflowing label(s) into fair half-slots.
      const halfSlot = Math.max(24, Math.floor((spanLen - AXIS_PAIR_GAP) / 2));
      let maxWA = halfSlot;
      let maxWB = halfSlot;
      if (wA <= halfSlot) {
        maxWA = wA;
        maxWB = Math.max(24, Math.floor(spanLen - AXIS_PAIR_GAP - wA));
      } else if (wB <= halfSlot) {
        maxWB = wB;
        maxWA = Math.max(24, Math.floor(spanLen - AXIS_PAIR_GAP - wB));
      }

      if (wA > maxWA) {
        linesA = wrapQuadrantTextLines(labelA.text, wA, maxWA);
        wA = estimateMaxWrappedLineWidth(labelA.text, wA, linesA);
      }
      if (wB > maxWB) {
        linesB = wrapQuadrantTextLines(labelB.text, wB, maxWB);
        wB = estimateMaxWrappedLineWidth(labelB.text, wB, linesB);
      }

      // Re-clamp near original quadrant centers now that spans are compact.
      posA = clampFinite(getOrigPos(idxA), minBound + wA / 2, maxBound - wA / 2);
      posB = clampFinite(getOrigPos(idxB), minBound + wB / 2, maxBound - wB / 2);
      const sep = separateIntervalPair(posA, wA, posB, wB, minBound, maxBound);
      posA = sep.posA;
      posB = sep.posB;
    }

    const apply = (idx: number, pos: number, lines: string[]) => {
      const rounded = Math.round(pos * 100) / 100;
      const orig = labels[idx];
      if (axis === 'x') {
        results[idx] = {
          x: rounded,
          y: results[idx].y,
          lines,
          changed: results[idx].changed || Math.abs(rounded - orig.x) > 0.5 || lines.length > 1,
        };
      } else {
        results[idx] = {
          x: results[idx].x,
          y: rounded,
          lines,
          changed: results[idx].changed || Math.abs(rounded - orig.y) > 0.5 || lines.length > 1,
        };
      }
    };
    apply(idxA, posA, linesA);
    apply(idxB, posB, linesB);
  };

  const xCenterIndices: number[] = [];
  const yCenterIndices: number[] = [];
  for (const [i, l] of labels.entries()) {
    if (l.width <= 0 || l.verticalPos !== 'center') {
      continue;
    }
    if (l.rotation === 0) {
      xCenterIndices.push(i);
    } else if (l.rotation === -90) {
      yCenterIndices.push(i);
    }
  }

  resolvePair(xCenterIndices, 'x', PLOT_EDGE_PADDING, chartWidth - PLOT_EDGE_PADDING);

  let yMinBound = PLOT_EDGE_PADDING;
  let yMaxBound = chartHeight - PLOT_EDGE_PADDING;
  if (
    plotBounds &&
    Number.isFinite(plotBounds.y1) &&
    Number.isFinite(plotBounds.y2) &&
    plotBounds.y1 < plotBounds.y2
  ) {
    yMinBound = Math.max(PLOT_EDGE_PADDING, plotBounds.y1);
    yMaxBound = Math.min(chartHeight - PLOT_EDGE_PADDING, plotBounds.y2);
  }
  resolvePair(yCenterIndices, 'y', yMinBound, yMaxBound);

  return results;
}
