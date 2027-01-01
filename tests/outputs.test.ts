import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, expect, it } from 'vitest';
import { pack, packToDirectory, type TextureOutput } from '@spritecrate/node';
import { png, sprite } from './helpers.js';

const run = promisify(execFile),
  cli = path.resolve('packages/cli/dist/index.js');
const dirs: string[] = [];
async function outputDir() {
  const dir = await mkdtemp(path.join(tmpdir(), 'spritecrate-outputs-'));
  dirs.push(dir);
  return dir;
}
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
async function sample() {
  return { inputs: [{ id: 'a', data: await png(sprite('a', 8, 6)) }], atlas: { name: 'ui.v1' } };
}

it.each([
  { outputs: [] },
  { outputs: null },
  { outputs: 'png' },
  { outputs: [true] },
  { outputs: [{}] },
  { outputs: ['bad'] },
  { outputs: ['jpg', 'jpeg'] },
  { outputs: ['png', { type: 'png' }] },
  {
    outputs: [
      { type: 'png', nameSuffix: '-A' },
      { type: 'png', nameSuffix: '-a' },
    ],
  },
  { outputs: [{ type: 'png', nameSuffix: '../x' }] },
  { outputs: [{ type: 'webp', filter: 'on' }] },
  { outputs: [{ type: 'png', quality: 'fast' }] },
  { outputs: [{ type: 'astc', only: true }] },
  { astc: true },
  { pngCompressionLevel: 9 },
  { pngFilter: 'on' },
  { atlas: { textureFormat: 'jpg' } },
])('rejects invalid or removed options before input loading %j', async (invalid) => {
  await expect(pack({ inputs: [], ...invalid } as never)).rejects.toMatchObject({
    code: 'INVALID_OPTIONS',
  });
});

it('shares a single layout between ordered texture variants and passes their names to custom exporters', async () => {
  const result = await pack({
    ...(await sample()),
    outputs: [
      'webp',
      'jpeg',
      { type: 'png', filter: 'off' },
      { type: 'png', nameSuffix: '-small', compressionLevel: 5 },
    ],
    format: (pages, name) => {
      expect(name).toBe('ui.v1');
      expect(pages[0]!.image).toBe('ui.v1.webp');
      return [
        {
          name: 'mapping.json',
          data: new TextEncoder().encode(JSON.stringify(pages.map((p) => p.textures))),
        },
      ];
    },
  });
  expect(result.files.map((f) => f.name)).toEqual([
    'ui.v1.webp',
    'ui.v1.jpg',
    'ui.v1.png',
    'ui.v1-small.png',
    'mapping.json',
  ]);
  expect(JSON.parse(Buffer.from(result.files[4]!.data).toString())[0]).toEqual(
    result.report.outputs[0]!.textures,
  );
  expect(result.report.outputs[0]!.textures[1]!.type).toBe('jpg');
});
it('rejects a custom descriptor that collides with a variant even by case', async () => {
  await expect(
    pack({
      ...(await sample()),
      outputs: ['png', 'webp'],
      format: () => [{ name: 'UI.v1.WEBP', data: new Uint8Array() }],
    }),
  ).rejects.toMatchObject({ code: 'INVALID_OPTIONS' });
});
it('detects collisions created by page numbering before encoding', async () => {
  const inputs = await Promise.all(
    Array.from({ length: 11 }, async (_, i) => ({
      id: String(i),
      data: await png(sprite('s', 2, 2, i + 1)),
    })),
  );
  await expect(
    pack({
      inputs,
      atlas: { maxWidth: 4, maxHeight: 4 },
      outputs: ['png', { type: 'png', nameSuffix: '0' }],
    }),
  ).rejects.toThrow('overlap across pages');
});
it('keeps multipage descriptor filenames stable with a suffixed primary texture', async () => {
  const inputs = await Promise.all(
    [1, 2].map(async (i) => ({ id: String(i), data: await png(sprite('s', 2, 2, i)) })),
  );
  const result = await pack({
    inputs,
    format: 'pixijs',
    atlas: { maxWidth: 4, maxHeight: 4 },
    outputs: [{ type: 'webp', nameSuffix: '-hd' }, 'png'],
  });
  expect(result.files.map((f) => f.name)).toEqual([
    'atlas-0-hd.webp',
    'atlas-1-hd.webp',
    'atlas-0.png',
    'atlas-1.png',
    'atlas-0.json',
    'atlas-1.json',
  ]);
  const meta = JSON.parse(Buffer.from(result.files[4]!.data).toString()).meta;
  expect(meta.image).toBe('atlas-0-hd.webp');
  expect(meta.related_multi_packs).toEqual(['atlas-1.json']);
});
it('normalizes options in cache keys, preserves output order and removes obsolete variants', async () => {
  const directory = await outputDir(),
    s = await sample();
  const build = (outputs: TextureOutput[]) =>
    packToDirectory({ ...s, outputs }, { directory, incremental: true });
  const first = await build(['png', 'jpeg']);
  const hit = await build([{ type: 'png', compressionLevel: 9, filter: 'auto' }, 'jpg']);
  expect(hit.report.cache).toBe('hit');
  expect(hit.report.outputs).toEqual(first.report.outputs);
  const second = await build(['jpeg', 'png']);
  expect(second.report.cache).toBe('miss');
  expect(JSON.parse(await readFile(path.join(directory, 'ui.v1.json'), 'utf8')).meta.image).toBe(
    'ui.v1.jpg',
  );
  await build(['jpeg']);
  expect(await readdir(directory)).not.toContain('ui.v1.png');
});
it('uses the final CLI selection and rejects unrelated encoding flags', async () => {
  const cwd = await outputDir();
  await writeFile(path.join(cwd, 'a.png'), (await sample()).inputs[0]!.data);
  await writeFile(
    path.join(cwd, 'config.json'),
    JSON.stringify({
      inputs: ['a.png'],
      outputs: [
        { type: 'png', filter: 'off' },
        { type: 'png', nameSuffix: '-light' },
      ],
    }),
  );
  const runPack = (...args: string[]) =>
    run(
      process.execPath,
      [cli, 'pack', '--config', 'config.json', '--json', '--dry-run', ...args],
      { cwd },
    );
  const variants = JSON.parse((await runPack('--png-level', '3')).stdout);
  expect(
    variants.report.outputs[0].textures.map(
      (t: { compressionLevel: number }) => t.compressionLevel,
    ),
  ).toEqual([3, 3]);
  const replaced = JSON.parse(
    (await runPack('--outputs', 'webp,png', '--png-filter', 'on')).stdout,
  );
  expect(replaced.files.map((f: { name: string }) => f.name)).toEqual([
    'atlas.webp',
    'atlas.png',
    'atlas.json',
  ]);
  expect(replaced.report.outputs[0].textures[1].filter).toBe('on');
  for (const args of [
    ['--outputs', 'png,'],
    ['--outputs', 'jpg', '--png-level', '1'],
    ['--astc-quality', 'fast'],
    ['--outputs', 'webp,webp'],
  ]) {
    await expect(runPack(...args)).rejects.toMatchObject({
      code: 2,
      stdout: expect.stringContaining('INVALID_OPTIONS'),
    });
  }
});
it.skipIf(!process.env.ASTCENC)(
  'handles two KTX variants with PNG last and retains per-texture settings on a hit',
  async () => {
    const directory = await outputDir();
    const request = {
      ...(await sample()),
      outputs: [
        { type: 'astc', blockSize: '4x4', flipY: true },
        { type: 'astc', blockSize: '6x6', nameSuffix: '-mobile', premultiply: true },
        'png',
      ] as const,
    };
    const options = { directory, incremental: true };
    const result = await packToDirectory(request, options);
    expect(result.files.map((f) => f.name)).toEqual([
      'ui.v1.ktx',
      'ui.v1-mobile.ktx',
      'ui.v1.png',
      'ui.v1.json',
    ]);
    expect(JSON.parse(Buffer.from(result.files[3]!.data).toString()).meta.image).toBe('ui.v1.ktx');
    expect(result.report.astc!.map((t) => t.source)).toEqual(['ui.v1.png', 'ui.v1.png']);
    expect(result.report.outputs[0]!.textures[1]).toMatchObject({
      file: 'ui.v1-mobile.ktx',
      premultiply: true,
      blockSize: '6x6',
    });
    const hit = await packToDirectory(request, options);
    expect(hit.report.cache).toBe('hit');
    expect(hit.report.astc).toEqual(result.report.astc);
    expect(hit.report.outputs).toEqual(result.report.outputs);
  },
);

