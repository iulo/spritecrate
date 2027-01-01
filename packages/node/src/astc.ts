import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { AtlasError, type OutputFile, type Sprite } from '@spritecrate/core';
import { decodeImage } from './image.js';

const run = promisify(execFile);
// Order follows the contiguous OpenGL KHR ASTC enums, not the order of texel counts.
export const ASTC_BLOCKS = [
  '4x4',
  '5x4',
  '5x5',
  '6x5',
  '6x6',
  '8x5',
  '8x6',
  '8x8',
  '10x5',
  '10x6',
  '10x8',
  '10x10',
  '12x10',
  '12x12',
] as const;
export const ASTC_QUALITIES = [
  'fastest',
  'fast',
  'medium',
  'thorough',
  'verythorough',
  'exhaustive',
] as const;
export interface AstcOptions {
  blockSize?: (typeof ASTC_BLOCKS)[number];
  quality?: (typeof ASTC_QUALITIES)[number];
  colorSpace?: 'linear' | 'srgb';
  flipY?: boolean;
  premultiply?: boolean;
  minimumPsnr?: number;
}
export interface AstcPackOptions extends AstcOptions {
  /** Replace the fallback with a KTX texture and reference it directly. */
  only?: boolean;
}
export interface AstcReport extends Required<AstcOptions> {
  sourceKind: 'image' | 'rgba';
  source?: string;
  output: string;
  width: number;
  height: number;
  encoderVersion: string;
  sourceSha256: string;
  ktxSha256: string;
  ktxBytes: number;
  psnr: number;
  maxDifference: number;
  channelsOver32: number;
  comparedChannels: number;
}

export interface AstcOutput {
  file: OutputFile;
  report: AstcReport;
}

const defaults: Required<AstcOptions> = {
  blockSize: '4x4',
  quality: 'thorough',
  colorSpace: 'linear',
  flipY: false,
  premultiply: false,
  minimumPsnr: 0,
};

function resolveAstc(value: boolean | AstcOptions | undefined): Required<AstcOptions> | undefined {
  if (value === undefined || value === false) return;
  if (
    value !== true &&
    (!value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      Object.keys(value).some((key) => !Object.hasOwn(defaults, key)))
  )
    throw new AtlasError('INVALID_OPTIONS', 'Expected astc boolean or ASTC options');
  const options = { ...defaults, ...(value === true ? {} : value) };
  if (
    !ASTC_BLOCKS.includes(options.blockSize) ||
    !ASTC_QUALITIES.includes(options.quality) ||
    !['linear', 'srgb'].includes(options.colorSpace) ||
    typeof options.flipY !== 'boolean' ||
    typeof options.premultiply !== 'boolean' ||
    !Number.isFinite(options.minimumPsnr) ||
    options.minimumPsnr < 0 ||
    options.minimumPsnr > 100
  )
    throw new AtlasError(
      'INVALID_OPTIONS',
      'Invalid ASTC block size, quality, color space, transform or minimum PSNR',
    );
  return options;
}

export function resolvePackAstc(
  value: boolean | AstcPackOptions | undefined,
): Required<AstcPackOptions> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const { only = false, ...options } = value;
    if (typeof only !== 'boolean')
      throw new AtlasError('INVALID_OPTIONS', 'astc.only must be boolean');
    return { ...resolveAstc(options)!, only };
  }
  const options = resolveAstc(value);
  return options ? { ...options, only: false } : undefined;
}

export interface Encoder {
  program: string;
  version: string;
  identity: string;
}

