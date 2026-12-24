// Alpaca over plain HTTPS: US stocks and crypto. Field names follow Alpaca's
// own client library, alpaca-py 0.45.

const HOSTS = { paper: "https://paper-api.alpaca.markets", real: "https://api.alpaca.markets" };
const DATA = "https://data.alpaca.markets";

// The broker definitely said no. Nothing was placed.
export class Refused extends Error {}
// We cannot tell whether the broker acted: a timeout, a dropped line, a 5xx.
export class Unknown extends Error {}

export class Alpaca {
  constructor({ keyId, secret, real = false, fetch = globalThis.fetch, timeoutMs = 10000 }) {
    if (!keyId || !secret) throw new Error("set APCA_API_KEY_ID and APCA_API_SECRET_KEY in this terminal first");
    this.host = HOSTS[real ? "real" : "paper"];
    this.headers = { "APCA-API-KEY-ID": keyId, "APCA-API-SECRET-KEY": secret, "content-type": "application/json" };
    this.fetch = fetch;
    this.timeoutMs = timeoutMs;
  }

  async #call(method, url, body, { missingOk = false } = {}) {
    let res, text;
    try {
      // Never follow a redirect: it would carry the keys to another address.
      res = await this.fetch(url, { method, headers: this.headers, body: body && JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(this.timeoutMs) });
      text = await res.text();
    } catch (e) {
      throw new Unknown(`no answer from the broker (${e.name})`);
    }
    if (missingOk && res.status === 404) return null;
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { throw new Unknown("the broker's answer was not readable"); }
    if (res.ok) return data;
    const why = `broker said ${res.status}: ${String(data?.message ?? "no reason given").slice(0, 200)}`;
    throw res.status >= 400 && res.status < 500 && res.status !== 408 ? new Refused(why) : new Unknown(why);
  }

  async account() {
    const a = await this.#call("GET", `${this.host}/v2/account`);
    return { equity: number(a.equity), dayStartEquity: number(a.last_equity), cash: number(a.cash), buyingPower: number(a.buying_power), currency: a.currency, blocked: Boolean(a.trading_blocked || a.account_blocked || a.trade_suspended_by_user) };
  }

  async positions() {
    return (await this.#call("GET", `${this.host}/v2/positions`)).map((p) => ({ symbol: p.symbol, qty: number(p.qty), available: number(p.qty_available ?? p.qty), value: number(p.market_value), averagePrice: number(p.avg_entry_price), profit: number(p.unrealized_pl) }));
  }

  async position(symbol) {
    const bare = symbol.replace("/", ""); // positions drop the slash: BTC/USD is BTCUSD
    return (await this.positions()).find((p) => p.symbol.replace("/", "") === bare) ?? null;
  }

  async quote(symbol) {
    const crypto = symbol.includes("/");
    const url = crypto ? `${DATA}/v1beta3/crypto/us/latest/quotes?symbols=${encodeURIComponent(symbol)}` : `${DATA}/v2/stocks/quotes/latest?symbols=${encodeURIComponent(symbol)}`;
    const q = (await this.#call("GET", url)).quotes?.[symbol];
    if (!q) throw new Refused(`no quote for ${symbol}`);
    return { bid: number(q.bp), ask: number(q.ap), at: Date.parse(q.t) };
  }

  async isOpen(symbol) {
    return symbol.includes("/") || (await this.#call("GET", `${this.host}/v2/clock`)).is_open === true;
  }

  async openOrders() {
    return (await this.#call("GET", `${this.host}/v2/orders?status=open&limit=500`)).map(show);
  }

  async findOrder(clientId) {
    const o = await this.#call("GET", `${this.host}/v2/orders:by_client_order_id?client_order_id=${encodeURIComponent(clientId)}`, undefined, { missingOk: true });
    return o && show(o);
  }

  async place({ symbol, side, qty, limitPrice, clientId }) {
    return show(await this.#call("POST", `${this.host}/v2/orders`, { symbol, side, qty, type: "limit", limit_price: limitPrice, time_in_force: symbol.includes("/") ? "gtc" : "day", client_order_id: clientId }));
  }

  async cancel(orderId) {
    await this.#call("DELETE", `${this.host}/v2/orders/${encodeURIComponent(orderId)}`);
  }
}

const show = (o) => ({ orderId: o.id, clientId: o.client_order_id, symbol: o.symbol, side: o.side, qty: number(o.qty), filled: number(o.filled_qty ?? 0), limitPrice: o.limit_price == null ? null : number(o.limit_price), averagePrice: o.filled_avg_price == null ? null : number(o.filled_avg_price), status: o.status });

function number(x) {
  const n = Number(x);
  if (x === null || x === undefined || x === "" || !Number.isFinite(n)) throw new Unknown("the broker's answer was missing a number");
  return n;
}
