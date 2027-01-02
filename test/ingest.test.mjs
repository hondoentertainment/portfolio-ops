import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createGitHub, mapLimit } from '../public/lib/github.js'
import { checkSite, normalizeUrl, summarizeRuns } from '../public/lib/checks.js'
import { appendHistory, buildEvents, HISTORY_DAYS, trackEvents } from '../public/lib/events.js'
import { buildContext } from '../public/lib/ingest.js'
import { loadLifeSignals } from '../lib/lifeos.mjs'
import { formatBrief, sendBrief } from '../lib/notify.mjs'

const NOW = '2026-12-28T12:00:00.000Z'
const run = (workflow_id, conclusion, created_at) => ({
  workflow_id, conclusion, created_at, name: `wf${workflow_id}`, html_url: `https://x/${workflow_id}`,
})
const repo = (name, extra = {}) => ({
  name, url: `https://github.com/me/${name}`, defaultBranch: 'main', pushedAt: '2026-12-20T00:00:00Z',
  ci: { state: 'passing', failing: [] }, site: { url: null, state: 'none', status: null }, ...extra,
})
const apiRepo = (name, extra = {}) => ({
  name, private: false, archived: false, fork: false, html_url: `https://github.com/me/${name}`,
  default_branch: 'main', pushed_at: '2026-12-20T00:00:00Z', homepage: '', description: null, language: 'JS', ...extra,
})
const json = (body, status = 200) => new Response(JSON.stringify(body), { status })

test('CI health uses the latest finished run of each workflow', () => {
  const s = summarizeRuns([
    run(1, 'failure', '2026-12-01T00:00:00Z'), run(1, 'success', '2026-12-02T00:00:00Z'),
    run(2, 'success', '2026-12-01T00:00:00Z'), run(2, 'failure', '2026-12-03T00:00:00Z'),
  ])
  assert.equal(s.state, 'failing')
  assert.deepEqual(s.failing.map((f) => f.workflow), ['wf2'])
  assert.equal(s.lastRunAt, '2026-12-03T00:00:00Z')
})

test('cancelled and running jobs do not hide an earlier result', () => {
  assert.equal(summarizeRuns([
    run(1, 'failure', '2026-12-01T00:00:00Z'), run(1, 'cancelled', '2026-12-02T00:00:00Z'), run(1, null, '2026-12-03T00:00:00Z'),
  ]).state, 'failing')
  assert.equal(summarizeRuns([]).state, 'none')
})

test('homepages are normalized and unsafe ones dropped', () => {
  assert.equal(normalizeUrl('a.vercel.app'), 'https://a.vercel.app/')
  assert.equal(normalizeUrl('javascript:alert(1)'), null)
  assert.equal(normalizeUrl('  '), null)
  assert.equal(normalizeUrl(null), null)
})

test('site states separate down, protected and unreachable', async () => {
  const answer = (status) => ({ fetchImpl: async () => new Response(null, { status }) })
  assert.equal((await checkSite('https://a', answer(200))).state, 'up')
  assert.equal((await checkSite('https://a', answer(401))).state, 'protected')
  assert.equal((await checkSite('https://a', answer(404))).state, 'down')
  assert.equal((await checkSite('https://a', { fetchImpl: async () => { throw new Error('dns') } })).state, 'unknown')
})

test('one server error is retried before a site counts as down', async () => {
  let calls = 0
  const fetchImpl = async () => new Response(null, { status: ++calls === 1 ? 503 : 200 })
  assert.equal((await checkSite('https://a', { fetchImpl })).state, 'up')
  assert.equal(calls, 2)
})

test('events are ranked and healthy repos produce none', () => {
  const events = buildEvents({
    owner: 'me', now: NOW,
    repos: [
      repo('fine'),
      repo('quiet', { pushedAt: '2026-01-01T00:00:00Z' }),
      repo('red', { ci: { state: 'failing', failing: [{ workflow: 'CI', url: 'https://run' }] } }),
      repo('dead', { site: { url: 'https://d/', state: 'down', status: 404 } }),
    ],
    pulls: [
      { repo: 'fine', number: 1, title: 'new', url: 'https://p/1', createdAt: '2026-12-27T00:00:00Z' },
      { repo: 'red', number: 2, title: 'old', url: 'https://p/2', createdAt: '2026-11-01T00:00:00Z' },
      { repo: 'archived-elsewhere', number: 3, title: 'old', url: 'https://p/3', createdAt: '2026-11-01T00:00:00Z' },
    ],
  })
  assert.deepEqual(events.map((e) => e.id), ['site:dead', 'ci:red', 'pulls:red', 'quiet:quiet'])
  assert.match(events[1].issueUrl, /^https:\/\/github\.com\/me\/red\/issues\/new\?title=/)
})

