# SpriteCrate

[English](README.md) | 简体中文

[![npm](https://img.shields.io/npm/v/%40spritecrate%2Fcli?label=npm)](https://www.npmjs.com/package/@spritecrate/cli)
[![CI](https://github.com/iulo/spritecrate/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/iulo/spritecrate/actions/workflows/ci.yml)
[![Node.js 22.18+](https://img.shields.io/badge/Node.js-22.18%2B-408443)](https://nodejs.org/)
[![MIT](https://img.shields.io/badge/license-MIT-3674b5)](LICENSE)

**一次排布，多种纹理输出。**

SpriteCrate 是面向游戏开发的图集工具。用命令行或 TypeScript SDK 将散图打成图集，同一套帧坐标可输出 PNG、WebP、JPEG 和 ASTC 纹理。开启 `--incremental` 可跳过未变化的图集。

![8 张像素图标排入一张 170 × 146 图集，输出 PNG、WebP、KTX 和 JSON](docs/assets/spritecrate.png)

[快速开始](#快速开始) · [排布对比](#排布对比) · [纹理输出](#纹理输出) · [引擎支持](#引擎支持) · [升级指南](docs/migration.md)

## 快速开始

使用 Node.js 22.18 或更高版本。把散图放在 `assets/` 下，或者将[示例中的 8 张图标](examples/sprites/)复制到该目录。命令行可以独立使用。

```sh
npx @spritecrate/cli pack "assets/**/*.png" --name ui --format phaser4 --out-dir dist/ui
```

用示例图标运行后，`dist/ui/` 下会生成 `ui.png`（170 × 146）和 `ui.json`，爱心图标的帧名为 `assets/heart.png`。素材超过单页上限时可生成多页。

项目中建议用 `npm install -D @spritecrate/cli` 安装并提交锁文件。**每组图集独占一个输出目录。** 重建会清理该目录中本工具生成且未被修改的旧产物，保留无关文件并保护手工修改。

## 排布对比

这次基准包含 **20 组、1,188 张输入图**，统一去重后排入 1,186 个矩形。SpriteCrate 默认的 `best` 模式生成的图集总面积比 Free Texture Packer Core **小 4.09%**，比 maxrects-packer **小 7.22%**。与两者分别比较，均为 19 组面积更小、1 组持平。

| 排布工具                       | 总页数 | 总像素面积 | ASTC 6×6 字节数¹ | PNG 字节数² |
| ------------------------------ | -----: | ---------: | ---------------: | ----------: |
| SpriteCrate 0.5.0              |     39 | 12,766,142 |        5,716,688 |     348,790 |
| Free Texture Packer Core 0.5.0 |     39 | 13,310,294 |        5,955,072 |     354,918 |
| maxrects-packer 3.0.0          |     42 | 13,759,283 |        6,161,264 |     355,815 |

¹ 按实际页尺寸向上取整计算 ASTC 块数据，不含 KTX 文件头和 mipmap。² 使用相同的合成像素和同一套 PNG 编码参数实测。PNG 总字节数分别减少 **1.73%** 和 **1.97%**，部分单张 PNG 反而更大。

样本包含 4 组真实动画帧尺寸和 16 组生成数据。三方使用相同的含间距矩形，均关闭旋转。Free Texture Packer Core 使用 `OptimalPacker`，maxrects-packer 每组从三种策略中择优。[复现实验](benchmarks/compare/) · [逐组数据](benchmarks/compare/results.json)

以下是 `animation-2` 的实际排布。三张图使用相同比例，编号相同代表同一帧。

![三款工具对相同 25 帧的排布](docs/assets/layout-comparison.svg)

## 纹理输出

`format` 选择描述文件格式，`atlas` 控制排布，`outputs` 列出要编码的纹理。**描述文件引用列表中的第一项。** 省略列表时默认只生成 PNG。

| 命令行参数           | 纹理文件        | ui.json 引用 |
| -------------------- | --------------- | ------------ |
| `--outputs png,webp` | ui.png、ui.webp | ui.png       |
| `--outputs png,astc` | ui.png、ui.ktx  | ui.png       |
| `--outputs astc,png` | ui.ktx、ui.png  | ui.ktx       |
| `--outputs astc`     | ui.ktx          | ui.ktx       |

输出 ASTC 时，将 [Arm astcenc](https://github.com/ARM-software/astc-encoder/releases) 加入 PATH 或通过 `ASTCENC` 指定可执行文件。运行时需要加载器支持 KTX 1 并选择合适的纹理。导出多种格式不会让引擎自动切换。

安装 astcenc 后，用示例图标复现页首的四份产物。

```sh
npx @spritecrate/cli pack "assets/*.png" --name ui --outputs png,webp,astc --astc-block 6x6 --out-dir dist/variants
```

多种 KTX 规格可用 `nameSuffix` 或 `filename` 区分。自定义加载器可以从 `report.outputs` 获取每页的文件名、方向、预乘和色彩空间。[ASTC 说明](docs/astc.md) · [多规格示例](examples/outputs.mjs)

## Node.js SDK

运行 `npm install -D @spritecrate/node` 安装，将下方示例保存为 `build.mjs`。所有包都使用 ES 模块。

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

输入不变时连续运行两次，缓存状态依次为 `miss` 和 `hit`。命中前会校验输入、配置、版本和已生成文件，命中后跳过解码、排布与写入。

- [`pack()`](examples/node-basic.mjs) 支持 glob 和 `{ id, data: Uint8Array }`，返回内存产物。
- [`packBatch()`](examples/node-batch.mjs) 支持限制并发数，按请求顺序返回多组图集。
- `@spritecrate/core` 直接处理 RGBA 数据，不依赖 Node.js、DOM 或图片编解码器。

## 常用命令

```sh
# 增量构建并输出 JSON 性能报告
npx @spritecrate/cli pack "assets/*.png" --out-dir dist/build --incremental --profile --json

# 将快速开始里的图集拆回散图
npx @spritecrate/cli split dist/ui/ui.json --out-dir dist/sprites

# 按固定网格切图
npx @spritecrate/cli split sheet.png --width 32 --height 32 --out-dir dist/tiles
```

用 `--config spritecrate.config.json` 读取 [JSON 配置](docs/configuration.md)。配置内路径相对于配置文件，命令行路径相对于工作目录。`--dry-run` 执行处理但不写文件，`--force` 强制重建并保留手工修改保护。

## 引擎支持

<p>
  <a href="https://phaser.io/"><img src="docs/assets/frameworks/phaser.png" alt="Phaser 4" height="48"></a>&nbsp;&nbsp;&nbsp;
  <a href="https://pixijs.com/"><img src="docs/assets/frameworks/pixijs.svg" alt="PixiJS" height="48"></a>&nbsp;&nbsp;&nbsp;
  <a href="https://www.cocos.com/creator"><img src="docs/assets/frameworks/cocos.png" alt="Cocos" height="48"></a>
</p>

| 框架 / 引擎                   | 导出格式  | 图集旋转 | 验证范围                                                          |
| ----------------------------- | --------- | -------- | ----------------------------------------------------------------- |
| **Phaser 4**（主要目标）      | `phaser4` | 禁用     | 4.2.1 · WebGL 逐像素对比                                          |
| Phaser 3                      | `phaser3` | 禁用     | 3.90.0 · WebGL 逐像素对比                                         |
| **PixiJS**                    | `pixijs`  | 支持     | 8.23.0 · WebGL 逐像素对比                                         |
| **Cocos Creator / Cocos2d-x** | `cocos2d` | 已导出   | plist 格式 3 · 元数据解析与像素还原测试；编辑器及运行时实测待完成 |

以上导出均支持多页和透明裁边。PixiJS 自动加载关联页；Cocos 每页输出一组同名图片和 plist。自研加载器还可使用通用 `json-hash`、`json-array`。

加载示例和验证边界见[框架集成文档](docs/frameworks.md)。[图标来源及许可](docs/assets/frameworks/README.md)。

Godot、Spine、Unity、Unreal Paper2D、Starling、UIKit、Egret、XML、CSS 等导出选项见[完整列表](docs/configuration.md)。自定义导出器可通过 `page.textures` 读取所有纹理变体。

## 排布选项

默认裁去透明边缘并合并重复图片。`atlas` 支持扩边、间距、旋转、正方形和 2 的幂尺寸。`packMode` 可选单次排布 `fast`、默认有限搜索 `best` 和增加搜索起点的 `deep`。`blockAlignment` 按占用的 GPU 块数评分，不强制补齐输出尺寸。[排布原理](docs/packing.md)

## 支持范围

- PNG 和无损 WebP 保留透明通道，JPEG 输出将透明区域合成到黑色背景上。PNG 输出默认会分别开启和关闭自适应行滤波编码每页，保留体积更小的无损结果。
- 通用 core/JSON 支持旋转；Phaser 4/3 导出禁止旋转，因为 Phaser 4.2.1 的实测渲染存在采样错误。
- JSON 的 `meta.version` 表示图集格式版本（0.3.0）。工具版本请看 `npx @spritecrate/cli --version`。
- 暂不提供 GUI、watch 或上游 GUI 工程文件迁移。

输出目录由清单跟踪，已有的无关文件或被手工修改过的同名文件不会被覆盖。详细行为和资源限制见[配置文档](docs/configuration.md)。

## 文档

- [升级到 0.5.0 与旧包迁移](docs/migration.md)
- [配置与输出格式](docs/configuration.md)
- [框架支持与加载方式](docs/frameworks.md)
- [架构设计](docs/architecture.md)
- [上游移植记录](docs/upstream.md)
- [验证记录](docs/validation.md)

## 参与开发

欢迎提交 Issue 和 Pull Request。开发环境、检查命令和贡献约定见 [CONTRIBUTING.md](CONTRIBUTING.md)。

开发环境需要 Node.js `^22.22.2 || ^24.15.0 || ^26.0.0` 和 pnpm `10.34.7`。在仓库根目录运行：

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm check
pnpm example
```

示例会生成测试素材，并在 `examples/output/` 输出图集。

## 致谢

本项目参考了 [odrick/free-tex-packer-core](https://github.com/odrick/free-tex-packer-core)，其中 MaxRects 排布实现基于上游代码进行 TypeScript 改写；图片处理规则与导出格式也参考了该项目。产品功能设计参考了 [odrick/free-tex-packer](https://github.com/odrick/free-tex-packer)。感谢原作者及贡献者。

移植部分保留原作者 Copyright (c) 2018 Alexander Norinchak 及 MIT 条款，详见各包的 `THIRD_PARTY_NOTICES.md` 和 `LICENSES/`。

## 许可证

[MIT](LICENSE) © 2026 [iulo](https://github.com/iulo)。

欢迎在使用工具的产品文档中注明 SpriteCrate；这是自愿请求，不构成额外许可条件。
