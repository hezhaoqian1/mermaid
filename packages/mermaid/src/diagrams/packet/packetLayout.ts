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

export interface PacketBlockLabelLayout {
  lines: string[];
  fontSize: number;
  lineHeight: number;
  isDefaultFit: boolean;
  neededHeight: number;
}

export interface PacketRowLayout {
  rowY: number;
  rowHeight: number;
  blockLayouts: PacketBlockLabelLayout[];
}

export interface PacketTitleLayout {
  lines: string[];
  fontSize: number;
  lineHeight: number;
  areaHeight: number;
  isDefaultFit: boolean;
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

export function estimatePacketTextWidth(text: string, fontSize: number): number {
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
 * Wraps a packet field label or title in O(L) time using CJK-aware proportional widths,
 * enforcing CJK opening/closing punctuation rules without inserting hyphens.
 */
export function wrapPacketTextLines(text: string, maxWidth: number, fontSize: number): string[] {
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

    const totalWidth = estimatePacketTextWidth(trimmed, fontSize);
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

    const effectiveLineWidth =
      maxWidth >= fontSize * 3.5 ? Math.max(fontSize, maxWidth - fontSize * 0.55) : maxWidth;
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
 * Computes responsive wrapping and font scaling for a single packet bit-field label so
 * narrow 1-4 bit boxes keep their full label cleanly inside the block boundaries while
 * preserving short labels verbatim (zero-drift).
 */
export function computePacketBlockLabelLayout(
  label: string,
  blockWidth: number,
  baseRowHeight: number,
  baseFontSize = 12
): PacketBlockLabelLayout {
  const safeBaseFont = Number.isFinite(baseFontSize) && baseFontSize > 0 ? baseFontSize : 12;
  const safeRowHeight = Number.isFinite(baseRowHeight) && baseRowHeight > 0 ? baseRowHeight : 32;
  const safeWidth = Number.isFinite(blockWidth) && blockWidth > 0 ? blockWidth : 32;

  if (!label) {
    return {
      lines: [],
      fontSize: safeBaseFont,
      lineHeight: Math.round(safeBaseFont * 1.2),
      isDefaultFit: true,
      neededHeight: safeRowHeight,
    };
  }

  const horizontalPad = Math.min(4, Math.max(2, safeWidth * 0.1));
  const availableWidth = Math.max(10, safeWidth - horizontalPad * 2);

  // Zero-drift fast path: label already fits cleanly on one line at baseFontSize.
  if (estimatePacketTextWidth(label, safeBaseFont) <= availableWidth) {
    return {
      lines: [label],
      fontSize: safeBaseFont,
      lineHeight: Math.round(safeBaseFont * 1.2),
      isDefaultFit: true,
      neededHeight: safeRowHeight,
    };
  }

  const minFontSize = Math.max(7.5, Math.min(safeBaseFont, 8.5));
  let best: { score: number; layout: PacketBlockLabelLayout } | null = null;

  for (let fontSize = safeBaseFont; fontSize >= minFontSize; fontSize -= 0.5) {
    const lineHeight = Math.max(fontSize + 1.5, Math.round(fontSize * 1.18 * 10) / 10);
    const lines = wrapPacketTextLines(label, availableWidth * 0.96, fontSize);
    const maxLineWidth = Math.max(...lines.map((line) => estimatePacketTextWidth(line, fontSize)));
    if (maxLineWidth > availableWidth * 0.99) {
      continue;
    }

    const blockHeight = (lines.length - 1) * lineHeight + fontSize * 1.48;
    const neededHeight = Math.max(safeRowHeight, Math.ceil(blockHeight + 10));
    const fitsBaseRow = neededHeight <= safeRowHeight;
    // Prefer fitting inside baseRowHeight at a crisp readable size, with modest row expansion allowed if needed.
    const rowGrowthPenalty = Math.max(0, neededHeight - safeRowHeight) * 0.45;
    const score =
      fontSize * 14 + (fitsBaseRow ? 18 : 0) - (lines.length - 1) * 3 - rowGrowthPenalty;

    if (!best || score > best.score) {
      best = {
        score,
        layout: {
          lines,
          fontSize,
          lineHeight,
          isDefaultFit: false,
          neededHeight,
        },
      };
    }
  }

  if (best) {
    return best.layout;
  }

  // Ultra-narrow fallback: clamp font size so even single-character lines fit inside availableWidth.
  const fallbackFont = Math.max(
    6.5,
    Math.min(minFontSize, Math.floor((availableWidth / 1.1) * 2) / 2)
  );
  const fallbackLineHeight = Math.max(fallbackFont + 1, Math.round(fallbackFont * 1.15 * 10) / 10);
  const fallbackLines = wrapPacketTextLines(label, availableWidth * 0.95, fallbackFont);
  const blockHeight = (fallbackLines.length - 1) * fallbackLineHeight + fallbackFont * 1.48;
  return {
    lines: fallbackLines,
    fontSize: fallbackFont,
    lineHeight: fallbackLineHeight,
    isDefaultFit: false,
    neededHeight: Math.max(safeRowHeight, Math.ceil(blockHeight + 10)),
  };
}

/**
 * Computes responsive wrapping and bottom reservation height for a packet diagram title so
 * long CJK/English titles never clip horizontally on narrow (e.g. 16-bit) layouts.
 */
export function computePacketTitleLayout(
  title: string,
  svgWidth: number,
  defaultAreaHeight: number,
  baseFontSize = 14
): PacketTitleLayout {
  const safeFont = Number.isFinite(baseFontSize) && baseFontSize > 0 ? baseFontSize : 14;
  const safeArea =
    Number.isFinite(defaultAreaHeight) && defaultAreaHeight > 0 ? defaultAreaHeight : 47;
  const safeWidth = Number.isFinite(svgWidth) && svgWidth > 0 ? svgWidth : 514;
  if (!title) {
    return {
      lines: [],
      fontSize: safeFont,
      lineHeight: Math.round(safeFont * 1.25),
      areaHeight: 0,
      isDefaultFit: true,
    };
  }

  const maxWidth = Math.max(80, safeWidth - 24);
  if (estimatePacketTextWidth(title, safeFont) <= maxWidth) {
    return {
      lines: [title],
      fontSize: safeFont,
      lineHeight: Math.round(safeFont * 1.25),
      areaHeight: safeArea,
      isDefaultFit: true,
    };
  }

  const lines = wrapPacketTextLines(title, maxWidth, safeFont);
  const lineHeight = Math.round(safeFont * 1.3);
  const blockHeight = (lines.length - 1) * lineHeight + safeFont;
  return {
    lines,
    fontSize: safeFont,
    lineHeight,
    areaHeight: Math.max(safeArea, Math.ceil(blockHeight + 20)),
    isDefaultFit: false,
  };
}

/**
 * Computes a collision-free bit-number font size when leading and trailing bit indices on a
 * narrow multi-bit field would otherwise touch or overlap.
 */
export function computePacketBitFontSize(
  leadingText: string,
  trailingText: string,
  blockWidth: number,
  baseFontSize = 10
): number | undefined {
  const safeBase = Number.isFinite(baseFontSize) && baseFontSize > 0 ? baseFontSize : 10;
  const safeWidth = Number.isFinite(blockWidth) && blockWidth > 0 ? blockWidth : 32;
  const needed =
    estimatePacketTextWidth(leadingText, safeBase) +
    estimatePacketTextWidth(trailingText, safeBase) +
    4;
  if (needed <= safeWidth) {
    return undefined;
  }
  const scaled = Math.max(
    7,
    Math.floor(safeBase * ((safeWidth - 4) / Math.max(1, needed - 4)) * 2) / 2
  );
  return scaled < safeBase ? scaled : undefined;
}
