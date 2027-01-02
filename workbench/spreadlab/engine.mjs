// spreadlab: a market-making laboratory. A real price-time order book, traders
// who know more than you, and accounting that says where the money came from.
// Prices inside the book are whole ticks.

export function rng(seed) {
  let a = 2166136261;
  for (const c of String(seed)) a = Math.imul(a ^ c.charCodeAt(0), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Limit order book with price-time priority. Side is 1 for bids, -1 for asks. */
export class Book {
  constructor() {
    this.levels = { 1: new Map(), "-1": new Map() };
    this.orders = new Map();
    this.nextId = 1;
  }
  best(side) {
    let b = null;
    for (const p of this.levels[side].keys()) if (b === null || (side > 0 ? p > b : p < b)) b = p;
    return b;
  }
  /** Trade against the other side. `limit` is the worst acceptable price. */
  take(side, size, limit = side > 0 ? Infinity : -Infinity, owner = "") {
    const fills = [];
    while (size > 0) {
      const price = this.best(-side);
      if (price === null || (side > 0 ? price > limit : price < limit)) break;
      const queue = this.levels[-side].get(price);
      while (size > 0 && queue.length) {
        const o = queue[0];
        const n = Math.min(size, o.size);
        o.size -= n;
        size -= n;
        fills.push({ price, size: n, maker: o.owner, taker: owner, side, orderId: o.id });
        if (!o.size) { queue.shift(); this.orders.delete(o.id); }
      }
      if (!queue.length) this.levels[-side].delete(price);
    }
    return { fills, left: size };
  }
  /** Rest an order. Refused (null) if it would trade at once, so makers stay makers. */
  rest(side, price, size, owner) {
    if (!Number.isInteger(price) || !(size > 0)) throw new Error("An order needs a whole tick price and a size above zero");
    const other = this.best(-side);
    if (other !== null && (side > 0 ? price >= other : price <= other)) return null;
    const o = { id: this.nextId++, side, price, size, owner };
    const q = this.levels[side].get(price);
    if (q) q.push(o); else this.levels[side].set(price, [o]);
    this.orders.set(o.id, o);
    return o.id;
  }
  cancel(id) {
    const o = this.orders.get(id);
    if (!o) return false;
    const q = this.levels[o.side].get(o.price);
    q.splice(q.indexOf(o), 1);
    if (!q.length) this.levels[o.side].delete(o.price);
    this.orders.delete(id);
    return true;
  }
  /** Size resting ahead of an order at its own price. */
  ahead(id) {
    const o = this.orders.get(id);
    if (!o) return null;
    let n = 0;
    for (const x of this.levels[o.side].get(o.price)) { if (x === o) return n; n += x.size; }
    return n;
  }
  depth(side, count = 10) {
    return [...this.levels[side]].sort((a, b) => (side > 0 ? b[0] - a[0] : a[0] - b[0])).slice(0, count)
      .map(([price, q]) => ({ price, size: q.reduce((s, o) => s + o.size, 0), mine: q.reduce((s, o) => s + (o.owner === "maker" ? o.size : 0), 0) }));
  }
}

// A strategy sees only what a real maker would see: never the fair value.
export const strategies = {
  fixed: {
    label: "Fixed spread",
    about: "Always quotes the same distance from the middle.",
    quote: ({ mid, halfSpread }) => ({ bid: mid - halfSpread, ask: mid + halfSpread }),
  },
  lean: {
    label: "Inventory lean",
    about: "Moves both quotes away from the side it already holds.",
    quote: ({ mid, halfSpread, position, maxPosition }) => {
      const shift = (position / maxPosition) * halfSpread * 1.5;
      return { bid: mid - halfSpread - shift, ask: mid + halfSpread - shift };
    },
  },
  guarded: {
    label: "Lean and widen",
    about: "Leans, and widens when prices jump or its recent fills went wrong.",
    quote: ({ mid, halfSpread, position, maxPosition, volatility, recentMarkout }) => {
      const h = halfSpread + Math.min(6, 1.2 * volatility + Math.max(0, -recentMarkout));
      const shift = (position / maxPosition) * h * 1.2;
      return { bid: mid - h - shift, ask: mid + h - shift };
    },
  },
  avellaneda: {
    label: "Avellaneda-Stoikov",
    about: "The 2008 formula: prices inventory risk against the chance of a fill.",
    quote: ({ mid, position, volatility, stepsLeft, gamma = 0.02, kappa = 0.4 }) => {
      const t = Math.min(stepsLeft, 50);
      const risk = gamma * volatility ** 2 * t;
      const half = risk / 2 + Math.log(1 + gamma / kappa) / gamma;
      const centre = mid - position * risk;
      return { bid: centre - half, ask: centre + half };
    },
  },
};

export const defaults = {
  steps: 1500, halfSpread: 3, quoteSize: 2, maxPosition: 20, latency: 1,
  noise: 0.5, informed: 0.15, edge: 1, volatility: 1.2, jump: 0.004, jumpSize: 8,
  makerFee: 0, markoutSteps: 20, seed: "spreadlab",
};

function check(o) {
  const range = { steps: [50, 20000], halfSpread: [0.5, 100], quoteSize: [1, 1000], maxPosition: [1, 1e5], latency: [0, 50], noise: [0, 1], informed: [0, 1], volatility: [0, 20], jump: [0, 1], jumpSize: [0, 200], makerFee: [-10, 10], markoutSteps: [1, 1000], edge: [0, 50] };
  for (const [k, [a, b]] of Object.entries(range)) if (!(typeof o[k] === "number" && o[k] >= a && o[k] <= b)) throw new Error(`${k} must be a number from ${a} to ${b}`);
  for (const k of ["steps", "quoteSize", "maxPosition", "latency", "markoutSteps"]) if (!Number.isInteger(o[k])) throw new Error(`${k} must be a whole number`);
}

/** Play one session. Same seed and settings give the same market every time. */
export function simulate(strategy, options = {}) {
  const o = { ...defaults, ...options };
  check(o);
  const quoteFn = typeof strategy === "function" ? strategy : strategies[strategy]?.quote;
  if (!quoteFn) throw new Error(`Unknown strategy "${strategy}". Choose from ${Object.keys(strategies).join(", ")}`);
  // Separate streams, so a strategy's choices never change the market it faces.
  const world = rng(`${o.seed}-world`), flow = rng(`${o.seed}-flow`), crowd = rng(`${o.seed}-crowd`);
  const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  const book = new Book();
  const fairs = [1000];
  let crowdIds = [];
  let cash = 0, position = 0, atFill = 0, holding = 0, fees = 0, traded = 0, peak = 0, drawdown = 0;
  let vol = o.volatility, lastMid = 1000, markEma = 0;
  const mine = { 1: null, "-1": null };
  const pending = [], fills = [], path = [], mids = [];

  const refill = (fair) => {
    const keep = [];
    for (const id of crowdIds) {
      const ord = book.orders.get(id);
      if (!ord) continue;
      // The crowd pulls orders at random, and always when they sit past what it thinks is fair.
      const wrong = ord.side > 0 ? ord.price > fair - 1 : ord.price < fair + 1;
      if (crowd() < 0.08 || wrong) book.cancel(id); else keep.push(id);
    }
    crowdIds = keep;
    for (const side of [1, -1]) for (let j = 0; j < 3; j++) {
      const away = 3 + Math.floor(-Math.log(1 - crowd()) * 3);
      const size = 1 + Math.floor(crowd() * 4);
      const id = book.rest(side, side > 0 ? Math.floor(fair) - away : Math.ceil(fair) + away, size, "crowd");
      if (id) crowdIds.push(id);
    }
  };
  for (let i = 0; i < 12; i++) refill(1000);

  const settle = (list, step, kind) => {
    for (const f of list) {
      if (f.maker !== "maker") continue;
      const signed = -f.side * f.size; // the taker bought, so the maker sold
      cash -= signed * f.price;
      position += signed;
      const edge = signed * (fairs[step] - f.price);
      atFill += edge;
      fees += f.size * o.makerFee;
      traded += f.size;
      fills.push({ step, side: -f.side, price: f.price, size: f.size, edge, kind, fair: fairs[step], mid: lastMid });
    }
  };

  for (let s = 1; s <= o.steps; s++) {
    const jump = world(), dir = world(), move = gauss(world);
    const fair = fairs[s - 1] + move * o.volatility + (jump < o.jump ? (dir < 0.5 ? -1 : 1) * o.jumpSize : 0);
    fairs.push(fair);
    holding += position * (fair - fairs[s - 1]);

    // Traders who already know the new value act before quotes can move.
    const knows = flow(), isNoise = flow(), noiseSide = flow(), noiseSize = flow(), knowSize = flow();
    if (knows < o.informed) {
      const ask = book.best(-1), bid = book.best(1);
      const size = 2 + Math.floor(knowSize * 5);
      if (ask !== null && ask < fair - o.edge) settle(book.take(1, size, Math.floor(fair - o.edge), "informed").fills, s, "informed");
      else if (bid !== null && bid > fair + o.edge) settle(book.take(-1, size, Math.ceil(fair + o.edge), "informed").fills, s, "informed");
    }
    if (isNoise < o.noise) settle(book.take(noiseSide < 0.5 ? 1 : -1, 1 + Math.floor(noiseSize * 3), undefined, "noise").fills, s, "noise");

    refill(fairs[Math.max(0, s - 3)]); // other makers notice three steps late

    const bb = book.best(1), ba = book.best(-1);
    const mid = bb !== null && ba !== null ? (bb + ba) / 2 : lastMid;
    vol = Math.sqrt(0.97 * vol ** 2 + 0.03 * (mid - lastMid) ** 2);
    lastMid = mid;
    mids.push(mid);
    for (let i = fills.length - 1; i >= 0 && fills[i].step >= s - 5; i--) {
      if (fills[i].step === s - 5) markEma = 0.9 * markEma + 0.1 * fills[i].side * (mid - fills[i].price);
    }

    const q = quoteFn({ mid, position, maxPosition: o.maxPosition, halfSpread: o.halfSpread, volatility: vol, recentMarkout: markEma, stepsLeft: o.steps - s, step: s }) ?? {};
    pending.push({ due: s + o.latency, q });
    while (pending.length && pending[0].due <= s) {
      const { q: now } = pending.shift();
      for (const side of [1, -1]) {
        const raw = side > 0 ? now.bid : now.ask;
        let price = Number.isFinite(raw) ? (side > 0 ? Math.floor(raw) : Math.ceil(raw)) : null;
        const room = o.maxPosition - side * position;
        const size = Math.min(o.quoteSize, room);
        if (size <= 0) price = null;
        const old = mine[side] !== null ? book.orders.get(mine[side]) : null;
        if (old && old.price === price && old.size === size) continue; // keep the place in the queue
        if (old) book.cancel(old.id);
        mine[side] = null;
        if (price === null) continue;
        // Never cross: step back to the nearest price that can rest.
        const other = book.best(-side);
        if (other !== null) price = side > 0 ? Math.min(price, other - 1) : Math.max(price, other + 1);
        mine[side] = book.rest(side, price, size, "maker");
      }
    }
    const total = cash + position * fair - fees;
    peak = Math.max(peak, total);
    drawdown = Math.max(drawdown, peak - total);
    path.push({ step: s, total, position });
  }

  const end = fairs.at(-1);
  let after = 0, counted = 0;
  for (const f of fills) {
    f.after = f.side * f.size * (fairs[Math.min(o.steps, f.step + o.markoutSteps)] - f.fair);
    after += f.after;
    counted += f.size;
  }
  return {
    total: cash + position * end - fees, atFill, holding, fees, traded, position, drawdown,
    // Per unit: distance from fair value at the fill, and how fair value then moved.
    edgePerUnit: counted ? atFill / counted : 0, moveAfterPerUnit: counted ? after / counted : 0,
    informedShare: counted ? fills.filter((f) => f.kind === "informed").reduce((a, f) => a + f.size, 0) / counted : 0,
    fills, path, mids, fairs, book,
  };
}

const mean = (x) => x.reduce((a, b) => a + b, 0) / x.length;

/** 95% range of the mean, by resampling whole sessions. */
export function range(values, seed = "range", runs = 2000) {
  const r = rng(seed), n = values.length, m = [];
  for (let i = 0; i < runs; i++) { let s = 0; for (let j = 0; j < n; j++) s += values[Math.floor(r() * n)]; m.push(s / n); }
  m.sort((a, b) => a - b);
  return { mean: mean(values), low: m[Math.floor(runs * 0.025)], high: m[Math.ceil(runs * 0.975) - 1] };
}

/** Run strategies on the same markets and compare them pair by pair. */
export function compare(names, options = {}, sessions = 40) {
  if (!Number.isInteger(sessions) || sessions < 2 || sessions > 2000) throw new Error("sessions must be a whole number from 2 to 2000");
  const seed = options.seed ?? defaults.seed;
  const rows = names.map((name) => {
    const runs = Array.from({ length: sessions }, (_, i) => simulate(name, { ...options, seed: `${seed}-${i}` }));
    const avg = (k) => mean(runs.map((r) => r[k]));
    return { name: typeof name === "function" ? name.label ?? name.name ?? "custom" : name, totals: runs.map((r) => r.total), atFill: avg("atFill"), holding: avg("holding"), fees: avg("fees"), traded: avg("traded"), drawdown: avg("drawdown"), edgePerUnit: avg("edgePerUnit"), moveAfterPerUnit: avg("moveAfterPerUnit"), informedShare: avg("informedShare") };
  });
  for (const r of rows) {
    r.total = range(r.totals);
    r.verdict = r.total.low > 0 ? "makes money" : r.total.high < 0 ? "loses money" : "could be luck";
  }
  const best = rows.reduce((a, b) => (b.total.mean > a.total.mean ? b : a));
  for (const r of rows) if (r !== best) r.behindBest = range(best.totals.map((x, i) => x - r.totals[i]));
  return { rows, best: best.name, clear: rows.every((r) => r === best || r.behindBest.low > 0), sessions };
}

/** Profit as the share of informed traders rises. */
export function sweep(names, options = {}, { points = [0, 0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5], sessions = 20 } = {}) {
  return points.map((informed) => ({ informed, rows: compare(names, { ...options, informed }, sessions).rows.map(({ name, total }) => ({ name, ...total })) }));
}
