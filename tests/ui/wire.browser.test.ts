import { expect, test } from '@playwright/test'

// The page and its gateway connected over HTTP: what goes on the wire, and what
// the page does when the other end does not answer. The dev server answers
// /api/* with src/server/server-gateway.ts behind src/server/api-routes.ts.

test.beforeEach(async ({ page }) => {
  await page.goto('/')
})

test('a chat message travels as a POST to /api/chat', async ({ page }) => {
  const request = page.waitForRequest('**/api/chat')
  await page.getByLabel('Your message').fill('Hello there')
  await page.getByRole('button', { name: 'Send' }).click()

  const sent = await request
  expect(sent.method()).toBe('POST')
  expect(sent.postDataJSON()).toStrictEqual({ message: 'Hello there' })
  expect((await sent.response())?.status()).toBe(200)
  await expect(page.locator('.turn-reply')).toHaveText(/No model is connected yet/)
})

test('an audit travels as a POST to /api/audit with the policy and a UTC period that includes the To day', async ({ page }) => {
  await page.getByRole('tab', { name: 'Auditor' }).click()
  await page.getByLabel('Relaxed').check()
  const request = page.waitForRequest('**/api/audit')
  await page.getByRole('button', { name: 'Run the audit' }).click()

  const body = (await request).postDataJSON() as { policy: string; from: string; to: string }
  expect(body.policy).toBe('relaxed')
  // The form's To is 2026-12-02 and included, so the end sent is the next
  // midnight: the end of a period is not included.
  await expect(page.getByLabel('To', { exact: true })).toHaveValue('2026-12-02')
  expect(body.from).toBe('2026-11-01T00:00:00Z')
  expect(body.to).toBe('2026-12-03T00:00:00Z')
  await expect(page.getByRole('article', { name: 'Audit report' })).toBeVisible()
})

test('an error the gateway sends back is shown as it was sent', async ({ page }) => {
  const response = page.waitForResponse('**/api/chat')
  await page.getByRole('button', { name: 'Send' }).click()
  expect((await response).status()).toBe(400)
  await expect(page.getByRole('alert')).toHaveText('Type a message before sending it.')
})

test('when the gateway does not answer, says so and gives the message back', async ({ page }) => {
  await page.route('**/api/chat', (route) => route.abort())
  await page.getByLabel('Your message').fill('Keep this text')
  await page.getByRole('button', { name: 'Send' }).click()

  await expect(page.getByRole('alert')).toHaveText('The gateway did not answer. Check your connection and try again.')
  await expect(page.getByLabel('Your message')).toHaveValue('Keep this text')
})

test('an answer that is not JSON, like a proxy error page, reads as no answer', async ({ page }) => {
  await page.route('**/api/audit', (route) =>
    route.fulfill({ status: 502, contentType: 'text/html', body: '<html>Bad Gateway</html>' }),
  )
  await page.getByRole('tab', { name: 'Auditor' }).click()
  await page.getByRole('button', { name: 'Run the audit' }).click()

  await expect(page.getByRole('alert')).toHaveText('The gateway did not answer. Check your connection and try again.')
  await expect(page.getByRole('article', { name: 'Audit report' })).toHaveCount(0)
})
