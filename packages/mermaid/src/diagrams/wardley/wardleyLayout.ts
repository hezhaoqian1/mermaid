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

export interface WardleyRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  ownerId?: string;
}

export interface WardleyTitleLayout {
  lines: string[];
  fontSize: number;
  lineHeight: number;
  firstLineY: number;
  chartTopPadding: number;
  isDefaultFit: boolean;
}

export interface WardleyAnnotationItemInput {
  number: number;
  text?: string;
}

export interface WardleyAnnotationLine {
  text: string;
  y: number;
}

export interface WardleyAnnotationsBoxLayout {
  x: number;
  y: number;
  width: number;
  height: number;
  padding: number;
  fontSize: number;
  lineHeight: number;
  lines: WardleyAnnotationLine[];
  rect: WardleyRect;
}

export interface WardleyNoteInput {
  x: number;
  y: number;
  text: string;
}

export interface WardleyPlacedNote {
  x: number;
  y: number;
  lines: string[];
  lineHeight: number;
  fontSize: number;
  rect: WardleyRect;
}

export interface WardleyNodeLabelInput {
  id: string;
  label: string;
  x: number;
  y: number;
  isAnchor: boolean;
  hasSourceStrategy: boolean;
  labelOffsetX?: number;
  labelOffsetY?: number;
}

