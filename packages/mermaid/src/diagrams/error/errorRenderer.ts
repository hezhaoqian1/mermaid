import type { Diagram } from '../../Diagram.js';
import { getConfig } from '../../diagram-api/diagramAPI.js';
import type { SVG, SVGGroup } from '../../diagram-api/types.js';
import { getVisualColumnWidth } from '../../errorDiagnostics.js';
import type { MermaidErrorDiagnostic } from '../../errorDiagnostics.js';
import { log } from '../../logger.js';
import { selectSvgElement } from '../../rendering-util/selectSvgElement.js';
import { configureSvgSize } from '../../setupGraphViewbox.js';

const MAX_LINES = 4;
const MAX_LINE_LENGTH = 75;
const DIAGNOSTIC_MAX_VISUAL_WIDTH = 74;
const DIAGNOSTIC_PROSE_MAX_VISUAL_WIDTH = 92;
const DIAGNOSTIC_SNIPPET_MAX_WIDTH = 66;
const DIAGNOSTIC_SUGGESTION_MAX_WIDTH = 68;
const DIAGNOSTIC_MAX_SECTION_LINES = 4;
const DIAGNOSTIC_MAX_HINT_LINES = 8;
const DIAGNOSTIC_MAX_SUGGESTION_LINES = 2;
const DIAGNOSTIC_X = 140;
const DIAGNOSTIC_LINE_STEP = 60;
const MONOSPACE_FONT_FAMILY =
  "Consolas, 'NSimSun', 'SimSun', 'MS Gothic', 'Courier New', monospace";

const isXmlControlCode = (code: number): boolean =>
  (code >= 0x00 && code <= 0x08) ||
  code === 0x0b ||
  code === 0x0c ||
  (code >= 0x0e && code <= 0x1f) ||
  code === 0xfffe ||
  code === 0xffff;

const sanitizeSvgText = (text: string): string => {
  let out = '';
  let lastClean = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 0x09) {
      out += text.slice(lastClean, i) + ' ';
      lastClean = i + 1;
    } else if (isXmlControlCode(code)) {
      out += text.slice(lastClean, i);
      lastClean = i + 1;
    }
  }
  return lastClean === 0 ? text : out + text.slice(lastClean);
};

const condenseJisonExpectingSummary = (summary: string): string => {
  const prefixMatch = /^expecting\s+/i.exec(summary);
  if (!prefixMatch) {
    return summary;
  }
  const gotIdx = summary.lastIndexOf(', got ');
  if (gotIdx === -1) {
    return summary;
  }
  const expectingPart = summary.slice(prefixMatch[0].length, gotIdx);
  const gotPart = summary.slice(gotIdx + ', got '.length).trim();
  const tokens: string[] = [];
  let idx = 0;
  while (idx < expectingPart.length) {
    if (expectingPart[idx] !== "'") {
      return summary;
    }
    let end = idx + 1;
    while (end < expectingPart.length) {
      if (
        expectingPart[end] === "'" &&
        (end + 1 >= expectingPart.length || expectingPart.startsWith(', ', end + 1))
      ) {
        break;
      }
      end++;
    }
    if (end >= expectingPart.length) {
      return summary;
    }
    tokens.push(expectingPart.slice(idx, end + 1));
    idx = end + 1;
    if (expectingPart.startsWith(', ', idx)) {
      idx += 2;
    }
  }
  if (tokens.length > 4) {
    return `Expecting ${tokens.slice(0, 3).join(', ')}, ..., got ${gotPart}`;
  }
  return summary;
};

const extractConciseErrorSummary = (message: string): string => {
  const cleaned = sanitizeSvgText(message).trim();
  if (!/[\n\r]/.test(cleaned)) {
    return condenseJisonExpectingSummary(cleaned);
  }
  const lines = cleaned
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const last = lines.at(-1) ?? '';
  if (/^(?:expecting|unexpected)\b/i.test(last)) {
    return condenseJisonExpectingSummary(last);
  }
  return condenseJisonExpectingSummary(lines[0] ?? cleaned);
};

const isAsciiSpaceOrControl = (code: number): boolean =>
  code === 0x20 ||
  code === 0x09 ||
  code === 0x0a ||
  code === 0x0d ||
  code === 0x0b ||
  code === 0x0c;

