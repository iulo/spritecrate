import sharp from 'sharp';
import type { ImageStats } from './profile.js';
import { methods, ResizeStrategy } from '@jimp/plugin-resize';
import { AtlasError, MAX_IMAGE_PIXELS } from '@spritecrate/core';
import type { Sprite, TextureFormat } from '@spritecrate/core';

export const SCALE_METHODS = [
  'BILINEAR',
  'NEAREST_NEIGHBOR',
  'BICUBIC',
  'HERMITE',
  'BEZIER',
] as const;
export type ScaleMethod = (typeof SCALE_METHODS)[number];

function isAnimatedPng(bytes: Uint8Array): boolean {
  // Sharp decodes the default image of an APNG as an ordinary PNG.
  // acTL must precede the first IDAT in an animated PNG.
  const chunks = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const type = chunks.getUint32(offset + 4);
    if (type === 0x6163544c) return true; // acTL
    if (type === 0x49444154) return false; // IDAT
    offset += 12 + chunks.getUint32(offset);
  }
  return false;
}

export async function decodeImage(
  source: { id: string; data: Uint8Array },
  scale: number,
  scaleMethod: ScaleMethod,
  checkPixels: (original: number, resized: number) => void,
): Promise<Sprite> {
  try {
    const image = sharp(source.data, { limitInputPixels: MAX_IMAGE_PIXELS, failOn: 'warning' });
    const metadata = await image.metadata();
    if (
      !['png', 'jpeg', 'webp'].includes(metadata.format ?? '') ||
      (metadata.pages ?? 1) !== 1 ||
      (metadata.format === 'png' && isAnimatedPng(source.data))
    )
      throw new AtlasError('INVALID_INPUT', `Expected static PNG, JPEG or WebP: ${source.id}`);
    const rotated = (metadata.orientation ?? 1) >= 5;
    const originalWidth = rotated ? metadata.height : metadata.width;
    const originalHeight = rotated ? metadata.width : metadata.height;
    const w = Math.max(1, Math.round(originalWidth * scale));
    const h = Math.max(1, Math.round(originalHeight * scale));
    if (!Number.isSafeInteger(w * h) || w * h > MAX_IMAGE_PIXELS)
      throw new AtlasError('LIMIT_EXCEEDED', `Scaled image is too large: ${source.id}`);
    checkPixels(originalWidth * originalHeight, w * h);
    const { data, info } = await image
      .autoOrient()
      .toColourspace('srgb')
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    if (w === info.width && h === info.height)
      return {
        id: source.id,
        width: w,
        height: h,
        pixels: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
      };

    // Jimp's cubic methods require at least two source samples on each axis.
    const mode =
      (info.width === 1 || info.height === 1) && scaleMethod !== 'NEAREST_NEIGHBOR'
        ? ResizeStrategy.BILINEAR
        : ResizeStrategy[scaleMethod];
    // The resize plugin works directly on a bitmap. No Jimp codecs or instance methods are needed.
    const input = { bitmap: { data, width: info.width, height: info.height } };
    const { bitmap } = methods.resize(input as Parameters<typeof methods.resize>[0], {
      w,
      h,
      mode,
    });
    return {
      id: source.id,
      width: w,
      height: h,
      pixels: new Uint8Array(bitmap.data.buffer, bitmap.data.byteOffset, bitmap.data.byteLength),
    };
  } catch (error) {
    if (error instanceof AtlasError) throw error;
    throw new AtlasError('DECODE_FAILED', `Cannot decode or resize image: ${source.id}`, {
      id: source.id,
      reason: error instanceof Error ? error.message : String(error),
    });
  }
}

export type PngFilter = 'auto' | 'on' | 'off';
export interface EncodingOptions {
  pngCompressionLevel?: number;
  pngFilter?: PngFilter;
  profile?: boolean;
}

export function encodingOptions(
  request: EncodingOptions,
  format: TextureFormat,
): Required<EncodingOptions> {
  if (
    format !== 'png' &&
    (request.pngCompressionLevel !== undefined || request.pngFilter !== undefined)
  )
    throw new AtlasError('INVALID_OPTIONS', 'PNG options require PNG output');
  const { pngCompressionLevel = 9, pngFilter = 'auto', profile = false } = request;
  if (!Number.isInteger(pngCompressionLevel) || pngCompressionLevel < 0 || pngCompressionLevel > 9)
    throw new AtlasError('INVALID_OPTIONS', 'pngCompressionLevel must be an integer in [0, 9]');
  if (!['auto', 'on', 'off'].includes(pngFilter))
    throw new AtlasError('INVALID_OPTIONS', 'pngFilter must be auto, on or off');
  if (typeof profile !== 'boolean')
    throw new AtlasError('INVALID_OPTIONS', 'profile must be boolean');
  return { pngCompressionLevel, pngFilter, profile };
}

export async function encodeImage(
  pixels: Uint8Array,
  width: number,
  height: number,
  format: TextureFormat,
  options: Required<EncodingOptions>,
  name: string,
  stats?: ImageStats[],
): Promise<Uint8Array> {
  const image = sharp(pixels, { raw: { width, height, channels: 4 } });
  let filter: 'on' | 'off' | undefined;
  let bytes: Buffer;
  switch (format) {
    case 'png': {
      const { pngCompressionLevel: compressionLevel, pngFilter } = options;
      if (pngFilter === 'auto') {
        const [unfiltered, filtered] = await Promise.all([
          image.clone().png({ compressionLevel, adaptiveFiltering: false }).toBuffer(),
          image.clone().png({ compressionLevel, adaptiveFiltering: true }).toBuffer(),
        ]);
        filter = filtered.length < unfiltered.length ? 'on' : 'off';
        bytes = filter === 'on' ? filtered : unfiltered;
      } else {
        filter = pngFilter;
        bytes = await image
          .png({ compressionLevel, adaptiveFiltering: filter === 'on' })
          .toBuffer();
      }
      break;
    }
    case 'webp':
      bytes = await image.webp({ lossless: true }).toBuffer();
      break;
    case 'jpeg':
    case 'jpg':
      bytes = await image
        .flatten({ background: '#000000' })
        .jpeg({ quality: 90, chromaSubsampling: '4:4:4' })
        .toBuffer();
      break;
  }
  stats?.push({
    name,
    rawBytes: pixels.byteLength,
    encodedBytes: bytes.length,
    ...(filter ? { pngFilter: filter } : {}),
  });
  return new Uint8Array(bytes);
}
