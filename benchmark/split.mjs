/**
 * Assigns a fixed tuning / held-out split to benchmark/dataset.json.
 * Stratified by each request's primary tag (first tag), seeded so it is reproducible.
 * Run once; the resulting "split" fields are committed and must not be changed afterwards.
 *
 * Usage: node benchmark/split.mjs [--write]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const SPLIT_SEED = 20261217;
export const HELDOUT_TARGET = 22; // of 62 -> 40 tuning / 22 held-out

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(list, rand) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function assignSplit(requests, seed = SPLIT_SEED, heldoutTarget = HELDOUT_TARGET) {
  const rand = mulberry32(seed);
  const groups = new Map();
  for (const r of requests) {
    const tag = r.tags[0];
    if (!groups.has(tag)) groups.set(tag, []);
    groups.get(tag).push(r.id);
  }

  // Largest-remainder allocation of held-out slots proportional to group size.
  const total = requests.length;
  const tags = [...groups.keys()].sort();
  const alloc = tags.map((t) => {
    const exact = (groups.get(t).length * heldoutTarget) / total;
    return { t, n: Math.floor(exact), rem: exact - Math.floor(exact) };
  });
  let left = heldoutTarget - alloc.reduce((s, a) => s + a.n, 0);
  for (const a of [...alloc].sort((x, y) => y.rem - x.rem || x.t.localeCompare(y.t))) {
    if (left <= 0) break;
    a.n += 1;
    left -= 1;
  }

  const split = {};
  for (const { t, n } of alloc) {
    const ids = shuffle([...groups.get(t)].sort(), rand);
    ids.forEach((id, i) => {
      split[id] = i < n ? 'heldout' : 'tuning';
    });
  }
  return split;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const path = fileURLToPath(new URL('./dataset.json', import.meta.url));
  const data = JSON.parse(readFileSync(path, 'utf8'));
  const split = assignSplit(data.requests);
  const counts = { tuning: 0, heldout: 0 };
  const byTag = {};
  for (const r of data.requests) {
    counts[split[r.id]] += 1;
    const t = r.tags[0];
    byTag[t] = byTag[t] || { tuning: 0, heldout: 0 };
    byTag[t][split[r.id]] += 1;
  }
  console.log(`seed ${SPLIT_SEED}: ${counts.tuning} tuning / ${counts.heldout} held-out`);
  console.log(JSON.stringify(byTag));
  if (process.argv.includes('--write')) {
    const raw = readFileSync(path, 'utf8');
    // Insert "split" right after each request id, keeping the file's formatting.
    const updated = raw.replace(/"id": "([^"]+)", "tags"/g, (_m, id) => `"id": "${id}", "split": "${split[id]}", "tags"`);
    writeFileSync(path, updated);
    console.log('dataset.json updated');
  }
}
