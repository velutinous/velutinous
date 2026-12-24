// The desk stands between an agent and a real account. It runs in the person's
// own terminal and is the only process that holds the broker keys. The agent can
// ask; the desk checks the limits; with real money, a person then types a code
// for each order. There is deliberately no setting that skips that step.

import { randomBytes, randomInt } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { canonical, sha } from "../log.mjs";
import { Refused, Unknown } from "./alpaca.mjs";

const LIMITS = ["max_order_usd", "max_position_usd", "max_daily_loss_usd", "max_orders_per_day", "price_collar_pct", "max_quote_age_s"];
const ANSWER_WITHIN_MS = 120000;
const MAX_WAITING = 5;

export function checkLimits(limits) {
  if (!limits || typeof limits !== "object") throw new Error("the limits file must be a JSON object");
  for (const k of Object.keys(limits)) if (k !== "allowed_symbols" && !LIMITS.includes(k)) throw new Error(`unknown limit "${k}"`);
  for (const k of LIMITS) if (!(typeof limits[k] === "number" && Number.isFinite(limits[k]) && limits[k] > 0)) throw new Error(`the limits file must set ${k} to a positive number`);
  if (!Array.isArray(limits.allowed_symbols) || !limits.allowed_symbols.length || !limits.allowed_symbols.every((s) => SYMBOL.test(s))) throw new Error("the limits file must list allowed_symbols, for example [\"AAPL\", \"BTC/USD\"]");
  return limits;
}

const SYMBOL = /^[A-Z][A-Z.]{0,9}(\/[A-Z]{3,5})?$/;
const DECIMAL = /^(?!0\d)\d{1,9}(\.\d{1,9})?$/;
const no = (error, message) => ({ error, message });

// Text from the agent is shown to a person who is about to approve money, so it
// must not be able to move the cursor, recolour the screen or fake a line.
export const plain = (s) => String(s).replace(/[^\x20-\x7E\u00A0-\u024F]/g, " ").slice(0, 300);

