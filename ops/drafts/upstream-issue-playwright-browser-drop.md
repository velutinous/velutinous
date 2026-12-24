# Draft upstream issue: microsoft/playwright-mcp — `browser_drop.data` may not survive Gemini schema conversion

**Status:** draft for Luca's review (T13, written 2026-12-08). **Not filed.**
**Recommendation:** do not file yet. Reproduce first against the Gemini API (T9, blocked on an API key and £0 budget), because the finding is a warning from documented conversion limits, not an observed failure. If it does not reproduce, drop this draft.

**Where:** https://github.com/microsoft/playwright-mcp/issues (search for "gemini" and "browser_drop" first; a duplicate would be worse than no report).

---

**Title:** `browser_drop`: free-form `data` object may be rejected or emptied by Gemini clients

**Body:**

While running [mcp-gauntlet](https://github.com/velutinous/mcp-gauntlet) (a cross-client compatibility checker I maintain) over `@playwright/mcp@0.0.86`, the `browser_drop` tool's `data` parameter was flagged for Gemini:

```json
"data": {
  "description": "Data to drop, as a map of MIME type to string value (e.g. {\"text/plain\": \"hello\", \"text/uri-list\": \"https://example.com\"}).",
  "type": "object",
  "propertyNames": { "type": "string" },
  "additionalProperties": { "type": "string" }
}
```

The schema is valid JSON Schema and works in clients that pass it through. The concern is clients that convert tool schemas to the OpenAPI subset used by Gemini function declarations: that subset has no `propertyNames`, and many converters drop `additionalProperties`, which leaves `{"type": "object"}` with no `properties`. Gemini then either rejects the declaration or has no way to send the map.

**What I have not done:** I have not reproduced this against the Gemini API or a specific Gemini-based client, so I can't say which clients are affected. If you already know this works with Gemini, please close this.

**Possible change, if it does reproduce:** accept the map as a JSON string (as the finding suggests), or declare the common MIME types (`text/plain`, `text/uri-list`, `text/html`) as optional string properties.

Evidence: [case-study result](https://github.com/velutinous/mcp-gauntlet/blob/main/case-study/results/playwright.json), [run log](https://github.com/velutinous/mcp-gauntlet/actions/runs/47671549506).

*Found with help from an AI assistant (Claude); I checked the schema excerpt against the committed tool list.*
