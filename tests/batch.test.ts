import { beforeEach, expect, it, vi } from 'vitest';
import { packBatch } from '../packages/node/src/batch.js';

const pack = vi.hoisted(() => vi.fn());
vi.mock('../packages/node/src/pack.js', () => ({ pack }));
beforeEach(() => {
  pack.mockReset();
});

it('uses at most two slots and preserves input order', async () => {
  const first = Promise.withResolvers<string>();
  const second = Promise.withResolvers<string>();
  const third = Promise.withResolvers<string>();
  pack
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise)
    .mockReturnValueOnce(third.promise);
  const outputs = packBatch(['a', 'b', 'c'].map((input) => ({ inputs: [input] })));
  expect(pack).toHaveBeenCalledTimes(2);
  second.resolve('B');
  await Promise.resolve();
  expect(pack).toHaveBeenNthCalledWith(3, { inputs: ['c'] });
  third.resolve('C');
  first.resolve('A');
  await expect(outputs).resolves.toEqual(['A', 'B', 'C']);
});

it('drains already started work and reports the earliest failed input', async () => {
  const first = Promise.withResolvers<string>();
  pack.mockReturnValueOnce(first.promise).mockRejectedValueOnce(new Error('second'));
  const outputs = packBatch(['a', 'b', 'c'].map((input) => ({ inputs: [input] })));
  await Promise.resolve();
  first.reject(new Error('first'));
  await expect(outputs).rejects.toThrow('first');
  expect(pack).toHaveBeenCalledTimes(2);
});

it('keeps independent batches isolated', async () => {
  pack.mockResolvedValueOnce('ok');
  expect(await packBatch([])).toEqual([]);
  expect(await packBatch([{ inputs: ['single'] }])).toEqual(['ok']);
  expect(pack).toHaveBeenCalledTimes(1);
});

it('respects a single-worker limit and stops scheduling after a failure', async () => {
  pack.mockRejectedValueOnce(new Error('stop'));
  const requests = ['a', 'b'].map((input) => ({ inputs: [input] }));
  await expect(packBatch(requests, { concurrency: 1 })).rejects.toThrow('stop');
  expect(pack).toHaveBeenCalledTimes(1);
});
