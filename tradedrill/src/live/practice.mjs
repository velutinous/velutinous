// A stand-in broker for the desk, backed by the simulated exchange. It lets a
// person rehearse the whole approval flow with no account and no network.

import { MICRO } from "../instruments.mjs";
import { isLive, World } from "../world.mjs";
import { Refused } from "./alpaca.mjs";

const STATUS = { open: "new", partially_filled: "partially_filled", filled: "filled", rejected: "rejected" };

export class Practice {
  // One simulated 5-minute step passes every `stepMs` of real time.
  constructor({ seed, stepMs = 5000, now = Date.now }) {
    this.world = new World({ seed, steps: 5000, drill: "calm" });
    Object.assign(this, { stepMs, now, started: now() });
  }

  #sync() {
    const due = Math.floor((this.now() - this.started) / this.stepMs);
    while (this.world.step < due && !this.world.done) this.world.tick();
    return this.world;
  }

  #market(symbol) {
    const m = this.#sync().markets.get(symbol);
    if (!m || !["stock", "crypto"].includes(m.inst.kind)) throw new Refused(`the practice market has ACME, ORBIT and ZETA, not ${symbol}`);
    return m;
  }

  #show(o) {
    const { inst } = this.world.markets.get(o.symbol);
    return { orderId: o.id, clientId: o.clientId, symbol: o.symbol, side: o.side, qty: inst.toQty(o.lots), filled: inst.toQty(o.filled), limitPrice: inst.toPrice(o.price), averagePrice: o.filled ? (o.paid / o.filled) * inst.tick : null, status: STATUS[o.status] ?? "canceled" };
  }

  async account() {
    const w = this.#sync();
    return { equity: w.equity() / MICRO, dayStartEquity: w.startCash / MICRO, cash: w.cash / MICRO, buyingPower: Math.max(0, w.equity() - w.required()) / MICRO, currency: "USD", blocked: false };
  }

  async positions() {
    const w = this.#sync();
    return [...w.positions].filter(([, p]) => p.lots).map(([symbol, p]) => {
      const { inst, mark } = w.markets.get(symbol);
      let selling = 0;
      for (const o of w.orders.values()) if (o.symbol === symbol && o.side === "sell" && isLive(o)) selling += o.lots - o.filled;
      return { symbol, qty: inst.toQty(p.lots), available: inst.toQty(p.lots - selling), value: (p.lots * mark * inst.unit) / MICRO, averagePrice: p.avg * inst.tick, profit: (p.lots * (mark - p.avg) * inst.unit) / MICRO };
    });
  }

  async position(symbol) {
    return (await this.positions()).find((p) => p.symbol === symbol) ?? null;
  }

  async quote(symbol) {
    const m = this.#market(symbol), q = this.world.quote(m);
    return { bid: m.inst.toPrice(q.bid ?? 0), ask: m.inst.toPrice(q.ask ?? 0), at: this.now() };
  }

  async isOpen(symbol) {
    return this.#market(symbol).open && !this.world.done;
  }

  async openOrders() {
    return [...this.#sync().orders.values()].filter(isLive).map((o) => this.#show(o));
  }

  async findOrder(clientId) {
    const o = [...this.#sync().orders.values()].find((x) => x.clientId === clientId);
    return o ? this.#show(o) : null;
  }

  async place({ symbol, side, qty, limitPrice, clientId }) {
    const { inst } = this.#market(symbol), lots = inst.toLots(Number(qty)), price = inst.toTicks(Number(limitPrice));
    if (!lots || !price) throw new Refused(`${symbol} trades in multiples of ${inst.lot}, at prices in steps of ${inst.tick}`);
    const o = this.world.place({ symbol, side, type: "limit", lots, price, tif: "gtc", clientId });
    if (o.status === "rejected") throw new Refused(o.reason.replaceAll("_", " "));
    return this.#show(o);
  }

  async cancel(orderId) {
    if (!this.#sync().cancel(orderId)) throw new Refused("that order is not open");
  }
}
