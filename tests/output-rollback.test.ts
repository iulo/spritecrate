import { expect, it, vi } from 'vitest';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { writeIncremental } from '../packages/node/src/output.js';

const fault = vi.hoisted(() => ({ enabled: false }));
vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...fs,
    rename: async (from: string, to: string) => {
      if (fault.enabled && to.endsWith('.spritecrate-manifest.json'))
        throw new Error('injected commit failure');
      return fs.rename(from, to);
    },
  };
});

it('restores the previous files and cache when the final manifest rename fails', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'spritecrate-rollback-'));
  const job = (key: string) => ({
    key,
    force: false,
    build: async () => ({
      files: ['a.png', 'a.json'].map((name) => ({ name, data: new TextEncoder().encode(key) })),
      report: { inputCount: 1, uniqueCount: 1, pageCount: 1, occupancy: 1, outputs: [] },
      images: [],
    }),
  });
  try {
    const original = await writeIncremental(dir, job('first'));
    const manifest = path.join(dir, '.spritecrate-manifest.json');
    const before = await readFile(manifest);
    fault.enabled = true;
    await expect(writeIncremental(dir, job('second'))).rejects.toMatchObject({ code: 'OUTPUT_IO' });
    fault.enabled = false;
    expect(await readFile(manifest)).toEqual(before);
    expect((await readdir(dir)).sort()).toEqual(['.spritecrate-manifest.json', 'a.json', 'a.png']);
    const restored = await writeIncremental(dir, job('first'));
    expect(restored.cache).toBe('hit');
    expect(restored.files).toEqual(original.files);
    expect((await writeIncremental(dir, job('second'))).cache).toBe('miss');
  } finally {
    fault.enabled = false;
    await rm(dir, { recursive: true, force: true });
  }
});
