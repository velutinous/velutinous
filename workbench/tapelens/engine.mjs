// tapelens: turns a list of trades into footprint bars, a volume profile and a
// time profile, then measures how much the key levels depend on which trades
// happened to print. Prices are held as whole ticks so levels never drift.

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

const NAMES = {
  time: ["time", "timestamp", "ts", "date", "datetime", "t"],
  price: ["price", "p", "px"],
  size: ["size", "qty", "quantity", "amount", "volume", "q", "vol"],
  side: ["side", "aggressor", "taker_side", "direction"],
  maker: ["is_buyer_maker", "isbuyermaker", "buyer_maker"],
};

function toMs(text) {
  if (/^-?\d+(\.\d+)?$/.test(text)) {
    const n = Number(text);
    if (n >= 1e17) return n / 1e6; // nanoseconds
    if (n >= 1e14) return n / 1e3; // microseconds
    if (n >= 1e11) return n; // milliseconds
    return n * 1000; // seconds
  }
  return Date.parse(text);
}

/** Read trades from CSV. Throws with the line number when a row is unusable. */
export function parseTrades(csv) {
  const lines = String(csv).replace(/^\uFEFF/, "").split(/\r?\n/);
  const split = (l) => l.split(",").map((c) => c.trim().replace(/^"(.*)"$/, "$1"));
  const head = split(lines[0] ?? "").map((h) => h.toLowerCase());
  const col = {};
  for (const [key, names] of Object.entries(NAMES)) col[key] = head.findIndex((h) => names.includes(h));
  for (const key of ["time", "price", "size"]) {
    if (col[key] < 0) throw new Error(`No ${key} column. The first line must name the columns, for example: time,price,size,side`);
  }
  const trades = [];
  let inferred = 0;
  let last = 0;
  let lastPrice = null;
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const c = split(lines[i]);
    const time = toMs(c[col.time] ?? "");
    const price = c[col.price] ? Number(c[col.price]) : NaN;
    const size = c[col.size] ? Number(c[col.size]) : NaN;
    if (!Number.isFinite(time)) throw new Error(`Line ${i + 1}: the time "${c[col.time] ?? ""}" is not a date or a number`);
    if (!(price > 0) || !Number.isFinite(price)) throw new Error(`Line ${i + 1}: the price must be a number above zero`);
    if (!(size > 0) || !Number.isFinite(size)) throw new Error(`Line ${i + 1}: the size must be a number above zero`);
    let side = 0;
    const s = col.side >= 0 ? (c[col.side] ?? "").toLowerCase() : "";
    if (/^(b|buy|bid|1)$/.test(s)) side = 1;
    else if (/^(s|sell|ask|-1)$/.test(s)) side = -1;
    else if (col.maker >= 0) side = /^(true|1)$/i.test(c[col.maker]) ? -1 : 1;
    if (!side) {
      // Tick rule: an uptick counts as a buy, a downtick as a sell, no change keeps the last side.
      side = lastPrice === null || price === lastPrice ? last || 1 : price > lastPrice ? 1 : -1;
      inferred++;
    }
    last = side;
    lastPrice = price;
    trades.push({ time, price, size, side });
  }
  if (!trades.length) throw new Error("There are no trades under the header line");
  trades.sort((a, b) => a.time - b.time);
  return { trades, inferred };
}

