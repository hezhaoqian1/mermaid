// cspell:ignore fullwidth architecure architechture architectur databse
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import mermaidAPI from '../mermaidAPI.js';
import {
  buildErrorDiagnostic,
  isArchitectureDiagram,
  scanArchitectureStructure,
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
    await mermaidAPI.render(`arch-diag-${idSuffix}`, code);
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

const collectMmdFiles = (dir: string): string[] => {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectMmdFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.mmd')) {
      out.push(full);
    }
  }
  return out;
};

const findHeaderLineIndex = (rawLines: readonly string[]): number => {
  let i = 0;
  if (rawLines[0]?.trim() === '---') {
    i = 1;
    while (i < rawLines.length && rawLines[i]?.trim() !== '---') {
      i++;
    }
    i++;
  }
  let inDirective = false;
  while (i < rawLines.length) {
    const line = rawLines[i] ?? '';
    const trimmed = line.trim();
    if (inDirective) {
      if (line.includes('}%%')) {
        inDirective = false;
      }
      i++;
      continue;
    }
    if (trimmed === '' || (trimmed.startsWith('%%') && !trimmed.startsWith('%%{'))) {
      i++;
      continue;
    }
    if (trimmed.startsWith('%%{')) {
      if (!line.includes('}%%')) {
        inDirective = true;
        i++;
        continue;
      }
      const afterDir = trimmed.replace(/%%{[\S\s]*?}%%/g, '').trim();
      if (afterDir === '') {
        i++;
        continue;
      }
    }
    return i;
  }
  return 0;
};

beforeAll(() => {
  setupDom();
  mermaidAPI.initialize({ startOnLoad: false });
});

