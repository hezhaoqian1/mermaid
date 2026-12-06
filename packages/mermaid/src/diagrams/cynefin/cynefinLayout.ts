import type { CynefinDomain, CynefinTransition, DomainName } from './types.js';

export interface CynefinRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CynefinBadgePlacement {
  domain: DomainName;
  label: string;
  lines: string[];
  x: number;
  y: number;
  width: number;
  height: number;
  lineHeight: number;
  isOverflow: boolean;
}

export interface CynefinHeaderPlacement {
  domain: DomainName;
  cx: number;
  labelY: number;
  modelY: number;
  practiceY: number;
  model: string;
  practice: string;
  headerBox: CynefinRect;
}

export interface CynefinTransitionPlacement {
  from: DomainName;
  to: DomainName;
  label?: string;
  labelLines: string[];
  labelLineHeight: number;
  x1: number;
  y1: number;
  cpx: number;
  cpy: number;
  cp1x?: number;
  cp1y?: number;
  cp2x?: number;
  cp2y?: number;
  x2: number;
  y2: number;
  labelX: number;
  labelY: number;
  labelWidth: number;
  labelHeight: number;
}

export interface CynefinComputedLayout {
  width: number;
  height: number;
  padding: number;
  titleHeight: number;
  titleLines: string[];
  titleY: number;
  titleLineHeight: number;
  totalWidth: number;
  totalHeight: number;
  confusionCx: number;
  confusionCy: number;
  confusionRx: number;
  confusionRy: number;
  domainRects: Record<'complex' | 'complicated' | 'chaotic' | 'clear', CynefinRect>;
  headers: Record<DomainName, CynefinHeaderPlacement>;
  badges: CynefinBadgePlacement[];
  transitions: CynefinTransitionPlacement[];
}

export interface CynefinLayoutInput {
  domains: Map<DomainName, CynefinDomain>;
  transitions: CynefinTransition[];
  title?: string;
  baseWidth: number;
  baseHeight: number;
  padding: number;
  showDomainDescriptions: boolean;
  domainFontSize: number;
  itemFontSize: number;
  maxConfusionItems: number;
  measuredWidths?: ReadonlyMap<string, number>;
}

const DOMAIN_META: Record<DomainName, { model: string; practice: string }> = {
  complex: { model: 'Probe \u2192 Sense \u2192 Respond', practice: 'Emergent Practices' },
  complicated: { model: 'Sense \u2192 Analyse \u2192 Respond', practice: 'Good Practices' },
  clear: { model: 'Sense \u2192 Categorise \u2192 Respond', practice: 'Best Practices' },
  chaotic: { model: 'Act \u2192 Sense \u2192 Respond', practice: 'Novel Practices' },
  confusion: { model: '', practice: 'Disorder' },
};

const NO_LINE_START_PUNCTUATION = new Set([
  ',',
  '.',
  ';',
  ':',
  '!',
  '?',
  ')',
  ']',
  '}',
  '，',
  '。',
  '；',
  '：',
  '！',
  '？',
  '、',
  '）',
  '】',
  '》',
  '」',
  '』',
  '”',
  '’',
  '%',
]);

const NO_LINE_END_PUNCTUATION = new Set(['(', '[', '{', '（', '【', '《', '「', '『', '“', '‘']);

function safePositive(value: unknown, fallback: number, min = 1): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min ? value : fallback;
}

function safeNonNegative(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}

export function sanitizeCynefinFontSizes(
  rawDomainFontSize: unknown,
  rawItemFontSize: unknown
): {
  domainFontSize: number;
  itemFontSize: number;
  subtitleFontSize: number;
  titleFontSize: number;
} {
  const domainFontSize = Math.min(72, safePositive(rawDomainFontSize, 16, 10));
  const itemFontSize = Math.min(64, safePositive(rawItemFontSize, 13, 9));
  return {
    domainFontSize,
    itemFontSize,
    subtitleFontSize: Math.max(9, itemFontSize - 1),
    titleFontSize: domainFontSize + 2,
  };
}

function charVisualUnits(ch: string): number {
  const code = ch.codePointAt(0) ?? 0;
  if (
    code > 0xffff ||
    (code >= 0x2e80 && code <= 0x9fff) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe6f) ||
    (code >= 0xff00 && code <= 0xffef) ||
    (code >= 0xac00 && code <= 0xd7af)
  ) {
    return 1.0;
  }
  if (ch === ' ' || ch === 'i' || ch === 'l' || ch === 'I' || ch === '1') {
    return 0.28;
  }
  if (ch === '/' || ch === '-' || ch === '.' || ch === ',' || ch === ':' || ch === ';') {
    return 0.36;
  }
  if (ch === 'W' || ch === 'M') {
    return 0.96;
  }
  if (ch === 'w' || ch === 'm') {
    return 0.82;
  }
  if (
    ch === 'G' ||
    ch === 'O' ||
    ch === 'Q' ||
    ch === 'D' ||
    ch === 'H' ||
    ch === 'N' ||
    ch === 'U'
  ) {
    return 0.74;
  }
  if (ch >= 'A' && ch <= 'Z') {
    return 0.66;
  }
  return 0.56;
}

export function estimateCynefinTextWidth(text: string, fontSize: number): number {
  if (!text) {
    return 0;
  }
  const safeFont = safePositive(fontSize, 13, 6);
  let units = 0;
  for (const ch of text) {
    units += charVisualUnits(ch);
  }
  return Math.ceil(units * safeFont);
}

/**
 * Wraps CJK and Latin text cleanly into balanced lines within `maxWidth` in strictly O(L) time.
 * Honors CJK punctuation no-line-start / no-line-end rules and emits zero spurious hyphens.
 */
