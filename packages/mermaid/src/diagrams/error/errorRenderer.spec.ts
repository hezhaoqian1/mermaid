import { describe, expect, it } from 'vitest';
import { reset as resetConfig, setConfig } from '../../config.js';
import type { Diagram } from '../../Diagram.js';
import { jsdomIt } from '../../tests/util.js';
import errorDiagram from './errorDiagram.js';
import { draw, wrapErrorMessage } from './errorRenderer.js';

const errorTexts = (): string[] =>
  [...document.querySelectorAll('.error-text')].map((element) => element.textContent ?? '');

describe('wrapErrorMessage', () => {
  it('returns no lines for an empty message', () => {
    expect(wrapErrorMessage('')).toEqual([]);
    expect(wrapErrorMessage('   ')).toEqual([]);
  });

  it('keeps a short message on a single line', () => {
    const message = 'Edge limit exceeded. 501 edges found, but the limit is 500.';
    expect(wrapErrorMessage(message)).toEqual([message]);
  });

  it('normalizes whitespace and wraps at word boundaries', () => {
    const message = `a${' '.repeat(40)}${'b'.repeat(40)} c${'d'.repeat(39)}`;
    expect(wrapErrorMessage(message)).toEqual([`a ${'b'.repeat(40)}`, `c${'d'.repeat(39)}`]);
  });

  it('hard-wraps words that are longer than a line', () => {
    expect(wrapErrorMessage('x'.repeat(160))).toEqual([
      'x'.repeat(75),
      'x'.repeat(75),
      'x'.repeat(10),
    ]);
  });

  it('does not split surrogate pairs when hard-wrapping', () => {
    const emoji = '\u{1F600}'; // one code point, two UTF-16 code units
    expect(wrapErrorMessage(emoji.repeat(80))).toEqual([emoji.repeat(75), emoji.repeat(5)]);
  });

  it('caps the message at four lines with an ellipsis', () => {
    const word = 'w'.repeat(70);
    const message = [word, word, word, word, word, word].join(' ');
    const lines = wrapErrorMessage(message);
    expect(lines).toHaveLength(4);
    expect(lines[3]).toBe(`${word}...`);
  });

  it('does not split surrogate pairs when truncating', () => {
    const emoji = '\u{1F600}';
    const message = Array.from({ length: 6 }, () => emoji.repeat(70)).join(' ');
    const lines = wrapErrorMessage(message);
    expect(lines).toHaveLength(4);
    expect(lines[3]).toBe(`${emoji.repeat(70)}...`);
  });
});

describe('error diagram db', () => {
  it('clears the stored error message', () => {
    errorDiagram.db.setErrorMessage?.('Edge limit exceeded');
    expect(errorDiagram.db.getErrorMessage?.()).toBe('Edge limit exceeded');

    errorDiagram.db.clear?.();
    expect(errorDiagram.db.getErrorMessage?.()).toBeUndefined();
  });
});

