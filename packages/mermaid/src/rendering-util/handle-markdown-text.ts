import type { MarkedToken, Token } from 'marked';
import { marked } from 'marked';
import { dedent } from 'ts-dedent';
import type { MarkdownLine, MarkdownWord, MarkdownWordType } from './types.js';
import type { MermaidConfig } from '../config.type.js';
import { log } from '../logger.js';

// CJK scripts (including Extension B-G surrogate-pair Han characters), Hiragana, Katakana,
// Hangul, CJK punctuation/full-width forms, and emoji.
const BREAKABLE_SCRIPT_RE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u2E80-\u2FFF\u3000-\u303F\uFE30-\uFE6F\uFF00-\uFFEF]|\p{Extended_Pictographic}/u;

const COMBINING_MARK_RE = /\p{Mark}/u;
const SPACE_SEPARATOR_RE = /[\t \u3000]+/;
const LEADING_SPACE_RE = /^[\t \u3000]/;
const TRAILING_SPACE_RE = /[\t \u3000]$/;

/**
 * Closing and trailing punctuation that should stay attached to the preceding unit
 * rather than starting a wrapped line orphaned.
 */
export const PROHIBITED_LINE_START_CHARS = new Set([
  '。',
  '，',
  '、',
  '；',
  '：',
  '！',
  '？',
  '）',
  '》',
  '】',
  '」',
  '』',
  '〉',
  '〕',
  '〗',
  '〙',
  '〛',
  '”',
  '’',
  '…',
  '—',
  '·',
  '.',
  ',',
  ';',
  ':',
  '!',
  '?',
  ')',
  ']',
  '}',
]);

/**
 * Opening punctuation that should stay attached to the following unit
 * rather than being stranded at the end of a wrapped line.
 */
export const PROHIBITED_LINE_END_CHARS = new Set([
  '（',
  '《',
  '【',
  '「',
  '『',
  '〈',
  '〔',
  '〖',
  '〘',
  '〚',
  '“',
  '‘',
  '(',
  '[',
  '{',
]);

const MAX_BOUND_PUNCTUATION = 2;

const isRegionalIndicator = (cp: number): boolean => cp >= 0x1f1e6 && cp <= 0x1f1ff;
const isSkinToneModifier = (cp: number): boolean => cp >= 0x1f3fb && cp <= 0x1f3ff;
const isVariationSelector = (cp: number): boolean =>
  cp === 0xfe0e || cp === 0xfe0f || (cp >= 0xe0100 && cp <= 0xe01ef);
const isUnicodeTagChar = (cp: number): boolean => cp >= 0xe0020 && cp <= 0xe007f;

/**
 * Pure code-point grapheme cluster splitter (safe for surrogate pairs, emoji ZWJ,
 * regional indicator flags, variation selectors, skin tones, and combining marks)
 * without relying on `Intl.Segmenter`.
 */
function splitGraphemes(text: string): string[] {
  const codePoints = [...text];
  const graphemes: string[] = [];
  let i = 0;

  while (i < codePoints.length) {
    let cluster = codePoints[i];
    const firstCp = cluster.codePointAt(0) ?? 0;
    i++;

    if (isRegionalIndicator(firstCp) && i < codePoints.length) {
      const nextCp = codePoints[i].codePointAt(0) ?? 0;
      if (isRegionalIndicator(nextCp)) {
        cluster += codePoints[i];
        i++;
      }
    }

    while (i < codePoints.length) {
      const ch = codePoints[i];
      const cp = ch.codePointAt(0) ?? 0;

      if (ch === '\u200D') {
        cluster += ch;
        i++;
        if (i < codePoints.length) {
          cluster += codePoints[i];
          i++;
        }
        continue;
      }

      if (
        isVariationSelector(cp) ||
        isSkinToneModifier(cp) ||
        isUnicodeTagChar(cp) ||
        cp === 0x20e3 ||
        COMBINING_MARK_RE.test(ch)
      ) {
        cluster += ch;
        i++;
        continue;
      }

      break;
    }

    graphemes.push(cluster);
  }

  return graphemes;
}

const isAtomicInlineChar = (ch: string): boolean =>
  !BREAKABLE_SCRIPT_RE.test(ch) &&
  !PROHIBITED_LINE_START_CHARS.has(ch) &&
  !PROHIBITED_LINE_END_CHARS.has(ch);

const isAtomicInternalJoiner = (ch: string): boolean => ch === '.' || ch === ':';

/**
 * Splits a non-whitespace segment containing CJK / East Asian / emoji characters into
 * wrap-safe units:
 * - Contiguous ASCII/Latin/digit tokens (e.g. `PaymentAPI`, `v2.0`) remain atomic.
 * - Opening punctuation binds forward onto the following unit.
 * - Closing punctuation binds backward onto the preceding unit (capped so runs of
 *   repeated punctuation still wrap).
 */
