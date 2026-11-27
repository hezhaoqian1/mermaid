// cspell:ignore lbrace rbrace lparen rparen

export type CssTokenType =
  | 'ident'
  | 'function'
  | 'at-keyword'
  | 'url'
  | 'string'
  | 'bad-string'
  | 'bad-url'
  | 'comment'
  | 'whitespace'
  | 'lbrace'
  | 'rbrace'
  | 'lparen'
  | 'rparen'
  | 'semicolon'
  | 'colon'
  | 'comma'
  | 'delim';

export interface CssToken {
  type: CssTokenType;
  /** Decoded value (unescaped ident/function/at-keyword/string/url text, or punctuation). */
  value: string;
  /** Inclusive start index in original input string. */
  start: number;
  /** Exclusive end index in original input string. */
  end: number;
  /** True on 'comment' or 'string' tokens that reached EOF without closing. */
  unclosed?: boolean;
}

const DANGEROUS_CSS_SCHEMES = ['data:', 'javascript:', 'vbscript:'] as const;

interface NormalizedChar {
  cp: number;
  next: number;
}

interface TokenStep {
  token: CssToken;
  next: number;
}

/**
 * Reads the next code point applying W3C CSS Syntax Level 3 §3.3 input stream preprocessing
 * (mapping `\r\n`, `\r`, `\f` to `\n`, and `U+0000` or unpaired surrogates to `U+FFFD`)
 * while preserving exact indices into `input`.
 */
const peekNormalized = (input: string, pos: number): NormalizedChar => {
  const len = input.length;
  if (pos >= len) {
    return { cp: -1, next: pos };
  }
  const code = input.charCodeAt(pos);
  if (code === 0x0d) {
    const next = pos + 1 < len && input.charCodeAt(pos + 1) === 0x0a ? pos + 2 : pos + 1;
    return { cp: 0x0a, next };
  }
  if (code === 0x0c) {
    return { cp: 0x0a, next: pos + 1 };
  }
  if (code === 0x00) {
    return { cp: 0xfffd, next: pos + 1 };
  }
  if (code >= 0xd800 && code <= 0xdbff) {
    if (pos + 1 < len) {
      const low = input.charCodeAt(pos + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        return { cp: ((code - 0xd800) << 10) + (low - 0xdc00) + 0x10000, next: pos + 2 };
      }
    }
    return { cp: 0xfffd, next: pos + 1 };
  }
  if (code >= 0xdc00 && code <= 0xdfff) {
    return { cp: 0xfffd, next: pos + 1 };
  }
  return { cp: code, next: pos + 1 };
};

const fromCodePointSafe = (cp: number): string => {
  if (cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
    return '\uFFFD';
  }
  return String.fromCodePoint(cp);
};

const isNewline = (cp: number): boolean => cp === 0x0a;

const isWhitespace = (cp: number): boolean => cp === 0x0a || cp === 0x09 || cp === 0x20;

const isDigit = (cp: number): boolean => cp >= 0x30 && cp <= 0x39;

const hexValue = (cp: number): number => {
  if (cp >= 0x30 && cp <= 0x39) {
    return cp - 0x30;
  }
  if (cp >= 0x41 && cp <= 0x46) {
    return cp - 0x41 + 10;
  }
  if (cp >= 0x61 && cp <= 0x66) {
    return cp - 0x61 + 10;
  }
  return -1;
};

const isLetter = (cp: number): boolean => (cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a);

const isIdentStartCodePoint = (cp: number): boolean => isLetter(cp) || cp >= 0x80 || cp === 0x5f;

const isIdentCodePoint = (cp: number): boolean =>
  isIdentStartCodePoint(cp) || isDigit(cp) || cp === 0x2d;

const isNonPrintableCodePoint = (cp: number): boolean =>
  (cp >= 0x00 && cp <= 0x08) || cp === 0x0b || (cp >= 0x0e && cp <= 0x1f) || cp === 0x7f;

/**
 * W3C CSS Syntax Level 3 §4.3.8: valid escape unless `\` is followed by a newline or EOF.
 * Treating EOF as non-escape ensures a trailing `\` emits `delim('\\')` rather than an
 * ident so callers can reject trailing-backslash breakout attempts.
 */