describe('PR #2U-1: Architecture Diagram Diagnostics Foundation', () => {
  describe('isArchitectureDiagram guards', () => {
    it('identifies architecture diagram types and header fallbacks cleanly', () => {
      expect(isArchitectureDiagram('architecture')).toBe(true);
      expect(isArchitectureDiagram('architecture-beta')).toBe(true);
      expect(isArchitectureDiagram('', 'architecture-beta')).toBe(true);
      expect(isArchitectureDiagram('', '  architecture')).toBe(true);
      expect(isArchitectureDiagram('', '%%{init:{}}%% architecture-beta')).toBe(true);
      expect(isArchitectureDiagram('', 'ArchitectureDiagram')).toBe(true);
      expect(isArchitectureDiagram('', 'arch-beta')).toBe(true);
      expect(isArchitectureDiagram('', 'arch diagram')).toBe(true);
      expect(isArchitectureDiagram('', 'architect-beta')).toBe(true);
    });

    it('strictly excludes error type, unrelated diagrams, and English words starting with architecture*', () => {
      expect(isArchitectureDiagram('error', 'architecture-beta')).toBe(false);
      expect(isArchitectureDiagram('flowchart', 'flowchart TD')).toBe(false);
      expect(isArchitectureDiagram('c4', 'C4Context')).toBe(false);
      expect(isArchitectureDiagram('architecture', 'architectural')).toBe(false);
      expect(isArchitectureDiagram('architecture', 'architecturally')).toBe(false);
      expect(isArchitectureDiagram('architecture', 'architectures')).toBe(false);
      expect(isArchitectureDiagram('architecture', 'architectured')).toBe(false);
      expect(isArchitectureDiagram('', 'architectural')).toBe(false);
      expect(isArchitectureDiagram('', 'archive')).toBe(false);
      expect(isArchitectureDiagram('', 'archer')).toBe(false);
      expect(isArchitectureDiagram('', 'archaic')).toBe(false);
      expect(isArchitectureDiagram('', 'arch')).toBe(false);
    });
  });

  describe('Step 4 & Step 7 header normalization, aliases, typos, and fullwidth routing', () => {
    it('routes case-mismatched Architecture-beta headers to HEADER_CASE_MISMATCH', async () => {
      for (const header of [
        'Architecture-beta',
        'ARCHITECTURE-BETA',
        'Architecture-beta title My App: v1',
        'Architecture-beta accTitle: Cloud Architecture',
        'Architecture-beta service api(server)[API]',
        'Architecture-beta:',
      ]) {
        const code = `${header}\n  service db(database)[DB]`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, header).toBe('HEADER_CASE_MISMATCH');
        expect(diagnostic.line, header).toBe(1);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }
    });

    it('routes explicit aliases and spaced headers BEFORE Levenshtein to ARCH_HEADER_SYNTAX', async () => {
      const cases = [
        'Architecture',
        'ArchitectureDiagram',
        'Architecture-diagram',
        'Architecture_beta',
        'Architecturebeta',
        'ArchitectureChart',
        'Architecture-v2',
        'arch-beta',
        'arch_beta',
        'archbeta',
        'archDiagram',
        'arch-diagram',
        'archChart',
        'architect-beta',
        'architectDiagram',
        'Architecture beta',
        'Architecture diagram',
        'arch beta',
        'arch diagram',
        'arch chart',
        // Lowercase variants matched by architectureDetector -> Step 7 foundation
        'architecture',
        'architecture beta',
        'architecture diagram',
        'architecture_beta',
        'architecturebeta',
        'architecture-diagram',
        'architecture-v2',
        'architecture:',
        'architecture-beta:',
        'architecture-beta LR',
      ];
      for (const header of cases) {
        const code = `${header}\n  service api(server)[API]`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, header).toBe('ARCH_HEADER_SYNTAX');
        expect(diagnostic.line, header).toBe(1);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }
    });

    it('routes full-width architecture headers to FULLWIDTH_PUNCTUATION with valid ASCII Try:', async () => {
      for (const header of [
        'ａｒｃｈｉｔｅｃｔｕｒｅ-beta',
        'Architecture-beta：',
        'Architecture－beta',
        'Architecture：',
        'arch-beta：',
        'architecture-beta：',
        'architecture－beta',
        'architecture：',
      ]) {
        const code = `${header}\n  service api(server)[API]`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, header).toBe('FULLWIDTH_PUNCTUATION');
        expect(diagnostic.line, header).toBe(1);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }
    });

    it('routes edit-distance <= 2 typos to UNKNOWN_DIAGRAM_TYPO', async () => {
      for (const header of ['architecure-beta', 'architechture-beta', 'architectur-beta']) {
        const code = `${header}\n  service api(server)[API]`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, header).toBe('UNKNOWN_DIAGRAM_TYPO');
        expect(diagnostic.suggestion, header).toBe('architecture-beta');
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }
    });

    it('body-gates bare arch / Arch and refuses unrelated English words', async () => {
      const archWithBody = `arch\n  service api(server)[API]\n  service db(database)[DB]\n  api:R --> L:db`;
      const resBody = await parseAndCaptureError(archWithBody);
      expect(resBody.diagnostic.code).toBe('ARCH_HEADER_SYNTAX');
      await applySuggestionAndVerifyParse(
        archWithBody,
        resBody.diagnostic.line,
        resBody.diagnostic.suggestion
      );

      for (const nonArch of [
        'arch something random',
        'architectural\n  hello',
        'archive\n  x',
        'archer\n  y',
      ]) {
        const { diagnostic } = await parseAndCaptureError(nonArch);
        expect(diagnostic.code, nonArch).toBe('UNKNOWN_DIAGRAM');
        expect(diagnostic.suggestion, nonArch).toBeUndefined();
      }
    });

    it('suppresses invalid L1 rest suggestions (glued title:, broken inline statement, trailing garbage)', async () => {
      const gluedTitle = `Architecture-beta title: Broken\n  service api(server)[API]`;
      const res1 = await parseAndCaptureError(gluedTitle);
      expect(res1.diagnostic.code).toBe('HEADER_CASE_MISMATCH');
      expect(res1.diagnostic.suggestion).toBeUndefined();

      const brokenInline = `Architecture-beta service Redis(server)[R]\n  service db(database)[DB]`;
      const res2 = await parseAndCaptureError(brokenInline);
      expect(res2.diagnostic.code).toBe('HEADER_CASE_MISMATCH');
      expect(res2.diagnostic.suggestion).toBeUndefined();

      const trailingGarbage = `architecture-beta foo bar\n  service api(server)[API]`;
      const res3 = await parseAndCaptureError(trailingGarbage);
      expect(res3.diagnostic.code).toBe('ARCH_HEADER_SYNTAX');
      expect(res3.diagnostic.suggestion).toBeUndefined();
    });
  });

  describe('Live-parity scanner: 20/20 E2E architecture fixtures + Langium/Chevrotain lexer traps', () => {
    it('achieves 20/20 valid parity across every real E2E architecture fixture', async () => {
      const fixtureDir = path.resolve(process.cwd(), 'e2e/diagrams/architecture');
      const files = collectMmdFiles(fixtureDir);
      expect(files.length).toBe(20);

      for (const file of files) {
        const raw = fs.readFileSync(file, 'utf8');
        const normalized = raw.replace(/\r\n?/g, '\n');
        const lines = normalized.split('\n');
        const headerIdx = findHeaderLineIndex(lines);
        const struct = scanArchitectureStructure(lines, headerIdx);
        expect(struct.valid, `Scanner rejected valid E2E fixture: ${path.basename(file)}`).toBe(
          true
        );
        const parsed = await mermaidAPI.parse(raw);
        expect(parsed, `Live parser failed on E2E fixture: ${path.basename(file)}`).toBeTruthy();
      }
    });

    it('matches live Langium/Chevrotain acceptance and rejection on all lexer edge cases', async () => {
      const validCases: [string, string][] = [
        ['title : Foo', 'architecture-beta\n  title : Foo\n  service a(server)[A]'],
        ['title My App: v1', 'architecture-beta\n  title My App: v1\n  service a(server)[A]'],
        ['bare title', 'architecture-beta\n  title\n  service a(server)[A]'],
        ['mytitle ID', 'architecture-beta\n  service mytitle(server)[OK]'],
        [
          'accDescr newline brace',
          'architecture-beta\n  accDescr\n  {\n    Multi-line\n  }\n  service a',
        ],
        [
          'accTitle as edge ID',
          'architecture-beta\n  group g\n  service accTitle in g\n  service b\n  accTitle{group}:R -- L:b',
        ],
        [
          'group1/rowspan/true/123/a--b/_Redis',
          'architecture-beta\n  service group1\n  service rowspan\n  service true\n  service 123\n  service a--b\n  service _Redis',
        ],
        ['%% literal inside ARCH_TITLE', 'architecture-beta\n  service a(server)[foo %% bar]'],
        [
          'ARCH_TITLE edge forms',
          'architecture-beta\n  service a[ ]\n  service b[""]\n  service c["hello" world]\n  service d["App [v2]"]',
        ],
        [
          'ARCH_ICON multi-colon & dashes',
          'architecture-beta\n  service a(a:b:c)[A]\n  service b(--)[B]',
        ],
        ['inline statement on L1', 'architecture-beta service a(server)[A]'],
        [
          'mid-body unindented YAML',
          'architecture-beta\n---\ntitle: Mid\n---\n  service a(server)[A]',
        ],
        ['service before group (bucket order)', 'architecture-beta\n  service a in g\n  group g'],
        [
          'edge before nodes (bucket order)',
          'architecture-beta\n  a:R --> L:b\n  service a\n  service b',
        ],
      ];

      for (const [label, code] of validCases) {
        const lines = code.split('\n');
        const struct = scanArchitectureStructure(lines, 0);
        expect(struct.valid, `Scanner should accept: ${label}`).toBe(true);
        const ok = await mermaidAPI.parse(code);
        expect(ok, `Live parser should accept: ${label}`).toBeTruthy();
      }

      const invalidCases: [string, string][] = [
        ['ARROW_DIRECTION prefix Redis', 'architecture-beta\n  service Redis(database)[Redis]'],
        ['ARROW_DIRECTION prefix Task', 'architecture-beta\n  service Task(server)[Task]'],
        ['ARROW_DIRECTION prefix Backend', 'architecture-beta\n  group Backend[Backend]'],
        ['ARROW_DIRECTION prefix Logs', 'architecture-beta\n  junction Logs'],
        ['TITLE prefix title_svc', 'architecture-beta\n  service title_svc(server)[Title]'],
        ['TITLE glued colon title: Foo', 'architecture-beta\n  title: Foo\n  service a'],
        [
          'accDescr{group} hijack',
          'architecture-beta\n  group g\n  service accDescr in g\n  service b\n  accDescr{group}:R -- L:b',
        ],
        ['reserved keyword ID group', 'architecture-beta\n  service group(server)[G]'],
        ['reserved keyword ID in', 'architecture-beta\n  service in(server)[I]'],
        ['empty ARCH_TITLE []', 'architecture-beta\n  service a(server)[]'],
        ['nested unquoted [App [v2]]', 'architecture-beta\n  service a(server)[App [v2]]'],
        ['empty ARCH_ICON ()', 'architecture-beta\n  service a()[A]'],
        ['spaced ARCH_ICON ( cloud )', 'architecture-beta\n  service a( cloud )[A]'],
        ['dotted ARCH_ICON (aws.s3)', 'architecture-beta\n  service a(aws.s3)[A]'],
        ['CJK ARCH_ICON (服务器)', 'architecture-beta\n  service a(服务器)[A]'],
        ['indented mid-body ---', 'architecture-beta\n  ---\n  x: 1\n  ---\n  service a'],
        [
          'double-dash labeled edge',
          'architecture-beta\n  service a\n  service b\n  a:R --[lbl]--> L:b',
        ],
      ];

      for (const [label, code] of invalidCases) {
        const lines = code.split('\n');
        const struct = scanArchitectureStructure(lines, 0);
        expect(struct.valid, `Scanner should reject: ${label}`).toBe(false);
        await parseAndCaptureError(code);
      }
    });
  });

  describe('Runtime DB & Renderer Domain Diagnostics (with CST locations, frontmatter & entity shifts)', () => {
    it('localizes #7211 uncaught TypeError on group edge endpoint with YAML frontmatter, comments & single-child Try:', async () => {
      const code = [
        '---',
        'title: Cloud Edge Demo',
        '---',
        '%% Leading comment',
        'architecture-beta',
        '  group api(cloud)[API &amp; Gateway]',
        '  service gw(server)[Gateway] in api',
        '  service cache(database)[Cache]',
        '',
        '  %% Connecting group directly crashes with TypeError',
        '  api:R --> L:cache',
      ].join('\n');

      const { error, diagnostic } = await parseAndCaptureError(code);
      // D-011: original TypeError preserved untouched
      expect(error).toBeInstanceOf(TypeError);
      expect(diagnostic.code).toBe('ARCH_EDGE_GROUP_ENDPOINT');
      expect(diagnostic.line).toBe(11);
      expect(diagnostic.column).toBe(3);
      expect(diagnostic.suggestion).toBe('gw{group}:R --> L:cache');
      await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
    });

    it('handles RHS group endpoint with #amp; entity expansion shift and suppresses Try: for 0 or >=2 children', async () => {
      const codeWithEntity = [
        'architecture-beta',
        '  group backend(cloud)[Backend]',
        '  service worker(server)[Worker] in backend',
        '  service web(server)[Web]',
        '  web:R -[A#amp;B]-> L:backend',
      ].join('\n');

      const res1 = await parseAndCaptureError(codeWithEntity);
      expect(res1.diagnostic.code).toBe('ARCH_EDGE_GROUP_ENDPOINT');
      expect(res1.diagnostic.line).toBe(5);
      // `  web:R -[A#amp;B]-> L:backend` -> `backend` starts at 1-based col 24
      expect(res1.diagnostic.column).toBe(24);
      expect(res1.diagnostic.suggestion).toBe('web:R -[A#amp;B]-> L:worker{group}');
      await applySuggestionAndVerifyParse(
        codeWithEntity,
        res1.diagnostic.line,
        res1.diagnostic.suggestion
      );

      // Ambiguous (2 children) -> hint-only, no Try:
      const codeTwoChildren = [
        'architecture-beta',
        '  group backend(cloud)[Backend]',
        '  service s1(server)[S1] in backend',
        '  service s2(server)[S2] in backend',
        '  service web(server)[Web]',
        '  web:R --> L:backend',
      ].join('\n');
      const res2 = await parseAndCaptureError(codeTwoChildren);
      expect(res2.diagnostic.code).toBe('ARCH_EDGE_GROUP_ENDPOINT');
      expect(res2.diagnostic.suggestion).toBeUndefined();

      // Empty group (0 children) -> hint-only
      const codeEmptyGroup = [
        'architecture-beta',
        '  group backend(cloud)[Backend]',
        '  service web(server)[Web]',
        '  web:R --> L:backend',
      ].join('\n');
      const res3 = await parseAndCaptureError(codeEmptyGroup);
      expect(res3.diagnostic.code).toBe('ARCH_EDGE_GROUP_ENDPOINT');
      expect(res3.diagnostic.suggestion).toBeUndefined();

      // Group-to-group -> single-line patch still crashes on RHS, so simulator suppresses Try:!
      const codeGroupToGroup = [
        'architecture-beta',
        '  group g1[G1]',
        '  group g2[G2]',
        '  service s1 in g1',
        '  service s2 in g2',
        '  g1:R --> L:g2',
      ].join('\n');
      const res4 = await parseAndCaptureError(codeGroupToGroup);
      expect(res4.diagnostic.code).toBe('ARCH_EDGE_GROUP_ENDPOINT');
      expect(res4.diagnostic.suggestion).toBeUndefined();
    });

    it('detects Cytoscape duplicate edge ID collision with reversed-edge Try: and suppresses when reversed is also taken', async () => {
      const dupEdgeCode = [
        'architecture-beta',
        '  service a(server)[A]',
        '  service b(database)[B]',
        '  a:R --> L:b',
        '  a:B --> T:b',
      ].join('\n');

      const { diagnostic } = await renderAndCaptureError(dupEdgeCode, 'dup-edge');
      expect(diagnostic.code).toBe('ARCH_DUPLICATE_EDGE_ID');
      expect(diagnostic.line).toBe(5);
      expect(diagnostic.column).toBe(3);
      expect(diagnostic.hint).toContain('line 4');
      expect(diagnostic.suggestion).toBe('b:T <-- B:a');
      await applySuggestionAndVerifyParse(dupEdgeCode, diagnostic.line, diagnostic.suggestion);

      // 3rd parallel edge where reversed `b-a` is ALSO taken -> simulator suppresses Try:
      const tripleEdgeCode = [
        'architecture-beta',
        '  service a(server)[A]',
        '  service b(database)[B]',
        '  a:R --> L:b',
        '  b:T <-- B:a',
        '  a:L --> R:b',
      ].join('\n');
      const diagTriple = buildErrorDiagnostic(
        new Error('Can not create second element with ID `a-b`'),
        tripleEdgeCode,
        { diagramType: 'architecture' }
      );
      expect(diagTriple.code).toBe('ARCH_DUPLICATE_EDGE_ID');
      expect(diagTriple.line).toBe(6);
      expect(diagTriple.suggestion).toBeUndefined();

      // Hyphen concatenation collision (`a-b` + `c` vs `a` + `b-c` -> both `a-b-c`)
      const hyphenCode = [
        'architecture-beta',
        '  service a-b',
        '  service c',
        '  service a',
        '  service b-c',
        '  a-b:R -- L:c',
        '  a:B -- T:b-c',
      ].join('\n');
      const diagHyphen = buildErrorDiagnostic(
        new Error('Can not create second element with ID `a-b-c`'),
        hyphenCode,
        { diagramType: 'architecture' }
      );
      expect(diagHyphen.code).toBe('ARCH_EDGE_ID_COLLISION');
      expect(diagHyphen.line).toBe(7);
      expect(diagHyphen.hint).toContain('line 6');
      expect(diagHyphen.suggestion).toBe('b-c:T -- B:a');

      // Entity vs Edge ID collision (`service a-b` + `a:R --> L:b`)
      const entityColCode = [
        'architecture-beta',
        '  service a-b',
        '  service a',
        '  service b',
        '  a:R --> L:b',
      ].join('\n');
      const diagEntity = buildErrorDiagnostic(
        new Error('Can not create second element with ID `a-b`'),
        entityColCode,
        { diagramType: 'architecture' }
      );
      expect(diagEntity.code).toBe('ARCH_EDGE_ID_COLLISION');
      expect(diagEntity.line).toBe(5);
      expect(diagEntity.hint).toContain('line 2');
      expect(diagEntity.suggestion).toBe('b:L <-- R:a');
    });

    it('detects fcose layout failure (ARCH_ALIGN_CONFLICT) and localizes overlapping align directives', () => {
      const code = [
        'architecture-beta',
        '  service a',
        '  service b',
        '  service c',
        '  align row a b',
        '  align row b c',
      ].join('\n');

      const diag = buildErrorDiagnostic(
        new Error(
          'Architecture layout failed: a declared `align row|column` directive likely contradicts...'
        ),
        code,
        { diagramType: 'architecture' }
      );
      expect(diag.code).toBe('ARCH_ALIGN_CONFLICT');
      expect(diag.line).toBe(6);
      expect(diag.column).toBe(13);
      expect(diag.hint).toContain('lines 5 and 6');
    });

    it('detects duplicate IDs in exact populateDb bucket order (groups -> services -> junctions)', async () => {
      const crossBucketCode = [
        'architecture-beta',
        '  service api(server)[API]',
        '  group api(cloud)[API Group]',
      ].join('\n');
      const { diagnostic } = await parseAndCaptureError(crossBucketCode);
      // `groups` runs before `services` in populateDb, so `service api` on line 2 throws!
      expect(diagnostic.code).toBe('ARCH_DUPLICATE_ID');
      expect(diagnostic.line).toBe(2);
      expect(diagnostic.column).toBe(11);
      expect(diagnostic.hint).toContain('line 3');
    });

    it('detects self-parenting (ARCH_SELF_PARENT) with valid Try:', async () => {
      const code = ['architecture-beta', '  group vpc(cloud)[VPC] in vpc'].join('\n');
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('ARCH_SELF_PARENT');
      expect(diagnostic.line).toBe(2);
      expect(diagnostic.column).toBe(28);
      await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
    });

    it('detects missing parent (ARCH_PARENT_NOT_FOUND) with fuzzy typo Try:, forward-ref, and non-group hints', async () => {
      // Unique fuzzy group typo
      const typoCode = [
        'architecture-beta',
        '  group cloud_env(cloud)[Cloud]',
        '  service api(server)[API] in cloud_evn',
      ].join('\n');
      const resTypo = await parseAndCaptureError(typoCode);
      expect(resTypo.diagnostic.code).toBe('ARCH_PARENT_NOT_FOUND');
      expect(resTypo.diagnostic.line).toBe(3);
      expect(resTypo.diagnostic.column).toBe(31);
      expect(resTypo.diagnostic.suggestion).toBe('service api(server)[API] in cloud_env');
      await applySuggestionAndVerifyParse(
        typoCode,
        resTypo.diagnostic.line,
        resTypo.diagnostic.suggestion
      );

      // Forward-declared parent group (group declared after child group)
      const fwdCode = [
        'architecture-beta',
        '  group sub(cloud)[Sub] in root',
        '  group root(cloud)[Root]',
      ].join('\n');
      const resFwd = await parseAndCaptureError(fwdCode);
      expect(resFwd.diagnostic.code).toBe('ARCH_PARENT_NOT_FOUND');
      expect(resFwd.diagnostic.line).toBe(2);
      expect(resFwd.diagnostic.hint).toContain('line 3');
      expect(resFwd.diagnostic.suggestion).toBeUndefined();

      // Parent is a service declared in services bucket (when child is a group)
      const nonGrpFwd = ['architecture-beta', '  group g1 in svc1', '  service svc1'].join('\n');
      const resNonGrp = await parseAndCaptureError(nonGrpFwd);
      expect(resNonGrp.diagnostic.code).toBe('ARCH_PARENT_NOT_GROUP');
      expect(resNonGrp.diagnostic.line).toBe(2);
    });

    it('detects parent-is-not-a-group (ARCH_PARENT_NOT_GROUP)', async () => {
      const code = [
        'architecture-beta',
        '  service api(server)[API]',
        '  service db(database)[DB] in api',
      ].join('\n');
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('ARCH_PARENT_NOT_GROUP');
      expect(diagnostic.line).toBe(3);
      expect(diagnostic.column).toBe(31);
      expect(diagnostic.hint).toContain('line 2');
    });

    it('detects undeclared edge endpoints (ARCH_EDGE_UNDECLARED_NODE) with fuzzy node Try: and entity shift', async () => {
      const code = [
        'architecture-beta',
        '  service gateway(server)[Gateway]',
        '  service database(database)[DB]',
        '  gateway:R -[Read#amp;Write]-> L:databse',
      ].join('\n');
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('ARCH_EDGE_UNDECLARED_NODE');
      expect(diagnostic.line).toBe(4);
      // `  gateway:R -[Read#amp;Write]-> L:databse` -> `databse` starts at col 35
      expect(diagnostic.column).toBe(35);
      expect(diagnostic.suggestion).toBe('gateway:R -[Read#amp;Write]-> L:database');
      await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
    });

    it('detects same-group {group} boundary misuse (ARCH_GROUP_SAME_BOUNDARY) with valid Try:', async () => {
      const code = [
        'architecture-beta',
        '  group vpc(cloud)[VPC]',
        '  service api in vpc',
        '  service db in vpc',
        '  api{group}:R --> L:db{group}',
      ].join('\n');
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('ARCH_GROUP_SAME_BOUNDARY');
      expect(diagnostic.line).toBe(5);
      expect(diagnostic.column).toBe(6);
      expect(diagnostic.suggestion).toBe('api:R --> L:db');
      await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
    });

    it('detects align invalid/group/duplicate members (ARCH_ALIGN_INVALID_MEMBER) with exact 2nd-occurrence column', async () => {
      // Group referenced in align
      const grpAlign = ['architecture-beta', '  group g1', '  service a', '  align row a g1'].join(
        '\n'
      );
      const resGrp = await parseAndCaptureError(grpAlign);
      expect(resGrp.diagnostic.code).toBe('ARCH_ALIGN_INVALID_MEMBER');
      expect(resGrp.diagnostic.line).toBe(4);
      expect(resGrp.diagnostic.column).toBe(15);
      expect(resGrp.diagnostic.suggestion).toBeUndefined();

      // Missing member with unique fuzzy node typo
      const typoAlign = [
        'architecture-beta',
        '  service worker_a',
        '  service worker_b',
        '  align row worker_a workr_b',
      ].join('\n');
      const resTypo = await parseAndCaptureError(typoAlign);
      expect(resTypo.diagnostic.code).toBe('ARCH_ALIGN_INVALID_MEMBER');
      expect(resTypo.diagnostic.line).toBe(4);
      expect(resTypo.diagnostic.column).toBe(22);
      expect(resTypo.diagnostic.suggestion).toBe('align row worker_a worker_b');
      await applySuggestionAndVerifyParse(
        typoAlign,
        resTypo.diagnostic.line,
        resTypo.diagnostic.suggestion
      );

      // Duplicate member in 3-member align -> localizes 2nd occurrence and emits valid Try:
      const dupAlign = [
        'architecture-beta',
        '  service a',
        '  service b',
        '  align column a b a',
      ].join('\n');
      const resDup = await parseAndCaptureError(dupAlign);
      expect(resDup.diagnostic.code).toBe('ARCH_ALIGN_INVALID_MEMBER');
      expect(resDup.diagnostic.line).toBe(4);
      // `  align column a b a` -> 2nd `a` is at col 20
      expect(resDup.diagnostic.column).toBe(20);
      expect(resDup.diagnostic.suggestion).toBe('align column a b');
      await applySuggestionAndVerifyParse(
        dupAlign,
        resDup.diagnostic.line,
        resDup.diagnostic.suggestion
      );
    });

    it('detects unclosed accDescr { block and unclosed string reaching EOF', async () => {
      const unclosedAcc = ['architecture-beta', '  accDescr {', '    Never closed'].join('\n');
      const resAcc = await parseAndCaptureError(unclosedAcc);
      expect(resAcc.diagnostic.code).toBe('ARCH_UNCLOSED_BLOCK');
      expect(resAcc.diagnostic.line).toBe(2);

      const unclosedStr = ['architecture-beta', '  service api "unclosed'].join('\n');
      const resStr = await parseAndCaptureError(unclosedStr);
      expect(resStr.diagnostic.code).toBe('ARCH_UNCLOSED_STRING');
      expect(resStr.diagnostic.line).toBe(2);
    });
  });

  describe('D-011 non-mutation, zero generic CJK FP, and 50KB O(N) performance', () => {
    it('preserves original error fields untouched (D-011)', async () => {
      const code = ['architecture-beta', '  service a in missing'].join('\n');
      const { error } = await parseAndCaptureError(code);
      expect(error.message).toContain('parent does not exist');
      expect((error as { hash?: unknown }).hash).toBeUndefined();
      expect((error as { str?: unknown }).str).toBeUndefined();
    });

    it('never emits generic FULLWIDTH_PUNCTUATION false positives on valid CJK titles/iconText', async () => {
      const code = [
        'architecture-beta',
        '  title 核心架构图：生产环境',
        '  accTitle: 架构图（主链路）',
        '  accDescr: 描述：核心服务',
        '  service api "网关（入口）"[核心服务（主）]',
        '  service db(database)[数据库：主库]',
        '  api:R -[同步：主从]-> L:missing_node',
      ].join('\n');
      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('ARCH_EDGE_UNDECLARED_NODE');
      expect(diagnostic.line).toBe(7);
    });

    it('scans a 50KB architecture diagram and adversarial unclosed quotes/braces in < 50ms', () => {
      const lines = ['architecture-beta', '  group root(cloud)[Root]'];
      for (let i = 0; i < 1200; i++) {
        lines.push(`  service svc_${i}(server)[Service ${i}] in root`);
      }
      lines.push('  svc_0:R --> L:svc_1199');
      const payload = lines.join('\n');
      expect(payload.length).toBeGreaterThan(50_000);

      const t0 = performance.now();
      const struct = scanArchitectureStructure(lines, 0);
      const elapsed = performance.now() - t0;
      expect(struct.valid).toBe(true);
      expect(elapsed).toBeLessThan(50);

      // Adversarial unclosed quotes & accDescr braces must stay strictly linear O(N)
      const advLines = ['architecture-beta'];
      for (let i = 0; i < 1500; i++) {
        advLines.push(`  accDescr {`);
        advLines.push(`  service s_${i} "unclosed`);
      }
      const t1 = performance.now();
      const advStruct = scanArchitectureStructure(advLines, 0);
      const advElapsed = performance.now() - t1;
      expect(advStruct.valid).toBe(false);
      expect(advElapsed).toBeLessThan(50);
    });
  });
});

