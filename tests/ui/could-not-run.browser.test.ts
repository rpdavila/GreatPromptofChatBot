import { expect, test } from '@playwright/test'

// Against the second dev server in playwright.config.ts: the invalid example
// log and fake Azure settings whose two reads failed.
test.use({ baseURL: 'http://127.0.0.1:4174' })

test.beforeEach(async ({ page }) => {
  await page.goto('/')
})

test('shows the checks that could not run, and says so at the top', async ({ page }) => {
  await page.goto('/auditor')
  await page.getByLabel('From').fill('2026-12-01')
  await page.getByLabel('To (UTC)').fill('2026-12-01')
  await page.getByRole('button', { name: 'Run the audit' }).click()

  const report = page.getByRole('article', { name: 'Audit report' })
  await expect(report.locator('.report-count')).toHaveText('No deviation found in the checks that ran. 2 checks could not run.')
  await expect(report.locator('.report-period')).toHaveText('2026-12-01')
  await expect(report.locator('.report-examined')).toHaveText('1')
  await expect(report.locator('.report-readable')).toHaveText('2 lines in the event log could not be read')
  await expect(page.getByRole('region', { name: 'Checks that could not run' }).locator('li')).toHaveCount(2)
  await expect(page.locator('.notice-period')).toHaveCount(0)
})
