import { spawn } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';

export default async function globalSetup() {
  delete process.env.http_proxy;
  delete process.env.https_proxy;
  delete process.env.HTTP_PROXY;
  delete process.env.HTTPS_PROXY;
  process.env.NO_PROXY = '127.0.0.1,localhost';

  const previewProc = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'preview', '--port', '4173', '--host', '127.0.0.1'],
    {
      stdio: 'ignore',
      detached: false,
      env: {
        ...process.env,
        HTTP_PROXY: '',
        HTTPS_PROXY: '',
        http_proxy: '',
        https_proxy: '',
        NO_PROXY: '127.0.0.1,localhost',
      },
    }
  );

  // Wait until Vite preview responds on 127.0.0.1:4173
  const deadline = Date.now() + 15_000;
  let ready = false;
  while (Date.now() < deadline) {
    try {
      const res = await fetch('http://127.0.0.1:4173/');
      if (res.ok) {
        ready = true;
        break;
      }
    } catch {
      // retry
    }
    await wait(250);
  }

  if (!ready) {
    previewProc.kill('SIGKILL');
    throw new Error('Vite preview server did not become ready on http://127.0.0.1:4173 within 15s');
  }

  // Return teardown function executed by Playwright after all tests complete
  return async () => {
    if (!previewProc.pid) return;
    if (process.platform === 'win32') {
      spawn('taskkill', ['/PID', String(previewProc.pid), '/T', '/F'], {
        stdio: 'ignore',
      });
    } else {
      previewProc.kill('SIGTERM');
    }
  };
}
