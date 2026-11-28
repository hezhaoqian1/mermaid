// cspell:ignore accdescr acctitle classdef fullwidth jison lookahead lookback multiword statediagram unquoted
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import type {
  DiagnosticError,
  MermaidErrorDiagnostic,
  StateDiagramBlockEntry,
  StateDiagramLineContext,
  StateDiagramStructure,
} from '../errorDiagnostics.js';
import {
  buildErrorDiagnostic,
  isStateDiagram,
  scanStateDiagramStructure,
} from '../errorDiagnostics.js';
import mermaid from '../mermaid.js';
import { mermaidAPI } from '../mermaidAPI.js';

interface JisonHashLike {
  text?: unknown;
  token?: unknown;
  line?: unknown;
  loc?: {
    first_line?: unknown;
    last_line?: unknown;
    first_column?: unknown;
    last_column?: unknown;
  };
  expected?: unknown;
}

type JisonDiagnosticError = DiagnosticError & {
  str?: unknown;
  hash?: JisonHashLike;
};

async function captureParseError(input: string): Promise<JisonDiagnosticError> {
  try {
    await mermaidAPI.parse(input);
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(TypeError);
    return error as JisonDiagnosticError;
  }
  throw new Error(`Expected mermaidAPI.parse() to reject for input:\n${input}`);
}

function assertJisonHashContract(hash: JisonHashLike | undefined): void {
  expect(hash).toBeDefined();
  expect(typeof hash!.text).toBe('string');
  expect(typeof hash!.token === 'string' || hash!.token === 1).toBe(true);
  expect(typeof hash!.line).toBe('number');
  expect(Array.isArray(hash!.expected)).toBe(true);
  expect(hash!.loc).toBeDefined();
  expect(typeof hash!.loc!.first_line).toBe('number');
  expect(typeof hash!.loc!.last_line).toBe('number');
  expect(typeof hash!.loc!.first_column).toBe('number');
  expect(typeof hash!.loc!.last_column).toBe('number');
}

function assertJisonLexicalHashContract(hash: JisonHashLike | undefined): void {
  expect(hash).toBeDefined();
  expect(typeof hash!.text).toBe('string');
  expect(hash!.token === null || hash!.token === undefined).toBe(true);
  expect(typeof hash!.line).toBe('number');
}

function assertValidDiagnostic(
  diag: MermaidErrorDiagnostic | undefined,
  rawInput: string,
  contextId: string
): MermaidErrorDiagnostic {
  expect(diag, `Expected diagnostic object on error for ${contextId}`).toBeDefined();
  const resolved = diag!;
  const rawLines = rawInput.replace(/\r\n?/g, '\n').split('\n');

  expect(resolved.line, `Invalid line for ${contextId}`).toBeGreaterThanOrEqual(1);
  expect(resolved.line, `Line out of range for ${contextId}`).toBeLessThanOrEqual(rawLines.length);
  expect(resolved.column, `Invalid column for ${contextId}`).toBeGreaterThanOrEqual(1);
  expect(resolved.visualColumn, `Invalid visualColumn for ${contextId}`).toBeGreaterThanOrEqual(
    resolved.column
  );
  expect(resolved.sourceLine, `sourceLine mismatch for ${contextId}`).toBe(
    rawLines[resolved.line - 1]
  );

  expect(resolved.pointer, `Missing caret in pointer for ${contextId}`).toContain('^');
  expect(resolved.pointer.indexOf('^'), `Pointer visual alignment mismatch for ${contextId}`).toBe(
    resolved.visualColumn - 1
  );
  expect(resolved.pointer).toMatch(/^\s*\^[\^~]*$/);

  expect(resolved.formatted).toContain(String(resolved.line));
  expect(resolved.formatted).toContain(resolved.sourceLine);
  expect(resolved.formatted).toContain('^');
  expect(resolved.formatted).not.toContain('[object Object]');
  expect(resolved.message).not.toContain('[object Object]');

  return resolved;
}

