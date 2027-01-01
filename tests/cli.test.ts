import { afterEach, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { png, sprite } from './helpers.js';
import { parse } from 'plist';
import { VERSION } from '@spritecrate/core';

const exec = promisify(execFile);
const bin = path.resolve('packages/cli/dist/index.js');
const directories: string[] = [];
async function setup(): Promise<string> {
  const cwd = await mkdtemp(path.join(tmpdir(), 'spritecrate-cli-'));
  directories.push(cwd);
  await writeFile(path.join(cwd, 'a.png'), await png(sprite('a', 2, 3)));
  return cwd;
}
afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('CLI subprocess', () => {
  it('supports help and version', async () => {
    expect((await exec(process.execPath, [bin, '--help'])).stdout).toContain('Usage:');
    expect((await exec(process.execPath, [bin, '--version'])).stdout.trim()).toBe(VERSION);
  });

  it('packs from configuration relative to the config directory', async () => {
    const cwd = await setup();
    const unrelated = await setup();
    await writeFile(
      path.join(cwd, 'config.json'),
      JSON.stringify({
        inputs: ['*.png'],
        outDir: 'result',
        atlas: { name: 'configured' },
        format: 'phaser3',
      }),
    );
    const { stdout, stderr } = await exec(
      process.execPath,
      [bin, 'pack', '--config', path.join(cwd, 'config.json'), '--json'],
      { cwd: unrelated },
    );
    expect(stderr).toBe('');
    expect(JSON.parse(stdout).ok).toBe(true);
    expect(await readdir(path.join(cwd, 'result'))).toContain('configured.json');
    expect(
      JSON.parse(await readFile(path.join(cwd, 'result', 'configured.json'), 'utf8')).textures[0]
        .image,
    ).toBe('configured.png');
    expect(await readdir(unrelated)).not.toContain('result');
  });

  it('lets explicit CLI paths and options override configuration', async () => {
    const cwd = await setup();
    const configDir = await setup();
    await writeFile(
      path.join(configDir, 'config.json'),
      JSON.stringify({
        inputs: ['missing.png'],
        outDir: 'not-used',
        atlas: { name: 'configured' },
      }),
    );
    await exec(
      process.execPath,
      [
        bin,
        'pack',
        '*.png',
        '--config',
        path.join(configDir, 'config.json'),
        '--name',
        'override',
        '--out-dir',
        'actual',
      ],
      { cwd },
    );
    expect(await readdir(path.join(cwd, 'actual'))).toContain('override.png');
  });

  it.each(['pixijs', 'cocos2d'])('accepts %s in configuration and CLI flags', async (format) => {
    const cwd = await setup();
    await writeFile(
      path.join(cwd, 'config.json'),
      JSON.stringify({ inputs: ['a.png'], outDir: 'output', format }),
    );
    const { stdout } = await exec(
      process.execPath,
      [bin, 'pack', '--config', 'config.json', '--format', format, '--json'],
      { cwd },
    );
    expect(JSON.parse(stdout).ok).toBe(true);
    const name = `atlas.${format === 'cocos2d' ? 'plist' : 'json'}`;
    const text = await readFile(path.join(cwd, 'output', name), 'utf8');
    const data = format === 'cocos2d' ? parse(text) : JSON.parse(text);
    expect(Object.keys((data as { frames: object }).frames)).toContain('a.png');
  });

  it('uses packMode from JSON configuration to choose compact or legacy packing', async () => {
    const cwd = await setup();
    for (const [index, [w, h]] of [
      [5, 7],
      [8, 3],
      [4, 9],
      [7, 6],
    ].entries()) {
      await writeFile(
        path.join(cwd, `frame-${index}.png`),
        await png(sprite(`frame-${index}`, w!, h!, index + 1)),
      );
    }
    const areas: number[] = [];
    for (const packMode of ['fast', 'best', 'deep']) {
      await writeFile(
        path.join(cwd, 'config.json'),
        JSON.stringify({
          inputs: ['frame-*.png'],
          outDir: packMode,
          atlas: {
            maxWidth: 32,
            maxHeight: 32,
            extrude: 0,
            padding: 0,
            packMode,
            blockAlignment: { width: 1, height: 1 },
          },
        }),
      );
      await exec(process.execPath, [bin, 'pack', '--config', 'config.json'], { cwd });
      const atlas = JSON.parse(await readFile(path.join(cwd, packMode, 'atlas.json'), 'utf8'));
      expect(Object.keys(atlas.frames)).toHaveLength(4);
      areas.push(atlas.meta.size.w * atlas.meta.size.h);
    }
    expect(areas[1]).toBeLessThan(areas[0]!);
    expect(areas[2]).toBeLessThanOrEqual(areas[1]!);
  });

  it('dry-runs without creating output directories', async () => {
    const cwd = await setup();
    const { stdout } = await exec(
      process.execPath,
      [bin, 'pack', '*.png', '--out-dir', 'preview', '--dry-run', '--json'],
      { cwd },
    );
    expect(JSON.parse(stdout)).toMatchObject({ ok: true, dryRun: true });
    expect(await readdir(cwd)).not.toContain('preview');
  });

  it.each([
    { args: ['pack', '--wat'], code: 2, error: 'INVALID_OPTIONS' },
    { args: ['pack', '*.nothing'], code: 3, error: 'NO_INPUT' },
    { args: ['pack', '*.png', '--format', 'wrong'], code: 2, error: 'INVALID_OPTIONS' },
  ])('has structured errors and exit code $code', async ({ args, code, error }) => {
    await expect(
      exec(process.execPath, [bin, ...args, '--json'], { cwd: await setup() }),
    ).rejects.toMatchObject({
      code,
      stdout: expect.stringContaining(`"code":"${error}"`),
      stderr: expect.stringContaining(error),
    });
  });

  it('validates schema and never executes config code', async () => {
    const cwd = await setup();
    await mkdir(path.join(cwd, 'config'));
    const file = path.join(cwd, 'config', 'bad.json');
    await writeFile(
      file,
      JSON.stringify({ inputs: ['*.png'], atlas: { padding: -1 }, unexpected: true }),
    );
    await expect(
      exec(process.execPath, [bin, 'pack', '--config', file, '--json'], { cwd }),
    ).rejects.toMatchObject({ code: 2, stderr: expect.stringContaining('INVALID_OPTIONS') });
  });
});

describe('PNG and incremental CLI', () => {
  it('applies configuration, overrides, verified hits, dry runs and forced rebuilds', async () => {
    const cwd = await setup();
    await writeFile(
      path.join(cwd, 'config.json'),
      JSON.stringify({
        inputs: ['*.png'],
        outputs: [{ type: 'png', compressionLevel: 7, filter: 'on' }],
        incremental: true,
        profile: true,
      }),
    );
    const run = async (...args: string[]) =>
      JSON.parse(
        (
          await exec(
            process.execPath,
            [bin, 'pack', '--config', 'config.json', '--json', ...args],
            { cwd },
          )
        ).stdout,
      );
    const dry = await run('--dry-run', '--force');
    expect(dry.report.cache).toBeUndefined();
    expect(await readdir(cwd)).not.toContain('dist');
    const first = await run();
    expect(first.report).toMatchObject({
      cache: 'miss',
      profile: { images: [{ pngFilter: 'on' }] },
    });
    expect((await run()).report.cache).toBe('hit');
    const args = ['--png-level', '0', '--png-filter', 'off'];
    const changed = await run(...args);
    expect(changed.report).toMatchObject({
      cache: 'miss',
      profile: { images: [{ pngFilter: 'off' }] },
    });
    expect((await run(...args)).report.cache).toBe('hit');
    expect((await run(...args, '--force')).report.cache).toBe('forced');
  });
  it('prints a standalone split profile', async () => {
    const cwd = await setup();
    const { stdout } = await exec(
      process.execPath,
      [
        bin,
        'split',
        'a.png',
        '--width',
        '2',
        '--height',
        '3',
        '--png-filter',
        'off',
        '--png-level',
        '3',
        '--profile',
        '--dry-run',
      ],
      { cwd },
    );
    expect(stdout).toContain('PNG filter off');
    expect(stdout).toContain('24 raw bytes');
    expect(await readdir(cwd)).not.toContain('dist');
  });
  it.each([
    ['pack', '--png-level', '10'],
    ['pack', '--png-level', ''],
    ['pack', '--png-filter', 'yes'],
    ['pack', '--outputs', 'jpg', '--png-level', '9'],
    ['split', 'a.png', '--incremental'],
    ['split', 'a.png', '--force'],
  ])('rejects incompatible or invalid flags %s %s %s', async (...args: string[]) => {
    await expect(
      exec(process.execPath, [bin, ...args, '--json'], { cwd: await setup() }),
    ).rejects.toMatchObject({ code: 2, stdout: expect.stringContaining('INVALID_OPTIONS') });
  });
  it('rejects invalid config before reading inputs', async () => {
    const cwd = await setup();
    await writeFile(
      path.join(cwd, 'config.json'),
      JSON.stringify({ outputs: [{ type: 'png', compressionLevel: 3.5 }] }),
    );
    await expect(
      exec(process.execPath, [bin, 'pack', '--config', 'config.json', '--json'], { cwd }),
    ).rejects.toMatchObject({ code: 2, stdout: expect.stringContaining('INVALID_OPTIONS') });
  });
});
