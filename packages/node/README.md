# @spritecrate/node

Pack game sprites into multiple texture formats from a single layout. Use the Node.js SDK for in-memory processing, incremental builds, batch packing and atlas splitting.

Requires Node.js 22.18+ and ES modules.

```sh
npm install -D @spritecrate/node
```

## Pack and write

```js
import { packToDirectory } from '@spritecrate/node';

const result = await packToDirectory(
  {
    inputs: ['assets/**/*.png'],
    format: 'phaser4',
    atlas: { name: 'ui' },
    outputs: [{ type: 'png', compressionLevel: 7 }, 'webp'],
    profile: true,
  },
  { directory: 'dist/ui', incremental: true },
);
console.log(result.report.cache, result.report.outputs);
```

A single-page build produces `ui.png`, `ui.webp` and `ui.json`. The descriptor references the first texture. A verified incremental hit skips decoding, packing, encoding and writes. Use one output directory per independent request.

## Other workflows

- `pack(request)` returns files in memory and accepts globs or `{ id, data: Uint8Array }` inputs.
- `packBatch(requests, { concurrency: 2 })` returns in-memory results in request order.
- `split({ atlas: 'dist/ui/ui.json' })` restores sprites. Use `split({ image: 'grid.png', grid: { width: 32, height: 32 } })` for fixed cells. Save the PNG files with `writeOutput(result.files, { directory: 'dist/sprites', kind: 'sprites' })`.
- `outputs: ['png', { type: 'astc', blockSize: '6x6' }]` adds a KTX 1 variant. Set up [Arm astcenc](https://github.com/ARM-software/astc-encoder/releases) on PATH or via `ASTCENC` and use a compatible loader. [ASTC options](https://github.com/iulo/spritecrate/blob/main/docs/astc.md)

## Documentation

- [Packing comparison and data](https://github.com/iulo/spritecrate/blob/main/benchmarks/compare/README.md)
- [Upgrade guide](https://github.com/iulo/spritecrate/blob/main/docs/migration.md)
- [Project README](https://github.com/iulo/spritecrate#readme)
- [简体中文](https://github.com/iulo/spritecrate/blob/main/README_CN.md)
- [Configuration](https://github.com/iulo/spritecrate/blob/main/docs/configuration.md)

Based in part on [odrick/free-tex-packer-core](https://github.com/odrick/free-tex-packer-core). Adapted portions retain the original attribution; see THIRD_PARTY_NOTICES.md and LICENSES.

## License

MIT © 2026 [iulo](https://github.com/iulo).
