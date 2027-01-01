import { performance } from 'node:perf_hooks';

export interface ImageStats {
  name: string;
  rawBytes: number;
  encodedBytes: number;
  pngFilter?: 'on' | 'off';
}

export interface BuildProfile {
  timingsMs: Record<string, number>;
  images: ImageStats[];
}

// Keep all state local to the request, including overlapping batch jobs.
export class Profiler {
  readonly data: BuildProfile = { timingsMs: {}, images: [] };
  private previous = performance.now();

  end(stage: string): void {
    const now = performance.now();
    this.data.timingsMs[stage] = now - this.previous;
    this.previous = now;
  }
}
