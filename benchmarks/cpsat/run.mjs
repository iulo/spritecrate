#!/usr/bin/env node
// Offline CP-SAT single-page packing benchmark runner.
// It runs the current SpriteCrate best/deep layouts, asks the Python CP-SAT
// solver for bounds/solutions using the valid deep layout as hint, and
// independently verifies every reported layout.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  computeAreaLowerBound,
  largestEmptyRectangle,
  normalizeCase,
  summarizeLayout,
  verifyLayout,
} from './common.mjs';
import { runSpriteCrate } from './spritecrate.mjs';

function parseArgs(argv) {
  const args = {
    input: null,
    output: null,
    python: process.env.SPRITECRATE_CPSAT_PYTHON ?? 'python3',
    timeLimit: 3.0,
    seed: 0,
    quiet: false,
  };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--input') args.input = argv[++index];
    else if (arg === '--output') args.output = argv[++index];
    else if (arg === '--python') args.python = argv[++index];
    else if (arg === '--time-limit') args.timeLimit = Number(argv[++index]);
    else if (arg === '--seed') args.seed = Number(argv[++index]);
    else if (arg === '--quiet') args.quiet = true;
    else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: node benchmarks/cpsat/run.mjs --input cases.json [--output report.json] [--python path] [--time-limit 3] [--seed 0] [--quiet]',
      );
      process.exit(0);
    } else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!args.input) throw new Error('--input is required');
  if (!Number.isFinite(args.timeLimit) || args.timeLimit <= 0)
    throw new Error('--time-limit must be a positive number');
  if (!Number.isSafeInteger(args.seed)) throw new Error('--seed must be an integer');
  return args;
}

function solverCase(spec, deep) {
  const options = spec.options;
  return {
    id: spec.id,
    rectangles: spec.rectangles,
    options: {
      maxWidth: options.maxWidth,
      maxHeight: options.maxHeight,
      padding: options.padding,
      border: options.border,
      extrude: options.extrude,
      blockWidth: options.blockWidth,
      blockHeight: options.blockHeight,
    },
    metric: spec.metric,
    hint:
      deep && deep.valid
        ? { width: deep.width, height: deep.height, placements: deep.placements }
        : null,
  };
}

