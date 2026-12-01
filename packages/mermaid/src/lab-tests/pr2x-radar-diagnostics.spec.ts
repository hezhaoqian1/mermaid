// cspell:ignore fullwidth acctitle accdescr servce radarscope radargram radarman radarmen showlegend
import { describe, it, expect, beforeAll } from 'vitest';
import mermaidAPI from '../mermaidAPI.js';
import {
  buildErrorDiagnostic,
  isRadarDiagram,
  scanRadarStructure,
  type DiagnosticError,
} from '../errorDiagnostics.js';
import { db as radarDb } from '../diagrams/radar/db.js';

type CapturedDiagnosticError = DiagnosticError & { hash?: unknown };
type RadarCurveAst = Parameters<typeof radarDb.setCurves>[0][number];

async function captureParseError(code: string): Promise<CapturedDiagnosticError> {
  try {
    await mermaidAPI.parse(code);
  } catch (err) {
    return err as CapturedDiagnosticError;
  }
  throw new Error(`Expected mermaidAPI.parse to fail for:\n${code}`);
}

async function applySuggestionAndParse(
  code: string,
  line: number,
  suggestion: string
): Promise<void> {
  const lines = code.replace(/\r\n?/g, '\n').split('\n');
  const orig = lines[line - 1] ?? '';
  const indent = orig.slice(0, orig.length - orig.trimStart().length);
  lines[line - 1] = `${indent}${suggestion}`;
  await mermaidAPI.parse(lines.join('\n'));
}

