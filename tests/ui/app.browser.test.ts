import { expect, test } from '@playwright/test'

// Part A against the stand-in gateway, which answers from
// samples/report.*.example.json. When part B replaces it with the real
// endpoints these tests describe the same screens.

test.beforeEach(async ({ page }) => {
  await page.goto('/')
})

test('opens on the chat and can move to the auditor and back', async ({ page }) => {
  await expect(page.getByRole('heading', { name: 'Data-Flow Auditor' })).toBeVisible()
  await expect(page.getByLabel('Your message')).toBeVisible()

  await page.getByRole('tab', { name: 'Auditor' }).click()
  await expect(page.getByRole('button', { name: 'Run the audit' })).toBeVisible()
  await expect(page.getByLabel('Your message')).toHaveCount(0)

  await page.getByRole('tab', { name: 'Chat' }).click()
  await expect(page.getByLabel('Your message')).toBeVisible()
})

test('refuses an empty message and says what to do about it', async ({ page }) => {
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByRole('alert')).toHaveText('Type a message before sending it.')
})

test('answers a message without sending the text anywhere', async ({ page }) => {
  await page.getByLabel('Your message').fill('Please summarise this invoice')
  await page.getByRole('button', { name: 'Send' }).click()

  const reply = page.locator('.turn-reply')
  await expect(reply).toHaveText(/No model is connected yet/)
  // The gateway never sees its own echo: the reply is built from the length.
  await expect(reply).not.toHaveText(/invoice/)
  await expect(page.getByLabel('Your message')).toHaveValue('')
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('shows the strict report with its findings, both notices and the priorities', async ({ page }) => {
  await page.getByRole('tab', { name: 'Auditor' }).click()
  await page.getByRole('button', { name: 'Run the audit' }).click()

  const report = page.getByRole('article', { name: 'Audit report' })
  await expect(report.getByRole('heading', { name: 'Musterhandel GmbH (fictional)' })).toBeVisible()
  await expect(report.locator('.report-meta')).toHaveText('2026-11-01 to 2026-12-03 · 7 requests examined, every line readable')
  await expect(report.locator('.report-count')).toHaveText('8 deviations found')

  await expect(report.locator('.notice-legal')).toHaveText('Technical deviation confirmed. Legal assessment required.')
  await expect(report.locator('.notice-scope')).toContainText('personal AI account in a browser')

  await expect(report.locator('.finding')).toHaveCount(8)
  // Sorted high before medium: the seven high ones come first.
  await expect(report.locator('.finding .priority')).toHaveText([
    'high', 'high', 'high', 'high', 'high', 'high', 'high', 'medium',
  ])
  await expect(report.locator('.finding').first()).toContainText('translate-free.example')
})

test('the same events under the relaxed policy give a different report, with no code change', async ({ page }) => {
  await page.getByRole('tab', { name: 'Auditor' }).click()
  await page.getByRole('button', { name: 'Run the audit' }).click()
  const report = page.getByRole('article', { name: 'Audit report' })
  await expect(report.locator('.report-count')).toHaveText('8 deviations found')

  await page.getByRole('radio', { name: 'Relaxed' }).check()
  await page.getByRole('button', { name: 'Run the audit' }).click()

  await expect(report.locator('.report-count')).toHaveText('3 deviations found')
  // Same events, same period: only the policy moved.
  await expect(report.locator('.report-meta')).toContainText('7 requests examined')
  await expect(report).not.toContainText('allowed_deployment_types')
  await expect(report).not.toContainText('max_log_retention_days')
  // The scope notice is on every report, findings or not.
  await expect(report.locator('.notice-scope')).toBeVisible()
})
