import type { C4Point } from './c4Types.js';

export interface C4RectBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface C4RelLayoutInput {
  start: C4Point;
  end: C4Point;
  curved: boolean;
  labelW: number;
  labelH: number;
  technW: number;
  technH: number;
  manualOffsetX: number;
  manualOffsetY: number;
}

export interface C4RelLabelPlacement {
  cx: number;
  labelCenterY: number;
  technCenterY: number;
  box: C4RectBox;
}

export interface C4ViewBoxInput {
  contentBoxes: readonly C4RectBox[];
  hasTitle: boolean;
  titleWidth: number;
  marginX: number;
  marginY: number;
  fallbackWidth: number;
  fallbackHeight: number;
}

export interface C4ViewBoxResult {
  minX: number;
  minY: number;
  width: number;
  height: number;
  titleX: number;
  titleY: number;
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
const ASCII_WORD_CHAR_RE = /[\w/-]/;

const TECHN_VERTICAL_GAP = 4;
const OBSTACLE_PAD = 4;
const HORIZONTAL_ARROW_CLEARANCE = 8;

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
 * Estimates single-line pixel width using proportional CJK / ASCII character weights.
 */
export function estimateC4TextWidth(text: string, fontSize: number): number {
  const safeSize = Number.isFinite(fontSize) && fontSize > 0 ? fontSize : 12;
  let total = 0;
  for (const ch of [...text]) {
    total += charWeight(ch) * safeSize;
  }
  return total;
}

/**
 * Wraps a single paragraph cleanly within `maxWidth` using proportional character
 * widths calibrated to `measuredWidth`. Enforces CJK punctuation line-break rules
 * without ever exceeding `maxWidth` or inserting hyphens mid-CJK-word.
 */
function wrapSingleParagraph(text: string, measuredWidth: number, maxWidth: number): string[] {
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

  const rawWeights = chars.map(charWeight);
  const totalRaw = rawWeights.reduce((acc, w) => acc + w, 0);
  if (totalRaw <= 0) {
    return [text];
  }
  const scale = measuredWidth / totalRaw;
  const widths = rawWeights.map((w) => w * scale);

  const estLineCount = Math.max(2, Math.ceil(measuredWidth / maxWidth));
  const balancedTarget = Math.min(maxWidth, (measuredWidth / estLineCount) * 1.12);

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

  // Split any single over-wide ASCII token cleanly at character/slash boundaries.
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

/**
 * Wraps C4 relationship / boundary text preserving explicit `<br/>` breaks.
 */
export function wrapC4TextLines(
  text: string,
  fontSize: number,
  maxWidth: number,
  measuredSingleLineWidth?: number
): string[] {
  if (!text) {
    return [];
  }
  const paragraphs = text.split(/<br\s*\/?>|\n/gi);
  const out: string[] = [];
  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      continue;
    }
    const estW =
      paragraphs.length === 1 &&
      measuredSingleLineWidth !== undefined &&
      Number.isFinite(measuredSingleLineWidth) &&
      measuredSingleLineWidth > 0
        ? measuredSingleLineWidth
        : estimateC4TextWidth(trimmed, fontSize);
    out.push(...wrapSingleParagraph(trimmed, estW, maxWidth));
  }
  return out.length > 0 ? out : [text];
}

/**
 * Computes the wrap width limit for a C4 relationship label so labels on short
 * horizontal corridors between adjacent cards wrap neatly inside the gap.
 */
export function computeC4RelWrapLimit(start: C4Point, end: C4Point): number {
  if (
    !Number.isFinite(start.x) ||
    !Number.isFinite(start.y) ||
    !Number.isFinite(end.x) ||
    !Number.isFinite(end.y)
  ) {
    return 180;
  }
  const dx = Math.abs(end.x - start.x);
  const dy = Math.abs(end.y - start.y);
  const len = Math.hypot(dx, dy);
  if (dx > dy * 1.5 && len < 220) {
    return Math.max(76, Math.floor(len - 12));
  }
  return 180;
}