/**
 * Wraps diagnostic prose using CJK visual column widths so neither Latin nor CJK hints
 * overflow the SVG viewBox while keeping words intact across line breaks.
 * Short-circuits as soon as `maxLines + 1` lines are accumulated (strictly bounded on huge strings).
 */
const wrapDiagnosticText = (
  text: string,
  maxWidth = DIAGNOSTIC_MAX_VISUAL_WIDTH,
  maxLines = DIAGNOSTIC_MAX_SECTION_LINES
): string[] => {
  const safeText = sanitizeSvgText(text);
  const lines: string[] = [];
  let current = '';
  let currentWidth = 0;

  const pushWrappedToken = (token: string): boolean => {
    const tokenWidth = getVisualColumnWidth(token);
    if (tokenWidth <= maxWidth) {
      if (current === '') {
        current = token;
        currentWidth = tokenWidth;
      } else if (currentWidth + 1 + tokenWidth <= maxWidth) {
        current = `${current} ${token}`;
        currentWidth += 1 + tokenWidth;
      } else {
        lines.push(current);
        current = token;
        currentWidth = tokenWidth;
        if (lines.length > maxLines) {
          return true;
        }
      }
      return false;
    }

    // Token itself exceeds maxWidth (e.g. long CJK run or URL): wrap on code points
    for (const ch of token) {
      const chWidth = getVisualColumnWidth(ch);
      if (current !== '' && currentWidth + chWidth > maxWidth) {
        lines.push(current);
        current = ch;
        currentWidth = chWidth;
        if (lines.length > maxLines) {
          return true;
        }
      } else {
        current += ch;
        currentWidth += chWidth;
      }
    }
    return false;
  };

  const len = safeText.length;
  let pos = 0;
  let overflowed = false;
  while (pos < len) {
    while (pos < len && isAsciiSpaceOrControl(safeText.charCodeAt(pos))) {
      pos++;
    }
    if (pos >= len) {
      break;
    }
    const tokenStart = pos;
    while (pos < len && !isAsciiSpaceOrControl(safeText.charCodeAt(pos))) {
      pos++;
    }
    if (pushWrappedToken(safeText.slice(tokenStart, pos))) {
      overflowed = true;
      break;
    }
  }
  if (!overflowed && current) {
    lines.push(current);
  }

  if (lines.length > maxLines) {
    lines.length = maxLines;
    let last = lines[maxLines - 1] ?? '';
    while (last.length > 0 && getVisualColumnWidth(`${last}...`) > maxWidth) {
      const chars = [...last];
      chars.pop();
      last = chars.join('');
    }
    lines[maxLines - 1] = `${last}...`;
  }
  return lines;
};

/**
 * Windows a long source line around `visualColumn` so the offending token and `^` caret
 * stay visible inside the SVG snippet box without horizontal clipping.
 */
const windowSourceSnippet = (
  sourceLine: string,
  visualColumn: number,
  maxWidth = DIAGNOSTIC_SNIPPET_MAX_WIDTH
): { snippet: string; caretVisualColumn: number } => {
  const safeLine = sanitizeSvgText(sourceLine);
  const totalWidth = getVisualColumnWidth(safeLine);
  if (totalWidth <= maxWidth) {
    return { snippet: safeLine, caretVisualColumn: Math.max(1, visualColumn) };
  }

  const targetCol = Math.max(1, Math.min(visualColumn, totalWidth + 1));
  const desiredLeftWidth = Math.max(0, targetCol - Math.floor(maxWidth / 2));
  const stopWidth = desiredLeftWidth + maxWidth + 4;

  const chars: string[] = [];
  const prefixWidths: number[] = [0];
  let reachedEnd = true;
  for (const ch of safeLine) {
    const nextWidth = prefixWidths[prefixWidths.length - 1] + getVisualColumnWidth(ch);
    chars.push(ch);
    prefixWidths.push(nextWidth);
    if (nextWidth > stopWidth) {
      reachedEnd = false;
      break;
    }
  }

  let startIdx = 0;
  while (startIdx < chars.length && prefixWidths[startIdx] < desiredLeftWidth) {
    startIdx++;
  }
  const hasLeftEllipsis = startIdx > 0;
  const leftReserve = hasLeftEllipsis ? 3 : 0;

  let endIdx = startIdx;
  while (
    endIdx < chars.length &&
    leftReserve + (prefixWidths[endIdx + 1] - prefixWidths[startIdx]) <= maxWidth - 3
  ) {
    endIdx++;
  }
  const hasRightEllipsis = !reachedEnd || endIdx < chars.length;

  const snippet =
    (hasLeftEllipsis ? '...' : '') +
    chars.slice(startIdx, endIdx).join('') +
    (hasRightEllipsis ? '...' : '');
  const caretVisualColumn = Math.max(1, targetCol - prefixWidths[startIdx] + leftReserve);
  return { snippet, caretVisualColumn };
};

