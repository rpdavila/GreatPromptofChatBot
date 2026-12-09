import { expect, test } from '@playwright/test'

// Part A against the dev server's gateway: part B with the fake model, a fresh
// copy of samples/events.example.jsonl as the event log, and the observed Azure
// settings (playwright.config.ts).

test.beforeEach(async ({ page }) => {
  await page.goto('/')
})

test('opens on the assistant, with the company name, a greeting and the notice', async ({ page }) => {
  await expect(page).toHaveTitle('Musterhandel Assistant')
  await expect(page.getByRole('heading', { level: 1, name: 'Musterhandel Assistant' })).toBeVisible()
  await expect(page.getByText('Internal, for Musterhandel staff')).toBeVisible()
  await expect(page.locator('.turn-greeting')).toHaveText('Hello, I am the Musterhandel Assistant. How can I help?')
  await expect(page.locator('.composer-notice')).toContainText('never the text')
  await expect(page.getByLabel('Your message')).toBeVisible()
})

// Staff are given this page: nothing on it leads to the audit or names it.
test('shows staff nothing of the auditor', async ({ page }) => {
  await expect(page.getByRole('tab')).toHaveCount(0)
  await expect(page.locator('a')).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText(/audit/i)
  // Nor what a link preview of this page shows.
  await expect(page.locator('meta[name="description"]')).not.toHaveAttribute('content', /audit|policy/i)
})

test('a message and its reply sit on opposite sides, and the newest stays in view', async ({ page }) => {
  for (const text of ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth']) {
    await page.getByLabel('Your message').fill(text)
    await page.getByRole('button', { name: 'Send' }).click()
    await expect(page.locator('.turn-sent').last()).toHaveText(text)
    await expect(page.locator('.turn-waiting')).toHaveCount(0)
  }
  const sent = await page.locator('.turn-sent').last().boundingBox()
  const reply = await page.locator('.turn-reply').last().boundingBox()
  expect(sent && reply && sent.x + sent.width > reply.x + reply.width).toBe(true)
  await expect(page.locator('.turn-reply').last()).toBeInViewport()
  await expect(page.getByLabel('Your message')).toBeInViewport()
})

test('a long message with no spaces wraps inside its bubble', async ({ page }) => {
  await page.getByLabel('Your message').fill('x'.repeat(600))
  await page.getByRole('button', { name: 'Send' }).click()
  const bubble = page.locator('.turn-sent')
  await expect(bubble).toBeVisible()
  const sizes = await bubble.evaluate((element) => [element.scrollWidth, element.clientWidth])
  expect(sizes[0]).toBeLessThanOrEqual(sizes[1])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test('New chat clears the conversation back to the greeting', async ({ page }) => {
  const newChat = page.getByRole('button', { name: 'New chat' })
  await expect(newChat).toBeDisabled()
  await page.getByLabel('Your message').fill('Hello')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.locator('.turn-reply')).toHaveText(/This is the fake model/)

  await newChat.click()
  await expect(page.locator('.turn-sent')).toHaveCount(0)
  await expect(page.locator('.turn-reply')).toHaveCount(0)
  await expect(page.locator('.turn-greeting')).toBeVisible()
  await expect(newChat).toBeDisabled()
})

// A reply that arrived after New chat would land in the new conversation.
test('New chat cannot be used while a reply is on its way', async ({ page }) => {
  await page.getByLabel('Your message').fill('First')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.locator('.turn-reply')).toHaveText(/This is the fake model/)

  let release = () => {}
  await page.route('**/api/chat', async (route) => {
    await new Promise<void>((resolve) => (release = resolve))
    await route.continue()
  })
  await page.getByLabel('Your message').fill('Second')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.locator('.turn-waiting')).toBeVisible()
  await expect(page.getByRole('button', { name: 'New chat' })).toBeDisabled()

  release()
  await expect(page.locator('.turn-waiting')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'New chat' })).toBeEnabled()
})

test('refuses an empty message and says what to do about it', async ({ page }) => {
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByRole('alert')).toHaveText('Type a message before sending it.')
})

