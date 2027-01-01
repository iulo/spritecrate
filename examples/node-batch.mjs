import { pack } from '@spritecrate/node';

// Pass independent PackRequest objects. No files are written until the caller
// decides to publish the returned outputs.
export async function packBatch(requests) {
  const results = [];
  let next = 0;
  let failure;
  async function worker() {
    while (!failure && next < requests.length) {
      const index = next++;
      try {
        results[index] = await pack(requests[index]);
      } catch (error) {
        // Drain in-flight work and report the earliest failed input.
        if (!failure || index < failure.index) failure = { index, error };
      }
    }
  }
  await Promise.all([worker(), worker()]);
  if (failure) throw failure.error;
  return results;
}
