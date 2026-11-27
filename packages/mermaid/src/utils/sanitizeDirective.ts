// cspell:ignore lbrace rbrace lparen rparen
import defaultConfig, { configKeys } from '../defaultConfig.js';
import { log } from '../logger.js';
import { hasDangerousCssScheme, tokenizeCss } from './cssTokenizer.js';
import type { CssToken } from './cssTokenizer.js';
import { sanitizeGridPlacements } from './gridPlacement.js';

/**
 * Upper bounds on recursion depth and total object/property visits during directive
 * sanitization so deeply nested or alias-expanded YAML payloads cannot cause CPU/stack exhaustion.
 */
const MAX_DIRECTIVE_NODES = 10_000;
const MAX_DIRECTIVE_DEPTH = 64;

/**
 * Dictionary-style configs have arbitrary user-defined keys, so instead of
 * checking the keys against configKeys, their values are validated against a
 * pattern (and suspicious keys are dropped).
 */
const DICTIONARY_CONFIG_PATTERNS: Record<string, RegExp> = {
  // CSS colors (sankey)
  nodeColors: /^#[\da-f]{3,8}$|^rgb\([\d\s%,.]+\)$|^hsl\([\d\s%,.]+\)$|^[a-z]+$/i,
  // iconify icon references (treeView filenameIcons/extensionIcons)
  filenameIcons: /^[\w-]+(?::[\w-]+)?$/,
  extensionIcons: /^[\w-]+(?::[\w-]+)?$/,
};

