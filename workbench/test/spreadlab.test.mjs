import test from "node:test";
import assert from "node:assert/strict";
import { Book, compare, rng, simulate, strategies, sweep } from "../spreadlab/engine.mjs";

test("fills the best price first, then whoever queued first", () => {
  const b = new Book();
  const first = b.rest(-1, 101, 2, "a");
  const second = b.rest(-1, 101, 2, "b");
  b.rest(-1, 102, 5, "c");
  assert.equal(b.ahead(second), 2);
  const { fills, left } = b.take(1, 5);
  assert.deepEqual(fills.map((f) => [f.maker, f.price, f.size]), [["a", 101, 2], ["b", 101, 2], ["c", 102, 1]]);
  assert.equal(left, 0);
  assert.equal(b.ahead(first), null);
});
test("respects limits, refuses crossing orders and cancels cleanly", () => {
  const b = new Book();
  const id = b.rest(-1, 101, 2, "a");
  assert.equal(b.rest(1, 101, 1, "b"), null);
  assert.equal(b.take(1, 5, 100).left, 5);
  assert.equal(b.cancel(id), true);
  assert.equal(b.cancel(id), false);
  assert.equal(b.best(-1), null);
});
test("random order flow never crosses the book or loses size", () => {
  const b = new Book(), r = rng("fuzz"), live = [];
  let added = 0, gone = 0;
  for (let i = 0; i < 5000; i++) {
    const side = r() < 0.5 ? 1 : -1, size = 1 + Math.floor(r() * 5), what = r();
    if (what < 0.55) { const id = b.rest(side, 100 + Math.floor(r() * 21) - 10, size, "x"); if (id) { live.push(id); added += size; } }
    else if (what < 0.75 && live.length) { const id = live[Math.floor(r() * live.length)], o = b.orders.get(id); if (o) { gone += o.size; b.cancel(id); } }
    else gone += b.take(side, size).fills.reduce((s, f) => s + f.size, 0);
    const bid = b.best(1), ask = b.best(-1);
    assert.ok(bid === null || ask === null || bid < ask);
  }
  assert.equal([...b.orders.values()].reduce((s, o) => s + o.size, 0), added - gone);
});
test("profit splits exactly into fills, holding and fees", () => {
  for (const name of Object.keys(strategies)) for (const seed of ["a", "b"]) {
    const r = simulate(name, { seed, makerFee: 0.1 });
    assert.ok(Math.abs(r.total - (r.atFill + r.holding - r.fees)) < 1e-6, name);
    assert.ok(r.fills.length > 0, name);
    assert.ok(r.path.every((p) => Math.abs(p.position) <= 20), name);
  }
});
test("every strategy faces the same values, and results repeat", () => {
  assert.deepEqual(simulate("fixed").fairs, simulate("avellaneda").fairs);
  assert.equal(simulate("lean").total, simulate("lean").total);
  assert.notEqual(simulate("lean").total, simulate("lean", { seed: "other" }).total);
});
test("better-informed traders cost the maker money", () => {
  const [calm, toxic] = sweep(["fixed"], {}, { points: [0, 0.5], sessions: 12 });
  assert.ok(toxic.rows[0].mean < calm.rows[0].mean);
});
test("informed traders only take the maker's bad prices", () => {
  const r = simulate("fixed", { informed: 0.5 });
  const bad = r.fills.filter((f) => f.kind === "informed");
  assert.ok(bad.length && bad.every((f) => f.edge < 0));
});
test("a custom strategy works, and never sees fair value", () => {
  const seen = new Set();
  simulate((s) => { Object.keys(s).forEach((k) => seen.add(k)); return { bid: s.mid - 2, ask: s.mid + 2 }; }, { steps: 60 });
  assert.ok(!seen.has("fair"));
  assert.equal(simulate(() => null, { steps: 60 }).fills.length, 0);
});
test("comparison reports ranges, and bad settings are refused", () => {
  const r = compare(["fixed", "guarded"], { informed: 0.3 }, 10);
  for (const x of r.rows) assert.ok(x.total.low <= x.total.mean && x.total.mean <= x.total.high);
  assert.throws(() => simulate("fixed", { informed: 2 }), /informed/);
  assert.throws(() => simulate("fixed", { steps: 60.5 }), /whole/);
  assert.throws(() => simulate("nope"), /Unknown strategy/);
  assert.throws(() => compare(["fixed"], {}, 1), /sessions/);
});
