import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as configApi from '../config.js';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import { createCssStyles, mermaidAPI } from '../mermaidAPI.js';
import {
  hasDangerousCssUrl,
  sanitizeCss,
  sanitizeDirective,
  sanitizeFontFamily,
} from '../utils/sanitizeDirective.js';

const DANGEROUS_PROTOCOL_REGEX = /^(?:javascript|vbscript):|^data:text\/html/i;
const CSS_EXPRESSION_REGEX = /\bexpression\s*\(/i;

interface JsdomIframeWindowLike {
  Element: { prototype: Element };
  HTMLImageElement: { prototype: HTMLImageElement };
}

function normalizeProtocolCandidate(rawValue: string): string {
  let cleaned = '';
  for (const ch of rawValue) {
    const code = ch.codePointAt(0) ?? 0;
    if (code > 0x20 && code !== 0x7f) {
      cleaned += ch;
    }
  }
  return cleaned;
}

function assertSafeRenderedSvg(svg: string): void {
  expect(svg).toContain('<svg');
  expect(svg).not.toContain('Syntax error in text');
  expect(svg).not.toMatch(/<script[\s/>]/i);
  expect(svg).not.toMatch(/<iframe[\s/>]/i);

  const parser = new DOMParser();
  const doc = parser.parseFromString(svg, 'text/html');
  expect(doc.querySelectorAll('script')).toHaveLength(0);
  expect(doc.querySelectorAll('iframe')).toHaveLength(0);
  expect(doc.querySelectorAll('animate, set')).toHaveLength(0);

  for (const element of [...doc.querySelectorAll('*')]) {
    const tagName = element.tagName.toLowerCase();
    for (const attr of [...element.attributes]) {
      const name = attr.name.toLowerCase();
      expect(name).not.toMatch(/^on[a-z]+$/);
      if (
        name === 'href' ||
        name === 'xlink:href' ||
        name === 'src' ||
        name === 'action' ||
        name === 'formaction'
      ) {
        const normalized = normalizeProtocolCandidate(attr.value);
        expect(normalized).not.toMatch(DANGEROUS_PROTOCOL_REGEX);
        if (tagName === 'use' && (name === 'href' || name === 'xlink:href')) {
          expect(normalized.startsWith('#')).toBe(true);
        }
      }
      if (name === 'style') {
        expect(hasDangerousCssUrl(attr.value)).toBe(false);
        expect(attr.value).not.toMatch(CSS_EXPRESSION_REGEX);
      }
    }
  }

  for (const styleEl of [...doc.querySelectorAll('style')]) {
    const cssText = styleEl.textContent ?? '';
    expect(cssText).not.toMatch(/@import\b/i);
    expect(hasDangerousCssUrl(cssText)).toBe(false);
    expect(cssText).not.toMatch(CSS_EXPRESSION_REGEX);
  }
}

describe('PR #1B Sanitizer, Directive, CSS Injection & Sandbox Security Suite', () => {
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
      maxTextSize: 50_000,
      suppressErrorRendering: false,
      flowchart: { htmlLabels: true },
    });
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  describe('Directive & frontmatter CSS sanitization bypasses', () => {
    it('blocks 1-element array bypasses on fontFamily, altFontFamily, themeCSS, and themeVariables in directives', () => {
      const directivePayload: Record<string, unknown> = {
        fontFamily: ['} body { background: url(javascript:alert(1)); }'],
        altFontFamily: ['Arial; @import url(https://evil.example/a.css)'],
        themeCSS: ['} * { background: url(data:text/html,<script>alert(1)</script>); }'],
        themeVariables: {
          primaryColor: ['#fff; } body { display: none; }'],
          lineColor: '#333333',
          darkMode: true,
        },
      };

      sanitizeDirective(directivePayload);

      expect(directivePayload.fontFamily).toBeUndefined();
      expect(directivePayload.altFontFamily).toBeUndefined();
      expect(directivePayload.themeCSS).toBeUndefined();
      const themeVars = directivePayload.themeVariables as Record<string, unknown>;
      expect(themeVars.primaryColor).toBeUndefined();
      expect(themeVars.lineColor).toBe('#333333');
      expect(themeVars.darkMode).toBe(true);

      const arrayThemeVarsPayload: Record<string, unknown> = {
        themeVariables: ['not-an-object'],
      };
      sanitizeDirective(arrayThemeVarsPayload);
      expect(arrayThemeVarsPayload.themeVariables).toBeUndefined();
    });

    it('blocks 1-element array CSS options in YAML frontmatter during strict rendering', async () => {
      const diagram = [
        '---',
        'config:',
        '  fontFamily:',
        '    - "} body { background: red }"',
        '  altFontFamily:',
        '    - "sans-serif; } body { color: red }"',
        '  themeCSS:',
        '    - "@import url(https://evil.example/leak.css); } body { opacity: 0 }"',
        '  themeVariables:',
        '    primaryColor:',
        '      - "#fff; } body { display: none }"',
        '---',
        'flowchart TD',
        '  A[Safe] --> B[Target]',
      ].join('\n');

      const { svg } = await mermaidAPI.render(nextId('pr1b-yaml-array'), diagram);
      assertSafeRenderedSvg(svg);
      expect(svg).toContain('Safe');
      expect(svg).not.toContain('evil.example');
      expect(svg).not.toContain('display: none');
    });

    it('detects and blocks obfuscated CSS URLs, @import, and expression() across sanitizeCss, sanitizeFontFamily, and config.sanitize', () => {
      const obfuscatedDangerousCss = [
        'background: URL(data:text/html,<script>alert(1)</script>);',
        'background: url(  DATA:image/svg+xml;base64,PHN2Zy8+);',
        'background: url("javascript:alert(1)");',
        "background: url('vbscript:msgbox(1)');",
        'background: url(/*comment*/javascript:alert(1));',
        'background: u\\72 l(javascript:alert(1));',
        '@im/**/port url(https://evil.example/x.css);',
        'width: expression(alert(1));',
        'width: expr/**/ession(alert(1));',
      ];

      for (const payload of obfuscatedDangerousCss) {
        expect(sanitizeCss(payload)).toBe('');
      }

      const dangerousUrlCases = [
        'URL(data:text/html,hi)',
        'url(  DATA:image/svg+xml,hi)',
        'url("javascript:alert(1)")',
        "url('vbscript:msgbox(1)')",
        'url(/*c*/JaVaScRiPt:alert(1))',
        'u\\72 l(javascript:alert(1))',
      ];

      for (const urlCase of dangerousUrlCases) {
        expect(hasDangerousCssUrl(urlCase)).toBe(true);

        const cfgObj: Record<string, unknown> = {
          themeCSS: urlCase,
          nested: { label: urlCase },
        };
        configApi.sanitize(cfgObj);
        expect(cfgObj.themeCSS).toBeUndefined();
        expect((cfgObj.nested as Record<string, unknown>).label).toBeUndefined();
      }

      expect(sanitizeFontFamily('Inter, "Noto Sans SC", sans-serif')).toBe(
        'Inter, "Noto Sans SC", sans-serif'
      );
      expect(sanitizeFontFamily('"trebuchet ms", verdana, arial, sans-serif;')).toBe(
        '"trebuchet ms", verdana, arial, sans-serif;'
      );
      expect(sanitizeFontFamily('Arial; } body { color: red }')).toBe('');
      expect(sanitizeFontFamily('Arial; color: red')).toBe('');
      expect(sanitizeFontFamily('Arial, /*')).toBe('');
      expect(sanitizeFontFamily('Arial, url(https://evil.example/exfil)')).toBe('');
      expect(sanitizeCss('{ fill: #eef4ff; stroke: #2563eb; }')).toBe(
        '{ fill: #eef4ff; stroke: #2563eb; }'
      );
      expect(hasDangerousCssUrl('url(https://mermaid.js.org/logo.svg)')).toBe(false);
    });

    it('blocks quoted "/*" CSS comment-swallowing bypasses (paired and unclosed)', () => {
      const pairedCommentSwallow =
        '.a { content: "/*"; } .b { background: url(javascript:alert(1)); width: expression(alert(1)); } .c { content: "*/"; }';
      const unclosedCommentSwallow =
        '.a { content: "/*"; } @im\\70ort url(https://evil.example/a.css); .b { background: url(data:image/svg+xml;base64,PHN2Zz4=); }';

      expect(sanitizeCss(pairedCommentSwallow)).toBe('');
      expect(sanitizeCss(unclosedCommentSwallow)).toBe('');
      expect(
        hasDangerousCssUrl('.a { content: "/*"; } .b { background: url(javascript:alert(1)); }')
      ).toBe(true);
      expect(sanitizeFontFamily('"/*", url(javascript:alert(1))')).toBe('');

      const quotedCommentCfg: Record<string, unknown> = {
        themeCSS: '.a { content: "/*"; } .b { background: url(data:text/html,hi); }',
      };
      configApi.sanitize(quotedCommentCfg);
      expect(quotedCommentCfg.themeCSS).toBeUndefined();
    });

    it('enforces defense-in-depth CSS sanitization in createCssStyles and mermaidAPI.setConfig', () => {
      const strippedImportCss = createCssStyles({
        themeCSS: '@import url(https://evil.example/a.css); .node { fill: red; }',
      });
      expect(strippedImportCss).toContain('.node');
      expect(strippedImportCss).toContain('fill: red');
      expect(strippedImportCss).not.toMatch(/@import\b/i);

      const blockedEscapedImport = createCssStyles({
        themeCSS: '@im\\70ort url(https://evil.example/a.css);',
      });
      expect(blockedEscapedImport).not.toContain('evil.example');

      const blockedExpressionCss = createCssStyles({
        themeCSS: '.node { width: expression(alert(1)); }',
      });
      expect(blockedExpressionCss).not.toMatch(CSS_EXPRESSION_REGEX);

      mermaidAPI.setConfig({
        themeCSS: '@import url(https://evil.example/a.css); .node { width: expression(alert(1)); }',
      });
      const fromSetConfig = createCssStyles(mermaidAPI.getConfig());
      expect(fromSetConfig).not.toMatch(/@import\b/i);
      expect(fromSetConfig).not.toMatch(CSS_EXPRESSION_REGEX);
    });
  });

  describe('Special SVG IDs & sandbox DOMPurify enforcement', () => {
    it('renders special-character SVG IDs (chart:1.0 and diag.v1) without DOMException', async () => {
      const diagram = 'flowchart TD\n  A[安全测试]-->B[中文节点]';

      for (const specialId of ['chart:1.0', 'diag.v1']) {
        const { svg } = await mermaidAPI.render(specialId, diagram);
        assertSafeRenderedSvg(svg);
        expect(svg).toContain('安全测试');
        expect(svg).toContain('中文节点');
      }
    });

    it('sanitizes SVG via DOMPurify before base64 iframe wrapping in sandbox securityLevel', async () => {
      mermaidAPI.initialize({
        securityLevel: 'sandbox',
        logLevel: 'fatal',
        flowchart: { htmlLabels: true },
      });

      const originalDescriptor = Object.getOwnPropertyDescriptor(Node.prototype, 'appendChild');
      const originalAppendChild = Reflect.get(Node.prototype, 'appendChild') as <T extends Node>(
        this: Node,
        node: T
      ) => T;

      function patchedAppendChild<T extends Node>(this: Node, node: T): T {
        const appended = (originalAppendChild as (this: Node, child: T) => T).call(this, node);
        const maybeNode: Node = appended;
        if (maybeNode instanceof HTMLIFrameElement && maybeNode.contentWindow) {
          const iframeWin = maybeNode.contentWindow as unknown as JsdomIframeWindowLike;
          Object.defineProperty(iframeWin.Element.prototype, 'getBBox', {
            configurable: true,
            writable: true,
            value: () => ({ x: 0, y: 0, width: 120, height: 40 }),
          });
          Object.defineProperty(iframeWin.Element.prototype, 'getComputedTextLength', {
            configurable: true,
            writable: true,
            value: () => 80,
          });
          Object.defineProperty(iframeWin.HTMLImageElement.prototype, 'complete', {
            configurable: true,
            get: () => true,
          });
        }
        return appended;
      }

      Object.defineProperty(Node.prototype, 'appendChild', {
        configurable: true,
        writable: true,
        value: patchedAppendChild,
      });

      try {
        const diagram = [
          'flowchart TD',
          '  A["<script>alert(1)</script><img src=x onerror=alert(1)>SandboxedSafe"]',
        ].join('\n');

        const { svg } = await mermaidAPI.render(nextId('pr1b-sandbox'), diagram);
        expect(svg).toContain('<iframe');
        const match = /base64,([\d+/=A-Za-z]+)/.exec(svg);
        expect(match).not.toBeNull();
        const decodedHtml = atob(match![1]);
        expect(decodedHtml).toContain('SandboxedSafe');
        expect(decodedHtml).not.toMatch(/<script[\s/>]/i);
        expect(decodedHtml).not.toMatch(/\bonerror\s*=/i);
      } finally {
        if (originalDescriptor) {
          Object.defineProperty(Node.prototype, 'appendChild', originalDescriptor);
        } else {
          Reflect.deleteProperty(Node.prototype, 'appendChild');
        }
      }
    });
  });

  describe('Extreme CJK, ZWJ emoji, and nested structure rendering in strict mode', () => {
    const cjkBanner = `${'简体中文微服务网关日本語データパイプライン한국어분산트랜잭션'.repeat(18)} 👨‍👩‍👧‍👦 👩‍💻 🏳️‍🌈`;

    it('renders deeply nested Flowchart with 500+ char mixed CJK, ZWJ emoji, and XSS probes safely', async () => {
      expect(cjkBanner.length).toBeGreaterThan(500);

      const diagram = [
        'flowchart TD',
        '  subgraph SG_OUTER["外层域 日本語 👩‍💻"]',
        '    subgraph SG_INNER["内层子域 한국어 👨‍👩‍👧‍👦"]',
        `      N1["${cjkBanner} #lt;script#gt;alert(1)#lt;/script#gt;"]`,
        '      N2["<script>alert(1)</script><img src=x onerror=alert(1)>安全节点"]',
        '    end',
        '  end',
        '  N1 -->|"中文连线 #amp; 校验"| N2',
      ].join('\n');

      const { svg } = await mermaidAPI.render(nextId('pr1b-cjk-flow'), diagram);
      assertSafeRenderedSvg(svg);
      expect(svg).toContain('简体中文微服务网关');
      expect(svg).toContain('日本語データパイプライン');
      expect(svg).toContain('한국어분산트랜잭션');
    });

    it('renders nested Sequence alt/loop/par blocks with 500+ char mixed CJK, ZWJ emoji, and XSS probes safely', async () => {
      const diagram = [
        'sequenceDiagram',
        '  participant GW as 网关入口 👩‍💻',
        '  participant Core as 核心处理 日本語',
        '  loop 批量重试',
        '    alt 鉴权通过',
        `      GW->>+Core: ${cjkBanner}`,
        '      par 并行日志',
        '        Note over GW,Core: #lt;script#gt;alert(1)#lt;/script#gt; <img src=x onerror=alert(1)> 한국어',
        '      and 指标上报',
        '        Core-->>-GW: <script>alert(1)</script>完成 👨‍👩‍👧‍👦',
        '      end',
        '    else 降级兜底',
        '      GW-->>Core: 兜底响应',
        '    end',
        '  end',
      ].join('\n');

      const { svg } = await mermaidAPI.render(nextId('pr1b-cjk-seq'), diagram);
      assertSafeRenderedSvg(svg);
      expect(svg).toContain('简体中文微服务网关');
    });

    it('renders nested ER subgraphs with 500+ char mixed CJK, ZWJ emoji, and XSS probes safely', async () => {
      const diagram = [
        'erDiagram',
        '  subgraph DOMAIN_A["核心数据域 👩‍💻"]',
        '    subgraph DOMAIN_B["子域 한국어"]',
        '      USER["用户实体 日本語 <script>alert(1)</script>"] {',
        `        string profile "${cjkBanner} #lt;script#gt;alert(1)#lt;/script#gt;"`,
        '      }',
        '      ORDER["订单实体 <img src=x onerror=alert(1)>"] {',
        '        int order_id PK "主键 👨‍👩‍👧‍👦"',
        '      }',
        '    end',
        '  end',
        '  USER ||--o{ ORDER : "下单关系 简体中文"',
      ].join('\n');

      const { svg } = await mermaidAPI.render(nextId('pr1b-cjk-er'), diagram);
      assertSafeRenderedSvg(svg);
      expect(svg).toContain('用户实体');
    });
  });
});
