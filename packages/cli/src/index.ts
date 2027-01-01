#!/usr/bin/env node
import { parseArgs } from 'node:util';
import path from 'node:path';
import {
  pack,
  packToDirectory,
  split,
  writeOutput,
  AtlasError,
  VERSION,
  EXPORT_FORMATS,
  SCALE_METHODS,
  TEXTURE_FORMATS,
} from '@spritecrate/node';
import type {
  ExportFormat,
  ScaleMethod,
  TextureFormat,
  TextureOutput,
  PngOptions,
  BuildProfile,
  PngFilter,
  AstcOptions,
} from '@spritecrate/node';
import { loadConfig } from './config.js';

const help = `SpriteCrate ${VERSION} — texture atlas packer

Usage: spritecrate pack [glob ...] [options]
       spritecrate split <atlas> [--image <file>] [--keep-trim] [options]
       spritecrate split <image> --width <px> --height <px> [--padding <px>] [options]

  --config <file>   JSON configuration (paths relative to this file)
  --out-dir <dir>   Output directory (pack: dist/atlas, split: dist/sprites)
  --name <name>     Atlas basename (default: atlas)
  --format <name>   ${EXPORT_FORMATS.join(' | ')}
  --outputs <list>  Comma-separated textures (png, webp, jpg, astc). First is referenced by metadata. Default: png
  --scale <number>         Resize input sprites before packing
  --scale-method <name>    ${SCALE_METHODS.join(' | ')}
  --remove-file-extension  Strip extensions from frame ids
  --no-prepend-folder-name Remove directories from frame ids
  --suffix <text>           Set the multipage filename separator
  --suffix-initial-value <n> Set the first page number
  --keep-trim              Split into the cropped size
  --padding <px>           Grid padding on each side of each cell
  --png-level <0-9>  Lossless PNG compression level (default: 9)
  --png-filter <mode>  auto (smaller file), on or off
  Use --outputs astc for KTX only or --outputs png,astc for both. Requires astcenc.
  Encoder flags apply to all selected outputs of that type.
  --astc-container <name>   ASTC container (ktx)
  --astc-block <size>       2D block size (default: 4x4)
  --astc-quality <preset>   fastest, fast, medium, thorough (default), verythorough, exhaustive
  --astc-color-space <mode> linear (default) or srgb
  --astc-flip-y             Flip KTX vertically
  --astc-premultiply        Premultiply KTX alpha
  --astc-min-psnr <dB>      Reject pages below this threshold (default: 0)
  --incremental    Skip verified unchanged pack outputs
  --force          Rebuild and refresh the pack cache
  --profile        Report stage times, raw/encoded bytes and PNG filters
  --dry-run        Process without writing files
  --json           Emit one JSON result to stdout
  --help           Show help
  --version        Show version
`;

