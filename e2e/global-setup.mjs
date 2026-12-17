import { spawn } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';

/**
 * Two servers for the end-to-end tests:
 *   127.0.0.1:4173  vite preview of dist/ with NO backend (local-only journeys, "backend off")
 *   127.0.0.1:4174  dist/ + the real API with an in-memory questionnaire store, or real PostgreSQL
 *                   when TEST_DATABASE_URL is set (scripts/e2e-server.mjs; never DATABASE_URL)
 */
const childEnv = () => ({
  ...process.env,
  HTTP_PROXY: '',
  HTTPS_PROXY: '',
  http_proxy: '',
  https_proxy: '',
  NO_PROXY: '127.0.0.1,localhost',
});

async function waitFor(url, proc, name) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    if (proc.exitCode !== null) break;
    await wait(250);
  }
  proc.kill('SIGKILL');
  throw new Error(`${name} did not become ready on ${url} within 20s`);
}

function stop(proc) {
  if (!proc?.pid) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    proc.kill('SIGTERM');
  }
}

export default async function globalSetup() {
  delete process.env.http_proxy;
  delete process.env.https_proxy;
  delete process.env.HTTP_PROXY;
  delete process.env.HTTPS_PROXY;
  process.env.NO_PROXY = '127.0.0.1,localhost';

  const previewProc = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', '4173', '--strictPort', '--host', '127.0.0.1'], {
    stdio: 'ignore',
    env: childEnv(),
  });
  const apiProc = spawn(process.execPath, ['scripts/e2e-server.mjs', '4174'], {
    stdio: ['ignore', 'ignore', 'inherit'],
    env: childEnv(),
  });

  try {
    await waitFor('http://127.0.0.1:4173/', previewProc, 'Vite preview');
    await waitFor('http://127.0.0.1:4174/api/health', apiProc, 'E2E API server');
  } catch (err) {
    stop(previewProc);
    stop(apiProc);
    throw err;
  }

  return async () => {
    stop(previewProc);
    stop(apiProc);
  };
}
