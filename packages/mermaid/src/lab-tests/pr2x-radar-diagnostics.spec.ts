// cspell:ignore fullwidth acctitle accdescr servce radarscope radargram radarman radarmen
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
});
