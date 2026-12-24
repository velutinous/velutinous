// A limit order book with price-time priority. Prices are integer ticks and
// sizes integer lots. The book knows nothing about money; it reports fills.

export class Book {
  constructor() {
    this.bids = []; // levels sorted best (highest) first: { price, orders: [] }
    this.asks = []; // best (lowest) first
    this.orders = new Map(); // id -> resting order
  }

  best(side) {
    return (side === "buy" ? this.bids : this.asks)[0]?.price ?? null;
  }

  mid() {
    const b = this.best("buy"), a = this.best("sell");
    return b == null || a == null ? null : (a + b) / 2;
  }

  depth(side, levels = 10) {
    return (side === "buy" ? this.bids : this.asks).slice(0, levels)
      .map((l) => [l.price, l.orders.reduce((s, o) => s + o.remaining, 0)]);
  }

  // order: { id, owner, side, price (null = market), qty, tif: gtc|ioc|fok, postOnly }
  submit(order) {
    if (!Number.isSafeInteger(order.qty) || order.qty <= 0) throw new RangeError("qty must be a positive integer");
    if (order.price != null && !Number.isSafeInteger(order.price)) throw new RangeError("price must be an integer");
    if (this.orders.has(order.id)) throw new Error(`duplicate order id ${order.id}`);
    const o = { ...order, remaining: order.qty };
    const opp = o.side === "buy" ? this.asks : this.bids;
    const crosses = (p) => o.price == null || (o.side === "buy" ? p <= o.price : p >= o.price);

    if (o.postOnly && opp.length && crosses(opp[0].price)) return { status: "rejected", reason: "post_only_would_cross", fills: [], cancelled: [], resting: 0 };
    if (o.tif === "fok") {
      let available = 0;
      for (const level of opp) {
        if (!crosses(level.price) || available >= o.qty) break;
        for (const m of level.orders) if (m.owner !== o.owner) available += m.remaining;
      }
      if (available < o.qty) return { status: "cancelled", reason: "fok_not_fillable", fills: [], cancelled: [], resting: 0 };
    }

    const fills = [], cancelled = [];
    while (o.remaining > 0 && opp.length && crosses(opp[0].price)) {
      const level = opp[0];
      const maker = level.orders[0];
      if (maker.owner === o.owner) {
        // Self-trade prevention: the older resting order gives way.
        cancelled.push(maker.id);
        this.cancel(maker.id);
        continue;
      }
      const qty = Math.min(o.remaining, maker.remaining);
      o.remaining -= qty;
      maker.remaining -= qty;
      fills.push({ price: level.price, qty, makerId: maker.id, maker: maker.owner, taker: o.owner, side: o.side });
      if (maker.remaining === 0) this.cancel(maker.id);
    }

    const rests = o.remaining > 0 && o.price != null && (o.tif ?? "gtc") === "gtc";
    if (rests) this.#rest(o);
    const status = o.remaining === 0 ? "filled" : rests ? (fills.length ? "partially_filled" : "open") : (fills.length ? "partially_filled_cancelled" : "cancelled");
    return { status, reason: !rests && o.remaining > 0 ? "no_liquidity" : undefined, fills, cancelled, resting: rests ? o.remaining : 0 };
  }

  cancel(id) {
    const o = this.orders.get(id);
    if (!o) return null;
    this.orders.delete(id);
    const levels = o.side === "buy" ? this.bids : this.asks;
    const i = find(levels, o.price, o.side);
    const level = levels[i];
    level.orders.splice(level.orders.indexOf(o), 1);
    if (level.orders.length === 0) levels.splice(i, 1);
    return o;
  }

  #rest(o) {
    const levels = o.side === "buy" ? this.bids : this.asks;
    const i = find(levels, o.price, o.side);
    if (levels[i]?.price !== o.price) levels.splice(i, 0, { price: o.price, orders: [] });
    levels[i].orders.push(o);
    this.orders.set(o.id, o);
  }
}

// Binary search for the slot of `price` in a best-first list of levels.
function find(levels, price, side) {
  let lo = 0, hi = levels.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (side === "buy" ? levels[m].price > price : levels[m].price < price) lo = m + 1;
    else hi = m;
  }
  return lo;
}