const THEME_VARIABLE_VALUE_REGEX = /^[\d "#%(),.;A-Za-z]+$/;
const CSS_KEY_MATCHERS = ['themeCSS', 'fontFamily', 'altFontFamily'].map((key) =>
  key.toLowerCase()
);
const URL_FUNCTION_NAMES = new Set(['url', 'src', 'image-set', '-webkit-image-set']);
const LEGACY_EXEC_PROPERTIES = new Set(['-moz-binding', 'behavior']);
const FONT_FAMILY_FORBIDDEN_DECODED_RE = /[\0\n\r():;<>\\{}]/;

/**
 * Theme variable keys whose defaults are nested plain objects (e.g. `xyChart`, `radar`).
 * Only these keys may carry nested objects in directive `themeVariables`; all other
 * non-primitive values are rejected.
 */
const NESTED_THEME_VARIABLE_KEYS = new Set(
  Object.entries((defaultConfig.themeVariables ?? {}) as Record<string, unknown>)
    .filter(([, value]) => typeof value === 'object' && value !== null && !Array.isArray(value))
    .map(([key]) => key)
);

interface SanitizeState {
  ancestors: WeakSet<object>;
  visits: number;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const recordVisit = (state: SanitizeState): void => {
  state.visits++;
  if (state.visits > MAX_DIRECTIVE_NODES) {
    throw new Error('Directive exceeds maximum allowed complexity');
  }
};

const isStructuralErrorToken = (tok: CssToken): boolean =>
  tok.type === 'bad-string' ||
  tok.type === 'bad-url' ||
  ((tok.type === 'comment' || tok.type === 'string') && Boolean(tok.unclosed));

/**
 * Strips inline `/* ... *\/` fragments inside unquoted `url(...)` values so legacy/quirks
 * comment smuggling such as `url(/*c*\/javascript:alert(1))` cannot hide a dangerous scheme.
 */
const stripInlineBlockComments = (value: string): string => {
  let out = '';
  let i = 0;
  while (i < value.length) {
    const start = value.indexOf('/*', i);
    if (start === -1) {
      out += value.slice(i);
      break;
    }
    out += value.slice(i, start);
    const end = value.indexOf('*/', start + 2);
    if (end === -1) {
      out += value.slice(start + 2);
      break;
    }
    i = end + 2;
  }
  return out;
};

const isDangerousUrlTokenValue = (value: string): boolean =>
  hasDangerousCssScheme(value) ||
  (value.includes('/*') && hasDangerousCssScheme(stripInlineBlockComments(value)));

const nextSignificantIndex = (tokens: readonly CssToken[], startIdx: number): number => {
  for (let i = startIdx; i < tokens.length; i++) {
    const type = tokens[i].type;
    if (type !== 'whitespace' && type !== 'comment') {
      return i;
    }
  }
  return -1;
};

const MAX_COALESCED_KEYWORD_LENGTH = 20;
const MAX_URL_PREFIX_LENGTH = 32;

interface CoalescedToken {
  kind: 'at-keyword' | 'function' | 'ident';
  name: string;
  lastIndex: number;
}

interface UrlFunctionFrame {
  depth: number;
  prefix: string;
}

/**
 * Detects a trailing unescaped `\` optionally followed only by CSS whitespace.
 * Even when `\ ` is tokenized as an escaped space inside CSS, trimming the string
 * would expose a live trailing `\` capable of escaping an enclosing `}` block.
 */
const hasTrailingUnescapedBackslash = (str: string): boolean => {
  let end = str.length - 1;
  while (end >= 0) {
    const code = str.charCodeAt(end);
    if (code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d || code === 0x0c) {
      end--;
      continue;
    }
    break;
  }
  let slashCount = 0;
  while (end >= 0 && str.charCodeAt(end) === 0x5c) {
    slashCount++;
    end--;
  }
  return slashCount % 2 === 1;
};

/**
 * Appends non-whitespace, non-control characters to a URL function frame's unquoted prefix
 * buffer (up to `MAX_URL_PREFIX_LENGTH`) and checks for dangerous schemes.
 */
const appendUrlPrefix = (frame: UrlFunctionFrame, text: string): boolean => {
  if (frame.prefix.length >= MAX_URL_PREFIX_LENGTH) {
    return false;
  }
  for (let idx = 0; idx < text.length && frame.prefix.length < MAX_URL_PREFIX_LENGTH; idx++) {
    const code = text.charCodeAt(idx);
    if (code <= 0x20 || code === 0x7f) {
      continue;
    }
    frame.prefix += text[idx];
  }
  return frame.prefix.length > 0 && hasDangerousCssScheme(frame.prefix);
};

/**
 * Detects legacy CSS parsers' comment-split token smuggling (e.g. a comment inserted
 * mid-identifier or before a function call) when a `comment` immediately follows an
 * `at-keyword` or `ident` with no intervening whitespace. Bounded to
 * `MAX_COALESCED_KEYWORD_LENGTH` so repeated `a/**\/` sequences stay strictly O(N).
 */
const coalesceCommentSplit = (
  tokens: readonly CssToken[],
  startIdx: number
): CoalescedToken | undefined => {
  const first = tokens[startIdx];
  if (first.type !== 'at-keyword' && first.type !== 'ident') {
    return undefined;
  }
  if (first.value.length > MAX_COALESCED_KEYWORD_LENGTH) {
    return undefined;
  }
  if (tokens[startIdx + 1]?.type !== 'comment') {
    return undefined;
  }
  let combined = first.value.toLowerCase();
  let lastIndex = startIdx;
  let cursor = startIdx + 1;

  while (cursor < tokens.length && tokens[cursor].type === 'comment') {
    while (cursor < tokens.length && tokens[cursor].type === 'comment') {
      cursor++;
    }
    const next = tokens[cursor];
    if (!next) {
      break;
    }
    if (next.type === 'ident') {
      combined += next.value.toLowerCase();
      if (combined.length > MAX_COALESCED_KEYWORD_LENGTH) {
        return undefined;
      }
      lastIndex = cursor;
      cursor++;
      continue;
    }
    if (first.type === 'ident' && next.type === 'function') {
      combined += next.value.toLowerCase();
      if (combined.length > MAX_COALESCED_KEYWORD_LENGTH) {
        return undefined;
      }
      return { kind: 'function', name: combined, lastIndex: cursor };
    }
    break;
  }

  if (lastIndex === startIdx) {
    return undefined;
  }
  return {
    kind: first.type === 'at-keyword' ? 'at-keyword' : 'ident',
    name: combined,
    lastIndex,
  };
};

/**
 * Single-pass O(N) scanner for dangerous CSS URL schemes inside `url(...)`, `src(...)`,
 * `image-set(...)`, and `-webkit-image-set(...)`. Preserves backward compatibility for
 * non-CSS config strings containing stray apostrophes or slash-star sequences outside URL
 * functions while still scanning inside unclosed strings/comments when parentheses appear.
 */
const scanDangerousCssUrl = (str: string, fallbackDepth: number): boolean => {
  const tokens = tokenizeCss(str);
  let parenDepth = 0;
  const urlFrames: UrlFunctionFrame[] = [];
  const pendingUrlOpeners = new Set<number>();

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];

    if (tok.type === 'bad-url') {
      return true;
    }
    if (isStructuralErrorToken(tok)) {
      if (urlFrames.length > 0) {
        return true;
      }
      if (fallbackDepth > 0) {
        const openerLength = tok.type === 'comment' ? 2 : 1;
        const inner = str.slice(tok.start + openerLength, tok.end);
        if (inner.includes('(') && scanDangerousCssUrl(inner, fallbackDepth - 1)) {
          return true;
        }
      }
      continue;
    }

    if (tok.type === 'url') {
      if (isDangerousUrlTokenValue(tok.value)) {
        return true;
      }
      continue;
    }

    const topFrame = urlFrames.at(-1);
    if (topFrame) {
      if (tok.type === 'string') {
        if (hasDangerousCssScheme(tok.value)) {
          return true;
        }
        continue;
      }
      if (parenDepth === topFrame.depth) {
        if (tok.type === 'comma') {
          if (topFrame.prefix.length > 0 && hasDangerousCssScheme(topFrame.prefix)) {
            return true;
          }
          topFrame.prefix = '';
          continue;
        }
        if (
          tok.type !== 'whitespace' &&
          tok.type !== 'comment' &&
          tok.type !== 'rparen' &&
          appendUrlPrefix(topFrame, tok.value)
        ) {
          return true;
        }
      }
    }

    if (tok.type === 'function') {
      parenDepth++;
      const isPendingUrl = pendingUrlOpeners.delete(i);
      if (isPendingUrl || URL_FUNCTION_NAMES.has(tok.value.toLowerCase())) {
        urlFrames.push({ depth: parenDepth, prefix: '' });
      }
      continue;
    }

    if (tok.type === 'lparen') {
      parenDepth++;
      if (pendingUrlOpeners.delete(i)) {
        urlFrames.push({ depth: parenDepth, prefix: '' });
      }
      continue;
    }

    if (tok.type === 'rparen') {
      const activeFrame = urlFrames.at(-1);
      if (activeFrame && activeFrame.depth === parenDepth) {
        urlFrames.pop();
        if (activeFrame.prefix.length > 0 && hasDangerousCssScheme(activeFrame.prefix)) {
          return true;
        }
      }
      if (parenDepth > 0) {
        parenDepth--;
      }
      continue;
    }

    if (tok.type === 'ident' && URL_FUNCTION_NAMES.has(tok.value.toLowerCase())) {
      const nextSig = nextSignificantIndex(tokens, i + 1);
      if (nextSig !== -1 && tokens[nextSig].type === 'lparen') {
        pendingUrlOpeners.add(nextSig);
      }
    }

    const coalesced = coalesceCommentSplit(tokens, i);
    if (coalesced && URL_FUNCTION_NAMES.has(coalesced.name)) {
      if (coalesced.kind === 'function') {
        pendingUrlOpeners.add(coalesced.lastIndex);
      } else if (coalesced.kind === 'ident') {
        const nextSig = nextSignificantIndex(tokens, coalesced.lastIndex + 1);
        if (nextSig !== -1 && tokens[nextSig].type === 'lparen') {
          pendingUrlOpeners.add(nextSig);
        }
      }
    }
  }

  // Unclosed URL function before EOF -> fail closed
  return urlFrames.length > 0;
};

