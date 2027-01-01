import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pack, VERSION } from '@spritecrate/core';
import ftp from 'free-tex-packer-core';
import { MaxRectsPacker, PACKING_LOGIC } from 'maxrects-packer';
import sharp from 'sharp';
import { figure } from './figure.mjs';

const fixture = JSON.parse(
  readFileSync(new URL('../../tests/fixtures/animation-rectangles.json', import.meta.url)),
);
const versions = JSON.parse(readFileSync(new URL('package.json', import.meta.url))).dependencies;
const require = createRequire(import.meta.url);
for (const peer of ['free-tex-packer-core', 'maxrects-packer'])
  assert.equal(require(peer + '/package.json').version, versions[peer]);
assert.equal(VERSION, versions['@spritecrate/core']);
assert.equal(sharp.versions.sharp, versions.sharp);

// The public fixture already records which animation frames have identical pixels.
const cases = fixture.map(({ name, rectangles }) => {
  const shapes = new Map();
  for (const [w, h, alias] of rectangles) {
    if (shapes.has(alias)) assert.deepEqual(shapes.get(alias), [w, h]);
    else shapes.set(alias, [w, h]);
  }
  return {
    name,
    group: 'animation',
    limit: 1536,
    inputCount: rectangles.length,
    shapes: [...shapes.values()],
  };
});
for (const group of ['icons', 'panels', 'strips', 'mixed']) {
  for (const seed of [1, 2, 3, 4]) {
    let state = seed;
    const pick = (n) => (state = (state * 16807) % 2147483647) % n;
    const side = () => [16, 24, 32, 48, 64, 96][pick(6)];
    const inputCount = group === 'panels' ? 32 : 80;
    const shapes = Array.from({ length: inputCount }, () => {
      if (group === 'icons') {
        const size = side();
        return [size, size];
      }
      if (group === 'panels') return [100 + pick(160), 48 + pick(120)];
      if (group === 'strips') {
        const size = [80 + pick(150), 12 + pick(22)];
        return pick(2) ? size : size.reverse();
      }
      return [12 + pick(100), 12 + pick(100)];
    });
    cases.push({ name: group + '-' + seed, group, inputCount, shapes, limit: 512 });
  }
}

// Put 1 px of extrusion and 1 px of blank margin on each side before packing.
// Every engine now packs exactly the same physical rectangles with zero extra gap.
function tile([w, h], i) {
  const width = w + 4,
    height = h + 4;
  const pixels = Buffer.alloc(width * height * 4);
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++) {
      const dx = Math.max(0, Math.min(x - 2, w - 1)),
        dy = Math.max(0, Math.min(y - 2, h - 1));
      const offset = 4 * (y * width + x);
      pixels[offset] = (i * 37 + dx) % 256;
      pixels[offset + 1] = (i * 61 + dy) % 256;
      pixels[offset + 2] = (i * 13 + ((dx ^ dy) >> 3)) % 256;
      pixels[offset + 3] = 255;
    }
  return { id: String(i).padStart(3, '0') + '.png', width, height, pixels };
}

function spritecrate(sprites, limit) {
  return pack({
    sprites,
    options: {
      maxWidth: limit,
      maxHeight: limit,
      trim: false,
      deduplicate: false,
      rotate: false,
      extrude: 0,
      padding: 0,
    },
  }).pages.map(({ width, height, frames }) => ({
    width,
    height,
    rects: frames.map(({ id, frame, rotated }) => {
      assert(!rotated);
      return { id, ...frame };
    }),
  }));
}

async function freeTex(sprites, limit) {
  const images = await Promise.all(
    sprites.map(async ({ id, width, height, pixels }) => ({
      path: id,
      contents: await sharp(pixels, { raw: { width, height, channels: 4 } })
        .png({ compressionLevel: 1 })
        .toBuffer(),
    })),
  );
  const files = await ftp.packAsync(images, {
    width: limit,
    height: limit,
    allowTrim: false,
    detectIdentical: false,
    allowRotation: false,
    padding: 0,
    extrude: 0,
    powerOfTwo: false,
    fixedSize: false,
    packer: 'OptimalPacker',
    exporter: 'JsonHash',
  });
  const pages = [];
  for (const file of files.filter((f) => f.name.endsWith('.json'))) {
    const { frames, meta } = JSON.parse(file.buffer);
    const { width, height } = await sharp(
      files.find((f) => f.name === meta.image).buffer,
    ).metadata();
    assert.deepEqual(meta.size, { w: width, h: height });
    pages.push({
      width,
      height,
      rects: Object.entries(frames).map(([id, { frame, rotated }]) => {
        assert(!rotated);
        return { id, ...frame };
      }),
    });
  }
  return pages;
}

function maxRects(sprites, limit, logic) {
  const packer = new MaxRectsPacker(limit, limit, 0, {
    smart: true,
    pot: false,
    square: false,
    allowRotation: false,
    border: 0,
    logic: PACKING_LOGIC[logic],
  });
  packer.addArray(sprites.map(({ id, width, height }) => ({ id, width, height })));
  return packer.bins.map(({ width, height, rects }) => ({
    width,
    height,
    rects: rects.map((r) => {
      assert(!r.rot && !r.oversized);
      return { id: r.id, x: r.x, y: r.y, w: r.width, h: r.height };
    }),
  }));
}

