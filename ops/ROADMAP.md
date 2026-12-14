# Roadmap

Set 2026-12-06. Reviewed weekly (Mondays) against actual results; edit only in the weekly review. Last reviewed 2026-12-14.

## Why mcp-gauntlet is the flagship

Three directions were ranked on usefulness, distinctiveness, feasibility and maintenance effort (1 to 5, higher is better):

| Direction | Useful | Distinct | Feasible | Low upkeep | Total |
|-|-|-|-|-|-|
| **mcp-gauntlet**: cross-client MCP server checks | 5 | 4 | 5 | 3 | **17** |
| Website health suite: merge siterisk, statuslight and certwatch into one tool | 4 | 2 | 4 | 3 | 13 |
| Wardon as open source (website monitoring SaaS for UK small businesses) | 4 | 3 | 2 | 1 | 10 |

- **mcp-gauntlet.** MCP server authors hit client-specific rejections (dots in names, arrays without `items`, Gemini's enum rules, Claude Code's 64-char prefixed names) one bug report at a time. Competitors exist: `mcp-lint` (per-client rules, about 142 weekly npm downloads, single maintainer), `@fernforge/mcp-conform` (spec and safety linting, no per-client rules), `mcp-tester` (Rust, live calls, no client rules). None combines per-client rules, live introspection, a breaking-change lockfile and a GitHub Action in one run. That combination, plus cited sources for every rule, is the edge. Upkeep risk: client limits change, so rules need maintaining. That is also a reason for people to keep coming back.
- **Website health suite.** Matches Luca's IT support background, but the space is crowded (Upptime, Uptime Kuma, Mozilla Observatory, SSL Labs) and the projects already exist separately.
- **Wardon.** The most complete product (about 21k lines), but it is a private commercial service with Stripe billing and live customers. Opening it up or running it autonomously risks a live business for little reputational gain. Out of scope.

## 30 days (to 2026-01-05): usable by strangers

- [x] `npx mcp-gauntlet` works from npm (0.2.0, verified 2026-12-06). 0.3.0 is on GitHub only until Luca publishes it.
- [x] Case study: mcp-gauntlet run against at least 8 real open-source MCP servers, with real output committed as evidence.
- [ ] At least 2 genuine bugs found by the case study written up as draft upstream issues, reviewed by Luca before filing. (2 drafts exist, T13; they are compatibility risks, not reproduced bugs, until T9.)
- [x] 0.2.0 released with the new rules, a static `tools/list` input mode and a demo recording.

## 60 days (to 2026-02-04): used by someone else

- [ ] At least one upstream issue or PR from the case study accepted by its maintainers.
- [ ] Listed in at least one curated MCP tooling list (draft submitted after Luca's review).
- [ ] A technical article (drafted, T7; waiting on Luca's publish decision): "Your MCP server is spec-valid and still broken in 3 clients" with the case-study data.
- [ ] First outside issue, PR or user report on mcp-gauntlet (an outcome we work towards, not one we control).

## 90 days (to 2026-03-06): trusted

- [x] VS Code / Copilot client rules, each with a cited source.
- [x] Rule freshness check: a scheduled job that re-reads cited sources and opens an issue when one changes.
- [ ] 1.0 with a stable library API and lockfile format.
- [ ] Decide with Luca whether to open the supporting slot, based on results.
