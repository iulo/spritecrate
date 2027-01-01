import {
  frameData,
  jsonFile,
  pixelFormat,
  plistFile,
  replaceExtension,
  textFile,
  xmlText,
} from './export-text.js';
import { AtlasError } from './model.js';
import type { AtlasPage, ExportFormat, Frame, OutputFile } from './model.js';
import { ATLAS_FORMAT_VERSION } from './version.js';

export function restrictedFormats(format: ExportFormat): { trim: boolean; rotate: boolean } {
  const trim = format !== 'old-css' && format !== 'egret2d';
  const rotate =
    trim &&
    ![
      'phaser4',
      'phaser3',
      'phaser-hash',
      'phaser-array',
      'godot-atlas',
      'godot-tileset',
      'uikit',
      'unity3d',
    ].includes(format);
  return { trim, rotate };
}

function xml(page: AtlasPage, starling: boolean): OutputFile {
  const attr = (value: string) => xmlText(value).replaceAll('"', '&quot;');
  const rows = page.frames.map((frame) => {
    const { x, y, w, h } = frame.frame;
    const crop = frame.spriteSourceSize;
    const source = frame.sourceSize;
    const id = attr(frame.id);
    if (starling) {
      const bounds = `x="${x}" y="${y}" width="${w}" height="${h}"`;
      const trim = frame.trimmed
        ? ` frameX="${-crop.x}" frameY="${-crop.y}" frameWidth="${source.w}" frameHeight="${source.h}"`
        : '';
      return `  <SubTexture name="${id}" ${bounds}${trim}${frame.rotated ? ' rotated="true"' : ''}/>`;
    }
    const trim = frame.trimmed
      ? ` oX="${crop.x}" oY="${crop.y}" oW="${source.w}" oH="${source.h}"`
      : '';
    return `  <sprite n="${id}" x="${x}" y="${y}" w="${crop.w}" h="${crop.h}" pX="0.5" pY="0.5"${trim}${frame.rotated ? ' r="y"' : ''}/>`;
  });
  const meta = starling ? '' : ` scale="1" format="${pixelFormat(page.image)}"`;
  return textFile(
    replaceExtension(page.image, 'xml'),
    `<?xml version="1.0" encoding="UTF-8"?>
<TextureAtlas imagePath="${attr(page.image)}" width="${page.width}" height="${page.height}"${meta}>
${rows.join('\n')}
</TextureAtlas>
`,
  );
}

function css(page: AtlasPage): OutputFile {
  const rows = page.frames.map((frame) => {
    const { x, y, w, h } = frame.frame;
    // Escape the entire CSS identifier, including path separators and leading digits.
    const selector = Array.from(frame.id, (char) => `\\${char.codePointAt(0)!.toString(16)} `).join(
      '',
    );
    const rotate = frame.rotated
      ? `transform-origin:0 0;transform:translateY(${w}px) rotate(-90deg);`
      : '';
    const trim = frame.trimmed
      ? `margin-left:${frame.spriteSourceSize.x}px;margin-top:${frame.spriteSourceSize.y}px;`
      : '';
    return `.${selector}{display:inline-block;overflow:hidden;background:url(${JSON.stringify(page.image)}) no-repeat ${-x}px ${-y}px;width:${w}px;height:${h}px;${rotate}${trim}}`;
  });
  return textFile(replaceExtension(page.image, 'css'), `${rows.join('\n')}\n`);
}

function godot(page: AtlasPage, tileset: boolean): OutputFile {
  return jsonFile(replaceExtension(page.image, tileset ? 'tpset' : 'tpsheet'), {
    textures: [
      {
        image: page.image,
        size: { w: page.width, h: page.height },
        sprites: page.frames.map((frame) => ({
          filename: frame.id,
          region: frame.frame,
          margin: {
            x: frame.spriteSourceSize.x,
            y: frame.spriteSourceSize.y,
            w: frame.sourceSize.w - frame.frame.w,
            h: frame.sourceSize.h - frame.frame.h,
          },
        })),
      },
    ],
    meta: {
      app: 'https://github.com/iulo/spritecrate',
      version: ATLAS_FORMAT_VERSION,
      format: pixelFormat(page.image),
    },
  });
}

