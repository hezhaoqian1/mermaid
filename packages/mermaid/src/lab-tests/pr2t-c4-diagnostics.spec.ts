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
});
