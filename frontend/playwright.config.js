import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  testDir: './tests',
  testMatch: ['reconnect.spec.js', 'initial-connection.spec.js'],
  workers: 1,
  maxFailures: 1,
  timeout: 30000,
  use: { browserName: 'chromium', headless: true },
  webServer: [
    {
      command: 'node server.js',
      cwd: fileURLToPath(new URL('../backend/', import.meta.url)),
      url: 'http://localhost:3001/health',
      reuseExistingServer: false,
    },
    {
      command: 'npm run dev -- --host localhost --port 4321',
      cwd: fileURLToPath(new URL('./', import.meta.url)),
      url: 'http://localhost:4321',
      reuseExistingServer: false,
    },
  ],
});
