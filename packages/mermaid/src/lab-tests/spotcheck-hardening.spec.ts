// cspell:ignore agentflow brien fullwidth jsdom kanban noopener spotcheck xlink
import { select } from 'd3';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import { Diagram } from '../Diagram.js';
import { SequenceDB } from '../diagrams/sequence/sequenceDb.js';
import { StateDB } from '../diagrams/state/stateDb.js';
import * as ganttDb from '../diagrams/gantt/ganttDb.js';
import { draw as drawState } from '../diagrams/state/stateRenderer-v3-unified.js';
import type { DiagnosticError, MermaidErrorDiagnostic } from '../errorDiagnostics.js';
import {
  attachErrorDiagnostic,
  attachFrontmatterYamlDiagnostic,
  buildErrorDiagnostic,
  getVisualColumnWidth,
} from '../errorDiagnostics.js';
import { wrapErrorMessage } from '../diagrams/error/errorRenderer.js';
import mermaid from '../mermaid.js';
import { mermaidAPI } from '../mermaidAPI.js';
import { createText } from '../rendering-util/createText.js';
import { splitLineToFitWidth, splitWordToFitWidth } from '../rendering-util/splitText.js';
import type { MarkdownLine, MarkdownWord } from '../rendering-util/types.js';
import { getErrorMessage, splitCallbackArgs } from '../utils.js';

interface JsdomIframeWindowLike {
  Element: { prototype: object };
  HTMLImageElement: { prototype: object };
}

async function captureParseError(input: string): Promise<DiagnosticError> {
  try {
    await mermaid.parse(input);
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(TypeError);
    return error as DiagnosticError;
  }
  throw new Error(`Expected mermaid.parse() to reject for input:\n${input}`);
}

function assertCaretDiagnostic(
  diag: MermaidErrorDiagnostic | undefined,
  rawInput: string,
  contextId: string
): MermaidErrorDiagnostic {
  expect(diag, `Expected diagnostic on error for ${contextId}`).toBeDefined();
  const resolved = diag!;
  const rawLines = rawInput.replace(/\r\n?/g, '\n').split('\n');

  expect(resolved.line).toBeGreaterThanOrEqual(1);
  expect(resolved.line).toBeLessThanOrEqual(rawLines.length);
  expect(resolved.column).toBeGreaterThanOrEqual(1);
  expect(resolved.visualColumn).toBeGreaterThanOrEqual(resolved.column);
  expect(resolved.sourceLine).toBe(rawLines[resolved.line - 1]);
  expect(resolved.pointer.indexOf('^')).toBe(resolved.visualColumn - 1);
  expect(resolved.pointer).toMatch(/^\s*\^[\^~]*$/);
  return resolved;
}