const isValidEscape = (input: string, backslashPos: number): boolean => {
  const first = peekNormalized(input, backslashPos);
  if (first.cp !== 0x5c) {
    return false;
  }
  const second = peekNormalized(input, first.next);
  return second.cp !== -1 && !isNewline(second.cp);
};

/** W3C CSS Syntax Level 3 §4.3.9: check if three code points start an ident sequence. */
const wouldStartIdentSequence = (input: string, pos: number): boolean => {
  const c1 = peekNormalized(input, pos);
  if (c1.cp === 0x2d) {
    const c2 = peekNormalized(input, c1.next);
    if (isIdentStartCodePoint(c2.cp) || c2.cp === 0x2d) {
      return true;
    }
    if (c2.cp === 0x5c) {
      return isValidEscape(input, c1.next);
    }
    return false;
  }
  if (isIdentStartCodePoint(c1.cp)) {
    return true;
  }
  if (c1.cp === 0x5c) {
    return isValidEscape(input, pos);
  }
  return false;
};

/** W3C CSS Syntax Level 3 §4.3.7: consume an escaped code point (after `\`). */
const consumeEscape = (
  input: string,
  posAfterBackslash: number
): { char: string; next: number } => {
  const first = peekNormalized(input, posAfterBackslash);
  if (first.cp === -1) {
    return { char: '\uFFFD', next: posAfterBackslash };
  }
  const firstHex = hexValue(first.cp);
  if (firstHex !== -1) {
    let codePoint = firstHex;
    let cur = first.next;
    for (let digits = 1; digits < 6; digits++) {
      const nextChar = peekNormalized(input, cur);
      const val = hexValue(nextChar.cp);
      if (val === -1) {
        break;
      }
      codePoint = (codePoint << 4) | val;
      cur = nextChar.next;
    }
    const trailing = peekNormalized(input, cur);
    if (isWhitespace(trailing.cp)) {
      cur = trailing.next;
    }
    return { char: fromCodePointSafe(codePoint), next: cur };
  }
  return { char: fromCodePointSafe(first.cp), next: first.next };
};

/** W3C CSS Syntax Level 3 §4.3.11: consume an ident sequence. */
const consumeIdentSequence = (input: string, startPos: number): { value: string; next: number } => {
  let value = '';
  let pos = startPos;
  while (pos < input.length) {
    const cur = peekNormalized(input, pos);
    if (cur.cp === -1) {
      break;
    }
    if (isIdentCodePoint(cur.cp)) {
      value += fromCodePointSafe(cur.cp);
      pos = cur.next;
    } else if (cur.cp === 0x5c && isValidEscape(input, pos)) {
      const escaped = consumeEscape(input, cur.next);
      value += escaped.char;
      pos = escaped.next;
    } else {
      break;
    }
  }
  return { value, next: pos };
};

/** W3C CSS Syntax Level 3 §4.3.5: consume a string token. */
const consumeStringToken = (
  input: string,
  start: number,
  quoteCode: number,
  posAfterQuote: number
): TokenStep => {
  let value = '';
  let pos = posAfterQuote;
  while (true) {
    const cur = peekNormalized(input, pos);
    if (cur.cp === -1) {
      return {
        token: { type: 'string', value, start, end: pos, unclosed: true },
        next: pos,
      };
    }
    if (cur.cp === quoteCode) {
      return {
        token: { type: 'string', value, start, end: cur.next },
        next: cur.next,
      };
    }
    if (isNewline(cur.cp)) {
      // Do not consume the newline (CSS Syntax Level 3 §4.3.5)
      return {
        token: { type: 'bad-string', value, start, end: pos },
        next: pos,
      };
    }
    if (cur.cp === 0x5c) {
      const after = peekNormalized(input, cur.next);
      if (after.cp === -1) {
        pos = cur.next;
      } else if (isNewline(after.cp)) {
        // Escaped newline inside a string is discarded as a line continuation
        pos = after.next;
      } else {
        const escaped = consumeEscape(input, cur.next);
        value += escaped.char;
        pos = escaped.next;
      }
    } else {
      value += fromCodePointSafe(cur.cp);
      pos = cur.next;
    }
  }
};