function tokenizeBreakableSegment(segment: string): string[] {
  if (!BREAKABLE_SCRIPT_RE.test(segment)) {
    return [segment];
  }

  const graphemes = splitGraphemes(segment);
  const rawUnits: string[] = [];

  let i = 0;
  while (i < graphemes.length) {
    const ch = graphemes[i];
    if (isAtomicInlineChar(ch)) {
      let run = ch;
      i++;
      while (i < graphemes.length) {
        const next = graphemes[i];
        if (isAtomicInlineChar(next)) {
          run += next;
          i++;
        } else if (
          isAtomicInternalJoiner(next) &&
          i + 1 < graphemes.length &&
          isAtomicInlineChar(graphemes[i + 1])
        ) {
          run += next + graphemes[i + 1];
          i += 2;
        } else {
          break;
        }
      }
      rawUnits.push(run);
    } else {
      rawUnits.push(ch);
      i++;
    }
  }

  // Forward-bind opening punctuation (up to MAX_BOUND_PUNCTUATION consecutive chars) onto the next unit.
  const openBound: string[] = [];
  let pendingOpen = '';
  let pendingOpenCount = 0;
  for (const unit of rawUnits) {
    if (PROHIBITED_LINE_END_CHARS.has(unit)) {
      if (pendingOpenCount >= MAX_BOUND_PUNCTUATION) {
        openBound.push(pendingOpen);
        pendingOpen = unit;
        pendingOpenCount = 1;
      } else {
        pendingOpen += unit;
        pendingOpenCount++;
      }
    } else {
      openBound.push(pendingOpen + unit);
      pendingOpen = '';
      pendingOpenCount = 0;
    }
  }
  if (pendingOpen) {
    openBound.push(pendingOpen);
  }

  // Backward-bind closing punctuation (up to MAX_BOUND_PUNCTUATION consecutive chars) onto the preceding unit.
  const finalUnits: string[] = [];
  let trailingCloseCount = 0;
  for (const unit of openBound) {
    if (
      PROHIBITED_LINE_START_CHARS.has(unit) &&
      finalUnits.length > 0 &&
      trailingCloseCount < MAX_BOUND_PUNCTUATION
    ) {
      finalUnits[finalUnits.length - 1] += unit;
      trailingCloseCount++;
    } else {
      finalUnits.push(unit);
      trailingCloseCount = 0;
    }
  }

  return finalUnits;
}

/**
 * @param markdown - markdown to process
 * @returns processed markdown
 */
function preprocessMarkdown(markdown: string, { markdownAutoWrap }: MermaidConfig): string {
  //Replace <br/>with \n
  const withoutBR = markdown.replace(/<br\/>/g, '\n');
  // Replace multiple newlines with a single newline
  const withoutMultipleNewlines = withoutBR.replace(/\n{2,}/g, '\n');
  // Remove extra spaces at the beginning of each line
  const withoutExtraSpaces = dedent(withoutMultipleNewlines);
  if (markdownAutoWrap === false) {
    // TODO: Disabling `markdownAutoWrap` is currently broken for `htmlLabels: false`,
    // since the code calls `splitWordToFitWidth` to split words even we can't
    // break on spaces.
    // return withoutExtraSpaces.replace(/ /g, '\u00A0');
  }
  return withoutExtraSpaces;
}

/**
 * @param nonMarkdownText - Non-markdown text to split into plain-text formatted lines.
 * This treats new lines, `\n`, and `<br/>` as line breaks, and splits on spaces for words.
 * SVG tags are preserved as separate words to maintain proper formatting.
 */
export function nonMarkdownToLines(nonMarkdownText: string): MarkdownLine[] {
  return nonMarkdownText.split(/\\n|\n|<br\s*\/?>/gi).map((line) => {
    const tokens = line.trim().match(/<[^>]+>|[^\s<>]+/g);
    if (!tokens) {
      return [];
    }
    const words: MarkdownWord[] = [];
    for (const token of tokens) {
      if ((token.startsWith('<') && token.endsWith('>')) || !BREAKABLE_SCRIPT_RE.test(token)) {
        words.push({ content: token, type: 'normal' });
        continue;
      }
      const units = tokenizeBreakableSegment(token);
      units.forEach((unit, unitIndex) => {
        if (unitIndex === 0) {
          words.push({ content: unit, type: 'normal' });
        } else {
          words.push({ content: unit, type: 'normal', precededBySpace: false });
        }
      });
    }
    return words;
  });
}

/**
 * @param markdown - markdown to split into lines
 */