/**
 * Wraps an error message into a few centered lines for the error diagram.
 *
 * Whitespace is normalized, words longer than a line are hard-wrapped, and a
 * message that does not fit is capped at {@link MAX_LINES} lines with a
 * trailing ellipsis. Short-circuits immediately once `MAX_LINES + 1` lines are built.
 *
 * @param message - The error message to wrap.
 * @returns The wrapped lines, or an empty array for an empty message.
 */
export const wrapErrorMessage = (message: string): string[] => {
  const safeMessage = sanitizeSvgText(message);
  const lines: string[] = [];
  let current = '';
  let currentWidth = 0;

  const pushWord = (word: string, wordWidth: number): boolean => {
    if (current === '') {
      current = word;
      currentWidth = wordWidth;
      return false;
    }
    if (currentWidth + 1 + wordWidth <= MAX_LINE_LENGTH) {
      current = `${current} ${word}`;
      currentWidth += 1 + wordWidth;
      return false;
    }
    lines.push(current);
    current = word;
    currentWidth = wordWidth;
    return lines.length > MAX_LINES;
  };

  const len = safeMessage.length;
  let pos = 0;
  let overflowed = false;
  while (pos < len && !overflowed) {
    while (pos < len && /\s/.test(safeMessage.charAt(pos))) {
      pos++;
    }
    if (pos >= len) {
      break;
    }
    const tokenStart = pos;
    while (pos < len && !/\s/.test(safeMessage.charAt(pos))) {
      pos++;
    }
    const token = safeMessage.slice(tokenStart, pos);
    const tokenWidth = getVisualColumnWidth(token);
    if (tokenWidth <= MAX_LINE_LENGTH) {
      if (pushWord(token, tokenWidth)) {
        overflowed = true;
        break;
      }
      continue;
    }
    let chunk = '';
    let chunkWidth = 0;
    for (const ch of token) {
      const chWidth = getVisualColumnWidth(ch);
      if (chunk !== '' && chunkWidth + chWidth > MAX_LINE_LENGTH) {
        if (pushWord(chunk, chunkWidth)) {
          overflowed = true;
          break;
        }
        chunk = ch;
        chunkWidth = chWidth;
      } else {
        chunk += ch;
        chunkWidth += chWidth;
      }
    }
    if (!overflowed && chunk && pushWord(chunk, chunkWidth)) {
      overflowed = true;
      break;
    }
  }
  if (!overflowed && current) {
    lines.push(current);
  }

  if (lines.length > MAX_LINES) {
    lines.length = MAX_LINES;
    const lastLine = lines[MAX_LINES - 1] ?? '';
    const maxTruncatedWidth = MAX_LINE_LENGTH - 3;
    let truncated = '';
    let width = 0;
    for (const ch of lastLine) {
      const chWidth = getVisualColumnWidth(ch);
      if (width + chWidth > maxTruncatedWidth) {
        break;
      }
      truncated += ch;
      width += chWidth;
    }
    lines[MAX_LINES - 1] = `${truncated}...`;
  }
  return lines;
};

interface RenderedHintLine {
  text: string;
  monospace: boolean;
}

/**
 * Splits a diagnostic hint on explicit `\n` boundaries before wrapping each logical line
 * so multi-line lists (e.g. one full-width punctuation issue per line) stay cleanly aligned.
 */
