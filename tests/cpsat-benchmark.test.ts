import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  computeAreaLowerBound,
  largestEmptyRectangle,
  normalizeCase,
  verifyLayout,
} from '../benchmarks/cpsat/common.mjs';
import { bruteForceOptimal } from '../benchmarks/cpsat/bruteforce.mjs';
import { runSpriteCrate } from '../benchmarks/cpsat/spritecrate.mjs';
import fixtures from '../benchmarks/cpsat/fixtures/small.json';

const cases = fixtures.cases;
const solveScript = path.resolve('benchmarks/cpsat/solve.py');

function resolvePython(): string | null {
  if (process.env.SPRITECRATE_CPSAT_PYTHON) return process.env.SPRITECRATE_CPSAT_PYTHON;
  const local = path.resolve('.cache/cpsat-venv/bin/python');
  return existsSync(local) ? local : null;
}

describe('CP-SAT benchmark verification helpers', () => {
  it('accepts valid layouts and computes block or pixel objectives independently', () => {
    const pixelCase = normalizeCase(cases[0]);
    const pixels = verifyLayout(pixelCase, {
      width: 4,
      height: 5,
      placements: [
        { x: 0, y: 0, w: 3, h: 2 },
        { x: 0, y: 2, w: 2, h: 3 },
        { x: 2, y: 2, w: 2, h: 2 },
      ],
    });
    expect(pixels.valid).toBe(true);
    expect(pixels.objective).toBe(20);
    expect(pixels.pixels).toBe(20);

    const blockCase = normalizeCase(cases[1]);
    const blocks = verifyLayout(blockCase, {
      width: 6,
      height: 4,
      placements: [
        { x: 0, y: 0, w: 3, h: 3 },
        { x: 3, y: 0, w: 3, h: 2 },
        { x: 3, y: 2, w: 2, h: 2 },
        { x: 0, y: 3, w: 2, h: 1 },
      ],
    });
    expect(blocks.valid).toBe(true);
    expect(blocks.objective).toBe(6);
  });

  it('rejects overlaps, spacing changes, bounds violations and wrong reported sizes', () => {
    const spec = normalizeCase(cases[2]);
    const base = {
      width: 10,
      height: 10,
      placements: [
        { x: 0, y: 5, w: 5, h: 4 },
        { x: 5, y: 0, w: 4, h: 5 },
        { x: 5, y: 5, w: 4, h: 4 },
        { x: 0, y: 0, w: 5, h: 5 },
      ],
    };
    expect(verifyLayout(spec, base).valid).toBe(true);

    const overlap = structuredClone(base);
    overlap.placements[1].x = 4;
    expect(verifyLayout(spec, overlap)).toMatchObject({
      valid: false,
      errors: expect.arrayContaining([expect.stringContaining('overlap')]),
    });

    const wrongSpacing = structuredClone(base);
    wrongSpacing.placements[0].w = 4;
    expect(verifyLayout(spec, wrongSpacing)).toMatchObject({
      valid: false,
      errors: expect.arrayContaining([expect.stringContaining('dimensions')]),
    });

    const tooLarge = structuredClone(base);
    tooLarge.placements[0].x = 6;
    expect(verifyLayout(spec, tooLarge)).toMatchObject({
      valid: false,
      errors: expect.arrayContaining([expect.stringContaining('exceeds bin limits')]),
    });

    const wrongReported = { ...base, width: 9 };
    expect(verifyLayout(spec, wrongReported)).toMatchObject({
      valid: false,
      errors: expect.arrayContaining([expect.stringContaining('reported width')]),
    });
  });

  it('computes a necessary area lower bound and a maximal empty rectangle', () => {
    for (const raw of cases) {
      const spec = normalizeCase(raw);
      const lower = computeAreaLowerBound(spec);
      expect(lower.feasible).toBe(true);
      expect(lower.lowerBound).toBeLessThanOrEqual(raw.expectedObjective);
    }
    const single = normalizeCase({
      rectangles: [
        { width: 2, height: 2 },
        { width: 2, height: 2 },
      ],
      options: {
        maxWidth: 4,
        maxHeight: 4,
        padding: 0,
        border: 0,
        extrude: 0,
        blockWidth: 1,
        blockHeight: 1,
      },
    });
    const layout = {
      placements: [
        { x: 0, y: 0, w: 2, h: 2 },
        { x: 2, y: 2, w: 2, h: 2 },
      ],
    };
    expect(largestEmptyRectangle(single, layout)).toMatchObject({
      area: 4,
      width: 2,
      height: 2,
    });
  });

  it('exhaustively solves the synthetic fixtures and agrees with the known optima', () => {
    for (const raw of cases) {
      const spec = normalizeCase(raw);
      const result = bruteForceOptimal(spec);
      expect(result.feasible).toBe(true);
      expect(result.objective).toBe(raw.expectedObjective);
      expect(verifyLayout(spec, { placements: result.placements }).valid).toBe(true);
      expect(computeAreaLowerBound(spec).lowerBound).toBeLessThanOrEqual(result.objective);
    }
  });

  it('runs current SpriteCrate best/deep layouts with valid geometry on synthetic fixtures', () => {
    for (const raw of cases) {
      const spec = normalizeCase(raw);
      const best = runSpriteCrate(spec, 'best');
      const deep = runSpriteCrate(spec, 'deep');
      expect(best.valid).toBe(true);
      expect(deep.valid).toBe(true);
      expect(deep.objective).toBeLessThanOrEqual(best.objective);
      expect(
        verifyLayout(spec, { width: deep.width, height: deep.height, placements: deep.placements })
          .valid,
      ).toBe(true);
    }
  });
});

const python = resolvePython();
describe.skipIf(!python)('CP-SAT small-sample cross-validation', () => {
  it('matches exhaustive optima and returns independently verifiable layouts', () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'spritecrate-cpsat-test-'));
    try {
      const input = path.join(directory, 'input.json');
      const output = path.join(directory, 'output.json');
      writeFileSync(input, JSON.stringify({ cases }));
      const run = spawnSync(
        python!,
        [
          solveScript,
          '--input',
          input,
          '--output',
          output,
          '--time-limit',
          '2',
          '--seed',
          '0',
          '--quiet',
        ],
        { encoding: 'utf8' },
      );
      if (run.error) throw run.error;
      expect(run.status, run.stderr).toBe(0);
      const report = JSON.parse(readFileSync(output, 'utf8'));
      expect(report.cases).toHaveLength(cases.length);
      for (const [index, raw] of cases.entries()) {
        const spec = normalizeCase(raw);
        const solved = report.cases[index];
        expect(solved.status).toBe('optimal');
        expect(solved.proven).toBe(true);
        expect(solved.upper_bound).toBe(raw.expectedObjective);
        expect(solved.lower_bound).toBe(raw.expectedObjective);
        expect(solved.solution).toBeTruthy();
        const verification = verifyLayout(spec, {
          width: solved.solution.width,
          height: solved.solution.height,
          placements: solved.solution.placements,
        });
        expect(verification.valid).toBe(true);
        expect(verification.objective).toBe(raw.expectedObjective);
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
