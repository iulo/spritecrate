import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { pack, packBatch, split, type EncodingOptions } from '@spritecrate/node';
import { png, sprite } from './helpers.js';

describe('PNG settings', () => {
  it.each(Array.from({ length: 10 }, (_, i) => i))(
    'level %i preserves all RGBA channels and metadata',
    async (level) => {
      const input = sprite('test', 32, 28);
      input.pixels[3] = 0;
      input.pixels[7] = 127;
      const image = await png(input);
      const request = {
        inputs: [{ id: input.id, data: image }],
        atlas: { extrude: 0, trim: false },
      };
      const baseline = await pack(request);
      expect(baseline.report).not.toHaveProperty('profile');
      expect(JSON.parse(new TextDecoder().decode(baseline.files[1]!.data)).meta.version).toBe(
        '0.3.0',
      );
      const [off, on] = await Promise.all(
        [false, true].map((adaptiveFiltering) =>
          sharp(input.pixels, { raw: { width: input.width, height: input.height, channels: 4 } })
            .png({ compressionLevel: level, adaptiveFiltering })
            .toBuffer(),
        ),
      );
      for (const pngFilter of ['on', 'off', 'auto'] as const) {
        const opts = { pngCompressionLevel: level, pngFilter, profile: true };
        const actual = pngFilter === 'auto' ? (on!.length < off!.length ? 'on' : 'off') : pngFilter;
        const expected = actual === 'on' ? on! : off!;
        const { files, report } = await pack({ ...request, ...opts });
        expect(files[1]).toEqual(baseline.files[1]);
        expect(Buffer.from(files[0]!.data).equals(expected)).toBe(true);
        expect((await sharp(files[0]!.data).raw().toBuffer()).equals(input.pixels)).toBe(true);
        expect(report.profile?.images).toEqual([
          {
            name: 'atlas.png',
            rawBytes: input.pixels.length,
            encodedBytes: expected.length,
            pngFilter: actual,
          },
        ]);
        if (level === 9 && pngFilter === 'auto') expect(files).toEqual(baseline.files);
        const result = await split({ image, grid: { width: 32, height: 28 }, ...opts });
        expect(Buffer.from(result.files[0]!.data).equals(expected)).toBe(true);
        expect(result.report.profile?.images[0]?.pngFilter).toBe(actual);
      }
    },
  );
  it.each([
    { pngCompressionLevel: 10 },
    { pngCompressionLevel: -1 },
    { pngCompressionLevel: 1.2 },
    { pngCompressionLevel: '7' },
    { pngFilter: 'yes' },
    { pngFilter: null },
    { profile: 1 },
  ])('rejects invalid settings before loading inputs %j', async (invalid) => {
    const options = invalid as EncodingOptions;
    await expect(pack({ inputs: [], ...options })).rejects.toMatchObject({
      code: 'INVALID_OPTIONS',
    });
    await expect(
      split({ image: 'missing', grid: { width: 1, height: 1 }, ...options }),
    ).rejects.toMatchObject({ code: 'INVALID_OPTIONS' });
  });
  it.each(['webp', 'jpg', 'jpeg'] as const)('rejects PNG controls on %s', async (textureFormat) => {
    await expect(
      pack({ inputs: [], atlas: { textureFormat }, pngFilter: 'auto' }),
    ).rejects.toMatchObject({ code: 'INVALID_OPTIONS' });
    const { report } = await pack({
      inputs: [{ id: 'a', data: await png(sprite('a', 2, 2)) }],
      atlas: { textureFormat },
      profile: true,
    });
    expect(report.profile?.images[0]).not.toHaveProperty('pngFilter');
  });
  it('keeps batch options, buffers and profiles independent', async () => {
    const inputs = [{ id: 'a', data: await png(sprite('a', 3, 5)) }];
    const requests = (['off', 'on'] as const).map((pngFilter) => ({
      inputs,
      pngFilter,
      profile: true,
    }));
    const result = await packBatch(requests);
    expect(result.map((r) => r.report.profile!.images[0]!.pngFilter)).toEqual(['off', 'on']);
    expect(result[0]!.files[0]!.data.buffer).not.toBe(result[1]!.files[0]!.data.buffer);
    await expect(packBatch(requests, { concurrency: 0 })).rejects.toMatchObject({
      code: 'INVALID_OPTIONS',
    });
  });
});
