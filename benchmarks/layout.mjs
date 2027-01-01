// Compile core with tsc to benchmark the internal planner without publishing it.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { planLayout } from '../.cache/layout/layout.js';
import { resolveOptions } from '../.cache/layout/options.js';

function fixtures() {
  let seed = 71;
  const random = (n) => (seed = (seed * 16807) % 2147483647) % n;
  return Array.from({ length: 16 }, (_, i) => ({
    rectangles: Array.from({ length: i * 2 + 1 }, () => ({
      width: 1 + random(28),
      height: 1 + random(30),
    })),
    options: {
      maxWidth: i % 3 === 0 ? 44 : 150,
      maxHeight: i % 3 === 0 ? 48 : 170,
      rotate: i % 2 === 0,
      extrude: i % 3,
      padding: i % 5,
      border: i % 2,
      blockWidth: 4 + (i % 4),
      blockHeight: 4 + (i % 3),
    },
  }));
}

const cases = process.argv[2]
  ? JSON.parse(readFileSync(process.argv[2], 'utf8')).cases
  : fixtures();
const results = [];
for (const packMode of ['fast', 'best', 'deep']) {
  const inputs = cases.map(
    ({ rectangles, options: { blockWidth = 1, blockHeight = 1, ...settings } }) => ({
      rectangles,
      options: resolveOptions({
        ...settings,
        packMode,
        blockAlignment: { width: blockWidth, height: blockHeight },
      }),
    }),
  );
  const durations = [];
  let digest;
  for (let i = 0; i < 4; i++) {
    const start = performance.now();
    const plans = inputs.map(({ rectangles, options }) => planLayout(rectangles, options));
    if (i) durations.push(performance.now() - start);
    const hash = createHash('sha256');
    for (const [j, pages] of plans.entries()) {
      const {
        rectangles,
        options: { blockAlignment },
      } = inputs[j];
      const indices = new Map(rectangles.map((item, k) => [item, k]));
      hash.update(
        JSON.stringify(
          pages.map(({ width, height, placed }) => [
            width,
            height,
            Math.ceil(width / blockAlignment.width) * Math.ceil(height / blockAlignment.height),
            placed.map(({ item, placement }) => [indices.get(item), placement]),
          ]),
        ),
      );
    }
    const current = hash.digest('hex');
    if (i) assert.equal(current, digest);
    digest = current;
  }
  results.push({
    packMode,
    cases: cases.length,
    medianMs: durations.sort((a, b) => a - b)[1],
    digest,
  });
}
console.log(JSON.stringify(results, null, 2));
