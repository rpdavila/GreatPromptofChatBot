import { expect, test } from '@playwright/test'

// The strict report over the example events (playwright.config.ts, first
// server): eight findings, seven high and one medium.
test.beforeEach(async ({ page }) => {
  await page.goto('/auditor')
  await page.getByRole('button', { name: 'Run the audit' }).click()
  await expect(page.getByRole('article', { name: 'Audit report' })).toBeVisible()
})

test('a slim bar names the tool and, once a report names it, the company', async ({ page }) => {
  await expect(page.locator('.topbar h1')).toHaveText('Data-Flow Auditor')
  await expect(page.locator('.topbar-company')).toHaveText('Musterhandel GmbH (fictional)')
  await page.goto('/auditor')
  await expect(page.locator('.topbar-company')).toHaveCount(0)
})

test('puts the dates, the policy and the run button in one row, Strict by default', async ({ page }) => {
  const controls = [page.getByLabel('From (UTC)'), page.getByLabel('To (UTC)'), page.getByLabel('Policy'), page.getByRole('button', { name: 'Run the audit' })]
  const boxes = await Promise.all(controls.map((control) => control.boundingBox()))
  const bottoms = boxes.map((box) => Math.round((box?.y ?? 0) + (box?.height ?? 0)))
  expect(new Set(bottoms).size).toBe(1)
  expect(boxes.every((box, index) => index === 0 || (box?.x ?? 0) > (boxes[index - 1]?.x ?? 0))).toBe(true)
  await expect(page.getByLabel('Policy')).toHaveValue('strict')
})

test('reads top to bottom: title, details, tiles, count, scope note, legal sentence, findings, data limitations', async ({ page }) => {
  const report = page.getByRole('article', { name: 'Audit report' })
  const order = [
    report.getByRole('heading', { level: 2, name: 'AI Data-Flow Audit Report' }),
    report.locator('.report-meta'),
    report.locator('.summary-tiles'),
    report.locator('.report-count'),
    report.locator('.notice-scope'),
    report.locator('.notice-legal'),
    report.locator('.findings'),
    report.getByRole('region', { name: 'Data limitations' }),
  ]
  const tops = await Promise.all(order.map(async (part) => (await part.boundingBox())?.y ?? -1))
  expect(tops.every((top, index) => index === 0 || top > tops[index - 1])).toBe(true)
})

test('shows only real numbers in the tiles, and when it was run by this browser', async ({ page }) => {
  const before = new Date()
  before.setUTCSeconds(0, 0)
  await page.goto('/auditor')
  await page.getByRole('button', { name: 'Run the audit' }).click()
  const report = page.getByRole('article', { name: 'Audit report' })
  await expect(report.locator('.summary-tiles dt')).toHaveText(['Requests examined', 'Deviations', 'High', 'Medium'])
  await expect(report.locator('.tile-value')).toHaveText(['7', '8', '7', '1'])
  const runAt = Date.parse(((await report.locator('.report-run-at').textContent()) ?? '').replace(' UTC', 'Z').replace(' ', 'T'))
  expect(runAt).toBeGreaterThanOrEqual(before.getTime())
  expect(runAt).toBeLessThanOrEqual(Date.now())
})

test('lists every finding in a table: number, severity, plain title with the rule line, what we saw, recommended', async ({ page }) => {
  const table = page.getByRole('table', { name: 'Findings' })
  await expect(table.getByRole('columnheader')).toHaveText(['#', 'Severity', 'Finding', 'What we saw', 'Recommended'])
  const rows = table.locator('tbody tr')
  await expect(rows).toHaveCount(8)
  await expect(rows.locator('.finding-number')).toHaveText(['1', '2', '3', '4', '5', '6', '7', '8'])
  await expect(rows.locator('.finding-title')).toHaveText([
    'Gateway sent requests to a destination the policy does not list',
    'AI deployment of a type the policy does not allow',
    'Sensitive data sent to the AI: IBAN',
    'Sensitive data sent to the AI: Card number',
    'Sensitive data sent to the AI: Email address',
    'Sensitive data sent to the AI: customer_no',
    'Sensitive data sent to the AI: hr_term',
    'Event log kept longer than the policy allows',
  ])
  const first = rows.first()
  await expect(first.locator('.priority')).toHaveText('high')
  await expect(first.locator('.finding-rule')).toHaveText('approved_destinations: [shop-ai.openai.azure.com]')
  await expect(first.locator('.finding-seen')).toContainText('translate-free.example')
  await expect(first.locator('.finding-recommended')).toContainText('Stop requests to translate-free.example')
})