/**
 * Returns true if a string contains a dangerous `url(...)` / `src(...)` / `image-set(...)`
 * carrying a `data:`, `javascript:`, or `vbscript:` scheme, a `bad-url`, or an unclosed
 * URL function call.
 */
export const hasDangerousCssUrl = (str: string): boolean => {
  if (typeof str !== 'string') {
    return false;
  }
  return scanDangerousCssUrl(str, 2);
};

const sanitizeDictionaryConfig = (
  dict: Record<string, unknown>,
  valuePattern: RegExp,
  state: SanitizeState
): void => {
  if (state.ancestors.has(dict)) {
    return;
  }
  recordVisit(state);
  state.ancestors.add(dict);
  try {
    for (const key of Object.keys(dict)) {
      recordVisit(state);
      const value = dict[key];
      if (
        key.startsWith('__') ||
        key.includes('proto') ||
        key.includes('constr') ||
        typeof value !== 'string' ||
        !valuePattern.test(value)
      ) {
        log.debug('sanitize deleting dictionary entry:', key, value);
        delete dict[key];
      }
    }
  } finally {
    state.ancestors.delete(dict);
  }
};

const sanitizeThemeVariables = (
  themeVariables: Record<string, unknown>,
  state: SanitizeState,
  allowNested = true
): void => {
  if (state.ancestors.has(themeVariables)) {
    return;
  }
  recordVisit(state);
  state.ancestors.add(themeVariables);
  try {
    for (const k of Object.keys(themeVariables)) {
      recordVisit(state);
      const val = themeVariables[k];
      if (typeof val === 'string') {
        if (!THEME_VARIABLE_VALUE_REGEX.test(val)) {
          themeVariables[k] = '';
        }
      } else if (typeof val === 'boolean' || (typeof val === 'number' && Number.isFinite(val))) {
        // Primitive booleans (e.g. `darkMode`) and finite numbers (e.g. `radius`) are safe
        continue;
      } else if (
        allowNested &&
        isPlainObject(val) &&
        NESTED_THEME_VARIABLE_KEYS.has(k) &&
        !state.ancestors.has(val)
      ) {
        sanitizeThemeVariables(val, state, false);
      } else {
        log.debug('sanitize deleting non-primitive themeVariable:', k);
        delete themeVariables[k];
      }
    }
  } finally {
    state.ancestors.delete(themeVariables);
  }
};

