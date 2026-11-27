import process from 'node:process';
import { describe, expect, it } from 'vitest';
import {
  BENCHMARK_PROFILES,
  formatBenchmarkTable,
  runPerfBaseline,
  type BenchmarkScale,
} from './perf-baseline.js';

function resolveBenchmarkScale(): BenchmarkScale {
  return process.env.PERF_SCALE === 'full' ? 'full' : 'compact';
}

function resolveBenchmarkRuns(scale: BenchmarkScale): number {
  const raw = process.env.PERF_RUNS;
  if (!raw) {
    return BENCHMARK_PROFILES[scale].runs;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : BENCHMARK_PROFILES[scale].runs;
}

describe('Performance Baseline Microbenchmark Harness', () => {
  it('measures deterministic parse, flowDb.getData, layout, and micro-hotspot timings', async () => {
    const scale = resolveBenchmarkScale();
    const runs = resolveBenchmarkRuns(scale);

    const result = await runPerfBaseline({ scale, runs });
    const report = formatBenchmarkTable(result);

    process.stdout.write(`\n${report}\n\n`);

    expect(result.metrics).toHaveLength(12);
    for (const metric of result.metrics) {
      expect(metric.runs).toBeGreaterThanOrEqual(runs);
      expect(Number.isFinite(metric.medianMs)).toBe(true);
      expect(metric.medianMs).toBeGreaterThanOrEqual(0);
      expect(metric.minMs).toBeLessThanOrEqual(metric.medianMs);
      expect(metric.medianMs).toBeLessThanOrEqual(metric.maxMs);
    }

    expect(report).toContain('Flowchart Parse');
    expect(report).toContain('Flowchart flowDb.getData()');
    expect(report).toContain('Flowchart Layout layered');
    expect(report).toContain('Flowchart Layout dagre');
    expect(report).toContain('Sequence Parse');
    expect(report).toContain('ER Parse');
    expect(report).toContain('Class Parse');
    expect(report).toContain('State Parse');
    expect(report).toContain('Gantt Parse');
    expect(report).toContain('Micro: encodeEntities');
    expect(report).toContain('Micro: cleanupComments');
    expect(report).toContain('Micro: preprocessDiagram');
  });
});
