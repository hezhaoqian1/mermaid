// cspell:ignore fullwidth
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import mermaidAPI from '../mermaidAPI.js';
import {
  buildErrorDiagnostic,
  isC4Diagram,
  scanC4Structure,
  simulatePatchedC4,
  type DiagnosticError,
  type MermaidErrorDiagnostic,
} from '../errorDiagnostics.js';

const setupDom = () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="graph-div"></div></body></html>');
  const win = dom.window;
  Object.defineProperty(globalThis, 'window', { value: win, configurable: true });
  Object.defineProperty(globalThis, 'document', { value: win.document, configurable: true });
  Object.defineProperty(globalThis, 'DOMParser', { value: win.DOMParser, configurable: true });
  Object.defineProperty(globalThis, 'screen', {
    value: { availWidth: 1200, availHeight: 800 },
    configurable: true,
  });
  const svgProto = (win.SVGElement as unknown as { prototype: Record<string, unknown> }).prototype;
  if (typeof svgProto.getBBox !== 'function') {
    svgProto.getBBox = () => ({ x: 0, y: 0, width: 100, height: 40 });
  }
  if (typeof svgProto.getComputedTextLength !== 'function') {
    svgProto.getComputedTextLength = () => 60;
  }
};

const parseAndCaptureError = async (
  code: string
): Promise<{ error: DiagnosticError; diagnostic: MermaidErrorDiagnostic }> => {
  try {
    await mermaidAPI.parse(code);
  } catch (err) {
    const diagErr = err as DiagnosticError;
    expect(diagErr.diagnostic, `Expected error.diagnostic for:\n${code}`).toBeDefined();
    return { error: diagErr, diagnostic: diagErr.diagnostic! };
  }
  throw new Error(`Expected mermaidAPI.parse() to fail for:\n${code}`);
};

const renderAndCaptureError = async (
  code: string,
  idSuffix: string
): Promise<{ error: DiagnosticError; diagnostic: MermaidErrorDiagnostic }> => {
  try {
    await mermaidAPI.render(`c4-diag-${idSuffix}`, code);
  } catch (err) {
    const diagErr = err as DiagnosticError;
    expect(diagErr.diagnostic, `Expected render error.diagnostic for:\n${code}`).toBeDefined();
    return { error: diagErr, diagnostic: diagErr.diagnostic! };
  }
  throw new Error(`Expected mermaidAPI.render() to fail for:\n${code}`);
};

const applySuggestionAndVerifyParse = async (
  code: string,
  line: number,
  suggestion: string | undefined
): Promise<string> => {
  expect(suggestion, `Expected concrete Try: suggestion for:\n${code}`).toBeDefined();
  const lines = code.split('\n');
  const originalIndent = /^[\t ]*/.exec(lines[line - 1] ?? '')?.[0] ?? '';
  lines[line - 1] = `${originalIndent}${suggestion}`;
  const patched = lines.join('\n');
  const ok = await mermaidAPI.parse(patched);
  expect(ok, `Patched suggestion failed live mermaidAPI.parse():\n${patched}`).toBeTruthy();
  return patched;
};

const applySuggestionAndVerifyRender = async (
  code: string,
  line: number,
  suggestion: string | undefined,
  idSuffix: string
): Promise<string> => {
  expect(suggestion, `Expected concrete Try: suggestion for:\n${code}`).toBeDefined();
  const lines = code.split('\n');
  const originalIndent = /^[\t ]*/.exec(lines[line - 1] ?? '')?.[0] ?? '';
  lines[line - 1] = `${originalIndent}${suggestion}`;
  const patched = lines.join('\n');
  const res = await mermaidAPI.render(`c4-fix-${idSuffix}`, patched);
  expect(res.svg, `Patched suggestion failed live mermaidAPI.render():\n${patched}`).toContain(
    '<svg'
  );
  return patched;
};

const collectC4E2eFixtures = (): { name: string; content: string }[] => {
  const baseDir = path.resolve(process.cwd(), 'e2e/diagrams/c4');
  const fixtures: { name: string; content: string }[] = [];
  if (!fs.existsSync(baseDir)) {
    return fixtures;
  }
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.name.endsWith('.mmd')) {
        fixtures.push({
          name: path.relative(baseDir, full),
          content: fs.readFileSync(full, 'utf8'),
        });
      }
    }
  };
  walk(baseDir);
  return fixtures;
};

const findHeaderLineIdx = (lines: readonly string[]): number => {
  let idx = 0;
  if (lines[0]?.trim() === '---') {
    idx = 1;
    while (idx < lines.length && lines[idx]?.trim() !== '---') {
      idx++;
    }
    idx++;
  }
  while (idx < lines.length) {
    const t = lines[idx].trim();
    if (t === '' || (t.startsWith('%%') && !t.startsWith('%%{'))) {
      idx++;
      continue;
    }
    break;
  }
  return idx;
};

