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
});