function validate(pages, sprites, limit) {
  const expected = new Map(sprites.map((s) => [s.id, s]));
  for (const { width, height, rects } of pages) {
    assert(rects.length > 0 && width <= limit && height <= limit);
    for (const [i, r] of rects.entries()) {
      const s = expected.get(r.id);
      assert(s && expected.delete(r.id), 'Missing or repeated rectangle ' + r.id);
      assert.equal(r.w, s.width);
      assert.equal(r.h, s.height);
      assert(Number.isInteger(r.x) && r.x >= 0 && r.x + r.w <= width);
      assert(Number.isInteger(r.y) && r.y >= 0 && r.y + r.h <= height);
      for (const b of rects.slice(0, i))
        assert(
          r.x + r.w <= b.x || b.x + b.w <= r.x || r.y + r.h <= b.y || b.y + b.h <= r.y,
          'overlap',
        );
    }
  }
  assert.equal(expected.size, 0, 'dropped rectangles');
}

const sum = (xs, fn) => xs.reduce((n, x) => n + fn(x), 0);
const area = (pages) => sum(pages, (p) => p.width * p.height);
async function measure(pages, sprites) {
  const frames = new Map(sprites.map((s) => [s.id, s]));
  let png = 0;
  for (const { width, height, rects } of pages) {
    const pixels = Buffer.alloc(width * height * 4);
    for (const { id, x, y, w, h } of rects) {
      const source = frames.get(id).pixels;
      for (let i = 0; i < h; i++)
        source.copy(pixels, 4 * ((y + i) * width + x), 4 * i * w, 4 * (i + 1) * w);
    }
    // Common compositor and codec isolate the effect of layout.
    png += (
      await sharp(pixels, { raw: { width, height, channels: 4 } })
        .png({ compressionLevel: 6, adaptiveFiltering: true })
        .toBuffer()
    ).length;
  }
  return {
    sizes: pages.map((p) => [p.width, p.height]),
    pages: pages.length,
    pixels: area(pages),
    astc6: sum(pages, (p) => 16 * Math.ceil(p.width / 6) * Math.ceil(p.height / 6)),
    png,
  };
}

const results = [];
let illustration;
const methods = ['MAX_EDGE', 'MAX_AREA', 'FILL_WIDTH'];
for (const { name, group, limit, inputCount, shapes } of cases) {
  const sprites = shapes.map(tile);
  const layouts = {
    spritecrate: spritecrate(sprites, limit),
    freeTex: await freeTex(sprites, limit),
  };
  const candidates = methods.map((method) => ({ method, pages: maxRects(sprites, limit, method) }));
  for (const c of candidates) validate(c.pages, sprites, limit);
  candidates.sort((a, b) => a.pages.length - b.pages.length || area(a.pages) - area(b.pages));
  layouts.maxRects = candidates[0].pages;
  const metrics = {};
  for (const [engine, pages] of Object.entries(layouts)) {
    validate(pages, sprites, limit);
    metrics[engine] = await measure(pages, sprites);
  }
  if (name === 'animation-2') illustration = figure(layouts);
  const maxRectsTrials = candidates.map(({ method, pages }) => ({
    method,
    pages: pages.length,
    pixels: area(pages),
  }));
  results.push({
    name,
    group,
    limit,
    inputCount,
    unique: sprites.length,
    used: sum(sprites, (s) => s.width * s.height),
    maxRectsTrials,
    metrics,
  });
  console.error(
    name,
    Object.values(metrics)
      .map((m) => m.pages + '/' + m.pixels)
      .join('  '),
  );
}
const engines = ['spritecrate', 'freeTex', 'maxRects'];
function summarize(subset) {
  const stats = {};
  for (const key of engines) {
    stats[key] = Object.fromEntries(
      ['pages', 'pixels', 'astc6', 'png'].map((metric) => [
        metric,
        sum(subset, (c) => c.metrics[key][metric]),
      ]),
    );
    if (key !== 'spritecrate') {
      const diffs = subset.map((c) => c.metrics[key].pixels - c.metrics.spritecrate.pixels);
      stats[key].smaller = diffs.filter((d) => d > 0).length;
      stats[key].equal = diffs.filter((d) => d === 0).length;
      stats[key].larger = diffs.filter((d) => d < 0).length;
    }
  }
  return {
    sets: subset.length,
    inputCount: sum(subset, (c) => c.inputCount),
    unique: sum(subset, (c) => c.unique),
    used: sum(subset, (c) => c.used),
    stats,
  };
}
const summary = Object.fromEntries(
  ['all', 'animation', 'icons', 'panels', 'strips', 'mixed'].map((key) => [
    key,
    summarize(results.filter((c) => key === 'all' || c.group === key)),
  ]),
);
const report = { versions, summary, results };
const reportUrl = new URL('results.json', import.meta.url);
const figureUrl = new URL('../../docs/assets/layout-comparison.svg', import.meta.url);
if (process.argv.includes('--write')) {
  writeFileSync(reportUrl, JSON.stringify(report, null, 2) + '\n');
  writeFileSync(figureUrl, illustration);
} else if (process.argv.includes('--check')) {
  assert.deepEqual(report, JSON.parse(readFileSync(reportUrl, 'utf8')));
  assert.equal(illustration, readFileSync(figureUrl, 'utf8'));
} else console.log(JSON.stringify(report, null, 2));