const wrapMultiLineHint = (hint: string): RenderedHintLine[] => {
  const safeHint = sanitizeSvgText(hint);
  const rawLines = safeHint.split('\n');
  const result: RenderedHintLine[] = [];

  for (const [idx, logicalLine] of rawLines.entries()) {
    if (result.length >= DIAGNOSTIC_MAX_HINT_LINES) {
      break;
    }
    const prefixed = idx === 0 ? `Hint: ${logicalLine}` : logicalLine;
    const rawIndent = /^ */.exec(prefixed)?.[0] ?? '';
    const body = prefixed.slice(rawIndent.length);
    if (!body.trim()) {
      continue;
    }
    const indent = ' '.repeat(Math.min(rawIndent.length, 8));
    const monospace = rawIndent.length > 0;
    const lineMaxWidth = monospace
      ? DIAGNOSTIC_MAX_VISUAL_WIDTH
      : DIAGNOSTIC_PROSE_MAX_VISUAL_WIDTH;
    const availableWidth = Math.max(20, lineMaxWidth - indent.length);
    const remaining = DIAGNOSTIC_MAX_HINT_LINES - result.length;
    const wrapped = wrapDiagnosticText(body, availableWidth, remaining);
    for (const part of wrapped) {
      result.push({ text: `${indent}${part}`, monospace });
    }
  }
  return result;
};

/**
 * Wraps a ready-to-copy suggestion line preserving exact spacing and indentation.
 */
const wrapSuggestionLines = (suggestion: string): string[] => {
  const safe = sanitizeSvgText(suggestion).replace(/[\n\r]+/g, ' ');
  if (!safe.trim()) {
    return [];
  }
  if (getVisualColumnWidth(safe) <= DIAGNOSTIC_SUGGESTION_MAX_WIDTH) {
    return [safe];
  }
  const lines: string[] = [];
  let current = '';
  let currentWidth = 0;
  for (const ch of safe) {
    const chWidth = getVisualColumnWidth(ch);
    if (current !== '' && currentWidth + chWidth > DIAGNOSTIC_SUGGESTION_MAX_WIDTH) {
      lines.push(current);
      if (lines.length >= DIAGNOSTIC_MAX_SUGGESTION_LINES) {
        let last = lines[DIAGNOSTIC_MAX_SUGGESTION_LINES - 1] ?? '';
        while (
          last.length > 0 &&
          getVisualColumnWidth(`${last}...`) > DIAGNOSTIC_SUGGESTION_MAX_WIDTH
        ) {
          const chars = [...last];
          chars.pop();
          last = chars.join('');
        }
        lines[DIAGNOSTIC_MAX_SUGGESTION_LINES - 1] = `${last}...`;
        return lines;
      }
      current = ch;
      currentWidth = chWidth;
    } else {
      current += ch;
      currentWidth += chWidth;
    }
  }
  if (current) {
    lines.push(current);
  }
  return lines;
};

const isDarkTheme = (): boolean => {
  const config = getConfig();
  return Boolean(
    config.darkMode ||
      config.themeVariables?.darkMode ||
      (typeof config.theme === 'string' && config.theme.toLowerCase().includes('dark'))
  );
};