test('stretches the table across the report, and stacks each finding on a narrow screen', async ({ page }) => {
  const report = await page.getByRole('article', { name: 'Audit report' }).boundingBox()
  const table = await page.locator('.findings').boundingBox()
  expect(report && table && table.width > report.width * 0.9).toBe(true)
  const seen = page.locator('.finding').first().locator('.finding-seen')
  const recommended = page.locator('.finding').first().locator('.finding-recommended')
  let [a, b] = [await seen.boundingBox(), await recommended.boundingBox()]
  expect(a && b && b.x > a.x && b.y === a.y).toBe(true)

  await page.setViewportSize({ width: 390, height: 800 })
  ;[a, b] = [await seen.boundingBox(), await recommended.boundingBox()]
  expect(a && b && b.y > a.y && b.x === a.x).toBe(true)
  await expect(page.locator('.findings thead')).not.toBeInViewport()
})

test('ends with Data limitations, which repeats the scope statement', async ({ page }) => {
  const limitations = page.getByRole('region', { name: 'Data limitations' })
  await expect(limitations.locator('.limitations-scope')).toHaveText(
    'This report covers only requests that passed through the company gateway. Staff using a personal AI account in a browser are not visible to it.',
  )
})

test('Print / Save as PDF sits at the top right of the report and opens the browser print dialog', async ({ page }) => {
  const button = page.getByRole('button', { name: 'Print / Save as PDF' })
  const report = await page.getByRole('article', { name: 'Audit report' }).boundingBox()
  const box = await button.boundingBox()
  const heading = await page.getByRole('heading', { level: 2 }).boundingBox()
  expect(report && box && heading && box.x > report.x + report.width / 2 && Math.abs(box.y - heading.y) < 20).toBe(true)
  await page.evaluate(() => {
    window.print = () => document.body.setAttribute('data-printed', 'yes')
  })
  await button.click()
  await expect(page.locator('body')).toHaveAttribute('data-printed', 'yes')
})

test('keeps the sign-off off the screen', async ({ page }) => {
  await expect(page.locator('.sign-off')).toBeHidden()
})

test('prints the report alone, every finding as a table row, and a blank sign-off at the very end', async ({ page }) => {
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('.topbar')).toBeHidden()
  await expect(page.locator('.audit-form')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Print / Save as PDF' })).toBeHidden()
  await expect(page.getByText('Same events, same period.')).toBeHidden()
  await expect(page.getByRole('heading', { level: 2, name: 'AI Data-Flow Audit Report' })).toBeVisible()
  await expect(page.locator('.finding')).toHaveCount(8)
  for (const row of await page.locator('.finding').all()) await expect(row).toBeVisible()
  await expect(page.locator('.findings thead')).toBeVisible()

  const signOff = page.locator('.sign-off')
  await expect(signOff).toBeVisible()
  await expect(signOff.locator('p')).toHaveText([/^Reviewed by: _+$/, /^Date: _+$/, 'Legal assessment: ☐ completed'])
  const last = await page.locator('.report > *').last().evaluate((element) => element.className)
  expect(last).toBe('sign-off')
})

// Seen at 700 and 900 wide here, and at 320 in CI, whose font is wider: an
// unbroken period ran past its own column. The spacing stands in for a font
// wider than this machine's, so the test does not depend on which is installed.
test('keeps every report detail inside its own column, at any width and in a wider font', async ({ page }) => {
  await page.addStyleTag({ content: '.report-meta dd { letter-spacing: .15em }' })
  for (let width = 320; width <= 1400; width += 20) {
    await page.setViewportSize({ width, height: 900 })
    const overflowing = await page.locator('.report-meta dd').evaluateAll((cells) =>
      cells.filter((cell) => cell.scrollWidth > (cell.parentElement?.clientWidth ?? 0)).map((cell) => cell.className),
    )
    expect(overflowing, `at ${width}px`).toStrictEqual([])
  }
})
