const WHITESPACE_CHAR_RE = /\s/;

const isLineTerminatorCode = (code: number): boolean =>
  code === 0x0a || code === 0x0d || code === 0x2028 || code === 0x2029;

const advancePastLineTerminator = (text: string, idx: number): number => {
  if (idx >= text.length) {
    return text.length;
  }
  return text.charCodeAt(idx) === 0x0d && text.charCodeAt(idx + 1) === 0x0a ? idx + 2 : idx + 1;
};

/**
 * Remove all lines starting with `%%` from the text that don't contain a `%%{`.
 *
 * Uses a single-pass O(N) scanner equivalent to
 * `text.replace(/^\s*%%(?!{)[^\n]+\n?/gm, '').trimStart()` without quadratic
 * backtracking on whitespace-only or deeply indented lines.
 *
 * @param text - The text to remove comments from
 * @returns cleaned text
 */
export const cleanupComments = (text: string): string => {
  if (!text.includes('%%')) {
    return text.trimStart();
  }

  let out = '';
  let pos = 0;
  const len = text.length;

  while (pos < len) {
    let wsEnd = pos;
    while (wsEnd < len && WHITESPACE_CHAR_RE.test(text[wsEnd])) {
      wsEnd++;
    }

    if (
      wsEnd + 2 < len &&
      text[wsEnd] === '%' &&
      text[wsEnd + 1] === '%' &&
      text[wsEnd + 2] !== '{' &&
      !isLineTerminatorCode(text.charCodeAt(wsEnd + 2))
    ) {
      let commentEnd = wsEnd + 2;
      while (commentEnd < len && !isLineTerminatorCode(text.charCodeAt(commentEnd))) {
        commentEnd++;
      }
      pos = advancePastLineTerminator(text, commentEnd);
      continue;
    }

    if (wsEnd >= len) {
      out += text.slice(pos);
      break;
    }

    let lineEnd = wsEnd;
    while (lineEnd < len && !isLineTerminatorCode(text.charCodeAt(lineEnd))) {
      lineEnd++;
    }
    const nextPos = advancePastLineTerminator(text, lineEnd);
    out += text.slice(pos, nextPos);
    pos = nextPos;
  }

  return out.trimStart();
};
