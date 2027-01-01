# Upgrading SpriteCrate

## Moving to 0.5.0

Keep `format` for metadata and `atlas` for layout. Move texture selection and pack-time encoder settings to a top-level `outputs` array. Default PNG builds need no changes. The first output is referenced by the descriptor. Use a dedicated directory per atlas and regenerate its textures and descriptors together.

| Earlier setting                                   | 0.5.0                                                            |
| ------------------------------------------------- | ---------------------------------------------------------------- |
| `atlas.textureFormat: 'webp'`                     | `outputs: ['webp']`                                              |
| `--texture-format jpg`                            | `--outputs jpg`                                                  |
| `pngCompressionLevel: 7, pngFilter: 'off'` (pack) | `outputs: [{ type: 'png', compressionLevel: 7, filter: 'off' }]` |
| PNG settings for `split()`                        | `png: { compressionLevel: 7, filter: 'off' }`                    |

If you used a development build with `astc.only`, use `outputs: ['astc']` or `--outputs astc`. For both textures, use `outputs: ['png', 'astc']`. Read [the ASTC guide](astc.md) before changing loader behavior. Texture format types now live in `@spritecrate/node`. The core package works with RGBA pixels.

The atlas JSON field `meta.version` stays at the format version 0.3.0. Check `npx @spritecrate/cli --version` or the SDK's `VERSION` for the installed tool version.

## 升级到 0.5.0

顶层 `format` 选择描述文件，`atlas` 只负责排布。原来的 `atlas.textureFormat` 和打包时的 PNG 参数移到 `outputs`。详见上方对照表。只使用默认 PNG 时无须修改。首项决定描述文件引用的主纹理。每组图集使用单独的输出目录，升级后一起重建纹理和描述文件。

使用过开发版 `astc.only` 的项目可改用 `outputs: ['astc']`。同时保留 PNG 时写 `outputs: ['png', 'astc']`。纹理格式类型从 `@spritecrate/node` 导入。工具版本与图集格式版本分开维护，后者保留为 0.3.0。

## Historical rename: SpriteTunk → SpriteCrate

The project is now named **SpriteCrate**. Version 0.1.3 continues the existing version sequence under the new npm scope. All versions of the original `@spritetunk/core`, `@spritetunk/node`, and `@spritetunk/cli` packages were unpublished on 2026-11-19. Update dependencies and lockfiles to the new scope before reinstalling. The interim SpriteTuck and SpriteStow names were not released to npm.

| Before                       | After                         |
| ---------------------------- | ----------------------------- |
| `@spritetunk/core`           | `@spritecrate/core`           |
| `@spritetunk/node`           | `@spritecrate/node`           |
| `@spritetunk/cli`            | `@spritecrate/cli`            |
| `spritetunk pack`            | `spritecrate pack`            |
| `github.com/iulo/spritetunk` | `github.com/iulo/spritecrate` |

Replace installed packages, update import specifiers and package scripts, then regenerate your lockfile. The rename preserved SDK function signatures and exporter names at 0.1.3. For later versions, apply the changes above. Explicitly passed JSON configuration files can keep their existing filenames.

For example, migrate the Node.js SDK:

```sh
npm uninstall @spritetunk/node
npm install --save-dev @spritecrate/node@0.5.0
```

For the CLI:

```sh
npm uninstall @spritetunk/cli
npm install --save-dev @spritecrate/cli@0.5.0
npx @spritecrate/cli pack --config spritetunk.config.json
```

Version 0.1.3 also includes improved MaxRects packing and automatic canvas-size search. Repacking may change coordinates and PNG dimensions; regenerate PNGs and descriptors together. Use `atlas.packMode: 'fast'` to retain the previous single-pass layout strategy.

`writeOutput()` automatically migrates `.spritetunk-manifest.json` or an interim `.spritetuck-manifest.json` / `.spritestow-manifest.json` to `.spritecrate-manifest.json` after verifying file hashes. It preserves unrelated files and refuses to overwrite edited outputs. Writers coordinate through the current and legacy lock names during migration. Do not alternate old and new SDKs against the same output directory after migration: the old SDK cannot read the new manifest. If multiple manifest versions are present, inspect the directory before continuing.

GitHub redirects the old repository URL. Update local clones with:

```sh
git remote set-url origin https://github.com/iulo/spritecrate.git
```

## 中文说明

项目由 SpriteTunk 更名为 **SpriteCrate**。三个 npm 包改用 `@spritecrate` scope，命令改为 `spritecrate`，版本沿用到 0.1.3。旧 scope 的三个包已于 2026-11-19 撤销全部版本，重新安装前需要更新依赖和锁文件；同时更新 import 和脚本。更名时的 0.1.3 版保留原 SDK 接口和导出格式。继续升级时请参考上方 0.5.0 说明。通过 `--config` 显式指定的配置文件可以保留原文件名。

此前短暂使用的 SpriteTuck、SpriteStow 名称没有发布到 npm；本地开发生成的对应输出清单也支持迁移。

本版本同时包含排布优化，重新打包时应一起更新 PNG 和描述文件；需要此前单次排布策略时设置 `atlas.packMode: 'fast'`。输出归属清单会在校验文件哈希后自动迁移，已手动编辑或不属于工具的文件仍受保护。迁移后不要对同一输出目录交替使用新旧 SDK；两个版本的清单同时存在时，需要先检查目录。
