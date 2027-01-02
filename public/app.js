import { causeById, fixBrief, sharedCauses } from './lib/diagnose.js'
import { checkAccount } from './live.js'
import { ageLabel, breakLabel, escapeHtml as esc, isStale, parseOwner, safeUrl, trendPoints, visibleEvents, visibleRepos } from './view.js'

const SNOOZE_KEY = 'portfolio-ops.snoozed'
const SNOOZE_DAYS = 7
const $ = (id) => document.getElementById(id)

const CI_LABEL = { passing: 'Passing', failing: 'Failing', none: 'No checks', unknown: 'Not read' }
const SITE_LABEL = { up: 'Up', reachable: 'Answers', unread: 'Not checked', down: 'Down', protected: 'Sign-in needed', unknown: 'No answer', none: 'No site' }

let ctx
const state = { severity: 'all', query: '', repoQuery: '', showSnoozed: false, snoozed: readSnoozed() }

function readSnoozed() {
  try {
    const saved = JSON.parse(localStorage.getItem(SNOOZE_KEY)) ?? {}
    return Object.fromEntries(Object.entries(saved).filter(([, until]) => until > Date.now()))
  } catch {
    return {}
  }
}

function saveSnoozed() {
  try {
    localStorage.setItem(SNOOZE_KEY, JSON.stringify(state.snoozed))
  } catch {
    // Private browsing: the snooze lasts until the page closes.
  }
}

const link = (href, label, className = '') =>
  `<a class="${className}" href="${esc(safeUrl(href))}" target="_blank" rel="noreferrer">${esc(label)}</a>`

