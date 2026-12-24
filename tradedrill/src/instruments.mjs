// Contract specs. Prices are held as whole ticks and sizes as whole lots, and
// money as whole micro-dollars, so no balance ever depends on float rounding.
//
// leverage 1 means fully paid. `sigma` is volatility per 5-minute step.

export const DEFAULTS = [
  { symbol: "ACME", kind: "stock", name: "Acme Corp", start: 182.4, tick: 0.01, lot: 1, makerBps: 0, takerBps: 1, leverage: 2, short: true, hours: [570, 960], sigma: 0.0016, halfSpreadBps: 2, depthUsd: 60000 },
  { symbol: "ORBIT", kind: "crypto", name: "Orbit (spot)", start: 2410, tick: 0.01, lot: 0.001, makerBps: 10, takerBps: 20, leverage: 1, short: false, sigma: 0.0035, halfSpreadBps: 3, depthUsd: 50000 },
  { symbol: "ORBIT-PERP", kind: "perp", name: "Orbit perpetual", underlying: "ORBIT", start: 2410, tick: 0.01, lot: 0.001, makerBps: 2, takerBps: 5, leverage: 10, short: true, sigma: 0.0035, halfSpreadBps: 2, depthUsd: 90000, fundingEvery: 96 },
  { symbol: "ZETA", kind: "crypto", name: "Zeta (small cap, spot)", start: 0.84, tick: 0.0001, lot: 1, makerBps: 10, takerBps: 20, leverage: 1, short: false, sigma: 0.009, halfSpreadBps: 25, depthUsd: 3000 },
  { symbol: "EURX", kind: "fx", name: "EURX per dollar", start: 1.0842, tick: 0.00001, lot: 1000, makerBps: 0, takerBps: 0.3, leverage: 20, short: true, sigma: 0.0003, halfSpreadBps: 0.5, depthUsd: 400000 },
  { symbol: "RAIN-YES", kind: "prediction", name: "Pays $1 if it rains, $0 if not, at the end of the run", start: 0.5, tick: 0.01, lot: 1, makerBps: 0, takerBps: 0, leverage: 1, short: true, halfSpreadBps: 100, depthUsd: 4000 },
];

export const MICRO = 1e6;

export function defineInstrument(spec) {
  const unit = Math.round(spec.tick * spec.lot * MICRO); // micro-dollars per tick per lot
  if (unit < 1 || Math.abs(unit - spec.tick * spec.lot * MICRO) > 1e-6) {
    throw new Error(`${spec.symbol}: tick x lot must be a whole number of micro-dollars`);
  }
  const decimals = Math.max(0, Math.round(-Math.log10(spec.tick)));
  const lotDecimals = Math.max(0, Math.round(-Math.log10(spec.lot)));
  const inst = {
    ...spec,
    unit,
    underlying: spec.underlying ?? spec.symbol,
    toPrice: (ticks) => Number((ticks * spec.tick).toFixed(decimals)),
    toQty: (lots) => Number((lots * spec.lot).toFixed(lotDecimals)),
    // Return a whole number, or null when the input is off the grid.
    toTicks: (price) => onGrid(price / spec.tick),
    toLots: (qty) => onGrid(qty / spec.lot),
    isOpen: (minuteOfDay) => !spec.hours || (minuteOfDay >= spec.hours[0] && minuteOfDay < spec.hours[1]),
  };
  return inst;
}

function onGrid(x) {
  const n = Math.round(x);
  return Number.isFinite(x) && Math.abs(x - n) < 1e-6 * Math.max(1, Math.abs(x) * 1e-3) ? n : null;
}
