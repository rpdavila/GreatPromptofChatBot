import { expect, test } from '@playwright/test'

// The strict report over the example events (playwright.config.ts, first
// server): eight findings, seven high and one medium.
test.beforeEach(async ({ page }) => {
  await page.goto('/auditor')
  await page.getByRole('button', { name: 'Run the audit' }).click()
  await expect(page.getByRole('article', { name: 'Audit report' })).toBeVisible()
})

test('reads top to bottom: title, details, scope note, legal sentence, count with severities, findings', async ({ page }) => {
  const report = page.getByRole('article', { name: 'Audit report' })
  const order = [
    report.getByRole('heading', { level: 2, name: 'AI Data-Flow Audit Report' }),
    report.locator('.report-meta'),
    report.locator('.notice-scope'),
    report.locator('.notice-legal'),
    report.locator('.report-summary'),
    report.locator('.finding').first(),
  ]
  const tops = await Promise.all(order.map(async (part) => (await part.boundingBox())?.y ?? -1))
  expect(tops.every((top, index) => index === 0 || top > tops[index - 1])).toBe(true)
  await expect(report.locator('.severity-counts li')).toHaveText(['7 high', '1 medium'])
})

test('shows every finding as a card: a plain title, its severity, the policy rule, what was seen and what to do', async ({ page }) => {
  const cards = page.locator('.finding')
  await expect(cards.locator('.finding-title')).toHaveText([
    'Gateway sent requests to a destination the policy does not list',
    'AI deployment of a type the policy does not allow',
    'Sensitive data sent to the AI: IBAN',
    'Sensitive data sent to the AI: Card number',
    'Sensitive data sent to the AI: Email address',
    'Sensitive data sent to the AI: customer_no',
    'Sensitive data sent to the AI: hr_term',
    'Event log kept longer than the policy allows',
  ])
  const first = cards.first()
  await expect(first.locator('.priority')).toHaveText('high')
  await expect(first.locator('.finding-rule')).toHaveText('approved_destinations: [shop-ai.openai.azure.com]')
  await expect(first.locator('dd').first()).toContainText('translate-free.example')
  await expect(first.locator('dt')).toHaveText(['Seen', 'Recommended'])
})

test('puts Seen and Recommended side by side on a wide screen and one under the other on a narrow one', async ({ page }) => {
  const parts = page.locator('.finding').first().locator('.finding-body > div')
  let [seen, recommended] = [await parts.nth(0).boundingBox(), await parts.nth(1).boundingBox()]
  expect(seen && recommended && recommended.x > seen.x && recommended.y === seen.y).toBe(true)

  await page.setViewportSize({ width: 390, height: 800 })
  ;[seen, recommended] = [await parts.nth(0).boundingBox(), await parts.nth(1).boundingBox()]
  expect(seen && recommended && recommended.y > seen.y && recommended.x === seen.x).toBe(true)
})

test('Print / Save as PDF opens the browser print dialog', async ({ page }) => {
  await page.evaluate(() => {
    window.print = () => document.body.setAttribute('data-printed', 'yes')
  })
  await page.getByRole('button', { name: 'Print / Save as PDF' }).click()
  await expect(page.locator('body')).toHaveAttribute('data-printed', 'yes')
})

test('prints the report alone, every finding included', async ({ page }) => {
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('.hero')).toBeHidden()
  await expect(page.locator('.audit-form')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Print / Save as PDF' })).toBeHidden()
  await expect(page.getByText('Same events, same period.')).toBeHidden()
  await expect(page.getByRole('heading', { level: 2, name: 'AI Data-Flow Audit Report' })).toBeVisible()
  for (const card of await page.locator('.finding').all()) await expect(card).toBeVisible()
  await expect(page.locator('.finding')).toHaveCount(8)
})

// Seen once at 700 and 900 wide: an unbroken period ran past its own column
// into the next one.
test('keeps every report detail inside its own column, at any width', async ({ page }) => {
  for (let width = 320; width <= 1400; width += 20) {
    await page.setViewportSize({ width, height: 900 })
    const overflowing = await page.locator('.report-meta dd').evaluateAll((cells) =>
      cells.filter((cell) => cell.scrollWidth > (cell.parentElement?.clientWidth ?? 0)).map((cell) => cell.className),
    )
    expect(overflowing, `at ${width}px`).toStrictEqual([])
  }
})