/** A readable tick: about 60 levels across the range, rounded to 1, 2 or 5. */
export function suggestTick(trades) {
  let lo = Infinity, hi = -Infinity;
  for (const t of trades) { lo = Math.min(lo, t.price); hi = Math.max(hi, t.price); }
  const raw = (hi - lo || hi * 0.001) / 60;
  const p = 10 ** Math.floor(Math.log10(raw));
  const m = raw / p;
  return Number(((m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p).toPrecision(1));
}

const level = (price, tick) => Math.round(price / tick);

/**
 * Point of control and value area. The value area starts at the busiest level
 * and repeatedly takes whichever neighbour traded more until it holds `share`.
 */
export function levelsOf(volume, share = 0.7) {
  const keys = [...volume.keys()];
  let lo = Infinity, hi = -Infinity, total = 0;
  for (const k of keys) { lo = Math.min(lo, k); hi = Math.max(hi, k); total += volume.get(k); }
  const mid = (lo + hi) / 2;
  let poc = lo;
  for (const k of keys) {
    const d = volume.get(k) - volume.get(poc);
    if (d > 0 || (d === 0 && (Math.abs(k - mid) < Math.abs(poc - mid) || (Math.abs(k - mid) === Math.abs(poc - mid) && k < poc)))) poc = k;
  }
  let val = poc, vah = poc, held = volume.get(poc);
  const goal = total * share - total * 1e-12;
  while (held < goal && (val > lo || vah < hi)) {
    const up = vah < hi ? volume.get(vah + 1) ?? 0 : -1;
    const down = val > lo ? volume.get(val - 1) ?? 0 : -1;
    if (up >= down) held += volume.get(++vah) ?? 0;
    else held += volume.get(--val) ?? 0;
  }
  return { poc, vah, val, low: lo, high: hi, total, held };
}

export function profile(trades, { tick, share = 0.7 }) {
  const volume = new Map(), buy = new Map(), sell = new Map();
  for (const t of trades) {
    const k = level(t.price, tick);
    volume.set(k, (volume.get(k) ?? 0) + t.size);
    const m = t.side > 0 ? buy : sell;
    m.set(k, (m.get(k) ?? 0) + t.size);
  }
  const l = levelsOf(volume, share);
  const rows = [];
  for (let k = l.high; k >= l.low; k--) rows.push({ level: k, price: k * tick, volume: volume.get(k) ?? 0, buy: buy.get(k) ?? 0, sell: sell.get(k) ?? 0 });
  return { ...l, rows };
}

/** Time profile (TPO): in how many periods did price touch each level? */
export function timeProfile(trades, { tick, periodMs = 30 * 60e3, share = 0.7 }) {
  const start = Math.floor(trades[0].time / periodMs);
  const ranges = new Map();
  for (const t of trades) {
    const p = Math.floor(t.time / periodMs) - start;
    const k = level(t.price, tick);
    const r = ranges.get(p);
    if (!r) ranges.set(p, [k, k]);
    else { r[0] = Math.min(r[0], k); r[1] = Math.max(r[1], k); }
  }
  const touched = new Map();
  for (const [p, [a, b]] of ranges) for (let k = a; k <= b; k++) touched.set(k, [...(touched.get(k) ?? []), p]);
  const counts = new Map([...touched].map(([k, v]) => [k, v.length]));
  const l = levelsOf(counts, share);
  const opening = [0, 1].filter((p) => ranges.has(p)).map((p) => ranges.get(p));
  return { ...l, touched, periods: ranges.size, openingRange: { low: Math.min(...opening.map((r) => r[0])), high: Math.max(...opening.map((r) => r[1])) } };
}

/** Footprint bars: buy and sell volume at every price inside each bar. */
export function footprint(trades, { tick, barMs, ratio = 3, minSize = 0, stack = 3 }) {
  const bars = [];
  let bar = null, cumulative = 0;
  for (const t of trades) {
    const start = Math.floor(t.time / barMs) * barMs;
    if (!bar || bar.start !== start) {
      bar = { start, open: t.price, high: t.price, low: t.price, close: t.price, volume: 0, delta: 0, cells: new Map() };
      bars.push(bar);
    }
    bar.high = Math.max(bar.high, t.price);
    bar.low = Math.min(bar.low, t.price);
    bar.close = t.price;
    bar.volume += t.size;
    bar.delta += t.side * t.size;
    const k = level(t.price, tick);
    const cell = bar.cells.get(k) ?? { buy: 0, sell: 0, imbalance: 0 };
    if (t.side > 0) cell.buy += t.size; else cell.sell += t.size;
    bar.cells.set(k, cell);
  }
  for (const b of bars) {
    cumulative += b.delta;
    b.cumulative = cumulative;
    // Compared diagonally: buyers lifting this price against sellers hitting the price below.
    for (const [k, c] of b.cells) {
      const below = b.cells.get(k - 1)?.sell ?? 0;
      const above = b.cells.get(k + 1)?.buy ?? 0;
      if (c.buy > minSize && below > 0 && c.buy >= ratio * below) c.imbalance = 1;
      if (c.sell > minSize && above > 0 && c.sell >= ratio * above) c.imbalance = c.imbalance && c.buy >= c.sell ? 1 : -1;
    }
    b.stacks = [];
    const ks = [...b.cells.keys()].sort((x, y) => x - y);
    let run = [];
    const close = () => { if (run.length >= stack) b.stacks.push({ side: b.cells.get(run[0]).imbalance, from: run[0], to: run.at(-1) }); };
    for (const k of ks) {
      const s = b.cells.get(k).imbalance;
      if (run.length && (k !== run.at(-1) + 1 || s !== b.cells.get(run[0]).imbalance)) { close(); run = []; }
      if (s) run.push(k);
    }
    close();
  }
  return bars;
}

const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))];