it.each([
  { type: 'astc', container: 'ktx2' },
  { type: 'png', container: 'ktx' },
  { type: 'png', filename: '../{page}.{ext}' },
  { type: 'png', filename: 'file.png' },
  { type: 'png', filename: '{page}-{page}.png' },
  { type: 'png', filename: '{page}-{blockSize}.png' },
  { type: 'astc', filename: '{page}.png' },
  { type: 'png', filename: '{page}.png', nameSuffix: '-a' },
])('rejects invalid texture container or filename %j', async (output) => {
  await expect(pack({ inputs: [], outputs: [output as TextureOutput] })).rejects.toMatchObject({
    code: 'INVALID_OPTIONS',
  });
});
it('expands names per logical page and keeps the descriptor stem', async () => {
  const result = await pack({
    ...(await sample()),
    outputs: [{ type: 'png', filename: 'x-{page}-{type}.{ext}' }],
  });
  expect(result.files.map((f) => f.name)).toEqual(['x-ui.v1-png.png', 'ui.v1.json']);
  expect(JSON.parse(Buffer.from(result.files[1]!.data).toString()).meta.image).toBe(
    'x-ui.v1-png.png',
  );
});
it.skipIf(!process.env.ASTCENC)('expands ASTC block names and KTX sidecars', async () => {
  const result = await pack({
    ...(await sample()),
    outputs: [
      'png',
      { type: 'astc', container: 'ktx', filename: '{page}.png.{type}.{ext}' },
      { type: 'astc', blockSize: '6x6', filename: '{page}-{blockSize}.{ext}' },
    ],
  });
  expect(result.files.map((f) => f.name)).toEqual([
    'ui.v1.png',
    'ui.v1.png.astc.ktx',
    'ui.v1-6x6.ktx',
    'ui.v1.json',
  ]);
  expect(result.report.astc!.every((row) => row.container === 'ktx')).toBe(true);
});
