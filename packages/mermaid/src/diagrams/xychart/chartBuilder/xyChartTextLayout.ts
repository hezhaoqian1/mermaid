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
 * Wraps an XYChart title or category label cleanly within `maxWidth` using
 * proportional character widths calibrated to `measuredWidth`. Returns `[text]`
 * untouched when the text already fits (strict zero-drift fast path).
 */
export function wrapXYChartTextLines(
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

  const rawWeights = chars.map(charWeight);
  const totalRaw = rawWeights.reduce((acc, w) => acc + w, 0);
  if (totalRaw <= 0) {
    return [text];
  }
  const scale = measuredWidth / totalRaw;
  const widths = rawWeights.map((w) => w * scale);

  const estimatedLineCount = Math.max(2, Math.ceil(measuredWidth / maxWidth));
  const balancedTarget = Math.min(maxWidth, (measuredWidth / estimatedLineCount) * 1.12);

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

  const flatTokens: Token[] = [];
  for (const token of tokens) {
    if (token.width <= maxWidth || token.text.length <= 1) {
      flatTokens.push(token);
      continue;
    }
    let chunk = '';
    let chunkWidth = 0;
    for (const ch of [...token.text]) {
      const charWidth = charWeight(ch) * scale;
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

  const lines: Token[][] = [];
  let current: Token[] = [];
  let currentWidth = 0;
  let remainingWidth = measuredWidth;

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

export function estimateMaxWrappedLineWidth(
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

export interface BottomAxisLabelPlanInput {
  tickWidths: readonly number[];
  labelHeight: number;
  axisWidth: number;
  plotLeftX: number;
  baseOuterPadding: number;
  userRotationDeg: number;
  minGap?: number;
}

export interface BottomAxisLabelPlan {
  autoRotated: boolean;
  rotationDeg: number;
  outerPadding: number;
  requiredHeight: number;
}

/**
 * Decides whether bottom X-axis category labels collide horizontally and, if so
 * (and only when `userRotationDeg === 0`), chooses a clean negative tilt angle
 * (`-35`, `-45`, or `-60` deg, right-anchored under each tick) with left-edge
 * clearance. Non-colliding labels stay strictly untouched (`autoRotated: false`).
 */
export function computeBottomAxisLabelPlan(input: BottomAxisLabelPlanInput): BottomAxisLabelPlan {
  const labelH =
    Number.isFinite(input.labelHeight) && input.labelHeight > 0 ? input.labelHeight : 14;
  const baseOuter =
    Number.isFinite(input.baseOuterPadding) && input.baseOuterPadding >= 0
      ? input.baseOuterPadding
      : 0;
  const minGap = input.minGap ?? 6;
  const n = input.tickWidths.length;

  if (
    input.userRotationDeg !== 0 ||
    n <= 1 ||
    !Number.isFinite(input.axisWidth) ||
    input.axisWidth <= 0
  ) {
    return {
      autoRotated: false,
      rotationDeg: input.userRotationDeg,
      outerPadding: baseOuter,
      requiredHeight: labelH,
    };
  }

  let maxW = 0;
  for (const w of input.tickWidths) {
    if (Number.isFinite(w) && w > maxW) {
      maxW = w;
    }
  }
  if (maxW <= 0) {
    return {
      autoRotated: false,
      rotationDeg: 0,
      outerPadding: baseOuter,
      requiredHeight: labelH,
    };
  }

  const usableSpan = Math.max(1, input.axisWidth - 2 * baseOuter);
  const tickStep = usableSpan / (n - 1);

  let hasCollision = false;
  for (let i = 0; i < n - 1; i++) {
    const wA = Number.isFinite(input.tickWidths[i]) ? input.tickWidths[i] : 0;
    const wB = Number.isFinite(input.tickWidths[i + 1]) ? input.tickWidths[i + 1] : 0;
    if (wA / 2 + wB / 2 + minGap > tickStep) {
      hasCollision = true;
      break;
    }
  }

  if (!hasCollision) {
    return {
      autoRotated: false,
      rotationDeg: 0,
      outerPadding: baseOuter,
      requiredHeight: labelH,
    };
  }

  // Pick the gentlest angle whose perpendicular spacing clears adjacent rotated labels.
  const candidateAngles = [-35, -45, -60];
  let chosenDeg = -60;
  for (const deg of candidateAngles) {
    const rad = (Math.abs(deg) * Math.PI) / 180;
    if (tickStep * Math.sin(rad) >= labelH + 3) {
      chosenDeg = deg;
      break;
    }
  }

  const absRad = (Math.abs(chosenDeg) * Math.PI) / 180;
  const firstW = Number.isFinite(input.tickWidths[0]) ? input.tickWidths[0] : maxW;
  const plotLeftX = Number.isFinite(input.plotLeftX) && input.plotLeftX >= 0 ? input.plotLeftX : 0;
  const leftProjection = firstW * Math.cos(absRad);
  const neededOuterForFirst = Math.max(0, Math.ceil(leftProjection + 8 - plotLeftX));
  const maxOuterPadding = Math.floor(input.axisWidth * 0.25);
  const outerPadding = Math.min(Math.max(baseOuter, neededOuterForFirst), maxOuterPadding);
  const requiredHeight = Math.ceil(maxW * Math.sin(absRad) + labelH * Math.cos(absRad));

  return {
    autoRotated: true,
    rotationDeg: chosenDeg,
    outerPadding,
    requiredHeight,
  };
}
