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
const NARROW_ASCII_RE = /[ ',.1:;Ifijlrt]/;
const WIDE_ASCII_RE = /[#%&@A-Z]/;
const ASCII_WORD_CHAR_RE = /[\w.-]/;

export interface VennCircleSpec {
  id: string;
  x: number;
  y: number;
  radius: number;
}

export interface VennHorizontalBand {
  left: number;
  right: number;
  width: number;
  centerX: number;
}

export interface VennTitleLayout {
  lines: string[];
  fontSize: number;
  lineHeight: number;
  titleHeight: number;
  firstLineY: number;
}

export interface VennPlacedLabel {
  lines: string[];
  fontSize: number;
  lineHeight: number;
  x: number;
  y: number;
}

export interface VennTextItemInput {
  id: string;
  text: string;
}

export interface VennPlacedTextItem {
  id: string;
  lines: string[];
  x: number;
  y: number;
  width: number;
  height: number;
  cellX: number;
  cellY: number;
  cellWidth: number;
  cellHeight: number;
}

export interface VennRegionLayoutInput {
  anchorX: number;
  anchorY: number;
  label: string;
  items: readonly VennTextItemInput[];
  owners: readonly VennCircleSpec[];
  others: readonly VennCircleSpec[];
  scale: number;
  canvasWidth: number;
  canvasHeight: number;
}

export interface VennRegionLayoutResult {
  label: VennPlacedLabel | null;
  items: VennPlacedTextItem[];
  itemFontSize: number;
  innerRadius: number;
}

function charWidthRatio(ch: string): number {
  if (CJK_WIDE_RE.test(ch)) {
    return 1.04;
  }
  if (NARROW_ASCII_RE.test(ch)) {
    return 0.36;
  }
  if (WIDE_ASCII_RE.test(ch)) {
    return 0.68;
  }
  return 0.58;
}

export function estimateVennTextWidth(text: string, fontSize: number): number {
  if (!text || !Number.isFinite(fontSize) || fontSize <= 0) {
    return 0;
  }
  let units = 0;
  for (const ch of [...text]) {
    units += charWidthRatio(ch);
  }
  return units * fontSize;
}

/**
 * Wraps a Venn label or title in O(L) time using CJK-aware proportional glyph widths,
 * enforcing opening/closing punctuation rules without hyphenation and preserving short
 * single-line labels verbatim (zero-drift).
 */
export function wrapVennTextLines(text: string, maxWidth: number, fontSize: number): string[] {
  if (!text) {
    return [];
  }
  if (!Number.isFinite(maxWidth) || maxWidth <= 0 || !Number.isFinite(fontSize) || fontSize <= 0) {
    return [text];
  }

  const explicitLines = text.split(/<br\s*\/?>|\n/);
  const wrappedAll: string[] = [];

  for (const segment of explicitLines) {
    const trimmed = segment.trim();
    if (!trimmed) {
      continue;
    }

    const totalWidth = estimateVennTextWidth(trimmed, fontSize);
    if (totalWidth <= maxWidth) {
      wrappedAll.push(trimmed);
      continue;
    }

    const chars = [...trimmed];
    const charWidths = chars.map((ch) => charWidthRatio(ch) * fontSize);

    interface Token {
      text: string;
      width: number;
      isSpace: boolean;
    }

    const tokens: Token[] = [];
    let index = 0;
    while (index < chars.length) {
      const ch = chars[index];
      if (/\s/.test(ch)) {
        tokens.push({ text: ch, width: charWidths[index], isSpace: true });
        index++;
      } else if (ASCII_WORD_CHAR_RE.test(ch)) {
        let end = index + 1;
        let tokenWidth = charWidths[index];
        while (end < chars.length && ASCII_WORD_CHAR_RE.test(chars[end])) {
          const prev = chars[end - 1];
          if ((prev === '-' || prev === '/') && end - index > 1) {
            break;
          }
          tokenWidth += charWidths[end];
          end++;
        }
        tokens.push({ text: chars.slice(index, end).join(''), width: tokenWidth, isSpace: false });
        index = end;
      } else {
        tokens.push({ text: ch, width: charWidths[index], isSpace: false });
        index++;
      }
    }

    const flatTokens: Token[] = [];
    for (const token of tokens) {
      if (token.width <= maxWidth || token.text.length <= 1) {
        flatTokens.push(token);
        continue;
      }
      let chunk = '';
      let chunkWidth = 0;
      for (const ch of [...token.text]) {
        const charWidth = charWidthRatio(ch) * fontSize;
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

    const effectiveLineWidth = Math.max(fontSize, maxWidth - fontSize * 0.6);
    const estimatedLines = Math.max(2, Math.ceil(totalWidth / effectiveLineWidth));
    const balancedTarget = Math.min(maxWidth, (totalWidth / estimatedLines) * 1.12);

    const lines: Token[][] = [];
    let current: Token[] = [];
    let currentWidth = 0;
    let remainingWidth = totalWidth;

    for (let i = 0; i < flatTokens.length; i++) {
      const token = flatTokens[i];
      remainingWidth -= token.width;
      if (current.length === 0 && token.isSpace) {
        continue;
      }
      const lineLimit = remainingWidth > balancedTarget * 0.35 ? balancedTarget : maxWidth;
      if (current.length > 0 && currentWidth + token.width > lineLimit) {
        if (token.text.length === 1 && CLOSING_PUNCTUATION.has(token.text)) {
          if (currentWidth + token.width <= maxWidth) {
            current.push(token);
            currentWidth += token.width;
            let absorbed = 1;
            while (
              absorbed < MAX_BOUND_PUNCTUATION &&
              i + 1 < flatTokens.length &&
              flatTokens[i + 1].text.length === 1 &&
              CLOSING_PUNCTUATION.has(flatTokens[i + 1].text) &&
              currentWidth + flatTokens[i + 1].width <= maxWidth
            ) {
              i++;
              const extra = flatTokens[i];
              remainingWidth -= extra.width;
              current.push(extra);
              currentWidth += extra.width;
              absorbed++;
            }
            lines.push(current);
            current = [];
            currentWidth = 0;
            continue;
          }
          const carried: Token[] = [];
          let carriedWidth = 0;
          if (current.length > 1) {
            while (
              current.length > 1 &&
              carried.length < MAX_BOUND_PUNCTUATION + 1 &&
              !current[current.length - 1].isSpace &&
              carriedWidth + current[current.length - 1].width + token.width <= maxWidth
            ) {
              const pulled = current.pop()!;
              carried.unshift(pulled);
              carriedWidth += pulled.width;
              if (!(pulled.text.length === 1 && CLOSING_PUNCTUATION.has(pulled.text))) {
                break;
              }
            }
            while (
              current.length > 1 &&
              carried.length < MAX_BOUND_PUNCTUATION + 2 &&
              current[current.length - 1].text.length === 1 &&
              OPENING_PUNCTUATION.has(current[current.length - 1].text) &&
              carriedWidth + current[current.length - 1].width + token.width <= maxWidth
            ) {
              const openToken = current.pop()!;
              carried.unshift(openToken);
              carriedWidth += openToken.width;
            }
          }
          while (current.length > 0 && current[current.length - 1].isSpace) {
            current.pop();
          }
          if (current.length > 0) {
            lines.push(current);
          }
          current = [...carried, token];
          currentWidth = carriedWidth + token.width;
          continue;
        }

        const carried: Token[] = [];
        let carriedWidth = 0;
        const nextTokenWidth = token.isSpace ? 0 : token.width;
        while (
          current.length > 1 &&
          carried.length < MAX_BOUND_PUNCTUATION &&
          current[current.length - 1].text.length === 1 &&
          OPENING_PUNCTUATION.has(current[current.length - 1].text) &&
          carriedWidth + current[current.length - 1].width + nextTokenWidth <= maxWidth
        ) {
          const openToken = current.pop()!;
          carried.unshift(openToken);
          carriedWidth += openToken.width;
        }
        while (current.length > 0 && current[current.length - 1].isSpace) {
          current.pop();
        }
        if (current.length > 0) {
          lines.push(current);
        }
        current = [...carried];
        currentWidth = carriedWidth;
        if (!token.isSpace) {
          current.push(token);
          currentWidth += token.width;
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

    for (const line of lines) {
      const joined = line
        .map((t) => t.text)
        .join('')
        .trim();
      if (joined) {
        wrappedAll.push(joined);
      }
    }
  }

  return wrappedAll.length > 0 ? wrappedAll : [text];
}

/**
 * Computes responsive wrapping and vertical reservation for the Venn diagram title so
 * long CJK or English titles never clip horizontally or overlap the top circles.
 */
export function computeVennTitleLayout(
  title: string,
  svgWidth: number,
  scale: number
): VennTitleLayout {
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 0.5;
  const safeWidth = Number.isFinite(svgWidth) && svgWidth > 0 ? svgWidth : 800;
  const baseFontSize = Math.max(12, Math.round(32 * safeScale * 10) / 10);
  const baseTitleHeight = 48 * safeScale;
  const horizontalMargin = Math.max(16, Math.round(32 * safeScale));
  const maxWidth = Math.max(80, safeWidth - horizontalMargin * 2);

  if (estimateVennTextWidth(title, baseFontSize) <= maxWidth) {
    return {
      lines: [title],
      fontSize: baseFontSize,
      lineHeight: Math.round(baseFontSize * 1.25),
      titleHeight: baseTitleHeight,
      firstLineY: 32 * safeScale,
    };
  }

  const candidateMultipliers = [1, 0.92, 0.85, 0.78];
  let bestLines = wrapVennTextLines(title, maxWidth, baseFontSize);
  let bestFontSize = baseFontSize;

  for (const multiplier of candidateMultipliers) {
    const candidateFontSize = Math.max(11, Math.round(baseFontSize * multiplier * 10) / 10);
    const lines = wrapVennTextLines(title, maxWidth, candidateFontSize);
    const fitsAll = lines.every(
      (line) => estimateVennTextWidth(line, candidateFontSize) <= maxWidth
    );
    if (fitsAll && lines.length <= 2) {
      bestLines = lines;
      bestFontSize = candidateFontSize;
      break;
    }
    if (lines.length < bestLines.length) {
      bestLines = lines;
      bestFontSize = candidateFontSize;
    }
  }

  const lineHeight = Math.round(bestFontSize * 1.3);
  const topPadding = Math.max(10, Math.round(16 * safeScale));
  const bottomPadding = Math.max(8, Math.round(16 * safeScale));
  const titleHeight = Math.max(
    baseTitleHeight,
    topPadding + bestLines.length * lineHeight + bottomPadding
  );
  const firstLineY = topPadding + bestFontSize * 0.55;

  return {
    lines: bestLines,
    fontSize: bestFontSize,
    lineHeight,
    titleHeight,
    firstLineY,
  };
}

/**
 * Closed-form horizontal safe interval [left, right] for a vertical band [y0, y1]
 * that stays strictly inside all owning circles (with `ownerMargin`) and outside all
 * non-owning circles (with `otherMargin`), clamped to the SVG canvas.
 */
export function computeHorizontalBandInterval(
  anchorX: number,
  y0: number,
  y1: number,
  owners: readonly VennCircleSpec[],
  others: readonly VennCircleSpec[],
  ownerMargin: number,
  otherMargin: number,
  canvasWidth: number
): VennHorizontalBand | null {
  if (owners.length === 0 || !Number.isFinite(y0) || !Number.isFinite(y1) || y1 <= y0) {
    return null;
  }

  const canvasPad = 8;
  let left = canvasPad;
  let right = Math.max(canvasPad, canvasWidth - canvasPad);

  for (const circle of owners) {
    const effectiveRadius = circle.radius - ownerMargin;
    if (!Number.isFinite(effectiveRadius) || effectiveRadius <= 0) {
      return null;
    }
    const maxDeltaY = Math.max(Math.abs(y0 - circle.y), Math.abs(y1 - circle.y));
    if (maxDeltaY >= effectiveRadius) {
      return null;
    }
    const halfChord = Math.sqrt(effectiveRadius * effectiveRadius - maxDeltaY * maxDeltaY);
    left = Math.max(left, circle.x - halfChord);
    right = Math.min(right, circle.x + halfChord);
    if (left >= right) {
      return null;
    }
  }

  if (otherMargin > -1e6) {
    for (const circle of others) {
      const excludedRadius = circle.radius + otherMargin;
      if (!Number.isFinite(excludedRadius) || excludedRadius <= 0) {
        continue;
      }
      const nearestY = Math.max(y0, Math.min(y1, circle.y));
      const minDeltaY = Math.abs(nearestY - circle.y);
      if (minDeltaY >= excludedRadius) {
        continue;
      }
      const blockedHalf = Math.sqrt(excludedRadius * excludedRadius - minDeltaY * minDeltaY);
      if (anchorX < circle.x) {
        right = Math.min(right, circle.x - blockedHalf);
      } else if (anchorX > circle.x) {
        left = Math.max(left, circle.x + blockedHalf);
      } else {
        return null;
      }
      if (left >= right) {
        return null;
      }
    }
  }

  return {
    left,
    right,
    width: right - left,
    centerX: (left + right) / 2,
  };
}

function computeTieredHorizontalBand(
  anchorX: number,
  y0: number,
  y1: number,
  owners: readonly VennCircleSpec[],
  others: readonly VennCircleSpec[],
  ownerMargin: number,
  otherMargin: number,
  canvasWidth: number,
  minPreferredWidth: number
): VennHorizontalBand | null {
  const strict = computeHorizontalBandInterval(
    anchorX,
    y0,
    y1,
    owners,
    others,
    ownerMargin,
    otherMargin,
    canvasWidth
  );
  if (strict && strict.width >= minPreferredWidth) {
    return strict;
  }

  const tightExclusive = computeHorizontalBandInterval(
    anchorX,
    y0,
    y1,
    owners,
    others,
    ownerMargin,
    2,
    canvasWidth
  );
  if (tightExclusive && tightExclusive.width >= Math.min(minPreferredWidth, 24)) {
    return tightExclusive;
  }

  const zeroExclusive = computeHorizontalBandInterval(
    anchorX,
    y0,
    y1,
    owners,
    others,
    ownerMargin,
    0,
    canvasWidth
  );
  if (zeroExclusive && zeroExclusive.width >= 18) {
    return zeroExclusive;
  }

  return (
    strict ??
    tightExclusive ??
    zeroExclusive ??
    computeHorizontalBandInterval(
      anchorX,
      y0,
      y1,
      owners,
      others,
      Math.max(2, ownerMargin * 0.5),
      -1e9,
      canvasWidth
    )
  );
}

function computeVerticalSpan(
  anchorX: number,
  anchorY: number,
  owners: readonly VennCircleSpec[],
  others: readonly VennCircleSpec[],
  ownerMargin: number,
  otherMargin: number,
  canvasHeight: number
): { yMin: number; yMax: number } | null {
  if (owners.length === 0) {
    return null;
  }
  const canvasPad = 6;
  let yMin = canvasPad;
  let yMax = Math.max(canvasPad, canvasHeight - canvasPad);

  for (const circle of owners) {
    const effectiveRadius = circle.radius - ownerMargin;
    if (!Number.isFinite(effectiveRadius) || effectiveRadius <= 0) {
      return null;
    }
    const deltaX = Math.abs(anchorX - circle.x);
    if (deltaX >= effectiveRadius) {
      return null;
    }
    const halfSpan = Math.sqrt(effectiveRadius * effectiveRadius - deltaX * deltaX);
    yMin = Math.max(yMin, circle.y - halfSpan);
    yMax = Math.min(yMax, circle.y + halfSpan);
    if (yMin >= yMax) {
      return null;
    }
  }

  if (otherMargin > -1e6) {
    for (const circle of others) {
      const excludedRadius = circle.radius + otherMargin;
      if (!Number.isFinite(excludedRadius) || excludedRadius <= 0) {
        continue;
      }
      const deltaX = Math.abs(anchorX - circle.x);
      if (deltaX >= excludedRadius) {
        continue;
      }
      const blockedHalf = Math.sqrt(excludedRadius * excludedRadius - deltaX * deltaX);
      if (anchorY < circle.y) {
        yMax = Math.min(yMax, circle.y - blockedHalf);
      } else if (anchorY > circle.y) {
        yMin = Math.max(yMin, circle.y + blockedHalf);
      } else {
        return null;
      }
      if (yMin >= yMax) {
        return null;
      }
    }
  }

  return yMax > yMin ? { yMin, yMax } : null;
}

function computeTieredVerticalSpan(
  anchorX: number,
  anchorY: number,
  owners: readonly VennCircleSpec[],
  others: readonly VennCircleSpec[],
  ownerMargin: number,
  otherMargin: number,
  canvasHeight: number
): { yMin: number; yMax: number } {
  const strict = computeVerticalSpan(
    anchorX,
    anchorY,
    owners,
    others,
    ownerMargin,
    otherMargin,
    canvasHeight
  );
  if (strict && strict.yMax - strict.yMin >= 28) {
    return strict;
  }

  const tight = computeVerticalSpan(anchorX, anchorY, owners, others, ownerMargin, 1, canvasHeight);
  if (tight && tight.yMax - tight.yMin >= 20) {
    return tight;
  }

  const ownerOnly = computeVerticalSpan(
    anchorX,
    anchorY,
    owners,
    others,
    Math.max(2, ownerMargin * 0.5),
    -1e9,
    canvasHeight
  );
  if (ownerOnly) {
    return ownerOnly;
  }

  return {
    yMin: Math.max(6, anchorY - 24),
    yMax: Math.min(canvasHeight - 6, anchorY + 24),
  };
}

function fitLabelInSpan(
  label: string,
  anchorX: number,
  anchorY: number,
  yMin: number,
  yMax: number,
  owners: readonly VennCircleSpec[],
  others: readonly VennCircleSpec[],
  ownerMargin: number,
  otherMargin: number,
  canvasWidth: number,
  maxFontSize: number,
  minFontSize: number,
  allowZeroDrift: boolean
): VennPlacedLabel {
  const spanHeight = Math.max(12, yMax - yMin);
  const yMid = (yMin + yMax) / 2;

  if (allowZeroDrift) {
    const singleHeight = maxFontSize * 1.15;
    const band = computeHorizontalBandInterval(
      anchorX,
      anchorY - singleHeight / 2,
      anchorY + singleHeight / 2,
      owners,
      others,
      ownerMargin,
      otherMargin,
      canvasWidth
    );
    const singleWidth = estimateVennTextWidth(label, maxFontSize);
    if (
      band &&
      singleWidth <= band.width * 0.96 &&
      anchorX - singleWidth / 2 >= band.left &&
      anchorX + singleWidth / 2 <= band.right
    ) {
      return {
        lines: [label],
        fontSize: maxFontSize,
        lineHeight: Math.round(maxFontSize * 1.25),
        x: anchorX,
        y: anchorY,
      };
    }
  }

  let best: { score: number; placed: VennPlacedLabel } | null = null;
  const startFont = Math.floor(maxFontSize);
  const endFont = Math.max(8, Math.floor(minFontSize));

  for (let fontSize = startFont; fontSize >= endFont; fontSize -= 1) {
    const lineHeight = Math.max(fontSize + 2, Math.round(fontSize * 1.22));
    for (let maxLines = 1; maxLines <= 4; maxLines++) {
      const targetHeight = (maxLines - 1) * lineHeight + fontSize;
      if (targetHeight > spanHeight) {
        break;
      }
      const candidateY = Math.max(
        yMin + targetHeight / 2,
        Math.min(yMax - targetHeight / 2, maxLines === 1 ? anchorY : yMid)
      );
      const band = computeTieredHorizontalBand(
        anchorX,
        candidateY - targetHeight / 2,
        candidateY + targetHeight / 2,
        owners,
        others,
        ownerMargin,
        otherMargin,
        canvasWidth,
        Math.max(24, fontSize * 2)
      );
      if (!band || band.width < fontSize * 1.2) {
        continue;
      }

      const lines = wrapVennTextLines(label, band.width * 0.95, fontSize);
      if (lines.length > maxLines) {
        continue;
      }
      const actualHeight = (lines.length - 1) * lineHeight + fontSize;
      if (actualHeight > spanHeight) {
        continue;
      }
      const exactY = Math.max(yMin + actualHeight / 2, Math.min(yMax - actualHeight / 2, yMid));
      const exactBand = computeTieredHorizontalBand(
        anchorX,
        exactY - actualHeight / 2,
        exactY + actualHeight / 2,
        owners,
        others,
        ownerMargin,
        otherMargin,
        canvasWidth,
        Math.max(20, fontSize * 1.5)
      );
      if (!exactBand) {
        continue;
      }

      const maxLineWidth = Math.max(...lines.map((line) => estimateVennTextWidth(line, fontSize)));
      if (maxLineWidth > exactBand.width * 0.98) {
        continue;
      }

      const score = fontSize * 12 - (lines.length - 1) * 1.8;
      if (!best || score > best.score) {
        best = {
          score,
          placed: {
            lines,
            fontSize,
            lineHeight,
            x: exactBand.centerX,
            y: exactY,
          },
        };
      }
      break;
    }
    if (best && best.placed.fontSize >= fontSize) {
      break;
    }
  }

  if (best) {
    return best.placed;
  }

  // Fallback for microscopically narrow intersections: clamp strictly to owner-only band.
  const fallbackFont = Math.max(8, minFontSize);
  const fallbackLineHeight = Math.max(fallbackFont + 1, Math.round(fallbackFont * 1.18));
  const fallbackBand = computeTieredHorizontalBand(
    anchorX,
    yMid - fallbackFont / 2,
    yMid + fallbackFont / 2,
    owners,
    others,
    2,
    0,
    canvasWidth,
    16
  );
  const fallbackWidth = Math.max(24, (fallbackBand?.width ?? 48) * 0.95);
  return {
    lines: wrapVennTextLines(label, fallbackWidth, fallbackFont),
    fontSize: fallbackFont,
    lineHeight: fallbackLineHeight,
    x: fallbackBand?.centerX ?? anchorX,
    y: yMid,
  };
}

/**
 * Computes exact circle-contained layout for a Venn region's set/intersection title and
 * optional child `venn-text-nodes`, preventing label overflow, text-node collisions, and
 * cross-region overlaps.
 */
export function computeVennRegionLayout(input: VennRegionLayoutInput): VennRegionLayoutResult {
  const { anchorX, anchorY, label, items, owners, others, scale, canvasWidth, canvasHeight } =
    input;

  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 0.5;
  const ownerMargin = Math.max(6, Math.round(12 * safeScale));
  const otherMargin = Math.max(4, Math.round(10 * safeScale));
  const baseLabelFont = Math.max(10, 48 * safeScale);
  const minLabelFont = Math.max(9, Math.round(18 * safeScale));

  const minCircleRadius = owners.length > 0 ? Math.min(...owners.map((c) => c.radius)) : 0;
  const innerRadiusRaw =
    owners.length > 0
      ? Math.min(...owners.map((c) => c.radius - Math.hypot(anchorX - c.x, anchorY - c.y)))
      : 0;
  let innerRadius = Number.isFinite(innerRadiusRaw) ? Math.max(0, innerRadiusRaw) : 0;
  if (innerRadius === 0 && Number.isFinite(minCircleRadius)) {
    innerRadius = minCircleRadius * 0.6;
  }

  const trimmedLabel = label.trim();
  const hasLabel = trimmedLabel.length > 0;
  const span = computeTieredVerticalSpan(
    anchorX,
    anchorY,
    owners,
    others,
    ownerMargin,
    otherMargin,
    canvasHeight
  );

  // Case 1: Label-only region (no child text nodes).
  if (items.length === 0) {
    if (!hasLabel) {
      return { label: null, items: [], itemFontSize: 0, innerRadius };
    }
    return {
      label: fitLabelInSpan(
        trimmedLabel,
        anchorX,
        anchorY,
        span.yMin,
        span.yMax,
        owners,
        others,
        ownerMargin,
        otherMargin,
        canvasWidth,
        baseLabelFont,
        minLabelFont,
        true
      ),
      items: [],
      itemFontSize: 0,
      innerRadius,
    };
  }

  // Case 2: Region containing child text nodes (with or without a region header label).
  const totalSpanHeight = Math.max(40, span.yMax - span.yMin);
  const sectionGap = hasLabel ? Math.max(6, Math.round(14 * safeScale)) : 0;
  const rowGap = Math.max(4, Math.round(8 * safeScale));
  const colGap = Math.max(6, Math.round(10 * safeScale));
  const maxHeaderFont = Math.min(baseLabelFont, Math.max(12, Math.round(30 * safeScale)));
  const minHeaderFont = Math.max(10, Math.round(20 * safeScale));
  const maxItemFont = Math.max(10, Math.round(28 * safeScale));
  const minItemFont = Math.max(8.5, Math.round(17 * safeScale));

  const candidateColsSet = new Set<number>([1]);
  if (items.length >= 2) {
    candidateColsSet.add(2);
  }
  if (items.length >= 5) {
    candidateColsSet.add(Math.ceil(Math.sqrt(items.length)));
  }
  const candidateCols = [...candidateColsSet];

  interface EvaluatedLayout {
    score: number;
    label: VennPlacedLabel | null;
    items: VennPlacedTextItem[];
    itemFontSize: number;
  }

  let bestLayout: EvaluatedLayout | null = null;

  const headerFontCandidates: number[] = [];
  if (hasLabel) {
    for (let f = Math.floor(maxHeaderFont); f >= Math.floor(minHeaderFont); f -= 1) {
      headerFontCandidates.push(f);
    }
  } else {
    headerFontCandidates.push(0);
  }

  for (const cols of candidateCols) {
    const rows = Math.ceil(items.length / cols);

    for (const headerFont of headerFontCandidates) {
      const headerLineHeight =
        headerFont > 0 ? Math.max(headerFont + 2, Math.round(headerFont * 1.22)) : 0;
      const itemMaxAllowed = headerFont > 0 ? Math.min(maxItemFont, headerFont - 1) : maxItemFont;

      for (let itemFont = Math.floor(itemMaxAllowed); itemFont >= minItemFont; itemFont -= 0.5) {
        const itemLineHeight = Math.max(itemFont + 2, Math.round(itemFont * 1.22));
        // Estimate compact header + rows height centered inside [span.yMin, span.yMax].
        const maxHeaderLines = hasLabel ? (totalSpanHeight >= 110 ? 2 : 1) : 0;
        const probeHeaderH = hasLabel ? (maxHeaderLines - 1) * headerLineHeight + headerFont : 0;
        const maxItemLinesPerCell = rows <= 2 ? 2 : 1;
        const minRowH = itemLineHeight + 4;
        const maxRowH = Math.max(
          minRowH,
          Math.floor((totalSpanHeight - probeHeaderH - sectionGap - rowGap * (rows - 1)) / rows)
        );
        if (maxRowH < itemFont + 2) {
          continue;
        }
        const preferredRowH = Math.min(maxRowH, maxItemLinesPerCell * itemLineHeight + 4);

        // First probe header lines using a realistic upper band inside [span.yMin, span.yMax].
        const roughBlockH = probeHeaderH + sectionGap + rows * preferredRowH + (rows - 1) * rowGap;
        const clampedBlockH = Math.min(totalSpanHeight, roughBlockH);
        const roughTop = (span.yMin + span.yMax) / 2 - clampedBlockH / 2;

        let placedLabel: VennPlacedLabel | null = null;
        let actualHeaderH = 0;

        if (hasLabel) {
          const headerBand = computeTieredHorizontalBand(
            anchorX,
            roughTop,
            roughTop + probeHeaderH,
            owners,
            others,
            ownerMargin,
            otherMargin,
            canvasWidth,
            Math.max(36, headerFont * 2.5)
          );
          if (!headerBand || headerBand.width < headerFont * 2) {
            continue;
          }
          const headerLines = wrapVennTextLines(trimmedLabel, headerBand.width * 0.95, headerFont);
          if (headerLines.length > 3) {
            continue;
          }
          const maxHeaderLineWidth = Math.max(
            ...headerLines.map((line) => estimateVennTextWidth(line, headerFont))
          );
          if (maxHeaderLineWidth > headerBand.width * 0.98) {
            continue;
          }
          actualHeaderH = (headerLines.length - 1) * headerLineHeight + headerFont;
          placedLabel = {
            lines: headerLines,
            fontSize: headerFont,
            lineHeight: headerLineHeight,
            x: headerBand.centerX,
            y: roughTop + actualHeaderH / 2,
          };
        }

        // Now evaluate each row of items with exact per-row safe horizontal bands.
        const availableGridH = totalSpanHeight - actualHeaderH - sectionGap;
        if (availableGridH < rows * (itemFont + 2) + (rows - 1) * rowGap) {
          continue;
        }

        // First measure actual line count per row using initial centered grid Y coordinates.
        const provisionalRowH = Math.min(
          preferredRowH,
          (availableGridH - (rows - 1) * rowGap) / rows
        );
        const provisionalGridH = rows * provisionalRowH + (rows - 1) * rowGap;
        const totalBlockH = actualHeaderH + sectionGap + provisionalGridH;
        const blockTop = Math.max(span.yMin, (span.yMin + span.yMax) / 2 - totalBlockH / 2);

        // Re-verify header at exact final blockTop.
        if (placedLabel) {
          const exactHeaderBand = computeTieredHorizontalBand(
            anchorX,
            blockTop,
            blockTop + actualHeaderH,
            owners,
            others,
            ownerMargin,
            otherMargin,
            canvasWidth,
            Math.max(32, headerFont * 2)
          );
          if (!exactHeaderBand) {
            continue;
          }
          const maxHeaderLineWidth = Math.max(
            ...placedLabel.lines.map((line) => estimateVennTextWidth(line, headerFont))
          );
          if (maxHeaderLineWidth > exactHeaderBand.width * 0.98) {
            continue;
          }
          placedLabel = {
            ...placedLabel,
            x: exactHeaderBand.centerX,
            y: blockTop + actualHeaderH / 2,
          };
        }

        const gridTop = blockTop + actualHeaderH + sectionGap;
        const placedItems: VennPlacedTextItem[] = [];
        let allItemsFit = true;
        let extraWrapLines = 0;

        for (let r = 0; r < rows; r++) {
          const rowY0 = gridTop + r * (provisionalRowH + rowGap);
          const rowY1 = rowY0 + provisionalRowH;
          const rowBand = computeTieredHorizontalBand(
            anchorX,
            rowY0,
            rowY1,
            owners,
            others,
            ownerMargin,
            otherMargin,
            canvasWidth,
            Math.max(30, itemFont * 2.5)
          );
          if (!rowBand || rowBand.width < itemFont * 2) {
            allItemsFit = false;
            break;
          }

          const rowStartIndex = r * cols;
          const itemsInRow = Math.min(cols, items.length - rowStartIndex);
          const cellWidth = (rowBand.width - colGap * (itemsInRow - 1)) / itemsInRow;
          if (cellWidth < itemFont * 1.8) {
            allItemsFit = false;
            break;
          }

          for (let c = 0; c < itemsInRow; c++) {
            const item = items[rowStartIndex + c];
            const cellX = rowBand.left + c * (cellWidth + colGap);
            const boxWidth = Math.max(12, cellWidth * 0.96);
            const boxHeight = Math.max(12, provisionalRowH * 0.96);
            const itemLines = wrapVennTextLines(item.text, boxWidth * 0.96, itemFont);
            const neededHeight = (itemLines.length - 1) * itemLineHeight + itemFont;
            const maxItemLineWidth = Math.max(
              ...itemLines.map((line) => estimateVennTextWidth(line, itemFont))
            );
            if (neededHeight > boxHeight + 1 || maxItemLineWidth > boxWidth * 0.99) {
              allItemsFit = false;
              break;
            }
            extraWrapLines += Math.max(0, itemLines.length - 1);
            placedItems.push({
              id: item.id,
              lines: itemLines,
              x: cellX + (cellWidth - boxWidth) / 2,
              y: rowY0 + (provisionalRowH - boxHeight) / 2,
              width: boxWidth,
              height: boxHeight,
              cellX,
              cellY: rowY0,
              cellWidth,
              cellHeight: provisionalRowH,
            });
          }
          if (!allItemsFit) {
            break;
          }
        }

        if (!allItemsFit) {
          continue;
        }

        const headerWrapPenalty = placedLabel ? (placedLabel.lines.length - 1) * 1.5 : 0;
        const score = itemFont * 14 + headerFont * 5 - extraWrapLines * 3.5 - headerWrapPenalty;
        if (!bestLayout || score > bestLayout.score) {
          bestLayout = {
            score,
            label: placedLabel,
            items: placedItems,
            itemFontSize: itemFont,
          };
        }
        // Largest fitting itemFont for this (cols, headerFont) already found.
        break;
      }
    }
  }

  if (bestLayout) {
    return {
      label: bestLayout.label,
      items: bestLayout.items,
      itemFontSize: bestLayout.itemFontSize,
      innerRadius,
    };
  }

  // Safe fallback if region is extremely cramped: place compact label + compact single-column list.
  const fallbackItemFont = minItemFont;
  const fallbackHeader = hasLabel
    ? fitLabelInSpan(
        trimmedLabel,
        anchorX,
        span.yMin + totalSpanHeight * 0.2,
        span.yMin,
        span.yMin + totalSpanHeight * 0.36,
        owners,
        others,
        ownerMargin,
        otherMargin,
        canvasWidth,
        minHeaderFont,
        8,
        false
      )
    : null;
  const fallbackGridTop = fallbackHeader
    ? fallbackHeader.y +
      ((fallbackHeader.lines.length - 1) * fallbackHeader.lineHeight + fallbackHeader.fontSize) /
        2 +
      4
    : span.yMin;
  const fallbackGridH = Math.max(20, span.yMax - fallbackGridTop);
  const cols = Math.max(1, Math.ceil(Math.sqrt(items.length)));
  const rows = Math.ceil(items.length / cols);
  const cellHeight = fallbackGridH / rows;
  const fallbackItems: VennPlacedTextItem[] = [];

  for (let r = 0; r < rows; r++) {
    const rowY0 = fallbackGridTop + r * cellHeight;
    const rowBand = computeTieredHorizontalBand(
      anchorX,
      rowY0,
      rowY0 + cellHeight,
      owners,
      others,
      2,
      0,
      canvasWidth,
      16
    ) ?? {
      left: anchorX - Math.max(24, innerRadius * 0.65),
      right: anchorX + Math.max(24, innerRadius * 0.65),
      width: Math.max(48, innerRadius * 1.3),
      centerX: anchorX,
    };
    const rowStartIndex = r * cols;
    const itemsInRow = Math.min(cols, items.length - rowStartIndex);
    const cellWidth = rowBand.width / itemsInRow;
    for (let c = 0; c < itemsInRow; c++) {
      const item = items[rowStartIndex + c];
      const cellX = rowBand.left + c * cellWidth;
      const boxWidth = cellWidth * 0.92;
      const boxHeight = cellHeight * 0.92;
      fallbackItems.push({
        id: item.id,
        lines: wrapVennTextLines(item.text, boxWidth * 0.95, fallbackItemFont),
        x: cellX + (cellWidth - boxWidth) / 2,
        y: rowY0 + (cellHeight - boxHeight) / 2,
        width: boxWidth,
        height: boxHeight,
        cellX,
        cellY: rowY0,
        cellWidth,
        cellHeight,
      });
    }
  }

  return {
    label: fallbackHeader,
    items: fallbackItems,
    itemFontSize: fallbackItemFont,
    innerRadius,
  };
}