/**
 * Evaluates a point along a C4 relationship edge at parameter `t in [0, 1]`,
 * matching `svgDraw.drawRels`'s straight `<line>` (first rel) and quadratic
 * Bezier `<path Q>` (subsequent rels).
 */
export function computeRelCurvePoint(
  start: C4Point,
  end: C4Point,
  curved: boolean,
  t: number
): C4Point {
  if (!curved) {
    return {
      x: start.x + (end.x - start.x) * t,
      y: start.y + (end.y - start.y) * t,
    };
  }
  const ctrlX = start.x + (end.x - start.x) / 4;
  const ctrlY = start.y + (end.y - start.y) / 2;
  const u = 1 - t;
  return {
    x: u * u * start.x + 2 * u * t * ctrlX + t * t * end.x,
    y: u * u * start.y + 2 * u * t * ctrlY + t * t * end.y,
  };
}

function overlapArea(a: C4RectBox, b: C4RectBox): number {
  const ix = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
  if (!(ix > 0)) {
    return 0;
  }
  const iy = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
  return iy > 0 ? ix * iy : 0;
}

function padBox(b: C4RectBox, pad: number): C4RectBox {
  return { x1: b.x1 - pad, y1: b.y1 - pad, x2: b.x2 + pad, y2: b.y2 + pad };
}

function makeBlockBox(cx: number, cy: number, w: number, h: number): C4RectBox {
  return { x1: cx - w / 2, y1: cy - h / 2, x2: cx + w / 2, y2: cy + h / 2 };
}

/**
 * Computes collision-free anchor positions for C4 relationship label blocks
 * (`label` + optional `[techn]`), avoiding system/container cards, boundary
 * headers, dashed boundary top borders, and previously placed relationship labels.
 * Manual `$offsetX` / `$offsetY` overrides are respected verbatim.
 */
