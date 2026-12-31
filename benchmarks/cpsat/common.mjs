// Shared geometry, independent verification and lower bounds for the offline
// CP-SAT single-page packing benchmark. Only anonymous rectangle data is used.

export function ceilDiv(value, divisor) {
  return Math.ceil(value / divisor);
}

export function normalizeCase(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('Case must be an object');
  if (!Array.isArray(input.rectangles) || input.rectangles.length === 0)
    throw new Error('Case needs at least one rectangle');
  const rectangles = input.rectangles.map((rectangle, index) => {
    if (!rectangle || typeof rectangle !== 'object')
      throw new Error(`Rectangle ${index} must be an object`);
    const { width, height } = rectangle;
    if (!Number.isSafeInteger(width) || width < 1)
      throw new Error(`Rectangle ${index} width must be a positive integer`);
    if (!Number.isSafeInteger(height) || height < 1)
      throw new Error(`Rectangle ${index} height must be a positive integer`);
    return { width, height };
  });
  const raw = input.options ?? {};
  const integer = (key, min, fallback) => {
    const value = raw[key] ?? fallback;
    if (!Number.isSafeInteger(value) || value < min)
      throw new Error(`Option ${key} must be an integer >= ${min}`);
    return value;
  };
  const options = {
    maxWidth: integer('maxWidth', 1, undefined),
    maxHeight: integer('maxHeight', 1, undefined),
    padding: integer('padding', 0, 0),
    border: integer('border', 0, 0),
    extrude: integer('extrude', 0, 0),
    blockWidth: integer('blockWidth', 1, 1),
    blockHeight: integer('blockHeight', 1, 1),
  };
  const metric =
    input.metric ?? (options.blockWidth === 1 && options.blockHeight === 1 ? 'pixels' : 'blocks');
  if (metric !== 'pixels' && metric !== 'blocks')
    throw new Error('metric must be pixels or blocks');
  if (metric === 'pixels' && (options.blockWidth !== 1 || options.blockHeight !== 1))
    throw new Error('pixel metric requires blockWidth = blockHeight = 1');
  const derived = rectangles.map((rectangle) => ({
    w: rectangle.width + 2 * options.extrude + options.padding,
    h: rectangle.height + 2 * options.extrude + options.padding,
  }));
  const binMaxWidth = options.maxWidth - 2 * options.border + options.padding;
  const binMaxHeight = options.maxHeight - 2 * options.border + options.padding;
  const minBinWidth = Math.max(...derived.map((rectangle) => rectangle.w));
  const minBinHeight = Math.max(...derived.map((rectangle) => rectangle.h));
  const offset = 2 * options.border - options.padding;
  const minWidth = minBinWidth + offset;
  const minHeight = minBinHeight + offset;
  const fits = minBinWidth <= binMaxWidth && minBinHeight <= binMaxHeight;
  return {
    id: input.id ?? 'anonymous',
    rectangles,
    options,
    metric,
    derived,
    binMaxWidth,
    binMaxHeight,
    minBinWidth,
    minBinHeight,
    minWidth,
    minHeight,
    offset,
    totalRectangleArea: derived.reduce((sum, rectangle) => sum + rectangle.w * rectangle.h, 0),
    fits,
  };
}

export function objectiveFor(spec, width, height) {
  return Math.ceil(width / spec.options.blockWidth) * Math.ceil(height / spec.options.blockHeight);
}

export function verifyLayout(specInput, layout) {
  const spec = specInput.derived ? specInput : normalizeCase(specInput);
  const errors = [];
  if (!layout || typeof layout !== 'object' || !Array.isArray(layout.placements))
    return { valid: false, errors: ['layout.placements must be an array'] };
  const placements = layout.placements;
  if (placements.length !== spec.derived.length)
    errors.push(`expected ${spec.derived.length} placements, got ${placements.length}`);
  let usedWidth = 0;
  let usedHeight = 0;
  const normalized = [];
  for (let index = 0; index < placements.length; index++) {
    const placement = placements[index];
    const expected = spec.derived[index];
    if (!placement || typeof placement !== 'object') {
      errors.push(`placement ${index} must be an object`);
      continue;
    }
    const { x, y, w, h } = placement;
    if (![x, y, w, h].every((value) => Number.isSafeInteger(value))) {
      errors.push(`placement ${index} must use integer coordinates and dimensions`);
      continue;
    }
    if (!expected) continue;
    if (w !== expected.w || h !== expected.h)
      errors.push(
        `placement ${index} dimensions ${w}x${h} do not match expected ${expected.w}x${expected.h}`,
      );
    if (x < 0 || y < 0) errors.push(`placement ${index} has negative origin ${x},${y}`);
    if (x + w > spec.binMaxWidth || y + h > spec.binMaxHeight)
      errors.push(`placement ${index} exceeds bin limits ${spec.binMaxWidth}x${spec.binMaxHeight}`);
    usedWidth = Math.max(usedWidth, x + w);
    usedHeight = Math.max(usedHeight, y + h);
    normalized.push({ x, y, w, h });
  }
  for (let i = 0; i < normalized.length; i++) {
    const a = normalized[i];
    for (let j = i + 1; j < normalized.length; j++) {
      const b = normalized[j];
      if (a.x + a.w > b.x && b.x + b.w > a.x && a.y + a.h > b.y && b.y + b.h > a.y)
        errors.push(`placements ${i} and ${j} overlap`);
    }
  }
  if (usedWidth === 0 || usedHeight === 0) errors.push('layout has no positive extent');
  const width = usedWidth + spec.offset;
  const height = usedHeight + spec.offset;
  if (width < 1 || height < 1) errors.push(`invalid output dimensions ${width}x${height}`);
  if (width > spec.options.maxWidth || height > spec.options.maxHeight)
    errors.push(
      `output ${width}x${height} exceeds limits ${spec.options.maxWidth}x${spec.options.maxHeight}`,
    );
  if (layout.width !== undefined && layout.width !== width)
    errors.push(`reported width ${layout.width} does not match layout extent ${width}`);
  if (layout.height !== undefined && layout.height !== height)
    errors.push(`reported height ${layout.height} does not match layout extent ${height}`);
  const valid = errors.length === 0;
  const objective = valid ? objectiveFor(spec, width, height) : null;
  return {
    valid,
    errors,
    width: valid ? width : null,
    height: valid ? height : null,
    usedWidth,
    usedHeight,
    objective,
    pixels: valid ? width * height : null,
  };
}

