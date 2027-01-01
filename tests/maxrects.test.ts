import assert from 'node:assert/strict';
import { describe, it, expect } from 'vitest';
import { MaxRects, HEURISTICS } from '../packages/core/src/maxrects.js';
import type { Rect } from '../packages/core/src/model.js';

function separate(a: Rect, b: Rect) {
  return a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
}

// Slow reference: split every intersecting rectangle, then compare every pair.
function reference(free: Rect[], used: Rect) {
  const next: Rect[] = [];
  for (const f of free) {
    if (separate(f, used)) {
      next.push(f);
      continue;
    }
    const right = used.x + used.w,
      bottom = used.y + used.h;
    if (f.x < used.x) next.push({ ...f, w: used.x - f.x });
    if (right < f.x + f.w) next.push({ ...f, x: right, w: f.x + f.w - right });
    if (f.y < used.y) next.push({ ...f, h: used.y - f.y });
    if (bottom < f.y + f.h) next.push({ ...f, y: bottom, h: f.y + f.h - bottom });
  }
  return next.filter(
    (a, i) =>
      !next.some(
        (b, j) =>
          a.x >= b.x &&
          a.y >= b.y &&
          a.x + a.w <= b.x + b.w &&
          a.y + a.h <= b.y + b.h &&
          (j < i || a.w < b.w || a.h < b.h),
      ),
  );
}

describe('MaxRects free list', () => {
  it('preserves order after every legal pair of placements on a 4x4 grid', () => {
    const rects: Rect[] = [];
    for (let x = 0; x < 4; x++)
      for (let y = 0; y < 4; y++)
        for (let w = 1; w <= 4 - x; w++)
          for (let h = 1; h <= 4 - y; h++) rects.push({ x, y, w, h });
    for (const a of rects) {
      const free = reference([{ x: 0, y: 0, w: 4, h: 4 }], a);
      for (const b of rects) {
        if (!separate(a, b)) continue;
        const bin = new MaxRects(4, 4);
        bin.place(a);
        assert.deepEqual(bin['free'], free);
        bin.place(b);
        assert.deepEqual(bin['free'], reference(free, b));
      }
    }
  });
  it.each(HEURISTICS)('matches full pruning after seeded %s placements', (rule) => {
    let seed = 29;
    const random = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    for (let trial = 0; trial < 20; trial++) {
      const bin = new MaxRects(64, 48, rule);
      let free = [{ x: 0, y: 0, w: 64, h: 48 }];
      for (let i = 0; i < 80; i++) {
        const p = bin.score(1 + random(15), 1 + random(15), true);
        if (!p) continue;
        free = reference(free, p);
        bin.place(p);
        assert.deepEqual(bin['free'], free);
      }
    }
  });
  it.each(HEURISTICS)('charges exact and insufficient budgets for %s', (rule) => {
    const bin = new MaxRects(10, 10, rule);
    bin.place({ x: 0, y: 0, w: 4, h: 4 });
    const cost = 2 * 2 * (rule === 'contact-point' ? 2 : 1);
    const budget = { remaining: cost };
    expect(bin.score(2, 3, true, budget)).toEqual(bin.score(2, 3, true));
    expect(budget.remaining).toBe(0);
    budget.remaining = cost - 1;
    expect(bin.score(2, 3, true, budget)).toBeUndefined();
    expect(budget.remaining).toBe(0);
  });
});

describe('repeated dimensions', () => {
  it.each(HEURISTICS)('charges hits, misses and exhausted budgets under %s', (rule) => {
    const bin = new MaxRects(10, 10, rule);
    const entry = { round: 0, placement: undefined };
    const first = bin.score(6, 7, true, undefined, entry, 1)!;
    const exact = { remaining: 2 };
    expect(bin.score(6, 7, true, exact, entry, 1)).toBe(first);
    expect(exact.remaining).toBe(0);
    const short = { remaining: 1 };
    expect(bin.score(6, 7, true, short, entry, 1)).toBeUndefined();
    expect(short.remaining).toBe(0);
    bin.place(first);
    const cost = rule === 'contact-point' ? 8 : 4;
    const budget = { remaining: 2 * cost };
    expect(bin.score(6, 7, true, budget, entry, 2)).toBeUndefined();
    expect(bin.score(6, 7, true, budget, entry, 2)).toBeUndefined();
    expect(budget.remaining).toBe(0);
    const next = new MaxRects(10, 10, rule);
    expect(next.score(6, 7, true, undefined, entry, 3)).toEqual(first);
  });
});
