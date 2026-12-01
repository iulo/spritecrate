#!/usr/bin/env node
import { parseArgs } from 'node:util';
import path from 'node:path';
import {
  pack,
  split,
  writeOutput,
  AtlasError,
  VERSION,
  EXPORT_FORMATS,
  SCALE_METHODS,
} from '@spritecrate/node';
import type { ExportFormat, ScaleMethod, TextureFormat } from '@spritecrate/node';
import { loadConfig } from './config.js';

const help = `SpriteCrate ${VERSION} — texture atlas packer

Usage: spritecrate pack [glob ...] [options]
       spritecrate split <atlas> [--image <file>] [--keep-trim] [options]
       spritecrate split <image> --width <px> --height <px> [--padding <px>] [options]

  --config <file>   JSON configuration (paths relative to this file)
  --out-dir <dir>   Output directory (pack: dist/atlas, split: dist/sprites)
  --name <name>     Atlas basename (default: atlas)
  --format <name>   ${EXPORT_FORMATS.join(' | ')}
  --texture-format <name>  png | jpg | webp (pack)
  --scale <number>         Resize input sprites before packing
  --scale-method <name>    ${SCALE_METHODS.join(' | ')}
  --remove-file-extension  Strip extensions from frame ids
  --no-prepend-folder-name Remove directories from frame ids
  --suffix <text>           Set the multipage filename separator
  --suffix-initial-value <n> Set the first page number
  --keep-trim              Split into the cropped size
  --padding <px>           Grid padding on each side of each cell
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
        'texture-format': { type: 'string' },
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
  if (positionals[0] === 'split') {
    const packFlags = [
      'config',
      'name',
      'format',
      'texture-format',
      'scale',
      'scale-method',
      'remove-file-extension',
      'no-prepend-folder-name',
      'suffix',
      'suffix-initial-value',
    ];
    if (packFlags.some((flag) => values[flag] !== undefined))
      throw new AtlasError('INVALID_OPTIONS', 'Pack options cannot be used with split');
    const input = positionals[1];
    if (!input || positionals.length !== 2)
      throw new AtlasError('INVALID_OPTIONS', 'split requires one atlas or image path');
    const grid = ['width', 'height', 'padding'].some((flag) => values[flag] !== undefined);
    const options = { keepTrim: Boolean(values['keep-trim']) };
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
    ...(values['texture-format'] === undefined
      ? {}
      : { textureFormat: values['texture-format'] as TextureFormat }),
    ...(values['remove-file-extension'] ? { removeFileExtension: true } : {}),
    ...(values['no-prepend-folder-name'] ? { prependFolderName: false } : {}),
    ...(typeof values.suffix === 'string' ? { suffix: values.suffix } : {}),
    ...(values['suffix-initial-value'] === undefined
      ? {}
      : { suffixInitialValue: Number(values['suffix-initial-value']) }),
  };
  const result = await pack({
    inputs,
    cwd: cliInputs.length ? process.cwd() : cwd,
    atlas,
    format: format as ExportFormat,
    scale: values.scale === undefined ? (config.scale ?? 1) : Number(values.scale),
    scaleMethod:
      (values['scale-method'] as ScaleMethod | undefined) ?? config.scaleMethod ?? 'BILINEAR',
  });
  const directory =
    values['out-dir'] !== undefined
      ? path.resolve(values['out-dir'] as string)
      : path.resolve(cwd, config.outDir ?? 'dist/atlas');
  if (!values['dry-run']) await writeOutput(result.files, { directory });
  if (values.json) printResult(result, Boolean(values['dry-run']));
  else {
    process.stdout.write(
      `${values['dry-run'] ? 'Preview' : 'Packed'}: ${result.report.inputCount} sprites → ${result.report.pageCount} pages (${(result.report.occupancy * 100).toFixed(1)}% content occupancy)\n`,
    );
    for (const warning of result.warnings) process.stderr.write(`${warning}\n`);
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
