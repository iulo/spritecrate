import { AtlasError, MAX_IMAGE_PIXELS, MAX_SPRITES, MAX_TOTAL_PIXELS } from './model.js';
import type { Frame, Rect, Size, Sprite } from './model.js';

export type PixelImage = Omit<Sprite, 'id'>;
export interface GridOptions {
  width: number;
  height: number;
  /** Padding on each side of every cell. */
  padding?: number;
}
export interface SplitPage extends PixelImage {
  frames: readonly Frame[];
  /** Spine stores its rotated regions counterclockwise. */
  counterclockwise?: boolean;
}
export type SplitRequest = { keepTrim?: boolean } & (
  | { pages: readonly SplitPage[] }
  | { image: PixelImage; grid: GridOptions }
);

function inside(rect: Rect, size: Size): boolean {
  const { x, y, w, h } = rect;
  return (
    [x, y, w, h].every(Number.isSafeInteger) &&
    x >= 0 &&
    y >= 0 &&
    w > 0 &&
    h > 0 &&
    x + w <= size.w &&
    y + h <= size.h
  );
}

function gridFrames(image: PixelImage, { width, height, padding = 0 }: GridOptions): Frame[] {
  if (
    ![width, height, padding].every(Number.isSafeInteger) ||
    width < 1 ||
    height < 1 ||
    padding < 0
  )
    throw new AtlasError(
      'INVALID_OPTIONS',
      'Grid dimensions must be positive integers and padding nonnegative',
    );
  const strideX = width + padding * 2;
  const strideY = height + padding * 2;
  const columns = Math.floor(image.width / strideX);
  const rows = Math.floor(image.height / strideY);
  const count = columns * rows;
  if (count > MAX_SPRITES) throw new AtlasError('LIMIT_EXCEEDED', 'Grid cell count limit exceeded');
  return Array.from({ length: count }, (_, index) => ({
    id: String(index).padStart(String(count).length, '0'),
    frame: {
      x: (index % columns) * strideX + padding,
      y: Math.floor(index / columns) * strideY + padding,
      w: width,
      h: height,
    },
    rotated: false,
    trimmed: false,
    spriteSourceSize: { x: 0, y: 0, w: width, h: height },
    sourceSize: { w: width, h: height },
  }));
}

export function split(request: SplitRequest): Sprite[] {
  const pages: readonly SplitPage[] =
    'pages' in request
      ? request.pages
      : [{ ...request.image, frames: gridFrames(request.image, request.grid) }];
  const ids = new Set<string>();
  const jobs: { page: SplitPage; frame: Frame; target: Rect; size: Size }[] = [];
  let outputPixels = 0;
  let inputPixels = 0;
  for (const page of pages) {
    const pageSize = { w: page.width, h: page.height };
    const area = page.width * page.height;
    inputPixels += area;
    if (area > MAX_IMAGE_PIXELS || inputPixels > MAX_TOTAL_PIXELS)
      throw new AtlasError('LIMIT_EXCEEDED', 'Atlas pixel limit exceeded');
    if (
      !inside({ x: 0, y: 0, ...pageSize }, pageSize) ||
      !(page.pixels instanceof Uint8Array) ||
      page.pixels.length !== area * 4
    )
      throw new AtlasError('INVALID_INPUT', 'Invalid atlas pixels');
    for (const frame of page.frames) {
      if (jobs.length >= MAX_SPRITES)
        throw new AtlasError('LIMIT_EXCEEDED', 'Frame count limit exceeded');
      const { id, rotated, spriteSourceSize: crop, sourceSize: source } = frame;
      if (typeof id !== 'string' || !id)
        throw new AtlasError('INVALID_INPUT', 'Frame must have a name');
      if (ids.has(id)) throw new AtlasError('DUPLICATE_ID', `Duplicate frame: ${id}`, { id });
      ids.add(id);
      if (
        ![source.w, source.h].every(Number.isSafeInteger) ||
        !inside(frame.frame, pageSize) ||
        !inside(crop, source) ||
        crop.w !== (rotated ? frame.frame.h : frame.frame.w) ||
        crop.h !== (rotated ? frame.frame.w : frame.frame.h)
      )
        throw new AtlasError('INVALID_INPUT', `Invalid frame geometry: ${id}`, { id });
      const target = request.keepTrim ? { ...crop, x: 0, y: 0 } : crop;
      const size = request.keepTrim ? { w: crop.w, h: crop.h } : source;
      const area = size.w * size.h;
      outputPixels += area;
      if (area > MAX_IMAGE_PIXELS || outputPixels > MAX_TOTAL_PIXELS)
        throw new AtlasError('LIMIT_EXCEEDED', 'Split image pixel limit exceeded');
      jobs.push({ page, frame, target, size });
    }
  }
  if (!jobs.length) throw new AtlasError('NO_INPUT', 'No frames to split');
  return jobs.map(({ page, frame, target, size }) => {
    const pixels = new Uint8Array(size.w * size.h * 4);
    for (let y = 0; y < target.h; y++) {
      const destination = ((target.y + y) * size.w + target.x) * 4;
      const row = ((frame.frame.y + y) * page.width + frame.frame.x) * 4;
      if (!frame.rotated) {
        pixels.set(page.pixels.subarray(row, row + target.w * 4), destination);
        continue;
      }
      for (let x = 0; x < target.w; x++) {
        const sx = page.counterclockwise ? y : target.h - 1 - y;
        const sy = page.counterclockwise ? target.w - 1 - x : x;
        const source = ((frame.frame.y + sy) * page.width + frame.frame.x + sx) * 4;
        pixels.set(page.pixels.subarray(source, source + 4), destination + x * 4);
      }
    }
    return { id: frame.id, width: size.w, height: size.h, pixels };
  });
}
