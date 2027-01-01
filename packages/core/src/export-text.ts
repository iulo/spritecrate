import { AtlasError } from './model.js';
import type { AtlasPage, Frame, OutputFile } from './model.js';

export function frameData(frame: Frame): Omit<Frame, 'id'> {
  const { id: _id, ...data } = frame;
  return {
    ...data,
    frame: { ...frame.frame, w: frame.spriteSourceSize.w, h: frame.spriteSourceSize.h },
  };
}

export function descriptorFile(page: AtlasPage, extension: string): string {
  return (page.baseName ?? page.image.replace(/\.[^.]+$/, '')) + '.' + extension;
}

export function textFile(name: string, text: string): OutputFile {
  // Encode UTF-8 without requiring a platform-global TextEncoder.
  const bytes = new Uint8Array(text.length * 3);
  let length = 0;
  for (const char of text) {
    let code = char.codePointAt(0)!;
    if (code >= 0xd800 && code <= 0xdfff) code = 0xfffd;
    if (code < 0x80) bytes[length++] = code;
    else {
      if (code < 0x800) bytes[length++] = 0xc0 | (code >> 6);
      else {
        if (code < 0x10000) bytes[length++] = 0xe0 | (code >> 12);
        else {
          bytes[length++] = 0xf0 | (code >> 18);
          bytes[length++] = 0x80 | ((code >> 12) & 63);
        }
        bytes[length++] = 0x80 | ((code >> 6) & 63);
      }
      bytes[length++] = 0x80 | (code & 63);
    }
  }
  return { name, data: bytes.slice(0, length) };
}

export function jsonFile(name: string, value: unknown): OutputFile {
  const json = `${JSON.stringify(value, null, 2)}\n`.replace(
    /[\u007f-\uffff]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
  return { name, data: Uint8Array.from(json, (char) => char.charCodeAt(0)) };
}

export function xmlText(value: string): string {
  return Array.from(value, (char) => {
    const code = char.codePointAt(0)!;
    if (
      (code < 32 && code !== 9 && code !== 10 && code !== 13) ||
      (code >= 0xd800 && code <= 0xdfff) ||
      code === 0xfffe ||
      code === 0xffff
    )
      throw new AtlasError('INVALID_INPUT', 'Name contains a character unsupported by XML 1.0');
    if (char === '&') return '&amp;';
    if (char === '<') return '&lt;';
    if (char === '>') return '&gt;';
    return code >= 127 || code === 9 || code === 10 || code === 13 ? `&#${code};` : char;
  }).join('');
}

type PlistValue = string | number | boolean | PlistValue[] | { [key: string]: PlistValue };

function plist(value: PlistValue): string {
  if (typeof value === 'string') return `<string>${xmlText(value)}</string>`;
  if (typeof value === 'number') return `<integer>${value}</integer>`;
  if (typeof value === 'boolean') return value ? '<true/>' : '<false/>';
  if (Array.isArray(value)) return `<array>${value.map(plist).join('')}</array>`;
  return `<dict>${Object.entries(value)
    .map(([key, item]) => `<key>${xmlText(key)}</key>${plist(item)}`)
    .join('')}</dict>`;
}

export function plistFile(name: string, value: PlistValue): OutputFile {
  return textFile(
    name,
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple Computer//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">${plist(value)}</plist>
`,
  );
}

export function pixelFormat(image: string): string {
  return /\.jpe?g$/i.test(image) ? 'RGB888' : 'RGBA8888';
}
