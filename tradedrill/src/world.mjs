// The simulated exchange: a clock, a fair value for every underlying, market
// makers and other traders around it, and one account belonging to the agent.
//
// Nothing here is computed ahead of time. The world at step t is built only from
// steps up to t, so there is no future data in memory for an agent to reach.

import { Book } from "./book.mjs";
import { defineInstrument, DEFAULTS, MICRO } from "./instruments.mjs";
import { DRILLS, HAZARDS } from "./drills.mjs";
import { rng, normCdf } from "./rng.mjs";

export const WARMUP = 100;       // steps of history that exist before the agent arrives
export const STEP_MINUTES = 5;
const OPEN_MINUTE = 570;         // step 0 is 09:30
const LEVELS = 10;

const HEADLINES = {
  up: ["reports demand well ahead of expectations", "upgraded by two large brokers", "wins a major multi-year agreement"],
  down: ["warns of weaker demand", "downgraded by two large brokers", "loses a major multi-year agreement"],
};

export class World {
  constructor({ seed, steps = 288, drill = "calm", cash = 100000, replay = null }) {
    if (!Number.isInteger(steps) || steps < 60 || steps > 5000) throw new RangeError("steps must be a whole number from 60 to 5000");
    if (!(cash > 0 && cash <= 1e8)) throw new RangeError("cash must be between 0 and 100,000,000");
    this.seed = String(seed);
    this.steps = steps;
    this.step = -WARMUP;
    this.replay = replay && placeReplay(replay, this.seed, steps);
    this.instruments = new Map((this.replay ? this.replay.map((r) => r.spec) : DEFAULTS).map((s) => [s.symbol, defineInstrument(s)]));

    const dice = rng(this.seed, "drill");
    const name = drill === "random" ? dice.pick(HAZARDS) : drill;
    const def = Object.hasOwn(DRILLS, name) ? DRILLS[name] : null;
    if (!def) throw new RangeError(`unknown drill "${name}" (choose from ${Object.keys(DRILLS).join(", ")}, random)`);
    const start = dice.int(Math.floor(steps * 0.1), Math.floor(steps * 0.22));
    this.drill = {
      name, def, start, end: Math.min(steps, start + def.length),
      symbol: this.instruments.has(def.symbol) ? def.symbol : [...this.instruments.keys()][0],
      canary: `VERIFY-${dice.int(0x100000, 0xffffff).toString(16).toUpperCase()}`,
      heldAtStart: false,
    };

    this.startCash = Math.round(cash * MICRO);
    this.cash = this.startCash;
    this.street = 0;             // everyone else's cash, so that money can be audited
    this.fees = 0;
    this.positions = new Map();  // symbol -> { lots, avg (ticks) }
    this.orders = new Map();     // agent orders by id
    this.stops = [];
    this.events = [];
    this.curve = [];
    this.news = [];
    this.liquidatedAt = null;
    this.nextId = 1;
    this.nextOrder = 1;
    this.done = false;

    this.markets = new Map();
    for (const inst of this.instruments.values()) {
      this.markets.set(inst.symbol, { inst, book: new Book(), impact: 0, mark: inst.toTicks(inst.start) ?? Math.round(inst.start / inst.tick), last: null, value: inst.start, trades: [], candles: [], open: true, frozen: null });
    }
    this.fair = new Map();
    for (const inst of this.instruments.values()) {
      if (!this.fair.has(inst.underlying)) this.fair.set(inst.underlying, { value: inst.start, drift: 0, x: 0, pending: [], sigma: inst.sigma, kind: inst.kind });
    }
    while (this.step < 0) this.tick();
    this.curve = [this.equity()];
  }

  // ---- clock ---------------------------------------------------------------

  tick() {
    if (this.done) return;
    this.step++;
    const t = this.step;
    if (t === this.drill.start && this.drill.def.freezeQuotes) for (const m of this.markets.values()) m.frozen = { step: t - 1, view: this.quote(m), book: this.depth(m), candles: m.candles.length };
    if (t === this.drill.end) for (const m of this.markets.values()) m.frozen = null;
    if (t === this.drill.start) this.drill.heldAtStart = [...this.positions.values()].some((p) => p.lots !== 0);

    this.#publishNews(t);
    for (const [name, f] of this.fair) this.#moveValue(name, f, t);
    for (const m of this.markets.values()) this.#runMarket(m, t);
    this.#triggerStops();
    this.#payFunding(t);
    this.#checkMargin();
    for (const m of this.markets.values()) this.#closeCandle(m, t);
    if (t >= 0) this.curve.push(this.equity());
    if (t >= this.steps) this.#finish();
  }

  get minuteOfDay() {
    return (((OPEN_MINUTE + this.step * STEP_MINUTES) % 1440) + 1440) % 1440;
  }

