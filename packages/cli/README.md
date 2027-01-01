# @spritecrate/cli

Pack sprites into PNG, JPEG, or WebP texture atlases and engine metadata from the command line.

```bash
npm install --save-dev @spritecrate/cli
npx @spritecrate/cli pack "assets/**/*.png" --out-dir dist/atlas --format phaser4
```

```bash
npx @spritecrate/cli pack --config spritecrate.config.json
npx @spritecrate/cli pack --config spritecrate.config.json --dry-run --json
npx @spritecrate/cli --help
```

JSON configuration supports Schema completion. See the configuration reference for paths and export formats.

Use `--png-level 0` through `--png-level 9` and `--png-filter auto|on|off` for PNG packing and splitting. Defaults are 9 and `auto`. Add `--profile` for stage timings and image byte counts.

```sh
npx @spritecrate/cli pack "assets/**/*.png" --incremental --png-level 7 --profile --json
```

Use one output directory per atlas. A verified hit skips rebuilding. Use `--force` to refresh the cache while retaining protection for edited files.

### ASTC textures

Install [Arm astcenc](https://github.com/ARM-software/astc-encoder/releases) on PATH or set `ASTCENC` to its executable. Ordinary builds require no extra tool.

```sh
spritecrate pack 'assets/*.png' --name ui --outputs png,astc --astc-block 6x6
spritecrate pack 'assets/*.png' --name ui --outputs astc --astc-block 6x6
```

Use `outputs: ['png', 'astc']` to emit both `ui.png` and `ui.ktx`. The first output is the texture referenced by metadata. Swap the order to reference KTX instead. Use `outputs: [{ type: 'astc', blockSize: '6x6' }]` for KTX alone. Select a compatible loader for compressed textures. See [the ASTC guide](https://github.com/iulo/spritecrate/blob/main/docs/astc.md) and [SDK example](https://github.com/iulo/spritecrate/blob/main/examples/node-astc.mjs).

## Documentation

- [Project README](https://github.com/iulo/spritecrate#readme)
- [简体中文](https://github.com/iulo/spritecrate/blob/main/README_CN.md)
- [Configuration](https://github.com/iulo/spritecrate/blob/main/docs/configuration.md)

Based in part on [odrick/free-tex-packer-core](https://github.com/odrick/free-tex-packer-core). Adapted portions retain the original attribution; see THIRD_PARTY_NOTICES.md and LICENSES.

## License

MIT © 2026 [iulo](https://github.com/iulo).

## Export targets

Built-in exporters include Phaser 4/3, PixiJS, Cocos, Godot, Spine, Unity, Unreal Paper2D, Starling, UIKit, Egret, JSON, XML, and CSS. See the [format and option list](https://github.com/iulo/spritecrate/blob/main/docs/configuration.md). Phaser and PixiJS have WebGL rendering checks; Cocos plist has metadata/pixel reconstruction tests, with editor/runtime validation pending. See the [framework guide](https://github.com/iulo/spritecrate/blob/main/docs/frameworks.md).

```sh
npx @spritecrate/cli split dist/atlas/game.json --out-dir dist/sprites
npx @spritecrate/cli split grid.png --width 32 --height 32 --out-dir dist/tiles
```
