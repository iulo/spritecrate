# SpriteCrate

[English](README.md) | 简体中文

面向 JavaScript 项目的纹理图集打包工具，提供 SDK 和命令行支持。

将 PNG、JPEG、WebP 散图合并为图集，生成 Phaser 4、PixiJS 和 Cocos 的描述文件，适合接入游戏资源构建流程。

<p>
  <a href="https://phaser.io/"><img src="docs/assets/frameworks/phaser.png" alt="Phaser 4" height="48"></a>&nbsp;&nbsp;&nbsp;
  <a href="https://pixijs.com/"><img src="docs/assets/frameworks/pixijs.svg" alt="PixiJS" height="48"></a>&nbsp;&nbsp;&nbsp;
  <a href="https://www.cocos.com/creator"><img src="docs/assets/frameworks/cocos.png" alt="Cocos" height="48"></a>
</p>

## 特性

- **图集排布**：五种 MaxRects 策略及自动尺寸搜索，支持多页、固定尺寸、2 的幂尺寸和正方形约束。
- **素材处理**：透明裁边、重复图片合并、可选 90° 旋转和边缘像素扩展。
- **多种导出**：Phaser 4/3、PixiJS 多页 JSON、Cocos plist、通用 JSON Hash/Array；SDK 支持自定义导出。
- **构建集成**：命令行、JSON 配置、dry-run 和机器可读的执行结果。
- **TypeScript 支持**：完整类型声明，可单独使用不依赖 Node.js 或 DOM 的核心包。

## 支持的框架与引擎

| 框架 / 引擎                   | 导出格式  | 图集旋转 | 验证范围                                                          |
| ----------------------------- | --------- | -------- | ----------------------------------------------------------------- |
| **Phaser 4**（主要目标）      | `phaser4` | 禁用     | 4.2.1 · WebGL 逐像素对比                                          |
| Phaser 3                      | `phaser3` | 禁用     | 3.90.0 · WebGL 逐像素对比                                         |
| **PixiJS**                    | `pixijs`  | 支持     | 8.23.0 · WebGL 逐像素对比                                         |
| **Cocos Creator / Cocos2d-x** | `cocos2d` | 已导出   | plist 格式 3 · 元数据解析与像素还原测试；编辑器及运行时实测待完成 |

以上导出均支持多页和透明裁边。PixiJS 自动加载关联页；Cocos 每页输出一组同名图片和 plist。自研加载器还可使用通用 `json-hash`、`json-array`。

加载示例和验证边界见[框架集成文档](docs/frameworks.md)。[图标来源及许可](docs/assets/frameworks/README.md)。

## 快速开始

安装 Node.js SDK：

```bash
npm install @spritecrate/node
```

安装命令行工具（npm 包名为 `@spritecrate/cli`，可执行命令名为 `spritecrate`）：

```bash
npm install --save-dev @spritecrate/cli
npx @spritecrate/cli pack "assets/**/*.png" --out-dir dist/atlas --format phaser4
```

需要 Node.js 22.18.0 或更高版本，所有包均为 ESM。

## 使用

### 命令行

将指定目录中的 PNG 打包为 Phaser 4 图集：

```bash
npx @spritecrate/cli pack "assets/**/*.png" \
  --out-dir dist/atlas \
  --name characters \
  --format phaser4
```

从现有图集还原散图，或按 32 × 32 网格切图：

```sh
npx @spritecrate/cli split dist/atlas/characters.json --out-dir dist/sprites
npx @spritecrate/cli split sheet.png --width 32 --height 32 --out-dir dist/tiles
```

`--keep-trim` 按裁边后的尺寸输出。打包支持 `--scale`、`--scale-method`、`--outputs` 和 `--remove-file-extension`。除 Phaser 4/3、PixiJS 和 Cocos 外，还可导出 Godot、Spine、Unity、Unreal Paper2D、Starling、UIKit、Egret、XML 和 CSS。完整选项见[配置文档](docs/configuration.md)。

