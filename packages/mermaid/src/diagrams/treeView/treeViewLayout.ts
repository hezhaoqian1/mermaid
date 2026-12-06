import type { TreeViewDiagramConfig } from '../../config.type.js';
import type { Node } from './types.js';

export const TREEVIEW_ICON_SIZE = 14;
export const TREEVIEW_ICON_GAP = 4;
export const TREEVIEW_DESC_GAP = 16;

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

const BREAKABLE_ASCII_DELIMITERS = new Set(['-', '/', '_', '?', '&', '=', '.']);

export interface SanitizedTreeViewConfig {
  paddingX: number;
  paddingY: number;
  rowIndent: number;
  lineThickness: number;
  useMaxWidth: boolean;
  useWidth?: number;
}

export interface TreeViewConnectorLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface TreeViewRowLayout {
  node: Node;
  depth: number;
  x: number;
  y: number;
  width: number;
  height: number;
  firstLineRowHeight: number;
  firstLineCenterY: number;
  labelX: number;
  labelWidth: number;
  labelRightEdge: number;
  iconX: number;
  iconY: number;
  showIcon: boolean;
  isHighlighted: boolean;
  highlightRect?: TreeViewHighlightRect;
  descriptionLines: string[];
  descriptionMaxLineWidth: number;
  descriptionLineHeight: number;
}

