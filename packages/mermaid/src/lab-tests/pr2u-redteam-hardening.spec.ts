// cspell:ignore fullwidth levenshtein redteam
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import type { DiagnosticError } from '../errorDiagnostics.js';
import {
  attachErrorDiagnostic,
  buildErrorDiagnostic,
  registerDiagnosticLocation,
  scanBlockStructure,
  scanSankeyStructure,
} from '../errorDiagnostics.js';
import { mermaidAPI } from '../mermaidAPI.js';

const BUDGET_MS = 250;

describe('Red-Team Audit Hardening — Reproduction & Regression Suite', () => {
  beforeAll(() => {
    addDiagrams();
  });

  afterAll(() => {
    mermaidAPI.globalReset();
  });

  beforeEach(() => {
    document.body.innerHTML = '';
    mermaidAPI.initialize({
      securityLevel: 'strict',
      logLevel: 'fatal',
      suppressErrorRendering: true,
    });
  });

  describe('Finding 1 (P0): maxTextSize DoS bypass & bogus diagnostic misclassification', () => {
    it('does not bypass maxTextSize or attach bogus FULLWIDTH_PUNCTUATION in mermaidAPI.parse()', async () => {
      const oversized = '：'.repeat(80_000) + '!';
      const t0 = performance.now();
      let caught: DiagnosticError | undefined;
      try {
        await mermaidAPI.parse(oversized);
      } catch (err) {
        caught = err as DiagnosticError;
      }
      const elapsed = performance.now() - t0;

      expect(caught).toBeInstanceOf(Error);
      expect(caught?.message).toBe('Maximum text size in diagram exceeded');
      expect(caught?.diagnostic).toBeUndefined();
      expect(elapsed).toBeLessThan(BUDGET_MS);
    });

    it('short-circuits maxTextSize errors and >500KB raw inputs inside buildErrorDiagnostic()', () => {
      const oversizedQuadrant =
        'quadrantChart\nbad line\n' + 'x“1”\n'.repeat(4_000) + '%% ' + 'a'.repeat(35_000);
      const t0 = performance.now();
      const d1 = buildErrorDiagnostic(
        new Error('Maximum text size in diagram exceeded'),
        oversizedQuadrant
      );
      const elapsed1 = performance.now() - t0;

      expect(d1.code).toBeUndefined();
      expect(d1.line).toBe(1);
      expect(elapsed1).toBeLessThan(BUDGET_MS);

      const oversizedFullwidth = '：'.repeat(80_000) + '!';
      const t1 = performance.now();
      const d2 = buildErrorDiagnostic(
        new Error('Maximum text size in diagram exceeded'),
        oversizedFullwidth
      );
      const elapsed2 = performance.now() - t1;

      expect(d2.code).toBeUndefined();
      expect(elapsed2).toBeLessThan(BUDGET_MS);

      const hugeRaw = 'quadrantChart\nbad line\n' + 'x“1”\n'.repeat(110_000);
      const t2 = performance.now();
      const d3 = buildErrorDiagnostic(new Error('Parse error on line 2'), hugeRaw, {
        diagramType: 'quadrantChart',
      });
      const elapsed3 = performance.now() - t2;

      expect(d3.code).toBeUndefined();
      expect(elapsed3).toBeLessThan(BUDGET_MS);
    });
  });

  describe('Finding 2 (P0): O(N^2) detectFullwidthInBody full-document rescans across 4 diagrams', () => {
    it('keeps quadrantChart Step 8 body fullwidth scan strictly O(N) (<250ms on 20KB & curly-only 36KB)', () => {
      const text = 'quadrantChart\nbad line\n' + 'x“1”\n'.repeat(4_000);
      const t0 = performance.now();
      const diag = buildErrorDiagnostic(new Error('Parse error on line 2'), text, {
        diagramType: 'quadrantChart',
        cleanedText: text,
      });
      const elapsed = performance.now() - t0;

      expect(diag.line).toBe(2);
      expect(elapsed).toBeLessThan(BUDGET_MS);

      const curlyValidFlood =
        'quadrantChart\nbad line\nx-axis Low --> High\n' + '“A:B”: [0.5, 0.5]\n'.repeat(2_000);
      const t1 = performance.now();
      const diag2 = buildErrorDiagnostic(new Error('Parse error on line 2'), curlyValidFlood, {
        diagramType: 'quadrantChart',
        cleanedText: curlyValidFlood,
      });
      const elapsed2 = performance.now() - t1;

      expect(diag2.line).toBe(2);
      expect(elapsed2).toBeLessThan(BUDGET_MS);
    });

    it('keeps requirementDiagram Step 8 body fullwidth scan strictly O(N) on colon and stray brace floods', () => {
      const colonFlood = 'requirementDiagram\nbad line\n' + 'x：y\n'.repeat(3_000);
      const t0 = performance.now();
      const d1 = buildErrorDiagnostic(new Error('Parse error on line 2'), colonFlood, {
        diagramType: 'requirement',
        cleanedText: colonFlood,
      });
      const elapsed1 = performance.now() - t0;

      expect(d1.line).toBe(2);
      expect(elapsed1).toBeLessThan(BUDGET_MS);

      const braceFlood = 'requirementDiagram\nbad line\n' + '｝\n'.repeat(3_000);
      const t1 = performance.now();
      const d2 = buildErrorDiagnostic(new Error('Parse error on line 2'), braceFlood, {
        diagramType: 'requirement',
        cleanedText: braceFlood,
      });
      const elapsed2 = performance.now() - t1;

      expect(d2.line).toBe(2);
      expect(elapsed2).toBeLessThan(BUDGET_MS);
    });

    it('keeps sankey-beta Step 8 body fullwidth scan strictly O(N) and clears inDirective on }%% tail', () => {
      const text = 'sankey-beta\n%%{\n}%% 甲\nA,B,10\nA,B,10\n' + 'a，b\n'.repeat(3_000);
      const structure = scanSankeyStructure(text.split('\n'), 0);
      expect(structure.lineContexts[2]?.inDirective).toBe(false);

      const t0 = performance.now();
      const diag = buildErrorDiagnostic(new Error('Lexical error on line 2'), text, {
        diagramType: 'sankey',
      });
      const elapsed = performance.now() - t0;

      expect(diag.line).toBeGreaterThanOrEqual(1);
      expect(elapsed).toBeLessThan(BUDGET_MS);
    });

    it('keeps block-beta Step 8 body fullwidth scan strictly O(N) (<250ms on 15KB)', () => {
      const text = 'block-beta\na:\n' + 'A[“x”\n'.repeat(2_500);
      const t0 = performance.now();
      const diag = buildErrorDiagnostic(new Error('Parse error on line 2'), text, {
        diagramType: 'block',
        cleanedText: text,
      });
      const elapsed = performance.now() - t0;

      expect(diag.line).toBe(2);
      expect(elapsed).toBeLessThan(BUDGET_MS);
    });
  });

  describe('Finding 3 (P1): 6 polynomial ReDoS regexes in header & architecture-beta detectors', () => {
    const redosCases: readonly {
      name: string;
      text: string;
      errMsg: string;
      errName?: string;
      diagramType?: string;
    }[] = [
      {
        name: 'detectUnknownDiagramHeader fullwidth colon run (line 2102)',
        text: '：'.repeat(48_000) + '!',
        errMsg: 'No diagram type detected matching given configuration for text',
        errName: 'UnknownDiagramError',
      },
      {
        name: 'detectArchitectureSyntaxMistakes header fullwidth colon run (line 43793)',
        text: 'architecture' + '：'.repeat(48_000) + '!',
        errMsg: 'Lexer error on line 1, column 1',
        diagramType: 'architecture',
      },
      {
        name: 'architecture trailing-hyphen ID strip (line 44382)',
        text: 'architecture-beta\nservice ' + '-'.repeat(48_000) + 'a-',
        errMsg: 'Lexer error on line 2, column 1',
        diagramType: 'architecture',
      },
      {
        name: 'architecture invalid-ID hyphen strip (line 44412)',
        text: 'architecture-beta\nservice a' + '-'.repeat(48_000) + '!',
        errMsg: 'Lexer error on line 2, column 1',
        diagramType: 'architecture',
      },
      {
        name: 'architecture junction trailing in-clause whitespace run (line 44487)',
        text: 'architecture-beta\njunction a (' + ' '.repeat(48_000) + ')',
        errMsg: 'Lexer error on line 2, column 1',
        diagramType: 'architecture',
      },
      {
        name: 'architecture unclosed title bracket trailing in-clause whitespace run (line 44637)',
        text: 'architecture-beta\nservice a [' + ' '.repeat(48_000) + '!',
        errMsg: 'Lexer error on line 2, column 1',
        diagramType: 'architecture',
      },
    ];

    for (const tc of redosCases) {
      it(`stays strictly O(L) (<250ms) for ${tc.name}`, () => {
        const err = new Error(tc.errMsg);
        if (tc.errName) {
          err.name = tc.errName;
        }
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(err, tc.text, {
          diagramType: tc.diagramType,
          cleanedText: tc.text,
        });
        const elapsed = performance.now() - t0;

        expect(diag.line).toBeGreaterThanOrEqual(1);
        expect(elapsed).toBeLessThan(BUDGET_MS);
      });
    }
  });

  describe('Finding 4 (P1): O(L^2) backward whitespace rescan in scanArchitectureLineForFullwidth', () => {
    it('stays strictly O(L) (<250ms) on bracket + 24K spaces + 12K alternating typographic dashes and 48K fullwidth semicolons', () => {
      const text = 'architecture-beta\n[a]' + ' '.repeat(24_000) + '—–'.repeat(12_000);
      const t0 = performance.now();
      const diag = buildErrorDiagnostic(new Error('Lexer error on line 2, column 1'), text, {
        diagramType: 'architecture',
        cleanedText: text,
      });
      const elapsed = performance.now() - t0;

      expect(diag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diag.line).toBe(2);
      expect(elapsed).toBeLessThan(BUDGET_MS);

      const semiText = 'architecture-beta\n' + '；'.repeat(48_000);
      const t1 = performance.now();
      const dSemi = buildErrorDiagnostic(new Error('Lexer error on line 2, column 1'), semiText, {
        diagramType: 'architecture',
        cleanedText: semiText,
      });
      const elapsedSemi = performance.now() - t1;

      expect(dSemi.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dSemi.line).toBe(2);
      expect(elapsedSemi).toBeLessThan(BUDGET_MS);
    });
  });

  describe('Finding 5 (P1): Unbounded O(L^2) Levenshtein in findUniqueFuzzyArchId', () => {
    it('bounds fuzzy ID matching (<250ms) on 24KB parent/node identifiers', () => {
      const idA = 'a'.repeat(24_000);
      const idB = 'b'.repeat(24_000);
      const parentText = `architecture-beta\ngroup ${idA}\nservice s in ${idB}`;
      const t0 = performance.now();
      const d1 = buildErrorDiagnostic(
        new Error(
          "The service [s]'s parent does not exist. Please make sure the parent is created before this service"
        ),
        parentText,
        { diagramType: 'architecture', cleanedText: parentText }
      );
      const elapsed1 = performance.now() - t0;

      expect(d1.code).toBe('ARCH_PARENT_NOT_FOUND');
      expect(elapsed1).toBeLessThan(BUDGET_MS);

      const sA = 'a'.repeat(16_000);
      const sB = 'b'.repeat(16_000);
      const edgeText = `architecture-beta\nservice ${sA}\n${sB}:R --> L:${sA}`;
      const t1 = performance.now();
      const d2 = buildErrorDiagnostic(
        new Error(
          `The left-hand id [${sB}] does not yet exist. Please create the service/group before declaring an edge to it.`
        ),
        edgeText,
        { diagramType: 'architecture', cleanedText: edgeText }
      );
      const elapsed2 = performance.now() - t1;

      expect(d2.code).toBe('ARCH_EDGE_UNDECLARED_NODE');
      expect(elapsed2).toBeLessThan(BUDGET_MS);
    });
  });

  describe('Finding 6 (P1): Unbounded recursion stack overflow in scanBlockCore', () => {
    it('handles 6,000 nested unclosed block statements without RangeError stack overflow', () => {
      const text = 'block-beta\n' + 'block\n'.repeat(6_000);
      const t0 = performance.now();
      const diag = buildErrorDiagnostic(
        new Error("Parse error on line 6001:\nExpecting 'END', got 'EOF'"),
        text,
        {
          diagramType: 'block',
          cleanedText: text,
        }
      );
      const elapsed = performance.now() - t0;

      expect(diag.code).toBe('BLOCK_UNCLOSED_COMPOSITE');
      expect(elapsed).toBeLessThan(BUDGET_MS);
    });

    it('handles 6,000 nested closed block statements across Pass 1 (collectAllIds) and Pass 2 (simulatePopulate)', () => {
      const text =
        'block-beta\n' + 'block\n'.repeat(6_000) + '  leaf["Leaf"]\n' + 'end\n'.repeat(6_000);
      const t0 = performance.now();
      const structure = scanBlockStructure(text.split('\n'), 0);
      const elapsed = performance.now() - t0;

      expect(structure.valid).toBe(true);
      expect(structure.declaredIds.has('leaf')).toBe(true);
      expect(elapsed).toBeLessThan(BUDGET_MS);
    });
  });

  describe('Finding 7 (P1): O(L^2) dash-run scans in quadrantChart', () => {
    it('stays strictly O(L) (<250ms) on 25,000-dash axis and classDef lines', () => {
      const axisText = `quadrantChart\n  x-axis Left ${'-'.repeat(25_000)} Right`;
      const t0 = performance.now();
      const d1 = buildErrorDiagnostic(new Error('Parse error on line 2'), axisText, {
        diagramType: 'quadrantChart',
        cleanedText: axisText,
      });
      const elapsed1 = performance.now() - t0;

      expect(d1.line).toBe(2);
      expect(elapsed1).toBeLessThan(BUDGET_MS);

      const classText = `quadrantChart\n  classDef a${'-'.repeat(25_000)} color: #fff`;
      const t1 = performance.now();
      const d2 = buildErrorDiagnostic(new Error('Parse error on line 2'), classText, {
        diagramType: 'quadrantChart',
        cleanedText: classText,
      });
      const elapsed2 = performance.now() - t1;

      expect(d2.line).toBe(2);
      expect(elapsed2).toBeLessThan(BUDGET_MS);
    });
  });

  describe('Cross-cutting locks: XSS rendering sanitization & D-011 frozen-error immutability', () => {
    it('renders XSS/HTML/control-char error payloads strictly as inert SVG text nodes', async () => {
      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        suppressErrorRendering: false,
      });
      const xssInput = [
        'architecture-beta',
        '  service <img src=x onerror=alert(1)>(server)[</text><script>alert(1)</script>]',
      ].join('\n');

      await expect(mermaidAPI.render('redteam-xss-svg', xssInput)).rejects.toThrow();

      const svgEl = document.querySelector('#dredteam-xss-svg svg, #redteam-xss-svg');
      expect(svgEl).not.toBeNull();
      expect(svgEl?.querySelector('script')).toBeNull();
      expect(svgEl?.querySelector('img')).toBeNull();
      const hasEventHandlerAttr = [...(svgEl?.querySelectorAll('*') ?? [])].some((el) =>
        [...el.attributes].some((attr) => /^on/i.test(attr.name))
      );
      expect(hasEventHandlerAttr).toBe(false);
      expect(svgEl?.innerHTML ?? '').toContain('&lt;img');
      expect(svgEl?.innerHTML ?? '').not.toContain('<img');
      expect(svgEl?.innerHTML ?? '').not.toContain('<script');
    });

    it('never mutates or throws on frozen error objects (D-011 lock)', () => {
      const err = Object.freeze(new Error('Parse error on line 2'));
      expect(() =>
        registerDiagnosticLocation(err, {
          first_line: 2,
          last_line: 2,
          first_column: 0,
          last_column: 5,
        })
      ).not.toThrow();
      expect(() => attachErrorDiagnostic(err, 'architecture-beta\nbad')).not.toThrow();
      expect(err.message).toBe('Parse error on line 2');
    });
  });
});