export function computeAreaLowerBound(specInput) {
  const spec = specInput.derived ? specInput : normalizeCase(specInput);
  if (!spec.fits)
    return {
      feasible: false,
      lowerBound: null,
      totalArea: spec.totalRectangleArea,
      minBinWidth: spec.minBinWidth,
      minBinHeight: spec.minBinHeight,
      binMaxWidth: spec.binMaxWidth,
      binMaxHeight: spec.binMaxHeight,
    };
  let lowerBound = Infinity;
  let bestWidth = null;
  let bestHeight = null;
  for (let binWidth = spec.minBinWidth; binWidth <= spec.binMaxWidth; binWidth++) {
    const binHeight = Math.max(spec.minBinHeight, Math.ceil(spec.totalRectangleArea / binWidth));
    if (binHeight > spec.binMaxHeight) continue;
    const width = binWidth + spec.offset;
    const height = binHeight + spec.offset;
    if (width < 1 || height < 1) continue;
    const objective = objectiveFor(spec, width, height);
    if (objective < lowerBound) {
      lowerBound = objective;
      bestWidth = width;
      bestHeight = height;
    }
  }
  return {
    feasible: Number.isFinite(lowerBound),
    lowerBound: Number.isFinite(lowerBound) ? lowerBound : null,
    totalArea: spec.totalRectangleArea,
    minBinWidth: spec.minBinWidth,
    minBinHeight: spec.minBinHeight,
    binMaxWidth: spec.binMaxWidth,
    binMaxHeight: spec.binMaxHeight,
    witnessWidth: bestWidth,
    witnessHeight: bestHeight,
  };
}

export function largestEmptyRectangle(specInput, layout) {
  const spec = specInput.derived ? specInput : normalizeCase(specInput);
  const verification = verifyLayout(spec, layout);
  if (!verification.valid)
    throw new Error(`Cannot measure invalid layout: ${verification.errors.join('; ')}`);
  const usedWidth = verification.usedWidth;
  const usedHeight = verification.usedHeight;
  const xsSet = new Set([0, usedWidth]);
  const ysSet = new Set([0, usedHeight]);
  for (const placement of layout.placements) {
    xsSet.add(placement.x);
    xsSet.add(placement.x + placement.w);
    ysSet.add(placement.y);
    ysSet.add(placement.y + placement.h);
  }
  const xs = [...xsSet].filter((value) => value >= 0 && value <= usedWidth).sort((a, b) => a - b);
  const ys = [...ysSet].filter((value) => value >= 0 && value <= usedHeight).sort((a, b) => a - b);
  const nx = xs.length - 1;
  const ny = ys.length - 1;
  if (nx <= 0 || ny <= 0) return { x: 0, y: 0, width: 0, height: 0, area: 0 };
  const xIndex = new Map(xs.map((value, index) => [value, index]));
  const yIndex = new Map(ys.map((value, index) => [value, index]));
  const free = Array.from({ length: ny }, () => new Array(nx).fill(true));
  for (const placement of layout.placements) {
    const x0 = xIndex.get(placement.x);
    const x1 = xIndex.get(placement.x + placement.w);
    const y0 = yIndex.get(placement.y);
    const y1 = yIndex.get(placement.y + placement.h);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) free[y][x] = false;
  }
  let best = { x: 0, y: 0, width: 0, height: 0, area: 0 };
  for (let top = 0; top < ny; top++) {
    const columnFree = new Array(nx).fill(true);
    for (let bottom = top; bottom < ny; bottom++) {
      for (let x = 0; x < nx; x++) columnFree[x] = columnFree[x] && free[bottom][x];
      let start = -1;
      for (let x = 0; x <= nx; x++) {
        const isFree = x < nx && columnFree[x];
        if (isFree && start === -1) start = x;
        if (!isFree && start !== -1) {
          const width = xs[x] - xs[start];
          const height = ys[bottom + 1] - ys[top];
          const area = width * height;
          if (area > best.area) best = { x: xs[start], y: ys[top], width, height, area };
          start = -1;
        }
      }
    }
  }
  return best;
}

export function summarizeLayout(specInput, layout) {
  const spec = specInput.derived ? specInput : normalizeCase(specInput);
  const verification = verifyLayout(spec, layout);
  const empty = verification.valid ? largestEmptyRectangle(spec, layout) : null;
  return {
    valid: verification.valid,
    errors: verification.errors,
    width: verification.width,
    height: verification.height,
    objective: verification.objective,
    pixels: verification.pixels,
    largestEmptyRect: empty,
  };
}
