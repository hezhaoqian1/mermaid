import { cleanupComments } from './diagram-api/comments.js';
import { extractFrontMatter } from './diagram-api/frontmatter.js';
import type { DiagramCode, DiagramMetadata } from './diagram-api/types.js';
import utils, { cleanAndMerge, removeDirectives } from './utils.js';

const isAsciiWordCode = (code: number): boolean =>
  (code >= 0x30 && code <= 0x39) ||
  (code >= 0x41 && code <= 0x5a) ||
  (code >= 0x61 && code <= 0x7a) ||
  code === 0x5f;

const replaceDoubleQuotedAttributes = (attributes: string): string => {
  if (!attributes.includes('="')) {
    return attributes;
  }
  let out = '';
  let copiedUntil = 0;
  let afterEquals = false;
  let i = 0;
  const len = attributes.length;

  while (i < len) {
    const ch = attributes[i];
    if (ch === "'" && afterEquals) {
      // Inside a single-quoted attribute value: copy verbatim through the closing `'`
      // so embedded `="..."` sequences cannot break out of the single-quoted attribute.
      const closeIdx = attributes.indexOf("'", i + 1);
      if (closeIdx === -1) {
        break;
      }
      i = closeIdx + 1;
      afterEquals = false;
      continue;
    }
    if (ch === '=' && i + 1 < len && attributes[i + 1] === '"') {
      const closeIdx = attributes.indexOf('"', i + 2);
      if (closeIdx === -1) {
        break;
      }
      const value = attributes.slice(i + 2, closeIdx);
      // Escape single quotes inside converted attribute values so they cannot break
      // out of the single-quoted attribute delimiter.
      const safeValue = value.includes("'") ? value.replace(/'/g, '&#39;') : value;
      out += attributes.slice(copiedUntil, i) + `='${safeValue}'`;
      copiedUntil = closeIdx + 1;
      i = closeIdx + 1;
      afterEquals = false;
      continue;
    }
    if (ch === '=') {
      afterEquals = true;
    } else if (ch !== ' ' && ch !== '\t' && ch !== '\n' && ch !== '\r' && ch !== '\f') {
      afterEquals = false;
    }
    i++;
  }

  return copiedUntil === 0 ? attributes : out + attributes.slice(copiedUntil);
};

/**
 * Normalizes double-quoted HTML attributes inside `<tag ...>` to single quotes in
 * strictly O(N) linear time (avoiding O(N²) backtracking when `<tag` has no closing `>`).
 */
const normalizeHtmlTagQuotes = (text: string): string => {
  if (!text.includes('<') || !text.includes('>')) {
    return text;
  }
  let out = '';
  let cursor = 0;
  let searchFrom = 0;
  const len = text.length;

  while (searchFrom < len) {
    const lt = text.indexOf('<', searchFrom);
    if (lt === -1) {
      break;
    }
    let tagEnd = lt + 1;
    while (tagEnd < len && isAsciiWordCode(text.charCodeAt(tagEnd))) {
      tagEnd++;
    }
    if (tagEnd === lt + 1) {
      searchFrom = lt + 1;
      continue;
    }
    const gt = text.indexOf('>', tagEnd);
    if (gt === -1) {
      // No closing `>` remains anywhere in the string; no later `<tag` can match either.
      break;
    }
    const attributes = text.slice(tagEnd, gt);
    const normalizedAttrs = replaceDoubleQuotedAttributes(attributes);
    if (normalizedAttrs !== attributes) {
      out += text.slice(cursor, tagEnd) + normalizedAttrs + '>';
      cursor = gt + 1;
    }
    searchFrom = gt + 1;
  }

  return cursor === 0 ? text : out + text.slice(cursor);
};

const cleanupText = (code: string) => {
  // parser problems on CRLF ignore all CR and leave LF;;
  const normalized = code.replace(/\r\n?/g, '\n');
  // clean up html tags so that all attributes use single quotes, parser throws error on double quotes
  return normalizeHtmlTagQuotes(normalized);
};

const processFrontmatter = (code: string) => {
  const { text, metadata } = extractFrontMatter(code);
  const { displayMode, title, config = {} } = metadata;
  if (displayMode) {
    // Needs to be supported for legacy reasons
    if (!config.gantt) {
      config.gantt = {};
    }
    config.gantt.displayMode = displayMode;
  }

  return { title, config, text };
};

const processDirectives = (code: string) => {
  const initDirective = utils.detectInit(code) ?? {};
  const wrapDirectives = utils.detectDirective(code, 'wrap');
  if (Array.isArray(wrapDirectives)) {
    initDirective.wrap = wrapDirectives.some(({ type }) => type === 'wrap');
  } else if (wrapDirectives?.type === 'wrap') {
    initDirective.wrap = true;
  }
  return {
    text: removeDirectives(code),
    directive: initDirective,
  };
};

/**
 * Preprocess the given code by cleaning it up, extracting front matter and directives,
 * cleaning and merging configuration, and removing comments.
 *
 * Returns a {@link DiagramCode} object exposing `raw`, `cleaned`, `withComments`,
 * and `frontmatterLineOffset`. Diagrams that do not opt into inline-position
 * capture continue to use `cleaned` and see no behavioural change.
 *
 * @param code - The code to preprocess.
 * @returns The object containing the preprocessed code, title, and configuration.
 */
export function preprocessDiagram(code: string) {
  const rawCode = code;
  const normalizedCode = cleanupText(code);
  const frontMatterResult = processFrontmatter(normalizedCode);
  const directiveResult = processDirectives(frontMatterResult.text);
  const config = cleanAndMerge(frontMatterResult.config, directiveResult.directive);
  const withComments = directiveResult.text;
  const cleanedCode = cleanupComments(withComments);

  // Compute the number of lines occupied by frontmatter so that Jison @$ positions
  // (which are relative to the post-frontmatter text) can be mapped back to the
  // original source shown in the editor. Compare the normalized code (before
  // frontmatter removal) with the text after frontmatter removal to get the
  // frontmatter block length.
  const frontmatterLineOffset =
    normalizedCode.length > frontMatterResult.text.length
      ? (
          normalizedCode
            .substring(0, normalizedCode.length - frontMatterResult.text.length)
            .match(/\n/g) ?? []
        ).length
      : 0;

  return {
    code: {
      raw: rawCode,
      cleaned: cleanedCode,
      withComments,
      frontmatterLineOffset,
    },
    title: frontMatterResult.title,
    config,
  } satisfies DiagramMetadata & { code: DiagramCode };
}
