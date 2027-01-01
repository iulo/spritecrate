import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pack } from '@spritecrate/node';
import { packBatch } from '../examples/node-batch.mjs';

async function serial(requests) {
  const results = [];
  for (const request of requests) results.push(await pack(request));
  return results;
}

async function measure(file, concurrency) {
  const requests = JSON.parse(readFileSync(file, 'utf8')).map((request) => ({
    ...request,
    inputs: request.inputs.map((input) =>
      typeof input === 'string' ? input : { id: input.id, data: Buffer.from(input.data, 'base64') },
    ),
  }));
  assert(requests.length >= 2, 'Provide at least two independent requests');
  const run = concurrency === 1 ? serial : packBatch;
  const durations = [];
  let outputs;
  for (let i = 0; i < 6; i++) {
    const start = performance.now();
    const results = await run(requests);
    if (i) durations.push(performance.now() - start);
    const hashes = results.map(({ files }) =>
      files.map(({ name, data }) => [name, createHash('sha256').update(data).digest('hex')]),
    );
    if (i) assert.deepEqual(hashes, outputs);
    outputs = hashes;
  }
  return {
    concurrency,
    medianMs: durations.sort((a, b) => a - b)[2],
    peakRssKiB: process.resourceUsage().maxRSS,
    outputs,
  };
}

const [, script, file, mode] = process.argv;
assert(file, 'Usage: node benchmarks/batch.mjs requests.json');
if (mode) {
  assert(mode === '1' || mode === '2');
  console.log(JSON.stringify(await measure(file, Number(mode))));
} else {
  // Fresh processes keep the serial high-water mark out of the parallel run.
  const rows = ['1', '2'].map((n) =>
    JSON.parse(
      execFileSync(process.execPath, [script, file, n], {
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
      }),
    ),
  );
  assert.deepEqual(rows[0].outputs, rows[1].outputs);
  console.log(JSON.stringify(rows, null, 2));
}