async function main(): Promise<void> {
  let args: ReturnType<typeof parseArgs>;
  try {
    args = parseArgs({
      allowPositionals: true,
      options: {
        config: { type: 'string' },
        'out-dir': { type: 'string' },
        name: { type: 'string' },
        format: { type: 'string' },
        outputs: { type: 'string' },
        scale: { type: 'string' },
        'scale-method': { type: 'string' },
        'remove-file-extension': { type: 'boolean' },
        'no-prepend-folder-name': { type: 'boolean' },
        suffix: { type: 'string' },
        'suffix-initial-value': { type: 'string' },
        width: { type: 'string' },
        height: { type: 'string' },
        padding: { type: 'string' },
        'keep-trim': { type: 'boolean' },
        image: { type: 'string' },
        'png-level': { type: 'string' },
        'png-filter': { type: 'string' },
        'astc-container': { type: 'string' },
        'astc-block': { type: 'string' },
        'astc-quality': { type: 'string' },
        'astc-color-space': { type: 'string' },
        'astc-flip-y': { type: 'boolean' },
        'astc-premultiply': { type: 'boolean' },
        'astc-min-psnr': { type: 'string' },
        incremental: { type: 'boolean' },
        force: { type: 'boolean' },
        profile: { type: 'boolean' },
        'dry-run': { type: 'boolean' },
        json: { type: 'boolean' },
        help: { type: 'boolean' },
        version: { type: 'boolean' },
      },
    });
  } catch (error) {
    throw new AtlasError(
      'INVALID_OPTIONS',
      error instanceof Error ? error.message : 'Invalid arguments',
    );
  }
  const { values, positionals } = args;
  if (values.help || process.argv.length === 2) {
    process.stdout.write(help);
    return;
  }
  if (values.version) {
    process.stdout.write(`${VERSION}\n`);
    return;
  }
  const level = values['png-level'];
  if (level !== undefined && (typeof level !== 'string' || !/^\d$/.test(level)))
    throw new AtlasError('INVALID_OPTIONS', '--png-level must be a digit from 0 to 9');
  const png: PngOptions = {};
  if (level !== undefined) png.compressionLevel = Number(level);
  if (typeof values['png-filter'] === 'string') png.filter = values['png-filter'] as PngFilter;
  const hasAstcFlag = Object.keys(values).some((key) => key.startsWith('astc-'));
  if (positionals[0] === 'split') {
    const packFlags = [
      'config',
      'incremental',
      'force',
      'name',
      'format',
      'outputs',
      'scale',
      'scale-method',
      'remove-file-extension',
      'no-prepend-folder-name',
      'suffix',
      'suffix-initial-value',
    ];
    if (hasAstcFlag || packFlags.some((flag) => values[flag] !== undefined))
      throw new AtlasError('INVALID_OPTIONS', 'Pack options cannot be used with split');
    const input = positionals[1];
    if (!input || positionals.length !== 2)
      throw new AtlasError('INVALID_OPTIONS', 'split requires one atlas or image path');
    const grid = ['width', 'height', 'padding'].some((flag) => values[flag] !== undefined);
    const options = {
      png,
      profile: Boolean(values.profile),
      keepTrim: Boolean(values['keep-trim']),
    };
    if (grid && (values.image !== undefined || values['keep-trim']))
      throw new AtlasError('INVALID_OPTIONS', 'Grid splitting does not use --image or --keep-trim');
    const result = await split(
      grid
        ? {
            ...options,
            image: input,
            grid: {
              width: Number(values.width),
              height: Number(values.height),
              ...(values.padding === undefined ? {} : { padding: Number(values.padding) }),
            },
          }
        : {
            ...options,
            atlas: input,
            ...(typeof values.image === 'string' ? { image: values.image } : {}),
          },
    );
    const directory = path.resolve((values['out-dir'] as string) ?? 'dist/sprites');
    if (!values['dry-run']) await writeOutput(result.files, { directory, kind: 'sprites' });
    if (values.json) printResult(result, Boolean(values['dry-run']));
    else
      process.stdout.write(
        `${values['dry-run'] ? 'Preview' : 'Split'}: ${result.report.frameCount} sprites from ${result.report.pageCount} pages\n`,
      );
    if (!values.json) printProfile(result.report.profile);
    return;
  }
  if (positionals[0] !== 'pack')
    throw new AtlasError('INVALID_OPTIONS', 'Expected command: pack or split');
  if (
    ['width', 'height', 'padding', 'keep-trim', 'image'].some((flag) => values[flag] !== undefined)
  )
    throw new AtlasError('INVALID_OPTIONS', 'Split options cannot be used with pack');
  const { config, cwd } = await loadConfig(values.config as string | undefined);
  const cliInputs = positionals.slice(1);
  const inputs = cliInputs.length ? cliInputs : (config.inputs ?? []);
  const format = values.format ?? config.format ?? 'json-hash';
  if (!EXPORT_FORMATS.includes(format as ExportFormat))
    throw new AtlasError('INVALID_OPTIONS', `Unknown format: ${String(format)}`);
  const atlas = {
    ...config.atlas,
    ...(values.name !== undefined ? { name: values.name as string } : {}),
    ...(values['remove-file-extension'] ? { removeFileExtension: true } : {}),
    ...(values['no-prepend-folder-name'] ? { prependFolderName: false } : {}),
    ...(typeof values.suffix === 'string' ? { suffix: values.suffix } : {}),
    ...(values['suffix-initial-value'] === undefined
      ? {}
      : { suffixInitialValue: Number(values['suffix-initial-value']) }),
  };
  const astc: AstcOptions = {};
  if (typeof values['astc-container'] === 'string')
    astc.container = values['astc-container'] as 'ktx';
  if (values['astc-flip-y']) astc.flipY = true;
  if (values['astc-premultiply']) astc.premultiply = true;
  if (typeof values['astc-block'] === 'string')
    astc.blockSize = values['astc-block'] as NonNullable<AstcOptions['blockSize']>;
  if (typeof values['astc-quality'] === 'string')
    astc.quality = values['astc-quality'] as NonNullable<AstcOptions['quality']>;
  if (typeof values['astc-color-space'] === 'string')
    astc.colorSpace = values['astc-color-space'] as NonNullable<AstcOptions['colorSpace']>;
  if (typeof values['astc-min-psnr'] === 'string') {
    if (!values['astc-min-psnr'].trim())
      throw new AtlasError('INVALID_OPTIONS', 'Expected a minimum PSNR');
    astc.minimumPsnr = Number(values['astc-min-psnr']);
  }
  const selected: TextureOutput[] =
    typeof values.outputs === 'string'
      ? values.outputs.split(',').map((value) => {
          const type = value.trim() as TextureFormat;
          if (!TEXTURE_FORMATS.includes(type))
            throw new AtlasError('INVALID_OPTIONS', 'Unknown texture output: ' + value);
          return type;
        })
      : (config.outputs ?? ['png']);
  const outputs = selected.map((entry): Exclude<TextureOutput, string> => {
    const output: Exclude<TextureOutput, string> =
      typeof entry === 'string' ? { type: entry } : entry;
    if (output.type === 'astc') return { ...output, ...astc };
    if (output.type === 'png') return { ...output, ...png };
    return output;
  });
  if (hasAstcFlag && !outputs.some((output) => output.type === 'astc'))
    throw new AtlasError('INVALID_OPTIONS', 'ASTC options require astc in --outputs');
  if (Object.keys(png).length && !outputs.some((output) => output.type === 'png'))
    throw new AtlasError('INVALID_OPTIONS', 'PNG options require png in --outputs');
  const request = {
    outputs,
    profile: Boolean(values.profile ?? config.profile),
    inputs,
    cwd: cliInputs.length ? process.cwd() : cwd,
    atlas,
    format: format as ExportFormat,
    scale: values.scale === undefined ? (config.scale ?? 1) : Number(values.scale),
    scaleMethod:
      (values['scale-method'] as ScaleMethod | undefined) ?? config.scaleMethod ?? 'BILINEAR',
  };
  const directory =
    values['out-dir'] !== undefined
      ? path.resolve(values['out-dir'] as string)
      : path.resolve(cwd, config.outDir ?? 'dist/atlas');
  const result = values['dry-run']
    ? await pack(request)
    : await packToDirectory(request, {
        directory,
        incremental: Boolean(values.incremental ?? config.incremental),
        force: Boolean(values.force ?? config.force),
      });
  if (values.json) printResult(result, Boolean(values['dry-run']));
  else {
    process.stdout.write(
      `${values['dry-run'] ? 'Preview' : result.report.cache === 'hit' ? 'Reused' : 'Packed'}: ${result.report.inputCount} sprites → ${result.report.pageCount} pages (${(result.report.occupancy * 100).toFixed(1)}% content occupancy)\n`,
    );
    for (const page of result.report.astc ?? []) {
      process.stdout.write(
        `${page.output} · ASTC ${page.blockSize}, ${page.ktxBytes} bytes, PSNR ${page.psnr.toFixed(2)} dB\n`,
      );
    }
    if (result.report.cache) process.stdout.write('Cache: ' + result.report.cache + '\n');
    printProfile(result.report.profile);
    for (const warning of result.warnings) process.stderr.write(`${warning}\n`);
  }
}

