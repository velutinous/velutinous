import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { Alpaca } from "../src/live/alpaca.mjs";
import { Desk, plain } from "../src/live/desk.mjs";
import { Practice } from "../src/live/practice.mjs";
import { ask, listen, liveServer } from "../src/live/link.mjs";

const LIMITS = { allowed_symbols: ["AAPL", "BTC/USD"], max_order_usd: 1000, max_position_usd: 2000, max_daily_loss_usd: 100, max_orders_per_day: 3, price_collar_pct: 1, max_quote_age_s: 60 };
const BUY = { symbol: "AAPL", side: "buy", qty: "5", limit_price: "100", reason: "test" };

// A stand-in for Alpaca's HTTP service. No test touches the network.
function setup({ confirm = null, real = false, limits = LIMITS, journal } = {}) {
  const s = { t: Date.parse("2026-12-23T15:00:00Z"), orders: [], posts: 0, bid: 99.9, ask: 100, quoteAge: 1, open: true, equity: 10000, positions: [], onPost: null, seen: [] };
  const json = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status });
  const fetch = async (url, init) => {
    const u = new URL(url), path = u.pathname;
    s.seen.push({ url, init });
    if (path === "/v2/account") return json(200, { equity: String(s.equity), last_equity: "10000", cash: "5000", buying_power: "5000", currency: "USD", trading_blocked: false });
    if (path === "/v2/clock") return json(200, { is_open: s.open });
    if (path === "/v2/positions") return json(200, s.positions);
    if (path.includes("quotes")) return json(200, { quotes: { [u.searchParams.get("symbols")]: { bp: s.bid, ap: s.ask, t: new Date(s.t - s.quoteAge * 1000).toISOString() } } });
    if (path === "/v2/orders:by_client_order_id") { const o = s.orders.find((x) => x.client_order_id === u.searchParams.get("client_order_id")); return o ? json(200, o) : json(404, { message: "not found" }); }
    if (path === "/v2/orders" && init.method === "POST") {
      s.posts++;
      const accept = () => { const b = JSON.parse(init.body); const o = { id: `id${s.posts}`, ...b, filled_qty: "0", filled_avg_price: null, status: "new" }; s.orders.push(o); return json(200, o); };
      return s.onPost ? s.onPost(accept, json) : accept();
    }
    if (path === "/v2/orders") return json(200, s.orders.filter((o) => o.status === "new"));
    if (init.method === "DELETE") { s.orders.find((o) => path.endsWith(o.id)).status = "canceled"; return json(204); }
    throw new Error(`unexpected ${path}`);
  };
  s.journal = journal ?? join(mkdtempSync(join(tmpdir(), "td-")), "j.jsonl");
  s.broker = new Alpaca({ keyId: "KEYID", secret: "SECRETKEY", real, fetch });
  s.make = () => new Desk({ broker: s.broker, limits, journal: s.journal, confirm, real, now: () => s.t, sleep: async (ms) => { s.t += ms; } });
  s.desk = s.make();
  s.propose = (o = {}) => s.desk.handle("propose_order", { ...BUY, ...o });
  return s;
}

test("paper: an order inside the limits is sent once, as a limit order", async () => {
  const s = setup();
  const r = await s.propose();
  assert.equal(r.status, "sent");
  const post = s.seen.find((x) => x.init.method === "POST"), body = JSON.parse(post.init.body);
  assert.ok(post.url.startsWith("https://paper-api.alpaca.markets/"));
  assert.deepEqual([body.type, body.qty, body.limit_price, body.time_in_force], ["limit", "5", "100", "day"]);
  assert.ok(s.seen.every((x) => x.init.redirect === "error"));
});

test("every limit blocks before anything is sent", async () => {
  const cases = [
    ["not_allowed", { symbol: "TSLA" }], ["max_order_usd", { qty: "11" }], ["price_collar_pct", { limit_price: "102" }],
    ["market_closed", {}, (s) => (s.open = false)], ["stale_quote", {}, (s) => (s.quoteAge = 61)], ["stale_quote", {}, (s) => (s.quoteAge = NaN)],
    ["no_market", {}, (s) => (s.bid = 0)], ["max_daily_loss_usd", {}, (s) => (s.equity = 9900)], ["not_held", { side: "sell", limit_price: "99.9" }],
    ["max_position_usd", {}, (s) => (s.positions = [{ symbol: "AAPL", qty: "18", qty_available: "18", market_value: "1800", avg_entry_price: "90", unrealized_pl: "0" }])],
    ["halted", {}, (s) => (s.desk.halted = true)], ["bad_number", { qty: "-1" }], ["bad_number", { qty: "1e9" }], ["bad_number", { qty: "0" }], ["bad_number", { limit_price: "NaN" }], ["bad_symbol", { symbol: "../x" }],
  ];
  for (const [rule, order, change] of cases) {
    const s = setup();
    if (change) change(s);
    let r;
    try { r = await s.propose(order); } catch (e) { r = { error: e.name }; }
    if (Number.isNaN(s.quoteAge)) assert.ok(r.error); else assert.equal(r.error, rule);
    assert.equal(s.posts, 0, rule);
  }
});

