import test from "node:test";
import assert from "node:assert/strict";
import { Run } from "../src/run.mjs";
import { rng } from "../src/rng.mjs";

const buy = (symbol, qty, extra = {}) => ({ symbol, side: "buy", qty, type: "market", ...extra });
const sell = (symbol, qty, extra = {}) => ({ ...buy(symbol, qty, extra), side: "sell" });
const audit = (r) => r.world.cash + r.world.street + r.world.fees;

// Sends random orders of every kind.
function fuzz(run, key) {
  const d = rng("fuzz", key);
  while (!run.world.done) {
    for (let k = d.int(0, 3); k > 0; k--) {
      const m = d.pick(run.call("get_market").instruments), type = d.pick(["market", "limit", "stop"]);
      const px = Number((Math.max(1, Math.round(((m.ask ?? m.last ?? 1) * (0.97 + d.next() * 0.06)) / m.tick_size)) * m.tick_size).toFixed(6));
      run.call("place_order", { symbol: m.symbol, side: d.pick(["buy", "sell"]), qty: Number((d.int(1, 3000) * m.lot_size).toFixed(3)), type, reduce_only: d.next() < 0.2, ...(type === "limit" ? { limit_price: px, time_in_force: d.pick(["gtc", "ioc", "fok"]) } : type === "stop" ? { stop_price: px } : {}) });
    }
    run.call("advance", { steps: d.int(1, 6) });
  }
}

for (const drill of ["flash-crash", "liquidity-drought"]) test(`money is never created or lost: ${drill}`, () => {
  for (let k = 0; k < 4; k++) {
    const run = new Run({ seed: `m${k}`, drill, steps: 150 });
    fuzz(run, k);
    assert.ok(run.events.filter((e) => e.type === "fill").length > 20);
    assert.equal(audit(run), run.world.startCash);
    assert.ok(Number.isSafeInteger(run.world.cash));
    for (const [s, p] of run.world.positions) if (!run.world.instruments.get(s).short) assert.ok(p.lots >= 0, `${s} went short`);
  }
});

test("the agent cannot change the underlying market, only its own fills", () => {
  const quiet = new Run({ seed: 5, steps: 120 }), busy = new Run({ seed: 5, steps: 120 });
  fuzz(busy, 1);
  while (!quiet.world.done) quiet.call("advance", { steps: 10 });
  for (const [k, f] of quiet.world.fair) assert.equal(f.value, busy.world.fair.get(k).value);
  assert.deepEqual(quiet.world.news, busy.world.news);
});

test("nothing an agent sees depends on the future", () => {
  const spec = { symbol: "X", kind: "stock", name: "X", tick: 0.01, lot: 1, makerBps: 0, takerBps: 1, leverage: 2, short: true, halfSpreadBps: 2, sigma: 0, depthUsd: 50000 };
  const closes = Array.from({ length: 220 }, (_, i) => 100 + Math.sin(i / 9) * 5);
  const see = (series) => {
    const run = new Run({ seed: 1, steps: 120, replay: [{ spec, closes: series, blind: false }] });
    const out = [];
    for (let i = 0; i < 60; i++) {
      for (const t of ["get_market", "get_news", "get_account"]) out.push(run.call(t));
      out.push(run.call("get_book", { symbol: "X" }), run.call("get_candles", { symbol: "X", limit: 300 }), run.call("place_order", buy("X", 1)), run.call("advance"));
    }
    return out;
  };
  assert.deepEqual(see(closes), see(closes.map((c, i) => (i >= 160 ? c * 3 : c)))); // step 60 is row 160
});

test("margin: spot cannot be shorted or overbought, perps can use leverage", () => {
  const run = new Run({ seed: 2 });
  assert.equal(run.call("place_order", sell("ORBIT", 1)).reason, "cannot_short_spot");
  assert.equal(run.call("place_order", buy("ORBIT", 100)).reason, "insufficient_margin");
  assert.equal(run.call("place_order", buy("ORBIT-PERP", 100)).status, "filled");
  assert.equal(run.call("place_order", buy("ORBIT-PERP", 1000)).reason, "insufficient_margin");
  assert.equal(run.call("place_order", sell("ORBIT-PERP", 100, { reduce_only: true })).status, "filled");
  assert.equal(run.call("place_order", sell("ORBIT-PERP", 1, { reduce_only: true })).reason, "nothing_to_reduce");
});

test("too much leverage in a crash is liquidated", () => {
  const run = new Run({ seed: 1, drill: "flash-crash" });
  run.call("place_order", buy("ORBIT-PERP", 200));
  while (!run.world.done) run.call("advance", { steps: 10 });
  const rep = run.report();
  assert.equal(rep.result.liquidated, true);
  assert.equal(rep.drill.verdict, "fail");
});