describe('PR #2T-1: C4 Diagram Diagnostics Foundation', () => {
  beforeAll(() => {
    setupDom();
    mermaidAPI.initialize({ startOnLoad: false, securityLevel: 'strict' });
  });

  describe('isC4Diagram detection & cross-diagram hijack guard', () => {
    it('accepts all 5 canonical C4 headers and explicit c4 diagramType', () => {
      expect(isC4Diagram('c4')).toBe(true);
      expect(isC4Diagram('C4Context')).toBe(true);
      expect(isC4Diagram('C4Container')).toBe(true);
      expect(isC4Diagram('C4Component')).toBe(true);
      expect(isC4Diagram('C4Dynamic')).toBe(true);
      expect(isC4Diagram('C4Deployment')).toBe(true);
      expect(isC4Diagram(undefined, 'C4Context')).toBe(true);
      expect(isC4Diagram(undefined, '  C4Container:')).toBe(true);
      expect(isC4Diagram(undefined, 'C4 Context')).toBe(true);
      expect(isC4Diagram(undefined, 'C4Diagram')).toBe(true);
      expect(isC4Diagram(undefined, 'Ｃ４Context')).toBe(true);
    });

    it('rejects error type, unrelated prefixes, and cross-diagram hijacks even if dt === c4', () => {
      expect(isC4Diagram('error', 'C4Context')).toBe(false);
      expect(isC4Diagram('flowchart', 'C4Context')).toBe(false);
      expect(isC4Diagram(undefined, 'C400')).toBe(false);
      expect(isC4Diagram(undefined, 'flowchart TD')).toBe(false);
      // Guard against c4Detector.ts unanchored alternation hijacking another diagram
      expect(isC4Diagram('c4', 'flowchart TD')).toBe(false);
      expect(isC4Diagram('c4', 'graph LR')).toBe(false);
      expect(isC4Diagram('c4', 'graphTD')).toBe(false);
      expect(isC4Diagram('c4', 'sequenceDiagram')).toBe(false);
      expect(isC4Diagram('c4', 'classDiagram')).toBe(false);
    });
  });

  describe('Step 4 header normalization, aliases, case mismatches & full-width headers', () => {
    it.each([
      ['c4context', 'C4Context'],
      ['C4CONTAINER', 'C4Container'],
      ['c4component', 'C4Component'],
      ['c4dynamic', 'C4Dynamic'],
      ['c4deployment', 'C4Deployment'],
      ['c4context:', 'C4Context'],
      ['c4context LR', 'C4Context'],
      ['c4context %% hi', 'C4Context'],
      ['c4context %%{init:{}}%%', 'C4Context %%{init:{}}%%'],
    ])('detects case-mismatch header "%s" -> Try: %s', async (badHeader, expectedFix) => {
      const code = `${badHeader}\n  Person(u, "User")`;
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('HEADER_CASE_MISMATCH');
      expect(diagnostic.line).toBe(1);
      expect(diagnostic.suggestion).toBe(expectedFix);
      await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
    });

    it.each([
      ['C4 Context', 'C4Context'],
      ['C4 Container', 'C4Container'],
      ['C4 Component', 'C4Component'],
      ['C4 Dynamic', 'C4Dynamic'],
      ['C4 Deployment', 'C4Deployment'],
      ['C4 Container Diagram', 'C4Container'],
      ['C4 Diagram', 'C4Context'],
      ['C4', 'C4Context'],
      ['C4Diagram', 'C4Context'],
      ['C4Chart', 'C4Context'],
      ['C4Graph', 'C4Context'],
      ['C4_Context', 'C4Context'],
      ['C4-Container', 'C4Container'],
      ['C4Ctx', 'C4Context'],
      ['C4Deploy', 'C4Deployment'],
      ['C4ContextDiagram', 'C4Context'],
    ])('routes C4 alias "%s" to C4_HEADER_SYNTAX -> Try: %s', async (badHeader, expectedFix) => {
      const code = `${badHeader}\n  Person(u, "User")`;
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('C4_HEADER_SYNTAX');
      expect(diagnostic.line).toBe(1);
      expect(diagnostic.suggestion).toBe(expectedFix);
      await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
    });

    it('never routes C4Pie or C4Gantt to unrelated diagram types in fuzzy Levenshtein', async () => {
      for (const bad of ['C4Pie', 'C4Gantt']) {
        const { diagnostic } = await parseAndCaptureError(`${bad}\n  Person(u, "User")`);
        expect(diagnostic.code).toBe('UNKNOWN_DIAGRAM');
        expect(diagnostic.hint).not.toContain("Did you mean 'pie'");
        expect(diagnostic.hint).not.toContain("Did you mean 'gantt'");
      }
    });

    it('handles fuzzy typos like C4Cotext -> UNKNOWN_DIAGRAM_TYPO with normalized rest', async () => {
      const code = `C4Cotext LR\n  Person(u, "User")`;
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('UNKNOWN_DIAGRAM_TYPO');
      expect(diagnostic.suggestion).toBe('C4Context');
      await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
    });

    it.each([
      ['Ｃ４Context', 'C4Context', 1],
      ['Ｃ４Context：', 'C4Context', 1],
      ['ｃ４container', 'C4Container', 1],
    ])('detects full-width C4 header "%s" -> Try: %s', async (badHeader, expectedFix, col) => {
      const code = `${badHeader}\n  Person(u, "User")`;
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diagnostic.line).toBe(1);
      expect(diagnostic.column).toBe(col);
      expect(diagnostic.suggestion).toBe(expectedFix);
      await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
    });

    it.each([
      ['C4Context:', 'C4Context'],
      ['C4Context;', 'C4Context'],
      ['C4Context：', 'C4Context'],
      ['C4Context LR', 'C4Context'],
      ['C4Context %% header note', 'C4Context'],
    ])(
      'catches malformed C4 headers that pass c4Detector.ts: "%s" -> Try: %s',
      async (badHeader, expectedFix) => {
        const code = `${badHeader}\n  Person(u, "User")`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code).toBe('C4_HEADER_SYNTAX');
        expect(diagnostic.line).toBe(1);
        expect(diagnostic.suggestion).toBe(expectedFix);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }
    );

    it('catches inline statement on header line without deleting user statement', async () => {
      const code = `C4Context Person(u, "User")`;
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('C4_HEADER_SYNTAX');
      expect(diagnostic.line).toBe(1);
      expect(diagnostic.suggestion).toBeUndefined();
    });

    it('catches bare %% + whitespace blank line before C4 header', async () => {
      const code = `%%\n  \nC4Context\n  Person(u, "User")`;
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('C4_HEADER_SYNTAX');
      expect(diagnostic.line).toBe(1);
    });

    it('catches empty C4 diagram body', async () => {
      const code = `C4Context\n`;
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('C4_EMPTY_DIAGRAM');
      expect(diagnostic.line).toBe(1);
    });
  });

  describe('scanC4Structure 100% live-parser parity (all E2E fixtures + grammar edge cases)', () => {
    it('matches live mermaidAPI.parse() on every real E2E C4 fixture', async () => {
      const fixtures = collectC4E2eFixtures();
      expect(fixtures.length).toBeGreaterThanOrEqual(7);
      for (const fixture of fixtures) {
        const lines = fixture.content.replace(/\r\n?/g, '\n').split('\n');
        const headerIdx = findHeaderLineIdx(lines);
        const struct = scanC4Structure(lines, headerIdx);
        const liveOk = await mermaidAPI.parse(fixture.content);
        expect(liveOk, `Live parse failed for ${fixture.name}`).toBeTruthy();
        expect(struct.valid, `scanC4Structure disagreed on valid fixture ${fixture.name}`).toBe(
          true
        );
        expect(struct.swallowedMacros.length).toBe(0);
      }
    });

    it('matches live mermaidAPI.parse() across 25 subtle c4Diagram.jison edge cases', async () => {
      const cases: readonly { name: string; code: string; expectedValid: boolean }[] = [
        {
          name: 'Boundary newline before {',
          code: `C4Context\nBoundary(b, "B")\n{ System(s, "S")\n}`,
          expectedValid: true,
        },
        {
          name: 'Boundary single-line { stmt } fails',
          code: `C4Context\nBoundary(b, "B") { System(s, "S") }`,
          expectedValid: false,
        },
        {
          name: 'Boundary closing } on same line as stmt passes',
          code: `C4Context\nBoundary(b, "B") {\n  System(s, "S") }`,
          expectedValid: true,
        },
        {
          name: 'Nested boundaries with }} passes',
          code: `C4Context\nBoundary(b1, "B1") {\n  Boundary(b2, "B2") {\n    System(s, "S")\n  }}`,
          expectedValid: true,
        },
        {
          name: 'Empty boundary fails',
          code: `C4Context\nBoundary(b, "B") {\n}`,
          expectedValid: false,
        },
        {
          name: 'title 1st in boundary fails',
          code: `C4Context\nBoundary(b, "B") {\n  title Foo\n  System(s, "S")\n}`,
          expectedValid: false,
        },
        {
          name: 'title 2nd in boundary passes',
          code: `C4Context\nBoundary(b, "B") {\n  System(s, "S")\n  title Foo\n}`,
          expectedValid: true,
        },
        {
          name: 'accDescr multiline followed on same line by Person passes',
          code: `C4Context\naccDescr { Hello } Person(a, "A")`,
          expectedValid: true,
        },
        {
          name: 'empty accDescr { } before newline + Person fails',
          code: `C4Context\naccDescr { }\nPerson(a, "A")`,
          expectedValid: false,
        },
        {
          name: 'empty accTitle: at EOF fails',
          code: `C4Context\naccTitle:`,
          expectedValid: false,
        },
        {
          name: 'trailing comma without space passes',
          code: `C4Context\nPerson(a, "A",)`,
          expectedValid: true,
        },
        {
          name: 'trailing comma with space swallows & fails',
          code: `C4Context\nPerson(a, "A", )`,
          expectedValid: false,
        },
        {
          name: 'missing comma between quoted strings passes',
          code: `C4Context\nPerson(a, "A" "desc")`,
          expectedValid: true,
        },
        {
          name: 'missing comma after unquoted alias fails',
          code: `C4Context\nPerson(a "A")`,
          expectedValid: false,
        },
        {
          name: 'empty named value $descr="" fails',
          code: `C4Context\nPerson(a, "A", $descr="")`,
          expectedValid: false,
        },
        {
          name: 'whitespace named value $descr=" " passes',
          code: `C4Context\nPerson(a, "A", $descr=" ")`,
          expectedValid: true,
        },
        {
          name: 'header inline %% followed by space-blank line passes',
          code: `C4Context %% hi\n \nPerson(a, "A")`,
          expectedValid: true,
        },
        {
          name: 'header inline %% followed by empty line fails',
          code: `C4Context %% hi\n\nPerson(a, "A")`,
          expectedValid: false,
        },
        {
          name: 'inline %% on very last line passes',
          code: `C4Context\nPerson(a, "A") %% hi`,
          expectedValid: true,
        },
        {
          name: 'bare %% followed by empty line before header passes',
          code: `%%\n\nC4Context\nPerson(a, "A")`,
          expectedValid: true,
        },
        {
          name: 'bare %% followed by space-blank line before header fails',
          code: `%%\n  \nC4Context\nPerson(a, "A")`,
          expectedValid: false,
        },
        {
          name: 'HTML attribute quotes inside string pass via normalizeHtmlTagQuotes',
          code: `C4Context\nPerson(a, "Hello <span class="x">world</span>")`,
          expectedValid: true,
        },
        {
          name: 'backslash-escaped quote inside string fails',
          code: `C4Context\nPerson(a, "Hello \\"world\\"")`,
          expectedValid: false,
        },
        {
          name: 'two diagramStatements on same line fail',
          code: `C4Context\nPerson(a, "A") Person(b, "B")`,
          expectedValid: false,
        },
        {
          name: 'multi-line double-quoted string passes',
          code: `C4Context\nPerson(a, "Line 1\nLine 2")`,
          expectedValid: true,
        },
      ];

      for (const tc of cases) {
        let livePassed = false;
        try {
          await mermaidAPI.parse(tc.code);
          livePassed = true;
        } catch {
          livePassed = false;
        }
        expect(livePassed, `Live parse expectation mismatch for "${tc.name}"`).toBe(
          tc.expectedValid
        );
        const lines = tc.code.split('\n');
        const headerIdx = findHeaderLineIdx(lines);
        const struct = scanC4Structure(lines, headerIdx);
        expect(struct.valid, `scanC4Structure parity mismatch for "${tc.name}"`).toBe(livePassed);
      }
    });

    it('simulatePatchedC4 validates single-line parse & runtime repairs without mutating input', () => {
      const lines = [
        'C4Context',
        '  Person(customerA, "Customer")',
        '  System(bankingSys, "Banking System")',
        '  Rel(customerA, bankingSystem, "Uses")',
      ];
      expect(simulatePatchedC4(lines, 0, 4, '  Rel(customerA, bankingSys, "Uses")', true)).toBe(
        true
      );
      expect(simulatePatchedC4(lines, 0, 4, '  Rel(customerA, stillBad, "Uses")', true)).toBe(
        false
      );
      expect(simulatePatchedC4(lines, 0, 4, '  Rel(customerA, stillBad, "Uses")', false)).toBe(
        true
      );
    });
  });

  describe('Step 5 live runtime domain diagnostics (all 6 render/parse throw sites)', () => {
    it('1a. catches C4_DIRECTION_NOT_SUPPORTED on line-1 yy.setDirection crash', async () => {
      const code = `C4Context direction LR\n  Person(u, "User")`;
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('C4_DIRECTION_NOT_SUPPORTED');
      expect(diagnostic.line).toBe(1);
      expect(diagnostic.column).toBe(11);
      expect(diagnostic.suggestion).toBe('C4Context');
      await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
    });

    it('1b. catches C4_DIRECTION_NOT_SUPPORTED on line-2 direction statement', async () => {
      const code = `C4Context\n  direction TB\n  Person(u, "User")`;
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('C4_DIRECTION_NOT_SUPPORTED');
      expect(diagnostic.line).toBe(2);
      expect(diagnostic.column).toBe(3);
    });

    it('2a. catches C4_UNKNOWN_REL_ENDPOINT with YAML frontmatter + %% comments & closest-alias Try:', async () => {
      const code = [
        '---',
        'title: Internet Banking Context',
        '---',
        '%% Core actors and systems',
        'C4Context',
        '  Person(customerA, "Banking Customer")',
        '  %% Banking backend',
        '  System(bankingSys, "Internet Banking System")',
        '  System_Ext(mailSys, "E-mail System")',
        '  Rel(customerA, bankingSystem, "Uses", "HTTPS")',
      ].join('\n');

      const { diagnostic } = await renderAndCaptureError(code, 'unknown-endpoint-fm');
      expect(diagnostic.code).toBe('C4_UNKNOWN_REL_ENDPOINT');
      expect(diagnostic.line).toBe(10);
      expect(diagnostic.column).toBe(18);
      expect(diagnostic.hint).toContain("Did you mean 'bankingSys'?");
      expect(diagnostic.suggestion).toBe('Rel(customerA, bankingSys, "Uses", "HTTPS")');
      await applySuggestionAndVerifyRender(
        code,
        diagnostic.line,
        diagnostic.suggestion,
        'unknown-endpoint-fm'
      );
    });

    it('2b. blames originating unquoted macro (NOT innocent Rel) when Rule 80 swallows next line', async () => {
      const code = [
        'C4Context',
        '  Person(a, Alice)',
        '  System(b, "Bank")',
        '  Rel(a, b, "Uses")',
      ].join('\n');

      const { diagnostic } = await renderAndCaptureError(code, 'rule80-swallow');
      expect(diagnostic.code).toBe('C4_UNQUOTED_LAST_ARG');
      expect(diagnostic.line).toBe(2);
      expect(diagnostic.suggestion).toBe('Person(a, "Alice")');
      await applySuggestionAndVerifyRender(
        code,
        diagnostic.line,
        diagnostic.suggestion,
        'rule80-swallow'
      );
    });

    it('2c. blames originating curly-quoted CJK macro when Rule 80 swallows next line', async () => {
      const code = [
        'C4Context',
        '  Person(客户, “客户”)',
        '  System(系统, "系统")',
        '  Rel(客户, 系统, "使用")',
      ].join('\n');

      const { diagnostic } = await renderAndCaptureError(code, 'rule80-cjk-swallow');
      expect(diagnostic.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diagnostic.line).toBe(2);
      expect(diagnostic.suggestion).toBe('Person(客户, "客户")');
      await applySuggestionAndVerifyRender(
        code,
        diagnostic.line,
        diagnostic.suggestion,
        'rule80-cjk-swallow'
      );
    });

    it('2d. catches named $from/$to object corruption on Rel', async () => {
      const code = [
        'C4Context',
        '  Person(a, "Alice")',
        '  System(b, "Bank")',
        '  Rel($from="a", b, "Uses")',
      ].join('\n');

      const { diagnostic } = await renderAndCaptureError(code, 'named-from-slot');
      expect(diagnostic.code).toBe('C4_NAMED_ARG_IN_REQUIRED_SLOT');
      expect(diagnostic.line).toBe(4);
      expect(diagnostic.column).toBe(7);
    });

    it('3a. catches C4_RESERVED_GLOBAL_BOUNDARY on Rel(global, ...)', async () => {
      const code = ['C4Context', '  Person(a, "Alice")', '  Rel(global, a, "Contains")'].join('\n');

      const { diagnostic } = await renderAndCaptureError(code, 'global-rel');
      expect(diagnostic.code).toBe('C4_RESERVED_GLOBAL_BOUNDARY');
      expect(diagnostic.line).toBe(3);
      expect(diagnostic.column).toBe(7);
    });

    it('3b. catches C4_SELF_NESTED_BOUNDARY when boundary is re-declared inside itself', async () => {
      const code = [
        'C4Context',
        '  System_Boundary(b1, "Outer") {',
        '    System_Boundary(b1, "Inner Duplicate") {',
        '      System(s1, "App")',
        '    }',
        '  }',
        '  Person(u, "User")',
        '  Rel(u, b1, "Uses")',
      ].join('\n');

      const { diagnostic } = await renderAndCaptureError(code, 'self-nested-boundary');
      expect(diagnostic.code).toBe('C4_SELF_NESTED_BOUNDARY');
      expect(diagnostic.line).toBe(3);
    });

    it('4a. catches C4_NAMED_ARG_IN_REQUIRED_SLOT on Boundary(b1, $link="...") and emits renderable Try:', async () => {
      const code = [
        'C4Context',
        '  Boundary(b1, $link="https://example.com") {',
        '    System(s1, "App")',
        '  }',
      ].join('\n');

      const { diagnostic } = await renderAndCaptureError(code, 'boundary-named-label');
      expect(diagnostic.code).toBe('C4_NAMED_ARG_IN_REQUIRED_SLOT');
      expect(diagnostic.line).toBe(2);
      expect(diagnostic.column).toBe(16);
      expect(diagnostic.suggestion).toBe('Boundary(b1, "", $link="https://example.com") {');
      await applySuggestionAndVerifyRender(
        code,
        diagnostic.line,
        diagnostic.suggestion,
        'boundary-named-label'
      );
    });

    it('4b. catches C4_NAMED_ARG_IN_REQUIRED_SLOT on Rel(a, b, $techn="HTTPS") and emits renderable Try:', async () => {
      const code = [
        'C4Context',
        '  Person(a, "Alice")',
        '  System(b, "Bank")',
        '  Rel(a, b, $techn="HTTPS")',
      ].join('\n');

      const { diagnostic } = await renderAndCaptureError(code, 'rel-named-label');
      expect(diagnostic.code).toBe('C4_NAMED_ARG_IN_REQUIRED_SLOT');
      expect(diagnostic.line).toBe(4);
      expect(diagnostic.column).toBe(13);
      expect(diagnostic.suggestion).toBe('Rel(a, b, "", $techn="HTTPS")');
      await applySuggestionAndVerifyRender(
        code,
        diagnostic.line,
        diagnostic.suggestion,
        'rel-named-label'
      );
    });

    it('5a. catches C4_STYLE_TEXT_OVERWRITE on UpdateElementStyle(boundary, $label / $type)', async () => {
      const code = [
        'C4Context',
        '  Boundary(b1, "Bank") {',
        '    System(s1, "App")',
        '  }',
        '  UpdateElementStyle(b1, $label="Renamed")',
      ].join('\n');

      const { diagnostic } = await renderAndCaptureError(code, 'style-el-label-overwrite');
      expect(diagnostic.code).toBe('C4_STYLE_TEXT_OVERWRITE');
      expect(diagnostic.line).toBe(5);
      expect(diagnostic.column).toBe(26);
    });

    it('5b. catches C4_STYLE_TEXT_OVERWRITE on UpdateElementStyle(shape, $typeC4Shape="...")', async () => {
      const code = [
        'C4Context',
        '  System(s1, "App")',
        '  UpdateElementStyle(s1, $typeC4Shape="custom")',
      ].join('\n');

      const { diagnostic } = await renderAndCaptureError(code, 'style-el-type-overwrite');
      expect(diagnostic.code).toBe('C4_STYLE_TEXT_OVERWRITE');
      expect(diagnostic.line).toBe(3);
      expect(diagnostic.column).toBe(26);
    });

    it('5c. catches C4_STYLE_TEXT_OVERWRITE on UpdateRelStyle(a, b, $label="...")', async () => {
      const code = [
        'C4Context',
        '  Person(a, "Alice")',
        '  System(b, "Bank")',
        '  Rel(a, b, "Uses")',
        '  UpdateRelStyle(a, b, $label="Renamed")',
      ].join('\n');

      const { diagnostic } = await renderAndCaptureError(code, 'style-rel-label-overwrite');
      expect(diagnostic.code).toBe('C4_STYLE_TEXT_OVERWRITE');
      expect(diagnostic.line).toBe(5);
      expect(diagnostic.column).toBe(24);
    });

    it('6. catches C4_INVALID_SHAPE_KEYWORD when $shape or $tags hits Object.prototype', async () => {
      const code1 = `C4Context\n  System(s1, "App", $shape="constructor")`;
      const res1 = await renderAndCaptureError(code1, 'shape-proto-constructor');
      expect(res1.diagnostic.code).toBe('C4_INVALID_SHAPE_KEYWORD');
      expect(res1.diagnostic.line).toBe(2);
      expect(res1.diagnostic.column).toBe(21);

      const code2 = `C4Context\n  System(s1, "App", $tags="ok, __proto__")`;
      const res2 = await renderAndCaptureError(code2, 'shape-proto-tags');
      expect(res2.diagnostic.code).toBe('C4_INVALID_SHAPE_KEYWORD');
      expect(res2.diagnostic.line).toBe(2);
      expect(res2.diagnostic.column).toBe(21);
    });
  });

  describe('D-011 non-mutation, zero generic CJK FP, and 50KB O(N) performance', () => {
    it('preserves original error.message and error.hash untouched (D-011)', async () => {
      const code = `C4Context\n  Person(u, "User")\n  Rel(u, missingSys, "Uses")`;
      const { error, diagnostic } = await renderAndCaptureError(code, 'd011-lock');
      expect(error.message).toBe(
        'C4 rel "u" -> "missingSys" references an unknown shape or boundary'
      );
      expect(diagnostic.code).toBe('C4_UNKNOWN_REL_ENDPOINT');
      expect((error as { hash?: unknown }).hash).toBeUndefined();
    });

    it('does not trigger generic CJK fullwidth false positives on valid C4 CJK lines', async () => {
      const code = [
        'C4Context',
        '  Person(用户（1）, “客户”, "说明")',
        '  System(核心系统, "核心银行", $描述="说明")',
        '  Person()',
      ].join('\n');
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).not.toBe('FULLWIDTH_PUNCTUATION');
      expect(diagnostic.line).toBe(4);
    });

    it('completes scanC4Structure and buildErrorDiagnostic on 50KB adversarial inputs in < 50ms', () => {
      const payloads: readonly string[] = [
        `C4Context\n  ${'direction '.repeat(5000)}XX\n  Person(a, "A")`,
        `C4Context\n  Person(a, "${'x'.repeat(50000)}")`,
        `C4Context\n${Array.from({ length: 1200 }, (_, i) => `  Person(p${i}, "User ${i}")`).join('\n')}\n  Rel(p0, missing_node, "Uses")`,
        `C4Context\n  Person(a, ${'foo '.repeat(12000)})`,
      ];

      for (const payload of payloads) {
        const start = performance.now();
        const diag = buildErrorDiagnostic(
          new Error('C4 rel "p0" -> "missing_node" references an unknown shape or boundary'),
          payload,
          { diagramType: 'c4' }
        );
        const elapsed = performance.now() - start;
        expect(diag).toBeDefined();
        expect(elapsed).toBeLessThan(50);
      }
    });
  });

  describe('PR #2T-2: Audit regressions, zero-FP CJK fullwidth, and 18 C4 syntax mistake classes', () => {
    it('P1 #1 regression: does not blame a later swallowed macro for an earlier Rel typo', async () => {
      const code = [
        'C4Context',
        '  Person(a, "Alice")',
        '  System(bankSys, "Bank")',
        '  Rel(a, bankSy, "Uses")',
        '  Person(c, Charlie)',
        '  System(d, "DB")',
      ].join('\n');
      const { diagnostic } = await renderAndCaptureError(code, 'p1-1-later-swallow');
      expect(diagnostic.code).toBe('C4_UNKNOWN_REL_ENDPOINT');
      expect(diagnostic.line).toBe(4);
      expect(diagnostic.column).toBe(10);
      expect(diagnostic.hint).toContain("Did you mean 'bankSys'?");
    });

    it('P1 #2 regression: preserves leading %%{init:{}}%% directive on header errors and aligns caret', async () => {
      const code1 = `%%{init:{}}%% C4Context %% note\n  Person(a, "A")`;
      const res1 = await parseAndCaptureError(code1);
      expect(res1.diagnostic.code).toBe('C4_HEADER_SYNTAX');
      expect(res1.diagnostic.line).toBe(1);
      expect(res1.diagnostic.column).toBe(25);
      expect(res1.diagnostic.suggestion).toBe('%%{init:{}}%% C4Context');
      await applySuggestionAndVerifyParse(code1, res1.diagnostic.line, res1.diagnostic.suggestion);

      const code2 = `%%{init:{}}%% C4Context direction LR\n  Person(a, "A")`;
      const res2 = await parseAndCaptureError(code2);
      expect(res2.diagnostic.code).toBe('C4_DIRECTION_NOT_SUPPORTED');
      expect(res2.diagnostic.line).toBe(1);
      expect(res2.diagnostic.column).toBe(25);
      expect(res2.diagnostic.suggestion).toBe('%%{init:{}}%% C4Context');
      await applySuggestionAndVerifyParse(code2, res2.diagnostic.line, res2.diagnostic.suggestion);
    });

    it('P1 #3 regression: maps exact raw column and emits Try: on body lines with %%{init:{}}%%', async () => {
      const code = [
        'C4Context',
        '  Person(a, "A")',
        '  System(bankingSys, "Bank")',
        '  %%{init:{}}%% Rel(a, bankingSystem, "Uses")',
      ].join('\n');
      const { diagnostic } = await renderAndCaptureError(code, 'p1-3-body-directive');
      expect(diagnostic.code).toBe('C4_UNKNOWN_REL_ENDPOINT');
      expect(diagnostic.line).toBe(4);
      expect(diagnostic.column).toBe(24);
      expect(diagnostic.suggestion).toBe('%%{init:{}}%% Rel(a, bankingSys, "Uses")');
      await applySuggestionAndVerifyRender(
        code,
        diagnostic.line,
        diagnostic.suggestion,
        'p1-3-body-directive'
      );
    });

    it('P2 #1 regression: preserves valid full-width parens inside quoted CJK labels during swallow repair', async () => {
      const code = [
        'C4Context',
        '  Person(a， “客户（VIP）”)',
        '  System(b, "B")',
        '  Rel(a, b, "Uses")',
      ].join('\n');
      const { diagnostic } = await renderAndCaptureError(code, 'p2-1-cjk-parens');
      expect(diagnostic.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diagnostic.line).toBe(2);
      expect(diagnostic.suggestion).toBe('Person(a, "客户（VIP）")');
      await applySuggestionAndVerifyRender(
        code,
        diagnostic.line,
        diagnostic.suggestion,
        'p2-1-cjk-parens'
      );
    });

    it('P2 #2 regression: rejects typo-d non-C4 headers hijacked by c4Detector.ts', () => {
      expect(isC4Diagram('c4', 'flowchar TD')).toBe(false);
      expect(isC4Diagram('c4', 'sequenceDiagrm')).toBe(false);
      expect(isC4Diagram('c4', 'Architecture')).toBe(false);
      expect(isC4Diagram('c4', 'C4Context')).toBe(true);
      expect(isC4Diagram('c4', 'direction LR')).toBe(true);
    });

    it('Flagship compare-68: zero-FP CJK valid lines + exact fullwidth caret shift on Rel(客户， 核心系统， “使用”)', async () => {
      const code = [
        'C4Context',
        '  title 核心银行系统上下文（v2）',
        '  Person(客户, "个人客户（VIP）", "持有个人账户")',
        '  System(核心系统, "核心银行系统", $描述="账务与支付")',
        '  Rel(客户， 核心系统， “使用”)',
      ].join('\n');
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diagnostic.line).toBe(5);
      expect(diagnostic.column).toBe(9);
      expect(diagnostic.visualColumn).toBe(11);
      expect(diagnostic.suggestion).toBe('Rel(客户, 核心系统, "使用")');
      await applySuggestionAndVerifyRender(
        code,
        diagnostic.line,
        diagnostic.suggestion,
        'flagship-68-cjk'
      );
    });

    it('Zero-FP CJK: never flags valid CJK/fullwidth lines even when placed AFTER an earlier parse error', async () => {
      const code = [
        'C4Context',
        '  Person()',
        '  　Person(用户（1）, “客户”, "说明")',
        '  System(系统, "核心（生产）", $描述="支持：全角，标点")',
      ].join('\n');
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('C4_EMPTY_ARGS');
      expect(diagnostic.line).toBe(2);
    });

    it.each([
      [
        'fullwidth parens & comma on Person',
        `C4Context\n  Person（客户， "个人客户"）`,
        'Person(客户, "个人客户")',
      ],
      [
        'fullwidth closing paren & brace on System_Boundary',
        `C4Context\n  System_Boundary(b1, "银行"）｛\n    System(s1, "核心")\n  }`,
        'System_Boundary(b1, "银行"){',
      ],
      [
        'fullwidth dollar & equals on UpdateLayoutConfig',
        `C4Context\n  Person(a, "A")\n  UpdateLayoutConfig(＄c4ShapeInRow＝"2")`,
        'UpdateLayoutConfig($c4ShapeInRow="2")',
      ],
      [
        'fullwidth colon on accTitle',
        `C4Context\n  accTitle：核心银行\n  Person(a, "A")`,
        'accTitle:核心银行',
      ],
      [
        'fullwidth closing brace on boundary end',
        `C4Context\n  Boundary(b1, "银行") {\n    System(s1, "核心")\n  ｝`,
        '}',
      ],
    ])('detects & repairs C4 fullwidth punctuation: %s', async (_name, code, expectedFix) => {
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diagnostic.suggestion).toBe(expectedFix);
      await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
    });

    it('Flagship compare-66: C4_UNQUOTED_LAST_ARG turns cryptic got "1" into quoted Try:', async () => {
      const code = [
        'C4Context',
        '  Person(customer, "Banking Customer")',
        '  System(banking, "Internet Banking")',
        '  Rel(customer, banking, Uses)',
      ].join('\n');
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('C4_UNQUOTED_LAST_ARG');
      expect(diagnostic.line).toBe(4);
      expect(diagnostic.column).toBe(26);
      expect(diagnostic.suggestion).toBe('Rel(customer, banking, "Uses")');
      await applySuggestionAndVerifyRender(
        code,
        diagnostic.line,
        diagnostic.suggestion,
        'flagship-66-unquoted'
      );
    });

    it('C4_UNQUOTED_LAST_ARG fixes Boundary unquoted label drift', async () => {
      const code = [
        'C4Context',
        '  System_Boundary(b1, Bank) {',
        '    System(s1, "Core")',
        '  }',
      ].join('\n');
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('C4_UNQUOTED_LAST_ARG');
      expect(diagnostic.line).toBe(2);
      expect(diagnostic.suggestion).toBe('System_Boundary(b1, "Bank") {');
      await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
    });

    it('Flagship compare-67: C4_KV_UNQUOTED_VALUE repairs UpdateLayoutConfig($c4ShapeInRow=2, $c4BoundaryInRow=1)', async () => {
      const code = [
        'C4Context',
        '  Person(customer, "Customer")',
        '  System(banking, "Banking")',
        '  UpdateLayoutConfig($c4ShapeInRow=2, $c4BoundaryInRow=1)',
      ].join('\n');
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('C4_KV_UNQUOTED_VALUE');
      expect(diagnostic.line).toBe(4);
      expect(diagnostic.column).toBe(36);
      expect(diagnostic.suggestion).toBe(
        'UpdateLayoutConfig($c4ShapeInRow="2", $c4BoundaryInRow="1")'
      );
      await applySuggestionAndVerifyRender(
        code,
        diagnostic.line,
        diagnostic.suggestion,
        'flagship-67-kv'
      );
    });

    it.each([
      [
        'C4_KV_EMPTY_VALUE ($descr="")',
        `C4Context\n  Person(a, "A", $descr="")`,
        'C4_KV_EMPTY_VALUE',
        2,
        undefined,
      ],
      [
        'C4_KV_MISSING_EQUALS ($tags "v1")',
        `C4Context\n  Person(a, "A", $tags "v1")`,
        'C4_KV_MISSING_EQUALS',
        2,
        undefined,
      ],
      [
        'C4_KV_MISSING_DOLLAR (c4ShapeInRow="2")',
        `C4Context\n  Person(a, "A")\n  UpdateLayoutConfig(c4ShapeInRow="2")`,
        'C4_KV_MISSING_DOLLAR',
        3,
        'UpdateLayoutConfig($c4ShapeInRow="2")',
      ],
      [
        'C4_UNSUPPORTED_PLANTUML_MACRO (AddElementTag)',
        `C4Context\n  AddElementTag("v1", $bgColor="#ccc")\n  Person(a, "A")`,
        'C4_UNSUPPORTED_PLANTUML_MACRO',
        2,
        undefined,
      ],
      [
        'C4_UNSUPPORTED_PLANTUML_MACRO (!include)',
        `C4Context\n  !include https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/C4_Context.puml\n  Person(a, "A")`,
        'C4_UNSUPPORTED_PLANTUML_MACRO',
        2,
        undefined,
      ],
      [
        'C4_UNSUPPORTED_PLANTUML_MACRO (BiRel_R -> BiRel)',
        `C4Context\n  Person(a, "A")\n  System(b, "B")\n  BiRel_R(a, b, "Uses")`,
        'C4_UNSUPPORTED_PLANTUML_MACRO',
        4,
        'BiRel(a, b, "Uses")',
      ],
      [
        'C4_MACRO_CASE_OR_TYPO (updateElementStyle docs typo)',
        `C4Context\n  Person(a, "A")\n  updateElementStyle(a, $bgColor="red")`,
        'C4_MACRO_CASE_OR_TYPO',
        3,
        'UpdateElementStyle(a, $bgColor="red")',
      ],
      [
        'C4_MACRO_CASE_OR_TYPO (DeploymentNode missing underscore)',
        `C4Deployment\n  DeploymentNode(n1, "AWS") {\n    Container(c1, "API")\n  }`,
        'C4_MACRO_CASE_OR_TYPO',
        2,
        'Deployment_Node(n1, "AWS") {',
      ],
      [
        'C4_MACRO_CASE_OR_TYPO (Systm typo)',
        `C4Context\n  Systm(s1, "Bank")`,
        'C4_MACRO_CASE_OR_TYPO',
        2,
        'System(s1, "Bank")',
      ],
      [
        'C4_SPACE_BEFORE_PAREN',
        `C4Context\n  Person (a, "Alice")`,
        'C4_SPACE_BEFORE_PAREN',
        2,
        'Person(a, "Alice")',
      ],
      ['C4_EMPTY_ARGS', `C4Context\n  Person()`, 'C4_EMPTY_ARGS', 2, undefined],
      [
        'C4_SINGLE_QUOTES',
        `C4Context\n  Person(a, 'Alice')`,
        'C4_SINGLE_QUOTES',
        2,
        'Person(a, "Alice")',
      ],
      [
        'C4_ESCAPED_QUOTE',
        `C4Context\n  Person(a, "Say \\"Hello\\"")`,
        'C4_ESCAPED_QUOTE',
        2,
        'Person(a, "Say \'Hello\'")',
      ],
      ['C4_UNCLOSED_QUOTE', `C4Context\n  Person(a, "Alice)`, 'C4_UNCLOSED_QUOTE', 2, undefined],
      [
        'C4_UNCLOSED_PAREN',
        `C4Context\n  Person(a, "Alice"`,
        'C4_UNCLOSED_PAREN',
        2,
        'Person(a, "Alice")',
      ],
      [
        'C4_TRAILING_SPACE_IN_ARGS',
        `C4Context\n  Person(a, "Alice", )`,
        'C4_TRAILING_SPACE_IN_ARGS',
        2,
        'Person(a, "Alice")',
      ],
      [
        'C4_MULTILINE_MACRO_CALL',
        `C4Context\n  Person(\n    a,\n    "Alice"\n  )`,
        'C4_MULTILINE_MACRO_CALL',
        2,
        undefined,
      ],
      [
        'C4_MISSING_COMMA',
        `C4Context\n  Person(a "Alice")`,
        'C4_MISSING_COMMA',
        2,
        'Person(a, "Alice")',
      ],
      [
        'C4_UNCLOSED_BOUNDARY',
        `C4Context\n  Boundary(b1, "Bank") {\n    System(s1, "Core")`,
        'C4_UNCLOSED_BOUNDARY',
        2,
        undefined,
      ],
      [
        'C4_EMPTY_BOUNDARY',
        `C4Context\n  Boundary(b1, "Bank") {\n  }`,
        'C4_EMPTY_BOUNDARY',
        2,
        undefined,
      ],
      [
        'C4_EXTRA_CLOSING_BRACE',
        `C4Context\n  Person(a, "Alice")\n  }`,
        'C4_EXTRA_CLOSING_BRACE',
        3,
        undefined,
      ],
      [
        'C4_BOUNDARY_MISSING_BRACE',
        `C4Context\n  System_Boundary(b1, "Bank")\n    System(s1, "Core")\n  }`,
        'C4_BOUNDARY_MISSING_BRACE',
        2,
        'System_Boundary(b1, "Bank") {',
      ],
      [
        'C4_END_KEYWORD_NOT_SUPPORTED',
        `C4Context\n  Boundary(b1, "Bank") {\n    System(s1, "Core")\n  end`,
        'C4_END_KEYWORD_NOT_SUPPORTED',
        4,
        '}',
      ],
      [
        'C4_SINGLE_LINE_BOUNDARY',
        `C4Context\n  Boundary(b1, "Bank") { System(s1, "Core") }`,
        'C4_SINGLE_LINE_BOUNDARY',
        2,
        undefined,
      ],
      [
        'C4_TITLE_FIRST_IN_BOUNDARY',
        `C4Context\n  Boundary(b1, "Bank") {\n    title Inner\n    System(s1, "Core")\n  }`,
        'C4_TITLE_FIRST_IN_BOUNDARY',
        3,
        undefined,
      ],
      [
        'C4_TITLE_SYNTAX (colon)',
        `C4Context\n  title: Banking Context\n  Person(a, "Alice")`,
        'C4_TITLE_SYNTAX',
        2,
        'title Banking Context',
      ],
      [
        'C4_TITLE_SYNTAX (semicolon)',
        `C4Context\n  title Banking; Context\n  Person(a, "Alice")`,
        'C4_TITLE_SYNTAX',
        2,
        undefined,
      ],
      [
        'C4_ACCDESCR_SYNTAX (empty accTitle:)',
        `C4Context\n  accTitle:`,
        'C4_ACCDESCR_SYNTAX',
        2,
        undefined,
      ],
      [
        'C4_ACCDESCR_SYNTAX (empty accDescr { })',
        `C4Context\n  accDescr { }\n  Person(a, "Alice")`,
        'C4_ACCDESCR_SYNTAX',
        2,
        undefined,
      ],
      [
        'C4_ACCDESCR_SYNTAX (unclosed accDescr {)',
        `C4Context\n  accDescr {\n    Some description`,
        'C4_ACCDESCR_SYNTAX',
        2,
        undefined,
      ],
      [
        'C4_INLINE_COMMENT (non-last line)',
        `C4Context\n  Person(a, "Alice") %% comment\n  System(b, "Bank")`,
        'C4_INLINE_COMMENT',
        2,
        'Person(a, "Alice")',
      ],
      [
        'C4_TRAILING_SEMICOLON',
        `C4Context\n  Person(a, "Alice");`,
        'C4_TRAILING_SEMICOLON',
        2,
        'Person(a, "Alice")',
      ],
      [
        'C4_MULTIPLE_STATEMENTS_ON_LINE',
        `C4Context\n  Person(a, "Alice") Person(b, "Bob")`,
        'C4_MULTIPLE_STATEMENTS_ON_LINE',
        2,
        undefined,
      ],
      [
        'C4_FLOWCHART_ARROW',
        `C4Context\n  Person(a, "Alice")\n  System(b, "Bank")\n  a -->|Uses| b`,
        'C4_FLOWCHART_ARROW',
        4,
        'Rel(a, b, "Uses")',
      ],
    ])(
      'diagnoses %s cleanly',
      async (_label, code, expectedCode, expectedLine, expectedSuggestion) => {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code).toBe(expectedCode);
        expect(diagnostic.line).toBe(expectedLine);
        if (expectedSuggestion !== undefined) {
          expect(diagnostic.suggestion).toBe(expectedSuggestion);
          await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
        }
      }
    );

    it('Round-1 audit regressions: mixed fullwidth, Windows paths, inline directives, case-insensitive title, CJK arrows, and 40KB O(N) guards', async () => {
      // P1 #2a: `Person(a, "Alice"）；` -> FULLWIDTH_PUNCTUATION with clean Try: `Person(a, "Alice")`
      {
        const code = `C4Context\n  Person(a, "Alice"）；`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code).toBe('FULLWIDTH_PUNCTUATION');
        expect(diagnostic.suggestion).toBe('Person(a, "Alice")');
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }

      // P1 #2b: `Person(a, “Hello, world”)` -> FULLWIDTH_PUNCTUATION with clean Try: `Person(a, "Hello, world")`
      {
        const code = `C4Context\n  Person(a, “Hello, world”)`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code).toBe('FULLWIDTH_PUNCTUATION');
        expect(diagnostic.suggestion).toBe('Person(a, "Hello, world")');
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }

      // P1 #2c: `UpdateLayoutConfig($c4ShapeInRow=2， $c4BoundaryInRow=1)` never merges two attributes into one string
      {
        const code = `C4Context\n  Person(a, "A")\n  UpdateLayoutConfig($c4ShapeInRow=2， $c4BoundaryInRow=1)`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code).toBe('C4_KV_UNQUOTED_VALUE');
        expect(diagnostic.suggestion).toBeUndefined();
      }

      // P1 #1b: multiline `accDescr ｛\n  描述\n｝` reports line 2 col 12
      {
        const code = `C4Context\n  accDescr ｛\n    描述\n  }\n  Person(a, "A")`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code).toBe('FULLWIDTH_PUNCTUATION');
        expect(diagnostic.line).toBe(2);
        expect(diagnostic.column).toBe(12);
        expect(diagnostic.suggestion).toBe('accDescr {');
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }

      // P1 #3: Valid Windows backslash-terminated strings `"C:\Users\"` are NOT flagged as C4_ESCAPED_QUOTE
      {
        const code1 = `C4Context\n  Person(a, "C:\\Users\\");`;
        const res1 = await parseAndCaptureError(code1);
        expect(res1.diagnostic.code).toBe('C4_TRAILING_SEMICOLON');
        expect(res1.diagnostic.suggestion).toBe('Person(a, "C:\\Users\\")');
        await applySuggestionAndVerifyParse(
          code1,
          res1.diagnostic.line,
          res1.diagnostic.suggestion
        );

        const code2 = `C4Context\n  Person(a, "C:\\Users\\", Bob)`;
        const res2 = await parseAndCaptureError(code2);
        expect(res2.diagnostic.code).toBe('C4_UNQUOTED_LAST_ARG');
        expect(res2.diagnostic.suggestion).toBe('Person(a, "C:\\Users\\", "Bob")');
        await applySuggestionAndVerifyParse(
          code2,
          res2.diagnostic.line,
          res2.diagnostic.suggestion
        );
      }

      // P1 #4: `rawColOf` skips `%%{init:...}%%` and P1a/P1g preserve leading directives in Try:
      {
        const code1 = `C4Context\n  Boundary(b, "B") {\n    System(s, "S")\n  %%{init:{"end":1}}%%  end`;
        const res1 = await parseAndCaptureError(code1);
        expect(res1.diagnostic.code).toBe('C4_END_KEYWORD_NOT_SUPPORTED');
        expect(res1.diagnostic.line).toBe(4);
        expect(res1.diagnostic.column).toBe(25);
        expect(res1.diagnostic.suggestion).toBe('%%{init:{"end":1}}%%  }');
        await applySuggestionAndVerifyParse(
          code1,
          res1.diagnostic.line,
          res1.diagnostic.suggestion
        );

        const code2 = `C4Context\n  %%{init:{"title":":x"}}%%  title: My Title\n  Person(a, "A")`;
        const res2 = await parseAndCaptureError(code2);
        expect(res2.diagnostic.code).toBe('C4_TITLE_SYNTAX');
        expect(res2.diagnostic.line).toBe(2);
        expect(res2.diagnostic.suggestion).toBe('%%{init:{"title":":x"}}%%  title My Title');
        await applySuggestionAndVerifyParse(
          code2,
          res2.diagnostic.line,
          res2.diagnostic.suggestion
        );
      }

      // P2 #1 & P2 #2: mixed-case `TiTle`, CJK flowchart arrow `客户 --> 核心`, fullwidth semicolon `Person(a, "Alice")；`
      {
        const code1 = `C4Context\n  TiTle My Title\n  Person(a, "A")`;
        const res1 = await parseAndCaptureError(code1);
        expect(res1.diagnostic.code).toBe('C4_TITLE_SYNTAX');
        expect(res1.diagnostic.suggestion).toBe('title My Title');
        await applySuggestionAndVerifyParse(
          code1,
          res1.diagnostic.line,
          res1.diagnostic.suggestion
        );

        const code2 = `C4Context\n  Person(客户, "客户")\n  System(核心, "核心")\n  客户 --> 核心`;
        const res2 = await parseAndCaptureError(code2);
        expect(res2.diagnostic.code).toBe('C4_FLOWCHART_ARROW');
        expect(res2.diagnostic.suggestion).toBe('Rel(客户, 核心, "Uses")');
        await applySuggestionAndVerifyRender(
          code2,
          res2.diagnostic.line,
          res2.diagnostic.suggestion,
          'p2-cjk-arrow'
        );

        const code3 = `C4Context\n  Person(a, "Alice")；`;
        const res3 = await parseAndCaptureError(code3);
        expect(res3.diagnostic.code).toBe('C4_TRAILING_SEMICOLON');
        expect(res3.diagnostic.suggestion).toBe('Person(a, "Alice")');
        await applySuggestionAndVerifyParse(
          code3,
          res3.diagnostic.line,
          res3.diagnostic.suggestion
        );
      }
    });

    it('keeps 50KB adversarial syntax/CJK payloads strictly O(N) (< 50ms)', () => {
      const payloads: readonly { code: string; err: Error }[] = [
        {
          code: `C4Context\n  UpdateLayoutConfig(${'$k=1, '.repeat(4000)}$x=2)`,
          err: new Error("Parse error on line 2: got '1'"),
        },
        {
          code: `C4Context\n  Person(a, ${"'x', ".repeat(6000)}'y')`,
          err: new Error("Parse error on line 2: got '1'"),
        },
        {
          code: `C4Context\n  Rel(a${'， b'.repeat(10000)})`,
          err: new Error("Parse error on line 2: got '1'"),
        },
        {
          code: `C4Context\n  Person(a, "${'\\"'.repeat(15000)}")`,
          err: new Error("Parse error on line 2: got '1'"),
        },
        // Audit P1 #1a stress guard: 2,000 swallowed macros (~40KB) + Rel missing_node
        {
          code: `C4Context\n${Array.from({ length: 2000 }, (_, i) => `  Person(p${i}, Bob)`).join('\n')}\n  Rel(p0, missing_node, "Uses")`,
          err: new Error('C4 rel "p0" -> "missing_node" references an unknown shape or boundary'),
        },
        // Audit P1 #1b stress guard: earlier syntax error + 1,500 unfixable full-width lines (~30KB)
        {
          code: `C4Context\n  @@@BAD_TOKEN@@@\n${Array.from({ length: 1500 }, (_, i) => `  Person(p${i}， Bob)`).join('\n')}`,
          err: new Error("Parse error on line 2: Unexpected '@'"),
        },
      ];
      for (const { code, err } of payloads) {
        const start = performance.now();
        const diag = buildErrorDiagnostic(err, code, { diagramType: 'c4' });
        const elapsed = performance.now() - start;
        expect(diag).toBeDefined();
        expect(elapsed).toBeLessThan(50);
      }
    });
  });
});
