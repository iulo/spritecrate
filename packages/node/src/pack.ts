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
import { loadInputs } from './input.js';
import { encodeImage, SCALE_METHODS } from './image.js';
import type { ScaleMethod } from './image.js';
import type { ImageInput } from './input.js';

export interface PackRequest {
  inputs: readonly (string | ImageInput)[];
  cwd?: string;
  atlas?: AtlasOptions;
  format?: ExportFormat | Exporter;
  scale?: number;
  scaleMethod?: ScaleMethod;
}

export interface PackOutput {
  files: OutputFile[];
  report: Report & { durationMs: number };
  warnings: string[];
}

export async function pack(request: PackRequest): Promise<PackOutput> {
  const start = performance.now();
  const options = resolveOptions(request.atlas);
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
  const sprites = await loadInputs(
    request.inputs,
    request.cwd ?? process.cwd(),
    scale,
    scaleMethod,
  );
  const result = packPixels({ sprites, options, counterclockwise: format === 'spine' });
  const files: OutputFile[] = [];
  for (const page of result.pages) {
    const data = await encodeImage(page.pixels, page.width, page.height, options.textureFormat);
    files.push({ name: page.image, data });
  }
  files.push(
    ...(typeof format === 'function'
      ? format(result.pages, options.name)
      : exportAtlas(result.pages, format, options.name)),
  );
  if (new Set(files.map((file) => file.name)).size !== files.length)
    throw new AtlasError('INVALID_OPTIONS', 'Exporter produced duplicate output names');
  return {
    files,
    report: { ...result.report, durationMs: performance.now() - start },
    warnings: [...warnings, ...result.warnings],
  };
}
