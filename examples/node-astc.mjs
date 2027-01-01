import { packToDirectory } from '@spritecrate/node';

const result = await packToDirectory(
  {
    inputs: ['assets/**/*.png'],
    format: 'json-hash',
    atlas: { name: 'ui' },
    outputs: [{ type: 'astc', blockSize: '6x6' }],
  },
  { directory: 'dist/ui', incremental: true },
);
console.log(result.report.outputs, result.report.astc);