const isCssOptionKey = (key: string): boolean => {
  const lowerKey = key.toLowerCase();
  return CSS_KEY_MATCHERS.some((cssKey) => lowerKey.includes(cssKey));
};

/**
 * Sanitizes directive values in place, removing unsupported keys and filtering CSS options.
 * Tracks the parent section so grid placements use shape validation instead of treating authored
 * node IDs as config keys. Invalid placement coordinates propagate as errors.
 */
const sanitizeDirectiveValue = (
  args: unknown,
  state: SanitizeState,
  parentKey?: string,
  depth = 0
): void => {
  log.debug('sanitizeDirective called with', args);

  // Return if not an object
  if (typeof args !== 'object' || args === null) {
    return;
  }

  if (depth > MAX_DIRECTIVE_DEPTH) {
    throw new Error('Directive exceeds maximum allowed complexity');
  }

  // Prevent infinite recursion on cyclic graphs (e.g. YAML aliases) while allowing
  // non-cyclic alias reuse across distinct validation contexts to be validated in each context.
  if (state.ancestors.has(args)) {
    return;
  }
  recordVisit(state);
  state.ancestors.add(args);

  try {
    // Sanitize each element if an array
    if (Array.isArray(args)) {
      for (const arg of args) {
        sanitizeDirectiveValue(arg, state, parentKey, depth + 1);
      }
      return;
    }

    const record = args as Record<string, unknown>;

    // Sanitize each key if an object
    for (const key of Object.keys(record)) {
      recordVisit(state);
      log.debug('Checking key', key);
      if (
        key.startsWith('__') ||
        key.includes('proto') ||
        key.includes('constr') ||
        !configKeys.has(key) ||
        record[key] == null
      ) {
        log.debug('sanitize deleting key: ', key);
        delete record[key];
        continue;
      }

      // Check CSS options BEFORE generic object recursion so non-string values
      // (such as 1-element arrays) cannot bypass CSS sanitization.
      if (isCssOptionKey(key)) {
        const cssValue = record[key];
        if (typeof cssValue !== 'string') {
          log.debug('sanitize deleting non-string css option:', key);
          delete record[key];
          continue;
        }
        log.debug('sanitizing css option', key);
        record[key] = key.toLowerCase().includes('fontfamily')
          ? sanitizeFontFamily(cssValue)
          : sanitizeCss(cssValue);
        continue;
      }

      if (key === 'themeVariables') {
        const themeVars = record[key];
        if (!isPlainObject(themeVars) || state.ancestors.has(themeVars)) {
          log.debug('sanitize deleting invalid or cyclic themeVariables');
          delete record[key];
          continue;
        }
        sanitizeDirectiveValue(themeVars, state, key, depth + 1);
        sanitizeThemeVariables(themeVars, state, true);
        continue;
      }

      // Recurse if an object, but handle dictionary-style configs specially
      // (like nodeColors or filenameIcons) by validating their values instead
      const childObj = record[key];
      if (typeof childObj === 'object' && childObj !== null) {
        const valuePattern = DICTIONARY_CONFIG_PATTERNS[key];
        if (valuePattern) {
          if (!isPlainObject(childObj) || state.ancestors.has(childObj)) {
            log.debug('sanitize deleting invalid or cyclic dictionary config:', key);
            delete record[key];
          } else if (depth + 1 > MAX_DIRECTIVE_DEPTH) {
            throw new Error('Directive exceeds maximum allowed complexity');
          } else {
            sanitizeDictionaryConfig(childObj, valuePattern, state);
          }
        } else if (parentKey === 'grid' && key === 'placements') {
          if (state.ancestors.has(childObj)) {
            log.debug('sanitize deleting cyclic grid placements');
            delete record[key];
          } else {
            recordVisit(state);
            sanitizeGridPlacements(childObj as Record<string, unknown>);
          }
        } else {
          log.debug('sanitizing object', key);
          sanitizeDirectiveValue(childObj, state, key, depth + 1);
        }
        continue;
      }
    }

    log.debug('After sanitization', record);
  } finally {
    state.ancestors.delete(args);
  }
};

