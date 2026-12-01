import { afterEach, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { pack, split, writeOutput, SCALE_METHODS } from '@spritecrate/node';
import type { ExportFormat, TextureFormat } from '@spritecrate/node';
import { png, sprite } from './helpers.js';

const directories: string[] = [];
async function temp(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), 'spritecrate-formats-'));
  directories.push(directory);
  return directory;
}
afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function rgba(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await sharp(bytes).ensureAlpha().raw().toBuffer());
}

function trimmedSprite() {
  const item = sprite('units/幻影&".png', 8, 5);
  for (let y = 0; y < item.height; y++)
    for (let x = 0; x < item.width; x++)
      if (y < 1 || y > 2 || x < 1 || x > 5)
        item.pixels.fill(0, (y * item.width + x) * 4, (y * item.width + x + 1) * 4);
  return item;
}

describe('Split images and atlas descriptors', () => {
  it.each<ExportFormat>([
    'json-hash',
    'json-array',
    'pixijs',
    'xml',
    'starling',
    'cocos2d',
    'spine',
  ])('restores the pixels of a rotated, asymmetrically trimmed %s frame', async (format) => {
    const directory = await temp();
    const item = trimmedSprite();
    const result = await pack({
      inputs: [{ id: item.id, data: await png(item) }],
      atlas: { maxWidth: 2, maxHeight: 5, rotate: true, padding: 0, extrude: 0 },
      format,
    });
    await writeOutput(result.files, { directory });
    const atlas = result.files[1]!.name;
    const restored = await split({ atlas, cwd: directory });
    expect(restored.files[0]!.name).toBe('units%2F幻影&%22.png');
    expect(await rgba(restored.files[0]!.data)).toEqual(item.pixels);
    const cropped = await split({ atlas, cwd: directory, keepTrim: true });
    const { width, height } = await sharp(cropped.files[0]!.data).metadata();
    expect([width, height]).toEqual([5, 2]);
  });

  it('restores UIKit trim from plist with an explicit image buffer', async () => {
    const cwd = await temp();
    const item = trimmedSprite();
    const result = await pack({
      inputs: [{ id: item.id, data: await png(item) }],
      format: 'uikit',
    });
    await writeFile(path.join(cwd, 'external.plist'), result.files[1]!.data);
    const restored = await split({ atlas: 'external.plist', image: result.files[0]!.data, cwd });
    expect(await rgba(restored.files[0]!.data)).toEqual(item.pixels);
  });

  it.each<ExportFormat>(['phaser4', 'pixijs', 'spine'])(
    'follows %s multipage references',
    async (format) => {
      const cwd = await temp();
      const items = [sprite('one.png', 3, 3, 211), sprite('two.png', 3, 3, 35)];
      const result = await pack({
        inputs: await Promise.all(
          items.map(async (item) => ({ id: item.id, data: await png(item) })),
        ),
        atlas: {
          maxWidth: 3,
          maxHeight: 3,
          extrude: 0,
          padding: 0,
          textureFormat: 'webp',
          suffix: '_p',
          suffixInitialValue: 7,
        },
        format,
      });
      expect(result.files.slice(0, 2).map((file) => file.name)).toEqual([
        'atlas_p7.webp',
        'atlas_p8.webp',
      ]);
      await writeOutput(result.files, { directory: cwd });
      const restored = await split({ atlas: result.files[2]!.name, cwd });
      expect(restored.report).toEqual({ frameCount: 2, pageCount: 2 });
      for (const { name, data } of restored.files)
        expect(await rgba(data)).toEqual(items.find((item) => item.id === name)!.pixels);
    },
  );

  it('cuts a padded grid using the public CLI and preserves a pack manifest in the same directory', async () => {
    const cwd = await temp();
    const item = sprite('atlas', 8, 4, 123);
    const result = await pack({
      inputs: [{ id: item.id, data: await png(item) }],
      atlas: { extrude: 0 },
    });
    await writeOutput(result.files, { directory: cwd });
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [
        path.resolve('packages/cli/dist/index.js'),
        'split',
        'atlas.png',
        '--width',
        '2',
        '--height',
        '2',
        '--padding',
        '1',
        '--out-dir',
        '.',
        '--json',
      ],
      { cwd },
    );
    expect(JSON.parse(stdout).report.frameCount).toBe(2);
    expect(await rgba(await readFile(path.join(cwd, '1.png')))).toEqual(
      Uint8Array.from([123, 5, 1, 255, 123, 6, 1, 255, 123, 5, 2, 255, 123, 6, 2, 255]),
    );
    expect(await rgba(await readFile(path.join(cwd, 'atlas.png')))).toEqual(item.pixels);
  });

  it('rejects out-of-bounds frames and parent image references', async () => {
    const cwd = await temp();
    const image = await png(sprite('tile', 2, 2));
    const frames = { tile: { frame: { x: 1, y: 0, w: 2, h: 2 } } };
    const atlas = path.join(cwd, 'atlas.json');
    await writeFile(atlas, JSON.stringify({ frames, meta: { image: '../tile.png' } }));
    await expect(split({ atlas })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(split({ atlas, image })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
});

describe('Pack image formats, scale and names', () => {
  it.each<[TextureFormat, 'jpeg' | 'png' | 'webp']>([
    ['png', 'png'],
    ['jpg', 'jpeg'],
    ['jpeg', 'jpeg'],
    ['webp', 'webp'],
  ])('encodes %s and can pack the result again', async (textureFormat, encoding) => {
    const original = sprite('hero.png', 4, 4);
    const result = await pack({
      inputs: [{ id: original.id, data: await png(original) }],
      atlas: { textureFormat, extrude: 0 },
      format: 'phaser4',
    });
    const image = result.files[0]!;
    const meta = JSON.parse(Buffer.from(result.files[1]!.data).toString());
    expect(image.name).toBe(`atlas.${encoding === 'jpeg' ? 'jpg' : encoding}`);
    expect(meta.textures[0].image).toBe(image.name);
    expect(meta.textures[0].format).toBe(encoding === 'jpeg' ? 'RGB888' : 'RGBA8888');
    expect((await sharp(image.data).metadata()).format).toBe(encoding);
    const repacked = await pack({
      inputs: [{ id: image.name, data: image.data }],
      atlas: { extrude: 0 },
    });
    expect(await rgba(repacked.files[0]!.data)).toEqual(await rgba(image.data));
  });

  it.each(SCALE_METHODS)('resizes before enforcing page size with %s', async (scaleMethod) => {
    const item = sprite('units/hero.png', 6, 4);
    const result = await pack({
      inputs: [{ id: item.id, data: await png(item) }],
      scale: 0.5,
      scaleMethod,
      atlas: {
        maxWidth: 3,
        maxHeight: 2,
        extrude: 0,
        removeFileExtension: true,
        prependFolderName: false,
      },
    });
    const doc = JSON.parse(Buffer.from(result.files[1]!.data).toString());
    expect(Object.keys(doc.frames)).toEqual(['hero']);
    expect(doc.frames.hero.sourceSize).toEqual({ w: 3, h: 2 });
    if (scaleMethod === 'NEAREST_NEIGHBOR')
      expect((await rgba(result.files[0]!.data)).slice(0, 8)).toEqual(
        Uint8Array.from([1, 0, 0, 255, 1, 2, 0, 255]),
      );
  });

  it.each(['BICUBIC', 'HERMITE', 'BEZIER'] as const)(
    'preserves a one-pixel translucent sprite when scaling with %s',
    async (scaleMethod) => {
      const pixel = Uint8Array.of(191, 104, 44, 213);
      const data = await png({ id: 'dot', width: 1, height: 1, pixels: pixel });
      const result = await pack({
        inputs: [{ id: 'dot', data }],
        scale: 2,
        scaleMethod,
        atlas: { extrude: 0 },
      });
      expect(await rgba(result.files[0]!.data)).toEqual(
        Uint8Array.from([...pixel, ...pixel, ...pixel, ...pixel]),
      );
    },
  );

  it('merges pack configuration with explicit image and scaling flags', async () => {
    const cwd = await temp();
    await writeFile(path.join(cwd, 'unit.png'), await png(sprite('unit', 4, 4)));
    await writeFile(
      path.join(cwd, 'atlas.config.json'),
      JSON.stringify({
        inputs: ['unit.png'],
        outDir: 'output',
        format: 'phaser-hash',
        scale: 2,
        scaleMethod: 'NEAREST_NEIGHBOR',
        atlas: { textureFormat: 'jpg', removeFileExtension: true },
      }),
    );
    await promisify(execFile)(
      process.execPath,
      [
        path.resolve('packages/cli/dist/index.js'),
        'pack',
        '--config',
        'atlas.config.json',
        '--scale',
        '0.5',
        '--texture-format',
        'webp',
      ],
      { cwd },
    );
    const metadata = JSON.parse(await readFile(path.join(cwd, 'output/atlas.json'), 'utf8'));
    expect(metadata.meta.image).toBe('atlas.webp');
    expect(metadata.frames.unit.sourceSize).toEqual({ w: 2, h: 2 });
    // Pass a buffer so libvips cannot retain a Windows lock on the fixture.
    const image = await readFile(path.join(cwd, 'output/atlas.webp'));
    expect((await sharp(image).metadata()).format).toBe('webp');
  });

  it('rejects collisions introduced by frame name options', async () => {
    const data = await png(sprite('hero', 1, 1));
    await expect(
      pack({
        inputs: [
          { id: 'a/hero.png', data },
          { id: 'b/hero.jpg', data },
        ],
        atlas: { removeFileExtension: true, prependFolderName: false },
      }),
    ).rejects.toMatchObject({ code: 'DUPLICATE_ID' });
  });
});

describe('Additional exporters', () => {
  it('exports legacy descriptors referencing the chosen image format', async () => {
    const item = trimmedSprite();
    const inputs = [{ id: item.id, data: await png(item) }];
    const expected = [
      ['phaser-hash', 'json', '"frames": {'],
      ['phaser-array', 'json', '"frames": ['],
      ['godot-atlas', 'tpsheet', '"margin"'],
      ['godot-tileset', 'tpset', '"region"'],
      ['unity3d', 'tpsheet', ':format=40300'],
      ['unreal', 'paper2dsprites', '"target": "paper2d"'],
      ['egret2d', 'json', '"hw": 4'],
      ['css', 'css', 'margin-left:1px'],
      ['old-css', 'css', 'width:8px'],
    ] as const;
    for (const [format, extension, signature] of expected) {
      const result = await pack({ inputs, format, atlas: { textureFormat: 'webp' } });
      const [image, doc] = result.files;
      expect(doc!.name).toBe(`atlas.${extension}`);
      const content = Buffer.from(doc!.data).toString('utf8');
      expect(content).toContain(image!.name);
      expect(content).toContain(signature);
    }
  });
});