export interface WardleyPlacedNodeLabel {
  id: string;
  x: number;
  y: number;
  textAnchor: 'start' | 'middle' | 'end';
  dominantBaseline: 'auto' | 'middle';
  rect: WardleyRect;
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

export function estimateWardleyTextWidth(text: string, fontSize: number): number {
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
 * Wraps Wardley map titles, notes, and annotation entries in O(L) time using CJK-aware
 * proportional glyph widths with punctuation rules and zero hyphenation.
 */
export function wrapWardleyTextLines(text: string, maxWidth: number, fontSize: number): string[] {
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

    const totalWidth = estimateWardleyTextWidth(trimmed, fontSize);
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
          if (prev === '-' && end - index > 1) {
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

function rectsOverlapArea(a: WardleyRect, b: WardleyRect, pad = 0): number {
  const ox = Math.min(a.x1 + pad, b.x1) - Math.max(a.x0 - pad, b.x0);
  const oy = Math.min(a.y1 + pad, b.y1) - Math.max(a.y0 - pad, b.y0);
  return ox > 0 && oy > 0 ? ox * oy : 0;
}

/**
 * Computes responsive wrapping and top clearance for the Wardley map title so long CJK
 * or English titles never clip horizontally or overlap high-visibility anchors.
 */
export function computeWardleyTitleLayout(
  title: string,
  width: number,
  basePadding: number,
  axisFontSize: number
): WardleyTitleLayout {
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 900;
  const safePadding = Number.isFinite(basePadding) && basePadding > 0 ? basePadding : 48;
  const fontSize = Math.max(10, (Number.isFinite(axisFontSize) ? axisFontSize : 12) * 1.05);
  const lineHeight = Math.round(fontSize * 1.3);
  if (!title) {
    return {
      lines: [],
      fontSize,
      lineHeight,
      firstLineY: safePadding / 2,
      chartTopPadding: safePadding,
      isDefaultFit: true,
    };
  }

  const maxWidth = Math.max(120, safeWidth - 32);
  if (estimateWardleyTextWidth(title, fontSize) <= maxWidth) {
    return {
      lines: [title],
      fontSize,
      lineHeight,
      firstLineY: safePadding / 2,
      chartTopPadding: safePadding,
      isDefaultFit: true,
    };
  }

  const lines = wrapWardleyTextLines(title, maxWidth, fontSize);
  const totalHeight = lines.length * lineHeight;
  const topMargin = 14;
  const chartTopPadding = Math.max(safePadding, topMargin + totalHeight + 12);
  return {
    lines,
    fontSize,
    lineHeight,
    firstLineY: topMargin + fontSize * 0.55,
    chartTopPadding,
    isDefaultFit: false,
  };
}

/**
 * Analytically wraps and sizes the Wardley annotations legend box without DOM reflows or
 * arbitrary `+105px` blank padding, clamping strictly inside the chart bounds.
 */
export function computeWardleyAnnotationsBoxLayout(
  annotations: readonly WardleyAnnotationItemInput[],
  rawBoxX: number,
  rawBoxY: number,
  width: number,
  height: number,
  padding: number,
  topPadding: number
): WardleyAnnotationsBoxLayout | null {
  const nonEmpty = annotations
    .filter((a): a is { number: number; text: string } => Boolean(a.text))
    .sort((a, b) => a.number - b.number);
  if (nonEmpty.length === 0) {
    return null;
  }

  const boxPad = 10;
  const fontSize = 11;
  const lineHeight = 16;
  const chartWidth = Math.max(160, width - padding * 2);
  const maxBoxWidth = Math.min(Math.max(220, chartWidth * 0.58), chartWidth - 12);
  const maxTextWidth = Math.max(120, maxBoxWidth - boxPad * 2);

  const wrappedLines: string[] = [];
  let maxMeasuredLineWidth = 0;

  for (const annotation of nonEmpty) {
    const fullText = `${annotation.number}. ${annotation.text}`;
    const itemLines = wrapWardleyTextLines(fullText, maxTextWidth, fontSize);
    for (const line of itemLines) {
      wrappedLines.push(line);
      maxMeasuredLineWidth = Math.max(
        maxMeasuredLineWidth,
        estimateWardleyTextWidth(line, fontSize)
      );
    }
  }

  const boxWidth = Math.min(maxBoxWidth, Math.ceil(maxMeasuredLineWidth + boxPad * 2 + 12));
  const boxHeight = Math.ceil(wrappedLines.length * lineHeight + boxPad * 2 + 4);

  const minX = padding + 4;
  const maxX = Math.max(minX, width - padding - boxWidth - 4);
  const minY = topPadding + 4;
  const maxY = Math.max(minY, height - padding - boxHeight - 4);

  const boxX = Math.max(minX, Math.min(rawBoxX, maxX));
  const boxY = Math.max(minY, Math.min(rawBoxY, maxY));

  const lines: WardleyAnnotationLine[] = wrappedLines.map((text, index) => ({
    text,
    y: boxY + boxPad + (index + 0.5) * lineHeight + 2,
  }));

  return {
    x: boxX,
    y: boxY,
    width: boxWidth,
    height: boxHeight,
    padding: boxPad,
    fontSize,
    lineHeight,
    lines,
    rect: {
      x0: boxX,
      y0: boxY,
      x1: boxX + boxWidth,
      y1: boxY + boxHeight,
    },
  };
}

/**
 * Wraps and clamps Wardley map notes strictly inside the map viewport while nudging
 * vertically if necessary to avoid overlapping existing obstacles (such as the annotations box).
 */
export function computeWardleyNotesLayout(
  notes: readonly WardleyNoteInput[],
  width: number,
  height: number,
  padding: number,
  topPadding: number,
  obstacles: readonly WardleyRect[]
): WardleyPlacedNote[] {
  const fontSize = 11;
  const lineHeight = 15;
  const chartWidth = Math.max(160, width - padding * 2);
  const maxNoteWidth = Math.min(260, Math.max(140, chartWidth * 0.42));
  const placed: WardleyPlacedNote[] = [];

  for (const note of notes) {
    const lines = wrapWardleyTextLines(note.text, maxNoteWidth, fontSize);
    if (lines.length === 0) {
      continue;
    }
    let blockWidth = 0;
    for (const line of lines) {
      const lineWidth = estimateWardleyTextWidth(line, fontSize);
      if (lineWidth > blockWidth) {
        blockWidth = lineWidth;
      }
    }
    const blockHeight = (lines.length - 1) * lineHeight + fontSize * 1.25;

    const minX = padding + 6;
    const maxX = Math.max(minX, width - 12 - blockWidth);
    const minY = topPadding + fontSize + 4;
    const maxY = Math.max(minY, height - padding - blockHeight - 4);

    const clampedX = Math.max(minX, Math.min(note.x, maxX));
    const baseY = Math.max(minY, Math.min(note.y, maxY));

    // Try base position, then small vertical/left nudges if colliding with obstacles.
    const candidateOffsets: [number, number][] = [
      [0, 0],
      [0, -blockHeight - 8],
      [0, blockHeight + 8],
      [-blockWidth * 0.5, 0],
    ];

    let bestX = clampedX;
    let bestY = baseY;
    let bestScore = Number.POSITIVE_INFINITY;

    const skipCollisionScan = notes.length + obstacles.length > 250;
    if (!skipCollisionScan) {
      for (const [dx, dy] of candidateOffsets) {
        const cx = Math.max(minX, Math.min(clampedX + dx, maxX));
        const cy = Math.max(minY, Math.min(baseY + dy, maxY));
        const rect: WardleyRect = {
          x0: cx,
          y0: cy - fontSize * 0.9,
          x1: cx + blockWidth,
          y1: cy - fontSize * 0.9 + blockHeight,
        };
        let score = Math.abs(dx) * 0.05 + Math.abs(dy) * 0.1;
        for (const obstacle of obstacles) {
          score += rectsOverlapArea(rect, obstacle, 3) * 10;
        }
        for (const prev of placed) {
          score += rectsOverlapArea(rect, prev.rect, 3) * 15;
        }
        if (score < bestScore) {
          bestScore = score;
          bestX = cx;
          bestY = cy;
          if (score === 0) {
            break;
          }
        }
      }
    }

    const finalRect: WardleyRect = {
      x0: bestX,
      y0: bestY - fontSize * 0.9,
      x1: bestX + blockWidth,
      y1: bestY - fontSize * 0.9 + blockHeight,
    };

    placed.push({
      x: bestX,
      y: bestY,
      lines,
      lineHeight,
      fontSize,
      rect: finalRect,
    });
  }

  return placed;
}

/**
 * Places Wardley component and anchor labels around their nodes using an 8+ slot greedy
 * collision- and boundary-aware solver.
 *
 * Preserves explicit `labelOffsetX`/`labelOffsetY` overrides verbatim and defaults to the
 * classic top-right slot (`+offset, -offset`) whenever it neither clips the viewport nor
 * collides with sibling labels, nodes, annotation badges, or notes (zero-drift).
 */
export function placeWardleyNodeLabels(
  nodes: readonly WardleyNodeLabelInput[],
  width: number,
  height: number,
  padding: number,
  topPadding: number,
  nodeLabelOffset: number,
  labelFontSize: number,
  obstacleCircles: readonly WardleyRect[],
  blockedRects: readonly WardleyRect[]
): Map<string, WardleyPlacedNodeLabel> {
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 900;
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 600;
  const safeFont = Number.isFinite(labelFontSize) && labelFontSize > 0 ? labelFontSize : 10;
  const safeOffset = Number.isFinite(nodeLabelOffset) ? nodeLabelOffset : 8;
  const textHeight = safeFont * 1.32;

  const leftBound = 10;
  const rightBound = Math.max(leftBound + 40, safeWidth - 10);
  const topBound = Math.max(topPadding - 14, 14);
  const bottomBound = Math.max(topBound + 40, safeHeight - padding + 4);

  const placedRects: WardleyRect[] = [...blockedRects];
  const result = new Map<string, WardleyPlacedNodeLabel>();

  // Place anchors and custom-offset labels first, then dense component labels top-to-bottom.
  const orderedNodes = [...nodes].sort((a, b) => {
    const aPriority = a.isAnchor
      ? 0
      : a.labelOffsetX !== undefined || a.labelOffsetY !== undefined
        ? 1
        : 2;
    const bPriority = b.isAnchor
      ? 0
      : b.labelOffsetX !== undefined || b.labelOffsetY !== undefined
        ? 1
        : 2;
    if (aPriority !== bPriority) {
      return aPriority - bPriority;
    }
    if (Math.abs(a.y - b.y) > 4) {
      return a.y - b.y;
    }
    return a.x - b.x;
  });

  const makeRect = (
    x: number,
    y: number,
    textWidth: number,
    anchor: 'start' | 'middle' | 'end',
    baseline: 'auto' | 'middle',
    ownerId: string
  ): WardleyRect => {
    const x0 = anchor === 'end' ? x - textWidth : anchor === 'middle' ? x - textWidth / 2 : x;
    const y0 = baseline === 'middle' ? y - textHeight / 2 : y - safeFont * 0.96;
    return {
      x0,
      y0,
      x1: x0 + textWidth,
      y1: y0 + textHeight,
      ownerId,
    };
  };

  for (const node of orderedNodes) {
    const textWidth = Math.max(safeFont, estimateWardleyTextWidth(node.label, safeFont));

    // Respect explicit user manual offsets verbatim.
    if (node.labelOffsetX !== undefined || node.labelOffsetY !== undefined) {
      const anchor: 'start' | 'middle' | 'end' = node.isAnchor ? 'middle' : 'start';
      const baseline: 'auto' | 'middle' = node.isAnchor ? 'middle' : 'auto';
      const defaultX = node.isAnchor ? 0 : safeOffset + (node.hasSourceStrategy ? 10 : 0);
      const defaultY = node.isAnchor ? -3 : -(safeOffset + (node.hasSourceStrategy ? 10 : 0));
      const x = node.x + (node.labelOffsetX ?? defaultX);
      const y = node.y + (node.labelOffsetY ?? defaultY);
      const rect = makeRect(x, y, textWidth, anchor, baseline, node.id);
      placedRects.push(rect);
      result.set(node.id, {
        id: node.id,
        x,
        y,
        textAnchor: anchor,
        dominantBaseline: baseline,
        rect,
      });
      continue;
    }

    if (node.isAnchor) {
      const clampedX = Math.max(
        leftBound + textWidth / 2,
        Math.min(node.x, rightBound - textWidth / 2)
      );
      const y = Math.max(topBound + textHeight / 2, node.y - 3);
      const rect = makeRect(clampedX, y, textWidth, 'middle', 'middle', node.id);
      placedRects.push(rect);
      result.set(node.id, {
        id: node.id,
        x: clampedX,
        y,
        textAnchor: 'middle',
        dominantBaseline: 'middle',
        rect,
      });
      continue;
    }

    const offset = safeOffset + (node.hasSourceStrategy ? 10 : 0);
    const stepY = Math.round(textHeight + 4);
    const candidates: {
      x: number;
      y: number;
      anchor: 'start' | 'middle' | 'end';
      preference: number;
    }[] = [
      // 1. Upstream default top-right
      { x: node.x + offset, y: node.y - offset, anchor: 'start', preference: 0 },
      // 2. Bottom-right
      { x: node.x + offset, y: node.y + offset + safeFont * 0.85, anchor: 'start', preference: 4 },
      // 3. Top-left (naturally flips Commodity right-edge labels cleanly leftward!)
      { x: node.x - offset, y: node.y - offset, anchor: 'end', preference: 6 },
      // 4. Bottom-left
      { x: node.x - offset, y: node.y + offset + safeFont * 0.85, anchor: 'end', preference: 9 },
      // 5. Centered above
      { x: node.x, y: node.y - offset - 4, anchor: 'middle', preference: 14 },
      // 6. Centered below
      { x: node.x, y: node.y + offset + safeFont + 5, anchor: 'middle', preference: 18 },
      // 7-10. Stepped outward slots for tight clusters
      { x: node.x - offset, y: node.y - offset - stepY, anchor: 'end', preference: 28 },
      { x: node.x + offset, y: node.y - offset - stepY, anchor: 'start', preference: 30 },
      {
        x: node.x - offset,
        y: node.y + offset + safeFont * 0.85 + stepY,
        anchor: 'end',
        preference: 34,
      },
      {
        x: node.x + offset,
        y: node.y + offset + safeFont * 0.85 + stepY,
        anchor: 'start',
        preference: 36,
      },
      { x: node.x, y: node.y - offset - stepY - 6, anchor: 'middle', preference: 42 },
      { x: node.x, y: node.y + offset + safeFont + stepY + 6, anchor: 'middle', preference: 46 },
    ];

    const bestCandidate =
      nodes.length + obstacleCircles.length > 250
        ? candidates[0]
        : (() => {
            let chosen = candidates[0];
            let bestScore = Number.POSITIVE_INFINITY;
            for (const candidate of candidates) {
              const rect = makeRect(
                candidate.x,
                candidate.y,
                textWidth,
                candidate.anchor,
                'auto',
                node.id
              );

              // Boundary clipping penalty (heavy weight so labels stay strictly inside SVG viewport).
              const overflowPx =
                Math.max(0, leftBound - rect.x0) +
                Math.max(0, rect.x1 - rightBound) +
                Math.max(0, topBound - rect.y0) +
                Math.max(0, rect.y1 - bottomBound);
              let score = candidate.preference + overflowPx * 8000;

              // Obstacle circle penalty (other component circles, squares, and annotation badges).
              for (const obstacle of obstacleCircles) {
                if (obstacle.ownerId && obstacle.ownerId === node.id) {
                  continue;
                }
                const area = rectsOverlapArea(rect, obstacle, 3);
                if (area > 0) {
                  score += 2500 + area * 12;
                }
              }

              // Overlap against already-placed labels, notes, and annotations box.
              for (const prev of placedRects) {
                const area = rectsOverlapArea(rect, prev, 3);
                if (area > 0) {
                  score += 1800 + area * 10;
                }
              }

              if (score < bestScore) {
                bestScore = score;
                chosen = candidate;
                if (score === 0) {
                  break;
                }
              }
            }
            return chosen;
          })();
    const bestRect = makeRect(
      bestCandidate.x,
      bestCandidate.y,
      textWidth,
      bestCandidate.anchor,
      'auto',
      node.id
    );

    placedRects.push(bestRect);
    result.set(node.id, {
      id: node.id,
      x: bestCandidate.x,
      y: bestCandidate.y,
      textAnchor: bestCandidate.anchor,
      dominantBaseline: 'auto',
      rect: bestRect,
    });
  }

  return result;
}