export function resolveC4RelLabelPlacements(
  rels: readonly C4RelLayoutInput[],
  shapeBoxes: readonly C4RectBox[],
  boundaryHeaderBoxes: readonly C4RectBox[],
  boundaryTopBorders: readonly C4RectBox[]
): C4RelLabelPlacement[] {
  const validShapes = shapeBoxes.filter(
    (b) =>
      Number.isFinite(b.x1) &&
      Number.isFinite(b.y1) &&
      Number.isFinite(b.x2) &&
      Number.isFinite(b.y2)
  );
  const validHeaders = boundaryHeaderBoxes.filter(
    (b) =>
      Number.isFinite(b.x1) &&
      Number.isFinite(b.y1) &&
      Number.isFinite(b.x2) &&
      Number.isFinite(b.y2)
  );
  const validBorders = boundaryTopBorders.filter(
    (b) =>
      Number.isFinite(b.x1) &&
      Number.isFinite(b.y1) &&
      Number.isFinite(b.x2) &&
      Number.isFinite(b.y2)
  );

  const placedRelBoxes: C4RectBox[] = [];
  const placements: C4RelLabelPlacement[] = [];

  for (const rel of rels) {
    const labelW = Number.isFinite(rel.labelW) && rel.labelW > 0 ? rel.labelW : 0;
    const labelH = Number.isFinite(rel.labelH) && rel.labelH > 0 ? rel.labelH : 14;
    const technW = Number.isFinite(rel.technW) && rel.technW > 0 ? rel.technW : 0;
    const technH = Number.isFinite(rel.technH) && rel.technH > 0 ? rel.technH : 0;
    const blockW = Math.max(labelW, technW);
    const blockH = technH > 0 ? labelH + TECHN_VERTICAL_GAP + technH : labelH;

    const mid = computeRelCurvePoint(rel.start, rel.end, rel.curved, 0.5);
    const manualX = Number.isFinite(rel.manualOffsetX) ? rel.manualOffsetX : 0;
    const manualY = Number.isFinite(rel.manualOffsetY) ? rel.manualOffsetY : 0;

    const finalize = (cx: number, cy: number): C4RelLabelPlacement => {
      const safeCx = Number.isFinite(cx) ? Math.round(cx * 100) / 100 : 0;
      const safeCy = Number.isFinite(cy) ? Math.round(cy * 100) / 100 : 0;
      const labelCenterY =
        technH > 0 ? Math.round((safeCy - blockH / 2 + labelH / 2) * 100) / 100 : safeCy;
      const technCenterY =
        technH > 0 ? Math.round((safeCy + blockH / 2 - technH / 2) * 100) / 100 : safeCy;
      const box = makeBlockBox(safeCx, safeCy, blockW, blockH);
      placedRelBoxes.push(box);
      return { cx: safeCx, labelCenterY, technCenterY, box };
    };

    if (manualX !== 0 || manualY !== 0) {
      placements.push(finalize(mid.x + manualX, mid.y + manualY));
      continue;
    }

    const dx = Math.abs(rel.end.x - rel.start.x);
    const dy = Math.abs(rel.end.y - rel.start.y);
    const isHorizontal = dx > dy * 1.5;

    interface Candidate {
      cx: number;
      cy: number;
      pref: number;
    }

    const candidates: Candidate[] = [];
    if (isHorizontal) {
      // On horizontal edges the quadratic Bezier control point (startX + dx/4, midY) lies on the
      // same horizontal line but skews t=0.5 leftward; use the true geometric corridor midpoint.
      const corridorMidX = (rel.start.x + rel.end.x) / 2;
      const corridorMidY = (rel.start.y + rel.end.y) / 2;
      const aboveY = corridorMidY - blockH / 2 - HORIZONTAL_ARROW_CLEARANCE;
      const belowY = corridorMidY + blockH / 2 + HORIZONTAL_ARROW_CLEARANCE + 2;
      candidates.push(
        { cx: corridorMidX, cy: aboveY, pref: 0 },
        { cx: corridorMidX, cy: belowY, pref: 1 },
        { cx: corridorMidX, cy: aboveY - 22, pref: 3 },
        { cx: corridorMidX, cy: belowY + 22, pref: 3.5 }
      );
      // If adjacent cards are too tight to fit horizontally between them, allow clearing above/below the card row.
      let rowTop = corridorMidY - 60;
      let rowBottom = corridorMidY + 60;
      for (const s of validShapes) {
        if (
          s.y1 <= corridorMidY &&
          s.y2 >= corridorMidY &&
          s.x2 >= Math.min(rel.start.x, rel.end.x) - 10 &&
          s.x1 <= Math.max(rel.start.x, rel.end.x) + 10
        ) {
          if (s.y1 < rowTop) {
            rowTop = s.y1;
          }
          if (s.y2 > rowBottom) {
            rowBottom = s.y2;
          }
        }
      }
      candidates.push(
        { cx: corridorMidX, cy: rowTop - blockH / 2 - 10, pref: 6 },
        { cx: corridorMidX, cy: rowBottom + blockH / 2 + 10, pref: 6.5 }
      );
    } else {
      const tSamples: { t: number; basePref: number }[] = [
        { t: 0.5, basePref: 0 },
        { t: 0.35, basePref: 1 },
        { t: 0.65, basePref: 1.1 },
        { t: 0.25, basePref: 2 },
        { t: 0.75, basePref: 2.1 },
        { t: 0.18, basePref: 3 },
        { t: 0.82, basePref: 3.1 },
      ];
      const lateralShift = Math.min(blockW / 2 + 12, 84);
      for (const { t, basePref } of tSamples) {
        const pt = computeRelCurvePoint(rel.start, rel.end, rel.curved, t);
        candidates.push(
          { cx: pt.x, cy: pt.y, pref: basePref },
          { cx: pt.x - lateralShift, cy: pt.y, pref: basePref + 1.5 },
          { cx: pt.x + lateralShift, cy: pt.y, pref: basePref + 1.6 }
        );
      }
    }

    let best = candidates[0];
    let bestScore = Number.POSITIVE_INFINITY;

    for (const candidate of candidates) {
      if (candidate.pref >= bestScore) {
        continue;
      }
      const box = makeBlockBox(candidate.cx, candidate.cy, blockW, blockH);
      const padded = padBox(box, OBSTACLE_PAD);
      let score = candidate.pref;

      for (const s of validShapes) {
        score += overlapArea(padded, s) * 1000;
        if (score >= bestScore) {
          break;
        }
      }
      if (score >= bestScore) {
        continue;
      }

      for (const h of validHeaders) {
        score += overlapArea(padded, h) * 800;
        if (score >= bestScore) {
          break;
        }
      }
      if (score >= bestScore) {
        continue;
      }

      for (const prev of placedRelBoxes) {
        score += overlapArea(padded, prev) * 500;
        if (score >= bestScore) {
          break;
        }
      }
      if (score >= bestScore) {
        continue;
      }

      for (const border of validBorders) {
        score += overlapArea(box, border) * 120;
        if (score >= bestScore) {
          break;
        }
      }

      if (score < bestScore) {
        bestScore = score;
        best = candidate;
      }
    }

    placements.push(finalize(best.cx, best.cy));
  }

  return placements;
}

