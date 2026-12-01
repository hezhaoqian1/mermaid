import { beforeAll, describe, expect, it } from 'vitest';
import { mermaidAPI } from '../mermaidAPI.js';
import {
  buildErrorDiagnostic,
  isTreemapDiagram,
  scanTreemapStructure,
  type DiagnosticError,
} from '../errorDiagnostics.js';

const captureParseError = async (code: string): Promise<DiagnosticError> => {
  try {
    await mermaidAPI.parse(code);
  } catch (err) {
    return err as DiagnosticError;
  }
  throw new Error(`Expected parse error for input:\n${code}`);
};

const applySuggestionAndParse = async (
  code: string,
  lineNum: number,
  suggestion: string
): Promise<void> => {
  const lines = code.replace(/\r\n?/g, '\n').split('\n');
  lines[lineNum - 1] = suggestion;
  const fixed = lines.join('\n');
  await expect(
    mermaidAPI.parse(fixed),
    `Fixed diagram should parse cleanly:\n${fixed}`
  ).resolves.toBeTruthy();
};

describe('PR #2Y-1: Treemap (`treemap-beta` / `treemap`) Diagnostics Infrastructure & Structural Foundation', () => {
  beforeAll(() => {
    mermaidAPI.initialize({ startOnLoad: false, securityLevel: 'strict' });
  });

  describe('1. D-011 Verbatim Error Preservation & Additive Diagnostic Contract', () => {
    it('preserves verbatim error.message and leaves error.hash untouched on bare vs YAML frontmatter + comment errors', async () => {
      const bare = 'treemap-beta\n"Operations" %% note\n  "Salaries": 700';
      const errBare = await captureParseError(bare);
      expect(errBare.message).toContain('Parsing failed:');
      expect((errBare as { hash?: unknown }).hash).toBeUndefined();
      expect(errBare.diagnostic).toBeDefined();
      expect(errBare.diagnostic?.code).toBe('TREEMAP_TRAILING_WHITESPACE');
      expect(errBare.diagnostic?.line).toBe(2);
      expect(errBare.diagnostic?.column).toBe(13);

      const withFm = [
        '---',
        'title: Budget',
        '---',
        '%% Q1 summary',
        'treemap-beta',
        '"Operations" %% note',
        '  "Salaries": 700',
      ].join('\n');
      const errFm = await captureParseError(withFm);
      expect(errFm.message).toContain('Parsing failed:');
      expect((errFm as { hash?: unknown }).hash).toBeUndefined();
      expect(errFm.diagnostic?.code).toBe('TREEMAP_TRAILING_WHITESPACE');
      expect(errFm.diagnostic?.line).toBe(6);
      expect(errFm.diagnostic?.column).toBe(13);
    });
  });

  describe('2. Header Policy, Aliases, Typos, Full-Width & English Exclusions', () => {
    it('accepts both treemap-beta and bare treemap as valid live headers', async () => {
      for (const code of [
        'treemap-beta\n"Root"\n  "Child": 10',
        'treemap\n"Root"\n  "Child": 10',
      ]) {
        await expect(mermaidAPI.parse(code)).resolves.toBeTruthy();
        const scanned = scanTreemapStructure(code.split('\n'), 0);
        expect(scanned.valid, code).toBe(true);
      }
    });

    it('guards isTreemapDiagram against error type, unrelated diagrams, and English compound words', () => {
      expect(isTreemapDiagram('treemap', 'treemap-beta')).toBe(true);
      expect(isTreemapDiagram('treemap-beta', 'treemap-beta')).toBe(true);
      expect(isTreemapDiagram(undefined, 'treemap')).toBe(true);
      expect(isTreemapDiagram(undefined, 'treemap-beta')).toBe(true);
      expect(isTreemapDiagram(undefined, '%%{init:{}}%% treemap-beta')).toBe(true);

      expect(isTreemapDiagram('error', 'treemap-beta')).toBe(false);
      expect(isTreemapDiagram('flowchart', 'treemap')).toBe(false);
      for (const word of [
        'treemapping',
        'treemapped',
        'treemapper',
        'treemappers',
        'treetop',
        'treeman',
        'freeman',
      ]) {
        expect(isTreemapDiagram('treemap', word), word).toBe(false);
        expect(isTreemapDiagram(undefined, word), word).toBe(false);
      }
    });

    it('never hijacks excluded English words or treeView headers', async () => {
      for (const word of [
        'treemapping',
        'treemapped',
        'treemapper',
        'treetop',
        'treeman',
        'freeman',
      ]) {
        const err = await captureParseError(`${word}\n"Root"`);
        expect(err.diagnostic?.code, word).not.toBe('TREEMAP_HEADER_SYNTAX');
        expect(err.diagnostic?.code, word).not.toBe('UNKNOWN_DIAGRAM_TYPO');
      }

      const treeViewErr = await captureParseError('tree view\n  root');
      expect(treeViewErr.diagnostic?.code).not.toBe('TREEMAP_HEADER_SYNTAX');
    });

    it('diagnoses case mismatch, aliases, spaced headers, typos, trailing punctuation/junk, and full-width headers with live-verified Try:', async () => {
      const cases: { header: string; expectedCode: string; expectedSug: string }[] = [
        {
          header: 'Treemap-beta',
          expectedCode: 'HEADER_CASE_MISMATCH',
          expectedSug: 'treemap-beta',
        },
        { header: 'TREEMAP', expectedCode: 'HEADER_CASE_MISMATCH', expectedSug: 'treemap' },
        {
          header: 'TreeMap-beta',
          expectedCode: 'HEADER_CASE_MISMATCH',
          expectedSug: 'treemap-beta',
        },
        {
          header: 'treemap_beta',
          expectedCode: 'TREEMAP_HEADER_SYNTAX',
          expectedSug: 'treemap-beta',
        },
        {
          header: 'treemapBeta',
          expectedCode: 'TREEMAP_HEADER_SYNTAX',
          expectedSug: 'treemap-beta',
        },
        { header: 'treemapDiagram', expectedCode: 'TREEMAP_HEADER_SYNTAX', expectedSug: 'treemap' },
        { header: 'treemap-chart', expectedCode: 'TREEMAP_HEADER_SYNTAX', expectedSug: 'treemap' },
        { header: 'treemaps', expectedCode: 'TREEMAP_HEADER_SYNTAX', expectedSug: 'treemap' },
        { header: 'tree-map', expectedCode: 'TREEMAP_HEADER_SYNTAX', expectedSug: 'treemap' },
        { header: 'tree map', expectedCode: 'TREEMAP_HEADER_SYNTAX', expectedSug: 'treemap' },
        {
          header: 'tree map beta',
          expectedCode: 'TREEMAP_HEADER_SYNTAX',
          expectedSug: 'treemap-beta',
        },
        {
          header: 'treemap beta',
          expectedCode: 'TREEMAP_HEADER_SYNTAX',
          expectedSug: 'treemap-beta',
        },
        {
          header: 'treemap diagram',
          expectedCode: 'TREEMAP_HEADER_SYNTAX',
          expectedSug: 'treemap',
        },
        {
          header: 'treemap-beta:',
          expectedCode: 'TREEMAP_HEADER_SYNTAX',
          expectedSug: 'treemap-beta',
        },
        { header: 'treemap:', expectedCode: 'TREEMAP_HEADER_SYNTAX', expectedSug: 'treemap' },
        {
          header: 'treemap-beta;',
          expectedCode: 'TREEMAP_HEADER_SYNTAX',
          expectedSug: 'treemap-beta',
        },
        { header: 'treemap;', expectedCode: 'TREEMAP_HEADER_SYNTAX', expectedSug: 'treemap' },
        {
          header: 'treemap-beta1',
          expectedCode: 'TREEMAP_HEADER_SYNTAX',
          expectedSug: 'treemap-beta',
        },
        {
          header: 'treemap-beta direction LR',
          expectedCode: 'TREEMAP_HEADER_SYNTAX',
          expectedSug: 'treemap-beta',
        },
        {
          header: 'tremap-beta',
          expectedCode: 'UNKNOWN_DIAGRAM_TYPO',
          expectedSug: 'treemap-beta',
        },
        { header: 'treempa', expectedCode: 'UNKNOWN_DIAGRAM_TYPO', expectedSug: 'treemap' },
        {
          header: 'ｔｒｅｅｍａｐ－ｂｅｔａ',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedSug: 'treemap-beta',
        },
        {
          header: 'treemap-beta：',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedSug: 'treemap-beta',
        },
        { header: 'treemap；', expectedCode: 'FULLWIDTH_PUNCTUATION', expectedSug: 'treemap' },
        {
          header: 'treemap-beta\u3000',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedSug: 'treemap-beta',
        },
      ];

      for (const tc of cases) {
        const code = `${tc.header}\n"Root"\n  "Leaf": 10`;
        const err = await captureParseError(code);
        expect(err.diagnostic?.code, tc.header).toBe(tc.expectedCode);
        expect(err.diagnostic?.line, tc.header).toBe(1);
        expect(err.diagnostic?.suggestion, tc.header).toBe(tc.expectedSug);
        await applySuggestionAndParse(code, 1, err.diagnostic!.suggestion!);
      }

      // Header with space before comment in alias emits NO space before `%%` so indented child parses!
      const aliasWithComment = 'treemap_beta %% budget\n  "Root"\n    "Leaf": 10';
      const errAliasComment = await captureParseError(aliasWithComment);
      expect(errAliasComment.diagnostic?.code).toBe('TREEMAP_HEADER_SYNTAX');
      expect(errAliasComment.diagnostic?.suggestion).toBe('treemap-beta%% budget');
      await applySuggestionAndParse(aliasWithComment, 1, errAliasComment.diagnostic!.suggestion!);
    });
  });

  describe('3. O(N) Live-Parity scanTreemapStructure (Zero-FP Valid Parity & Lexer Quirks)', () => {
    it('matches live mermaidAPI.parse() on every valid Treemap construct (zero false positives)', async () => {
      const validDiagrams: { name: string; code: string; headerIdx?: number }[] = [
        {
          name: 'basic sections, colon & comma leaves, formatted numbers, single & double quotes',
          code: [
            'treemap-beta',
            '"Operations"',
            '  "Salaries": 700,000',
            "  'Equipment', 200_000",
            '  "DecimalA": .5',
            '  "DecimalB": 5.',
            '  "Zero": 0',
          ].join('\n'),
        },
        {
          name: 'YAML frontmatter, indented full-line comments, ws-only line before comment, inline comment without space',
          code: [
            '---',
            'config:',
            '  treemap:',
            '    valueFormat: "$0,0"',
            '---',
            '%% top comment',
            'treemap-beta%% header comment',
            '  %% indented full-line comment',
            '    ',
            '  %% comment after ws-only blank line',
            '"Operations"%% inline comment no space',
            '  "Salaries": 700',
          ].join('\n'),
          headerIdx: 6,
        },
        {
          name: 'title, accTitle, single-line & multi-line accDescr',
          code: [
            'treemap-beta',
            '  title Budget Breakdown %% inline comment',
            '  accTitle: Q1 Budget',
            '  accDescr {',
            '    Departmental spend',
            '    across divisions',
            '  }',
            '"Root"',
            '  "Leaf": 10',
          ].join('\n'),
        },
        {
          name: 'classDef & ::: selectors including encodeEntities hex-semicolon parity and valid keyword selectors',
          code: [
            'treemap-beta',
            'classDef cls1 fill:#f96,stroke:#333;',
            'classDef cls2 fill:#f96;stroke:#333;',
            '  classDef cls3 fill:red',
            '"Root":::cls1',
            '  "A": 10:::a',
            '  "B": 20:::true',
            '  "C": 30:::false',
            '  "D": 40:::classDef',
            '  "E": 50:::accTitle',
            '  "F": 60:::accDescr',
          ].join('\n'),
        },
        {
          name: 'valid multiline quoted label and same-line rows',
          code: ['treemap-beta', '"Line 1\nLine 2": 10', '"Root" "Child": 20'].join('\n'),
        },
        {
          name: 'valid CJK labels with inner full-width colons, parens, and commas',
          code: [
            'treemap-beta',
            '"技术架构：核心系统"',
            '  "订单与支付（核心）": 320',
            '  "消息队列，缓存": 180',
          ].join('\n'),
        },
        {
          name: 'inline %%{init}%% directive before header',
          code: '%%{init: {"theme": "dark"}}%% treemap-beta\n"Root"\n  "Child": 10',
        },
      ];

      for (const tc of validDiagrams) {
        await expect(mermaidAPI.parse(tc.code), tc.name).resolves.toBeTruthy();
        const lines = tc.code.split('\n');
        const scanned = scanTreemapStructure(lines, tc.headerIdx ?? 0);
        expect(scanned.valid, tc.name).toBe(true);
        expect(scanned.firstError, tc.name).toBeUndefined();
      }
    });

    it('mirrors live Chevrotain rejections (1-char classDef, non-hex mid-line ;, TITLE/TREEMAP_KEYWORD prefix stealing)', async () => {
      const invalidDiagrams: { name: string; code: string }[] = [
        { name: '1-char classDef name', code: 'treemap-beta\nclassDef a fill:red\n"Root":::a' },
        {
          name: 'mid-line semicolon in non-hex classDef',
          code: 'treemap-beta\nclassDef cls1 fill:red;stroke:blue;\n"Root":::cls1',
        },
        { name: ':::title prefix stealing', code: 'treemap-beta\n"Root":::title' },
        { name: ':::title_cls prefix stealing', code: 'treemap-beta\n"Root":::title_cls' },
        { name: ':::treemap_cls prefix stealing', code: 'treemap-beta\n"Root":::treemap_cls' },
        { name: 'space before :::', code: 'treemap-beta\n"Root" :::cls1' },
      ];

      for (const tc of invalidDiagrams) {
        await captureParseError(tc.code);
        const scanned = scanTreemapStructure(tc.code.split('\n'), 0);
        expect(scanned.valid, tc.name).toBe(false);
        expect(scanned.firstError, tc.name).toBeDefined();
      }
    });
  });

  describe('4. P1–P3 Structural Diagnostics (accDescr, Unclosed Strings, Trailing Whitespace / Inline Comments)', () => {
    it('P1: diagnoses TREEMAP_UNCLOSED_ACC_DESCR at exact opening line past YAML frontmatter', async () => {
      const code = [
        '---',
        'title: Budget',
        '---',
        'treemap-beta',
        '  accDescr {',
        '    Unclosed description',
        '"Root"',
      ].join('\n');
      const err = await captureParseError(code);
      expect(err.diagnostic?.code).toBe('TREEMAP_UNCLOSED_ACC_DESCR');
      expect(err.diagnostic?.line).toBe(5);
      expect(err.diagnostic?.column).toBe(3);
    });

    it('P2: diagnoses TREEMAP_UNCLOSED_STRING for EOF unclosed quotes, leaf unclosed quotes, and swallowed multiline strings', async () => {
      // EOF unclosed section quote
      const eofSection = 'treemap-beta\n"Root"\n  "Operations';
      const err1 = await captureParseError(eofSection);
      expect(err1.diagnostic?.code).toBe('TREEMAP_UNCLOSED_STRING');
      expect(err1.diagnostic?.line).toBe(3);
      expect(err1.diagnostic?.column).toBe(3);
      expect(err1.diagnostic?.suggestion).toBe('  "Operations"');
      await applySuggestionAndParse(eofSection, 3, err1.diagnostic!.suggestion!);

      // Leaf missing closing quote right before `: 700` (closes before `:` AND preserves 2-space indent!)
      const leafUnclosed = 'treemap-beta\n"Root"\n  "Salaries: 700';
      const err2 = await captureParseError(leafUnclosed);
      expect(err2.diagnostic?.code).toBe('TREEMAP_UNCLOSED_STRING');
      expect(err2.diagnostic?.line).toBe(3);
      expect(err2.diagnostic?.suggestion).toBe('  "Salaries": 700');
      await applySuggestionAndParse(leafUnclosed, 3, err2.diagnostic!.suggestion!);

      // Swallowed multiline string past YAML frontmatter
      const swallowed = [
        '---',
        'title: Q1',
        '---',
        'treemap-beta',
        '"Operations',
        '    "Salaries": 700000',
        '    "Equipment": 200000',
      ].join('\n');
      const err3 = await captureParseError(swallowed);
      expect(err3.diagnostic?.code).toBe('TREEMAP_UNCLOSED_STRING');
      expect(err3.diagnostic?.line).toBe(5);
      expect(err3.diagnostic?.column).toBe(1);
      expect(err3.diagnostic?.suggestion).toBe('"Operations"');
      await applySuggestionAndParse(swallowed, 5, err3.diagnostic!.suggestion!);
    });

    it('P3: diagnoses TREEMAP_TRAILING_WHITESPACE for inline comments (compare-97), trailing spaces, EOF spaces, blank ws lines, and bare %%', async () => {
      // Flagship compare-97 scenario: space before inline `%%` past YAML frontmatter + comment
      const compare97 = [
        '---',
        'config:',
        '  treemap:',
        '    valueFormat: "$0,0"',
        '---',
        '%% Q1 Department Budget',
        'treemap-beta',
        '"Operations" %% Engineering + Infra',
        '    "Salaries": 700000',
        '    "Equipment": 200000',
      ].join('\n');
      const err97 = await captureParseError(compare97);
      expect(err97.diagnostic?.code).toBe('TREEMAP_TRAILING_WHITESPACE');
      expect(err97.diagnostic?.line).toBe(8);
      expect(err97.diagnostic?.column).toBe(13);
      expect(err97.diagnostic?.suggestion).toBe('"Operations"%% Engineering + Infra');
      await applySuggestionAndParse(compare97, 8, err97.diagnostic!.suggestion!);

      // Trailing spaces before indented child
      const trailingEol = 'treemap-beta\n"Operations"   \n  "Salaries": 700';
      const errEol = await captureParseError(trailingEol);
      expect(errEol.diagnostic?.code).toBe('TREEMAP_TRAILING_WHITESPACE');
      expect(errEol.diagnostic?.line).toBe(2);
      expect(errEol.diagnostic?.column).toBe(13);
      expect(errEol.diagnostic?.suggestion).toBe('"Operations"');
      await applySuggestionAndParse(trailingEol, 2, errEol.diagnostic!.suggestion!);

      // Trailing spaces at EOF on indented leaf (preserves leading 2-space indent!)
      const trailingEof = 'treemap-beta\n"Operations"\n  "Salaries": 700   ';
      const errEof = await captureParseError(trailingEof);
      expect(errEof.diagnostic?.code).toBe('TREEMAP_TRAILING_WHITESPACE');
      expect(errEof.diagnostic?.line).toBe(3);
      expect(errEof.diagnostic?.column).toBe(18);
      expect(errEof.diagnostic?.suggestion).toBe('  "Salaries": 700');
      await applySuggestionAndParse(trailingEof, 3, errEof.diagnostic!.suggestion!);

      // Whitespace-only blank line before indented child
      const blankWsLine = 'treemap-beta\n"Operations"\n    \n  "Salaries": 700';
      const errBlank = await captureParseError(blankWsLine);
      expect(errBlank.diagnostic?.code).toBe('TREEMAP_TRAILING_WHITESPACE');
      expect(errBlank.diagnostic?.line).toBe(3);
      expect(errBlank.diagnostic?.column).toBe(1);
      expect(errBlank.diagnostic?.suggestion).toBeUndefined();

      // Bare empty indented `  %%` comment line before indented child
      const bareComment = 'treemap-beta\n  %%\n  "Root"';
      const errBareComment = await captureParseError(bareComment);
      expect(errBareComment.diagnostic?.code).toBe('TREEMAP_TRAILING_WHITESPACE');
      expect(errBareComment.diagnostic?.line).toBe(2);
      expect(errBareComment.diagnostic?.column).toBe(1);
      expect(errBareComment.diagnostic?.suggestion).toBe('%%');
      await applySuggestionAndParse(bareComment, 2, errBareComment.diagnostic!.suggestion!);

      // Trailing spaces before `title`
      const beforeTitle = 'treemap-beta\n"Root"   \ntitle Budget';
      const errBeforeTitle = await captureParseError(beforeTitle);
      expect(errBeforeTitle.diagnostic?.code).toBe('TREEMAP_TRAILING_WHITESPACE');
      expect(errBeforeTitle.diagnostic?.line).toBe(2);
      expect(errBeforeTitle.diagnostic?.column).toBe(7);
      expect(errBeforeTitle.diagnostic?.suggestion).toBe('"Root"');
      await applySuggestionAndParse(beforeTitle, 2, errBeforeTitle.diagnostic!.suggestion!);
    });
  });

  describe('5. Zero-FP CJK Guard & O(N) Adversarial Performance Probes', () => {
    it('never false-fires generic full-width scanner on valid CJK Treemap labels when a later line fails', async () => {
      const code = [
        'treemap-beta',
        '"技术架构：核心系统"',
        '  "订单与支付（核心）": 320',
        '  "消息队列，缓存": -50',
      ].join('\n');
      const err = await captureParseError(code);
      expect(err.diagnostic?.code).not.toBe('FULLWIDTH_PUNCTUATION');
      expect(err.diagnostic?.line).toBe(4);
    });

    it('survives 40KB adversarial directive / whitespace / row inputs in strictly linear time (< 150ms)', () => {
      const probes: { name: string; input: string }[] = [
        {
          name: 'unclosed %%{ directive flood',
          input: `treemap-beta\n${'%%{init: '.repeat(4_000)}\n"Root"`,
        },
        {
          name: 'large whitespace-only lines',
          input: `treemap-beta\n"Root"\n${'    \n'.repeat(8_000)}  "Child": 10`,
        },
        {
          name: '4,000 valid rows with trailing error',
          input: `treemap-beta\n"Root"\n${'  "Node": 10\n'.repeat(4_000)}  bad`,
        },
      ];
      for (const probe of probes) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error('Parse error on line 2'), probe.input, {
          diagramType: 'treemap',
        });
        const elapsed = performance.now() - t0;
        expect(diag.line, probe.name).toBeGreaterThanOrEqual(1);
        expect(elapsed, `${probe.name} took ${elapsed.toFixed(1)}ms`).toBeLessThan(150);
      }
    });
  });

  describe('6. Round-1 Audit Regressions (ReDoS, Multiline String Non-Hijack, Line-1 Body Preservation, Multi-Directive TRY_FAIL, Grammar Parity & 1:1 HTML Quote Cols)', () => {
    it('P0 #1: unclosed-leaf comma flood (40KB) completes in strictly linear time (< 100ms)', () => {
      const commaFlood = `treemap-beta\n  "${','.repeat(40_000)}!`;
      const altFlood = `treemap-beta\n  "${'1,'.repeat(20_000)}!`;
      for (const input of [commaFlood, altFlood]) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error('Parse error on line 2'), input, {
          diagramType: 'treemap',
        });
        const elapsed = performance.now() - t0;
        expect(diag.code).toBe('TREEMAP_UNCLOSED_STRING');
        expect(diag.line).toBe(2);
        expect(elapsed, `took ${elapsed.toFixed(1)}ms`).toBeLessThan(100);
      }
    });

    it('P0 #2: valid multiline strings are NEVER hijacked by TREEMAP_UNCLOSED_STRING on closing-line errors', async () => {
      const trailingWsAfterMulti = 'treemap-beta\n"Line 1\n"   \n  "Child": 10';
      const err1 = await captureParseError(trailingWsAfterMulti);
      expect(err1.diagnostic?.code).toBe('TREEMAP_TRAILING_WHITESPACE');
      expect(err1.diagnostic?.line).toBe(3);

      const inlineCommentAfterMulti = 'treemap-beta\n"Line 1\n" %% note\n  "Child": 10';
      const err2 = await captureParseError(inlineCommentAfterMulti);
      expect(err2.diagnostic?.code).toBe('TREEMAP_TRAILING_WHITESPACE');
      expect(err2.diagnostic?.line).toBe(3);

      const badValAfterMulti = 'treemap-beta\n"Line 1\n" : bad\n  "Child": 10';
      const err3 = await captureParseError(badValAfterMulti);
      expect(err3.diagnostic?.code).not.toBe('TREEMAP_UNCLOSED_STRING');

      const badSelAfterMulti = 'treemap-beta\n"Line 1\n" :::1bad\n  "Child": 10';
      const err4 = await captureParseError(badSelAfterMulti);
      expect(err4.diagnostic?.code).not.toBe('TREEMAP_UNCLOSED_STRING');
    });

    it('P0 #3: line-1 body items after header are NEVER wiped out or misclassified as TREEMAP_HEADER_SYNTAX', async () => {
      for (const code of [
        'treemap-beta "Root" LR',
        'treemap-beta "Root" ;',
        'treemap-beta "Root" ：',
        'treemap-beta "Root" :::cls',
      ]) {
        const err = await captureParseError(code);
        expect(err.diagnostic?.code, code).not.toBe('TREEMAP_HEADER_SYNTAX');
        expect(err.diagnostic?.suggestion, code).not.toBe('treemap-beta');
      }
    });

    it('P0 #4: multi-directive headers with inter-directive spaces never emit TRY_FAIL suggestions', async () => {
      for (const code of [
        'Treemap %%{init:{}}%%   %%{init:{}}%%\n  "Root"',
        'Treemap %%{init:{}}%%   %%{init:{}}%%',
        'ｔｒｅｅｍａｐ-beta %%{init:{}}%%   %%{init:{}}%%\n  "A"',
      ]) {
        const err = await captureParseError(code);
        expect(err.diagnostic?.suggestion, code).toBeUndefined();
      }
    });

    it('P1 #5: live grammar parity for :::\\ncls, glued header keywords, and multiline classDef semicolons', async () => {
      // 5a: `:::` followed by newline or `%%` comment before ID2
      for (const valid of [
        'treemap\n"A":::\ncls',
        'treemap\n"A":::%%note\ncls',
        // 5b: header glued directly to valid keywords
        'treemapclassDef aa fill:red\n"A"',
        'treemaptitle Foo\n"A"',
        'treemapaccTitle: Foo\n"A"',
        'treemapaccDescr: Foo\n"A"',
        'treemap-betaclassDef aa fill:red\n"A"',
      ]) {
        await expect(mermaidAPI.parse(valid), valid).resolves.toBeTruthy();
        expect(scanTreemapStructure(valid.split('\n'), 0).valid, valid).toBe(true);
      }

      // Glued valid header + error on line 3 MUST report line 3, NOT false TREEMAP_HEADER_SYNTAX on line 1
      const gluedWithBodyErr = 'treemaptitle Foo\n"A": 10\nbad';
      const errGlued = await captureParseError(gluedWithBodyErr);
      expect(errGlued.diagnostic?.code).not.toBe('TREEMAP_HEADER_SYNTAX');
      expect(errGlued.diagnostic?.line).toBe(3);

      // 5c: multiline `classDef` does NOT strip trailing `;` across newlines
      for (const invalid of [
        'treemap\nclassDef cls1\nfill:#f96,stroke:red;   \n  "A"',
        'treemap\nclassDef\ncls1 fill:#f96,stroke:red;   \n  "A"',
      ]) {
        await captureParseError(invalid);
        expect(scanTreemapStructure(invalid.split('\n'), 0).valid, invalid).toBe(false);
      }
    });

    it('P1 #6 & Polish: exact 1:1 raw column past HTML attribute containing single quote and tailored empty-comment hint', async () => {
      const htmlAttrQuote = 'treemap-beta\naccDescr { <a title="Bob\'s"> } %% note\n  "Child": 10';
      const errHtml = await captureParseError(htmlAttrQuote);
      expect(errHtml.diagnostic?.code).toBe('TREEMAP_TRAILING_WHITESPACE');
      expect(errHtml.diagnostic?.line).toBe(2);
      expect(errHtml.diagnostic?.column).toBe(31);
      expect(errHtml.diagnostic?.suggestion).toBe('accDescr { <a title="Bob\'s"> }%% note');
      await applySuggestionAndParse(htmlAttrQuote, 2, errHtml.diagnostic!.suggestion!);

      const bareComment = 'treemap-beta\n  %%\n  "Root"';
      const errBare = await captureParseError(bareComment);
      expect(errBare.diagnostic?.hint).toContain("empty '%%' comment line");
    });
  });

  describe('7. PR #2Y-2: Focused Top-6 Body Mistakes & O(N) Zero-FP CJK Fullwidth Scanner', () => {
    it('1. TREEMAP_UNQUOTED_LABEL: diagnoses unquoted sections/leaves (compare-98), CJK unquoted labels, and escaped quotes', async () => {
      // Flagship compare-98 scenario: unquoted leaf preserving exact 4-space indent
      const compare98 = [
        'treemap-beta',
        '"Cloud Spend"',
        '    "Compute": 4200',
        '    Storage: 1850',
        '    "Network": 950',
      ].join('\n');
      const err98 = await captureParseError(compare98);
      expect(err98.diagnostic?.code).toBe('TREEMAP_UNQUOTED_LABEL');
      expect(err98.diagnostic?.line).toBe(4);
      expect(err98.diagnostic?.column).toBe(5);
      expect(err98.diagnostic?.suggestion).toBe('    "Storage": 1850');
      await applySuggestionAndParse(compare98, 4, err98.diagnostic!.suggestion!);

      const fixableCases: { code: string; line: number; expectedSug: string }[] = [
        {
          code: 'treemap-beta\nOperations\n  "Salaries": 700',
          line: 2,
          expectedSug: '"Operations"',
        },
        {
          code: 'treemap-beta\n"Root"\n  Item A1, 10',
          line: 3,
          expectedSug: '  "Item A1", 10',
        },
        {
          code: 'treemap-beta\n"公司"\n  研发部: 500',
          line: 3,
          expectedSug: '  "研发部": 500',
        },
        {
          code: 'treemap-beta\n"Root"\n  Category A:::cls1',
          line: 3,
          expectedSug: '  "Category A":::cls1',
        },
        {
          code: 'treemap-beta\n"Root"\n  "Say \\"Hi\\"": 10',
          line: 3,
          expectedSug: '  \'Say "Hi"\': 10',
        },
      ];
      for (const tc of fixableCases) {
        const err = await captureParseError(tc.code);
        expect(err.diagnostic?.code, tc.code).toBe('TREEMAP_UNQUOTED_LABEL');
        expect(err.diagnostic?.line, tc.code).toBe(tc.line);
        expect(err.diagnostic?.suggestion, tc.code).toBe(tc.expectedSug);
        await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
      }

      // Unquoted leaf with malformed currency value MUST NOT fabricate `"Storage: $1850"` section!
      const unquotedBadVal = 'treemap-beta\n"Root"\n  Storage: $1850';
      const errBadVal = await captureParseError(unquotedBadVal);
      expect(errBadVal.diagnostic?.code).toBe('TREEMAP_UNQUOTED_LABEL');
      expect(errBadVal.diagnostic?.suggestion).toBeUndefined();
    });

    it('2. TREEMAP_LEAF_VALUE_SYNTAX: diagnoses currency (compare-99), %, +, units, quoted numbers, sci notation, negatives, and separators', async () => {
      // Flagship compare-99 scenario: currency prefix `$400,000`
      const compare99 = [
        'treemap-beta',
        '"Marketing"',
        '    "Advertising": $400,000',
        '    "Events": 100,000',
      ].join('\n');
      const err99 = await captureParseError(compare99);
      expect(err99.diagnostic?.code).toBe('TREEMAP_LEAF_VALUE_SYNTAX');
      expect(err99.diagnostic?.line).toBe(3);
      expect(err99.diagnostic?.column).toBe(20);
      expect(err99.diagnostic?.hint).toContain('valueFormat');
      expect(err99.diagnostic?.suggestion).toBe('    "Advertising": 400,000');
      await applySuggestionAndParse(compare99, 3, err99.diagnostic!.suggestion!);

      const fixableCases: { code: string; line: number; expectedSug: string }[] = [
        { code: 'treemap-beta\n"Root"\n  "Gain": +50', line: 3, expectedSug: '  "Gain": 50' },
        { code: 'treemap-beta\n"Root"\n  "Share": 45%', line: 3, expectedSug: '  "Share": 45' },
        { code: 'treemap-beta\n"Root"\n  "Disk": 10GB', line: 3, expectedSug: '  "Disk": 10' },
        { code: 'treemap-beta\n"Root"\n  "Item": "100"', line: 3, expectedSug: '  "Item": 100' },
        {
          code: 'treemap-beta\n"Root"\n  "Bytes": 1e6',
          line: 3,
          expectedSug: '  "Bytes": 1000000',
        },
        { code: 'treemap-beta\n"Root"\n  "Item" = 10', line: 3, expectedSug: '  "Item": 10' },
        { code: 'treemap-beta\n"Root"\n  "Item" 10', line: 3, expectedSug: '  "Item": 10' },
        { code: 'treemap-beta\n"Root"\n  "Item":: 10', line: 3, expectedSug: '  "Item": 10' },
        {
          code: 'treemap-beta\n"Operations":\n  "Salaries": 700',
          line: 2,
          expectedSug: '"Operations"',
        },
        {
          code: 'treemap-beta\n"Root"\n  "Budget": $500:::cls1',
          line: 3,
          expectedSug: '  "Budget": 500:::cls1',
        },
      ];
      for (const tc of fixableCases) {
        const err = await captureParseError(tc.code);
        expect(err.diagnostic?.code, tc.code).toBe('TREEMAP_LEAF_VALUE_SYNTAX');
        expect(err.diagnostic?.line, tc.code).toBe(tc.line);
        expect(err.diagnostic?.suggestion, tc.code).toBe(tc.expectedSug);
        await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
      }

      // Non-fixable value errors: negative, scale shorthand `10k`, huge sci `1e500`, non-numeric text
      for (const code of [
        'treemap-beta\n"Root"\n  "Loss": -50',
        'treemap-beta\n"Root"\n  "Count": 10k',
        'treemap-beta\n"Root"\n  "Huge": 1e500',
        'treemap-beta\n"Root"\n  "Item": high',
      ]) {
        const err = await captureParseError(code);
        expect(err.diagnostic?.code, code).toBe('TREEMAP_LEAF_VALUE_SYNTAX');
        expect(err.diagnostic?.line, code).toBe(3);
        expect(err.diagnostic?.suggestion, code).toBeUndefined();
      }
    });

    it('3. TREEMAP_CLASS_SHORTHAND_SYNTAX: diagnoses ::: spacing, ordering before value, :: typo, missing selector, hyphens, and prefix-stealing keywords', async () => {
      const fixableCases: { code: string; line: number; expectedSug: string }[] = [
        {
          code: 'treemap-beta\n"Section" :::cls1',
          line: 2,
          expectedSug: '"Section":::cls1',
        },
        {
          code: 'treemap-beta\n"Root"\n  "Leaf": 20 :::cls1',
          line: 3,
          expectedSug: '  "Leaf": 20:::cls1',
        },
        {
          code: 'treemap-beta\n"Section"::: cls1',
          line: 2,
          expectedSug: '"Section":::cls1',
        },
        {
          code: 'treemap-beta\n"Root"\n  "Leaf":::cls1: 20',
          line: 3,
          expectedSug: '  "Leaf": 20:::cls1',
        },
        {
          code: 'treemap-beta\n"Section"::cls1',
          line: 2,
          expectedSug: '"Section":::cls1',
        },
      ];
      for (const tc of fixableCases) {
        const err = await captureParseError(tc.code);
        expect(err.diagnostic?.code, tc.code).toBe('TREEMAP_CLASS_SHORTHAND_SYNTAX');
        expect(err.diagnostic?.line, tc.code).toBe(tc.line);
        expect(err.diagnostic?.suggestion, tc.code).toBe(tc.expectedSug);
        await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
      }

      // Non-fixable selector traps (missing selector, prefix-stealing `title`/`treemap`, hyphen, digit-leading)
      const nonFixable: { code: string; hintSubstr: string }[] = [
        { code: 'treemap-beta\n"Root":::', hintSubstr: 'missing class name' },
        { code: 'treemap-beta\n"Root":::title_cls', hintSubstr: "'title'" },
        { code: 'treemap-beta\n"Root":::treemap_cls', hintSubstr: "'treemap'" },
        { code: 'treemap-beta\n"Root":::my-class', hintSubstr: 'hyphens' },
        { code: 'treemap-beta\n"Root":::1cls', hintSubstr: '[A-Za-z0-9_]' },
      ];
      for (const tc of nonFixable) {
        const err = await captureParseError(tc.code);
        expect(err.diagnostic?.code, tc.code).toBe('TREEMAP_CLASS_SHORTHAND_SYNTAX');
        expect(err.diagnostic?.hint, tc.code).toContain(tc.hintSubstr);
        expect(err.diagnostic?.suggestion, tc.code).toBeUndefined();
      }
    });

    it('4. TREEMAP_CLASSDEF_SYNTAX: diagnoses style/class statements, wrong-case classDef, 1-char/hyphen names, and mid-line semicolons', async () => {
      const fixableCases: { code: string; line: number; expectedSug: string }[] = [
        {
          code: 'treemap-beta\nclassdef cls1 fill:red\n"Root":::cls1',
          line: 2,
          expectedSug: 'classDef cls1 fill:red',
        },
        {
          code: 'treemap-beta\nclassDef cls1 fill:red; stroke:blue;\n"Root":::cls1',
          line: 2,
          expectedSug: 'classDef cls1 fill:red, stroke:blue',
        },
      ];
      for (const tc of fixableCases) {
        const err = await captureParseError(tc.code);
        expect(err.diagnostic?.code, tc.code).toBe('TREEMAP_CLASSDEF_SYNTAX');
        expect(err.diagnostic?.line, tc.code).toBe(tc.line);
        expect(err.diagnostic?.suggestion, tc.code).toBe(tc.expectedSug);
        await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
      }

      const nonFixable: { code: string; hintSubstr: string }[] = [
        { code: 'treemap-beta\n"Root"\nstyle Root fill:red', hintSubstr: 'classDef' },
        { code: 'treemap-beta\n"Root"\nclass Root cls1', hintSubstr: 'classDef' },
        { code: 'treemap-beta\nclassDef a fill:red\n"Root"', hintSubstr: 'at least 2 characters' },
        { code: 'treemap-beta\nclassDef my-cls fill:red\n"Root"', hintSubstr: 'hyphens' },
      ];
      for (const tc of nonFixable) {
        const err = await captureParseError(tc.code);
        expect(err.diagnostic?.code, tc.code).toBe('TREEMAP_CLASSDEF_SYNTAX');
        expect(err.diagnostic?.hint, tc.code).toContain(tc.hintSubstr);
      }
    });

    it('5. TREEMAP_TRAILING_SEMICOLON & TREEMAP_TITLE_SYNTAX: diagnoses trailing ; on rows and title:/Title/accTitle mistakes', async () => {
      const cases: { code: string; line: number; expectedCode: string; expectedSug: string }[] = [
        {
          code: 'treemap-beta\n"Root";\n  "Child": 10',
          line: 2,
          expectedCode: 'TREEMAP_TRAILING_SEMICOLON',
          expectedSug: '"Root"',
        },
        {
          code: 'treemap-beta\n"Root"\n  "Child": 10;',
          line: 3,
          expectedCode: 'TREEMAP_TRAILING_SEMICOLON',
          expectedSug: '  "Child": 10',
        },
        {
          code: 'treemap-beta\n  title: Q1 Budget\n"Root"',
          line: 2,
          expectedCode: 'TREEMAP_TITLE_SYNTAX',
          expectedSug: '  title Q1 Budget',
        },
        {
          code: 'treemap-beta title: Q1 Budget\n"Root"',
          line: 1,
          expectedCode: 'TREEMAP_TITLE_SYNTAX',
          expectedSug: 'treemap-beta title Q1 Budget',
        },
        {
          code: 'treemap-beta\n  Title Q1 Budget\n"Root"',
          line: 2,
          expectedCode: 'TREEMAP_TITLE_SYNTAX',
          expectedSug: '  title Q1 Budget',
        },
        {
          code: 'treemap-beta\n  acctitle: Q1 Budget\n"Root"',
          line: 2,
          expectedCode: 'TREEMAP_TITLE_SYNTAX',
          expectedSug: '  accTitle: Q1 Budget',
        },
        {
          code: 'treemap-beta\n  accTitle Q1 Budget\n"Root"',
          line: 2,
          expectedCode: 'TREEMAP_TITLE_SYNTAX',
          expectedSug: '  accTitle: Q1 Budget',
        },
      ];
      for (const tc of cases) {
        const err = await captureParseError(tc.code);
        expect(err.diagnostic?.code, tc.code).toBe(tc.expectedCode);
        expect(err.diagnostic?.line, tc.code).toBe(tc.line);
        expect(err.diagnostic?.suggestion, tc.code).toBe(tc.expectedSug);
        await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
      }
    });

    it('6. Zero-FP CJK Full-Width Scanner: pinpoints structural full-width chars (compare-100) while preserving valid inner CJK punctuation', async () => {
      // Flagship compare-100 scenario: full-width `：` on line 3, preserving valid inner CJK on lines 2, 3, 4!
      const compare100 = [
        'treemap-beta',
        '"技术架构：核心系统"',
        '    "订单与支付（核心）"：320',
        '    "消息队列，缓存": 180',
      ].join('\n');
      const err100 = await captureParseError(compare100);
      expect(err100.diagnostic?.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(err100.diagnostic?.line).toBe(3);
      expect(err100.diagnostic?.column).toBe(16);
      expect(err100.diagnostic?.visualColumn).toBe(25);
      expect(err100.diagnostic?.suggestion).toBe('    "订单与支付（核心）": 320');
      await applySuggestionAndParse(compare100, 3, err100.diagnostic!.suggestion!);

      // Curly quotes + full-width colon + full-width digits preserving valid inner CJK punctuation
      const curlyAndDigits = [
        'treemap-beta',
        '"总览（一）：2026"',
        '  “订单与支付（核心）”：３２０',
      ].join('\n');
      const errCurly = await captureParseError(curlyAndDigits);
      expect(errCurly.diagnostic?.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(errCurly.diagnostic?.line).toBe(3);
      expect(errCurly.diagnostic?.suggestion).toBe('  "订单与支付（核心）": 320');
      await applySuggestionAndParse(curlyAndDigits, 3, errCurly.diagnostic!.suggestion!);

      // Full-width ideographic space `\u3000` indentation (preserved via preserveSuggestionIndent!)
      const fwSpaceIndent = ['treemap-beta', '"根节点"', '\u3000\u3000"子项": 10'].join('\n');
      const errSpace = await captureParseError(fwSpaceIndent);
      expect(errSpace.diagnostic?.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(errSpace.diagnostic?.line).toBe(3);
      expect(errSpace.diagnostic?.hint).toContain('\\u3000');
      expect(errSpace.diagnostic?.suggestion).toBe('  "子项": 10');
      await applySuggestionAndParse(fwSpaceIndent, 3, errSpace.diagnostic!.suggestion!);

      // Full-width `accTitle：` preserving Chinese text
      const fwAcc = 'treemap-beta\n  accTitle：预算分配（2026）\n"总计": 100';
      const errAcc = await captureParseError(fwAcc);
      expect(errAcc.diagnostic?.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(errAcc.diagnostic?.line).toBe(2);
      expect(errAcc.diagnostic?.suggestion).toBe('  accTitle:预算分配（2026）');
      await applySuggestionAndParse(fwAcc, 2, errAcc.diagnostic!.suggestion!);

      // Zero TRY_FAIL when another syntax error exists on a different line
      const multiErr = ['treemap-beta', '"根"', '  "子"：10', '  "错": -5'].join('\n');
      const errMulti = await captureParseError(multiErr);
      expect(errMulti.diagnostic?.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(errMulti.diagnostic?.suggestion).toBeUndefined();
    });

    it('7. P0 O(1) DoS & ReDoS guards: survives 45KB fullwidth flood & 40KB comma/quote adversarial inputs (< 150ms)', () => {
      const probes: { name: string; input: string; errMsg: string; budgetMs: number }[] = [
        {
          name: 'P0-1 fullwidth flood after line-2 error (6,000 rows)',
          input: `treemap-beta\n  bad_stmt\n${'  "子"：10\n'.repeat(6_000)}`,
          errMsg: 'Parse error on line 2',
          budgetMs: 150,
        },
        {
          name: 'dupSepMatch 40K comma flood',
          input: `treemap-beta\n  "A"${','.repeat(40_000)}!`,
          errMsg: 'Parse error on line 2',
          budgetMs: 150,
        },
        {
          name: 'unclosed double quote + 40K curly quotes',
          input: `treemap-beta\n  "${'\u201d'.repeat(40_000)}x`,
          errMsg: 'Parse error on line 2',
          budgetMs: 150,
        },
        {
          name: '40K fullwidth semicolons',
          input: `treemap-beta\n  ${'\uff1b'.repeat(40_000)}x`,
          errMsg: 'Parse error on line 2',
          budgetMs: 150,
        },
        {
          name: '40K colons in unquoted label',
          input: `treemap-beta\n  ${':'.repeat(40_000)}!`,
          errMsg: 'Parse error on line 2',
          budgetMs: 150,
        },
      ];
      for (const probe of probes) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error(probe.errMsg), probe.input, {
          diagramType: 'treemap',
        });
        const elapsed = performance.now() - t0;
        expect(diag.line, probe.name).toBeGreaterThanOrEqual(2);
        expect(elapsed, `${probe.name} took ${elapsed.toFixed(1)}ms`).toBeLessThan(probe.budgetMs);
      }
    });
  });

  describe('8. PR #2Y-2 Round-1 Audit Regressions (CJK Prose in Title/Acc, Backslash Paths, ClassDef Swallowing, Capitalized Leaves & Thousands Comma)', () => {
    it('P0 #1: preserves valid CJK prose in title:/Title/accTitle/acctitle: and gives accurate advice + Try: on title：', async () => {
      const proseCases: { code: string; expectedSug: string }[] = [
        {
          code: 'treemap-beta\n  title: 2026预算：核心模块\n"Root"',
          expectedSug: '  title 2026预算：核心模块',
        },
        {
          code: 'treemap-beta\n  Title 2026预算：核心模块\n"Root"',
          expectedSug: '  title 2026预算：核心模块',
        },
        {
          code: 'treemap-beta\n  accTitle 预算：2026\n"Root"',
          expectedSug: '  accTitle: 预算：2026',
        },
        {
          code: 'treemap-beta\n  acctitle: 预算：2026\n"Root"',
          expectedSug: '  accTitle: 预算：2026',
        },
      ];
      for (const tc of proseCases) {
        const err = await captureParseError(tc.code);
        expect(err.diagnostic?.code, tc.code).toBe('TREEMAP_TITLE_SYNTAX');
        expect(err.diagnostic?.line, tc.code).toBe(2);
        expect(err.diagnostic?.suggestion, tc.code).toBe(tc.expectedSug);
        await applySuggestionAndParse(tc.code, 2, err.diagnostic!.suggestion!);
      }

      const fwTitleColon = 'treemap-beta\n  title：2026年度预算\n"Root"';
      const errFwTitle = await captureParseError(fwTitleColon);
      expect(errFwTitle.diagnostic?.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(errFwTitle.diagnostic?.line).toBe(2);
      expect(errFwTitle.diagnostic?.hint).not.toContain("Use ASCII ':'");
      expect(errFwTitle.diagnostic?.suggestion).toBe('  title 2026年度预算');
      await applySuggestionAndParse(fwTitleColon, 2, errFwTitle.diagnostic!.suggestion!);
    });

    it('P0 #2: valid trailing-backslash strings ("C:\\Temp\\") are NEVER hijacked as escaped quotes', async () => {
      const negPath = 'treemap-beta\n"Root"\n  "C:\\Temp\\": -50';
      const errNeg = await captureParseError(negPath);
      expect(errNeg.diagnostic?.code).toBe('TREEMAP_LEAF_VALUE_SYNTAX');

      const currencyPath = 'treemap-beta\n"Root"\n  "C:\\Temp\\": $500';
      const errCur = await captureParseError(currencyPath);
      expect(errCur.diagnostic?.code).toBe('TREEMAP_LEAF_VALUE_SYNTAX');
      expect(errCur.diagnostic?.suggestion).toBe('  "C:\\Temp\\": 500');
      await applySuggestionAndParse(currencyPath, 3, errCur.diagnostic!.suggestion!);

      const semiPath = 'treemap-beta\n"Root"\n  "C:\\Temp\\";';
      const errSemi = await captureParseError(semiPath);
      expect(errSemi.diagnostic?.code).toBe('TREEMAP_TRAILING_SEMICOLON');
      expect(errSemi.diagnostic?.suggestion).toBe('  "C:\\Temp\\"');
      await applySuggestionAndParse(semiPath, 3, errSemi.diagnostic!.suggestion!);

      const classPath = 'treemap-beta\n"Root"\n  "C:\\Temp\\" :::cls1';
      const errCls = await captureParseError(classPath);
      expect(errCls.diagnostic?.code).toBe('TREEMAP_CLASS_SHORTHAND_SYNTAX');
      expect(errCls.diagnostic?.suggestion).toBe('  "C:\\Temp\\":::cls1');
      await applySuggestionAndParse(classPath, 3, errCls.diagnostic!.suggestion!);

      const quotedValPath = 'treemap-beta\n"Root"\n  "C:\\Temp\\": "100"';
      const errQVal = await captureParseError(quotedValPath);
      expect(errQVal.diagnostic?.code).toBe('TREEMAP_LEAF_VALUE_SYNTAX');
      expect(errQVal.diagnostic?.suggestion).toBe('  "C:\\Temp\\": 100');
      await applySuggestionAndParse(quotedValPath, 3, errQVal.diagnostic!.suggestion!);
    });

    it('P0 #3: classDef mid-line semicolon NEVER rewrites ; to , and swallows a following Treemap row or classDef (1 or 2+ CSS props)', async () => {
      for (const code of [
        'treemap-beta\nclassDef aa fill:red; "Root": -50',
        'treemap-beta\nclassDef aa fill:red; stroke:blue; "Root": -50',
        'treemap-beta\nclassDef aa fill:red; stroke:blue; "Root": 100',
        'treemap-beta\nclassDef aa fill:red; stroke:blue; classDef bb fill:green\n"Root"',
      ]) {
        const err = await captureParseError(code);
        expect(err.diagnostic?.suggestion, code).toBeUndefined();
      }

      // Double trailing semicolon on valid multi-prop CSS still repairs cleanly
      const doubleTrailSemi = 'treemap-beta\nclassDef aa fill:red; stroke:blue;;\n"Root":::aa';
      const errDoubleSemi = await captureParseError(doubleTrailSemi);
      expect(errDoubleSemi.diagnostic?.code).toBe('TREEMAP_CLASSDEF_SYNTAX');
      expect(errDoubleSemi.diagnostic?.suggestion).toBe('classDef aa fill:red, stroke:blue');
      await applySuggestionAndParse(doubleTrailSemi, 2, errDoubleSemi.diagnostic!.suggestion!);
    });

    it('P1 #4: capitalized unquoted leaves (Title/Class/Style) quote cleanly and malformed unquoted leaves never become bogus sections', async () => {
      const capLeaves: { code: string; expectedSug: string }[] = [
        { code: 'treemap-beta\n"Book"\n  Title: 100', expectedSug: '  "Title": 100' },
        { code: 'treemap-beta\n"Book"\n  Title: 100:::cls1', expectedSug: '  "Title": 100:::cls1' },
        { code: 'treemap-beta\n"School"\n  Class A: 50', expectedSug: '  "Class A": 50' },
        { code: 'treemap-beta\n"Design"\n  Style Guide: 50', expectedSug: '  "Style Guide": 50' },
      ];
      for (const tc of capLeaves) {
        const err = await captureParseError(tc.code);
        expect(err.diagnostic?.code, tc.code).toBe('TREEMAP_UNQUOTED_LABEL');
        expect(err.diagnostic?.line, tc.code).toBe(3);
        expect(err.diagnostic?.suggestion, tc.code).toBe(tc.expectedSug);
        await applySuggestionAndParse(tc.code, 3, err.diagnostic!.suggestion!);
      }

      // Indented capitalized `  Title：100` must NOT become diagram `  title 100`
      const fwCapLeaf = 'treemap-beta\n"Book"\n  Title：100';
      const errFwCapLeaf = await captureParseError(fwCapLeaf);
      expect(errFwCapLeaf.diagnostic?.suggestion).not.toBe('  title 100');

      // Malformed unquoted leaves / selectors must NEVER emit bogus section-conversion Try:
      for (const code of [
        'treemap-beta\n"Root"\n  Storage: "1850"',
        'treemap-beta\n"Root"\n  Storage: 1e6',
        'treemap-beta\n"Root"\n  Storage: 100;',
        'treemap-beta\n"Root"\n  Category:::title_cls',
        'treemap-beta\n"Root"\n  Category:::my-cls',
      ]) {
        const err = await captureParseError(code);
        expect(err.diagnostic?.code, code).toBe('TREEMAP_UNQUOTED_LABEL');
        expect(err.diagnostic?.suggestion, code).toBeUndefined();
      }
    });

    it('P1 #5 & Polish: full-width thousands comma (１，０００) omits trailing space and paired curly quotes inside unclosed ASCII string route to TREEMAP_UNCLOSED_STRING', async () => {
      for (const code of [
        'treemap-beta\n"Root"\n  "预算"：１，０００',
        'treemap-beta\n"Root"\n  "预算": １，０００',
        'treemap-beta\n"Root"\n  "预算": 1，000',
      ]) {
        const err = await captureParseError(code);
        expect(err.diagnostic?.code, code).toBe('FULLWIDTH_PUNCTUATION');
        expect(err.diagnostic?.line, code).toBe(3);
        expect(err.diagnostic?.suggestion, code).toBe('  "预算": 1,000');
        await applySuggestionAndParse(code, 3, err.diagnostic!.suggestion!);
      }

      // Paired curly quotes inside an unclosed ASCII double quote -> TREEMAP_UNCLOSED_STRING (NOT orphan `“`)
      const pairedCurlyUnclosed = 'treemap-beta\n"Root"\n  "Say \u201cHello\u201d';
      const errPaired = await captureParseError(pairedCurlyUnclosed);
      expect(errPaired.diagnostic?.code).toBe('TREEMAP_UNCLOSED_STRING');
      expect(errPaired.diagnostic?.suggestion).toBe('  "Say \u201cHello\u201d"');
      await applySuggestionAndParse(pairedCurlyUnclosed, 3, errPaired.diagnostic!.suggestion!);

      // Genuinely mismatched `"Hello”` STILL emits full-width punctuation error -> `  "Hello"`
      const mismatchedCurly = 'treemap-beta\n"Root"\n  "Hello\u201d';
      const errMismatch = await captureParseError(mismatchedCurly);
      expect(errMismatch.diagnostic?.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(errMismatch.diagnostic?.suggestion).toBe('  "Hello"');
      await applySuggestionAndParse(mismatchedCurly, 3, errMismatch.diagnostic!.suggestion!);
    });
  });
});
