import { parse as parsePlist } from 'plist';
import { SaxesParser } from 'saxes';
import { AtlasError, MAX_SPRITES } from '@spritecrate/core';
import type { Frame, Rect, Size } from '@spritecrate/core';

export interface Sheet {
  image?: string;
  frames: Frame[];
  counterclockwise?: boolean;
}

export interface Metadata {
  sheets: Sheet[];
  related?: string[];
}

type RecordValue = Record<string, unknown>;

function invalid(message: string): never {
  throw new AtlasError('INVALID_INPUT', message);
}

function record(value: unknown): RecordValue {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    invalid('Expected an atlas object');
  return value as RecordValue;
}

function name(value: unknown): string {
  if (typeof value !== 'string' || !value) invalid('Expected a nonempty atlas name');
  return value;
}

function int(value: unknown): number {
  const number = typeof value === 'string' && /^-?\d+$/.test(value) ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isSafeInteger(number))
    invalid('Expected integer atlas coordinates');
  return number;
}

function size(value: RecordValue): Size {
  return { w: int(value.w), h: int(value.h) };
}

function rect(value: RecordValue): Rect {
  return { x: int(value.x), y: int(value.y), ...size(value) };
}

function frame(id: string, bounds: Rect, rotated: boolean, source: Size, crop: Rect): Frame {
  return {
    id,
    frame: rotated ? { ...bounds, w: bounds.h, h: bounds.w } : bounds,
    rotated,
    trimmed: crop.x !== 0 || crop.y !== 0 || crop.w !== source.w || crop.h !== source.h,
    sourceSize: { w: source.w, h: source.h },
    spriteSourceSize: crop,
  };
}

function offsetFrame(id: string, bounds: Rect, rotated: boolean, offsets: RecordValue): Frame {
  const source = { w: int(offsets.oW ?? bounds.w), h: int(offsets.oH ?? bounds.h) };
  const crop = { x: int(offsets.oX ?? 0), y: int(offsets.oY ?? 0), w: bounds.w, h: bounds.h };
  return frame(id, bounds, rotated, source, crop);
}

function jsonSheet(value: RecordValue, image?: string): Sheet {
  const { frames } = value;
  const entries: [string, unknown][] = Array.isArray(frames)
    ? frames.map((item: unknown) => [name(record(item).filename), item])
    : Object.entries(record(frames));
  return {
    ...(image === undefined ? {} : { image }),
    frames: entries.map(([id, item]) => {
      const row = record(item);
      const bounds = rect(record(row.frame));
      if (row.rotated !== undefined && typeof row.rotated !== 'boolean')
        invalid('Invalid rotated flag');
      if (row.trimmed !== undefined && typeof row.trimmed !== 'boolean')
        invalid('Invalid trimmed flag');
      if (row.trimmed && (!row.sourceSize || !row.spriteSourceSize))
        invalid('Missing trim geometry');
      const source = row.sourceSize ? size(record(row.sourceSize)) : bounds;
      const crop = row.spriteSourceSize
        ? rect(record(row.spriteSourceSize))
        : { ...bounds, x: 0, y: 0 };
      return frame(id, bounds, row.rotated === true, source, crop);
    }),
  };
}

function jsonAtlas(value: RecordValue): Metadata {
  if (Array.isArray(value.textures))
    return {
      sheets: value.textures.map((item: unknown) => {
        const page = record(item);
        return jsonSheet(page, name(page.image));
      }),
    };
  const meta = value.meta === undefined ? {} : record(value.meta);
  const related = meta.related_multi_packs;
  if (related !== undefined && !Array.isArray(related)) invalid('Invalid linked atlas list');
  return {
    sheets: [jsonSheet(value, meta.image === undefined ? undefined : name(meta.image))],
    ...(related === undefined ? {} : { related: related.map(name) }),
  };
}

function xmlAtlas(text: string): Metadata {
  const parser = new SaxesParser();
  const sheet: Sheet = { frames: [] };
  parser.on('doctype', () => invalid('TextureAtlas XML does not allow a DOCTYPE'));
  let depth = 0;
  parser.on('closetag', () => {
    depth--;
  });
  parser.on('opentag', ({ name: tag, attributes: a }) => {
    depth++;
    if (
      (depth === 1 && tag !== 'TextureAtlas') ||
      depth > 2 ||
      (depth === 2 && tag === 'TextureAtlas')
    )
      invalid('Expected TextureAtlas XML with a flat sprite list');
    if (tag === 'TextureAtlas') {
      if (a.imagePath !== undefined) sheet.image = name(a.imagePath);
    } else if (tag === 'sprite') {
      sheet.frames.push(offsetFrame(name(a.n), rect(a), a.r === 'y', a));
    } else if (tag === 'SubTexture') {
      const rotated = a.rotated === 'true';
      sheet.frames.push(
        offsetFrame(
          name(a.name),
          {
            x: int(a.x),
            y: int(a.y),
            w: int(rotated ? a.height : a.width),
            h: int(rotated ? a.width : a.height),
          },
          rotated,
          {
            oX: a.frameX === undefined ? 0 : -int(a.frameX),
            oY: a.frameY === undefined ? 0 : -int(a.frameY),
            ...(a.frameWidth === undefined ? {} : { oW: a.frameWidth }),
            ...(a.frameHeight === undefined ? {} : { oH: a.frameHeight }),
          },
        ),
      );
    } else invalid(`Unexpected atlas XML tag: ${tag}`);
    if (sheet.frames.length > MAX_SPRITES)
      throw new AtlasError('LIMIT_EXCEEDED', 'Frame count limit exceeded');
  });
  parser.write(text).close();
  return { sheets: [sheet] };
}

