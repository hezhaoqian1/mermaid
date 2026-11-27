import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as configApi from '../config.js';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import { mermaidAPI } from '../mermaidAPI.js';
import type { CssToken } from '../utils/cssTokenizer.js';
import { hasDangerousCssScheme, tokenizeCss } from '../utils/cssTokenizer.js';
import {
  hasDangerousCssUrl,
  sanitizeCss,
  sanitizeDirective,
  sanitizeFontFamily,
} from '../utils/sanitizeDirective.js';

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d_2b_79_f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function nextSignificantToken(
  tokens: readonly CssToken[],
  fromIndex: number
): CssToken | undefined {
  for (let i = fromIndex + 1; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.type !== 'whitespace' && tok.type !== 'comment') {
      return tok;
    }
  }
  return undefined;
}

function assertSanitizedCssTokensSafe(css: string): void {
  if (!css || css === '{ /* ERROR: Unbalanced CSS */ }' || css === '{ /* ERROR: Unsafe CSS */ }') {
    return;
  }
  expect(hasDangerousCssUrl(css)).toBe(false);
  expect(css.toLowerCase()).not.toContain('</style');
  const tokens = tokenizeCss(css);
  for (const [idx, tok] of tokens.entries()) {
    expect(tok.type, `Unexpected malformed token ${tok.type} in sanitized CSS`).not.toBe(
      'bad-string'
    );
    expect(tok.type, `Unexpected malformed token ${tok.type} in sanitized CSS`).not.toBe('bad-url');
    expect(tok.unclosed, `Unexpected unclosed ${tok.type} token in sanitized CSS`).not.toBe(true);
    expect(tok.type === 'delim' && tok.value === '\\').toBe(false);

    const lower = tok.value.toLowerCase();
    if (tok.type === 'at-keyword') {
      expect(lower).not.toBe('import');
    }
    if (tok.type === 'function') {
      expect(lower).not.toBe('expression');
    }
    if (tok.type === 'url') {
      expect(hasDangerousCssScheme(tok.value)).toBe(false);
    }
    if (tok.type === 'ident' && (lower === '-moz-binding' || lower === 'behavior')) {
      const next = nextSignificantToken(tokens, idx);
      expect(next?.type).not.toBe('colon');
    }
  }
}

