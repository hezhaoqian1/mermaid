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
const ASCII_LETTER_RE = /[A-Za-z]/;

const DEFAULT_ACTOR_RADIUS = 7;
const CARD_SIDE_INSET = 3;
const CARD_BOTTOM_INSET = 8;
const CARD_PLAIN_TOP_INSET = 6;
const CARD_ACTOR_TOP_EXTRA = 5;

export interface CardLayoutInput {
  defaultHeight: number;
  measuredTextHeight: number;
  hasActors: boolean;
  actorRadius?: number;
}

export interface CardLayoutResult {
  cardHeight: number;
  textTopInset: number;
  textBottomInset: number;
  textSideInset: number;
  adjusted: boolean;
}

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
 * Wraps a Journey actor or task label cleanly within `maxWidth` using
 * proportional character widths calibrated against the real single-line
 * `measuredWidth`. Avoids per-character DOM layout thrashing, never inserts
 * spurious hyphens mid-CJK-word, and enforces CJK punctuation line-break rules while
 * staying strictly within `maxWidth`.
 */
export function wrapJourneyLabelLines(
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
  const hyphenW = charWeight('-') * scale;

  const estLineCount = Math.max(2, Math.ceil(measuredWidth / (maxWidth * 0.92)));
  const balancedTarget = Math.min(maxWidth, (measuredWidth / estLineCount) * 1.15);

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

  // Split any single over-wide ASCII token; use hyphenation ONLY for pure ASCII letter words.
  const flatTokens: Token[] = [];
  for (const tok of tokens) {
    if (tok.width <= maxWidth || tok.text.length <= 1) {
      flatTokens.push(tok);
      continue;
    }
    const useHyphen = ASCII_LETTER_RE.test(tok.text) && !CJK_WIDE_RE.test(tok.text);
    const reserveW = useHyphen ? hyphenW : 0;
    let chunk = '';
    let chunkW = 0;
    for (const ch of [...tok.text]) {
      const cw = charWeight(ch) * scale;
      if (chunk.length > 0 && chunkW + cw + reserveW > maxWidth) {
        if (useHyphen && chunkW + hyphenW <= maxWidth && !chunk.endsWith('-')) {
          flatTokens.push({ text: chunk + '-', width: chunkW + hyphenW, isSpace: false });
        } else {
          flatTokens.push({ text: chunk, width: chunkW, isSpace: false });
        }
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
      // Closing punctuation: keep on current line ONLY if strictly <= maxWidth; otherwise
      // pull trailing closing marks + one anchor token onto the next line.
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

      // Opening punctuation: pull trailing opening brackets onto the next line.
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
 * Computes required card height and text-box insets for a Journey task or section card.
 * Single-line cards whose centered text already clears actor circles and card borders
 * stay strictly untouched (`adjusted: false`, 0px drift).
 */
export function computeCardLayout(input: CardLayoutInput): CardLayoutResult {
  const defaultHeight =
    Number.isFinite(input.defaultHeight) && input.defaultHeight > 0 ? input.defaultHeight : 50;
  const measuredH = input.measuredTextHeight;
  if (!Number.isFinite(measuredH) || measuredH <= 0) {
    return {
      cardHeight: defaultHeight,
      textTopInset: 0,
      textBottomInset: 0,
      textSideInset: 0,
      adjusted: false,
    };
  }

  const actorRadius =
    input.actorRadius !== undefined && Number.isFinite(input.actorRadius) && input.actorRadius >= 0
      ? input.actorRadius
      : DEFAULT_ACTOR_RADIUS;

  // Fast path: vertically centered text already clears top actor circles (or top/bottom edges).
  const safeClearance = input.hasActors ? actorRadius + 4 : 4;
  if (measuredH <= defaultHeight - 2 * safeClearance) {
    return {
      cardHeight: defaultHeight,
      textTopInset: 0,
      textBottomInset: 0,
      textSideInset: 0,
      adjusted: false,
    };
  }

  const textTopInset = input.hasActors ? actorRadius + CARD_ACTOR_TOP_EXTRA : CARD_PLAIN_TOP_INSET;
  const textBottomInset = CARD_BOTTOM_INSET;
  const textSideInset = CARD_SIDE_INSET;
  const requiredHeight = Math.ceil(textTopInset + measuredH + textBottomInset);

  return {
    cardHeight: Math.max(defaultHeight, requiredHeight),
    textTopInset,
    textBottomInset,
    textSideInset,
    adjusted: true,
  };
}

/**
 * Computes horizontal spacing between task actor circles so large actor counts
 * never spill past the right edge of the task card, preserving exact 10px steps
 * for normal actor counts.
 */
export function computeActorCircleStep(
  cardWidth: number,
  actorCount: number,
  baseOffset = 14,
  defaultStep = 10,
  rightMargin = 14
): number {
  if (
    !Number.isFinite(cardWidth) ||
    actorCount <= 1 ||
    baseOffset + (actorCount - 1) * defaultStep <= cardWidth - rightMargin
  ) {
    return defaultStep;
  }
  const available = Math.max(0, cardWidth - baseOffset - rightMargin);
  return Math.max(2, available / (actorCount - 1));
}

/**
 * Computes the left margin separating the actor legend column from the first
 * section/task card, preserving exact `baseLeftMargin` when the legend already fits.
 */
export function computeJourneyLeftMargin(
  baseLeftMargin: number,
  maxLegendLineWidth: number,
  labelStartX = 50,
  minGap = 16
): number {
  const safeBase = Number.isFinite(baseLeftMargin) && baseLeftMargin >= 0 ? baseLeftMargin : 150;
  if (!Number.isFinite(maxLegendLineWidth) || maxLegendLineWidth <= 0) {
    return safeBase;
  }
  const required = Math.ceil(labelStartX + maxLegendLineWidth + minGap);
  return required > safeBase ? required : safeBase;
}
