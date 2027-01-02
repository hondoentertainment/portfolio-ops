import { expect, test } from '@playwright/test'

const now = new Date().toISOString()
const repo = (name, homepage = '') => ({
  name, private: false, archived: false, fork: false, html_url: `https://github.com/octo/${name}`, default_branch: 'main',
  pushed_at: now, homepage, description: `About ${name}`, language: 'JS',
})
const failed = (name) => ({
  id: 9, workflow_id: 1, name: 'CI', conclusion: 'failure', created_at: now, html_url: `https://github.com/octo/${name}/actions/runs/9`,
  head_sha: 'abc1234def', head_commit: { message: '<b>Bump</b>' },
})

/** Stands in for GitHub. Returns the paths that were asked for. */
async function github(page, { limited = false } = {}) {
  const asked = []
  await page.route('https://api.github.com/**', (route) => {
    const { pathname } = new URL(route.request().url())
    asked.push(pathname)
    const reply = (json, status = 200, headers = {}) =>
      route.fulfill({ status, json, headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': '*', ...headers } })
    if (limited) return reply({}, 403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000000' })
    if (pathname === '/users/octo/repos') return reply([repo('one', 'https://one.test'), repo('two'), repo('three')])
    if (pathname === '/search/issues') return reply({ items: [] })
    if (pathname.endsWith('/jobs')) return reply({ jobs: [{ id: 3, name: 'ci', conclusion: 'failure', steps: [{ name: 'Audit', conclusion: 'failure' }] }] })
    if (pathname.endsWith('/annotations')) return reply([{ annotation_level: 'failure', message: '2 high severity vulnerabilities' }])
    if (pathname.endsWith('/actions/runs')) return reply({ workflow_runs: pathname.includes('three') ? [] : [failed(pathname.split('/')[3])] })
    return reply({ message: 'Not Found' }, 404)
  })
  await page.route('https://one.test/**', (r) => r.fulfill({ body: 'hi' }))
  return asked
}

test('checks any account, explains failures and groups them', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const asked = await github(page)
  await page.goto('/')
  await page.getByLabel('Check any GitHub account').fill('https://github.com/octo')
  await page.getByRole('button', { name: 'Check', exact: true }).click()
  await expect(page).toHaveURL(/owner=octo$/)
  await expect(page.locator('#meta')).toContainText('Checked 3 public repos of octo')
  await expect(page.locator('#shared')).toContainText('Security audit blocks the build')
  await expect(page.locator('#shared')).toContainText('one, two')
  await expect(page.locator('#events .event').first()).toContainText('<b>Bump</b>')
  await expect(page.locator('#repos')).toContainText('Answers')
  await expect(page.locator('#changesSection')).toBeHidden()
  await page.locator('#shared').getByRole('button', { name: 'Copy fix brief' }).click()
  await expect(page.locator('#toast')).toContainText('Fix brief copied')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('## octo/two')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)

  const before = asked.length
  await page.reload()
  await expect(page.locator('#meta')).toContainText('octo')
  expect(asked.length).toBe(before)
})

test('says what went wrong with an account', async ({ page }) => {
  await github(page)
  await page.goto('/?owner=nobody')
  await expect(page.locator('#meta')).toHaveText('GitHub has no account called nobody.')
  const asked = await github(page)
  await page.goto('/?owner=..%2F..%2Fx')
  await expect(page.locator('#meta')).toHaveText('That is not a GitHub account name.')
  expect(asked).toEqual([])
  await page.unrouteAll()
  await github(page, { limited: true })
  await page.goto('/?owner=octo')
  await expect(page.locator('#meta')).toContainText('60 lookups an hour')
})