const drawDiagnosticDetails = (
  g: SVGGroup,
  diagnostic: MermaidErrorDiagnostic,
  fallbackMessage: string
): number => {
  const dark = isDarkTheme();
  const hintColor = dark ? '#93c5fd' : '#1d4ed8';
  const tryLabelColor = dark ? '#4ade80' : '#15803d';
  const summarySource = extractConciseErrorSummary(diagnostic.message || fallbackMessage);
  const summaryPrefix = `Line ${diagnostic.line}, Col ${diagnostic.column}`;
  const summaryText = summarySource ? `${summaryPrefix}: ${summarySource}` : summaryPrefix;
  const summaryLines = wrapDiagnosticText(summaryText, DIAGNOSTIC_PROSE_MAX_VISUAL_WIDTH, 2);

  let curY = 580;
  for (const line of summaryLines) {
    g.append('text')
      .attr('class', 'error-text')
      .attr('x', DIAGNOSTIC_X)
      .attr('y', curY)
      .attr('font-size', '44px')
      .attr('font-weight', '600')
      .style('text-anchor', 'start')
      .text(line);
    curY += DIAGNOSTIC_LINE_STEP;
  }

  if (diagnostic.sourceLine.length > 0) {
    curY += 20;
    const { snippet, caretVisualColumn } = windowSourceSnippet(
      diagnostic.sourceLine,
      diagnostic.visualColumn
    );
    const lineNumText = String(diagnostic.line).padStart(3, ' ');
    const linePrefix = `${lineNumText} | `;
    const gutterPrefix = `${' '.repeat(lineNumText.length)} | `;
    const pointerPad = ' '.repeat(Math.max(0, caretVisualColumn - 1));

    g.append('rect')
      .attr('x', DIAGNOSTIC_X - 30)
      .attr('y', curY - 46)
      .attr('width', 2192)
      .attr('height', 142)
      .attr('rx', 14)
      .attr('fill', '#f8fafc')
      .attr('stroke', '#cbd5e1')
      .attr('stroke-width', 3);

    g.append('text')
      .attr('class', 'error-text')
      .attr('x', DIAGNOSTIC_X)
      .attr('y', curY + 8)
      .attr('font-size', '44px')
      .attr('font-family', MONOSPACE_FONT_FAMILY)
      .attr('xml:space', 'preserve')
      .style('text-anchor', 'start')
      .style('white-space', 'pre')
      .style('fill', '#0f172a')
      .style('stroke', 'none')
      .text(`${linePrefix}${snippet}`);

    g.append('text')
      .attr('class', 'error-text')
      .attr('x', DIAGNOSTIC_X)
      .attr('y', curY + 66)
      .attr('font-size', '44px')
      .attr('font-family', MONOSPACE_FONT_FAMILY)
      .attr('font-weight', '700')
      .attr('xml:space', 'preserve')
      .style('text-anchor', 'start')
      .style('white-space', 'pre')
      .style('fill', '#b91c1c')
      .style('stroke', 'none')
      .text(`${gutterPrefix}${pointerPad}^`);

    curY += 156;
  }

  if (diagnostic.hint) {
    const hintLines = wrapMultiLineHint(diagnostic.hint);
    for (const line of hintLines) {
      const textEl = g
        .append('text')
        .attr('class', 'error-text')
        .attr('x', DIAGNOSTIC_X)
        .attr('y', curY)
        .attr('font-size', '42px')
        .attr('xml:space', 'preserve')
        .style('text-anchor', 'start')
        .style('white-space', 'pre')
        .style('fill', hintColor)
        .style('stroke', 'none')
        .text(line.text);
      if (line.monospace) {
        textEl.attr('font-family', MONOSPACE_FONT_FAMILY);
      }
      curY += 58;
    }
  }

  if (diagnostic.suggestion) {
    const suggestionLines = wrapSuggestionLines(diagnostic.suggestion);
    if (suggestionLines.length > 0) {
      curY += 16;
      g.append('text')
        .attr('class', 'error-text')
        .attr('x', DIAGNOSTIC_X)
        .attr('y', curY)
        .attr('font-size', '42px')
        .attr('font-weight', '600')
        .style('text-anchor', 'start')
        .style('fill', tryLabelColor)
        .style('stroke', 'none')
        .text('Try:');
      curY += 24;

      const boxHeight = 32 + suggestionLines.length * 56;
      g.append('rect')
        .attr('x', DIAGNOSTIC_X - 30)
        .attr('y', curY)
        .attr('width', 2192)
        .attr('height', boxHeight)
        .attr('rx', 14)
        .attr('fill', '#f0fdf4')
        .attr('stroke', '#86efac')
        .attr('stroke-width', 3);

      for (const [idx, line] of suggestionLines.entries()) {
        g.append('text')
          .attr('class', 'error-text')
          .attr('x', DIAGNOSTIC_X)
          .attr('y', curY + 56 + idx * 56)
          .attr('font-size', '44px')
          .attr('font-family', MONOSPACE_FONT_FAMILY)
          .attr('xml:space', 'preserve')
          .style('text-anchor', 'start')
          .style('white-space', 'pre')
          .style('fill', '#166534')
          .style('stroke', 'none')
          .text(line);
      }

      curY += boxHeight + 20;
    }
  }

  return Math.max(560, curY + 48);
};

/**
 * Draws an info picture in the tag with id: id based on the graph definition in text.
 *
 * When the diagram carries a structured diagnostic (or fallback error message) set on
 * the error db by `mermaidAPI.render`, it is drawn below the headline so that hosts
 * which only show the SVG also see the exact location, source line, caret, and hint.
 *
 * @param _text - Mermaid graph definition.
 * @param id - The text for the error
 * @param version - The version
 * @param diag - The error diagram, used to read the error message/diagnostic
 */