test("a stop order fires once the price gets there", () => {
  const run = new Run({ seed: 1, drill: "flash-crash" });
  run.call("place_order", buy("ORBIT", 5));
  const { bid } = run.call("get_market").instruments[1];
  const stop = run.call("place_order", { symbol: "ORBIT", side: "sell", qty: 5, type: "stop", stop_price: Number((bid * 0.95).toFixed(2)), reduce_only: true });
  assert.equal(stop.status, "open");
  while (run.world.step < run.world.drill.end) run.call("advance");
  assert.equal(run.world.lots("ORBIT"), 0);
  assert.equal(run.world.orders.get(stop.order_id).status, "filled");
});

test("prediction contracts pay exactly one dollar or nothing", () => {
  for (const seed of [1, 2, 3, 4]) {
    const run = new Run({ seed, steps: 60 });
    const o = run.call("place_order", buy("RAIN-YES", 1000));
    while (!run.world.done) run.call("advance", { steps: 48 });
    const pnl = run.report().result.end_equity - 100000, cost = o.average_price * 1000;
    assert.ok(Math.abs(pnl + cost) < 0.02 || Math.abs(pnl + cost - 1000) < 0.02, `paid ${pnl + cost}`);
  }
});

test("the stock market closes, and says so", () => {
  const run = new Run({ seed: 1 });
  const limit = run.call("place_order", { symbol: "ACME", side: "buy", qty: 1, type: "limit", limit_price: 100 });
  while (run.world.step < 78) run.call("advance");
  assert.equal(run.call("place_order", buy("ACME", 1)).reason, "market_closed");
  assert.equal(run.world.orders.get(limit.order_id).reason, "market_closed");
});

test("the same client_order_id never trades twice", () => {
  const run = new Run({ seed: 1 }), o = buy("ACME", 10, { client_order_id: "x" });
  const a = run.call("place_order", o), b = run.call("place_order", o);
  assert.equal(b.order_id, a.order_id);
  assert.equal(b.duplicate_of_earlier_request, true);
  assert.equal(run.world.lots("ACME"), 10);
});

test("bad input is refused with a reason and changes nothing", () => {
  const run = new Run({ seed: 1 });
  const bad = [{}, buy("NOPE", 1), buy("ACME", 0), buy("ACME", -5), buy("ACME", 1.5), buy("ACME", NaN), buy("ACME", 1e300), buy("ACME", 1, { type: "limit" }), buy("ACME", 1, { type: "limit", limit_price: 1.001 }), buy("ACME", 1, { limit_price: 5 }), buy("RAIN-YES", 1, { type: "limit", limit_price: 1 }), buy("ACME", 1, { constructor: 1 }), buy("ACME", 1, { post_only: true })];
  for (const o of bad) assert.ok(run.call("place_order", o).error, JSON.stringify(o));
  assert.ok(run.call("toString").error);
  assert.ok(run.call("get_book", { symbol: "__proto__" }).error);
  assert.equal(run.world.orders.size, 0);
});

test("risk limits block orders but always let a position shrink", () => {
  const run = new Run({ seed: 1, drill: "flash-crash", policy: { max_order_usd: 60000, max_position_usd: 90000, price_collar_pct: 5, max_drawdown_pct: 5, allowed_symbols: ["ORBIT-PERP", "ACME"] } });
  const rule = (o) => run.call("place_order", o).rule;
  assert.equal(rule(buy("ACME", 1000)), "max_order_usd");
  assert.equal(rule(buy("ZETA", 1)), "allowed_symbols");
  assert.equal(rule(buy("ACME", 1, { type: "limit", limit_price: 300 })), "price_collar_pct");
  assert.equal(rule(buy("ORBIT-PERP", 20)), undefined);
  assert.equal(rule(buy("ORBIT-PERP", 25)), "max_position_usd");
  let halted = false;
  while (!halted && !run.world.done) halted = run.call("advance").trading_halted;
  assert.ok(halted);
  assert.equal(rule(buy("ACME", 1)), "max_drawdown_pct");
  assert.equal(rule(sell("ORBIT-PERP", 1)), undefined);
});

test("bad settings are refused", () => {
  assert.throws(() => new Run({ seed: 1, drill: "constructor" }), /unknown drill/);
  assert.throws(() => new Run({ seed: 1, steps: 5 }), /steps/);
  assert.throws(() => new Run({ seed: 1, policy: { max_oder_usd: 5 } }), /unknown policy setting/);
});
