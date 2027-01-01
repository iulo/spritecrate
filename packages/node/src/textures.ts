import { AtlasError, type AtlasPage, type OutputFile } from '@spritecrate/core';
import { resolveAstc, type AstcOptions } from './astc.js';
import { resolvePng, type PngOptions, type RasterEncoding } from './image.js';

export const TEXTURE_FORMATS = ['png', 'jpg', 'jpeg', 'webp', 'astc'] as const;
export type TextureFormat = (typeof TEXTURE_FORMATS)[number];

export type TextureOutput =
  | TextureFormat
  | ({ nameSuffix?: string; filename?: string } & (
      | ({ type: 'png' } & PngOptions)
      | ({ type: 'astc' } & AstcOptions)
      | { type: 'jpg' | 'jpeg' | 'webp' }
    ));

export type ResolvedOutput = { filename: string } & (
  | RasterEncoding
  | ({ type: 'astc' } & Required<AstcOptions>)
);
export type PageTexture = ResolvedOutput & { file: string };
export interface OutputPage extends AtlasPage {
  baseName: string;
  textures: readonly PageTexture[];
}
export type PackExporter = (pages: readonly OutputPage[], name: string) => OutputFile[];
export type PageOutputs = Pick<OutputPage, 'baseName' | 'textures'>;

function resolveOne(value: TextureOutput): ResolvedOutput {
  const output: Exclude<TextureOutput, string> =
    typeof value === 'string' ? { type: value } : value;
  if (
    !output ||
    typeof output !== 'object' ||
    Array.isArray(output) ||
    !TEXTURE_FORMATS.includes(output.type)
  )
    throw new AtlasError('INVALID_OPTIONS', 'Expected a texture type or output object');
  const { nameSuffix = '' } = output;
  if (typeof nameSuffix !== 'string' || !/^[a-zA-Z0-9._-]*$/.test(nameSuffix))
    throw new AtlasError('INVALID_OPTIONS', 'Invalid output nameSuffix');
  if (output.filename !== undefined && output.nameSuffix !== undefined)
    throw new AtlasError('INVALID_OPTIONS', 'Choose either filename or nameSuffix');
  const filename =
    output.filename === undefined ? '{page}' + nameSuffix + '.{ext}' : output.filename;
  if (typeof filename !== 'string')
    throw new AtlasError('INVALID_OPTIONS', 'Expected a filename template');
  if (output.type === 'astc') {
    const { type, nameSuffix: _, filename: _file, ...settings } = output;
    return { type, filename, ...resolveAstc(settings) };
  }
  if (output.type === 'png') {
    const { type, nameSuffix: _, filename: _file, ...settings } = output;
    return { type, filename, ...resolvePng(settings) };
  }
  if (Object.keys(output).some((k) => !['type', 'nameSuffix', 'filename'].includes(k)))
    throw new AtlasError('INVALID_OPTIONS', 'Unknown settings for ' + output.type);
  return { type: output.type === 'jpeg' ? 'jpg' : output.type, filename };
}

// Keep the page placeholder until the layout supplies the actual page stem.
function pattern(output: ResolvedOutput): string {
  const ext = output.type === 'astc' ? output.container : output.type;
  let name = output.filename.replaceAll('{type}', output.type).replaceAll('{ext}', ext);
  if (output.type === 'astc') name = name.replaceAll('{blockSize}', output.blockSize);
  if (!/^[A-Za-z0-9._-]*\{page\}[A-Za-z0-9._-]*$/.test(name) || !name.endsWith('.' + ext))
    throw new AtlasError(
      'INVALID_OPTIONS',
      'Expected a flat filename containing {page} once and ending in .' + ext,
    );
  return name;
}

export function resolveOutputs(values: readonly TextureOutput[] = ['png']): ResolvedOutput[] {
  if (!Array.isArray(values) || !values.length)
    throw new AtlasError('INVALID_OPTIONS', 'outputs must be a nonempty array');
  const outputs = Array.from(values, resolveOne);
  const names = new Set<string>();
  for (const output of outputs) {
    output.filename = pattern(output);
    const name = output.filename.toLowerCase();
    if (names.has(name))
      throw new AtlasError(
        'INVALID_OPTIONS',
        'Duplicate texture name. Use distinct filename or nameSuffix values',
        { name },
      );
    names.add(name);
  }
  return outputs;
}

// Every encoder uses the same unmodified page. Only the first file is referenced
// by built-in descriptors. Their own filenames stay tied to the logical page.
export function assignTextures(
  pages: AtlasPage[],
  outputs: readonly ResolvedOutput[],
): OutputPage[] {
  const names = new Set<string>();
  return pages.map((page) => {
    const baseName = page.baseName!;
    const textures = outputs.map((output) => {
      const file = output.filename.replace('{page}', baseName);
      const key = file.toLowerCase();
      if (names.has(key))
        throw new AtlasError('INVALID_OPTIONS', 'Output names overlap across pages', { file });
      names.add(key);
      return { ...output, file };
    });
    const primary = textures[0]!;
    return {
      ...page,
      baseName,
      textures,
      image: primary.file,
      ...(primary.type === 'astc'
        ? {
            pixelFormat:
              'ASTC_' + primary.blockSize + (primary.colorSpace === 'srgb' ? '_SRGB' : ''),
          }
        : {}),
    };
  });
}
