import { readFile } from 'node:fs/promises';
import path from 'node:path';
import fg from 'fast-glob';
import { AtlasError, MAX_SPRITES, MAX_TOTAL_PIXELS } from '@spritecrate/core';
import type { Sprite } from '@spritecrate/core';
import { decodeImage } from './image.js';
import type { ScaleMethod } from './image.js';

export interface ImageInput {
  id: string;
  data: Uint8Array;
}

export async function readInputs(
  inputs: readonly (string | ImageInput)[],
  cwd: string,
  snapshot: boolean,
): Promise<ImageInput[]> {
  if (!Array.isArray(inputs) || inputs.length === 0)
    throw new AtlasError('NO_INPUT', 'No inputs supplied');
  const sources: ImageInput[] = [];
  const add = (source: ImageInput) => {
    if (sources.length >= MAX_SPRITES)
      throw new AtlasError('LIMIT_EXCEEDED', 'Sprite count limit exceeded');
    sources.push(source);
  };
  const matched = new Set<string>();
  for (const input of inputs) {
    if (typeof input !== 'string') {
      if (!input || typeof input.id !== 'string' || !(input.data instanceof Uint8Array))
        throw new AtlasError('INVALID_INPUT', 'Expected glob string or { id, data: Uint8Array }');
      // A caller can reuse a buffer while the directory lock is being acquired.
      add(snapshot ? { id: input.id, data: new Uint8Array(input.data) } : input);
      continue;
    }
    let matches: string[];
    try {
      matches = await fg(input.replaceAll('\\', '/'), {
        cwd,
        onlyFiles: true,
        unique: true,
        followSymbolicLinks: false,
        dot: false,
      });
    } catch {
      throw new AtlasError('INPUT_IO', `Cannot resolve input: ${input}`);
    }
    if (matches.length === 0) throw new AtlasError('NO_INPUT', `No files match: ${input}`);
    for (const file of matches) {
      const absolute = path.resolve(cwd, file);
      if (matched.has(absolute)) continue;
      matched.add(absolute);
      const id = path.relative(cwd, absolute).split(path.sep).join('/');
      if (id.startsWith('../') || path.isAbsolute(id))
        throw new AtlasError('INVALID_INPUT', 'Inputs must be inside cwd', { id });
      try {
        add({ id, data: await readFile(absolute) });
      } catch (error) {
        if (error instanceof AtlasError) throw error;
        throw new AtlasError('INPUT_IO', `Cannot read input: ${id}`, { id });
      }
    }
  }
  return sources;
}

export async function decodeInputs(
  sources: readonly ImageInput[],
  scale: number,
  scaleMethod: ScaleMethod,
): Promise<Sprite[]> {
  const sprites: Sprite[] = [];
  let originalTotal = 0;
  let resizedTotal = 0;
  for (const source of sources) {
    sprites.push(
      await decodeImage(source, scale, scaleMethod, (original, resized) => {
        originalTotal += original;
        resizedTotal += resized;
        if (originalTotal > MAX_TOTAL_PIXELS || resizedTotal > MAX_TOTAL_PIXELS)
          throw new AtlasError('LIMIT_EXCEEDED', 'Total input or scaled pixel limit exceeded');
      }),
    );
  }
  return sprites;
}
