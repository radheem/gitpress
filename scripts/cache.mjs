// cache.mjs — persisted build cache (per-Doc modifiedTime + rendered article HTML).
// Restored between CI runs via actions/cache so unchanged Docs skip the Docs API.
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const PATH = '.cache/manifest.json';

export async function readManifest() {
  try {
    const m = JSON.parse(await readFile(PATH, 'utf8'));
    if (!m.docs) m.docs = {};
    return m;
  } catch {
    return { docs: {} };
  }
}

export async function writeManifest(m) {
  await mkdir('.cache', { recursive: true });
  await writeFile(PATH, JSON.stringify(m, null, 2));
}
