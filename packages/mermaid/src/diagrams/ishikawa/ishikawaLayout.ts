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
const ASCII_WORD_CHAR_RE = /[\w.-]/;

function charVisualUnits(ch: string): number {
  if (CJK_WIDE_RE.test(ch)) {
    return 1.0;
  }
  if (NARROW_ASCII_RE.test(ch)) {
    return 0.36;
  }
  return 0.56;
}

export function estimateIshikawaVisualUnits(text: string): number {
  if (!text) {
    return 0;
  }
  let units = 0;
  for (const ch of [...text]) {
    units += charVisualUnits(ch);
  }
  return units;
}

/**
 * Wraps an Ishikawa (fishbone) label cleanly in O(L) time using CJK-aware visual width
 * units (1.0 per CJK ideograph, ~0.56 per Latin char), respecting explicit `<br/>`/`\n`
 * breaks and CJK opening/closing punctuation rules without hyphen insertion.
 * Short labels already fitting `maxVisualUnits` are returned verbatim (zero-drift).
 */
export function wrapIshikawaText(text: string, maxVisualUnits: number): string {
  if (!text || !Number.isFinite(maxVisualUnits) || maxVisualUnits <= 0) {
    return text ?? '';
  }

  const explicitLines = text.split(/<br\s*\/?>|\n/);
  const wrappedAll: string[] = [];

  for (const segment of explicitLines) {
    const trimmed = segment.trim();
    if (!trimmed) {
      if (explicitLines.length > 1) {
        wrappedAll.push('');
      }
      continue;
    }

    const totalUnits = estimateIshikawaVisualUnits(trimmed);
    if (totalUnits <= maxVisualUnits) {
      wrappedAll.push(trimmed);
      continue;
    }

    const chars = [...trimmed];
    const unitWidths = chars.map(charVisualUnits);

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
        tokens.push({ text: ch, width: unitWidths[idx], isSpace: true });
        idx++;
      } else if (ASCII_WORD_CHAR_RE.test(ch)) {
        let end = idx + 1;
        let w = unitWidths[idx];
        while (end < chars.length && ASCII_WORD_CHAR_RE.test(chars[end])) {
          const prev = chars[end - 1];
          if ((prev === '-' || prev === '/') && end - idx > 1) {
            break;
          }
          w += unitWidths[end];
          end++;
        }
        tokens.push({ text: chars.slice(idx, end).join(''), width: w, isSpace: false });
        idx = end;
      } else {
        tokens.push({ text: ch, width: unitWidths[idx], isSpace: false });
        idx++;
      }
    }

    // Split any single over-wide ASCII token safely below maxVisualUnits.
    const flatTokens: Token[] = [];
    for (const token of tokens) {
      if (token.width <= maxVisualUnits || token.text.length <= 1) {
        flatTokens.push(token);
        continue;
      }
      let chunk = '';
      let chunkWidth = 0;
      for (const ch of [...token.text]) {
        const charWidth = charVisualUnits(ch);
        if (chunk.length > 0 && chunkWidth + charWidth > maxVisualUnits) {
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

    const estimatedLines = Math.max(2, Math.ceil(totalUnits / maxVisualUnits));
    const balancedTarget = Math.min(maxVisualUnits, (totalUnits / estimatedLines) * 1.12);

    const lines: Token[][] = [];
    let current: Token[] = [];
    let currentWidth = 0;
    let remainingWidth = totalUnits;

    for (let i = 0; i < flatTokens.length; i++) {
      const token = flatTokens[i];
      remainingWidth -= token.width;
      if (current.length === 0 && token.isSpace) {
        continue;
      }
      const lineLimit = remainingWidth > balancedTarget * 0.35 ? balancedTarget : maxVisualUnits;
      if (current.length > 0 && currentWidth + token.width > lineLimit) {
        if (token.text.length === 1 && CLOSING_PUNCTUATION.has(token.text)) {
          if (currentWidth + token.width <= maxVisualUnits) {
            current.push(token);
            currentWidth += token.width;
            let absorbed = 1;
            while (
              absorbed < MAX_BOUND_PUNCTUATION &&
              i + 1 < flatTokens.length &&
              flatTokens[i + 1].text.length === 1 &&
              CLOSING_PUNCTUATION.has(flatTokens[i + 1].text) &&
              currentWidth + flatTokens[i + 1].width <= maxVisualUnits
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
              carriedWidth + current[current.length - 1].width + token.width <= maxVisualUnits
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
              carriedWidth + current[current.length - 1].width + token.width <= maxVisualUnits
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
          carriedWidth + current[current.length - 1].width + nextTokenWidth <= maxVisualUnits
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

  return wrappedAll.length > 0 ? wrappedAll.join('\n') : text;
}

export interface IshikawaSlotMetric {
  lineCount: number;
}

/**
 * Computes minimum bone length needed along the vertical projection `SIN_A` so
 * multi-line wrapped sub-causes never collide vertically with each other, the spine,
 * or the outer cause box.
 */
export function computeIshikawaBranchSpan(
  slots: readonly IshikawaSlotMetric[],
  fontSize: number,
  lineHeight: number,
  sinA: number,
  baseMinLength: number
): number {
  if (slots.length === 0) {
    return baseMinLength;
  }
  const safeSin = Number.isFinite(sinA) && sinA > 0 ? sinA : 1;
  const slotGap = Math.max(10, Math.round(fontSize * 0.85));
  const endPadding = Math.max(18, Math.round(fontSize * 1.4));
  let totalVertical = endPadding * 2;
  for (const [i, slot] of slots.entries()) {
    const lines = Math.max(1, slot.lineCount);
    totalVertical += lines * lineHeight;
    if (i > 0) {
      totalVertical += slotGap;
    }
  }
  return Math.max(baseMinLength, Math.ceil(totalVertical / safeSin));
}

/**
 * Allocates vertical Y positions along `[startY, startY + deltaY]` weighted by each slot's
 * wrapped line count so tall 2-3 line labels receive proportionally larger vertical slots
 * than single-line labels.
 */
export function computeIshikawaSlotYs(
  slots: readonly IshikawaSlotMetric[],
  startY: number,
  deltaY: number,
  fontSize: number,
  lineHeight: number
): number[] {
  const count = slots.length;
  if (count === 0) {
    return [];
  }
  const slotGap = Math.max(10, Math.round(fontSize * 0.85));
  const heights = slots.map((s) => Math.max(1, s.lineCount) * lineHeight);
  const totalContent = heights.reduce((acc, h) => acc + h, 0) + Math.max(0, count - 1) * slotGap;
  const absDeltaY = Math.abs(deltaY);
  const direction = deltaY < 0 ? -1 : 1;
  const extraSpace = Math.max(0, absDeltaY - totalContent);
  // Distribute extra space evenly across top margin, inter-slot gaps, and bottom margin.
  const marginPad = extraSpace / (count + 1);
  const interGap = slotGap + extraSpace / (count + 1);

  const ys: number[] = [];
  let cursor = marginPad;
  for (let i = 0; i < count; i++) {
    const h = heights[i];
    const centerDistance = cursor + h / 2;
    ys.push(startY + direction * centerDistance);
    cursor += h + interGap;
  }
  return ys;
}
