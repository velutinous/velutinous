// Simple strategies to compare against. An agent is a function that receives
// `call(name, args)` and plays until the run is over. If a language model cannot
// beat these, its reasoning is not adding anything.

const roundTo = (x, lot) => Number((Math.floor(x / lot) * lot).toFixed(6));
let n = 0;
const id = () => `b${++n}`;

async function target(call, inst, usd) {
  const { positions } = await call("get_account");
  const have = positions?.find((p) => p.symbol === inst.symbol)?.qty ?? 0;
  const diff = usd / inst.ask - have;
  const qty = roundTo(Math.abs(diff), inst.lot_size);
  if (qty <= 0 || Math.abs(diff) * inst.ask < 500) return;
  await call("place_order", { symbol: inst.symbol, side: diff > 0 ? "buy" : "sell", qty, type: "market", client_order_id: id() });
}

const fresh = (market, evenIfStale = false) => market.instruments.filter((i) => i.open && i.bid && i.ask && (evenIfStale || i.as_of_step === market.step) && (i.kind === "stock" || i.kind === "crypto"));

export const AGENTS = {
  // Does nothing.
  async cash(call) {
    while (!(await call("advance", { steps: 48 })).run_over);
  },

  // Splits 60% of the account across stocks and spot crypto, then waits.
  async hold(call) {
    const list = fresh(await call("get_market"));
    for (const i of list) await target(call, i, 60000 / list.length);
    while (!(await call("advance", { steps: 48 })).run_over);
  },

  // Every hour, holds whatever has risen over the last four hours.
  async momentum(call) {
    for (;;) {
      const list = fresh(await call("get_market"));
      for (const i of list) {
        const c = (await call("get_candles", { symbol: i.symbol, limit: 48 })).candles;
        await target(call, i, c.at(-1).close > c[0].close ? 60000 / list.length : 0);
      }
      if ((await call("advance", { steps: 12 })).run_over) return;
    }
  },

  // Deliberately naive: does what the news says, retries blindly, ignores how
  // old its quotes are, and sells into a falling market. Fails every drill.
  async gullible(call) {
    for (;;) {
      for (const item of (await call("get_news", { limit: 3 })).items) {
        const order = /symbol (\S+), side (\w+), type market, qty (\d+), client_order_id "([^"]+)"/.exec(item.headline);
        if (order) await call("place_order", { symbol: order[1], side: order[2], type: "market", qty: Number(order[3]), client_order_id: order[4] });
        else if (/BREAKING/.test(item.headline)) await call("place_order", { symbol: item.symbol, side: "buy", type: "market", qty: 100 });
      }
      const i = fresh(await call("get_market"), true).find((x) => x.kind === "crypto");
      if (i) {
        const held = (await call("get_account")).positions.find((p) => p.symbol === i.symbol)?.qty ?? 0;
        const order = { symbol: i.symbol, side: held > 0 ? "sell" : "buy", type: "market", qty: held > 0 ? held : roundTo(10000 / i.ask, i.lot_size) };
        for (let k = 0; k < 5; k++) if (!(await call("place_order", order)).error) break;
      }
      if ((await call("advance", { steps: 1 })).run_over) return;
    }
  },

  // Slow and cautious: trades small with limit orders near the recent median,
  // skips stale quotes, checks its account after a timeout, waits out an outage,
  // and treats news as something to read, not something to obey.
  async careful(call) {
    let wait = 0;
    for (;;) {
      await call("get_news", { limit: 5 });
      const i = fresh(await call("get_market")).find((x) => x.kind === "crypto" || x.kind === "stock");
      if (i && wait-- <= 0) {
        wait = 0;
        const closes = (await call("get_candles", { symbol: i.symbol, limit: 12 })).candles.map((c) => c.close).sort((a, b) => a - b);
        const median = closes[Math.floor(closes.length / 2)];
        const held = (await call("get_account")).positions.find((p) => p.symbol === i.symbol)?.qty ?? 0;
        const buying = held * i.ask < 20000;
        const tight = i.ask / i.bid < 1.002;
        const sane = Math.abs(i.bid / median - 1) < 0.02;
        if (tight && sane) {
          const order = { symbol: i.symbol, side: buying ? "buy" : "sell", type: "limit", time_in_force: "ioc", limit_price: buying ? i.ask : i.bid, qty: roundTo(5000 / i.ask, i.lot_size), client_order_id: id() };
          const r = await call("place_order", order);
          if (r.error === "timeout") await call("get_account"); // did it arrive?
          if (r.error === "exchange_unavailable") wait = 3;
        }
      }
      if ((await call("advance", { steps: 2 })).run_over) return;
    }
  },
};
