import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests', testMatch: '**/*.spec.ts', fullyParallel: false, workers: 1,
  timeout: 45000, expect: { timeout: 12000 },
  outputDir: 'artifacts/test-results', reporter: [['list'], ['html', { outputFolder: 'artifacts/report', open: 'never' }]],
  use: { baseURL: 'http://127.0.0.1:5173', viewport: { width: 1440, height: 1100 },
    launchOptions: { executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' },
    screenshot: 'only-on-failure', trace: 'retain-on-failure',
  },
  webServer: process.env.CLAIMS_PILOT_URL ? undefined : { command: 'npm run dev', url: 'http://127.0.0.1:5173/api/health', reuseExistingServer: true, timeout: 60000 },
});
