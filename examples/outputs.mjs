import { pack, writeOutput } from '@spritecrate/node';

const result = await pack({
  inputs: ['assets/**/*.png'],
  atlas: { name: 'ui' },
  outputs: [
    { type: 'png', compressionLevel: 7, filter: 'auto' },
    { type: 'astc', blockSize: '4x4', nameSuffix: '-hd' },
    { type: 'astc', blockSize: '6x6', nameSuffix: '-mobile' },
    'webp',
  ],
});

// A loader can use this map to select a compatible variant and its transforms.
const mapping = {
  name: 'ui.textures.json',
  data: new TextEncoder().encode(JSON.stringify(result.report.outputs, null, 2)),
};
await writeOutput([...result.files, mapping], { directory: 'dist/ui' });
