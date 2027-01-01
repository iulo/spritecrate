# @spritecrate/node

The SpriteCrate Node.js SDK, with PNG, JPEG, and WebP codecs and explicit file output.

```bash
npm install @spritecrate/node
```

```ts
import { pack, writeOutput } from '@spritecrate/node';

const result = await pack({
  inputs: ['assets/**/*.png'],
  atlas: { name: 'characters' },
  format: 'phaser4',
});
await writeOutput(result.files, { directory: 'dist/atlas' });
```

Accepts file globs or named PNG, JPEG, or WebP bytes. Phaser 4 is the primary target; Phaser exports require rotation to be disabled.

## Building multiple atlases

```ts
import { packBatch, packToDirectory } from '@spritecrate/node';

const result = await packToDirectory(
  { inputs: ['ui/*.png'], pngCompressionLevel: 7, pngFilter: 'auto', profile: true },
  { directory: 'dist/ui', incremental: true },
);
const batches = await packBatch([{ inputs: ['icons/*.png'] }, { inputs: ['items/*.png'] }], {
  concurrency: 2,
});
```

`packBatch` returns results in input order and does no writing. Use separate directories for independent incremental tasks. Set `force: true` in the directory options to rebuild. Both `pack` and `split` support PNG levels 0–9 and filters `auto`, `on` and `off`. Defaults are 9 and `auto`. Enable `profile` to read stage times and per-image byte counts from `result.report.profile`.

### ASTC textures

Install [Arm astcenc](https://github.com/ARM-software/astc-encoder/releases) on PATH or set `ASTCENC` to its executable. Ordinary builds require no extra tool.

```sh
spritecrate pack 'assets/*.png' --name ui --astc --astc-block 6x6
spritecrate pack 'assets/*.png' --name ui --astc-only --astc-block 6x6
```

Pass `astc: true` to add a KTX 1 sidecar to each PNG, or `astc: { only: true, blockSize: '6x6' }` for KTX and JSON without a fallback image. The latter requires a compatible loader. See [the ASTC guide](https://github.com/iulo/spritecrate/blob/main/docs/astc.md) and [SDK example](https://github.com/iulo/spritecrate/blob/main/examples/node-astc.mjs).

## Documentation

- [Project README](https://github.com/iulo/spritecrate#readme)
- [简体中文](https://github.com/iulo/spritecrate/blob/main/README_CN.md)
- [Configuration](https://github.com/iulo/spritecrate/blob/main/docs/configuration.md)

Based in part on [odrick/free-tex-packer-core](https://github.com/odrick/free-tex-packer-core). Adapted portions retain the original attribution; see THIRD_PARTY_NOTICES.md and LICENSES.

## License

MIT © 2026 [iulo](https://github.com/iulo).

## Export targets

Built-in exporters include Phaser 4/3, PixiJS, Cocos, Godot, Spine, Unity, Unreal Paper2D, Starling, UIKit, Egret, JSON, XML, and CSS. See the [format and option list](https://github.com/iulo/spritecrate/blob/main/docs/configuration.md). Phaser and PixiJS have WebGL rendering checks; Cocos plist has metadata/pixel reconstruction tests, with editor/runtime validation pending. See the [framework guide](https://github.com/iulo/spritecrate/blob/main/docs/frameworks.md).

`split({ atlas: 'dist/atlas/game.json' })` restores sprites from atlas metadata.
Use `split({ image: 'grid.png', grid: { width: 32, height: 32 } })` to cut a fixed grid.
Both return PNG files for `writeOutput(files, { directory, kind: 'sprites' })`.
