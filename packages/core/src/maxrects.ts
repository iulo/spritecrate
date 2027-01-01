/**
 * Adapted from free-tex-packer-core/packers/MaxRectsBin.js
 * f918f61569e669df61825ec1040540f1d8470acb
 * Copyright (c) 2018 Alexander Norinchak. MIT, see ../LICENSES.
 * Stable scoring, explicit physical dimensions and five placement heuristics.
 */
import type { Rect } from './model.js';

export const HEURISTICS = [
  'short-side-fit',
  'long-side-fit',
  'area-fit',
  'bottom-left',
  'contact-point',
] as const;
export type Heuristic = (typeof HEURISTICS)[number];
export interface SearchBudget {
  remaining: number;
}
export interface Placement extends Rect {
  rotated: boolean;
  primary: number;
  secondary: number;
}

// One entry per repeated (width, height) pair in a layout. Rotation policy
// is constant for the layout. A miss is cached just like a valid placement.
export interface ScoreEntry {
  round: number;
  placement: Placement | undefined;
}

export class MaxRects {
  private free: Rect[];
  private used: Rect[] = [];

  constructor(
    private width: number,
    private height: number,
    private heuristic: Heuristic = 'short-side-fit',
  ) {
    this.free = [{ x: 0, y: 0, w: width, h: height }];
  }

  score(
    w: number,
    h: number,
    rotate: boolean,
    budget?: SearchBudget,
    entry?: ScoreEntry,
    round?: number,
  ): Placement | undefined {
    if (budget) {
      const cost =
        this.free.length *
        (rotate && w !== h ? 2 : 1) *
        (this.heuristic === 'contact-point' ? this.used.length + 1 : 1);
      if (cost > budget.remaining) {
        budget.remaining = 0;
        return undefined;
      }
      budget.remaining -= cost;
    }
    // Charge even a cache hit so the search stops at the exact same candidate.
    if (entry && entry.round === round) return entry.placement;
    let best: Placement | undefined;
    const orientations = rotate && w !== h ? 2 : 1;
    // comparePlacement resolves orientation ties explicitly.
    for (let orientation = 0; orientation < orientations; orientation++) {
      const rotated = orientation === 1;
      const width = rotated ? h : w,
        height = rotated ? w : h;
      for (let i = 0; i < this.free.length; i++) {
        const rect = this.free[i]!;
        if (width > rect.w || height > rect.h) continue;
        const short = Math.min(rect.w - width, rect.h - height);
        const long = Math.max(rect.w - width, rect.h - height);
        let primary = short,
          secondary = long;
        switch (this.heuristic) {
          case 'long-side-fit':
            primary = long;
            secondary = short;
            break;
          case 'area-fit':
            primary = rect.w * rect.h - width * height;
            secondary = short;
            break;
          case 'bottom-left':
            primary = rect.y + height;
            secondary = rect.x;
            break;
          case 'contact-point':
            primary = -this.contact(rect.x, rect.y, width, height);
            secondary = 0;
            break;
        }
        // Most fitting rectangles lose on the first two scores. Avoid allocating
        // placements for them; ties still use the full stable comparison.
        if (
          best &&
          (primary > best.primary || (primary === best.primary && secondary > best.secondary))
        )
          continue;
        const candidate = {
          x: rect.x,
          y: rect.y,
          w: width,
          h: height,
          rotated,
          primary,
          secondary,
        };
        if (!best || comparePlacement(candidate, best) < 0) best = candidate;
      }
    }
    if (entry && round !== undefined) {
      entry.round = round;
      entry.placement = best;
    }
    return best;
  }

  private contact(x: number, y: number, w: number, h: number): number {
    let score =
      (x === 0 || x + w === this.width ? h : 0) + (y === 0 || y + h === this.height ? w : 0);
    for (const used of this.used) {
      if (used.x + used.w === x || x + w === used.x)
        score += Math.max(0, Math.min(y + h, used.y + used.h) - Math.max(y, used.y));
      if (used.y + used.h === y || y + h === used.y)
        score += Math.max(0, Math.min(x + w, used.x + used.w) - Math.max(x, used.x));
    }
    return score;
  }

  place(used: Rect): void {
    if (this.heuristic === 'contact-point') this.used.push(used);
    const next: Rect[] = [];
    const cuts: number[] = [];
    const right = used.x + used.w,
      bottom = used.y + used.h;
    for (const free of this.free) {
      if (
        used.x >= free.x + free.w ||
        right <= free.x ||
        used.y >= free.y + free.h ||
        bottom <= free.y
      ) {
        next.push(free);
        continue;
      }
      const { x, y, w, h } = free;
      const start = next.length;
      if (used.x > x) next.push({ x, y, w: used.x - x, h });
      if (right < x + w) next.push({ x: right, y, w: x + w - right, h });
      if (used.y > y) next.push({ x, y, w, h: used.y - y });
      if (bottom < y + h) next.push({ x, y: bottom, w, h: y + h - bottom });
      for (let i = start; i < next.length; i++) cuts.push(i);
    }
    // Survivors were already maximal. A cut is a subset of its parent, so
    // it cannot contain a survivor. Only cuts need a containment check.
    this.free.length = 0;
    let cut = 0;
    outer: for (let i = 0; i < next.length; i++) {
      const a = next[i]!;
      if (i === cuts[cut]) {
        cut++;
        for (let j = 0; j < next.length; j++) {
          const b = next[j]!;
          if (
            a.x >= b.x &&
            a.y >= b.y &&
            a.x + a.w <= b.x + b.w &&
            a.y + a.h <= b.y + b.h &&
            (j < i || a.w < b.w || a.h < b.h)
          )
            continue outer;
        }
      }
      this.free.push(a);
    }
  }
}

export function comparePlacement(a: Placement, b: Placement): number {
  return (
    a.primary - b.primary ||
    a.secondary - b.secondary ||
    a.y - b.y ||
    a.x - b.x ||
    Number(a.rotated) - Number(b.rotated)
  );
}