test('answers a message from the fake model, which sends it nowhere', async ({ page }) => {
  await page.getByLabel('Your message').fill('Please summarise this invoice')
  await page.getByRole('button', { name: 'Send' }).click()

  const reply = page.locator('.turn-reply')
  await expect(reply).toHaveText(/This is the fake model/)
  // The fake model never echoes the text: its reply is built from the length.
  await expect(reply).not.toHaveText(/invoice/)
  await expect(page.getByLabel('Your message')).toHaveValue('')
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('shows the strict report with its findings, both notices and the priorities', async ({ page }) => {
  await page.goto('/auditor')
  await page.getByRole('button', { name: 'Run the audit' }).click()

  const report = page.getByRole('article', { name: 'Audit report' })
  await expect(report.getByRole('heading', { level: 2, name: 'AI Data-Flow Audit Report' })).toBeVisible()
  await expect(report.locator('.report-company')).toHaveText('Musterhandel GmbH (fictional)')
  await expect(report.locator('.report-period')).toHaveText('2026-11-01 to 2026-12-02')
  await expect(report.locator('.report-examined')).toHaveText('7')
  await expect(report.locator('.report-readable')).toHaveText('Every line readable')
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
  await page.goto('/auditor')
  await page.getByRole('button', { name: 'Run the audit' }).click()
  const report = page.getByRole('article', { name: 'Audit report' })
  await expect(report.locator('.report-count')).toHaveText('8 deviations found')

  await page.getByLabel('Policy').selectOption('relaxed')
  await page.getByRole('button', { name: 'Run the audit' }).click()

  await expect(report.locator('.report-count')).toHaveText('3 deviations found')
  // Same events, same period: only the policy moved.
  await expect(report.locator('.report-examined')).toHaveText('7')
  await expect(report).not.toContainText('allowed_deployment_types')
  await expect(report).not.toContainText('max_log_retention_days')
  // The scope notice is on every report, findings or not.
  await expect(report.locator('.notice-scope')).toBeVisible()
})

test('reports on the period asked for, so no notice about another period', async ({ page }) => {
  await page.goto('/auditor')
  await page.getByLabel('From').fill('2026-11-05')
  await page.getByRole('button', { name: 'Run the audit' }).click()

  const report = page.getByRole('article', { name: 'Audit report' })
  await expect(report.locator('.report-period')).toHaveText('2026-11-05 to 2026-12-02')
  await expect(page.locator('.notice-period')).toHaveCount(0)
})

test('does not run with a start date after the end date', async ({ page }) => {
  await page.goto('/auditor')
  await page.getByLabel('From').fill('2026-12-10')
  await page.getByRole('button', { name: 'Run the audit' }).click()
  await expect(page.getByRole('article', { name: 'Audit report' })).toHaveCount(0)
})

test('does not run with a To date whose next day has no four-digit year', async ({ page }) => {
  await page.goto('/auditor')
  let sent = false
  page.on('request', (request) => {
    if (request.url().endsWith('/api/audit')) sent = true
  })
  await page.getByLabel('To (UTC)').fill('9999-12-31')
  await page.getByRole('button', { name: 'Run the audit' }).click()
  await expect(page.getByRole('button', { name: 'Run the audit' })).toBeEnabled()
  await expect(page.getByRole('article', { name: 'Audit report' })).toHaveCount(0)
  expect(sent).toBe(false)
})

test('a message with an IBAN shows up in an audit of today, sent to the fake model', async ({ page }) => {
  await page.getByLabel('Your message').fill('Please pay DE89 3704 0044 0532 0130 00')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.locator('.turn-reply')).toHaveText(/This is the fake model/)

  // Other tests chat at the same time, so this checks what is found, not how many.
  const today = new Date().toISOString().slice(0, 10)
  await page.goto('/auditor')
  await page.getByLabel('To (UTC)').fill(today)
  await page.getByLabel('From (UTC)').fill(today)
  await page.getByRole('button', { name: 'Run the audit' }).click()

  const report = page.getByRole('article', { name: 'Audit report' })
  await expect(report.locator('.report-period')).toContainText(today)
  await expect(report.locator('.finding').filter({ hasText: 'fake-model.invalid' })).toHaveCount(1)
  await expect(report.locator('.finding').filter({ hasText: 'iban' })).toHaveCount(1)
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
  await page.goto('/auditor')
  await page.getByRole('button', { name: 'Run the audit' }).click()
  const report = page.getByRole('article', { name: 'Audit report' })
  await expect(report.locator('.report-policy')).toHaveText('Strict policy')

  await page.getByLabel('Policy').selectOption('relaxed')
  await expect(report.locator('.report-policy')).toHaveText('Strict policy')

  await page.getByRole('button', { name: 'Run the audit' }).click()
  await expect(report.locator('.report-policy')).toHaveText('Relaxed policy')
})

test('says where the report will appear, then moves the focus to it', async ({ page }) => {
  await page.goto('/auditor')
  await expect(page.getByText('The report appears here after you run the audit.')).toBeVisible()

  await page.getByRole('button', { name: 'Run the audit' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'AI Data-Flow Audit Report' })).toBeFocused()
  await expect(page.getByText('The report appears here after you run the audit.')).toHaveCount(0)
})

test('new replies are announced to screen readers', async ({ page }) => {
  await expect(page.locator('.turns')).toHaveAttribute('aria-live', 'polite')
})
