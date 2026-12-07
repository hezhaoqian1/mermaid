// cspell:ignore accdescr acctitle classdef fsm fullwidth jison lookahead lookback multiword redos statechart statecharts statediagram statediagrams statediagramv2 statediagrm statemachine unquoted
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
  getVisualColumnWidth,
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

  async function assertStateParsesCleanly(input: string, label: string): Promise<void> {
    try {
      const res = await mermaidAPI.parse(input);
      expect(Boolean(res), `${label}: expected truthy parse result`).toBe(true);
      if (typeof res === 'object' && res !== null) {
        expect(res.diagramType, `${label}: expected stateDiagram diagramType`).toBe('stateDiagram');
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      throw new Error(`${label} unexpectedly failed mermaidAPI.parse():\n${msg}`);
    }
  }

  async function applyStateSuggestionAndParse(
    input: string,
    lineNumber: number,
    suggestion: string | undefined
  ): Promise<void> {
    expect(suggestion, `Expected copy-pastable Try: suggestion for:\n${input}`).toBeDefined();
    const lines = input.replace(/\r\n?/g, '\n').split('\n');
    lines[lineNumber - 1] = suggestion!;
    const patched = lines.join('\n');
    await assertStateParsesCleanly(patched, `Fixed state diagram:\n${patched}`);
  }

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

  describe('8. PR #2H-2b Notes, Aliases, Header, Reserved Keywords & Zero-FP State CJK Full-Width', () => {
    it('diagnoses STATE_HEADER_SYNTAX without false-positiving on valid headers', async () => {
      const cases: readonly { name: string; raw: string; expectedTry: string }[] = [
        {
          name: 'header-inline-direction-lr',
          raw: 'stateDiagram-v2 direction LR\n  [*] --> A',
          expectedTry: 'direction LR',
        },
        {
          name: 'header-glued-lr',
          raw: 'stateDiagram-v2LR\n  [*] --> A',
          expectedTry: 'stateDiagram-v2',
        },
        {
          name: 'header-trailing-semi',
          raw: 'stateDiagram-v2;\n  [*] --> A',
          expectedTry: 'stateDiagram-v2',
        },
        {
          name: 'header-bad-v3',
          raw: 'stateDiagram-v3\n  [*] --> A',
          expectedTry: 'stateDiagram-v2',
        },
        {
          name: 'header-glued-comment',
          raw: 'stateDiagram-v2%%comment\n  [*] --> A',
          expectedTry: 'stateDiagram-v2 %%comment',
        },
      ];

      for (const tc of cases) {
        const err = await captureParseError(tc.raw);
        const diag = assertValidDiagnostic(err.diagnostic, tc.raw, tc.name);
        expect(diag.code, `${tc.name} code`).toBe('STATE_HEADER_SYNTAX');
        expect(diag.line, `${tc.name} line`).toBe(1);
        expect(diag.suggestion, `${tc.name} Try`).toBe(tc.expectedTry);
      }

      // Valid headers parse cleanly (zero false positives)
      for (const valid of [
        'stateDiagram-v2 LR\n  [*] --> A',
        'stateDiagram-v2 TD\n  [*] --> A',
        'stateDiagram-v2 direction TD\n  [*] --> A',
      ]) {
        expect((await mermaidAPI.parse(valid)).diagramType).toBe('stateDiagram');
      }
    });

    it('diagnoses STATE_NOTE_SYNTAX and STATE_UNCLOSED_NOTE across placement, floating, colon, and EOF mistakes', async () => {
      const noteOver = 'stateDiagram-v2\n  [*] --> Active\n  note over Active : Awaiting payment';
      const overErr = await captureParseError(noteOver);
      const overDiag = assertValidDiagnostic(overErr.diagnostic, noteOver, 'note-over');
      expect(overDiag.code).toBe('STATE_NOTE_SYNTAX');
      expect(overDiag.line).toBe(3);
      expect(overDiag.column).toBe(8);
      expect(overDiag.suggestion).toBe('note right of Active : Awaiting payment');

      const noteFor = 'stateDiagram-v2\n  note for Active "Wait here"';
      const forErr = await captureParseError(noteFor);
      const forDiag = assertValidDiagnostic(forErr.diagnostic, noteFor, 'note-for');
      expect(forDiag.code).toBe('STATE_NOTE_SYNTAX');
      expect(forDiag.suggestion).toBe('note right of Active : Wait here');

      const floatNoAs = 'stateDiagram-v2\n  note "Floating text"';
      const floatErr = await captureParseError(floatNoAs);
      const floatDiag = assertValidDiagnostic(floatErr.diagnostic, floatNoAs, 'float-no-as');
      expect(floatDiag.code).toBe('STATE_NOTE_SYNTAX');
      expect(floatDiag.suggestion).toBe('note "Floating text" as N1');

      const emptyColon = 'stateDiagram-v2\n  note right of Active :';
      const emptyErr = await captureParseError(emptyColon);
      const emptyDiag = assertValidDiagnostic(emptyErr.diagnostic, emptyColon, 'note-empty-colon');
      expect(emptyDiag.code).toBe('STATE_NOTE_SYNTAX');
      expect(emptyDiag.suggestion).toBe('note right of Active : Note text');

      const extraColon = 'stateDiagram-v2\n  note right of Active : status: ok';
      const extraErr = await captureParseError(extraColon);
      const extraDiag = assertValidDiagnostic(extraErr.diagnostic, extraColon, 'note-extra-colon');
      expect(extraDiag.code).toBe('STATE_NOTE_SYNTAX');
      expect(extraDiag.suggestion).toBeUndefined();

      const unclosedNote = 'stateDiagram-v2\n  note right of Active\n    forgot end note';
      const uncErr = await captureParseError(unclosedNote);
      const uncDiag = assertValidDiagnostic(uncErr.diagnostic, unclosedNote, 'unclosed-note');
      expect(uncDiag.code).toBe('STATE_UNCLOSED_NOTE');
      expect(uncDiag.line).toBe(2);
      expect(uncDiag.suggestion).toBe('end note');

      const badEndNote = 'stateDiagram-v2\n  note right of Active\n    body\n  endnote';
      const badEndErr = await captureParseError(badEndNote);
      const badEndDiag = assertValidDiagnostic(badEndErr.diagnostic, badEndNote, 'bad-endnote');
      expect(badEndDiag.code).toBe('STATE_UNCLOSED_NOTE');
      expect(badEndDiag.hint).toContain('end note');
      expect(badEndDiag.suggestion).toBe('end note');

      // Suggestion-safety guards: never emit invalid Try for hyphenated/empty/nested-quote notes
      const noteForHyphen = 'stateDiagram-v2\n  note for my-state "Wait"';
      const nfHErr = await captureParseError(noteForHyphen);
      const nfHDiag = assertValidDiagnostic(nfHErr.diagnostic, noteForHyphen, 'note-for-hyphen');
      expect(nfHDiag.code).toBe('STATE_NOTE_SYNTAX');
      expect(nfHDiag.suggestion).toBeUndefined();

      const noteOverBlank = 'stateDiagram-v2\n  note over Active :   ';
      const noBErr = await captureParseError(noteOverBlank);
      const noBDiag = assertValidDiagnostic(noBErr.diagnostic, noteOverBlank, 'note-over-blank');
      expect(noBDiag.code).toBe('STATE_NOTE_SYNTAX');
      expect(noBDiag.suggestion).toBeUndefined();

      const noteNestedQuote = 'stateDiagram-v2\n  note \'Say "hi"\' as N1';
      const nqErr = await captureParseError(noteNestedQuote);
      const nqDiag = assertValidDiagnostic(nqErr.diagnostic, noteNestedQuote, 'note-nested-quote');
      expect(nqDiag.code).toBe('STATE_NOTE_SYNTAX');
      expect(nqDiag.suggestion).toBeUndefined();
    });

    it('diagnoses STATE_ALIAS_SYNTAX (missing as, reversed non-ASCII, single quotes, empty quotes, quoted transition)', async () => {
      const cases: readonly { name: string; raw: string; expectedTry?: string }[] = [
        {
          name: 'missing-as-id',
          raw: 'stateDiagram-v2\n  state "Long Name"\n  [*] --> A',
          expectedTry: 'state "Long Name" as Long_Name',
        },
        {
          name: 'missing-as-before-brace',
          raw: 'stateDiagram-v2\n  state "Long Name" {\n    [*] --> A\n  }',
          expectedTry: 'state "Long Name" as Long_Name {',
        },
        {
          name: 'dangling-as-before-brace',
          raw: 'stateDiagram-v2\n  state "Long Name" as{\n    [*] --> A\n  }',
          expectedTry: 'state "Long Name" as Long_Name {',
        },
        {
          name: 'missing-as-keyword',
          raw: 'stateDiagram-v2\n  state "Long Name" s1',
          expectedTry: 'state "Long Name" as s1',
        },
        {
          name: 'reversed-non-ascii',
          raw: 'stateDiagram-v2\n  state 状态1 as "长名称" {\n    [*] --> A\n  }',
          expectedTry: 'state "长名称" as 状态1 {',
        },
        {
          name: 'single-quoted-alias',
          raw: "stateDiagram-v2\n  state 'Long Name' as s1",
          expectedTry: 'state "Long Name" as s1',
        },
        {
          name: 'single-quoted-nested-double-quote',
          raw: 'stateDiagram-v2\n  state \'Say "hi"\' as s1',
          expectedTry: undefined,
        },
        {
          name: 'empty-quoted-alias',
          raw: 'stateDiagram-v2\n  state "" as s1',
          expectedTry: 'state "s1" as s1',
        },
        {
          name: 'quoted-transition',
          raw: 'stateDiagram-v2\n  "A" --> "B"',
          expectedTry: undefined,
        },
        {
          name: 'unclosed-state-quote',
          raw: 'stateDiagram-v2\n  state "Unclosed Label as s1\n  [*] --> A',
          expectedTry: undefined,
        },
      ];

      for (const tc of cases) {
        const err = await captureParseError(tc.raw);
        const diag = assertValidDiagnostic(err.diagnostic, tc.raw, tc.name);
        expect(diag.code, `${tc.name} code`).toBe('STATE_ALIAS_SYNTAX');
        expect(diag.line, `${tc.name} line`).toBe(2);
        expect(diag.suggestion, `${tc.name} Try`).toBe(tc.expectedTry);
      }

      // Zero-FP: valid multi-line `state "L1\nL2" as s1` must NOT trigger unclosed-quote FP on prior-line lookback
      const multiLineQuotedWithLaterErr = [
        'stateDiagram-v2',
        '  state "Line 1',
        '  Line 2" as s1 { --> }',
      ].join('\n');
      const mlErr = await captureParseError(multiLineQuotedWithLaterErr);
      const mlDiag = assertValidDiagnostic(
        mlErr.diagnostic,
        multiLineQuotedWithLaterErr,
        'multiline-quoted-zero-fp'
      );
      expect(mlDiag.code).not.toBe('STATE_ALIAS_SYNTAX');
    });

    it('diagnoses STATE_RESERVED_KEYWORD on RHS, LHS, and classDef default while exempting valid state --> A', async () => {
      const cases: readonly { name: string; raw: string; expectedTry: string }[] = [
        {
          name: 'rhs-default',
          raw: 'stateDiagram-v2\n  [*] --> default',
          expectedTry: '[*] --> defaultState',
        },
        {
          name: 'rhs-state',
          raw: 'stateDiagram-v2\n  [*] --> state\n  A --> B',
          expectedTry: '[*] --> stateState',
        },
        {
          name: 'lhs-click',
          raw: 'stateDiagram-v2\n  click --> Active',
          expectedTry: 'clickState --> Active',
        },
        {
          name: 'lhs-note',
          raw: 'stateDiagram-v2\n  note --> Active',
          expectedTry: 'noteState --> Active',
        },
        {
          name: 'classdef-default',
          raw: 'stateDiagram-v2\n  classDef default fill:#f9f',
          expectedTry: 'classDef defaultStyle fill:#f9f',
        },
      ];

      for (const tc of cases) {
        const err = await captureParseError(tc.raw);
        const diag = assertValidDiagnostic(err.diagnostic, tc.raw, tc.name);
        expect(diag.code, `${tc.name} code`).toBe('STATE_RESERVED_KEYWORD');
        expect(diag.line, `${tc.name} line`).toBe(2);
        expect(diag.suggestion, `${tc.name} Try`).toBe(tc.expectedTry);
      }

      // Valid `state --> A` and INITIAL-only `default --> A` inside composite `<struct>` parse cleanly
      expect((await mermaidAPI.parse('stateDiagram-v2\n  state --> Active')).diagramType).toBe(
        'stateDiagram'
      );
      expect(
        (await mermaidAPI.parse('stateDiagram-v2\n  state Active {\n    default --> A\n  }'))
          .diagramType
      ).toBe('stateDiagram');

      // Zero-FP: valid `default --> A` inside composite `<struct>` must NOT trigger STATE_RESERVED_KEYWORD on prior-line lookback
      const validDefaultInComposite = [
        'stateDiagram-v2',
        '  state Active {',
        '    default --> A',
        '    --> B',
        '  }',
      ].join('\n');
      const vdcErr = await captureParseError(validDefaultInComposite);
      const vdcDiag = assertValidDiagnostic(
        vdcErr.diagnostic,
        validDefaultInComposite,
        'default-in-composite-zero-fp'
      );
      expect(vdcDiag.code).not.toBe('STATE_RESERVED_KEYWORD');
    });

    it('applies audited zero-FP State CJK full-width rules (note ：, alias “”, token-start ｝)', async () => {
      // Flagship Case 4: CJK full-width `：` in inline note with valid CJK `（30分钟超时）`
      const cjkNote = [
        'stateDiagram-v2',
        '  [*] --> 待支付',
        '  note right of 待支付 ： 等待付款（30分钟超时）',
        '  待支付 --> 已完成',
      ].join('\n');
      const cjkErr = await captureParseError(cjkNote);
      const cjkDiag = assertValidDiagnostic(cjkErr.diagnostic, cjkNote, 'cjk-note-colon');
      expect(cjkDiag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(cjkDiag.line).toBe(3);
      expect(cjkDiag.column).toBe(21);
      expect(cjkDiag.visualColumn).toBe(24);
      expect(cjkDiag.suggestion).toBe('note right of 待支付 : 等待付款（30分钟超时）');

      // Same full-width `：` when EOF is many lines away -> still FULLWIDTH_PUNCTUATION (not STATE_UNCLOSED_NOTE)
      const cjkNoteFarEof = [
        'stateDiagram-v2',
        '  [*] --> 待支付',
        '  note right of 待支付 ： 等待付款（30分钟超时）',
        '  待支付 --> 审核中',
        '  审核中 --> 待发货',
        '  待发货 --> 已发货',
        '  已发货 --> 已完成',
        '  已完成 --> [*]',
      ].join('\n');
      const cjkFarErr = await captureParseError(cjkNoteFarEof);
      const cjkFarDiag = assertValidDiagnostic(cjkFarErr.diagnostic, cjkNoteFarEof, 'cjk-note-far');
      expect(cjkFarDiag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(cjkFarDiag.line).toBe(3);
      expect(cjkFarDiag.column).toBe(21);
      expect(cjkFarDiag.visualColumn).toBe(24);

      // Smart quotes on `state “待支付” as pending` -> FULLWIDTH_PUNCTUATION with valid Try
      const smartQuoteAlias = 'stateDiagram-v2\n  state “待支付” as pending';
      const sqErr = await captureParseError(smartQuoteAlias);
      const sqDiag = assertValidDiagnostic(sqErr.diagnostic, smartQuoteAlias, 'smart-quote-alias');
      expect(sqDiag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(sqDiag.suggestion).toBe('state "待支付" as pending');

      // Token-start full-width `｝` closing an unclosed composite
      const fullwidthBrace = [
        'stateDiagram-v2',
        '  state 订单 {',
        '    [*] --> 待支付',
        '  ｝',
      ].join('\n');
      const fbErr = await captureParseError(fullwidthBrace);
      const fbDiag = assertValidDiagnostic(fbErr.diagnostic, fullwidthBrace, 'fullwidth-brace');
      expect(fbDiag.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(fbDiag.line).toBe(4);
      expect(fbDiag.suggestion).toBe('}');

      // Zero-FP: closed CJK multi-line note with `：` followed by an unrelated error later MUST NOT trigger Step 8 FP
      const closedNoteThenErr = [
        'stateDiagram-v2',
        '  note right of 待支付 ： 标题',
        '    详情内容',
        '  end note',
        '  Idle -> Running',
      ].join('\n');
      const cnErr = await captureParseError(closedNoteThenErr);
      const cnDiag = assertValidDiagnostic(cnErr.diagnostic, closedNoteThenErr, 'closed-cjk-note');
      expect(cnDiag.code).toBe('STATE_INVALID_ARROW');
      expect(cnDiag.line).toBe(5);
    });

    it('round-trips Try suggestions cleanly through mermaidAPI.parse across PR #2H-2b & all 4 Flagship Part 3 fixtures', async () => {
      const roundTrips: readonly { name: string; raw: string; expectedCode: string }[] = [
        {
          name: 'flagship-17-arrow-fm',
          raw: [
            '---',
            'title: Order Lifecycle',
            '---',
            '%% Draft workflow states',
            'stateDiagram-v2',
            '  [*] --> Pending',
            '  Pending -> Paid : payment confirmed',
            '  Paid --> [*]',
          ].join('\n'),
          expectedCode: 'STATE_INVALID_ARROW',
        },
        {
          name: 'flagship-19-multiword',
          raw: [
            'stateDiagram-v2',
            '  [*] --> Order_Processing',
            '  state Order Processing {',
            '    [*] --> Validating',
            '    Validating --> Charged',
            '  }',
          ].join('\n'),
          expectedCode: 'STATE_MULTIWORD_NAME',
        },
        {
          name: 'flagship-20-cjk-note',
          raw: [
            'stateDiagram-v2',
            '  [*] --> 待支付',
            '  note right of 待支付 ： 等待付款（30分钟超时）',
            '  待支付 --> 已完成',
          ].join('\n'),
          expectedCode: 'FULLWIDTH_PUNCTUATION',
        },
        {
          name: 'note-over-rt',
          raw: 'stateDiagram-v2\n  [*] --> Active\n  note over Active : Awaiting payment',
          expectedCode: 'STATE_NOTE_SYNTAX',
        },
        {
          name: 'note-for-rt',
          raw: 'stateDiagram-v2\n  note for Active "Wait here"',
          expectedCode: 'STATE_NOTE_SYNTAX',
        },
        {
          name: 'note-float-rt',
          raw: 'stateDiagram-v2\n  note "Floating text"',
          expectedCode: 'STATE_NOTE_SYNTAX',
        },
        {
          name: 'alias-missing-as-rt',
          raw: 'stateDiagram-v2\n  state "Long Name"\n  [*] --> A',
          expectedCode: 'STATE_ALIAS_SYNTAX',
        },
        {
          name: 'alias-reversed-cjk-rt',
          raw: 'stateDiagram-v2\n  state 状态1 as "长名称" {\n    [*] --> A\n  }',
          expectedCode: 'STATE_ALIAS_SYNTAX',
        },
        {
          name: 'alias-single-quote-rt',
          raw: "stateDiagram-v2\n  state 'Long Name' as s1",
          expectedCode: 'STATE_ALIAS_SYNTAX',
        },
        {
          name: 'reserved-rhs-default-rt',
          raw: 'stateDiagram-v2\n  [*] --> default',
          expectedCode: 'STATE_RESERVED_KEYWORD',
        },
        {
          name: 'reserved-lhs-click-rt',
          raw: 'stateDiagram-v2\n  click --> Active',
          expectedCode: 'STATE_RESERVED_KEYWORD',
        },
        {
          name: 'reserved-classdef-rt',
          raw: 'stateDiagram-v2\n  classDef default fill:#f9f',
          expectedCode: 'STATE_RESERVED_KEYWORD',
        },
        {
          name: 'fullwidth-smart-quote-rt',
          raw: 'stateDiagram-v2\n  state “待支付” as pending',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
        },
        {
          name: 'fullwidth-closing-brace-rt',
          raw: 'stateDiagram-v2\n  state 订单 {\n    [*] --> 待支付\n  ｝',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
        },
      ];

      for (const tc of roundTrips) {
        const err = await captureParseError(tc.raw);
        const diag = assertValidDiagnostic(err.diagnostic, tc.raw, tc.name);
        expect(diag.code, `${tc.name} code`).toBe(tc.expectedCode);
        expect(diag.suggestion, `${tc.name} missing suggestion`).toBeDefined();
        expect(diag.suggestion!.length, `${tc.name} suggestion fits Try box`).toBeLessThanOrEqual(
          68
        );

        const lines = tc.raw.split('\n');
        lines[diag.line - 1] = diag.suggestion!;
        const fixed = lines.join('\n');
        expect((await mermaidAPI.parse(fixed)).diagramType, `${tc.name} round-trip failed`).toBe(
          'stateDiagram'
        );
      }

      // Flagship 18 (`end` -> `}`) & unclosed note (`end note`) round-trips
      const f18 = [
        'stateDiagram-v2',
        '  [*] --> Active',
        '  state Active {',
        '    [*] --> Running',
        '    Running --> Paused',
        '  end',
      ].join('\n');
      const f18Err = await captureParseError(f18);
      const f18Diag = assertValidDiagnostic(f18Err.diagnostic, f18, 'flagship-18');
      expect(f18Diag.code).toBe('STATE_UNCLOSED_COMPOSITE');
      expect(f18Diag.line).toBe(3);
      expect(f18Diag.column).toBe(3);
      expect(f18Diag.suggestion).toBe('}');
      const f18Fixed = f18.replace(/\bend\s*$/, f18Diag.suggestion!);
      expect((await mermaidAPI.parse(f18Fixed)).diagramType).toBe('stateDiagram');
    });

    it('keeps PR #2H-2b detectors & State fullwidth scanner strictly O(N) (< 250ms) on 50KB+ inputs', () => {
      const probes: readonly { name: string; raw: string; errorLine: number }[] = [
        {
          name: '50kb-state-fullwidth-burst',
          raw: `stateDiagram-v2\n  ${'：'.repeat(50_000)}`,
          errorLine: 2,
        },
        {
          name: '50kb-state-unclosed-quote-alias',
          raw: `stateDiagram-v2\n  state "${'a'.repeat(50_000)} as s1`,
          errorLine: 2,
        },
        {
          name: '50kb-note-over-burst',
          raw: `stateDiagram-v2\n  note over Active : ${'x'.repeat(50_000)}`,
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

  describe('9. PR #2H-4a State Diagram Infrastructure Hardening (Headers, Aliases, Scanner & Lexical Lookback)', () => {
    it('normalizes trailing header syntax via normalizeStateHeaderRest with zero TRY_FAIL across case mismatch and typo headers', async () => {
      const body = '  [*] --> Active';

      const caseFixCases: readonly { label: string; header: string }[] = [
        { label: 'case-trailing-semicolon', header: 'statediagram-v2;' },
        { label: 'case-trailing-colon', header: 'statediagram-v2:' },
        { label: 'case-glued-comment', header: 'statediagram-v2%%comment' },
      ];
      for (const tc of caseFixCases) {
        const input = `${tc.header}\n${body}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `state-2h4a-${tc.label}`);
        expect(diag.code, tc.label).toBe('HEADER_CASE_MISMATCH');
        expect(diag.line, tc.label).toBe(1);
        expect(diag.column, tc.label).toBe(1);
        await applyStateSuggestionAndParse(input, diag.line, diag.suggestion);
      }

      const inlineDirectionCase = `statediagram-v2 direction LR\n${body}`;
      const errDir = await captureParseError(inlineDirectionCase);
      const diagDir = assertValidDiagnostic(
        errDir.diagnostic,
        inlineDirectionCase,
        'state-2h4a-case-inline-direction-lr'
      );
      expect(diagDir.code).toBe('HEADER_CASE_MISMATCH');
      expect(diagDir.line).toBe(1);
      expect(diagDir.column).toBe(1);
      expect(diagDir.suggestion).toBeUndefined();
      expect(diagDir.hint ?? '').toContain('direction LR');

      const typoSemiInput = `stateDiagrm-v2;\n${body}`;
      const errTypo = await captureParseError(typoSemiInput);
      const diagTypo = assertValidDiagnostic(
        errTypo.diagnostic,
        typoSemiInput,
        'state-2h4a-typo-trailing-semi'
      );
      expect(diagTypo.code).toBe('UNKNOWN_DIAGRAM_TYPO');
      expect(diagTypo.line).toBe(1);
      expect(diagTypo.suggestion).toBe('stateDiagram-v2');
      await applyStateSuggestionAndParse(typoSemiInput, diagTypo.line, diagTypo.suggestion);
    });

    it('diagnoses all 24 explicit/spaced State aliases as STATE_HEADER_SYNTAX while keeping English words and non-state headers zero-FP', async () => {
      const body = '  [*] --> Active';

      const v1Aliases: readonly string[] = [
        'statediagram-v1',
        'state-diagram-v1',
        'state diagram v1',
      ];
      for (const alias of v1Aliases) {
        const input = `${alias}\n${body}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `state-alias-v1-${alias}`);
        expect(diag.code, alias).toBe('STATE_HEADER_SYNTAX');
        expect(diag.line, alias).toBe(1);
        expect(diag.suggestion, alias).toBe('stateDiagram');
        await applyStateSuggestionAndParse(input, diag.line, diag.suggestion);
      }

      const v2Aliases: readonly string[] = [
        'state-diagram',
        'state_diagram',
        'statediagrams',
        'state-diagram-v2',
        'state_diagram_v2',
        'statediagram_v2',
        'statediagramv2',
        'statediagram-beta',
        'state-beta',
        'statechart',
        'state-chart',
        'state_chart',
        'statecharts',
        'statemachine',
        'state-machine',
        'state_machine',
        'fsm',
        'state diagram',
        'state diagram v2',
        'state chart',
        'state machine',
      ];
      for (const alias of v2Aliases) {
        const input = `${alias}\n${body}`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `state-alias-v2-${alias}`);
        expect(diag.code, alias).toBe('STATE_HEADER_SYNTAX');
        expect(diag.line, alias).toBe(1);
        expect(diag.suggestion, alias).toBe('stateDiagram-v2');
        await applyStateSuggestionAndParse(input, diag.line, diag.suggestion);
      }

      const excludedEnglishWords: readonly string[] = [
        'statement',
        'statements',
        'status',
        'static',
        'station',
        'statue',
        'statute',
        'stature',
        'statesman',
      ];
      for (const word of excludedEnglishWords) {
        const input = `${word}\n  hello world`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `state-excluded-${word}`);
        expect(diag.code, word).toBe('UNKNOWN_DIAGRAM');
        expect(diag.suggestion, word).toBeUndefined();
      }

      expect(isStateDiagram(undefined, 'stateDiagramFoo')).toBe(false);
      expect(isStateDiagram(undefined, 'stateDiagram-v3')).toBe(false);
    });

    it('diagnoses fullwidth State headers as FULLWIDTH_PUNCTUATION with live Try: stateDiagram-v2 round-trips', async () => {
      const fullwidthHeaders: readonly string[] = [
        'ｓｔａｔｅDiagram-v2',
        'stateDiagram－v2',
        'state－diagram',
      ];
      for (const header of fullwidthHeaders) {
        const input = `${header}\n  [*] --> Active`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `state-fw-header-${header}`);
        expect(diag.code, header).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line, header).toBe(1);
        expect(diag.suggestion, header).toBe('stateDiagram-v2');
        await applyStateSuggestionAndParse(input, diag.line, diag.suggestion);
      }
    });

    it('diagnoses upgraded Step 7 findStateHeaderSyntax broken headers with 0% TRY_FAIL', async () => {
      const brokenHeadersWithFix: readonly string[] = [
        'stateDiagram-v2:',
        'stateDiagram-v2：',
        'stateDiagram-v2；',
        'stateDiagram_v2',
        'stateDiagramV2',
        'stateDiagram-beta',
      ];
      for (const header of brokenHeadersWithFix) {
        const input = `${header}\n  [*] --> Active`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `state-step7-header-${header}`);
        expect(diag.code, header).toBe('STATE_HEADER_SYNTAX');
        expect(diag.line, header).toBe(1);
        expect(diag.suggestion, header).toBe('stateDiagram-v2');
        await applyStateSuggestionAndParse(input, diag.line, diag.suggestion);
      }

      const braceHeaderInput = 'stateDiagram-v2{\n  [*] --> Active';
      const errBrace = await captureParseError(braceHeaderInput);
      const diagBrace = assertValidDiagnostic(
        errBrace.diagnostic,
        braceHeaderInput,
        'state-step7-header-brace'
      );
      expect(diagBrace.code).toBe('STATE_HEADER_SYNTAX');
      expect(diagBrace.line).toBe(1);
      if (diagBrace.suggestion !== undefined) {
        await applyStateSuggestionAndParse(braceHeaderInput, diagBrace.line, diagBrace.suggestion);
      }
    });

    it('populates optional StateDiagramStructure fields only when present, caps strayEndNoteLines at 50, and performs prevNonEmptyIdx lexical lookback', () => {
      const emptyStructure = scanStateDiagramStructure([]);
      expect(emptyStructure.unclosedBlocks).toEqual([]);
      expect(emptyStructure.lineContexts).toEqual([]);
      expect(emptyStructure.unclosedNoteQuoteLine).toBeUndefined();
      expect(emptyStructure.unclosedAccDescrLine).toBeUndefined();
      expect(emptyStructure.strayEndNoteLines).toBeUndefined();
      expect(Object.keys(emptyStructure).sort()).toEqual(['lineContexts', 'unclosedBlocks']);

      const cleanLines = [
        'stateDiagram-v2',
        '  accDescr {',
        '    Clean description',
        '  }',
        '  state Active {',
        '    [*] --> Running',
        '  }',
        '  note right of Active',
        '    Valid multi-line note',
        '  end note',
      ];
      const cleanStructure = scanStateDiagramStructure(cleanLines);
      expect(cleanStructure.unclosedBlocks).toEqual([]);
      expect(cleanStructure.unclosedNoteQuoteLine).toBeUndefined();
      expect(cleanStructure.unclosedAccDescrLine).toBeUndefined();
      expect(cleanStructure.strayEndNoteLines).toBeUndefined();
      expect(cleanStructure.lineContexts[5]).toEqual<StateDiagramLineContext>({
        inCompositeState: true,
        compositeDepth: 1,
        inNoteBlock: false,
        inAccDescr: false,
      });

      const unclosedNoteQuote = scanStateDiagramStructure([
        'stateDiagram-v2',
        '  [*] --> Active',
        '  note "unclosed floating note',
      ]);
      expect(unclosedNoteQuote.unclosedNoteQuoteLine).toBe(3);

      const unclosedAccDescr = scanStateDiagramStructure([
        'stateDiagram-v2',
        '  accDescr {',
        '    still open at EOF',
      ]);
      expect(unclosedAccDescr.unclosedAccDescrLine).toBe(2);

      const strayEndNote = scanStateDiagramStructure([
        'stateDiagram-v2',
        '  [*] --> Active',
        '  end note',
        '  Active --> Done',
        '  end note',
      ]);
      expect(strayEndNote.strayEndNoteLines).toEqual([3, 5]);

      const eightyStrayLines = [
        'stateDiagram-v2',
        ...Array.from({ length: 80 }, () => '  end note'),
      ];
      const cappedStray = scanStateDiagramStructure(eightyStrayLines);
      expect(cappedStray.strayEndNoteLines).toHaveLength(50);
      expect(cappedStray.strayEndNoteLines?.[0]).toBe(2);
      expect(cappedStray.strayEndNoteLines?.[49]).toBe(51);

      const lexicalLookbackRaw = [
        'stateDiagram-v2',
        '  in-progress --> Active',
        '',
        '  %% trailing comment',
        '',
      ].join('\n');
      const lexicalDiag = buildErrorDiagnostic(
        new Error('Lexical error on line 5. Unrecognized text.'),
        lexicalLookbackRaw,
        { diagramType: 'stateDiagram' }
      );
      expect(lexicalDiag.code).toBe('STATE_HYPHEN_IN_ID');
      expect(lexicalDiag.line).toBe(2);
    });

    it('keeps 50KB+ header tail, unclosed note quote, stray end note flood, and P1 ReDoS error messages strictly O(N)/O(L) (< 250ms)', () => {
      const headerTail50k = `stateDiagram-v2:${'x'.repeat(50_000)}\n  [*] --> Active`;
      expect(headerTail50k.length).toBeGreaterThanOrEqual(50_000);
      const tHeader = performance.now();
      const headerDiag = buildErrorDiagnostic(new Error('Parse error on line 1:'), headerTail50k, {
        diagramType: 'stateDiagram',
      });
      const headerMs = performance.now() - tHeader;
      expect(headerMs, `50KB header tail took ${headerMs.toFixed(1)}ms`).toBeLessThan(250);
      expect(headerDiag.code).toBe('STATE_HEADER_SYNTAX');
      expect(headerDiag.line).toBe(1);
      expect((headerDiag.hint ?? '').length).toBeLessThanOrEqual(500);
      expect(headerDiag.suggestion).toBeUndefined();

      const noteQuote50k = `stateDiagram-v2\n  note "${'a'.repeat(50_000)}`;
      expect(noteQuote50k.length).toBeGreaterThanOrEqual(50_000);
      const tNote = performance.now();
      const noteStructure = scanStateDiagramStructure(noteQuote50k.split('\n'));
      const noteDiag = buildErrorDiagnostic(
        new Error('Lexical error on line 2. Unrecognized text.'),
        noteQuote50k,
        { diagramType: 'stateDiagram' }
      );
      const noteMs = performance.now() - tNote;
      expect(noteMs, `50KB unclosed note quote took ${noteMs.toFixed(1)}ms`).toBeLessThan(250);
      expect(noteStructure.unclosedNoteQuoteLine).toBe(2);
      expect((noteDiag.hint ?? '').length).toBeLessThanOrEqual(500);
      expect(noteDiag.suggestion).toBeUndefined();

      const strayEndNoteLines = [
        'stateDiagram-v2',
        ...Array.from({ length: 5_000 }, () => '  end note'),
      ];
      const strayEndNote50k = strayEndNoteLines.join('\n');
      expect(strayEndNote50k.length).toBeGreaterThanOrEqual(50_000);
      const tStray = performance.now();
      const strayStructure = scanStateDiagramStructure(strayEndNoteLines);
      const strayDiag = buildErrorDiagnostic(new Error('Parse error on line 2:'), strayEndNote50k, {
        diagramType: 'stateDiagram',
      });
      const strayMs = performance.now() - tStray;
      expect(strayMs, `50KB stray end note flood took ${strayMs.toFixed(1)}ms`).toBeLessThan(250);
      expect(strayStructure.strayEndNoteLines).toHaveLength(50);
      expect((strayDiag.hint ?? '').length).toBeLessThanOrEqual(500);

      const redosStart = performance.now();
      const redosDiag = buildErrorDiagnostic(
        new Error(`${'state name must be a single word. found: "'.repeat(3_000)}x`),
        'stateDiagram-v2\n  A --> B',
        { diagramType: 'stateDiagram' }
      );
      const redosMs = performance.now() - redosStart;
      expect(redosMs, `P1 ReDoS error message took ${redosMs.toFixed(1)}ms`).toBeLessThan(250);
      expect(redosDiag.line).toBeGreaterThanOrEqual(1);
    });
  });

  describe('10. PR #2H-4b State Diagram Deep Hardening (10 New Codes, 3 Upgrades, Flagship 149-152 & 50KB Stress)', () => {
    it('diagnoses STATE_INCOMPLETE_TRANSITION, STATE_LABEL_SYNTAX, and STATE_CONCURRENCY_SYNTAX with exact Try: assertions', async () => {
      const incompleteCases: readonly { label: string; line: string }[] = [
        { label: 'missing-lhs-done', line: '  --> Done' },
        { label: 'missing-lhs-b', line: '  --> B' },
        { label: 'missing-rhs-start', line: '  [*] -->' },
        { label: 'missing-rhs-before-label', line: '  Idle --> : label' },
      ];
      for (const tc of incompleteCases) {
        const input = ['stateDiagram-v2', tc.line].join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `state-incomplete-${tc.label}`);
        expect(diag.code, tc.label).toBe('STATE_INCOMPLETE_TRANSITION');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.suggestion, tc.label).toBeUndefined();
      }

      const labelCases: readonly {
        label: string;
        line: string;
        expectedCode: string;
        expectedTry: string | undefined;
      }[] = [
        {
          label: 'empty-transition-label',
          line: '  A --> B :',
          expectedCode: 'STATE_LABEL_SYNTAX',
          expectedTry: 'A --> B',
        },
        {
          label: 'semicolon-transition-label',
          line: '  A --> B :;',
          expectedCode: 'STATE_LABEL_SYNTAX',
          expectedTry: 'A --> B',
        },
        {
          label: 'trailing-colon-label',
          line: '  A --> B : status:',
          expectedCode: 'STATE_LABEL_SYNTAX',
          expectedTry: 'A --> B : status',
        },
        {
          label: 'empty-state-description',
          line: '  Idle :',
          expectedCode: 'STATE_LABEL_SYNTAX',
          expectedTry: 'Idle',
        },
        {
          label: 'internal-double-colon-label',
          line: '  A --> B : a :: b',
          expectedCode: 'STATE_LABEL_SYNTAX',
          expectedTry: undefined,
        },
      ];
      for (const tc of labelCases) {
        const input = ['stateDiagram-v2', tc.line].join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `state-label-${tc.label}`);
        expect(diag.code, tc.label).toBe(tc.expectedCode);
        expect(diag.line, tc.label).toBe(2);
        if (tc.expectedTry !== undefined) {
          expect(diag.suggestion?.trim(), tc.label).toBe(tc.expectedTry);
          await applyStateSuggestionAndParse(input, diag.line, diag.suggestion);
        } else {
          expect(diag.suggestion, tc.label).toBeUndefined();
        }
      }

      const compositeConcurrencyCases: readonly { label: string; divider: string }[] = [
        { label: 'triple-dash-in-composite', divider: '    ---' },
        { label: 'five-dash-in-composite', divider: '    -----' },
      ];
      for (const tc of compositeConcurrencyCases) {
        const input = [
          'stateDiagram-v2',
          '  state Active {',
          '    [*] --> A',
          tc.divider,
          '    [*] --> B',
          '  }',
        ].join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `state-concurrency-${tc.label}`);
        expect(diag.code, tc.label).toBe('STATE_CONCURRENCY_SYNTAX');
        expect(diag.line, tc.label).toBe(4);
        expect(diag.suggestion?.trim(), tc.label).toBe('--');
        await applyStateSuggestionAndParse(input, diag.line, diag.suggestion);
      }

      for (const rootDivider of ['  ---', '  ----']) {
        const input = ['stateDiagram-v2', '  [*] --> A', rootDivider, '  [*] --> B'].join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(
          err.diagnostic,
          input,
          `state-concurrency-root-${rootDivider}`
        );
        expect(diag.code, rootDivider).toBe('STATE_CONCURRENCY_SYNTAX');
        expect(diag.line, rootDivider).toBe(3);
        expect(diag.suggestion, rootDivider).toBeUndefined();
      }
    });

    it('diagnoses STATE_ANONYMOUS_COMPOSITE, STATE_STEREOTYPE_SYNTAX, and STATE_UNCLOSED_ACCDESCR with exact Try: assertions', async () => {
      const anonymousComposite = [
        'stateDiagram-v2',
        '  state {',
        '    [*] --> Running',
        '  }',
      ].join('\n');
      const errAnonymous = await captureParseError(anonymousComposite);
      const diagAnonymous = assertValidDiagnostic(
        errAnonymous.diagnostic,
        anonymousComposite,
        'state-anonymous-composite'
      );
      expect(diagAnonymous.code).toBe('STATE_ANONYMOUS_COMPOSITE');
      expect(diagAnonymous.line).toBe(2);
      expect(diagAnonymous.suggestion?.trim()).toBe('state CompositeState {');
      await applyStateSuggestionAndParse(
        anonymousComposite,
        diagAnonymous.line,
        diagAnonymous.suggestion
      );

      const anonymousNoTryCases: readonly {
        label: string;
        lines: readonly string[];
        expectedLine: number;
      }[] = [
        {
          label: 'unclosed-anonymous-state-eof',
          lines: ['stateDiagram-v2', '  state {'],
          expectedLine: 2,
        },
        {
          label: 'nested-anonymous-missing-outer-brace',
          lines: [
            'stateDiagram-v2',
            '  state Active {',
            '    state {',
            '      [*] --> Inner',
            '  }',
          ],
          expectedLine: 3,
        },
        {
          label: 'anonymous-brace-swallowed-in-label',
          lines: ['stateDiagram-v2', '  state {', '    [*] --> A : label }', ''],
          expectedLine: 2,
        },
      ];
      for (const tc of anonymousNoTryCases) {
        const input = tc.lines.join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `state-anonymous-${tc.label}`);
        expect(diag.code, tc.label).toBe('STATE_ANONYMOUS_COMPOSITE');
        expect(diag.line, tc.label).toBe(tc.expectedLine);
        expect(diag.suggestion, tc.label).toBeUndefined();
      }

      const stereotypeCases: readonly {
        label: string;
        lines: readonly string[];
        expectedCode: string;
        expectedTry: string | undefined;
      }[] = [
        {
          label: 'choice-with-composite-brace',
          lines: ['stateDiagram-v2', '  state if_state <<choice>> {', '    [*] --> A', '  }'],
          expectedCode: 'STATE_STEREOTYPE_SYNTAX',
          expectedTry: undefined,
        },
        {
          label: 'fork-with-description',
          lines: ['stateDiagram-v2', '  state fork_state <<fork>> : split'],
          expectedCode: 'STATE_STEREOTYPE_SYNTAX',
          expectedTry: undefined,
        },
        {
          label: 'join-with-transition',
          lines: ['stateDiagram-v2', '  state join_state <<join>> --> Target'],
          expectedCode: 'STATE_STEREOTYPE_SYNTAX',
          expectedTry: undefined,
        },
        {
          label: 'choice-with-inline-class',
          lines: ['stateDiagram-v2', '  state if_state <<choice>>:::active'],
          expectedCode: 'STATE_STEREOTYPE_SYNTAX',
          expectedTry: undefined,
        },
        {
          label: 'bracket-choice-with-composite-brace',
          lines: ['stateDiagram-v2', '  state if_state [[choice]] {', '    [*] --> A', '  }'],
          expectedCode: 'STATE_STEREOTYPE_SYNTAX',
          expectedTry: undefined,
        },
      ];
      for (const tc of stereotypeCases) {
        const input = tc.lines.join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `state-stereo-${tc.label}`);
        expect(diag.code, tc.label).toBe(tc.expectedCode);
        expect(diag.line, tc.label).toBe(2);
        if (tc.expectedTry !== undefined) {
          expect(diag.suggestion?.trim(), tc.label).toBe(tc.expectedTry);
          await applyStateSuggestionAndParse(input, diag.line, diag.suggestion);
        } else {
          expect(diag.suggestion, tc.label).toBeUndefined();
        }
      }

      // `stateDiagram.jison:93-95` lets `<acc_descr_multiline>[^}]*` consume to EOF at root
      // without throwing, so verify root EOF recovery through `buildErrorDiagnostic` directly
      // and verify live `mermaidAPI.parse()` rejection inside a composite state below.
      const unclosedAccDescrRoot = ['stateDiagram-v2', '  accDescr {', '    Overview text'].join(
        '\n'
      );
      const diagAccRoot = assertValidDiagnostic(
        buildErrorDiagnostic(
          new Error("Parse error on line 3:\n...Overview text\nExpecting 'NL', got '1'"),
          unclosedAccDescrRoot,
          { diagramType: 'stateDiagram' }
        ),
        unclosedAccDescrRoot,
        'state-unclosed-accdescr-root'
      );
      expect(diagAccRoot.code).toBe('STATE_UNCLOSED_ACCDESCR');
      expect(diagAccRoot.line).toBe(2);
      expect(diagAccRoot.suggestion).toBe('}');
      await assertStateParsesCleanly(
        `${unclosedAccDescrRoot}\n${diagAccRoot.suggestion!}`,
        'state-unclosed-accdescr-root-fixed'
      );

      const unclosedAccDescrComposite = [
        'stateDiagram-v2',
        '  state Active {',
        '    accDescr {',
        '      Nested description',
        '    }',
        '  }',
      ].join('\n');
      const errAccComposite = await captureParseError(unclosedAccDescrComposite);
      const diagAccComposite = assertValidDiagnostic(
        errAccComposite.diagnostic,
        unclosedAccDescrComposite,
        'state-unclosed-accdescr-composite'
      );
      expect(diagAccComposite.code).toBe('STATE_UNCLOSED_ACCDESCR');
      expect(diagAccComposite.line).toBe(3);
      expect(diagAccComposite.suggestion).toBeUndefined();
    });

    it('diagnoses STATE_STYLE_SYNTAX, STATE_CLICK_SYNTAX, STATE_DIRECTION_SYNTAX, and STATE_SCALE_SYNTAX with exact Try: assertions', async () => {
      const styleCases: readonly {
        label: string;
        lines: readonly string[];
        expectedLine: number;
        expectedCode: string;
        expectedTry: string | undefined;
      }[] = [
        {
          label: 'cjk-class-shorthand',
          lines: [
            'stateDiagram-v2',
            '  classDef active fill:#f9f',
            '  [*] --> 待支付',
            '  class 待支付 active',
          ],
          expectedLine: 4,
          expectedCode: 'STATE_STYLE_SYNTAX',
          expectedTry: '待支付:::active',
        },
        {
          label: 'edge-state-class-shorthand',
          lines: [
            'stateDiagram-v2',
            '  classDef active fill:#f9f',
            '  [*] --> Active',
            '  class [*] active',
          ],
          expectedLine: 4,
          expectedCode: 'STATE_STYLE_SYNTAX',
          expectedTry: '[*]:::active',
        },
        {
          label: 'cjk-class-with-inline-shorthand-no-try',
          lines: [
            'stateDiagram-v2',
            '  classDef active fill:#f9f',
            '  [*] --> 待支付',
            '  class 待支付:::foo active',
          ],
          expectedLine: 4,
          expectedCode: 'STATE_STYLE_SYNTAX',
          expectedTry: undefined,
        },
        {
          label: 'cjk-class-with-edge-class-name-no-try',
          lines: [
            'stateDiagram-v2',
            '  classDef active fill:#f9f',
            '  [*] --> 待支付',
            '  class 待支付 [*]',
          ],
          expectedLine: 4,
          expectedCode: 'STATE_STYLE_SYNTAX',
          expectedTry: undefined,
        },
        {
          label: 'quoted-class-id',
          lines: ['stateDiagram-v2', '  classDef active fill:#f9f', '  class "My State" active'],
          expectedLine: 3,
          expectedCode: 'STATE_STYLE_SYNTAX',
          expectedTry: undefined,
        },
        {
          label: 'classdef-colon-separator',
          lines: ['stateDiagram-v2', '  classDef myClass:fill:#f9f'],
          expectedLine: 2,
          expectedCode: 'STATE_STYLE_SYNTAX',
          expectedTry: 'classDef myClass fill:#f9f',
        },
        {
          label: 'style-colon-separator',
          lines: ['stateDiagram-v2', '  style Active:fill:#f9f'],
          expectedLine: 2,
          expectedCode: 'STATE_STYLE_SYNTAX',
          expectedTry: 'style Active fill:#f9f',
        },
        {
          label: 'broken-triple-colon',
          lines: ['stateDiagram-v2', '  Active:::'],
          expectedLine: 2,
          expectedCode: 'STATE_STYLE_SYNTAX',
          expectedTry: undefined,
        },
        {
          label: 'chained-triple-colon',
          lines: ['stateDiagram-v2', '  Idle:::a:::b'],
          expectedLine: 2,
          expectedCode: 'STATE_STYLE_SYNTAX',
          expectedTry: undefined,
        },
      ];
      for (const tc of styleCases) {
        const input = tc.lines.join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `state-style-${tc.label}`);
        expect(diag.code, tc.label).toBe(tc.expectedCode);
        expect(diag.line, tc.label).toBe(tc.expectedLine);
        if (tc.expectedTry !== undefined) {
          expect(diag.suggestion?.trim(), tc.label).toBe(tc.expectedTry);
          await applyStateSuggestionAndParse(input, diag.line, diag.suggestion);
        } else {
          expect(diag.suggestion, tc.label).toBeUndefined();
        }
      }

      const clickCases: readonly {
        label: string;
        line: string;
        expectedCode: string;
        expectedTry: string | undefined;
      }[] = [
        {
          label: 'missing-href',
          line: '  click S "https://example.com"',
          expectedCode: 'STATE_CLICK_SYNTAX',
          expectedTry: 'click S href "https://example.com"',
        },
        {
          label: 'unquoted-url',
          line: '  click S https://example.com',
          expectedCode: 'STATE_CLICK_SYNTAX',
          expectedTry: 'click S href "https://example.com"',
        },
        {
          label: 'href-with-tooltip',
          line: '  click S href "https://example.com" "Tooltip"',
          expectedCode: 'STATE_CLICK_SYNTAX',
          expectedTry: 'click S "https://example.com" "Tooltip"',
        },
        {
          label: 'single-quoted-url',
          line: "  click S href 'https://example.com'",
          expectedCode: 'STATE_CLICK_SYNTAX',
          expectedTry: 'click S href "https://example.com"',
        },
        {
          label: 'call-callback',
          line: '  click S call handleClick()',
          expectedCode: 'STATE_CLICK_SYNTAX',
          expectedTry: undefined,
        },
      ];
      for (const tc of clickCases) {
        const input = ['stateDiagram-v2', tc.line].join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `state-click-${tc.label}`);
        expect(diag.code, tc.label).toBe(tc.expectedCode);
        expect(diag.line, tc.label).toBe(2);
        if (tc.expectedTry !== undefined) {
          expect(diag.suggestion?.trim(), tc.label).toBe(tc.expectedTry);
          await applyStateSuggestionAndParse(input, diag.line, diag.suggestion);
        } else {
          expect(diag.suggestion, tc.label).toBeUndefined();
        }
      }

      // Live composite `click` failure (`"/my-docs"` throws in `<struct>` at `-`
      // before `STATE_HYPHEN_IN_ID`)
      const compositeClickRaw = [
        'stateDiagram-v2',
        '  state Active {',
        '    click S href "/my-docs"',
        '  }',
      ].join('\n');
      const errCompositeClick = await captureParseError(compositeClickRaw);
      const diagCompositeClick = assertValidDiagnostic(
        errCompositeClick.diagnostic,
        compositeClickRaw,
        'state-click-in-composite-live'
      );
      expect(diagCompositeClick.code).toBe('STATE_CLICK_SYNTAX');
      expect(diagCompositeClick.line).toBe(3);
      expect(diagCompositeClick.suggestion).toBeUndefined();

      const directionCases: readonly {
        label: string;
        line: string;
        expectedTrimmedTry: string;
      }[] = [
        { label: 'left-right', line: '  direction left-right', expectedTrimmedTry: 'direction LR' },
        { label: 'top-down', line: '  direction top-down', expectedTrimmedTry: 'direction TB' },
      ];
      for (const tc of directionCases) {
        const input = ['stateDiagram-v2', tc.line, '  [*] --> Active'].join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `state-dir-${tc.label}`);
        expect(diag.code, tc.label).toBe('STATE_DIRECTION_SYNTAX');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.suggestion?.trim(), tc.label).toBe(tc.expectedTrimmedTry);
        await applyStateSuggestionAndParse(input, diag.line, diag.suggestion);
      }

      const scaleCases: readonly { label: string; line: string }[] = [
        { label: 'missing-width', line: '  scale 350' },
        { label: 'px-unit', line: '  scale 350px width' },
        { label: 'height-unit', line: '  scale 350 height' },
        { label: 'swapped-width-order', line: '  scale width 350' },
      ];
      for (const tc of scaleCases) {
        const input = ['stateDiagram-v2', tc.line, '  [*] --> Active'].join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `state-scale-${tc.label}`);
        expect(diag.code, tc.label).toBe('STATE_SCALE_SYNTAX');
        expect(diag.line, tc.label).toBe(2);
        expect(diag.suggestion?.trim(), tc.label).toBe('scale 350 width');
        await applyStateSuggestionAndParse(input, diag.line, diag.suggestion);
      }
    });

    it('upgrades STATE_INVALID_ARROW, STATE_NOTE_SYNTAX, and TRY_FAIL guards with exact code & Try: assertions', async () => {
      const arrowCases: readonly {
        label: string;
        line: string;
        expectedCode: string;
        expectedTry: string | undefined;
      }[] = [
        {
          label: 'inline-double-dash-label',
          line: '  A -- yes --> B',
          expectedCode: 'STATE_INVALID_ARROW',
          expectedTry: 'A --> B : yes',
        },
        {
          label: 'flowchart-pipe-label',
          line: '  A ->|yes| B',
          expectedCode: 'STATE_INVALID_ARROW',
          expectedTry: 'A --> B : yes',
        },
        {
          label: 'bidirectional-single-dash',
          line: '  A <-> B',
          expectedCode: 'STATE_INVALID_ARROW',
          expectedTry: 'A --> B',
        },
        {
          label: 'triple-dash-link',
          line: '  A --- B',
          expectedCode: 'STATE_INVALID_ARROW',
          expectedTry: 'A --> B',
        },
        {
          label: 'uml-reverse-inheritance',
          line: '  A <|-- B',
          expectedCode: 'STATE_INVALID_ARROW',
          expectedTry: 'B --> A',
        },
        {
          label: 'uml-forward-inheritance',
          line: '  A --|> B',
          expectedCode: 'STATE_INVALID_ARROW',
          expectedTry: 'A --> B',
        },
        {
          label: 'uml-composition',
          line: '  A *-- B',
          expectedCode: 'STATE_INVALID_ARROW',
          expectedTry: 'A --> B',
        },
        {
          label: 'direction-as-source-arrow',
          line: '  direction -> Active',
          expectedCode: 'STATE_INVALID_ARROW',
          expectedTry: 'direction --> Active',
        },
        {
          label: 'empty-colon-tail',
          line: '  A -> B :',
          expectedCode: 'STATE_INVALID_ARROW',
          expectedTry: undefined,
        },
        {
          label: 'double-colon-tail',
          line: '  A -> B : a :: b',
          expectedCode: 'STATE_INVALID_ARROW',
          expectedTry: undefined,
        },
        {
          label: 'reserved-default-rhs',
          line: '  A -> default',
          expectedCode: 'STATE_INVALID_ARROW',
          expectedTry: undefined,
        },
      ];
      for (const tc of arrowCases) {
        const input = ['stateDiagram-v2', tc.line].join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `state-arrow-${tc.label}`);
        expect(diag.code, tc.label).toBe(tc.expectedCode);
        expect(diag.line, tc.label).toBe(2);
        if (tc.expectedTry !== undefined) {
          expect(diag.suggestion?.trim(), tc.label).toBe(tc.expectedTry);
          await applyStateSuggestionAndParse(input, diag.line, diag.suggestion);
        } else {
          expect(diag.suggestion, tc.label).toBeUndefined();
        }
      }

      const upgradedNoteCases: readonly {
        label: string;
        lines: readonly string[];
        expectedLine: number;
        expectedCode: string;
        expectedTry: string | undefined;
      }[] = [
        {
          label: 'missing-of-inline',
          lines: ['stateDiagram-v2', '  [*] --> Active', '  note right Active : Waiting'],
          expectedLine: 3,
          expectedCode: 'STATE_NOTE_SYNTAX',
          expectedTry: 'note right of Active : Waiting',
        },
        {
          label: 'missing-of-multi-line',
          lines: [
            'stateDiagram-v2',
            '  [*] --> Active',
            '  note right Active',
            '    body',
            '  end note',
          ],
          expectedLine: 3,
          expectedCode: 'STATE_NOTE_SYNTAX',
          expectedTry: 'note right of Active',
        },
        {
          label: 'above-of',
          lines: ['stateDiagram-v2', '  [*] --> Active', '  note above of Active : Tip'],
          expectedLine: 3,
          expectedCode: 'STATE_NOTE_SYNTAX',
          expectedTry: 'note right of Active : Tip',
        },
        {
          label: 'below-of',
          lines: ['stateDiagram-v2', '  [*] --> Active', '  note below of Active : Tip'],
          expectedLine: 3,
          expectedCode: 'STATE_NOTE_SYNTAX',
          expectedTry: 'note right of Active : Tip',
        },
        {
          label: 'note-colon-floating',
          lines: ['stateDiagram-v2', '  note : Floating text'],
          expectedLine: 2,
          expectedCode: 'STATE_NOTE_SYNTAX',
          expectedTry: undefined,
        },
        {
          label: 'unclosed-floating-quote',
          lines: ['stateDiagram-v2', '  note "Floating text'],
          expectedLine: 2,
          expectedCode: 'STATE_NOTE_SYNTAX',
          expectedTry: undefined,
        },
        {
          label: 'stray-end-note',
          lines: ['stateDiagram-v2', '  [*] --> Active', '  end note', '  Active --> Done'],
          expectedLine: 3,
          expectedCode: 'STATE_NOTE_SYNTAX',
          expectedTry: undefined,
        },
      ];
      for (const tc of upgradedNoteCases) {
        const input = tc.lines.join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `state-note-${tc.label}`);
        expect(diag.code, tc.label).toBe(tc.expectedCode);
        expect(diag.line, tc.label).toBe(tc.expectedLine);
        if (tc.expectedTry !== undefined) {
          expect(diag.suggestion?.trim(), tc.label).toBe(tc.expectedTry);
          await applyStateSuggestionAndParse(input, diag.line, diag.suggestion);
        } else {
          expect(diag.suggestion, tc.label).toBeUndefined();
        }
      }

      const noteTryFailGuards: readonly {
        label: string;
        line: string;
        expectedCode: string;
        expectedTry: string | undefined;
      }[] = [
        {
          label: 'hyphen-empty-tail',
          line: '  note right of my-state :',
          expectedCode: 'STATE_HYPHEN_IN_ID',
          expectedTry: undefined,
        },
        {
          label: 'hyphen-semicolon-tail',
          line: '  note right of my-state : a; b',
          expectedCode: 'STATE_HYPHEN_IN_ID',
          expectedTry: undefined,
        },
        {
          label: 'colon-in-note-text',
          line: '  note right of Active : a: b',
          expectedCode: 'STATE_NOTE_SYNTAX',
          expectedTry: undefined,
        },
        {
          label: 'missing-of-semicolon-tail',
          line: '  note right Active : a; b',
          expectedCode: 'STATE_NOTE_SYNTAX',
          expectedTry: undefined,
        },
        {
          label: 'glued-of-empty-tail',
          line: '  note right ofS :',
          expectedCode: 'STATE_NOTE_SYNTAX',
          expectedTry: undefined,
        },
        {
          label: 'glued-of-state',
          line: '  note right ofS : hi',
          expectedCode: 'STATE_NOTE_SYNTAX',
          expectedTry: 'note right of S : hi',
        },
      ];
      for (const tc of noteTryFailGuards) {
        const input = ['stateDiagram-v2', '  [*] --> Active', tc.line].join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `state-note-guard-${tc.label}`);
        expect(diag.code, tc.label).toBe(tc.expectedCode);
        expect(diag.line, tc.label).toBe(3);
        if (tc.expectedTry !== undefined) {
          expect(diag.suggestion?.trim(), tc.label).toBe(tc.expectedTry);
          await applyStateSuggestionAndParse(input, diag.line, diag.suggestion);
        } else {
          expect(diag.suggestion, tc.label).toBeUndefined();
        }
      }

      const hyphenAndGluedGuards: readonly {
        label: string;
        lines: readonly string[];
        expectedLine: number;
        expectedCode: string;
        expectedTry: string | undefined;
      }[] = [
        {
          label: 'hyphen-inline-class',
          lines: ['stateDiagram-v2', '  my-a:::bad-class --> B'],
          expectedLine: 2,
          expectedCode: 'STATE_HYPHEN_IN_ID',
          expectedTry: 'my_a:::bad_class --> B',
        },
        {
          label: 'hyphen-chained-transitions',
          lines: ['stateDiagram-v2', '  my-a --> B --> C'],
          expectedLine: 2,
          expectedCode: 'STATE_HYPHEN_IN_ID',
          expectedTry: undefined,
        },
        {
          label: 'classdef-hyphen-no-body',
          lines: ['stateDiagram-v2', '  classDef my-class'],
          expectedLine: 2,
          expectedCode: 'STATE_HYPHEN_IN_ID',
          expectedTry: undefined,
        },
        {
          label: 'glued-composite-block',
          lines: ['stateDiagram-v2', '  MyState{A-->B}'],
          expectedLine: 2,
          expectedCode: 'STATE_MISSING_STATE_KEYWORD',
          expectedTry: 'state MyState { A-->B }',
        },
        {
          label: 'glued-composite-with-colon-label',
          lines: ['stateDiagram-v2', '  MyState{A --> B : foo}'],
          expectedLine: 2,
          expectedCode: 'STATE_MISSING_STATE_KEYWORD',
          expectedTry: undefined,
        },
        {
          label: 'missing-state-keyword-unclosed-eof',
          lines: ['stateDiagram-v2', '  Active {', '    [*] --> Running'],
          expectedLine: 2,
          expectedCode: 'STATE_MISSING_STATE_KEYWORD',
          expectedTry: undefined,
        },
      ];
      for (const tc of hyphenAndGluedGuards) {
        const input = tc.lines.join('\n');
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `state-try-guard-${tc.label}`);
        expect(diag.code, tc.label).toBe(tc.expectedCode);
        expect(diag.line, tc.label).toBe(tc.expectedLine);
        if (tc.expectedTry !== undefined) {
          expect(diag.suggestion?.trim(), tc.label).toBe(tc.expectedTry);
          await applyStateSuggestionAndParse(input, diag.line, diag.suggestion);
        } else {
          expect(diag.suggestion, tc.label).toBeUndefined();
        }
      }
    });

    it('locks exact end-to-end contracts (code, line, col, visualColumn, <= 68-char Try:) for flagship fixtures 149-152', async () => {
      interface FlagshipStateFixture {
        id: string;
        input: string;
        expectedCode: string;
        expectedLine: number;
        expectedColumn: number;
        expectedVisualColumn: number;
        expectedTrimmedTry: string;
      }

      const flagshipFixtures: readonly FlagshipStateFixture[] = [
        {
          id: '149-state-frontmatter-note-missing-of',
          input: [
            '---',
            'title: Checkout State',
            '---',
            '%% Payment note',
            'stateDiagram-v2',
            '  [*] --> Active',
            '  note right Active : Waiting for payment',
          ].join('\n'),
          expectedCode: 'STATE_NOTE_SYNTAX',
          expectedLine: 7,
          expectedColumn: 14,
          expectedVisualColumn: 14,
          expectedTrimmedTry: 'note right of Active : Waiting for payment',
        },
        {
          id: '150-state-click-missing-href',
          input: [
            'stateDiagram-v2',
            '  [*] --> Docs',
            '  click Docs "https://mermaid.js.org"',
          ].join('\n'),
          expectedCode: 'STATE_CLICK_SYNTAX',
          expectedLine: 3,
          expectedColumn: 14,
          expectedVisualColumn: 14,
          expectedTrimmedTry: 'click Docs href "https://mermaid.js.org"',
        },
        {
          id: '151-state-inline-arrow-label',
          input: ['stateDiagram-v2', '  Idle -- start --> Running'].join('\n'),
          expectedCode: 'STATE_INVALID_ARROW',
          expectedLine: 2,
          expectedColumn: 8,
          expectedVisualColumn: 8,
          expectedTrimmedTry: 'Idle --> Running : start',
        },
        {
          id: '152-state-cjk-class-inline-shorthand',
          input: [
            'stateDiagram-v2',
            '  classDef active fill:#f9f',
            '  [*] --> 待支付',
            '  class 待支付 active',
          ].join('\n'),
          expectedCode: 'STATE_STYLE_SYNTAX',
          expectedLine: 4,
          expectedColumn: 9,
          expectedVisualColumn: 9,
          expectedTrimmedTry: '待支付:::active',
        },
      ];

      expect(getVisualColumnWidth('待支付:::active')).toBe(15);

      for (const fixture of flagshipFixtures) {
        const err = await captureParseError(fixture.input);
        const diag = assertValidDiagnostic(err.diagnostic, fixture.input, fixture.id);

        expect(diag.code, fixture.id).toBe(fixture.expectedCode);
        expect(diag.line, fixture.id).toBe(fixture.expectedLine);
        expect(diag.column, fixture.id).toBe(fixture.expectedColumn);
        expect(diag.visualColumn, fixture.id).toBe(fixture.expectedVisualColumn);
        expect(diag.pointer.indexOf('^'), fixture.id).toBe(fixture.expectedVisualColumn - 1);
        expect(diag.suggestion?.trim(), fixture.id).toBe(fixture.expectedTrimmedTry);
        expect(diag.suggestion!.trim().length, fixture.id).toBeLessThanOrEqual(68);
        expect(getVisualColumnWidth(diag.suggestion!.trim()), fixture.id).toBeLessThanOrEqual(68);
        expect(diag.formatted, fixture.id).toContain('Try:');
        await applyStateSuggestionAndParse(fixture.input, diag.line, diag.suggestion);
      }
    });

    it('accepts valid new-grammar State constructs (click href & tooltip, scale, stereotypes, concurrency, CJK :::, accDescr, floating note) with zero FPs', async () => {
      const validDiagrams: readonly { label: string; input: string }[] = [
        {
          label: 'valid-click-href-and-tooltip',
          input: [
            'stateDiagram-v2',
            '  [*] --> Docs',
            '  click Docs href "https://example.com"',
            '  click Docs "https://example.com" "Tooltip"',
          ].join('\n'),
        },
        {
          label: 'valid-scale-direction-and-stereotypes',
          input: [
            'stateDiagram-v2',
            '  direction LR',
            '  scale 350 width',
            '  state if_state <<choice>>',
            '  state fork_state <<fork>>',
            '  [*] --> if_state',
            '  if_state --> fork_state',
          ].join('\n'),
        },
        {
          label: 'valid-concurrency-cjk-shorthand-accdescr-floating-note',
          input: [
            'stateDiagram-v2',
            '  accDescr {',
            '    Valid multi-line description',
            '  }',
            '  classDef active fill:#f9f',
            '  [*]:::active --> 待支付',
            '  待支付:::active --> Active',
            '  state Active {',
            '    [*] --> BranchA',
            '    --',
            '    [*] --> BranchB',
            '  }',
            '  note "Floating note" as N1',
          ].join('\n'),
        },
      ];

      for (const tc of validDiagrams) {
        await assertStateParsesCleanly(tc.input, tc.label);
      }
    });

    it('keeps 50KB+ PR #2H-4b detectors strictly O(N)/O(L) (< 250ms) with bounded hints and omitted oversized Try:', () => {
      const probes: readonly {
        name: string;
        raw: string;
        errorLine: number;
        expectedCode: string;
      }[] = [
        {
          name: '50kb-state-inline-arrow-label',
          raw: `stateDiagram-v2\n  A -- ${'x'.repeat(50_000)} --> B`,
          errorLine: 2,
          expectedCode: 'STATE_INVALID_ARROW',
        },
        {
          name: '50kb-state-click-missing-href',
          raw: `stateDiagram-v2\n  click S "${'a'.repeat(50_000)}"`,
          errorLine: 2,
          expectedCode: 'STATE_CLICK_SYNTAX',
        },
        {
          name: '50kb-state-classdef-colon',
          raw: `stateDiagram-v2\n  classDef myClass:${'a:b,'.repeat(12_500)}`,
          errorLine: 2,
          expectedCode: 'STATE_STYLE_SYNTAX',
        },
        {
          name: '50kb-state-concurrency-dashes',
          raw: `stateDiagram-v2\n  ${'-'.repeat(50_000)}`,
          errorLine: 2,
          expectedCode: 'STATE_CONCURRENCY_SYNTAX',
        },
        {
          name: '50kb-state-scale-missing-width',
          raw: `stateDiagram-v2\n  scale ${'9'.repeat(50_000)}\n  [*] --> Active`,
          errorLine: 2,
          expectedCode: 'STATE_SCALE_SYNTAX',
        },
      ];

      for (const probe of probes) {
        expect(probe.raw.length, `${probe.name} should be >= 50KB`).toBeGreaterThanOrEqual(50_000);
        const start = performance.now();
        const diag = buildErrorDiagnostic(
          new Error(`Parse error on line ${probe.errorLine}:`),
          probe.raw,
          { diagramType: 'stateDiagram' }
        );
        const elapsedMs = performance.now() - start;

        expect(elapsedMs, `${probe.name} took ${elapsedMs.toFixed(1)}ms`).toBeLessThan(250);
        expect(diag.code, probe.name).toBe(probe.expectedCode);
        expect(diag.line, probe.name).toBe(probe.errorLine);
        expect((diag.hint ?? '').length, `${probe.name} bounded hint`).toBeLessThanOrEqual(500);
        expect(diag.suggestion, `${probe.name} must omit oversized Try:`).toBeUndefined();
      }
    });
  });

  describe('11. Independent Audit Regressions (Fullwidth Dash/Alias Headers, Reserved stateDiagram, Brace Scanner & Lookback Guards)', () => {
    it('diagnoses exact-case stateDiagram fullwidth dash/underscore & alias headers with live Try: round-trips', async () => {
      const fullwidthHeaderCases: readonly {
        header: string;
        expectedTry: string | undefined;
      }[] = [
        { header: 'stateDiagram—v1', expectedTry: 'stateDiagram' },
        { header: 'stateDiagram－v1', expectedTry: 'stateDiagram' },
        { header: 'stateDiagram–beta', expectedTry: 'stateDiagram-v2' },
        { header: 'stateDiagram—beta', expectedTry: 'stateDiagram-v2' },
        { header: 'stateDiagram＿v2', expectedTry: 'stateDiagram-v2' },
        { header: 'stateDiagram＿beta', expectedTry: 'stateDiagram-v2' },
        { header: 'stateDiagram—v2 {', expectedTry: undefined },
        { header: 'StateDiagram—v2', expectedTry: 'stateDiagram-v2' },
        { header: 'state_diagram—v2', expectedTry: 'stateDiagram-v2' },
      ];

      for (const tc of fullwidthHeaderCases) {
        const input = `${tc.header}\n  [*] --> Active`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `audit-fw-${tc.header}`);
        expect(diag.code, tc.header).toBe('FULLWIDTH_PUNCTUATION');
        expect(diag.line, tc.header).toBe(1);
        expect(diag.suggestion, tc.header).toBe(tc.expectedTry);
        if (tc.expectedTry !== undefined) {
          await applyStateSuggestionAndParse(input, diag.line, diag.suggestion);
        }
      }

      const exactCaseAliasHeaders: readonly string[] = [
        'stateDiagram_beta',
        'stateDiagramBeta',
        'stateDiagrams',
      ];
      for (const header of exactCaseAliasHeaders) {
        const input = `${header}\n  [*] --> Active`;
        const err = await captureParseError(input);
        const diag = assertValidDiagnostic(err.diagnostic, input, `audit-alias-${header}`);
        expect(diag.code, header).toBe('STATE_HEADER_SYNTAX');
        expect(diag.line, header).toBe(1);
        expect(diag.suggestion, header).toBe('stateDiagram-v2');
        await applyStateSuggestionAndParse(input, diag.line, diag.suggestion);
      }
    });

    it('treats stateDiagram as an INITIAL-only reserved ID to prevent TRY_FAIL on click, style, and arrows', async () => {
      const rootReservedCases: readonly {
        label: string;
        input: string;
        expectedCode: string;
      }[] = [
        {
          label: 'click-stateDiagram-missing-href',
          input: 'stateDiagram-v2\n  click stateDiagram "https://mermaid.js.org"',
          expectedCode: 'STATE_CLICK_SYNTAX',
        },
        {
          label: 'class-cjk-stateDiagram-class',
          input: 'stateDiagram-v2\n  class 待支付 stateDiagram',
          expectedCode: 'STATE_STYLE_SYNTAX',
        },
        {
          label: 'arrow-to-stateDiagram-root',
          input: 'stateDiagram-v2\n  A -> stateDiagram',
          expectedCode: 'STATE_INVALID_ARROW',
        },
      ];

      for (const tc of rootReservedCases) {
        const err = await captureParseError(tc.input);
        const diag = assertValidDiagnostic(err.diagnostic, tc.input, tc.label);
        expect(diag.code, tc.label).toBe(tc.expectedCode);
        expect(diag.line, tc.label).toBe(2);
        expect(diag.suggestion, tc.label).toBeUndefined();
      }

      // Inside composite (<struct>), `stateDiagram` is a valid ID (`SD` rule is <INITIAL>-only)
      const compositeInput = [
        'stateDiagram-v2',
        '  state Active {',
        '    A -> stateDiagram',
        '  }',
      ].join('\n');
      const compositeErr = await captureParseError(compositeInput);
      const compositeDiag = assertValidDiagnostic(
        compositeErr.diagnostic,
        compositeInput,
        'arrow-to-stateDiagram-composite'
      );
      expect(compositeDiag.code).toBe('STATE_INVALID_ARROW');
      expect(compositeDiag.line).toBe(3);
      expect(compositeDiag.suggestion).toBe('A --> stateDiagram');
      await applyStateSuggestionAndParse(
        compositeInput,
        compositeDiag.line,
        compositeDiag.suggestion
      );
    });

    it('omits unparseable Try: when closing brace lives inside a note block or on a labeled concurrency divider line', async () => {
      const unclosedAnonWithNoteBrace = [
        'stateDiagram-v2',
        '  state {',
        '    [*] --> A',
        '  note right of A',
        '    example }',
        '  end note',
      ].join('\n');
      const anonErr = await captureParseError(unclosedAnonWithNoteBrace);
      const anonDiag = assertValidDiagnostic(
        anonErr.diagnostic,
        unclosedAnonWithNoteBrace,
        'audit-anon-note-brace'
      );
      expect(anonDiag.code).toBe('STATE_ANONYMOUS_COMPOSITE');
      expect(anonDiag.line).toBe(2);
      expect(anonDiag.suggestion).toBeUndefined();

      const unclosedMissingKwWithNoteBrace = [
        'stateDiagram-v2',
        '  Active {',
        '    [*] --> A',
        '  note right of A',
        '    example }',
        '  end note',
      ].join('\n');
      const missingKwErr = await captureParseError(unclosedMissingKwWithNoteBrace);
      const missingKwDiag = assertValidDiagnostic(
        missingKwErr.diagnostic,
        unclosedMissingKwWithNoteBrace,
        'audit-missing-kw-note-brace'
      );
      expect(missingKwDiag.code).toBe('STATE_MISSING_STATE_KEYWORD');
      expect(missingKwDiag.line).toBe(2);
      expect(missingKwDiag.suggestion).toBeUndefined();

      const concurrencyWithClosingBrace = [
        'stateDiagram-v2',
        '  state Active {',
        '    A --> B',
        '    -- : lane 2 ; }',
      ].join('\n');
      const concErr = await captureParseError(concurrencyWithClosingBrace);
      const concDiag = assertValidDiagnostic(
        concErr.diagnostic,
        concurrencyWithClosingBrace,
        'audit-concurrency-semicolon-brace'
      );
      expect(concDiag.code).toBe('STATE_CONCURRENCY_SYNTAX');
      expect(concDiag.line).toBe(4);
      expect(concDiag.suggestion).toBeUndefined();

      // Braces inside inline `%%{...}%%` directives must not fake closing an unclosed block
      // nor swallow the real closing brace of a closed block.
      const unclosedWithDirectiveBraces = [
        'stateDiagram-v2',
        '  state {',
        '    %%{ } }%%',
        '    [*] --> A',
      ].join('\n');
      const dirUnclosedErr = await captureParseError(unclosedWithDirectiveBraces);
      const dirUnclosedDiag = assertValidDiagnostic(
        dirUnclosedErr.diagnostic,
        unclosedWithDirectiveBraces,
        'audit-anon-directive-unclosed'
      );
      expect(dirUnclosedDiag.code).toBe('STATE_ANONYMOUS_COMPOSITE');
      expect(dirUnclosedDiag.line).toBe(2);
      expect(dirUnclosedDiag.suggestion).toBeUndefined();

      const closedWithThemeDirective = [
        'stateDiagram-v2',
        '  state {',
        "    %%{init: {'theme': 'dark'}}%%",
        '    [*] --> A',
        '  }',
      ].join('\n');
      const dirClosedErr = await captureParseError(closedWithThemeDirective);
      const dirClosedDiag = assertValidDiagnostic(
        dirClosedErr.diagnostic,
        closedWithThemeDirective,
        'audit-anon-directive-closed'
      );
      expect(dirClosedDiag.code).toBe('STATE_ANONYMOUS_COMPOSITE');
      expect(dirClosedDiag.line).toBe(2);
      expect(dirClosedDiag.suggestion).toBe('state CompositeState {');
      await applyStateSuggestionAndParse(
        closedWithThemeDirective,
        dirClosedDiag.line,
        dirClosedDiag.suggestion
      );
    });

    it('avoids lookback FPs on valid spaced-class/tight-href click lines and yields scale -> arrows to STATE_INVALID_ARROW', async () => {
      const validClickThenStrayBraceCases: readonly { label: string; clickLine: string }[] = [
        {
          label: 'spaced-style-separator-click',
          clickLine: '  click Docs ::: active href "https://mermaid.js.org"',
        },
        {
          label: 'tight-href-quote-click',
          clickLine: '  click Docs href"https://mermaid.js.org"',
        },
      ];

      for (const tc of validClickThenStrayBraceCases) {
        // Confirm the click line itself is genuinely accepted by live stateDiagram.jison
        await assertStateParsesCleanly(
          ['stateDiagram-v2', '  classDef active fill:#f9f', '  [*] --> Docs', tc.clickLine].join(
            '\n'
          ),
          `${tc.label}-valid`
        );

        const broken = [
          'stateDiagram-v2',
          '  classDef active fill:#f9f',
          '  [*] --> Docs',
          tc.clickLine,
          '  "stray"',
        ].join('\n');
        const err = await captureParseError(broken);
        const diag = assertValidDiagnostic(err.diagnostic, broken, `${tc.label}-stray-string`);
        expect(diag.code, tc.label).not.toBe('STATE_CLICK_SYNTAX');
        expect(diag.line, tc.label).toBe(5);
      }

      const scaleArrow = 'stateDiagram-v2\n  scale -> Active';
      const scaleErr = await captureParseError(scaleArrow);
      const scaleDiag = assertValidDiagnostic(scaleErr.diagnostic, scaleArrow, 'audit-scale-arrow');
      expect(scaleDiag.code).toBe('STATE_INVALID_ARROW');
      expect(scaleDiag.line).toBe(2);
      expect(scaleDiag.suggestion).toBeUndefined();

      const scaleCommentWithArrow = 'stateDiagram-v2\n  scale 350-px width %% maps -> 350px';
      const scaleCommentErr = await captureParseError(scaleCommentWithArrow);
      const scaleCommentDiag = assertValidDiagnostic(
        scaleCommentErr.diagnostic,
        scaleCommentWithArrow,
        'audit-scale-comment-arrow'
      );
      expect(scaleCommentDiag.code).toBe('STATE_SCALE_SYNTAX');
      expect(scaleCommentDiag.line).toBe(2);
      expect(scaleCommentDiag.suggestion).toBeUndefined();
    });
  });
});
