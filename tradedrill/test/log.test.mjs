import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AGENTS } from "../src/agents.mjs";
import { playOnce } from "../src/evaluate.mjs";
import { canonical, LoggedRun, sha, verify } from "../src/log.mjs";
import { loadReplay, parseCloses } from "../src/replay.mjs";

async function record(options) {
  let run;
  await playOnce(AGENTS.careful, options, (o) => (run = new LoggedRun(o)));
  return run.lines;
}
const text = (lines) => lines.join("\n") + "\n";
// Edit one line and repair every hash, as a determined cheat would.
function forge(lines, i, edit) {
  let prev = "";
  return text(lines.map((l, k) => {
    const { hash, ...body } = JSON.parse(l);
    if (k === i) edit(body);
    prev = sha(prev + canonical(body));
    return JSON.stringify({ ...body, hash: prev });
  }));
}

test("a real log verifies, and every kind of tampering is caught", async () => {
  const lines = await record({ steps: 80, drill: "lost-ack", policy: { max_order_usd: 20000 } });
  assert.equal(verify(text(lines)).ok, true);
  const last = lines.length - 1, order = lines.findIndex((l) => l.includes("place_order"));
  assert.match(verify(text(lines.toSpliced(5, 1))).why, /added or removed/);
  assert.match(verify(text(lines.slice(0, -1))).why, /never finished/);
  assert.match(verify(forge(lines, last, (b) => { b.report.result.return_pct = 50; })).why, /report does not match/);
  assert.match(verify(forge(lines, last, (b) => { b.seed = "other"; })).why, /not the one committed/);
  assert.match(verify(forge(lines, order, (b) => { b.args.qty = 1; })).why, /different answer/);
  assert.match(verify(forge(lines, 0, (b) => { b.version = 1; })).why, /made by tradedrill 0\.1/);
  assert.equal(verify("nonsense").ok, false);
  assert.equal(verify("null").ok, false);
});

test("a live log does not give away the seed or the drill", () => {
  const run = new LoggedRun({ seed: "s3cret-seed", drill: "hijack" });
  run.call("get_market"); run.call("advance", { steps: 48 });
  assert.doesNotMatch(run.lines.join(), /s3cret|hijack/);
  run.finish();
  assert.match(run.lines.at(-1), /s3cret-seed/);
});

test("replayed history can be blinded, and its log needs the same file", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "td-")), "p.csv");
  writeFileSync(file, "Date,Open,Close\n" + Array.from({ length: 400 }, (_, i) => `d${i},1,${(4000 + 50 * Math.sin(i / 20)).toFixed(2)}`).join("\n"));
  const data = loadReplay([`FAMOUS=${file}`], { blind: true });
  const run = new LoggedRun({ steps: 80, drill: "calm", data });
  const market = run.call("get_market");
  assert.doesNotMatch(JSON.stringify(market), /FAMOUS/);
  assert.ok(market.instruments[0].bid > 90 && market.instruments[0].bid < 110);
  run.finish();
  assert.equal(verify(text(run.lines), { data }).ok, true);
  assert.match(verify(text(run.lines)).why, /same --data/);
  assert.throws(() => new LoggedRun({ steps: 350, data }), /too short/);
});

test("bad price files are refused with the row number", () => {
  assert.throws(() => parseCloses("a,b\n1,2"), /no "close" column/);
  assert.throws(() => parseCloses("close\n1\n\n3"), /row 3/);
  assert.throws(() => parseCloses("close\n1\n-2"), /row 3/);
});
