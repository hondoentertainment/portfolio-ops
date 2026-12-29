import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ageLabel, escapeHtml, isStale, safeUrl, trendPoints, visibleEvents, visibleRepos } from '../public/view.js'

const now = Date.parse('2026-12-28T12:00:00Z')

test('text and links from GitHub are made safe', () => {
  assert.equal(escapeHtml('<img src="x" onerror=\'y\'>&'), '&lt;img src=&quot;x&quot; onerror=&#39;y&#39;&gt;&amp;')
  assert.equal(safeUrl('javascript:alert(1)'), '#')
  assert.equal(safeUrl('https://a.b'), 'https://a.b')
})

test('ages and staleness', () => {
  assert.equal(ageLabel('2026-12-28T01:00:00Z', now), 'today')
  assert.equal(ageLabel('2026-12-27T01:00:00Z', now), '1 day')
  assert.equal(ageLabel('2026-12-01T12:00:00Z', now), '27 days')
  assert.equal(isStale('2026-12-27T12:00:00Z', now), false)
  assert.equal(isStale('2026-12-26T12:00:00Z', now), true)
})

test('filters combine, and a snooze ends by itself', () => {
  const events = [
    { id: 'a', title: 'Pulse down', detail: '', severity: 'critical' },
    { id: 'b', title: 'QQQQ failing', detail: 'CI', severity: 'high' },
  ]
  const ids = (options) => visibleEvents(events, options, now).map((e) => e.id)
  assert.deepEqual(ids({ severity: 'high' }), ['b'])
  assert.deepEqual(ids({ query: 'pulse' }), ['a'])
  assert.deepEqual(ids({ snoozed: { a: now + 1 } }), ['b'])
  assert.deepEqual(ids({ snoozed: { a: now + 1 }, showSnoozed: true }), ['a'])
  assert.deepEqual(ids({ snoozed: { a: now - 1 } }), ['a', 'b'])
  assert.equal(visibleRepos([{ name: 'pulse', description: 'Nightlife', language: 'TypeScript' }], 'night').length, 1)
})

test('the trend needs two points and stays inside its box', () => {
  assert.equal(trendPoints([{ open: 3 }], 100, 10), null)
  assert.equal(trendPoints([{ open: 0 }, { open: 4 }], 100, 10), '0.0,10.0 100.0,0.0')
})
