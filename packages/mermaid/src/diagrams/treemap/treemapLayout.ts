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
const DIGIT_ASCII_RE = /\d/;
const WIDE_ASCII_RE = /[#$%&@MW]/;
const ASCII_WORD_CHAR_RE = /[\w/-]/;

function charUnitWidth(ch: string): number {
  if (CJK_WIDE_RE.test(ch)) {
    return 1.02;
  }
  if (NARROW_ASCII_RE.test(ch)) {
    return 0.36;
  }
  if (DIGIT_ASCII_RE.test(ch)) {
    return 0.54;
  }
  if (WIDE_ASCII_RE.test(ch)) {
    return 0.72;
  }
  return 0.58;
}

export function estimateTreemapTextWidth(
  text: string,
  fontSize: number,
  calibrationRatio = 1
): number {
  if (!text || !Number.isFinite(fontSize) || fontSize <= 0) {
    return 0;
  }
  const ratio = Number.isFinite(calibrationRatio) && calibrationRatio > 0 ? calibrationRatio : 1;
  let units = 0;
  for (const ch of [...text]) {
    units += charUnitWidth(ch);
  }
  return units * fontSize * ratio;
}

/**
 * Wraps a treemap title or leaf label into balanced lines within `maxWidth`,
 * respecting CJK opening/closing punctuation rules without hyphen insertion.
 */
export function wrapTreemapTextLines(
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

  const rawUnits = chars.map(charUnitWidth);
  const totalRaw = rawUnits.reduce((acc, w) => acc + w, 0);
  if (totalRaw <= 0) {
    return [text];
  }
  const scale = measuredWidth / totalRaw;
  const widths = rawUnits.map((w) => w * scale);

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
      const charWidth = charUnitWidth(ch) * scale;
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
  const balancedTarget = Math.min(maxWidth, (measuredWidth / estimatedLines) * 1.12);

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

/**
 * Truncates a treemap section header cleanly in pure JS (zero DOM reflows)
 * using the actual measured width of the right-aligned value string.
 */
export function truncateTreemapSectionLabel(
  label: string,
  availableWidth: number,
  fontSize: number,
  calibrationRatio = 1,
  measuredFullWidth?: number
): string {
  if (!label || !Number.isFinite(availableWidth) || availableWidth <= 0) {
    return '';
  }
  const fullWidth =
    measuredFullWidth && Number.isFinite(measuredFullWidth) && measuredFullWidth > 0
      ? measuredFullWidth
      : estimateTreemapTextWidth(label, fontSize, calibrationRatio);
  if (fullWidth <= availableWidth) {
    return label;
  }

  const ellipsis = '...';
  const chars = [...label];
  const rawUnits = chars.map(charUnitWidth);
  const totalRaw = rawUnits.reduce((acc, w) => acc + w, 0);
  const scale = totalRaw > 0 ? fullWidth / totalRaw : fontSize * calibrationRatio;
  const ellipsisW = ellipsis.length * 0.36 * scale;

  if (ellipsisW > availableWidth) {
    return '';
  }

  let accW = 0;
  let keepCount = 0;
  for (let i = 0; i < chars.length; i++) {
    const nextW = rawUnits[i] * scale;
    if (accW + nextW + ellipsisW > availableWidth) {
      break;
    }
    accW += nextW;
    keepCount = i + 1;
  }

  if (keepCount === 0) {
    return ellipsis;
  }
  return `${chars.slice(0, keepCount).join('').trimEnd()}${ellipsis}`;
}

export interface TreemapLeafLayoutInput {
  label: string;
  valueText: string;
  nodeWidth: number;
  nodeHeight: number;
  showValue: boolean;
  baseLabelFontSize: number;
  baseValueFontSize: number;
  minLabelFontSize: number;
  minValueFontSize: number;
  padding: number;
  spacing: number;
  calibrationRatio?: number;
}

export interface TreemapLeafLayout {
  visible: boolean;
  lines: string[];
  labelFontSize: number;
  labelLineHeight: number;
  labelBlockTopY: number;
  showValue: boolean;
  valueFontSize: number;
  valueY: number;
}

const VALUE_SCALE_FACTOR = 0.62;
const LABEL_LINE_HEIGHT_FACTOR = 1.25;
const VALUE_HEIGHT_FACTOR = 1.28;
const WIDTH_SAFETY_FACTOR = 0.88;
const VALUE_WIDTH_SAFETY_FACTOR = 0.96;
const LEGIBLE_SINGLE_LINE_FONT = 18;
const VALUE_VISIBILITY_BONUS = 100;

/**
 * Analytically computes optimal multi-line wrapping, font size, and vertically centered
 * `[label + value]` placement for a treemap leaf cell without any synchronous DOM reflow loops.
 */
export function computeTreemapLeafLayout(input: TreemapLeafLayoutInput): TreemapLeafLayout {
  const hidden: TreemapLeafLayout = {
    visible: false,
    lines: [],
    labelFontSize: input.minLabelFontSize,
    labelLineHeight: input.minLabelFontSize,
    labelBlockTopY: 0,
    showValue: false,
    valueFontSize: input.minValueFontSize,
    valueY: 0,
  };

  const padX = Math.min(input.padding, Math.max(2, Math.floor(input.nodeWidth * 0.08)));
  const padY = Math.min(input.padding, Math.max(2, Math.floor(input.nodeHeight * 0.08)));
  const effectiveSpacing = input.nodeHeight < 42 ? Math.min(input.spacing, 1) : input.spacing;
  const effectiveLabelLineFactor = input.nodeHeight < 42 ? 1.15 : LABEL_LINE_HEIGHT_FACTOR;
  const effectiveValueHeightFactor = input.nodeHeight < 42 ? 1.15 : VALUE_HEIGHT_FACTOR;
  const availW = input.nodeWidth - 2 * padX;
  const availH = input.nodeHeight - 2 * padY;
  const minDisplay = Math.max(8, input.minLabelFontSize);
  if (!input.label || !Number.isFinite(availW) || !Number.isFinite(availH)) {
    return hidden;
  }
  if (availW < minDisplay || availH < minDisplay) {
    return hidden;
  }

  const ratio =
    input.calibrationRatio && Number.isFinite(input.calibrationRatio) && input.calibrationRatio > 0
      ? input.calibrationRatio
      : 1;
  const safeAvailW = availW * WIDTH_SAFETY_FACTOR;
  const safeValueAvailW = availW * VALUE_WIDTH_SAFETY_FACTOR;
  const fullUnits = estimateTreemapTextWidth(input.label, 1, ratio);
  if (fullUnits <= 0) {
    return hidden;
  }
  const hasValueText = input.showValue && input.valueText.length > 0;
  const valueUnits = hasValueText ? estimateTreemapTextWidth(input.valueText, 1, ratio) : 0;

  interface Candidate {
    lines: string[];
    labelFontSize: number;
    labelLineHeight: number;
    showValue: boolean;
    valueFontSize: number;
    totalHeight: number;
    score: number;
  }

  let best: Candidate | null = null;
  const maxLinesByHeight = Math.max(
    1,
    Math.floor(availH / (input.minLabelFontSize * effectiveLabelLineFactor))
  );
  const maxLinesToTry = Math.min(6, maxLinesByHeight, Math.max(1, [...input.label].length));

  const evaluateCandidate = (lines: string[], requireValue: boolean): Candidate | null => {
    let maxLineUnits = 0;
    for (const line of lines) {
      const u = estimateTreemapTextWidth(line, 1, ratio);
      if (u > maxLineUnits) {
        maxLineUnits = u;
      }
    }
    if (maxLineUnits <= 0) {
      return null;
    }

    const lineCount = lines.length;
    const maxFsByW = Math.floor(safeAvailW / maxLineUnits);
    if (maxFsByW < input.minLabelFontSize) {
      return null;
    }

    const upperFs = Math.min(input.baseLabelFontSize, maxFsByW);

    if (requireValue && hasValueText && valueUnits > 0) {
      const maxValFsByW = Math.floor(safeValueAvailW / valueUnits);
      if (maxValFsByW < input.minValueFontSize) {
        return null;
      }
      let chosenFs = 0;
      let chosenValFs = 0;
      for (let fs = upperFs; fs >= input.minLabelFontSize; fs--) {
        const valFs = Math.min(
          maxValFsByW,
          input.baseValueFontSize,
          Math.max(input.minValueFontSize, Math.round(fs * VALUE_SCALE_FACTOR))
        );
        if (valFs < input.minValueFontSize) {
          continue;
        }
        const labelH = lineCount * fs * effectiveLabelLineFactor;
        const totalH = labelH + effectiveSpacing + valFs * effectiveValueHeightFactor;
        if (totalH <= availH) {
          chosenFs = fs;
          chosenValFs = valFs;
          break;
        }
      }
      if (chosenFs < input.minLabelFontSize) {
        return null;
      }
      const lineHeight = chosenFs * effectiveLabelLineFactor;
      const totalHeight =
        lineCount * lineHeight + effectiveSpacing + chosenValFs * effectiveValueHeightFactor;
      // Keeping the value visible whenever a legible font fits is strongly preferred over dropping it.
      const legibilityBonus = chosenFs >= 10 ? 12 : 0;
      const singleLineBonus = lineCount === 1 && chosenFs >= LEGIBLE_SINGLE_LINE_FONT ? 14 : 0;
      const linePenalty = (lineCount - 1) * 1.4;
      return {
        lines,
        labelFontSize: chosenFs,
        labelLineHeight: lineHeight,
        showValue: true,
        valueFontSize: chosenValFs,
        totalHeight,
        score: VALUE_VISIBILITY_BONUS + chosenFs + legibilityBonus + singleLineBonus - linePenalty,
      };
    }

    // Label-only fallback (when showValues is false or value genuinely cannot fit).
    const maxFsByH = Math.floor(availH / (lineCount * effectiveLabelLineFactor));
    const chosenFs = Math.min(upperFs, maxFsByH);
    if (chosenFs < input.minLabelFontSize) {
      return null;
    }
    const lineHeight = chosenFs * effectiveLabelLineFactor;
    const totalHeight = lineCount * lineHeight;
    const legibilityBonus = chosenFs >= 10 ? 12 : 0;
    const singleLineBonus = lineCount === 1 && chosenFs >= LEGIBLE_SINGLE_LINE_FONT ? 14 : 0;
    const linePenalty = (lineCount - 1) * 1.4;
    return {
      lines,
      labelFontSize: chosenFs,
      labelLineHeight: lineHeight,
      showValue: false,
      valueFontSize: input.minValueFontSize,
      totalHeight,
      score: chosenFs + legibilityBonus + singleLineBonus - linePenalty,
    };
  };

  const consider = (candidate: Candidate | null) => {
    if (!candidate) {
      return;
    }
    if (!best || candidate.score > best.score) {
      best = candidate;
    }
  };

  // Try 1 line (exact unwrapped) plus balanced 2..maxLinesToTry wraps.
  const seenSplits = new Set<string>();
  const tryLines = (lines: string[]) => {
    const key = lines.join('\0');
    if (seenSplits.has(key)) {
      return;
    }
    seenSplits.add(key);
    if (hasValueText) {
      consider(evaluateCandidate(lines, true));
    }
    consider(evaluateCandidate(lines, false));
  };

  tryLines([input.label]);
  for (let targetLines = 2; targetLines <= maxLinesToTry; targetLines++) {
    const targetMaxUnits = (fullUnits / targetLines) * 1.02;
    const wrapped = wrapTreemapTextLines(input.label, fullUnits, targetMaxUnits);
    if (wrapped.length >= 2 && wrapped.length <= maxLinesToTry) {
      tryLines(wrapped);
    }
  }

  if (!best) {
    return hidden;
  }

  const chosen: Candidate = best;
  const blockTopY = (input.nodeHeight - chosen.totalHeight) / 2;
  const valueY = blockTopY + chosen.lines.length * chosen.labelLineHeight + effectiveSpacing;

  return {
    visible: true,
    lines: chosen.lines,
    labelFontSize: chosen.labelFontSize,
    labelLineHeight: chosen.labelLineHeight,
    labelBlockTopY: blockTopY,
    showValue: chosen.showValue,
    valueFontSize: chosen.valueFontSize,
    valueY,
  };
}
