import { packBatch as run, writeOutput } from '@spritecrate/node';

// Keep the previous example import available to the batch benchmark.
export { run as packBatch };

export async function buildUI(cwd) {
  const groups = ['ui', 'icons', 'effects'];
  const results = await run(
    groups.map((name) => ({
      cwd,
      inputs: [name + '/*.png'],
      atlas: { name },
      outputs: [{ type: 'png', compressionLevel: 7 }],
      profile: true,
    })),
    { concurrency: 2 },
  );
  for (const [index, result] of results.entries()) {
    await writeOutput(result.files, { directory: cwd + '/dist/' + groups[index] });
  }
  return results.map((result) => result.report);
}
