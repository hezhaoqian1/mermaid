import { beforeAll, describe, expect, it } from 'vitest';
import type { DiagnosticError } from '../errorDiagnostics.js';
import {
  buildErrorDiagnostic,
  isSankeyDiagram,
  scanSankeyStructure,
  simulatePatchedSankey,
} from '../errorDiagnostics.js';
import mermaidAPI from '../mermaidAPI.js';

const parseAndCaptureError = async (code: string) => {
  try {
    await mermaidAPI.parse(code);
  } catch (err) {
    const error = err as DiagnosticError & Error;
    expect(error.diagnostic).toBeDefined();
    return { error, diagnostic: error.diagnostic! };
  }
  throw new Error(`Expected sankey parse to fail, but it succeeded:\n${code}`);
};

describe('PR #2Q-1: sankey-beta diagnostics foundation', () => {
  beforeAll(() => {
    mermaidAPI.initialize({ startOnLoad: false, securityLevel: 'strict' });
  });

  describe('isSankeyDiagram predicate, Step 4 normalization & blank-line/lookahead alignment', () => {
    it('identifies sankey diagrams while strictly rejecting error and unrelated words', () => {
      expect(isSankeyDiagram('sankey')).toBe(true);
      expect(isSankeyDiagram('sankey-beta')).toBe(true);
      expect(isSankeyDiagram(undefined, 'sankey-beta')).toBe(true);
      expect(isSankeyDiagram(undefined, '  sankey')).toBe(true);
      expect(isSankeyDiagram(undefined, '%%{init:{}}%% sankey-beta')).toBe(true);
      expect(isSankeyDiagram(undefined, 'SankeyDiagram')).toBe(true);
      expect(isSankeyDiagram('error', 'sankey-beta')).toBe(false);
      expect(isSankeyDiagram('flowchart', 'sankey-beta')).toBe(false);
      expect(isSankeyDiagram(undefined, 'sankeyish')).toBe(false);
      expect(isSankeyDiagram(undefined, 'quadrantChart')).toBe(false);
    });

    it('normalizes case-mismatch, typo, and alias sankey headers safely in Step 4', async () => {
      const { diagnostic: dCaseBeta } = await parseAndCaptureError('Sankey-beta\nA,B,10');
      expect(dCaseBeta.code).toBe('HEADER_CASE_MISMATCH');
      expect(dCaseBeta.suggestion).toBe('sankey-beta');

      const { diagnostic: dCaseShort } = await parseAndCaptureError('Sankey\nA,B,10');
      expect(dCaseShort.code).toBe('HEADER_CASE_MISMATCH');
      expect(dCaseShort.suggestion).toBe('sankey');

      const { diagnostic: dCaseComment } = await parseAndCaptureError(
        'Sankey-beta: %% intro\nA,B,10'
      );
      expect(dCaseComment.code).toBe('HEADER_CASE_MISMATCH');
      // Inline `%%` is invalid on sankey header line, so normalized Try strips it cleanly
      expect(dCaseComment.suggestion).toBe('sankey-beta');

      const { diagnostic: dTypo } = await parseAndCaptureError('snakey-beta\nA,B,10');
      expect(dTypo.code).toBe('UNKNOWN_DIAGRAM_TYPO');
      expect(dTypo.suggestion).toBe('sankey-beta');

      const { diagnostic: dAlias } = await parseAndCaptureError('SankeyDiagram\nA,B,10');
      expect(dAlias.code).toBe('SANKEY_HEADER_SYNTAX');
      expect(dAlias.suggestion).toBe('sankey-beta');
    });

    it('aligns raw source lines accurately past YAML frontmatter, comments, blank lines, directives, and leading commas', async () => {
      // Blank-line collapse (#8537) + YAML frontmatter + full-line comment + directive
      const blankShiftedSrc = [
        '---',
        'title: Energy',
        '---',
        '%% intro comment',
        'sankey-beta',
        '',
        'Coal,Electricity,10',
        '%%{init:{}}%%',
        '',
        'Gas,Heat',
      ].join('\n');
      const { error: eBlank, diagnostic: dBlank } = await parseAndCaptureError(blankShiftedSrc);
      expect(eBlank.message).toMatch(/parse error/i);
      expect(dBlank.line).toBe(10);

      // Interior whitespace-only line after pure blank line maps to raw line 3, not raw line 2
      const wsOnlySrc = ['sankey-beta', '', '   ', 'A,B,10'].join('\n');
      const { diagnostic: dWsOnly } = await parseAndCaptureError(wsOnlySrc);
      expect(dWsOnly.line).toBe(3);

      // Indented directive-only line leaves leading spaces in `removeDirectives` and maps to raw line 2
      const indentedDirSrc = ['sankey-beta', '  %%{init:{}}%%', 'A,B,10'].join('\n');
      const { diagnostic: dIndentedDir } = await parseAndCaptureError(indentedDirSrc);
      expect(dIndentedDir.line).toBe(2);

      // Statement boundary lookahead advances from preceding newline to leading comma row
      const leadingCommaSrc = ['sankey-beta', '', 'A,B,10', '', ',C,5'].join('\n');
      const { diagnostic: dLeadComma } = await parseAndCaptureError(leadingCommaSrc);
      expect(dLeadComma.line).toBe(5);
      expect(dLeadComma.column).toBe(1);
    });
  });

  describe('scanSankeyStructure & simulatePatchedSankey exact live parser parity & cycle detection', () => {
    it('agrees with live mermaidAPI.parse() on all valid sankey forms', async () => {
      const validCases = [
        'sankey-beta\nA,B,10',
        'sankey\nA,B,10',
        'sankey-BETA\nA,B,10',
        '  sankey-beta\nA,B,10',
        '   \nsankey-beta\nA,B,10',
        '\t\nsankey-beta\nA,B,10',
        '\uFEFFsankey-beta\nA,B,10',
        'sankey-beta\n\nA,B,10\n\nB,C,5\n',
        'sankey-beta\nA,B,10\n   ',
        'sankey-beta\n"Sales, Q1",Revenue,100',
        'sankey-beta\n"Say ""Hi""",Target,10',
        'sankey-beta\n"""",Target,10',
        'sankey-beta\n"Line 1\nLine 2",Target,10',
        'sankey-beta\n"Line 1\n\nLine 2",Target,10',
        'sankey-beta\n%% comment with 中文（注释）\nA,B,10',
        'sankey-beta\n%% \nA,B,10',
        'sankey-beta\n%%{init:{}}%%\nA,B,10',
        '%%{init:{}}%% sankey-beta\nA,B,10',
        'sankey-beta%%{init:{}}%%\nA,B,10',
        'sankey-beta\nA,B,10 %%{init:{"sankey":{"suffix":"（万）"}}}%%',
        'sankey-beta\nA,B,10 %% inline ascii note',
        'sankey-beta\n  A , B , 10.5  ',
        'sankey-beta\nA,B,"10"   ',
        'sankey-beta\n ,B,10',
        'sankey-beta\nA, ,10',
        'sankey-beta\nA,B, \nB,C,5',
        'sankey-beta\n<span class="x">A</span>,B,10',
        'sankey-beta\nA,B,10\nB,A,5',
        'sankey-beta\nA,A,10',
      ];

      for (const code of validCases) {
        await expect(mermaidAPI.parse(code), `Expected live pass:\n${code}`).resolves.toBeTruthy();
        const structure = scanSankeyStructure(code.split('\n'), 0);
        expect(structure.valid, `Expected scanner valid=true for:\n${code}`).toBe(true);
      }
    });

    it('agrees with live mermaidAPI.parse() on real sankey failures and records metadata', async () => {
      const invalidCases = [
        'Sankey-beta\nA,B,10',
        'sankey-beta',
        'sankey-beta\n\n',
        'sankey-beta\n%% only comment',
        'sankey-beta   \nA,B,10',
        'sankey-beta:\nA,B,10',
        'sankey-beta TD\nA,B,10',
        'sankey-beta A,B,10',
        'sankey-beta %% inline\nA,B,10',
        'sankey-beta %%{init:{}}%%\nA,B,10',
        'sankey-beta\n  %%{init:{}}%%\nA,B,10',
        'sankey-beta\n   \nA,B,10',
        'sankey-beta\n\t\nA,B,10',
        'sankey-beta\n%%\nA,B,10',
        'sankey-beta\nA,B',
        'sankey-beta\nA',
        'sankey-beta\n,B,10',
        'sankey-beta\nA,,10',
        'sankey-beta\nA,B,',
        'sankey-beta\nA,B, ',
        'sankey-beta\n"",B,10',
        'sankey-beta\nA,"",10',
        'sankey-beta\nSales, Q1,Revenue,100',
        'sankey-beta\nA,B,1,000',
        'sankey-beta\nA,B,10,',
        'sankey-beta\nA -> B: 10',
        'sankey-beta\nA;B;10',
        'sankey-beta\nA\tB\t10',
        'sankey-beta\n\tA,B,10',
        'sankey-beta\n"Sales,Revenue,100',
        'sankey-beta\nA "x" B,C,10',
        'sankey-beta\n"A" extra,B,10',
        'sankey-beta\n "A",B,10',
        'sankey-beta\nA, "B", 10',
        'sankey-beta\nA,B,"10"   \nB,C,5',
        'sankey-beta\nA,B,"10" %% note',
        'sankey-beta\n"Say "Hi"",B,10',
        'sankey-beta\n# comment\nA,B,10',
        'sankey-beta\n// comment\nA,B,10',
        'sankey-beta\ntitle Energy Flow\nA,B,10',
        'sankey-beta\n能源,发电,10',
        'sankey-beta\n"能源","发电",10',
        'sankey-beta\nA，B，10',
        'sankey-beta\nCafé,Shop,10',
        'sankey-beta\nA#35;B,C,10',
        'sankey-beta\nA#amp;B,C,10',
      ];

      for (const code of invalidCases) {
        await expect(mermaidAPI.parse(code), `Expected live fail:\n${code}`).rejects.toThrow();
        const structure = scanSankeyStructure(code.split('\n'), 0);
        expect(structure.valid, `Expected scanner valid=false for:\n${code}`).toBe(false);
      }

      const unclosed = scanSankeyStructure(['sankey-beta', '"Sales,Revenue,100'], 0);
      expect(unclosed.unclosedQuoteLine).toBe(2);

      const cjk = scanSankeyStructure(['sankey-beta', 'A能源,B,10'], 0);
      expect(cjk.firstDisallowedChar).toEqual({ line: 2, col: 2, kind: 'non-ascii', token: '能' });

      const tab = scanSankeyStructure(['sankey-beta', 'A\tB\t10'], 0);
      expect(tab.firstDisallowedChar).toEqual({ line: 2, col: 2, kind: 'tab', token: '\t' });

      const ent = scanSankeyStructure(['sankey-beta', 'A#35;B,C,10'], 0);
      expect(ent.firstDisallowedChar).toEqual({ line: 2, col: 2, kind: 'entity', token: '#35;' });

      // CRLF & missing-header rejection
      expect(scanSankeyStructure(['sankey-beta\r', 'A,B,10\r'], 0).valid).toBe(true);
      expect(scanSankeyStructure([''], 0).valid).toBe(false);
      expect(scanSankeyStructure(['sankey-beta', 'A,B,10'], 5).valid).toBe(false);
    });

    it('detects cycles in O(V+E) DFS and gates single-line Try patches via simulatePatchedSankey', () => {
      const cycle2 = scanSankeyStructure(['sankey-beta', 'A,B,10', 'B,A,5'], 0);
      expect(cycle2.valid).toBe(true);
      expect(cycle2.firstCycle).toEqual({
        backEdgeLine: 3,
        source: 'B',
        target: 'A',
        path: ['A', 'B', 'A'],
      });

      const selfLoop = scanSankeyStructure(['sankey-beta', 'A,A,10'], 0);
      expect(selfLoop.firstCycle).toEqual({
        backEdgeLine: 2,
        source: 'A',
        target: 'A',
        path: ['A', 'A'],
      });

      const cycle3 = scanSankeyStructure(['sankey-beta', 'A,B,10', 'B,C,8', 'C,A,3'], 0);
      expect(cycle3.firstCycle).toEqual({
        backEdgeLine: 4,
        source: 'C',
        target: 'A',
        path: ['A', 'B', 'C', 'A'],
      });

      expect(
        simulatePatchedSankey(['sankey-beta', 'A,B,10', 'B,A,5'], 0, 3, 'B,A (return),5', true)
      ).toBe(true);
      expect(simulatePatchedSankey(['sankey-beta', 'A,B,10', 'B,A,5'], 0, 3, 'B,A,5', true)).toBe(
        false
      );
      expect(simulatePatchedSankey(['sankey-beta', 'A, "B", 10'], 0, 2, 'A,"B", 10')).toBe(true);
      expect(simulatePatchedSankey(['sankey-beta', 'A,B,1,000'], 0, 2, 'A,B,1000')).toBe(true);
      expect(simulatePatchedSankey(['sankey-beta', '能源,发电,10'], 0, 2, '"能源","发电",10')).toBe(
        false
      );
    });
  });

  describe('O(N) 50KB adversarial performance & prototype-pollution safety', () => {
    it('scans 50KB CSV & 10,000-node deep chains iteratively in under 250ms each', () => {
      const payloads = [
        'sankey-beta\n' + Array.from({ length: 10_000 }, (_, i) => `N${i},N${i + 1},1`).join('\n'),
        `sankey-beta\n"${'x'.repeat(50_000)}",B,10`,
        `sankey-beta\n${'a'.repeat(50_000)},B,10`,
        `sankey-beta\n"${'""'.repeat(15_000)}",B,10`,
        `sankey-beta\n${' '.repeat(45_000)}A,B,10`,
        'sankey-beta\n"unclosed\n' + Array.from({ length: 2000 }, (_, i) => `line ${i}`).join('\n'),
      ];

      for (const payload of payloads) {
        const rawLines = payload.split('\n');
        const t0 = performance.now();
        const structure = scanSankeyStructure(rawLines, 0);
        simulatePatchedSankey(rawLines, 0, rawLines.length, 'A,B,10');
        buildErrorDiagnostic(new Error('Parse error on line 2'), payload, {
          diagramType: 'sankey',
        });
        expect(structure.lineContexts.length).toBe(rawLines.length);
        expect(performance.now() - t0).toBeLessThan(250);
      }
    });

    it('handles prototype-chain node IDs (__proto__, constructor, toString) safely in cycle DFS', async () => {
      const code = ['sankey-beta', '__proto__,constructor,10', 'constructor,toString,5'].join('\n');
      await expect(mermaidAPI.parse(code)).resolves.toBeTruthy();
      const structure = scanSankeyStructure(code.split('\n'), 0);
      expect(structure.valid).toBe(true);
      expect(structure.firstCycle).toBeUndefined();

      const protoCycle = scanSankeyStructure(
        ['sankey-beta', '__proto__,constructor,10', 'constructor,__proto__,5'],
        0
      );
      expect(protoCycle.firstCycle?.backEdgeLine).toBe(3);
    });
  });
});