test('first-seen dates persist, new and resolved events are reported', () => {
  const previous = { events: [
    { id: 'a', title: 'A', severity: 'high', firstSeen: '2026-12-01' },
    { id: 'b', title: 'B', severity: 'high', firstSeen: '2026-12-02' },
  ] }
  const t = trackEvents([{ id: 'a', title: 'A', severity: 'high' }, { id: 'c', title: 'C', severity: 'low' }], previous, NOW)
  assert.equal(t.events.find((e) => e.id === 'a').firstSeen, '2026-12-01')
  assert.deepEqual(t.added, ['c'])
  assert.deepEqual(t.resolved.map((r) => r.id), ['b'])
})

test('a check that could not run is not reported as a fix', () => {
  const previous = { events: [{ id: 'ci:x', title: 'X', severity: 'high', firstSeen: '2026-12-01' }] }
  const t = trackEvents([], previous, NOW, (e) => e.id === 'ci:x')
  assert.equal(t.resolved.length, 0)
  assert.equal(t.events[0].unconfirmed, true)
})

test('history keeps one point per day and a fixed length', () => {
  const s = { openEvents: 1, critical: 0, high: 0 }
  let h = []
  for (let i = 0; i < HISTORY_DAYS + 20; i++) {
    h = appendHistory(h, s, new Date(Date.UTC(2026, 0, 1 + i)).toISOString())
  }
  assert.equal(h.length, HISTORY_DAYS)
  const again = appendHistory(h, { ...s, openEvents: 9 }, `${h.at(-1).date}T23:00:00Z`)
  assert.equal(again.length, HISTORY_DAYS)
  assert.equal(again.at(-1).open, 9)
})

test('mapLimit keeps order and respects the limit', async () => {
  let active = 0, peak = 0
  const out = await mapLimit([1, 2, 3, 4, 5], 2, async (n) => {
    peak = Math.max(peak, ++active)
    await new Promise((r) => setTimeout(r, 2))
    active--
    return n * 2
  })
  assert.deepEqual(out, [2, 4, 6, 8, 10])
  assert.equal(peak, 2)
})

test('private and archived repos never reach the public file', async () => {
  const gh = createGitHub({ owner: 'me', fetchImpl: async () =>
    json([apiRepo('open'), apiRepo('secret', { private: true }), apiRepo('old', { archived: true })]) })
  assert.deepEqual((await gh.listRepos()).map((r) => r.name), ['open'])
})

test('buildContext joins every source and survives partial failures', async () => {
  const github = {
    listRepos: async () => [apiRepo('app', { homepage: 'https://app.test' }), apiRepo('lib')],
    listRuns: async (name) => {
      if (name === 'lib') throw new Error('GitHub 500')
      return [run(1, 'failure', '2026-12-27T00:00:00Z')]
    },
    listJobs: async () => [], listAnnotations: async () => [],
    listOpenPulls: async () => { throw new Error('GitHub 422') },
  }
  const previous = { version: 2, history: [], events: [
    { id: 'ci:lib', title: 'lib', severity: 'high', firstSeen: '2026-12-01' },
    { id: 'pulls:app', title: 'pulls', severity: 'medium', firstSeen: '2026-12-01' },
  ] }
  const ctx = await buildContext({
    owner: 'me', github, previous, now: NOW, warn: () => {},
    life: { connected: false, openItems: null }, fetchImpl: async () => new Response(null, { status: 200 }),
  })
  assert.equal(ctx.summary.ciIssueCount, 1)
  assert.equal(ctx.summary.sitesUp, 1)
  assert.equal(ctx.summary.openPulls, null)
  assert.equal(ctx.sources.pulls, 'unavailable')
  assert.deepEqual(ctx.events.map((e) => [e.id, !!e.unconfirmed]), [['ci:app', false], ['ci:lib', true], ['pulls:app', true]])
  assert.equal(ctx.morningBrief.resolved.length, 0)
})

test('an empty repo list stops the run instead of clearing the dashboard', async () => {
  await assert.rejects(buildContext({
    owner: 'me', github: { listRepos: async () => [] }, life: {}, previous: null, now: NOW,
  }), /no repositories/)
})

test('LifeOS contributes a count and never item text', async () => {
  const fetchImpl = async () => json({ openItems: ['private note', 'another'], summary: 'private' })
  assert.deepEqual(await loadLifeSignals({ url: 'https://l', fetchImpl }), { connected: true, openItems: 2 })
  assert.deepEqual(await loadLifeSignals({}), { connected: false, openItems: null })
})

test('Slack brief escapes text and is skipped without a webhook', async () => {
  const context = {
    summary: { critical: 1, high: 0, openEvents: 1 },
    morningBrief: { topActions: [{ title: 'a <b>', link: 'https://x' }], resolved: [{ title: 'done' }] },
  }
  const { text } = formatBrief(context, 'https://dash')
  assert.match(text, /a &lt;b&gt; \(<https:\/\/x\|open>\)/)
  assert.match(text, /Fixed since the last run: done/)
  assert.equal(await sendBrief('', { text }, () => assert.fail('must not send')), false)
  await assert.rejects(sendBrief('https://hook', { text }, async () => new Response(null, { status: 500 })), /500/)
})
