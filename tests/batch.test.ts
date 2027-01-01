import { beforeEach, expect, it, vi } from 'vitest';
import { packBatch } from '../examples/node-batch.mjs';

const pack = vi.hoisted(() => vi.fn());
vi.mock('@spritecrate/node', () => ({ pack }));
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
  const outputs = packBatch(['a', 'b', 'c']);
  expect(pack).toHaveBeenCalledTimes(2);
  second.resolve('B');
  await Promise.resolve();
  expect(pack).toHaveBeenNthCalledWith(3, 'c');
  third.resolve('C');
  first.resolve('A');
  await expect(outputs).resolves.toEqual(['A', 'B', 'C']);
});

it('drains already started work and reports the earliest failed input', async () => {
  const first = Promise.withResolvers<string>();
  pack.mockReturnValueOnce(first.promise).mockRejectedValueOnce(new Error('second'));
  const outputs = packBatch(['a', 'b', 'c']);
  await Promise.resolve();
  first.reject(new Error('first'));
  await expect(outputs).rejects.toThrow('first');
  expect(pack).toHaveBeenCalledTimes(2);
});

it('keeps independent batches isolated', async () => {
  pack.mockResolvedValueOnce('ok');
  expect(await packBatch([])).toEqual([]);
  expect(await packBatch(['single'])).toEqual(['ok']);
  expect(pack).toHaveBeenCalledTimes(1);
});