export async function astcEncoder(): Promise<Encoder> {
  // Executable selection belongs to the host, never a downloaded project config.
  const program = process.env.ASTCENC ? path.resolve(process.env.ASTCENC) : 'astcenc';
  let identity: string;
  try {
    const { stdout } = await run(program, ['-version'], { timeout: 10000, windowsHide: true });
    identity = stdout.split(/\r?\n/)[0]!.trim();
  } catch {
    throw new AtlasError(
      'ASTC_FAILED',
      'Cannot run astcenc. Install Arm astcenc on PATH or set ASTCENC to its executable.',
    );
  }
  const version = /^astcenc v(\d+\.\d+\.\d+)(?:,|\s|$)/.exec(identity)?.[1];
  if (!version) throw new AtlasError('ASTC_FAILED', 'Unrecognized astcenc version');
  return { program, version, identity };
}

const magic = Buffer.from('ab4b5458203131bb0d0a1a0a', 'hex');
function validateKtx(
  data: Buffer,
  width: number,
  height: number,
  options: Required<AstcOptions>,
): void {
  const fail = () => {
    throw new AtlasError('ASTC_FAILED', 'Invalid ASTC KTX 1 header, dimensions or block data');
  };
  if (data.length < 68 || !data.subarray(0, 12).equals(magic)) fail();
  const format =
    (options.colorSpace === 'srgb' ? 0x93d0 : 0x93b0) + ASTC_BLOCKS.indexOf(options.blockSize);
  const fields = [0x04030201, 0, 1, 0, format, 0x1908, width, height, 0, 0, 1, 1];
  if (fields.some((n, i) => data.readUInt32LE(12 + i * 4) !== n)) fail();
  const offset = 64 + data.readUInt32LE(60);
  const [w, h] = options.blockSize.split('x').map(Number);
  const size = Math.ceil(width / w!) * Math.ceil(height / h!) * 16;
  if (offset % 4 || offset + 4 + size !== data.length || data.readUInt32LE(offset) !== size) fail();
}

// Compare visible colors over black and white. Ignore nearly transparent padding.
// Straight-alpha data needs composition here; premultiplied samples already include alpha.
function compare(reference: Uint8Array, decoded: Uint8Array, premultiplied: boolean) {
  let squared = 0,
    comparedChannels = 0,
    maxDifference = 0,
    channelsOver32 = 0;
  for (let i = 0; i < reference.length; i += 4) {
    const a = reference[i + 3]! / 255,
      b = decoded[i + 3]! / 255;
    if (a <= 4 / 255 && b <= 4 / 255) continue;
    for (let c = 0; c < 3; c++) {
      const x = reference[i + c]! * (premultiplied ? 1 : a);
      const y = decoded[i + c]! * (premultiplied ? 1 : b);
      for (const bg of [0, 255]) {
        const diff = Math.abs(Math.min(255, x + bg * (1 - a)) - Math.min(255, y + bg * (1 - b)));
        squared += diff * diff;
        comparedChannels++;
        maxDifference = Math.max(maxDifference, diff);
        if (diff > 32) channelsOver32++;
      }
    }
  }
  const psnr = squared ? 10 * Math.log10((255 * 255 * comparedChannels) / squared) : 100;
  return { psnr, maxDifference, channelsOver32, comparedChannels };
}

