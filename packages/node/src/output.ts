import type { AstcReport } from './astc.js';
import {
  cacheRecord,
  cachedSummary,
  type IncrementalBuild,
  type BuiltAtlas,
} from './incremental.js';
import { createHash } from 'node:crypto';
import {
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { AtlasError } from '@spritecrate/core';
import type { OutputFile } from '@spritecrate/core';

const MANIFEST = '.spritecrate-manifest.json';
const LOCK = '.spritecrate.lock';
// Coordinate with pre-rename writers and migrate their ownership records safely.
const LEGACY_NAMES = ['spritetunk', 'spritetuck', 'spritestow'];
interface Entry {
  name: string;
  sha256: string;
  astc?: AstcReport;
}

function safeName(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    name !== '.' &&
    name !== '..' &&
    !/[\\/<>:"|?*]/.test(name) &&
    ![...name].some((char) => char.charCodeAt(0) < 32) &&
    !/[. ]$/.test(name) &&
    !/^\.(?:spritecrate|spritetunk|spritetuck|spritestow)/i.test(name) &&
    !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)
  );
}

function digest(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

async function regularFile(file: string): Promise<boolean> {
  try {
    const info = await lstat(file);
    if (!info.isFile() || info.isSymbolicLink())
      throw new AtlasError('OUTPUT_IO', `Refusing nonregular output: ${path.basename(file)}`);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

export async function writeOutput(
  files: readonly OutputFile[],
  options: { directory: string; kind?: 'atlas' | 'sprites' },
): Promise<void> {
  await writeManaged(options, { files, names: validateFiles(files) });
}

export async function writeAtlas(directory: string, atlas: BuiltAtlas): Promise<void> {
  await writeManaged(
    { directory },
    {
      files: atlas.files,
      names: validateFiles(atlas.files),
      ...(atlas.astc ? { astc: atlas.astc } : {}),
    },
  );
}

export function validateFiles(files: readonly OutputFile[]): Set<string> {
  const names = new Set<string>();
  for (const file of files) {
    if (
      !file ||
      !safeName(file.name) ||
      !(file.data instanceof Uint8Array) ||
      names.has(file.name.toLowerCase())
    )
      throw new AtlasError('INVALID_OPTIONS', 'Unsafe or duplicate output filename', {
        name: file?.name,
      });
    names.add(file.name.toLowerCase());
  }
  if (!files.length) throw new AtlasError('INVALID_OPTIONS', 'No output files supplied');
  return names;
}

async function readVerified(
  directory: string,
  entries: Entry[],
): Promise<OutputFile[] | undefined> {
  const files: OutputFile[] = [];
  for (const entry of entries) {
    const target = path.join(directory, entry.name);
    if (!(await regularFile(target))) return;
    const data = await readFile(target);
    if (digest(data) !== entry.sha256) return;
    files.push({ name: entry.name, data: new Uint8Array(data) });
  }
  return files;
}

type ManagedOutput =
  | { files: readonly OutputFile[]; names: Set<string>; astc?: AstcReport[] }
  | IncrementalBuild;
type BuildResult = BuiltAtlas & { cache: 'hit' | 'forced' | 'miss' };

export async function writeIncremental(
  directory: string,
  job: IncrementalBuild,
): Promise<BuildResult> {
  const result = await writeManaged({ directory }, job);
  if (!result) throw new AtlasError('OUTPUT_IO', 'Incremental build returned no output');
  return result;
}

// Cache lookup and commit share the same directory lock and rollback boundary.
async function writeManaged(
  options: { directory: string; kind?: 'atlas' | 'sprites' },
  job: ManagedOutput,
): Promise<BuildResult | undefined> {
  let result: BuildResult | undefined;
  const manifestName = options.kind === 'sprites' ? '.spritecrate-split-manifest.json' : MANIFEST;
  const legacyNames = options.kind === 'sprites' ? [] : LEGACY_NAMES;
  const directory = path.resolve(options.directory);
  await mkdir(directory, { recursive: true }).catch(() => {
    throw new AtlasError('OUTPUT_IO', 'Cannot create output directory');
  });
  let lock;
  try {
    lock = await open(path.join(directory, LOCK), 'wx');
  } catch {
    throw new AtlasError(
      'OUTPUT_IO',
      'Output directory is locked; remove .spritecrate.lock only after confirming no writer is active',
    );
  }
  const legacyLocks: { name: string; handle: Awaited<ReturnType<typeof open>> }[] = [];
  let stage: string | undefined;
  const backups = new Map<string, string>();
  const changed: string[] = [];
  try {
    for (const legacyName of LEGACY_NAMES) {
      const name = `.${legacyName}.lock`;
      try {
        legacyLocks.push({ name, handle: await open(path.join(directory, name), 'wx') });
      } catch {
        throw new AtlasError(
          'OUTPUT_IO',
          `Output directory is locked by a legacy writer; remove ${name} only after confirming no writer is active`,
        );
      }
    }
    const existingManifests: string[] = [];
    for (const name of [manifestName, ...legacyNames.map((legacy) => `.${legacy}-manifest.json`)])
      if (await regularFile(path.join(directory, name))) existingManifests.push(name);
    if (existingManifests.length > 1)
      throw new AtlasError('OUTPUT_IO', 'Multiple current or legacy output manifests exist');
    const previousManifest = existingManifests[0];
    let previous: Entry[] = [];
    let record: unknown;
    if (previousManifest) {
      const manifest = JSON.parse(
        await readFile(path.join(directory, previousManifest), 'utf8'),
      ) as {
        version: unknown;
        files: Entry[];
        cache?: unknown;
      };
      if (
        manifest.version !== 1 ||
        !Array.isArray(manifest.files) ||
        !manifest.files.every(
          (entry) => entry && safeName(entry.name) && /^[a-f0-9]{64}$/.test(entry.sha256),
        )
      )
        throw new AtlasError('OUTPUT_IO', 'Invalid output manifest');
      previous = manifest.files;
      if (previousManifest === MANIFEST) record = manifest.cache;
    }
    let files: readonly OutputFile[];
    let names: Set<string>;
    if ('build' in job) {
      const summary = job.force ? undefined : cachedSummary(record, job.key, previous);
      if (summary) {
        const verified = await readVerified(directory, previous);
        if (verified) {
          const astc = previous.flatMap((entry) => (entry.astc ? [entry.astc] : []));
          return { ...summary, files: verified, cache: 'hit', ...(astc.length ? { astc } : {}) };
        }
      }
      result = { ...(await job.build()), cache: job.force ? 'forced' : 'miss' };
      files = result.files;
      names = validateFiles(files);
    } else {
      ({ files, names } = job);
    }
    const old = new Map(previous.map((entry) => [entry.name, entry.sha256]));
    for (const file of files) {
      const target = path.join(directory, file.name);
      if (await regularFile(target)) {
        if (!old.has(file.name) || digest(await readFile(target)) !== old.get(file.name))
          throw new AtlasError(
            'OUTPUT_IO',
            `Refusing to overwrite an unmanaged or edited file: ${file.name}`,
          );
      }
    }
    const obsolete: string[] =
      previousManifest && previousManifest !== manifestName ? [previousManifest] : [];
    for (const entry of previous) {
      if (names.has(entry.name.toLowerCase())) continue;
      const target = path.join(directory, entry.name);
      if ((await regularFile(target)) && digest(await readFile(target)) === entry.sha256)
        obsolete.push(entry.name);
    }
    stage = await mkdtemp(path.join(directory, '.spritecrate-stage-'));
    // Bind each KTX record to the exact managed file. Incremental checksums
    // cover these entries too, including the per-page encoding settings.
    const stats = 'build' in job ? result?.astc : job.astc;
    const textures = stats && new Map(stats.map((row) => [row.output, row]));
    const entries = files.map((file) => ({
      name: file.name,
      sha256: digest(file.data),
      astc: textures?.get(file.name),
    }));
    const cache =
      result && 'build' in job
        ? cacheRecord(job.key, entries, {
            report: result.report,
            images: result.images,
          })
        : undefined;
    const manifest: OutputFile = {
      name: manifestName,
      data: new TextEncoder().encode(
        `${JSON.stringify({ version: 1, files: entries, cache }, null, 2)}\n`,
      ),
    };
    const outputs = [...files, manifest];
    for (const [index, file] of outputs.entries())
      await writeFile(path.join(stage, `new-${index}`), file.data);
    const affected = [...new Set([...outputs.map((file) => file.name), ...obsolete])];
    for (const [index, name] of affected.entries()) {
      const target = path.join(directory, name);
      if (await regularFile(target)) {
        const backup = path.join(stage, `old-${index}`);
        await copyFile(target, backup);
        backups.set(name, backup);
      }
    }
    for (const [index, file] of outputs.entries()) {
      await rename(path.join(stage, `new-${index}`), path.join(directory, file.name));
      changed.push(file.name);
    }
    for (const name of obsolete) {
      await rm(path.join(directory, name));
      changed.push(name);
    }
  } catch (error) {
    const failures: string[] = [];
    for (const name of changed.reverse()) {
      try {
        const backup = backups.get(name);
        if (backup) await copyFile(backup, path.join(directory, name));
        else await rm(path.join(directory, name), { force: true });
      } catch {
        failures.push(name);
      }
    }
    if (failures.length)
      throw new AtlasError(
        'OUTPUT_IO',
        'Output failed and rollback was incomplete; backup directory retained',
        { files: failures, backup: stage },
      );
    if (stage) {
      await rm(stage, { recursive: true, force: true });
      stage = undefined;
    }
    if (error instanceof AtlasError) throw error;
    throw new AtlasError('OUTPUT_IO', 'Cannot write output files', {
      reason: error instanceof Error ? error.message : String(error),
    });
  } finally {
    for (const { name, handle } of legacyLocks.reverse()) {
      await handle.close();
      await rm(path.join(directory, name), { force: true });
    }
    await lock.close();
    await rm(path.join(directory, LOCK), { force: true });
  }
  if (stage) await rm(stage, { recursive: true, force: true });
  return result;
}
