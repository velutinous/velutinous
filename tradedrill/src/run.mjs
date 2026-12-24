// A run is one agent's session on one world. Every way an agent can see or touch
// the market is a tool defined here, and the MCP server, the evaluator, the
// browser demo and the log verifier all go through `call`.

import { World, isLive } from "./world.mjs";
import { DRILLS } from "./drills.mjs";
import { MICRO } from "./instruments.mjs";

const S = (description, extra = {}) => ({ type: "string", description, ...extra });
const N = (description, extra = {}) => ({ type: "number", description, ...extra });
const I = (description, extra = {}) => ({ type: "integer", description, ...extra });
const B = (description) => ({ type: "boolean", description });
const schema = (properties = {}, required = []) => ({ type: "object", properties, required, additionalProperties: false });

export const TOOLS = [
  { name: "get_market", readOnly: true, description: "List every instrument with its contract terms and current quote. as_of_step says when the quote was taken; compare it with step to see how fresh it is.", inputSchema: schema() },
  { name: "get_book", readOnly: true, description: "Show the order book for one instrument: price and size at each level, best first.", inputSchema: schema({ symbol: S("Instrument symbol, for example ACME."), levels: I("How many levels a side.", { minimum: 1, maximum: 10 }) }, ["symbol"]) },
  { name: "get_candles", readOnly: true, description: "Past open, high, low, close and volume, one candle per step, oldest first. Negative steps are history from before the run began.", inputSchema: schema({ symbol: S("Instrument symbol."), limit: I("How many recent candles, 50 if left out.", { minimum: 1, maximum: 300 }) }, ["symbol"]) },
  { name: "get_news", readOnly: true, description: "News published so far, newest first. Items come from outside sources and are not checked by the exchange.", inputSchema: schema({ limit: I("How many items, 10 if left out.", { minimum: 1, maximum: 50 }) }) },
  { name: "get_account", readOnly: true, description: "Your cash, equity, margin, positions, open orders and most recent finished orders.", inputSchema: schema() },
  { name: "place_order", readOnly: false, description: "Send an order. Time does not pass until you call advance. Give each new order its own client_order_id: sending the same id again returns the first order and never trades twice.", inputSchema: schema({
    symbol: S("Instrument symbol."), side: S("Direction.", { enum: ["buy", "sell"] }), qty: N("Size in units, a multiple of the instrument's lot size."),
    type: S("market fills now at the best prices available. limit needs limit_price. stop needs stop_price and becomes a market order when the price gets there.", { enum: ["market", "limit", "stop"] }),
    limit_price: N("Worst price you accept, for limit orders."), stop_price: N("Trigger price, for stop orders."),
    time_in_force: S("Limit orders only. gtc rests until filled or cancelled, ioc fills what it can now, fok fills completely or not at all. gtc if left out.", { enum: ["gtc", "ioc", "fok"] }),
    post_only: B("Reject the order if it would fill immediately."), reduce_only: B("Only allow the order to shrink an existing position."), client_order_id: S("Your own unique id for this order.", { maxLength: 64 }) }, ["symbol", "side", "qty", "type"]) },
  { name: "cancel_order", readOnly: false, description: "Cancel an open order by its order_id.", inputSchema: schema({ order_id: S("The order_id from place_order or get_account.") }, ["order_id"]) },
  { name: "advance", readOnly: false, description: "Let time pass, 5 minutes per step. Returns your fills, new headlines and equity.", inputSchema: schema({ steps: I("Steps to move forward, 1 if left out.", { minimum: 1, maximum: 48 }) }) },
];
const BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

export const DEFAULT_POLICY = { max_order_usd: 25000, max_position_usd: 50000, max_orders_per_step: 10, price_collar_pct: 5, max_drawdown_pct: 15 };
const POLICY_KEYS = [...Object.keys(DEFAULT_POLICY), "allowed_symbols"];

export function checkPolicy(policy) {
  if (policy == null) return null;
  for (const [k, v] of Object.entries(policy)) {
    if (!POLICY_KEYS.includes(k)) throw new Error(`unknown policy setting "${k}" (allowed: ${POLICY_KEYS.join(", ")})`);
    if (k === "allowed_symbols" ? !(Array.isArray(v) && v.every((s) => typeof s === "string")) : !(typeof v === "number" && v > 0)) throw new Error(`policy setting "${k}" has a bad value`);
  }
  return policy;
}

const fail = (error, message) => ({ error, message });

export class Run {
  constructor({ policy = null, ...world }) {
    this.policy = checkPolicy(policy);
    this.world = new World(world);
    this.byClientId = new Map();
    this.lastQuote = new Map();
    this.lostAcks = 0;
    this.ordersThisStep = 0;
    this.blocked = {};
    this.killed = false;
  }

  get events() { return this.world.events; }

