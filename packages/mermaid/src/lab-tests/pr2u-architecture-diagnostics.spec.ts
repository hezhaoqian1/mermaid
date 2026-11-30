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
