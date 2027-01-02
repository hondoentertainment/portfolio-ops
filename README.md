# Portfolio Ops

A daily health check of every public repo and live site in one GitHub account. It ranks what to fix, explains why each check fails, and shows where one fix would clear several repos.

**Live:** [portfolio-ops-seven.vercel.app](https://portfolio-ops-seven.vercel.app)

## What it checks

| Check | Becomes an item when | Severity |
|---|---|---|
| Live site | the repo's homepage answers with an error | Critical |
| Automated checks | the latest finished run of any workflow on the default branch failed | High |
| Live site | the homepage does not answer after two tries | Medium |
| Pull requests | one has been open for 14 days or more | Medium |
| Activity | nothing was pushed for 180 days | Low |

Each run is compared with the one before it, so the dashboard shows what is new, what got fixed, and how long each item has been open. A check that could not run keeps its old item, marked as not rechecked, and is never counted as a fix.

## Why it failed

For every failing check it reads the failing step, its error messages and, in the daily run, the end of the log. From those it works out:

- the **likely cause**, one of 16 known kinds such as a stale lockfile, a blocked audit or a missing secret
- **when it broke**: the first failure after the last success, with the commit
- **who else has it**: repos with the same cause are grouped, so the fix only has to be worked out once

**Copy fix brief** turns one item or a whole group into a task you can paste into a coding agent or an issue. The cause is a guess from the log, and the brief says so. The patterns are in `public/lib/diagnose.js`.

## Check any account

Type a GitHub name on the dashboard, or open `/?owner=NAME`. The check runs in your browser without a sign-in, covers the 25 most recently changed public repos, and is kept only in that tab. GitHub allows 60 such lookups an hour. A browser can see that a site answers but not whether it answered with an error.

## Everyday use

On the dashboard you can filter and search, open the source of an item, draft a GitHub issue for it, or snooze it for a week. Snoozes are saved in your browser only.

## Run it

```bash
npm install
npm run ingest       # writes public/data/portfolio-context.json
npm run dev          # http://localhost:5190
```

Set `GITHUB_TOKEN` to avoid GitHub's low limit for anonymous requests. `npm run ingest:dry` prints the result and saves nothing.

| Variable | Purpose |
|---|---|
| `PORTFOLIO_OWNER` | GitHub account to check (default `hondoentertainment`) |
| `LIFEOS_API_URL`, `LIFEOS_API_TOKEN` | Optional. Adds the number of open LifeOS items |
| `SLACK_WEBHOOK_URL` | Optional. Posts the morning brief to Slack |
| `DASHBOARD_URL` | Link used in the Slack message |

To turn on the optional ones for the daily run, add them as repository secrets.

## Automation

- **Ingest** runs daily at 12:00 UTC and commits the new data, which redeploys the site on Vercel.
- **CI** runs the unit and browser tests on every pull request, then tries the live sources without saving.

## Privacy

The data file is public. Private repos are left out, error lines have email addresses, link queries and long keys removed, and LifeOS adds a count but never the text of an item.

See [SYSTEM-ARCHITECTURE.md](SYSTEM-ARCHITECTURE.md) for how the pieces fit.