describe('PR #1D CSS Syntax Level 3 Tokenizer & Adversarial Bypass Corpus', () => {
  let originalGetBBox: PropertyDescriptor | undefined;
  let originalGetComputedTextLength: PropertyDescriptor | undefined;
  let originalImageComplete: PropertyDescriptor | undefined;
  let renderCounter = 0;

  const nextId = (prefix: string): string => `${prefix}-${++renderCounter}`;

  beforeAll(() => {
    addDiagrams();
    originalGetBBox = Object.getOwnPropertyDescriptor(Element.prototype, 'getBBox');
    originalGetComputedTextLength = Object.getOwnPropertyDescriptor(
      Element.prototype,
      'getComputedTextLength'
    );
    originalImageComplete = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'complete');

    Object.defineProperty(Element.prototype, 'getBBox', {
      configurable: true,
      writable: true,
      value: () => ({ x: 0, y: 0, width: 120, height: 40 }),
    });
    Object.defineProperty(Element.prototype, 'getComputedTextLength', {
      configurable: true,
      writable: true,
      value: () => 80,
    });
    Object.defineProperty(HTMLImageElement.prototype, 'complete', {
      configurable: true,
      get: () => true,
    });
  });

  afterAll(() => {
    mermaidAPI.globalReset();
    if (originalGetBBox) {
      Object.defineProperty(Element.prototype, 'getBBox', originalGetBBox);
    } else {
      Reflect.deleteProperty(Element.prototype, 'getBBox');
    }
    if (originalGetComputedTextLength) {
      Object.defineProperty(
        Element.prototype,
        'getComputedTextLength',
        originalGetComputedTextLength
      );
    } else {
      Reflect.deleteProperty(Element.prototype, 'getComputedTextLength');
    }
    if (originalImageComplete) {
      Object.defineProperty(HTMLImageElement.prototype, 'complete', originalImageComplete);
    } else {
      Reflect.deleteProperty(HTMLImageElement.prototype, 'complete');
    }
  });

  beforeEach(() => {
    document.body.innerHTML = '';
    mermaidAPI.initialize({
      securityLevel: 'strict',
      logLevel: 'fatal',
      flowchart: { htmlLabels: true },
    });
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  describe('1. String-first & comment-swallowing bypasses', () => {
    it('tokenizes quoted "/*" and \'/*\' as strings so subsequent dangerous urls are never swallowed', () => {
      const doubleQuoted = 'a { content: "/*"; background: url(javascript:alert(1)); }';
      const tokens = tokenizeCss(doubleQuoted);
      expect(tokens.some((tok) => tok.type === 'string' && tok.value === '/*')).toBe(true);
      expect(tokens.some((tok) => tok.type === 'comment')).toBe(false);
      expect(hasDangerousCssUrl(doubleQuoted)).toBe(true);
      expect(sanitizeCss(doubleQuoted)).toBe('');

      const singleQuoted =
        'a { content: \'/*\'; background: url("data:text/html,<script>alert(1)</script>"); }';
      expect(hasDangerousCssUrl(singleQuoted)).toBe(true);
      expect(sanitizeCss(singleQuoted)).toBe('');
    });

    it('fails closed on unclosed comments and unclosed strings at EOF', () => {
      const unclosedComment = 'a { color: red; } /* unclosed';
      const commentTokens = tokenizeCss(unclosedComment);
      expect(commentTokens.some((tok) => tok.type === 'comment' && tok.unclosed === true)).toBe(
        true
      );
      expect(sanitizeCss(unclosedComment)).toBe('');

      const unclosedCommentAndBrace = 'a { color: red; /* unclosed';
      expect(
        tokenizeCss(unclosedCommentAndBrace).some(
          (tok) => tok.type === 'comment' && tok.unclosed === true
        )
      ).toBe(true);
      expect(sanitizeCss(unclosedCommentAndBrace)).not.toContain('color: red');

      const unclosedString = 'a { color: red; } .b { content: "unclosed';
      const stringTokens = tokenizeCss(unclosedString);
      expect(stringTokens.some((tok) => tok.type === 'string' && tok.unclosed === true)).toBe(true);
      expect(sanitizeCss(unclosedString)).not.toContain('unclosed');

      const balancedWithUnclosedString = 'a { color: red; } "unclosed';
      expect(sanitizeCss(balancedWithUnclosedString)).toBe('');
    });

    it('does not treat /* inside an unquoted benign url(...) as a comment', () => {
      const input = 'a { background: url(https://example.com/a/*b); }';
      const tokens = tokenizeCss(input);
      expect(tokens.some((tok) => tok.type === 'comment')).toBe(false);
      expect(
        tokens.some((tok) => tok.type === 'url' && tok.value === 'https://example.com/a/*b')
      ).toBe(true);
      expect(hasDangerousCssUrl(input)).toBe(false);
      expect(sanitizeCss(input)).toBe(input);
    });
  });

  describe('2. W3C CSS Syntax Level 3 escape & input preprocessing edge cases', () => {
    it('decodes 1-6 digit hex escapes, non-hex escapes, and whitespace/CRLF/FF terminators to block attacks', () => {
      const payloads = [
        'a { background: \\75\\72\\6c(javascript:alert(1)); }',
        'a { background: \\000075rl("data:text/html,x"); }',
        'a { background: \\75 rl(javascript:alert(1)); }',
        'a { background: \\75\r\nrl(vbscript:x); }',
        'a { background: \\75\frl(javascript:alert(1)); }',
        'a { background: \\u\\r\\l(javascript:alert(1)); }',
        'a { background: url(java\\73 cript:alert(1)); }',
        'a { background: url("java\\73 cript:alert(1)"); }',
        '@\\69mport "evil.css";',
        '@im\\70 ort "evil.css";',
        'a { width: exp\\72 ession(alert(1)); }',
        'a { width: exp\\000072ession(alert(1)); }',
      ];

      for (const payload of payloads) {
        expect(sanitizeCss(payload), `Expected payload to be blocked: ${payload}`).toBe('');
      }

      // Per W3C CSS Syntax Level 3 §4.3.7, `e` is a hex digit so `\72e` decodes to U+072E.
      const hexConsumesE = tokenizeCss('exp\\72ession(');
      expect(hexConsumesE[0]).toMatchObject({ type: 'function', value: 'exp\u072Ession' });

      expect(hasDangerousCssUrl('\\75\\72\\6c(javascript:alert(1))')).toBe(true);
      expect(hasDangerousCssUrl('\\000075rl("data:text/html,x")')).toBe(true);
      expect(hasDangerousCssUrl('\\75 rl(javascript:alert(1))')).toBe(true);
      expect(hasDangerousCssUrl('\\75\r\nrl(vbscript:x)')).toBe(true);
      expect(hasDangerousCssUrl('\\75\frl(javascript:alert(1))')).toBe(true);
      expect(hasDangerousCssUrl('\\u\\r\\l(javascript:alert(1))')).toBe(true);
      expect(hasDangerousCssUrl('url(java\\73 cript:alert(1))')).toBe(true);
      expect(hasDangerousCssUrl('url("java\\73 cript:alert(1)")')).toBe(true);

      const escapedAtImport = tokenizeCss('@im\\70 ort "evil.css";');
      expect(escapedAtImport[0]).toMatchObject({ type: 'at-keyword', value: 'import' });
    });

    it('maps out-of-range hex, zero escape, lone surrogates, and raw NUL to U+FFFD and treats trailing EOF backslash as delim', () => {
      const edgeEscapes = ['\\110000', '\\0', '\\D800', '\\DFFF', 'a\u0000b'];
      for (const raw of edgeEscapes) {
        const tokens = tokenizeCss(raw);
        expect(tokens.length).toBeGreaterThan(0);
        const joined = tokens.map((tok) => tok.value).join('');
        expect(joined).toContain('\uFFFD');
      }

      // Trailing backslash at EOF must emit a `delim('\\')` token (never merged into an `ident`).
      const trailingBare = tokenizeCss('\\');
      expect(trailingBare.at(-1)).toMatchObject({ type: 'delim', value: '\\' });

      const trailingAfterSpace = tokenizeCss('Arial \\');
      expect(trailingAfterSpace.at(-1)).toMatchObject({ type: 'delim', value: '\\' });
      const hasBackslashIdent = trailingAfterSpace.some(
        (tok) => tok.type === 'ident' && tok.value.includes('\\')
      );
      expect(hasBackslashIdent).toBe(false);

      const trailingAfterIdent = tokenizeCss('foo\\');
      expect(trailingAfterIdent[0]).toMatchObject({ type: 'ident', value: 'foo' });
      expect(trailingAfterIdent.at(-1)).toMatchObject({ type: 'delim', value: '\\' });

      const strBackslashEof = tokenizeCss('"abc\\');
      expect(strBackslashEof[0]).toMatchObject({ type: 'string', value: 'abc', unclosed: true });
      expect(sanitizeCss('a { content: "abc\\')).not.toContain('abc');
    });

    it('handles escaped newlines inside strings as line continuations and blocks split schemes', () => {
      const splitSchemes = [
        'a { background: url("java\\\nscript:alert(1)"); }',
        'a { background: url("da\\\r\nta:text/html,x"); }',
        'a { background: url("vb\\\fscript:x"); }',
      ];

      for (const payload of splitSchemes) {
        expect(hasDangerousCssUrl(payload)).toBe(true);
        expect(sanitizeCss(payload)).toBe('');
      }

      const strTokens = tokenizeCss('"java\\\nscript:alert(1)"');
      expect(strTokens[0]?.type).toBe('string');
      expect(strTokens[0]?.value).toBe('javascript:alert(1)');
    });

    it('does NOT treat an escaped newline outside a string as a line continuation', () => {
      const tokens = tokenizeCss('foo\\\nbar');
      expect(tokens.some((tok) => tok.type === 'ident' && tok.value === 'foobar')).toBe(false);
      expect(tokens.some((tok) => tok.type === 'ident' && tok.value === 'foo')).toBe(true);
      expect(tokens.some((tok) => tok.type === 'ident' && tok.value === 'bar')).toBe(true);
    });
  });

  describe('3. URL disambiguation, CSS Images 4 carriers & malformed URL/string tokens', () => {
    it('blocks dangerous unquoted url(), quoted url(), and CSS Images 4 bare-string carriers (including nested parens)', () => {
      const dangerousCarriers = [
        'a { background: url(javascript:alert(1)); }',
        'a { background: url(  data:text/html,x  ); }',
        'a { background: url(vbscript:msgbox(1)); }',
        'a { background: url("javascript:alert(1)"); }',
        'a { background: url( "data:text/html,x" /* comment */ ); }',
        "a { background: url(\t'JaVa\tScRiPt:alert(1)'); }",
        'a { background: src("javascript:alert(1)"); }',
        'a { background: image-set("data:image/svg+xml,<svg/>" 1x); }',
        "a { background: -webkit-image-set('vbscript:msgbox(1)' 1x); }",
        'a { background: image-set(url("data:text/html,x") 2x); }',
        'a { background: image-set(url("https://example.com/ok.png") 1x, "javascript:alert(1)" 2x); }',
        'a { background: image-set(type("image/png") "data:text/html,x" 1x); }',
        'a { background: \\69mage-set("ja\\76 ascript:alert(1)" 1x); }',
        `a { background: u/**/rl(${' '.repeat(40)}javascript:alert(1)); }`,
        `a { background: url (${' '.repeat(40)}javascript:alert(1)); }`,
      ];

      for (const css of dangerousCarriers) {
        expect(hasDangerousCssUrl(css), `Expected dangerous URL detection for: ${css}`).toBe(true);
        expect(sanitizeCss(css), `Expected sanitizeCss rejection for: ${css}`).toBe('');
      }

      expect(hasDangerousCssScheme('javascript:alert(1)')).toBe(true);
      expect(hasDangerousCssScheme('  JaVa\tScRiPt:alert(1)')).toBe(true);
      expect(hasDangerousCssScheme('vbscript:msgbox(1)')).toBe(true);
      expect(hasDangerousCssScheme('data:text/html,<script>')).toBe(true);
      expect(hasDangerousCssScheme('https://example.com/bg.png')).toBe(false);
      expect(hasDangerousCssScheme('#arrowhead')).toBe(false);
    });

    it('fails closed on malformed bad-url (including comment before quoted url) and bad-string tokens', () => {
      expect(tokenizeCss('url(foo bar)').some((tok) => tok.type === 'bad-url')).toBe(true);
      expect(tokenizeCss('url(a"b)').some((tok) => tok.type === 'bad-url')).toBe(true);
      expect(
        tokenizeCss('url( /* comment */ "javascript:alert(1)" )').some(
          (tok) => tok.type === 'bad-url'
        )
      ).toBe(true);
      expect(tokenizeCss('"unterminated\n').some((tok) => tok.type === 'bad-string')).toBe(true);

      const unclosedUrlTokens = tokenizeCss('url(unclosed');
      expect(
        unclosedUrlTokens.some(
          (tok) => tok.type === 'bad-url' || (tok.type === 'url' && tok.unclosed === true)
        )
      ).toBe(true);

      expect(sanitizeCss('a { background: url(foo bar); }')).toBe('');
      expect(sanitizeCss('a { background: url(a"b); }')).toBe('');
      expect(
        sanitizeCss('a { background: url( /* comment */ "data:text/html,x" /* comment */ ); }')
      ).toBe('');
      expect(sanitizeCss('a { background: url(unclosed')).not.toContain('url(unclosed');
      const unterminatedSanitized = sanitizeCss('a { content: "unterminated\n"; }');
      expect(
        unterminatedSanitized === '' ||
          unterminatedSanitized === '{ /* ERROR: Unbalanced CSS */ }' ||
          unterminatedSanitized === '{ /* ERROR: Unsafe CSS */ }'
      ).toBe(true);
      expect(unterminatedSanitized).not.toContain('content');
    });

    it('allows benign URLs and benign image-set() rules intact', () => {
      const benignCases = [
        'a { background: url("https://example.com/bg.png"); }',
        'a { marker-end: url(#arrowhead); }',
        'a { background: image-set("https://example.com/a.png" 1x); }',
      ];

      for (const css of benignCases) {
        expect(hasDangerousCssUrl(css)).toBe(false);
        expect(sanitizeCss(css)).toBe(css);
      }
    });
  });

  describe('4. Dangerous at-rules, legacy execution properties & CDO/CDC', () => {
    it('strips depth-0 benign @import rules while preserving surrounding valid rules', () => {
      const withStringImport = sanitizeCss('@import "a.css"; .node { fill: red; }');
      expect(withStringImport).toContain('.node { fill: red; }');
      expect(withStringImport).not.toMatch(/@import\b/i);

      const withUrlImport = sanitizeCss(
        '@import url("https://example.com/a.css"); .node { stroke: blue; }'
      );
      expect(withUrlImport).toContain('.node { stroke: blue; }');
      expect(withUrlImport).not.toMatch(/@import\b/i);
    });

    it('rejects or safely strips obfuscated, nested, braced, and unterminated @import rules', () => {
      const dangerousImports = [
        'a { @import "evil.css"; }',
        '@\\69mport url(https://evil.example/a.css) { }',
        '@import "unterminated',
      ];

      for (const css of dangerousImports) {
        const sanitized = sanitizeCss(css);
        expect(sanitized).not.toContain('evil.css');
        expect(sanitized).not.toContain('evil.example');
        assertSanitizedCssTokensSafe(sanitized);
      }
    });

    it('blocks @import token-splicing bypasses and </style> raw-text HTML breakouts', () => {
      const splicedPayloads = [
        '@im@import "x";port "https://evil.example/a.css";',
        'background: u@import "x";rl("javascript:alert(1)");',
        'background: expr@import "x";ession(alert(1));',
        '-moz-binding @import "x"; : url("https://evil.example/x.xml");',
        '.a { color: red; } /@import "x";* ',
      ];

      for (const payload of splicedPayloads) {
        const sanitized = sanitizeCss(payload);
        expect(
          sanitized === '' ||
            sanitized === '{ /* ERROR: Unsafe CSS */ }' ||
            sanitized === '{ /* ERROR: Unbalanced CSS */ }',
          `Expected fail-closed rejection for @import splice: ${payload} (got: ${sanitized})`
        ).toBe(true);
        const lower = sanitized.toLowerCase();
        expect(lower).not.toContain('@import');
        expect(lower).not.toContain('url(');
        expect(lower).not.toContain('expression(');
        expect(lower).not.toContain('-moz-binding');
        assertSanitizedCssTokensSafe(sanitized);
      }

      const styleBreakoutPayloads = [
        '.a { content: "</style><img src=x onerror=alert(1)>"; }',
        '.a { /* </style><script>alert(1)</script> */ color: red; }',
      ];
      for (const payload of styleBreakoutPayloads) {
        const sanitized = sanitizeCss(payload);
        expect(
          sanitized === '' || sanitized === '{ /* ERROR: Unsafe CSS */ }',
          `Expected fail-closed rejection for </style> breakout: ${payload} (got: ${sanitized})`
        ).toBe(true);
        expect(sanitized.toLowerCase()).not.toContain('</style');
      }
    });

    it('blocks expression(), -moz-binding, and behavior legacy execution properties', () => {
      const legacyAttacks = [
        'a { width: expression(alert(1)); }',
        'a { -moz-binding: url("https://evil.example/xbl.xml#xss"); }',
        'a { -moz-binding /* x */ : url("https://evil.example/xbl.xml#xss"); }',
        'a { behavior: url("https://evil.example/evil.htc"); }',
        'a { -\\6doz-binding: url("https://evil.example/xbl.xml#xss"); }',
        'a { \\62 ehavior: url("https://evil.example/evil.htc"); }',
        'a { \\000062ehavior: url("https://evil.example/evil.htc"); }',
      ];

      for (const css of legacyAttacks) {
        expect(sanitizeCss(css), `Expected legacy attack to be blocked: ${css}`).toBe('');
      }
    });

    it('handles CDO/CDC (<!-- and -->) cleanly without hangs or bypasses', () => {
      const tokens = tokenizeCss('<!-- .a { color: red; } -->');
      expect(tokens.some((tok) => tok.type === 'delim' && tok.value === '<!--')).toBe(true);
      expect(tokens.some((tok) => tok.type === 'delim' && tok.value === '-->')).toBe(true);
      expect(sanitizeCss('<!-- .a { background: url(javascript:alert(1)); } -->')).toBe('');
    });
  });

  describe('5. Token-level brace balance', () => {
    it('preserves valid braces inside closed strings and closed comments', () => {
      const closingInString = '.a::after { content: "}"; }';
      const openingInString = '.a::before { content: "{"; }';
      const bracesInComment = '.a { /* } { */ color: green; }';

      expect(sanitizeCss(closingInString)).toBe(closingInString);
      expect(sanitizeCss(openingInString)).toBe(openingInString);
      expect(sanitizeCss(bracesInComment)).toBe(bracesInComment);
    });

    it('rejects unbalanced braces outside strings/comments and fails closed on trailing backslash breakout', () => {
      expect(sanitizeCss('.a { color: red;')).toBe('{ /* ERROR: Unbalanced CSS */ }');
      expect(sanitizeCss('.a { color: red; } }')).toBe('{ /* ERROR: Unbalanced CSS */ }');
      expect(sanitizeCss('} .a { color: red; }')).toBe('{ /* ERROR: Unbalanced CSS */ }');

      // Trailing backslash can escape the closing `}` of enclosing `:root { ... }` or `compileCSS`.
      const trailingBackslashPayloads = [
        '.a { color: red } \\',
        'color: red \\',
        '{ color: red } \\',
        '.a { color: red } \\   ',
        '{ color: red \\\n }',
      ];
      for (const payload of trailingBackslashPayloads) {
        const sanitized = sanitizeCss(payload);
        expect(
          sanitized === '' || sanitized === '{ /* ERROR: Unsafe CSS */ }',
          `Expected fail-closed rejection for: ${payload} (got: ${sanitized})`
        ).toBe(true);
      }
    });
  });

  describe('6. sanitizeFontFamily strict token allowlist', () => {
    it('preserves default Mermaid fontFamily and CJK/multi-word font lists verbatim', () => {
      expect(sanitizeFontFamily('"trebuchet ms", verdana, arial, sans-serif;')).toBe(
        '"trebuchet ms", verdana, arial, sans-serif;'
      );
      expect(sanitizeFontFamily('"PingFang SC", "Microsoft YaHei", Noto Sans, sans-serif')).toBe(
        '"PingFang SC", "Microsoft YaHei", Noto Sans, sans-serif'
      );
    });

    it('rejects comments, functions, at-rules, interior semicolons, braces, tags, bad strings, and empty values', () => {
      const invalidFonts = [
        'arial /* x */',
        'url(https://evil.example/font.woff)',
        'url(javascript:alert(1))',
        'expression(alert(1))',
        '@import "evil.css"',
        'arial; color: red',
        'arial: bold',
        'arial { color: red }',
        'arial } body {',
        'Arial \\',
        'Arial \\}',
        'Arial \\7d ',
        '"a; } body { color: red"',
        '"/*"',
        '<script>alert(1)</script>',
        '"unterminated\n',
        '"unclosed',
        ';',
        ',,',
        '   ',
        '',
      ];

      for (const badFont of invalidFonts) {
        expect(sanitizeFontFamily(badFont), `Expected fontFamily rejection for: ${badFont}`).toBe(
          ''
        );

        const directive: Record<string, unknown> = { fontFamily: badFont };
        sanitizeDirective(directive);
        expect(directive.fontFamily === undefined || directive.fontFamily === '').toBe(true);
      }
    });

    it('preserves benign non-CSS apostrophes and /* globs in configApi.sanitize while blocking URL payloads', () => {
      expect(hasDangerousCssUrl("%b '%y")).toBe(false);
      expect(hasDangerousCssUrl("user's-branch")).toBe(false);
      expect(hasDangerousCssUrl('src/*')).toBe(false);

      const benignConfig = {
        gantt: { axisFormat: "%b '%y" },
        gitGraph: { mainBranchName: "user's-branch" },
        title: 'src/*',
      };
      configApi.sanitize(benignConfig);
      expect(benignConfig.gantt.axisFormat).toBe("%b '%y");
      expect(benignConfig.gitGraph.mainBranchName).toBe("user's-branch");
      expect(benignConfig.title).toBe('src/*');

      expect(hasDangerousCssUrl("' url(javascript:alert(1))")).toBe(true);
      expect(hasDangerousCssUrl('/* url(javascript:alert(1))')).toBe(true);

      const dangerousConfig: Record<string, unknown> = {
        quoteAttack: "' url(javascript:alert(1))",
        commentAttack: '/* url(javascript:alert(1))',
      };
      configApi.sanitize(dangerousConfig);
      expect(dangerousConfig.quoteAttack).toBeUndefined();
      expect(dangerousConfig.commentAttack).toBeUndefined();
    });
  });

  describe('7. End-to-end mermaidAPI.render strict-mode CSS integration', () => {
    it('neutralizes quoted "/*", image-set("data:..."), hex @import, and -moz-binding during strict render', async () => {
      const parser = new DOMParser();

      const cases: { name: string; diagram: string; sentinel: string }[] = [
        {
          name: 'quoted-comment-url-init',
          sentinel: 'SafeNodeA',
          diagram: [
            '%%{init: {"themeCSS": ".a { content: \\"/*\\"; background: url(javascript:alert(1)); }"}}%%',
            'flowchart TD',
            '  A[SafeNodeA] --> B[EndA]',
          ].join('\n'),
        },
        {
          name: 'image-set-data-frontmatter',
          sentinel: '中文节点B',
          diagram: [
            '---',
            'config:',
            '  themeCSS: ".node { background: image-set(\\"data:image/svg+xml;base64,PHN2Zy8+\\" 1x); }"',
            '---',
            'flowchart TD',
            '  A[中文节点B] --> B[完成]',
          ].join('\n'),
        },
        {
          name: 'hex-import-moz-binding-init',
          sentinel: 'SafeNodeC',
          diagram: [
            '%%{init: {"themeCSS": "@\\\\69mport url(https://evil.example/a.css); .a { -moz-binding: url(https://evil.example/x.xml); }"}}%%',
            'flowchart TD',
            '  A[SafeNodeC] --> B[EndC]',
          ].join('\n'),
        },
        {
          name: 'behavior-frontmatter',
          sentinel: 'SafeNodeD',
          diagram: [
            '---',
            'config:',
            '  themeCSS: ".a { -moz-binding /* c */ : url(https://evil.example/x.xml); behavior: url(https://evil.example/e.htc); }"',
            '---',
            'flowchart TD',
            '  A[SafeNodeD] --> B[EndD]',
          ].join('\n'),
        },
      ];

      for (const testCase of cases) {
        const { svg } = await mermaidAPI.render(nextId(testCase.name), testCase.diagram);
        expect(svg).toContain('<svg');
        expect(svg).not.toContain('Syntax error in text');
        expect(svg).toContain(testCase.sentinel);
        expect(svg).not.toContain('evil.example');

        const doc = parser.parseFromString(svg, 'text/html');
        for (const styleEl of [...doc.querySelectorAll('style')]) {
          assertSanitizedCssTokensSafe(styleEl.textContent ?? '');
        }
      }
    });
  });

  describe('8. Seeded deterministic CSS fuzzer & linear O(N) performance budget', () => {
    it('passes 240 seeded adversarial CSS fuzz inputs with monotonic offsets and zero bypasses', () => {
      const rand = createSeededRng(0x01_dc_55);
      const fragments = [
        '"',
        "'",
        '/*',
        '*/',
        '\\75',
        '\\72',
        '\\6c',
        '\\000075',
        '\\\n',
        '\\\r\n',
        '\f',
        '\u0000',
        'url(',
        'image-set(',
        'src(',
        '-webkit-image-set(',
        '@import ',
        '@\\69mport ',
        'expression(',
        '-moz-binding:',
        'behavior:',
        '<!--',
        '-->',
        '{',
        '}',
        '(',
        ')',
        ';',
        ':',
        'javascript:alert(1)',
        'data:text/html,x',
        'vbscript:msgbox(1)',
        'color:red',
        'content:"/*"',
      ] as const;

      for (let caseIdx = 0; caseIdx < 240; caseIdx++) {
        const count = 4 + Math.floor(rand() * 14);
        let input = '';
        for (let partIdx = 0; partIdx < count; partIdx++) {
          input += fragments[Math.floor(rand() * fragments.length)];
        }

        const tokens = tokenizeCss(input);
        expect(tokens.length).toBeGreaterThan(0);
        expect(tokens[0].start).toBe(0);

        let prevEnd = 0;
        for (const tok of tokens) {
          expect(tok.start).toBe(prevEnd);
          expect(tok.start).toBeLessThanOrEqual(tok.end);
          expect(tok.end).toBeLessThanOrEqual(input.length);
          prevEnd = tok.end;
        }
        expect(prevEnd).toBe(input.length);

        const sanitized = sanitizeCss(input);
        assertSanitizedCssTokensSafe(sanitized);
      }
    });

    it('processes 50KB adversarial CSS inputs in strictly O(N) time (<100ms each)', () => {
      // Warm up JIT once.
      const warmup = '.a { content: "/*"; color: red; }';
      tokenizeCss(warmup);
      hasDangerousCssUrl(warmup);
      sanitizeCss(warmup);

      const adversarialPayloads = [
        '.a{content:"/*"}'.repeat(3_200),
        `${'\\75\\72\\6c '.repeat(5_000)}(x)`,
        'url('.repeat(12_500),
        `a{b:"${'\\\n'.repeat(25_000)}"}`,
        'a/**/'.repeat(10_000),
        `${'src('.repeat(10_000)}${')'.repeat(10_000)}`,
      ];

      for (const payload of adversarialPayloads) {
        expect(payload.length).toBeGreaterThanOrEqual(50_000);
        const started = performance.now();
        const tokens = tokenizeCss(payload);
        const dangerous = hasDangerousCssUrl(payload);
        const sanitized = sanitizeCss(payload);
        const elapsedMs = performance.now() - started;

        expect(tokens.length).toBeGreaterThan(0);
        expect(typeof dangerous).toBe('boolean');
        expect(typeof sanitized).toBe('string');
        expect(elapsedMs).toBeLessThan(100);
      }
    });
  });
});
