// Downloads the on-device search model's files (M6, D56) from Hugging Face at their pinned commit,
// checks each file's size and SHA-256, and puts them under apps/web/public/models/ (gitignored),
// from where the app serves them on its own origin. Files already there with the right hash are
// kept, so repeated builds don't download again. Any mismatch fails the build: a changed file is
// never served.
//
// Usage: node scripts/fetch-models.mjs [--all]
//   --all  every candidate model and every weights file (for the M6 spike benchmark); so does
//          KNITPAD_ALL_MODELS=1, which reaches it through `npm run build`
// Without --all, model folders other than the search model's are removed, so a build never ships
// a candidate the app doesn't use.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import {
  CANDIDATE_MODELS,
  modelFileUrl,
  SEARCH_MODEL,
  SEARCH_WEIGHTS,
} from '../apps/web/src/features/search/models.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'apps', 'web', 'public');
const all = process.argv.includes('--all') || process.env['KNITPAD_ALL_MODELS'] === '1';

/** SHA-256 of a file on disk, or null if there is none. */
async function hashOf(file) {
  try {
    await stat(file);
  } catch {
    return null;
  }
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

async function fetchFile(model, file) {
  const target = path.join(publicDir, ...modelFileUrl(model, file).split('/'));
  if ((await hashOf(target)) === file.sha256) return { file: file.path, downloaded: false };

  await mkdir(path.dirname(target), { recursive: true });
  const url = `https://huggingface.co/${model.repo}/resolve/${model.revision}/${file.path}`;
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok || response.body === null) {
    throw new Error(`${model.name}/${file.path}: HTTP ${String(response.status)} from ${url}`);
  }
  const partial = `${target}.partial`;
  const hash = createHash('sha256');
  let bytes = 0;
  const counted = Readable.fromWeb(response.body).on('data', (chunk) => {
    hash.update(chunk);
    bytes += chunk.length;
  });
  await pipeline(counted, createWriteStream(partial));
  const sha256 = hash.digest('hex');
  if (bytes !== file.bytes || sha256 !== file.sha256) {
    await rm(partial, { force: true });
    throw new Error(
      `${model.name}/${file.path}: expected ${String(file.bytes)} bytes with SHA-256 ${file.sha256}, ` +
        `got ${String(bytes)} bytes with ${sha256}`,
    );
  }
  await rename(partial, target);
  return { file: file.path, downloaded: true };
}

const jobs = (all ? CANDIDATE_MODELS : [SEARCH_MODEL]).flatMap((model) => {
  const weights = all ? Object.values(model.weights) : SEARCH_WEIGHTS.map((k) => model.weights[k]);
  return [model.tokenizer, model.tokenizerConfig, ...weights].map((file) => ({ model, file }));
});

if (!all) {
  // Anything else under public/models (another candidate, other weights) would ship with the build.
  const modelsDir = path.join(publicDir, 'models');
  const keep = new Set(
    jobs.map(({ model, file }) => path.join(publicDir, ...modelFileUrl(model, file).split('/'))),
  );
  const present = await readdir(modelsDir, { recursive: true, withFileTypes: true }).catch(
    () => [],
  );
  for (const entry of present) {
    const full = path.join(entry.parentPath, entry.name);
    if (!entry.isFile() || keep.has(full)) continue;
    await rm(full, { force: true });
    process.stdout.write(`fetch-models: removed ${path.relative(publicDir, full)} (not shipped)\n`);
  }
}

for (const { model, file } of jobs) {
  const result = await fetchFile(model, file);
  process.stdout.write(
    `fetch-models: ${model.name}/${result.file} ${result.downloaded ? 'downloaded and verified' : 'already verified'}\n`,
  );
}
