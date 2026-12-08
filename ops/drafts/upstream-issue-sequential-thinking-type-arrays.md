# Draft upstream issue: modelcontextprotocol/servers — sequential-thinking boolean params use type arrays

**Status:** draft for Luca's review (T13, written 2026-12-08). **Not filed.**
**Recommendation:** do not file yet. Reproduce against the Gemini API first (T9). The `["boolean", "string"]` type looks deliberate (it lets the server accept models that send `"true"` as a string), so a report needs a concrete failing client to be useful, and should offer a fix that keeps that leniency.

**Where:** https://github.com/modelcontextprotocol/servers/issues (search "sequential-thinking gemini" and "type array" first).

---

**Title:** sequential-thinking: `["boolean", "string"]` type arrays may break Gemini clients that convert schemas

**Body:**

Running [mcp-gauntlet](https://github.com/velutinous/mcp-gauntlet) over `@modelcontextprotocol/server-sequential-thinking@2.2.1` flags three parameters of `sequentialthinking` for Gemini:

```json
"nextThoughtNeeded": { "description": "Whether another thought step is needed", "type": ["boolean", "string"] },
"isRevision":        { "description": "Whether this revises previous thinking",  "type": ["boolean", "string"] },
"needsMoreThoughts": { "description": "If more thoughts are needed",            "type": ["boolean", "string"] }
```

`nextThoughtNeeded` is also `required`. Type arrays are valid JSON Schema, but the OpenAPI subset that Gemini function declarations use has a single `type` per schema, and several clients convert MCP schemas to it. A converter may reject the tool, or keep only one of the two types.

I assume the string branch exists so that models sending `"true"` still work. If so, `anyOf: [{ "type": "boolean" }, { "type": "string", "enum": ["true", "false"] }]` keeps that while staying inside what the Gemini subset accepts (`anyOf` is supported there).

**What I have not done:** I have not reproduced a failure against the Gemini API or a named Gemini client, so this is a compatibility risk, not a confirmed bug. Happy to close it if you've seen this work.

Evidence: [case-study result](https://github.com/velutinous/mcp-gauntlet/blob/main/case-study/results/sequential-thinking.json), [run log](https://github.com/velutinous/mcp-gauntlet/actions/runs/47671549506).

*Found with help from an AI assistant (Claude); I checked the schema excerpt against the committed tool list.*
