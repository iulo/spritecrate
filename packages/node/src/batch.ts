import { AtlasError } from '@spritecrate/core';
import { pack, type PackRequest, type PackOutput } from './pack.js';

// Pass independent PackRequest objects. No files are written until the caller
// decides to publish the returned outputs.
export async function packBatch(
  requests: readonly PackRequest[],
  options: { concurrency?: number } = {},
): Promise<PackOutput[]> {
  const { concurrency = 2 } = options;
  if (!Number.isSafeInteger(concurrency) || concurrency < 1)
    throw new AtlasError('INVALID_OPTIONS', 'concurrency must be a positive integer');
  const results: PackOutput[] = [];
  let next = 0;
  let failure: { index: number; error: unknown } | undefined;
  function recordFailure(index: number, error: unknown): void {
    if (!failure || index < failure.index) failure = { index, error };
  }
  async function worker() {
    while (!failure && next < requests.length) {
      const index = next++;
      try {
        results[index] = await pack(requests[index]!);
      } catch (error) {
        // Drain in-flight work and report the earliest failed input.
        recordFailure(index, error);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, requests.length) }, worker));
  if (failure) throw failure.error;
  return results;
}
