import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, writeFile, readdir, rename, rm, utimes, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { packToDirectory, type PackRequest } from '@spritecrate/node';
import { png, sprite } from './helpers.js';

let cwd: string;
const output = (name: string) => path.join(cwd, 'out', name);
const manifest = () => output('.spritecrate-manifest.json');
const build = (options: Partial<PackRequest> = {}, force = false) =>
  packToDirectory(
    { cwd, inputs: ['*.png'], ...options },
    { directory: output(''), incremental: true, force },
  );
const sample = (color: number) => png(sprite('a', 4, 4, color));
beforeEach(async () => {
  cwd = await mkdtemp(path.join(tmpdir(), 'spritecrate-incremental-'));
  await writeFile(path.join(cwd, 'a.png'), await sample(1));
});
afterEach(async () => {
  await rm(cwd, { recursive: true, force: true });
});

it('skips recomputation and writes on a verified hit, even with a new profiling request', async () => {
  const first = await build();
  expect(first.report.cache).toBe('miss');
  const file = output('atlas.png');
  await utimes(file, 10, 10);
  await utimes(manifest(), 10, 10);
  const next = await build({
    profile: true,
    outputs: [{ type: 'png', filter: 'auto', compressionLevel: 9 }],
    atlas: { packMode: 'best' },
  });
  expect(next.report.cache).toBe('hit');
  expect(next.files).toEqual(first.files);
  expect(next.report.profile?.images).toHaveLength(1);
  expect(Object.keys(next.report.profile!.timingsMs)).toEqual(['read', 'cacheCheck']);
  expect((await stat(file)).mtimeMs).toBe(10000);
  expect((await stat(manifest())).mtimeMs).toBe(10000);
  expect((await build({}, true)).report.cache).toBe('forced');
  expect((await build()).report.cache).toBe('hit');
});

it('invalidates on content, relative IDs, configuration, additions and deletions', async () => {
  const a = path.join(cwd, 'a.png'),
    b = path.join(cwd, 'b.png');
  await build();
  const timestamp = (await stat(a)).mtime;
  await writeFile(a, await sample(2));
  await utimes(a, timestamp, timestamp);
  expect((await build()).report.cache).toBe('miss');
  await rename(a, b);
  expect((await build()).report.cache).toBe('miss');
  await writeFile(a, await sample(3));
  const atlas = { maxWidth: 6, maxHeight: 6 };
  const multi = await build({ atlas });
  expect(multi.report.pageCount).toBe(2);
  expect((await build({ atlas })).report.cache).toBe('hit');
  await rm(b);
  expect((await build({ atlas })).report.cache).toBe('miss');
  expect(await readdir(output(''))).not.toContain('atlas-0.png');
  for (const request of [
    { atlas: { padding: 5 } },
    { scale: 2 },
    { format: 'phaser4' as const },
    { outputs: [{ type: 'png', filter: 'on' }] as const },
    { outputs: [{ type: 'png', compressionLevel: 3 }] as const },
  ]) {
    expect((await build(request)).report.cache).toBe('miss');
    expect((await build(request)).report.cache).toBe('hit');
  }
});

it('handles missing outputs, damaged cache records and a failed decode without losing the last build', async () => {
  await build();
  await rm(output('atlas.png'));
  expect((await build()).report.cache).toBe('miss');
  const state = JSON.parse(await readFile(manifest(), 'utf8'));
  state.cache.summary.report.pageCount = 999;
  await writeFile(manifest(), JSON.stringify(state));
  expect((await build()).report).toMatchObject({ pageCount: 1, cache: 'miss' });
  const previous = await readFile(manifest());
  await expect(build({ inputs: [{ id: 'a', data: new Uint8Array([1]) }] })).rejects.toMatchObject({
    code: 'DECODE_FAILED',
  });
  expect(await readFile(manifest())).toEqual(previous);
  expect((await build()).report.cache).toBe('hit');
});

it('checks the writer lock even on hits and preserves edits on force', async () => {
  await build();
  const lock = output('.spritecrate.lock');
  await writeFile(lock, 'owner');
  await expect(build()).rejects.toMatchObject({ code: 'OUTPUT_IO' });
  expect(await readFile(lock, 'utf8')).toBe('owner');
  await rm(lock);
  const file = output('atlas.json');
  await writeFile(file, 'manual');
  for (const force of [false, true])
    await expect(build({}, force)).rejects.toMatchObject({ code: 'OUTPUT_IO' });
  expect(await readFile(file, 'utf8')).toBe('manual');
  expect((await readdir(output(''))).filter((f) => f.endsWith('.lock'))).toEqual([]);
});

it('isolates input bytes during asynchronous cache checks and bypasses custom exporters', async () => {
  const data = await sample(1),
    original = data.slice();
  const inputs = [{ id: 'a.png', data: new Uint8Array(data) }];
  const pending = build({ inputs });
  inputs[0]!.data.fill(0);
  await pending;
  expect((await build({ inputs: [{ id: 'a.png', data: original }] })).report.cache).toBe('hit');
  const format = vi.fn(() => []);
  for (let i = 0; i < 2; i++) expect((await build({ format })).report.cache).toBeUndefined();
  expect(format).toHaveBeenCalledTimes(2);
  expect((await build()).report.cache).toBe('miss');
});