也可以使用 JSON 配置文件：

```json
{
  "inputs": ["assets/**/*.png"],
  "outDir": "dist/atlas",
  "format": "phaser4",
  "atlas": {
    "name": "characters",
    "maxWidth": 2048,
    "maxHeight": 2048,
    "trim": true,
    "extrude": 1
  }
}
```

保存为 `spritecrate.config.json` 后运行：

```bash
npx @spritecrate/cli pack --config spritecrate.config.json
```

预览产物而不写入文件，或获取 JSON 格式的执行结果：

```bash
npx @spritecrate/cli pack --config spritecrate.config.json --dry-run
npx @spritecrate/cli pack --config spritecrate.config.json --json
```

配置文件中的路径相对于配置文件所在目录；命令行中传入的路径相对于当前工作目录。更多选项见[配置文档](docs/configuration.md)。

### 纹理输出

`format` 选择描述文件格式，`atlas` 控制排布，`outputs` 按顺序列出同一份排布需要生成的纹理。省略时只生成 PNG。默认参数可直接写格式名，单独调参时写对象。

```ts
const outputs = [
  { type: 'png', compressionLevel: 7 },
  { type: 'astc', blockSize: '4x4', nameSuffix: '-hd' },
  { type: 'astc', blockSize: '6x6', nameSuffix: '-mobile' },
  'webp',
] as const;
```

描述文件引用首项。`report.outputs` 提供逐页的文件名和编码选项。相同格式可以用 `nameSuffix` 区分，见[完整示例](examples/outputs.mjs)。命令行 `--outputs` 替换整个列表，编码参数作用于最终列表中对应格式的所有项。

### Node.js SDK

```ts
import { pack, writeOutput } from '@spritecrate/node';

const result = await pack({
  inputs: ['assets/**/*.png'],
  atlas: {
    name: 'characters',
    maxWidth: 2048,
    maxHeight: 2048,
  },
  format: 'phaser4',
});

await writeOutput(result.files, { directory: 'dist/atlas' });
```

`pack()` 返回产物内容和统计信息，`writeOutput()` 负责写入文件。也可以通过 `{ id, data: Uint8Array }` 直接传入 PNG、JPEG 或 WebP 字节。

完整示例见 [examples/node-basic.mjs](examples/node-basic.mjs)。

### 快速构建与增量输出

```sh
npx @spritecrate/cli pack "assets/**/*.png" --out-dir dist/ui --png-level 7 --png-filter auto --incremental --profile --json
```

PNG 默认使用无损等级 9。打包、拆图都支持 0–9 级压缩。滤波策略 `auto` 对每张图片分别开启、关闭自适应滤波，选择较小的文件，平局时选关闭。指定 `on` 或 `off` 只编码一次。压缩与 `atlas.packMode` 独立。日常开发可保留默认排布并选等级 7，临时预览可试等级 3 和关闭滤波。

```ts
import { packBatch, packToDirectory } from '@spritecrate/node';

const result = await packToDirectory(
  {
    inputs: ['ui/*.png'],
    outputs: [{ type: 'png', compressionLevel: 7, filter: 'auto' }],
    profile: true,
  },
  { directory: 'dist/ui', incremental: true },
);
console.log(result.report.cache, result.report.profile);

const batches = await packBatch([{ inputs: ['icons/*.png'] }, { inputs: ['effects/*.png'] }], {
  concurrency: 2,
});
```

`packBatch` 默认并发数为 2，按请求顺序返回内存产物。遇到失败后停止分配新任务，等待在途任务结束，再抛出输入顺序最早的错误。独立图集使用独立输出目录，见[批量打包示例](examples/node-batch.mjs)。

`--incremental` 只在输入、配置、版本和输出校验均通过时跳过打包。使用 `--force` 强制重建并更新缓存，仍保留手工修改保护。`--profile` 输出阶段耗时、原始 RGBA 字节数、编码字节数和实际选择的 PNG 滤波策略。JSON 中的 `meta.version` 表示图集格式版本，保持 0.3.0。查询工具版本请使用 `spritecrate --version` 或 `VERSION`。

