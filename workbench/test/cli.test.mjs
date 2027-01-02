import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sampleAudio, writeWav } from "../soundbench/engine.mjs";

const cli = new URL("../cli.mjs", import.meta.url).pathname;
const run = (args, input) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", input });
const dir = mkdtempSync(join(tmpdir(), "workbench-"));

test("each tool runs from the command line", () => {
  assert.match(run(["tapelens", "--sample", "double"]).stdout, /Point of control/);
  assert.match(run(["spreadlab", "--sessions", "3"]).stdout, /avellaneda/);
  const csv = join(dir, "t.csv");
  writeFileSync(csv, "time,price,size\n1,10,1\n2,11,4\n");
  assert.equal(JSON.parse(run(["tapelens", csv, "--json"]).stdout).levels.pointOfControl.price, 11);
});
test("signlens reads standard input and exits with 2 on danger", () => {
  const r = run(["signlens", "-"], JSON.stringify({ method: "eth_sign", params: ["0x" + "11".repeat(20), "0x" + "ab".repeat(32)] }));
  assert.equal(r.status, 2);
  assert.match(r.stdout, /Do not sign/);
});
test("soundbench writes a file once and never over another", () => {
  const a = join(dir, "a.wav"), b = join(dir, "b.wav");
  writeFileSync(a, writeWav(sampleAudio({ seconds: 4 })));
  assert.match(run(["soundbench", a, "--out", b, "--lufs", "-16"]).stdout, /After +-16\.0 LUFS/);
  const before = readFileSync(b);
  assert.equal(run(["soundbench", a, "--out", b]).status, 1);
  assert.deepEqual(readFileSync(b), before);
});
test("mistakes get one clear line, not a stack trace", () => {
  for (const args of [["nope"], ["tapelens"], ["tapelens", "--tick"], ["spreadlab", "--speed", "3"], ["soundbench", cli]]) {
    const r = run(args);
    assert.equal(r.status, 1);
    assert.ok(r.stderr && !/\n\s+at /.test(r.stderr), r.stderr);
  }
});
test("the MCP server lists and calls the tools", () => {
  const msgs = [
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/list" },
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "tapelens", arguments: { sample: "trend" } } },
    { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "tapelens", arguments: { bogus: 1 } } },
    { jsonrpc: "2.0", id: 5, method: "nope" },
  ];
  const out = run(["mcp"], msgs.map((m) => JSON.stringify(m)).join("\n") + "\nnot json\n").stdout.trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(out.length, 6);
  assert.equal(out[0].result.protocolVersion, "2025-06-18");
  assert.equal(out[1].result.tools.length, 4);
  assert.ok(JSON.parse(out[2].result.content[0].text).levels);
  assert.equal(out[3].result.isError, true);
  assert.equal(out[4].error.code, -32601);
  assert.equal(out[5].error.code, -32700);
});
