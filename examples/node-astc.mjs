import { packToDirectory } from '@spritecrate/node';

// Configure ASTCENC or put astcenc on PATH before running this example.
const result = await packToDirectory(
  {
    inputs: ['assets/**/*.png'],
    atlas: { name: 'ui' },
    astc: {
      only: true,
      blockSize: '6x6',
      quality: 'thorough',
      colorSpace: 'linear',
      premultiply: false,
      flipY: false,
    },
  },
  { directory: 'dist/ui', incremental: true },
);

console.log(result.files.map((file) => file.name));
console.log(result.report.astc);