describe('PR #2X-1: #19 radar-beta Infrastructure & Runtime Semantic Foundation', () => {
  beforeAll(() => {
    mermaidAPI.initialize({ startOnLoad: false, suppressErrorRendering: true });
  });

  describe('1. D-011 Verbatim Error Contract & WeakMap CST Coordinates', () => {
    it('preserves verbatim error.message and leaves error.hash untouched on both runtime throws (bare vs YAML frontmatter + comments)', async () => {
      const bareNoAxes = 'radar-beta\n  curve c1 { A: 1, B: 2 }';
      const fmNoAxes = [
        '---',
        'title: Quarterly Metrics',
        '---',
        '%% Missing axis declaration',
        'radar-beta',
        '  curve c1 { A: 1, B: 2 }',
      ].join('\n');

      const errBare1 = await captureParseError(bareNoAxes);
      const errFm1 = await captureParseError(fmNoAxes);
      expect(errBare1.message).toBe('Axes must be populated before curves for reference entries');
      expect(errFm1.message).toBe(errBare1.message);
      expect(errBare1.hash).toBeUndefined();
      expect(errFm1.hash).toBeUndefined();
      expect(errBare1.diagnostic?.code).toBe('RADAR_NO_AXES_FOR_CURVE');
      expect(errBare1.diagnostic?.line).toBe(2);
      expect(errBare1.diagnostic?.column).toBe(14);
      expect(errFm1.diagnostic?.code).toBe('RADAR_NO_AXES_FOR_CURVE');
      expect(errFm1.diagnostic?.line).toBe(6);
      expect(errFm1.diagnostic?.column).toBe(14);

      const bareMissing = [
        'radar-beta',
        '  axis food["Food Quality"], service["Service"], price["Price"]',
        '  curve a["Cafe A"]{ food: 4, price: 2 }',
      ].join('\n');
      const fmMissing = [
        '---',
        'title: Cafe Comparison',
        '---',
        '%% Missing service entry',
        bareMissing,
      ].join('\n');

      const errBare2 = await captureParseError(bareMissing);
      const errFm2 = await captureParseError(fmMissing);
      expect(errBare2.message).toBe('Missing entry for axis Service');
      expect(errFm2.message).toBe(errBare2.message);
      expect(errBare2.hash).toBeUndefined();
      expect(errFm2.hash).toBeUndefined();
      expect(errBare2.diagnostic?.code).toBe('RADAR_MISSING_AXIS_ENTRY');
      expect(errBare2.diagnostic?.line).toBe(3);
      expect(errBare2.diagnostic?.column).toBe(9);
      expect(errFm2.diagnostic?.code).toBe('RADAR_MISSING_AXIS_ENTRY');
      expect(errFm2.diagnostic?.line).toBe(7);
      expect(errFm2.diagnostic?.column).toBe(9);
    });

    it('adjusts CST columns accurately past same-line #amp; and #123; encoded entities', async () => {
      const code = [
        'radar-beta',
        '  axis A, B',
        '  curve ok["R#amp;D #123;"]{ A: 1, B: 2 }, bad["X"]{ A: 1 }',
      ].join('\n');
      const err = await captureParseError(code);
      expect(err.message).toBe('Missing entry for axis B');
      expect(err.diagnostic?.code).toBe('RADAR_MISSING_AXIS_ENTRY');
      expect(err.diagnostic?.line).toBe(3);
      expect(err.diagnostic?.column).toBe(code.split('\n')[2].indexOf('bad') + 1);
    });

    it('handles unit-test mock AST curves without $cstNode safely', () => {
      radarDb.clear();
      const mockCurve = {
        $type: 'Curve',
        name: 'c1',
        entries: [{ $type: 'Entry', axis: { $refText: 'A' }, value: 1 }],
      } as unknown as RadarCurveAst;
      expect(() => radarDb.setCurves([mockCurve])).toThrow(
        'Axes must be populated before curves for reference entries'
      );
      radarDb.clear();
    });
  });

  describe('2. Header Diagnostics & English Exclusions', () => {
    it('diagnoses bare radar, case mismatch, spaced headers, aliases, fullwidth headers, and trailing junk with verified Try:', async () => {
      const cases: { header: string; expectedCode: string }[] = [
        { header: 'radar', expectedCode: 'RADAR_HEADER_SYNTAX' },
        { header: 'Radar', expectedCode: 'RADAR_HEADER_SYNTAX' },
        { header: 'Radar-Beta', expectedCode: 'HEADER_CASE_MISMATCH' },
        { header: 'RADAR-BETA', expectedCode: 'HEADER_CASE_MISMATCH' },
        { header: 'radar beta', expectedCode: 'RADAR_HEADER_SYNTAX' },
        { header: 'radar diagram', expectedCode: 'RADAR_HEADER_SYNTAX' },
        { header: 'radar chart', expectedCode: 'RADAR_HEADER_SYNTAX' },
        { header: 'radar_beta', expectedCode: 'RADAR_HEADER_SYNTAX' },
        { header: 'radarBeta', expectedCode: 'RADAR_HEADER_SYNTAX' },
        { header: 'radarDiagram', expectedCode: 'RADAR_HEADER_SYNTAX' },
        { header: 'radar-chart', expectedCode: 'RADAR_HEADER_SYNTAX' },
        { header: 'radar-beta1', expectedCode: 'RADAR_HEADER_SYNTAX' },
        { header: 'radar-beta_v2', expectedCode: 'RADAR_HEADER_SYNTAX' },
        { header: 'radar-beta;', expectedCode: 'RADAR_HEADER_SYNTAX' },
        { header: 'radar-beta LR', expectedCode: 'RADAR_HEADER_SYNTAX' },
        { header: 'radar-beta：', expectedCode: 'FULLWIDTH_PUNCTUATION' },
        { header: 'ｒａｄａｒ－ｂｅｔａ', expectedCode: 'FULLWIDTH_PUNCTUATION' },
        { header: 'radar－beta', expectedCode: 'FULLWIDTH_PUNCTUATION' },
      ];

      for (const { header, expectedCode } of cases) {
        const code = `${header}\n  axis A, B\n  curve c1{1, 2}`;
        const err = await captureParseError(code);
        expect(err.diagnostic?.code, `header=${header}`).toBe(expectedCode);
        expect(err.diagnostic?.line, `header=${header}`).toBe(1);
        expect(err.diagnostic?.suggestion, `header=${header}`).toBe('radar-beta');
        await applySuggestionAndParse(code, 1, err.diagnostic!.suggestion!);
      }
    });

    it('excludes unrelated English words (radarscope, radargram, radarman, radarmen)', async () => {
      for (const word of ['radarscope', 'radargram', 'radarman', 'radarmen']) {
        expect(isRadarDiagram(undefined, word)).toBe(false);
        expect(isRadarDiagram('radar', word)).toBe(false);
        const err = await captureParseError(`${word}\n  foo`);
        expect(err.diagnostic?.code, `word=${word}`).toBe('UNKNOWN_DIAGRAM');
        expect(err.diagnostic?.suggestion, `word=${word}`).toBeUndefined();
      }
    });
  });

  describe('3. Runtime Semantic Diagnostics (Typo, Case, Label-as-ID & Missing Axis)', () => {
    it('pinpoints typo axis key past YAML frontmatter + comment with verified Try: (compare-93 scenario)', async () => {
      const code = [
        '---',
        'title: Cafe Comparison',
        '---',
        '%% Typo on servce instead of service',
        'radar-beta',
        '  axis food["Food Quality"], service["Service"], price["Price"]',
        '  curve a["Cafe A"]{ food: 4, servce: 3, price: 2 }',
      ].join('\n');
      const err = await captureParseError(code);
      expect(err.message).toBe('Missing entry for axis Service');
      expect(err.diagnostic?.code).toBe('RADAR_MISSING_AXIS_ENTRY');
      expect(err.diagnostic?.line).toBe(7);
      expect(err.diagnostic?.column).toBe(code.split('\n')[6].indexOf('servce') + 1);
      expect(err.diagnostic?.hint).toContain('servce');
      expect(err.diagnostic?.hint).toContain('service');
      expect(err.diagnostic?.suggestion).toBe('curve a["Cafe A"]{ food: 4, service: 3, price: 2 }');
      await applySuggestionAndParse(code, 7, err.diagnostic!.suggestion!);
    });

    it('pinpoints wrong-case axis key and label-used-as-ID with verified Try:', async () => {
      const caseCode = [
        'radar-beta',
        '  axis food["Food"], service["Service"]',
        '  curve a{ food: 4, Service: 3 }',
      ].join('\n');
      const caseErr = await captureParseError(caseCode);
      expect(caseErr.diagnostic?.code).toBe('RADAR_MISSING_AXIS_ENTRY');
      expect(caseErr.diagnostic?.line).toBe(3);
      expect(caseErr.diagnostic?.column).toBe(caseCode.split('\n')[2].indexOf('Service') + 1);
      expect(caseErr.diagnostic?.hint).toContain('case-sensitive');
      expect(caseErr.diagnostic?.suggestion).toBe('curve a{ food: 4, service: 3 }');
      await applySuggestionAndParse(caseCode, 3, caseErr.diagnostic!.suggestion!);

      const labelCode = [
        'radar-beta',
        '  axis f["Food"], svc["Service"]',
        '  curve a{ f: 4, Service: 3 }',
      ].join('\n');
      const labelErr = await captureParseError(labelCode);
      expect(labelErr.diagnostic?.code).toBe('RADAR_MISSING_AXIS_ENTRY');
      expect(labelErr.diagnostic?.line).toBe(3);
      expect(labelErr.diagnostic?.column).toBe(labelCode.split('\n')[2].indexOf('Service') + 1);
      expect(labelErr.diagnostic?.hint).toContain('axis ID');
      expect(labelErr.diagnostic?.suggestion).toBe('curve a{ f: 4, svc: 3 }');
      await applySuggestionAndParse(labelCode, 3, labelErr.diagnostic!.suggestion!);
    });

    it('emits verified Try: when 1 axis is omitted and omits Try: when 2+ axes are omitted (zero TRY_FAIL)', async () => {
      const oneMissing = ['radar-beta', '  axis A, B, C', '  curve c1{ A: 1, C: 3 }'].join('\n');
      const err1 = await captureParseError(oneMissing);
      expect(err1.diagnostic?.code).toBe('RADAR_MISSING_AXIS_ENTRY');
      expect(err1.diagnostic?.suggestion).toBe('curve c1{ A: 1, C: 3, B: 0 }');
      await applySuggestionAndParse(oneMissing, 3, err1.diagnostic!.suggestion!);

      const twoMissing = ['radar-beta', '  axis A, B, C', '  curve c1{ A: 1 }'].join('\n');
      const err2 = await captureParseError(twoMissing);
      expect(err2.diagnostic?.code).toBe('RADAR_MISSING_AXIS_ENTRY');
      expect(err2.diagnostic?.suggestion).toBeUndefined();
    });

    it('matches live parity: positional curves with 0 axes and curves declared before axes parse cleanly', async () => {
      const posNoAxes = 'radar-beta\n  curve c1{1, 2, 3}';
      await expect(mermaidAPI.parse(posNoAxes)).resolves.toBeTruthy();
      expect(scanRadarStructure(posNoAxes.split('\n'), 0).valid).toBe(true);

      const curveBeforeAxis = 'radar-beta\n  curve c1{ A: 1, B: 2 }\n  axis A, B';
      await expect(mermaidAPI.parse(curveBeforeAxis)).resolves.toBeTruthy();
      expect(scanRadarStructure(curveBeforeAxis.split('\n'), 0).valid).toBe(true);
    });
  });

  describe('4. Live-Parity Scanner, Unclosed Constructs & Zero-FP CJK Guard', () => {
    it('accepts all valid radar-beta syntax variants in both live mermaidAPI.parse and scanRadarStructure', async () => {
      const validDiagrams = [
        'radar-beta:\n  axis A, B\n  curve c1{1, 2}',
        'radar-beta :\n  axis A, B\n  curve c1{1, 2}',
        'radar-beta:axis A, B curve c1{1, 2} max 100 min 0',
        "radar-beta\n  axis A[\"Speed (ms)\"], B['Mem\\'s']\n  curve c1{ A 00.5, B: 42 }\n  graticule polygon, showLegend false, ticks 5.5",
        'radar-beta\n  title 性能对比（2026）：核心指标\n  accTitle: 雷达图：测试\n  accDescr {\n    多行描述（中文）：第一行\n  }\n  %% 中文注释：说明\n  axis speed["速度（ms）"], mem["内存：MB"]\n  curve v1["方案A（基线）"]{\n    speed: 80,\n    mem: 90\n  }',
        'radar-beta\n  axis a["Line 1\nLine 2"], b["OK"]\n  curve c1{1, 2}',
      ];

      for (const code of validDiagrams) {
        await expect(mermaidAPI.parse(code), code).resolves.toBeTruthy();
        const struct = scanRadarStructure(code.split('\n'), 0);
        expect(struct.valid, code).toBe(true);
      }
    });

    it('mirrors live Chevrotain prefix-stealing traps and rejects invalid grammar identically', async () => {
      const invalidDiagrams = [
        'radar-beta\n  axis circle_x',
        'radar-beta\n  axis true_pos',
        'radar-beta\n  axis title_x',
        'radar-beta\n  axis 2024',
        'radar-beta\n  min -10',
        'radar-beta\n  axis a[Food]',
        'radar-beta\n  curve c1{}',
        'radar-beta\n  axis A, B\n  curve c1{ 1, B: 2 }',
        'radar-beta\n  title: Bad Title',
      ];

      for (const code of invalidDiagrams) {
        await expect(mermaidAPI.parse(code), code).rejects.toThrow();
        const struct = scanRadarStructure(code.split('\n'), 0);
        expect(struct.valid, code).toBe(false);
      }
    });

    it('suppresses false-positive FULLWIDTH_PUNCTUATION on valid CJK labels/titles when another syntax error exists', async () => {
      const code = [
        'radar-beta',
        '  title 性能对比（2026）：核心指标',
        '  axis speed["速度（ms）"], mem["内存：MB"]',
        '  curve v1["方案A（基线）"]{ 80, }',
      ].join('\n');
      const err = await captureParseError(code);
      expect(err.diagnostic?.code).not.toBe('FULLWIDTH_PUNCTUATION');
    });

    it('diagnoses unclosed accDescr { and unclosed string without hijacking valid multiline strings', async () => {
      const unclosedAcc = 'radar-beta\n  accDescr {\n    missing close\n  axis A, B';
      const accErr = await captureParseError(unclosedAcc);
      expect(accErr.diagnostic?.code).toBe('RADAR_UNCLOSED_ACC_DESCR');
      expect(accErr.diagnostic?.line).toBe(2);

      const unclosedStr = 'radar-beta\n  axis a["Hello\n  curve c1{1}';
      const strErr = await captureParseError(unclosedStr);
      expect(strErr.diagnostic?.code).toBe('RADAR_UNCLOSED_STRING');
      expect(strErr.diagnostic?.line).toBe(2);

      const validMultilineThenErr = 'radar-beta\n  axis a["Line 1\nLine 2"];\n  curve c1{1}';
      const multiErr = await captureParseError(validMultilineThenErr);
      expect(multiErr.diagnostic?.code).not.toBe('RADAR_UNCLOSED_STRING');
    });
  });

  describe('5. 50KB Adversarial O(N) Performance Probes', () => {
    it('scans and diagnoses 50KB adversarial radar inputs in < 100ms', () => {
      const probes = [
        `radar-beta\n${'%%{unclosed\n'.repeat(4_000)}  axis A`,
        `radar-beta\n${'  axis a1, a2\n'.repeat(3_500)}  curve c1{}`,
        `radar-beta\n  axis A, B\n${'  %% comment line\n'.repeat(2_800)}  curve c1{ A: 1 }`,
      ];
      for (const payload of probes) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error('Parse error'), payload, {
          diagramType: 'radar',
        });
        const elapsed = performance.now() - t0;
        expect(diag.line).toBeGreaterThanOrEqual(1);
        expect(elapsed).toBeLessThan(100);
      }
    });
  });

  describe('6. Round-1 Audit Regressions (DoS, Keyword Parity, Non-Destructive Line-1, Multiline Labels)', () => {
    it('P0 #1: caps Levenshtein fuzzy comparison on 30KB long axis/curve keys (< 100ms)', () => {
      const longAxis = 'a'.repeat(15_000);
      const longKey = 'b'.repeat(15_000);
      const payload = `radar-beta\n  axis ${longAxis}\n  curve c1 { ${longKey}: 1 }`;
      const t0 = performance.now();
      const diag = buildErrorDiagnostic(new Error(`Missing entry for axis ${longAxis}`), payload, {
        diagramType: 'radar',
      });
      const elapsed = performance.now() - t0;
      expect(diag.code).toBe('RADAR_MISSING_AXIS_ENTRY');
      expect(elapsed).toBeLessThan(100);
    });

    it('P0 #2: validates 10,000 axes x 9,999 curve entries in O(N) via Set (< 150ms)', () => {
      const axes = Array.from({ length: 10_000 }, (_, i) => `a${i}`).join(',');
      const entries = Array.from({ length: 9_999 }, (_, i) => `a${i}:1`).join(',');
      const payload = `radar-beta\n  axis ${axes}\n  curve c1{${entries}}`;
      const t0 = performance.now();
      const struct = scanRadarStructure(payload.split('\n'), 0);
      const elapsed = performance.now() - t0;
      expect(struct.syntaxValid).toBe(true);
      expect(struct.valid).toBe(false);
      expect(struct.firstMissingAxisEntry?.missingAxis.name).toBe('a9999');
      expect(elapsed).toBeLessThan(150);
    });

    it('mirrors radar-beta / radar-beta: keyword boundary parity and prevents TRY_FAIL', async () => {
      const invalidBodies = [
        'radar-beta\n  axis radar-beta',
        'radar-beta\n  axis radar-beta%%c',
        'radar-beta\n  axis radar-beta:',
      ];
      for (const code of invalidBodies) {
        await expect(mermaidAPI.parse(code), code).rejects.toThrow();
        expect(scanRadarStructure(code.split('\n'), 0).valid, code).toBe(false);
      }

      const validBodies = [
        'radar-beta\n  axis radar-beta, B',
        'radar-beta\n  axis radar-beta["RB"]',
        'radar-beta\n  axis radar-beta-x',
      ];
      for (const code of validBodies) {
        await expect(mermaidAPI.parse(code), code).resolves.toBeTruthy();
        expect(scanRadarStructure(code.split('\n'), 0).valid, code).toBe(true);
      }

      // Must NOT emit TRY_FAIL suggestion `radar-beta` when line 2 has invalid `axis radar-beta`
      const badHeaderAndBody = 'radar-beta;\n  axis radar-beta';
      const err = await captureParseError(badHeaderAndBody);
      expect(err.diagnostic?.code).toBe('RADAR_HEADER_SYNTAX');
      expect(err.diagnostic?.suggestion).toBeUndefined();
    });

    it('never emits destructive header suggestion wiping valid inline statements on line 1', async () => {
      const inlineErrors = [
        'radar-beta axis A, B;\n  curve c1{1, 2}',
        'radar-beta ticks 10;\n  axis A, B\n  curve c1{1, 2}',
        'radar-beta curve c1{1, 2};',
      ];
      for (const code of inlineErrors) {
        const err = await captureParseError(code);
        expect(err.diagnostic?.code, code).not.toBe('RADAR_HEADER_SYNTAX');
        expect(err.diagnostic?.suggestion, code).not.toBe('radar-beta');
      }
    });

    it('handles multiline axis labels, blank/punctuation labels, fullwidth header space, and deduplicated sample keys', async () => {
      // Multiline axis label (`\n` inside label)
      const multiLabel = [
        'radar-beta',
        '  axis food["Food\nQuality"], price["Price"]',
        '  curve c1{ price: 2 }',
      ].join('\n');
      const errMulti = await captureParseError(multiLabel);
      expect(errMulti.diagnostic?.code).toBe('RADAR_MISSING_AXIS_ENTRY');

      // Punctuation-only label must NOT falsely match unknown `_` as label-as-ID
      const blankLabel = ['radar-beta', '  axis a["---"], b["B"]', '  curve c1{ _: 1, b: 2 }'].join(
        '\n'
      );
      const errBlank = await captureParseError(blankLabel);
      expect(errBlank.diagnostic?.code).toBe('RADAR_MISSING_AXIS_ENTRY');
      expect(errBlank.diagnostic?.hint).not.toContain('used axis label');

      // Fullwidth ideographic space right after `radar-beta`
      const fwSpace = 'radar-beta\u3000\n  axis A, B\n  curve c1{1, 2}';
      const errFwSpace = await captureParseError(fwSpace);
      expect(errFwSpace.diagnostic?.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(errFwSpace.diagnostic?.suggestion).toBe('radar-beta');
      await applySuggestionAndParse(fwSpace, 1, errFwSpace.diagnostic!.suggestion!);

      // Deduplicated sampleKeys in `RADAR_NO_AXES_FOR_CURVE`
      const dupKeys = 'radar-beta\n  curve c1{ A: 1, A: 2 }';
      const errDup = await captureParseError(dupKeys);
      expect(errDup.diagnostic?.code).toBe('RADAR_NO_AXES_FOR_CURVE');
      expect(errDup.diagnostic?.hint).toContain("'axis A'");
      expect(errDup.diagnostic?.hint).not.toContain('A, A');
    });
  });

  describe('7. PR #2X-2: Focused Top-6(+1) Body Mistakes & O(N) Zero-FP CJK Fullwidth Scanner', () => {
    it('1. RADAR_UNQUOTED_LABEL: diagnoses unquoted axis/curve [Label] with verified Try: (compare-95 scenario)', async () => {
      const axisCode = [
        'radar-beta',
        '  axis food[Food Quality], service[Service]',
        '  curve a{4, 3}',
      ].join('\n');
      const err1 = await captureParseError(axisCode);
      expect(err1.diagnostic?.code).toBe('RADAR_UNQUOTED_LABEL');
      expect(err1.diagnostic?.line).toBe(2);
      expect(err1.diagnostic?.column).toBe(axisCode.split('\n')[1].indexOf('Food Quality') + 1);
      expect(err1.diagnostic?.suggestion).toBe('axis food["Food Quality"], service["Service"]');
      await applySuggestionAndParse(axisCode, 2, err1.diagnostic!.suggestion!);

      const curveCode = ['radar-beta', '  axis A, B', '  curve a[Alice]{4, 3}'].join('\n');
      const err2 = await captureParseError(curveCode);
      expect(err2.diagnostic?.code).toBe('RADAR_UNQUOTED_LABEL');
      expect(err2.diagnostic?.line).toBe(3);
      expect(err2.diagnostic?.suggestion).toBe('curve a["Alice"]{4, 3}');
      await applySuggestionAndParse(curveCode, 3, err2.diagnostic!.suggestion!);
    });

    it('2. RADAR_OPTION_SYNTAX: diagnoses colon, equals, quotes, wrong casing, and invalid option values (compare-94 scenario)', async () => {
      const fixableCases: { line: string; expected: string; colChar: string }[] = [
        { line: '  graticule: "polygon"', expected: 'graticule polygon', colChar: ':' },
        { line: "  graticule = 'circle'", expected: 'graticule circle', colChar: '=' },
        { line: '  graticule "polygon"', expected: 'graticule polygon', colChar: '"' },
        { line: '  graticule Polygon', expected: 'graticule polygon', colChar: 'P' },
        { line: '  max: 100', expected: 'max 100', colChar: ':' },
        { line: '  min = 0', expected: 'min 0', colChar: '=' },
        { line: '  showlegend false', expected: 'showLegend false', colChar: 's' },
        { line: '  show_legend: True', expected: 'showLegend true', colChar: ':' },
        { line: '  max: 100, min: 0', expected: 'max 100, min 0', colChar: ':' },
      ];
      for (const tc of fixableCases) {
        const code = ['radar-beta', '  axis A, B', '  curve c1{1, 2}', tc.line].join('\n');
        const err = await captureParseError(code);
        expect(err.diagnostic?.code, tc.line).toBe('RADAR_OPTION_SYNTAX');
        expect(err.diagnostic?.line, tc.line).toBe(4);
        expect(err.diagnostic?.column, tc.line).toBe(tc.line.indexOf(tc.colChar) + 1);
        expect(err.diagnostic?.suggestion, tc.line).toBe(tc.expected);
        await applySuggestionAndParse(code, 4, err.diagnostic!.suggestion!);
      }

      const invalidGraticule = 'radar-beta\n  axis A, B\n  graticule square';
      const errBad = await captureParseError(invalidGraticule);
      expect(errBad.diagnostic?.code).toBe('RADAR_OPTION_SYNTAX');
      expect(errBad.diagnostic?.hint).toContain("'circle' or 'polygon'");
      expect(errBad.diagnostic?.suggestion).toBeUndefined();
    });

    it('3. RADAR_NEGATIVE_NUMBER: diagnoses negative numbers in options & curves without false-firing on hyphenated IDs', async () => {
      const negCases = [
        { code: 'radar-beta\n  axis A, B\n  min -10', line: 3 },
        { code: 'radar-beta\n  axis A, B\n  curve a{-5, 2}', line: 3 },
        { code: 'radar-beta\n  axis temp, hum\n  curve a{ temp: -2, hum: 3 }', line: 3 },
      ];
      for (const tc of negCases) {
        const err = await captureParseError(tc.code);
        expect(err.diagnostic?.code, tc.code).toBe('RADAR_NEGATIVE_NUMBER');
        expect(err.diagnostic?.line, tc.code).toBe(tc.line);
        expect(err.diagnostic?.suggestion, tc.code).toBeUndefined();
      }

      // Hyphenated IDs MUST parse cleanly (zero false positive!)
      const validHyphen = 'radar-beta\n  axis foo-1, bar-2\n  curve my-1{ foo-1: 1, bar-2: 2 }';
      await expect(mermaidAPI.parse(validHyphen)).resolves.toBeTruthy();
    });

    it('4. RADAR_COMMA_SYNTAX & RADAR_TRAILING_SEMICOLON: diagnoses trailing/leading/missing commas and trailing semicolons', async () => {
      const fixable: { code: string; line: number; expectedCode: string; expectedSug: string }[] = [
        {
          code: 'radar-beta\n  axis A, B,\n  curve c1{1, 2}',
          line: 2,
          expectedCode: 'RADAR_COMMA_SYNTAX',
          expectedSug: 'axis A, B',
        },
        {
          code: 'radar-beta\n  axis A, B\n  curve c1{ 1, 2, }',
          line: 3,
          expectedCode: 'RADAR_COMMA_SYNTAX',
          expectedSug: 'curve c1{ 1, 2 }',
        },
        {
          code: 'radar-beta\n  axis A B\n  curve c1{1, 2}',
          line: 2,
          expectedCode: 'RADAR_COMMA_SYNTAX',
          expectedSug: 'axis A, B',
        },
        {
          code: 'radar-beta\n  axis A, B\n  curve c1 {\n    A: 1\n    B: 2\n  }',
          line: 4,
          expectedCode: 'RADAR_COMMA_SYNTAX',
          expectedSug: 'A: 1,',
        },
        {
          code: 'radar-beta\n  axis A, B\n  curve c1 {\n    A: 1,\n    B: 2,\n  }',
          line: 5,
          expectedCode: 'RADAR_COMMA_SYNTAX',
          expectedSug: 'B: 2',
        },
        {
          code: 'radar-beta\n  axis A, B;\n  curve c1{1, 2}',
          line: 2,
          expectedCode: 'RADAR_TRAILING_SEMICOLON',
          expectedSug: 'axis A, B',
        },
        {
          code: 'radar-beta\n  axis A, B\n  max 100;',
          line: 3,
          expectedCode: 'RADAR_TRAILING_SEMICOLON',
          expectedSug: 'max 100',
        },
      ];
      for (const tc of fixable) {
        const err = await captureParseError(tc.code);
        expect(err.diagnostic?.code, tc.code).toBe(tc.expectedCode);
        expect(err.diagnostic?.line, tc.code).toBe(tc.line);
        expect(err.diagnostic?.suggestion, tc.code).toBe(tc.expectedSug);
        await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
      }

      const leadingComma = 'radar-beta\n  axis A, B\n  curve c1 {\n    1\n    , 2\n  }';
      const errLead = await captureParseError(leadingComma);
      expect(errLead.diagnostic?.code).toBe('RADAR_COMMA_SYNTAX');
      expect(errLead.diagnostic?.line).toBe(5);
    });

    it('5. RADAR_CURVE_ENTRIES_SYNTAX: diagnoses empty {}, wrong []/() brackets, missing {}, and mixed entries', async () => {
      const empty1 = 'radar-beta\n  axis A, B\n  curve c1{}';
      const errEmpty1 = await captureParseError(empty1);
      expect(errEmpty1.diagnostic?.code).toBe('RADAR_CURVE_ENTRIES_SYNTAX');
      expect(errEmpty1.diagnostic?.line).toBe(3);

      const emptyMulti = 'radar-beta\n  axis A, B\n  curve c1 {\n  }';
      const errEmptyMulti = await captureParseError(emptyMulti);
      expect(errEmptyMulti.diagnostic?.code).toBe('RADAR_CURVE_ENTRIES_SYNTAX');
      expect(errEmptyMulti.diagnostic?.line).toBe(3);

      for (const wrongBr of [
        { code: 'radar-beta\n  axis A, B\n  curve c1[1, 2]', sug: 'curve c1{1, 2}' },
        { code: 'radar-beta\n  axis A, B\n  curve c1(1, 2)', sug: 'curve c1{1, 2}' },
        { code: 'radar-beta\n  axis A, B\n  curve c1["One"](1, 2)', sug: 'curve c1["One"]{1, 2}' },
      ]) {
        const err = await captureParseError(wrongBr.code);
        expect(err.diagnostic?.code, wrongBr.code).toBe('RADAR_CURVE_ENTRIES_SYNTAX');
        expect(err.diagnostic?.suggestion, wrongBr.code).toBe(wrongBr.sug);
        await applySuggestionAndParse(wrongBr.code, 3, err.diagnostic!.suggestion!);
      }

      const missingBlock = 'radar-beta\n  axis A, B\n  curve c1["Alpha"]';
      const errMissing = await captureParseError(missingBlock);
      expect(errMissing.diagnostic?.code).toBe('RADAR_CURVE_ENTRIES_SYNTAX');
      expect(errMissing.diagnostic?.line).toBe(3);

      const mixed = 'radar-beta\n  axis A, B\n  curve c1{ 1, B: 2 }';
      const errMixed = await captureParseError(mixed);
      expect(errMixed.diagnostic?.code).toBe('RADAR_CURVE_ENTRIES_SYNTAX');
      expect(errMixed.diagnostic?.line).toBe(3);
    });

    it('6. RADAR_INVALID_IDENTIFIER: diagnoses CJK, digit-leading, reserved keyword, prefix-stealing, and hyphen-edge IDs', async () => {
      const cjkBare = 'radar-beta\n  axis 速度, 力量\n  curve c1{1, 2}';
      const errCjk = await captureParseError(cjkBare);
      expect(errCjk.diagnostic?.code).toBe('RADAR_INVALID_IDENTIFIER');
      expect(errCjk.diagnostic?.line).toBe(2);
      expect(errCjk.diagnostic?.hint).toContain('ASCII');

      const fixableIds: { code: string; line: number; expectedSug: string }[] = [
        {
          code: 'radar-beta\n  axis 2024, b\n  curve c1{1, 2}',
          line: 2,
          expectedSug: 'axis _2024["2024"], b',
        },
        {
          code: 'radar-beta\n  axis min, b\n  curve c1{1, 2}',
          line: 2,
          expectedSug: 'axis a_min["min"], b',
        },
        {
          code: 'radar-beta\n  axis circle_x, b\n  curve c1{1, 2}',
          line: 2,
          expectedSug: 'axis a_circle_x["circle_x"], b',
        },
        {
          code: 'radar-beta\n  axis true_pos, b\n  curve c1{1, 2}',
          line: 2,
          expectedSug: 'axis a_true_pos["true_pos"], b',
        },
        {
          code: 'radar-beta\n  axis title_x, b\n  curve c1{1, 2}',
          line: 2,
          expectedSug: 'axis a_title_x["title_x"], b',
        },
      ];
      for (const tc of fixableIds) {
        const err = await captureParseError(tc.code);
        expect(err.diagnostic?.code, tc.code).toBe('RADAR_INVALID_IDENTIFIER');
        expect(err.diagnostic?.line, tc.code).toBe(tc.line);
        expect(err.diagnostic?.suggestion, tc.code).toBe(tc.expectedSug);
        await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
      }

      const trailingHyphen = 'radar-beta\n  axis foo-, bar\n  curve c1{1, 2}';
      const errHyphen = await captureParseError(trailingHyphen);
      expect(errHyphen.diagnostic?.code).toBe('RADAR_INVALID_IDENTIFIER');
      expect(errHyphen.diagnostic?.line).toBe(2);
    });

    it('7. RADAR_TITLE_COLON & RADAR_NUMBER_SYNTAX: diagnoses title: colon and malformed numbers (85%, .5, 5., +5, 05)', async () => {
      const titleColon = 'radar-beta\n  title: My Radar Chart\n  axis A, B\n  curve c1{1, 2}';
      const errTitle = await captureParseError(titleColon);
      expect(errTitle.diagnostic?.code).toBe('RADAR_TITLE_COLON');
      expect(errTitle.diagnostic?.line).toBe(2);
      expect(errTitle.diagnostic?.suggestion).toBe('title My Radar Chart');
      await applySuggestionAndParse(titleColon, 2, errTitle.diagnostic!.suggestion!);

      const numCases = [
        { code: 'radar-beta\n  axis A, B\n  curve c1{ 85%, 90 }', sug: 'curve c1{ 85, 90 }' },
        { code: 'radar-beta\n  axis A, B\n  curve c1{ .5, 1 }', sug: 'curve c1{ 0.5, 1 }' },
        { code: 'radar-beta\n  axis A, B\n  curve c1{ 5., 1 }', sug: 'curve c1{ 5, 1 }' },
        { code: 'radar-beta\n  axis A, B\n  curve c1{ +5, 1 }', sug: 'curve c1{ 5, 1 }' },
        { code: 'radar-beta\n  axis A, B\n  curve c1{ 05, 1 }', sug: 'curve c1{ 5, 1 }' },
      ];
      for (const tc of numCases) {
        const err = await captureParseError(tc.code);
        expect(err.diagnostic?.code, tc.code).toBe('RADAR_NUMBER_SYNTAX');
        expect(err.diagnostic?.suggestion, tc.code).toBe(tc.sug);
        await applySuggestionAndParse(tc.code, 3, err.diagnostic!.suggestion!);
      }
    });

    it('8. Zero-FP CJK Fullwidth Scanner: pinpoints structural fullwidth chars while preserving valid inner CJK & comments (compare-96 scenario)', async () => {
      // Flagship compare-96: fullwidth comma inside curve entries, valid CJK labels preserved
      const compare96 = [
        'radar-beta',
        '  axis speed["速度（ms）"], mem["内存（MB）"]',
        '  curve v2["版本二"]{ 85，92 }',
      ].join('\n');
      const err96 = await captureParseError(compare96);
      expect(err96.diagnostic?.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(err96.diagnostic?.line).toBe(3);
      expect(err96.diagnostic?.column).toBe(compare96.split('\n')[2].indexOf('，') + 1);
      expect(err96.diagnostic?.suggestion).toBe('curve v2["版本二"]{ 85, 92 }');
      await applySuggestionAndParse(compare96, 3, err96.diagnostic!.suggestion!);

      // Curly quotes + fullwidth brackets preserving inner Chinese punctuation & trailing comment
      const curlyLabel = [
        'radar-beta',
        '  axis speed【“速度（核心）：ms”】，mem["内存"] %% 注释（一）：保留',
        '  curve v1{ 80, 90 }',
      ].join('\n');
      const errCurly = await captureParseError(curlyLabel);
      expect(errCurly.diagnostic?.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(errCurly.diagnostic?.line).toBe(2);
      expect(errCurly.diagnostic?.suggestion).toBe(
        'axis speed["速度（核心）：ms"], mem["内存"] %% 注释（一）：保留'
      );
      await applySuggestionAndParse(curlyLabel, 2, errCurly.diagnostic!.suggestion!);

      // Fullwidth colon on accTitle： preserving Chinese text
      const fwAcc = 'radar-beta\n  accTitle：性能对比（核心）\n  axis A, B\n  curve c1{1, 2}';
      const errAcc = await captureParseError(fwAcc);
      expect(errAcc.diagnostic?.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(errAcc.diagnostic?.line).toBe(2);
      expect(errAcc.diagnostic?.suggestion).toBe('accTitle:性能对比（核心）');
      await applySuggestionAndParse(fwAcc, 2, errAcc.diagnostic!.suggestion!);

      // Fullwidth ideographic space `\u3000` explicit hint
      const fwSpaceBody = 'radar-beta\n  axis\u3000A, B\n  curve c1{1, 2}';
      const errSpace = await captureParseError(fwSpaceBody);
      expect(errSpace.diagnostic?.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(errSpace.diagnostic?.hint).toContain('\\u3000');
      expect(errSpace.diagnostic?.suggestion).toBe('axis A, B');
      await applySuggestionAndParse(fwSpaceBody, 2, errSpace.diagnostic!.suggestion!);

      // Zero TRY_FAIL when another semantic error exists on a different line
      const semanticConflict = ['radar-beta', '  axis A, B', '  curve c1{ A：1 }'].join('\n');
      const errConflict = await captureParseError(semanticConflict);
      expect(errConflict.diagnostic?.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(errConflict.diagnostic?.suggestion).toBeUndefined();
    });

    it('9. P0 O(1) DoS guard: survives 45KB fullwidth flood after an earlier syntax error in < 150ms', () => {
      const flood = `radar-beta\n  bad_stmt\n${'  curve c1{ 1，2 }\n'.repeat(2_500)}`;
      const t0 = performance.now();
      const diag = buildErrorDiagnostic(new Error('Parse error on line 2'), flood, {
        diagramType: 'radar',
      });
      const elapsed = performance.now() - t0;
      expect(diag.line).toBe(2);
      expect(elapsed).toBeLessThan(150);
    });
  });

  describe('8. PR #2X-2 Audit Regression Suite (ReDoS/O(L^2), Non-Hijack, Hyphen IDs, Quote Context, accDirectives & Polish)', () => {
    it('P0 #1: ReDoS and all 5 O(L^2) adversarial inputs complete in strictly linear time', () => {
      const probes: { name: string; input: string; errMsg: string; budgetMs: number }[] = [
        {
          name: 'max: 000...000! (ex-ReDoS)',
          input: `radar-beta\n  axis A, B\n  max: ${'0'.repeat(40_000)}!`,
          errMsg: 'Parse error on line 3',
          budgetMs: 150,
        },
        {
          name: 'unclosed double quote + 40K curly quotes',
          input: `radar-beta\n  axis a["${'\u201d'.repeat(40_000)}x`,
          errMsg: 'Parse error on line 2',
          budgetMs: 150,
        },
        {
          name: '40K fullwidth semicolons',
          input: `radar-beta\n  ${'\uff1b'.repeat(40_000)}x`,
          errMsg: 'Parse error on line 2',
          budgetMs: 150,
        },
        {
          name: '15K negative-word-token flood in curve',
          input: `radar-beta\n  axis A, B\n  curve a{ ${'-1a '.repeat(15_000)} }`,
          errMsg: 'Parse error on line 3',
          budgetMs: 200,
        },
        {
          name: '40K unclosed brackets on axis',
          input: `radar-beta\n  axis ${'['.repeat(40_000)}`,
          errMsg: 'Parse error on line 2',
          budgetMs: 150,
        },
        {
          name: '10K valid axis identifiers with trailing semicolon',
          input: `radar-beta\n  axis ${Array.from({ length: 10_000 }, (_, i) => `a${i}`).join(',')};`,
          errMsg: 'Parse error on line 2',
          budgetMs: 200,
        },
      ];

      for (const probe of probes) {
        const t0 = performance.now();
        const diag = buildErrorDiagnostic(new Error(probe.errMsg), probe.input, {
          diagramType: 'radar',
        });
        const elapsed = performance.now() - t0;
        expect(diag.line, probe.name).toBeGreaterThanOrEqual(2);
        expect(elapsed, `${probe.name} took ${elapsed.toFixed(1)}ms`).toBeLessThan(probe.budgetMs);
      }
    });

    it('P0 #2: RADAR_OPTION_SYNTAX never hijacks labels, curves, multiline curve bodies, or axis lines', async () => {
      const labelInCurve = ['radar-beta', '  axis A', '  curve a["min: 5, max: 10"]{ 1, }'].join(
        '\n'
      );
      const err1 = await captureParseError(labelInCurve);
      expect(err1.diagnostic?.code).toBe('RADAR_COMMA_SYNTAX');
      expect(err1.diagnostic?.suggestion).toBe('curve a["min: 5, max: 10"]{ 1 }');
      await applySuggestionAndParse(labelInCurve, 3, err1.diagnostic!.suggestion!);

      const labelInAxis = [
        'radar-beta',
        '  axis a["Foo, max: 100"], b,',
        '  curve c1{ 1, 2 }',
      ].join('\n');
      const err2 = await captureParseError(labelInAxis);
      expect(err2.diagnostic?.code).toBe('RADAR_COMMA_SYNTAX');
      expect(err2.diagnostic?.suggestion).toBe('axis a["Foo, max: 100"], b');
      await applySuggestionAndParse(labelInAxis, 2, err2.diagnostic!.suggestion!);

      const curveBodyOptionKey = [
        'radar-beta',
        '  axis A, B',
        '  curve c1 {',
        '    A: 1,',
        '    ticks: 5',
        '  }',
      ].join('\n');
      const err3 = await captureParseError(curveBodyOptionKey);
      expect(err3.diagnostic?.code).not.toBe('RADAR_OPTION_SYNTAX');

      const axisLineOptionKey = ['radar-beta', '  axis A, max: 100', '  curve c1{ 1, 2 }'].join(
        '\n'
      );
      const err4 = await captureParseError(axisLineOptionKey);
      expect(err4.diagnostic?.code).not.toBe('RADAR_OPTION_SYNTAX');
    });

    it('P0 #3: valid hyphenated IDs (a-05, foo--1) never false-fire number or negative-number diagnostics', async () => {
      const hyphenLeadingZero = ['radar-beta', '  axis a-05, b;', '  curve c1{ 1, 2 }'].join('\n');
      const err1 = await captureParseError(hyphenLeadingZero);
      expect(err1.diagnostic?.code).toBe('RADAR_TRAILING_SEMICOLON');
      expect(err1.diagnostic?.suggestion).toBe('axis a-05, b');
      await applySuggestionAndParse(hyphenLeadingZero, 2, err1.diagnostic!.suggestion!);

      const doubleHyphenId = [
        'radar-beta',
        '  axis foo--1, bar',
        '  curve c1{ foo--1: 1, bar: 2 };',
      ].join('\n');
      const err2 = await captureParseError(doubleHyphenId);
      expect(err2.diagnostic?.code).toBe('RADAR_TRAILING_SEMICOLON');
      expect(err2.diagnostic?.suggestion).toBe('curve c1{ foo--1: 1, bar: 2 }');
      await applySuggestionAndParse(doubleHyphenId, 3, err2.diagnostic!.suggestion!);
    });

    it('P0 #4: quote-aware and accDescr-aware scans avoid false hits on brackets/braces inside strings and comments', async () => {
      // Quoted label containing `]`
      const quotedCloseBracket = ['radar-beta', '  axis a["Foo]Bar"];', '  curve c1{ 1 }'].join(
        '\n'
      );
      const err1 = await captureParseError(quotedCloseBracket);
      expect(err1.diagnostic?.code).toBe('RADAR_TRAILING_SEMICOLON');
      expect(err1.diagnostic?.suggestion).toBe('axis a["Foo]Bar"]');
      await applySuggestionAndParse(quotedCloseBracket, 2, err1.diagnostic!.suggestion!);

      // Unclosed string inside `[` routes to RADAR_UNCLOSED_STRING, NOT RADAR_UNQUOTED_LABEL
      const unclosedInBracket = ['radar-beta', '  axis a["Unclosed]', '  curve c1{ 1 }'].join('\n');
      const err2 = await captureParseError(unclosedInBracket);
      expect(err2.diagnostic?.code).toBe('RADAR_UNCLOSED_STRING');

      // Quoted `"{}"` does NOT fool empty-brace or wrong-bracket detection
      const quotedEmptyBracesParens = ['radar-beta', '  axis A, B', '  curve a["{}"](1, 2)'].join(
        '\n'
      );
      const err3 = await captureParseError(quotedEmptyBracesParens);
      expect(err3.diagnostic?.code).toBe('RADAR_CURVE_ENTRIES_SYNTAX');
      expect(err3.diagnostic?.suggestion).toBe('curve a["{}"]{1, 2}');
      await applySuggestionAndParse(quotedEmptyBracesParens, 3, err3.diagnostic!.suggestion!);

      const quotedEmptyBracesTrailingComma = [
        'radar-beta',
        '  axis A',
        '  curve a["{}"]{ 1, }',
      ].join('\n');
      const err4 = await captureParseError(quotedEmptyBracesTrailingComma);
      expect(err4.diagnostic?.code).toBe('RADAR_COMMA_SYNTAX');
      expect(err4.diagnostic?.suggestion).toBe('curve a["{}"]{ 1 }');
      await applySuggestionAndParse(
        quotedEmptyBracesTrailingComma,
        3,
        err4.diagnostic!.suggestion!
      );

      const quotedCommaBrace = ['radar-beta', '  axis A, B', '  curve a["Foo, }"]{ 1, 2, }'].join(
        '\n'
      );
      const err5 = await captureParseError(quotedCommaBrace);
      expect(err5.diagnostic?.code).toBe('RADAR_COMMA_SYNTAX');
      expect(err5.diagnostic?.suggestion).toBe('curve a["Foo, }"]{ 1, 2 }');
      await applySuggestionAndParse(quotedCommaBrace, 3, err5.diagnostic!.suggestion!);

      // Multiline `accDescr { ... }` containing `{` must NOT poison brace depth for later option lines
      const accDescrBrace = [
        'radar-beta',
        '  accDescr {',
        '    note with { brace',
        '  }',
        '  axis A, B',
        '  curve c1{ 1, 2 }',
        '  max: 100',
      ].join('\n');
      const err6 = await captureParseError(accDescrBrace);
      expect(err6.diagnostic?.code).toBe('RADAR_OPTION_SYNTAX');
      expect(err6.diagnostic?.line).toBe(7);
      expect(err6.diagnostic?.suggestion).toBe('max 100');
      await applySuggestionAndParse(accDescrBrace, 7, err6.diagnostic!.suggestion!);
    });

    it('Blocking #5: accDirectiveMatch catches wrong-case acctitle:/accdescr: and missing colon on accTitle', async () => {
      const cases: { code: string; line: number; expectedSug: string }[] = [
        {
          code: 'radar-beta\n  acctitle: My Radar\n  axis A, B\n  curve c1{ 1, 2 }',
          line: 2,
          expectedSug: 'accTitle: My Radar',
        },
        {
          code: 'radar-beta\n  accdescr: My Desc\n  axis A, B\n  curve c1{ 1, 2 }',
          line: 2,
          expectedSug: 'accDescr: My Desc',
        },
        {
          code: 'radar-beta\n  accTitle Missing Colon\n  axis A, B\n  curve c1{ 1, 2 }',
          line: 2,
          expectedSug: 'accTitle: Missing Colon',
        },
      ];
      for (const tc of cases) {
        const err = await captureParseError(tc.code);
        expect(err.diagnostic?.code, tc.code).toBe('RADAR_HEADER_SYNTAX');
        expect(err.diagnostic?.line, tc.code).toBe(tc.line);
        expect(err.diagnostic?.suggestion, tc.code).toBe(tc.expectedSug);
        await applySuggestionAndParse(tc.code, tc.line, err.diagnostic!.suggestion!);
      }
    });

    it('Blocking #6 & Polish: bounded option hints, accurate numeric/boolean wording, no Infinity on huge leading-zero int, and valid curve radar-beta{ 1 }', async () => {
      // Huge quoted numeric value -> hint strictly bounded
      const hugeQuoted = `radar-beta\n  axis A, B\n  curve c1{ 1, 2 }\n  max "${'9'.repeat(10_000)}"`;
      const errHuge = await captureParseError(hugeQuoted);
      expect(errHuge.diagnostic?.code).toBe('RADAR_OPTION_SYNTAX');
      expect(errHuge.diagnostic?.hint).toBeDefined();
      expect(errHuge.diagnostic!.hint!.length).toBeLessThanOrEqual(220);

      // Numeric options (`max 05`, `max 100%`) and boolean (`showLegend yes`) emit accurate non-misleading hints
      const max05 = 'radar-beta\n  axis A, B\n  curve c1{ 1, 2 }\n  max 05';
      const errMax05 = await captureParseError(max05);
      expect(errMax05.diagnostic?.code).toBe('RADAR_OPTION_SYNTAX');
      expect(errMax05.diagnostic?.hint).not.toContain('requires lowercase');
      expect(errMax05.diagnostic?.suggestion).toBe('max 5');
      await applySuggestionAndParse(max05, 4, errMax05.diagnostic!.suggestion!);

      const maxPct = 'radar-beta\n  axis A, B\n  curve c1{ 1, 2 }\n  max 100%';
      const errMaxPct = await captureParseError(maxPct);
      expect(errMaxPct.diagnostic?.code).toBe('RADAR_OPTION_SYNTAX');
      expect(errMaxPct.diagnostic?.hint).not.toContain('requires lowercase');
      expect(errMaxPct.diagnostic?.suggestion).toBe('max 100');
      await applySuggestionAndParse(maxPct, 4, errMaxPct.diagnostic!.suggestion!);

      const showYes = 'radar-beta\n  axis A, B\n  curve c1{ 1, 2 }\n  showLegend yes';
      const errShowYes = await captureParseError(showYes);
      expect(errShowYes.diagnostic?.code).toBe('RADAR_OPTION_SYNTAX');
      expect(errShowYes.diagnostic?.hint).toContain('boolean literal');
      expect(errShowYes.diagnostic?.suggestion).toBe('showLegend true');
      await applySuggestionAndParse(showYes, 4, errShowYes.diagnostic!.suggestion!);

      // Huge leading-zero integer (`000...0001` with 400 zeros) never emits `Infinity`
      const hugeLeadingZero = `radar-beta\n  axis A, B\n  curve c1{ ${'0'.repeat(400)}1, 2 }`;
      const errHugeZero = await captureParseError(hugeLeadingZero);
      expect(errHugeZero.diagnostic?.code).toBe('RADAR_NUMBER_SYNTAX');
      expect(errHugeZero.diagnostic?.hint).not.toContain('Infinity');
      expect(errHugeZero.diagnostic?.suggestion).toBe('curve c1{ 1, 2 }');
      await applySuggestionAndParse(hugeLeadingZero, 3, errHugeZero.diagnostic!.suggestion!);

      // Valid `curve radar-beta{ 1 }` parses cleanly in live parser AND scanner
      const validCurveKeywordId = 'radar-beta\n  axis A\n  curve radar-beta{ 1 }';
      await expect(mermaidAPI.parse(validCurveKeywordId)).resolves.toBeTruthy();
      const scanned = scanRadarStructure(validCurveKeywordId.split('\n'), 0);
      expect(scanned.firstError).toBeUndefined();
    });
  });
});