function sha(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

// astcenc accepts uncompressed BGRA TGA. The origin flag flips the rows
// without another pixel buffer. No PNG encoder is needed for the input.
function tga(rgba: Uint8Array, width: number, height: number, flipY: boolean): Buffer {
  const file = Buffer.alloc(18 + rgba.length);
  file[2] = 2;
  file.writeUInt16LE(width, 12);
  file.writeUInt16LE(height, 14);
  file[16] = 32;
  file[17] = flipY ? 0x08 : 0x28;
  for (let i = 0; i < rgba.length; i += 4) {
    file[i + 18] = rgba[i + 2]!;
    file[i + 19] = rgba[i + 1]!;
    file[i + 20] = rgba[i]!;
    file[i + 21] = rgba[i + 3]!;
  }
  return file;
}

export async function encodeAstcPage(
  name: string,
  source: OutputFile | undefined,
  page: Pick<Sprite, 'width' | 'height' | 'pixels'>,
  options: Required<AstcOptions>,
  encoder: Encoder,
): Promise<AstcOutput> {
  const { width, height, pixels } = page;
  if (width > 65535 || height > 65535)
    throw new AtlasError('LIMIT_EXCEEDED', 'ASTC input exceeds TGA dimensions');
  const srgb = options.colorSpace === 'srgb';
  const dir = await mkdtemp(path.join(tmpdir(), 'spritecrate-astc-'));
  try {
    const input = path.join(dir, 'source.tga'),
      output = path.join(dir, 'page.ktx'),
      decoded = path.join(dir, 'decoded.png');
    // Never change the fallback image or the pixels passed to custom exporters.
    const rgba = options.premultiply ? new Uint8Array(pixels) : pixels;
    if (options.premultiply) {
      for (let i = 0; i < rgba.length; i += 4)
        for (let c = 0; c < 3; c++) rgba[i + c] = Math.round((rgba[i + c]! * rgba[i + 3]!) / 255);
    }
    await writeFile(input, tga(rgba, width, height, options.flipY));
    const execOptions = { windowsHide: true, maxBuffer: 1024 * 1024 };
    await run(
      encoder.program,
      [
        srgb ? '-cs' : '-cl',
        input,
        output,
        options.blockSize,
        '-' + options.quality,
        '-j',
        '2',
        '-silent',
      ],
      execOptions,
    );
    const bytes = await readFile(output);
    validateKtx(bytes, width, height, options);
    await run(
      encoder.program,
      [srgb ? '-ds' : '-dl', output, decoded, '-j', '2', '-silent'],
      execOptions,
    );
    const { data, info } = await sharp(decoded, { limitInputPixels: width * height })
      .ensureAlpha()
      .flip(options.flipY)
      .raw()
      .toBuffer({ resolveWithObject: true });
    if (
      info.width !== width ||
      info.height !== height ||
      info.channels !== 4 ||
      data.length !== rgba.length
    )
      throw new AtlasError('ASTC_FAILED', 'Decoded ASTC dimensions changed');
    const metrics = compare(rgba, data, options.premultiply);
    if (metrics.psnr < options.minimumPsnr)
      throw new AtlasError('ASTC_FAILED', 'ASTC quality below minimum PSNR: ' + name, {
        psnr: metrics.psnr,
        minimumPsnr: options.minimumPsnr,
      });
    return {
      file: { name, data: new Uint8Array(bytes) },
      report: {
        sourceKind: source ? 'image' : 'rgba',
        ...(source ? { source: source.name } : {}),
        output: name,
        width,
        height,
        ...options,
        encoderVersion: encoder.version,
        sourceSha256: sha(source?.data ?? pixels),
        ktxSha256: sha(bytes),
        ktxBytes: bytes.length,
        ...metrics,
      },
    };
  } catch (error) {
    if (error instanceof AtlasError) throw error;
    throw new AtlasError('ASTC_FAILED', 'ASTC encoding or verification failed: ' + name, {
      reason: error instanceof Error ? error.message : String(error),
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Encode a finalized image after a pipeline-specific crop or quantization step. */
export async function encodeAstc(
  source: OutputFile,
  options: AstcOptions = {},
): Promise<AstcOutput> {
  const settings = resolveAstc(options);
  if (!settings) throw new AtlasError('INVALID_OPTIONS', 'Expected ASTC options');
  if (
    !source ||
    typeof source.name !== 'string' ||
    !source.name ||
    !(source.data instanceof Uint8Array)
  )
    throw new AtlasError('INVALID_INPUT', 'Expected a named encoded image');
  const snapshot = { name: source.name, data: new Uint8Array(source.data) };
  const sprite = await decodeImage(
    { id: snapshot.name, data: snapshot.data },
    1,
    'BILINEAR',
    () => {},
  );
  return encodeAstcPage(
    snapshot.name + '.astc.ktx',
    snapshot,
    sprite,
    settings,
    await astcEncoder(),
  );
}
