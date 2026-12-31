// Exhaustive small-sample solver used to cross-validate the CP-SAT model.
// Grid placement is exact for the deliberately tiny synthetic fixtures.
import { normalizeCase, objectiveFor, verifyLayout } from './common.mjs';

function canPlace(rows, binWidth, binHeight, width, height, x, y) {
  if (x < 0 || y < 0 || x + width > binWidth || y + height > binHeight) return false;
  const mask = ((1n << BigInt(width)) - 1n) << BigInt(x);
  for (let dy = 0; dy < height; dy++) if ((rows[y + dy] & mask) !== 0n) return false;
  return true;
}

function place(rows, width, height, x, y) {
  const mask = ((1n << BigInt(width)) - 1n) << BigInt(x);
  for (let dy = 0; dy < height; dy++) rows[y + dy] |= mask;
}

function remove(rows, width, height, x, y) {
  const mask = ((1n << BigInt(width)) - 1n) << BigInt(x);
  for (let dy = 0; dy < height; dy++) rows[y + dy] ^= mask;
}

function findPacking(spec, binWidth, binHeight) {
  const count = spec.derived.length;
  const totalArea = spec.totalRectangleArea;
  if (totalArea > binWidth * binHeight) return null;
  const order = spec.derived
    .map((rectangle, index) => ({ ...rectangle, index }))
    .sort(
      (a, b) =>
        b.w * b.h - a.w * a.h ||
        Math.max(b.w, b.h) - Math.max(a.w, a.h) ||
        b.w - a.w ||
        a.index - b.index,
    );
  if (order.some((rectangle) => rectangle.w > binWidth || rectangle.h > binHeight)) return null;
  const rows = new Array(binHeight).fill(0n);
  const chosen = new Array(count);
  const search = (position) => {
    if (position === count) return true;
    const rectangle = order[position];
    for (let y = 0; y <= binHeight - rectangle.h; y++) {
      for (let x = 0; x <= binWidth - rectangle.w; x++) {
        if (!canPlace(rows, binWidth, binHeight, rectangle.w, rectangle.h, x, y)) continue;
        place(rows, rectangle.w, rectangle.h, x, y);
        chosen[rectangle.index] = { x, y, w: rectangle.w, h: rectangle.h };
        if (search(position + 1)) return true;
        remove(rows, rectangle.w, rectangle.h, x, y);
      }
    }
    return false;
  };
  return search(0) ? chosen : null;
}

export function bruteForceOptimal(specInput) {
  const spec = normalizeCase(specInput);
  if (!spec.fits) return { feasible: false, objective: null, placements: null, checkedPairs: 0 };
  const candidates = [];
  for (let width = spec.minWidth; width <= spec.options.maxWidth; width++) {
    for (let height = spec.minHeight; height <= spec.options.maxHeight; height++) {
      const binWidth = width - spec.offset;
      const binHeight = height - spec.offset;
      if (binWidth > spec.binMaxWidth || binHeight > spec.binMaxHeight) continue;
      if (binWidth * binHeight < spec.totalRectangleArea) continue;
      candidates.push({
        width,
        height,
        binWidth,
        binHeight,
        objective: objectiveFor(spec, width, height),
      });
    }
  }
  candidates.sort(
    (a, b) =>
      a.objective - b.objective ||
      a.binWidth * a.binHeight - b.binWidth * b.binHeight ||
      a.width - b.width,
  );
  let checkedPairs = 0;
  for (const candidate of candidates) {
    checkedPairs++;
    const placements = findPacking(spec, candidate.binWidth, candidate.binHeight);
    if (!placements) continue;
    const verification = verifyLayout(spec, { placements });
    if (!verification.valid)
      throw new Error(`Brute force produced invalid layout: ${verification.errors.join('; ')}`);
    return {
      feasible: true,
      objective: verification.objective,
      width: verification.width,
      height: verification.height,
      placements,
      checkedPairs,
    };
  }
  return { feasible: false, objective: null, placements: null, checkedPairs };
}