function spine(pages: readonly AtlasPage[], name: string): OutputFile {
  const sections = pages.map((page) => {
    const rows = [
      page.image,
      `size: ${page.width},${page.height}`,
      `format: ${pixelFormat(page.image)}`,
      'filter: Nearest,Nearest',
      'repeat: none',
    ];
    for (const frame of page.frames) {
      if (frame.id.trim() !== frame.id || /[:\r\n]/.test(frame.id))
        throw new AtlasError('INVALID_INPUT', 'Sprite id cannot be represented in a Spine atlas', {
          id: frame.id,
        });
      const { x, y } = frame.frame;
      const crop = frame.spriteSourceSize;
      const source = frame.sourceSize;
      rows.push(
        frame.id,
        `  rotate: ${frame.rotated}`,
        `  xy: ${x},${y}`,
        `  size: ${crop.w},${crop.h}`,
        `  orig: ${source.w},${source.h}`,
        `  offset: ${crop.x},${source.h - crop.y - crop.h}`,
        '  index: -1',
      );
    }
    return rows.join('\n');
  });
  return textFile(`${name}.atlas`, `\n${sections.join('\n\n')}\n`);
}

function unity(page: AtlasPage): OutputFile {
  const rows = page.frames.map(({ id, frame, spriteSourceSize: crop, sourceSize: source }) => {
    const escaped = id
      .replace(/[%#:;\r\n]/g, (char) => encodeURIComponent(char))
      .replaceAll('/', '-');
    const pivotX = (source.w / 2 - crop.x) / frame.w;
    const pivotY = 1 - (source.h / 2 - crop.y) / frame.h;
    return `${escaped};${frame.x};${page.height - frame.y - frame.h};${frame.w};${frame.h}; ${pivotX};${pivotY}; 0;0;0;0`;
  });
  if (new Set(rows.map((row) => row.split(';')[0])).size !== rows.length)
    throw new AtlasError('DUPLICATE_ID', 'Unity filename escaping produced duplicate sprite names');
  return textFile(
    replaceExtension(page.image, 'tpsheet'),
    `# Sprite sheet data for Unity (TexturePacker Importer)
:format=40300
:texture=${page.image}
:size=${page.width}x${page.height}
:pivotpoints=enabled
:borders=disabled

${rows.join('\n')}
`,
  );
}

export function exportAdditional(
  pages: readonly AtlasPage[],
  format: ExportFormat,
  name: string,
): OutputFile[] {
  if (format === 'spine') return [spine(pages, name)];
  return pages.map((page) => {
    const frames = <T>(convert: (frame: Frame) => T) =>
      Object.fromEntries(page.frames.map((frame) => [frame.id, convert(frame)]));
    switch (format) {
      case 'xml':
      case 'starling':
        return xml(page, format === 'starling');
      case 'css':
      case 'old-css':
        return css(page);
      case 'godot-atlas':
      case 'godot-tileset':
        return godot(page, format === 'godot-tileset');
      case 'unity3d':
        return unity(page);
      case 'uikit':
        return plistFile(replaceExtension(page.image, 'plist'), {
          frames: frames(({ frame, spriteSourceSize: crop, sourceSize: source }) => ({
            ...frame,
            oX: crop.x,
            oY: crop.y,
            oW: source.w,
            oH: source.h,
          })),
          meta: { image: page.image, width: page.width, height: page.height },
        });
      case 'egret2d':
        return jsonFile(replaceExtension(page.image, 'json'), {
          file: page.image,
          frames: frames(({ frame }) => ({ ...frame, hw: frame.w / 2, hh: frame.h / 2 })),
        });
      case 'unreal':
        return jsonFile(replaceExtension(page.image, 'paper2dsprites'), {
          frames: frames((frame) => ({ ...frameData(frame), pivot: { x: 0.5, y: 0.5 } })),
          meta: {
            app: 'https://github.com/iulo/spritecrate',
            version: ATLAS_FORMAT_VERSION,
            image: page.image,
            format: pixelFormat(page.image),
            size: { w: page.width, h: page.height },
            scale: 1,
            target: 'paper2d',
          },
        });
      default:
        throw new AtlasError('INVALID_OPTIONS', `Unknown format: ${format}`);
    }
  });
}
