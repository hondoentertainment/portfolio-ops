#!/usr/bin/env node
/** Refresh public/data/portfolio-context.json. Add --dry-run to print without writing or notifying. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createGitHub } from '../public/lib/github.js'
import { buildContext } from '../public/lib/ingest.js'
import { loadLifeSignals } from '../lib/lifeos.mjs'
import { formatBrief, sendBrief } from '../lib/notify.mjs'

const outPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data', 'portfolio-context.json')
const dryRun = process.argv.includes('--dry-run')
const env = process.env
const owner = env.PORTFOLIO_OWNER || 'hondoentertainment'
const dashboard = env.DASHBOARD_URL || 'https://portfolio-ops-seven.vercel.app'

const previous = existsSync(outPath) ? JSON.parse(readFileSync(outPath, 'utf8')) : null
const context = await buildContext({
  owner,
  github: createGitHub({ owner, token: env.GITHUB_TOKEN }),
  life: await loadLifeSignals({ url: env.LIFEOS_API_URL, token: env.LIFEOS_API_TOKEN }),
  previous,
  readLogs: Boolean(env.GITHUB_TOKEN),
  now: new Date().toISOString(),
})

console.log(JSON.stringify(context.summary, null, 2))
for (const e of context.events) {
  console.log(`${e.severity.padEnd(8)} ${e.title}`)
  for (const f of e.failures ?? []) console.log(`         ${f.workflow}: ${f.cause}, step "${f.step}", ${f.error ?? 'no error text'}`)
}

if (!dryRun) {
  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, `${JSON.stringify(context, null, 2)}\n`)
  try {
    if (await sendBrief(env.SLACK_WEBHOOK_URL, formatBrief(context, dashboard))) console.log('Brief sent to Slack')
  } catch (err) {
    // The data is already saved; a missed message should not fail the run.
    console.warn(`::warning::Slack brief not sent: ${err.message}`)
  }
}
