// cspell:ignore fullwidth kanbanize kanbanism kanbaner kanbans kanbanitem knaban kanbn
import { beforeAll, describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import mermaidAPI from '../mermaidAPI.js';
import {
  buildErrorDiagnostic,
  isKanbanDiagram,
  scanKanbanStructure,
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
    await mermaidAPI.render(`kanban-diag-${idSuffix}`, code);
  } catch (err) {
    const diagErr = err as DiagnosticError;
    expect(diagErr.diagnostic, `Expected render error.diagnostic for:\n${code}`).toBeDefined();
    return { error: diagErr, diagnostic: diagErr.diagnostic! };
  }
  throw new Error(`Expected mermaidAPI.render() to fail for:\n${code}`);
};

const applyKanbanSuggestionAndVerify = async (
  code: string,
  line: number,
  suggestion: string | undefined,
  preserveIndent = true
): Promise<string> => {
  expect(suggestion, `Expected concrete Try: suggestion for:\n${code}`).toBeDefined();
  const lines = code.split('\n');
  if (preserveIndent) {
    lines[line - 1] = suggestion!;
  } else {
    const originalIndent = /^[\t ]*/.exec(lines[line - 1] ?? '')?.[0] ?? '';
    lines[line - 1] = `${originalIndent}${suggestion}`;
  }
  const patched = lines.join('\n');
  const ok = await mermaidAPI.parse(patched);
  expect(ok, `Patched suggestion failed live mermaidAPI.parse():\n${patched}`).toBeTruthy();
  return patched;
};

