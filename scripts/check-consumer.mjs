import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';

const root = process.cwd();
const useRegistry = process.argv.includes('--registry');
const temporary = await mkdtemp(path.join(tmpdir(), 'spritecrate-consumer-'));
const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
const tooling = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const dependencies = {};
for (const name of ['core', 'node', 'cli']) {
  const manifest = JSON.parse(
    await readFile(path.join(root, 'packages', name, 'package.json'), 'utf8'),
  );
  dependencies[manifest.name] = useRegistry
    ? manifest.version
    : `file:${path.join(root, '.cache', 'packs', `spritecrate-${name}-${manifest.version}.tgz`)}`;
}
const run = (args, capture = false) =>
  execFileSync(pnpm, args, {
    cwd: temporary,
    stdio: capture ? 'pipe' : 'inherit',
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
try {
  const deadline = Date.now() + 10 * 60 * 1000;
  if (useRegistry) {
    while (true) {
      const missing = [];
      for (const [name, version] of Object.entries(dependencies)) {
        const response = await fetch(`https://registry.npmjs.org/${encodeURIComponent(name)}`, {
          cache: 'no-store',
          signal: AbortSignal.timeout(15000),
        });
        if (response.ok) {
          const metadata = await response.json();
          const published = metadata.versions[version];
          if (published) {
            // npm metadata can propagate before the associated tarball is downloadable.
            const archive = await fetch(published.dist.tarball, {
              method: 'HEAD',
              cache: 'no-store',
              signal: AbortSignal.timeout(15000),
            });
            if (archive.ok) continue;
            if (archive.status !== 404) throw new Error(`Tarball returned ${archive.status}`);
          }
        } else if (response.status !== 404) throw new Error(`Registry returned ${response.status}`);
        missing.push(`${name}@${version}`);
      }
      if (!missing.length) break;
      if (Date.now() >= deadline) throw new Error(`Registry timed out: ${missing.join(', ')}`);
      console.log(`Waiting: ${missing.join(', ')}`);
      await new Promise((resolve) => setTimeout(resolve, 10000));
    }
  }
  await writeFile(
    path.join(temporary, 'package.json'),
    JSON.stringify(
      {
        private: true,
        type: 'module',
        dependencies,
        devDependencies: {
          typescript: tooling.devDependencies.typescript,
          '@types/node': tooling.devDependencies['@types/node'],
        },
        pnpm: { overrides: dependencies },
      },
      null,
      2,
    ),
  );
  const installArgs = [
    'install',
    ...(useRegistry ? [] : ['--prefer-offline']),
    '--ignore-scripts',
    '--registry=https://registry.npmjs.org',
  ];
  while (true) {
    try {
      const output = run(installArgs, useRegistry);
      if (output) process.stdout.write(output);
      break;
    } catch (error) {
      const diagnostic = `${error.stdout ?? ''}${error.stderr ?? ''}`;
      // A successful metadata/tarball probe does not guarantee that every registry
      // cache used by pnpm has received the new package yet.
      const pendingPackage = Object.keys(dependencies).some((name) =>
        diagnostic.includes(`${name} is not in the npm registry`),
      );
      if (
        !useRegistry ||
        !diagnostic.includes('ERR_PNPM_FETCH_404') ||
        !pendingPackage ||
        Date.now() >= deadline
      ) {
        if (diagnostic) process.stderr.write(diagnostic);
        throw error;
      }
      console.log('Published package installation returned 404; retrying in 10s.');
      await new Promise((resolve) => setTimeout(resolve, 10000));
    }
  }
  await mkdir(path.join(temporary, 'assets'));
  await sharp({ create: { width: 2, height: 3, channels: 4, background: '#ff0000' } })
    .png()
    .toFile(path.join(temporary, 'assets', 'a.png'));
  await writeFile(
    path.join(temporary, 'consumer.ts'),
    `
import { pack as packPixels } from '@spritecrate/core';
import { pack, packBatch, packToDirectory, writeOutput, split, encodeAstc,type PackRequest,type AstcReport } from '@spritecrate/node';
const core = packPixels({ sprites: [{ id: 'x', width: 1, height: 1, pixels: new Uint8Array([1, 2, 3, 255]) }] });
if (core.pages.length !== 1) throw new Error('core consumer failed');
const result = await pack({ inputs: ['assets/*.png'], format: 'phaser4' });
await writeOutput(result.files, { directory: 'sdk-output' });
const request:PackRequest={inputs:['assets/*.png'],outputs:[{type:'png',compressionLevel:7,filter:'off'}],profile:true};
if(process.env.ASTCENC){
  const compressed=await pack({inputs:request.inputs,outputs:[{type:'astc',blockSize:'5x5',quality:'fastest'}]});
  const page:AstcReport=compressed.report.astc![0];
  const encoded=await encodeAstc(result.files[0],{blockSize:'5x5',quality:'fastest'});
  if(page.sourceKind!=='rgba'||page.ktxSha256!==encoded.report.ktxSha256)throw new Error('ASTC SDK mismatch');
}
const batch=await packBatch([request,request],{concurrency:2});
if(batch.length!==2||batch[1].report.profile?.images[0].pngFilter!=='off')throw new Error('batch profile missing');
const output={directory:'incremental-output',incremental:true};
await packToDirectory(request,output);
if((await packToDirectory(request,output)).report.cache!=='hit')throw new Error('cache miss');
const restored=await split({image:'assets/a.png',grid:{width:2,height:3},png:{filter:'on'},profile:true});
if(restored.report.profile?.images[0].pngFilter!=='on')throw new Error('split profile missing');
for (const format of ['pixijs', 'cocos2d'] as const) {
  const output = await pack({ inputs: ['assets/*.png'], format });
  const suffix = format === 'cocos2d' ? '.plist' : '.json';
  if (!output.files.some(file => file.name.endsWith(suffix))) throw new Error(format + ' consumer output missing');
}
`,
  );
  await writeFile(
    path.join(temporary, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'NodeNext',
        strict: true,
        types: ['node'],
        outDir: 'built',
      },
      include: ['consumer.ts'],
    }),
  );
  run(['exec', 'tsc']);
  execFileSync(process.execPath, ['built/consumer.js'], { cwd: temporary, stdio: 'inherit' });
  run(['exec', 'spritecrate', 'pack', 'assets/*.png', '--out-dir', 'cli-output', '--json']);
  if (process.env.ASTCENC) {
    const { files, report } = JSON.parse(
      run(
        [
          'exec',
          'spritecrate',
          'pack',
          'assets/*.png',
          '--outputs',
          'astc',
          '--astc-quality',
          'fastest',
          '--out-dir',
          'compressed',
          '--json',
        ],
        true,
      ),
    );
    if (
      files.length !== 2 ||
      files[0].name !== 'atlas.ktx' ||
      report.astc[0].ktxBytes !== files[0].bytes
    )
      throw new Error('ASTC CLI consumer failed');
  }
  const incrementalArgs = [
    'exec',
    'spritecrate',
    'pack',
    'assets/*.png',
    '--out-dir',
    'cli-cache',
    '--incremental',
    '--profile',
    '--json',
    '--png-level',
    '3',
    '--png-filter',
    'off',
  ];
  for (const cache of ['miss', 'hit']) {
    const { report } = JSON.parse(run(incrementalArgs, true));
    if (report.cache !== cache || report.profile.images[0].pngFilter !== 'off')
      throw new Error('CLI cache/profile mismatch');
  }
  const json = JSON.parse(await readFile(path.join(temporary, 'cli-output', 'atlas.json'), 'utf8'));
  if (!json.frames['assets/a.png']) throw new Error('CLI consumer output is missing the frame');
  for (const format of ['pixijs', 'cocos2d']) {
    const directory = `cli-${format}`;
    run([
      'exec',
      'spritecrate',
      'pack',
      'assets/*.png',
      '--format',
      format,
      '--out-dir',
      directory,
      '--json',
    ]);
    const suffix = format === 'cocos2d' ? '.plist' : '.json';
    const descriptor = await readFile(path.join(temporary, directory, 'atlas' + suffix), 'utf8');
    if (
      format === 'pixijs'
        ? !JSON.parse(descriptor).frames['assets/a.png']
        : !descriptor.includes('<key>assets/a.png</key>')
    ) {
      throw new Error(format + ' CLI consumer output is missing the frame');
    }
  }
  console.log(
    `${useRegistry ? 'Public npm registry' : 'Installed tarballs'}: SDK runtime, TypeScript declarations and CLI bin passed.`,
  );
} finally {
  await rm(temporary, { recursive: true, force: true });
}
