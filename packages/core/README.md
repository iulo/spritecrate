# @spritecrate/core

Pack straight-alpha RGBA buffers into texture atlases with frame metadata. The TypeScript core has no Node.js, DOM or native codec dependencies.

```sh
npm install @spritecrate/core
```

```ts
import { pack, exportAtlas } from '@spritecrate/core';

const result = pack({
  sprites: [{ id: 'pixel', width: 1, height: 1, pixels: new Uint8Array([1, 2, 3, 255]) }],
  options: { packMode: 'best', extrude: 1, padding: 2 },
});
const descriptions = exportAtlas(result.pages, 'phaser4');
```

Read `result.pages` for raw RGBA bytes, dimensions and frame coordinates. `exportAtlas` returns descriptor files. Phaser 3 and 4 require rotation to remain disabled.

## Choosing a packing mode

Use `fast` for a single pass, `best` for bounded size search or `deep` for additional search grids. Use `blockAlignment: { width: 6, height: 6 }` to score whole GPU blocks without padding the output.

For image decoding, multi-format encoding, ASTC, the filesystem and incremental builds, use [@spritecrate/node](https://www.npmjs.com/package/@spritecrate/node).

## Documentation

- [Packing comparison and data](https://github.com/iulo/spritecrate/blob/main/benchmarks/compare/README.md)
- [Upgrade guide](https://github.com/iulo/spritecrate/blob/main/docs/migration.md)
- [Project README](https://github.com/iulo/spritecrate#readme)
- [简体中文](https://github.com/iulo/spritecrate/blob/main/README_CN.md)
- [Configuration](https://github.com/iulo/spritecrate/blob/main/docs/configuration.md)

Based in part on [odrick/free-tex-packer-core](https://github.com/odrick/free-tex-packer-core). Adapted portions retain the original attribution; see THIRD_PARTY_NOTICES.md and LICENSES.

## License

MIT © 2026 [iulo](https://github.com/iulo).
