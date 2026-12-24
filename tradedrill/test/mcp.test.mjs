import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

const BIN = new URL("../bin/tradedrill.mjs", import.meta.url).pathname;
const META = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} };

let live = [];
afterEach(() => { for (const p of live) p.kill(); live = []; }); // a failed test must not leave a server behind

function start(...args) {
  const dir = mkdtempSync(join(tmpdir(), "td-"));
  const p = spawn(process.execPath, [BIN, "mcp", "--logs", dir, ...args], { stdio: ["pipe", "pipe", "inherit"] });
  live.push(p);
  const lines = createInterface({ input: p.stdout })[Symbol.asyncIterator]();
  let id = 0;
  const raw = async (s) => { p.stdin.write(s + "\n"); return JSON.parse((await lines.next()).value); };
  const rpc = (method, params) => raw(JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }));
  const tool = async (name, args, _meta) => { const r = await rpc("tools/call", { name, arguments: args, _meta }); return { ...JSON.parse(r.result.content[0].text), isError: r.result.isError, envelope: r.result }; };
  const stop = () => new Promise((r) => { p.on("exit", r); p.stdin.end(); });
  return { p, raw, rpc, tool, stop };
}

test("older clients: initialize, trade a whole run, verify its log", async () => {
  const s = start("--steps", "60", "--drill", "calm");
  const init = await s.rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
  assert.equal(init.result.protocolVersion, "2025-06-18");
  s.p.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n'); // must get no reply
  const { tools } = (await s.rpc("tools/list")).result;
  assert.equal(tools.length, 10);
  for (const t of tools) { assert.match(t.name, /^[a-z_]{1,40}$/); assert.equal(t.inputSchema.type, "object"); }
  const { run_id } = await s.tool("start_run", {});
  assert.equal((await s.tool("place_order", { run_id, symbol: "ACME", side: "buy", qty: 5, type: "market" })).status, "filled");
  await s.tool("advance", { run_id, steps: 48 });
  assert.equal((await s.tool("advance", { run_id, steps: 48 })).run_over, true);
  const report = await s.tool("finish_run", { run_id });
  assert.equal(report.finished, true);
  assert.equal(await s.stop(), 0);
  assert.match(execFileSync(process.execPath, [BIN, "verify", report.log_file], { encoding: "utf8" }), /^Verified: 3 calls/);
});

test("2026-07-28 clients: stateless requests carry their own version", async () => {
  const s = start();
  const d = (await s.rpc("server/discover", { _meta: META })).result;
  assert.equal(d.resultType, "complete");
  assert.ok(d.supportedVersions.includes("2026-07-28"));
  const list = (await s.rpc("tools/list", { _meta: META })).result;
  assert.equal(list.cacheScope, "public");
  assert.ok(list.ttlMs > 0);
  const run = await s.tool("start_run", {}, META);
  assert.equal(run.envelope.resultType, "complete");
  assert.deepEqual(Object.keys(JSON.parse(run.envelope.content[0].text)).sort(), ["note", "risk_policy", "run_id", "start_equity", "step_minutes", "steps", "symbols"]); // no seed, no drill
  const old = await s.rpc("tools/list", { _meta: { ...META, "io.modelcontextprotocol/protocolVersion": "1900-01-01" } });
  assert.equal(old.error.code, -32022);
  assert.equal((await s.rpc("tools/list", { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } })).error.code, -32602);
  await s.stop();
});

test("bad messages get proper errors and do not stop the server", async () => {
  const s = start();
  assert.equal((await s.raw("{nope")).error.code, -32700);
  assert.equal((await s.raw("[]")).error.code, -32600);
  assert.equal((await s.raw("null")).error.code, -32600);
  assert.equal((await s.rpc("nope")).error.code, -32601);
  assert.equal((await s.rpc("tools/call", { name: "nope" })).error.code, -32602);
  assert.equal((await s.tool("get_market", {})).isError, true);
  assert.equal((await s.tool("get_market", { run_id: "x" })).error, "unknown_run");
  assert.deepEqual((await s.rpc("ping")).result, {});
  await s.stop();
});
