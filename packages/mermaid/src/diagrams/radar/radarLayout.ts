export interface RadarAxisLabelPlacement {
  x: number;
  y: number;
  textAnchor: 'start' | 'end' | 'middle';
  dominantBaseline: 'hanging' | 'auto' | 'central';
  lines: string[];
  lineHeight: number;
  box: { left: number; right: number; top: number; bottom: number };
}

export interface RadarLegendLayout {
  x: number;
  y: number;
  lineHeight: number;
  box: { left: number; right: number; top: number; bottom: number };
}

export interface RadarTitleLayout {
  x: number;
  y: number;
  lines: string[];
  lineHeight: number;
  box: { left: number; right: number; top: number; bottom: number };
}

export interface RadarLayoutInput {
  axes: readonly { label: string }[];
  curves: readonly { label: string }[];
  title: string;
  showLegend: boolean;
  width: number;
  height: number;
  marginTop: number;
  marginRight: number;
  marginBottom: number;
  marginLeft: number;
  axisScaleFactor: number;
  axisLabelFactor: number;
  axisFontSize?: number;
  legendFontSize?: number;
  titleFontSize?: number;
  measureWidth?: (text: string, fontSize: number) => number;
}

export interface RadarLayoutResult {
  radius: number;
  totalWidth: number;
  totalHeight: number;
  centerX: number;
  centerY: number;
  axisLabels: RadarAxisLabelPlacement[];
  legend: RadarLegendLayout | null;
  titleLayout: RadarTitleLayout | null;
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
const NARROW_ASCII_RE = /[ ',.1:;Ifijlrt]/;
const ASCII_WORD_CHAR_RE = /[\w/-]/;

const LABEL_PAD = 4;
const DEFAULT_AXIS_FONT_SIZE = 12;
const DEFAULT_LEGEND_FONT_SIZE = 12;
const DEFAULT_TITLE_FONT_SIZE = 16;
const SIDE_AXIS_MAX_WIDTH = 126;
const VERTICAL_AXIS_MAX_WIDTH = 200;
const LEGEND_BOX_SIZE = 12;
const LEGEND_TEXT_GAP = 16;
const LEGEND_CLEARANCE = 16;
const TITLE_VERTICAL_GAP = 18;
const VIEWBOX_OUTER_PAD = 14;

function charWeight(ch: string): number {
  if (CJK_WIDE_RE.test(ch)) {
    return 1.0;
  }
  if (NARROW_ASCII_RE.test(ch)) {
    return 0.35;
  }
  return 0.58;
}

export function estimateRadarTextWidth(text: string, fontSize: number): number {
  if (!text || !Number.isFinite(fontSize) || fontSize <= 0) {
    return 0;
  }
  let sum = 0;
  for (const ch of [...text]) {
    sum += charWeight(ch);
  }
  return sum * fontSize;
}

/**
 * Wraps radar axis labels or titles cleanly within `maxWidth`, respecting CJK
 * opening/closing punctuation rules and balanced line widths. Returns `[text]`
 * untouched when the text already fits (strict zero-drift fast path).
 */
export function wrapRadarTextLines(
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

interface RectBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function boxesOverlap(a: RectBox, b: RectBox, pad = 0): boolean {
  return (
    a.left < b.right + pad &&
    a.right + pad > b.left &&
    a.top < b.bottom + pad &&
    a.bottom + pad > b.top
  );
}

/**
 * Computes collision-free radar chart layout:
 * - Wraps long CJK/English axis labels outward from the radar circle.
 * - Places the legend cleanly in the top-right without hitting any axis label or graticule.
 * - Places the title centered above all axis labels and legend with safe clearance.
 * - Expands viewBox bounds smoothly to hug all content with zero edge clipping while
 *   keeping short simple charts at least their configured `width + margins`.
 */
export function computeRadarLayout(input: RadarLayoutInput): RadarLayoutResult {
  const safeWidth = Number.isFinite(input.width) && input.width > 0 ? input.width : 600;
  const safeHeight = Number.isFinite(input.height) && input.height > 0 ? input.height : 600;
  const marginTop = Number.isFinite(input.marginTop) ? input.marginTop : 50;
  const marginRight = Number.isFinite(input.marginRight) ? input.marginRight : 50;
  const marginBottom = Number.isFinite(input.marginBottom) ? input.marginBottom : 50;
  const marginLeft = Number.isFinite(input.marginLeft) ? input.marginLeft : 50;
  const radius = Math.min(safeWidth, safeHeight) / 2;
  const axisFontSize = input.axisFontSize ?? DEFAULT_AXIS_FONT_SIZE;
  const legendFontSize = input.legendFontSize ?? DEFAULT_LEGEND_FONT_SIZE;
  const titleFontSize = input.titleFontSize ?? DEFAULT_TITLE_FONT_SIZE;
  const measureWidth = input.measureWidth ?? estimateRadarTextWidth;

  const axisLineHeight = Math.round(axisFontSize * 1.3);
  const titleLineHeight = Math.round(titleFontSize * 1.3);
  const legendLineHeight = Math.max(20, legendFontSize + 8);

  const numAxes = input.axes.length;
  const axisLabels: RadarAxisLabelPlacement[] = [];

  for (let i = 0; i < numAxes; i++) {
    const label = input.axes[i].label;
    const angle = (2 * i * Math.PI) / numAxes - Math.PI / 2;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);

    const textAnchor: 'start' | 'end' | 'middle' =
      cosA > 0.01 ? 'start' : cosA < -0.01 ? 'end' : 'middle';
    const dominantBaseline: 'hanging' | 'auto' | 'central' =
      sinA > 0.01 ? 'hanging' : sinA < -0.01 ? 'auto' : 'central';

    const x = radius * input.axisLabelFactor * cosA + LABEL_PAD * cosA;
    const y = radius * input.axisLabelFactor * sinA + LABEL_PAD * sinA;

    const fullWidth = measureWidth(label, axisFontSize);
    const maxLineW = textAnchor === 'middle' ? VERTICAL_AXIS_MAX_WIDTH : SIDE_AXIS_MAX_WIDTH;
    const lines = fullWidth > maxLineW ? wrapRadarTextLines(label, fullWidth, maxLineW) : [label];
    let blockW = 0;
    for (const line of lines) {
      const lw = measureWidth(line, axisFontSize);
      if (lw > blockW) {
        blockW = lw;
      }
    }
    const blockH = (lines.length - 1) * axisLineHeight + axisFontSize * 1.25;

    const left = textAnchor === 'start' ? x : textAnchor === 'end' ? x - blockW : x - blockW / 2;
    const right = left + blockW;
    let top: number;
    if (dominantBaseline === 'hanging') {
      top = y;
    } else if (dominantBaseline === 'auto') {
      top = y - blockH;
    } else {
      top = y - blockH / 2;
    }
    const bottom = top + blockH;

    axisLabels.push({
      x,
      y,
      textAnchor,
      dominantBaseline,
      lines,
      lineHeight: axisLineHeight,
      box: { left, right, top, bottom },
    });
  }

  // Place legend in top-right, shifting rightward only when colliding with axis labels or graticule.
  let legend: RadarLegendLayout | null = null;
  if (input.showLegend && input.curves.length > 0) {
    let maxLegendTextW = 0;
    for (const curve of input.curves) {
      const w = measureWidth(curve.label, legendFontSize);
      if (w > maxLegendTextW) {
        maxLegendTextW = w;
      }
    }
    const legendW = LEGEND_TEXT_GAP + maxLegendTextW;
    const legendH =
      (input.curves.length - 1) * legendLineHeight +
      Math.max(LEGEND_BOX_SIZE, legendFontSize * 1.2);
    const legacyX = ((safeWidth / 2 + marginRight) * 3) / 4;
    const legacyY = (-(safeHeight / 2 + marginTop) * 3) / 4;

    let legendX = legacyX;
    let legendY = legacyY;

    // Ensure legend stays outside the graticule circle and never overlaps any axis label.
    const makeLegendBox = (lx: number, ly: number): RectBox => ({
      left: lx,
      right: lx + legendW,
      top: ly,
      bottom: ly + legendH,
    });

    // If legend sits near the top-right, anchor its top cleanly at -radius when it helps clear diagonal axes.
    const checkCollisions = (box: RectBox): RectBox[] =>
      axisLabels.filter((a) => boxesOverlap(box, a.box, LEGEND_CLEARANCE)).map((a) => a.box);

    let hits = checkCollisions(makeLegendBox(legendX, legendY));
    if (hits.length > 0) {
      // First try anchoring legend slightly higher at -radius - 4 to clear mid-upper diagonal axes cleanly.
      const higherY = -radius - 4;
      const higherHits = checkCollisions(makeLegendBox(legendX, higherY));
      if (higherHits.length === 0) {
        legendY = higherY;
        hits = [];
      } else {
        // Shift legend right past any colliding axis labels (at most 3 iterations to converge).
        legendY = Math.min(legendY, higherY);
        for (let iter = 0; iter < 3; iter++) {
          const currentHits = checkCollisions(makeLegendBox(legendX, legendY));
          if (currentHits.length === 0) {
            break;
          }
          let maxRight = legendX;
          for (const hitBox of currentHits) {
            if (hitBox.right + LEGEND_CLEARANCE > maxRight) {
              maxRight = hitBox.right + LEGEND_CLEARANCE;
            }
          }
          legendX = Math.ceil(maxRight);
        }
      }
    }

    // Also guard against the legend box intruding into the circular graticule itself.
    const closestYInLegend = Math.min(Math.max(0, legendY), legendY + legendH);
    const graticuleOuterR = radius * Math.max(1, input.axisScaleFactor) + 8;
    if (Math.abs(closestYInLegend) < graticuleOuterR) {
      const minClearX = Math.sqrt(
        Math.max(0, graticuleOuterR * graticuleOuterR - closestYInLegend * closestYInLegend)
      );
      if (legendX < minClearX) {
        legendX = Math.ceil(minClearX + 4);
      }
    }

    legend = {
      x: legendX,
      y: legendY,
      lineHeight: legendLineHeight,
      box: makeLegendBox(legendX, legendY),
    };
  }

  // Compute horizontal bounds from base frame + radar + axis labels + legend.
  const graticuleR = radius * Math.max(1, input.axisScaleFactor);
  let minX = Math.min(-(safeWidth / 2 + marginLeft), -graticuleR - VIEWBOX_OUTER_PAD);
  let maxX = Math.max(safeWidth / 2 + marginRight, graticuleR + VIEWBOX_OUTER_PAD);
  let minY = Math.min(-(safeHeight / 2 + marginTop), -graticuleR - VIEWBOX_OUTER_PAD);
  let maxY = Math.max(safeHeight / 2 + marginBottom, graticuleR + VIEWBOX_OUTER_PAD);

  let highestContentY = -graticuleR;
  for (const label of axisLabels) {
    minX = Math.min(minX, label.box.left - VIEWBOX_OUTER_PAD);
    maxX = Math.max(maxX, label.box.right + VIEWBOX_OUTER_PAD);
    minY = Math.min(minY, label.box.top - VIEWBOX_OUTER_PAD);
    maxY = Math.max(maxY, label.box.bottom + VIEWBOX_OUTER_PAD);
    if (label.box.top < highestContentY) {
      highestContentY = label.box.top;
    }
  }

  if (legend) {
    minX = Math.min(minX, legend.box.left - VIEWBOX_OUTER_PAD);
    maxX = Math.max(maxX, legend.box.right + VIEWBOX_OUTER_PAD);
    minY = Math.min(minY, legend.box.top - VIEWBOX_OUTER_PAD);
    maxY = Math.max(maxY, legend.box.bottom + VIEWBOX_OUTER_PAD);
    if (legend.box.top < highestContentY) {
      highestContentY = legend.box.top;
    }
  }

  // Place title centered over the final horizontal span, strictly above all axis labels & legend.
  let titleLayout: RadarTitleLayout | null = null;
  if (input.title) {
    const contentSpanW = maxX - minX;
    const maxTitleW = Math.max(240, contentSpanW - VIEWBOX_OUTER_PAD * 2);
    const fullTitleW = measureWidth(input.title, titleFontSize);
    const titleLines =
      fullTitleW > maxTitleW
        ? wrapRadarTextLines(input.title, fullTitleW, maxTitleW)
        : [input.title];
    let titleW = 0;
    for (const line of titleLines) {
      const lw = measureWidth(line, titleFontSize);
      if (lw > titleW) {
        titleW = lw;
      }
    }
    const titleH = (titleLines.length - 1) * titleLineHeight + titleFontSize * 1.25;
    const legacyTitleY = -safeHeight / 2 - marginTop;
    const safeTitleY = Math.min(legacyTitleY, highestContentY - TITLE_VERTICAL_GAP - titleH);
    const titleCenterX = (minX + maxX) / 2;

    const titleBox: RectBox = {
      left: titleCenterX - titleW / 2,
      right: titleCenterX + titleW / 2,
      top: safeTitleY,
      bottom: safeTitleY + titleH,
    };

    minX = Math.min(minX, titleBox.left - VIEWBOX_OUTER_PAD);
    maxX = Math.max(maxX, titleBox.right + VIEWBOX_OUTER_PAD);
    minY = Math.min(minY, titleBox.top - VIEWBOX_OUTER_PAD);

    titleLayout = {
      x: (minX + maxX) / 2,
      y: safeTitleY,
      lines: titleLines,
      lineHeight: titleLineHeight,
      box: titleBox,
    };
  }

  const totalWidth = Math.ceil(maxX - minX);
  const totalHeight = Math.ceil(maxY - minY);
  const centerX = -minX;
  const centerY = -minY;

  return {
    radius,
    totalWidth,
    totalHeight,
    centerX,
    centerY,
    axisLabels,
    legend,
    titleLayout,
  };
}