describe('PR #2U-2: Architecture Common Syntax Mistakes & Zero-FP CJK Full-Width', () => {
  describe('ARROW_DIRECTION prefix & reserved keyword ID traps (#7022 / #7303)', () => {
    it('Flagship #70: catches uppercase L/R/T/B ID prefix on service/group/junction/parent/edge/align', async () => {
      // Exact Flagship #70 case
      const flagship70 = [
        'architecture-beta',
        '  group cloud_env(cloud)[Cloud Environment]',
        '  service api(server)[API Gateway] in cloud_env',
        '  %% Uppercase R in Redis collides with ARROW_DIRECTION token',
        '  service Redis(database)[Redis Cache] in cloud_env',
      ].join('\n');
      const res70 = await parseAndCaptureError(flagship70);
      expect(res70.diagnostic.code).toBe('ARCH_ID_DIRECTION_PREFIX');
      expect(res70.diagnostic.line).toBe(5);
      expect(res70.diagnostic.column).toBe(11);
      expect(res70.diagnostic.suggestion).toBe('service redis(database)[Redis Cache] in cloud_env');
      await applySuggestionAndVerifyParse(
        flagship70,
        res70.diagnostic.line,
        res70.diagnostic.suggestion
      );

      // Group, junction, reserved lowercased `Row` -> `_Row`, parent `in Region1`, edge & align
      const cases: [string, string, number, string][] = [
        ['group Backend(cloud)[Backend]', 'group backend(cloud)[Backend]', 2, 'group Backend'],
        ['junction LoadBalancer', 'junction loadBalancer', 2, 'junction LoadBalancer'],
        ['service Row(server)[Row]', 'service _Row(server)[Row]', 2, 'Row fallback _Row'],
      ];
      for (const [line, expectedTry, expectedLine, label] of cases) {
        const code = `architecture-beta\n  ${line}`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, label).toBe('ARCH_ID_DIRECTION_PREFIX');
        expect(diagnostic.line, label).toBe(expectedLine);
        expect(diagnostic.suggestion, label).toBe(expectedTry);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }

      // Parent after `in`
      const parentPrefix = [
        'architecture-beta',
        '  group region1(cloud)[Region]',
        '  service api(server)[API] in Region1',
      ].join('\n');
      const resParent = await parseAndCaptureError(parentPrefix);
      expect(resParent.diagnostic.code).toBe('ARCH_ID_DIRECTION_PREFIX');
      expect(resParent.diagnostic.line).toBe(3);
      expect(resParent.diagnostic.suggestion).toBe('service api(server)[API] in region1');
      await applySuggestionAndVerifyParse(
        parentPrefix,
        resParent.diagnostic.line,
        resParent.diagnostic.suggestion
      );

      // Edge endpoint
      const edgePrefix = [
        'architecture-beta',
        '  service redis(database)[Redis]',
        '  service api(server)[API]',
        '  api:R --> L:Redis',
      ].join('\n');
      const resEdge = await parseAndCaptureError(edgePrefix);
      expect(resEdge.diagnostic.code).toBe('ARCH_ID_DIRECTION_PREFIX');
      expect(resEdge.diagnostic.line).toBe(4);
      expect(resEdge.diagnostic.suggestion).toBe('api:R --> L:redis');
      await applySuggestionAndVerifyParse(
        edgePrefix,
        resEdge.diagnostic.line,
        resEdge.diagnostic.suggestion
      );

      // Align member
      const alignPrefix = [
        'architecture-beta',
        '  service api',
        '  service task',
        '  align row api Task',
      ].join('\n');
      const resAlign = await parseAndCaptureError(alignPrefix);
      expect(resAlign.diagnostic.code).toBe('ARCH_ID_DIRECTION_PREFIX');
      expect(resAlign.diagnostic.line).toBe(4);
      expect(resAlign.diagnostic.suggestion).toBe('align row api task');
      await applySuggestionAndVerifyParse(
        alignPrefix,
        resAlign.diagnostic.line,
        resAlign.diagnostic.suggestion
      );
    });

    it('catches reserved keywords and title* prefix hijack in ID slots (ARCH_RESERVED_KEYWORD_ID)', async () => {
      for (const line of [
        'service title_svc(server)[Title]',
        'service group(server)[Group]',
        'group in(cloud)[In]',
      ]) {
        const code = `architecture-beta\n  ${line}`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, line).toBe('ARCH_RESERVED_KEYWORD_ID');
        expect(diagnostic.line, line).toBe(2);
      }
    });
  });

  describe('Edge syntax mistakes (swapped ports, directions, arrows, {group}, missing ports)', () => {
    it('Flagship #71: catches swapped edge ports (db:L, R:web, both) with valid Try:', async () => {
      const flagship71 = [
        'architecture-beta',
        '  service web(server)[Web App]',
        '  service db(database)[Database]',
        '  %% Right-hand port must be L:db, not db:L',
        '  web:R --> db:L',
      ].join('\n');
      const res71 = await parseAndCaptureError(flagship71);
      expect(res71.diagnostic.code).toBe('ARCH_EDGE_SWAPPED_PORT');
      expect(res71.diagnostic.line).toBe(5);
      expect(res71.diagnostic.column).toBe(13);
      expect(res71.diagnostic.suggestion).toBe('web:R --> L:db');
      await applySuggestionAndVerifyParse(
        flagship71,
        res71.diagnostic.line,
        res71.diagnostic.suggestion
      );

      for (const [edgeLine, expectedTry] of [
        ['R:web --> L:db', 'web:R --> L:db'],
        ['R:web --> db:L', 'web:R --> L:db'],
        ['web:R -[SQL]-> db:L', 'web:R -[SQL]-> L:db'],
        ['web:R --> db{group}:L', 'web:R --> L:db{group}'],
      ] as const) {
        const code = `architecture-beta\n  group g1\n  group g2\n  service web in g1\n  service db in g2\n  ${edgeLine}`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, edgeLine).toBe('ARCH_EDGE_SWAPPED_PORT');
        expect(diagnostic.suggestion, edgeLine).toBe(expectedTry);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }
    });

    it('catches invalid port directions (lowercase, full words, unknown letter)', async () => {
      for (const [edgeLine, expectedTry] of [
        ['web:r --> l:db', 'web:R --> L:db'],
        ['web:right --> left:db', 'web:R --> L:db'],
        ['web:bottom --> top:db', 'web:B --> T:db'],
      ] as const) {
        const code = `architecture-beta\n  service web\n  service db\n  ${edgeLine}`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, edgeLine).toBe('ARCH_EDGE_INVALID_DIRECTION');
        expect(diagnostic.suggestion, edgeLine).toBe(expectedTry);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }

      const unknownDir = 'architecture-beta\n  service web\n  service db\n  web:X --> L:db';
      const resUnk = await parseAndCaptureError(unknownDir);
      expect(resUnk.diagnostic.code).toBe('ARCH_EDGE_INVALID_DIRECTION');
      expect(resUnk.diagnostic.suggestion).toBeUndefined();
    });

    it('catches {group} modifier misplacement and spelling errors (ARCH_GROUP_MODIFIER_SYNTAX)', async () => {
      for (const [edgeLine, expectedTry] of [
        ['web:R{group} --> L:db', 'web{group}:R --> L:db'],
        ['web:R --> {group}L:db', 'web:R --> L:db{group}'],
        ['web{GROUP}:R --> L:db', 'web{group}:R --> L:db'],
        ['web[group]:R --> L:db', 'web{group}:R --> L:db'],
      ] as const) {
        const code = `architecture-beta\n  group g1\n  group g2\n  service web in g1\n  service db in g2\n  ${edgeLine}`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, edgeLine).toBe('ARCH_GROUP_MODIFIER_SYNTAX');
        expect(diagnostic.suggestion, edgeLine).toBe(expectedTry);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }
    });

    it('catches edge arrow syntax mistakes (single/triple dash, double-dash label, pipe label, dotted/thick)', async () => {
      for (const [edgeLine, expectedTry] of [
        ['web:R -> L:db', 'web:R --> L:db'],
        ['web:R ---> L:db', 'web:R --> L:db'],
        ['web:R --[HTTP]--> L:db', 'web:R -[HTTP]-> L:db'],
        ['web:R <--[Sync]--> L:db', 'web:R <-[Sync]-> L:db'],
        ['web:R -->|HTTP| L:db', 'web:R -[HTTP]-> L:db'],
        ['web:R -- "HTTP" --> L:db', 'web:R -[HTTP]-> L:db'],
        ['web:R -.-> L:db', 'web:R --> L:db'],
        ['web:R ==> L:db', 'web:R --> L:db'],
      ] as const) {
        const code = `architecture-beta\n  service web\n  service db\n  ${edgeLine}`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, edgeLine).toBe('ARCH_EDGE_ARROW_SYNTAX');
        expect(diagnostic.suggestion, edgeLine).toBe(expectedTry);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }
    });

    it('catches missing edge ports (flowchart-style edges) with opposite-port Try:', async () => {
      for (const [edgeLine, expectedTry] of [
        ['web --> db', 'web:R --> L:db'],
        ['web:B --> db', 'web:B --> T:db'],
        ['web --> T:db', 'web:B --> T:db'],
      ] as const) {
        const code = `architecture-beta\n  service web\n  service db\n  ${edgeLine}`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, edgeLine).toBe('ARCH_EDGE_MISSING_PORT');
        expect(diagnostic.suggestion, edgeLine).toBe(expectedTry);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }
    });
  });

  describe('Declaration, keyword, comment, align & title/acc syntax mistakes', () => {
    it('catches // / # comments (ARCH_COMMENT_SYNTAX) and trailing ; (ARCH_TRAILING_SEMICOLON)', async () => {
      const slashComment = 'architecture-beta\n  // API layer\n  service api(server)[API]';
      const resCmt = await parseAndCaptureError(slashComment);
      expect(resCmt.diagnostic.code).toBe('ARCH_COMMENT_SYNTAX');
      expect(resCmt.diagnostic.suggestion).toBe('%% API layer');
      await applySuggestionAndVerifyParse(
        slashComment,
        resCmt.diagnostic.line,
        resCmt.diagnostic.suggestion
      );

      const trailingSemi = 'architecture-beta\n  service api(server)[API];';
      const resSemi = await parseAndCaptureError(trailingSemi);
      expect(resSemi.diagnostic.code).toBe('ARCH_TRAILING_SEMICOLON');
      expect(resSemi.diagnostic.suggestion).toBe('service api(server)[API]');
      await applySuggestionAndVerifyParse(
        trailingSemi,
        resSemi.diagnostic.line,
        resSemi.diagnostic.suggestion
      );
    });

    it('catches unsupported Mermaid/block syntax (subgraph, end, direction, style, group {)', async () => {
      for (const line of [
        'subgraph vpc',
        'direction LR',
        'style api fill:#f00',
        'classDef red fill:#f00',
        '}',
      ]) {
        const code = `architecture-beta\n  service api\n  ${line}`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, line).toBe('ARCH_UNSUPPORTED_STATEMENT');
      }

      const groupBrace = 'architecture-beta\n  group vpc(cloud)[VPC] {';
      const resBrace = await parseAndCaptureError(groupBrace);
      expect(resBrace.diagnostic.code).toBe('ARCH_UNSUPPORTED_STATEMENT');
      expect(resBrace.diagnostic.suggestion).toBe('group vpc(cloud)[VPC]');
      await applySuggestionAndVerifyParse(
        groupBrace,
        resBrace.diagnostic.line,
        resBrace.diagnostic.suggestion
      );
    });

    it('catches case-mismatched keywords (Service, Group, Junction, IN, align ROW)', async () => {
      for (const [line, expectedTry] of [
        ['Service api(server)[API]', 'service api(server)[API]'],
        ['GROUP vpc(cloud)[VPC]', 'group vpc(cloud)[VPC]'],
        ['Junction j1', 'junction j1'],
        ['service api(server)[API] IN vpc', 'service api(server)[API] in vpc'],
        ['align ROW api db', 'align row api db'],
      ] as const) {
        const code = `architecture-beta\n  group vpc(cloud)[VPC]\n  service db\n  ${line}`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, line).toBe('ARCH_KEYWORD_CASE');
        expect(diagnostic.suggestion, line).toBe(expectedTry);
        if (!line.startsWith('GROUP') && !line.startsWith('align')) {
          await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
        }
      }
    });

    it('catches missing ID, icon syntax, title syntax, clause order & invalid ID', async () => {
      // Missing ID
      const resMissing = await parseAndCaptureError('architecture-beta\n  service (server)[API]');
      expect(resMissing.diagnostic.code).toBe('ARCH_MISSING_ID');

      // Icon syntax
      for (const [line, expectedTry] of [
        ['service api()[API]', 'service api[API]'],
        ['service api( cloud )[API]', 'service api(cloud)[API]'],
        ['service api("server")[API]', 'service api(server)[API]'],
        ['service api(aws.s3)[API]', 'service api(aws:s3)[API]'],
        ['service api(server[API]', 'service api(server)[API]'],
        ['junction j1(server)', 'junction j1'],
      ] as const) {
        const code = `architecture-beta\n  ${line}`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, line).toBe('ARCH_ICON_SYNTAX');
        expect(diagnostic.suggestion, line).toBe(expectedTry);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }

      // Non-ASCII icon -> hint-only
      const cjkIcon = await parseAndCaptureError('architecture-beta\n  service api(服务器)[API]');
      expect(cjkIcon.diagnostic.code).toBe('ARCH_ICON_SYNTAX');
      expect(cjkIcon.diagnostic.suggestion).toBeUndefined();

      // Title syntax
      for (const [line, expectedTry] of [
        ['service api(server)[]', 'service api(server)'],
        ['service api(server)[App [v2]]', 'service api(server)["App [v2]"]'],
        ['service api(server)[My API', 'service api(server)[My API]'],
      ] as const) {
        const code = `architecture-beta\n  ${line}`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, line).toBe('ARCH_TITLE_SYNTAX');
        expect(diagnostic.suggestion, line).toBe(expectedTry);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }

      // Clause order
      for (const [line, expectedTry] of [
        ['service api[API](server)', 'service api(server)[API]'],
        ['service api in vpc (server)[API]', 'service api(server)[API] in vpc'],
      ] as const) {
        const code = `architecture-beta\n  group vpc\n  ${line}`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, line).toBe('ARCH_CLAUSE_ORDER');
        expect(diagnostic.suggestion, line).toBe(expectedTry);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }
      const groupIconText = await parseAndCaptureError('architecture-beta\n  group g "Cloud"[G]');
      expect(groupIconText.diagnostic.code).toBe('ARCH_CLAUSE_ORDER');

      // Invalid ID
      for (const [line, expectedTry] of [
        ['service api-(server)[API]', 'service api(server)[API]'],
        ['service -api(server)[API]', 'service api(server)[API]'],
        ['service api.v1(server)[API]', 'service api_v1(server)[API]'],
        ['service "api"(server)[API]', 'service api(server)[API]'],
      ] as const) {
        const code = `architecture-beta\n  ${line}`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, line).toBe('ARCH_INVALID_ID');
        expect(diagnostic.suggestion, line).toBe(expectedTry);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }
    });

    it('catches align syntax & title/accTitle/accDescr syntax mistakes', async () => {
      for (const [line, expectedTry] of [
        ['align horizontal a b', 'align row a b'],
        ['align vertical a b', 'align column a b'],
        ['align row a, b', 'align row a b'],
      ] as const) {
        const code = `architecture-beta\n  service a\n  service b\n  ${line}`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, line).toBe('ARCH_ALIGN_SYNTAX');
        expect(diagnostic.suggestion, line).toBe(expectedTry);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }

      const alignOne = await parseAndCaptureError('architecture-beta\n  service a\n  align row a');
      expect(alignOne.diagnostic.code).toBe('ARCH_ALIGN_SYNTAX');

      for (const [line, expectedTry] of [
        ['title: My Architecture', 'title My Architecture'],
        ['accTitle Cloud Architecture', 'accTitle: Cloud Architecture'],
        ['accDescr Core services diagram', 'accDescr: Core services diagram'],
      ] as const) {
        const code = `architecture-beta\n  ${line}\n  service a`;
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, line).toBe('ARCH_TITLE_ACC_SYNTAX');
        expect(diagnostic.suggestion, line).toBe(expectedTry);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }
    });
  });

  describe('Zero-FP CJK / Full-Width Punctuation Diagnostics', () => {
    it('Flagship #72: catches full-width colon after L with exact visualColumn (+8 CJK shift) & valid Try:', async () => {
      const flagship72 = [
        'architecture-beta',
        '  service app(server)[应用服务]',
        '  service db(database)[数据库]',
        '  %% Full-width colon breaks right port syntax',
        '  app:R -[同步数据（主从）]-> L：db',
      ].join('\n');

      const { diagnostic } = await parseAndCaptureError(flagship72);
      expect(diagnostic.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(diagnostic.line).toBe(5);
      expect(diagnostic.column).toBe(24);
      expect(diagnostic.visualColumn).toBe(32);
      expect(diagnostic.suggestion).toBe('app:R -[同步数据（主从）]-> L:db');
      await applySuggestionAndVerifyParse(flagship72, diagnostic.line, diagnostic.suggestion);
    });

    it('repairs all fullwidth architecture syntax forms with 100% live-parse-verified Try:', async () => {
      const fwCases: [string, string, string][] = [
        [
          'fullwidth parens & brackets & trailing semicolon',
          'architecture-beta\n  service app（logos：aws-s3）【核心服务（主）】；',
          'service app(logos:aws-s3)[核心服务（主）]',
        ],
        [
          'fullwidth curly quotes iconText',
          'architecture-beta\n  service app “网关（入口）”[应用服务]',
          'service app "网关（入口）"[应用服务]',
        ],
        [
          'fullwidth braces {group} and fullwidth direction letters',
          'architecture-beta\n  group g1\n  group g2\n  service a in g1\n  service b in g2\n  a｛group｝:ｒ ——> ｌ：b',
          'a{group}:R --> L:b',
        ],
        [
          'symmetric labeled-edge single-dash rule (-[标签]——>)',
          'architecture-beta\n  service a\n  service b\n  a:R -[同步数据（主从）]——> L:b',
          'a:R -[同步数据（主从）]-> L:b',
        ],
        [
          'symmetric labeled-edge single-dash rule (<——[标签]-)',
          'architecture-beta\n  service a\n  service b\n  a:R <——[同步数据]- L:b',
          'a:R <-[同步数据]- L:b',
        ],
        [
          'fullwidth title： -> space',
          'architecture-beta\n  title：核心架构图（生产）\n  service a',
          'title 核心架构图（生产）',
        ],
        [
          'fullwidth accTitle： stops after colon',
          'architecture-beta\n  accTitle：系统架构（一）：生产\n  service a',
          'accTitle:系统架构（一）：生产',
        ],
        [
          'fullwidth accDescr ｛...｝',
          'architecture-beta\n  accDescr ｛核心服务说明（主）｝\n  service a',
          'accDescr {核心服务说明（主）}',
        ],
        [
          'fullwidth comma in align',
          'architecture-beta\n  service a\n  service b\n  align row a，b',
          'align row a b',
        ],
        [
          'ideographic space U+3000',
          'architecture-beta\n  service\u3000app(server)[应用]',
          'service app(server)[应用]',
        ],
        [
          'ASCII [ closed by fullwidth 】',
          'architecture-beta\n  service app(server)[应用服务】',
          'service app(server)[应用服务]',
        ],
      ];

      for (const [label, code, expectedTry] of fwCases) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, label).toBe('FULLWIDTH_PUNCTUATION');
        expect(diagnostic.suggestion, label).toBe(expectedTry);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }
    });

    it('maintains 100% zero false positives on valid CJK across all allowlisted contexts', async () => {
      // Valid CJK brackets inside ASCII `[...]` (`[【核心】服务]`) must NOT trigger FULLWIDTH_PUNCTUATION
      // when another syntax error exists on the same line (e.g. direction-prefix ID `Redis`)!
      const codeSameLine = [
        'architecture-beta',
        '  service Redis(database)[【核心】缓存（主）：v2]',
      ].join('\n');
      const resSame = await parseAndCaptureError(codeSameLine);
      expect(resSame.diagnostic.code).toBe('ARCH_ID_DIRECTION_PREFIX');
      expect(resSame.diagnostic.suggestion).toBe('service redis(database)[【核心】缓存（主）：v2]');
      await applySuggestionAndVerifyParse(
        codeSameLine,
        resSame.diagnostic.line,
        resSame.diagnostic.suggestion
      );

      // Valid CJK on earlier lines must never mask a syntax error on a later line via Step 8 body fallback
      const codeBodyFallback = [
        'architecture-beta',
        '  title 核心架构：生产（主）',
        '  accTitle: 架构图：核心（主）',
        '  accDescr {',
        '    说明：主从架构（高可用），全角标点；',
        '  }',
        '  service app "网关（入口）：v1"[核心服务（主）]',
        '  service db(database)[数据库：主库]',
        '  app:R --> db:L',
      ].join('\n');
      const resBody = await parseAndCaptureError(codeBodyFallback);
      expect(resBody.diagnostic.code).toBe('ARCH_EDGE_SWAPPED_PORT');
      expect(resBody.diagnostic.line).toBe(9);
      expect(resBody.diagnostic.suggestion).toBe('app:R --> L:db');
      await applySuggestionAndVerifyParse(
        codeBodyFallback,
        resBody.diagnostic.line,
        resBody.diagnostic.suggestion
      );
    });

    it('keeps diagnostic latency strictly O(N) (< 50ms) on a 30KB architecture diagram with a late syntax error', () => {
      const lines = ['architecture-beta', '  group root(cloud)[Root]'];
      for (let i = 0; i < 750; i++) {
        lines.push(`  service svc_${i}(server)[服务（${i}）] in root`);
      }
      lines.push('  svc_0:R --> svc_749:L');
      const payload = lines.join('\n');
      expect(payload.length).toBeGreaterThan(30_000);

      const t0 = performance.now();
      const diag = buildErrorDiagnostic(new Error('Parse error on line 753, column 15'), payload, {
        diagramType: 'architecture',
      });
      const elapsed = performance.now() - t0;
      expect(diag.code).toBe('ARCH_EDGE_SWAPPED_PORT');
      expect(diag.line).toBe(753);
      expect(diag.suggestion).toBe('svc_0:R --> L:svc_749');
      expect(elapsed).toBeLessThan(50);
    });

    it('fixes all PR #2U-2 audit regressions (P1 #1-#4 + P2 #1-#2) and stays < 50ms on 20KB stress payloads', async () => {
      // P1 #1: 20KB ReDoS / O(L^2) stress payloads must stay strictly linear (< 50ms)
      for (const payload of [
        `architecture-beta\n  a:R${'-'.repeat(20_000)}=`,
        `architecture-beta\n  service a ${'【'.repeat(20_000)}`,
        `architecture-beta\n  service a ${'“'.repeat(20_000)}`,
      ]) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error('Parse error on line 2, column 3'), payload, {
          diagramType: 'architecture',
        });
        const elapsed = performance.now() - t0;
        expect(diag).toBeDefined();
        expect(elapsed).toBeLessThan(50);
      }

      // P1 #2: balanced 【...】 inside unclosed ASCII [...] must go to ARCH_TITLE_SYNTAX, never corrupt 【...】
      for (const [code, expectedTry] of [
        ['architecture-beta\n  service a(server)[【核心】', 'service a(server)[【核心】]'],
        ['architecture-beta\n  service a(server)[【核心】服务', 'service a(server)[【核心】服务]'],
      ] as const) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, code).toBe('ARCH_TITLE_SYNTAX');
        expect(diagnostic.suggestion, code).toBe(expectedTry);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }

      // P1 #3: declaration checks must never match inside "iconText" or [Title] strings
      const signInTitle =
        'architecture-beta\n  group vpc\n  service auth(server)[Sign In Flow] IN vpc';
      const resSignIn1 = await parseAndCaptureError(signInTitle);
      expect(resSignIn1.diagnostic.code).toBe('ARCH_KEYWORD_CASE');
      expect(resSignIn1.diagnostic.suggestion).toBe('service auth(server)[Sign In Flow] in vpc');
      await applySuggestionAndVerifyParse(
        signInTitle,
        resSignIn1.diagnostic.line,
        resSignIn1.diagnostic.suggestion
      );

      const signInQuote = 'architecture-beta\n  group vpc\n  service auth "Sign In Flow" IN vpc';
      const resSignIn2 = await parseAndCaptureError(signInQuote);
      expect(resSignIn2.diagnostic.code).toBe('ARCH_KEYWORD_CASE');
      expect(resSignIn2.diagnostic.suggestion).toBe('service auth "Sign In Flow" in vpc');
      await applySuggestionAndVerifyParse(
        signInQuote,
        resSignIn2.diagnostic.line,
        resSignIn2.diagnostic.suggestion
      );

      const unclosedInRedis = 'architecture-beta\n  service api(server)[Stored in Redis';
      const resUnclosed = await parseAndCaptureError(unclosedInRedis);
      expect(resUnclosed.diagnostic.code).toBe('ARCH_TITLE_SYNTAX');
      expect(resUnclosed.diagnostic.suggestion).toBe('service api(server)[Stored in Redis]');
      await applySuggestionAndVerifyParse(
        unclosedInRedis,
        resUnclosed.diagnostic.line,
        resUnclosed.diagnostic.suggestion
      );

      const iconTextParens = 'architecture-beta\n  service api "Gateway (主)"[App [v2]]';
      const resIconParens = await parseAndCaptureError(iconTextParens);
      expect(resIconParens.diagnostic.code).toBe('ARCH_TITLE_SYNTAX');
      expect(resIconParens.diagnostic.suggestion).toBe('service api "Gateway (主)"["App [v2]"]');
      await applySuggestionAndVerifyParse(
        iconTextParens,
        resIconParens.diagnostic.line,
        resIconParens.diagnostic.suggestion
      );

      const iconTextBrackets = 'architecture-beta\n  service api "Gateway [v2]"[App [v3]]';
      const resIconBrackets = await parseAndCaptureError(iconTextBrackets);
      expect(resIconBrackets.diagnostic.code).toBe('ARCH_TITLE_SYNTAX');
      expect(resIconBrackets.diagnostic.suggestion).toBe('service api "Gateway [v2]"["App [v3]"]');
      await applySuggestionAndVerifyParse(
        iconTextBrackets,
        resIconBrackets.diagnostic.line,
        resIconBrackets.diagnostic.suggestion
      );

      // P1 #4: align comment handling (1-member + comment, comma preservation inside comment)
      const alignOneComment = 'architecture-beta\n  service a\n  align row a %% note';
      const resAlign1 = await parseAndCaptureError(alignOneComment);
      expect(resAlign1.diagnostic.code).toBe('ARCH_ALIGN_SYNTAX');

      const alignCommaComment =
        'architecture-beta\n  service a\n  service b\n  align row a, b %% a, b';
      const resAlign2 = await parseAndCaptureError(alignCommaComment);
      expect(resAlign2.diagnostic.code).toBe('ARCH_ALIGN_SYNTAX');
      expect(resAlign2.diagnostic.suggestion).toBe('align row a b %% a, b');
      await applySuggestionAndVerifyParse(
        alignCommaComment,
        resAlign2.diagnostic.line,
        resAlign2.diagnostic.suggestion
      );

      // P2 #1: no duplicate space after leading %%{init:{}}%% directive in Step 7 Try:
      const leadingDir = 'architecture-beta\n  %%{init:{}}%% service Redis(database)[Redis]';
      const resDir = await parseAndCaptureError(leadingDir);
      expect(resDir.diagnostic.code).toBe('ARCH_ID_DIRECTION_PREFIX');
      expect(resDir.diagnostic.suggestion).toBe('%%{init:{}}%% service redis(database)[Redis]');
      await applySuggestionAndVerifyParse(
        leadingDir,
        resDir.diagnostic.line,
        resDir.diagnostic.suggestion
      );

      // P2 #2: swapped [Title](icon) with quoted nested brackets
      const swappedQuoted = 'architecture-beta\n  service a["App [v2]"](server)';
      const resSwapped = await parseAndCaptureError(swappedQuoted);
      expect(resSwapped.diagnostic.code).toBe('ARCH_CLAUSE_ORDER');
      expect(resSwapped.diagnostic.suggestion).toBe('service a(server)["App [v2]"]');
      await applySuggestionAndVerifyParse(
        swappedQuoted,
        resSwapped.diagnostic.line,
        resSwapped.diagnostic.suggestion
      );
    });
  });
});
