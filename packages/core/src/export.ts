import { frameData, jsonFile, replaceExtension, pixelFormat } from './export-text.js';
import { exportAdditional, restrictedFormats } from './export-additional.js';
import { exportCocos } from './export-cocos.js';
import { AtlasError, EXPORT_FORMATS } from './model.js';
import { ATLAS_FORMAT_VERSION } from './version.js';
import type { AtlasPage, ExportFormat, OutputFile } from './model.js';

export function exportAtlas(
  pages: readonly AtlasPage[],
  format: ExportFormat,
  name = 'atlas',
): OutputFile[] {
  if (!EXPORT_FORMATS.includes(format))
    throw new AtlasError('INVALID_OPTIONS', `Unknown format: ${format}`);
  const restrictions = restrictedFormats(format);
  const counterclockwise = format === 'spine';
  if (
    restrictions.rotate &&
    pages.some(
      (page) =>
        Boolean(page.counterclockwise) !== counterclockwise &&
        page.frames.some((frame) => frame.rotated),
    )
  )
    throw new AtlasError(
      'INVALID_OPTIONS',
      `${format} uses ${counterclockwise ? 'counterclockwise' : 'clockwise'} rotation`,
    );
  if (!restrictions.rotate && pages.some((page) => page.frames.some((frame) => frame.rotated))) {
    if (format === 'phaser4' || format === 'phaser3')
      throw new AtlasError('INVALID_OPTIONS', 'Phaser export requires unrotated frames');
    throw new AtlasError('INVALID_OPTIONS', `${format} export requires unrotated frames`);
  }
  if (!restrictions.trim && pages.some((page) => page.frames.some((frame) => frame.trimmed)))
    throw new AtlasError('INVALID_OPTIONS', `${format} export requires untrimmed frames`);
  if (format === 'cocos2d') return exportCocos(pages);
  if (format === 'phaser4' || format === 'phaser3') {
    return [
      jsonFile(`${name}.json`, {
        textures: pages.map((page) => ({
          image: page.image,
          format: page.pixelFormat ?? pixelFormat(page.image),
          size: { w: page.width, h: page.height },
          scale: 1,
          frames: page.frames.map((frame) => ({ filename: frame.id, ...frameData(frame) })),
        })),
        meta: { app: 'SpriteCrate', version: ATLAS_FORMAT_VERSION },
      }),
    ];
  }
  if (format === 'spine') return exportAdditional(pages, format, name);
  if (
    format !== 'json-hash' &&
    format !== 'json-array' &&
    format !== 'pixijs' &&
    format !== 'phaser-hash' &&
    format !== 'phaser-array'
  )
    return exportAdditional(pages, format, name);
  return pages.map((page) =>
    jsonFile(replaceExtension(page.image, 'json'), {
      frames:
        format === 'json-hash' || format === 'pixijs' || format === 'phaser-hash'
          ? Object.fromEntries(page.frames.map((frame) => [frame.id, frameData(frame)]))
          : page.frames.map((frame) => ({ filename: frame.id, ...frameData(frame) })),
      meta: {
        app: 'SpriteCrate',
        version: ATLAS_FORMAT_VERSION,
        image: page.image,
        format: page.pixelFormat ?? pixelFormat(page.image),
        size: { w: page.width, h: page.height },
        scale: 1,
        ...(format === 'pixijs' && pages.length > 1
          ? {
              related_multi_packs: pages
                .filter((other) => other !== page)
                .map((other) => replaceExtension(other.image, 'json')),
            }
          : {}),
      },
    }),
  );
}
