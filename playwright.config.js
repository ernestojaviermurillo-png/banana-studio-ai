import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  retries: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: 'http://localhost:8080', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'android-movil', use: { ...devices['Pixel 7'] } },
    { name: 'escritorio', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 900 } } },
  ],
  webServer: {
    command: 'GEMINI_API_KEY=test-key APP_ACCESS_TOKEN=test-token node server/index.js',
    url: 'http://localhost:8080/api/health',
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
