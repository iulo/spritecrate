import type { PageOutputs } from './textures.js';
import type { AstcReport } from './astc.js';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { VERSION } from '@spritecrate/core';
import type { OutputFile, Report } from '@spritecrate/core';
import type { ImageInput } from './input.js';
import type { ImageStats } from './profile.js';

declare const __SPRITECRATE_NODE_VERSION__: string;

export interface Summary {
  report: Report & { outputs: PageOutputs[] };
  images: ImageStats[];
}
export interface BuiltAtlas extends Summary {
  files: OutputFile[];
  astc?: AstcReport[];
}
export interface IncrementalBuild {
  key: string;
  force: boolean;
  build: () => Promise<BuiltAtlas>;
}

export function inputKey(sources: readonly ImageInput[], settings: object): string {
  // Include IDs, order and contents. Hash the same snapshot the decoder consumes.
  const hash = createHash('sha256');
  hash.update(
    JSON.stringify([
      1,
      __SPRITECRATE_NODE_VERSION__,
      VERSION,
      sharp.versions,
      process.platform,
      process.arch,
      settings,
    ]),
  );
  for (const { id, data } of sources) {
    hash.update(JSON.stringify([id, data.length]));
    hash.update(data);
  }
  return hash.digest('hex');
}

export function cacheRecord(
  key: string,
  entries: readonly object[],
  summary: Summary,
): { key: string; summary: Summary; checksum: string } {
  const checksum = createHash('sha256')
    .update(JSON.stringify([key, entries, summary]))
    .digest('hex');
  return { key, summary, checksum };
}

export function cachedSummary(
  record: unknown,
  key: string,
  entries: readonly object[],
): Summary | undefined {
  if (!record || typeof record !== 'object' || !entries.length) return;
  const stored = record as { key: string; summary: Summary; checksum: string };
  if (stored.key !== key || !Array.isArray(stored.summary?.images) || !stored.summary.report)
    return;
  const expected = cacheRecord(key, entries, stored.summary);
  if (stored.checksum === expected.checksum) return stored.summary;
}