function bestLayout(candidates) {
  const valid = candidates.filter((candidate) => candidate && candidate.valid);
  if (!valid.length) return null;
  valid.sort(
    (a, b) =>
      a.objective - b.objective ||
      a.width * a.height - b.width * b.height ||
      (a.source === 'solver' ? -1 : 1),
  );
  return valid[0];
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const payload = JSON.parse(fs.readFileSync(args.input, 'utf8'));
  const rawCases = Array.isArray(payload) ? payload : payload.cases;
  if (!Array.isArray(rawCases) || rawCases.length === 0)
    throw new Error('Input must contain a non-empty cases array');
  const specs = rawCases.map((rawCase) => normalizeCase(rawCase));
  const sprites = specs.map((spec) => ({
    spec,
    best: runSpriteCrate(spec, 'best'),
    deep: runSpriteCrate(spec, 'deep'),
  }));
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spritecrate-cpsat-'));
  const solverInput = path.join(tempDir, 'input.json');
  const solverOutput = path.join(tempDir, 'output.json');
  const scriptPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'solve.py');
  try {
    fs.writeFileSync(
      solverInput,
      JSON.stringify(
        {
          cases: sprites.map(({ spec, deep }) => solverCase(spec, deep)),
        },
        null,
        2,
      ),
    );
    const pythonArgs = [
      scriptPath,
      '--input',
      solverInput,
      '--output',
      solverOutput,
      '--time-limit',
      String(args.timeLimit),
      '--seed',
      String(args.seed),
    ];
    if (args.quiet) pythonArgs.push('--quiet');
    const run = spawnSync(args.python, pythonArgs, {
      stdio: args.quiet ? ['ignore', 'pipe', 'pipe'] : ['ignore', 'inherit', 'inherit'],
      encoding: 'utf8',
    });
    if (run.error) throw run.error;
    if (run.status !== 0)
      throw new Error(`CP-SAT solver failed with exit code ${run.status}: ${run.stderr ?? ''}`);
    const solved = JSON.parse(fs.readFileSync(solverOutput, 'utf8'));
    if (!Array.isArray(solved.cases) || solved.cases.length !== specs.length)
      throw new Error('Solver output case count mismatch');
    const cases = sprites.map(({ spec, best, deep }, index) => {
      const solver = solved.cases[index];
      if (solver.id !== spec.id) throw new Error(`Solver case id mismatch at index ${index}`);
      const areaBound = computeAreaLowerBound(spec);
      const bestVerification = best.valid
        ? verifyLayout(spec, {
            width: best.width,
            height: best.height,
            placements: best.placements,
          })
        : { valid: false, errors: [best.error ?? 'best layout invalid'] };
      const deepVerification = deep.valid
        ? verifyLayout(spec, {
            width: deep.width,
            height: deep.height,
            placements: deep.placements,
          })
        : { valid: false, errors: [deep.error ?? 'deep layout invalid'] };
      const solverSolution = solver.solution;
      const solverVerification = solverSolution
        ? verifyLayout(spec, {
            width: solverSolution.width,
            height: solverSolution.height,
            placements: solverSolution.placements,
          })
        : { valid: false, errors: ['solver returned no solution'] };
      const candidates = [];
      if (deepVerification.valid)
        candidates.push({
          source: 'deep-hint',
          valid: true,
          width: deep.width,
          height: deep.height,
          objective: deepVerification.objective,
          placements: deep.placements,
        });
      if (solverVerification.valid)
        candidates.push({
          source: 'solver',
          valid: true,
          width: solverVerification.width,
          height: solverVerification.height,
          objective: solverVerification.objective,
          placements: solverSolution.placements,
        });
      if (!deepVerification.valid && bestVerification.valid)
        candidates.push({
          source: 'best-fallback',
          valid: true,
          width: best.width,
          height: best.height,
          objective: bestVerification.objective,
          placements: best.placements,
        });
      const chosen = bestLayout(candidates);
      let status = solver.status;
      let error = solver.error ?? null;
      let proven = Boolean(solver.proven);
      let upperBound = chosen ? chosen.objective : null;
      let lowerBound = areaBound.lowerBound;
      if (solver.lower_bound !== null && solver.lower_bound !== undefined)
        lowerBound =
          lowerBound === null ? solver.lower_bound : Math.max(lowerBound, solver.lower_bound);
      if (status === 'optimal') {
        if (!solverVerification.valid) {
          status = 'error';
          error = `optimal solver layout failed verification: ${solverVerification.errors.join('; ')}`;
          proven = false;
        } else if (solverVerification.objective !== solver.upper_bound) {
          status = 'error';
          error = `solver upper ${solver.upper_bound} != verified ${solverVerification.objective}`;
          proven = false;
        } else if (
          deepVerification.valid &&
          deepVerification.objective < solverVerification.objective
        ) {
          status = 'error';
          error = 'deep hint objective is better than claimed optimal objective';
          proven = false;
        } else {
          upperBound = solverVerification.objective;
          lowerBound = upperBound;
        }
      } else if (status === 'infeasible' || status === 'error' || status === 'unknown') {
        proven = false;
        if (status === 'infeasible' && !chosen) {
          upperBound = null;
          lowerBound = null;
        }
      } else {
        proven = false;
        if (!chosen) {
          status = 'unknown';
        } else if (solver.solver_objective === null || solver.solver_objective === undefined) {
          status = 'timeout';
        } else {
          status = 'feasible';
        }
      }
      if (upperBound !== null && lowerBound !== null && lowerBound > upperBound) {
        lowerBound = upperBound;
        if (!error) error = 'clamped lower bound to valid incumbent upper bound';
      }
      const emptyRect = chosen ? largestEmptyRectangle(spec, chosen) : null;
      const deepObjective = deepVerification.valid ? deepVerification.objective : null;
      const bestObjective = bestVerification.valid ? bestVerification.objective : null;
      return {
        id: spec.id,
        status,
        proven,
        solverStatus: solver.solver_status,
        metric: spec.metric,
        blockWidth: spec.options.blockWidth,
        blockHeight: spec.options.blockHeight,
        rectangleCount: spec.rectangles.length,
        maxWidth: spec.options.maxWidth,
        maxHeight: spec.options.maxHeight,
        padding: spec.options.padding,
        border: spec.options.border,
        extrude: spec.options.extrude,
        width: chosen ? chosen.width : null,
        height: chosen ? chosen.height : null,
        objective: chosen ? chosen.objective : null,
        upperBound,
        lowerBound,
        gap: upperBound !== null && lowerBound !== null ? upperBound - lowerBound : null,
        areaLowerBound: areaBound.lowerBound,
        solverBound: solver.solver_bound,
        solverBoundRaw: solver.solver_bound_raw,
        deepObjective,
        bestObjective,
        netSavingsVsDeep:
          deepObjective !== null && upperBound !== null ? deepObjective - upperBound : null,
        netSavingsVsBest:
          bestObjective !== null && upperBound !== null ? bestObjective - upperBound : null,
        largestEmptyRect: emptyRect,
        solutionSource: chosen ? chosen.source : null,
        solution: chosen
          ? {
              width: chosen.width,
              height: chosen.height,
              placements: chosen.placements,
            }
          : null,
        hintObjective: solver.hint_objective ?? null,
        hintValid: solver.hint_valid ?? null,
        solverObjective: solver.solver_objective ?? null,
        timings: {
          bestMs: best.elapsedMs,
          deepMs: deep.elapsedMs,
          solverSolveMs: (solver.solve_time ?? 0) * 1000,
          solverWallMs: (solver.wall_time ?? 0) * 1000,
        },
        verification: {
          best: {
            valid: bestVerification.valid,
            errors: bestVerification.errors ?? [],
          },
          deep: {
            valid: deepVerification.valid,
            errors: deepVerification.errors ?? [],
          },
          solver: {
            valid: solverVerification.valid,
            errors: solverVerification.errors ?? [],
          },
        },
        error,
      };
    });
    const summary = summarize(cases);
    const report = {
      meta: {
        tool: 'spritecrate-cpsat-benchmark',
        node: process.version,
        solver: solved.meta,
        timeLimitSeconds: args.timeLimit,
        seed: args.seed,
        workers: 1,
      },
      summary,
      cases,
    };
    if (args.output) {
      fs.writeFileSync(args.output, `${JSON.stringify(report, null, 2)}\n`);
      console.log(JSON.stringify({ output: args.output, summary }, null, 2));
    } else {
      console.log(JSON.stringify(report, null, 2));
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

function summarize(cases) {
  const summary = {
    total: cases.length,
    statusCounts: {},
    provenCount: 0,
    totalBestBlocks: 0,
    totalDeepBlocks: 0,
    totalUpperBlocks: 0,
    totalNetSavingsBlocks: 0,
    totalBestPixels: 0,
    totalDeepPixels: 0,
    totalUpperPixels: 0,
    totalNetSavingsPixels: 0,
    totalBestBytes: 0,
    totalDeepBytes: 0,
    totalUpperBytes: 0,
    totalNetSavingsBytes: 0,
    totalTimingsMs: { bestMs: 0, deepMs: 0, solverSolveMs: 0, solverWallMs: 0 },
    pagesWithSavingsVsDeep: 0,
  };
  for (const item of cases) {
    summary.statusCounts[item.status] = (summary.statusCounts[item.status] ?? 0) + 1;
    if (item.proven) summary.provenCount++;
    if (item.netSavingsVsDeep !== null && item.netSavingsVsDeep > 0)
      summary.pagesWithSavingsVsDeep++;
    if (item.metric === 'blocks') {
      summary.totalBestBlocks += item.bestObjective ?? 0;
      summary.totalDeepBlocks += item.deepObjective ?? 0;
      summary.totalUpperBlocks += item.upperBound ?? 0;
      summary.totalNetSavingsBlocks += item.netSavingsVsDeep ?? 0;
      summary.totalBestBytes += (item.bestObjective ?? 0) * 16;
      summary.totalDeepBytes += (item.deepObjective ?? 0) * 16;
      summary.totalUpperBytes += (item.upperBound ?? 0) * 16;
      summary.totalNetSavingsBytes += (item.netSavingsVsDeep ?? 0) * 16;
    } else {
      summary.totalBestPixels += item.bestObjective ?? 0;
      summary.totalDeepPixels += item.deepObjective ?? 0;
      summary.totalUpperPixels += item.upperBound ?? 0;
      summary.totalNetSavingsPixels += item.netSavingsVsDeep ?? 0;
      summary.totalBestBytes += (item.bestObjective ?? 0) * 4;
      summary.totalDeepBytes += (item.deepObjective ?? 0) * 4;
      summary.totalUpperBytes += (item.upperBound ?? 0) * 4;
      summary.totalNetSavingsBytes += (item.netSavingsVsDeep ?? 0) * 4;
    }
    for (const key of Object.keys(summary.totalTimingsMs))
      summary.totalTimingsMs[key] += item.timings[key] ?? 0;
  }
  return summary;
}

main();
