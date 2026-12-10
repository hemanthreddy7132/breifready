import { defineConfig } from '@playwright/test';

// Ensure local preview server checks bypass any ambient HTTP proxy
delete process.env.http_proxy;
delete process.env.https_proxy;
delete process.env.HTTP_PROXY;
delete process.env.HTTPS_PROXY;
process.env.NO_PROXY = '127.0.0.1,localhost';

export default defineConfig({
  testDir: './e2e',
  reporter: 'list',
  timeout: 30_000,
  fullyParallel: false,
  retries: 0,
  use: {
    baseURL: 'http://127.0.0.1:4173',
    headless: true,
    permissions: ['clipboard-read', 'clipboard-write'],
    launchOptions: {
      args: ['--no-proxy-server'],
    },
  },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js preview --port 4173 --host 127.0.0.1',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 20_000,
  },
});
