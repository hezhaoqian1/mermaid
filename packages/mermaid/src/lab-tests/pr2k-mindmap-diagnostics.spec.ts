import { describe, expect, it } from 'vitest';
import mermaidAPI from '../mermaidAPI.js';
import type { DiagnosticError, MermaidErrorDiagnostic } from '../errorDiagnostics.js';
import {
  buildErrorDiagnostic,
  isMindmapDiagram,
  scanMindmapStructure,
  simulatePatchedMindmap,
} from '../errorDiagnostics.js';

const parseAndCaptureError = async (
  code: string
): Promise<{ error: DiagnosticError; diagnostic: MermaidErrorDiagnostic }> => {
  try {
    await mermaidAPI.parse(code);
  } catch (err) {
    const error = err as DiagnosticError;
    expect(error.diagnostic).toBeDefined();
    return { error, diagnostic: error.diagnostic! };
  }
  throw new Error(`Expected mindmap parse to fail, but it succeeded:\n${code}`);
};

describe('PR #2K-1: mindmap diagnostics foundation', () => {
  describe('isMindmapDiagram predicate & Step 4 header normalization', () => {
    it('identifies mindmap diagrams while strictly rejecting error and unrelated diagrams', () => {
      expect(isMindmapDiagram('mindmap')).toBe(true);
      expect(isMindmapDiagram('MINDMAP')).toBe(true);
      expect(isMindmapDiagram('error', 'mindmap')).toBe(false);
      expect(isMindmapDiagram('flowchart', 'mindmap')).toBe(false);
      expect(isMindmapDiagram(undefined, 'mindmap')).toBe(true);
      expect(isMindmapDiagram(undefined, '  mindmap  ')).toBe(true);
      expect(isMindmapDiagram(undefined, '%%{init: {}}%% mindmap')).toBe(true);
      expect(isMindmapDiagram(undefined, 'mindmaps')).toBe(true);
      expect(isMindmapDiagram(undefined, 'mindmapDiagram')).toBe(true);
      expect(isMindmapDiagram(undefined, 'mindmapChart')).toBe(true);
      expect(isMindmapDiagram(undefined, 'mindmap-beta')).toBe(true);
      expect(isMindmapDiagram(undefined, 'mindmap_v2')).toBe(true);
      expect(isMindmapDiagram(undefined, 'mindmapLR')).toBe(true);
      expect(isMindmapDiagram(undefined, 'mindmapTool')).toBe(false);
      expect(isMindmapDiagram(undefined, 'flowchart TD')).toBe(false);
    });

    it('normalizes case-mismatch and typo headers without emitting trailing spaces', async () => {
      const { diagnostic: d1 } = await parseAndCaptureError('Mindmap   \n  root');
      expect(d1.code).toBe('HEADER_CASE_MISMATCH');
      expect(d1.line).toBe(1);
      expect(d1.column).toBe(1);
      expect(d1.suggestion).toBe('mindmap');

      const { diagnostic: d2 } = await parseAndCaptureError('Mindmap LR\n  root');
      expect(d2.code).toBe('HEADER_CASE_MISMATCH');
      expect(d2.suggestion).toBe('mindmap');

      const { diagnostic: d3 } = await parseAndCaptureError('Mindmap:\n  root');
      expect(d3.code).toBe('HEADER_CASE_MISMATCH');
      expect(d3.suggestion).toBe('mindmap');

      const { diagnostic: d4 } = await parseAndCaptureError('mindmpa\n  root');
      expect(d4.code).toBe('UNKNOWN_DIAGRAM_TYPO');
      expect(d4.suggestion).toBe('mindmap');

      const { diagnostic: d5 } = await parseAndCaptureError('Mindmap %% comment\n  root');
      expect(d5.code).toBe('HEADER_CASE_MISMATCH');
      expect(d5.suggestion).toBe('mindmap %% comment');
      await expect(mermaidAPI.parse(`${d5.suggestion}\n  root`)).resolves.toBeTruthy();

      const { diagnostic: d6 } = await parseAndCaptureError('Mindmap: My Title\n  root');
      expect(d6.code).toBe('HEADER_CASE_MISMATCH');
      expect(d6.suggestion).toBeUndefined();

      // Guard against inline directives with trailing garbage or missing space before comment
      const { diagnostic: d7 } = await parseAndCaptureError('Mindmap: %%{init: {}}%% bad\n  root');
      expect(d7.code).toBe('HEADER_CASE_MISMATCH');
      expect(d7.suggestion).toBeUndefined();

      const { diagnostic: d8 } = await parseAndCaptureError('Mindmap:%% comment\n  root');
      expect(d8.code).toBe('HEADER_CASE_MISMATCH');
      expect(d8.suggestion).toBe('mindmap %% comment');
      await expect(mermaidAPI.parse(`${d8.suggestion}\n  root`)).resolves.toBeTruthy();
    });
  });

  describe('D-011 lock, exact @loc wiring & decorateNode crash fix', () => {
    it('preserves exact addNode error message without synthetic error.hash and maps exact line/col across frontmatter & comments', async () => {
      const code = [
        '---',
        'title: Product Roadmap',
        'config:',
        '  mindmap:',
        '    colorBy: depth',
        '---',
        'mindmap',
        '  root((Roadmap))',
        '    Q1 Launch',
        '  %% Accidental root-level branch',
        '  Q2 Expansion',
        '      Mobile App',
      ].join('\n');

      const { error, diagnostic } = await parseAndCaptureError(code);
      expect(error.message).toBe(
        'There can be only one root. No parent could be found for ("Q2 Expansion")'
      );
      expect('hash' in error).toBe(false);
      expect(diagnostic.line).toBe(11);
      expect(diagnostic.column).toBe(3);
      expect(diagnostic.sourceLine).toBe('  Q2 Expansion');
    });

    it('maps col-0 and tab/full-width-space multiple-root errors to exact node start', async () => {
      const col0 = 'mindmap\nroot\nsecondRoot';
      const { error: e1, diagnostic: d1 } = await parseAndCaptureError(col0);
      expect(e1.message).toBe(
        'There can be only one root. No parent could be found for ("secondRoot")'
      );
      expect(d1.line).toBe(3);
      expect(d1.column).toBe(1);

      const tabbed = 'mindmap\n  root\n\tchild';
      const { diagnostic: d2 } = await parseAndCaptureError(tabbed);
      expect(d2.line).toBe(3);
      expect(d2.column).toBe(2);

      const fullwidthSpace = 'mindmap\n  root\n\u3000\u3000child';
      const { diagnostic: d3 } = await parseAndCaptureError(fullwidthSpace);
      expect(d3.line).toBe(3);
      expect(d3.column).toBe(3);
    });

    it('fixes live TypeError crash when ::icon(...) or :::class precedes root and pins exact column', async () => {
      const iconIndented = 'mindmap\n  ::icon(fa fa-book)\n  root';
      const { error: e1, diagnostic: d1 } = await parseAndCaptureError(iconIndented);
      expect(e1).not.toBeInstanceOf(TypeError);
      expect(e1.message).toBe("Cannot attach '::icon(...)' before any node is defined in mindmap.");
      expect('hash' in e1).toBe(false);
      expect(d1.line).toBe(2);
      expect(d1.column).toBe(3);

      const iconCol0 = 'mindmap\n::ICON(fa fa-star)\n  root';
      const { error: e2, diagnostic: d2 } = await parseAndCaptureError(iconCol0);
      expect(e2).not.toBeInstanceOf(TypeError);
      expect(d2.line).toBe(2);
      expect(d2.column).toBe(1);

      const classIndented = 'mindmap\n  :::hot\n  root';
      const { error: e3, diagnostic: d3 } = await parseAndCaptureError(classIndented);
      expect(e3).not.toBeInstanceOf(TypeError);
      expect(e3.message).toBe("Cannot attach ':::...' before any node is defined in mindmap.");
      expect(d3.line).toBe(2);
      expect(d3.column).toBe(3);

      const classCol0 = 'mindmap\n:::urgent\n  root';
      const { error: e4, diagnostic: d4 } = await parseAndCaptureError(classCol0);
      expect(e4).not.toBeInstanceOf(TypeError);
      expect(d4.line).toBe(2);
      expect(d4.column).toBe(1);
    });
  });

  describe('HTML attribute quote line mapping, lookahead & grid layout safety', () => {
    it('keeps exact raw-line mapping past more than 6 HTML double-quoted attribute nodes', async () => {
      const lines = ['mindmap', '  root((Core))'];
      for (let i = 1; i <= 8; i++) {
        lines.push(`    n${i}["<span style="color:red">Item ${i}</span>"]`);
      }
      lines.push('  secondRoot');
      const code = lines.join('\n');

      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.line).toBe(11);
      expect(diagnostic.column).toBe(3);
      expect(diagnostic.sourceLine).toBe('  secondRoot');
    });

    it('advances Jison lookahead on col-0 reserved keyword after blank line without shifting empty mindmap', async () => {
      const code = 'mindmap\n  root\n\nMindmap';
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.line).toBe(4);
      expect(diagnostic.column).toBe(1);

      const empty = 'mindmap';
      const { diagnostic: emptyDiag } = await parseAndCaptureError(empty);
      expect(emptyDiag.line).toBe(1);
    });

    it('does not interfere with mindmap + layout: grid placement validation', async () => {
      const validGrid = [
        '---',
        'config:',
        '  layout: grid',
        '---',
        'mindmap',
        '  root((Grid))',
        '    child',
      ].join('\n');
      await expect(mermaidAPI.parse(validGrid)).resolves.toBeTruthy();
    });
  });

  describe('scanMindmapStructure & simulatePatchedMindmap exact parser parity', () => {
    it('agrees with live mermaidAPI.parse() on tricky valid mindmaps', async () => {
      const validCases = [
        'mindmap\n  root',
        'mindmap\n',
        'mindmap\n  %% only comment',
        'mindmap\n\n  %% blank before comment is stripped\n  root',
        'mindmap %% inline comment\n  root',
        'mindmap\n  root((Core))\n    a["<span style="color:red">Hi</span>"]\n    b[say "hi" ok]\n    c[ "hi" ]\n    d[Outer [Inner]',
        'mindmap\n  root\n    a["line1\n  %% has "quote" here\n      line2"]\n    b[line1\n  %% has ] here\n      line2]\n    c["line1\n  %%\n      line2"]',
        'mindmap\n  root\n  ::icon()\n    child',
        'mindmap\n  root\n    a(a) %% trailing comment\n    b[Next]',
        'mindmap\n  root\n    a[目标】\n      继续内容]',
      ];

      for (const code of validCases) {
        await expect(mermaidAPI.parse(code)).resolves.toBeTruthy();
        const rawLines = code.split('\n');
        const structure = scanMindmapStructure(rawLines, 0);
        expect(structure.valid, `Expected scanner valid=true for:\n${code}`).toBe(true);
      }

      // Column-0 closing delimiters inside multi-line NSTR / NODE must mark startedInsideOpenConstruct
      const col0Nstr = ['mindmap', '  root', '    a["line1', '"]'];
      await expect(mermaidAPI.parse(col0Nstr.join('\n'))).resolves.toBeTruthy();
      const sNstr = scanMindmapStructure(col0Nstr, 0);
      expect(sNstr.valid).toBe(true);
      expect(sNstr.lineContexts[3].startedInsideOpenConstruct).toBe(true);
      expect(sNstr.lineContexts[3].startState).toBe('NSTR');

      const col0Node = ['mindmap', '  root', '    a[line1', ']'];
      await expect(mermaidAPI.parse(col0Node.join('\n'))).resolves.toBeTruthy();
      const sNode = scanMindmapStructure(col0Node, 0);
      expect(sNode.valid).toBe(true);
      expect(sNode.lineContexts[3].startedInsideOpenConstruct).toBe(true);
      expect(sNode.lineContexts[3].startState).toBe('NODE');
    });

    it('agrees with live mermaidAPI.parse() on real mindmap failures and records exact structural metadata', async () => {
      const cases: {
        name: string;
        code: string;
        check: (s: ReturnType<typeof scanMindmapStructure>) => void;
      }[] = [
        {
          name: 'trailing whitespace on header',
          code: 'mindmap  \n  root',
          check: (s) => {
            expect(s.valid).toBe(false);
            expect(s.headerTrailingWhitespaceCol).toBe(8);
          },
        },
        {
          name: 'trailing full-width space on header',
          code: 'mindmap\u3000\n  root',
          check: (s) => {
            expect(s.valid).toBe(false);
            expect(s.headerTrailingWhitespaceCol).toBe(8);
          },
        },
        {
          name: 'blank line after header',
          code: 'mindmap\n\n  root',
          check: (s) => {
            expect(s.valid).toBe(false);
            expect(s.headerBlankLineAfter).toBe(2);
          },
        },
        {
          name: 'comment then blank line after header',
          code: 'mindmap\n  %% c\n\n  root',
          check: (s) => {
            expect(s.valid).toBe(false);
            expect(s.headerBlankLineAfter).toBe(3);
          },
        },
        {
          name: 'bare empty mindmap',
          code: 'mindmap',
          check: (s) => {
            expect(s.valid).toBe(false);
            expect(s.isEmptyMindmap).toBe(true);
          },
        },
        {
          name: 'header trailing root (`mindmap LR\\nroot`)',
          code: 'mindmap LR\nroot',
          check: (s) => {
            expect(s.valid).toBe(false);
            expect(s.headerTrailingRoot).toBe(true);
            expect(s.firstMultipleRoot?.line).toBe(2);
          },
        },
        {
          name: 'decoration before root',
          code: 'mindmap\n  ::icon(fa fa-book)\n  root',
          check: (s) => {
            expect(s.valid).toBe(false);
            expect(s.firstDecorationBeforeRoot).toEqual({ kind: 'icon', line: 2, col: 3 });
          },
        },
        {
          name: 'prematurely closed shape across lines',
          code: 'mindmap\n  root((System))\n    Frontend[React App\n    Backend(Node.js)\n    Infra',
          check: (s) => {
            expect(s.valid).toBe(false);
            const open = s.failedConstructByOpenLine.get(3);
            expect(open?.openLine).toBe(3);
            expect(open?.openCol).toBe(13);
            expect(open?.openDelim).toBe('[');
            expect(open?.closedOnLine).toBe(4);
            expect(open?.causedErrorOnCloseLine).toBe(true);
          },
        },
        {
          name: 'multi-item numbered list (`1) First\\n  2) Second`)',
          code: 'mindmap\n  root\n    1) First\n    2) Second',
          check: (s) => {
            expect(s.valid).toBe(false);
            const open = s.failedConstructByOpenLine.get(3);
            expect(open?.openLine).toBe(3);
            expect(open?.openCol).toBe(6);
            expect(open?.openDelim).toBe(')');
          },
        },
        {
          name: 'bare brace lexical error `d{Decision}`',
          code: 'mindmap\n  root\n    d{Decision}',
          check: (s) => {
            expect(s.valid).toBe(false);
            expect(s.bareBraceLines.get(3)).toEqual({ col: 6, inNode: false });
          },
        },
        {
          name: 'brace inside unquoted shape `a[Config {prod}]`',
          code: 'mindmap\n  root\n    a[Config {prod}]',
          check: (s) => {
            expect(s.valid).toBe(false);
            expect(s.bareBraceLines.get(3)).toEqual({ col: 19, inNode: true });
          },
        },
        {
          name: 'inline decoration after closed shape',
          code: 'mindmap\n  root\n    a[Label]:::hot',
          check: (s) => {
            expect(s.valid).toBe(false);
            expect(s.inlineDecorationLines.get(3)).toEqual({ kind: 'class', col: 13 });
          },
        },
        {
          name: 'empty ::: before sibling',
          code: 'mindmap\n  root\n  :::\n  child',
          check: (s) => {
            expect(s.valid).toBe(false);
            expect(s.emptyClassLines).toContain(3);
          },
        },
        {
          name: 'reserved keyword `Mindmap Tools` in body',
          code: 'mindmap\n  root\n    Mindmap Tools',
          check: (s) => {
            expect(s.valid).toBe(false);
            expect(s.keywordAsNodeLines.get(3)).toBe(5);
          },
        },
      ];

      for (const tc of cases) {
        await expect(mermaidAPI.parse(tc.code), `Expected live fail: ${tc.name}`).rejects.toThrow();
        const structure = scanMindmapStructure(tc.code.split('\n'), 0);
        tc.check(structure);
      }
    });

    it('gates single-line Try patches accurately via simulatePatchedMindmap', () => {
      const unclosed = [
        'mindmap',
        '  root((System))',
        '    Frontend[React App',
        '    Backend(Node.js)',
      ];
      expect(simulatePatchedMindmap(unclosed, 0, 3, '    Frontend[React App]')).toBe(true);
      expect(simulatePatchedMindmap(unclosed, 0, 3, '    Frontend[React App')).toBe(false);

      const multiNumbered = ['mindmap', '  root', '    1) First', '    2) Second'];
      expect(simulatePatchedMindmap(multiNumbered, 0, 3, '    ["1) First"]')).toBe(false);

      const singleNumbered = ['mindmap', '  root', '    1) First'];
      expect(simulatePatchedMindmap(singleNumbered, 0, 3, '    ["1) First"]')).toBe(true);

      const trailingSpaceHeader = ['mindmap   ', '  root'];
      expect(simulatePatchedMindmap(trailingSpaceHeader, 0, 1, 'mindmap')).toBe(true);
      expect(simulatePatchedMindmap(trailingSpaceHeader, 0, 1, 'mindmap  ')).toBe(false);

      const headerTrailingRoot = ['mindmap LR', 'root'];
      expect(simulatePatchedMindmap(headerTrailingRoot, 0, 1, 'mindmap')).toBe(true);
    });
  });

  describe('O(N) 50KB adversarial performance & prototype-pollution safety', () => {
    it('scans and simulates 5 adversarial 50KB mindmap payloads in under 250ms each', () => {
      const payloads: string[] = [
        // 1. 2,000-line deep hierarchy
        'mindmap\n  root\n' + Array.from({ length: 2000 }, (_, i) => `    node_${i}`).join('\n'),
        // 2. 50KB repeated parens on single line
        `mindmap\n  root\n    ${'a('.repeat(12_000)}`,
        // 3. 50KB repeated full-width parens on single line
        `mindmap\n  root\n    ${'（'.repeat(15_000)}`,
        // 4. 50KB unclosed bracket description
        `mindmap\n  root\n    id[${'x'.repeat(50_000)}`,
        // 5. 1,500-line unclosed markdown quote
        'mindmap\n  root\n    id["`start\n' +
          Array.from({ length: 1500 }, (_, i) => `      line ${i} content`).join('\n'),
      ];

      for (const payload of payloads) {
        const rawLines = payload.split('\n');
        const t0 = performance.now();
        const structure = scanMindmapStructure(rawLines, 0);
        simulatePatchedMindmap(rawLines, 0, rawLines.length, '    fixed');
        buildErrorDiagnostic(new Error('Parse error on line 3'), payload, {
          diagramType: 'mindmap',
        });
        const elapsed = performance.now() - t0;
        expect(structure.lineContexts.length).toBe(rawLines.length);
        expect(elapsed).toBeLessThan(250);
      }
    });

    it('handles prototype-chain node names safely without pollution or crash', async () => {
      const code = [
        'mindmap',
        '  __proto__',
        '    constructor',
        '    prototype',
        '    toString',
        '    hasOwnProperty',
      ].join('\n');
      await expect(mermaidAPI.parse(code)).resolves.toBeTruthy();
      const structure = scanMindmapStructure(code.split('\n'), 0);
      expect(structure.valid).toBe(true);
      expect(structure.nodes.map((n) => n.id)).toEqual([
        '__proto__',
        'constructor',
        'prototype',
        'toString',
        'hasOwnProperty',
      ]);
    });
  });
});