describe('Spot-Check Red-Team Hardening Regression Suite (Defects #1–#6)', () => {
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
    for (const el of [...document.querySelectorAll('.mermaidTooltip')]) {
      el.remove();
    }
    mermaidAPI.initialize({
      securityLevel: 'strict',
      logLevel: 'fatal',
      flowchart: { htmlLabels: true },
    });
  });

  afterEach(() => {
    for (const el of [...document.querySelectorAll('.mermaidTooltip')]) {
      el.remove();
    }
    document.body.innerHTML = '';
  });

  describe('Defect 1 [P0]: stateDiagram click URI sanitization & tooltip <style> stripping', () => {
    // Omit closing </style> so DOMPurify's XML-safe attribute check keeps title during SVG render;
    // HTML5 still parses unclosed <style> into a live style element inside setupToolTips.
    const stateTooltip = 'Hover#lt;style#gt;body{display: none}';

    const stateClickDiagram = [
      'stateDiagram-v2',
      '  [*] --> s1',
      `  click s1 "javascript:alert(1)" "${stateTooltip}"`,
    ].join('\n');

    const stateSafeClickDiagram = [
      'stateDiagram-v2',
      '  [*] --> s1',
      `  click s1 "https://example.com/docs" "${stateTooltip}"`,
    ].join('\n');

    it('sanitizes stateDiagram click javascript: URI, sets noopener, and strips <style> from hover tooltip in strict mode', async () => {
      const { svg, bindFunctions } = await mermaidAPI.render(
        nextId('sc-state-strict'),
        stateClickDiagram
      );
      expect(svg.toLowerCase()).not.toContain('javascript:');
      const container = document.createElement('div');
      container.innerHTML = svg;
      document.body.append(container);

      const linkEl = container.querySelector('svg a');
      // Blocked javascript: URIs must NOT emit a dead <a> wrapper in strict mode.
      expect(linkEl).toBeNull();

      const titledNode = container.querySelector('svg g.node[title], svg g.rough-node[title]');
      expect(titledNode).not.toBeNull();
      expect(titledNode!.getAttribute('title')).toContain('<style>');

      bindFunctions?.(container);
      titledNode!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

      const tooltip = document.querySelector('.mermaidTooltip');
      expect(tooltip).not.toBeNull();
      expect(tooltip!.querySelectorAll('style')).toHaveLength(0);
      expect(tooltip!.textContent ?? '').toContain('Hover');
      expect(tooltip!.textContent ?? '').not.toContain('display');

      // Benign HTTPS click link remains intact with rel="noopener" and preserves raw `&` / `<max` tooltip text
      // without double-encoding or tag-truncation (strict DOMPurify strips SVG `target`, untouched upstream 12.3.0).
      const safeWithEntities = [
        'stateDiagram-v2',
        '  [*] --> s1',
        '  click s1 "https://example.com/docs" "R&D & QA: count <max"',
      ].join('\n');
      const { svg: safeSvg } = await mermaidAPI.render(
        nextId('sc-state-strict-safe'),
        safeWithEntities
      );
      const safeHost = document.createElement('div');
      safeHost.innerHTML = safeSvg;
      const safeLink = safeHost.querySelector('svg a');
      expect(safeLink).not.toBeNull();
      expect(safeLink!.getAttribute('xlink:href') ?? safeLink!.getAttribute('href')).toBe(
        'https://example.com/docs'
      );
      expect(safeLink!.getAttribute('rel') ?? '').toContain('noopener');
      expect(safeLink!.getAttribute('title')).toBe('R&D & QA: count <max');
    });

    it('sanitizes stateDiagram click URI, preserves target=_top, and omits rel=noopener in sandbox mode render', async () => {
      mermaidAPI.initialize({
        securityLevel: 'sandbox',
        logLevel: 'fatal',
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
        const { svg } = await mermaidAPI.render(nextId('sc-state-sandbox'), stateClickDiagram);
        expect(svg).toContain('<iframe');
        const match = /base64,([\d+/=A-Za-z]+)/.exec(svg);
        expect(match).not.toBeNull();

        const decodedHtml = atob(match![1]);
        expect(decodedHtml.toLowerCase()).not.toContain('javascript:');
        const doc = new DOMParser().parseFromString(decodedHtml, 'text/html');
        // Blocked javascript: URI emits zero dead <a> wrapper in sandbox mode
        expect(doc.querySelector('a')).toBeNull();

        const { svg: safeSandboxSvg } = await mermaidAPI.render(
          nextId('sc-state-sandbox-safe'),
          stateSafeClickDiagram
        );
        const safeMatch = /base64,([\d+/=A-Za-z]+)/.exec(safeSandboxSvg);
        expect(safeMatch).not.toBeNull();
        const safeDoc = new DOMParser().parseFromString(atob(safeMatch![1]), 'text/html');
        const safeLink = safeDoc.querySelector('a');
        expect(safeLink).not.toBeNull();
        expect(safeLink!.getAttribute('xlink:href') ?? safeLink!.getAttribute('href')).toBe(
          'https://example.com/docs'
        );
        // Sandbox scoped hook preserves target="_top" on <a> with a surviving href and omits rel
        expect(safeLink!.getAttribute('rel')).toBeNull();
        expect(safeLink!.getAttribute('target')).toBe('_top');
      } finally {
        if (originalDescriptor) {
          Object.defineProperty(Node.prototype, 'appendChild', originalDescriptor);
        } else {
          Reflect.deleteProperty(Node.prototype, 'appendChild');
        }
      }
    });

    it('skips dead <a> for blocked javascript: URI and sets target=_top for safe URL in stateRenderer-v3-unified.draw under sandbox mode', async () => {
      const diagramId = nextId('sc-state-draw-sandbox');
      mermaidAPI.initialize({
        securityLevel: 'sandbox',
        logLevel: 'fatal',
      });

      const iframe = document.createElement('iframe');
      iframe.id = `i${diagramId}`;
      document.body.append(iframe);

      try {
        const iframeWin = iframe.contentWindow as unknown as JsdomIframeWindowLike;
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

        const iframeDoc = iframe.contentDocument!;
        const svg = iframeDoc.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('id', diagramId);
        svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        svg.append(iframeDoc.createElementNS('http://www.w3.org/2000/svg', 'g'));
        iframeDoc.body.append(svg);

        const stateDb = new StateDB(2);
        stateDb.setRootDoc([
          { stmt: 'state', id: 's1', type: 'default' },
          { stmt: 'state', id: 's2', type: 'default' },
        ]);
        stateDb.addLink('s1', '"javascript:alert(1)"', '"Hover"');
        stateDb.addLink('s2', '"https://example.com/docs"', '"Docs"');

        await drawState('', diagramId, '1.0.0', {
          type: 'stateDiagram',
          db: stateDb,
        });

        const anchors = [...svg.querySelectorAll('a')];
        expect(anchors).toHaveLength(1);

        const unsafeAnchor = anchors.find(
          (anchor) => anchor.querySelector('g[id*="state-s1-"]') !== null
        );
        const safeAnchor = anchors.find(
          (anchor) => anchor.querySelector('g[id*="state-s2-"]') !== null
        );
        expect(unsafeAnchor).toBeUndefined();
        expect(safeAnchor).toBeDefined();

        expect(safeAnchor!.getAttribute('xlink:href')).toBe('https://example.com/docs');
        expect(safeAnchor!.getAttribute('target')).toBe('_top');
        expect(safeAnchor!.getAttribute('rel')).toBeNull();
      } finally {
        iframe.remove();
      }
    });

    it('strips <style>, inline style overlays, forms, and images from Flowchart, Class, Agentflow, and State tooltips', async () => {
      // Omit closing </style> so title survives SVG DOMPurify and genuinely reaches setupToolTips.
      // Test <style> and HTML overlay/form/img payloads separately so HTML5 <style> raw-text mode
      // does not swallow the subsequent <div>/<form>/<img> elements before DOMPurify sees them.
      const stylePayload = 'Tip#lt;style#gt;body{background: red}';
      const overlayPayload =
        "#lt;b#gt;Tip#lt;/b#gt;#lt;div style='position:fixed;inset:0;pointer-events:auto'#gt;#lt;img src='https://evil.example/px'#gt;#lt;form action='https://evil.example'#gt;#lt;input name='q'#gt;#lt;button#gt;Go";
      const makeCases = (payload: string, expectedAttrFragment: string) => [
        {
          name: 'flowchart-tooltip',
          selector: 'svg g.node[title]',
          expectedAttrFragment,
          diagram: ['flowchart TD', '  A', `  click A "https://example.com" "${payload}"`].join(
            '\n'
          ),
        },
        {
          name: 'class-tooltip',
          selector: 'svg g.node[title]',
          expectedAttrFragment,
          diagram: [
            'classDiagram',
            '  class A',
            `  click A href "https://example.com" "${payload}"`,
          ].join('\n'),
        },
        {
          name: 'agentflow-tooltip',
          selector: 'svg g.node[title]',
          expectedAttrFragment,
          diagram: [
            'agentflow-beta TB',
            '  A',
            `  click A "https://example.com" "${payload}"`,
          ].join('\n'),
        },
        {
          name: 'state-tooltip',
          selector: 'svg g.node[title], svg g.rough-node[title]',
          expectedAttrFragment,
          diagram: [
            'stateDiagram-v2',
            '  [*] --> s1',
            `  click s1 "https://example.com" "${payload}"`,
          ].join('\n'),
        },
      ];

      for (const testCase of [
        ...makeCases(stylePayload, '<style>'),
        ...makeCases(overlayPayload, '<form '),
      ]) {
        for (const el of [...document.querySelectorAll('.mermaidTooltip')]) {
          el.remove();
        }
        const { svg, bindFunctions } = await mermaidAPI.render(
          nextId(testCase.name),
          testCase.diagram
        );
        const container = document.createElement('div');
        container.innerHTML = svg;
        document.body.append(container);

        try {
          const titledNode = container.querySelector(testCase.selector);
          expect(titledNode, `Expected titled node for ${testCase.name}`).not.toBeNull();
          expect(
            titledNode!.getAttribute('title'),
            `Expected entity-decoded payload to reach setupToolTips for ${testCase.name}`
          ).toContain(testCase.expectedAttrFragment);

          bindFunctions?.(container);
          titledNode!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

          const tooltip = document.querySelector('.mermaidTooltip');
          expect(tooltip, `Expected .mermaidTooltip for ${testCase.name}`).not.toBeNull();
          expect(tooltip!.querySelectorAll('style, form, input, button, img, svg')).toHaveLength(0);
          expect(tooltip!.querySelectorAll('[style]')).toHaveLength(0);
          expect(tooltip!.textContent ?? '').toContain('Tip');
          expect(tooltip!.textContent ?? '').not.toContain('background');
          if (testCase.expectedAttrFragment === '<form ') {
            expect(tooltip!.querySelector('b')?.textContent).toBe('Tip');
          }
        } finally {
          container.remove();
        }
      }
    });
  });

  describe('Defect 2 [P1]: UAX #11 CJK Supplementary Ext B & Halfwidth Katakana caret alignment', () => {
    it('computes UAX #11 widths accurately for CJK Ext B, halfwidth katakana, fullwidth punctuation, and emoji', () => {
      expect(getVisualColumnWidth('𠮷')).toBe(2);
      expect(getVisualColumnWidth('\u{20BB7}')).toBe(2);
      expect(getVisualColumnWidth('ｱ')).toBe(1);
      expect(getVisualColumnWidth('\uFF71')).toBe(1);
      expect(getVisualColumnWidth('（')).toBe(2);
      expect(getVisualColumnWidth('\u{1F600}a')).toBe(2);
    });

    it('aligns caret accurately on CJK Ext B (𠮷) and halfwidth katakana (ｱ) parse errors', async () => {
      const extBInput = 'flowchart TD\n  𠮷 -> B';
      const extBErr = await captureParseError(extBInput);
      const extBDiag = assertCaretDiagnostic(extBErr.diagnostic, extBInput, 'uax11-ext-b');
      expect(extBDiag.line).toBe(2);
      expect(extBDiag.column).toBe(6);
      expect(extBDiag.visualColumn).toBe(6);
      expect(extBDiag.pointer.indexOf('^')).toBe(5);

      const halfwidthInput = 'flowchart TD\n  ｱ -> B';
      const halfwidthErr = await captureParseError(halfwidthInput);
      const halfwidthDiag = assertCaretDiagnostic(
        halfwidthErr.diagnostic,
        halfwidthInput,
        'uax11-halfwidth-katakana'
      );
      expect(halfwidthDiag.line).toBe(2);
      expect(halfwidthDiag.column).toBe(5);
      expect(halfwidthDiag.visualColumn).toBe(5);
      expect(halfwidthDiag.pointer.indexOf('^')).toBe(4);
    });
  });

  describe('Defect 3 [P1]: English apostrophes do not blind FULLWIDTH_PUNCTUATION detection', () => {
    it('detects full-width brackets after English apostrophe in Flowchart labels', async () => {
      const input = "flowchart TD\n  A[don't] --> B【结束】";
      const err = await captureParseError(input);
      const diag = assertCaretDiagnostic(err.diagnostic, input, 'apostrophe-flow-fullwidth');

      expect(diag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diag.line).toBe(2);
      expect(diag.hint).toContain("full-width '【' -> use '['");
      expect(diag.hint).toContain("full-width '】' -> use ']'");
      expect(diag.suggestion).toBe("A[don't] --> B[结束]");
    });

    it('detects full-width colon after apostrophe in Sequence participant names', async () => {
      const input = "sequenceDiagram\n  O'Brien->>Bob：你好";
      const err = await captureParseError(input);
      const diag = assertCaretDiagnostic(err.diagnostic, input, 'apostrophe-seq-fullwidth');

      expect(diag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diag.line).toBe(2);
      expect(diag.column).toBe(16);
      expect(diag.suggestion).toBe("O'Brien->>Bob:你好");
    });

    it('still ignores full-width punctuation inside double-quoted labels containing apostrophes', async () => {
      const input = 'flowchart TD\n  A["don\'t （ok）"] -> B';
      const err = await captureParseError(input);
      const diag = assertCaretDiagnostic(err.diagnostic, input, 'quoted-apostrophe-no-fp');

      expect(diag.code).toBe('FLOW_SINGLE_DASH_ARROW');
      expect(diag.code).not.toBe('FULLWIDTH_PUNCTUATION');
      expect(diag.line).toBe(2);
    });
  });

  describe('Defect 4 [P1]: Browser CJK label wrapping (createText) & iterative splitText O(N)', () => {
    it('activates break-spaces wrapping in createText when measured width exceeds max width (200.5px and 420px)', async () => {
      const originalRectDescriptor = Object.getOwnPropertyDescriptor(
        HTMLElement.prototype,
        'getBoundingClientRect'
      );

      for (const measuredWidth of [200.5, 420]) {
        Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', {
          configurable: true,
          writable: true,
          value: () => ({
            width: measuredWidth,
            height: 20,
            top: 0,
            left: 0,
            bottom: 20,
            right: measuredWidth,
            x: 0,
            y: 0,
            toJSON: () => ({}),
          }),
        });

        try {
          const svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          const gEl = document.createElementNS('http://www.w3.org/2000/svg', 'g');
          svgEl.append(gEl);
          document.body.append(svgEl);

          const foNode = await createText(
            select(gEl),
            '超长中文业务处理节点标签用于验证浏览器自动换行逻辑',
            { useHtmlLabels: true, width: 200 },
            mermaidAPI.getConfig()
          );

          const divEl = foNode.querySelector('div');
          expect(divEl).not.toBeNull();
          expect(divEl!.style.whiteSpace).toBe('break-spaces');
          expect(divEl!.style.width).toBe('200px');
        } finally {
          if (originalRectDescriptor) {
            Object.defineProperty(
              HTMLElement.prototype,
              'getBoundingClientRect',
              originalRectDescriptor
            );
          } else {
            Reflect.deleteProperty(HTMLElement.prototype, 'getBoundingClientRect');
          }
        }
      }
    });

    it('handles 10,000-char CJK words and 5,000-word lines in splitText without RangeError (<100ms)', () => {
      const giantWord: MarkdownWord = { content: '中'.repeat(10_000), type: 'normal' };
      const wordFit = (line: MarkdownLine): boolean =>
        line.reduce((sum, token) => sum + token.content.length, 0) <= 50;

      // Warm up JIT once.
      splitWordToFitWidth(wordFit, { content: '中'.repeat(80), type: 'normal' });

      const wordStart = performance.now();
      const [firstPart, restPart] = splitWordToFitWidth(wordFit, giantWord);
      const wordElapsedMs = performance.now() - wordStart;

      expect(firstPart.content).toBe('中'.repeat(50));
      expect(restPart.content).toBe('中'.repeat(9_950));
      expect(wordElapsedMs).toBeLessThan(100);

      // Directly exercise the single oversized-word iterative loop in splitLineToFitWidth
      const chunkFit = (line: MarkdownLine): boolean =>
        line.reduce((sum, token) => sum + token.content.length, 0) <= 10;
      splitLineToFitWidth([{ content: '中'.repeat(25), type: 'normal' }], chunkFit);
      const giantLineStart = performance.now();
      const giantChunks = splitLineToFitWidth([giantWord], chunkFit);
      const giantLineElapsedMs = performance.now() - giantLineStart;

      expect(giantChunks).toHaveLength(1_000);
      expect(
        giantChunks.every((chunk) => chunk.length === 1 && chunk[0].content.length === 10)
      ).toBe(true);
      expect(giantLineElapsedMs).toBeLessThan(100);

      const manyWords: MarkdownLine = Array.from({ length: 5_000 }, (_, idx) => ({
        content: `词${idx}`,
        type: 'normal',
      }));
      const lineFit = (line: MarkdownLine): boolean => line.length <= 10;

      const lineStart = performance.now();
      const wrappedLines = splitLineToFitWidth(manyWords, lineFit);
      const lineElapsedMs = performance.now() - lineStart;

      expect(wrappedLines).toHaveLength(500);
      expect(wrappedLines.reduce((sum, line) => sum + line.length, 0)).toBe(5_000);
      expect(lineElapsedMs).toBeLessThan(100);
    });
  });

  describe('Defect 5 [P1]: Linear O(N) splitCallbackArgs ReDoS fix', () => {
    it('preserves quoted-comma splitting semantics and runs 40,000 commas and odd-quote stress in <50ms', () => {
      expect(splitCallbackArgs('a, "b, c", d')).toEqual(['a', 'b, c', 'd']);
      expect(splitCallbackArgs('"hello, world"')).toEqual(['hello, world']);
      expect(splitCallbackArgs(' " spaced " , plain ')).toEqual([' spaced ', 'plain']);
      expect(splitCallbackArgs('')).toEqual(['']);

      const adversarial = ','.repeat(40_000);
      const started = performance.now();
      const parsed = splitCallbackArgs(adversarial);
      const elapsedMs = performance.now() - started;

      expect(parsed).toHaveLength(40_001);
      expect(elapsedMs).toBeLessThan(50);

      const oddQuoteAdversarial = '"a",'.repeat(10_000) + '"';
      const oddQuoteStarted = performance.now();
      const oddQuoteParsed = splitCallbackArgs(oddQuoteAdversarial);
      const oddQuoteElapsedMs = performance.now() - oddQuoteStarted;

      expect(oddQuoteParsed).toHaveLength(10_001);
      expect(oddQuoteParsed[0]).toBe('a');
      expect(oddQuoteParsed[10_000]).toBe('"');
      expect(oddQuoteElapsedMs).toBeLessThan(50);
    });
  });

  describe('Defect 6 [P1]: sequenceDb __proto__ pollution & flowDb/agentflowDb hasOwnProperty container crash', () => {
    it('blocks __proto__ pollution in sequenceDb links and properties under strict mode', async () => {
      const linksDiagram = [
        'sequenceDiagram',
        '  participant A',
        '  links A: {"Safe": "https://example.com"}',
        '  links A: {"__proto__": {"Evil": "https://evil.example"}}',
      ].join('\n');

      const { svg: linksSvg } = await mermaidAPI.render(nextId('sc-seq-links'), linksDiagram);
      expect('Evil' in {}).toBe(false);
      expect(linksSvg).toContain('Safe');
      expect(linksSvg).not.toContain('Evil');
      expect(linksSvg).not.toContain('evil.example');

      const singleLineLinks = [
        'sequenceDiagram',
        '  participant A',
        '  links A: {"__proto__": {"Evil": "https://evil.example"}, "Safe": "https://example.com"}',
      ].join('\n');
      const { svg: singleLinksSvg } = await mermaidAPI.render(
        nextId('sc-seq-links-single'),
        singleLineLinks
      );
      expect('Evil' in {}).toBe(false);
      expect(singleLinksSvg).toContain('Safe');
      expect(singleLinksSvg).not.toContain('Evil');
      expect(singleLinksSvg).not.toContain('evil.example');

      const propsDiagram = [
        'sequenceDiagram',
        '  participant A',
        '  properties A: {"__proto__": {"class": "polluted-cls"}}',
      ].join('\n');

      const { svg: propsSvg } = await mermaidAPI.render(nextId('sc-seq-props'), propsDiagram);
      expect(propsSvg).toContain('<svg');
      expect(propsSvg).not.toContain('polluted-cls');
    });

    it('blocks prototype-hijacking keys directly in SequenceDB properties and links', () => {
      const db = new SequenceDB();
      db.addActor('A', 'A', { text: 'A', wrap: false, type: 'participant' }, 'participant');
      const propsPayload =
        '{"__proto__": {"polluted": "yes"}, "constructor": "bad", "prototype": "bad", "ok": "1"}';
      db.addProperties('A', { text: propsPayload });
      db.addALink('A', { text: 'Docs @ https://example.com' });
      db.addALink('A', { text: '__proto__ @ https://evil.example' });
      db.addALink('A', { text: 'constructor @ https://evil.example' });
      db.addALink('A', { text: 'prototype @ https://evil.example' });

      const actor = db.getActor('A');
      expect(db.getActorProperty(actor, 'ok')).toBe('1');
      expect(db.getActorProperty(actor, 'polluted')).toBeUndefined();
      expect(db.getActorProperty(actor, 'toString')).toBeUndefined();
      expect(db.getActorProperty(actor, 'constructor')).toBeUndefined();
      expect(db.getActorProperty(actor, 'prototype')).toBeUndefined();
      expect(Object.getPrototypeOf(actor.properties)).toBe(Object.prototype);

      expect(actor.links.Docs).toBe('https://example.com');
      expect(Object.prototype.hasOwnProperty.call(actor.links, '__proto__')).toBe(false);
      expect(Object.keys(actor.links)).toEqual(['Docs']);
      expect(Object.keys(actor.links)).not.toContain('__proto__');
      expect(Object.keys(actor.links)).not.toContain('constructor');
      expect(Object.keys(actor.links)).not.toContain('prototype');
      expect(Object.getPrototypeOf(actor.links)).toBe(Object.prototype);
    });

    it('parses and renders flowchart subgraphs containing Object.prototype member names without TypeError', async () => {
      const protoSubgraph = [
        'flowchart TD',
        '  subgraph sg',
        '    hasOwnProperty --> constructor',
        '    constructor --> __proto__',
        '    __proto__ --> B',
        '  end',
      ].join('\n');

      const parseResult = await mermaidAPI.parse(protoSubgraph);
      expect(parseResult).toBeTruthy();

      const { svg } = await mermaidAPI.render(nextId('sc-flow-proto-sg'), protoSubgraph);
      expect(svg).toContain('<svg');
      expect(svg).toContain('hasOwnProperty');
      expect(svg).toContain('B');
    });

    it('parses and renders agentflow-beta flow containers containing Object.prototype member names without TypeError', async () => {
      const agentflowProtoFlow = [
        'agentflow-beta TB',
        '  flow sg',
        '    hasOwnProperty --> constructor',
        '    constructor --> __proto__',
        '    __proto__ --> B',
        '  end',
      ].join('\n');

      const parseResult = await mermaidAPI.parse(agentflowProtoFlow);
      expect(parseResult).toBeTruthy();

      const { svg } = await mermaidAPI.render(
        nextId('sc-agentflow-proto-flow'),
        agentflowProtoFlow
      );
      expect(svg).toContain('<svg');
      expect(svg).toContain('hasOwnProperty');
      expect(svg).toContain('B');
    });
  });

  describe('Red-Team Spot-Check Wave 2 Regression Suite (Defects #7–#13)', () => {
    it('never throws TypeError on frozen/non-extensible or null-prototype errors in diagnostics and suppressErrors', async () => {
      const frozenErr = Object.freeze(new Error('Frozen parser error'));
      expect(() =>
        attachErrorDiagnostic(frozenErr, 'flowchart TD\n  A -> B', { diagramType: 'flowchart-v2' })
      ).not.toThrow();
      expect(
        attachErrorDiagnostic(frozenErr, 'flowchart TD\n  A -> B', { diagramType: 'flowchart-v2' })
      ).toBe(frozenErr);

      const frozenYamlErr = Object.freeze(new Error('Frozen YAML error'));
      expect(() =>
        attachFrontmatterYamlDiagnostic(frozenYamlErr, '---\nfoo: [', 2, 1)
      ).not.toThrow();

      const nullProto = Object.create(null) as Record<string, unknown>;
      expect(() => attachErrorDiagnostic(nullProto, 'flowchart TD\n  A -> B')).not.toThrow();
      expect(() => getErrorMessage(nullProto)).not.toThrow();
      expect(typeof getErrorMessage(nullProto)).toBe('string');

      await mermaid.registerExternalDiagrams(
        [
          {
            id: 'frozen-ext-spotcheck',
            detector: (txt) => txt.startsWith('frozen-ext-spotcheck'),
            loader: () =>
              Promise.resolve({
                id: 'frozen-ext-spotcheck',
                diagram: {
                  db: {},
                  renderer: { draw: () => undefined },
                  parser: {
                    parse: () => {
                      const err: Error = Object.freeze(new Error('Frozen external syntax error'));
                      throw err;
                    },
                  },
                },
              }),
          },
        ],
        { lazyLoad: false }
      );

      const suppressed = await mermaid.parse('frozen-ext-spotcheck\n  bad', {
        suppressErrors: true,
      });
      expect(suppressed).toBe(false);
    });

    it('uses O(log W) checkFit calls per line in splitLineToFitWidth on 5,000 short words', () => {
      const manyShortWords: MarkdownLine = Array.from({ length: 5_000 }, (_, idx) => ({
        content: `w${idx}`,
        type: 'normal',
      }));
      let checkFitCalls = 0;
      const countingFit = (line: MarkdownLine): boolean => {
        checkFitCalls++;
        return line.length <= 4_999;
      };

      const started = performance.now();
      const wrapped = splitLineToFitWidth(manyShortWords, countingFit);
      const elapsedMs = performance.now() - started;

      expect(wrapped).toHaveLength(2);
      expect(wrapped[0]).toHaveLength(4_999);
      expect(wrapped[1]).toHaveLength(1);
      // Exponential + binary search needs ~25 calls instead of 5,000 linear calls
      expect(checkFitCalls).toBeLessThanOrEqual(40);
      expect(elapsedMs).toBeLessThan(100);
    });

    it('handles non-string sequence properties.icon/class safely and avoids spurious root-N on blocked-only links', async () => {
      const nonStringPropsDiagram = [
        'sequenceDiagram',
        '  participant A',
        '  properties A: {"icon": 123, "class": {"x": 1}}',
      ].join('\n');
      const { svg: propsSvg } = await mermaidAPI.render(
        nextId('sc-seq-nonstring-props'),
        nonStringPropsDiagram
      );
      expect(propsSvg).toContain('<svg');
      expect(propsSvg).not.toContain('[object Object]');

      const blockedOnlyLinks = [
        'sequenceDiagram',
        '  participant A',
        '  links A: {"__proto__": {"Evil": "https://evil.example"}}',
      ].join('\n');
      const { svg: blockedSvg } = await mermaidAPI.render(
        nextId('sc-seq-blocked-only-links'),
        blockedOnlyLinks
      );
      const blockedHost = document.createElement('div');
      blockedHost.innerHTML = blockedSvg;
      expect(blockedSvg).toContain('<svg');
      expect(blockedHost.querySelector('.actorPopupMenu')).toBeNull();
      expect(blockedHost.querySelectorAll('a')).toHaveLength(0);
      expect(blockedSvg).not.toContain('Evil');
      expect(blockedSvg).not.toContain('evil.example');
    });

    it('scopes sandbox target=_top preservation to <a> links with href (stripping form/arbitrary target) and hardens sequence links', async () => {
      mermaidAPI.initialize({
        securityLevel: 'sandbox',
        logLevel: 'fatal',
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
        // 1) Sequence popup links in sandbox mode use target="_top" and omit rel
        const seqLinksDiagram = [
          'sequenceDiagram',
          '  participant A',
          '  links A: {"Docs": "https://example.com/docs"}',
        ].join('\n');
        const { svg: seqSandboxSvg } = await mermaidAPI.render(
          nextId('sc-seq-links-sandbox'),
          seqLinksDiagram
        );
        const seqMatch = /base64,([\d+/=A-Za-z]+)/.exec(seqSandboxSvg);
        expect(seqMatch).not.toBeNull();
        const seqDoc = new DOMParser().parseFromString(atob(seqMatch![1]), 'text/html');
        const seqLink = seqDoc.querySelector('a');
        expect(seqLink).not.toBeNull();
        expect(seqLink!.getAttribute('target')).toBe('_top');
        expect(seqLink!.getAttribute('rel')).toBeNull();

        // 2) Arbitrary <form target="_top"> and <a target="hostFrame"> inside labels have target stripped
        const evilTargetDiagram = [
          'flowchart TD',
          '  A["<form action=https://evil.example target=_top><button>Go</button></form><a href=https://evil.example target=hostFrame>Link</a>"]',
        ].join('\n');
        const { svg: evilSandboxSvg } = await mermaidAPI.render(
          nextId('sc-form-target-sandbox'),
          evilTargetDiagram
        );
        const evilMatch = /base64,([\d+/=A-Za-z]+)/.exec(evilSandboxSvg);
        expect(evilMatch).not.toBeNull();
        const evilDoc = new DOMParser().parseFromString(atob(evilMatch![1]), 'text/html');
        const formEl = evilDoc.querySelector('form');
        if (formEl) {
          expect(formEl.getAttribute('target')).toBeNull();
        }
        for (const anchor of [...evilDoc.querySelectorAll('a')]) {
          expect(anchor.getAttribute('target')).not.toBe('hostFrame');
        }
      } finally {
        if (originalDescriptor) {
          Object.defineProperty(Node.prototype, 'appendChild', originalDescriptor);
        } else {
          Reflect.deleteProperty(Node.prototype, 'appendChild');
        }
      }
    });

    it('keeps SequenceDB createParticipant/lastCreated/lastDestroyed errors hash-free (D-011) while retaining exact diagnostics', async () => {
      const dupCreate = [
        'sequenceDiagram',
        '  participant Bob',
        '  create participant Bob',
        '  Alice->>Bob: hi',
      ].join('\n');
      const dupErr = await captureParseError(dupCreate);
      expect('hash' in dupErr).toBe(false);
      expect(dupErr.diagnostic?.line).toBe(3);

      const badCreateMsg = [
        'sequenceDiagram',
        '  create participant Bob',
        '  Alice->>Charlie: hi',
      ].join('\n');
      const createErr = await captureParseError(badCreateMsg);
      expect('hash' in createErr).toBe(false);
      expect(createErr.diagnostic?.line).toBe(3);

      const badDestroyMsg = [
        'sequenceDiagram',
        '  participant Bob',
        '  destroy Bob',
        '  Alice->>Charlie: hi',
      ].join('\n');
      const destroyErr = await captureParseError(badDestroyMsg);
      expect('hash' in destroyErr).toBe(false);
      expect(destroyErr.diagnostic?.line).toBe(4);

      // Direct ACTIVE_END without loc preserves upstream fallback first_column === 1
      const db = new SequenceDB();
      let caught: unknown;
      try {
        db.addSignal('A', undefined, undefined, db.LINETYPE.ACTIVE_END);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(Error);
      const activeHash = (caught as { hash?: { loc?: { first_column?: number } } }).hash;
      expect(activeHash?.loc?.first_column).toBe(1);
    });

    it('escapes numeric-leading diagram IDs in selectSvgElement when rendering syntax errors', async () => {
      let caught: unknown;
      try {
        await mermaidAPI.render('02_numeric_err', 'flowchart TD\n  A -> B');
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(Error);
      expect((caught as Error).name).not.toBe('SyntaxError');
      expect((caught as Error).message).toContain('Parse error');
    });
  });

  describe('Red-Team Round 2 Hardening (P0/P1/P2 across Gantt, State, ErrorRenderer & mermaidAPI)', () => {
    it('P0-2: caps diagram-wide ganttDb fixTaskDates iterations on multi-task and after-cycle inputs (< 1.5s)', async () => {
      const lines = ['gantt', '  dateFormat YYYY-MM-DD', '  excludes 2099-01-01'];
      for (let i = 1; i <= 10; i++) {
        lines.push(`  T${i} :2000-01-01, 99999d`);
      }
      lines.push('  C1 :c1, after c2, 1d', '  C2 :c2, after c1, 1d');
      const doc = lines.join('\n');

      const t0 = performance.now();
      const err = await captureParseError(doc);
      const elapsed = performance.now() - t0;

      expect(elapsed).toBeLessThan(1500);
      expect(err.message).toContain('excludes');
      expect(err.diagnostic?.code).toBe('GANTT_EXCLUDES_ALL_DATES');
    });

    it('P1-1: prevents Object.prototype leakage in Gantt weekday lookup (constructor / __proto__)', async () => {
      for (const prop of ['constructor', '__proto__', 'toString']) {
        const doc = `gantt\n  weekday ${prop}\n  Task A :2026-01-01, 1d`;
        const err = await captureParseError(doc);
        expect(err.diagnostic?.code).toBe('GANTT_DIRECTIVE_SYNTAX');
        expect(err.diagnostic?.suggestion).toBeUndefined();
      }
    });

    it('P1-2: preserves upstream valid Gantt rendering for trailing-comma / empty-after-colon tasks following a prior task', async () => {
      for (const doc of [
        'gantt\n  dateFormat YYYY-MM-DD\n  Task A :2024-01-01, 3d\n  Task B :done, ',
        'gantt\n  dateFormat YYYY-MM-DD\n  Task A :2024-01-01, 3d\n  Task B : ',
      ]) {
        const parsed = await mermaidAPI.parse(doc);
        expect(parsed).toMatchObject({ diagramType: 'gantt' });
      }
    });

    it('P1-3: eliminates O(N^2) ReDoS in Gantt duplicate click call detection (50KB < 100ms)', () => {
      const doc = `gantt\nclick a ${'call '.repeat(9970)}(\n) call b()\n`;
      const t0 = performance.now();
      const diag = buildErrorDiagnostic(
        {
          message: "Parse error on line 2: got 'callbackname'",
          hash: { token: 'callbackname', loc: { first_line: 2, first_column: 0 } },
        },
        doc,
        { diagramType: 'gantt' }
      );
      expect(performance.now() - t0).toBeLessThan(100);
      expect(diag.line).toBeGreaterThanOrEqual(1);
    });

    it('P2-1: keeps stateDiagram full-width scanning O(N) on 10,000 unclosed composite blocks (< 250ms)', () => {
      const doc = `stateDiagram-v2\n${'state a{\n'.repeat(10_000)}click\n`;
      const t0 = performance.now();
      const diag = buildErrorDiagnostic(new Error("Parse error on line 10002: got 'click'"), doc, {
        diagramType: 'stateDiagram-v2',
      });
      expect(performance.now() - t0).toBeLessThan(250);
      expect(diag.line).toBeGreaterThanOrEqual(1);
    });

    it('P2-3 & P2-4: suppressErrors skips diagnostic attachment cleanly and wrapErrorMessage strips XML 1.0 control chars', async () => {
      const suppressed = await mermaidAPI.parse('flowchart TD\n  A -> B', { suppressErrors: true });
      expect(suppressed).toBe(false);

      let rawErr: DiagnosticError | undefined;
      try {
        await Diagram.fromText('flowchart TD\n  A -> B', { suppressErrorDiagnostic: true });
      } catch (err) {
        rawErr = err as DiagnosticError;
      }
      expect(rawErr).toBeDefined();
      expect(rawErr?.diagnostic).toBeUndefined();

      const wrapped = wrapErrorMessage('Bad\x00\x07\x0B\x0C\x1Fmessage');
      expect(wrapped.join(' ')).toBe('Badmessage');
    });

    it('R2-P1-1: preserves multi-pass mixed after-dependency dates & setter recompilation in ganttDb', async () => {
      const mixedAfter = [
        'gantt',
        '  dateFormat YYYY-MM-DD',
        '  Task A :a, 2024-01-01, 5d',
        '  Task B :b, after a c, 3d',
        '  Task D :d, after c, 2d',
        '  Task C :c, 2024-01-20, 5d',
      ].join('\n');
      const parsed = await mermaidAPI.parse(mixedAfter);
      expect(parsed).toMatchObject({ diagramType: 'gantt' });

      const taskB = ganttDb.getTasks().find((t) => t.id === 'b');
      expect(taskB).toBeDefined();
      expect(taskB!.startTime.getFullYear()).toBe(2024);
      expect(taskB!.startTime.getMonth()).toBe(0);
      expect(taskB!.startTime.getDate()).toBe(25);

      // Subsequent setter call invalidates cache and genuinely recompiles tasks
      ganttDb.setExcludes('2024-01-26');
      const taskBAfterExclude = ganttDb.getTasks().find((t) => t.id === 'b');
      expect(taskBAfterExclude!.endTime.getDate()).toBe(29);
    });
  });

  describe('Red-Team Round 3 Hardening (XML 1.0 §2.2 nonchars, hint sanitization & bounded excerpts)', () => {
    it('P1-1: strips XML 1.0 control chars and U+FFFE/U+FFFF noncharacters from diagnostic hint/sourceLine/formatted and wrapErrorMessage while preserving valid emojis', async () => {
      const code = 'mindmap\n  root\n    a[bad\x00\x07\x0b\x1f\ufffe\uffff🚀(label)]';
      const err = await captureParseError(code);
      const diag = err.diagnostic!;
      expect(diag.code).toBe('MINDMAP_UNQUOTED_SPECIAL_CHARS');
      const hasIllegalXmlChar = (text: string): boolean => {
        for (let i = 0; i < text.length; i++) {
          const c = text.charCodeAt(i);
          if (
            (c >= 0x00 && c <= 0x08) ||
            c === 0x0b ||
            c === 0x0c ||
            (c >= 0x0e && c <= 0x1f) ||
            c === 0xfffe ||
            c === 0xffff
          ) {
            return true;
          }
        }
        return false;
      };
      for (const field of [diag.sourceLine, diag.hint ?? '', diag.formatted]) {
        expect(hasIllegalXmlChar(field)).toBe(false);
      }
      expect(diag.sourceLine).toContain('🚀');
      expect(diag.hint).toContain('🚀');

      const wrapped = wrapErrorMessage('Err\x00\x07\x0b\x0c\x1f\ufffe\uffff🚀ok');
      expect(wrapped.join(' ')).toBe('Err🚀ok');
    });

    it('P1-1: bounds interpolated mindmap hint excerpts on 50KB lines and avoids broken double-quoted hexagon hints', async () => {
      const hugeLine = `mindmap\n  root\n    a[${'x'.repeat(49_900)}(y)]`;
      const diagHuge = buildErrorDiagnostic(new Error('Parse error on line 3'), hugeLine, {
        diagramType: 'mindmap',
      });
      expect(diagHuge.code).toBe('MINDMAP_UNQUOTED_SPECIAL_CHARS');
      expect((diagHuge.hint ?? '').length).toBeLessThan(300);

      const quotedHex = 'mindmap\n  root\n    a{{"Config {prod}"}}}';
      const errHex = await captureParseError(quotedHex);
      expect(errHex.diagnostic?.code).toBe('MINDMAP_UNQUOTED_SPECIAL_CHARS');
      expect(errHex.diagnostic?.hint).not.toContain('""Config');
      expect(errHex.diagnostic?.hint).toContain('&quot;');
    });
  });
});