export interface TreeViewHighlightRect {
  nodeId: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TreeViewComputedLayout {
  rows: TreeViewRowLayout[];
  connectors: TreeViewConnectorLine[];
  highlightRects: Map<number, TreeViewHighlightRect>;
  descriptionX: number;
  contentRightEdge: number;
  paddingX: number;
  edgePad: number;
  totalWidth: number;
  totalHeight: number;
  viewBoxMinX: number;
  viewBoxMinY: number;
  viewBoxWidth: number;
  viewBoxHeight: number;
  lineThickness: number;
  useMaxWidth: boolean;
}

export interface TreeViewLayoutInput {
  root: Node;
  config: Partial<TreeViewDiagramConfig> | undefined;
  fontSizePx: number;
  iconPresenceByNodeId?: ReadonlyMap<number, boolean>;
  measuredLabelWidths?: ReadonlyMap<string, number>;
  measuredDescriptionWidths?: ReadonlyMap<string, number>;
  measuredLabelHeight?: number;
  measuredDescriptionHeight?: number;
}

function safeNonNegative(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function safePositive(value: unknown, fallback: number, min = 1): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min ? value : fallback;
}

/**
 * Parses a CSS font-size value (e.g. `'16px'`, `'1.25rem'`, `20`) into a finite pixel value.
 */
export function parseTreeViewFontSizePx(rawFontSize: unknown, fallback = 16): number {
  if (typeof rawFontSize === 'number') {
    return Number.isFinite(rawFontSize) && rawFontSize >= 8 && rawFontSize <= 72
      ? rawFontSize
      : fallback;
  }
  if (typeof rawFontSize === 'string') {
    const trimmed = rawFontSize.trim();
    const match = /^(\d+(?:\.\d+)?)\s*(px|pt|rem|em)?$/i.exec(trimmed);
    if (match) {
      const numeric = Number.parseFloat(match[1]);
      const unit = (match[2] ?? 'px').toLowerCase();
      let px = numeric;
      if (unit === 'pt') {
        px = numeric * (4 / 3);
      } else if (unit === 'rem' || unit === 'em') {
        px = numeric * 16;
      }
      if (Number.isFinite(px) && px >= 8 && px <= 72) {
        return px;
      }
    }
  }
  return fallback;
}

export function sanitizeTreeViewConfig(
  config: Partial<TreeViewDiagramConfig> | undefined
): SanitizedTreeViewConfig {
  const paddingX = safeNonNegative(config?.paddingX, 5);
  const paddingY = safeNonNegative(config?.paddingY, 5);
  const rowIndent = safePositive(config?.rowIndent, 10, 4);
  const lineThickness = safeNonNegative(config?.lineThickness, 1);
  const useMaxWidth = typeof config?.useMaxWidth === 'boolean' ? config.useMaxWidth : true;
  const rawUseWidth = config?.useWidth;
  const useWidth =
    typeof rawUseWidth === 'number' && Number.isFinite(rawUseWidth) && rawUseWidth > 0
      ? rawUseWidth
      : undefined;

  return {
    paddingX,
    paddingY,
    rowIndent,
    lineThickness,
    useMaxWidth,
    useWidth,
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
  if (
    ch === ' ' ||
    ch === 'i' ||
    ch === 'l' ||
    ch === 'I' ||
    ch === '1' ||
    ch === '/' ||
    ch === '-'
  ) {
    return 0.36;
  }
  if (ch === 'W' || ch === 'M') {
    return 0.94;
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

export function estimateTreeViewTextWidth(text: string, fontSize: number, isBold = false): number {
  if (!text) {
    return 0;
  }
  const safeFont = safePositive(fontSize, 16, 8);
  let units = 0;
  for (const ch of text) {
    units += charVisualUnits(ch);
  }
  const weightScale = isBold ? 1.06 : 1.0;
  return Math.ceil(units * safeFont * weightScale);
}

/**
 * Wraps CJK, mixed Latin, and long URL description strings into balanced lines within `maxWidth`
 * in strictly O(L) time with zero spurious hyphens and CJK punctuation protection.
 */
export function wrapTreeViewDescription(
  rawText: string,
  maxWidth: number,
  fontSize: number,
  measuredSingleLineWidth?: number
): { lines: string[]; maxLineWidth: number } {
  const normalized = rawText.trim();
  if (!normalized) {
    return { lines: [], maxLineWidth: 0 };
  }
  const safeMaxW = safePositive(maxWidth, 420, 120);
  const safeFont = safePositive(fontSize, 16, 8);

  if (/[\n\r]/.test(normalized)) {
    const paragraphs = normalized
      .split(/\r\n|\r|\n/)
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    const allLines: string[] = [];
    let maxParagraphW = 0;
    for (const paragraph of paragraphs) {
      const wrapped = wrapTreeViewDescription(paragraph, safeMaxW, safeFont);
      for (const line of wrapped.lines) {
        allLines.push(line);
      }
      if (wrapped.maxLineWidth > maxParagraphW) {
        maxParagraphW = wrapped.maxLineWidth;
      }
    }
    return { lines: allLines, maxLineWidth: maxParagraphW };
  }

  const text = normalized;

  const estimatedFullW = estimateTreeViewTextWidth(text, safeFont, false);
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

  const estimatedLines = Math.max(2, Math.ceil(actualFullW / safeMaxW));
  const balancedTarget = Math.min(
    safeMaxW,
    Math.max(safeMaxW * 0.74, actualFullW / estimatedLines + safeFont * 1.1)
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
        if (lastSpace > start || (chars[end].codePointAt(0) ?? 0) > 0x7f) {
          break;
        }
      }
      if (end > start && nextW > safeMaxW) {
        break;
      }
      lineW = nextW;
      const cp = chars[end].codePointAt(0) ?? 0;
      if (chars[end] === ' ') {
        lastSpace = end;
      } else if (
        (cp > 0x7f || BREAKABLE_ASCII_DELIMITERS.has(chars[end])) &&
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
      const prevCp = chars[end - 1].codePointAt(0) ?? 0;
      const nextCp = chars[end].codePointAt(0) ?? 0;
      const breaksInsideAsciiWord =
        prevCp <= 0x7f && nextCp <= 0x7f && chars[end - 1] !== ' ' && chars[end] !== ' ';

      if (breaksInsideAsciiWord) {
        if (lastSpace > start && end - lastSpace <= 28) {
          end = lastSpace;
        } else if (lastSafeBreak > start && lastSafeBreak < end) {
          end = lastSafeBreak;
        } else if (lastSpace > start) {
          end = lastSpace;
        }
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

export function treeViewLabelKey(node: Pick<Node, 'name' | 'nodeType'>): string {
  return `${node.nodeType === 'directory' ? 'D' : 'F'}:${node.name}`;
}

function hasHighlightClass(cssClass: string | undefined): boolean {
  if (!cssClass) {
    return false;
  }
  return cssClass.split(/\s+/).includes('highlight');
}

/**
 * Computes the complete TreeView layout iteratively in strictly O(N + L) time:
 * - Zero recursion stack overflow on deeply nested trees (cycle-safe)
 * - Zero root negative-X dangling connector stub
 * - Balanced CJK/URL multi-line description wrapping synced with connector center lines
 * - Uniform right-aligned highlight rectangles (zero staircase drift)
 * - Zero-clip viewBox on all 4 sides
 */
export function computeTreeViewLayout(input: TreeViewLayoutInput): TreeViewComputedLayout {
  const sanitizedConfig = sanitizeTreeViewConfig(input.config);
  const fontSizePx = parseTreeViewFontSizePx(input.fontSizePx, 16);
  const iconOffset = TREEVIEW_ICON_SIZE + TREEVIEW_ICON_GAP;

  const labelLineHeight =
    typeof input.measuredLabelHeight === 'number' &&
    Number.isFinite(input.measuredLabelHeight) &&
    input.measuredLabelHeight >= fontSizePx * 0.8
      ? Math.ceil(input.measuredLabelHeight)
      : Math.ceil(fontSizePx * 1.38);

  const descriptionLineHeight =
    typeof input.measuredDescriptionHeight === 'number' &&
    Number.isFinite(input.measuredDescriptionHeight) &&
    input.measuredDescriptionHeight >= fontSizePx * 0.8
      ? Math.ceil(input.measuredDescriptionHeight)
      : Math.ceil(fontSizePx * 1.42);

  // Iterative pre-order flatten with cycle protection
  interface FlatEntry {
    node: Node;
    depth: number;
    parentFlatIndex: number;
    lastDirectChildFlatIndex: number;
  }

  const flat: FlatEntry[] = [];
  const visited = new Set<Node>();
  const stack: { node: Node; depth: number; parentFlatIndex: number }[] = [
    { node: input.root, depth: 0, parentFlatIndex: -1 },
  ];

  while (stack.length > 0) {
    const current = stack.pop()!;
    if (!current.node || visited.has(current.node)) {
      continue;
    }
    visited.add(current.node);
    const flatIndex = flat.length;
    flat.push({
      node: current.node,
      depth: current.depth,
      parentFlatIndex: current.parentFlatIndex,
      lastDirectChildFlatIndex: -1,
    });
    if (current.parentFlatIndex >= 0) {
      flat[current.parentFlatIndex].lastDirectChildFlatIndex = flatIndex;
    }
    const children = Array.isArray(current.node.children) ? current.node.children : [];
    for (let i = children.length - 1; i >= 0; i--) {
      stack.push({ node: children[i], depth: current.depth + 1, parentFlatIndex: flatIndex });
    }
  }

  // Pass 1: Measure labels & find global description column X iteratively (no Math.max spread)
  const labelMetrics: {
    indent: number;
    showIcon: boolean;
    labelX: number;
    labelWidth: number;
    labelRightEdge: number;
    nodeWidth: number;
  }[] = [];

  let maxLabelRight = 0;
  let hasAnyDescription = false;

  for (const entry of flat) {
    const { node, depth } = entry;
    const indent = depth * (sanitizedConfig.rowIndent + sanitizedConfig.paddingX);
    const showIcon = input.iconPresenceByNodeId?.get(node.id) ?? false;
    const measuredW = input.measuredLabelWidths?.get(treeViewLabelKey(node));
    const labelWidth =
      typeof measuredW === 'number' &&
      Number.isFinite(measuredW) &&
      measuredW >= 0 &&
      (measuredW > 0 || node.name.length === 0)
        ? Math.ceil(measuredW)
        : estimateTreeViewTextWidth(node.name, fontSizePx, node.nodeType === 'directory');
    const labelX = indent + sanitizedConfig.paddingX + (showIcon ? iconOffset : 0);
    const labelRightEdge = labelX + labelWidth;
    const nodeWidth = labelWidth + sanitizedConfig.paddingX * 2 + (showIcon ? iconOffset : 0);

    if (labelRightEdge > maxLabelRight) {
      maxLabelRight = labelRightEdge;
    }
    if (node.description && node.description.trim().length > 0) {
      hasAnyDescription = true;
    }
    labelMetrics.push({
      indent,
      showIcon,
      labelX,
      labelWidth,
      labelRightEdge,
      nodeWidth,
    });
  }

  const descriptionX = hasAnyDescription ? maxLabelRight + TREEVIEW_DESC_GAP : 0;
  const defaultMaxDescriptionWidth = Math.max(380, Math.round(fontSizePx * 26));
  const maxDescriptionWidth =
    sanitizedConfig.useWidth !== undefined
      ? Math.max(
          180,
          Math.floor(sanitizedConfig.useWidth - descriptionX - sanitizedConfig.paddingX - 16)
        )
      : defaultMaxDescriptionWidth;

  // Pass 2: Wrap descriptions and compute row heights + exact first-line center lines
  const firstLineHeight = Math.max(TREEVIEW_ICON_SIZE, labelLineHeight, descriptionLineHeight);
  const firstLineRowHeight = firstLineHeight + sanitizedConfig.paddingY * 2;
  const rows: TreeViewRowLayout[] = [];
  let currentY = 0;
  let contentRightEdge = 0;
  let hasAnyHighlight = false;

  for (const [i, { node, depth }] of flat.entries()) {
    const labelMetric = labelMetrics[i];
    const isHighlighted = hasHighlightClass(node.cssClass);
    if (isHighlighted) {
      hasAnyHighlight = true;
    }

    let descriptionLines: string[] = [];
    let descriptionMaxLineWidth = 0;
    const rawDescription = node.description?.trim();
    if (rawDescription) {
      const measuredDescriptionW = input.measuredDescriptionWidths?.get(rawDescription);
      const wrapped = wrapTreeViewDescription(
        rawDescription,
        maxDescriptionWidth,
        fontSizePx,
        measuredDescriptionW
      );
      descriptionLines = wrapped.lines;
      descriptionMaxLineWidth = wrapped.maxLineWidth;
    }

    const descriptionBlockHeight =
      descriptionLines.length > 1
        ? firstLineRowHeight + (descriptionLines.length - 1) * descriptionLineHeight
        : firstLineRowHeight;
    const rowHeight = Math.max(firstLineRowHeight, descriptionBlockHeight);
    const firstLineCenterY = currentY + firstLineRowHeight / 2;

    const row: TreeViewRowLayout = {
      node,
      depth,
      x: labelMetric.indent,
      y: currentY,
      width: labelMetric.nodeWidth,
      height: rowHeight,
      firstLineRowHeight,
      firstLineCenterY,
      labelX: labelMetric.labelX,
      labelWidth: labelMetric.labelWidth,
      labelRightEdge: labelMetric.labelRightEdge,
      iconX: labelMetric.indent + sanitizedConfig.paddingX,
      iconY: firstLineCenterY - TREEVIEW_ICON_SIZE / 2,
      showIcon: labelMetric.showIcon,
      isHighlighted,
      descriptionLines,
      descriptionMaxLineWidth,
      descriptionLineHeight,
    };
    rows.push(row);

    node.BBox = {
      x: row.x,
      y: row.y,
      width: row.width,
      height: row.height,
    };

    const rowRight =
      descriptionLines.length > 0
        ? Math.max(
            row.x + row.width,
            descriptionX + descriptionMaxLineWidth + sanitizedConfig.paddingX
          )
        : row.x + row.width;
    if (rowRight > contentRightEdge) {
      contentRightEdge = rowRight;
    }

    currentY += rowHeight;
  }

  // Pass 3: Connectors (no root negative-X stub; vertical trunks align with firstLineCenterY)
  const connectors: TreeViewConnectorLine[] = [];
  for (const [i, entry] of flat.entries()) {
    const row = rows[i];

    // Incoming horizontal branch connector ONLY for non-root nodes (depth > 0)
    if (entry.depth > 0) {
      connectors.push({
        x1: row.x - sanitizedConfig.rowIndent,
        y1: row.firstLineCenterY,
        x2: row.x,
        y2: row.firstLineCenterY,
      });
    }

    // Outgoing vertical trunk down to the last direct child's firstLineCenterY
    if (entry.lastDirectChildFlatIndex >= 0) {
      const lastChild = rows[entry.lastDirectChildFlatIndex];
      const trunkX = row.x + sanitizedConfig.paddingX;
      // If a highlighted parent wrapped onto multiple lines, start trunk at the bottom of its highlight box
      // so the trunk never slashes across the highlight rect's bottom stroke.
      const trunkStartY = row.isHighlighted ? row.y + row.height : row.y + row.firstLineRowHeight;
      const trunkEndY = lastChild.firstLineCenterY + sanitizedConfig.lineThickness / 2;
      if (trunkEndY > trunkStartY) {
        connectors.push({
          x1: trunkX,
          y1: trunkStartY,
          x2: trunkX,
          y2: trunkEndY,
        });
      }
    }
  }

  // Pass 4: Uniform right-aligned highlight rects (zero staircase drift!)
  const highlightRects = new Map<number, TreeViewHighlightRect>();
  const uniformHighlightRight = hasAnyHighlight
    ? Math.ceil(contentRightEdge + 8)
    : contentRightEdge;
  if (hasAnyHighlight) {
    for (const row of rows) {
      if (!row.isHighlighted) {
        continue;
      }
      const rect: TreeViewHighlightRect = {
        nodeId: row.node.id,
        x: row.x,
        y: row.y + 1,
        width: Math.max(row.width, uniformHighlightRight - row.x),
        height: Math.max(2, row.height - 2),
      };
      row.highlightRect = rect;
      highlightRects.set(row.node.id, rect);
    }
  }

  // Pass 5: Exact zero-clip viewBox accounting for lineThickness & highlight 1px border stroke on all 4 sides
  const halfStroke = sanitizedConfig.lineThickness / 2;
  const edgePad = Math.max(1, Math.ceil(halfStroke));
  const viewBoxMinX = -edgePad;
  const viewBoxMinY = 0;
  const rightMostContent = hasAnyHighlight
    ? uniformHighlightRight + 1
    : Math.ceil(contentRightEdge);
  const viewBoxWidth = Math.max(1, rightMostContent + edgePad - viewBoxMinX);
  const totalHeight = Math.max(1, currentY);
  const viewBoxHeight = Math.ceil(totalHeight + Math.max(2, halfStroke));

  return {
    rows,
    connectors,
    highlightRects,
    descriptionX,
    contentRightEdge,
    paddingX: sanitizedConfig.paddingX,
    edgePad,
    totalWidth: viewBoxWidth,
    totalHeight: viewBoxHeight,
    viewBoxMinX,
    viewBoxMinY,
    viewBoxWidth,
    viewBoxHeight,
    lineThickness: sanitizedConfig.lineThickness,
    useMaxWidth: sanitizedConfig.useMaxWidth,
  };
}
