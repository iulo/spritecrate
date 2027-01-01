import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { AtlasError, MAX_SPRITES, MAX_TOTAL_PIXELS, split as splitPixels } from '@spritecrate/core';
import type { GridOptions, OutputFile, SplitPage } from '@spritecrate/core';
import { parseAtlas } from './atlas-metadata.js';
import { Profiler, type BuildProfile } from './profile.js';
import { decodeImage, encodeImage, resolvePng, type PngOptions } from './image.js';

export type SplitRequest = {
  png?: PngOptions;
  profile?: boolean;
  cwd?: string;
  keepTrim?: boolean;
} & (
  | { image: string | Uint8Array; grid: GridOptions }
  | { atlas: string; image?: string | Uint8Array }
);
export interface SplitOutput {
  files: OutputFile[];
  report: { frameCount: number; pageCount: number; profile?: BuildProfile };
}

async function readInput(file: string): Promise<Buffer> {
  try {
    return await readFile(file);
  } catch {
    throw new AtlasError('INPUT_IO', `Cannot read input: ${file}`);
  }
}

async function relativeFile(directory: string, reference: string): Promise<string> {
  if (
    reference.includes('\\') ||
    reference.includes('\0') ||
    reference.split('/').some((part) => !part || part === '..' || part.includes(':'))
  )
    throw new AtlasError('INVALID_INPUT', `Unsafe atlas file reference: ${reference}`);
  const file = path.resolve(directory, reference);
  let actual: string;
  try {
    actual = await realpath(file);
    if (!(await stat(actual)).isFile()) throw new Error('Expected a regular file');
  } catch {
    throw new AtlasError('INPUT_IO', `Cannot resolve atlas file: ${reference}`);
  }
  const relative = path.relative(directory, actual);
  if (
    !relative ||
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  )
    throw new AtlasError('INVALID_INPUT', `Atlas reference leaves its directory: ${reference}`);
  return actual;
}

function outputName(id: string): string {
  // Keep the output writer's flat filename contract. Escape percent first so
  // a directory separator and a literal "%2F" cannot collide.
  let name = Array.from(id, (char) => {
    const code = char.charCodeAt(0);
    return code < 32 || '%\\/<>:"|?*'.includes(char)
      ? `%${code.toString(16).toUpperCase().padStart(2, '0')}`
      : char;
  }).join('');
  if (/^\.|^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name))
    name = `%${name.charCodeAt(0).toString(16).toUpperCase()}${name.slice(1)}`;
  return /\.png$/i.test(name) ? name : `${name}.png`;
}

export async function split(request: SplitRequest): Promise<SplitOutput> {
  if (
    ['outputs', 'astc', 'pngCompressionLevel', 'pngFilter'].some((key) =>
      Object.hasOwn(request, key),
    )
  )
    throw new AtlasError(
      'INVALID_OPTIONS',
      'Split outputs PNG files. Use the png object for its settings.',
    );
  const encoding = {
    type: 'png' as const,
    ...resolvePng(request.png === undefined ? {} : request.png),
  };
  const profiler = Profiler.start(request.profile);
  const cwd = request.cwd ?? process.cwd();
  let totalPixels = 0;
  const load = async (input: string | Uint8Array) => {
    const id = typeof input === 'string' ? path.resolve(cwd, input) : '(buffer)';
    const data = typeof input === 'string' ? await readInput(id) : input;
    return decodeImage({ id, data }, 1, 'BILINEAR', (pixels) => {
      totalPixels += pixels;
      if (totalPixels > MAX_TOTAL_PIXELS)
        throw new AtlasError('LIMIT_EXCEEDED', 'Atlas pixel limit exceeded');
    });
  };
  const keepTrim = request.keepTrim ?? false;
  let pageCount = 1;
  let sprites;
  if ('grid' in request) {
    sprites = splitPixels({ image: await load(request.image), grid: request.grid, keepTrim });
  } else {
    const root = path.resolve(cwd, request.atlas);
    const pages: SplitPage[] = [];
    const visited = new Set<string>();
    let metadataBytes = 0;
    let frameCount = 0;
    async function loadAtlas(file: string): Promise<void> {
      let actual: string;
      try {
        actual = await realpath(file);
        const info = await stat(actual);
        if (!info.isFile()) throw new Error('Expected a regular file');
        if (visited.has(actual)) return;
        metadataBytes += info.size;
      } catch {
        throw new AtlasError('INPUT_IO', `Cannot read atlas metadata: ${file}`);
      }
      if (metadataBytes > 16 * 1024 * 1024 || visited.size >= MAX_SPRITES)
        throw new AtlasError('LIMIT_EXCEEDED', 'Atlas metadata limit exceeded');
      visited.add(actual);
      const directory = path.dirname(actual);
      const metadata = parseAtlas(
        (await readInput(actual)).toString('utf8'),
        path.extname(actual).toLowerCase(),
      );
      if (request.image !== undefined && (metadata.sheets.length !== 1 || metadata.related?.length))
        throw new AtlasError('INVALID_OPTIONS', 'An explicit image requires a single atlas page');
      for (const sheet of metadata.sheets) {
        frameCount += sheet.frames.length;
        if (frameCount > MAX_SPRITES || pages.length >= MAX_SPRITES)
          throw new AtlasError('LIMIT_EXCEEDED', 'Atlas frame or page count limit exceeded');
        if (request.image === undefined && !sheet.image)
          throw new AtlasError(
            'INVALID_INPUT',
            'Atlas metadata has no image reference; supply an image explicitly',
          );
        const image = request.image ?? (await relativeFile(directory, sheet.image!));
        pages.push({ ...(await load(image)), ...sheet });
      }
      for (const related of new Set(metadata.related))
        await loadAtlas(await relativeFile(directory, related));
    }
    await loadAtlas(root);
    pageCount = pages.length;
    sprites = splitPixels({ pages, keepTrim });
  }
  profiler?.end('loadAndSplit');
  const files: OutputFile[] = [];
  const names = new Set<string>();
  for (const sprite of sprites) {
    const name = outputName(sprite.id);
    if (names.has(name.toLowerCase()))
      throw new AtlasError('DUPLICATE_ID', `Duplicate split filename: ${name}`);
    names.add(name.toLowerCase());
    files.push({
      name,
      data: await encodeImage(
        sprite.pixels,
        sprite.width,
        sprite.height,
        encoding,
        name,
        profiler?.data.images,
      ),
    });
  }
  profiler?.end('encode');
  return {
    files,
    report: {
      frameCount: sprites.length,
      pageCount,
      ...(profiler ? { profile: profiler.data } : {}),
    },
  };
}