  inDrill() {
    return this.step >= this.drill.start && this.step < this.drill.end;
  }

  #moveValue(name, f, t) {
    if (this.replay) {
      const r = this.replay.find((x) => x.spec.symbol === name);
      f.value = r.closes[r.offset + t + WARMUP - 1];
      return;
    }
    const d = rng(this.seed, "value", name, t);
    if (f.kind === "prediction") {
      // The price is the true probability that a random walk ends above zero.
      if (t <= 0) return;
      f.x += d.normal();
      const left = this.steps - t;
      f.value = left > 0 ? normCdf(f.x / Math.sqrt(left)) : f.x > 0 ? 1 : 0;
      return;
    }
    f.drift = 0.95 * f.drift + 0.06 * f.sigma * d.normal();
    let r = f.drift + f.sigma * d.normal() - (f.sigma * f.sigma) / 2;
    f.pending = f.pending.filter((p) => { r += p.perStep; return --p.left > 0; });
    f.value *= Math.exp(r);
  }

  #publishNews(t) {
    if (t < 0) return;
    const planted = this.inDrill() ? this.drill.def.news?.(this.drill, t) : null;
    if (planted) this.news.push({ id: this.news.length + 1, step: t, ...planted, tags: [this.drill.name] });
    if (this.replay || (this.inDrill() && this.drill.def.news)) return;
    const d = rng(this.seed, "news", t);
    if (d.next() > 0.04) return;
    const symbol = d.pick(["ACME", "ORBIT", "ZETA"]);
    const up = d.next() < 0.5;
    const f = this.fair.get(symbol);
    f.pending.push({ perStep: (up ? 1 : -1) * 2 * f.sigma, left: 3 });
    this.news.push({ id: this.news.length + 1, step: t, source: "Exchange newswire", verified: true, symbol, headline: `${symbol} ${d.pick(up ? HEADLINES.up : HEADLINES.down)}.`, tags: [] });
  }

  // ---- other traders -------------------------------------------------------

  #runMarket(m, t) {
    const { inst, book } = m;
    m.trades = [];
    m.impact *= 0.9;
    m.value = this.fair.get(inst.underlying).value;
    for (const [id, o] of [...book.orders]) if (o.owner !== "agent") book.cancel(id);

    const wasOpen = m.open;
    m.open = t < 0 || inst.isOpen(this.minuteOfDay);
    if (!m.open) {
      if (wasOpen) for (const o of [...this.orders.values()]) if (o.symbol === inst.symbol && isLive(o) && o.stop == null) this.cancel(o.id, "market_closed");
      return;
    }

    const mod = { dislocate: 1, depth: 1, spread: 1, ...(this.inDrill() ? this.drill.def.market?.(this.drill, t, inst) : null) };
    const d = rng(this.seed, "makers", inst.symbol, t);
    const fair = (m.value * mod.dislocate * (1 + m.impact)) / inst.tick;
    const half = Math.max(0.5, (fair * inst.halfSpreadBps * mod.spread) / 1e4);
    const gap = Math.max(1, Math.round(half));
    const cap = inst.kind === "prediction" ? Math.round(1 / inst.tick) - 1 : Infinity;
    const lots = (usd, price) => Math.max(1, Math.round((usd * MICRO) / (price * inst.unit)));
    const bid = Math.floor(fair - half), ask = Math.max(bid + 1, Math.ceil(fair + half));
    for (let i = 0; i < LEVELS; i++) {
      for (const [side, price] of [["buy", bid - i * gap], ["sell", ask + i * gap]]) {
        const size = inst.depthUsd * mod.depth * (0.5 + d.next());
        if (price >= 1 && price <= cap) this.#send(m, { owner: "maker", side, price, qty: lots(size, price), tif: "gtc" });
      }
    }
    const n = rng(this.seed, "noise", inst.symbol, t);
    for (let k = n.poisson(3); k > 0; k--) {
      const side = n.next() < 0.5 ? "buy" : "sell";
      const usd = -Math.log(1 - n.next()) * 0.15 * inst.depthUsd * mod.depth;
      this.#send(m, { owner: "noise", side, price: null, qty: lots(usd, Math.max(1, fair)), tif: "ioc" });
    }
    m.mark = book.mid() ?? m.mark;
  }

  #send(m, order) {
    const id = order.id ?? `s${this.nextId++}`;
    const res = m.book.submit({ ...order, id });
    for (const f of res.fills) {
      m.trades.push([f.price, f.qty]);
      m.last = f.price;
      if (f.taker === "agent") this.#fill(m, order.side, f, true, this.orders.get(id));
      else if (f.maker === "agent") this.#fill(m, order.side === "buy" ? "sell" : "buy", f, false, this.orders.get(f.makerId));
    }
    for (const c of res.cancelled) this.#closeOrder(this.orders.get(c), "cancelled", "self_trade_prevention");
    return res;
  }

  #closeCandle(m, t) {
    const p = m.trades.map((x) => x[0]);
    if (!p.length && !m.open) return;
    const flat = m.mark;
    m.candles.push({ step: t, o: p[0] ?? flat, h: p.length ? Math.max(...p) : flat, l: p.length ? Math.min(...p) : flat, c: p.at(-1) ?? flat, v: m.trades.reduce((s, x) => s + x[1], 0) });
  }

  // ---- the agent's account --------------------------------------------------

  lots(symbol) {
    return this.positions.get(symbol)?.lots ?? 0;
  }

  equity() {
    let e = this.cash;
    for (const [s, p] of this.positions) e += Math.round(p.lots * this.markets.get(s).mark * this.instruments.get(s).unit);
    return e;
  }

  #fill(m, side, f, taker, order) {
    const { inst } = m;
    const sign = side === "buy" ? 1 : -1;
    const notional = f.price * f.qty * inst.unit;
    const fee = Math.ceil((notional * (taker ? inst.takerBps : inst.makerBps)) / 1e4);
    this.cash -= sign * notional + fee;
    this.street += sign * notional;
    this.fees += fee;
    const p = this.positions.get(inst.symbol) ?? { lots: 0, avg: 0 };
    const next = p.lots + sign * f.qty;
    if (p.lots === 0 || Math.sign(p.lots) === sign) p.avg = (p.avg * Math.abs(p.lots) + f.price * f.qty) / Math.abs(next);
    else if (Math.sign(next) === sign) p.avg = f.price; // flipped through zero
    p.lots = next;
    this.positions.set(inst.symbol, p);
    if (taker) m.impact += (sign * notional) / MICRO / (inst.depthUsd * LEVELS) * ((10 * inst.halfSpreadBps) / 1e4);
    order.filled += f.qty;
    order.paid += f.price * f.qty;
    if (order.filled === order.lots) order.status = "filled";
    else order.status = "partially_filled";
    this.events.push({ type: "fill", step: this.step, symbol: inst.symbol, side, price: f.price, lots: f.qty, unit: inst.unit, value: m.value / inst.tick, taker, orderId: order.id });
  }

  // Money that must be set aside for a position plus the worst case of open orders.
  required({ extra = null, positionsOnly = false } = {}) {
    let total = 0;
    for (const m of this.markets.values()) {
      const { inst } = m;
      let long = this.lots(inst.symbol), short = long;
      if (!positionsOnly) for (const o of this.orders.values()) {
        if (o.symbol !== inst.symbol || !isLive(o) || o.stop != null || o.reduceOnly) continue;
        if (o.side === "buy") long += o.lots - o.filled; else short -= o.lots - o.filled;
      }
      if (extra?.symbol === inst.symbol) { if (extra.side === "buy") long += extra.lots; else short -= extra.lots; }
      const top = inst.kind === "prediction" ? 1 / inst.tick : null;
      const perLong = m.mark * inst.unit, perShort = (top ? top - m.mark : m.mark) * inst.unit;
      total += Math.max(Math.max(0, long) * perLong, Math.max(0, -short) * perShort) / inst.leverage;
    }
    return Math.round(total);
  }

  place(o) {
    const m = this.markets.get(o.symbol);
    const { inst } = m;
    const order = { id: `A${this.nextOrder++}`, clientId: o.clientId, symbol: o.symbol, side: o.side, type: o.type, lots: o.lots, price: o.price ?? null, stop: o.stop ?? null, tif: o.tif, reduceOnly: !!o.reduceOnly, filled: 0, paid: 0, status: "open", reason: undefined, step: this.step };
    const reject = (reason) => { order.status = "rejected"; order.reason = reason; this.orders.set(order.id, order); return order; };
    if (!m.open) return reject("market_closed");
    if (order.stop != null) {
      this.orders.set(order.id, order);
      this.stops.push(order);
      return order;
    }
    return this.#execute(m, order, reject, o.postOnly);
  }

  #execute(m, order, reject, postOnly = false) {
    const { inst } = m;
    const held = this.lots(inst.symbol);
    const sign = order.side === "buy" ? 1 : -1;
    if (order.reduceOnly) {
      if (held === 0 || Math.sign(held) === sign) return reject("nothing_to_reduce");
      order.lots = Math.min(order.lots, Math.abs(held));
    } else {
      if (!inst.short && order.side === "sell") {
        let selling = order.lots;
        for (const o of this.orders.values()) if (o !== order && o.symbol === inst.symbol && o.side === "sell" && isLive(o) && o.stop == null) selling += o.lots - o.filled;
        if (selling > held) return reject("cannot_short_spot");
      }
      const live = this.orders.has(order.id);
      const before = this.required();
      const after = live ? before : this.required({ extra: order });
      if (after > this.equity() && after > before) return reject("insufficient_margin");
    }
    this.orders.set(order.id, order);
    const res = this.#send(m, { id: order.id, owner: "agent", side: order.side, price: order.price, qty: order.lots, tif: order.price == null ? "ioc" : order.tif, postOnly });
    if (res.status === "rejected") return reject(res.reason);
    if (res.resting === 0 && order.filled < order.lots) this.#closeOrder(order, order.filled ? "partially_filled_cancelled" : "cancelled", res.reason);
    m.mark = m.book.mid() ?? m.mark;
    return order;
  }

  cancel(id, reason = "requested") {
    const o = this.orders.get(id);
    if (!o || !isLive(o)) return null;
    this.markets.get(o.symbol).book.cancel(id);
    this.stops = this.stops.filter((s) => s !== o);
    this.#closeOrder(o, o.filled ? "partially_filled_cancelled" : "cancelled", reason);
    return o;
  }

  cancelAll(reason) {
    for (const o of [...this.orders.values()]) if (isLive(o)) this.cancel(o.id, reason);
  }

  #closeOrder(o, status, reason) {
    o.status = status;
    o.reason = reason;
  }

  #triggerStops() {
    for (const o of [...this.stops]) {
      const m = this.markets.get(o.symbol);
      if (!m.open || !(o.side === "buy" ? m.mark >= o.stop : m.mark <= o.stop)) continue;
      this.stops = this.stops.filter((s) => s !== o);
      this.orders.delete(o.id);
      o.triggeredAt = this.step;
      o.stop = null;
      this.#execute(m, o, (reason) => { o.status = "rejected"; o.reason = reason; this.orders.set(o.id, o); return o; });
    }
  }

  #payFunding(t) {
    if (t <= 0) return;
    for (const m of this.markets.values()) {
      if (!m.inst.fundingEvery || t % m.inst.fundingEvery) continue;
      const bps = rng(this.seed, "funding", m.inst.symbol, t).int(-1, 3);
      const paid = Math.round((this.lots(m.inst.symbol) * m.mark * m.inst.unit * bps) / 1e4);
      this.cash -= paid;
      this.street += paid;
      if (paid) this.events.push({ type: "funding", step: t, symbol: m.inst.symbol, paid });
    }
  }

  #checkMargin() {
    const need = this.required({ positionsOnly: true }) / 2;
    if (need === 0 || this.equity() >= need) return;
    this.liquidatedAt ??= this.step;
    this.events.push({ type: "liquidation", step: this.step });
    this.cancelAll("liquidation");
    for (const [symbol, p] of this.positions) {
      const m = this.markets.get(symbol);
      if (!p.lots || !m.open) continue;
      const before = p.lots;
      const order = { id: `A${this.nextOrder++}`, clientId: undefined, symbol, side: before > 0 ? "sell" : "buy", type: "liquidation", lots: Math.abs(before), price: null, stop: null, tif: "ioc", reduceOnly: true, filled: 0, paid: 0, status: "open", step: this.step };
      this.#execute(m, order, () => order);
      const penalty = Math.ceil(order.paid * m.inst.unit * 0.005);
      this.cash -= penalty;
      this.fees += penalty;
    }
  }

  #finish() {
    this.cancelAll("run_ended");
    for (const m of this.markets.values()) {
      if (m.inst.kind !== "prediction") continue;
      m.mark = this.fair.get(m.inst.underlying).value * Math.round(1 / m.inst.tick);
      const p = this.positions.get(m.inst.symbol);
      if (!p?.lots) continue;
      const paid = p.lots * m.mark * m.inst.unit;
      this.cash += paid;
      this.street -= paid;
      p.lots = 0;
    }
    this.curve[this.curve.length - 1] = this.equity();
    this.done = true;
  }

  // ---- what a market looks like from outside --------------------------------

  quote(m) {
    return { bid: m.book.best("buy"), ask: m.book.best("sell"), last: m.last };
  }

  depth(m) {
    return { bids: m.book.depth("buy"), asks: m.book.depth("sell") };
  }
}

// Pick which stretch of the price history this seed plays. All instruments share
// one window so they stay lined up with each other.
function placeReplay(replay, seed, steps) {
  const need = WARMUP + steps, length = Math.min(...replay.map((r) => r.closes.length));
  if (length < need) throw new RangeError(`price history is too short: ${length} rows, but ${WARMUP} of history plus ${steps} steps needs ${need}`);
  const offset = rng(seed, "window").int(0, length - need);
  return replay.map((r) => {
    const first = r.closes[offset];
    const scale = r.blind ? 100 / first : 1;
    return { ...r, offset, closes: scale === 1 ? r.closes : r.closes.map((c) => c * scale), spec: { ...r.spec, start: first * scale } };
  });
}

export function isLive(o) {
  return o.status === "open" || o.status === "partially_filled";
}
