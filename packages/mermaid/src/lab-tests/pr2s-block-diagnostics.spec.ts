// cspell:ignore fullwidth
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import mermaidAPI from '../mermaidAPI.js';
import {
  buildErrorDiagnostic,
  isBlockDiagram,
  scanBlockStructure,
  simulatePatchedBlock,
  type DiagnosticError,
  type MermaidErrorDiagnostic,
} from '../errorDiagnostics.js';

const setupDom = () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="graph-div"></div></body></html>');
  const win = dom.window;
  Object.defineProperty(globalThis, 'window', { value: win, configurable: true });
  Object.defineProperty(globalThis, 'document', { value: win.document, configurable: true });
  Object.defineProperty(globalThis, 'DOMParser', { value: win.DOMParser, configurable: true });
  // Minimal SVG getBBox shim for jsdom block rendering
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
    await mermaidAPI.render(`blk-diag-${idSuffix}`, code);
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

const collectBlockE2eFixtures = (): { name: string; content: string }[] => {
  const baseDir = path.resolve(process.cwd(), 'e2e/diagrams/block');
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

describe('PR #2S-1: block-beta Diagnostics Foundation', () => {
  beforeAll(() => {
    setupDom();
    mermaidAPI.initialize({ startOnLoad: false, securityLevel: 'strict' });
  });

  describe('isBlockDiagram detection & exclusion guards', () => {
    it('identifies block and block-beta headers while excluding unrelated English words even when detector matched block', () => {
      expect(isBlockDiagram('block', 'block-beta')).toBe(true);
      expect(isBlockDiagram('block-beta', 'block-beta')).toBe(true);
      expect(isBlockDiagram('block', 'block')).toBe(true);
      expect(isBlockDiagram(undefined, 'block-beta')).toBe(true);
      expect(isBlockDiagram(undefined, '  %%{init:{}}%% BlockDiagram')).toBe(true);
      expect(isBlockDiagram(undefined, 'Block_beta')).toBe(true);
      expect(isBlockDiagram(undefined, 'Block:grp')).toBe(true);

      // Strict exclusions — blockDetector.ts has no `\b`, so diagramType can be 'block' even for English words!
      for (const word of [
        'blockchain',
        'Blockchain',
        'blocker',
        'Blocker',
        'blocking',
        'blocked',
        'blockade',
        'blockbuster',
        'blocky',
      ]) {
        expect(isBlockDiagram('block', word), `Must exclude '${word}' with dt='block'`).toBe(false);
        expect(isBlockDiagram(undefined, word), `Must exclude '${word}' with dt=undefined`).toBe(
          false
        );
      }

      expect(isBlockDiagram('error', 'block-beta')).toBe(false);
      expect(isBlockDiagram('flowchart', 'flowchart TD')).toBe(false);
    });
  });

  describe('Step 4 & parsed-path header normalization and aliases', () => {
    it('diagnoses case-mismatch, typo, alias, and Block:foo headers cleanly without false matches on Blocker/Blockchain', async () => {
      const caseHeaders = [
        {
          code: 'Block-Beta\n  A["Hello"]',
          wantCode: 'HEADER_CASE_MISMATCH',
          wantTry: 'block-beta',
        },
        {
          code: 'BLOCK-BETA\n  A["Hello"]',
          wantCode: 'HEADER_CASE_MISMATCH',
          wantTry: 'block-beta',
        },
        { code: 'Block\n  A["Hello"]', wantCode: 'HEADER_CASE_MISMATCH', wantTry: 'block' },
        {
          code: 'Block-Beta:\n  A["Hello"]',
          wantCode: 'HEADER_CASE_MISMATCH',
          wantTry: 'block-beta',
        },
        {
          code: 'BlockDiagram\n  A["Hello"]',
          wantCode: 'BLOCK_HEADER_SYNTAX',
          wantTry: 'block-beta',
        },
        {
          code: 'Block-Diagram\n  A["Hello"]',
          wantCode: 'BLOCK_HEADER_SYNTAX',
          wantTry: 'block-beta',
        },
        {
          code: 'Block_beta\n  A["Hello"]',
          wantCode: 'BLOCK_HEADER_SYNTAX',
          wantTry: 'block-beta',
        },
        {
          code: 'BlockChart\n  A["Hello"]',
          wantCode: 'BLOCK_HEADER_SYNTAX',
          wantTry: 'block-beta',
        },
        { code: 'Blocks\n  A["Hello"]', wantCode: 'BLOCK_HEADER_SYNTAX', wantTry: 'block-beta' },
        {
          code: 'blck-beta\n  A["Hello"]',
          wantCode: 'UNKNOWN_DIAGRAM_TYPO',
          wantTry: 'block-beta',
        },
        { code: 'blok\n  A["Hello"]', wantCode: 'UNKNOWN_DIAGRAM_TYPO', wantTry: 'block' },
      ];
      for (const { code, wantCode, wantTry } of caseHeaders) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, `Wrong code for:\n${code}`).toBe(wantCode);
        expect(diagnostic.line).toBe(1);
        expect(diagnostic.suggestion).toBe(wantTry);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }

      // `Block:foo`, `Block:1`, `Block:前端` on line 1 must report BLOCK_HEADER_SYNTAX (NOT HEADER_CASE_MISMATCH!)
      for (const capColonCode of [
        'Block:foo\n  A\nend',
        'Block:1\n  A\nend',
        'Block:前端\n  A\nend',
      ]) {
        const { diagnostic: capColon } = await parseAndCaptureError(capColonCode);
        expect(capColon.code, `Expected BLOCK_HEADER_SYNTAX for:\n${capColonCode}`).toBe(
          'BLOCK_HEADER_SYNTAX'
        );
        expect(capColon.line).toBe(1);
        expect(capColon.hint).toContain('composite');
        expect(capColon.suggestion).toBeUndefined();
      }

      // Lowercase aliases that match blockDetector (`diagramType: 'block'`) must emit BLOCK_HEADER_SYNTAX + `Try: block-beta`
      for (const lowAlias of [
        'blockDiagram\n  A["Hi"]',
        'block_beta\n  A["Hi"]',
        'blockChart\n  A["Hi"]',
        'block-diagram\n  A["Hi"]',
        'blocks\n  A["Hi"]',
      ]) {
        const { diagnostic: dLow } = await parseAndCaptureError(lowAlias);
        expect(dLow.code, `Expected BLOCK_HEADER_SYNTAX for:\n${lowAlias}`).toBe(
          'BLOCK_HEADER_SYNTAX'
        );
        expect(dLow.line).toBe(1);
        expect(dLow.suggestion).toBe('block-beta');
        await applySuggestionAndVerifyParse(lowAlias, dLow.line, dLow.suggestion);
      }

      // Valid `block-beta;` / `block-beta：` / `block-beta；` headers must NOT hijack body errors on line 2!
      for (const validHdrBodyErr of [
        'block-beta;\n  A[Unquoted]',
        'block-beta：\n  A[Unquoted]',
        'block-beta；\n  A[Unquoted]',
      ]) {
        const { diagnostic: dBody } = await parseAndCaptureError(validHdrBodyErr);
        expect(dBody.code, `Must not hijack body error on:\n${validHdrBodyErr}`).not.toBe(
          'BLOCK_HEADER_SYNTAX'
        );
        expect(dBody.line).toBe(2);
      }

      // Lowercase `block:foo` hits blockDetector (`diagramType: 'block'`) -> parsed-path BLOCK_HEADER_SYNTAX
      const { diagnostic: lowColon } = await parseAndCaptureError('block:foo\n  A\nend');
      expect(lowColon.code).toBe('BLOCK_HEADER_SYNTAX');
      expect(lowColon.line).toBe(1);
      expect(lowColon.hint).toContain('composite');

      // `block-beta:` parsed-path punctuation fix
      const colonHdr = 'block-beta:\n  A["Hi"]';
      const { diagnostic: dColon } = await parseAndCaptureError(colonHdr);
      expect(dColon.code).toBe('BLOCK_HEADER_SYNTAX');
      expect(dColon.line).toBe(1);
      expect(dColon.suggestion).toBe('block-beta');
      await applySuggestionAndVerifyParse(colonHdr, dColon.line, dColon.suggestion);

      // Bare `%%` before header
      const { diagnostic: dBare } = await parseAndCaptureError('%%\nblock-beta\n  A');
      expect(dBare.code).toBe('BLOCK_HEADER_SYNTAX');
      expect(dBare.line).toBe(1);
      expect(dBare.hint).toContain('%%');

      // Empty diagram body
      const { diagnostic: dEmpty } = await parseAndCaptureError('block-beta\n  %% only comment');
      expect(dEmpty.code).toBe('BLOCK_EMPTY_DIAGRAM');
      expect(dEmpty.line).toBe(1);

      // Capitalized English words must NEVER falsely suggest `block`
      for (const word of ['Blocker\n  A', 'Blocked\n  A', 'Blockchain\n  A', 'Blocky\n  A']) {
        const { diagnostic } = await parseAndCaptureError(word);
        expect(diagnostic.code, `Must NOT suggest block for:\n${word}`).toBe('UNKNOWN_DIAGRAM');
      }
    });
  });

  describe('Zero-allocation O(N) live-parity scanner (`scanBlockStructure`)', () => {
    it('achieves 100% live parse parity across all E2E block diagram fixtures', async () => {
      const fixtures = collectBlockE2eFixtures();
      expect(fixtures.length).toBeGreaterThanOrEqual(40);

      for (const { name, content } of fixtures) {
        const liveOk = await mermaidAPI.parse(content);
        expect(liveOk, `Live parse failed on fixture ${name}`).toBeTruthy();

        const rawLines = content.replace(/\r\n?/g, '\n').split('\n');
        let headerIdx = 0;
        if (rawLines[0]?.trim() === '---') {
          for (let i = 1; i < rawLines.length; i++) {
            if (rawLines[i].trim() === '---') {
              headerIdx = i + 1;
              break;
            }
          }
        }
        while (
          headerIdx < rawLines.length &&
          (rawLines[headerIdx].trim().length === 0 || rawLines[headerIdx].trim().startsWith('%%'))
        ) {
          headerIdx++;
        }
        const st = scanBlockStructure(rawLines, headerIdx);
        expect(
          st.valid,
          `scanBlockStructure diverged on valid fixture ${name} (firstError=${JSON.stringify(st.firstError)})`
        ).toBe(true);
        expect(st.styleError, `Unexpected styleError on fixture ${name}`).toBeUndefined();
        expect(
          st.columnsZeroError,
          `Unexpected columnsZeroError on fixture ${name}`
        ).toBeUndefined();
      }
    });

    it('agrees 1:1 with live mermaidAPI.parse() on quirky valid and invalid block constructs', async () => {
      const validCases = [
        'block-beta\n  A["Hello"]\n  style root fill:#eee',
        'block-beta\n  class A hot\n  style A fill:#f00',
        'block-beta\n  style Undeclared\n  A',
        'block-beta\n  columns 0\n  classDef c1 fill:#f00',
        'block-beta\n  A\n  block:A\n    columns 0\n    B\n  end',
        'block-beta\n  A["<span class="x">Hi</span>"]',
        'block-beta\n  columns auto\n  A:2 --> B\n  C -- "label" --> D',
        'block-beta\n  arr<["Go"]>(right, down)\n  space:2\n  前端["登录"]',
      ];
      for (const code of validCases) {
        const ok = await mermaidAPI.parse(code);
        expect(ok, `Expected live parse PASS:\n${code}`).toBeTruthy();
        const st = scanBlockStructure(code.split('\n'), 0);
        expect(st.valid, `Scanner should accept valid case:\n${code}`).toBe(true);
        expect(st.styleError, `No runtime styleError expected:\n${code}`).toBeUndefined();
        expect(
          st.columnsZeroError,
          `No runtime columnsZeroError expected:\n${code}`
        ).toBeUndefined();
      }

      const invalidCases = [
        'block-beta\n  A[Unquoted]',
        'block-beta\n  A[""]',
        'block-beta\n  A["`markdown`"]',
        'block-beta\n  A --> B:2',
        'block-beta\n  block\n  end',
        'block-beta\n  block:g1\n    A',
        'block-beta\n  A\n  end',
        'block-beta\n  classDef DEFAULT fill:#f00',
        'block-beta\n  classDef c1',
        'block-beta\n  A["unclosed',
      ];
      for (const code of invalidCases) {
        await expect(
          mermaidAPI.parse(code),
          `Expected live parse FAIL:\n${code}`
        ).rejects.toThrow();
        const st = scanBlockStructure(code.split('\n'), 0);
        expect(st.valid, `Scanner should reject invalid case:\n${code}`).toBe(false);
      }

      // Single-line simulation check
      const rawLines = ['block-beta', '  columns 0', '  A["Box"]'];
      expect(simulatePatchedBlock(rawLines, 0, 2, '  columns 1', true)).toBe(true);
      expect(simulatePatchedBlock(rawLines, 0, 2, '  columns 0', true)).toBe(false);
    });
  });

  describe('Runtime DB & Layout domain diagnostics (`@loc` WeakMap + Step 5)', () => {
    it('diagnoses BLOCK_STYLE_UNDECLARED with typo suggestion past YAML frontmatter and preserves D-011 error contract', async () => {
      const code = [
        '---',
        'title: API Blocks',
        '---',
        '%% Service nodes',
        'block-beta',
        '  columns 2',
        '  ApiGateway["API Gateway"]',
        '  Database["Primary DB"]',
        '  style ApiGatewy fill:#ffe4b5,stroke:#d97706',
      ].join('\n');

      const { error, diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('BLOCK_STYLE_UNDECLARED');
      expect(diagnostic.line).toBe(9);
      expect(diagnostic.column).toBe(9);
      expect(diagnostic.hint).toContain("Did you mean 'ApiGateway'?");
      expect(diagnostic.suggestion).toBe('style ApiGateway fill:#ffe4b5,stroke:#d97706');
      // D-011 lock: original TypeError preserved unmodified without synthetic hash
      expect(error).toBeInstanceOf(TypeError);
      expect(error.message).toMatch(/styles/i);
      expect('hash' in error).toBe(false);

      await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);

      // Non-`\w+` IDs (`api.gateway`, `A.1`) are illegal in `style` -> must NOT be recommended in `Did you mean`!
      const dottedCode = 'block-beta\n  api.gateway\n  style api_gateway fill:#f00';
      const { diagnostic: dDotted } = await parseAndCaptureError(dottedCode);
      expect(dDotted.code).toBe('BLOCK_STYLE_UNDECLARED');
      expect(dDotted.line).toBe(3);
      expect(dDotted.hint).not.toContain("Did you mean 'api.gateway'");
      expect(dDotted.suggestion).toBeUndefined();

      // Chained edge `A --> B --> C` drops `A` and `B` from blockDatabase (only `C` is stored) -> live parity!
      for (const droppedId of ['A', 'B']) {
        const chainedErr = `block-beta\n  A --> B --> C\n  style ${droppedId} fill:#f00`;
        const { diagnostic: dChain } = await parseAndCaptureError(chainedErr);
        expect(dChain.code, `Expected BLOCK_STYLE_UNDECLARED for dropped '${droppedId}'`).toBe(
          'BLOCK_STYLE_UNDECLARED'
        );
        expect(dChain.line).toBe(3);
        expect(
          simulatePatchedBlock(chainedErr.split('\n'), 0, 3, `  style ${droppedId} fill:#f00`, true)
        ).toBe(false);
      }
      expect(
        await mermaidAPI.parse('block-beta\n  A --> B --> C\n  style C fill:#f00')
      ).toBeTruthy();
      expect(
        scanBlockStructure(['block-beta', '  A --> B --> C', '  style C fill:#f00'], 0).styleError
      ).toBeUndefined();
    });

    it('diagnoses BLOCK_STYLE_FORWARD_REF when styling a block before its declaration', async () => {
      const code = ['block-beta', '  style ServiceA fill:#f9f', '  ServiceA["Auth"]'].join('\n');

      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('BLOCK_STYLE_FORWARD_REF');
      expect(diagnostic.line).toBe(2);
      expect(diagnostic.column).toBe(9);
      expect(diagnostic.hint).toContain('line 3');
    });

    it('diagnoses BLOCK_STYLE_MULTI_TARGET on comma-separated style targets', async () => {
      const code = [
        'block-beta',
        '  A["Alpha"]',
        '  B["Beta"]',
        '  style A,B fill:#f9f,stroke:#333',
      ].join('\n');

      const { diagnostic } = await parseAndCaptureError(code);
      expect(diagnostic.code).toBe('BLOCK_STYLE_MULTI_TARGET');
      expect(diagnostic.line).toBe(4);
      expect(diagnostic.column).toBe(9);
      expect(diagnostic.hint).toContain('classDef');
    });

    it('diagnoses BLOCK_COLUMNS_ZERO at root, inside composites, and on integer overflow via live render() with @loc WeakMap', async () => {
      // 1. Root columns 0 past YAML frontmatter + comment
      const rootZero = [
        '---',
        'title: Grid Layout',
        '---',
        '%% Zero columns crash',
        'block-beta',
        '  columns 0',
        '  A["Box A"]',
      ].join('\n');
      const { error: errRoot, diagnostic: diagRoot } = await renderAndCaptureError(
        rootZero,
        'root-zero'
      );
      expect(diagRoot.code).toBe('BLOCK_COLUMNS_ZERO');
      expect(diagRoot.line).toBe(6);
      expect(diagRoot.column).toBe(3);
      expect(diagRoot.suggestion).toBe('columns 1');
      // D-011 lock
      expect(errRoot.message).toBe('Columns must be an integer !== 0.');
      expect('hash' in errRoot).toBe(false);
      await applySuggestionAndVerifyParse(rootZero, diagRoot.line, diagRoot.suggestion);

      // 2. Nested composite columns 00
      const nestedZero = [
        'block-beta',
        '  columns 2',
        '  A["Outer"]',
        '  block:inner',
        '    columns 00',
        '    B["Inner"]',
        '  end',
      ].join('\n');
      const { diagnostic: diagNested } = await renderAndCaptureError(nestedZero, 'nested-zero');
      expect(diagNested.code).toBe('BLOCK_COLUMNS_ZERO');
      expect(diagNested.line).toBe(5);
      expect(diagNested.column).toBe(5);
      expect(diagNested.suggestion).toBe('columns 1');

      // 3. Overflow (`columns 999...9` -> Infinity)
      const overflowCols = `block-beta\n  columns ${'9'.repeat(315)}\n  A["Box"]`;
      const { diagnostic: diagOverflow } = await renderAndCaptureError(overflowCols, 'overflow');
      expect(diagOverflow.code).toBe('BLOCK_COLUMNS_ZERO');
      expect(diagOverflow.line).toBe(2);
      expect(diagOverflow.column).toBe(3);
      expect(diagOverflow.hint).toContain('overflows');
      expect(diagOverflow.suggestion).toBe('columns auto');
    });
  });

  describe('Lookahead alignment & zero generic CJK false-positive guard', () => {
    it('does not overshoot past end or --> newlines and keeps 0% FP on valid CJK/full-width NODE_IDs', async () => {
      const strayEnd = 'block-beta\n  A["Ok"]\n  end\n  B["Next"]';
      const { diagnostic: dEnd } = await parseAndCaptureError(strayEnd);
      expect(dEnd.line).toBe(3);

      // Valid unquoted CJK/full-width NODE_IDs must NOT trigger generic FULLWIDTH_PUNCTUATION when a later line fails
      const validCjkNode = ['block-beta', '  前端（主）["网关"]', '  A：2', '  B[Unquoted]'].join(
        '\n'
      );
      const { diagnostic: dCjk } = await parseAndCaptureError(validCjkNode);
      expect(dCjk.code).not.toBe('FULLWIDTH_PUNCTUATION');
      expect(dCjk.line).toBe(4);
    });
  });

  describe('O(N) ReDoS resilience on adversarial 50KB block-beta payloads', () => {
    it('scans and diagnoses 50KB space/style/identifier/bracket payloads in under 250ms each', () => {
      const payloads = [
        `block-beta\n  style ${'a'.repeat(50_000)}!`,
        `block-beta\n  class ${'a,'.repeat(20_000)}!`,
        `block-beta\n  A["${'x'.repeat(50_000)}`,
        `block-beta\n  ${'A '.repeat(20_000)}end`,
        `block-beta\n  A${' '.repeat(45_000)}B[Unquoted]`,
        `block-beta\n  ${'A['.repeat(20_000)}`,
        `block-beta\n  ${'A[['.repeat(20_000)}]`,
        `block-beta\n  A["${'”'.repeat(50_000)}"]\n  B[Unquoted]`,
      ];
      for (const payload of payloads) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error('Parse error on line 2'), payload, {
          diagramType: 'block',
        });
        expect(diag.line).toBeGreaterThanOrEqual(1);
        expect(performance.now() - t0).toBeLessThan(250);
      }
    });
  });

  describe('PR #2S-2: block-beta Common Mistakes & Zero-FP CJK Full-Width', () => {
    it('diagnoses unquoted, single-quoted, space-padded, empty, markdown, and escaped-quote shape labels with live-verified Try:', async () => {
      const labelCases = [
        {
          code: 'block-beta\n  A[API Gateway]',
          wantCode: 'BLOCK_UNQUOTED_LABEL',
          wantTry: 'A["API Gateway"]',
        },
        {
          code: 'block-beta\n  A(Rounded Box)',
          wantCode: 'BLOCK_UNQUOTED_LABEL',
          wantTry: 'A("Rounded Box")',
        },
        {
          code: 'block-beta\n  A((Circle))',
          wantCode: 'BLOCK_UNQUOTED_LABEL',
          wantTry: 'A(("Circle"))',
        },
        {
          code: 'block-beta\n  A{Decision}',
          wantCode: 'BLOCK_UNQUOTED_LABEL',
          wantTry: 'A{"Decision"}',
        },
        {
          code: 'block-beta\n  A[(Database)]',
          wantCode: 'BLOCK_UNQUOTED_LABEL',
          wantTry: 'A[("Database")]',
        },
        {
          code: "block-beta\n  A['Single Quoted']",
          wantCode: 'BLOCK_UNQUOTED_LABEL',
          wantTry: 'A["Single Quoted"]',
        },
        {
          code: 'block-beta\n  A[ "Spaced" ]',
          wantCode: 'BLOCK_UNQUOTED_LABEL',
          wantTry: 'A["Spaced"]',
        },
        {
          code: 'block-beta\n  A[One] B[Two]',
          wantCode: 'BLOCK_UNQUOTED_LABEL',
          wantTry: 'A["One"] B["Two"]',
        },
        {
          code: 'block-beta\n  arr<[Forward]>(right)',
          wantCode: 'BLOCK_UNQUOTED_LABEL',
          wantTry: 'arr<["Forward"]>(right)',
        },
        { code: 'block-beta\n  A[""]', wantCode: 'BLOCK_EMPTY_LABEL', wantTry: 'A[" "]' },
        {
          code: 'block-beta\n  A["`bold text`"]',
          wantCode: 'BLOCK_MARKDOWN_STRING_UNSUPPORTED',
          wantTry: 'A["bold text"]',
        },
        {
          code: 'block-beta\n  A["Say \\"hi\\""]',
          wantCode: 'BLOCK_UNESCAPED_QUOTE_IN_LABEL',
          wantTry: `A["Say 'hi'"]`,
        },
      ];
      for (const { code, wantCode, wantTry } of labelCases) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, `Wrong code for:\n${code}`).toBe(wantCode);
        expect(diagnostic.line).toBe(2);
        expect(diagnostic.suggestion).toBe(wantTry);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }
    });

    it('diagnoses hyphenated IDs in nodes, composite openers, edges, and combined hyphen+unquoted labels', async () => {
      const hyphenCases = [
        { code: 'block-beta\n  my-block', wantTry: 'my_block' },
        { code: 'block-beta\n  api-gateway["API Gateway"]', wantTry: 'api_gateway["API Gateway"]' },
        { code: 'block-beta\n  api-gateway[API Gateway]', wantTry: 'api_gateway["API Gateway"]' },
        {
          code: 'block-beta\n  block:sub-group\n    A["Inner"]\n  end',
          wantTry: 'block:sub_group',
        },
        { code: 'block-beta\n  my-a --> my-b', wantTry: 'my_a --> my_b' },
      ];
      for (const { code, wantTry } of hyphenCases) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, `Expected BLOCK_HYPHEN_IN_ID for:\n${code}`).toBe(
          'BLOCK_HYPHEN_IN_ID'
        );
        expect(diagnostic.line).toBe(2);
        expect(diagnostic.suggestion).toBe(wantTry);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }
    });

    it('diagnoses structural composite, quote, and subgraph mistakes accurately', async () => {
      const { diagnostic: dUnclosed } = await parseAndCaptureError(
        'block-beta\n  block:grp\n    A["Inside"]'
      );
      expect(dUnclosed.code).toBe('BLOCK_UNCLOSED_COMPOSITE');
      expect(dUnclosed.line).toBe(2);

      const { diagnostic: dEmptyComp } = await parseAndCaptureError(
        'block-beta\n  block:grp\n  end'
      );
      expect(dEmptyComp.code).toBe('BLOCK_EMPTY_COMPOSITE');
      expect(dEmptyComp.line).toBe(3);

      const { diagnostic: dStrayEnd } = await parseAndCaptureError('block-beta\n  A["Ok"]\n  end');
      expect(dStrayEnd.code).toBe('BLOCK_UNMATCHED_END');
      expect(dStrayEnd.line).toBe(3);

      const { diagnostic: dUnclosedQ } = await parseAndCaptureError('block-beta\n  A["Unclosed');
      expect(dUnclosedQ.code).toBe('BLOCK_UNCLOSED_QUOTE');
      expect(dUnclosedQ.line).toBe(2);

      const subCode = 'block-beta\n  subgraph Backend\n    A["API"]\n  end';
      const { diagnostic: dSub } = await parseAndCaptureError(subCode);
      expect(dSub.code).toBe('BLOCK_SUBGRAPH_NOT_SUPPORTED');
      expect(dSub.line).toBe(2);
      expect(dSub.suggestion).toBe('block:Backend');
      await applySuggestionAndVerifyParse(subCode, dSub.line, dSub.suggestion);
    });

    it('diagnoses arrow, edge label, block arrow direction, and column span mistakes with live-verified Try:', async () => {
      const arrowAndSpanCases = [
        { code: 'block-beta\n  A -> B', wantCode: 'BLOCK_INVALID_ARROW', wantTry: 'A --> B' },
        { code: 'block-beta\n  A => B', wantCode: 'BLOCK_INVALID_ARROW', wantTry: 'A ==> B' },
        { code: 'block-beta\n  A <- B', wantCode: 'BLOCK_INVALID_ARROW', wantTry: 'A <--- B' },
        {
          code: 'block-beta\n  A -->|calls (v1)| B',
          wantCode: 'BLOCK_UNQUOTED_EDGE_LABEL',
          wantTry: 'A -- "calls (v1)" --> B',
        },
        {
          code: 'block-beta\n  A -- calls --> B',
          wantCode: 'BLOCK_UNQUOTED_EDGE_LABEL',
          wantTry: 'A -- "calls" --> B',
        },
        {
          code: "block-beta\n  A -- 'calls' --> B",
          wantCode: 'BLOCK_UNQUOTED_EDGE_LABEL',
          wantTry: 'A -- "calls" --> B',
        },
        {
          code: 'block-beta\n  A == calls ==> B',
          wantCode: 'BLOCK_UNQUOTED_EDGE_LABEL',
          wantTry: 'A == "calls" ==> B',
        },
        { code: 'block-beta\n  A -- "" --> B', wantCode: 'BLOCK_EMPTY_LABEL', wantTry: 'A --> B' },
        {
          code: 'block-beta\n  arr<["Go"]>(top)',
          wantCode: 'BLOCK_ARROW_SYNTAX',
          wantTry: 'arr<["Go"]>(up)',
        },
        {
          code: 'block-beta\n  arr<["Go"]>(RIGHT)',
          wantCode: 'BLOCK_ARROW_SYNTAX',
          wantTry: 'arr<["Go"]>(right)',
        },
        {
          code: 'block-beta\n  arr<["Go"]>(right',
          wantCode: 'BLOCK_ARROW_SYNTAX',
          wantTry: 'arr<["Go"]>(right)',
        },
        {
          code: 'block-beta\n  arr<["Go"]>()',
          wantCode: 'BLOCK_ARROW_SYNTAX',
          wantTry: 'arr<["Go"]>(right)',
        },
        { code: 'block-beta\n  A: 2', wantCode: 'BLOCK_SPAN_SYNTAX', wantTry: 'A:2' },
        { code: 'block-beta\n  A --> B:2', wantCode: 'BLOCK_SPAN_SYNTAX', wantTry: 'A --> B' },
        {
          code: 'block-beta\n  columns: 2\n  A["Box"]',
          wantCode: 'BLOCK_COLUMNS_SYNTAX',
          wantTry: 'columns 2',
        },
        {
          code: 'block-beta\n  columns -1\n  A["Box"]',
          wantCode: 'BLOCK_COLUMNS_SYNTAX',
          wantTry: 'columns auto',
        },
      ];
      for (const { code, wantCode, wantTry } of arrowAndSpanCases) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, `Wrong code for:\n${code}`).toBe(wantCode);
        expect(diagnostic.line).toBe(2);
        expect(diagnostic.suggestion).toBe(wantTry);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }

      const { diagnostic: dLead } = await parseAndCaptureError('block-beta\n  --> B');
      expect(dLead.code).toBe('BLOCK_LEADING_EDGE');
      expect(dLead.line).toBe(2);

      const { diagnostic: dDang } = await parseAndCaptureError('block-beta\n  A --');
      expect(dDang.code).toBe('BLOCK_DANGLING_EDGE');
      expect(dDang.line).toBe(2);

      const { diagnostic: dNegSpan } = await parseAndCaptureError('block-beta\n  A:-1');
      expect(dNegSpan.code).toBe('BLOCK_SPAN_SYNTAX');
      expect(dNegSpan.line).toBe(2);

      const { diagnostic: dDblSpan } = await parseAndCaptureError('block-beta\n  A:2:3');
      expect(dDblSpan.code).toBe('BLOCK_SPAN_SYNTAX');
      expect(dDblSpan.line).toBe(2);
    });

    it('diagnoses unsupported statements, style/classDef EOF traps, :::, @{...}, reserved IDs, and inline comments', async () => {
      const { diagnostic: dAcc } = await parseAndCaptureError(
        'block-beta\n  accTitle: My Title\n  A'
      );
      expect(dAcc.code).toBe('BLOCK_UNSUPPORTED_STATEMENT');
      expect(dAcc.line).toBe(2);

      const { diagnostic: dLinkStyle } = await parseAndCaptureError(
        'block-beta\n  A --> B\n  linkStyle 0 stroke:red'
      );
      expect(dLinkStyle.code).toBe('BLOCK_UNSUPPORTED_STATEMENT');
      expect(dLinkStyle.line).toBe(3);

      const defClassCode = 'block-beta\n  A\n  classDef DEFAULT fill:#f00';
      const { diagnostic: dDefCls } = await parseAndCaptureError(defClassCode);
      expect(dDefCls.code).toBe('BLOCK_UNSUPPORTED_STATEMENT');
      expect(dDefCls.line).toBe(3);
      expect(dDefCls.suggestion).toBe('classDef default fill:#f00');
      await applySuggestionAndVerifyParse(defClassCode, dDefCls.line, dDefCls.suggestion);

      const { diagnostic: dClsMiss } = await parseAndCaptureError(
        'block-beta\n  A\n  classDef hot'
      );
      expect(dClsMiss.code).toBe('BLOCK_CLASSDEF_MISSING_STYLES');
      expect(dClsMiss.line).toBe(3);

      const badClsId = 'block-beta\n  A\n  classDef my-cls fill:#f00';
      const { diagnostic: dBadCls } = await parseAndCaptureError(badClsId);
      expect(dBadCls.code).toBe('BLOCK_CLASSDEF_INVALID_ID');
      expect(dBadCls.line).toBe(3);
      expect(dBadCls.suggestion).toBe('classDef my_cls fill:#f00');
      await applySuggestionAndVerifyParse(badClsId, dBadCls.line, dBadCls.suggestion);

      const { diagnostic: dBareStyle } = await parseAndCaptureError('block-beta\n  A\n  style');
      expect(dBareStyle.code).toBe('BLOCK_INCOMPLETE_STYLE_STMT');
      expect(dBareStyle.line).toBe(3);

      const { diagnostic: dStyleDot } = await parseAndCaptureError(
        'block-beta\n  A\n  style a.b fill:#f00'
      );
      expect(dStyleDot.code).toBe('BLOCK_STYLE_INVALID_ID');
      expect(dStyleDot.line).toBe(3);

      const { diagnostic: dStyleCjk } = await parseAndCaptureError(
        'block-beta\n  A\n  style 节点 fill:#f00'
      );
      expect(dStyleCjk.code).toBe('BLOCK_STYLE_INVALID_ID');
      expect(dStyleCjk.line).toBe(3);

      const { diagnostic: dTriple } = await parseAndCaptureError('block-beta\n  A:::hot');
      expect(dTriple.code).toBe('BLOCK_TRIPLE_COLON_UNSUPPORTED');
      expect(dTriple.line).toBe(2);

      const { diagnostic: dV11 } = await parseAndCaptureError('block-beta\n  A@{ shape: rect }');
      expect(dV11.code).toBe('BLOCK_V11_SHAPE_UNSUPPORTED');
      expect(dV11.line).toBe(2);

      const { diagnostic: dRes } = await parseAndCaptureError('block-beta\n  default["Fallback"]');
      expect(dRes.code).toBe('BLOCK_RESERVED_KEYWORD_ID');
      expect(dRes.line).toBe(2);

      const inlineCmt = 'block-beta\n  A["Ok"] %% note (v1)';
      const { diagnostic: dInline } = await parseAndCaptureError(inlineCmt);
      expect(dInline.code).toBe('BLOCK_INLINE_COMMENT_SYNTAX');
      expect(dInline.line).toBe(2);
      expect(dInline.suggestion).toBe('A["Ok"]');
      await applySuggestionAndVerifyParse(inlineCmt, dInline.line, dInline.suggestion);
    });

    it('detects full-width CJK punctuation in failing block constructs while maintaining 0% FP on valid CJK NODE_IDs', async () => {
      const fwCases = [
        { code: 'block-beta\n  A[“网关”]', wantLine: 2, wantTry: 'A["网关"]' },
        { code: 'block-beta\n  A["网关”]', wantLine: 2, wantTry: 'A["网关"]' },
        { code: 'block-beta\n  A["网关”】', wantLine: 2, wantTry: 'A["网关"]' },
        {
          code: 'block-beta\n  arr<[“流向”]>(right，down)',
          wantLine: 2,
          wantTry: 'arr<["流向"]>(right,down)',
        },
        {
          code: 'block-beta\n  A["前端"]\n  B["后端"]\n  A -- “请求” ——> B',
          wantLine: 4,
          wantTry: 'A -- "请求" --> B',
        },
        {
          code: 'block-beta\n  arr<["流向”]>（right）',
          wantLine: 2,
          wantTry: 'arr<["流向"]>(right)',
        },
      ];
      for (const { code, wantLine, wantTry } of fwCases) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, `Expected FULLWIDTH_PUNCTUATION for:\n${code}`).toBe(
          'FULLWIDTH_PUNCTUATION'
        );
        expect(diagnostic.line).toBe(wantLine);
        expect(diagnostic.suggestion).toBe(wantTry);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }

      // Zero-FP: valid CJK/full-width NODE_IDs (`前端（主）`, `A【"标签"】`, `A：2`, `style A fill：#f00`) must NEVER false-positive!
      const zeroFpContext = [
        'block-beta',
        '  %% 中文架构说明（2026）',
        '  前端（主）["网关（核心）"]',
        '  A【"标签"】',
        '  A：2',
        '  B[未加引号]',
      ].join('\n');
      const { diagnostic: dZeroFp } = await parseAndCaptureError(zeroFpContext);
      expect(dZeroFp.code).toBe('BLOCK_UNQUOTED_LABEL');
      expect(dZeroFp.line).toBe(6);
      expect(dZeroFp.suggestion).toBe('B["未加引号"]');
      await applySuggestionAndVerifyParse(zeroFpContext, dZeroFp.line, dZeroFp.suggestion);
    });

    it('guards against quoted-label hijacks, arrow->NODE state leaks, trapezoid shapes, unclosed hyphenated composites, inline directives on undeclared style, and shaped-node spans', async () => {
      // P1 #1: Quoted labels containing `]`, `:::`, `@{`, `-->|x|`, ` -- `, `->`, `%%` must NEVER hijack real errors!
      const quotedHijacks = [
        {
          code: 'block-beta\n  A["Array[0]"] B[Unquoted]',
          wantCode: 'BLOCK_UNQUOTED_LABEL',
          wantTry: 'A["Array[0]"] B["Unquoted"]',
        },
        {
          code: 'block-beta\n  A["a [0]"] -> B',
          wantCode: 'BLOCK_INVALID_ARROW',
          wantTry: 'A["a [0]"] --> B',
        },
        {
          code: 'block-beta\n  A["foo:::bar"] -> B',
          wantCode: 'BLOCK_INVALID_ARROW',
          wantTry: 'A["foo:::bar"] --> B',
        },
        {
          code: 'block-beta\n  A["user@{host}"] -> B',
          wantCode: 'BLOCK_INVALID_ARROW',
          wantTry: 'A["user@{host}"] --> B',
        },
        {
          code: 'block-beta\n  A["a -->|x| b"] -> B',
          wantCode: 'BLOCK_INVALID_ARROW',
          wantTry: 'A["a -->|x| b"] --> B',
        },
        {
          code: 'block-beta\n  A["x -- y --> z"] -> B',
          wantCode: 'BLOCK_INVALID_ARROW',
          wantTry: 'A["x -- y --> z"] --> B',
        },
        {
          code: 'block-beta\n  A["a -> b"] my-id',
          wantCode: 'BLOCK_HYPHEN_IN_ID',
          wantTry: 'A["a -> b"] my_id',
        },
      ];
      for (const { code, wantCode, wantTry } of quotedHijacks) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, `Quoted label hijacked:\n${code}`).toBe(wantCode);
        expect(diagnostic.line).toBe(2);
        expect(diagnostic.suggestion).toBe(wantTry);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }
      const { diagnostic: dPctQuoted } = await parseAndCaptureError('block-beta\n  A["100%%"] = B');
      expect(dPctQuoted.code).not.toBe('BLOCK_INLINE_COMMENT_SYNTAX');

      // P1 #2: `>` of `-->` must NOT switch full-width scanner into `NODE` state!
      const arrowCjk1 = 'block-beta\n  A\n  B（主）\n  A --> B（主） C[“标签”]';
      const { diagnostic: dArrCjk1 } = await parseAndCaptureError(arrowCjk1);
      expect(dArrCjk1.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dArrCjk1.line).toBe(4);
      expect(dArrCjk1.suggestion).toBe('A --> B（主） C["标签"]');
      await applySuggestionAndVerifyParse(arrowCjk1, dArrCjk1.line, dArrCjk1.suggestion);

      const arrowCjk2 = 'block-beta\n  A\n  A --> arr<[“Go”]>(right，down)';
      const { diagnostic: dArrCjk2 } = await parseAndCaptureError(arrowCjk2);
      expect(dArrCjk2.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(dArrCjk2.line).toBe(3);
      expect(dArrCjk2.suggestion).toBe('A --> arr<["Go"]>(right,down)');
      await applySuggestionAndVerifyParse(arrowCjk2, dArrCjk2.line, dArrCjk2.suggestion);

      // P1 #3: Unclosed hyphenated composite must NEVER emit broken `Try:`!
      const { diagnostic: dUnclosedHyphen } = await parseAndCaptureError(
        'block-beta\n  block:sub-group\n    A'
      );
      expect(dUnclosedHyphen.code).toBe('BLOCK_HYPHEN_IN_ID');
      expect(dUnclosedHyphen.suggestion).toBeUndefined();

      // P1 #4: Trapezoid alternate closers (`[/...\]`, `[\.../]`)
      for (const { code, wantTry } of [
        { code: 'block-beta\n  A[/Trapezoid\\]', wantTry: 'A[/"Trapezoid"\\]' },
        { code: 'block-beta\n  A[\\AltTrap/]', wantTry: 'A[\\"AltTrap"/]' },
      ]) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code).toBe('BLOCK_UNQUOTED_LABEL');
        expect(diagnostic.suggestion).toBe(wantTry);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }

      // P1 #5: Inline `%%{init:{}}%%` after undeclared style ID must report BLOCK_STYLE_UNDECLARED (not INVALID_ID)
      const { diagnostic: dDirStyle } = await parseAndCaptureError(
        'block-beta\n  A\n  style Missing%%{init:{}}%% fill:#f00'
      );
      expect(dDirStyle.code).toBe('BLOCK_STYLE_UNDECLARED');
      expect(dDirStyle.line).toBe(3);

      // P2 #1 & #2: Shaped-node spans (`A["x"]: 2`, `A("x"): 2`) and `default --> A`
      for (const { code, wantTry } of [
        { code: 'block-beta\n  A["x"]: 2', wantTry: 'A["x"]:2' },
        { code: 'block-beta\n  A("x"): 2', wantTry: 'A("x"):2' },
      ]) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code).toBe('BLOCK_SPAN_SYNTAX');
        expect(diagnostic.hint).toContain("write 'A:2'");
        expect(diagnostic.suggestion).toBe(wantTry);
        await applySuggestionAndVerifyParse(code, diagnostic.line, diagnostic.suggestion);
      }

      const { diagnostic: dDefEdge } = await parseAndCaptureError('block-beta\n  default --> A');
      expect(dDefEdge.code).toBe('BLOCK_RESERVED_KEYWORD_ID');
      expect(dDefEdge.line).toBe(2);
    });
  });
});
