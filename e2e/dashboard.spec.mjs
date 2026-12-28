import { expect, test } from '@playwright/test'

const event = (id, severity, title) => ({
  id, severity, title, domain: 'ci-health', detail: 'Failing on main: CI.', repo: 'pulse',
  link: 'https://github.com/x/pulse/actions', issueUrl: 'https://github.com/x/pulse/issues/new?title=a',
  firstSeen: new Date(Date.now() - 3 * 86_400_000).toISOString(),
})
const fixture = (extra = {}) => ({
  version: 2, owner: 'x', generatedAt: new Date().toISOString(),
  summary: { repoCount: 2, ciIssueCount: 1, ciPassing: 1, deployProjectCount: 1, sitesUp: 0, openPulls: 4, openEvents: 2, critical: 1, high: 1 },
  morningBrief: { topActions: [], added: ['site:pulse'], resolved: [{ id: 'z', title: 'QQQQ: checks are failing' }], lifeOpenItems: null },
  events: [event('site:pulse', 'critical', 'pulse: live site is down'), event('ci:pulse', 'high', '<b>pulse</b>: checks are failing')],
  repos: [
    { name: 'pulse', url: 'https://github.com/x/pulse', description: 'Nightlife', language: 'TS', pushedAt: new Date().toISOString(), ci: { state: 'failing' }, site: { url: 'https://p.test/', state: 'down' } },
    { name: 'QQQQ', url: 'https://github.com/x/QQQQ', description: 'Index tracker', language: 'JS', pushedAt: '2026-01-01T00:00:00Z', ci: { state: 'passing' }, site: { url: null, state: 'none' } },
  ],
  history: [{ date: '2026-12-26', open: 5 }, { date: '2026-12-27', open: 2 }],
  ...extra,
})
const open = async (page, body, status = 200) => {
  await page.route('**/data/portfolio-context.json', (r) => r.fulfill({ status, json: body }))
  await page.goto('/')
}

test('shows the brief, escapes titles and fits the screen', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await open(page, fixture())
  await expect(page.locator('.event')).toHaveCount(2)
  await expect(page.locator('.event b')).toHaveCount(0)
  await expect(page.locator('.event').first()).toContainText('First seen: 3 days ago')
  await expect(page.locator('#changes')).toContainText('QQQQ: checks are failing')
  await expect(page.locator('#trend svg')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  expect(errors).toEqual([])
})

test('filters items and repos', async ({ page }) => {
  await open(page, fixture())
  await page.getByLabel('Severity').selectOption('high')
  await expect(page.locator('.event')).toHaveCount(1)
  await page.getByLabel('Search items').fill('nothing here')
  await expect(page.locator('#events')).toContainText('No items match.')
  await page.getByLabel('Search repos').fill('index')
  await expect(page.locator('#repos tr')).toHaveCount(1)
})

test('a snoozed item stays hidden after a reload and can be woken', async ({ page }) => {
  await open(page, fixture())
  await page.locator('.event').first().getByRole('button', { name: 'Snooze a week' }).click()
  await expect(page.locator('.event')).toHaveCount(1)
  await page.reload()
  await expect(page.locator('.event')).toHaveCount(1)
  await page.getByRole('button', { name: 'Snoozed (1)' }).click()
  await page.getByRole('button', { name: 'Wake' }).click()
  await page.getByRole('button', { name: 'Back to open items' }).click()
  await expect(page.locator('.event')).toHaveCount(2)
})

test('says when the data is old or missing', async ({ page }) => {
  await open(page, fixture({ generatedAt: '2026-06-29T00:00:00Z' }))
  await expect(page.locator('#meta')).toContainText('may be out of date')
  await page.unrouteAll()
  await open(page, {}, 404)
  await expect(page.locator('#meta')).toContainText('Could not load the brief')
})
