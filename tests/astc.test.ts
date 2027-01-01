import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ASTC_BLOCKS,
  ASTC_QUALITIES,
  encodeAstc,
  pack,
  packToDirectory,
  packBatch,
  type TextureOutput,
} from '@spritecrate/node';
import { png, sprite } from './helpers.js';

const cli = path.resolve('packages/cli/dist/index.js');
const run = promisify(execFile);
const dirs: string[] = [];
async function directory() {
  const dir = await mkdtemp(path.join(tmpdir(), 'spritecrate astc test '));
  dirs.push(dir);
  return dir;
}
afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
async function fixture() {
  const s = sprite('icon.png', 19, 13);
  for (let p = 0; p < s.pixels.length; p++) s.pixels[p] = (p * 131 + p * p * 17 + (p >> 3)) & 255;
  return { id: s.id, data: await png(s) };
}
const hash = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

it('keeps default builds independent of astcenc and rejects missing encoders explicitly', async () => {
  vi.stubEnv('ASTCENC', path.join(await directory(), 'absent'));
  const inputs = [await fixture()];
  const plain = await pack({ inputs });
  expect(plain.files.map((f) => f.name)).toEqual(['atlas.png', 'atlas.json']);
  expect(plain.report.astc).toBeUndefined();
  await expect(pack({ inputs, outputs: ['png', 'astc'] })).rejects.toMatchObject({
    code: 'ASTC_FAILED',
    message: expect.stringContaining('ASTCENC'),
  });
});
it.each([
  null,
  'invalid',
  [],
  { only: 1 },
  { flipY: 1 },
  { premultiply: 'no' },
  { blockSize: '2x2' },
  { quality: 'best' },
  { colorSpace: 'hdr' },
  { minimumPsnr: -1 },
  { minimumPsnr: NaN },
  { encoder: 'untrusted' },
])('rejects invalid settings before file IO %j', async (value) => {
  await expect(
    pack({
      inputs: [],
      outputs: [
        (value && typeof value === 'object' && !Array.isArray(value)
          ? { type: 'astc', ...value }
          : value) as TextureOutput,
      ],
    }),
  ).rejects.toMatchObject({
    code: 'INVALID_OPTIONS',
  });
});
it('rejects incompatible output combinations', async () => {
  for (const request of [
    { atlas: { textureFormat: 'jpg' as const } },
    { pngFilter: 'auto' as const },
    { pngCompressionLevel: 0 },
    { format: 'css' as const },
  ]) {
    await expect(pack({ inputs: [], outputs: ['astc'], ...request })).rejects.toMatchObject({
      code: 'INVALID_OPTIONS',
    });
  }
});
it('synchronizes schema enums and rejects an executable in project JSON', async () => {
  const schema = JSON.parse(await readFile('packages/cli/config.schema.json', 'utf8'));
  const options = schema.properties.outputs.items.oneOf.find(
    (o: { properties?: { type: { const?: string } } }) => o.properties?.type.const === 'astc',
  ).properties;
  expect(options.blockSize.enum).toEqual(ASTC_BLOCKS);
  expect(options.quality.enum).toEqual(ASTC_QUALITIES);
  const cwd = await directory();
  await writeFile(
    path.join(cwd, 'bad.json'),
    JSON.stringify({ outputs: [{ type: 'astc', encoder: 'arbitrary' }] }),
  );
  for (const args of [
    ['pack', '--config', 'bad.json'],
    ['split', 'a.png', '--outputs', 'astc'],
    ['pack', '--astc-only', '--astc'],
    ['pack', '--outputs', 'astc', '--astc-min-psnr', ' '],
    ['pack', '--outputs', 'astc', '--astc-block', '9x9'],
  ]) {
    await expect(run(process.execPath, [cli, ...args, '--json'], { cwd })).rejects.toMatchObject({
      code: 2,
      stdout: expect.stringContaining('INVALID_OPTIONS'),
    });
  }
});