export function wrapCynefinTextLines(
  rawText: string,
  maxWidth: number,
  fontSize: number,
  measuredSingleLineWidth?: number
): { lines: string[]; maxLineWidth: number } {
  const text = rawText.trim();
  if (!text) {
    return { lines: [''], maxLineWidth: 0 };
  }
  const safeMaxW = safePositive(maxWidth, 240, 48);
  const safeFont = safePositive(fontSize, 13, 6);

  const estimatedFullW = estimateCynefinTextWidth(text, safeFont);
  const actualFullW =
    typeof measuredSingleLineWidth === 'number' &&
    Number.isFinite(measuredSingleLineWidth) &&
    measuredSingleLineWidth > 0
      ? measuredSingleLineWidth
      : estimatedFullW;

  if (actualFullW <= safeMaxW) {
    return { lines: [text], maxLineWidth: Math.ceil(actualFullW) };
  }

  const scale = estimatedFullW > 0 ? actualFullW / estimatedFullW : 1;
  const chars = [...text];
  const charWidths = chars.map((ch) => charVisualUnits(ch) * safeFont * scale);

  // Target slightly balanced line length when wrapping into 2-3 lines to avoid single-char orphans.
  const estLines = Math.max(2, Math.ceil(actualFullW / safeMaxW));
  const balancedTarget = Math.min(
    safeMaxW,
    Math.max(safeMaxW * 0.72, actualFullW / estLines + safeFont * 1.1)
  );

  const lines: string[] = [];
  let maxLineW = 0;
  let start = 0;

  while (start < chars.length) {
    while (start < chars.length && chars[start] === ' ') {
      start++;
    }
    if (start >= chars.length) {
      break;
    }

    let lineW = 0;
    let end = start;
    let lastSpace = -1;
    let lastSafeBreak = -1;

    while (end < chars.length) {
      const w = charWidths[end];
      const nextW = lineW + w;
      if (end > start && nextW > balancedTarget && nextW > safeMaxW * 0.92) {
        if (nextW > safeMaxW) {
          break;
        }
        // Only break early at balancedTarget if remaining text fits cleanly in remaining lines
        if (lastSpace > start || chars[end].charCodeAt(0) > 0x7f) {
          break;
        }
      }
      if (end > start && nextW > safeMaxW) {
        break;
      }
      lineW = nextW;
      if (chars[end] === ' ') {
        lastSpace = end;
      } else if (
        ((chars[end].codePointAt(0) ?? 0) > 0x7f ||
          chars[end] === '-' ||
          chars[end] === '/' ||
          chars[end] === '_') &&
        !NO_LINE_END_PUNCTUATION.has(chars[end]) &&
        (end + 1 >= chars.length || !NO_LINE_START_PUNCTUATION.has(chars[end + 1]))
      ) {
        lastSafeBreak = end + 1;
      }
      end++;
    }

    if (end === start) {
      end = start + 1;
    } else if (end < chars.length) {
      // Avoid breaking inside an ASCII word if a recent space exists
      if (
        chars[end - 1].charCodeAt(0) <= 0x7f &&
        chars[end].charCodeAt(0) <= 0x7f &&
        chars[end - 1] !== ' ' &&
        chars[end] !== ' ' &&
        lastSpace > start
      ) {
        end = lastSpace;
      } else if (NO_LINE_START_PUNCTUATION.has(chars[end])) {
        if (lastSafeBreak > start && lastSafeBreak < end) {
          end = lastSafeBreak;
        } else if (lastSpace > start) {
          end = lastSpace;
        }
      } else if (NO_LINE_END_PUNCTUATION.has(chars[end - 1])) {
        while (end - 1 > start && NO_LINE_END_PUNCTUATION.has(chars[end - 1])) {
          end--;
        }
      }
    }

    let sliceEnd = end;
    while (sliceEnd > start && chars[sliceEnd - 1] === ' ') {
      sliceEnd--;
    }
    const lineStr = chars.slice(start, sliceEnd).join('');
    let actualLineW = 0;
    for (let k = start; k < sliceEnd; k++) {
      actualLineW += charWidths[k];
    }
    lines.push(lineStr);
    if (actualLineW > maxLineW) {
      maxLineW = actualLineW;
    }
    start = end;
  }

  return {
    lines: lines.length > 0 ? lines : [text],
    maxLineWidth: Math.ceil(lines.length > 1 ? maxLineW * 1.04 : maxLineW),
  };
}

function rectOverlapArea(a: CynefinRect, b: CynefinRect, pad = 2): number {
  const ox = Math.min(a.x + a.width + pad, b.x + b.width + pad) - Math.max(a.x, b.x);
  const oy = Math.min(a.y + a.height + pad, b.y + b.height + pad) - Math.max(a.y, b.y);
  return ox > 0 && oy > 0 ? ox * oy : 0;
}

function rectHitsEllipse(
  r: CynefinRect,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  pad = 4
): boolean {
  const closestX = Math.max(r.x, Math.min(cx, r.x + r.width));
  const closestY = Math.max(r.y, Math.min(cy, r.y + r.height));
  const norm =
    ((closestX - cx) / Math.max(1, rx + pad)) ** 2 + ((closestY - cy) / Math.max(1, ry + pad)) ** 2;
  return norm < 1;
}

interface DomainObstacleGroup {
  bounds: CynefinRect;
  rects: CynefinRect[];
}

function rectsIntersectPad(a: CynefinRect, b: CynefinRect, pad = 2): boolean {
  return (
    a.x <= b.x + b.width + pad &&
    a.x + a.width + pad >= b.x &&
    a.y <= b.y + b.height + pad &&
    a.y + a.height + pad >= b.y
  );
}

