import test from "node:test";
import assert from "node:assert/strict";
import { Book } from "../src/book.mjs";
import { rng } from "../src/rng.mjs";

const order = (id, side, price, qty, extra = {}) => ({ id, owner: id, side, price, qty, tif: "gtc", ...extra });

test("fills best price first, then oldest order first", () => {
  const b = new Book();
  b.submit(order("a", "sell", 101, 5)); b.submit(order("b", "sell", 100, 5)); b.submit(order("c", "sell", 100, 5));
  const r = b.submit(order("t", "buy", null, 12, { tif: "ioc" }));
  assert.deepEqual(r.fills.map((f) => [f.makerId, f.price, f.qty]), [["b", 100, 5], ["c", 100, 5], ["a", 101, 2]]);
  assert.equal(b.orders.get("a").remaining, 3);
});

test("ioc drops the rest, fok is all or nothing, post-only never takes", () => {
  const b = new Book();
  b.submit(order("a", "sell", 100, 5));
  assert.equal(b.submit(order("f", "buy", 100, 6, { tif: "fok" })).fills.length, 0);
  assert.equal(b.submit(order("p", "buy", 100, 1, { postOnly: true })).status, "rejected");
  const r = b.submit(order("i", "buy", 100, 6, { tif: "ioc" }));
  assert.equal(r.fills[0].qty, 5);
  assert.equal(b.orders.size, 0);
});

test("an owner never trades with itself", () => {
  const b = new Book();
  b.submit(order("a", "sell", 100, 5, { owner: "me" })); b.submit(order("b", "sell", 100, 5));
  assert.equal(b.submit(order("k", "buy", 100, 6, { owner: "me", tif: "fok" })).status, "cancelled");
  const r = b.submit(order("t", "buy", 100, 5, { owner: "me" }));
  assert.deepEqual([r.cancelled, r.fills.map((f) => f.makerId)], [["a"], ["b"]]);
});

test("matches a slow, obvious reference book over 20,000 random orders", () => {
  const d = rng("reference"), b = new Book();
  let ref = [], clock = 0; // flat list of resting orders
  for (let i = 0; i < 20000; i++) {
    if (d.next() < 0.3 && ref.length) {
      const x = d.pick(ref);
      assert.ok(b.cancel(x.id));
      ref = ref.filter((o) => o !== x);
      continue;
    }
    const side = d.next() < 0.5 ? "buy" : "sell", market = d.next() < 0.1;
    const o = { id: `o${i}`, owner: `u${d.int(1, 4)}`, side, price: market ? null : d.int(90, 110), qty: d.int(1, 20), tif: market ? "ioc" : d.pick(["gtc", "gtc", "ioc", "fok"]) };
    const ok = (m) => m.side !== side && (o.price == null || (side === "buy" ? m.price <= o.price : m.price >= o.price));
    const queue = ref.filter(ok).sort((x, y) => (side === "buy" ? x.price - y.price : y.price - x.price) || x.at - y.at);
    const fills = [];
    let left = o.qty;
    const canFill = queue.filter((m) => m.owner !== o.owner).reduce((s, m) => s + m.left, 0) >= o.qty;
    if (o.tif !== "fok" || canFill) for (const m of queue) {
      if (!left) break;
      if (m.owner === o.owner) { ref = ref.filter((x) => x !== m); continue; }
      const q = Math.min(left, m.left);
      left -= q; m.left -= q; fills.push([m.id, m.price, q]);
      if (!m.left) ref = ref.filter((x) => x !== m);
    }
    if (left && o.tif === "gtc") ref.push({ ...o, left, at: clock++ });
    assert.deepEqual(b.submit(o).fills.map((f) => [f.makerId, f.price, f.qty]), fills);
    assert.equal(b.orders.size, ref.length);
    const bid = b.best("buy"), ask = b.best("sell");
    assert.ok(bid == null || ask == null || bid < ask, "book is never crossed");
  }
});
