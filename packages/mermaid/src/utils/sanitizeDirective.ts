import defaultConfig, { configKeys } from '../defaultConfig.js';
import { log } from '../logger.js';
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
const DANGEROUS_CSS_URL_SCHEMES = ['data:', 'javascript:', 'vbscript:'] as const;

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

const isAsciiHexDigit = (code: number): boolean =>
  (code >= 0x30 && code <= 0x39) ||
  (code >= 0x41 && code <= 0x46) ||
  (code >= 0x61 && code <= 0x66);

const isCssWhitespaceCode = (code: number): boolean =>
  code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d || code === 0x0c;

const isCssIdentCode = (code: number): boolean =>
  (code >= 0x61 && code <= 0x7a) ||
  (code >= 0x30 && code <= 0x39) ||
  code === 0x5f ||
  code === 0x2d;

/**
 * Strips CSS block comments (`/* ... *\/`) outside single- and double-quoted CSS
 * string literals in a single O(N) pass so `"/*"` inside a string cannot blind
 * downstream security checks.
 */
const stripCssComments = (css: string): string => {
  if (!css.includes('/*')) {
    return css;
  }
  let out = '';
  let copiedUntil = 0;
  let quote: string | undefined;
  let i = 0;
  const len = css.length;

  while (i < len) {
    const ch = css[i];
    if (quote) {
      if (ch === '\\' && i + 1 < len) {
        i += 2;
        continue;
      }
      if (ch === quote || ch === '\n' || ch === '\r' || ch === '\f') {
        quote = undefined;
      }
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      i++;
      continue;
    }
    if (ch === '/' && i + 1 < len && css[i + 1] === '*') {
      out += css.slice(copiedUntil, i);
      const end = css.indexOf('*/', i + 2);
      if (end === -1) {
        return out;
      }
      i = end + 2;
      copiedUntil = i;
      continue;
    }
    i++;
  }

  return copiedUntil === 0 ? css : out + css.slice(copiedUntil);
};

/**
 * Decodes CSS backslash escapes (including up to 6-digit hex escapes) in a single O(N) pass
 * for security detection.
 */
const decodeCssEscapes = (css: string): string => {
  if (!css.includes('\\')) {
    return css;
  }
  let out = '';
  let i = 0;
  while (i < css.length) {
    const ch = css[i];
    if (ch !== '\\' || i + 1 >= css.length) {
      out += ch;
      i++;
      continue;
    }
    const nextCode = css.charCodeAt(i + 1);
    if (isAsciiHexDigit(nextCode)) {
      let end = i + 2;
      const limit = Math.min(css.length, i + 7);
      while (end < limit && isAsciiHexDigit(css.charCodeAt(end))) {
        end++;
      }
      const codePoint = Number.parseInt(css.slice(i + 1, end), 16);
      if (codePoint > 0 && codePoint <= 0x10ffff) {
        out += String.fromCodePoint(codePoint);
      }
      // CSS consumes one optional trailing whitespace after a hex escape (CRLF counts as one)
      if (end < css.length && isCssWhitespaceCode(css.charCodeAt(end))) {
        if (css.charCodeAt(end) === 0x0d && css.charCodeAt(end + 1) === 0x0a) {
          end += 2;
        } else {
          end += 1;
        }
      }
      i = end;
    } else if (nextCode === 0x0a || nextCode === 0x0c) {
      // Escaped line break inside CSS string
      i += 2;
    } else if (nextCode === 0x0d) {
      i += css.charCodeAt(i + 2) === 0x0a ? 3 : 2;
    } else {
      out += css[i + 1];
      i += 2;
    }
  }
  return out;
};

const hasDangerousCssUrlInNormalized = (norm: string): boolean => {
  let searchFrom = 0;
  while (searchFrom < norm.length) {
    const idx = norm.indexOf('url', searchFrom);
    if (idx === -1) {
      return false;
    }
    searchFrom = idx + 3;
    if (idx > 0 && isCssIdentCode(norm.charCodeAt(idx - 1))) {
      continue;
    }
    let pos = idx + 3;
    while (pos < norm.length && isCssWhitespaceCode(norm.charCodeAt(pos))) {
      pos++;
    }
    if (norm[pos] !== '(') {
      continue;
    }
    pos++;
    // Skip leading whitespace, control chars, and opening quotes
    while (pos < norm.length) {
      const code = norm.charCodeAt(pos);
      if (code <= 0x20 || code === 0x22 || code === 0x27) {
        pos++;
      } else {
        break;
      }
    }
    // Collect up to 16 non-whitespace/non-control chars up to ')' to inspect the scheme
    let schemePrefix = '';
    let scan = pos;
    while (scan < norm.length && schemePrefix.length < 16) {
      const code = norm.charCodeAt(scan);
      if (code === 0x29 || code === 0x22 || code === 0x27) {
        break;
      }
      if (code > 0x20) {
        schemePrefix += norm[scan];
      }
      scan++;
    }
    if (DANGEROUS_CSS_URL_SCHEMES.some((scheme) => schemePrefix.startsWith(scheme))) {
      return true;
    }
  }
  return false;
};

/**
 * Returns true if a string contains a CSS `url(...)` with a dangerous scheme
 * (`data:`, `javascript:`, or `vbscript:`), accounting for mixed case, quotes,
 * whitespace, control characters, CSS comments, and backslash escapes.
 */