/**
 * Sanitizes directive objects
 *
 * @param args - Directive's JSON
 */
export const sanitizeDirective = (args: unknown): void => {
  sanitizeDirectiveValue(args, { ancestors: new WeakSet<object>(), visits: 0 });
};

/**
 * Sanitizes CSS font-family values via strict CSS Level 3 token allowlisting.
 * Allows only `ident`, closed `string`, `comma`, `whitespace`, and an optional single
 * trailing `semicolon` (preserving Mermaid's default `fontFamily` verbatim for SVG identity).
 */
export const sanitizeFontFamily = (fontFamily: unknown): string => {
  if (typeof fontFamily !== 'string') {
    return '';
  }
  if (
    fontFamily.includes('<') ||
    fontFamily.includes('>') ||
    fontFamily.includes('\0') ||
    fontFamily.includes('\n') ||
    fontFamily.includes('\r') ||
    fontFamily.includes('\\')
  ) {
    return '';
  }

  const tokens = tokenizeCss(fontFamily);
  const nonWhitespaceTokens = tokens.filter((tok) => tok.type !== 'whitespace');
  if (nonWhitespaceTokens.length === 0) {
    return '';
  }

  const endIdx =
    nonWhitespaceTokens.at(-1)?.type === 'semicolon'
      ? nonWhitespaceTokens.length - 1
      : nonWhitespaceTokens.length;
  if (endIdx === 0) {
    return '';
  }

  let hasFamilyName = false;
  for (let i = 0; i < endIdx; i++) {
    const tok = nonWhitespaceTokens[i];
    if (tok.unclosed) {
      return '';
    }
    if (tok.type === 'ident') {
      if (FONT_FAMILY_FORBIDDEN_DECODED_RE.test(tok.value)) {
        return '';
      }
      hasFamilyName = true;
      continue;
    }
    if (tok.type === 'string') {
      if (
        FONT_FAMILY_FORBIDDEN_DECODED_RE.test(tok.value) ||
        tok.value.includes('/*') ||
        tok.value.includes('*/')
      ) {
        return '';
      }
      hasFamilyName = true;
      continue;
    }
    if (tok.type === 'comma') {
      continue;
    }
    return '';
  }

  return hasFamilyName ? fontFamily : '';
};

