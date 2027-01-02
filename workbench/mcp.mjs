// MCP over standard input and output, one JSON message per line.
import { createInterface } from "node:readline";
import { call, tools } from "./tools.mjs";

const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
export const listing = Object.entries(tools).map(([name, t]) => ({
  name, description: t.description,
  inputSchema: { type: "object", properties: t.input, additionalProperties: false },
  annotations: { readOnlyHint: name !== "soundbench", destructiveHint: false, openWorldHint: false },
}));

export function answer(m) {
  const ok = (result) => ({ jsonrpc: "2.0", id: m.id, result });
  const no = (code, message) => ({ jsonrpc: "2.0", id: m?.id ?? null, error: { code, message } });
  if (!m || typeof m !== "object" || Array.isArray(m) || m.jsonrpc !== "2.0" || typeof m.method !== "string") return no(-32600, "Not a valid request");
  if (m.id === undefined) return null;
  if (m.method === "initialize") return ok({ protocolVersion: VERSIONS.includes(m.params?.protocolVersion) ? m.params.protocolVersion : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: "workbench", version: "0.1.0" } });
  if (m.method === "ping") return ok({});
  if (m.method === "tools/list") return ok({ tools: listing });
  if (m.method === "tools/call") {
    if (!Object.hasOwn(tools, m.params?.name ?? "")) return no(-32602, `There is no tool called "${m.params?.name}"`);
    try { return ok({ content: [{ type: "text", text: JSON.stringify(call(m.params.name, m.params.arguments ?? {})) }] }); }
    catch (e) { return ok({ content: [{ type: "text", text: e.message }], isError: true }); }
  }
  return no(-32601, `Unknown method ${m.method}`);
}

export function serve() {
  createInterface({ input: process.stdin }).on("line", (line) => {
    if (!line.trim()) return;
    let m;
    try { m = JSON.parse(line); } catch { process.stdout.write('{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Not valid JSON"}}\n'); return; }
    const r = answer(m);
    if (r) process.stdout.write(JSON.stringify(r) + "\n");
  });
}
