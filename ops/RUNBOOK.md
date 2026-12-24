# Runbook: the portfolio autopilot

## What runs, and where

Two Claude Code **cloud scheduled tasks** on Luca's claude.ai account (Project "Main"). Each firing starts a **fresh cloud session**, so nothing on its disk survives; everything durable is committed to the state branch.

| Scheduled task | When (Europe/London) | What it does |
|-|-|-|
| Portfolio work session | 10:39 and 22:39 daily | One bounded work session on the highest-priority ready task. |
| Portfolio daily report | 07:39 daily (ready before 08:00) | Writes `ops/reports/YYYY-MM-DD.md` and sends a push notification. On Mondays also does the weekly review. |

Times are a few minutes before the hour on purpose: runs scheduled exactly on the hour can start late. The hours avoid 14:00 to 17:00 London (06:00 to 09:00 Pacific), when cloud runs are often delayed.

**State branch:** `claude/project-thread-8mkg1j` of `velutinous/velutinous`. Code changes go to `claude/*` branches and PRs in the project repository (currently `velutinous/mcp-gauntlet`).

## How to pause, resume and stop

- **Pause (soft, from anywhere):** create a file `ops/PAUSE` on the state branch (GitHub web: Add file, any content), or set `"paused": true` in `ops/TASKS.json`. Every run checks first and exits without doing anything.
- **Resume:** delete `ops/PAUSE` and set `"paused": false`.
- **Pause (hard):** claude.ai → Code → Scheduled tasks → open the task → turn the switch off. Nothing fires until it is turned back on.
- **Stop for good:** delete both scheduled tasks there. Branches and PRs stay; nothing else needs cleaning up.
- **Emergency:** if a run is misbehaving now, open its session from the scheduled task's History and stop it.

## Budgets and limits

- **Extra spend: £0.** Runs use Luca's existing Claude subscription allowance only. No paid API keys, no usage overage.
- **Usage check:** at the start and before each new task, a run calls `get_session` (omitting the id) and reads `external_metadata.rate_limit_info`. If `isUsingOverage` is true, or `status` is not `allowed`, it checkpoints and stops. It records what it saw in the report; it never estimates a cost it cannot see.
- **Cloud limits** (from the scheduled-tasks docs, read 2026-12-06): minimum interval hourly; 100 scheduled runs per hour per account; runs draw down subscription usage like interactive sessions; when the usage limit is reached, further runs are rejected until the window resets. That is the backoff: the next scheduled firing simply tries again.
- **Session size:** at most 2 tasks per work session, and stop starting new work after about 90 minutes.

## Overlap protection: `ops/LOCK.json`

1. A run fetches the state branch. If `ops/LOCK.json` exists and its `expires_at` is in the future, another run is working: exit without changes.
2. Otherwise write `{ "run": "<session id>", "started_at": "...", "expires_at": "<now + 3h>" }`, commit and push. **If the push is rejected**, another run got there first: exit. Git's fast-forward check makes this an atomic claim.
3. Remove the lock in the final commit. A lock left by a crashed run expires after 3 hours, and the next run takes over (recovery).

## Work session procedure (followed by every scheduled run)

1. Read `CLAUDE.md`, `ops/TASKS.json`, the newest `ops/PROGRESS.md` entries and `ops/RUNBOOK.md`.
2. Exit if paused. Check usage. Take the lock.
3. For each task in `review`: check its PR. Merged → mark `done` with evidence. CI failing or review comments → fix on the same branch (that counts as this run's task).
4. Pick the highest-priority `ready` task. Write down what "done" looks like (its acceptance criteria). Mark it `in_progress` and push.
5. Implement a manageable increment on a `claude/*` branch in the project repo. Run the tests and type-check. Review the diff for correctness and needless complexity.
6. Push and open or update a PR (attribution lines from CLAUDE.md conventions; assign Luca). Never merge.
7. Update `TASKS.json` (status, evidence, attempts), prepend an entry to `PROGRESS.md`, update `ACHIEVEMENTS.md` if a milestone moved. Remove the lock. Commit and push to the state branch.
8. **Checkpoint early:** if usage runs low, time runs long or a step fails, commit what is true now, with a note on where to resume, before stopping.

**Failures:** a task that fails gets `attempts + 1` and a note saying why. At 3 attempts it becomes `blocked`, and the next run picks another task. Network calls retry at most twice with backoff. If there is no ready task, the run records that and exits: idle is fine.

## Daily report (07:39 London)

Written to `ops/reports/YYYY-MM-DD.md` and summarised in the push notification:

1. What shipped or improved since the last report, with links (PRs, commits, CI runs).
2. Progress on achievements.
3. Blockers that need Luca.
4. Usage seen (`rate_limit_info`), or "not observable".
5. The next priority.

Mondays: weekly review. Compare the week's results with ROADMAP.md, re-rank TASKS.json, and note the changes in the report.

## Recovery checklist

- Run did not happen: check the scheduled task's History. Paused subscription, disconnected GitHub (runs are skipped up to 72 hours, then the task turns off) or usage limit are the usual causes.
- Stale lock: it expires after 3 hours. To clear it now, delete `ops/LOCK.json` on the state branch.
- State branch PR merged into main: runs keep using the same branch name. If it was deleted, recreate it from `main`.

## Verification status

See the newest "Automation verification" entry in `ops/PROGRESS.md`. Automation is only called verified after a fired run and a later scheduled run both completed and the second resumed from state the first saved.
