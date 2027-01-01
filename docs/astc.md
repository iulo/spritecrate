# ASTC textures

Install [Arm astcenc](https://github.com/ARM-software/astc-encoder/releases) on PATH or set the
`ASTCENC` environment variable to its executable. Tested with version 5.7.1.
No encoder is bundled or downloaded by SpriteCrate. The SDK only probes the
encoder when the request enables ASTC. JSON configuration cannot select an
executable.

## Pick the output for each atlas

```sh
npx @spritecrate/cli pack "assets/*.png" --name ui --out-dir dist/ui
npx @spritecrate/cli pack "assets/*.png" --name ui --out-dir dist/ui --outputs png,astc
npx @spritecrate/cli pack "assets/*.png" --name ui --out-dir dist/ui --outputs astc --astc-block 6x6
```

- The default writes `ui.png` and `ui.json`.
- Dual output adds `ui.ktx`. Metadata keeps its original PNG reference.
  Select the KTX sidecar when the device supports the corresponding block size.
- ASTC only writes `ui.ktx` and `ui.json`. The descriptor references the KTX.
  The fallback PNG encoding step is skipped. Use a KTX-aware loader. The
  regular image loader and SpriteCrate's PNG/JPEG/WebP split path cannot decode KTX.

These examples reuse one managed directory. Switching modes removes obsolete,
unedited outputs. Use different directories to keep variants simultaneously.
The first texture in the list is referenced by the descriptor. Use
`--outputs astc,png` to reference KTX while also producing a PNG. One layout
can produce PNG, JPEG, WebP and multiple ASTC variants.

## SDK

```ts
import { packToDirectory } from '@spritecrate/node';

const result = await packToDirectory(
  {
    inputs: ['assets/*.png'],
    atlas: { name: 'ui' },
    outputs: [{ type: 'astc', blockSize: '6x6', quality: 'thorough' }],
  },
  { directory: 'dist/ui', incremental: true },
);
console.log(result.report.astc);
```

`pack`, `packToDirectory` and individual requests to `packBatch` take the
same ordered `outputs` list as JSON config. Strings use default options.
An object configures one variant. Use `nameSuffix` before the extension,
after any page number. The descriptor filename stays tied to the logical page.

```js
const outputs = [
  'png',
  { type: 'astc', blockSize: '4x4', nameSuffix: '-hd' },
  { type: 'astc', blockSize: '6x6', nameSuffix: '-mobile' },
];
```

The ASTC container defaults to `ktx` (KTX 1). Set `filename: '{page}.png.{type}.{ext}'` for `ui.png.astc.ktx`, or `'{page}-{blockSize}.{ext}'` for `ui-6x6.ktx`. Each flat template needs exactly one `{page}`, including the page number when present, and the correct final extension. Use either `filename` or `nameSuffix` per output. The metadata filename stays unchanged. The CLI flag `--outputs`
replaces the whole list. Encoder flags apply to all matching variants in
the final list. Specifying flags for an absent type is an error. Use JSON
for multiple variants of the same type. See [the mapping example](../examples/outputs.mjs).

| Field       | CLI                | Default  | Meaning                                                   |
| ----------- | ------------------ | -------- | --------------------------------------------------------- |
| container   | --astc-container   | ktx      | KTX 1                                                     |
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
Each page has one mip level in a KTX 1 container. When ASTC comes first, choose JSON
hash/array, Phaser 3/4, Phaser hash/array, PixiJS and custom metadata exporters.
The primary KTX descriptor format string is e.g. `ASTC_6x6` or `ASTC_6x6_SRGB`.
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
`sourceSha256` hashes the first PNG in the list or the standalone encoded source,
or the packed straight-alpha RGBA bytes before transforms when PNG is absent.
`sourceKind` distinguishes these cases. The report includes KTX SHA-256,
dimensions, effective settings, encoder version and quality metrics.

Each KTX is checked for valid header fields, size and dimensions. The encoder
decodes it into a private temporary PNG for comparison with the source over
black and white. Near-transparent padding (both alphas at most 4/255) is
ignored. An exact match reports 100 dB. Temporary files are cleaned up.
A quality failure aborts the build before output replacement. Incremental hits
still verify the encoder version and binary hash. They reuse verified files and saved metrics.
A different encoder build or any changed ASTC setting invalidates the cache.

## Runtime selection

The standard descriptor references one primary file. `report.outputs` and
custom exporters' `page.textures` include the filename and resolved settings
of every variant. If you switch files at runtime, pass that mapping along.
Honor the selected texture's flip, alpha convention and sampling color space.
The frame coordinates are shared and do not compensate for those transforms.
