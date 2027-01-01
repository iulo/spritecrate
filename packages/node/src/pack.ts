import { astcEncoder, encodeAstcPage, type AstcReport } from './astc.js';
import {
  assignTextures,
  resolveOutputs,
  type TextureOutput,
  type PackExporter,
  type PageOutputs,
} from './textures.js';
import { performance } from 'node:perf_hooks';
import {
  pack as packPixels,
  exportAtlas,
  exportRestrictions,
  resolveOptions,
  AtlasError,
  EXPORT_FORMATS,
} from '@spritecrate/core';
import type { AtlasOptions, ExportFormat, OutputFile, Report } from '@spritecrate/core';
import { readInputs, decodeInputs } from './input.js';
import { Profiler, type BuildProfile } from './profile.js';
import { inputKey, type BuiltAtlas } from './incremental.js';
import { writeIncremental, writeAtlas, validateFiles } from './output.js';
import { encodeImage, SCALE_METHODS } from './image.js';
import type { ScaleMethod } from './image.js';
import type { ImageInput } from './input.js';

export interface PackRequest {
  inputs: readonly (string | ImageInput)[];
  cwd?: string;
  /** The first texture is referenced by metadata. Defaults to ['png']. */
  outputs?: readonly TextureOutput[];
  profile?: boolean;
  atlas?: AtlasOptions;
  format?: ExportFormat | PackExporter;
  scale?: number;
  scaleMethod?: ScaleMethod;
}

export interface PackOutput {
  files: OutputFile[];
  report: Report & {
    durationMs: number;
    outputs: PageOutputs[];
    profile?: BuildProfile;
    astc?: AstcReport[];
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
  for (const key of ['astc', 'pngFilter', 'pngCompressionLevel', 'textureFormat']) {
    if (Object.hasOwn(request, key))
      throw new AtlasError('INVALID_OPTIONS', 'Move ' + key + ' into outputs');
  }
  const outputs = resolveOutputs(request.outputs);
  const profiler = Profiler.start(request.profile);
  const warnings: string[] = [];
  const format = request.format ?? 'json-hash';
  if (
    outputs[0]!.type === 'astc' &&
    typeof format === 'string' &&
    ![
      'json-hash',
      'json-array',
      'phaser3',
      'phaser4',
      'phaser-hash',
      'phaser-array',
      'pixijs',
    ].includes(format)
  )
    throw new AtlasError(
      'INVALID_OPTIONS',
      'An ASTC primary texture requires JSON metadata or a custom exporter',
    );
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
  const encoder = outputs.some((t) => t.type === 'astc')
    ? await astcEncoder(incremental)
    : undefined;
  if (encoder) profiler?.end('astcSetup');
  async function build(): Promise<BuiltAtlas> {
    if (incremental) profiler?.end('cacheCheck');
    const sprites = await decodeInputs(sources, scale, scaleMethod);
    profiler?.end('decode');
    const result = packPixels({ sprites, options, counterclockwise: format === 'spine' });
    profiler?.end('pack');
    const images: BuiltAtlas['images'] = [];
    const pages = assignTextures(result.pages, outputs);
    const files: OutputFile[][] = outputs.map(() => []);
    const textures: AstcReport[] = [];
    // Encode fallbacks first so the KTX report can identify the matching PNG,
    // even when KTX is primary. Return files in the declared output order.
    const pngIndex = outputs.findIndex((output) => output.type === 'png');
    for (const [index, output] of outputs.entries()) {
      if (output.type === 'astc') continue;
      for (const page of pages) {
        const name = page.textures[index]!.file;
        const data = await encodeImage(
          page.pixels,
          page.width,
          page.height,
          output,
          name,
          incremental || profiler ? images : undefined,
        );
        files[index]!.push({ name, data });
      }
    }
    if (outputs.some((o) => o.type !== 'astc')) profiler?.end('encode');
    if (encoder) {
      for (const [index, output] of outputs.entries()) {
        if (output.type !== 'astc') continue;
        const { type: _type, nameSuffix: _suffix, ...settings } = output;
        for (const [i, page] of pages.entries()) {
          const name = page.textures[index]!.file;
          const { file, report } = await encodeAstcPage(
            name,
            files[pngIndex]?.[i],
            page,
            settings,
            encoder,
          );
          if (profiler || incremental)
            images.push({ name, rawBytes: page.pixels.byteLength, encodedBytes: file.data.length });
          files[index]!.push(file);
          textures.push(report);
        }
      }
      profiler?.end('astc');
    }
    const artifacts = files.flat();
    artifacts.push(
      ...(typeof format === 'function'
        ? format(pages, options.name)
        : exportAtlas(pages, format, options.name)),
    );
    validateFiles(artifacts);
    profiler?.end('export');
    return {
      files: artifacts,
      report: {
        ...result.report,
        outputs: pages.map(({ baseName, textures }) => ({ baseName, textures })),
      },
      images,
      ...(textures.length ? { astc: textures } : {}),
    };
  }

  let result: BuiltAtlas & { cache?: 'hit' | 'miss' | 'forced' };
  if (output && incremental) {
    const key = inputKey(sources, {
      options,
      format,
      scale,
      scaleMethod,
      outputs,
      encoder: encoder?.identity,
    });
    result = await writeIncremental(output.directory, { key, force: output.force ?? false, build });
  } else {
    result = await build();
    if (output) await writeAtlas(output.directory, result);
  }
  if (output) profiler?.end(result.cache === 'hit' ? 'cacheCheck' : 'write');
  if (profiler) profiler.data.images = result.images;
  return {
    files: result.files,
    report: {
      ...result.report,
      ...(result.astc ? { astc: result.astc } : {}),
      durationMs: performance.now() - start,
      ...(result.cache ? { cache: result.cache } : {}),
      ...(profiler ? { profile: profiler.data } : {}),
    },
    warnings,
  };
}
