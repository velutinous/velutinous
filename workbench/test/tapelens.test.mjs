import test from "node:test";
import assert from "node:assert/strict";
import { footprint, levelsOf, parseTrades, profile, report, sampleTrades, stability, timeProfile } from "../tapelens/engine.mjs";

test("reads common column names, time formats and sides", () => {
  const { trades, inferred } = parseTrades('Timestamp,Price,Qty,Side\n1767600000,100,1,buy\n1767600001000,101,2,"S"\n2026-01-05T08:00:02Z,102,3,sell\n');
  assert.equal(inferred, 0);
  assert.deepEqual(trades.map((t) => t.side), [1, -1, -1]);
  assert.deepEqual(trades.map((t) => t.time - trades[0].time), [0, 1000, 2000]);
  const maker = parseTrades("time,price,qty,is_buyer_maker\n1,5,1,true\n2,5,1,false").trades;
  assert.deepEqual(maker.map((t) => t.side), [-1, 1]);
});
test("works out missing sides from the price move, and says how many", () => {
  const r = parseTrades("time,price,size\n1,10,1\n2,11,1\n3,11,1\n4,10,1\n5,10,1");
  assert.deepEqual(r.trades.map((t) => t.side), [1, 1, 1, -1, -1]);
  assert.equal(r.inferred, 5);
});
test("names the line that is wrong", () => {
  assert.throws(() => parseTrades("time,price,size\n1,10,1\n2,,1"), /Line 3: the price/);
  assert.throws(() => parseTrades("time,price,size\nsoon,10,1"), /Line 2: the time/);
  assert.throws(() => parseTrades("a,b\n1,2"), /No time column/);
  assert.throws(() => parseTrades("time,price,size\n"), /no trades/);
});
test("value area grows towards the busier side until it holds 70%", () => {
  const l = levelsOf(new Map([[1, 5], [2, 10], [3, 40], [4, 25], [5, 15], [6, 5]]));
  assert.deepEqual([l.poc, l.val, l.vah, l.held], [3, 3, 5, 80]);
  const gap = levelsOf(new Map([[1, 50], [9, 50]]));
  assert.deepEqual([gap.val, gap.vah], [1, 9]);
  assert.deepEqual([levelsOf(new Map([[4, 1]])).vah], [4]);
});
const at = (time, price, size, side) => ({ time, price, size, side });
test("footprint compares buyers with the sellers one price below", () => {
  const t = [];
  for (let p = 10; p <= 13; p++) { t.push(at(1, p, 2, -1)); t.push(at(1, p, 9, 1)); }
  const [b] = footprint(t, { tick: 1, barMs: 1000 });
  assert.equal(b.delta, 28);
  assert.equal(b.cells.get(10).imbalance, 0); // nothing below to compare with
  assert.deepEqual(b.stacks, [{ side: 1, from: 11, to: 13 }]);
});
test("totals agree across every view", () => {
  const t = sampleTrades({ count: 3000 }), sum = t.reduce((s, x) => s + x.size, 0);
  const vp = profile(t, { tick: 0.05 }), bars = footprint(t, { tick: 0.05, barMs: 9e5 });
  assert.equal(vp.rows.reduce((s, r) => s + r.buy + r.sell, 0), sum);
  assert.equal(bars.reduce((s, b) => s + b.volume, 0), sum);
  assert.equal(bars.at(-1).cumulative, t.reduce((s, x) => s + x.side * x.size, 0));
  assert.ok(vp.held >= 0.7 * sum);
});
test("time profile counts each period once per level", () => {
  const h = 30 * 60e3;
  const r = timeProfile([at(0, 10, 1, 1), at(5, 12, 1, 1), at(h, 11, 99, 1), at(h + 1, 11, 1, 1), at(2 * h, 20, 1, 1)], { tick: 1 });
  assert.equal(r.poc, 11);
  assert.deepEqual(r.touched.get(11), [0, 1]);
  assert.deepEqual(r.openingRange, { low: 10, high: 12 });
});
test("a one-price spike is firm, and two equal peaks are not", () => {
  const even = (f) => Array.from({ length: 2400 }, (_, i) => f(i));
  const spike = stability(even((i) => at(i, i % 2 ? 50 : 40 + (i % 21), 1, 1)), { tick: 1 });
  assert.equal(spike.poc.verdict, "firm");
  const twin = stability(even((i) => at(i, Math.floor(i / 100) % 2 ? 40 : 60, 1, 1)), { tick: 1 });
  assert.notEqual(twin.poc.verdict, "firm");
  assert.ok(twin.poc.low === 40 && twin.poc.high === 60);
});
test("reports repeat exactly and cope with tiny inputs", () => {
  const t = sampleTrades({ shape: "double", count: 2000 });
  assert.deepEqual(report(t), report(t));
  assert.equal(report([at(1, 5, 1, 1)]).levels.pointOfControl.price, 5);
  assert.throws(() => report(t, { tick: 0 }), /above zero/);
  assert.throws(() => report(t, { tick: 1e-7 }), /too small/);
});
