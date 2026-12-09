import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.browser.test.ts',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: [['html', { open: 'never' }], ['list']],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'npm run dev',
      url: 'http://127.0.0.1:4173',
      reuseExistingServer: !process.env.CI,
    },
    // The day Azure could not be read: the invalid example log and fake
    // settings whose two reads failed, for the could-not-run screen
    // (tests/ui/could-not-run.browser.test.ts). The audit only reads the log.
    {
      command: 'npm run dev -- --port 4174 --strictPort',
      url: 'http://127.0.0.1:4174',
      reuseExistingServer: !process.env.CI,
      env: { EVENT_LOG_PATH: 'samples/events.invalid.example.jsonl', AZURE_SETTINGS: 'unreadable' },
    },
  ],
})