/** W3C CSS Syntax Level 3 §4.3.14: consume the remnants of a bad url. */
const consumeBadUrlRemnants = (input: string, startPos: number): number => {
  let pos = startPos;
  while (pos < input.length) {
    const cur = peekNormalized(input, pos);
    if (cur.cp === -1) {
      return pos;
    }
    if (cur.cp === 0x29) {
      return cur.next;
    }
    if (cur.cp === 0x5c && isValidEscape(input, pos)) {
      pos = consumeEscape(input, cur.next).next;
    } else {
      pos = cur.next;
    }
  }
  return pos;
};

/** W3C CSS Syntax Level 3 §4.3.6: consume an unquoted url token. */
const consumeUrlToken = (input: string, start: number, posAfterLParen: number): TokenStep => {
  let pos = posAfterLParen;
  while (pos < input.length) {
    const ws = peekNormalized(input, pos);
    if (!isWhitespace(ws.cp)) {
      break;
    }
    pos = ws.next;
  }

  let value = '';
  while (true) {
    const cur = peekNormalized(input, pos);
    if (cur.cp === -1) {
      return {
        token: { type: 'bad-url', value, start, end: pos },
        next: pos,
      };
    }
    if (cur.cp === 0x29) {
      return {
        token: { type: 'url', value, start, end: cur.next },
        next: cur.next,
      };
    }
    if (isWhitespace(cur.cp)) {
      pos = cur.next;
      while (pos < input.length) {
        const ws = peekNormalized(input, pos);
        if (!isWhitespace(ws.cp)) {
          break;
        }
        pos = ws.next;
      }
      const afterWs = peekNormalized(input, pos);
      if (afterWs.cp === 0x29) {
        return {
          token: { type: 'url', value, start, end: afterWs.next },
          next: afterWs.next,
        };
      }
      const endPos = consumeBadUrlRemnants(input, pos);
      return {
        token: { type: 'bad-url', value, start, end: endPos },
        next: endPos,
      };
    }
    if (cur.cp === 0x22 || cur.cp === 0x27 || cur.cp === 0x28 || isNonPrintableCodePoint(cur.cp)) {
      const endPos = consumeBadUrlRemnants(input, cur.next);
      return {
        token: { type: 'bad-url', value, start, end: endPos },
        next: endPos,
      };
    }
    if (cur.cp === 0x5c) {
      if (isValidEscape(input, pos)) {
        const escaped = consumeEscape(input, cur.next);
        value += escaped.char;
        pos = escaped.next;
      } else {
        const endPos = consumeBadUrlRemnants(input, cur.next);
        return {
          token: { type: 'bad-url', value, start, end: endPos },
          next: endPos,
        };
      }
    } else {
      value += fromCodePointSafe(cur.cp);
      pos = cur.next;
    }
  }
};

/** W3C CSS Syntax Level 3 §4.3.4: consume an ident-like token (ident, function, url, or bad-url). */
const consumeIdentLikeToken = (input: string, start: number): TokenStep => {
  const ident = consumeIdentSequence(input, start);
  const afterIdent = peekNormalized(input, ident.next);
  if (afterIdent.cp === 0x28) {
    if (ident.value.toLowerCase() === 'url') {
      let lookahead = afterIdent.next;
      while (lookahead < input.length) {
        const ws = peekNormalized(input, lookahead);
        if (!isWhitespace(ws.cp)) {
          if (ws.cp === 0x22 || ws.cp === 0x27) {
            return {
              token: { type: 'function', value: ident.value, start, end: afterIdent.next },
              next: afterIdent.next,
            };
          }
          break;
        }
        lookahead = ws.next;
      }
      return consumeUrlToken(input, start, afterIdent.next);
    }
    return {
      token: { type: 'function', value: ident.value, start, end: afterIdent.next },
      next: afterIdent.next,
    };
  }
  return {
    token: { type: 'ident', value: ident.value, start, end: ident.next },
    next: ident.next,
  };
};

/**
 * Single-pass O(N) W3C CSS Syntax Level 3 (§3.3 + §4.3) lexical scanner.
 * Produces decoded token values while preserving exact `[start, end)` offsets into `input`.
 */
