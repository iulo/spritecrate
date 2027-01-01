# SpriteCrate

English | [简体中文](README_CN.md)

[![npm](https://img.shields.io/npm/v/%40spritecrate%2Fcli?label=npm)](https://www.npmjs.com/package/@spritecrate/cli)
[![CI](https://github.com/iulo/spritecrate/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/iulo/spritecrate/actions/workflows/ci.yml)
[![Node.js 22.18+](https://img.shields.io/badge/Node.js-22.18%2B-408443)](https://nodejs.org/)
[![MIT](https://img.shields.io/badge/license-MIT-3674b5)](LICENSE)

**One layout. Multiple texture formats.**

SpriteCrate packs sprites into texture atlases for games. Use the CLI or TypeScript SDK to generate PNG, WebP, JPEG and ASTC textures from the same frame coordinates. Skip unchanged builds with `--incremental`.

![Eight pixel-art sprites packed into one 170 × 146 atlas with PNG, WebP, KTX and JSON outputs](docs/assets/spritecrate.png)

[Quick start](#quick-start) · [Packing comparison](#packing-comparison) · [Texture outputs](#texture-outputs) · [Engine support](#engine-support) · [Upgrading](docs/migration.md)

## Quick start

Use Node.js 22.18 or newer. Put your sprites in `assets/`, or copy the [eight sample icons](examples/sprites/) there. The CLI works without installing the SDK.

```sh
npx @spritecrate/cli pack "assets/**/*.png" --name ui --format phaser4 --out-dir dist/ui
```

With the sample icons, you get `dist/ui/ui.png` (170 × 146) and `dist/ui/ui.json`. The frame ID for the heart is `assets/heart.png`. Larger inputs can span several pages.

For repeatable builds, install the CLI locally with `npm install -D @spritecrate/cli` and commit your lockfile. Use one output directory per atlas. SpriteCrate removes obsolete, unedited files it owns and protects unrelated or manually edited files.

## Packing comparison

Across **20 sets** with 1,188 inputs (1,186 after deduplication), SpriteCrate's default `best` used **4.09% less total page area** than Free Texture Packer Core and **7.22% less** than maxrects-packer. It used less area on 19 sets and tied on one against each comparator.

| Packer                         | Pages | Total pixels | ASTC 6×6 bytes¹ | PNG bytes² |
| ------------------------------ | ----: | -----------: | --------------: | ---------: |
| SpriteCrate 0.5.0              |    39 |   12,766,142 |       5,716,688 |    348,790 |
| Free Texture Packer Core 0.5.0 |    39 |   13,310,294 |       5,955,072 |    354,918 |
| maxrects-packer 3.0.0          |    42 |   13,759,283 |       6,161,264 |    355,815 |

¹ Calculated block payload, excluding the KTX header and mipmaps. ² Measured with identical synthetic pixels and the same PNG encoder. The PNG savings were **1.73%** and **1.97%** respectively. Some individual PNGs grew.

The inputs cover four real animation dimension sets and 16 generated sets. All three packers received the same padded rectangles with rotation disabled. We used Free Texture Packer Core's `OptimalPacker` and the best of three maxrects-packer strategies for each set. [Reproduce the comparison](benchmarks/compare/) · [Per-set data](benchmarks/compare/results.json)

The same 25 frames in `animation-2`, drawn to scale. Numbers identify matching frames.

![Three layouts of the same 25 animation rectangles](docs/assets/layout-comparison.svg)

## Texture outputs

`format` selects the metadata exporter. `atlas` sets layout constraints. `outputs` lists the textures to encode. **The first output is the texture referenced by the descriptor.** Omit the list for PNG.

| CLI                  | Textures        | Referenced by ui.json |
| -------------------- | --------------- | --------------------- |
| `--outputs png,webp` | ui.png, ui.webp | ui.png                |
| `--outputs png,astc` | ui.png, ui.ktx  | ui.png                |
| `--outputs astc,png` | ui.ktx, ui.png  | ui.ktx                |
| `--outputs astc`     | ui.ktx          | ui.ktx                |

For ASTC, install [Arm astcenc](https://github.com/ARM-software/astc-encoder/releases) on PATH or set `ASTCENC` to its executable. A compatible loader must select and upload KTX 1. The PNG reference alone does not enable automatic format switching.

Recreate the banner with the sample sprites and astcenc installed.

```sh
npx @spritecrate/cli pack "assets/*.png" --name ui --outputs png,webp,astc --astc-block 6x6 --out-dir dist/variants
```

For multiple KTX variants, give each a distinct `nameSuffix` or `filename`. Use `report.outputs` to pass filenames, orientation, alpha and color space to a custom loader. [ASTC guide](docs/astc.md) · [Multi-output example](examples/outputs.mjs)

## Node.js SDK

Run `npm install -D @spritecrate/node` and save the example as `build.mjs`. The packages use ES modules.

```js
import { packToDirectory } from '@spritecrate/node';

const result = await packToDirectory(
  {
    inputs: ['assets/**/*.png'],
    format: 'phaser4',
    atlas: { name: 'ui', maxWidth: 2048, maxHeight: 2048 },
    outputs: [{ type: 'png', compressionLevel: 7 }, 'webp'],
    profile: true,
  },
  { directory: 'dist/sdk', incremental: true },
);

console.log(result.report.cache, result.report.outputs);
```

Run twice with unchanged files to see `miss` then `hit`. A hit checks inputs, settings, versions and managed outputs before skipping decoding, packing and writing.

- [`pack()`](examples/node-basic.mjs) accepts globs or `{ id, data: Uint8Array }` and returns files in memory.
- [`packBatch()`](examples/node-batch.mjs) packs independent atlases with bounded concurrency and returns results in request order.
- `@spritecrate/core` works directly on RGBA buffers without Node.js, a DOM or an image codec.

## CLI recipes

```sh
# Reuse unchanged builds and print a machine-readable profile
npx @spritecrate/cli pack "assets/*.png" --out-dir dist/build --incremental --profile --json

# Restore the sprites from the quick start
npx @spritecrate/cli split dist/ui/ui.json --out-dir dist/sprites

# Split a fixed grid
npx @spritecrate/cli split sheet.png --width 32 --height 32 --out-dir dist/tiles
```

Use [JSON configuration](docs/configuration.md) via `--config spritecrate.config.json`. Paths in the file are relative to its directory. CLI paths are relative to your working directory. `--dry-run` processes assets without writing. `--force` rebuilds while protecting manual edits.

## Engine support

<p>
  <a href="https://phaser.io/"><img src="docs/assets/frameworks/phaser.png" alt="Phaser 4" height="48"></a>&nbsp;&nbsp;&nbsp;
  <a href="https://pixijs.com/"><img src="docs/assets/frameworks/pixijs.svg" alt="PixiJS" height="48"></a>&nbsp;&nbsp;&nbsp;
  <a href="https://www.cocos.com/creator"><img src="docs/assets/frameworks/cocos.png" alt="Cocos" height="48"></a>
</p>

| Framework                     | Format    | Atlas rotation | Validation                                                                                  |
| ----------------------------- | --------- | -------------- | ------------------------------------------------------------------------------------------- |
| **Phaser 4** — primary target | `phaser4` | Disabled       | 4.2.1 · WebGL pixel comparison                                                              |
| Phaser 3                      | `phaser3` | Disabled       | 3.90.0 · WebGL pixel comparison                                                             |
| **PixiJS**                    | `pixijs`  | Supported      | 8.23.0 · WebGL pixel comparison                                                             |
| **Cocos Creator / Cocos2d-x** | `cocos2d` | Exported       | plist format 3 · metadata and pixel reconstruction tests; editor/runtime validation pending |

The four targets above support multiple pages and transparent trimming. PixiJS loads related pages automatically. Cocos emits one image/plist pair per page. Generic `json-hash` and `json-array` output is also available for custom loaders.

See [framework integration](docs/frameworks.md) for loading examples and validation scope. [Logo sources and licenses](docs/assets/frameworks/README.md).

See the [export format list](docs/configuration.md) for Godot, Spine, Unity, Unreal Paper2D, Starling, UIKit, Egret, XML and CSS. Custom SDK exporters can read every texture variant from `page.textures`.

## Packing options

Sprites are trimmed and deduplicated by default. Configure edge extrusion, padding, rotation, square or power-of-two pages in `atlas`. `packMode` selects `fast` for a single pass, `best` for bounded search (default) or `deep` for additional search grids. `blockAlignment` scores occupied GPU blocks without resizing the output. [How packing works](docs/packing.md)

## Limitations

- PNG and lossless WebP preserve alpha. JPEG output composites transparency onto black. By default, PNG output encodes each page with adaptive row filtering on and off and keeps the smaller lossless result.
- The core and generic JSON exporters support rotation. Phaser 4/3 exports reject it because testing with Phaser 4.2.1 showed incorrect rendering of rotated frames.
- JSON `meta.version` tracks the atlas format (0.3.0). Use `npx @spritecrate/cli --version` for the tool version.
- No GUI, watch mode, or migration of upstream GUI project files yet.

Output files are tracked in a manifest. Unrelated files and manually edited files are not overwritten. See the [configuration reference](docs/configuration.md) for output behavior and resource limits.

## Documentation

- [Upgrading to 0.5.0 and migrating from SpriteTunk](docs/migration.md)
- [Configuration and export formats](docs/configuration.md)
- [Supported frameworks and loading](docs/frameworks.md)
- [Architecture](docs/architecture.md)
- [Upstream sources](docs/upstream.md)
- [Validation](docs/validation.md)

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for development guidelines.

Development requires Node.js `^22.22.2 || ^24.15.0 || ^26.0.0` and pnpm `10.34.7`. From the repository root:

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm check
pnpm example
```

The example generates sample sprites and writes the atlas to `examples/output/`.

## Acknowledgments

This project draws on [odrick/free-tex-packer-core](https://github.com/odrick/free-tex-packer-core). Its MaxRects implementation is adapted from the upstream code in TypeScript; image-processing rules and export formats also reference that project. Product features are informed by [odrick/free-tex-packer](https://github.com/odrick/free-tex-packer). Thanks to the original author and contributors.

Adapted portions retain Copyright (c) 2018 Alexander Norinchak and the MIT license. See `THIRD_PARTY_NOTICES.md` and `LICENSES/` in each package.

## License

[MIT](LICENSE) © 2026 [iulo](https://github.com/iulo).

Attribution in your product documentation is appreciated, but is not an additional license requirement.
