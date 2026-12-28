/** Morning brief as a Slack message. Sent only when a webhook is configured. */
const clean = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

export function formatBrief(context, dashboardUrl) {
  const { summary, morningBrief } = context
  const lines = [
    `*Portfolio brief*: ${summary.critical} critical, ${summary.high} high, ${summary.openEvents} open in all`,
  ]
  for (const a of morningBrief.topActions) lines.push(`• ${clean(a.title)} (<${a.link}|open>)`)
  if (morningBrief.resolved.length) {
    lines.push(`Fixed since the last run: ${morningBrief.resolved.map((r) => clean(r.title)).join('; ')}`)
  }
  lines.push(`<${dashboardUrl}|Dashboard>`)
  return { text: lines.join('\n') }
}

export async function sendBrief(webhook, message, fetchImpl = fetch) {
  if (!webhook) return false
  const res = await fetchImpl(webhook, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(message),
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) throw new Error(`Slack answered ${res.status}`)
  return true
}