function renderSummary() {
  const s = ctx.summary
  const stat = (label, value, note) =>
    `<div class="stat"><dt>${label}</dt><dd>${value}</dd><p>${note}</p></div>`
  $('stats').innerHTML = [
    stat('Needs attention', s.critical + s.high, `${s.openEvents} open items in all`),
    stat('Live sites up', `${s.sitesUp}<small> of ${s.deployProjectCount}</small>`, 'sites that answered'),
    stat('Checks passing', `${s.ciPassing}<small> of ${s.ciPassing + s.ciIssueCount}</small>`, 'repos with automated checks'),
    stat('Open pull requests', s.openPulls ?? '–', `across ${s.repoCount} public repos`),
  ].join('')

  const { added, resolved, lifeOpenItems } = ctx.morningBrief
  const titles = new Map(ctx.events.map((e) => [e.id, e.title]))
  const list = (items) => (items.length ? `<ul>${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '<p class="muted">Nothing</p>')
  $('changesSection').hidden = Boolean(ctx.live)
  $('changes').innerHTML = `
    <div><h3>New</h3>${list(added.map((id) => titles.get(id) ?? id))}</div>
    <div><h3>Fixed</h3>${list(resolved.map((r) => r.title))}</div>
    ${lifeOpenItems === null ? '' : `<div><h3>LifeOS</h3><p>${lifeOpenItems} open items</p></div>`}`

  const points = trendPoints(ctx.history, 300, 48)
  const first = ctx.history[0]
  $('trend').innerHTML = points
    ? `<svg viewBox="-3 -3 306 54" preserveAspectRatio="none" role="img" aria-label="Open items went from ${first.open} on ${first.date} to ${ctx.summary.openEvents} now"><polyline points="${points}" /></svg>
       <p class="muted">${first.open} on ${first.date}, ${ctx.summary.openEvents} now</p>`
    : '<p class="muted">The trend starts after the second daily run.</p>'
}

function renderShared() {
  const groups = sharedCauses(ctx.events)
  $('sharedSection').hidden = !groups.length
  $('shared').innerHTML = groups.map((g) => `
    <li class="event shared">
      <span class="count" aria-hidden="true">${g.events.length}</span>
      <div class="event__body">
        <h3>${esc(g.label)}</h3>
        <p>${g.events.map((e) => esc(e.repo)).join(', ')}</p>
        <p class="muted">${esc(g.fix.replaceAll('`', ''))}</p>
      </div>
      <div class="event__actions"><button type="button" class="button" data-brief-cause="${esc(g.id)}">Copy fix brief</button></div>
    </li>`).join('')
}

const failureHtml = (f) => `
  <div class="why">
    <p><strong>${esc(f.workflow)}</strong>${f.step ? ` stopped at "${esc(f.step)}"` : ''}. ${f.cause === 'unknown' ? 'Cause not recognised.' : `Likely cause: ${esc(causeById(f.cause).label.toLowerCase())}.`}</p>
    ${f.error ? `<code>${esc(f.error)}</code>` : ''}
    <p class="muted">${esc(breakLabel(f))}</p>
  </div>`

let toastTimer
function toast(message) {
  $('toast').textContent = message
  $('toast').hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { $('toast').hidden = true }, 4000)
}

async function copyBrief(events, cause) {
  const text = fixBrief(events, { owner: ctx.owner, cause })
  try {
    await navigator.clipboard.writeText(text)
    toast('Fix brief copied. Paste it into your coding agent or an issue.')
  } catch {
    toast('The browser blocked copying. Allow clipboard access and try again.')
  }
}

function renderEvents() {
  const shown = visibleEvents(ctx.events, state)
  const asleep = ctx.events.filter((e) => state.snoozed[e.id]).length
  $('snoozedToggle').textContent = state.showSnoozed ? 'Back to open items' : `Snoozed (${asleep})`
  $('snoozedToggle').setAttribute('aria-pressed', String(state.showSnoozed))
  $('eventCount').textContent = `${shown.length} shown`
  $('events').innerHTML = shown.length
    ? shown.map((e) => `
      <li class="event" data-id="${esc(e.id)}">
        <span class="sev sev-${esc(e.severity)}">${esc(e.severity)}</span>
        <div class="event__body">
          <h3>${esc(e.title)}</h3>
          ${e.failures?.some((f) => f.cause) ? e.failures.map(failureHtml).join('') : `<p>${esc(e.detail)}</p>`}
          <p class="muted"${ctx.live ? ' hidden' : ''}>First seen: ${e.firstSeen ? ageLabel(e.firstSeen).replace(/days?$/, '$& ago') : 'unknown'}${e.unconfirmed ? '. Could not be rechecked today' : ''}</p>
        </div>
        <div class="event__actions">
          ${link(e.link, 'Open', 'button')}
          <button type="button" class="button quiet" data-brief>Copy fix brief</button>
          ${link(e.issueUrl, 'Draft issue', 'button quiet')}
          <button type="button" class="button quiet" data-snooze>${state.showSnoozed ? 'Wake' : 'Snooze a week'}</button>
        </div>
      </li>`).join('')
    : `<li class="empty">${state.showSnoozed ? 'Nothing is snoozed.' : ctx.events.length ? 'No items match.' : 'Nothing needs attention.'}</li>`
}

function renderRepos() {
  const repos = visibleRepos(ctx.repos, state.repoQuery)
  $('repos').innerHTML = repos.length
    ? repos.map((r) => `
      <tr>
        <th scope="row">${link(r.url, r.name)}<span class="muted">${esc(r.description)}</span></th>
        <td data-label="Checks"><span class="dot dot-${esc(r.ci.state)}"></span>${CI_LABEL[r.ci.state]}</td>
        <td data-label="Live site"><span class="dot dot-${esc(r.site.state)}"></span>${r.site.url ? link(r.site.url, SITE_LABEL[r.site.state]) : SITE_LABEL.none}</td>
        <td data-label="Last change">${ageLabel(r.pushedAt).replace(/days?$/, '$& ago')}</td>
      </tr>`).join('')
    : '<tr><td colspan="4" class="empty">No repos match.</td></tr>'
}

function bind() {
  $('severity').addEventListener('change', (e) => { state.severity = e.target.value; renderEvents() })
  $('query').addEventListener('input', (e) => { state.query = e.target.value; renderEvents() })
  $('repoQuery').addEventListener('input', (e) => { state.repoQuery = e.target.value; renderRepos() })
  $('snoozedToggle').addEventListener('click', () => { state.showSnoozed = !state.showSnoozed; renderEvents() })
  $('shared').addEventListener('click', (e) => {
    const cause = e.target.closest('[data-brief-cause]')?.dataset.briefCause
    if (cause) copyBrief(sharedCauses(ctx.events).find((g) => g.id === cause).events, cause)
  })
  $('events').addEventListener('click', (e) => {
    const id = e.target.closest('.event')?.dataset.id
    if (e.target.closest('[data-brief]')) return copyBrief(ctx.events.filter((x) => x.id === id))
    if (!e.target.closest('[data-snooze]')) return
    if (state.snoozed[id]) delete state.snoozed[id]
    else state.snoozed[id] = Date.now() + SNOOZE_DAYS * 86_400_000
    saveSnoozed()
    renderEvents()
    $('eventsHeading').focus()
  })
}

const fail = (message) => {
  $('meta').textContent = message
  $('meta').className = 'warning'
}

async function loadDaily() {
  const res = await fetch('data/portfolio-context.json', { cache: 'no-cache' })
  if (!res.ok) throw new Error(`Could not load the brief: the data file answered ${res.status}.`)
  const data = await res.json()
  if (data.version !== 2) throw new Error('Could not load the brief: the data file is from an older version; run npm run ingest.')
  return data
}

function describe() {
  const when = new Date(ctx.generatedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
  if (ctx.live) {
    const part = ctx.totalRepos > ctx.repos.length ? ` the ${ctx.repos.length} most recently changed of ${ctx.totalRepos} public repos` : ` ${ctx.repos.length} public repos`
    const unread = ctx.sources.ciUnavailable
      ? ` GitHub's hourly limit cut this short: checks for ${ctx.sources.ciUnavailable} could not be read.`
      : ''
    return [`Checked${part} of ${ctx.owner}, ${when}.${unread}`, unread]
  }
  return isStale(ctx.generatedAt)
    ? [`Last checked ${when}. The daily check has missed a run, so this may be out of date.`, true]
    : [`Checked ${when}`, false]
}

async function load() {
  const asked = new URLSearchParams(location.search).get('owner')
  const owner = asked === null ? null : parseOwner(asked)
  $('homeLink').hidden = asked === null
  $('account').value = asked ?? ''
  $('accountForm').addEventListener('submit', (e) => {
    const name = parseOwner($('account').value)
    if (name) return void ($('account').value = name)
    e.preventDefault()
    fail('That is not a GitHub account name.')
  })
  if (asked !== null && !owner) return fail('That is not a GitHub account name.')
  try {
    ctx = owner
      ? await checkAccount(owner, (done, total) => { $('meta').textContent = `Checking ${owner}: ${done} of ${total} repos…` })
      : await loadDaily()
  } catch (err) {
    return fail(err.message)
  }
  const [text, warn] = describe()
  $('meta').textContent = text
  $('meta').className = warn ? 'warning' : 'muted'
  if (ctx.live) document.title = `${ctx.owner} · Portfolio Ops`
  bind()
  renderSummary()
  renderShared()
  renderEvents()
  renderRepos()
  $('content').hidden = false
}

load()