### ASTC 图集

把 [Arm astcenc](https://github.com/ARM-software/astc-encoder/releases) 加入 PATH 或用环境变量 `ASTCENC` 指定可执行文件。普通打包无需安装它。

```sh
spritecrate pack 'assets/*.png' --name ui --outputs png,astc --astc-block 6x6
spritecrate pack 'assets/*.png' --name ui --outputs astc --astc-block 6x6
```

`outputs: ['png', 'astc']` 同时输出 `ui.png` 和 `ui.ktx`，描述文件引用首项 PNG。调换顺序后引用 KTX。设置 `outputs: [{ type: 'astc', blockSize: '6x6' }]` 只输出 KTX 和描述文件。加载 KTX 需要引擎支持。详见[配置说明](docs/configuration.md)和[接入示例](examples/node-astc.mjs)。

### Phaser 4

使用 Phaser 4 的 `multiatlas` 加载器读取导出的图集：

```js
// preload()
this.load.multiatlas('characters', 'dist/atlas/characters.json', 'dist/atlas/');

// create()
this.add.image(100, 100, 'characters', 'assets/hero.png');
```

精灵名称保留输入文件的相对路径和扩展名。Phaser 4 导出要求关闭旋转，详见下方支持范围。

### PixiJS

通过 `--format pixijs` 导出后，加载第一个 JSON：

```js
import { Assets, Sprite } from 'pixi.js';

const sheet = await Assets.load('dist/atlas/characters.json');
const sheets = [sheet, ...sheet.linkedSheets];
const texture = sheets.map((page) => page.textures['assets/hero.png']).find(Boolean);
app.stage.addChild(new Sprite(texture));
```

多页时加载 `characters-0.json`，其余页会自动加载。Cocos 的导入方式见[框架集成文档](docs/frameworks.md#cocos-creator--cocos2d-x)。

### 排布质量

默认 `atlas.packMode: 'best'` 会尝试多种 MaxRects 策略及候选画布尺寸，确定排布后仅合成一次像素。结果的页数与总面积均不大于 `fast` 基线。搜索使用确定的工作量预算，不保证全局最优。

SDK 或 JSON 配置中设置 `atlas.packMode: 'fast'`，可使用 0.1.2 的单次 BSSF 排布。固定尺寸输出仍保留指定尺寸。详见[排布行为与基准](docs/packing.md)。

设置 `atlas.packMode: 'deep'` 可增加搜索起点，代价是更长的构建时间。面向块压缩纹理时，可用 `atlas.blockAlignment: { width: 6, height: 6 }` 按每页实际块数评分，不会强制补齐输出尺寸或改变图片格式。

## 包

| 包                  | 用途                                        |
| ------------------- | ------------------------------------------- |
| `@spritecrate/core` | RGBA 像素处理、图集排布、合成和描述文件导出 |
| `@spritecrate/node` | Node.js SDK，提供图片编解码与文件读写       |
| `@spritecrate/cli`  | 命令行工具，命令名为 `spritecrate`          |

需要直接操作 RGBA 数据时，可单独安装 `@spritecrate/core`。

Phaser 4 是主要目标，保留 `phaser3` 导出选项用于兼容。

## 支持范围

- PNG 和无损 WebP 保留透明通道，JPEG 输出将透明区域合成到黑色背景上。PNG 输出默认会分别开启和关闭自适应行滤波编码每页，保留体积更小的无损结果。
- 通用 core/JSON 支持旋转；Phaser 4/3 导出禁止旋转，因为 Phaser 4.2.1 的实测渲染存在采样错误。
- 暂不提供 GUI、watch 或上游 GUI 工程文件迁移。

输出目录由清单跟踪，已有的无关文件或被手工修改过的同名文件不会被覆盖。详细行为和资源限制见[配置文档](docs/configuration.md)。

## 文档

- [从 SpriteTunk 迁移](docs/migration.md)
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