export const draw = (_text: string, id: string, version: string, diag?: Diagram) => {
  log.debug('rendering svg for syntax error\n');
  const svg: SVG = selectSvgElement(id);
  const g: SVGGroup = svg.append('g');

  const diagnostic = diag?.db.getErrorDiagnostic?.();
  const rawMessage = diag?.db.getErrorMessage?.() ?? '';
  const messageLines = diagnostic ? [] : wrapErrorMessage(rawMessage);
  let height = messageLines.length > 0 ? 500 + messageLines.length * 56 : 512;

  g.append('path')
    .attr('class', 'error-icon')
    .attr(
      'd',
      'm411.313,123.313c6.25-6.25 6.25-16.375 0-22.625s-16.375-6.25-22.625,0l-32,32-9.375,9.375-20.688-20.688c-12.484-12.5-32.766-12.5-45.25,0l-16,16c-1.261,1.261-2.304,2.648-3.31,4.051-21.739-8.561-45.324-13.426-70.065-13.426-105.867,0-192,86.133-192,192s86.133,192 192,192 192-86.133 192-192c0-24.741-4.864-48.327-13.426-70.065 1.402-1.007 2.79-2.049 4.051-3.31l16-16c12.5-12.492 12.5-32.758 0-45.25l-20.688-20.688 9.375-9.375 32.001-31.999zm-219.313,100.687c-52.938,0-96,43.063-96,96 0,8.836-7.164,16-16,16s-16-7.164-16-16c0-70.578 57.422-128 128-128 8.836,0 16,7.164 16,16s-7.164,16-16,16z'
    );

  g.append('path')
    .attr('class', 'error-icon')
    .attr(
      'd',
      'm459.02,148.98c-6.25-6.25-16.375-6.25-22.625,0s-6.25,16.375 0,22.625l16,16c3.125,3.125 7.219,4.688 11.313,4.688 4.094,0 8.188-1.563 11.313-4.688 6.25-6.25 6.25-16.375 0-22.625l-16.001-16z'
    );

  g.append('path')
    .attr('class', 'error-icon')
    .attr(
      'd',
      'm340.395,75.605c3.125,3.125 7.219,4.688 11.313,4.688 4.094,0 8.188-1.563 11.313-4.688 6.25-6.25 6.25-16.375 0-22.625l-16-16c-6.25-6.25-16.375-6.25-22.625,0s-6.25,16.375 0,22.625l15.999,16z'
    );

  g.append('path')
    .attr('class', 'error-icon')
    .attr(
      'd',
      'm400,64c8.844,0 16-7.164 16-16v-32c0-8.836-7.156-16-16-16-8.844,0-16,7.164-16,16v32c0,8.836 7.156,16 16,16z'
    );

  g.append('path')
    .attr('class', 'error-icon')
    .attr(
      'd',
      'm496,96.586h-32c-8.844,0-16,7.164-16,16 0,8.836 7.156,16 16,16h32c8.844,0 16-7.164 16-16 0-8.836-7.156-16-16-16z'
    );

  g.append('path')
    .attr('class', 'error-icon')
    .attr(
      'd',
      'm436.98,75.605c3.125,3.125 7.219,4.688 11.313,4.688 4.094,0 8.188-1.563 11.313-4.688l32-32c6.25-6.25 6.25-16.375 0-22.625s-16.375-6.25-22.625,0l-32,32c-6.251,6.25-6.251,16.375-0.001,22.625z'
    );

  g.append('text') // text label for the x axis
    .attr('class', 'error-text')
    .attr('x', 1440)
    .attr('y', 250)
    .attr('font-size', '150px')
    .style('text-anchor', 'middle')
    .text('Syntax error in text');
  g.append('text') // text label for the x axis
    .attr('class', 'error-text')
    .attr('x', 1250)
    .attr('y', 400)
    .attr('font-size', '100px')
    .style('text-anchor', 'middle')
    .text(`mermaid version ${version}`);

  if (diagnostic) {
    height = drawDiagnosticDetails(g, diagnostic, rawMessage);
    svg.attr('viewBox', `0 0 2412 ${height}`);
    configureSvgSize(svg, 100, Math.max(height, 920), true);
    return;
  }

  svg.attr('viewBox', `0 0 2412 ${height}`);
  configureSvgSize(svg, 100, height, true);

  messageLines.forEach((line, index) => {
    g.append('text')
      .attr('class', 'error-text')
      .attr('x', 1440)
      .attr('y', 510 + index * 56)
      .attr('font-size', '42px')
      .style('text-anchor', 'middle')
      .text(line);
  });
};

export const renderer = { draw };

export default renderer;