function pairs(value: unknown, length: number): number[] {
  const tokens = name(value)
    .split(',')
    .map((item) => item.trim());
  if (tokens.length !== length) invalid('Invalid atlas coordinate list');
  return tokens.map(int);
}

function plistAtlas(text: string): Metadata {
  // Allow the standard plist header while rejecting internal subsets and custom entities.
  const body = text.replace(
    /<!DOCTYPE\s+plist\s+PUBLIC\s+"-\/\/Apple(?: Computer)?\/\/DTD PLIST 1\.0\/\/EN"\s+"https?:\/\/www\.apple\.com\/DTDs\/PropertyList-1\.0\.dtd"\s*>/i,
    '',
  );
  if (/<!DOCTYPE|<!ENTITY/i.test(body)) invalid('Unsupported plist DOCTYPE');
  const value = record(parsePlist(body));
  const meta = record(value.meta ?? value.metadata ?? {});
  const image = meta.image ?? meta.textureFileName;
  const frames = Object.entries(record(value.frames)).map(([id, item]) => {
    const row = record(item);
    if (meta.format !== 3) return offsetFrame(id, rect(row), false, row);
    const [x, y, w, h] = pairs(name(row.textureRect).replace(/[{}]/g, ''), 4) as [
      number,
      number,
      number,
      number,
    ];
    const [sw, sh] = pairs(name(row.spriteSourceSize).replace(/[{}]/g, ''), 2) as [number, number];
    const [ox, oy] = name(row.spriteOffset).replace(/[{}]/g, '').split(',').map(Number);
    const crop = { x: int(ox! + (sw - w) / 2), y: int((sh - h) / 2 - oy!), w, h };
    return frame(id, { x, y, w, h }, row.textureRotated === true, { w: sw, h: sh }, crop);
  });
  return { sheets: [{ frames, ...(image === undefined ? {} : { image: name(image) }) }] };
}

function spineAtlas(text: string): Metadata {
  const sheets: Sheet[] = [];
  for (const block of text.trim().split(/\r?\n[\t ]*\r?\n/)) {
    const [image, ...lines] = block.split(/\r?\n/);
    const sheet: Sheet = { image: name(image?.trim()), frames: [], counterclockwise: true };
    let region: { id: string; fields: Map<string, string> } | undefined;
    function finish() {
      if (!region) return;
      const { id, fields } = region;
      const bounds = fields.has('bounds')
        ? pairs(fields.get('bounds'), 4)
        : [...pairs(fields.get('xy'), 2), ...pairs(fields.get('size'), 2)];
      const [x, y, w, h] = bounds as [number, number, number, number];
      const [left, bottom, sw, sh] = (
        fields.has('offsets')
          ? pairs(fields.get('offsets'), 4)
          : [
              ...(fields.has('offset') ? pairs(fields.get('offset'), 2) : [0, 0]),
              ...(fields.has('orig') ? pairs(fields.get('orig'), 2) : [w, h]),
            ]
      ) as [number, number, number, number];
      const rotation = fields.get('rotate') ?? 'false';
      if (!['true', '90', 'false', '0'].includes(rotation))
        invalid(`Unsupported Spine rotation: ${rotation}`);
      const index = fields.get('index');
      const key = index === undefined || int(index) === -1 ? id : `${id}_${index}`;
      sheet.frames.push(
        frame(
          key,
          { x, y, w, h },
          rotation === 'true' || rotation === '90',
          { w: sw, h: sh },
          { x: left, y: sh - bottom - h, w, h },
        ),
      );
    }
    for (const line of lines) {
      const colon = line.indexOf(':');
      if (colon >= 0) region?.fields.set(line.slice(0, colon).trim(), line.slice(colon + 1).trim());
      else {
        finish();
        region = { id: name(line.trim()), fields: new Map() };
      }
    }
    finish();
    sheets.push(sheet);
  }
  return { sheets };
}

export function parseAtlas(text: string, extension: string): Metadata {
  try {
    const source = text.trim();
    if (extension === '.atlas') return spineAtlas(source);
    if (extension === '.plist' || /<plist[\s>]/.test(source.slice(0, 512)))
      return plistAtlas(source);
    if (source.startsWith('<')) return xmlAtlas(source);
    return jsonAtlas(record(JSON.parse(source)));
  } catch (error) {
    if (error instanceof AtlasError) throw error;
    throw new AtlasError('INVALID_INPUT', 'Cannot parse atlas metadata', {
      reason: error instanceof Error ? error.message : String(error),
    });
  }
}
