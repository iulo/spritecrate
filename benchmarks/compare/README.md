# How much space does each layout use?

[简体中文](#中文说明) · [All measurements](results.json) · [Runner](compare.mjs)

This benchmark compares three **published npm packages** on the same rectangles. It measures layout quality. It makes no claim about which tool runs fastest or which tool's default image encoder produces the smallest downloads.

## Results

| Published package                                                                  | Settings              | Pages | Total pixels | ASTC 6×6 bytes | Common PNG bytes |
| ---------------------------------------------------------------------------------- | --------------------- | ----: | -----------: | -------------: | ---------------: |
| [@spritecrate/core 0.5.0](https://www.npmjs.com/package/@spritecrate/core/v/0.5.0) | Default best          |    39 |   12,766,142 |      5,716,688 |          348,790 |
| [free-tex-packer-core 0.5.0](https://github.com/odrick/free-tex-packer-core)       | OptimalPacker         |    39 |   13,310,294 |      5,955,072 |          354,918 |
| [maxrects-packer 3.0.0](https://github.com/soimy/maxrects-packer)                  | Best of three per set |    42 |   13,759,283 |      6,161,264 |          355,815 |

For each comparison, we divide the difference in totals by the other packer's total. A positive percentage means SpriteCrate used less space. Summing before division gives larger sheets more weight. The `smaller`, `equal` and `larger` counts in each comparator's JSON entry describe SpriteCrate's area relative to that comparator. None of these values includes JSON descriptors, ZIP compression, mipmaps or GPU allocation overhead.

| Fixture group                  | Input count | Page limit  | Area saved vs Free Texture Packer Core | Area saved vs maxrects-packer |
| ------------------------------ | ----------: | ----------- | -------------------------------------: | ----------------------------: |
| Animation geometry             |         100 | 1536 × 1536 |                                  3.34% |                         9.94% |
| Square icons                   |         320 | 512 × 512   |                                  2.13% |                         1.83% |
| Wide panels                    |         128 | 512 × 512   |                                  5.33% |                         5.07% |
| Horizontal and vertical strips |         320 | 512 × 512   |                                  5.62% |                         5.84% |
| Mixed sizes                    |         320 | 512 × 512   |                                  4.49% |                         4.80% |
| **All sets**                   |   **1,188** |             |                              **4.09%** |                     **7.22%** |

![The animation-2 layout at the same pixel scale for all packers](../../docs/assets/layout-comparison.svg)

Each number identifies the same frame across panels. The colored rectangles include padding. Darker gaps inside a page are unused pixels. The three layouts tie for area on `animation-1`. On `animation-2` (shown), every packer fits the 25 frames on one page, with different aspect ratios.

## What was measured

- **Inputs.** Four [existing fixture sets](../../tests/fixtures/animation-rectangles.json) retain only trimmed dimensions and alias groups from animation frames. Two duplicate frames are collapsed before packing. Four generated families use four fixed seeds each (1–4). All 20 sets and 1,186 distinct input rectangles are included. Every pixel is synthetic. The README's eight icons are a separate usage example.
- **Spacing.** Each tile contains a 1 px extruded edge and then a 1 px transparent margin on all sides. This gives every tool the same physical footprint, including the outer margins. We disable tool-specific padding, trimming, rotation, alias detection and power-of-two rounding. Each set packs independently. Inputs are offered in the same order and each implementation may sort internally. The [historical SpriteCrate comparison](../../docs/packing.md) crops the outer gap, so its numbers differ.
- **Search.** Free Texture Packer Core runs its automatic strategy search via `packAsync`. It shares an algorithm family with SpriteCrate and includes an older maxrects-packer dependency. For the standalone maxrects-packer we enable smart sizing and take the fewest pages, then the least area, from `MAX_EDGE`, `MAX_AREA` and `FILL_WIDTH`. The JSON includes all three trials. SpriteCrate uses its default bounded search with pixel-area scoring. Search budgets differ.
- **Validation.** The runner checks each physical rectangle appears exactly once, fits in bounds, retains its size and never overlaps another. It checks every candidate from the three standalone trials too. Invalid output stops the benchmark.
- **Storage.** Area sums width × height over all pages. ASTC payload is a calculation from each page's dimensions, `16 × ceil(width / 6) × ceil(height / 6)` bytes. PNG size is measured by compositing every layout with the same RGBA tiles and encoding each page with Sharp 0.35.5, level 6, adaptive filtering on. That measures how the arrangement affects compression. It does not measure commercial TexturePacker, stock exporter output, production artwork or network transfer.
- **Counterexample.** Across the four icon sets, SpriteCrate used 1.83% less area than maxrects-packer, yet the normalized PNGs were 2.72% larger. Use your own art to evaluate PNG sizes. The layout rankings may also change with rotation, different page constraints or other sprite distributions.

## Reproduce

From a checkout, use Node 24 and pnpm 10.34.7. The published packers are installed in this directory only. The main workspace and the library dependency trees do not include the comparators.

```sh
cd benchmarks/compare
pnpm install --ignore-workspace --frozen-lockfile
node compare.mjs --check
```

The recorded run used Node 24.21.0 on macOS arm64. Run `node compare.mjs` for JSON on stdout. Progress goes to stderr. `--check` compares every result with the snapshot and regenerates the SVG in memory. Native codec differences can affect PNG bytes on other platforms. Use `--write` to update the snapshot and diagram deliberately, then format the JSON and update the README tables.

## 中文说明

本实验只比较三个公开 npm 包在相同约束下的排布。Free Texture Packer Core 是开源项目，未测试商业版 TexturePacker。三方使用不同的搜索策略，结果不代表执行速度或所有项目的压缩率。

- 4 组真实动画帧尺寸和 16 组固定种子生成的图标、面板、长条与混合矩形全部计入。1,188 个输入在排布前统一去掉 2 个重复帧，实际排入 1,186 个矩形。图像像素均为程序生成。
- 每边统一预留 1 px 扩边和 1 px 透明边距，关闭额外裁切、去重、旋转和 2 的幂取整。逐项验证数量、尺寸、边界和重叠。Free Texture Packer Core 选用 OptimalPacker，maxrects-packer 每组跑三种策略，先比较页数，再比较总面积。
- 百分比按各工具全部页面的合计计算，分母为对照工具的合计。SpriteCrate 总面积分别减少 4.09% 和 7.22%。ASTC 6×6 的理论块数据分别减少 4.00% 和 7.22%。用同一套合成像素、Sharp 等级 6 和自适应滤波编码，PNG 合计分别减少 1.73% 和 1.97%。
- 图标组是一个反例。与 maxrects-packer 相比，SpriteCrate 的面积小 1.83%，PNG 却大 2.72%。实际下载量还取决于素材、编码器与分发方式。
- 上方命令可在独立目录安装固定版本并复核数据和等比例图。完整页尺寸、候选结果和字节数见 [results.json](results.json)。