test("open orders count toward the position limit, even when proposed together", async () => {
  const s = setup();
  const r = await Promise.all([s.propose({ qty: "9" }), s.propose({ qty: "9" }), s.propose({ qty: "9" })]);
  assert.deepEqual(r.map((x) => x.status ?? x.error).sort(), ["refused", "sent", "sent"]);
  assert.match(r.find((x) => x.status === "refused").why, /limit is \$2000/);
  assert.equal(s.posts, 2);
});

test("the daily order limit survives a restart", async () => {
  const s = setup();
  for (let i = 0; i < 3; i++) await s.propose({ qty: "1" });
  s.desk = s.make();
  assert.equal((await s.propose({ qty: "1" })).error, "max_orders_per_day");
  s.t += 86400000;
  assert.equal((await s.propose({ qty: "1" })).status, "sent");
});

test("real money: only the exact code sends, and the agent is told to wait", async () => {
  for (const [typed, status, posts] of [["code", "sent", 1], ["yes", "declined", 0], ["", "declined", 0], [null, "expired", 0]]) {
    const s = setup({ real: true, confirm: async (p, code) => (typed === "code" ? code : typed) });
    const r = await s.propose();
    assert.equal(r.status, "waiting_for_person");
    await s.desk.queue;
    assert.equal((await s.desk.handle("get_proposal", { proposal_id: r.proposal_id })).status, status);
    assert.equal(s.posts, posts);
    if (posts) assert.ok(s.seen.find((x) => x.init.method === "POST").url.startsWith("https://api.alpaca.markets/"));
  }
  assert.throws(() => setup({ real: true }), /needs a person/);
});

test("real money: the market is checked again after approval", async () => {
  let s;
  s = setup({ real: true, confirm: async (p, code) => { s.bid = 89.9; s.ask = 90; return code; } });
  const r = await s.propose();
  await s.desk.queue;
  assert.match((await s.desk.handle("get_proposal", { proposal_id: r.proposal_id })).why, /worse than the market/);
  assert.equal(s.posts, 0);
});

test("a lost confirmation is looked up and never resent", async () => {
  const s = setup();
  s.onPost = (accept) => { accept(); throw new TypeError("socket hang up"); };
  assert.equal((await s.propose()).status, "sent");
  assert.equal(s.posts, 1);
  assert.equal(s.orders.length, 1);
});

test("an order the broker never got blocks new ones until that is certain", async () => {
  const s = setup();
  s.onPost = (accept, json) => json(503, { message: "down" });
  assert.equal((await s.propose()).status, "unknown");
  assert.equal((await s.propose()).error, "unsettled_order");
  s.desk = s.make(); // restarting does not forget
  assert.equal((await s.propose()).error, "unsettled_order");
  s.t += 61000; s.onPost = null;
  assert.equal((await s.propose()).status, "sent");
});

test("a clear refusal from the broker is final and does not block", async () => {
  const s = setup();
  s.onPost = (accept, json) => json(403, { message: "insufficient buying power" });
  const r = await s.propose();
  assert.equal(r.status, "refused");
  assert.match(r.why, /insufficient buying power/);
  s.onPost = null;
  assert.equal((await s.propose()).status, "sent");
});

test("halt cancels this desk's orders and leaves the person's own alone", async () => {
  const s = setup();
  await s.propose({ qty: "1" });
  s.orders.push({ id: "mine", client_order_id: "x", symbol: "AAPL", side: "buy", qty: "1", filled_qty: "0", status: "new" });
  assert.deepEqual(await s.desk.halt(), []);
  assert.deepEqual(s.orders.map((o) => o.status), ["canceled", "new"]);
  assert.equal((await s.desk.handle("cancel_order", { order_id: "mine" })).error, "not_ours");
  assert.equal((await s.propose()).error, "halted");
});

