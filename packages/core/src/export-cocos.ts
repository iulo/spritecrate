import { replaceExtension, plistFile, pixelFormat } from './export-text.js';
import type { AtlasPage, OutputFile } from './model.js';

export function exportCocos(pages: readonly AtlasPage[]): OutputFile[] {
  return pages.map((page) => {
    const frames = Object.fromEntries(
      page.frames.map((frame) => {
        const crop = frame.spriteSourceSize;
        const source = frame.sourceSize;
        // Cocos offsets are measured from the source center, with positive Y up.
        const offsetX = crop.x + crop.w / 2 - source.w / 2;
        const offsetY = source.h / 2 - crop.y - crop.h / 2;
        return [
          frame.id,
          {
            aliases: [],
            spriteOffset: `{${offsetX},${offsetY}}`,
            spriteSize: `{${crop.w},${crop.h}}`,
            spriteSourceSize: `{${source.w},${source.h}}`,
            // Match TexturePacker: rectangle dimensions stay logical when rotated.
            textureRect: `{{${frame.frame.x},${frame.frame.y}},{${crop.w},${crop.h}}}`,
            textureRotated: frame.rotated,
          },
        ];
      }),
    );
    return plistFile(replaceExtension(page.image, 'plist'), {
      frames,
      metadata: {
        format: 3,
        pixelFormat: pixelFormat(page.image),
        premultiplyAlpha: false,
        realTextureFileName: page.image,
        textureFileName: page.image,
        size: `{${page.width},${page.height}}`,
      },
    });
  });
}