/**
 * How firm are the levels? Redraws the session many times from contiguous
 * stretches of itself (a circular block bootstrap, which keeps short-term
 * clustering) and records where each level lands.
 */
export function stability(trades, { tick, share = 0.7, runs = 500, seed = "tapelens", slices = 120, block = 6, near = 2 }) {
  const t0 = trades[0].time;
  const span = trades.at(-1).time - t0 || 1;
  const parts = Array.from({ length: slices }, () => new Map());
  for (const t of trades) {
    const m = parts[Math.min(slices - 1, Math.floor(((t.time - t0) / span) * slices))];
    const k = level(t.price, tick);
    m.set(k, (m.get(k) ?? 0) + t.size);
  }
  const real = profile(trades, { tick, share });
  const random = rng(seed);
  const found = { poc: [], vah: [], val: [] };
  for (let r = 0; r < runs; r++) {
    const v = new Map();
    for (let drawn = 0; drawn < slices;) {
      const from = Math.floor(random() * slices);
      for (let j = 0; j < block && drawn < slices; j++, drawn++) for (const [k, s] of parts[(from + j) % slices]) v.set(k, (v.get(k) ?? 0) + s);
    }
    if (!v.size) continue;
    const l = levelsOf(v, share);
    for (const key of ["poc", "vah", "val"]) found[key].push(l[key]);
  }
  const out = { runs: found.poc.length };
  for (const key of ["poc", "vah", "val"]) {
    const xs = found[key].sort((a, b) => a - b);
    const held = xs.filter((x) => Math.abs(x - real[key]) <= near).length / xs.length;
    out[key] = { level: real[key], low: quantile(xs, 0.05), high: quantile(xs, 0.95), held, verdict: held >= 0.8 ? "firm" : held >= 0.5 ? "loose" : "unreliable", draws: xs };
  }
  return out;
}

/** A made-up session for the demo and tests. `shape` is "balanced", "trend" or "double". */
export function sampleTrades({ seed = "sample", shape = "balanced", count = 9000, start = Date.UTC(2026, 0, 5, 14, 30) } = {}) {
  const random = rng(`${seed}-${shape}`);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const span = 6.5 * 3600e3;
  const out = [];
  let price = 100, time = start;
  for (let i = 0; i < count; i++) {
    const f = i / count;
    const centre = shape === "trend" ? 98.6 + 3.2 * f : shape === "double" ? (f < 0.5 ? 99.2 : 101) : 100;
    const pull = (centre - price) * 0.012;
    const step = pull + gauss() * 0.022;
    price += step;
    time += -Math.log(1 - random()) * (span / count) * (0.6 + 1.6 * Math.sin(Math.PI * f) ** 2) * 0.72;
    const side = random() < 0.5 + Math.max(-0.3, Math.min(0.3, step * 9)) ? 1 : -1;
    out.push({ time: Math.round(time), price: Number((Math.round(price / 0.01) * 0.01).toFixed(2)), size: Math.max(1, Math.round(Math.exp(1.1 + gauss() * 0.9))), side });
  }
  return out;
}

export function report(trades, { tick = suggestTick(trades), barMs = 15 * 60e3, share = 0.7, runs = 500, seed } = {}) {
  if (!(tick > 0) || !(barMs > 0)) throw new Error("The tick and bar length must be above zero");
  const vp = profile(trades, { tick, share });
  if (vp.rows.length > 20000) throw new Error("That tick is too small for this price range. Try a larger one.");
  const tp = timeProfile(trades, { tick, share });
  const bars = footprint(trades, { tick, barMs });
  const firm = stability(trades, { tick, share, runs, ...(seed ? { seed } : {}) });
  const p = (k) => Number((k * tick).toPrecision(12));
  const show = (k) => ({ price: p(k.level), low: p(k.low), high: p(k.high), held: Number(k.held.toFixed(3)), verdict: k.verdict });
  return {
    trades: trades.length, volume: vp.total, tick,
    levels: { pointOfControl: show(firm.poc), valueAreaHigh: show(firm.vah), valueAreaLow: show(firm.val) },
    timeProfile: { pointOfControl: p(tp.poc), valueAreaHigh: p(tp.vah), valueAreaLow: p(tp.val), openingRange: [p(tp.openingRange.low), p(tp.openingRange.high)] },
    delta: bars.at(-1).cumulative,
    stackedImbalances: bars.flatMap((b) => b.stacks.map((s) => ({ bar: new Date(b.start).toISOString(), side: s.side > 0 ? "buy" : "sell", from: p(s.from), to: p(s.to) }))),
    resamples: firm.runs,
  };
}