describe('PR #2V-1: Kanban diagram diagnostics infrastructure & live-parity foundation', () => {
  beforeAll(() => {
    setupDom();
    mermaidAPI.initialize({ startOnLoad: false });
  });

  describe('isKanbanDiagram predicate & exclusion guards', () => {
    it('matches kanban diagramType and valid header fallbacks', () => {
      expect(isKanbanDiagram('kanban')).toBe(true);
      expect(isKanbanDiagram('KANBAN')).toBe(true);
      expect(isKanbanDiagram(undefined, 'kanban')).toBe(true);
      expect(isKanbanDiagram(undefined, '  Kanban')).toBe(true);
      expect(isKanbanDiagram(undefined, 'KanbanBoard')).toBe(true);
      expect(isKanbanDiagram(undefined, 'kanban-beta')).toBe(true);
      expect(isKanbanDiagram(undefined, '%%{init: {}}%% kanban')).toBe(true);
    });

    it('rejects error diagramType and unrelated English words (even if detector matched kanban)', () => {
      expect(isKanbanDiagram('error', 'kanban')).toBe(false);
      expect(isKanbanDiagram('flowchart', 'kanban')).toBe(false);
      expect(isKanbanDiagram('kanban', 'kanbanize')).toBe(false);
      expect(isKanbanDiagram('kanban', 'kanbanism')).toBe(false);
      expect(isKanbanDiagram('kanban', 'kanbaner')).toBe(false);
      expect(isKanbanDiagram(undefined, 'kanbanize')).toBe(false);
      expect(isKanbanDiagram(undefined, 'kansas')).toBe(false);
      expect(isKanbanDiagram(undefined, 'flowchart TD')).toBe(false);
    });
  });

  describe('Step 4: Unknown / misspelled / aliased Kanban header routing', () => {
    it('diagnoses HEADER_CASE_MISMATCH for Kanban and KANBAN with verified Try:', async () => {
      for (const header of ['Kanban', 'KANBAN']) {
        const code = `${header}\n  todo[Todo]\n    task1[Build API]`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code).toBe('HEADER_CASE_MISMATCH');
        expect(diagnostic.line).toBe(1);
        expect(diagnostic.column).toBe(1);
        await applyKanbanSuggestionAndVerify(code, diagnostic.line, diagnostic.suggestion, false);
      }
    });

    it('diagnoses KANBAN_HEADER_SYNTAX for spaced and aliased headers with verified Try:', async () => {
      const aliases = [
        'Kanban board',
        'Kanban diagram',
        'Kanban chart',
        'Kanban beta',
        'KanbanBoard',
        'Kanban-beta',
        'Kanban_beta',
        'Kanbans',
      ];
      for (const header of aliases) {
        const code = `${header}\n  todo[Todo]\n    task1[Build API]`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, `alias=${header}`).toBe('KANBAN_HEADER_SYNTAX');
        expect(diagnostic.line).toBe(1);
        await applyKanbanSuggestionAndVerify(code, diagnostic.line, diagnostic.suggestion, false);
      }
    });

    it('diagnoses FULLWIDTH_PUNCTUATION for fullwidth Kanban headers', async () => {
      for (const header of ['ｋａｎｂａｎ', 'Ｋａｎｂａｎ：', 'Ｋａｎｂａｎ－ｂｅｔａ']) {
        const code = `${header}\n  todo[Todo]\n    task1[Build API]`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, `header=${header}`).toBe('FULLWIDTH_PUNCTUATION');
        expect(diagnostic.line).toBe(1);
        await applyKanbanSuggestionAndVerify(code, diagnostic.line, diagnostic.suggestion, false);
      }
    });

    it('diagnoses UNKNOWN_DIAGRAM_TYPO for typos and never hijacks excluded English words', async () => {
      const typoCode = `knaban\n  todo[Todo]\n    task1[Build API]`;
      const typoRes = await parseAndCaptureError(typoCode);
      expect(typoRes.diagnostic.code).toBe('UNKNOWN_DIAGRAM_TYPO');
      expect(typoRes.diagnostic.hint).toContain("'kanban'");
      await applyKanbanSuggestionAndVerify(
        typoCode,
        typoRes.diagnostic.line,
        typoRes.diagnostic.suggestion,
        false
      );

      for (const word of ['kansas', 'kanbanize']) {
        const nonKanban = `${word}\n  todo[Todo]`;
        const { diagnostic } = await parseAndCaptureError(nonKanban);
        expect(diagnostic.code).not.toBe('KANBAN_HEADER_SYNTAX');
        expect(diagnostic.hint ?? '').not.toContain("'kanban'");
      }
    });
  });

  describe('scanKanbanStructure live-parity verification', () => {
    const validBoards = [
      `kanban\n  todo[Todo]\n    task1[Ship feature]\n  done[Done]\n    task2(Closed)`,
      `kanban\n  todo[Todo]\n    t1[API]@{ ticket: "APP-1", priority: "High", assigned: "alice" }\n    ::icon(fa fa-bolt)\n    :::highlight`,
      `kanban\n  todo[Todo]\n    t1[API]@{\n      ticket: "APP-2"\n      assigned: "R&D"\n      priority: "Low"\n    }`,
      `kanban\n  todo["Title (with brackets) []"]\n    t1["\`Markdown **bold**\`"]`,
      `kanban\n  %% Full-line comment\n  todo[Todo]\n    kanban2[Task named kanban2]\n    t2[Scalar metadata]@{\n      foo\n    }`,
      `kanban\n\n  %% Blank line before comment (cleanupComments parity)\n  todo[Todo]\n    t1[Task]`,
      `---\ntitle: Sprint Board\n---\nkanban\n  todo[待办：需求列表]\n    t1[设计（初版）]@{ assigned: "张三" }`,
    ];

    it('accepts all valid Kanban boards identically to live mermaidAPI.parse()', async () => {
      for (const code of validBoards) {
        const parsed = await mermaidAPI.parse(code);
        expect(parsed).toBeTruthy();
        const rawLines = code.split('\n');
        const headerIdx = rawLines.findIndex((l) => l.trim().startsWith('kanban'));
        const struct = scanKanbanStructure(rawLines, headerIdx);
        expect(struct.valid, `Expected scanKanbanStructure.valid for:\n${code}`).toBe(true);
        expect(struct.syntaxValid).toBe(true);
      }
    });
  });

  describe('Step 5: Kanban domain & runtime error diagnostics (bare + frontmatter + D-011 lock)', () => {
    it('diagnoses KANBAN_ITEMS_WITHOUT_SECTION for dedented column with verified Try:', async () => {
      const code = `kanban\n    todo[Todo]\n      t1[Build API]\n  done[Done]\n    t2[Release]`;
      const { error, diagnostic } = await parseAndCaptureError(code);
      expect(error.message).toBe('Items without section detected, found section ("Done")');
      expect('hash' in error).toBe(false);
      expect(diagnostic.code).toBe('KANBAN_ITEMS_WITHOUT_SECTION');
      expect(diagnostic.line).toBe(4);
      expect(diagnostic.column).toBe(3);
      await applyKanbanSuggestionAndVerify(code, diagnostic.line, diagnostic.suggestion);
    });

    it('preserves exact line/column for KANBAN_ITEMS_WITHOUT_SECTION under YAML frontmatter', async () => {
      const code = [
        '---',
        'title: Q4 Board',
        'config:',
        '  kanban:',
        '    ticketBaseUrl: "https://example.com/#TICKET#"',
        '---',
        'kanban',
        '    todo[Todo]',
        '      t1[Draft]',
        '  done[Done]',
        '    t2[Closed]',
      ].join('\n');
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('KANBAN_ITEMS_WITHOUT_SECTION');
      expect(diagnostic.line).toBe(10);
      expect(diagnostic.column).toBe(3);
      await applyKanbanSuggestionAndVerify(code, diagnostic.line, diagnostic.suggestion);
    });

    it('diagnoses tab/space mix, U+3000 indent, unsupported style/title, and header trailing text', async () => {
      const tabMix = `kanban\n    todo[Todo]\n      t1[Task]\n\tdone[Done]\n\t\tt2[Ship]`;
      const tabRes = await parseAndCaptureError(tabMix);
      expect(tabRes.diagnostic.code).toBe('KANBAN_ITEMS_WITHOUT_SECTION');
      expect(tabRes.diagnostic.line).toBe(4);
      expect(tabRes.diagnostic.hint).toMatch(/tabs and spaces/i);
      await applyKanbanSuggestionAndVerify(
        tabMix,
        tabRes.diagnostic.line,
        tabRes.diagnostic.suggestion
      );

      const u3000 = `kanban\n    todo[Todo]\n      t1[Task]\n\u3000done[Done]\n    t2[Ship]`;
      const u3000Res = await parseAndCaptureError(u3000);
      expect(u3000Res.diagnostic.code).toBe('KANBAN_ITEMS_WITHOUT_SECTION');
      expect(u3000Res.diagnostic.line).toBe(4);
      expect(u3000Res.diagnostic.hint).toMatch(/full-width/i);
      await applyKanbanSuggestionAndVerify(
        u3000,
        u3000Res.diagnostic.line,
        u3000Res.diagnostic.suggestion
      );

      const styleLine = `kanban\n  todo[Todo]\n    t1[Task]\nstyle t1 fill:#f9f\n  done[Done]`;
      const styleRes = await parseAndCaptureError(styleLine);
      expect(styleRes.diagnostic.code).toBe('KANBAN_ITEMS_WITHOUT_SECTION');
      expect(styleRes.diagnostic.line).toBe(4);
      expect(styleRes.diagnostic.hint).toMatch(/styling directive/i);

      const titleLine = `kanban\n  todo[Todo]\n    t1[Task]\ntitle Sprint\n  done[Done]`;
      const titleRes = await parseAndCaptureError(titleLine);
      expect(titleRes.diagnostic.code).toBe('KANBAN_ITEMS_WITHOUT_SECTION');
      expect(titleRes.diagnostic.line).toBe(4);
      expect(titleRes.diagnostic.hint).toMatch(/frontmatter/i);
    });

    it('diagnoses KANBAN_EMPTY_METADATA while preserving verbatim TypeError (D-011)', async () => {
      const code = `kanban\n  todo[Todo]\n    t1[Task]@{\n    }`;
      const { error, diagnostic } = await parseAndCaptureError(code);
      expect(error).toBeInstanceOf(TypeError);
      expect('hash' in error).toBe(false);
      expect(diagnostic.code).toBe('KANBAN_EMPTY_METADATA');
      expect(diagnostic.line).toBe(3);
      expect(diagnostic.column).toBe(13);
    });

    it('diagnoses KANBAN_INVALID_SHAPE on single-line, multi-line (exact shape: line), and non-string TypeError', async () => {
      const singleLine = `kanban\n  todo[Todo]\n    t1[Task]@{ assigned: "alice", shape: Kanban_Item }`;
      const sRes = await parseAndCaptureError(singleLine);
      expect(sRes.error.message).toBe(
        'No such shape: Kanban_Item. Shape names should be lowercase.'
      );
      expect('hash' in sRes.error).toBe(false);
      expect(sRes.diagnostic.code).toBe('KANBAN_INVALID_SHAPE');
      expect(sRes.diagnostic.line).toBe(3);
      expect(sRes.diagnostic.column).toBe(35);
      await applyKanbanSuggestionAndVerify(
        singleLine,
        sRes.diagnostic.line,
        sRes.diagnostic.suggestion
      );

      const multiLine = [
        'kanban',
        '  todo[Todo]',
        '    t1[Task]@{',
        '      assigned: "alice"',
        '      shape: Kanban_Item',
        '    }',
      ].join('\n');
      const mRes = await parseAndCaptureError(multiLine);
      expect(mRes.diagnostic.code).toBe('KANBAN_INVALID_SHAPE');
      expect(mRes.diagnostic.line).toBe(5);
      expect(mRes.diagnostic.column).toBe(7);
      await applyKanbanSuggestionAndVerify(
        multiLine,
        mRes.diagnostic.line,
        mRes.diagnostic.suggestion
      );

      const nonString = `kanban\n  todo[Todo]\n    t1[Task]@{ shape: 123 }`;
      const nRes = await parseAndCaptureError(nonString);
      expect(nRes.error).toBeInstanceOf(TypeError);
      expect('hash' in nRes.error).toBe(false);
      expect(nRes.diagnostic.code).toBe('KANBAN_INVALID_SHAPE');
      expect(nRes.diagnostic.line).toBe(3);
      expect(nRes.diagnostic.column).toBe(16);
      expect(nRes.diagnostic.hint).toMatch(/lowercase strings/i);
    });

    it('diagnoses KANBAN_DECORATION_BEFORE_NODE while preserving verbatim TypeError (D-011)', async () => {
      const iconCode = `kanban\n  ::icon(fa fa-book)\n  todo[Todo]`;
      const iconRes = await parseAndCaptureError(iconCode);
      expect(iconRes.error).toBeInstanceOf(TypeError);
      expect('hash' in iconRes.error).toBe(false);
      expect(iconRes.diagnostic.code).toBe('KANBAN_DECORATION_BEFORE_NODE');
      expect(iconRes.diagnostic.line).toBe(2);
      expect(iconRes.diagnostic.column).toBe(3);

      const classCode = `kanban\n  :::urgent\n  todo[Todo]`;
      const classRes = await parseAndCaptureError(classCode);
      expect(classRes.error).toBeInstanceOf(TypeError);
      expect('hash' in classRes.error).toBe(false);
      expect(classRes.diagnostic.code).toBe('KANBAN_DECORATION_BEFORE_NODE');
      expect(classRes.diagnostic.line).toBe(2);
      expect(classRes.diagnostic.column).toBe(3);
    });

    it('diagnoses KANBAN_INVALID_METADATA_YAML without hijacking as FRONTMATTER_INVALID_YAML', async () => {
      const missingComma = `kanban\n  todo[Todo]\n    t1[Task]@{ priority: 'High' assigned: 'bob' }`;
      const mcRes = await parseAndCaptureError(missingComma);
      expect(mcRes.error.name).toBe('YAMLException');
      expect(mcRes.diagnostic.code).toBe('KANBAN_INVALID_METADATA_YAML');
      expect(mcRes.diagnostic.line).toBe(3);
      await applyKanbanSuggestionAndVerify(
        missingComma,
        mcRes.diagnostic.line,
        mcRes.diagnostic.suggestion
      );

      // Frontmatter + invalid Kanban metadata YAML must STILL report KANBAN_INVALID_METADATA_YAML at shifted line!
      const withFm = [
        '---',
        'title: Sprint',
        '---',
        'kanban',
        '  todo[Todo]',
        "    t1[Task]@{ priority: 'High' assigned: 'bob' }",
      ].join('\n');
      const fmRes = await parseAndCaptureError(withFm);
      expect(fmRes.diagnostic.code).toBe('KANBAN_INVALID_METADATA_YAML');
      expect(fmRes.diagnostic.line).toBe(6);
      await applyKanbanSuggestionAndVerify(
        withFm,
        fmRes.diagnostic.line,
        fmRes.diagnostic.suggestion
      );

      // Broken frontmatter YAML above a Kanban diagram must STILL report FRONTMATTER_INVALID_YAML
      // even when `buildErrorDiagnostic` is called directly with `{ diagramType: 'kanban' }`!
      const brokenFm = `---\ntitle: [unclosed\n---\nkanban\n  todo[Todo]`;
      const brokenFmRes = await parseAndCaptureError(brokenFm);
      expect(brokenFmRes.diagnostic.code).toBe('FRONTMATTER_INVALID_YAML');
      const directFmDiag = buildErrorDiagnostic(brokenFmRes.error, brokenFm, {
        diagramType: 'kanban',
      });
      expect(directFmDiag.code).toBe('FRONTMATTER_INVALID_YAML');

      // Multi-line trailing comma
      const multiComma = [
        'kanban',
        '  todo[Todo]',
        '    t1[Task]@{',
        '      priority: "High",',
        '      assigned: "bob"',
        '    }',
      ].join('\n');
      const multiRes = await parseAndCaptureError(multiComma);
      expect(multiRes.diagnostic.code).toBe('KANBAN_INVALID_METADATA_YAML');
      expect(multiRes.diagnostic.line).toBe(4);
      await applyKanbanSuggestionAndVerify(
        multiComma,
        multiRes.diagnostic.line,
        multiRes.diagnostic.suggestion
      );

      // Concatenated `}@{`
      const concat = `kanban\n  todo[Todo]\n    t1[Task]@{ ticket: 'APP-1' }@{ priority: 'High' }`;
      const concatRes = await parseAndCaptureError(concat);
      expect(concatRes.diagnostic.code).toBe('KANBAN_INVALID_METADATA_YAML');
      expect(concatRes.diagnostic.line).toBe(3);
      await applyKanbanSuggestionAndVerify(
        concat,
        concatRes.diagnostic.line,
        concatRes.diagnostic.suggestion
      );

      // Unclosed single quote
      const unclosedSq = `kanban\n  todo[Todo]\n    t1[Task]@{ assigned: 'bob }`;
      const sqRes = await parseAndCaptureError(unclosedSq);
      expect(sqRes.diagnostic.code).toBe('KANBAN_INVALID_METADATA_YAML');
      expect(sqRes.diagnostic.line).toBe(3);
      await applyKanbanSuggestionAndVerify(
        unclosedSq,
        sqRes.diagnostic.line,
        sqRes.diagnostic.suggestion
      );

      // Direct `buildErrorDiagnostic(yamlErr, raw)` without `options` still resolves Kanban YAML
      const directDiag = buildErrorDiagnostic(mcRes.error, missingComma);
      expect(directDiag.code).toBe('KANBAN_INVALID_METADATA_YAML');
      expect(directDiag.line).toBe(3);
    });

    it('gives plain-language line-specific YAML hints + verified Try: for @handle, =, ;, missing space, unquoted colon, missing colon, and misaligned indent', async () => {
      // 1. Unquoted `@alice` (YAML reserved indicator)
      const atHandle = `kanban\n  todo[Todo]\n    t1[Task]@{ assigned: @alice }`;
      const atRes = await parseAndCaptureError(atHandle);
      expect(atRes.diagnostic.code).toBe('KANBAN_INVALID_METADATA_YAML');
      expect(atRes.diagnostic.line).toBe(3);
      expect(atRes.diagnostic.hint).toMatch(/line 3/i);
      expect(atRes.diagnostic.hint).toMatch(/@alice/);
      await applyKanbanSuggestionAndVerify(
        atHandle,
        atRes.diagnostic.line,
        atRes.diagnostic.suggestion
      );

      // 2. `=` instead of `:` inside multi-line `@{ ... }`
      const eqMulti = [
        'kanban',
        '  todo[Todo]',
        '    t1[Task]@{',
        "      priority: 'High'",
        "      assigned = 'bob'",
        '    }',
      ].join('\n');
      const eqRes = await parseAndCaptureError(eqMulti);
      expect(eqRes.diagnostic.code).toBe('KANBAN_INVALID_METADATA_YAML');
      expect(eqRes.diagnostic.line).toBe(5);
      expect(eqRes.diagnostic.hint).toMatch(/not '='/i);
      await applyKanbanSuggestionAndVerify(
        eqMulti,
        eqRes.diagnostic.line,
        eqRes.diagnostic.suggestion
      );

      // 3. Semicolon `;` instead of `,` on single-line
      const semiSingle = `kanban\n  todo[Todo]\n    t1[Task]@{ priority: 'High'; assigned: 'bob' }`;
      const semiRes = await parseAndCaptureError(semiSingle);
      expect(semiRes.diagnostic.code).toBe('KANBAN_INVALID_METADATA_YAML');
      expect(semiRes.diagnostic.line).toBe(3);
      expect(semiRes.diagnostic.hint).toMatch(/semicolons/i);
      await applyKanbanSuggestionAndVerify(
        semiSingle,
        semiRes.diagnostic.line,
        semiRes.diagnostic.suggestion
      );

      // 4. Missing space after `:` (`priority:'High'`)
      const noSpace = [
        'kanban',
        '  todo[Todo]',
        '    t1[Task]@{',
        "      priority:'High'",
        '      assigned: bob',
        '    }',
      ].join('\n');
      const nsRes = await parseAndCaptureError(noSpace);
      expect(nsRes.diagnostic.code).toBe('KANBAN_INVALID_METADATA_YAML');
      expect(nsRes.diagnostic.line).toBe(4);
      expect(nsRes.diagnostic.hint).toMatch(/space after ':'/i);
      await applyKanbanSuggestionAndVerify(
        noSpace,
        nsRes.diagnostic.line,
        nsRes.diagnostic.suggestion
      );

      // 5. Unquoted value containing `: ` (`label: Fix: login crash`)
      const unquotedColon = `kanban\n  todo[Todo]\n    t1[Task]@{ label: Fix: login crash }`;
      const ucRes = await parseAndCaptureError(unquotedColon);
      expect(ucRes.diagnostic.code).toBe('KANBAN_INVALID_METADATA_YAML');
      expect(ucRes.diagnostic.line).toBe(3);
      expect(ucRes.diagnostic.hint).toMatch(/unquoted ':'/i);
      await applyKanbanSuggestionAndVerify(
        unquotedColon,
        ucRes.diagnostic.line,
        ucRes.diagnostic.suggestion
      );

      // 6. Missing `:` between key and value (`assigned "bob"`)
      const missingColon = [
        'kanban',
        '  todo[Todo]',
        '    t1[Task]@{',
        '      priority: "High"',
        '      assigned "bob"',
        '    }',
      ].join('\n');
      const mcolRes = await parseAndCaptureError(missingColon);
      expect(mcolRes.diagnostic.code).toBe('KANBAN_INVALID_METADATA_YAML');
      expect(mcolRes.diagnostic.line).toBe(5);
      expect(mcolRes.diagnostic.hint).toMatch(/missing ':'/i);
      await applyKanbanSuggestionAndVerify(
        missingColon,
        mcolRes.diagnostic.line,
        mcolRes.diagnostic.suggestion
      );

      // 7. Misaligned indentation inside multi-line `@{ ... }`
      const badIndent = [
        'kanban',
        '  todo[Todo]',
        '    t1[Task]@{',
        '      priority: "High"',
        '        assigned: "bob"',
        '    }',
      ].join('\n');
      const biRes = await parseAndCaptureError(badIndent);
      expect(biRes.diagnostic.code).toBe('KANBAN_INVALID_METADATA_YAML');
      expect(biRes.diagnostic.line).toBe(5);
      expect(biRes.diagnostic.hint).toMatch(/indentation.*line 4/i);
      await applyKanbanSuggestionAndVerify(
        badIndent,
        biRes.diagnostic.line,
        biRes.diagnostic.suggestion
      );
    });
  });

  describe('Step 7 (PR #2V-1 header-only) & mermaidAPI.render parity', () => {
    it('diagnoses trailing spaces, U+3000, inline directive, and empty Kanban header', async () => {
      const trailingSpace = `kanban   \n  todo[Todo]\n    t1[Task]`;
      const tsRes = await parseAndCaptureError(trailingSpace);
      expect(tsRes.diagnostic.code).toBe('KANBAN_HEADER_SYNTAX');
      expect(tsRes.diagnostic.line).toBe(1);
      await applyKanbanSuggestionAndVerify(
        trailingSpace,
        tsRes.diagnostic.line,
        tsRes.diagnostic.suggestion
      );

      const trailingFw = `kanban\u3000\n  todo[Todo]\n    t1[Task]`;
      const fwRes = await parseAndCaptureError(trailingFw);
      expect(fwRes.diagnostic.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(fwRes.diagnostic.line).toBe(1);
      await applyKanbanSuggestionAndVerify(
        trailingFw,
        fwRes.diagnostic.line,
        fwRes.diagnostic.suggestion
      );

      const inlineDir = `kanban %%{init: {}}%%\n  todo[Todo]`;
      const dirRes = await parseAndCaptureError(inlineDir);
      expect(dirRes.diagnostic.code).toBe('KANBAN_HEADER_SYNTAX');
      expect(dirRes.diagnostic.line).toBe(1);
      expect(dirRes.diagnostic.hint).toMatch(/directive/i);

      const emptyKanban = `kanban`;
      const emptyRes = await parseAndCaptureError(emptyKanban);
      expect(emptyRes.diagnostic.code).toBe('KANBAN_HEADER_SYNTAX');
      expect(emptyRes.diagnostic.line).toBe(1);
      expect(emptyRes.diagnostic.hint).toMatch(/empty/i);

      // Zero TRY_FAIL: header trailing spaces + body semantic error must NOT emit broken Try: kanban
      const headerPlusSemantic = `kanban   \n    todo[Todo]\n      t1[Build]\n  done[Done]\n    t2[Ship]`;
      const hpsRes = await parseAndCaptureError(headerPlusSemantic);
      expect(hpsRes.diagnostic.code).toBe('KANBAN_HEADER_SYNTAX');
      expect(hpsRes.diagnostic.suggestion).toBeUndefined();

      // Multi-line tab indent with quoted comma must blame the tab, not the comma inside quotes
      const tabQuotedComma = [
        'kanban',
        '  todo[Todo]',
        '    t1[Task]@{',
        '      priority: "High"',
        '\tlabel: "a, b"',
        '    }',
      ].join('\n');
      const tqcRes = await parseAndCaptureError(tabQuotedComma);
      expect(tqcRes.diagnostic.code).toBe('KANBAN_INVALID_METADATA_YAML');
      expect(tqcRes.diagnostic.line).toBe(5);
      expect(tqcRes.diagnostic.hint).toMatch(/tabs/i);
    });

    it('attaches identical diagnostics on mermaidAPI.render() failures', async () => {
      const code = `kanban\n    todo[Todo]\n      t1[Build]\n  done[Done]\n    t2[Ship]`;
      const parseRes = await parseAndCaptureError(code);
      const renderRes = await renderAndCaptureError(code, 'section-err');
      expect(renderRes.diagnostic.code).toBe(parseRes.diagnostic.code);
      expect(renderRes.diagnostic.line).toBe(parseRes.diagnostic.line);
      expect(renderRes.diagnostic.column).toBe(parseRes.diagnostic.column);
      expect(renderRes.diagnostic.suggestion).toBe(parseRes.diagnostic.suggestion);
    });
  });

  describe('O(N) performance & adversarial YAML DoS bounds', () => {
    it('completes 50KB boards, oversized metadata, deep nesting, and anchor bombs in < 100ms', () => {
      // 1. 50KB valid + invalid Kanban board
      const bigLines = ['kanban', '    todo[Todo]'];
      for (let i = 0; i < 1500; i++) {
        bigLines.push(`      t${i}[Task number ${i} with some descriptive text]`);
      }
      bigLines.push('  done[Done]', '    tFinal[Final]');
      const bigRaw = bigLines.join('\n');
      expect(bigRaw.length).toBeGreaterThan(50_000);

      const t0 = performance.now();
      const diag = buildErrorDiagnostic(
        new Error('Items without section detected, found section ("Done")'),
        bigRaw,
        { diagramType: 'kanban' }
      );
      const elapsedBig = performance.now() - t0;
      expect(diag.code).toBe('KANBAN_ITEMS_WITHOUT_SECTION');
      expect(elapsedBig).toBeLessThan(100);

      // 2. Oversized 50KB single metadata block
      const hugeMeta = `kanban\n  todo[Todo]\n    t1[Task]@{ label: "${'a'.repeat(50_000)}" }`;
      const t1 = performance.now();
      const hugeStruct = scanKanbanStructure(hugeMeta.split('\n'), 0);
      expect(hugeStruct.headerValid).toBe(true);
      expect(performance.now() - t1).toBeLessThan(100);

      // 3. Deeply nested YAML & billion-laughs anchor/alias bomb (must skip yaml.load safely)
      const nestedYaml = `kanban\n  todo[Todo]\n    t1[Task]@{ a: ${'['.repeat(60)}${']'.repeat(60)} }`;
      const t2 = performance.now();
      const nestedStruct = scanKanbanStructure(nestedYaml.split('\n'), 0);
      expect(nestedStruct.headerValid).toBe(true);
      expect(performance.now() - t2).toBeLessThan(100);

      const bombYaml = [
        'kanban',
        '  todo[Todo]',
        '    t1[Task]@{',
        '      a: &a ["x","x","x","x","x","x","x","x","x","x"]',
        '      b: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a,*a]',
        '      c: &c [*b,*b,*b,*b,*b,*b,*b,*b,*b,*b]',
        '      d: &d [*c,*c,*c,*c,*c,*c,*c,*c,*c,*c]',
        '      e: &e [*d,*d,*d,*d,*d,*d,*d,*d,*d,*d]',
        '      f: &f [*e,*e,*e,*e,*e,*e,*e,*e,*e,*e]',
        '    }',
      ].join('\n');
      const t3 = performance.now();
      const bombStruct = scanKanbanStructure(bombYaml.split('\n'), 0);
      expect(bombStruct.headerValid).toBe(true);
      expect(performance.now() - t3).toBeLessThan(100);

      // 4. 5,000 tiny invalid `a@{@}` blocks (YAML exception-flood bound)
      const floodLines = ['kanban', '  todo[Todo]'];
      for (let i = 0; i < 5000; i++) {
        floodLines.push(`    a${i}@{@}`);
      }
      const t4 = performance.now();
      const floodStruct = scanKanbanStructure(floodLines, 0);
      expect(floodStruct.firstYamlError).toBeDefined();
      expect(performance.now() - t4).toBeLessThan(100);

      // 5. 8KB semicolon flood inside single-line `@{ ;;;... }` (O(N) check)
      const semiFlood = `kanban\n  todo[Todo]\n    t1[Task]@{ ${';'.repeat(8000)} }`;
      const fakeYamlErr = new Error('missed comma');
      fakeYamlErr.name = 'YAMLException';
      const t5 = performance.now();
      const semiDiag = buildErrorDiagnostic(fakeYamlErr, semiFlood, { diagramType: 'kanban' });
      expect(semiDiag.code).toBe('KANBAN_INVALID_METADATA_YAML');
      expect(performance.now() - t5).toBeLessThan(100);

      // 6. 480KB directive flood (`kanban ` + 80,000 `%%{}%%`, O(N) Phase 0 check)
      const dirFlood = [`kanban ${'%%{}%%'.repeat(80_000)}`, '  todo[Todo]'];
      const t6 = performance.now();
      const dirStruct = scanKanbanStructure(dirFlood, 0);
      expect(dirStruct.headerValid).toBe(true);
      expect(performance.now() - t6).toBeLessThan(100);
    });
  });
});
