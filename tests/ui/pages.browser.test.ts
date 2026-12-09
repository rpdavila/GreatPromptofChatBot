import { expect, test } from '@playwright/test'

// Which address shows which page, on the dev server and on the production
// build (vite preview, the third server in playwright.config.ts). Both serve
// index.html for an address that is not a file, and the page picks the screen
// (src/main.tsx), so /auditor and /auditor/ must both reach the auditor.
for (const [server, baseURL] of [
  ['dev server', 'http://127.0.0.1:4173'],
  ['production build', 'http://127.0.0.1:4175'],
] as const) {
  test.describe(server, () => {
    test.use({ baseURL })

    for (const path of ['/auditor', '/auditor/']) {
      test(`${path} shows the auditor and no chat`, async ({ page }) => {
        await page.goto(path)
        await expect(page).toHaveTitle('Data-Flow Auditor')
        await expect(page.getByRole('heading', { level: 1, name: 'Data-Flow Auditor' })).toBeVisible()
        await expect(page.getByRole('button', { name: 'Run the audit' })).toBeVisible()
        await expect(page.getByLabel('Your message')).toHaveCount(0)
      })
    }

    test('/ shows the assistant and no auditor', async ({ page }) => {
      await page.goto('/')
      await expect(page).toHaveTitle('Musterhandel Assistant')
      await expect(page.getByLabel('Your message')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Run the audit' })).toHaveCount(0)
    })
  })
}