describe('errorRenderer', () => {
  jsdomIt('draws the plain error graphic when there is no message', ({ svg }) => {
    draw('', 'svg', '11.12.0');

    expect(svg.node()?.getAttribute('viewBox')).toBe('0 0 2412 512');
    expect(errorTexts()).toEqual(['Syntax error in text', 'mermaid version 11.12.0']);
  });

  jsdomIt('draws the error message below the headline', ({ svg }) => {
    const message = 'Edge limit exceeded. 501 edges found, but the limit is 500.';
    const diag = { db: { getErrorMessage: () => message } };
    draw('', 'svg', '11.12.0', diag as unknown as Diagram);

    expect(svg.node()?.getAttribute('viewBox')).toBe('0 0 2412 556');
    const texts = errorTexts();
    expect(texts[0]).toBe('Syntax error in text');
    expect(texts[1]).toBe('mermaid version 11.12.0');
    expect(texts[2]).toBe(message);
  });

  jsdomIt('draws each wrapped line separately', ({ svg }) => {
    const message = ['one', 'two', 'three', 'four', 'five'].join(' ');
    const diag = { db: { getErrorMessage: () => `${'m'.repeat(75)} ${message}` } };
    draw('', 'svg', '11.12.0', diag as unknown as Diagram);

    const texts = errorTexts();
    expect(texts.slice(2)).toEqual(['m'.repeat(75), 'one two three four five']);
    expect(svg.node()?.getAttribute('viewBox')).toBe('0 0 2412 612');
  });

  jsdomIt(
    'condenses verbose Jison Expecting token walls while preserving got token and uses CJK-aligned monospace fallback',
    ({ svg }) => {
      const longJisonMsg =
        "Parse error on line 2:\n...CUSTOMER[\"Primary\"] ||--o{ ORDER\nExpecting 'EOF', 'NEWLINE', 'STYLE_SEPARATOR', 'BLOCK_START', 'title', 'acc_title', 'END', 'SUBGRAPH', got 'ONLY_ONE'";
      const diag = {
        db: {
          getErrorMessage: () => longJisonMsg,
          getErrorDiagnostic: () => ({
            code: 'ER_ALIAS_IN_RELATIONSHIP',
            line: 2,
            column: 11,
            visualColumn: 11,
            sourceLine: '  CUSTOMER["Primary"] ||--o{ ORDER : places',
            pointer: '          ^',
            message: longJisonMsg,
            hint: 'Entity aliases cannot be used inside ER relationship lines.',
            suggestion: 'CUSTOMER ||--o{ ORDER : places',
            formatted: '',
          }),
        },
      };
      draw('', 'svg', '12.3.0', diag as unknown as Diagram);

      const texts = errorTexts();
      const headline = texts[2];
      expect(headline).toBe(
        "Line 2, Col 11: Expecting 'EOF', 'NEWLINE', 'STYLE_SEPARATOR', ..., got 'ONLY_ONE'"
      );
      expect(headline).not.toContain('SUBGRAPH');

      const monoNodes = [...svg.node()!.querySelectorAll('text[font-family]')];
      expect(monoNodes.length).toBeGreaterThanOrEqual(2);
      expect(monoNodes[0].getAttribute('font-family')).toContain('NSimSun');
    }
  );

  jsdomIt(
    'sets explicit high-contrast fill and stroke:none on light diagnostic boxes and splits bare CR lines',
    ({ svg }) => {
      const bareCrMsg = "Parse error on line 2:\r...A ---> B\rExpecting 'LINK', got 'MINUS'";
      const diag = {
        db: {
          getErrorMessage: () => bareCrMsg,
          getErrorDiagnostic: () => ({
            code: 'FLOW_INVALID_ARROW',
            line: 2,
            column: 5,
            visualColumn: 5,
            sourceLine: '  A ---> B',
            pointer: '    ^',
            message: bareCrMsg,
            hint: 'Use --> for standard arrows.',
            suggestion: 'A --> B',
            formatted: '',
          }),
        },
      };
      draw('', 'svg', '12.3.0', diag as unknown as Diagram);

      const texts = [...svg.node()!.querySelectorAll('text.error-text')] as SVGTextElement[];
      expect(texts[2]?.textContent).toBe("Line 2, Col 5: Expecting 'LINK', got 'MINUS'");

      const snippetNode = texts.find((el) => el.textContent?.includes('A ---> B'));
      expect(snippetNode).toBeDefined();
      expect(snippetNode?.style.fill).toMatch(/^#0f172a$|^rgb\(15,\s*23,\s*42\)$/);
      expect(snippetNode?.style.stroke).toBe('none');

      const caretNode = texts.find((el) => el.textContent?.includes('^'));
      const hintNode = texts.find((el) => el.textContent?.includes('Use -->'));
      const tryLabelNode = texts.find((el) => el.textContent === 'Try:');
      const suggestionNode = texts.find((el) => el.textContent === 'A --> B');
      for (const el of [caretNode, hintNode, tryLabelNode, suggestionNode]) {
        expect(el).toBeDefined();
        expect(el?.style.stroke).toBe('none');
      }
      expect(hintNode?.style.fill).toMatch(/^#1d4ed8$|^rgb\(29,\s*78,\s*216\)$/);
      expect(tryLabelNode?.style.fill).toMatch(/^#15803d$|^rgb\(21,\s*128,\s*61\)$/);

      // In dark theme, Hint and Try: switch to high-contrast light colors on dark backgrounds.
      svg.node()!.innerHTML = '';
      setConfig({ theme: 'dark' });
      try {
        draw('', 'svg', '12.3.0', diag as unknown as Diagram);
        const darkTexts = [...svg.node()!.querySelectorAll('text.error-text')] as SVGTextElement[];
        const darkHint = darkTexts.find((el) => el.textContent?.includes('Use -->'));
        const darkTry = darkTexts.find((el) => el.textContent === 'Try:');
        expect(darkHint?.style.fill).toMatch(/^#93c5fd$|^rgb\(147,\s*197,\s*253\)$/);
        expect(darkTry?.style.fill).toMatch(/^#4ade80$|^rgb\(74,\s*222,\s*128\)$/);
      } finally {
        resetConfig();
      }
    }
  );
});
