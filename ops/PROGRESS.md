# Progress log

Newest first. Every entry links its evidence. Scheduled runs prepend here.

## 2026-12-06: automation verification, step 1 of 2 (checked 03:04 UTC)

- The hand-fired run (session_01LqfnhVdfJSxy32mo3TUXoC) started from the set-up session's saved state, took `ops/LOCK.json` (commit 046ab3b), released it (8c3a3ed), updated TASKS.json and PROGRESS.md, recorded usage (allowed, no overage) and opened [PR #4](https://github.com/velutinous/mcp-gauntlet/pull/4), which Luca merged.
- Not yet verified: a **scheduled** firing that resumes from this state. Next checks: daily report 07:39 and work session 10:39 London.

## 2026-12-06: scheduled work session (session_01LqfnhVdfJSxy32mo3TUXoC, started 02:18 UTC)

**Resumed from:** the set-up session's state (T1 in review as mcp-gauntlet PR #3; T3 next). No lock was held, not paused. Usage: `rate_limit_info.status` = allowed, `isUsingOverage` = false (five-hour window).

**Review check**
- T1 / [PR #3](https://github.com/velutinous/mcp-gauntlet/pull/3): still open, no comments or reviews, mergeable. Nothing to fix.

**T3 (case study): blocked, attempt 1**
- Wrote a runner and a pinned list of 10 credential-free servers, but the session's permission check refused to download and run the third-party packages. Nothing was run and nothing was committed; no results exist. Needs Luca's decision (see the T3 note in TASKS.json). Luca chose (02:23 UTC) to run them in a manual GitHub Actions workflow; T3 is back to `ready` for the next session, since this one had used its two tasks.

**T4 (shipped for review)**
- mcp-gauntlet [PR #4](https://github.com/velutinous/mcp-gauntlet/pull/4): `--surface` now also accepts a raw `tools/list` result (bare or in its JSON-RPC response) or a plain array of tools, with clear errors for other shapes. `npm run lint` clean; `npm test` 52/52 passing locally (Node 22, Linux). [CI green on all 7 OS/Node jobs plus dogfood](https://github.com/velutinous/mcp-gauntlet/pull/4/checks) (head 8c5d3dd), mergeable.

**Later in the session:** Luca merged PR #3 (T1 done, 02:34 UTC). That conflicted with PR #4 in `CHANGELOG.md` and `src/cli.ts`; merged main into the PR #4 branch keeping both sides, 55/55 tests pass locally. CI passed on that head and Luca merged PR #4 at 02:39 UTC (T4 done).

**Next:** T3, starting with the manual-dispatch case-study workflow in mcp-gauntlet.

## 2026-12-06: set-up session (interactive, started 02:10 UTC)

**Inspected**
- 31 repositories under `velutinous` (about 19 public projects, most created 2026-12-04 to 06), Wardon (private, about 21k lines, commercial SaaS with Stripe), and the profile repository.
- Environment: Claude Code 2.1.337 in an Anthropic cloud session, Node 22, `gh` limited to attached repositories, cloud scheduled tasks available, no scheduled tasks existed yet.

**Decided**
- Flagship: `mcp-gauntlet`. Supporting slot left empty. Other projects maintenance-only. Reasoning and scores in `ops/ROADMAP.md`.

**Shipped**
- mcp-gauntlet [PR #3](https://github.com/velutinous/mcp-gauntlet/pull/3): new `budget/tool-count` rule (OpenAI rejects more than 128 tools; warn above 40). 42/42 tests pass locally; [CI green on all 7 OS/Node jobs plus the dogfood job](https://github.com/velutinous/mcp-gauntlet/actions/runs/47597267518). Waiting for Luca's review.
- Created the tracking files: `CLAUDE.md`, `ops/ROADMAP.md`, `ops/TASKS.json`, `ops/PROGRESS.md`, `ops/ACHIEVEMENTS.md`, `ops/RUNBOOK.md`.

**Automation**: see the verification entry below once runs have happened.

**Next:** T3, the case study against real MCP servers.