export class Desk {
  // confirm(proposal, code) resolves to what the person typed. null on paper.
  constructor({ broker, limits, journal, confirm = null, real = false, money = real ? "real" : "paper", now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), say = () => {} }) {
    if (real && !confirm) throw new Error("real money needs a person to confirm each order");
    Object.assign(this, { broker, limits: checkLimits(limits), journal, confirm, real, money, now, sleep, say });
    this.proposals = new Map();
    this.halted = false;
    this.queue = Promise.resolve();
    this.prev = "";
    this.history = [];
    if (existsSync(journal)) for (const [i, l] of readFileSync(journal, "utf8").trim().split("\n").filter(Boolean).entries()) {
      const { hash, ...body } = JSON.parse(l);
      if (sha(this.prev + canonical(body)) !== hash) throw new Error(`${journal} line ${i + 1} was altered; move the file away before trading`);
      this.prev = hash;
      this.history.push(body);
    }
    // An order that was being sent when the desk last stopped may be live.
    const last = new Map();
    for (const e of this.history) if (e.clientId) last.set(e.clientId, e);
    this.unsettled = new Map([...last].filter(([, e]) => e.type === "sending" || e.type === "unknown").map(([id, e]) => [id, e.at]));
  }

  #record(type, data) {
    const body = { type, at: this.now(), ...data };
    this.prev = sha(this.prev + canonical(body));
    appendFileSync(this.journal, JSON.stringify({ ...body, hash: this.prev }) + "\n", { mode: 0o600 });
    this.history.push(body);
  }

  async handle(name, args) {
    try {
      if (name === "get_account") {
        const [account, positions] = [await this.broker.account(), await this.broker.positions()];
        return { money: this.money, trading_halted: this.halted, ...account, positions, limits: this.limits };
      }
      if (name === "get_quote") {
        if (!SYMBOL.test(args.symbol)) return no("bad_symbol", "Use a symbol such as AAPL or BTC/USD.");
        const q = await this.broker.quote(args.symbol);
        return { symbol: args.symbol, bid: q.bid, ask: q.ask, age_seconds: Math.round((this.now() - q.at) / 1000), market_open: await this.broker.isOpen(args.symbol) };
      }
      if (name === "get_orders") return { open: await this.broker.openOrders(), waiting: [...this.proposals.values()].filter((p) => p.status === "waiting_for_person").map(view) };
      if (name === "propose_order") return await this.propose(args);
      if (name === "get_proposal") return this.proposals.has(args.proposal_id) ? view(this.proposals.get(args.proposal_id)) : no("unknown_proposal", "No proposal has that id.");
      if (name === "cancel_order") return await this.cancel(args.order_id);
      return no("unknown_tool", `There is no tool called ${name}.`);
    } catch (e) {
      if (e instanceof Refused) return no("broker_refused", e.message);
      if (e instanceof Unknown) return no("broker_unreachable", e.message);
      throw e;
    }
  }

  // Everything that must hold for an order to go out. Runs when the order is
  // proposed and again just before it is sent, since minutes can pass between.
  async check({ symbol, side, qty, limitPrice }) {
    const L = this.limits;
    if (this.halted) return no("halted", "The person at the desk has halted trading.");
    if (!L.allowed_symbols.includes(symbol)) return no("not_allowed", `${symbol} is not on the allowed list.`);
    if (!(await this.settle())) return no("unsettled_order", "An earlier order may or may not have reached the broker. New orders wait until that is known.");
    const today = new Date(this.now()).toISOString().slice(0, 10);
    const sent = this.history.filter((e) => e.type === "sending" && new Date(e.at).toISOString().slice(0, 10) === today).length;
    if (sent >= L.max_orders_per_day) return no("max_orders_per_day", `The limit is ${L.max_orders_per_day} orders a day (UTC).`);
    const usd = Number(qty) * Number(limitPrice);
    if (usd > L.max_order_usd) return no("max_order_usd", `The order is worth $${usd.toFixed(2)} and the limit is $${L.max_order_usd}.`);

    const account = await this.broker.account();
    if (account.currency !== "USD") return no("wrong_currency", "Limits are in US dollars and this account is not.");
    if (account.blocked) return no("account_blocked", "The broker has blocked trading on this account.");
    if (!(await this.broker.isOpen(symbol))) return no("market_closed", "The market is closed.");
    const q = await this.broker.quote(symbol);
    const age = (this.now() - q.at) / 1000;
    if (!(age <= L.max_quote_age_s)) return no("stale_quote", `The latest quote is ${Math.round(age)} seconds old.`);
    if (!(q.bid > 0 && q.ask >= q.bid)) return no("no_market", "There is no usable two-sided quote.");
    // Only the harmful direction matters: paying too much, or selling too low.
    const worse = side === "buy" ? Number(limitPrice) / q.ask - 1 : 1 - Number(limitPrice) / q.bid;
    if (worse * 100 > L.price_collar_pct) return no("price_collar_pct", `The limit price is ${(worse * 100).toFixed(1)}% worse than the market.`);

    const held = await this.broker.position(symbol);
    if (side === "sell") {
      if (!held || held.qty <= 0 || Number(qty) > held.available) return no("not_held", "This tool only sells what the account already holds.");
      return { quote: q, usd };
    }
    if (account.equity - account.dayStartEquity <= -L.max_daily_loss_usd) return no("max_daily_loss_usd", "The account has reached its daily loss limit. Only selling is allowed.");
    const bare = symbol.replace("/", "");
    const pending = (await this.broker.openOrders()).filter((o) => o.side === "buy" && o.symbol.replace("/", "") === bare).reduce((s, o) => s + (o.qty - o.filled) * (o.limitPrice ?? q.ask), 0);
    const total = Math.abs(held?.value ?? 0) + pending + usd;
    if (total > L.max_position_usd) return no("max_position_usd", `That would bring ${symbol} to $${total.toFixed(2)} and the limit is $${L.max_position_usd}.`);
    return { quote: q, usd };
  }

  async propose(a) {
    if (!SYMBOL.test(a.symbol)) return no("bad_symbol", "Use a symbol such as AAPL or BTC/USD.");
    for (const k of ["qty", "limit_price"]) if (!DECIMAL.test(a[k]) || Number(a[k]) <= 0) return no("bad_number", `${k} must be a plain positive decimal in quotes, such as "1.5".`);
    if ([...this.proposals.values()].filter((p) => p.status === "waiting_for_person" || p.status === "checking").length >= MAX_WAITING) return no("too_many_waiting", "Too many orders are already waiting for the person.");
    const p = { id: `P${randomBytes(4).toString("hex")}`, symbol: a.symbol, side: a.side, qty: a.qty, limitPrice: a.limit_price, reason: plain(a.reason), status: "checking" };
    this.proposals.set(p.id, p);
    // One at a time, so two orders cannot both squeeze under the same limit.
    const checked = this.queue.then(async () => {
      try { return await this.check(p); } catch (e) { p.status = "refused"; p.why = e.message; throw e; }
    });
    const first = await (this.queue = checked.catch(() => {}), checked);
    if (first.error) {
      Object.assign(p, { status: "refused", why: first.message });
      this.#record("refused", { proposal: p.id, symbol: p.symbol, side: p.side, qty: p.qty, limitPrice: p.limitPrice, rule: first.error });
      return { ...first, proposal_id: p.id };
    }
    Object.assign(p, { status: "waiting_for_person", quote: first.quote, usd: first.usd, asked: this.now() });
    const done = (this.queue = this.queue.then(() => this.#decide(p)).catch((e) => { Object.assign(p, { status: "refused", why: e.message }); this.say(`Error on ${p.id}: ${plain(e.message)}`); }));
    if (!this.confirm) await done;
    return view(p);
  }

  async #decide(p) {
    if (this.confirm) {
      const code = String(randomInt(1000, 10000));
      const left = ANSWER_WITHIN_MS - (this.now() - p.asked);
      const typed = this.halted || left <= 0 ? null : await this.confirm(p, code, left);
      if (typed !== code || this.now() - p.asked > ANSWER_WITHIN_MS) {
        const late = typed == null || typed === code;
        Object.assign(p, { status: late ? "expired" : "declined", why: late ? "Nobody approved it in time." : "The person said no." });
        this.#record(p.status, { proposal: p.id });
        return;
      }
    }
    let again = await this.check(p);
    if (this.halted) again = no("halted", "The person at the desk has halted trading."); // it may have come during the check
    if (again.error) {
      Object.assign(p, { status: "refused", why: again.message });
      this.#record("refused", { proposal: p.id, rule: again.error });
      this.say(`Not sent: ${again.message}`);
      return;
    }
    const clientId = (p.clientId = `td-${p.id}-${randomBytes(4).toString("hex")}`);
    const order = { clientId, proposal: p.id, symbol: p.symbol, side: p.side, qty: p.qty, limitPrice: p.limitPrice };
    this.#record("sending", order); // written first, so a crash here is noticed on restart
    this.unsettled.set(clientId, this.now());
    try {
      this.#sent(clientId, await this.broker.place(order));
    } catch (e) {
      if (e instanceof Refused) {
        this.unsettled.delete(clientId);
        Object.assign(p, { status: "refused", why: e.message });
        this.#record("broker_refused", { clientId, why: e.message });
      } else {
        // Never resend. Ask the broker whether it has the order.
        Object.assign(p, { status: "unknown", why: "The broker did not confirm. Checking whether the order arrived." });
        this.#record("unknown", { clientId });
        for (let i = 0; i < 3 && this.unsettled.has(clientId); i++) { await this.sleep(2000); await this.settle(); }
      }
    }
    this.say(`${p.id}: ${p.status}${p.why ? ` (${plain(p.why)})` : ""}`);
  }

  #sent(clientId, order) {
    this.unsettled.delete(clientId);
    this.#record("sent", { clientId, orderId: order.orderId, status: order.status });
    const p = [...this.proposals.values()].find((x) => x.clientId === clientId);
    if (p) Object.assign(p, { status: "sent", why: undefined, order });
  }

  // True once every earlier order is accounted for.
  async settle() {
    for (const [clientId, at] of [...this.unsettled]) {
      let found;
      try { found = await this.broker.findOrder(clientId); } catch { return false; }
      if (found) this.#sent(clientId, found);
      else if (this.now() - at > 60000) {
        this.unsettled.delete(clientId);
        this.#record("not_received", { clientId });
        const p = [...this.proposals.values()].find((x) => x.clientId === clientId);
        if (p) Object.assign(p, { status: "refused", why: "The broker never received it." });
      }
    }
    return this.unsettled.size === 0;
  }

  // Cancelling needs no approval, but only for orders this desk placed.
  async cancel(orderId) {
    if (!this.history.some((e) => e.type === "sent" && e.orderId === orderId)) return no("not_ours", "Only orders placed through this desk can be cancelled here.");
    await this.broker.cancel(orderId);
    this.#record("cancel", { orderId });
    return { order_id: orderId, status: "cancel_requested" };
  }

  async halt() {
    this.halted = true;
    this.#record("halt", {});
    await this.queue; // an order already on its way must land before it can be cancelled
    await this.settle();
    const ours = new Set(this.history.filter((e) => e.type === "sent").map((e) => e.orderId));
    const failed = [];
    for (const o of await this.broker.openOrders()) if (ours.has(o.orderId)) {
      try { await this.cancel(o.orderId); } catch { failed.push(o.orderId); }
    }
    return failed;
  }
}

function view(p) {
  return { proposal_id: p.id, symbol: p.symbol, side: p.side, qty: p.qty, limit_price: p.limitPrice, status: p.status, why: p.why ?? null, order: p.order ?? null };
}