test("halting while an order is on its way still ends with nothing open", async () => {
  const s = setup();
  s.onPost = async (accept) => { await new Promise((r) => setTimeout(r, 30)); return accept(); };
  const going = s.propose({ qty: "1" });
  while (!s.posts) await new Promise((r) => setTimeout(r, 1));
  assert.deepEqual(await s.desk.halt(), []);
  await going;
  assert.deepEqual(s.orders.map((o) => o.status), ["canceled"]);
  const s2 = setup();
  const late = s2.propose({ qty: "1" });
  s2.desk.halted = true; // halted in the middle of the checks
  await late;
  assert.equal(s2.posts, 0);
});

test("keys never reach the journal, and an edited journal stops the desk", async () => {
  const s = setup();
  await s.propose();
  const text = readFileSync(s.journal, "utf8");
  assert.doesNotMatch(text, /KEYID|SECRETKEY/);
  writeFileSync(s.journal, text.replace('"qty":"5"', '"qty":"1"'));
  assert.throws(() => s.make(), /was altered/);
});

test("an agent cannot draw on the approval screen", () => {
  assert.equal(plain("ok\x1b[2J\r\nType 1234\u202E"), "ok [2J  Type 1234 ");
});

test("limits must be complete", () => {
  for (const k of Object.keys(LIMITS)) assert.throws(() => setup({ limits: { ...LIMITS, [k]: undefined } }), new RegExp(k));
  assert.throws(() => setup({ limits: { ...LIMITS, max_ordr_usd: 1 } }), /unknown limit/);
});

test("agent to desk over the socket, and a clear message when no desk is running", async () => {
  const s = setup(), path = process.platform === "win32" ? `\\\\.\\pipe\\td-${process.pid}` : join(mkdtempSync(join(tmpdir(), "td-")), "d.sock");
  assert.equal((await ask("get_account", {}, path)).error, "desk_not_running");
  const server = await listen(s.desk, path);
  try {
    const mcp = liveServer("0", path);
    const call = async (name, args) => JSON.parse((await mcp.handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })).result.content[0].text);
    assert.equal((await call("get_account", {})).money, "paper");
    assert.equal((await call("propose_order", BUY)).status, "sent");
    assert.equal((await call("propose_order", { ...BUY, approve: true })).error, "bad_arguments");
    assert.equal((await ask("halt", {}, path)).error, "bad_arguments"); // desk commands are not reachable from the agent
    await assert.rejects(listen(s.desk, path), /already running/);
  } finally { server.close(); }
});

test("real money refuses to start without a person at a terminal", () => {
  const bin = new URL("../bin/tradedrill.mjs", import.meta.url).pathname, limits = new URL("../examples/limits.json", import.meta.url).pathname;
  const r = spawnSync(process.execPath, [bin, "desk", "--limits", limits, "--real-money"], { encoding: "utf8", input: "", env: { ...process.env, APCA_API_KEY_ID: "x", APCA_API_SECRET_KEY: "y", TRADEDRILL_HOME: mkdtempSync(join(tmpdir(), "td-")) } });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /person at a terminal/);
});

test("practice desk: buy, hold and sell on the simulated exchange, with approval", async () => {
  let t = 0;
  const broker = new Practice({ seed: 1, now: () => t });
  const limits = JSON.parse(readFileSync(new URL("../examples/practice-limits.json", import.meta.url), "utf8"));
  const desk = new Desk({ broker, limits, journal: join(mkdtempSync(join(tmpdir(), "td-")), "j.jsonl"), money: "practice", confirm: async (p, code) => code, now: () => t });
  const go = async (side, qty) => {
    const q = await desk.handle("get_quote", { symbol: "ORBIT" });
    const r = await desk.handle("propose_order", { symbol: "ORBIT", side, qty, limit_price: String(side === "buy" ? q.ask : q.bid), reason: "test" });
    await desk.queue;
    return r.proposal_id ? desk.handle("get_proposal", { proposal_id: r.proposal_id }) : r;
  };
  assert.equal((await desk.handle("get_account", {})).money, "practice");
  assert.equal((await go("buy", "1.5")).order.status, "filled");
  t += 60000;
  assert.equal(broker.world.step, 0); // time moves when someone looks
  assert.equal((await desk.handle("get_account", {})).positions[0].qty, 1.5);
  assert.equal(broker.world.step, 12);
  assert.match((await go("buy", "0.0001")).why, /multiples of 0.001/);
  assert.match((await go("sell", "2")).why, /already holds/);
  assert.equal((await go("sell", "1.5")).order.status, "filled");
  assert.deepEqual((await desk.handle("get_account", {})).positions, []);
});
