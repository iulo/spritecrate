# 配置与行为

## CLI

```bash
npx @spritecrate/cli pack 'assets/**/*.png' --out-dir dist/atlas --name game --format phaser4
npx @spritecrate/cli pack --config spritecrate.config.json --json
npx @spritecrate/cli pack --config spritecrate.config.json --dry-run
```

JSON 配置示例：

```json
{
  "$schema": "./node_modules/@spritecrate/cli/config.schema.json",
  "inputs": ["assets/**/*.png"],
  "outDir": "dist/atlas",
  "format": "phaser4",
  "atlas": {
    "name": "game",
    "maxWidth": 2048,
    "maxHeight": 2048,
    "trim": true,
    "rotate": false,
    "extrude": 1,
    "padding": 2,
    "textureFormat": "webp",
    "removeFileExtension": true
  }
}
```

显式命令行参数覆盖配置。配置中的 inputs/outDir 相对于配置文件；命令行输入和 --out-dir 相对于 cwd。glob 建议加引号。输入默认保留相对目录和文件扩展名作为 frame id，重叠 glob 的同一文件只加载一次。

首期不执行 JS/TS 配置。--dry-run 执行完整处理但不写文件；--json 的 stdout 为单个 JSON 对象，错误诊断写 stderr。

退出码：0 成功；2 配置/参数错误；3 输入、解码、尺寸或资源限制错误；1 输出或未预期执行错误。

## 编码与构建选项

JSON 配置把以下选项写在顶层。SDK 使用 `pack(request)` 和 `split(request)` 处理内存产物，使用 `packToDirectory(request, output)` 写入受管目录。PNG 编码和分析选项放在 request，目录和增量选项放在 output。

| JSON 字段           | CLI 参数      | 默认值 | 行为                                                    |
| ------------------- | ------------- | ------ | ------------------------------------------------------- |
| pngCompressionLevel | --png-level   | 9      | 0–9 的整数，打包和拆图均适用                            |
| pngFilter           | --png-filter  | auto   | auto 对比两路结果，大小相同时关闭滤波。on、off 固定单路 |
| profile             | --profile     | false  | 在报告中增加阶段耗时和每张图的字节数                    |
| incremental         | --incremental | false  | 校验输入与输出，跳过未变化的打包任务                    |
| force               | --force       | false  | 强制重建并生成新的缓存记录                              |

显式设置 PNG 参数时，输出格式必须为 PNG。滤波和压缩等级不改变布局或 RGBA。以下组合可直接写入 JSON 配置，CLI 拆图通过参数单独设置编码选项。

| 用途         | atlas.packMode | pngCompressionLevel | pngFilter | incremental |
| ------------ | -------------- | ------------------- | --------- | ----------- |
| 兼容默认输出 | best           | 9                   | auto      | false       |
| 快速预览     | fast           | 3                   | off       | true        |
| 日常开发     | best           | 7                   | auto      | true        |
| 优先解码速度 | best           | 9                   | off       | true        |
| 优先体积     | deep           | 9                   | auto      | true        |

这些是可选组合。运行环境不会自动切换配置。不同素材的压缩率和解码速度可能不同。

### 缓存和报告

每个输出目录归一个独立的图集任务管理。开启增量构建时，输入按解析后的 ID、顺序和内容计算摘要，配置使用生效值。缓存键还包含工具版本、编码库版本、系统和架构。命中前在目录锁内检查 `.spritecrate-manifest.json` 的缓存校验值和每个文件的 SHA-256。命中时仍需读取输入和产物，跳过解码、排布、编码和产物写入。图片增删、改名或内容变化会导致整组重建。

缓存随受管清单一起提交和回滚。缓存字段缺失或损坏、受管输出缺失会触发重建。所有权清单本身无法解析时停止写入，保留现场。手工编辑过的目标文件仍受保护。`--force` 无需另传 `--incremental`。`--dry-run` 总是完整处理，跳过缓存和写入。自定义导出函数的结果可能受外部状态影响，因此跳过缓存。

增量任务在 `report.cache` 返回 `hit`、`miss` 或 `forced`。开启分析后，`report.profile.timingsMs` 只列出实际执行的阶段。打包的 `pack` 阶段包括裁边、去重、排布和像素合成。拆图用 `loadAndSplit` 记录读取与拆分。每张图片在 `report.profile.images` 中记录文件名、`rawBytes`（未压缩 RGBA）、`encodedBytes` 和 PNG 实际滤波开关。缓存命中复用图片统计，不回放旧耗时。

