// cspell:ignore accdescr acctitle classdef fullwidth jison lookahead lookback statediagram unquoted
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
          expectedBareLine: 3,
          expectedFmLine: 7,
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
});
