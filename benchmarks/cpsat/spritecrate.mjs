// Loads the current built SpriteCrate core and runs its layout planner without
// touching pixel buffers. The benchmark only needs integer rectangle geometry.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { normalizeCase, verifyLayout } from './common.mjs';

const distPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../packages/core/dist/index.js',
);
const source = fs.readFileSync(distPath, 'utf8');
if (!/\bfunction planLayout\b/.test(source))
  throw new Error(`Built core at ${distPath} does not expose planLayout internally`);
const core = await import(
  `data:text/javascript;base64,${Buffer.from(`${source}\nexport { planLayout };\n`).toString('base64')}`
);

export function runSpriteCrate(specInput, packMode) {
  const spec = specInput.derived ? specInput : normalizeCase(specInput);
  const options = core.resolveOptions({
    maxWidth: spec.options.maxWidth,
    maxHeight: spec.options.maxHeight,
    padding: spec.options.padding,
    border: spec.options.border,
    extrude: spec.options.extrude,
    rotate: false,
    trim: false,
    deduplicate: false,
    fixedSize: false,
    powerOfTwo: false,
    square: false,
    packMode,
    blockAlignment: {
      width: spec.options.blockWidth,
      height: spec.options.blockHeight,
    },
  });
  const items = spec.rectangles.map((rectangle, index) => ({
    width: rectangle.width,
    height: rectangle.height,
    aliases: [{ id: `rect-${index}` }],
  }));
  const started = performance.now();
  let pages;
  try {
    pages = core.planLayout(items, options);
  } catch (error) {
    return {
      packMode,
      valid: false,
      error: error instanceof Error ? error.message : String(error),
      elapsedMs: performance.now() - started,
    };
  }
  const elapsedMs = performance.now() - started;
  if (pages.length !== 1)
    return {
      packMode,
      valid: false,
      pageCount: pages.length,
      elapsedMs,
      error: `expected one page, got ${pages.length}`,
    };
  const page = pages[0];
  const placements = new Array(spec.rectangles.length);
  for (const { item, placement } of page.placed) {
    const index = Number(item.aliases[0].id.slice(5));
    placements[index] = {
      x: placement.x,
      y: placement.y,
      w: placement.w,
      h: placement.h,
    };
  }
  const layout = { width: page.width, height: page.height, placements };
  const verification = verifyLayout(spec, layout);
  return {
    packMode,
    valid: verification.valid,
    pageCount: 1,
    width: page.width,
    height: page.height,
    placements,
    objective: verification.objective,
    pixels: verification.pixels,
    errors: verification.errors,
    elapsedMs,
  };
}
