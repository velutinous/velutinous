# DRAFT: Your MCP server passes the spec. Will it work in Claude Code, Cursor, OpenAI and Gemini?

> Status: draft for Luca's review (written 2026-12-06 by a scheduled Claude session). Not published anywhere. Luca decides whether, where and under whose name it goes out, and should edit it into his own voice first.
>
> Sources: only files committed to [velutinous/mcp-gauntlet](https://github.com/velutinous/mcp-gauntlet) on `main` (docs/rules.md, case-study/README.md, case-study/results/) and the PR #10 research notes. Numbers below are copied from those files; nothing here was measured again.

---

The Model Context Protocol lets a tool server describe its tools once and be used by any client. In practice, each client sits on top of a model API with its own rules, and a tool list that is perfectly valid MCP can still be rejected outright.

A few examples, each with its source in mcp-gauntlet's [rules reference](https://github.com/velutinous/mcp-gauntlet/blob/main/docs/rules.md):

- **Names.** MCP allows tool names of up to 128 characters including dots. The Anthropic API accepts `^[a-zA-Z0-9_-]{1,128}$` and the OpenAI API the same characters up to 64. So `issues.search` is a valid MCP name that both APIs reject.
- **Prefixes.** Cursor limits the server name plus the tool name to 60 characters. A 49-character tool name is fine until a user registers the server as `acme-tracker`; then the model sees a truncated, hashed name. Claude Code shows the model each tool as `mcp__<server>__<tool>`, which must fit in 128 characters (it used to be 64; current Claude Code leaves an over-long tool out). And a name of 65 to 128 characters works with Claude but is rejected by OpenAI, which still allows 64.
- **Schemas.** `{"type": "array"}` without `items` is valid JSON Schema. OpenAI rejects the whole request with `array schema missing items`. Gemini accepts `enum` only on strings.
- **Size.** The OpenAI API rejects a request with more than 128 tools, and VS Code documents the same cap per chat request ("A chat request can have a maximum of 128 tools enabled at a time"). That cap is shared by every server the user has turned on.

None of this shows up when you test against the MCP Inspector or the SDK, because the protocol is happy. It shows up as a bug report from a user of one particular client.

## A checker that knows each client's rules

[mcp-gauntlet](https://github.com/velutinous/mcp-gauntlet) starts your server (stdio or HTTP), lists its tools with the official SDK client, and checks the result against each client's rules: the MCP spec, Claude, Claude Code, Cursor, OpenAI, Gemini, and (from PR #10, not yet released) VS Code. It prints a pass/warn/fail verdict per client with a fix for each finding, can save a lockfile so a later change that breaks clients fails CI, and runs as a GitHub Action. It is on npm (`npx mcp-gauntlet -- <command that starts your server>`).

Every client rule cites a document, an error message or a maintainer statement. Where a client documents nothing (VS Code says nothing about name lengths, for example), mcp-gauntlet does not guess.

## Does it cry wolf? Ten real servers

A checker that flags everything is useless, so the first real test was against popular servers. The [case study](https://github.com/velutinous/mcp-gauntlet/tree/main/case-study) pins 10 open-source servers that start without credentials, installs each on a fresh GitHub-hosted runner, and commits the raw output ([run 47671549506](https://github.com/velutinous/mcp-gauntlet/actions/runs/47671549506), mcp-gauntlet 0.2.0, 2026-12-06).

| Server | Version | Tools | ~Tokens | Errors | Warnings |
|-|-|-|-|-|-|
| chrome-devtools-mcp | 1.15.0 | 33 | 8925 | 0 | 2 |
| @upstash/context7-mcp | 4.9.5 | 2 | 1499 | 0 | 1 |
| server-everything | 2.4.1 | 16 | 2136 | 0 | 0 |
| mcp-server-fetch | 2026.12.5 | 1 | 385 | 0 | 0 |
| server-filesystem | 2.4.2 | 16 | 4025 | 0 | 0 |
| mcp-server-git | 2026.12.5 | 14 | 2322 | 0 | 0 |
| server-memory | 2.2.3 | 9 | 2347 | 0 | 0 |
| @playwright/mcp | 0.0.86 | 25 | 5296 | 0 | 1 |
| server-sequential-thinking | 2.2.1 | 1 | 637 | 0 | 1 |
| mcp-server-time | 2026.12.5 | 3 | 587 | 0 | 0 |

**No server failed any client at error level.** These are well-maintained servers, many from the MCP maintainers themselves, so the honest reading is that mcp-gauntlet stays quiet on good servers, not that it found a pile of bugs. That was the point of the exercise.

The five warnings:

- **Two Gemini schema candidates.** `@playwright/mcp`'s `browser_drop` tool takes `data` as a map of MIME type to string (an object with `additionalProperties` and no `properties`). `server-sequential-thinking` uses JSON Schema type arrays such as `["boolean", "string"]`. Both are valid JSON Schema, but both fall outside the OpenAPI subset that many Gemini integrations convert tool schemas to. These have **not** been reproduced against the Gemini API yet, so they are candidates, not bugs.
- **Three budget notes.** chrome-devtools' 33 tool definitions cost about 8,900 tokens on every request, against a default budget of 8,000. Two tools have descriptions over 1,024 characters (`get_css_styles` at 1,124 in chrome-devtools, `resolve-library-id` at 1,839 in context7). These are design trade-offs, not client limits.

## What I'd like to know next

- Whether the two Gemini candidates actually fail against the live Gemini API (the rules come from documentation and reported errors; they have not been verified against live APIs yet).
- Which client rules people have hit that are not on the list. The repository has an issue template for exactly that.

---

*mcp-gauntlet was built with AI assistance (Claude); commits carry a Co-Authored-By line. The case-study data and every rule source are in the repository so anyone can check them.*

---

## Notes for Luca (delete before publishing)

- Possible homes: dev.to or a personal blog, then a link in the MCP community Discord or r/mcp. All of these are external posts, so nothing is posted until you say so.
- The "I" voice assumes you are the author. Edit anything that does not sound like you.
- Small correction found while drafting: case-study/README.md gives `["string","null"]` as the sequential-thinking example, but the committed surface shows `["boolean","string"]`. The article uses the committed value. Worth a one-line fix in the case-study README.
- Upstream reports for the two Gemini candidates are not drafted yet: they should wait until the behaviour is reproduced (TASKS T9 needs a Gemini API key, possibly free tier).