/**
 * Computes a tight, centered `viewBox` and centered title coordinates from the
 * real content bounding boxes (shapes, boundaries, and placed relationship labels),
 * eliminating excess dead top whitespace and left/right clipping.
 */
export function computeC4ViewBox(input: C4ViewBoxInput): C4ViewBoxResult {
  const marginX =
    Number.isFinite(input.marginX) && input.marginX >= 0 ? Math.max(24, input.marginX) : 50;
  const marginY =
    Number.isFinite(input.marginY) && input.marginY >= 0 ? Math.max(24, input.marginY) : 24;

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const b of input.contentBoxes) {
    if (
      !Number.isFinite(b.x1) ||
      !Number.isFinite(b.y1) ||
      !Number.isFinite(b.x2) ||
      !Number.isFinite(b.y2)
    ) {
      continue;
    }
    if (b.x1 < minX) {
      minX = b.x1;
    }
    if (b.y1 < minY) {
      minY = b.y1;
    }
    if (b.x2 > maxX) {
      maxX = b.x2;
    }
    if (b.y2 > maxY) {
      maxY = b.y2;
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    const w = Math.max(100, Number.isFinite(input.fallbackWidth) ? input.fallbackWidth : 400);
    const h = Math.max(100, Number.isFinite(input.fallbackHeight) ? input.fallbackHeight : 300);
    return { minX: 0, minY: 0, width: w, height: h, titleX: w / 2, titleY: 28 };
  }

  const contentCenterX = (minX + maxX) / 2;
  let vbMinX = Math.floor(minX - marginX);
  let vbMaxX = Math.ceil(maxX + marginX);
  let vbMinY = Math.floor(minY - marginY);
  const vbMaxY = Math.ceil(maxY + marginY);

  const titleX = Math.round(contentCenterX * 100) / 100;
  const titleY = Math.round((minY - 32) * 100) / 100;

  if (input.hasTitle) {
    vbMinY = Math.min(vbMinY, Math.floor(titleY - 28));
    const titleHalfW =
      Number.isFinite(input.titleWidth) && input.titleWidth > 0 ? input.titleWidth / 2 : 0;
    if (titleHalfW > 0) {
      vbMinX = Math.min(vbMinX, Math.floor(titleX - titleHalfW - 20));
      vbMaxX = Math.max(vbMaxX, Math.ceil(titleX + titleHalfW + 20));
    }
  }

  return {
    minX: vbMinX,
    minY: vbMinY,
    width: Math.max(1, vbMaxX - vbMinX),
    height: Math.max(1, vbMaxY - vbMinY),
    titleX,
    titleY,
  };
}