describe.skipIf(!process.env.ASTCENC)('Arm astcenc end-to-end', () => {
  it('covers every 2D block size and both KTX color profiles', async () => {
    const s = await fixture();
    for (const [i, blockSize] of ASTC_BLOCKS.entries()) {
      for (const colorSpace of ['linear', 'srgb'] as const) {
        const { file, report } = await encodeAstc(
          { name: s.id, data: s.data },
          { blockSize, colorSpace, quality: 'fastest' },
        );
        const bytes = Buffer.from(file.data);
        const [w, h] = blockSize.split('x').map(Number);
        expect(bytes.readUInt32LE(28)).toBe((colorSpace === 'srgb' ? 0x93d0 : 0x93b0) + i);
        expect(bytes.length).toBe(68 + Math.ceil(19 / w!) * Math.ceil(13 / h!) * 16);
        expect(report).toMatchObject({
          source: s.id,
          sourceKind: 'image',
          sourceSha256: hash(s.data),
          ktxSha256: hash(file.data),
          width: 19,
          height: 13,
        });
      }
    }
  });
  it('keeps PNG and JSON unchanged and matches standalone encoding after post-processing', async () => {
    const inputs = [await fixture()];
    const settings = { blockSize: '5x5', premultiply: true, flipY: true, quality: 'fast' } as const;
    const [plain, both, only] = await packBatch([
      { inputs },
      { inputs, outputs: ['png', { type: 'astc', nameSuffix: '.png.astc', ...settings }] },
      { inputs, outputs: [{ type: 'astc', ...settings }], profile: true },
    ]);
    expect(both!.files.map((f) => f.name)).toEqual([
      'atlas.png',
      'atlas.png.astc.ktx',
      'atlas.json',
    ]);
    expect([both!.files[0], both!.files[2]]).toEqual(plain!.files);
    const encoded = await encodeAstc(plain!.files[0]!, settings);
    expect(encoded.file).toEqual(both!.files[1]);
    expect(encoded.report).toEqual(both!.report.astc![0]);
    expect(only!.files.map((f) => f.name)).toEqual(['atlas.ktx', 'atlas.json']);
    expect(only!.files[0]!.data).toEqual(encoded.file.data);
    expect(only!.report.astc![0]).toMatchObject({ sourceKind: 'rgba', output: 'atlas.ktx' });
    expect(only!.report.profile!.timingsMs).not.toHaveProperty('encode');
    const json = JSON.parse(Buffer.from(only!.files[1]!.data).toString());
    expect(json.meta).toMatchObject({ image: 'atlas.ktx', format: 'ASTC_5x5' });
    expect(json.frames).toEqual(JSON.parse(Buffer.from(plain!.files[1]!.data).toString()).frames);
  });
  it('references the correct KTX for every page in Phaser and PixiJS metadata', async () => {
    const inputs = [await fixture(), { id: 'other.png', data: await png(sprite('other', 19, 13)) }];
    const request = {
      inputs,
      outputs: [{ type: 'astc', quality: 'fastest' }] as const,
      atlas: { name: 'hero.v2', maxWidth: 19, maxHeight: 13, trim: false, extrude: 0 },
    };
    for (const format of ['phaser4', 'pixijs'] as const) {
      const result = await pack({ ...request, format });
      const names = ['hero.v2-0.ktx', 'hero.v2-1.ktx'];
      expect(result.report.astc!.map((t) => t.output)).toEqual(names);
      const docs = result.files
        .filter((f) => f.name.endsWith('.json'))
        .map((f) => JSON.parse(Buffer.from(f.data).toString()));
      if (format === 'phaser4')
        expect(docs[0].textures.map((x: { image: string }) => x.image)).toEqual(names);
      else {
        expect(docs.map((x) => x.meta.image)).toEqual(names);
        expect(docs[0].meta.related_multi_packs).toEqual(['hero.v2-1.json']);
      }
    }
  });
  it('refreshes texture families atomically and protects the previous build on PSNR failure', async () => {
    const directoryPath = await directory();
    const inputs = [await fixture()];
    const build = (outputs: TextureOutput[]) =>
      packToDirectory({ inputs, outputs }, { directory: directoryPath, incremental: true });
    const first = await build(['png', 'astc']);
    const second = await build([{ type: 'png' }, { type: 'astc' }]);
    expect(second.report.cache).toBe('hit');
    expect(second.report.astc).toEqual(first.report.astc);
    expect((await build(['png', { type: 'astc', flipY: true }])).report.cache).toBe('miss');
    const only = await build(['astc']);
    expect(only.report.cache).toBe('miss');
    expect((await readdir(directoryPath)).sort()).toEqual([
      '.spritecrate-manifest.json',
      'atlas.json',
      'atlas.ktx',
    ]);
    await expect(build(['png', { type: 'astc', minimumPsnr: 100 }])).rejects.toMatchObject({
      code: 'ASTC_FAILED',
    });
    expect((await build(['astc'])).report.cache).toBe('hit');
    await rm(path.join(directoryPath, 'atlas.ktx'));
    expect((await build(['astc'])).report.cache).toBe('miss');
    await build(['png']);
    expect(await readdir(directoryPath)).not.toContain('atlas.ktx');
    await build(['png', 'astc']);
    await writeFile(path.join(directoryPath, 'atlas.ktx'), 'edited');
    await expect(build(['png', 'astc'])).rejects.toMatchObject({ code: 'OUTPUT_IO' });
  });
  it('supports CLI configuration and ASTC-only overrides', async () => {
    const cwd = await directory();
    await writeFile(path.join(cwd, 'image.png'), (await fixture()).data);
    await writeFile(
      path.join(cwd, 'config.json'),
      JSON.stringify({
        inputs: ['image.png'],
        outputs: [{ type: 'astc', quality: 'fast', blockSize: '6x6' }],
        incremental: true,
      }),
    );
    const { stdout } = await run(
      process.execPath,
      [
        cli,
        'pack',
        '--config',
        'config.json',
        '--astc-block',
        '5x5',
        '--astc-flip-y',
        '--astc-premultiply',
        '--json',
      ],
      { cwd },
    );
    const { files, report } = JSON.parse(stdout);
    expect(files.map((f: { name: string }) => f.name)).toEqual(['atlas.ktx', 'atlas.json']);
    expect(report.astc[0]).toMatchObject({
      flipY: true,
      premultiply: true,
      quality: 'fast',
      blockSize: '5x5',
    });
  });
});
