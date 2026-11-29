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
