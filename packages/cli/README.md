# @spritecrate/cli

Build texture atlases from the command line. Pack sprites once for PNG, WebP, JPEG and optional ASTC output. Export frame data for Phaser, PixiJS, Cocos or a custom loader.

Requires Node.js 22.18+. Put some PNGs in `assets/` and run:

```sh
npx @spritecrate/cli pack "assets/**/*.png" --name ui --format phaser4 --out-dir dist/ui
```

A single-page build writes `ui.png` and `ui.json`. Install locally with `npm install -D @spritecrate/cli` for repeated builds. Use a separate output directory per atlas. Rebuilding removes obsolete, unedited outputs from the same managed directory.

## Common commands

```sh
# One layout with PNG and WebP, plus cache checks and a timing report
npx @spritecrate/cli pack "assets/*.png" --outputs png,webp --out-dir dist/build --incremental --profile --json

# Restore frames from the first example
npx @spritecrate/cli split dist/ui/ui.json --out-dir dist/sprites

# Split a fixed grid
npx @spritecrate/cli split grid.png --width 32 --height 32 --out-dir dist/tiles

# Validate a JSON configuration without writing files
npx @spritecrate/cli pack --config spritecrate.config.json --dry-run
```

`--format` picks the metadata exporter. `--outputs` selects textures, with the first referenced by the descriptor. For PNG use `--png-level` (0–9) and `--png-filter` (auto, on, off).

## GPU textures

Install [Arm astcenc](https://github.com/ARM-software/astc-encoder/releases) on PATH or set `ASTCENC` to the executable. This command generates PNG and KTX variants. Use `--outputs astc` for KTX alone. A compatible runtime loader is required.

```sh
npx @spritecrate/cli pack "assets/*.png" --name ui --out-dir dist/variants --outputs png,astc --astc-block 6x6
```

## Documentation

- [Packing comparison and data](https://github.com/iulo/spritecrate/blob/main/benchmarks/compare/README.md)
- [Upgrade guide](https://github.com/iulo/spritecrate/blob/main/docs/migration.md)
- [Project README](https://github.com/iulo/spritecrate#readme)
- [简体中文](https://github.com/iulo/spritecrate/blob/main/README_CN.md)
- [Configuration](https://github.com/iulo/spritecrate/blob/main/docs/configuration.md)

Based in part on [odrick/free-tex-packer-core](https://github.com/odrick/free-tex-packer-core). Adapted portions retain the original attribution; see THIRD_PARTY_NOTICES.md and LICENSES.

## License

MIT © 2026 [iulo](https://github.com/iulo).