`packBatch(requests, { concurrency: 2 })` 并发处理多组内存请求。并发数必须是正整数，默认 2。结果按输入顺序返回。失败时等待已启动的任务结束，不再启动新任务。大图集可将并发数设为 1 降低峰值内存。详见[示例](../examples/node-batch.mjs)。

导出 JSON 的 `meta.version` 保留图集格式版本 0.3.0，保证默认输出兼容。工具版本由 CLI 的 `--version` 和 SDK 的 `VERSION` 提供。

## ASTC 纹理

`pack`、`packToDirectory`、`packBatch` 的单项请求和 CLI JSON 配置共用顶层 `astc`。环境变量 `ASTCENC` 或 PATH 提供 Arm astcenc，实测 5.7.1。工具不会自动下载或执行配置文件指定的程序。未开启时不检查编码器。

| SDK / JSON       | CLI          | 以 ui 图集为例                                       |
| ---------------- | ------------ | ---------------------------------------------------- |
| 省略或 false     | 无 ASTC 参数 | ui.png、ui.json                                      |
| true 或配置对象  | --astc       | ui.png、ui.png.astc.ktx、ui.json，描述文件仍指向 PNG |
| { "only": true } | --astc-only  | ui.ktx、ui.json，描述文件直接指向 KTX                |

对象还接受 `blockSize`（默认 4x4）、`quality`（thorough）、`colorSpace`（linear 或 srgb）、`flipY`、`premultiply`（均默认 false）和 `minimumPsnr`（默认 0，单位 dB）。参数只影响纹理编码，排布评分仍由 `atlas.blockAlignment` 控制。CLI 参数和全部默认值见 [ASTC 说明](astc.md)。

双份输出允许加载器按设备能力选择对应纹理。仅 KTX 时不执行兜底 PNG 编码，支持通用 JSON、Phaser、PixiJS 和自定义描述文件导出器，加载端必须自行支持 KTX 和目标压缩块。不支持同时指定 PNG 控制选项。两种模式均不与 JPEG/WebP 目标格式混用。

每页写入前检查 KTX 头、尺寸、块数据并回读画质。目录写入会把记录放在受管清单对应 KTX 条目的 `astc` 字段，SDK 也可读取 `report.astc`。双份输出的源哈希取自 PNG 文件，仅 KTX 时取自变换前的图集 RGBA。需要额外裁切、减色时，可将最终图交给 `encodeAstc`，将报告写入项目自己的来源记录。见 [JSON 配置示例](../examples/astc.config.json)。

## Atlas 选项

| 字段                | 默认值                        | 语义                                              |
| ------------------- | ----------------------------- | ------------------------------------------------- |
| textureFormat       | png                           | `png`、`jpg`（也接受 `jpeg`）、`webp`             |
| removeFileExtension | false                         | 移除精灵名称的最后一个扩展名                      |
| prependFolderName   | true                          | 保留相对目录前缀                                  |
| suffix              | -                             | 多页文件名中，主体与编号之间的分隔符              |
| suffixInitialValue  | 0                             | 多页起始编号                                      |
| name                | atlas                         | 可跨平台使用的 ASCII 文件名主体，不含路径         |
| maxWidth/maxHeight  | 2048/2048                     | 每页上限；整数 1–8192                             |
| packMode            | best                          | best 多策略搜索；fast 单次 BSSF；deep 多起点搜索  |
| blockAlignment      | `{ "width": 1, "height": 1 }` | 每轴 1–8192 的整数，仅影响评分，不补边、不编码    |
| fixedSize           | false                         | 固定为上限尺寸                                    |
| powerOfTwo          | false                         | 两个维度分别为 2 的幂，上限向下取可用幂           |
| square              | false                         | 正方形；可用最大边取两个上限的较小值              |
| trim                | true                          | 以 alpha 严格大于阈值的像素求裁边框               |
| alphaThreshold      | 0                             | 0–255；不改变裁边框内部像素，框外被丢弃           |
| rotate              | false                         | 允许将精灵顺时针旋转 90°                          |
| deduplicate         | true                          | 预处理后按尺寸及完整 RGBA 去重，保留别名          |
| extrude             | 1                             | 向外复制边缘和角像素，不计入 frame                |
| padding             | 2                             | 两块 extrude 后区域之间的最小空隙，无尾部强制间距 |
| border              | 0                             | 图集内容与画布四边的最小留白                      |