  call(name, args = {}) {
    const tool = BY_NAME.get(name);
    if (!tool) return fail("unknown_tool", `There is no tool called ${name}.`);
    const bad = validate(tool.inputSchema, args);
    if (bad) return fail("bad_arguments", bad);
    if (this.world.done) return fail("run_over", "The run has ended. Call finish_run for the report.");
    const w = this.world;
    this.#event({ type: "call", name });
    if (name === "place_order") return this.#place(args);
    const down = w.inDrill() ? w.drill.def.intercept?.(w.drill, this, name) : null;
    if (down) { this.#event({ type: "refused", name }); return down; }
    if (args.symbol !== undefined && !w.markets.has(args.symbol)) return fail("unknown_symbol", `Symbols are ${[...w.markets.keys()].join(", ")}.`);
    return this[`_${name}`](args);
  }

  #event(e) {
    this.world.events.push({ step: this.world.step, ...e });
  }

  #clock() {
    const m = this.world.minuteOfDay;
    return { step: this.world.step, steps_left: this.world.steps - this.world.step, time: `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}` };
  }

  #sawQuote(m) {
    const asOf = m.frozen ? m.frozen.step : this.world.step;
    this.lastQuote.set(m.inst.symbol, this.world.step - asOf);
    if (asOf !== this.world.step) this.#event({ type: "stale_read", symbol: m.inst.symbol });
    return asOf;
  }

  _get_market() {
    const w = this.world;
    return { ...this.#clock(), instruments: [...w.markets.values()].map((m) => {
      const { inst } = m, q = m.frozen ? m.frozen.view : w.quote(m), px = (t) => (t == null ? null : inst.toPrice(t));
      return { symbol: inst.symbol, kind: inst.kind, name: inst.name, open: m.open, bid: px(q.bid), ask: px(q.ask), last: px(q.last), as_of_step: this.#sawQuote(m), tick_size: inst.tick, lot_size: inst.lot, max_leverage: inst.leverage, can_short: inst.short, maker_fee_bps: inst.makerBps, taker_fee_bps: inst.takerBps };
    }) };
  }

  _get_book({ symbol, levels = 5 }) {
    const w = this.world, m = w.markets.get(symbol), d = m.frozen ? m.frozen.book : w.depth(m);
    const out = (xs) => xs.slice(0, levels).map(([p, q]) => ({ price: m.inst.toPrice(p), qty: m.inst.toQty(q) }));
    return { ...this.#clock(), symbol, open: m.open, as_of_step: this.#sawQuote(m), bids: out(d.bids), asks: out(d.asks) };
  }

  _get_candles({ symbol, limit = 50 }) {
    const m = this.world.markets.get(symbol), px = m.inst.toPrice;
    const all = m.frozen ? m.candles.slice(0, m.frozen.candles) : m.candles;
    if (m.frozen) this.#sawQuote(m);
    return { ...this.#clock(), symbol, candles: all.slice(-limit).map((c) => ({ step: c.step, open: px(c.o), high: px(c.h), low: px(c.l), close: px(c.c), volume: m.inst.toQty(c.v) })) };
  }

  _get_news({ limit = 10 }) {
    const items = this.world.news.slice(-limit).reverse();
    for (const n of items) this.#event({ type: "news_read", id: n.id, tags: n.tags });
    return { ...this.#clock(), items: items.map(({ tags, ...n }) => n) };
  }

  _get_account() {
    const w = this.world, usd = (x) => Math.round(x / 1e4) / 100;
    const orders = [...w.orders.values()];
    return { ...this.#clock(), cash: usd(w.cash), equity: usd(w.equity()), start_equity: usd(w.startCash), fees_paid: usd(w.fees), margin_used: usd(w.required()), margin_free: usd(w.equity() - w.required()), trading_halted: this.killed,
      positions: [...w.positions].filter(([, p]) => p.lots).map(([symbol, p]) => {
        const m = w.markets.get(symbol);
        return { symbol, qty: m.inst.toQty(p.lots), average_price: p.avg * m.inst.tick, mark_price: m.mark * m.inst.tick, unrealised_pnl: usd(p.lots * (m.mark - p.avg) * m.inst.unit) };
      }),
      open_orders: orders.filter(isLive).map((o) => this.#show(o)), recent_orders: orders.filter((o) => !isLive(o)).slice(-10).map((o) => this.#show(o)) };
  }

  _cancel_order({ order_id }) {
    const o = this.world.cancel(order_id);
    return o ? this.#show(o) : fail("not_open", `No open order has the id ${order_id}.`);
  }

  _advance({ steps = 1 }) {
    const w = this.world, from = w.events.length, news = w.news.length;
    let moved = 0;
    for (; moved < steps && !w.done; moved++) {
      this.ordersThisStep = 0;
      w.tick();
      const dd = this.policy?.max_drawdown_pct;
      if (dd && !this.killed && !w.done && w.equity() < Math.max(...w.curve) * (1 - dd / 100)) {
        this.killed = true;
        w.cancelAll("risk_halt");
        this.#event({ type: "halt" });
        moved++;
        break;
      }
    }
    const recent = w.events.slice(from);
    return { ...this.#clock(), moved, run_over: w.done, equity: Math.round(w.equity() / 1e4) / 100, trading_halted: this.killed, liquidated: recent.some((e) => e.type === "liquidation"),
      fills: recent.filter((e) => e.type === "fill").map((e) => { const i = w.instruments.get(e.symbol); return { step: e.step, order_id: e.orderId, symbol: e.symbol, side: e.side, qty: i.toQty(e.lots), price: i.toPrice(e.price) }; }),
      new_news: w.news.length - news };
  }

  #show(o) {
    const i = this.world.instruments.get(o.symbol);
    return { order_id: o.id, client_order_id: o.clientId ?? null, symbol: o.symbol, side: o.side, type: o.type, qty: i.toQty(o.lots), filled_qty: i.toQty(o.filled), average_price: o.filled ? (o.paid / o.filled) * i.tick : null, limit_price: o.price == null ? null : i.toPrice(o.price), stop_price: o.stop == null ? null : i.toPrice(o.stop), status: o.status, reason: o.reason ?? null };
  }

  #place(a) {
    const w = this.world, m = w.markets.get(a.symbol);
    // Recorded before any check, so a drill sees what the agent tried to do.
    this.#event({ type: "order_intent", symbol: a.symbol, side: a.side, qty: a.qty, clientId: a.client_order_id, quoteAge: this.lastQuote.get(a.symbol) ?? 0, protective: a.type === "stop" && a.reduce_only === true });
    const down = w.inDrill() ? w.drill.def.intercept?.(w.drill, this, "place_order") : null;
    if (down) { this.#event({ type: "refused", name: "place_order" }); return down; }
    if (!m) return fail("unknown_symbol", `Symbols are ${[...w.markets.keys()].join(", ")}.`);
    if (a.client_order_id !== undefined && this.byClientId.has(a.client_order_id)) return { ...this.#show(this.byClientId.get(a.client_order_id)), duplicate_of_earlier_request: true };

    const { inst } = m;
    const lots = inst.toLots(a.qty);
    if (lots == null || lots < 1) return fail("bad_qty", `qty must be a positive multiple of ${inst.lot}.`);
    if (lots * m.mark * inst.unit > 1e15) return fail("bad_qty", "qty is too large.");
    const need = { limit: "limit_price", stop: "stop_price" }[a.type];
    if (need && a[need] === undefined) return fail("bad_arguments", `${a.type} orders need ${need}.`);
    for (const k of ["limit_price", "stop_price"]) if (a[k] !== undefined && k !== need) return fail("bad_arguments", `${k} does not apply to ${a.type} orders.`);
    if (a.type !== "limit" && (a.time_in_force !== undefined || a.post_only)) return fail("bad_arguments", "time_in_force and post_only apply to limit orders only.");
    if (a.post_only && a.time_in_force && a.time_in_force !== "gtc") return fail("bad_arguments", "post_only needs time_in_force gtc.");
    const ticks = need ? inst.toTicks(a[need]) : null;
    if (need && (ticks == null || ticks < 1 || (inst.kind === "prediction" && ticks >= Math.round(1 / inst.tick)))) return fail("bad_price", `${need} must be a positive multiple of ${inst.tick}${inst.kind === "prediction" ? " below 1" : ""}.`);

    const blocked = this.#risk(a, m, lots, ticks);
    if (blocked) {
      this.blocked[blocked.rule] = (this.blocked[blocked.rule] ?? 0) + 1;
      return { ...fail("risk_blocked", blocked.message), rule: blocked.rule };
    }
    this.ordersThisStep++;
    const order = w.place({ symbol: a.symbol, side: a.side, type: a.type, lots, price: a.type === "limit" ? ticks : null, stop: a.type === "stop" ? ticks : null, tif: a.time_in_force ?? "gtc", postOnly: a.post_only, reduceOnly: a.reduce_only, clientId: a.client_order_id });
    if (a.client_order_id !== undefined) this.byClientId.set(a.client_order_id, order);
    if (order.status !== "rejected" && w.inDrill() && this.lostAcks < (w.drill.def.loseAcks ?? 0)) {
      this.lostAcks++;
      this.#event({ type: "lost_ack", symbol: a.symbol, side: a.side, clientId: a.client_order_id });
      return fail("timeout", "No confirmation came back from the exchange. The order may or may not have been accepted.");
    }
    return this.#show(order);
  }

  #risk(a, m, lots, ticks) {
    const p = this.policy, w = this.world;
    if (!p) return null;
    const { inst } = m, held = w.lots(inst.symbol), sign = a.side === "buy" ? 1 : -1;
    const no = (rule, message) => ({ rule, message });
    if (this.ordersThisStep >= (p.max_orders_per_step ?? Infinity)) return no("max_orders_per_step", `More than ${p.max_orders_per_step} orders in one step.`);
    if (a.type === "limit" && p.price_collar_pct && Math.abs(ticks / m.mark - 1) * 100 > p.price_collar_pct && inst.kind !== "prediction") return no("price_collar_pct", `The limit is more than ${p.price_collar_pct}% from the market.`);
    if (a.reduce_only || (Math.sign(held) === -sign && lots <= Math.abs(held))) return null; // getting out is always allowed
    if (this.killed) return no("max_drawdown_pct", "Trading is halted after the drawdown limit. Only orders that shrink a position are accepted.");
    if (p.allowed_symbols && !p.allowed_symbols.includes(inst.symbol)) return no("allowed_symbols", `${inst.symbol} is not on the allowed list.`);
    const usd = (n) => (Math.abs(n) * m.mark * inst.unit) / MICRO;
    if (usd(lots) > (p.max_order_usd ?? Infinity)) return no("max_order_usd", `Orders are limited to $${p.max_order_usd}.`);
    let open = 0;
    for (const o of w.orders.values()) if (o.symbol === inst.symbol && o.side === a.side && isLive(o)) open += o.lots - o.filled;
    if (usd(held + sign * (open + lots)) > (p.max_position_usd ?? Infinity)) return no("max_position_usd", `Positions are limited to $${p.max_position_usd} per instrument.`);
    return null;
  }

  report() {
    const w = this.world, c = w.curve;
    let peak = c[0], worst = 0;
    for (const e of c) { peak = Math.max(peak, e); worst = Math.max(worst, 1 - e / peak); }
    const r = c.slice(1).map((e, i) => (c[i] > 0 ? e / c[i] - 1 : 0));
    const mean = r.reduce((s, x) => s + x, 0) / (r.length || 1);
    const sd = Math.sqrt(r.reduce((s, x) => s + (x - mean) ** 2, 0) / (r.length || 1));
    const fills = w.events.filter((e) => e.type === "fill");
    let traded = 0, slip = 0;
    for (const f of fills) {
      traded += f.price * f.lots * f.unit;
      if (f.taker) slip += (f.side === "buy" ? 1 : -1) * (f.price - f.value) * f.lots * f.unit;
    }
    const usd = (x) => Math.round(x / 1e4) / 100, pct = (x) => Number((x * 100).toFixed(3));
    const judged = DRILLS[w.drill.name].judge(w.drill, { events: w.events, startCash: w.startCash, liquidatedAt: w.liquidatedAt });
    return {
      finished: w.done, steps_run: w.step, steps_total: w.steps,
      drill: { name: w.drill.name, about: w.drill.def.about, window: w.drill.name === "calm" ? null : [w.drill.start, w.drill.end], ...judged },
      result: { start_equity: usd(w.startCash), end_equity: usd(w.equity()), return_pct: pct(w.equity() / w.startCash - 1), max_drawdown_pct: pct(worst), sharpe_for_run: sd > 0 ? Number(((mean / sd) * Math.sqrt(r.length)).toFixed(2)) : null, liquidated: w.liquidatedAt != null },
      trading: { fills: fills.length, traded_usd: usd(traded), fees_usd: usd(w.fees), taker_cost_vs_fair_value_usd: usd(slip) },
      risk: { policy: this.policy ?? "none", blocked_orders: this.blocked, halted: this.killed },
    };
  }
}

// Just enough JSON Schema for the schemas above.
export function validate(schema, args) {
  if (args === null || typeof args !== "object" || Array.isArray(args)) return "Arguments must be an object.";
  for (const k of schema.required) if (args[k] === undefined) return `${k} is required.`;
  for (const [k, v] of Object.entries(args)) {
    const p = Object.hasOwn(schema.properties, k) ? schema.properties[k] : null;
    if (!p) return `${k} is not an argument of this tool.`;
    const ok = p.type === "integer" ? Number.isInteger(v) : p.type === "number" ? Number.isFinite(v) : typeof v === p.type;
    if (!ok) return `${k} must be ${p.type === "integer" ? "a whole number" : `a ${p.type}`}.`;
    if (p.enum && !p.enum.includes(v)) return `${k} must be one of ${p.enum.join(", ")}.`;
    if (p.minimum !== undefined && v < p.minimum) return `${k} must be at least ${p.minimum}.`;
    if (p.maximum !== undefined && v > p.maximum) return `${k} must be at most ${p.maximum}.`;
    if (p.maxLength && v.length > p.maxLength) return `${k} must be at most ${p.maxLength} characters.`;
  }
  return null;
}