export function tokenizeCss(input: string): CssToken[] {
  const tokens: CssToken[] = [];
  let pos = 0;
  const len = input.length;

  while (pos < len) {
    const start = pos;
    const cur = peekNormalized(input, pos);
    const cp = cur.cp;

    // Comment: `/* ... */`
    if (cp === 0x2f && cur.next < len && input.charCodeAt(cur.next) === 0x2a) {
      const closeIdx = input.indexOf('*/', cur.next + 1);
      if (closeIdx === -1) {
        tokens.push({
          type: 'comment',
          value: input.slice(start),
          start,
          end: len,
          unclosed: true,
        });
        break;
      }
      const end = closeIdx + 2;
      tokens.push({
        type: 'comment',
        value: input.slice(start, end),
        start,
        end,
      });
      pos = end;
      continue;
    }

    // Whitespace
    if (isWhitespace(cp)) {
      pos = cur.next;
      while (pos < len) {
        const nextWs = peekNormalized(input, pos);
        if (!isWhitespace(nextWs.cp)) {
          break;
        }
        pos = nextWs.next;
      }
      tokens.push({
        type: 'whitespace',
        value: input.slice(start, pos),
        start,
        end: pos,
      });
      continue;
    }

    // Quoted strings (`"..."` or `'...'`)
    if (cp === 0x22 || cp === 0x27) {
      const res = consumeStringToken(input, start, cp, cur.next);
      tokens.push(res.token);
      pos = res.next;
      continue;
    }

    // Punctuation tokens
    switch (cp) {
      case 0x7b: // {
        tokens.push({ type: 'lbrace', value: '{', start, end: cur.next });
        pos = cur.next;
        continue;
      case 0x7d: // }
        tokens.push({ type: 'rbrace', value: '}', start, end: cur.next });
        pos = cur.next;
        continue;
      case 0x28: // (
        tokens.push({ type: 'lparen', value: '(', start, end: cur.next });
        pos = cur.next;
        continue;
      case 0x29: // )
        tokens.push({ type: 'rparen', value: ')', start, end: cur.next });
        pos = cur.next;
        continue;
      case 0x3b: // ;
        tokens.push({ type: 'semicolon', value: ';', start, end: cur.next });
        pos = cur.next;
        continue;
      case 0x3a: // :
        tokens.push({ type: 'colon', value: ':', start, end: cur.next });
        pos = cur.next;
        continue;
      case 0x2c: // ,
        tokens.push({ type: 'comma', value: ',', start, end: cur.next });
        pos = cur.next;
        continue;
    }

    // CDO (`<!--`)
    if (cp === 0x3c && input.startsWith('<!--', start)) {
      const end = start + 4;
      tokens.push({ type: 'delim', value: '<!--', start, end });
      pos = end;
      continue;
    }

    // CDC (`-->`) must be checked before ident-like tokens starting with `-`
    if (cp === 0x2d && input.startsWith('-->', start)) {
      const end = start + 3;
      tokens.push({ type: 'delim', value: '-->', start, end });
      pos = end;
      continue;
    }

    // At-keyword (`@<ident>`)
    if (cp === 0x40) {
      if (wouldStartIdentSequence(input, cur.next)) {
        const ident = consumeIdentSequence(input, cur.next);
        tokens.push({ type: 'at-keyword', value: ident.value, start, end: ident.next });
        pos = ident.next;
      } else {
        tokens.push({ type: 'delim', value: '@', start, end: cur.next });
        pos = cur.next;
      }
      continue;
    }

    // Ident-like token (`ident`, `function`, `url`, `bad-url`)
    if (wouldStartIdentSequence(input, pos)) {
      const res = consumeIdentLikeToken(input, start);
      tokens.push(res.token);
      pos = res.next;
      continue;
    }

    // All other characters (numbers, `#`, `.`, `*`, invalid `\`, etc.)
    tokens.push({
      type: 'delim',
      value: fromCodePointSafe(cp),
      start,
      end: cur.next,
    });
    pos = cur.next;
  }

  return tokens;
}

/**
 * Returns true if a decoded CSS URL value carries a dangerous executable/data scheme
 * (`data:`, `javascript:`, or `vbscript:`) after stripping ASCII control characters and
 * whitespace (`code <= 0x20 || code === 0x7F`).
 */
export function hasDangerousCssScheme(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string') {
    return false;
  }
  let prefix = '';
  for (let i = 0; i < rawUrl.length && prefix.length < 16; i++) {
    const code = rawUrl.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) {
      continue;
    }
    prefix += code >= 0x41 && code <= 0x5a ? String.fromCodePoint(code + 32) : rawUrl[i];
  }
  return DANGEROUS_CSS_SCHEMES.some((scheme) => prefix.startsWith(scheme));
}