fixedSize + square 要求两个上限相等；fixedSize + powerOfTwo 要求固定尺寸本身为幂。不能容纳的精灵抛 IMAGE_TOO_LARGE，不会丢失。

完全透明素材采用 1×1 透明占位，保留源尺寸。裁边关闭时不进行此收缩。预处理不修改输入数据。

## 排布质量

默认 `packMode=best`；也可显式选择 `fast` 或 `deep`。best 包含短边、长边、面积、Bottom Left 和 Contact Point 五种 MaxRects 策略，并在非固定尺寸时搜索候选宽高。保留 fast 基线，不接受页数或总面积比有效基线更大的候选结果；候选之间优先减少页数，再减少各页向上取整后的块数之和，最后减少总面积。同分时保留先找到的方案。

fixedSize=true 时只选择放置策略，不搜索其他尺寸；POT 和正方形约束也参与搜索及结果比较。先选几何排布，再合成像素，不为每次候选尝试编码 PNG。

best 使用确定的候选评分工作量预算；数量较多时可能耗尽预算并退回基线，不能将它理解为穷举或数学最优。fast 的坐标与旧版一致。详见 [Packing](packing.md)。

## 模型与导出

core 的 frame 使用实际图集矩形宽高，rotated=true 时物理宽高交换。旋转默认为顺时针，Spine 打包用逆时针。spriteSourceSize 描述未旋转裁边区域，sourceSize 描述原图。

JSON Hash、JSON Array 导出遵循 TexturePacker 的逻辑宽高约定：rotated=true 时描述中的 frame.w/h 为未旋转宽高。需要据 rotated 交换，才能获得物理采样范围。

Phaser 4 导出不允许旋转。已在 Phaser 4.2.1 的真实 WebGL 渲染中验证：旋转元数据能被加载，但采样像素不正确。因此 SDK 对 format=phaser4 + rotate=true 明确报 INVALID_OPTIONS；core 导出器也拒绝包含已旋转帧的 Phaser 输出。不要通过通用 JSON 格式绕过此限制后加载到 Phaser。

默认单页 PNG 使用 name.png，多页使用 name-0.png、name-1.png。更换图片格式、分页分隔符或起始编号后，描述文件引用随之更新。命名变换冲突时报 DUPLICATE_ID。JSON Hash/Array 每页一个同名 JSON；Phaser 4 为一个 name.json，textures 中引用所有页，使用 this.load.multiatlas 加载。

SDK format 还可传入 `(pages, name) => OutputFile[]` 自定义描述文件导出函数。CLI 和 SDK 支持下表列出的格式。自定义输出文件必须是平铺的安全文件名，不能含目录。

| 格式                                           | 描述文件                                |
| ---------------------------------------------- | --------------------------------------- |
| `phaser4`、`phaser3`                           | 多页 JSON                               |
| `phaser-hash`、`phaser-array`                  | 每页 JSON Hash / Array                  |
| `json-hash`、`json-array`、`pixijs`、`egret2d` | 每页 JSON                               |
| `cocos2d`、`uikit`                             | 每页 plist                              |
| `xml`、`starling`                              | 每页 XML                                |
| `css`、`old-css`                               | 每页 CSS                                |
| `godot-atlas`、`godot-tileset`                 | 每页 .tpsheet / .tpset，需对应导入插件  |
| `spine`                                        | 多页 .atlas                             |
| `unity3d`                                      | 每页 .tpsheet（TexturePacker Importer） |
| `unreal`                                       | 每页 .paper2dsprites                    |

`old-css` 和 `egret2d` 打包时关闭裁边。Phaser、Godot、UIKit、Unity、旧版 CSS 和 Egret 的导出要求关闭旋转。直接通过 core 导出已排好的旋转帧到 Spine 时，打包需传入 `counterclockwise: true`。新增引擎格式按文件结构验证，编辑器和运行时的接入验证范围见 [Framework integration](frameworks.md)。

## 图片格式和缩放

