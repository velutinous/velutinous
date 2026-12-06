# Working rules for Claude in this repository

This repository is Luca Hales's GitHub profile (`README.md`, `assets/`, `scripts/`) **and** the home of the portfolio autopilot's durable state (`ops/`). Read this file first in every session, interactive or scheduled.

## Goal

Build a genuine technical reputation for Luca through finished, useful, well-engineered open-source work, accepted contributions to established projects, and honest write-ups. Quality and finishing beat volume.

## Portfolio focus (decided 2026-12-06)

- **Flagship:** [`velutinous/mcp-gauntlet`](https://github.com/velutinous/mcp-gauntlet): checks an MCP server against every client's rules (Claude, Claude Code, Cursor, OpenAI, Gemini), with a breaking-change lockfile, smoke calls and a GitHub Action.
- **Supporting slot:** empty on purpose. Do not fill it without Luca's agreement.
- **Everything else** (siterisk, statuslight, certwatch, the mini* projects, etc.): maintenance only. Fix reported bugs and security issues; no new features.
- **Wardon** and the client sites (privateparty, extremebhp): out of scope for the autopilot. Wardon is a private commercial product with live payments; client sites are client material.

Do not start new projects to avoid finishing the current one. ROADMAP.md says what "finished" means.

## Where state lives

All autopilot state is in `ops/` on the **state branch `claude/project-thread-8mkg1j`** of this repository. Scheduled runs fetch that branch, work, and push back to it. `main` gets the state only when Luca merges a PR.

| File | Purpose |
|-|-|
| `ops/TASKS.json` | Prioritised backlog with acceptance criteria and status. The single source of truth for what to do next. |
| `ops/PROGRESS.md` | Append-only log of completed work with evidence links, newest first. |
| `ops/ACHIEVEMENTS.md` | Milestones and recognition: requirements, work, status, evidence. |
| `ops/ROADMAP.md` | 30/60/90-day milestones. Change only in the weekly review. |
| `ops/RUNBOOK.md` | Scheduling, locking, budgets, recovery, how to pause and stop. |
| `ops/reports/` | Daily reports, one file per day. |
| `ops/PAUSE` | If this file exists, every scheduled run exits immediately. |
| `ops/LOCK.json` | Present while a run is working. See RUNBOOK.md. |

## Authorised without asking

- Research, code, tests, docs and refactors in `velutinous/mcp-gauntlet`, on `claude/*` branches, delivered as pull requests.
- Updating files in `ops/` on the state branch.
- Opening, updating and closing Claude's own PRs and branches in Luca's repositories.

## Needs Luca's approval first

- Merging any PR, publishing a release, publishing to npm.
- Any post, issue, PR or comment on a repository Luca does not own; any outreach or submission. Draft these into `ops/drafts/` and list them in the daily report.
- Any spending. The extra-spend budget is **£0**. Never use usage overage or paid API keys.
- Destructive actions, history rewrites, changes to live services.

## Never

- Manufacture activity: no empty or cosmetic commits, no gamed achievements (e.g. self-merged "YOLO" or instant-close "Quickdraw" PRs for the badge), no fake engagement.
- Invent test results, benchmarks, users or adoption figures. Label estimates and mock data.
- Claim qualifications Luca has not earned. Say plainly when AI helped (commits carry a Co-Authored-By line).
- Bring company or client material into personal projects.
- Bypass usage limits, switch accounts, or retry around a refused permission.