/**
 * Single-pass O(N) CSS validation and optional depth-0 plain `@import ...;` stripping.
 * When any `@import` spans are stripped (`allowImportStrip = true`), runs one bounded
 * re-validation pass (`allowImportStrip = false`) so removing `@import` cannot splice
 * adjacent tokens into a dangerous construct.
 */
const validateAndStripCss = (
  str: string,
  allowImportStrip: boolean,
  unsafeResult: string
): string => {
  const tokens = tokenizeCss(str);

  // Pass 1: verify `{`/`}` brace balance on actual CSS tokens (ignoring braces inside
  // valid closed strings or closed comments).
  let braceDepth = 0;
  for (const tok of tokens) {
    if (tok.type === 'lbrace') {
      braceDepth++;
    } else if (tok.type === 'rbrace') {
      braceDepth--;
      if (braceDepth < 0) {
        return '{ /* ERROR: Unbalanced CSS */ }';
      }
    }
  }
  if (braceDepth !== 0) {
    return '{ /* ERROR: Unbalanced CSS */ }';
  }

  // Fail closed on HTML raw-text `</style` breakout, trim-exposed trailing `\`,
  // structural tokenizer errors, or stray backslash delimiters.
  if (str.toLowerCase().includes('</style') || hasTrailingUnescapedBackslash(str)) {
    return unsafeResult;
  }
  for (const tok of tokens) {
    if (isStructuralErrorToken(tok) || (tok.type === 'delim' && tok.value === '\\')) {
      return unsafeResult;
    }
  }

  // Pass 2: single-pass O(N) token-level security filtering + optional depth-0 `@import` stripping.
  const strippedRanges: [number, number][] = [];
  let depth = 0;
  let parenDepth = 0;
  const urlFrames: UrlFunctionFrame[] = [];
  const pendingUrlOpeners = new Set<number>();

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.type === 'lbrace') {
      depth++;
      continue;
    }
    if (tok.type === 'rbrace') {
      depth--;
      continue;
    }

    if (
      allowImportStrip &&
      depth === 0 &&
      parenDepth === 0 &&
      tok.type === 'at-keyword' &&
      tok.value.toLowerCase() === 'import' &&
      str.slice(tok.start, tok.end).toLowerCase() === '@import'
    ) {
      let semiIdx = -1;
      for (let j = i + 1; j < tokens.length; j++) {
        const candidate = tokens[j];
        if (candidate.type === 'lbrace' || candidate.type === 'rbrace') {
          break;
        }
        if (candidate.type === 'semicolon') {
          semiIdx = j;
          break;
        }
      }
      if (semiIdx !== -1) {
        strippedRanges.push([tok.start, tokens[semiIdx].end]);
        i = semiIdx;
        continue;
      }
      return unsafeResult;
    }

    if (tok.type === 'at-keyword' && tok.value.toLowerCase() === 'import') {
      return unsafeResult;
    }

    if (tok.type === 'url') {
      if (isDangerousUrlTokenValue(tok.value)) {
        return unsafeResult;
      }
      continue;
    }

    const topFrame = urlFrames.at(-1);
    if (topFrame) {
      if (tok.type === 'string') {
        if (hasDangerousCssScheme(tok.value)) {
          return unsafeResult;
        }
        continue;
      }
      if (parenDepth === topFrame.depth) {
        if (tok.type === 'comma') {
          if (topFrame.prefix.length > 0 && hasDangerousCssScheme(topFrame.prefix)) {
            return unsafeResult;
          }
          topFrame.prefix = '';
          continue;
        }
        if (
          tok.type !== 'whitespace' &&
          tok.type !== 'comment' &&
          tok.type !== 'rparen' &&
          appendUrlPrefix(topFrame, tok.value)
        ) {
          return unsafeResult;
        }
      }
    }

    if (tok.type === 'function') {
      const fnName = tok.value.toLowerCase();
      if (fnName === 'expression') {
        return unsafeResult;
      }
      parenDepth++;
      const isPendingUrl = pendingUrlOpeners.delete(i);
      if (isPendingUrl || URL_FUNCTION_NAMES.has(fnName)) {
        urlFrames.push({ depth: parenDepth, prefix: '' });
      }
      continue;
    }

    if (tok.type === 'lparen') {
      parenDepth++;
      if (pendingUrlOpeners.delete(i)) {
        urlFrames.push({ depth: parenDepth, prefix: '' });
      }
      continue;
    }

    if (tok.type === 'rparen') {
      const activeFrame = urlFrames.at(-1);
      if (activeFrame && activeFrame.depth === parenDepth) {
        urlFrames.pop();
        if (activeFrame.prefix.length > 0 && hasDangerousCssScheme(activeFrame.prefix)) {
          return unsafeResult;
        }
      }
      if (parenDepth > 0) {
        parenDepth--;
      }
      continue;
    }

    if (tok.type === 'ident') {
      const lowerIdent = tok.value.toLowerCase();
      if (LEGACY_EXEC_PROPERTIES.has(lowerIdent)) {
        const nextSig = nextSignificantIndex(tokens, i + 1);
        if (nextSig !== -1 && tokens[nextSig].type === 'colon') {
          return unsafeResult;
        }
      }
      if (lowerIdent === 'expression') {
        const nextSig = nextSignificantIndex(tokens, i + 1);
        if (nextSig !== -1 && tokens[nextSig].type === 'lparen') {
          return unsafeResult;
        }
      }
      if (URL_FUNCTION_NAMES.has(lowerIdent)) {
        const nextSig = nextSignificantIndex(tokens, i + 1);
        if (nextSig !== -1 && tokens[nextSig].type === 'lparen') {
          pendingUrlOpeners.add(nextSig);
        }
      }
    }

    const coalesced = coalesceCommentSplit(tokens, i);
    if (coalesced) {
      if (coalesced.kind === 'at-keyword' && coalesced.name === 'import') {
        return unsafeResult;
      }
      if (coalesced.kind === 'function') {
        if (coalesced.name === 'expression') {
          return unsafeResult;
        }
        if (URL_FUNCTION_NAMES.has(coalesced.name)) {
          pendingUrlOpeners.add(coalesced.lastIndex);
        }
      } else if (coalesced.kind === 'ident') {
        const nextSig = nextSignificantIndex(tokens, coalesced.lastIndex + 1);
        if (
          LEGACY_EXEC_PROPERTIES.has(coalesced.name) &&
          nextSig !== -1 &&
          tokens[nextSig].type === 'colon'
        ) {
          return unsafeResult;
        }
        if (
          coalesced.name === 'expression' &&
          nextSig !== -1 &&
          tokens[nextSig].type === 'lparen'
        ) {
          return unsafeResult;
        }
        if (
          URL_FUNCTION_NAMES.has(coalesced.name) &&
          nextSig !== -1 &&
          tokens[nextSig].type === 'lparen'
        ) {
          pendingUrlOpeners.add(nextSig);
        }
      }
    }
  }

  // Unclosed URL function before EOF -> fail closed
  if (urlFrames.length > 0) {
    return unsafeResult;
  }

  if (strippedRanges.length === 0) {
    return str;
  }

  let out = '';
  let cursor = 0;
  for (const [start, end] of strippedRanges) {
    out += str.slice(cursor, start);
    cursor = end;
  }
  out += str.slice(cursor);

  return validateAndStripCss(out, false, unsafeResult);
};

export const sanitizeCss = (str: string): string => {
  if (typeof str !== 'string') {
    return '';
  }
  const trimmed = str.trim();
  const unsafeResult =
    trimmed.startsWith('{') && trimmed.endsWith('}') ? '{ /* ERROR: Unsafe CSS */ }' : '';
  return validateAndStripCss(str, true, unsafeResult);
};
