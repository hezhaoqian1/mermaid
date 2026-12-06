import { describe, expect, it } from 'vitest';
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
});
