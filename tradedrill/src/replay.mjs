// Load real price history from CSV so a run can replay it, one row per step.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const KINDS = {
  stock: { tick: 0.01, lot: 1, makerBps: 0, takerBps: 1, leverage: 2, short: true, halfSpreadBps: 2 },
  crypto: { tick: 0.01, lot: 0.001, makerBps: 10, takerBps: 20, leverage: 1, short: false, halfSpreadBps: 3 },
};

// sources: ["AAPL=prices.csv", "BTC=btc.csv:crypto"]
// blind hides the name and rescales prices to 100, so a model cannot recognise
// the period and trade from memory of what happened next.
export function loadReplay(sources, { blind = false } = {}) {
  const hash = createHash("sha256");
  const replay = sources.map((src, i) => {
    const m = /^([^=]+)=(.+?)(?::(stock|crypto))?$/.exec(src);
    if (!m) throw new Error(`cannot read --data "${src}": use SYMBOL=file.csv or SYMBOL=file.csv:crypto`);
    const [, symbol, file, kind = "stock"] = m;
    const text = readFileSync(file, "utf8");
    hash.update(`${symbol}|${kind}|${blind}|${text}\n`);
    const closes = parseCloses(text, file);
    const name = blind ? `ASSET-${i + 1}` : symbol;
    const spec = { symbol: name, name, kind, ...KINDS[kind], sigma: 0, depthUsd: 50000 };
    if (!blind && Math.min(...closes) < 1) Object.assign(spec, { tick: 0.0001, lot: 1 });
    return { spec, closes, blind };
  });
  if (new Set(replay.map((r) => r.spec.symbol)).size !== replay.length) throw new Error("each --data symbol must be different");
  return { replay, hash: hash.digest("hex") };
}

export function parseCloses(text, file = "csv") {
  const rows = text.replace(/^\uFEFF/, "").trim().split(/\r?\n/).map((l) => l.split(",").map((c) => c.trim().replace(/^"|"$/g, "")));
  const col = rows[0].findIndex((h) => /^close$/i.test(h));
  if (col === -1) throw new Error(`${file}: no "close" column in the header row`);
  return rows.slice(1).map((r, i) => {
    const v = r[col] ? Number(r[col]) : NaN;
    if (!(Number.isFinite(v) && v > 0)) throw new Error(`${file}: row ${i + 2} has no usable close price`);
    return v;
  });
}