const applyLinePatch = (code: string, line: number, replacement: string): string => {
  const lines = code.split('\n');
  lines[line - 1] = replacement;
  return lines.join('\n');
};

describe('PR #2K-2: mindmap common mistakes & zero-FP CJK full-width diagnostics', () => {
  describe('4 flagship Port 16473 comparison cases (compare-29..32) with live round-trip Try', () => {
    it('Case 29: MINDMAP_MULTIPLE_ROOTS across frontmatter & comment preserves 4-space indent', async () => {
      const code = [
        '---',
        'title: Product Roadmap',
        'config:',
        '  mindmap:',
        '    colorBy: depth',
        '---',
        'mindmap',
        '  root((Roadmap))',
        '    Q1 Launch',
        '  %% Accidental root-level branch',
        '  Q2 Expansion',
        '      Mobile App',
      ].join('\n');

      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('MINDMAP_MULTIPLE_ROOTS');
      expect(diagnostic.line).toBe(11);
      expect(diagnostic.column).toBe(3);
      expect(diagnostic.visualColumn).toBe(3);
      expect(diagnostic.suggestion).toBe('    Q2 Expansion');
      await expect(
        mermaidAPI.parse(applyLinePatch(code, diagnostic.line, diagnostic.suggestion!))
      ).resolves.toBeTruthy();
    });

    it('Case 30: MINDMAP_UNQUOTED_SPECIAL_CHARS for inline parentheses preserves indent', async () => {
      const code = [
        'mindmap',
        '  root((Backend))',
        '    Auth Service',
        '    API (REST) Gateway',
        '    Database',
      ].join('\n');

      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('MINDMAP_UNQUOTED_SPECIAL_CHARS');
      expect(diagnostic.line).toBe(4);
      expect(diagnostic.column).toBe(9);
      expect(diagnostic.visualColumn).toBe(9);
      expect(diagnostic.suggestion).toBe('    ["API (REST) Gateway"]');
      await expect(
        mermaidAPI.parse(applyLinePatch(code, diagnostic.line, diagnostic.suggestion!))
      ).resolves.toBeTruthy();
    });

    it('Case 31: MINDMAP_UNCLOSED_SHAPE blames exact opening bracket line instead of next node', async () => {
      const code = [
        'mindmap',
        '  root((System))',
        '    Frontend[React App',
        '    Backend(Node.js)',
        '    Infra',
      ].join('\n');

      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('MINDMAP_UNCLOSED_SHAPE');
      expect(diagnostic.line).toBe(3);
      expect(diagnostic.column).toBe(13);
      expect(diagnostic.visualColumn).toBe(13);
      expect(diagnostic.suggestion).toBe('    Frontend[React App]');
      await expect(
        mermaidAPI.parse(applyLinePatch(code, diagnostic.line, diagnostic.suggestion!))
      ).resolves.toBeTruthy();
    });

    it('Case 32: FULLWIDTH_PUNCTUATION preserves valid Chinese inner parens and visual caret alignment', async () => {
      const code = [
        'mindmap',
        '  root((产品规划))',
        '    phase1[目标（第一期）】',
        '    phase2(用户增长)',
      ].join('\n');

      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diagnostic.line).toBe(3);
      expect(diagnostic.column).toBe(19);
      expect(diagnostic.visualColumn).toBe(26);
      expect(diagnostic.suggestion).toBe('    phase1[目标（第一期）]');
      await expect(
        mermaidAPI.parse(applyLinePatch(code, diagnostic.line, diagnostic.suggestion!))
      ).resolves.toBeTruthy();
    });
  });

  describe('Step 5 domain errors (MINDMAP_MULTIPLE_ROOTS sub-cases & MINDMAP_DECORATION_BEFORE_ROOT)', () => {
    it('diagnoses header trailing root (`mindmap LR\\nroot`, `mindmap:\\nroot`, `mindmap-beta\\nroot`)', async () => {
      for (const code of ['mindmap LR\nroot', 'mindmap:\nroot', 'mindmap-beta\nroot']) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code).toBe('MINDMAP_MULTIPLE_ROOTS');
        expect(diagnostic.line).toBe(1);
        expect(diagnostic.suggestion).toBe('mindmap');
        await expect(
          mermaidAPI.parse(applyLinePatch(code, diagnostic.line, diagnostic.suggestion!))
        ).resolves.toBeTruthy();
      }
    });

    it('diagnoses unsupported title / accTitle / style / classDef without creating bogus node suggestions', async () => {
      const titleCode = 'mindmap\n  title My Roadmap\n  root';
      const { diagnostic: dTitle } = await parseAndCaptureError(titleCode);
      expect(dTitle.code).toBe('MINDMAP_MULTIPLE_ROOTS');
      expect(dTitle.line).toBe(2);
      expect(dTitle.suggestion).toBeUndefined();
      expect(dTitle.hint).toMatch(/frontmatter/i);

      const accCode = 'mindmap\n  accTitle: My Title\n  root';
      const { diagnostic: dAcc } = await parseAndCaptureError(accCode);
      expect(dAcc.code).toBe('MINDMAP_MULTIPLE_ROOTS');
      expect(dAcc.line).toBe(2);
      expect(dAcc.suggestion).toBeUndefined();

      const styleCode = 'mindmap\n  root\n  style root fill:#f9f';
      const { diagnostic: dStyle } = await parseAndCaptureError(styleCode);
      expect(dStyle.code).toBe('MINDMAP_MULTIPLE_ROOTS');
      expect(dStyle.line).toBe(3);
      expect(dStyle.suggestion).toBeUndefined();
      expect(dStyle.hint).toMatch(/:::className/);

      const classDefCode = 'mindmap\n  root\n  classDef hot fill:#f00';
      const { diagnostic: dClassDef } = await parseAndCaptureError(classDefCode);
      expect(dClassDef.code).toBe('MINDMAP_MULTIPLE_ROOTS');
      expect(dClassDef.line).toBe(3);
      expect(dClassDef.suggestion).toBeUndefined();

      // Normal capitalized English headings must NOT be mistaken for Mermaid style/class/title directives
      for (const heading of ['Style Guide', 'Class Notes', 'Title Slide']) {
        const proseCode = `mindmap\n  root\n  ${heading}`;
        const { diagnostic: dProse } = await parseAndCaptureError(proseCode);
        expect(dProse.code).toBe('MINDMAP_MULTIPLE_ROOTS');
        expect(dProse.line).toBe(3);
        expect(dProse.suggestion).toBe(`    ${heading}`);
        await expect(
          mermaidAPI.parse(applyLinePatch(proseCode, dProse.line, dProse.suggestion!))
        ).resolves.toBeTruthy();
      }
    });

    it('diagnoses U+3000 full-width space and mixed-tab indentation with round-trip Try', async () => {
      const fwSpace = 'mindmap\n  root\n\u3000\u3000child';
      const { diagnostic: d1 } = await parseAndCaptureError(fwSpace);
      expect(d1.code).toBe('MINDMAP_MULTIPLE_ROOTS');
      expect(d1.line).toBe(3);
      expect(d1.column).toBe(3);
      expect(d1.suggestion).toBe('    child');
      await expect(
        mermaidAPI.parse(applyLinePatch(fwSpace, d1.line, d1.suggestion!))
      ).resolves.toBeTruthy();

      const tabIndent = 'mindmap\n  root\n\tchild';
      const { diagnostic: d2 } = await parseAndCaptureError(tabIndent);
      expect(d2.code).toBe('MINDMAP_MULTIPLE_ROOTS');
      expect(d2.line).toBe(3);
      expect(d2.column).toBe(2);
      expect(d2.suggestion).toBe('    child');
      await expect(
        mermaidAPI.parse(applyLinePatch(tabIndent, d2.line, d2.suggestion!))
      ).resolves.toBeTruthy();
    });

    it('suppresses Try when a second root violation still exists later in the diagram', async () => {
      const code = 'mindmap\n  root\n  secondRoot\n  thirdRoot';
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('MINDMAP_MULTIPLE_ROOTS');
      expect(diagnostic.line).toBe(3);
      expect(diagnostic.suggestion).toBeUndefined();
    });

    it('diagnoses MINDMAP_DECORATION_BEFORE_ROOT for ::icon(...) and :::class', async () => {
      const { diagnostic: dIcon } = await parseAndCaptureError(
        'mindmap\n  ::icon(fa fa-book)\n  root'
      );
      expect(dIcon.code).toBe('MINDMAP_DECORATION_BEFORE_ROOT');
      expect(dIcon.line).toBe(2);
      expect(dIcon.column).toBe(3);
      expect(dIcon.suggestion).toBeUndefined();

      const { diagnostic: dClass } = await parseAndCaptureError('mindmap\n  :::hot\n  root');
      expect(dClass.code).toBe('MINDMAP_DECORATION_BEFORE_ROOT');
      expect(dClass.line).toBe(2);
      expect(dClass.column).toBe(3);
      expect(dClass.suggestion).toBeUndefined();
    });
  });

  describe('Step 7 syntax detectors (P0-P5)', () => {
    it('P0: MINDMAP_HEADER_SYNTAX for invalid header keywords, trailing whitespace, blank line after header & empty mindmap', async () => {
      for (const badHeader of [
        'mindmaps\n  root',
        'mindmapDiagram\n  root',
        'mindmap_v2\n  root',
        'mindmapLR\n  root',
      ]) {
        const { diagnostic } = await parseAndCaptureError(badHeader);
        expect(diagnostic.code).toBe('MINDMAP_HEADER_SYNTAX');
        expect(diagnostic.line).toBe(1);
        expect(diagnostic.column).toBe(1);
        expect(diagnostic.suggestion).toBe('mindmap');
        await expect(
          mermaidAPI.parse(applyLinePatch(badHeader, diagnostic.line, diagnostic.suggestion!))
        ).resolves.toBeTruthy();
      }

      const trailSpace = 'mindmap   \n  root';
      const { diagnostic: d1 } = await parseAndCaptureError(trailSpace);
      expect(d1.code).toBe('MINDMAP_HEADER_SYNTAX');
      expect(d1.line).toBe(1);
      expect(d1.column).toBe(8);
      expect(d1.suggestion).toBe('mindmap');
      await expect(
        mermaidAPI.parse(applyLinePatch(trailSpace, d1.line, d1.suggestion!))
      ).resolves.toBeTruthy();

      const blankAfter = 'mindmap\n\n  root';
      const { diagnostic: d2 } = await parseAndCaptureError(blankAfter);
      expect(d2.code).toBe('MINDMAP_HEADER_SYNTAX');
      expect(d2.line).toBe(2);
      expect(d2.suggestion).toBeUndefined();

      const commentBlank = 'mindmap\n  %% intro\n\n  root';
      const { diagnostic: d3 } = await parseAndCaptureError(commentBlank);
      expect(d3.code).toBe('MINDMAP_HEADER_SYNTAX');
      expect(d3.line).toBe(3);
      expect(d3.suggestion).toBeUndefined();

      const empty = 'mindmap';
      const { diagnostic: d4 } = await parseAndCaptureError(empty);
      expect(d4.code).toBe('MINDMAP_HEADER_SYNTAX');
      expect(d4.line).toBe(1);
      expect(d4.suggestion).toBeUndefined();
    });

    it('P1: MINDMAP_UNCLOSED_SHAPE for quotes before closer, single } on hexagon, EOF & balanced CJK', async () => {
      const unclosedQuote = 'mindmap\n  root\n    a["unclosed]';
      const { diagnostic: d1 } = await parseAndCaptureError(unclosedQuote);
      expect(d1.code).toBe('MINDMAP_UNCLOSED_SHAPE');
      expect(d1.line).toBe(3);
      expect(d1.suggestion).toBe('    a["unclosed"]');
      await expect(
        mermaidAPI.parse(applyLinePatch(unclosedQuote, d1.line, d1.suggestion!))
      ).resolves.toBeTruthy();

      const unclosedQuoteComment = 'mindmap\n  root\n    a["unclosed] %% note';
      const { diagnostic: d1c } = await parseAndCaptureError(unclosedQuoteComment);
      expect(d1c.code).toBe('MINDMAP_UNCLOSED_SHAPE');
      expect(d1c.line).toBe(3);
      expect(d1c.suggestion).toBe('    a["unclosed"] %% note');
      await expect(
        mermaidAPI.parse(applyLinePatch(unclosedQuoteComment, d1c.line, d1c.suggestion!))
      ).resolves.toBeTruthy();

      const singleHex = 'mindmap\n  root\n    a{{HexLabel}';
      const { diagnostic: d2 } = await parseAndCaptureError(singleHex);
      expect(d2.code).toBe('MINDMAP_UNCLOSED_SHAPE');
      expect(d2.line).toBe(3);
      expect(d2.suggestion).toBe('    a{{HexLabel}}');
      await expect(
        mermaidAPI.parse(applyLinePatch(singleHex, d2.line, d2.suggestion!))
      ).resolves.toBeTruthy();

      const unclosedIcon = 'mindmap\n  root\n  ::icon(fa fa-book';
      const { diagnostic: d3 } = await parseAndCaptureError(unclosedIcon);
      expect(d3.code).toBe('MINDMAP_UNCLOSED_SHAPE');
      expect(d3.line).toBe(3);
      expect(d3.suggestion).toBe('  ::icon(fa fa-book)');
      await expect(
        mermaidAPI.parse(applyLinePatch(unclosedIcon, d3.line, d3.suggestion!))
      ).resolves.toBeTruthy();

      // Balanced Chinese inner parens MUST NOT be destroyed by CJK scanner
      const balancedCjk = 'mindmap\n  root\n    phase1(目标（第一期）\n    phase2(OK)';
      const { diagnostic: d4 } = await parseAndCaptureError(balancedCjk);
      expect(d4.code).toBe('MINDMAP_UNCLOSED_SHAPE');
      expect(d4.line).toBe(3);
      expect(d4.suggestion).toBe('    phase1(目标（第一期）)');
      await expect(
        mermaidAPI.parse(applyLinePatch(balancedCjk, d4.line, d4.suggestion!))
      ).resolves.toBeTruthy();
    });

    it('P2: MINDMAP_INLINE_DECORATION for inline :::/::icon, empty ::: & trailing text after ::icon', async () => {
      const inlineClass = 'mindmap\n  root\n    a[Label]:::hot';
      const { diagnostic: d1 } = await parseAndCaptureError(inlineClass);
      expect(d1.code).toBe('MINDMAP_INLINE_DECORATION');
      expect(d1.line).toBe(3);
      expect(d1.column).toBe(13);
      expect(d1.suggestion).toBeUndefined();

      const inlineIcon = 'mindmap\n  root\n    a[Label] ::icon(fa fa-star)';
      const { diagnostic: d2 } = await parseAndCaptureError(inlineIcon);
      expect(d2.code).toBe('MINDMAP_INLINE_DECORATION');
      expect(d2.line).toBe(3);
      expect(d2.column).toBe(14);
      expect(d2.suggestion).toBeUndefined();

      const emptyClass = 'mindmap\n  root\n  :::\n  child';
      const { diagnostic: d3 } = await parseAndCaptureError(emptyClass);
      expect(d3.code).toBe('MINDMAP_INLINE_DECORATION');
      expect(d3.line).toBe(3);
      expect(d3.column).toBe(3);

      const trailingIcon = 'mindmap\n  root\n  ::icon(fa fa-book) extra';
      const { diagnostic: d4 } = await parseAndCaptureError(trailingIcon);
      expect(d4.code).toBe('MINDMAP_INLINE_DECORATION');
      expect(d4.line).toBe(3);
      expect(d4.column).toBe(22);
    });

    it('P3: MINDMAP_UNQUOTED_SPECIAL_CHARS across braces, compound shapes, edges, lists & nested parens', async () => {
      const roundTripCases: { code: string; line: number; expectedTry: string }[] = [
        { code: 'mindmap\n  root\n    d{Decision}', line: 3, expectedTry: '    d{{Decision}}' },
        {
          code: 'mindmap\n  root\n    Config {prod}',
          line: 3,
          expectedTry: '    ["Config {prod}"]',
        },
        {
          code: 'mindmap\n  root\n    a[Config {prod}]',
          line: 3,
          expectedTry: '    a["Config {prod}"]',
        },
        {
          code: 'mindmap\n  root\n    a(Config {prod})',
          line: 3,
          expectedTry: '    a("Config {prod}")',
        },
        {
          code: 'mindmap\n  root\n    a{{Config {prod}}}',
          line: 3,
          expectedTry: '    a{{"Config {prod}"}}',
        },
        { code: 'mindmap\n  root\n    a[foo}}bar]', line: 3, expectedTry: '    a["foo}}bar"]' },
        { code: 'mindmap\n  root\n    step([Start])', line: 3, expectedTry: '    step(Start)' },
        { code: 'mindmap\n  root\n    step[[Sub]]', line: 3, expectedTry: '    step[Sub]' },
        { code: 'mindmap\n  root\n    step[(DB)]', line: 3, expectedTry: '    step[DB]' },
        {
          code: 'mindmap\n  root\n    step(((Double)))',
          line: 3,
          expectedTry: '    step((Double))',
        },
        {
          code: 'mindmap\n  root\n    1) First item',
          line: 3,
          expectedTry: '    ["1) First item"]',
        },
        {
          code: 'mindmap\n  root\n    id(Outer (Inner))',
          line: 3,
          expectedTry: '    id("Outer (Inner)")',
        },
        {
          code: 'mindmap\n  root\n    id[A -) B]',
          line: 3,
          expectedTry: '    id["A -) B"]',
        },
        { code: 'mindmap\n  root\n    a["hi" ]', line: 3, expectedTry: '    a["hi"]' },
      ];

      for (const tc of roundTripCases) {
        const { diagnostic } = await parseAndCaptureError(tc.code);
        expect(diagnostic.code, `code mismatch for ${tc.code}`).toBe(
          'MINDMAP_UNQUOTED_SPECIAL_CHARS'
        );
        expect(diagnostic.line, `line mismatch for ${tc.code}`).toBe(tc.line);
        expect(diagnostic.suggestion, `suggestion mismatch for ${tc.code}`).toBe(tc.expectedTry);
        await expect(
          mermaidAPI.parse(applyLinePatch(tc.code, diagnostic.line, diagnostic.suggestion!)),
          `round-trip failed for ${tc.code} -> ${diagnostic.suggestion}`
        ).resolves.toBeTruthy();
      }

      // Multi-item numbered list blames line 3 (`1)`), suppresses broken Try
      const multiList = 'mindmap\n  root\n    1) First\n    2) Second';
      const { diagnostic: dMulti } = await parseAndCaptureError(multiList);
      expect(dMulti.code).toBe('MINDMAP_UNQUOTED_SPECIAL_CHARS');
      expect(dMulti.line).toBe(3);
      expect(dMulti.column).toBe(6);
      expect(dMulti.suggestion).toBeUndefined();

      // Flowchart arrow after shaped node
      const arrowCode = 'mindmap\n  root\n    A[Start] --> B[End]';
      const { diagnostic: dArrow } = await parseAndCaptureError(arrowCode);
      expect(dArrow.code).toBe('MINDMAP_UNQUOTED_SPECIAL_CHARS');
      expect(dArrow.line).toBe(3);
      expect(dArrow.column).toBe(14);
      expect(dArrow.suggestion).toBeUndefined();

      // Lone backtick in markdown quote
      const badMd = 'mindmap\n  root\n    a["`bad `tick`"]';
      const { diagnostic: dMd } = await parseAndCaptureError(badMd);
      expect(dMd.code).toBe('MINDMAP_UNQUOTED_SPECIAL_CHARS');
      expect(dMd.line).toBe(3);
      expect(dMd.suggestion).toBeUndefined();
    });

    it('P4: MINDMAP_EMPTY_SHAPE for named & bare empty shapes', async () => {
      const namedEmpty = 'mindmap\n  root\n    child[]';
      const { diagnostic: d1 } = await parseAndCaptureError(namedEmpty);
      expect(d1.code).toBe('MINDMAP_EMPTY_SHAPE');
      expect(d1.line).toBe(3);
      expect(d1.column).toBe(10);
      expect(d1.suggestion).toBe('    child');
      await expect(
        mermaidAPI.parse(applyLinePatch(namedEmpty, d1.line, d1.suggestion!))
      ).resolves.toBeTruthy();

      const emptyQuote = 'mindmap\n  root\n    child[""]';
      const { diagnostic: d2 } = await parseAndCaptureError(emptyQuote);
      expect(d2.code).toBe('MINDMAP_EMPTY_SHAPE');
      expect(d2.suggestion).toBe('    child');

      const bareEmpty = 'mindmap\n  root\n    []';
      const { diagnostic: d3 } = await parseAndCaptureError(bareEmpty);
      expect(d3.code).toBe('MINDMAP_EMPTY_SHAPE');
      expect(d3.suggestion).toBeUndefined();

      // Preceding valid shaped node must NOT be hijacked by P3 before P4/P5
      const afterShapedRoot = 'mindmap\n  root((Core))\n    child[]';
      const { diagnostic: d4 } = await parseAndCaptureError(afterShapedRoot);
      expect(d4.code).toBe('MINDMAP_EMPTY_SHAPE');
      expect(d4.line).toBe(3);
      expect(d4.suggestion).toBe('    child');

      const afterValidSibling = 'mindmap\n  root((Core))\n    child1[Valid]\n    child2[]';
      const { diagnostic: d5 } = await parseAndCaptureError(afterValidSibling);
      expect(d5.code).toBe('MINDMAP_EMPTY_SHAPE');
      expect(d5.line).toBe(4);
      expect(d5.suggestion).toBe('    child2');

      // Valid line containing `` "`test`” `` inside unquoted shape must NOT trigger CJK Rule 8 FP
      const validMdInsideShape = 'mindmap\n  root\n    a[code "`test`”]\n    child[]';
      const { diagnostic: d6 } = await parseAndCaptureError(validMdInsideShape);
      expect(d6.code).toBe('MINDMAP_EMPTY_SHAPE');
      expect(d6.line).toBe(4);
      expect(d6.suggestion).toBe('    child');
    });

    it('P5: MINDMAP_RESERVED_KEYWORD for body lines starting with case-insensitive mindmap', async () => {
      const plainKwAfterShapedRoot = 'mindmap\n  root((Core))\n    Mindmap Tools';
      const { diagnostic: d0 } = await parseAndCaptureError(plainKwAfterShapedRoot);
      expect(d0.code).toBe('MINDMAP_RESERVED_KEYWORD');
      expect(d0.line).toBe(3);
      expect(d0.column).toBe(5);
      expect(d0.suggestion).toBe('    ["Mindmap Tools"]');
      await expect(
        mermaidAPI.parse(applyLinePatch(plainKwAfterShapedRoot, d0.line, d0.suggestion!))
      ).resolves.toBeTruthy();

      const plainKw = 'mindmap\n  root\n    Mindmap Tools';
      const { diagnostic: d1 } = await parseAndCaptureError(plainKw);
      expect(d1.code).toBe('MINDMAP_RESERVED_KEYWORD');
      expect(d1.line).toBe(3);
      expect(d1.column).toBe(5);
      expect(d1.suggestion).toBe('    ["Mindmap Tools"]');
      await expect(
        mermaidAPI.parse(applyLinePatch(plainKw, d1.line, d1.suggestion!))
      ).resolves.toBeTruthy();

      const shapedKw = 'mindmap\n  root\n    mindmap((Core))';
      const { diagnostic: d2 } = await parseAndCaptureError(shapedKw);
      expect(d2.code).toBe('MINDMAP_RESERVED_KEYWORD');
      expect(d2.line).toBe(3);
      expect(d2.column).toBe(5);
      expect(d2.suggestion).toBe('    ((Core))');
      await expect(
        mermaidAPI.parse(applyLinePatch(shapedKw, d2.line, d2.suggestion!))
      ).resolves.toBeTruthy();

      const spacedKw = 'mindmap\n  root\n    mindmap (Core)';
      const { diagnostic: d3 } = await parseAndCaptureError(spacedKw);
      expect(d3.code).toBe('MINDMAP_RESERVED_KEYWORD');
      expect(d3.suggestion).toBe('    (Core)');
      await expect(
        mermaidAPI.parse(applyLinePatch(spacedKw, d3.line, d3.suggestion!))
      ).resolves.toBeTruthy();
    });
  });

  describe('Zero-FP CJK full-width rules (all 13 error patterns + zero-FP guards)', () => {
    it('fixes all half-width-opener + full-width-closer and full-width-opener + half-width-closer rules with round-trip Try', async () => {
      const cjkCases: { code: string; line: number; expectedTry: string }[] = [
        // Rules 1-9 (half-width opener + full-width closer)
        { code: 'mindmap\n  root\n    p1(目标）', line: 3, expectedTry: '    p1(目标)' },
        {
          code: 'mindmap\n  root\n    p1(目标（第一期））',
          line: 3,
          expectedTry: '    p1(目标（第一期）)',
        },
        { code: 'mindmap\n  root\n    p1((目标））', line: 3, expectedTry: '    p1((目标))' },
        { code: 'mindmap\n  root\n    p1[目标】', line: 3, expectedTry: '    p1[目标]' },
        { code: 'mindmap\n  root\n    p1[目标］', line: 3, expectedTry: '    p1[目标]' },
        { code: 'mindmap\n  root\n    p1{{目标｝｝', line: 3, expectedTry: '    p1{{目标}}' },
        { code: 'mindmap\n  root\n    p1)云朵（', line: 3, expectedTry: '    p1)云朵(' },
        { code: 'mindmap\n  root\n    p1))爆炸（（', line: 3, expectedTry: '    p1))爆炸((' },
        { code: 'mindmap\n  root\n    p1["目标”]', line: 3, expectedTry: '    p1["目标"]' },
        { code: 'mindmap\n  root\n    p1["`目标`”]', line: 3, expectedTry: '    p1["`目标`"]' },
        {
          code: 'mindmap\n  root\n  ::icon(fa fa-book）',
          line: 3,
          expectedTry: '  ::icon(fa fa-book)',
        },
        // Rules 10-13 (full-width opener + half-width closer)
        { code: 'mindmap\n  root\n    p1（目标)', line: 3, expectedTry: '    p1(目标)' },
        {
          code: 'mindmap\n  root\n  ::icon（fa fa-book)',
          line: 3,
          expectedTry: '  ::icon(fa fa-book)',
        },
        { code: 'mindmap\n  root\n    p1（（目标))', line: 3, expectedTry: '    p1((目标))' },
        { code: 'mindmap\n  root\n    p1｛｛目标}}', line: 3, expectedTry: '    p1{{目标}}' },
        { code: 'mindmap\n  root\n    p1｛目标}', line: 3, expectedTry: '    p1{{目标}}' },
        // Red-team P1-3: mixed half/full-width double closers (`((...)）`, `{{...}｝`, `))...(（`)
        { code: 'mindmap\n  root\n    a((中文)）', line: 3, expectedTry: '    a((中文))' },
        { code: 'mindmap\n  root\n    a{{中文}｝', line: 3, expectedTry: '    a{{中文}}' },
        { code: 'mindmap\n  root\n    a))bang(（', line: 3, expectedTry: '    a))bang((' },
      ];

      for (const tc of cjkCases) {
        const { diagnostic } = await parseAndCaptureError(tc.code);
        expect(diagnostic.code, `expected FULLWIDTH_PUNCTUATION for:\n${tc.code}`).toBe(
          'FULLWIDTH_PUNCTUATION'
        );
        expect(diagnostic.line).toBe(tc.line);
        expect(diagnostic.suggestion).toBe(tc.expectedTry);
        await expect(
          mermaidAPI.parse(applyLinePatch(tc.code, diagnostic.line, diagnostic.suggestion!)),
          `round-trip failed for:\n${tc.code} -> ${diagnostic.suggestion}`
        ).resolves.toBeTruthy();
      }
    });

    it('preserves leading inline directives in Try suggestions and avoids backslash-quote false positives', async () => {
      const inlineDir = 'mindmap\n  root\n    %%{init: {}}%% a[broken(label)]';
      const { diagnostic: dDir } = await parseAndCaptureError(inlineDir);
      expect(dDir.code).toBe('MINDMAP_UNQUOTED_SPECIAL_CHARS');
      expect(dDir.line).toBe(3);
      expect(dDir.column).toBe(28);
      expect(dDir.suggestion).toBe('    %%{init: {}}%% a["broken(label)"]');
      await expect(
        mermaidAPI.parse(applyLinePatch(inlineDir, dDir.line, dDir.suggestion!))
      ).resolves.toBeTruthy();

      // Valid label ending in `\` cleanly closed by `"]` followed by trailing `extra` must NOT blame `\"` escaping
      const trailingAfterBackslash = 'mindmap\n  root\n    a["folder C:\\"] extra';
      const { diagnostic: dBs } = await parseAndCaptureError(trailingAfterBackslash);
      expect(dBs.hint ?? '').not.toContain('escaping');
    });

    it('never produces CJK false positives on valid Chinese text in multi-root or multi-line error diagrams', async () => {
      // Previously hijacked by generic full-width scanner!
      const cjkMultiRoot = 'mindmap\n  核心主题（2026）\n  第二个根节点';
      const { diagnostic: d1 } = await parseAndCaptureError(cjkMultiRoot);
      expect(d1.code).toBe('MINDMAP_MULTIPLE_ROOTS');
      expect(d1.line).toBe(3);
      expect(d1.suggestion).toBe('    第二个根节点');
      await expect(
        mermaidAPI.parse(applyLinePatch(cjkMultiRoot, d1.line, d1.suggestion!))
      ).resolves.toBeTruthy();

      // Multi-line valid Chinese shape followed by a diamond error on line 5 must NOT blame line 3 `】`
      const multilineValidCjk = 'mindmap\n  root\n    a[目标】\n      继续内容]\n    d{Bad}';
      const { diagnostic: d2 } = await parseAndCaptureError(multilineValidCjk);
      expect(d2.code).toBe('MINDMAP_UNQUOTED_SPECIAL_CHARS');
      expect(d2.line).toBe(5);
      expect(d2.suggestion).toBe('    d{{Bad}}');

      // Distant CJK full-width closer (>2 lines before the line where Jison failed)
      const distantCjk = [
        'mindmap',
        '  root((核心))',
        '    phase1[目标（第一期）】',
        '    plain line 1',
        '    plain line 2',
        '    phase2(用户增长)',
      ].join('\n');
      const { diagnostic: d3 } = await parseAndCaptureError(distantCjk);
      expect(d3.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(d3.line).toBe(3);
      expect(d3.suggestion).toBe('    phase1[目标（第一期）]');
    });
  });

  describe('PR #2K-2 O(N) 50KB adversarial performance probes across all detectors', () => {
    it('completes full buildErrorDiagnostic in under 250ms on 50KB adversarial inputs', () => {
      const payloads = [
        `mindmap\n  root\n    ${'（'.repeat(12_000)})`,
        `mindmap\n  root\n    a[${'x'.repeat(25_000)}(${'y'.repeat(25_000)}]`,
        `mindmap\n  root\n    ${'a'.repeat(50_000)}[start`,
        `mindmap\n  root\n    ${' '.repeat(45_000)}d{Decision}`,
      ];
      for (const payload of payloads) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error('Parse error on line 3'), payload, {
          diagramType: 'mindmap',
        });
        expect(diag.line).toBeGreaterThanOrEqual(1);
        expect(performance.now() - t0).toBeLessThan(250);
      }
    });
  });
});
