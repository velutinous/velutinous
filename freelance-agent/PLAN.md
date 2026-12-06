# Plan: freelance agent (updated 2026-12-06)

## Priority change

The earlier plan (PR #1, "portfolio autopilot": `CLAUDE.md` and `ops/` on branch `claude/project-thread-8mkg1j`) made portfolio work the main goal, with the mcp-gauntlet flagship. **The main priority is now this agent: handling enquiries and delivering client work with minimal supervision.** Portfolio work becomes the agent's idle-time activity, under its own budget (`budgets.portfolioMonthlyGbp`, default £0 until Luca sets one), and keeps the autopilot's rules: no manufactured activity, no invented results, no client material in personal projects.

What carries over from the autopilot plan unchanged: £0 extra spend unless Luca approves a budget, approval before merges/publishing/outreach, pause by a single switch, checkpoint-and-resume, and "verified" only after observed runs.

## What exists (local prototype)

`freelance-agent/` in this repository: intake (form, email drop folder, labelled GitHub issues), SQLite job records with dedupe and history, qualification and quoting, approval gates, Claude Code build worker with tests, fix rounds, acceptance check and review, handover package, authenticated dashboard, Telegram control channel, notifications, budgets, usage-limit pause, restart recovery. See README.md.

## Environment found (2026-12-06)

| Item | Finding |
|-|-|
| GitHub | `velutinous` (display name Luca), marked hireable, 25 public repos. This session can reach only `velutinous/velutinous`, which is **public** (the profile repo). |
| Client contact | No contact form or business email found. The GitHub profile's public email is the account email. |
| Notifications | No Telegram bot configured anywhere this session can see. |
| Hosting | No server or hosting account visible. Luca's linked computer is a Windows (ARM64) laptop. Claude Code runs headless here and on his machine with his existing login. |
| Claude execution | `claude -p` works with structured output; a qualification call costs about $0.01 to $0.03 notional, a small build roughly $1 to $3 notional. |

## Setup decisions (2026-12-06, made on Luca's behalf at his request)

Luca asked Claude to make the setup choices. All are provisional and changeable from the dashboard or config.json:

- Rates: £50/hour, £150 minimum fee. Every quote still goes to Luca before any client sees it.
- Client contact: the public email on his GitHub profile, plus the agent's enquiry form.
- Hosting: no spending. Run on his Windows laptop (free, not round-the-clock). A paid server needs his explicit yes.
- Budgets: £10 per job, £15/day, £150/month notional; £0 portfolio; no paid API keys.
- Capacity: 20 client hours a week, at most 3 active jobs.
- GitHub intake: off until a repo is chosen; ordinary issues stay unpaid.
- Code location: move to a new private repo `velutinous/freelance-agent`. This session cannot create repositories, so Luca creates the empty private repo and the code is pushed there.
- Telegram: bot token stored only in the host's env file; chat id pending.

Unchanged safeguards: Luca approves scope, price and deadline; outgoing messages stay drafts until he authorises sending; nothing is called live until observed.

## Next steps, in order

1. **Luca's inputs** (one combined question in the thread): rates, client contact address, host, Telegram, budgets, which repos take `hire-request` issues, capacity, and whether to move this code to a private repository.
2. **Configured deployment** on the chosen host: config.json, secrets in the env file, intake form exposed through a tunnel or reverse proxy with HTTPS, dashboard kept private.
3. **Observed live operation**: a real form submission from outside, a notification on Luca's phone, an approval from Telegram, a forced restart, and 48 hours of heartbeat history. Only then call it continuous.
4. **Expand**: outbound email sender behind the approval gate, IMAP/Gmail intake, per-job private GitHub repo creation for approved jobs, cloning client repositories for bug-fix work, hosted previews (e.g. Cloudflare Pages private preview), and idle-time portfolio maintenance once a portfolio budget exists.

## Verification

Results of the sample run and the restart test are recorded in the pull request description, with the reports kept outside git (they belong to the run, not the code).
