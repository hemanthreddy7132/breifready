/**
 * Fails if the Docker build would miss a file the code imports.
 *
 * Walks the real relative-import graph from:
 *   - the build stage entry points (index.html <script src>, vite.config.js), and
 *   - the runtime entry point (server/index.js),
 * and checks every imported file is inside a path that the matching Dockerfile stage COPYs.
 * Also checks that public/ (copied into dist/ by Vite, not imported) reaches the build stage.
 * (The Render deploy of 8df1047 failed because benchmark/results.json was imported by the UI
 * but not copied into the build stage.)
 *
 * Usage: node scripts/check-docker-context.mjs   (exit 1 on problems)
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const EXTENSIONS = ['', '.js', '.jsx', '.mjs', '.json', '/index.js', '/index.jsx'];
const IMPORT_RE = /(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|import\s*['"]([^'"]+)['"]/g;

const toPosix = (p) => p.split(path.sep).join('/');

/** COPY sources per stage (only local sources; `COPY --from=` is skipped). */
export function parseDockerfile(text) {
  const stages = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (/^FROM\s/i.test(line)) {
      stages.push({ from: line, copies: [] });
      continue;
    }
    const m = line.match(/^COPY\s+(.+)$/i);
    if (!m || !stages.length || /--from=/i.test(m[1])) continue;
    const parts = m[1].replace(/--\S+/g, '').trim().split(/\s+/);
    parts.pop(); // destination
    stages[stages.length - 1].copies.push(...parts.map((p) => p.replace(/^\.\//, '').replace(/\/$/, '')));
  }
  return stages;
}

function resolveImport(fromFile, spec, root) {
  const base = spec.startsWith('/') ? path.join(root, spec) : path.resolve(path.dirname(fromFile), spec);
  for (const ext of EXTENSIONS) {
    const candidate = base + ext;
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/** All local files reachable from `entries` through relative/absolute imports. */
export function importGraph(entries, root) {
  const seen = new Set();
  const missing = [];
  const stack = [...entries];
  while (stack.length) {
    const file = stack.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.(?:m?js|jsx)$/.test(file)) continue; // json, css: leaf files
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(IMPORT_RE)) {
      const spec = m[1] || m[2] || m[3];
      if (!spec || !(spec.startsWith('.') || spec.startsWith('/'))) continue; // packages come from npm ci
      const resolved = resolveImport(file, spec, root);
      if (resolved) stack.push(resolved);
      else missing.push(`${toPosix(path.relative(root, file))} imports "${spec}" which does not exist`);
    }
  }
  return { files: [...seen], missing };
}

const covered = (rel, copies) => copies.some((c) => rel === c || rel.startsWith(`${c}/`));

export function checkDockerContext(root, dockerfileText = readFileSync(path.join(root, 'Dockerfile'), 'utf8')) {
  const stages = parseDockerfile(dockerfileText);
  const problems = [];
  if (stages.length < 2) return { ok: false, problems: ['Expected a build stage and a runtime stage in the Dockerfile.'] };
  const [build, runtime] = [stages[0], stages[stages.length - 1]];

  const html = readFileSync(path.join(root, 'index.html'), 'utf8');
  // A root-absolute src is either a source file (Vite bundles it) or a file Vite serves from public/.
  const htmlEntries = [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => {
    const fromPublic = path.join(root, 'public', m[1]);
    return !existsSync(path.join(root, m[1])) && existsSync(fromPublic) ? fromPublic : path.join(root, m[1]);
  });
  const checks = [
    { stage: 'build', copies: build.copies, entries: [...htmlEntries, path.join(root, 'vite.config.js')], extra: ['index.html'] },
    { stage: 'runtime', copies: runtime.copies, entries: [path.join(root, 'server', 'index.js')], extra: [] },
  ];

  // Vite copies public/ into dist/ without any import: the build stage needs it too.
  if (existsSync(path.join(root, 'public')) && !covered('public', build.copies)) {
    problems.push('build stage: Vite copies public/ into the build, but the Dockerfile does not COPY public');
  }

  for (const c of checks) {
    const { files, missing } = importGraph(c.entries, root);
    problems.push(...missing);
    for (const f of [...files.map((x) => toPosix(path.relative(root, x))), ...c.extra]) {
      if (!covered(f, c.copies)) problems.push(`${c.stage} stage imports ${f}, but the Dockerfile does not COPY it into that stage`);
    }
  }
  return { ok: problems.length === 0, problems, stages };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const res = checkDockerContext(root);
  if (res.ok) {
    console.log('[docker-context] OK: every file imported by the build and the server is copied by the Dockerfile.');
  } else {
    console.error('[docker-context] PROBLEMS:');
    res.problems.forEach((p) => console.error(` - ${p}`));
    process.exit(1);
  }
}