function curveHitsObstacles(
  x1: number,
  y1: number,
  cp1x: number,
  cp1y: number,
  cp2x: number | undefined,
  cp2y: number | undefined,
  x2: number,
  y2: number,
  groups: DomainObstacleGroup[],
  confCx: number,
  confCy: number,
  confRx: number,
  confRy: number,
  checkConfusion: boolean,
  coarseBoundsOnly = false
): number {
  const isCubic = cp2x !== undefined && cp2y !== undefined;
  const minX = isCubic ? Math.min(x1, cp1x, cp2x, x2) : Math.min(x1, cp1x, x2);
  const maxX = isCubic ? Math.max(x1, cp1x, cp2x, x2) : Math.max(x1, cp1x, x2);
  const minY = isCubic ? Math.min(y1, cp1y, cp2y, y2) : Math.min(y1, cp1y, y2);
  const maxY = isCubic ? Math.max(y1, cp1y, cp2y, y2) : Math.max(y1, cp1y, y2);
  const curveBounds: CynefinRect = {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
  const relevantGroups = groups.filter((g) => rectsIntersectPad(curveBounds, g.bounds, 4));

  let hits = 0;
  for (let s = 1; s <= 19; s++) {
    const t = s / 20;
    const inv = 1 - t;
    const px = isCubic
      ? inv ** 3 * x1 + 3 * inv ** 2 * t * cp1x + 3 * inv * t ** 2 * cp2x + t ** 3 * x2
      : inv * inv * x1 + 2 * inv * t * cp1x + t * t * x2;
    const py = isCubic
      ? inv ** 3 * y1 + 3 * inv ** 2 * t * cp1y + 3 * inv * t ** 2 * cp2y + t ** 3 * y2
      : inv * inv * y1 + 2 * inv * t * cp1y + t * t * y2;
    if (checkConfusion) {
      const norm =
        ((px - confCx) / Math.max(1, confRx + 4)) ** 2 +
        ((py - confCy) / Math.max(1, confRy + 4)) ** 2;
      if (norm < 1) {
        hits += 5;
      }
    }
    for (const grp of relevantGroups) {
      if (
        px < grp.bounds.x - 2 ||
        px > grp.bounds.x + grp.bounds.width + 2 ||
        py < grp.bounds.y - 2 ||
        py > grp.bounds.y + grp.bounds.height + 2
      ) {
        continue;
      }
      if (coarseBoundsOnly || grp.rects.length > 100) {
        hits++;
        continue;
      }
      for (const obs of grp.rects) {
        if (
          px > obs.x - 2 &&
          px < obs.x + obs.width + 2 &&
          py > obs.y - 2 &&
          py < obs.y + obs.height + 2
        ) {
          hits++;
        }
      }
    }
  }
  return hits;
}

/**
 * Computes the complete, collision-free Cynefin diagram layout in strictly O(N + T) time.
 */
export function computeCynefinLayout(input: CynefinLayoutInput): CynefinComputedLayout {
  const baseWidth = safePositive(input.baseWidth, 800, 360);
  const baseHeight = safePositive(input.baseHeight, 600, 320);
  const padding = safeNonNegative(input.padding, 24);
  const { domainFontSize, itemFontSize, subtitleFontSize, titleFontSize } =
    sanitizeCynefinFontSizes(input.domainFontSize, input.itemFontSize);
  const maxConfusionItems = Math.max(1, Math.floor(safePositive(input.maxConfusionItems, 3, 1)));
  const measured = input.measuredWidths;

  const getMeasured = (key: string): number | undefined => measured?.get(key);

  const itemPaddingX = 11;
  const itemPaddingY = 5;
  const itemLineHeight = Math.ceil(itemFontSize * 1.38);
  const itemGapY = 6;
  const topMargin = 22;
  const bottomMargin = 20;
  const headerToItemsGap = 12;
  const domainLineH = Math.ceil(domainFontSize * 1.48);
  const subLineH = Math.ceil(subtitleFontSize * 1.48);
  const headerRowGap = 3;

  const quadNames: ('complex' | 'complicated' | 'chaotic' | 'clear')[] = [
    'complex',
    'complicated',
    'chaotic',
    'clear',
  ];

  // Pre-measure quadrant headers so narrow baseWidth values (360..420) never clip headers outside viewBox
  const quadHeaderWidths = new Map<'complex' | 'complicated' | 'chaotic' | 'clear', number>();
  let maxQuadHeaderW = 0;
  for (const qName of quadNames) {
    const meta = DOMAIN_META[qName];
    const titleStr = qName.charAt(0).toUpperCase() + qName.slice(1);
    const titleW =
      getMeasured(`domain:${titleStr}`) ?? estimateCynefinTextWidth(titleStr, domainFontSize);
    const modelW = input.showDomainDescriptions
      ? (getMeasured(`sub:${meta.model}`) ?? estimateCynefinTextWidth(meta.model, subtitleFontSize))
      : 0;
    const practiceW = input.showDomainDescriptions
      ? (getMeasured(`sub:${meta.practice}`) ??
        estimateCynefinTextWidth(meta.practice, subtitleFontSize))
      : 0;
    const headerW = Math.ceil(Math.max(titleW, modelW, practiceW) + 8);
    quadHeaderWidths.set(qName, headerW);
    if (headerW > maxQuadHeaderW) {
      maxQuadHeaderW = headerW;
    }
  }

  // Ensure both leftColCx (0.46 * hw) and rightColCx (hw + 0.54 * hw) keep headers >= 12px inside quadrant bounds
  const minWidthForHeaders = Math.ceil((maxQuadHeaderW + 24) / 0.46);
  const width = Math.max(baseWidth, minWidthForHeaders);
  const hw = width / 2;
  const quadMaxBadgeW = Math.max(120, Math.min(hw - 28, Math.floor(hw * 0.84)));
  const quadMaxTextW = Math.max(76, quadMaxBadgeW - itemPaddingX * 2);

  // 1. Measure & wrap title with dedicated headroom above the grid
  const titleLineHeight = Math.ceil(titleFontSize * 1.35);
  let titleLines: string[] = [];
  let titleHeight = 0;
  let titleY = 0;
  if (input.title && input.title.trim().length > 0) {
    const wrappedTitle = wrapCynefinTextLines(
      input.title,
      Math.max(240, width - 24),
      titleFontSize,
      getMeasured(`title:${input.title}`)
    );
    titleLines = wrappedTitle.lines;
    titleHeight = titleLines.length * titleLineHeight + 18;
    titleY = -(titleHeight / 2) - 4;
  }

  // 2. Measure & size Confusion ellipse so ALL confusion items + "+N more" sit strictly inside it
  const confusionDomain = input.domains.get('confusion');
  const rawConfItems = confusionDomain?.items ?? [];
  const confOverflowCount =
    rawConfItems.length > maxConfusionItems ? rawConfItems.length - maxConfusionItems : 0;
  const confItemsToRender =
    confOverflowCount > 0 ? rawConfItems.slice(0, maxConfusionItems) : rawConfItems;

  const maxConfRx = Math.max(96, Math.floor(width * 0.27));
  const baseConfRx = Math.min(Math.floor(width * 0.24), Math.max(width * 0.165, 112));
  const baseConfRy = Math.max(baseHeight * 0.165, 96);
  const maxConfTextW = Math.max(96, Math.floor(maxConfRx * 1.44 - itemPaddingX * 2));

  interface PreparedBadge {
    label: string;
    lines: string[];
    width: number;
    height: number;
    isOverflow: boolean;
  }

  const prepareBadge = (
    keyPrefix: string,
    label: string,
    maxTextW: number,
    isOverflow = false
  ): PreparedBadge => {
    const wrapped = wrapCynefinTextLines(
      label,
      maxTextW,
      itemFontSize,
      getMeasured(`${keyPrefix}:${label}`)
    );
    const badgeW = Math.ceil(wrapped.maxLineWidth + itemPaddingX * 2);
    const badgeH = Math.max(26, wrapped.lines.length * itemLineHeight + itemPaddingY * 2);
    return { label, lines: wrapped.lines, width: badgeW, height: badgeH, isOverflow };
  };

  const confPrepared: PreparedBadge[] = confItemsToRender.map((item) =>
    prepareBadge('item', item.label, maxConfTextW, false)
  );
  if (confOverflowCount > 0) {
    confPrepared.push(prepareBadge('overflow', `+${confOverflowCount} more`, maxConfTextW, true));
  }

  const confTitleW =
    getMeasured('domain:Confusion') ?? estimateCynefinTextWidth('Confusion', domainFontSize);
  const confSubW = input.showDomainDescriptions
    ? (getMeasured('sub:Disorder') ?? estimateCynefinTextWidth('Disorder', subtitleFontSize))
    : 0;
  const confHeaderW = Math.ceil(Math.max(confTitleW, confSubW) + 8);

  const confHeaderH = input.showDomainDescriptions
    ? domainLineH + subLineH + headerRowGap
    : domainLineH;
  const confBadgesGap = confPrepared.length > 0 ? 8 : 0;
  const confBadgesTotalH =
    confPrepared.length > 0
      ? confPrepared.reduce((acc, b) => acc + b.height, 0) +
        itemGapY * (confPrepared.length - 1) +
        confBadgesGap
      : 0;
  const confContentH = confHeaderH + confBadgesTotalH;

  let confusionRy = Math.max(baseConfRy, Math.ceil(confContentH / 2 + 24));
  let confusionRx = baseConfRx;

  // Ensure all 4 corners of the Confusion header and every badge lie strictly inside the ellipse (norm <= 0.92).
  // If requiredRx hits maxConfRx, expand confusionRy to preserve strict mathematical 4-corner containment.
  const ensureBoxInsideEllipse = (halfW: number, topYRel: number, botYRel: number) => {
    const worstDy = Math.max(Math.abs(topYRel), Math.abs(botYRel));
    if (worstDy >= confusionRy * 0.88) {
      confusionRy = Math.ceil(worstDy / 0.85);
    }
    const yTerm = (worstDy / confusionRy) ** 2;
    const availXFactor = Math.sqrt(Math.max(0.16, 0.92 - yTerm));
    const requiredRx = Math.ceil(halfW / availXFactor);
    if (requiredRx <= maxConfRx) {
      if (requiredRx > confusionRx) {
        confusionRx = requiredRx;
      }
    } else {
      confusionRx = maxConfRx;
      const xTerm = (halfW / confusionRx) ** 2;
      if (xTerm < 0.88) {
        const requiredRy = Math.ceil(worstDy / Math.sqrt(0.92 - xTerm));
        if (requiredRy > confusionRy) {
          confusionRy = requiredRy;
        }
      }
    }
  };

  ensureBoxInsideEllipse(confHeaderW / 2 + 8, -confContentH / 2, -confContentH / 2 + confHeaderH);
  if (confPrepared.length > 0) {
    let cursorY = -confContentH / 2 + confHeaderH + confBadgesGap;
    for (const b of confPrepared) {
      ensureBoxInsideEllipse(b.width / 2 + 10, cursorY, cursorY + b.height);
      cursorY += b.height + itemGapY;
    }
  }

  // 3. Measure & wrap items for all 4 quadrants and compute dynamic half-height
  const quadPrepared = new Map<'complex' | 'complicated' | 'chaotic' | 'clear', PreparedBadge[]>();
  const quadBlockHeights = new Map<'complex' | 'complicated' | 'chaotic' | 'clear', number>();

  const quadHeaderBlockH = input.showDomainDescriptions
    ? domainLineH + subLineH * 2 + headerRowGap * 2
    : domainLineH;

  const horizLaneStep = Math.max(26, subLineH + 10);
  let topHorizCount = 0;
  let botHorizCount = 0;
  for (const tr of input.transitions) {
    if (
      (tr.from === 'complex' && tr.to === 'complicated') ||
      (tr.from === 'complicated' && tr.to === 'complex')
    ) {
      topHorizCount++;
    } else if (
      (tr.from === 'chaotic' && tr.to === 'clear') ||
      (tr.from === 'clear' && tr.to === 'chaotic')
    ) {
      botHorizCount++;
    }
  }

  const computeHorizClearance = (count: number, defaultBowDir: -1 | 1) => {
    if (count <= 0) {
      return { needAbove: 0, needBelow: 0 };
    }
    const pillHalfH = Math.ceil((subLineH + 6) / 2);
    if (count === 1) {
      return {
        needAbove: (defaultBowDir < 0 ? 14 : 0) + pillHalfH + 6,
        needBelow: (defaultBowDir > 0 ? 14 : 0) + pillHalfH + 6,
      };
    }
    const maxLaneOffset = ((count - 1) / 2) * horizLaneStep;
    const maxBow = 14 + Math.floor((count - 1) / 2) * 8;
    const need = Math.ceil(maxLaneOffset + maxBow + pillHalfH + 8);
    return { needAbove: need, needBelow: need };
  };

  const topHorizClr = computeHorizClearance(topHorizCount, -1);
  const botHorizClr = computeHorizClearance(botHorizCount, 1);

  const topCorridorReserve =
    topHorizCount > 0 ? Math.max(16, Math.ceil(topHorizClr.needAbove - quadHeaderBlockH / 2)) : 0;
  const topHeaderToItemsGap =
    topHorizCount > 0
      ? Math.max(headerToItemsGap, Math.ceil(topHorizClr.needBelow - quadHeaderBlockH / 2 + 8))
      : headerToItemsGap;
  const botHeaderToItemsGap =
    botHorizCount > 0
      ? Math.max(headerToItemsGap, Math.ceil(botHorizClr.needBelow - quadHeaderBlockH / 2 + 8))
      : headerToItemsGap;

  for (const qName of quadNames) {
    const dom = input.domains.get(qName);
    const items = dom?.items ?? [];
    const prepared = items.map((item) => prepareBadge('item', item.label, quadMaxTextW, false));
    quadPrepared.set(qName, prepared);
    const badgesH =
      prepared.length > 0
        ? prepared.reduce((acc, b) => acc + b.height, 0) + itemGapY * (prepared.length - 1)
        : 0;
    const gapAfterHeader =
      qName === 'complex' || qName === 'complicated' ? topHeaderToItemsGap : botHeaderToItemsGap;
    const totalBlockH = quadHeaderBlockH + (prepared.length > 0 ? gapAfterHeader + badgesH : 0);
    quadBlockHeights.set(qName, totalBlockH);
  }

  // Ensure clean open corridors above/below the confusion ellipse so quadrant badges & multi-lane arrows NEVER touch it
  const topConfVerticalGap = 36;
  const botConfVerticalGap =
    botHorizCount > 0
      ? Math.max(36, Math.ceil(botHorizClr.needAbove - quadHeaderBlockH / 2 + 20))
      : 36;

  const topNeeded =
    topMargin +
    topCorridorReserve +
    Math.max(quadBlockHeights.get('complex') ?? 0, quadBlockHeights.get('complicated') ?? 0);
  const bottomNeeded =
    bottomMargin +
    Math.max(quadBlockHeights.get('chaotic') ?? 0, quadBlockHeights.get('clear') ?? 0);

  const hh = Math.ceil(
    Math.max(
      baseHeight / 2,
      topNeeded + confusionRy + topConfVerticalGap,
      bottomNeeded + confusionRy + botConfVerticalGap
    )
  );
  const height = hh * 2;
  const confusionCx = hw;
  const confusionCy = hh;

  const domainRects: Record<'complex' | 'complicated' | 'chaotic' | 'clear', CynefinRect> = {
    complex: { x: 0, y: 0, width: hw, height: hh },
    complicated: { x: hw, y: 0, width: hw, height: hh },
    chaotic: { x: 0, y: hh, width: hw, height: hh },
    clear: { x: hw, y: hh, width: hw, height: hh },
  };

  // 4. Place headers & badges in all 5 domains and record exact visual content boxes
  const headers = {} as Record<DomainName, CynefinHeaderPlacement>;
  const contentBoxes = {} as Record<DomainName, CynefinRect>;
  const badges: CynefinBadgePlacement[] = [];
  const obstacleGroups: DomainObstacleGroup[] = [];

  const leftColCx = Math.round(hw * 0.46);
  const rightColCx = Math.round(hw + hw * 0.54);

  for (const qName of quadNames) {
    const isLeft = qName === 'complex' || qName === 'chaotic';
    const isTop = qName === 'complex' || qName === 'complicated';
    const cx = isLeft ? leftColCx : rightColCx;
    const meta = DOMAIN_META[qName];
    const headerW = quadHeaderWidths.get(qName) ?? 120;

    const startY = isTop ? topMargin + topCorridorReserve : hh + confusionRy + botConfVerticalGap;
    const labelY = startY + domainLineH / 2;
    const modelY = startY + domainLineH + headerRowGap + subLineH / 2;
    const practiceY = startY + domainLineH + headerRowGap + subLineH + headerRowGap + subLineH / 2;

    const headerBox: CynefinRect = {
      x: cx - headerW / 2,
      y: startY,
      width: headerW,
      height: quadHeaderBlockH,
    };
    headers[qName] = {
      domain: qName,
      cx,
      labelY,
      modelY,
      practiceY,
      model: meta.model,
      practice: meta.practice,
      headerBox,
    };
    const domainRectsList: CynefinRect[] = [headerBox];

    let minX = headerBox.x;
    let maxX = headerBox.x + headerBox.width;
    let maxY = headerBox.y + headerBox.height;

    const gapAfterHeader = isTop ? topHeaderToItemsGap : botHeaderToItemsGap;
    let cursorY = startY + quadHeaderBlockH + gapAfterHeader;
    const prepared = quadPrepared.get(qName) ?? [];
    for (const b of prepared) {
      const quadLeft = isLeft ? 14 : hw + 14;
      const quadRight = isLeft ? hw - 14 : width - 14;
      const clampedX = Math.max(quadLeft, Math.min(cx - b.width / 2, quadRight - b.width));
      const placed: CynefinBadgePlacement = {
        domain: qName,
        label: b.label,
        lines: b.lines,
        x: Math.round(clampedX * 10) / 10,
        y: Math.round(cursorY * 10) / 10,
        width: b.width,
        height: b.height,
        lineHeight: itemLineHeight,
        isOverflow: b.isOverflow,
      };
      badges.push(placed);
      domainRectsList.push({
        x: placed.x,
        y: placed.y,
        width: placed.width,
        height: placed.height,
      });
      minX = Math.min(minX, placed.x);
      maxX = Math.max(maxX, placed.x + placed.width);
      maxY = Math.max(maxY, placed.y + placed.height);
      cursorY += b.height + itemGapY;
    }

    const qBounds: CynefinRect = {
      x: minX,
      y: startY,
      width: maxX - minX,
      height: maxY - startY,
    };
    contentBoxes[qName] = qBounds;
    obstacleGroups.push({ bounds: qBounds, rects: domainRectsList });
  }

  // Place Confusion header & badges top-anchored inside the centered ellipse
  const confStartY = confusionCy - confContentH / 2;
  const confLabelY = confStartY + domainLineH / 2;
  const confPracticeY = confStartY + domainLineH + headerRowGap + subLineH / 2;
  const confHeaderBox: CynefinRect = {
    x: confusionCx - confHeaderW / 2,
    y: confStartY,
    width: confHeaderW,
    height: confHeaderH,
  };
  headers.confusion = {
    domain: 'confusion',
    cx: confusionCx,
    labelY: confLabelY,
    modelY: confPracticeY,
    practiceY: confPracticeY,
    model: '',
    practice: DOMAIN_META.confusion.practice,
    headerBox: confHeaderBox,
  };
  const confObstacleRects: CynefinRect[] = [confHeaderBox];

  let confCursorY = confStartY + confHeaderH + 8;
  for (const b of confPrepared) {
    const placed: CynefinBadgePlacement = {
      domain: 'confusion',
      label: b.label,
      lines: b.lines,
      x: Math.round((confusionCx - b.width / 2) * 10) / 10,
      y: Math.round(confCursorY * 10) / 10,
      width: b.width,
      height: b.height,
      lineHeight: itemLineHeight,
      isOverflow: b.isOverflow,
    };
    badges.push(placed);
    confObstacleRects.push({
      x: placed.x,
      y: placed.y,
      width: placed.width,
      height: placed.height,
    });
    confCursorY += b.height + itemGapY;
  }

  contentBoxes.confusion = {
    x: confusionCx - confusionRx,
    y: confusionCy - confusionRy,
    width: confusionRx * 2,
    height: confusionRy * 2,
  };
  obstacleGroups.push({ bounds: contentBoxes.confusion, rects: confObstacleRects });

  // 5. Route transition arrows cleanly through open corridors (zero header/badge piercing!)
  const pairCounts = new Map<string, number>();
  for (const tr of input.transitions) {
    if (tr.from === tr.to) {
      continue;
    }
    const key = tr.from < tr.to ? `${tr.from}|${tr.to}` : `${tr.to}|${tr.from}`;
    pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
  }
  const pairCursor = new Map<string, number>();

  const placedArrowLabels: CynefinRect[] = [];
  const transitions: CynefinTransitionPlacement[] = [];
  let maxArrowRight = width;

  for (const tr of input.transitions) {
    if (tr.from === tr.to) {
      continue;
    }
    const pairKey = tr.from < tr.to ? `${tr.from}|${tr.to}` : `${tr.to}|${tr.from}`;
    const siblingCount = pairCounts.get(pairKey) ?? 1;
    const sibPos = pairCursor.get(pairKey) ?? 0;
    pairCursor.set(pairKey, sibPos + 1);
    const isBidirectional = siblingCount > 1;
    const horizLaneOffset = isBidirectional ? (sibPos - (siblingCount - 1) / 2) * horizLaneStep : 0;
    const vertLaneOffset = isBidirectional ? (sibPos - (siblingCount - 1) / 2) * 28 : 0;

    let x1 = 0;
    let y1 = 0;
    let x2 = 0;
    let y2 = 0;
    let cpx = 0;
    let cpy = 0;
    let cp1x: number | undefined;
    let cp1y: number | undefined;
    let cp2x: number | undefined;
    let cp2y: number | undefined;

    const fromH = headers[tr.from];
    const toH = headers[tr.to];
    const fromBox = contentBoxes[tr.from];
    const toBox = contentBoxes[tr.to];
    if (!fromH || !toH || !fromBox || !toBox) {
      continue;
    }

    const isHorizTop =
      (tr.from === 'complex' && tr.to === 'complicated') ||
      (tr.from === 'complicated' && tr.to === 'complex');
    const isHorizBottom =
      (tr.from === 'chaotic' && tr.to === 'clear') || (tr.from === 'clear' && tr.to === 'chaotic');
    const isVertLeft =
      (tr.from === 'complex' && tr.to === 'chaotic') ||
      (tr.from === 'chaotic' && tr.to === 'complex');
    const isVertRight =
      (tr.from === 'complicated' && tr.to === 'clear') ||
      (tr.from === 'clear' && tr.to === 'complicated');

    if (isHorizTop) {
      const leftH = headers.complex.headerBox;
      const rightH = headers.complicated.headerBox;
      const leftEdge = leftH.x + leftH.width + 10;
      const rightEdge = rightH.x - 10;
      const goingRight = tr.from === 'complex';
      if (rightEdge - leftEdge >= 24) {
        const baseY = leftH.y + leftH.height * 0.5 + horizLaneOffset;
        x1 = goingRight ? leftEdge : rightEdge;
        x2 = goingRight ? rightEdge : leftEdge;
        y1 = baseY;
        y2 = baseY;
        cpx = (x1 + x2) / 2;
        const bowSign = isBidirectional ? (sibPos < siblingCount / 2 ? -1 : 1) : -1;
        cpy = baseY + bowSign * (14 + Math.floor(sibPos / 2) * 8);
      } else {
        const baseY = Math.max(10, leftH.y - 10 - sibPos * 12);
        x1 = goingRight ? headers.complex.cx : headers.complicated.cx;
        x2 = goingRight ? headers.complicated.cx : headers.complex.cx;
        y1 = baseY;
        y2 = baseY;
        cpx = (x1 + x2) / 2;
        cpy = Math.max(6, baseY - 12);
      }
    } else if (isHorizBottom) {
      const leftH = headers.chaotic.headerBox;
      const rightH = headers.clear.headerBox;
      const leftEdge = leftH.x + leftH.width + 10;
      const rightEdge = rightH.x - 10;
      const goingRight = tr.from === 'chaotic';
      if (rightEdge - leftEdge >= 24) {
        const baseY = leftH.y + leftH.height * 0.5 + horizLaneOffset;
        x1 = goingRight ? leftEdge : rightEdge;
        x2 = goingRight ? rightEdge : leftEdge;
        y1 = baseY;
        y2 = baseY;
        cpx = (x1 + x2) / 2;
        const bowSign = isBidirectional ? (sibPos < siblingCount / 2 ? -1 : 1) : 1;
        cpy = baseY + bowSign * (14 + Math.floor(sibPos / 2) * 8);
      } else {
        const baseY = Math.max(hh + confusionRy + 14, leftH.y - 10 - sibPos * 12);
        x1 = goingRight ? headers.chaotic.cx : headers.clear.cx;
        x2 = goingRight ? headers.clear.cx : headers.chaotic.cx;
        y1 = baseY;
        y2 = baseY;
        cpx = (x1 + x2) / 2;
        cpy = baseY - 10;
      }
    } else if (isVertLeft) {
      const topBottom = contentBoxes.complex.y + contentBoxes.complex.height + 10;
      const botTop = contentBoxes.chaotic.y - 10;
      const rawBaseX = Math.min(leftColCx, confusionCx - confusionRx - 48) + vertLaneOffset;
      const baseX = Math.max(28, Math.min(confusionCx - confusionRx - 22, rawBaseX));
      const goingDown = tr.from === 'complex';
      x1 = baseX;
      x2 = baseX;
      y1 = goingDown ? topBottom : botTop;
      y2 = goingDown ? botTop : topBottom;
      // Bow outward away from Confusion monotonically by lane order so bidirectional lanes never cross in an X
      const bowOut = isBidirectional ? 6 + (siblingCount - 1 - sibPos) * 10 : 18;
      cpx = Math.max(12, baseX - bowOut);
      cpy = (y1 + y2) / 2;
    } else if (isVertRight) {
      const topBottom = contentBoxes.complicated.y + contentBoxes.complicated.height + 10;
      const botTop = contentBoxes.clear.y - 10;
      const rawBaseX = Math.max(rightColCx, confusionCx + confusionRx + 48) + vertLaneOffset;
      const baseX = Math.min(width - 28, Math.max(confusionCx + confusionRx + 22, rawBaseX));
      const goingDown = tr.from === 'complicated';
      x1 = baseX;
      x2 = baseX;
      y1 = goingDown ? topBottom : botTop;
      y2 = goingDown ? botTop : topBottom;
      const bowOut = isBidirectional ? 6 + sibPos * 10 : 18;
      cpx = Math.min(width - 12, baseX + bowOut);
      cpy = (y1 + y2) / 2;
    } else if (tr.from === 'confusion' || tr.to === 'confusion') {
      const quad = (tr.from === 'confusion' ? tr.to : tr.from) as
        | 'complex'
        | 'complicated'
        | 'chaotic'
        | 'clear';
      const qBox = contentBoxes[quad];
      const isLeft = quad === 'complex' || quad === 'chaotic';
      const isTop = quad === 'complex' || quad === 'complicated';
      const anchorX = isLeft
        ? Math.min(qBox.x + qBox.width - 28, confusionCx - confusionRx - 18)
        : Math.max(qBox.x + 28, confusionCx + confusionRx + 18);
      const anchorY = isTop ? qBox.y + qBox.height + 10 : qBox.y - 10;

      // Exact perimeter point on the Confusion ellipse facing the anchor
      const vx = anchorX - confusionCx;
      const vy = anchorY - confusionCy;
      const theta = Math.atan2(vy / confusionRy, vx / confusionRx);
      const rimX = confusionCx + (confusionRx + 4) * Math.cos(theta);
      const rimY = confusionCy + (confusionRy + 4) * Math.sin(theta);

      if (tr.from === 'confusion') {
        x1 = rimX;
        y1 = rimY;
        x2 = anchorX;
        y2 = anchorY;
      } else {
        x1 = anchorX;
        y1 = anchorY;
        x2 = rimX;
        y2 = rimY;
      }
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      // Canonical normal from ellipse rim toward quadrant anchor so 3+ parallel/bidirectional lanes fan cleanly
      const cdx = anchorX - rimX;
      const cdy = anchorY - rimY;
      const len = Math.hypot(cdx, cdy);
      if (len > 1) {
        const fanOffset = isBidirectional
          ? (sibPos - (siblingCount - 1) / 2) * Math.min(28, Math.max(18, len * 0.24))
          : Math.min(18, len * 0.14);
        cpx = mx + (-cdy / len) * fanOffset;
        cpy = my + (cdx / len) * fanOffset;
      } else {
        cpx = mx;
        cpy = my;
      }
    } else {
      // Diagonal quadrant-to-quadrant transition: cubic Bezier hugging an open outer corner around Confusion
      // (75% corner weight at B(0.5) guarantees clearance even on narrow baseWidth = 360..420)
      const fromTop = tr.from === 'complex' || tr.from === 'complicated';
      const toTop = tr.to === 'complex' || tr.to === 'complicated';
      const topCorridorY =
        Math.max(
          contentBoxes.complex.y + contentBoxes.complex.height,
          contentBoxes.complicated.y + contentBoxes.complicated.height
        ) + 12;
      const botCorridorY = Math.min(contentBoxes.chaotic.y, contentBoxes.clear.y) - 12;

      x1 = fromH.cx;
      y1 = fromTop ? Math.max(fromBox.y + fromBox.height + 10, topCorridorY) : botCorridorY;
      x2 = toH.cx;
      y2 = toTop ? Math.max(toBox.y + toBox.height + 10, topCorridorY) : botCorridorY;

      const isComplexClearAxis =
        (tr.from === 'complex' && tr.to === 'clear') ||
        (tr.from === 'clear' && tr.to === 'complex');
      const leftXBase = Math.max(14, confusionCx - confusionRx - 56);
      const rightXBase = Math.min(width - 14, confusionCx + confusionRx + 56);
      const parallelPush = Math.floor(sibPos / 2) * 32;

      // Complex<->Clear valid outer corners: bottom-left (left flank) & top-right (right flank).
      // Chaotic<->Complicated valid outer corners: bottom-right (right flank) & top-left (left flank).
      // Opposite default flanks keep the two distinct diagonal axes on opposite sides of Confusion.
      const leftCorner: [number, number] = [
        Math.max(14, leftXBase - parallelPush),
        isComplexClearAxis ? botCorridorY : topCorridorY,
      ];
      const rightCorner: [number, number] = [
        Math.min(width - 14, rightXBase + parallelPush),
        isComplexClearAxis ? topCorridorY : botCorridorY,
      ];

      const preferLeft =
        isBidirectional && sibPos % 2 === 1 ? !isComplexClearAxis : isComplexClearAxis;
      const orderedCorners = preferLeft ? [leftCorner, rightCorner] : [rightCorner, leftCorner];

      const candidateControls: [number, number][] = [];
      for (const [baseCx, baseCy] of orderedCorners) {
        const isLeftCorner = baseCx < confusionCx;
        for (const extra of [0, 36, 72, 120]) {
          const pushedX = isLeftCorner
            ? Math.max(14, baseCx - extra)
            : Math.min(width - 14, baseCx + extra);
          candidateControls.push([pushedX, baseCy]);
        }
        candidateControls.push([isLeftCorner ? 14 : width - 14, baseCy]);
      }

      let bestCx = candidateControls[0][0];
      let bestCy = candidateControls[0][1];
      let bestHits = Number.POSITIVE_INFINITY;

      for (const [candidateX, candidateY] of candidateControls) {
        const hits = curveHitsObstacles(
          x1,
          y1,
          candidateX,
          candidateY,
          candidateX,
          candidateY,
          x2,
          y2,
          obstacleGroups,
          confusionCx,
          confusionCy,
          confusionRx,
          confusionRy,
          true,
          input.transitions.length > 60
        );
        if (hits < bestHits) {
          bestHits = hits;
          bestCx = candidateX;
          bestCy = candidateY;
        }
        if (hits === 0) {
          break;
        }
      }
      cp1x = bestCx;
      cp1y = bestCy;
      cp2x = bestCx;
      cp2y = bestCy;
      cpx = bestCx;
      cpy = bestCy;
    }

    // True Bezier midpoint B(0.5): cubic if cp1/cp2 present, else quadratic
    const midX =
      cp1x !== undefined && cp2x !== undefined
        ? 0.125 * x1 + 0.375 * cp1x + 0.375 * cp2x + 0.125 * x2
        : 0.25 * x1 + 0.5 * cpx + 0.25 * x2;
    const midY =
      cp1y !== undefined && cp2y !== undefined
        ? 0.125 * y1 + 0.375 * cp1y + 0.375 * cp2y + 0.125 * y2
        : 0.25 * y1 + 0.5 * cpy + 0.25 * y2;

    const rawLabel = tr.label?.trim();
    const maxArrowLabelW = Math.max(110, Math.min(Math.floor(width * 0.42), width - 32));
    const wrappedLabel = rawLabel
      ? wrapCynefinTextLines(
          rawLabel,
          maxArrowLabelW,
          subtitleFontSize,
          getMeasured(`arrow:${rawLabel}`)
        )
      : null;
    const labelLines = wrappedLabel ? wrappedLabel.lines : [];
    const labelW = wrappedLabel ? Math.ceil(wrappedLabel.maxLineWidth + 12) : 0;
    const labelH = wrappedLabel ? Math.ceil(labelLines.length * subLineH + 6) : 0;

    let labelX = Math.max(labelW / 2 + 6, Math.min(width - labelW / 2 - 6, midX));
    let labelY = Math.max(labelH / 2 + 4, Math.min(height - labelH / 2 - 4, midY));

    if (rawLabel) {
      // Candidate offsets keeping label close to curve midpoint while clearing all boxes & ellipse
      const candidates: [number, number][] = [
        [0, 0],
        [0, -14],
        [0, 14],
        [-22, 0],
        [22, 0],
        [0, -28],
        [0, 28],
        [-36, -14],
        [36, -14],
        [-36, 14],
        [36, 14],
        [0, -40],
        [0, 40],
        [-54, 0],
        [54, 0],
      ];
      let bestPenalty = Number.POSITIVE_INFINITY;
      for (const [ox, oy] of candidates) {
        const cx = Math.max(labelW / 2 + 6, Math.min(width - labelW / 2 - 6, midX + ox));
        const cy = Math.max(labelH / 2 + 4, Math.min(height - labelH / 2 - 4, midY + oy));
        const candidateRect: CynefinRect = {
          x: cx - labelW / 2,
          y: cy - labelH / 2,
          width: labelW,
          height: labelH,
        };
        let penalty = 0;
        for (const grp of obstacleGroups) {
          if (!rectsIntersectPad(candidateRect, grp.bounds, 2)) {
            continue;
          }
          if (input.transitions.length > 60 || grp.rects.length > 100) {
            penalty += rectOverlapArea(candidateRect, grp.bounds, 2);
            continue;
          }
          for (const obs of grp.rects) {
            penalty += rectOverlapArea(candidateRect, obs, 2);
          }
        }
        const labelScanStart = Math.max(0, placedArrowLabels.length - 40);
        for (let p = labelScanStart; p < placedArrowLabels.length; p++) {
          penalty += rectOverlapArea(candidateRect, placedArrowLabels[p], 2) * 2;
        }
        if (rectHitsEllipse(candidateRect, confusionCx, confusionCy, confusionRx, confusionRy, 2)) {
          penalty += 500;
        }
        if (penalty < bestPenalty) {
          bestPenalty = penalty;
          labelX = cx;
          labelY = cy;
        }
        if (penalty === 0) {
          break;
        }
      }
      placedArrowLabels.push({
        x: labelX - labelW / 2,
        y: labelY - labelH / 2,
        width: labelW,
        height: labelH,
      });
      if (labelX + labelW / 2 > maxArrowRight) {
        maxArrowRight = labelX + labelW / 2;
      }
    }

    transitions.push({
      from: tr.from,
      to: tr.to,
      label: rawLabel,
      labelLines,
      labelLineHeight: subLineH,
      x1: Math.round(x1 * 10) / 10,
      y1: Math.round(y1 * 10) / 10,
      cpx: Math.round(cpx * 10) / 10,
      cpy: Math.round(cpy * 10) / 10,
      ...(cp1x !== undefined && cp1y !== undefined && cp2x !== undefined && cp2y !== undefined
        ? {
            cp1x: Math.round(cp1x * 10) / 10,
            cp1y: Math.round(cp1y * 10) / 10,
            cp2x: Math.round(cp2x * 10) / 10,
            cp2y: Math.round(cp2y * 10) / 10,
          }
        : {}),
      x2: Math.round(x2 * 10) / 10,
      y2: Math.round(y2 * 10) / 10,
      labelX: Math.round(labelX * 10) / 10,
      labelY: Math.round(labelY * 10) / 10,
      labelWidth: labelW,
      labelHeight: labelH,
    });
  }

  const totalWidth = Math.max(width + padding * 2, Math.ceil(padding + maxArrowRight + 6));
  const totalHeight = height + padding * 2 + titleHeight;

  return {
    width,
    height,
    padding,
    titleHeight,
    titleLines,
    titleY,
    titleLineHeight,
    totalWidth,
    totalHeight,
    confusionCx,
    confusionCy,
    confusionRx,
    confusionRy,
    domainRects,
    headers,
    badges,
    transitions,
  };
}