export const hasDangerousCssUrl = (str: string): boolean => {
  if (typeof str !== 'string') {
    return false;
  }
  const normalizedRaw = decodeCssEscapes(str).toLowerCase();
  if (hasDangerousCssUrlInNormalized(normalizedRaw)) {
    return true;
  }
  if (!str.includes('/*')) {
    return false;
  }
  const normalizedNoComments = decodeCssEscapes(stripCssComments(str)).toLowerCase();
  return hasDangerousCssUrlInNormalized(normalizedNoComments);
};

const hasAtImportInNormalized = (norm: string): boolean => {
  let searchFrom = 0;
  while (searchFrom < norm.length) {
    const idx = norm.indexOf('@import', searchFrom);
    if (idx === -1) {
      return false;
    }
    const afterIdx = idx + 7;
    if (afterIdx >= norm.length || !isCssIdentCode(norm.charCodeAt(afterIdx))) {
      return true;
    }
    searchFrom = afterIdx;
  }
  return false;
};

const hasCssExpressionInNormalized = (norm: string): boolean => {
  let searchFrom = 0;
  while (searchFrom < norm.length) {
    const idx = norm.indexOf('expression', searchFrom);
    if (idx === -1) {
      return false;
    }
    searchFrom = idx + 10;
    if (idx > 0 && isCssIdentCode(norm.charCodeAt(idx - 1))) {
      continue;
    }
    let pos = idx + 10;
    while (pos < norm.length && norm.charCodeAt(pos) <= 0x20) {
      pos++;
    }
    if (norm[pos] === '(') {
      return true;
    }
  }
  return false;
};

/**
 * Strips plain, brace-free `@import ...;` rules in a single O(N) pass so legitimate
 * rules alongside an `@import` can survive while remaining obfuscated `@import`s are
 * caught by the normalized check.
 */
const stripPlainAtImports = (css: string): string => {
  const lower = css.toLowerCase();
  if (!lower.includes('@import')) {
    return css;
  }
  let out = '';
  let cursor = 0;
  let searchFrom = 0;
  while (searchFrom < css.length) {
    const idx = lower.indexOf('@import', searchFrom);
    if (idx === -1) {
      break;
    }
    const afterIdx = idx + 7;
    if (afterIdx < css.length && isCssIdentCode(lower.charCodeAt(afterIdx))) {
      searchFrom = afterIdx;
      continue;
    }
    let end = afterIdx;
    let quote: string | undefined;
    let sawBrace = false;
    while (end < css.length) {
      const ch = css[end];
      if (quote) {
        if (ch === '\\' && end + 1 < css.length) {
          end += 2;
          continue;
        }
        if (ch === quote) {
          quote = undefined;
        }
      } else {
        if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === '{' || ch === '}') {
          sawBrace = true;
          break;
        } else if (ch === ';') {
          end++;
          break;
        }
      }
      end++;
    }
    if (sawBrace) {
      // Leave intact so the subsequent normalized security check rejects the whole string
      searchFrom = afterIdx;
      continue;
    }
    out += css.slice(cursor, idx);
    cursor = end;
    searchFrom = end;
  }
  return out + css.slice(cursor);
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

const hasUnsafeCssInNormalized = (norm: string): boolean =>
  hasAtImportInNormalized(norm) ||
  hasCssExpressionInNormalized(norm) ||
  hasDangerousCssUrlInNormalized(norm);

/**
 * Sanitizes CSS font-family values to prevent breaking out of CSS rules or inline `style` attributes.
 * Allows an optional single trailing `;` (matching Mermaid's default `fontFamily` config) while
 * rejecting any interior `;`, `:`, parentheses, comments, escapes, braces, angle brackets, or newlines.
 */
export const sanitizeFontFamily = (fontFamily: unknown): string => {
  if (typeof fontFamily !== 'string') {
    return '';
  }
  const sanitized = sanitizeCss(fontFamily);
  const trimmed = sanitized.trim();
  const body = trimmed.endsWith(';') ? trimmed.slice(0, -1).trimEnd() : trimmed;
  if (!body || body.includes('/*') || body.includes('*/') || /[\0\n\r():;<>\\{}]/.test(body)) {
    return '';
  }
  return sanitized;
};

export const sanitizeCss = (str: string): string => {
  if (typeof str !== 'string') {
    return '';
  }

  let startCnt = 0;
  let endCnt = 0;

  for (const element of str) {
    if (startCnt < endCnt) {
      return '{ /* ERROR: Unbalanced CSS */ }';
    }
    if (element === '{') {
      startCnt++;
    } else if (element === '}') {
      endCnt++;
    }
  }
  if (startCnt !== endCnt) {
    return '{ /* ERROR: Unbalanced CSS */ }';
  }

  const stripped = stripPlainAtImports(str);
  const normalizedRaw = decodeCssEscapes(stripped).toLowerCase();
  const normalizedNoComments = stripped.includes('/*')
    ? decodeCssEscapes(stripCssComments(stripped)).toLowerCase()
    : normalizedRaw;
  if (
    hasUnsafeCssInNormalized(normalizedRaw) ||
    (normalizedNoComments !== normalizedRaw && hasUnsafeCssInNormalized(normalizedNoComments))
  ) {
    const trimmed = str.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      return '{ /* ERROR: Unsafe CSS */ }';
    }
    return '';
  }

  return stripped;
};
