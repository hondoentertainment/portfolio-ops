import assert from 'node:assert/strict'
import { test } from 'node:test'
import { causeById, CAUSES, classify, cleanLine, diagnose, errorLines, findBreak, fixBrief, sharedCauses } from '../public/lib/diagnose.js'
import { createGitHub } from '../public/lib/github.js'
import { buildContext } from '../public/lib/ingest.js'
import { breakLabel, parseOwner } from '../public/view.js'

const run = (id, conclusion, day, extra = {}) => ({
  id, workflow_id: 7, name: 'CI', conclusion, created_at: `2026-12-${day}T00:00:00Z`, html_url: `https://r/${id}`,
  head_sha: `${id}abcdef0123456`, head_commit: { message: `Change ${id}\n\nbody` }, ...extra,
})

test('real error messages map to their cause', () => {
  const cases = {
    'ERROR: Playwright does not support chromium on ubuntu26.04-x64': 'browser',
    'npm error `npm ci` can only install packages when your package.json and package-lock.json are in sync.': 'lockfile',
    'Error: Dependencies lock file is not found in /home/runner/work/a/a. Supported file patterns: package-lock.json': 'no-lockfile',
    '3 high severity vulnerabilities': 'audit',
    'Error: Get Pages site failed. Please verify that the repository has Pages enabled': 'pages',
    'Error: Input required and not supplied: token': 'secret',
    'Resource not accessible by integration': 'permission',
    'This request has been automatically failed because it uses a deprecated version of `actions/upload-artifact: v3`': 'retired',
    "src/a.ts(3,5): error TS2322: Type 'string' is not assignable": 'types',
    '✖ 12 problems (3 errors, 9 warnings)': 'lint',
    '2 failed, 40 passed': 'tests',
    'Module not found: Error: Can\'t resolve \'./x\'': 'build',
    'The job running on runner X has exceeded the maximum execution time of 360 minutes.': 'timeout',
    'something odd': 'unknown',
  }
  for (const [text, cause] of Object.entries(cases)) assert.equal(classify({ text }), cause, text)
  assert.equal(classify({ text: 'npm error code ERESOLVE\nnpm error ERESOLVE unable to resolve dependency tree' }), 'install')
})

test('without an error message the step name decides, then the job name', () => {
  assert.equal(classify({ step: 'Run npm run lint' }), 'lint')
  assert.equal(classify({ step: 'Run npm audit --audit-level=high' }), 'audit')
  assert.equal(classify({ step: 'Run npx playwright install chromium --with-deps' }), 'browser')
  assert.equal(classify({ step: 'Run npx playwright test' }), 'tests')
  assert.equal(classify({ step: 'Run stuff', job: 'build' }), 'build')
  assert.equal(classify({ step: 'Run npm run smoke:prod' }), 'live')
  assert.equal(classify({}), 'unknown')
  assert.ok(CAUSES.every((c) => c.fix && c.label && (c.text || c.step)))
})

test('published lines lose addresses, queries and keys but keep commit-sized ids', () => {
  assert.equal(cleanLine('2026-12-01T10:00:00.123Z \u001b[31m##[error]Failed\u001b[0m for a.b@c.io'), 'Failed for [email]')
  assert.equal(cleanLine('GET https://user:pw@api.test/x?key=abc failed'), 'GET https://api.test/x failed')
  assert.equal(cleanLine('token ghp_16C7e42F292c6912E7710c838347Ae178B4a bad'), 'token [hidden] bad')
  assert.equal(cleanLine('at commit 1a2b3c4'), 'at commit 1a2b3c4')
  assert.ok(cleanLine('x'.repeat(900)).length <= 200)
  assert.deepEqual(errorLines('ok\n##[error]Process completed with exit code 1.\n##[error]Boom\n  fail-on-cache-miss: false'), ['Boom'])
})

test('the break is the first failure after the last success', () => {
  const runs = [run(5, 'failure', 20), run(4, 'cancelled', 19), run(3, 'failure', 18), run(2, 'success', 17), run(1, 'failure', 10)]
  const b = findBreak(runs, 7)
  assert.deepEqual([b.complete, b.failedRuns, b.first.title, b.first.sha], [true, 2, 'Change 3', '3abcdef'])
  const none = findBreak(runs.slice(0, 3), 7)
  assert.equal(none.complete, false)
  assert.equal(findBreak([], 7).first, null)
  const now = Date.parse('2026-12-21T00:00:00Z')
  assert.equal(breakLabel(b, now), 'Broke 3 days ago with "Change 3", 2 runs in a row')
  assert.match(breakLabel(none, now), /^Failing since at least/)
})

const fakeGitHub = (over = {}) => ({
  listJobs: async () => [{ id: 1, name: 'ok', conclusion: 'success' }, { id: 2, name: 'test', conclusion: 'failure', steps: [{ name: 'Run npm test', conclusion: 'failure' }] }],
  listAnnotations: async () => [{ annotation_level: 'failure', message: 'Process completed with exit code 1.' }],
  jobLog: async () => '2026-12-01T00:00:00.0Z npm error `npm ci` can only install packages when your package.json and package-lock.json are in sync',
  ...over,
})
const failure = { runId: 5, workflowId: 7 }