function printProfile(profile?: BuildProfile): void {
  if (!profile) return;
  process.stdout.write(
    Object.entries(profile.timingsMs)
      .map(([stage, time]) => stage + ' ' + time.toFixed(2) + ' ms')
      .join(', ') + '\n',
  );
  for (const image of profile.images) {
    process.stdout.write(
      image.name +
        ' ' +
        image.rawBytes +
        ' raw bytes → ' +
        image.encodedBytes +
        ' bytes' +
        (image.pngFilter ? ' (PNG filter ' + image.pngFilter + ')' : '') +
        '\n',
    );
  }
}

function printResult(
  result: { files: { name: string; data: Uint8Array }[]; report: object; warnings?: string[] },
  dryRun: boolean,
): void {
  const files = result.files.map((file) => ({ name: file.name, bytes: file.data.length }));
  process.stdout.write(
    `${JSON.stringify({ ok: true, dryRun, files, report: result.report, warnings: result.warnings ?? [] })}\n`,
  );
}

try {
  await main();
} catch (error) {
  const code = error instanceof AtlasError ? error.code : 'INTERNAL_ERROR';
  const message = error instanceof Error ? error.message : String(error);
  const details = error instanceof AtlasError ? error.details : {};
  if (process.argv.includes('--json'))
    process.stdout.write(`${JSON.stringify({ ok: false, error: { code, message, details } })}\n`);
  process.stderr.write(`${code}: ${message}\n`);
  process.exitCode =
    code === 'INVALID_OPTIONS'
      ? 2
      : [
            'NO_INPUT',
            'INVALID_INPUT',
            'DUPLICATE_ID',
            'DECODE_FAILED',
            'IMAGE_TOO_LARGE',
            'LIMIT_EXCEEDED',
            'INPUT_IO',
          ].includes(code)
        ? 3
        : 1;
}
