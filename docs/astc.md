# ASTC textures

Install [Arm astcenc](https://github.com/ARM-software/astc-encoder/releases) on PATH or set the
`ASTCENC` environment variable to its executable. Tested with version 5.7.1.
No encoder is bundled or downloaded by SpriteCrate. The SDK only probes the
encoder when the request enables ASTC. JSON configuration cannot select an
executable.

## Pick the output for each atlas

```sh
spritecrate pack 'assets/*.png' --name ui --out-dir dist/ui
spritecrate pack 'assets/*.png' --name ui --out-dir dist/ui --astc
spritecrate pack 'assets/*.png' --name ui --out-dir dist/ui --astc-only --astc-block 6x6
```

- The default writes `ui.png` and `ui.json`.
- Dual output adds `ui.png.astc.ktx`. Metadata keeps its original PNG reference.
  Select the KTX sidecar when the device supports the corresponding block size.
- ASTC only writes `ui.ktx` and `ui.json`. The descriptor references the KTX.
  The fallback PNG encoding step is skipped. Use a KTX-aware loader. The
  regular image loader and SpriteCrate's PNG/JPEG/WebP split path cannot decode KTX.

These examples reuse one managed directory. Switching modes removes obsolete,
unedited outputs. Use different directories to keep variants simultaneously.
PNG controls are invalid with ASTC only. Select the default PNG atlas settings
for both ASTC modes. JPEG and WebP settings cannot be combined with ASTC.

## SDK

```ts
import { packToDirectory } from '@spritecrate/node';

const result = await packToDirectory(
  {
    inputs: ['assets/*.png'],
    atlas: { name: 'ui' },
    astc: { only: true, blockSize: '6x6', quality: 'thorough' },
  },
  { directory: 'dist/ui', incremental: true },
);
console.log(result.report.astc);
```

`pack`, `packToDirectory` and individual requests to `packBatch` take the
same top-level `astc` setting as JSON config. Omit it or use `false` for
regular output. Use `true` for dual output with defaults, or provide an object.
CLI flags override individual fields. Supplying any ASTC flag enables encoding.
`--astc` and `--astc-only` select mutually exclusive modes. Only atlas packing
accepts these flags.

| Field       | CLI                | Default  | Meaning                                                   |
| ----------- | ------------------ | -------- | --------------------------------------------------------- |
| only        | --astc-only        | false    | No fallback image                                         |
| blockSize   | --astc-block       | 4x4      | Any of the 14 standard 2D sizes in ASTC_BLOCKS            |
| quality     | --astc-quality     | thorough | fastest, fast, medium, thorough, verythorough, exhaustive |
| colorSpace  | --astc-color-space | linear   | linear or srgb LDR sampling profile                       |
| flipY       | --astc-flip-y      | false    | Flip the KTX image rows                                   |
| premultiply | --astc-premultiply | false    | Multiply KTX RGB bytes by alpha before compression        |
| minimumPsnr | --astc-min-psnr    | 0        | Reject pages below this PSNR in dB (0 to 100)             |

ASTC settings never change layout. Use the independent `atlas.blockAlignment`
option if you also want to score page candidates by block count. Texture
orientation, alpha convention and sampling profile must agree with your shader
and loader. The sRGB profile selects the encoder mode and internal format,
without applying an extra color conversion. Transforms affect only KTX.
Each page has one mip level in a KTX 1 container. ASTC only supports JSON
hash/array, Phaser 3/4, Phaser hash/array, PixiJS and custom metadata exporters.
The descriptor format string is e.g. `ASTC_6x6` or `ASTC_6x6_SRGB`.
These descriptors do not install or enable a compressed-texture loader.

## Post-processing and reproducibility

For a pipeline that crops or quantizes a page after packing, finish the PNG and
its frame metadata first. Call the standalone SDK encoder on the **final** image
instead of enabling ASTC in the initial pack request.

```ts
import { encodeAstc } from '@spritecrate/node';

const { file, report } = await encodeAstc(
  { name: 'ui.png', data: finalPngBytes },
  { blockSize: '5x5', premultiply: true, flipY: true, minimumPsnr: 32 },
);
sourceRecord.astc = [report];
```

The standalone encoder accepts an encoded PNG, JPEG or WebP. It returns the
KTX and report in memory. Write the finished files together. Use `report.astc`
on pack results, or `--json` in the CLI. The CLI and `packToDirectory` also store
the per-page report on each KTX entry in `.spritecrate-manifest.json`.
`sourceSha256` hashes the encoded source bytes for dual or standalone output,
or the packed straight-alpha RGBA bytes before transforms for KTX only.
`sourceKind` distinguishes these cases. The report includes KTX SHA-256,
dimensions, effective settings, encoder version and quality metrics.

Each KTX is checked for valid header fields, size and dimensions. The encoder
decodes it into a private temporary PNG for comparison with the source over
black and white. Near-transparent padding (both alphas at most 4/255) is
ignored. An exact match reports 100 dB. Temporary files are cleaned up.
A quality failure aborts the build before output replacement. Incremental hits
still probe the encoder version. They reuse verified files and saved metrics.
A different encoder build or any changed ASTC setting invalidates the cache.
