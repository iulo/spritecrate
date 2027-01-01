import { performance } from 'node:perf_hooks';
import {
  pack as packPixels,
  exportAtlas,
  exportRestrictions,
  resolveOptions,
  AtlasError,
  EXPORT_FORMATS,
} from '@spritecrate/core';
import type { AtlasOptions, ExportFormat, Exporter, OutputFile, Report } from '@spritecrate/core';
import { readInputs, decodeInputs } from './input.js';
import { Profiler, type BuildProfile } from './profile.js';
import { inputKey, type BuiltAtlas } from './incremental.js';
import { writeIncremental, writeOutput } from './output.js';
import { encodeImage, SCALE_METHODS, encodingOptions, type EncodingOptions } from './image.js';
import type { ScaleMethod } from './image.js';
import type { ImageInput } from './input.js';

export interface PackRequest extends EncodingOptions {
  inputs: readonly (string | ImageInput)[];
  cwd?: string;
  atlas?: AtlasOptions;
  format?: ExportFormat | Exporter;
  scale?: number;
  scaleMethod?: ScaleMethod;
}

export interface PackOutput {
  files: OutputFile[];
  report: Report & {
    durationMs: number;
    profile?: BuildProfile;
    cache?: 'hit' | 'miss' | 'forced';
  };
  warnings: string[];
}

export async function pack(request: PackRequest): Promise<PackOutput> {
  return runPack(request);
}

export interface DirectoryOptions {
  directory: string;
  incremental?: boolean;
  force?: boolean;
}

export async function packToDirectory(
  request: PackRequest,
  output: DirectoryOptions,
): Promise<PackOutput> {
  if (
    !output ||
    typeof output.directory !== 'string' ||
    !output.directory ||
    (output.incremental !== undefined && typeof output.incremental !== 'boolean') ||
    (output.force !== undefined && typeof output.force !== 'boolean')
  )
    throw new AtlasError('INVALID_OPTIONS', 'Invalid directory options');
  return runPack(request, { ...output });
}

async function runPack(request: PackRequest, output?: DirectoryOptions): Promise<PackOutput> {
  const start = performance.now();
  const options = resolveOptions(request.atlas);
  const encoding = encodingOptions(request, options.textureFormat);
  const profiler = encoding.profile ? new Profiler() : undefined;
  const warnings: string[] = [];
  const format = request.format ?? 'json-hash';
  const scale = request.scale ?? 1;
  const scaleMethod = request.scaleMethod ?? 'BILINEAR';
  if (!Number.isFinite(scale) || scale <= 0)
    throw new AtlasError('INVALID_OPTIONS', 'scale must be a finite positive number');
  if (!SCALE_METHODS.includes(scaleMethod))
    throw new AtlasError('INVALID_OPTIONS', `Unknown scaleMethod: ${scaleMethod}`);
  if (typeof format !== 'function') {
    if (!EXPORT_FORMATS.includes(format))
      throw new AtlasError('INVALID_OPTIONS', `Unknown format: ${format}`);
    const restrictions = exportRestrictions(format);
    if (options.rotate && !restrictions.rotate) {
      const message = format.startsWith('phaser')
        ? 'Phaser exports require unrotated frames; set rotate to false'
        : `${format} export requires unrotated frames; set rotate to false`;
      throw new AtlasError('INVALID_OPTIONS', message);
    }
    if (!restrictions.trim && options.trim) {
      options.trim = false;
      warnings.push(`${format} export disables trimming`);
    }
  }
  const incremental = Boolean(output?.incremental || output?.force) && typeof format !== 'function';
  const sources = await readInputs(request.inputs, request.cwd ?? process.cwd(), incremental);
  profiler?.end('read');
  async function build(): Promise<BuiltAtlas> {
    if (incremental) profiler?.end('cacheCheck');
    const sprites = await decodeInputs(sources, scale, scaleMethod);
    profiler?.end('decode');
    const result = packPixels({ sprites, options, counterclockwise: format === 'spine' });
    profiler?.end('pack');
    const images: BuiltAtlas['images'] = [];
    const files: OutputFile[] = [];
    for (const page of result.pages) {
      const data = await encodeImage(
        page.pixels,
        page.width,
        page.height,
        options.textureFormat,
        encoding,
        page.image,
        incremental || profiler ? images : undefined,
      );
      files.push({ name: page.image, data });
    }
    profiler?.end('encode');
    files.push(
      ...(typeof format === 'function'
        ? format(result.pages, options.name)
        : exportAtlas(result.pages, format, options.name)),
    );
    if (new Set(files.map((file) => file.name)).size !== files.length)
      throw new AtlasError('INVALID_OPTIONS', 'Exporter produced duplicate output names');
    profiler?.end('export');
    return { files, report: result.report, images };
  }

  let result: BuiltAtlas & { cache?: 'hit' | 'miss' | 'forced' };
  if (output && incremental) {
    const { pngCompressionLevel, pngFilter } = encoding;
    const key = inputKey(sources, {
      options,
      format,
      scale,
      scaleMethod,
      pngCompressionLevel,
      pngFilter,
    });
    result = await writeIncremental(output.directory, { key, force: output.force ?? false, build });
  } else {
    result = await build();
    if (output) await writeOutput(result.files, { directory: output.directory });
  }
  if (output) profiler?.end(result.cache === 'hit' ? 'cacheCheck' : 'write');
  if (profiler) profiler.data.images = result.images;
  return {
    files: result.files,
    report: {
      ...result.report,
      durationMs: performance.now() - start,
      ...(result.cache ? { cache: result.cache } : {}),
      ...(profiler ? { profile: profiler.data } : {}),
    },
    warnings,
  };
}
