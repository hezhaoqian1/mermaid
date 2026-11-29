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

const applySuggestionAndVerify = async (
  code: string,
  line: number,
  suggestion: string | undefined,
  requireAcyclic = false
): Promise<string> => {
  expect(suggestion, `Expected verified Try suggestion for:\n${code}`).toBeDefined();
  const lines = code.split('\n');
  lines[line - 1] = suggestion!;
  const patched = lines.join('\n');
  await expect(
    mermaidAPI.parse(patched),
    `Patched sankey diagram must pass live mermaidAPI.parse():\n${patched}`
  ).resolves.toBeTruthy();
  if (requireAcyclic) {
    const headerIdx = lines.findIndex((l) => /^\s*(?:%%{.*}%%\s*)?sankey(?:-beta)?/i.test(l));
    const scanned = scanSankeyStructure(lines, Math.max(0, headerIdx));
    expect(scanned.firstCycle, `Patched sankey must be acyclic:\n${patched}`).toBeUndefined();
  }
  return patched;
};

describe('PR #2Q-2: sankey-beta mistake detectors, domain errors & zero-FP CJK full-width rules', () => {
  beforeAll(() => {
    mermaidAPI.initialize({ startOnLoad: false, securityLevel: 'strict' });
  });

  describe('render-time domain diagnostics (SANKEY_CIRCULAR_LINK & SANKEY_INVALID_ALIGNMENT)', () => {
    it('diagnoses 2-cycles past frontmatter & blank lines with cycle path and verified acyclic Try', async () => {
      const code = [
        '---',
        'title: Energy Feedback',
        '---',
        '%% monthly balance',
        'sankey-beta',
        '',
        'Coal,Electricity,10',
        '',
        'Electricity,Coal,5',
      ].join('\n');
      await expect(mermaidAPI.parse(code)).resolves.toBeTruthy();

      const err = new Error('circular link');
      const originalMsg = err.message;
      const diag = buildErrorDiagnostic(err, code, { diagramType: 'sankey' });
      expect(err.message).toBe(originalMsg);
      expect(diag.code).toBe('SANKEY_CIRCULAR_LINK');
      expect(diag.line).toBe(9);
      expect(diag.column).toBe(1);
      expect(diag.hint).toContain('Coal -> Electricity -> Coal');
      expect(diag.suggestion).toBe('Electricity,Coal (return),5');
      await applySuggestionAndVerify(code, diag.line, diag.suggestion, true);
    });

    it('handles self-loops, 3-cycles, quoted comma targets, inline directives, multi-cycles, long names & prototype keys', async () => {
      // Self-loop
      const selfCode = 'sankey-beta\nHeat,Heat,10';
      const dSelf = buildErrorDiagnostic(new Error('circular link'), selfCode, {
        diagramType: 'sankey',
      });
      expect(dSelf.code).toBe('SANKEY_CIRCULAR_LINK');
      expect(dSelf.line).toBe(2);
      expect(dSelf.hint).toMatch(/self-loop/i);
      await applySuggestionAndVerify(selfCode, dSelf.line, dSelf.suggestion, true);

      // 3-cycle
      const cycle3Code = 'sankey-beta\nA,B,10\nB,C,8\nC,A,3';
      const d3 = buildErrorDiagnostic(new Error('circular link'), cycle3Code, {
        diagramType: 'sankey',
      });
      expect(d3.code).toBe('SANKEY_CIRCULAR_LINK');
      expect(d3.line).toBe(4);
      expect(d3.hint).toContain('A -> B -> C -> A');
      await applySuggestionAndVerify(cycle3Code, d3.line, d3.suggestion, true);

      // Quoted comma target preserves RFC 4180 quotes
      const quotedCycle = 'sankey-beta\n"A, 1",B,10\nB,"A, 1",5';
      const dQuoted = buildErrorDiagnostic(new Error('circular link'), quotedCycle, {
        diagramType: 'sankey',
      });
      expect(dQuoted.code).toBe('SANKEY_CIRCULAR_LINK');
      expect(dQuoted.suggestion).toBe('B,"A, 1 (return)",5');
      await applySuggestionAndVerify(quotedCycle, dQuoted.line, dQuoted.suggestion, true);

      // Preserves trailing inline directive on back-edge row
      const inlineDirCycle = 'sankey-beta\nA,B,10\nB,A,5 %%{init:{"sankey":{"suffix":"%"}}}%%';
      const dDir = buildErrorDiagnostic(new Error('circular link'), inlineDirCycle, {
        diagramType: 'sankey',
      });
      expect(dDir.code).toBe('SANKEY_CIRCULAR_LINK');
      expect(dDir.suggestion).toBe('B,A (return),5 %%{init:{"sankey":{"suffix":"%"}}}%%');
      await applySuggestionAndVerify(inlineDirCycle, dDir.line, dDir.suggestion, true);

      // Multi-cycle suppresses incomplete single-line Try
      const multiCycle = 'sankey-beta\nA,B,10\nB,A,5\nC,D,10\nD,C,5';
      const dMulti = buildErrorDiagnostic(new Error('circular link'), multiCycle, {
        diagramType: 'sankey',
      });
      expect(dMulti.code).toBe('SANKEY_CIRCULAR_LINK');
      expect(dMulti.line).toBe(3);
      expect(dMulti.suggestion).toBeUndefined();

      // Long node names & >6 hops remain bounded in hint
      const longPrefix = 'Node'.repeat(60);
      const longChain = [
        'sankey-beta',
        `${longPrefix}0,${longPrefix}1,1`,
        `${longPrefix}1,${longPrefix}2,1`,
        `${longPrefix}2,${longPrefix}3,1`,
        `${longPrefix}3,${longPrefix}4,1`,
        `${longPrefix}4,${longPrefix}5,1`,
        `${longPrefix}5,${longPrefix}6,1`,
        `${longPrefix}6,${longPrefix}0,1`,
      ].join('\n');
      const dLong = buildErrorDiagnostic(new Error('circular link'), longChain, {
        diagramType: 'sankey',
      });
      expect(dLong.code).toBe('SANKEY_CIRCULAR_LINK');
      expect(dLong.hint).toBeDefined();
      expect(dLong.hint!.length).toBeLessThan(400);
      expect(dLong.hint).toContain('...');

      // Prototype keys
      const protoCycle = 'sankey-beta\n__proto__,constructor,10\nconstructor,__proto__,5';
      const dProto = buildErrorDiagnostic(new Error('circular link'), protoCycle, {
        diagramType: 'sankey',
      });
      expect(dProto.code).toBe('SANKEY_CIRCULAR_LINK');
      expect(dProto.line).toBe(3);
      await applySuggestionAndVerify(protoCycle, dProto.line, dProto.suggestion, true);
    });

    it('diagnoses invalid config.sankey.nodeAlignment TypeError in init directive, frontmatter, and JS config', () => {
      const runtimeErr = new TypeError("Cannot read properties of undefined (reading 'length')");

      const initCode = '%%{init:{"sankey":{"nodeAlignment":"middle"}}}%%\nsankey-beta\nA,B,10';
      const dInit = buildErrorDiagnostic(runtimeErr, initCode, { diagramType: 'sankey' });
      expect(dInit.code).toBe('SANKEY_INVALID_ALIGNMENT');
      expect(dInit.line).toBe(1);
      expect(dInit.column).toBe(initCode.indexOf('nodeAlignment') + 1);
      expect(dInit.hint).toContain("'left', 'right', 'center', or 'justify'");

      const fmCode = [
        '---',
        'config:',
        '  sankey:',
        '    nodeAlignment: toString',
        '---',
        'sankey-beta',
        'A,B,10',
      ].join('\n');
      const dFm = buildErrorDiagnostic(runtimeErr, fmCode, { diagramType: 'sankey' });
      expect(dFm.code).toBe('SANKEY_INVALID_ALIGNMENT');
      expect(dFm.line).toBe(4);
      expect(dFm.column).toBe(5);

      const jsCfgCode = 'sankey-beta\nA,B,10';
      const dJs = buildErrorDiagnostic(runtimeErr, jsCfgCode, { diagramType: 'sankey' });
      expect(dJs.code).toBe('SANKEY_INVALID_ALIGNMENT');
      expect(dJs.line).toBe(1);
    });
  });

  describe('syntax mistake detectors (live mermaidAPI.parse round-trip)', () => {
    it('detects unclosed double quotes (SANKEY_UNCLOSED_QUOTE) at the opening line', async () => {
      const code = 'sankey-beta\nA,B,10\n"Sales,Revenue,100\nC,D,5';
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('SANKEY_UNCLOSED_QUOTE');
      expect(diagnostic.line).toBe(3);
      expect(diagnostic.column).toBe(1);
    });

    it('detects empty diagrams & malformed headers (SANKEY_HEADER_SYNTAX)', async () => {
      for (const emptyCode of ['sankey-beta', 'sankey-beta\n\n', 'sankey-beta\n%% comment']) {
        const { diagnostic } = await parseAndCaptureError(emptyCode);
        expect(diagnostic.code).toBe('SANKEY_HEADER_SYNTAX');
        expect(diagnostic.line).toBe(1);
        expect(diagnostic.hint).toMatch(/at least one csv data row/i);
      }

      const trailingSpace = 'sankey-beta   \nA,B,10';
      const { diagnostic: dSp } = await parseAndCaptureError(trailingSpace);
      expect(dSp.code).toBe('SANKEY_HEADER_SYNTAX');
      expect(dSp.line).toBe(1);
      expect(dSp.column).toBe(12);
      await applySuggestionAndVerify(trailingSpace, dSp.line, dSp.suggestion);

      const dirSpace = 'sankey-beta %%{init:{}}%%\nA,B,10';
      const { diagnostic: dDirSp } = await parseAndCaptureError(dirSpace);
      expect(dDirSp.code).toBe('SANKEY_HEADER_SYNTAX');
      expect(dDirSp.line).toBe(1);
      expect(dDirSp.column).toBe(12);
      expect(dDirSp.suggestion).toBe('sankey-beta%%{init:{}}%%');
      await applySuggestionAndVerify(dirSpace, dDirSp.line, dDirSp.suggestion);

      for (const badHeader of [
        'sankey-beta:\nA,B,10',
        'sankey-beta TD\nA,B,10',
        'sankey-beta %% intro\nA,B,10',
      ]) {
        const { diagnostic } = await parseAndCaptureError(badHeader);
        expect(diagnostic.code).toBe('SANKEY_HEADER_SYNTAX');
        expect(diagnostic.line).toBe(1);
        expect(diagnostic.suggestion).toBe('sankey-beta');
        await applySuggestionAndVerify(badHeader, diagnostic.line, diagnostic.suggestion);
      }

      const inlineCsvHeader = 'sankey-beta A,B,10';
      const { diagnostic: dInlineCsv } = await parseAndCaptureError(inlineCsvHeader);
      expect(dInlineCsv.code).toBe('SANKEY_HEADER_SYNTAX');
      expect(dInlineCsv.line).toBe(1);
      expect(dInlineCsv.suggestion).toBeUndefined();

      // Unknown header words & directives separated by junk MUST NOT emit destructive Try suggestions
      const { diagnostic: dUnknownWords } = await parseAndCaptureError(
        'sankey-beta Energy Flow\nA,B,10'
      );
      expect(dUnknownWords.code).toBe('SANKEY_HEADER_SYNTAX');
      expect(dUnknownWords.suggestion).toBeUndefined();

      const { diagnostic: dMidJunkDir } = await parseAndCaptureError(
        'sankey-beta %%{init:{}}%% foo %%{init:{}}%%\nA,B,10'
      );
      expect(dMidJunkDir.code).toBe('SANKEY_HEADER_SYNTAX');
      expect(dMidJunkDir.hint).not.toMatch(/between 'sankey-beta' and inline/i);
      expect(dMidJunkDir.suggestion).toBeUndefined();
    });

    it('detects whitespace-only interior lines & indented directives (SANKEY_WHITESPACE_LINE)', async () => {
      const wsLine = 'sankey-beta\n\n   \nA,B,10';
      const { diagnostic: dWs } = await parseAndCaptureError(wsLine);
      expect(dWs.code).toBe('SANKEY_WHITESPACE_LINE');
      expect(dWs.line).toBe(3);

      const tabLine = 'sankey-beta\n\t\nA,B,10';
      const { diagnostic: dTab } = await parseAndCaptureError(tabLine);
      expect(dTab.code).toBe('SANKEY_WHITESPACE_LINE');
      expect(dTab.line).toBe(2);

      const indentedDir = 'sankey-beta\n  %%{init:{}}%%\nA,B,10';
      const { diagnostic: dInd } = await parseAndCaptureError(indentedDir);
      expect(dInd.code).toBe('SANKEY_WHITESPACE_LINE');
      expect(dInd.line).toBe(2);
      expect(dInd.suggestion).toBe('%%{init:{}}%%');
      await applySuggestionAndVerify(indentedDir, dInd.line, dInd.suggestion);
    });

    it('detects comment mistakes (SANKEY_COMMENT_SYNTAX) and unsupported body directives (SANKEY_UNSUPPORTED_DIRECTIVE)', async () => {
      const barePercent = 'sankey-beta\n%%\nA,B,10';
      const { diagnostic: dBare } = await parseAndCaptureError(barePercent);
      expect(dBare.code).toBe('SANKEY_COMMENT_SYNTAX');
      expect(dBare.line).toBe(2);

      // Bare `//` and `#` MUST NOT emit broken `Try: %%` (which fails live parse!)
      for (const bareSlash of ['sankey-beta\n//\nA,B,10', 'sankey-beta\n#\nA,B,10']) {
        const { diagnostic } = await parseAndCaptureError(bareSlash);
        expect(diagnostic.code).toBe('SANKEY_COMMENT_SYNTAX');
        expect(diagnostic.line).toBe(2);
        expect(diagnostic.suggestion).toBeUndefined();
      }

      for (const badComment of [
        'sankey-beta\n// energy flow\nA,B,10',
        'sankey-beta\n# energy flow\nA,B,10',
        'sankey-beta\n# note, Q1\nA,B,10',
      ]) {
        const { diagnostic } = await parseAndCaptureError(badComment);
        expect(diagnostic.code).toBe('SANKEY_COMMENT_SYNTAX');
        expect(diagnostic.line).toBe(2);
        await applySuggestionAndVerify(badComment, diagnostic.line, diagnostic.suggestion);
      }

      for (const unsup of [
        'sankey-beta\ntitle Energy Flow\nA,B,10',
        'sankey-beta\naccTitle: Energy Flow\nA,B,10',
        'sankey-beta\naccDescr: Flow chart\nA,B,10',
      ]) {
        const { diagnostic } = await parseAndCaptureError(unsup);
        expect(diagnostic.code).toBe('SANKEY_UNSUPPORTED_DIRECTIVE');
        expect(diagnostic.line).toBe(2);
      }
    });

    it('detects wrong separators (arrows, TSV, semicolons, colons) and stray tabs', async () => {
      const fixableSeparators = [
        { code: 'sankey-beta\nCoal -> Electricity: 100', want: 'Coal,Electricity,100' },
        { code: 'sankey-beta\nCoal --> Electricity, 100', want: 'Coal,Electricity,100' },
        { code: 'sankey-beta\nCoal => Electricity: 100', want: 'Coal,Electricity,100' },
        { code: 'sankey-beta\nCoal ——> Electricity, 100', want: 'Coal,Electricity,100' },
        { code: 'sankey-beta\nCoal\tElectricity\t100', want: 'Coal,Electricity,100' },
        { code: 'sankey-beta\nCoal;Electricity;100', want: 'Coal,Electricity,100' },
        { code: 'sankey-beta\n"Sales, Q1";Revenue;100', want: '"Sales, Q1",Revenue,100' },
        { code: 'sankey-beta\nCoal: Electricity: 100', want: 'Coal,Electricity,100' },
      ];
      for (const { code, want } of fixableSeparators) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, `Expected SANKEY_WRONG_SEPARATOR for:\n${code}`).toBe(
          'SANKEY_WRONG_SEPARATOR'
        );
        expect(diagnostic.line).toBe(2);
        expect(diagnostic.suggestion).toBe(want);
        await applySuggestionAndVerify(code, diagnostic.line, diagnostic.suggestion);
      }

      // TSV with inline directive MUST NOT silently drop the directive in Try
      const { diagnostic: dTsvDir } = await parseAndCaptureError(
        'sankey-beta\nA\tB\t10 %%{init:{"sankey":{"suffix":"$"}}}%%'
      );
      expect(dTsvDir.code).toBe('SANKEY_WRONG_SEPARATOR');
      expect(dTsvDir.suggestion).toBeUndefined();

      // Arrow without value still reports SANKEY_WRONG_SEPARATOR cleanly with no bogus Try
      const { diagnostic: dArrowNoVal } = await parseAndCaptureError('sankey-beta\nCoal -> Grid');
      expect(dArrowNoVal.code).toBe('SANKEY_WRONG_SEPARATOR');
      expect(dArrowNoVal.line).toBe(2);
      expect(dArrowNoVal.suggestion).toBeUndefined();

      // Stray tab characters inside comma-separated rows
      for (const tabCode of ['sankey-beta\n\tA,B,10', 'sankey-beta\nA,\tB,10']) {
        const { diagnostic } = await parseAndCaptureError(tabCode);
        expect(diagnostic.code).toBe('SANKEY_TAB_CHARACTER');
        expect(diagnostic.line).toBe(2);
        await applySuggestionAndVerify(tabCode, diagnostic.line, diagnostic.suggestion);
      }
    });

    it('detects non-ASCII characters, emoji surrogate pairs, control chars, and encoded #entity; syntax', async () => {
      const { diagnostic: dCjk } = await parseAndCaptureError('sankey-beta\n能源,发电,10');
      expect(dCjk.code).toBe('SANKEY_NON_ASCII_CHAR');
      expect(dCjk.line).toBe(2);
      expect(dCjk.column).toBe(1);
      expect(dCjk.hint).toContain("'能' (U+80FD)");

      const { diagnostic: dQuotedCjk } = await parseAndCaptureError(
        'sankey-beta\n"能源","发电",10'
      );
      expect(dQuotedCjk.code).toBe('SANKEY_NON_ASCII_CHAR');
      expect(dQuotedCjk.line).toBe(2);
      expect(dQuotedCjk.column).toBe(2);

      const { diagnostic: dAccent } = await parseAndCaptureError('sankey-beta\nCafé,Shop,10');
      expect(dAccent.code).toBe('SANKEY_NON_ASCII_CHAR');
      expect(dAccent.column).toBe(4);
      expect(dAccent.hint).toContain("'é' (U+00E9)");

      const { diagnostic: dEmoji } = await parseAndCaptureError('sankey-beta\nFire🔥,Heat,10');
      expect(dEmoji.code).toBe('SANKEY_NON_ASCII_CHAR');
      expect(dEmoji.column).toBe(5);
      expect(dEmoji.hint).toContain("'🔥' (U+1F525)");

      const { diagnostic: dCtrl } = await parseAndCaptureError('sankey-beta\nA\u0007,B,10');
      expect(dCtrl.code).toBe('SANKEY_NON_ASCII_CHAR');
      expect(dCtrl.column).toBe(2);
      expect(dCtrl.hint).toContain('Control character U+0007');
      expect(dCtrl.hint).not.toContain('\u0007');

      const { diagnostic: dInlineCjk } = await parseAndCaptureError('sankey-beta\nA,B,10 %% 中文');
      expect(dInlineCjk.code).toBe('SANKEY_NON_ASCII_CHAR');
      expect(dInlineCjk.column).toBe(11);
      expect(dInlineCjk.hint).toContain("'中'");

      for (const entCode of [
        'sankey-beta\nA#35;B,C,10',
        'sankey-beta\n#35;A,B,10',
        'sankey-beta\nA#amp;B,C,10',
      ]) {
        const { diagnostic } = await parseAndCaptureError(entCode);
        expect(diagnostic.code, `Expected entity SANKEY_NON_ASCII_CHAR for:\n${entCode}`).toBe(
          'SANKEY_NON_ASCII_CHAR'
        );
        expect(diagnostic.line).toBe(2);
        expect(diagnostic.hint).toMatch(/entity/i);
      }
    });

    it('detects spaces adjacent to quotes (SANKEY_QUOTED_SPACE) and malformed/empty quotes (SANKEY_QUOTE_SYNTAX)', async () => {
      const spaceCases = [
        { code: 'sankey-beta\nA, "Heating, homes", 10', col: 3, want: 'A,"Heating, homes", 10' },
        { code: 'sankey-beta\n"A" ,B,10', col: 4, want: '"A",B,10' },
        { code: 'sankey-beta\n "A",B,10', col: 1, want: '"A",B,10' },
        { code: 'sankey-beta\nA,B,"10"   \nB,C,5', col: 9, want: 'A,B,"10"' },
        {
          code: 'sankey-beta\nA, "B", 10 %%{init:{"sankey":{"suffix":"（万）"}}}%%',
          col: 3,
          want: 'A,"B", 10 %%{init:{"sankey":{"suffix":"（万）"}}}%%',
        },
      ];
      for (const { code, col, want } of spaceCases) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code).toBe('SANKEY_QUOTED_SPACE');
        expect(diagnostic.line).toBe(2);
        expect(diagnostic.column).toBe(col);
        expect(diagnostic.suggestion).toBe(want);
        await applySuggestionAndVerify(code, diagnostic.line, diagnostic.suggestion);
      }

      // Multi-row quoted-space errors MUST still classify as SANKEY_QUOTED_SPACE (not SANKEY_QUOTE_SYNTAX)
      const { diagnostic: dMultiQuoteSpace } = await parseAndCaptureError(
        'sankey-beta\nA, "B", 10\nC, "D", 20'
      );
      expect(dMultiQuoteSpace.code).toBe('SANKEY_QUOTED_SPACE');
      expect(dMultiQuoteSpace.line).toBe(2);
      expect(dMultiQuoteSpace.column).toBe(3);
      expect(dMultiQuoteSpace.suggestion).toBeUndefined();

      // Empty quoted fields
      for (const emptyQ of [
        'sankey-beta\n"",B,10',
        'sankey-beta\nA,"",10',
        'sankey-beta\nA,B,""',
      ]) {
        const { diagnostic } = await parseAndCaptureError(emptyQ);
        expect(diagnostic.code).toBe('SANKEY_QUOTE_SYNTAX');
        expect(diagnostic.hint).toMatch(/cannot be empty/i);
      }

      // Fixable unescaped inner / mid-field quotes
      const innerQ = 'sankey-beta\n"Say "Hi"",B,10';
      const { diagnostic: dInner } = await parseAndCaptureError(innerQ);
      expect(dInner.code).toBe('SANKEY_QUOTE_SYNTAX');
      expect(dInner.suggestion).toBe('"Say ""Hi""",B,10');
      await applySuggestionAndVerify(innerQ, dInner.line, dInner.suggestion);

      const midQ = 'sankey-beta\nA "x" B,C,10';
      const { diagnostic: dMid } = await parseAndCaptureError(midQ);
      expect(dMid.code).toBe('SANKEY_QUOTE_SYNTAX');
      expect(dMid.suggestion).toBe('"A ""x"" B",C,10');
      await applySuggestionAndVerify(midQ, dMid.line, dMid.suggestion);

      // Trailing text / comment after closing quote MUST NOT emit a corrupted Try
      for (const trailingQ of ['sankey-beta\n"A" extra,B,10', 'sankey-beta\nA,B,"10" %% note']) {
        const { diagnostic } = await parseAndCaptureError(trailingQ);
        expect(diagnostic.code).toBe('SANKEY_QUOTE_SYNTAX');
        expect(diagnostic.suggestion).toBeUndefined();
      }
    });

    it('detects extra columns (thousands commas, trailing commas, unquoted commas) and missing/empty columns accurately even with quoted fields', async () => {
      // Thousands-separator past blank lines (#8537)
      const thousandsBlank = 'sankey-beta\n\nA,B,10\n\nCoal,Electricity,1,000';
      const { diagnostic: dThou } = await parseAndCaptureError(thousandsBlank);
      expect(dThou.code).toBe('SANKEY_EXTRA_COLUMNS');
      expect(dThou.line).toBe(5);
      expect(dThou.column).toBe(19);
      expect(dThou.suggestion).toBe('Coal,Electricity,1000');
      await applySuggestionAndVerify(thousandsBlank, dThou.line, dThou.suggestion);

      // Millions + decimal + quoted source + trailing inline directive
      const millionsDir =
        'sankey-beta\n"Sales, Q1",Revenue,1,234,567.5 %%{init:{"sankey":{"suffix":"$"}}}%%';
      const { diagnostic: dMil } = await parseAndCaptureError(millionsDir);
      expect(dMil.code).toBe('SANKEY_EXTRA_COLUMNS');
      expect(dMil.suggestion).toBe(
        '"Sales, Q1",Revenue,1234567.5 %%{init:{"sankey":{"suffix":"$"}}}%%'
      );
      await applySuggestionAndVerify(millionsDir, dMil.line, dMil.suggestion);

      // Long thousands-separated number MUST keep hint length bounded
      const hugeThousands = `sankey-beta\nA,B,1${',000'.repeat(150)}`;
      const { diagnostic: dHugeThou } = await parseAndCaptureError(hugeThousands);
      expect(dHugeThou.code).toBe('SANKEY_EXTRA_COLUMNS');
      expect(dHugeThou.hint).toBeDefined();
      expect(dHugeThou.hint!.length).toBeLessThan(200);
      expect(dHugeThou.suggestion).toBeUndefined();

      // Trailing comma (unquoted & quoted)
      for (const trailCode of ['sankey-beta\nA,B,10,', 'sankey-beta\n"Sales, Q1",Revenue,10,']) {
        const { diagnostic } = await parseAndCaptureError(trailCode);
        expect(diagnostic.code).toBe('SANKEY_EXTRA_COLUMNS');
        await applySuggestionAndVerify(trailCode, diagnostic.line, diagnostic.suggestion);
      }

      // General 4+ columns (unquoted comma in node label)
      const { diagnostic: dFour } = await parseAndCaptureError(
        'sankey-beta\nSales, Q1,Revenue,100'
      );
      expect(dFour.code).toBe('SANKEY_EXTRA_COLUMNS');
      expect(dFour.hint).toContain('found 4');
      expect(dFour.suggestion).toBeUndefined();

      // Missing columns & empty fields (including valid quoted fields & HTML tag quotes!)
      const missingCases = [
        'sankey-beta\nA,B',
        'sankey-beta\nA',
        'sankey-beta\n"Sales, Q1",Revenue',
        'sankey-beta\n<span class="x">A</span>,B',
        'sankey-beta\n,B,10',
        'sankey-beta\nA,,10',
        'sankey-beta\n"Sales, Q1",,10',
        'sankey-beta\nA,B,',
        'sankey-beta\nA,B, ',
      ];
      for (const mCode of missingCases) {
        const { diagnostic } = await parseAndCaptureError(mCode);
        expect(diagnostic.code, `Expected SANKEY_MISSING_COLUMNS for:\n${mCode}`).toBe(
          'SANKEY_MISSING_COLUMNS'
        );
        expect(diagnostic.line).toBe(2);
      }
    });
  });

  describe('zero-FP CJK full-width diagnostics (FULLWIDTH_PUNCTUATION)', () => {
    it('detects full-width commas, digits, curly quotes, and header punctuation while preserving valid CJK comments & inline directives', async () => {
      const cjkRow = [
        'sankey-beta',
        '%% 季度能源流向（2026年）',
        'Coal，Electricity，100',
        'Electricity,Heat,60 %%{init:{"sankey":{"suffix":"（万）"}}}%%',
      ].join('\n');
      const { diagnostic: dComma } = await parseAndCaptureError(cjkRow);
      expect(dComma.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dComma.line).toBe(3);
      expect(dComma.column).toBe(5);
      expect(dComma.suggestion).toBe('Coal,Electricity,100');
      await applySuggestionAndVerify(cjkRow, dComma.line, dComma.suggestion);

      // Preserves CJK inside inline directive on the SAME failing line!
      const sameLineDir =
        'sankey-beta\nCoal，Electricity，100 %%{init:{"sankey":{"suffix":"（万）"}}}%%';
      const { diagnostic: dSameDir } = await parseAndCaptureError(sameLineDir);
      expect(dSameDir.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dSameDir.line).toBe(2);
      expect(dSameDir.suggestion).toBe(
        'Coal,Electricity,100 %%{init:{"sankey":{"suffix":"（万）"}}}%%'
      );
      await applySuggestionAndVerify(sameLineDir, dSameDir.line, dSameDir.suggestion);

      // Full-width digits & curly quotes
      const fwDigits = 'sankey-beta\nCoal,Electricity,１００';
      const { diagnostic: dDigits } = await parseAndCaptureError(fwDigits);
      expect(dDigits.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dDigits.suggestion).toBe('Coal,Electricity,100');
      await applySuggestionAndVerify(fwDigits, dDigits.line, dDigits.suggestion);

      const curlyOuter = 'sankey-beta\n“Sales, Q1”,Revenue,100';
      const { diagnostic: dCurly } = await parseAndCaptureError(curlyOuter);
      expect(dCurly.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dCurly.suggestion).toBe('"Sales, Q1",Revenue,100');
      await applySuggestionAndVerify(curlyOuter, dCurly.line, dCurly.suggestion);

      const curlyInner = 'sankey-beta\n"Say “Hi”",B,10';
      const { diagnostic: dCurlyIn } = await parseAndCaptureError(curlyInner);
      expect(dCurlyIn.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dCurlyIn.suggestion).toBe('"Say ""Hi""",B,10');
      await applySuggestionAndVerify(curlyInner, dCurlyIn.line, dCurlyIn.suggestion);

      // Header full-width colon
      const fwHeader = 'sankey-beta：\nA,B,10';
      const { diagnostic: dFwH } = await parseAndCaptureError(fwHeader);
      expect(dFwH.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dFwH.line).toBe(1);
      expect(dFwH.column).toBe(12);
      expect(dFwH.suggestion).toBe('sankey-beta');
      await applySuggestionAndVerify(fwHeader, dFwH.line, dFwH.suggestion);
    });

    it('never triggers false-positive full-width punctuation when CJK text remains or valid CJK contexts precede an ASCII error, and handles multi-row & trim edge cases safely', async () => {
      // Multi-row full-width commas MUST classify as full-width punctuation (not SANKEY_NON_ASCII_CHAR)
      const { diagnostic: dMultiFw } = await parseAndCaptureError(
        'sankey-beta\nCoal，Electricity，100\nElectricity，Heat，60'
      );
      expect(dMultiFw.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dMultiFw.line).toBe(2);
      expect(dMultiFw.column).toBe(5);
      expect(dMultiFw.suggestion).toBeUndefined();

      // Leading/trailing space full-width cases MUST NEVER emit broken trimmed Try suggestions
      for (const trimEdge of [
        'sankey-beta\n ,B，10',
        'sankey-beta\n\u3000,B,10',
        'sankey-beta\nA，B， \nB,C,5',
      ]) {
        const { diagnostic } = await parseAndCaptureError(trimEdge);
        expect(
          diagnostic.suggestion,
          `Must not emit broken trimmed Try for:\n${trimEdge}`
        ).toBeUndefined();
      }

      // CJK labels + full-width commas must yield to SANKEY_NON_ASCII_CHAR (replacing commas alone still fails!)
      const { diagnostic: dCjkNonAscii } =
        await parseAndCaptureError('sankey-beta\n能源，发电，10');
      expect(dCjkNonAscii.code).toBe('SANKEY_NON_ASCII_CHAR');
      expect(dCjkNonAscii.line).toBe(2);

      // Valid CJK in YAML frontmatter, comment, and inline directive must NOT be blamed for a later ASCII error
      const validCjkContext = [
        '---',
        'title: 能源流向（2026年）',
        '---',
        '%% 注释：来源，目标，数值',
        '%%{init:{"sankey":{"suffix":"（万千瓦时）"}}}%%',
        'sankey-beta',
        'Coal,Electricity,100 %%{init:{"sankey":{"prefix":"￥"}}}%%',
        'Gas,Heat',
      ].join('\n');
      const { diagnostic: dLater } = await parseAndCaptureError(validCjkContext);
      expect(dLater.code).toBe('SANKEY_MISSING_COLUMNS');
      expect(dLater.line).toBe(8);
    });
  });

  describe('O(N) ReDoS resilience on adversarial 50KB mistake paths', () => {
    it('diagnoses 50KB space-padded, comma-heavy, and non-arrow rows in under 250ms each', () => {
      const adversarial = [
        `sankey-beta\na${' '.repeat(45_000)}b`,
        `sankey-beta\n${'a,'.repeat(20_000)}b`,
        `sankey-beta\n${' '.repeat(45_000)}"A",B,10`,
        `sankey-beta\n${'，'.repeat(20_000)}`,
      ];
      for (const payload of adversarial) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error('Parse error on line 2'), payload, {
          diagramType: 'sankey',
        });
        expect(diag.code).toBeDefined();
        expect(performance.now() - t0).toBeLessThan(250);
      }
    });
  });
});