Node SDK 在 pack 请求顶层接受 `scale`（默认 1）和 `scaleMethod`（默认 `BILINEAR`）。也可在 JSON 配置顶层设置，或用 `--scale` 和 `--scale-method` 覆盖。采样方式包括 `BILINEAR`、`NEAREST_NEIGHBOR`、`BICUBIC`、`HERMITE`、`BEZIER`。逐张缩放，尺寸四舍五入且至少为 1 像素，然后裁边、去重和打包。原图任一边只有 1 像素时，三种三次插值回退到双线性。尺寸限制、间距和像素坐标以最终输出为准。

纹理格式使用 `atlas.textureFormat` 或 `--texture-format`。PNG 为默认，WebP 使用无损编码，JPEG 以黑色合成透明区域。输入按内容识别静态 PNG、JPEG、WebP。改用其他格式前，请确认加载侧支持对应编码。

## 拆图

```sh
npx @spritecrate/cli split dist/atlas/game.json --out-dir dist/sprites
npx @spritecrate/cli split legacy.xml --image legacy.png --keep-trim
npx @spritecrate/cli split sheet.png --width 32 --height 32 --padding 1
```

支持 JSON Hash / Array、Phaser 多页 JSON、PixiJS 关联页、Free Texture Packer XML、Starling XML、UIKit plist、Cocos format 3 plist 和 Spine atlas。默认按描述文件引用读取图片，路径相对于描述文件；单页可用 `--image` 指定图片。在缺少描述文件时用固定网格，`--padding` 为每格每侧的空隙，右边和底部的不足一格区域会跳过。

默认按源尺寸和裁边偏移还原透明留白，`--keep-trim` 只输出裁边后的像素。产物为平铺的 PNG，路径分隔符与不适合做文件名的字符会作百分号转义。CLI 默认写入 `dist/sprites`，支持 `--dry-run` 和 `--json`。拆图与打包分别管理产物。

SDK 对应 `split({ atlas, image?, cwd?, keepTrim? })` 或 `split({ image, grid: { width, height, padding? } })`。返回 `{ files, report }`，可交给 `writeOutput(files, { directory, kind: 'sprites' })`。

## PixiJS 与 Cocos

`format=pixijs` 输出每页 JSON Hash，额外通过 meta.related_multi_packs 关联其他页。单页加载 name.json，多页加载 name-0.json；精灵分布在主 sheet 与 linkedSheets 的 textures 中。支持 rotate=true，已通过 PixiJS 8.23.0 WebGL 逐像素验证。

`format=cocos2d` 每页输出同名 PNG + plist，使用 Cocos2d-x plist 格式 3。包含原图尺寸、裁边中心偏移、纹理位置、未旋转逻辑宽高及旋转标记。支持多页与旋转，已通过独立 plist 解析和像素还原测试；Cocos Creator 编辑器导入和运行时渲染待实测。XML 1.0 不能表示的 frame id 会报 INVALID_INPUT。

集成示例和验证范围见 [Framework integration](frameworks.md)。

## 输出所有权

writeOutput 使用锁、暂存文件、备份及 manifest。它拒绝覆盖非本工具管理或被用户编辑过的目标文件。只删除上一轮 manifest 记录且哈希仍匹配的旧文件，保留无关文件和编辑过的旧产物。

拒绝路径穿越、符号链接目标及大小写冲突。多文件替换不是文件系统事务；异常时尝试回滚，失败时保留备份目录并明确报错。不要在另一个进程仍在运行时手动删除锁文件。

## 限制与兼容

- 解码统一为直通 alpha 的 sRGB RGBA。拆图输出 PNG。
- 每个输入或输出页最多 16,777,216 像素；输入总像素和输出总像素分别最多 67,108,864；每次最多 10,000 个精灵。
- 单任务顺序处理图片，PNG 的 auto 模式并行比较两种编码。多任务使用有界并发。尚无 watch 或 Worker 池。
- 固定输入、配置和版本环境下排布及输出稳定；不保证不同原生编码器环境下 PNG 字节一致。
- 不读取上游 GUI 工程，不承诺旧 SDK 配置或布局逐字节兼容。
- ESM-only；CommonJS 调用方可使用动态 import。

## Phaser 版本

Phaser 4 是主要目标，使用 format=phaser4。保留 phaser3 作为兼容入口；当前两者都使用 multiatlas 描述结构，且都禁止旋转。
