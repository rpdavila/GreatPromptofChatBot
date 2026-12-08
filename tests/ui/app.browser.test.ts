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
  await expect(page.getByLabel('Your message')).toBeHidden()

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

test('a conversation and a report survive a look at the other tab', async ({ page }) => {
  await page.getByLabel('Your message').fill('Hello')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.locator('.turn-sent')).toHaveText('Hello')

  await page.getByRole('tab', { name: 'Auditor' }).click()
  await page.getByRole('button', { name: 'Run the audit' }).click()
  const report = page.getByRole('article', { name: 'Audit report' })
  await expect(report).toBeVisible()

  await page.getByRole('tab', { name: 'Chat' }).click()
  await expect(page.locator('.turn-sent')).toHaveText('Hello')
  await page.getByRole('tab', { name: 'Auditor' }).click()
  await expect(report).toBeVisible()
})

test('says so when the report covers another period than the one asked for', async ({ page }) => {
  await page.getByRole('tab', { name: 'Auditor' }).click()
  await page.getByRole('button', { name: 'Run the audit' }).click()
  await expect(page.locator('.notice-period')).toHaveCount(0)

  await page.getByLabel('From').fill('2026-11-05')
  await page.getByRole('button', { name: 'Run the audit' }).click()
  await expect(page.locator('.notice-period')).toHaveText(
    'You asked for 2026-11-05 to 2026-12-03. This report covers 2026-11-01 to 2026-12-03.',
  )
})

test('does not run with a start date after the end date', async ({ page }) => {
  await page.getByRole('tab', { name: 'Auditor' }).click()
  await page.getByLabel('From').fill('2026-12-10')
  await page.getByRole('button', { name: 'Run the audit' }).click()
  await expect(page.getByRole('article', { name: 'Audit report' })).toHaveCount(0)
})

test('Enter sends a message and Shift+Enter starts a new line', async ({ page }) => {
  const box = page.getByLabel('Your message')
  await box.fill('First line')
  await box.press('Shift+Enter')
  await box.pressSequentially('second line')
  await expect(page.locator('.turn-sent')).toHaveCount(0)

  await box.press('Enter')
  await expect(page.locator('.turn-sent')).toHaveText('First line\nsecond line')
  await expect(box).toHaveValue('')
})

test('the report names the policy it was run with, not the one picked since', async ({ page }) => {
  await page.getByRole('tab', { name: 'Auditor' }).click()
  await page.getByRole('button', { name: 'Run the audit' }).click()
  const report = page.getByRole('article', { name: 'Audit report' })
  await expect(report.locator('.report-policy')).toHaveText('Strict policy')

  await page.getByRole('radio', { name: 'Relaxed' }).check()
  await expect(report.locator('.report-policy')).toHaveText('Strict policy')

  await page.getByRole('button', { name: 'Run the audit' }).click()
  await expect(report.locator('.report-policy')).toHaveText('Relaxed policy')
})

test('shows the checks that could not run, and says so at the top', async ({ page }) => {
  await page.getByRole('tab', { name: 'Auditor' }).click()
  await page.getByLabel('From').fill('2026-12-01')
  await page.getByLabel('To', { exact: true }).fill('2026-12-02')
  await page.getByRole('button', { name: 'Run the audit' }).click()

  const report = page.getByRole('article', { name: 'Audit report' })
  await expect(report.locator('.report-count')).toHaveText('No deviation found in the checks that ran. 2 checks could not run.')
  await expect(report.locator('.report-meta')).toHaveText('2026-12-01 to 2026-12-02 · 1 request examined, 2 lines in the event log could not be read')
  await expect(page.getByRole('region', { name: 'Checks that could not run' }).locator('li')).toHaveCount(2)
  await expect(page.locator('.notice-period')).toHaveCount(0)
})

test('the arrow keys move between the tabs, and only the selected tab is in the Tab order', async ({ page }) => {
  const chat = page.getByRole('tab', { name: 'Chat' })
  const auditor = page.getByRole('tab', { name: 'Auditor' })
  await expect(chat).toHaveAttribute('tabindex', '0')
  await expect(auditor).toHaveAttribute('tabindex', '-1')

  await chat.focus()
  await page.keyboard.press('ArrowRight')
  await expect(auditor).toBeFocused()
  await expect(auditor).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('button', { name: 'Run the audit' })).toBeVisible()

  await page.keyboard.press('ArrowRight')
  await expect(chat).toBeFocused()
  await page.keyboard.press('End')
  await expect(auditor).toBeFocused()
  await page.keyboard.press('Home')
  await expect(chat).toBeFocused()
})

test('says where the report will appear, then moves the focus to it', async ({ page }) => {
  await page.getByRole('tab', { name: 'Auditor' }).click()
  await expect(page.getByText('The report appears here after you run the audit.')).toBeVisible()

  await page.getByRole('button', { name: 'Run the audit' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Musterhandel GmbH (fictional)' })).toBeFocused()
  await expect(page.getByText('The report appears here after you run the audit.')).toHaveCount(0)
})

test('new replies are announced to screen readers', async ({ page }) => {
  await expect(page.locator('.turns')).toHaveAttribute('aria-live', 'polite')
})