export function markdownToLines(markdown: string, config: MermaidConfig = {}): MarkdownLine[] {
  const preprocessedMarkdown = preprocessMarkdown(markdown, config);
  const nodes = marked.lexer(preprocessedMarkdown);
  const lines: MarkdownLine[] = [[]];
  let currentLine = 0;
  let hadSpace = false;

  const pushWord = (word: string, type: MarkdownWordType, wordHadSpace: boolean) => {
    const units = tokenizeBreakableSegment(word);
    units.forEach((unit, unitIndex) => {
      const isLineStart = lines[currentLine].length === 0;
      const separatedBySpace = unitIndex === 0 && wordHadSpace;
      if (isLineStart || separatedBySpace) {
        lines[currentLine].push({ content: unit, type });
      } else {
        lines[currentLine].push({ content: unit, type, precededBySpace: false });
      }
    });
  };

  function processNode(node: MarkedToken, parentType: MarkdownWordType = 'normal') {
    if (node.type === 'text') {
      const textLines = node.text.split('\n');
      textLines.forEach((textLine, index) => {
        if (index !== 0) {
          currentLine++;
          lines.push([]);
          hadSpace = false;
        }
        if (!textLine) {
          return;
        }
        const startsWithSpace = LEADING_SPACE_RE.test(textLine);
        const endsWithSpace = TRAILING_SPACE_RE.test(textLine);
        const rawWords = textLine.split(SPACE_SEPARATOR_RE).filter((word) => word.length > 0);
        if (rawWords.length === 0) {
          if (startsWithSpace || endsWithSpace) {
            hadSpace = true;
          }
          return;
        }
        rawWords.forEach((rawWord, wordIndex) => {
          const word = rawWord.replace(/&#39;/g, `'`);
          const wordHadSpace = wordIndex > 0 || startsWithSpace || hadSpace;
          pushWord(word, parentType, wordHadSpace);
        });
        hadSpace = endsWithSpace;
      });
    } else if (node.type === 'strong' || node.type === 'em') {
      node.tokens.forEach((contentNode) => {
        processNode(contentNode as MarkedToken, node.type);
      });
    } else if (node.type === 'html') {
      const isLineStart = lines[currentLine].length === 0;
      if (isLineStart || hadSpace) {
        lines[currentLine].push({ content: node.text, type: 'normal' });
      } else {
        lines[currentLine].push({ content: node.text, type: 'normal', precededBySpace: false });
      }
      hadSpace = false;
    }
  }

  nodes.forEach((treeNode) => {
    if (treeNode.type === 'paragraph') {
      treeNode.tokens?.forEach((contentNode) => {
        processNode(contentNode as MarkedToken);
      });
    } else if (treeNode.type === 'html') {
      lines[currentLine].push({ content: treeNode.text, type: 'normal' });
      hadSpace = false;
    } else {
      lines[currentLine].push({ content: treeNode.raw, type: 'normal' });
      hadSpace = false;
    }
  });

  return lines;
}

/**
 * Counterpart to {@link markdownToHTML} for non-markdown text.
 *
 * Non-markdown text is not wrapped normally, and users can use an explicit `\n`
 * sequence to add a line break.
 *
 * @param text - Non-markdown text to convert to HTML.
 */
export function nonMarkdownToHTML(text: string) {
  if (!text) {
    return '';
  }
  /*
   * Edge labels may have double backgrounds if `addBackground` is `true`.
   * This `<p>` wrapper aligns with how {@link markdownToHTML} wraps its output, and
   * ensures both backgrounds are the same size.
   *
   * We can't set it for empty labels, otherwise it causes rendering changes.
   */
  return `<p>${
    /**
     * Replace new lines with <br /> tags.
     *
     * Unlike in markdown text, `\n` sequences are treated as line breaks here.
     */
    text.replace(/\\n|\n/g, '<br />')
  }</p>`;
}

export function markdownToHTML(markdown: string, { markdownAutoWrap }: MermaidConfig = {}) {
  const nodes = marked.lexer(markdown);

  function output(node: Token): string {
    if (node.type === 'text') {
      if (markdownAutoWrap === false) {
        return node.text.replace(/\n */g, '<br/>').replace(/ /g, '&nbsp;');
      }
      return node.text.replace(/\n */g, '<br/>');
    } else if (node.type === 'strong') {
      return `<strong>${node.tokens?.map(output).join('')}</strong>`;
    } else if (node.type === 'em') {
      return `<em>${node.tokens?.map(output).join('')}</em>`;
    } else if (node.type === 'paragraph') {
      return `<p>${node.tokens?.map(output).join('')}</p>`;
    } else if (node.type === 'space') {
      return '';
    } else if (node.type === 'html') {
      return `${node.text}`;
    } else if (node.type === 'escape') {
      return node.text;
    }
    log.warn(`Unsupported markdown: ${node.type}`);
    return node.raw;
  }

  return nodes.map(output).join('');
}
