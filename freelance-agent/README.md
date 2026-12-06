# freelance-agent

An agent that runs the enquiry-to-handover side of Luca Hales's freelance software work. It records every enquiry, works out what's missing, judges honestly whether the work is deliverable, prepares scope, estimate and a reply in Luca's voice, builds approved work in an isolated workspace, tests and reviews it, and produces a handover package. Luca approves scope, price and deadline; nothing goes to a client without him.

Zero runtime dependencies: Node 22.13+ (built-in `node:sqlite`) and Claude Code as the model runner.

## Status: what is real today

| Level | State |
|-|-|
| **Local prototype** | Working. 37 automated tests pass. A labelled sample enquiry went through the full path with real Claude (see `PLAN.md`, "Verification"). |
| **Configured deployment** | Not yet. Needs a host and Luca's choices (see "What needs Luca"). Deployment files are in `deploy/`. |
| **Observed live operation** | Not yet. It must not be described as running around the clock until a deployed instance has been observed taking a real enquiry and surviving a restart. |

## How a job flows

```
enquiry (form | email drop folder | labelled GitHub issue)
   │  dedupe: same event id → ignored; same client + same request → appended; reply → threaded
   ▼
New ──qualify (Claude, no tools)──► Needs information ──client answers──┐
   │                                   (clarification draft)            │
   ├─ recruiter / interview → Closed, routed to Luca                    ▼
   ├─ ordinary issue / spam → Closed                          Awaiting approval
   ▼                                                    (proposal draft, quote or effort)
Awaiting approval ── Luca approves scope, price, date ── client agrees (Luca records it)
   ▼
Queued → Building (Claude Code in isolated workspace) → Testing (real test run, ≤2 fix rounds)
   → acceptance check + code review → handover package → Ready for review → Delivered
Any stage → Blocked (exact blocker, Luca notified) → unblock → resumes
```

Statuses: New, Needs information, Awaiting approval, Queued, Building, Testing, Ready for review, Delivered, Blocked, plus two terminal outcomes: Declined and Closed (not client work).

## What each job record holds

Client and contact (with how it was verified: unverified form, DKIM-passed email, GitHub identity), the original request and source, the full conversation, desired outcome, deliverables, budget, requested and proposed deadline, access and dependencies, missing information, scope, exclusions, acceptance criteria, effort range, quote, agreed fee, execution cost (three separate figures), approval and client-agreement records with who and when, feasibility, specialist or client-only decisions, risks, progress evidence and the delivery package.

## Pricing and deadlines

Prices are computed in code, never by the model: `rate × (low + 0.6 × (high − low))`, rounded up to £10, floored at the minimum fee. With no rate set, the agent gives an effort range and asks Luca to price. Proposed delivery dates come from a workload check: committed hours in active jobs against weekly capacity, plus a buffer. A conflict with the client's requested date is flagged.

## Running it

```sh
cd freelance-agent
cp config.example.json config.json            # set rates, capacity, budgets, channels
export AGENT_DASHBOARD_TOKEN=$(openssl rand -hex 24)
npm test                                       # 37 tests, no network
node --no-warnings bin/agent.js run            # worker + intake form :8788 + dashboard :8787
```

- Dashboard: `http://127.0.0.1:8787/` (token login). Shows decisions needed, routed recruiter messages, active jobs, deliverables, blockers and failed checks, quotes vs agreed fees vs costs, agent health, recent activity, settings. Approve, decline, pause, resume, unblock and record feedback from there.
- Intake form: `http://127.0.0.1:8788/enquiry`. Only this path is served on that port. To take real enquiries it must be reachable from the internet (see "What needs Luca").
- CLI: `status`, `intake file.json`, `approve J-0001 450`, `agreed J-0001 "email 6 Dec"`, `pause`, `resume`, `tick`.
- Telegram (once configured): `/status`, `/approve J-0001 450`, `/agreed J-0001`, `/reject J-0001 reason`, `/pause`, `/resume`. Only Luca's chat id is obeyed.
- Health: `GET /health` on the dashboard port returns 200 with heartbeat age, pause state and queue counts, 503 if the worker is not beating.
- Verification scripts: `npm run sample -- data-sample --fresh` (full path with real Claude) and `node scripts/restart-test.js` (kills the service mid-build with SIGKILL and checks recovery).

## Background operation

- Durable state: one SQLite file (`data/agent.db`, WAL). Jobs, messages, events, tasks, costs, notifications, feedback, settings.
- Task queue with leases: a worker that dies mid-task leaves a lease that expires; the next worker requeues it. Each pipeline stage is a separate task, so recovery resumes at the stage that was running.
- Duplicate-event protection: `seen_events` (source + external id) and idempotency keys on tasks and notifications.
- Limits: concurrent tasks (default 1), per-task timeout, bounded retries with exponential backoff, then Blocked plus a failure alert.
- Spending: per-job, daily and monthly limits in GBP, checked before every model call and recorded after it with the runner's own reported cost. A separate portfolio budget (default £0) for idle-time work.
- Usage limits: when Claude reports a usage limit, the task is put back without spending an attempt, the agent pauses until the reset time, notifies Luca once, then resumes by itself.
- Pause: global pause button (dashboard, Telegram, CLI) and per-job pause.

## Security model

- Enquiries, emails, issues, attachments and repository content are untrusted. Analysis calls run Claude with **no tools**, the text wrapped in `<untrusted>` tags, and structured JSON output. Attempts to instruct the agent are flagged on the job.
- Only owner actors (`owner:dashboard`, `owner:telegram`, `owner:cli`, or an explicit auto-accept rule) can approve, change prices, budgets or pause state. A job id in an email does not prove identity: replies are threaded only from the job's own contact address.
- Builds run Claude Code in `data/workspaces/<job>/repo` with an allowlisted environment: GitHub tokens, cloud keys, Telegram and dashboard secrets are stripped. Tests run with no credentials at all and a throwaway HOME. For genuinely unfamiliar client code, run the whole service in the container from `deploy/Dockerfile` so the host's files are out of reach too.
- Dashboard: token login (timing-safe compare), signed HttpOnly SameSite=Strict session cookie, CSRF token on every form, Origin check, strict CSP with no scripts, everything HTML-escaped. Bound to 127.0.0.1 by default.
- Client data never leaves the machine running the agent. `data/` and `config.json` are git-ignored. Client code goes in private repositories only, and never into portfolio examples without the client's permission.

## Limitations (honest list)

- No outbound email channel: approved messages are marked approved and Luca sends them, then clicks "I've sent this". Auto-reply exists as a policy switch but has no sender wired to it.
- Email intake reads `.eml` files from a drop folder. Direct IMAP/Gmail access needs Luca's mailbox details.
- Client repositories are not cloned automatically yet: a job starts from an empty workspace. Bug-fix work on an existing codebase needs repo access set up per job (planned next).
- Hosted previews need a hosting target Luca approves; today the package says how to open a static preview locally.
- The builder's file access outside its workspace is limited by Claude Code's permission rules, not by the OS, unless you use the Docker image.
- Costs shown are the runner's reported list-price figures. On a Claude subscription these are notional; the real constraint is the plan's usage limit.