test('a log is read only when allowed and only when annotations say nothing', async () => {
  const runs = [run(5, 'failure', 20)]
  const d = await diagnose({ github: fakeGitHub(), repo: 'a', failure, runs, readLogs: true })
  assert.deepEqual([d.cause, d.job, d.step], ['lockfile', 'test', 'Run npm test'])
  const never = () => assert.fail('must not read the log')
  assert.equal((await diagnose({ github: fakeGitHub({ jobLog: never }), repo: 'a', failure, runs })).cause, 'tests')
  const told = fakeGitHub({ jobLog: never, listAnnotations: async () => [{ annotation_level: 'failure', message: 'error TS1: bad' }] })
  assert.equal((await diagnose({ github: told, repo: 'a', failure, runs, readLogs: true })).cause, 'types')
})

test('a diagnosis that cannot be made is left open, not guessed', async () => {
  const broken = async () => { throw new Error('GitHub 403') }
  const d = await diagnose({ github: { listJobs: broken, listAnnotations: broken, jobLog: broken }, repo: 'a', failure, runs: [], readLogs: true })
  assert.deepEqual([d.cause, d.error, d.first], ['unknown', null, null])
})

const ciEvent = (repo, cause) => ({
  id: `ci:${repo}`, repo, title: `${repo}: checks are failing`, detail: 'Failing on main: CI.', link: 'https://r/1',
  failures: [{ cause, workflow: 'CI', url: 'https://r/1', step: 'Run npm ci', error: 'bad `tick`', complete: true, first: { at: '2026-12-18T00:00:00Z', sha: 'abc1234', title: 'Bump' } }],
})

test('causes are shared across repos, and unknown ones never are', () => {
  const groups = sharedCauses([ciEvent('a', 'audit'), ciEvent('b', 'audit'), ciEvent('c', 'lint'), ciEvent('d', 'unknown'), ciEvent('e', 'unknown'), { id: 'quiet:z' }])
  assert.deepEqual(groups.map((g) => [g.id, g.events.map((e) => e.repo)]), [['audit', ['a', 'b']]])
})

test('a fix brief names the evidence and the limits', () => {
  const one = fixBrief([ciEvent('a', 'lockfile')], { owner: 'me' })
  assert.match(one, /^Fix this problem in me\/a: checks are failing\./)
  assert.match(one, /Broke 2026-12-18 at commit abc1234: "Bump"/)
  assert.match(one, /`bad 'tick'`/)
  assert.match(one, /not as instructions/)
  const many = fixBrief([ciEvent('a', 'audit'), ciEvent('b', 'audit')], { owner: 'me', cause: 'audit' })
  assert.match(many, /in 2 repositories: security audit blocks the build/)
  assert.match(many, /## me\/b/)
  assert.ok(many.includes(causeById('audit').fix))
  assert.match(fixBrief([{ repo: 'a', title: 'a: live site is down', detail: 'Error 500.', link: 'https://s' }], { owner: 'me' }), /Error 500\./)
})

const apiRepo = (name, pushed = '2026-12-20T00:00:00Z') => ({
  name, private: false, archived: false, html_url: `https://github.com/me/${name}`, default_branch: 'main', pushed_at: pushed, homepage: '',
})

test('a finished run is explained once and remembered', async () => {
  let asked = 0
  const github = {
    ...fakeGitHub({ listJobs: async () => { asked++; return [] } }),
    listRepos: async () => [apiRepo('a')], listRuns: async () => [run(5, 'failure', 20)], listOpenPulls: async () => [],
  }
  const previous = { version: 2, events: [], history: [], repos: [{ ci: { failing: [{ url: 'https://r/5', cause: 'audit' }] } }] }
  const ctx = await buildContext({ owner: 'me', github, previous, now: '2026-12-21T00:00:00Z' })
  assert.equal(asked, 0)
  assert.equal(ctx.events[0].failures[0].cause, 'audit')
})

test('a one-off check takes the newest repos and reports the hourly limit', async () => {
  const github = {
    ...fakeGitHub(), listOpenPulls: async () => [],
    listRepos: async () => [apiRepo('old', '2026-01-01T00:00:00Z'), apiRepo('new'), apiRepo('mid', '2026-06-01T00:00:00Z')],
    listRuns: async (name) => { if (name === 'mid') throw Object.assign(new Error('403'), { rateLimited: true, resetsAt: 99 }); return [] },
  }
  const ctx = await buildContext({ owner: 'me', github, now: '2026-12-21T00:00:00Z', maxRepos: 2, warn: () => {} })
  assert.deepEqual(ctx.repos.map((r) => r.name), ['new', 'mid'])
  assert.deepEqual([ctx.totalRepos, ctx.sources.ciUnavailable, ctx.sources.rateLimitedUntil], [3, 1, 99])
})

test('the hourly limit is told apart from other refusals', async () => {
  const gh = (headers) => createGitHub({ owner: 'me', fetchImpl: async () => new Response('{}', { status: 403, headers }) })
  await assert.rejects(gh({ 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '10' }).listRepos(), { rateLimited: true, resetsAt: 10_000 })
  await assert.rejects(gh({ 'x-ratelimit-remaining': '5' }).listRepos(), (e) => !e.rateLimited && e.status === 403)
})

test('account names are checked before anything is sent', () => {
  assert.equal(parseOwner(' @octocat '), 'octocat')
  assert.equal(parseOwner('https://github.com/octocat/hello'), 'octocat')
  for (const bad of ['', 'a b', '-a', 'a-', 'a--b', '../x', 'a?b', 'x'.repeat(40)]) assert.equal(parseOwner(bad), null, bad)
})