describe('PR #2H-1 stateDiagram Diagnostics Infrastructure & D-011 Contract Lock', () => {
  let originalGetBBox: PropertyDescriptor | undefined;
  let originalGetComputedTextLength: PropertyDescriptor | undefined;
  let originalImageComplete: PropertyDescriptor | undefined;
  let renderCounter = 0;

  const nextId = (prefix: string): string => `${prefix}-${++renderCounter}`;

  beforeAll(() => {
    addDiagrams();
    originalGetBBox = Object.getOwnPropertyDescriptor(Element.prototype, 'getBBox');
    originalGetComputedTextLength = Object.getOwnPropertyDescriptor(
      Element.prototype,
      'getComputedTextLength'
    );
    originalImageComplete = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'complete');

    Object.defineProperty(Element.prototype, 'getBBox', {
      configurable: true,
      writable: true,
      value: () => ({ x: 0, y: 0, width: 120, height: 40 }),
    });
    Object.defineProperty(Element.prototype, 'getComputedTextLength', {
      configurable: true,
      writable: true,
      value: () => 80,
    });
    Object.defineProperty(HTMLImageElement.prototype, 'complete', {
      configurable: true,
      get: () => true,
    });
  });

  afterAll(() => {
    mermaidAPI.globalReset();
    if (originalGetBBox) {
      Object.defineProperty(Element.prototype, 'getBBox', originalGetBBox);
    } else {
      Reflect.deleteProperty(Element.prototype, 'getBBox');
    }
    if (originalGetComputedTextLength) {
      Object.defineProperty(
        Element.prototype,
        'getComputedTextLength',
        originalGetComputedTextLength
      );
    } else {
      Reflect.deleteProperty(Element.prototype, 'getComputedTextLength');
    }
    if (originalImageComplete) {
      Object.defineProperty(HTMLImageElement.prototype, 'complete', originalImageComplete);
    } else {
      Reflect.deleteProperty(HTMLImageElement.prototype, 'complete');
    }
  });

  beforeEach(() => {
    document.body.innerHTML = '';
    mermaidAPI.initialize({
      securityLevel: 'strict',
      logLevel: 'fatal',
      suppressErrorRendering: false,
    });
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  describe('1. D-011 Downstream Compatibility Contract Lock for stateDiagram & stateDiagram-v2', () => {
    it('keeps error.message, error.str, and error.hash byte-identical across bare vs frontmatter stateDiagram-v2', async () => {
      const cases: readonly {
        name: string;
        body: string;
        expectedBareLine: number;
        expectedFmLine: number;
        isLexical?: boolean;
        expectNumericEofToken?: boolean;
      }[] = [
        {
          name: 'single-dash-arrow',
          body: '  Idle -> Running',
          expectedBareLine: 2,
          expectedFmLine: 6,
        },
        {
          name: 'incomplete-state-alias',
          body: '  state "Long Name"\n  [*] --> A',
          expectedBareLine: 2,
          expectedFmLine: 6,
        },
        {
          name: 'struct-dangling-arrow',
          body: '  state Active {\n    [*] --> Idle\n    --> Done\n  }',
          expectedBareLine: 4,
          expectedFmLine: 8,
        },
        {
          name: 'lexical-note-over',
          body: '  note over Active : hi',
          expectedBareLine: 2,
          expectedFmLine: 6,
          isLexical: true,
        },
        {
          name: 'struct-eof-numeric-token-1',
          body: '  state Active {\n    [*] --> Idle',
          expectedBareLine: 2,
          expectedFmLine: 6,
          expectNumericEofToken: true,
        },
      ];

      for (const tc of cases) {
        const bare = `stateDiagram-v2\n${tc.body}`;
        const withFrontmatter = [
          '---',
          'title: Order State Machine',
          '---',
          '%% comment line before header',
          'stateDiagram-v2',
          tc.body,
        ].join('\n');

        const bareErr = await captureParseError(bare);
        const fmErr = await captureParseError(withFrontmatter);

        if (tc.isLexical) {
          assertJisonLexicalHashContract(bareErr.hash);
          assertJisonLexicalHashContract(fmErr.hash);
        } else {
          assertJisonHashContract(bareErr.hash);
          assertJisonHashContract(fmErr.hash);
          if (tc.expectNumericEofToken) {
            expect(bareErr.hash!.token).toBe(1);
            expect(fmErr.hash!.token).toBe(1);
          }
        }

        expect(fmErr.message, `${tc.name} message drift`).toBe(bareErr.message);
        expect(fmErr.str, `${tc.name} str drift`).toBe(bareErr.str);
        expect(fmErr.hash, `${tc.name} hash drift`).toEqual(bareErr.hash);

        const bareDiag = assertValidDiagnostic(bareErr.diagnostic, bare, `${tc.name}-bare`);
        const fmDiag = assertValidDiagnostic(fmErr.diagnostic, withFrontmatter, `${tc.name}-fm`);
        expect(bareDiag.line, `${tc.name} bare line`).toBe(tc.expectedBareLine);
        expect(fmDiag.line, `${tc.name} fm line`).toBe(tc.expectedFmLine);
        expect(fmDiag.column, `${tc.name} column parity`).toBe(bareDiag.column);
        expect(fmDiag.visualColumn, `${tc.name} visualColumn parity`).toBe(bareDiag.visualColumn);
      }
    });

    it('preserves mermaid.parseError(err, hash) across parse() and render() for stateDiagram & stateDiagram-v2', async () => {
      const originalParseError = mermaid.parseError;
      try {
        for (const header of ['stateDiagram', 'stateDiagram-v2']) {
          const broken = `${header}\n  Idle -> Running`;
          const parseCalls: { err: unknown; hash: unknown }[] = [];
          const renderCalls: { err: unknown; hash: unknown }[] = [];

          mermaid.parseError = (err: unknown, hash: unknown) => {
            parseCalls.push({ err, hash });
          };
          let parseThrown: JisonDiagnosticError | undefined;
          try {
            await mermaid.parse(broken);
          } catch (error) {
            parseThrown = error as JisonDiagnosticError;
          }
          expect(parseThrown).toBeDefined();
          expect(parseCalls).toHaveLength(1);
          expect(parseCalls[0].err).toBe(parseThrown);
          assertJisonHashContract(
            (parseCalls[0].hash as JisonHashLike | undefined) ?? parseThrown!.hash
          );

          mermaid.parseError = (err: unknown, hash: unknown) => {
            renderCalls.push({ err, hash });
          };
          let renderThrown: JisonDiagnosticError | undefined;
          try {
            await mermaid.render(nextId('state-d011'), broken);
          } catch (error) {
            renderThrown = error as JisonDiagnosticError;
          }
          expect(renderThrown).toBeDefined();
          expect(renderCalls).toHaveLength(1);
          expect(renderCalls[0].err).toBe(renderThrown);
          assertJisonHashContract(
            (renderCalls[0].hash as JisonHashLike | undefined) ?? renderThrown!.hash
          );

          expect(renderThrown!.message).toBe(parseThrown!.message);
          expect(renderThrown!.str).toBe(parseThrown!.str);
          expect(renderThrown!.hash).toEqual(parseThrown!.hash);
          assertValidDiagnostic(parseThrown!.diagnostic, broken, `${header}-parse`);
          assertValidDiagnostic(renderThrown!.diagnostic, broken, `${header}-render`);
        }
      } finally {
        mermaid.parseError = originalParseError;
      }
    });
  });

  describe('2. CRLF Frontmatter, Comments, Blank Lines & Statement-Boundary Lookahead', () => {
    it('maps CRLF frontmatter + %% / # comments accurately and respects statement-boundary lookahead', async () => {
      // Case A: `<struct>` statement-boundary lookahead advances cleanly onto `--> Done` (line 11)
      const structCrlf = [
        '---',
        'title: Lifecycle',
        '---',
        '',
        '%% stripped full-line comment',
        'stateDiagram-v2',
        '  # hash comment inside body',
        '  state Active {',
        '    [*] --> Idle',
        '',
        '    --> Done',
        '  }',
      ].join('\r\n');

      const structErr = await captureParseError(structCrlf);
      const structDiag = assertValidDiagnostic(structErr.diagnostic, structCrlf, 'struct-crlf');
      expect(structDiag.line).toBe(11);
      expect(structDiag.sourceLine).toBe('    --> Done');
      expect(structDiag.sourceLine).not.toContain('\r');

      // Case B: Mid-statement error (`state "Long Name"` missing `as <id>`) MUST stay on line 6
      const midStmtCrlf = [
        '---',
        'title: Alias Check',
        '---',
        '%% comment',
        'stateDiagram-v2',
        '  state "Long Name"',
        '  [*] --> NextState',
      ].join('\r\n');

      const midErr = await captureParseError(midStmtCrlf);
      const midDiag = assertValidDiagnostic(midErr.diagnostic, midStmtCrlf, 'mid-stmt-crlf');
      expect(midDiag.line).toBe(6);
      expect(midDiag.sourceLine).toBe('  state "Long Name"');
      expect(midDiag.sourceLine).not.toContain('\r');

      // Case C: CJK visualColumn > column on CRLF input (error token after 6 wide CJK chars)
      const cjkCrlf = [
        '---',
        'title: 订单状态机',
        '---',
        '%% 注释行',
        'stateDiagram-v2',
        '  待支付 --> 已完成 --> 取消',
      ].join('\r\n');

      const cjkErr = await captureParseError(cjkCrlf);
      const cjkDiag = assertValidDiagnostic(cjkErr.diagnostic, cjkCrlf, 'cjk-crlf');
      expect(cjkDiag.line).toBe(6);
      expect(cjkDiag.sourceLine).toBe('  待支付 --> 已完成 --> 取消');
      expect(cjkDiag.visualColumn).toBeGreaterThan(cjkDiag.column);
    });
  });

  describe('3. isStateDiagram & Colon-Delimited Recognition', () => {
    it('identifies valid state diagram types and header fallbacks cleanly', () => {
      const positives: readonly [string | undefined, string | undefined][] = [
        ['state', undefined],
        ['stateDiagram', undefined],
        ['stateDiagram-v2', undefined],
        ['STATE', undefined],
        ['  stateDiagram-v2  ', undefined],
        [undefined, '  stateDiagram-v2'],
        ['', '%%{init: {}}%% stateDiagram'],
        ['', 'stateDiagram-v2LR'],
        ['', 'stateDiagram-v2;'],
        ['', 'stateDiagram-v2%%comment'],
      ];

      for (const [dt, header] of positives) {
        expect(isStateDiagram(dt, header), `Expected true for (${dt}, ${header})`).toBe(true);
      }
    });

    it('rejects error, statement, and unrelated diagram types strictly', () => {
      const negatives: readonly [string | undefined, string | undefined][] = [
        ['error', undefined],
        ['ERROR', undefined],
        ['flowchart', undefined],
        ['sequence', undefined],
        ['class', undefined],
        ['er', undefined],
        ['state-v2', undefined],
        ['statement', undefined],
        ['error', 'stateDiagram-v2'],
        ['flowchart', 'stateDiagram-v2'],
        ['', 'stateDiagramFoo'],
        ['', 'stateDiagram-v3'],
        ['', ''],
        [undefined, undefined],
      ];

      for (const [dt, header] of negatives) {
        expect(isStateDiagram(dt, header), `Expected false for (${dt}, ${header})`).toBe(false);
      }
    });

    it('treats stateDiagram-v2 (including directive-prefixed headers) as colon-delimited', () => {
      const raw = '%%{init:{}}%% stateDiagram-v2\n  Idle -> Done : 支付（微信）；完成';
      const diag = buildErrorDiagnostic(new Error('Parse error on line 2:'), raw, {
        diagramType: 'stateDiagram',
      });
      expect(diag.code).not.toBe('FULLWIDTH_PUNCTUATION');

      const fallbackDiag = buildErrorDiagnostic(new Error('Parse error on line 2:'), raw);
      expect(fallbackDiag.code).not.toBe('FULLWIDTH_PUNCTUATION');
    });
  });

  describe('4. scanStateDiagramStructure Composite & Note Scanner Matrix', () => {
    it('closes balanced, nested, inline, empty, [*], item#1, multi-line quote, and next-line { blocks cleanly', () => {
      const lines = [
        'stateDiagram-v2 state RootInline {',
        '  A --> B',
        '}',
        'state Empty {}',
        'state Compact{',
        '  [*] --> Inner',
        '}',
        'state Outer {',
        '  state Inner {',
        '    A --> [*]}',
        '  }',
        'state DoubleClose {',
        '  state Nested {',
        '    A --> [*] }}',
        'state HashId {',
        '  item#1 --> item#2 }',
        'state "Line 1',
        'Line 2" as multiLineState {',
        '  [*] --> Ready',
        '}',
        'state NextLineOpen',
        '%% non-empty comment between header and brace',
        '{',
        '  [*] --> Done',
        '}',
        'state Active { direction LR }',
      ];

      const result: StateDiagramStructure = scanStateDiagramStructure(lines);
      expect(result.unclosedBlocks).toEqual([]);
      expect(result.lineContexts).toHaveLength(lines.length);
      expect(result.lineContexts[1]).toEqual<StateDiagramLineContext>({
        inCompositeState: true,
        compositeDepth: 1,
        inNoteBlock: false,
        inAccDescr: false,
      });
      expect(result.lineContexts[9]).toEqual<StateDiagramLineContext>({
        inCompositeState: true,
        compositeDepth: 2,
        inNoteBlock: false,
        inAccDescr: false,
      });
      expect(result.lineContexts[18].inCompositeState).toBe(true);
      expect(result.lineContexts[23].inCompositeState).toBe(true);
    });

    it('detects all grammar-faithful unclosed composite traps (A}, : foo;}, A:::cls}, state s2 }, direction LR }, bare %%, end)', () => {
      const traps: readonly { name: string; lines: string[]; expectedName: string }[] = [
        {
          name: 'closing-brace-glued-to-id',
          lines: ['stateDiagram-v2', '  state Active { A}'],
          expectedName: 'Active',
        },
        {
          name: 'closing-brace-glued-to-semicolon-in-descr',
          lines: ['stateDiagram-v2', '  state Active { A --> B : foo;}'],
          expectedName: 'Active',
        },
        {
          name: 'closing-brace-glued-to-style-class',
          lines: ['stateDiagram-v2', '  state Active { A:::cls}'],
          expectedName: 'Active',
        },
        {
          name: 'inline-inner-state-swallows-brace',
          lines: ['stateDiagram-v2', '  state s1 { state s2 }'],
          expectedName: 's1',
        },
        {
          name: 'direction-line-swallows-brace',
          lines: ['stateDiagram-v2', '  state Active {', '    direction LR }'],
          expectedName: 'Active',
        },
        {
          name: 'end-keyword-instead-of-brace',
          lines: ['stateDiagram-v2', '  state Active {', '    [*] --> Running', '  end'],
          expectedName: 'Active',
        },
      ];

      for (const trap of traps) {
        const res = scanStateDiagramStructure(trap.lines);
        expect(res.unclosedBlocks, `${trap.name} should stay unclosed`).toHaveLength(1);
        expect(res.unclosedBlocks[0]).toMatchObject<Partial<StateDiagramBlockEntry>>({
          kind: 'composite',
          line: 2,
          name: trap.expectedName,
        });
      }

      // Contrast: `; }` WITH a space after `;` DOES close the composite cleanly
      const spacedSemi = scanStateDiagramStructure([
        'stateDiagram-v2',
        '  state Active { A --> B : foo; }',
      ]);
      expect(spacedSemi.unclosedBlocks).toEqual([]);

      // Blank line, bare `%%`, or `# comment` before `{` clears pendingComposite
      for (const sep of ['', '%%', '# hash comment']) {
        const detached = scanStateDiagramStructure([
          'stateDiagram-v2',
          '  state Active',
          sep,
          '  {',
          '    [*] --> Idle',
        ]);
        expect(detached.unclosedBlocks, `separator "${sep}" should clear pendingComposite`).toEqual(
          []
        );
      }
    });

    it('tracks multi-line and inline notes faithfully (END NOTE, end note}, #7089, empty :, floating, note over, nested)', () => {
      const balancedNotes = scanStateDiagramStructure([
        'stateDiagram-v2',
        '  note right of A : inline text',
        '  note left of A : ;',
        '  note right of A',
        '    send note should not close',
        '    mid-line end note should not close',
        '  END NOTE',
        '  note "Floating line 1',
        '    Floating line 2" as N1',
        '  note over A : invalid side does not open multiline note',
        '  state S {',
        '    note right of A',
        '      body',
        '    end note}',
      ]);
      expect(balancedNotes.unclosedBlocks).toEqual([]);
      expect(balancedNotes.lineContexts[4].inNoteBlock).toBe(true);
      expect(balancedNotes.lineContexts[5].inNoteBlock).toBe(true);
      expect(balancedNotes.lineContexts[7].inNoteBlock).toBe(false);
      expect(balancedNotes.lineContexts[12].inNoteBlock).toBe(true);
      expect(balancedNotes.lineContexts[12].inCompositeState).toBe(true);

      // Empty `:` after `note right of A :` enters multi-line note and stays unclosed
      const emptyColonNote = scanStateDiagramStructure([
        'stateDiagram-v2',
        '  state Outer {',
        '    note right of A :',
        '      missing end note',
      ]);
      expect(emptyColonNote.unclosedBlocks).toHaveLength(2);
      expect(emptyColonNote.unclosedBlocks[0]).toMatchObject({
        kind: 'composite',
        line: 2,
        name: 'Outer',
      });
      expect(emptyColonNote.unclosedBlocks[1]).toMatchObject({
        kind: 'note',
        line: 3,
        name: 'A',
      });
    });

    it('ignores braces in directives, comments, quotes, descriptions, stereotypes, accDescr, and skips frontmatter via startLineIndex', () => {
      const lines = [
        '---',
        'title: { frontmatter brace }',
        '---',
        "%%{init: {'theme': 'dark'}}%%",
        'stateDiagram-v2',
        '  %% comment { }',
        '  # hash comment { }',
        '  accDescr {',
        '    %% }',
        '    %%{init: {}}%%',
        '    has {',
        '  }',
        '  state fork_state <<fork>>',
        '  state directive_fork %%{init:{}}%% <<fork>>',
        '  state choice_state [[choice]]',
        '  A --> B : label with { brace',
        '  state "Quoted {Title}" as q1 {',
        '    [*] --> Inside',
        '  }',
      ];

      const res = scanStateDiagramStructure(lines, 3);
      expect(res.unclosedBlocks).toEqual([]);
      expect(res.lineContexts[0].inCompositeState).toBe(false);
      expect(res.lineContexts[8].inAccDescr).toBe(true);
      expect(res.lineContexts[9].inAccDescr).toBe(true);
      expect(res.lineContexts[10].inAccDescr).toBe(true);
      expect(res.lineContexts[12].inAccDescr).toBe(false);
      expect(res.lineContexts[17].inCompositeState).toBe(true);

      // Clamping safety for out-of-range / NaN startLineIndex
      const clamped = scanStateDiagramStructure(lines, 999);
      expect(clamped.lineContexts).toHaveLength(lines.length);
      expect(clamped.unclosedBlocks).toEqual([]);
      const nanClamped = scanStateDiagramStructure(lines, Number.NaN);
      expect(nanClamped.lineContexts).toHaveLength(lines.length);
    });
  });

  describe('5. 50KB+ Adversarial O(N) Performance & Strict XSS Guard', () => {
    it('scans and builds diagnostics in strictly O(N) (< 250ms) on 50KB+ adversarial stateDiagram-v2 inputs', () => {
      // Warm up JIT before measuring
      scanStateDiagramStructure(['stateDiagram-v2', '  state A {']);
      buildErrorDiagnostic(new Error('Parse error on line 2:'), 'stateDiagram-v2\n  A -> B', {
        diagramType: 'stateDiagram',
      });

      const giantLines = [
        'stateDiagram-v2',
        '  state Outer {',
        `    ${'accDescr { x} '.repeat(2_000)}`,
        `    ${'note right of A : x; '.repeat(1_500)}`,
        `    ${'"unclosed-burst '.repeat(1_500)}`,
        `    ${'%%{init:{}}%% '.repeat(1_500)}`,
        '    Idle -> Running',
      ];
      const giantRaw = giantLines.join('\n');
      expect(giantRaw.length).toBeGreaterThanOrEqual(50_000);

      const scanStart = performance.now();
      const structure = scanStateDiagramStructure(giantLines);
      const scanMs = performance.now() - scanStart;
      expect(scanMs).toBeLessThan(250);
      expect(structure.unclosedBlocks).toHaveLength(1);
      expect(structure.unclosedBlocks[0].name).toBe('Outer');

      const diagStart = performance.now();
      const diag = buildErrorDiagnostic(
        new Error(`Parse error on line ${giantLines.length}:`),
        giantRaw,
        { diagramType: 'stateDiagram' }
      );
      const diagMs = performance.now() - diagStart;
      expect(diagMs).toBeLessThan(250);
      expect(diag.line).toBe(giantLines.length);

      // Dedicated 50KB+ repeated `state a { ` + trailing `<<` O(N) guard against stereotype rescans
      const repeatedStateLine = `${'state a { '.repeat(5_100)}<<`;
      expect(repeatedStateLine.length).toBeGreaterThanOrEqual(50_000);
      const repStart = performance.now();
      const repStructure = scanStateDiagramStructure(['stateDiagram-v2', repeatedStateLine]);
      const repMs = performance.now() - repStart;
      expect(repMs).toBeLessThan(250);
      expect(repStructure.unclosedBlocks).toHaveLength(5_100);
    });

    it('renders a 35KB+ malformed XSS stateDiagram-v2 safely in strict mode (< 250ms, zero executable nodes)', async () => {
      // Warm up lazy stateDiagram module import before starting render timer
      await mermaidAPI.parse('stateDiagram-v2\n  [*] --> Warmup');

      const commentPad = Array.from(
        { length: 700 },
        (_, idx) => `%% padding comment line ${idx} ${'x'.repeat(30)}`
      );
      const xssPayload = '  BadState -> <img src=x onerror=alert(1)><script>alert(2)</script>';
      const xssDiagram = ['stateDiagram-v2', ...commentPad, xssPayload].join('\n');
      expect(xssDiagram.length).toBeGreaterThanOrEqual(35_000);
      expect(xssDiagram.length).toBeLessThan(50_000);

      const container = document.createElement('div');
      document.body.appendChild(container);

      const started = performance.now();
      let caught: JisonDiagnosticError | undefined;
      try {
        await mermaid.render(nextId('state-xss'), xssDiagram, container);
      } catch (error) {
        caught = error as JisonDiagnosticError;
      }
      const elapsedMs = performance.now() - started;

      expect(elapsedMs).toBeLessThan(250);
      expect(caught).toBeDefined();
      const diag = assertValidDiagnostic(caught?.diagnostic, xssDiagram, 'state-xss');
      expect(diag.line).toBe(commentPad.length + 2);
      expect(diag.sourceLine).toContain('<img src=x onerror=alert(1)>');

      const svgHtml = container.innerHTML;
      const parsedDoc = new DOMParser().parseFromString(svgHtml, 'text/html');
      expect(parsedDoc.querySelectorAll('img, script, iframe, foreignObject')).toHaveLength(0);
      for (const el of [...parsedDoc.querySelectorAll('*')]) {
        for (const attr of [...el.attributes]) {
          expect(attr.name.toLowerCase()).not.toMatch(/^on/);
        }
      }
    });
  });

  describe('6. Valid stateDiagram & stateDiagram-v2 Zero-Regression Sanity', () => {
    it('parses rich valid stateDiagram-v2 and legacy stateDiagram cleanly via mermaidAPI.parse', async () => {
      const validV2 = [
        'stateDiagram-v2',
        '  direction LR',
        '  hide empty description',
        '  classDef active fill:#eef,stroke:#333',
        '  [*] --> 待支付',
        '  state "Order Processing" as Processing {',
        '    [*] --> Validating',
        '    Validating --> Charged',
        '    --',
        '    [*] --> Logging',
        '  }',
        '  state fork_state <<fork>>',
        '  state join_state <<join>>',
        '  state choice_state <<choice>>',
        '  待支付 --> Processing : 支付（微信）；完成',
        '  note right of 待支付 : 等待付款',
        '  note left of 待支付 ： 标题',
        '    多行中文备注内容',
        '  end note',
        '  订单（新） --> 订单【已付款】 : 确认',
        '  Processing --> [*] : done',
        '  class Processing active',
      ].join('\n');

      const v2Res = await mermaidAPI.parse(validV2);
      expect(v2Res).toBeTruthy();
      expect(v2Res.diagramType).toBe('stateDiagram');

      const validLegacy = [
        'stateDiagram',
        '  [*] --> Still',
        '  Still --> Moving : start',
        '  Moving --> [*]',
      ].join('\n');

      const legacyRes = await mermaidAPI.parse(validLegacy);
      expect(legacyRes).toBeTruthy();
      expect(legacyRes.diagramType).toBe('stateDiagram');
    });
  });

  describe('7. PR #2H-2a High-Pain User-Visible State Mistakes & Round-Trip Try Verification', () => {
    it('diagnoses location-less STATE_MULTIWORD_NAME and reversed composite alias in Step 5', async () => {
      const multiWord = [
        'stateDiagram-v2',
        '  [*] --> Order_Processing',
        '  state Order Processing {',
        '    [*] --> Validating',
        '    Validating --> Charged',
        '  }',
      ].join('\n');

      const err = await captureParseError(multiWord);
      const diag = assertValidDiagnostic(err.diagnostic, multiWord, 'multiword-name');
      expect(diag.code).toBe('STATE_MULTIWORD_NAME');
      expect(diag.line).toBe(3);
      expect(diag.column).toBe(9);
      expect(diag.suggestion).toBe('state "Order Processing" as Order_Processing {');

      // Reversed composite alias `state s1 as "Long" {` hits jison L133 -> STATE_ALIAS_SYNTAX
      const reversedAlias = [
        'stateDiagram-v2',
        '  state myState as "Long Title" {',
        '    [*] --> A',
        '  }',
      ].join('\n');
      const revErr = await captureParseError(reversedAlias);
      const revDiag = assertValidDiagnostic(revErr.diagnostic, reversedAlias, 'reversed-alias');
      expect(revDiag.code).toBe('STATE_ALIAS_SYNTAX');
      expect(revDiag.line).toBe(2);
      expect(revDiag.suggestion).toBe('state "Long Title" as myState {');

      // Embedded double quote in multi-word name suppresses broken nested-quote Try suggestion
      const quotedMulti = [
        'stateDiagram-v2',
        '  state Foo Bar "Baz" {',
        '    [*] --> A',
        '  }',
      ].join('\n');
      const qmErr = await captureParseError(quotedMulti);
      const qmDiag = assertValidDiagnostic(qmErr.diagnostic, quotedMulti, 'multiword-embedded-q');
      expect(qmDiag.code).toBe('STATE_MULTIWORD_NAME');
      expect(qmDiag.suggestion).toBeUndefined();

      // Synthetic reserved-word-only multiword (`default !` -> sanitized `default` -> `defaultState`)
      const resDiag = buildErrorDiagnostic(
        new Error('Error: State name must be a single word. Found: "default !"'),
        'stateDiagram-v2\n  state default ! {\n    [*] --> A\n  }',
        { diagramType: 'stateDiagram' }
      );
      expect(resDiag.code).toBe('STATE_MULTIWORD_NAME');
      expect(resDiag.suggestion).toBe('state "default !" as defaultState {');
    });

    it('diagnoses STATE_GROUP_EXTRA_DESCRIPTION pointing directly to the 2nd label source', async () => {
      const twoDescs = [
        'stateDiagram-v2',
        '  state S1 {',
        '    [*] --> A',
        '  }',
        '  S1 : first label',
        '  S1 : duplicate label',
      ].join('\n');

      const err = await captureParseError(twoDescs);
      const diag = assertValidDiagnostic(err.diagnostic, twoDescs, 'group-extra-desc');
      expect(diag.code).toBe('STATE_GROUP_EXTRA_DESCRIPTION');
      expect(diag.line).toBe(6);
      expect(diag.sourceLine).toBe('  S1 : duplicate label');

      const aliasPlusDesc = [
        'stateDiagram-v2',
        '  state "Title" as S1 {',
        '    [*] --> A',
        '  }',
        '  S1 : extra label',
      ].join('\n');
      const err2 = await captureParseError(aliasPlusDesc);
      const diag2 = assertValidDiagnostic(err2.diagnostic, aliasPlusDesc, 'group-alias-extra');
      expect(diag2.code).toBe('STATE_GROUP_EXTRA_DESCRIPTION');
      expect(diag2.line).toBe(5);
      expect(diag2.sourceLine).toBe('  S1 : extra label');
    });

    it('diagnoses STATE_UNCLOSED_COMPOSITE (end instead of }, glued brace, plain EOF)', async () => {
      const endCase = [
        'stateDiagram-v2',
        '  [*] --> Active',
        '  state Active {',
        '    [*] --> Running',
        '    Running --> Paused',
        '  end',
      ].join('\n');

      const err = await captureParseError(endCase);
      const diag = assertValidDiagnostic(err.diagnostic, endCase, 'unclosed-end');
      expect(diag.code).toBe('STATE_UNCLOSED_COMPOSITE');
      expect(diag.line).toBe(3);
      expect(diag.column).toBe(3);
      expect(diag.hint).toContain("not 'end'");
      expect(diag.suggestion).toBe('}');

      const gluedCase = ['stateDiagram-v2', '  state Active { A}'].join('\n');
      const gluedErr = await captureParseError(gluedCase);
      const gluedDiag = assertValidDiagnostic(gluedErr.diagnostic, gluedCase, 'unclosed-glued');
      expect(gluedDiag.code).toBe('STATE_UNCLOSED_COMPOSITE');
      expect(gluedDiag.line).toBe(2);
      expect(gluedDiag.hint).toContain('whitespace');
      expect(gluedDiag.suggestion).toBe('}');
    });

    it('diagnoses STATE_MISSING_STATE_KEYWORD for bare Active { and detached { without misfiring on state {', async () => {
      const bareBlock = ['stateDiagram-v2', '  Active {', '    [*] --> Running', '  }'].join('\n');
      const err = await captureParseError(bareBlock);
      const diag = assertValidDiagnostic(err.diagnostic, bareBlock, 'missing-state-kw');
      expect(diag.code).toBe('STATE_MISSING_STATE_KEYWORD');
      expect(diag.line).toBe(2);
      expect(diag.column).toBe(3);
      expect(diag.suggestion).toBe('state Active {');

      const detachedBrace = [
        'stateDiagram-v2',
        '  state Active',
        '',
        '  {',
        '    [*] --> Running',
        '  }',
      ].join('\n');
      const err2 = await captureParseError(detachedBrace);
      const diag2 = assertValidDiagnostic(err2.diagnostic, detachedBrace, 'detached-brace');
      expect(diag2.code).toBe('STATE_MISSING_STATE_KEYWORD');
      expect(diag2.line).toBe(4);
      expect(diag2.suggestion).toBe('state Active {');

      // Anonymous `state {` must NEVER emit `Try: state state {`
      const anonState = ['stateDiagram-v2', '  state {', '    [*] --> A', '  }'].join('\n');
      const anonErr = await captureParseError(anonState);
      const anonDiag = assertValidDiagnostic(anonErr.diagnostic, anonState, 'anon-state-brace');
      expect(anonDiag.code).not.toBe('STATE_MISSING_STATE_KEYWORD');
      expect(anonDiag.suggestion).not.toBe('state state {');
    });

    it('diagnoses STATE_INVALID_ARROW (frontmatter ->, <-, <--, -.->, ->>, --->, PlantUML, root --, chained)', async () => {
      const fmArrow = [
        '---',
        'title: Order Lifecycle',
        '---',
        '%% Draft workflow states',
        'stateDiagram-v2',
        '  [*] --> Pending',
        '  Pending -> Paid : payment confirmed',
        '  Paid --> [*]',
      ].join('\n');
      const err = await captureParseError(fmArrow);
      const diag = assertValidDiagnostic(err.diagnostic, fmArrow, 'fm-arrow');
      expect(diag.code).toBe('STATE_INVALID_ARROW');
      expect(diag.line).toBe(7);
      expect(diag.column).toBe(11);
      expect(diag.suggestion).toBe('Pending --> Paid : payment confirmed');

      const reverseArrow = 'stateDiagram-v2\n  Done <-- Active : finish';
      const revErr = await captureParseError(reverseArrow);
      const revDiag = assertValidDiagnostic(revErr.diagnostic, reverseArrow, 'rev-arrow');
      expect(revDiag.code).toBe('STATE_INVALID_ARROW');
      expect(revDiag.suggestion).toBe('Active --> Done : finish');

      const plantUml = 'stateDiagram-v2\n  Pending -down-> Paid';
      const plantErr = await captureParseError(plantUml);
      const plantDiag = assertValidDiagnostic(plantErr.diagnostic, plantUml, 'plantuml-arrow');
      expect(plantDiag.code).toBe('STATE_INVALID_ARROW');
      expect(plantDiag.suggestion).toBe('Pending --> Paid');

      const hyphenPlusArrow = 'stateDiagram-v2\n  my-state -> next-state : go';
      const haErr = await captureParseError(hyphenPlusArrow);
      const haDiag = assertValidDiagnostic(haErr.diagnostic, hyphenPlusArrow, 'hyphen-arrow');
      expect(haDiag.code).toBe('STATE_INVALID_ARROW');
      expect(haDiag.suggestion).toBe('my_state --> next_state : go');

      const rootConcurrent = 'stateDiagram-v2\n  [*] --> A\n  --\n  [*] --> B';
      const rcErr = await captureParseError(rootConcurrent);
      const rcDiag = assertValidDiagnostic(rcErr.diagnostic, rootConcurrent, 'root-concurrent');
      expect(rcDiag.code).toBe('STATE_INVALID_ARROW');
      expect(rcDiag.line).toBe(3);
      expect(rcDiag.suggestion).toBeUndefined();

      const chained = 'stateDiagram-v2\n  A --> B --> C';
      const chErr = await captureParseError(chained);
      const chDiag = assertValidDiagnostic(chErr.diagnostic, chained, 'chained-arrow');
      expect(chDiag.code).toBe('STATE_INVALID_ARROW');
      expect(chDiag.column).toBe(11);
      expect(chDiag.suggestion).toBeUndefined();
    });

    it('diagnoses STATE_HYPHEN_IN_ID across transitions, inline notes, and classDef/style IDs with zero-FP exemptions', async () => {
      const hyphenTrans = 'stateDiagram-v2\n  my-state --> next-state : ok';
      const err = await captureParseError(hyphenTrans);
      const diag = assertValidDiagnostic(err.diagnostic, hyphenTrans, 'hyphen-trans');
      expect(diag.code).toBe('STATE_HYPHEN_IN_ID');
      expect(diag.line).toBe(2);
      expect(diag.column).toBe(5);
      expect(diag.suggestion).toBe('my_state --> next_state : ok');

      const inlineNote = 'stateDiagram-v2\n  note right of my-state : inline note';
      const noteErr = await captureParseError(inlineNote);
      const noteDiag = assertValidDiagnostic(noteErr.diagnostic, inlineNote, 'hyphen-inline-note');
      expect(noteDiag.code).toBe('STATE_HYPHEN_IN_ID');
      expect(noteDiag.suggestion).toBe('note right of my_state : inline note');

      const classDefHyphen = 'stateDiagram-v2\n  classDef my-style fill:#f00,font-weight:bold';
      const cdErr = await captureParseError(classDefHyphen);
      const cdDiag = assertValidDiagnostic(cdErr.diagnostic, classDefHyphen, 'hyphen-classdef');
      expect(cdDiag.code).toBe('STATE_HYPHEN_IN_ID');
      expect(cdDiag.suggestion).toBe('classDef my_style fill:#f00,font-weight:bold');

      // Zero-FP exemptions: valid arrows (`==>`, `..>`, `<-->`, `-->>`) & valid hyphen contexts parse cleanly
      const validHyphenContexts = [
        'stateDiagram-v2',
        '  classDef goodStyle fill:#f00,font-weight:bold,stroke-width:2px',
        '  state my-state {',
        '    [*] ==> Inner',
        '    Inner ..> Next',
        '    Next <--> Final',
        '    Final -->> [*]',
        '  }',
        '  state "Label" as my-alias',
        '  class my-state goodStyle',
        '  note right of my-state',
        '    multi-line note allows hyphenated target',
        '  end note',
      ].join('\n');
      const parsed = await mermaidAPI.parse(validHyphenContexts);
      expect(parsed.diagramType).toBe('stateDiagram');
    });

    it('round-trips Try suggestions cleanly through mermaidAPI.parse across PR #2H-2a detectors', async () => {
      const cases: readonly { name: string; raw: string; expectedCode: string }[] = [
        {
          name: 'multiword-composite',
          raw: 'stateDiagram-v2\n  state Order Processing {\n    [*] --> Validating\n  }',
          expectedCode: 'STATE_MULTIWORD_NAME',
        },
        {
          name: 'reversed-composite-alias',
          raw: 'stateDiagram-v2\n  state orderState as "Order Flow" {\n    [*] --> Validating\n  }',
          expectedCode: 'STATE_ALIAS_SYNTAX',
        },
        {
          name: 'missing-state-keyword',
          raw: 'stateDiagram-v2\n  Active {\n    [*] --> Running\n  }',
          expectedCode: 'STATE_MISSING_STATE_KEYWORD',
        },
        {
          name: 'single-dash-arrow',
          raw: 'stateDiagram-v2\n  Pending -> Paid : confirmed',
          expectedCode: 'STATE_INVALID_ARROW',
        },
        {
          name: 'dotted-arrow',
          raw: 'stateDiagram-v2\n  Pending -.-> Paid : retry',
          expectedCode: 'STATE_INVALID_ARROW',
        },
        {
          name: 'sequence-arrow',
          raw: 'stateDiagram-v2\n  Pending ->> Paid',
          expectedCode: 'STATE_INVALID_ARROW',
        },
        {
          name: 'long-dash-arrow',
          raw: 'stateDiagram-v2\n  Pending ---> Paid',
          expectedCode: 'STATE_INVALID_ARROW',
        },
        {
          name: 'reverse-arrow',
          raw: 'stateDiagram-v2\n  Paid <-- Pending : pay',
          expectedCode: 'STATE_INVALID_ARROW',
        },
        {
          name: 'plantuml-arrow',
          raw: 'stateDiagram-v2\n  Pending -right-> Paid',
          expectedCode: 'STATE_INVALID_ARROW',
        },
        {
          name: 'root-double-dash-arrow',
          raw: 'stateDiagram-v2\n  Pending -- Paid',
          expectedCode: 'STATE_INVALID_ARROW',
        },
        {
          name: 'hyphen-plus-arrow',
          raw: 'stateDiagram-v2\n  in-progress -> all-done : complete',
          expectedCode: 'STATE_INVALID_ARROW',
        },
        {
          name: 'hyphen-transition',
          raw: 'stateDiagram-v2\n  in-progress --> all-done : complete',
          expectedCode: 'STATE_HYPHEN_IN_ID',
        },
        {
          name: 'hyphen-inline-note',
          raw: 'stateDiagram-v2\n  note right of in-progress : working',
          expectedCode: 'STATE_HYPHEN_IN_ID',
        },
        {
          name: 'hyphen-classdef',
          raw: 'stateDiagram-v2\n  classDef my-style fill:#f9f,stroke-width:2px',
          expectedCode: 'STATE_HYPHEN_IN_ID',
        },
      ];

      for (const tc of cases) {
        const err = await captureParseError(tc.raw);
        const diag = assertValidDiagnostic(err.diagnostic, tc.raw, tc.name);
        expect(diag.code, `${tc.name} code`).toBe(tc.expectedCode);
        expect(diag.suggestion, `${tc.name} missing suggestion`).toBeDefined();

        const lines = tc.raw.split('\n');
        lines[diag.line - 1] = diag.suggestion!;
        const fixed = lines.join('\n');
        const parsed = await mermaidAPI.parse(fixed);
        expect(parsed.diagramType, `${tc.name} round-trip failed for:\n${fixed}`).toBe(
          'stateDiagram'
        );
      }

      // Unclosed composite round-trip: append `}`
      const unclosed = 'stateDiagram-v2\n  state Active {\n    [*] --> Idle';
      const uErr = await captureParseError(unclosed);
      const uDiag = assertValidDiagnostic(uErr.diagnostic, unclosed, 'unclosed-rt');
      expect(uDiag.code).toBe('STATE_UNCLOSED_COMPOSITE');
      expect(uDiag.suggestion).toBe('}');
      const fixedUnclosed = `${unclosed}\n${uDiag.suggestion!}`;
      expect((await mermaidAPI.parse(fixedUnclosed)).diagramType).toBe('stateDiagram');
    });

    it('keeps all PR #2H-2a detectors strictly O(N) (< 250ms) on 50KB+ adversarial inputs', () => {
      const probes: readonly { name: string; raw: string; errorLine: number }[] = [
        {
          name: '50kb-dashes-and-arrows',
          raw: `stateDiagram-v2\n  A ${'-'.repeat(50_000)}> B`,
          errorLine: 2,
        },
        {
          name: '50kb-plantuml-unclosed-brackets',
          raw: `stateDiagram-v2\n  A ${'-[#red'.repeat(8_500)} B`,
          errorLine: 2,
        },
        {
          name: '50kb-hyphen-burst',
          raw: `stateDiagram-v2\n  ${'a-b '.repeat(12_600)}`,
          errorLine: 2,
        },
        {
          name: '50kb-chained-arrows',
          raw: `stateDiagram-v2\n  ${'A --> '.repeat(8_500)}B`,
          errorLine: 2,
        },
      ];

      for (const probe of probes) {
        expect(probe.raw.length).toBeGreaterThanOrEqual(50_000);
        const start = performance.now();
        const diag = buildErrorDiagnostic(
          new Error(`Parse error on line ${probe.errorLine}:`),
          probe.raw,
          { diagramType: 'stateDiagram' }
        );
        const elapsedMs = performance.now() - start;
        expect(elapsedMs, `${probe.name} exceeded 250ms`).toBeLessThan(250);
        expect(diag.line).toBe(probe.errorLine);
      }
    });
  });
});
