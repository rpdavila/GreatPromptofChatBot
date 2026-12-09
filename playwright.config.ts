import { defineConfig, devices } from '@playwright/test'

// A node one-liner rather than cp, so the command also runs where the shell is
// cmd.exe. `node -e` has the built-in modules such as fs available by name
// (observed on Node 22.23).
function freshLog(from: string, to: string): string {
  return `node -e "fs.mkdirSync('data/browser-tests', { recursive: true }); fs.copyFileSync('${from}', '${to}')"`
}

// Runs one command with NODE_ENV set to development and leaves the rest of the
// line alone, the same way on every shell, cmd.exe included.
function inDevelopment(command: string): string {
  return `node -e "process.env.NODE_ENV = 'development'; child_process.execSync('${command}', { stdio: 'inherit' })"`
}

// The dev server reads the developer's .env (vite.config.ts), where the Azure
// OpenAI settings may be. Empty in the environment wins over .env, so every
// test server uses the fake model and no test message reaches Azure.
const FAKE_MODEL = { AZURE_OPENAI_ENDPOINT: '', AZURE_OPENAI_DEPLOYMENT: '', AZURE_OPENAI_API_VERSION: '' }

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
  // Each server starts on its own fresh copy of an example log under
  // data/browser-tests/ (gitignored), since the chat writes to it: the tests
  // never depend on this machine's data/events.jsonl or on a tracked sample.
  // No server is reused: a dev server already running on these ports would
  // have its own log, and the tests would write into it. Stop it first.
  webServer: [
    {
      command: `${freshLog('samples/events.example.jsonl', 'data/browser-tests/events.jsonl')} && npm run dev`,
      url: 'http://127.0.0.1:4173',
      reuseExistingServer: false,
      env: { EVENT_LOG_PATH: 'data/browser-tests/events.jsonl', AZURE_SETTINGS: 'observed', ...FAKE_MODEL },
    },
    // The day Azure could not be read: the invalid example log and fake
    // settings whose two reads failed, for the could-not-run screen
    // (tests/ui/could-not-run.browser.test.ts).
    {
      command: `${freshLog('samples/events.invalid.example.jsonl', 'data/browser-tests/could-not-run.jsonl')} && npm run dev -- --port 4174 --strictPort`,
      url: 'http://127.0.0.1:4174',
      reuseExistingServer: false,
      env: { EVENT_LOG_PATH: 'data/browser-tests/could-not-run.jsonl', AZURE_SETTINGS: 'unreadable', ...FAKE_MODEL },
    },
    // The production build, for which address shows which page
    // (tests/ui/pages.browser.test.ts). vite preview sets NODE_ENV to
    // production when it is unset, and the server then refuses the fake staff
    // ID, so it is set for the preview only: set for the build too, it would
    // make a development bundle.
    {
      command: `${freshLog('samples/events.example.jsonl', 'data/browser-tests/preview.jsonl')} && npm run build && ${inDevelopment('npx vite preview --port 4175 --strictPort')}`,
      url: 'http://127.0.0.1:4175',
      reuseExistingServer: false,
      env: { EVENT_LOG_PATH: 'data/browser-tests/preview.jsonl', AZURE_SETTINGS: 'observed', ...FAKE_MODEL },
    },
  ],
})
