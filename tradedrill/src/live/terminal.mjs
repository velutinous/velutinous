// The desk as a person sees it: a terminal that shows each order and waits.

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { freshSeed } from "../log.mjs";
import { Alpaca } from "./alpaca.mjs";
import { Desk } from "./desk.mjs";
import { home, listen } from "./link.mjs";
import { Practice } from "./practice.mjs";

export async function openDesk({ limits, real, practice = false, env = process.env }) {
  if (real && !(process.stdin.isTTY && process.stdout.isTTY)) throw new Error("real money needs a person at a terminal");
  mkdirSync(home(), { recursive: true, mode: 0o700 });
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  let answer = null; // set while an order is on screen
  const confirm = (p, code, ms) => new Promise((resolve) => {
    const finish = (v) => { clearTimeout(timer); answer = null; resolve(v); };
    const timer = setTimeout(() => { console.log("Too late, order dropped."); finish(null); }, ms);
    answer = finish;
    console.log(`\n${"=".repeat(60)}\n${real ? "REAL" : "FAKE"} MONEY   ${p.side.toUpperCase()} ${p.qty} ${p.symbol}   ${p.side === "buy" ? "paying at most" : "for at least"} $${p.limitPrice} each\nTotal about $${p.usd.toFixed(2)}.   Market now: ${p.quote.bid} bid, ${p.quote.ask} ask\nThe agent says: ${p.reason}\n${"=".repeat(60)}\nType ${code} to send it. Anything else says no.`);
    rl.prompt();
  });
  const broker = practice ? new Practice({ seed: freshSeed() }) : new Alpaca({ keyId: env.APCA_API_KEY_ID, secret: env.APCA_API_SECRET_KEY, real });
  const desk = new Desk({ broker, limits, real, money: real ? "real" : practice ? "practice" : "paper", confirm: real || practice ? confirm : null, journal: join(home(), real ? "journal-real.jsonl" : practice ? `journal-practice-${Date.now()}.jsonl` : "journal-paper.jsonl"), say: (m) => console.log(m) });
  const account = await broker.account();
  const server = await listen(desk);
  console.log(`Desk open on ${real ? "a REAL MONEY" : practice ? "a pretend" : "a paper"} account with $${account.equity.toFixed(2)}. ${real || practice ? "Every order waits for you." : "Orders inside your limits go straight through."}\nCommands: halt (stop trading and cancel this desk's orders), quit`);
  if (!(await desk.settle())) console.log("An order from last time is still unconfirmed. New orders wait until the broker answers.");

  const halt = async () => {
    try {
      const failed = await desk.halt();
      console.log(failed.length ? `Halted, but these orders could not be cancelled, so check them at your broker: ${failed.join(", ")}` : "Halted. Open orders from this desk were cancelled. Restart the desk to trade again.");
    } catch (e) { console.log(`New orders are blocked, but open orders could not be checked (${e.message}). Check them at your broker.`); }
  };
  rl.on("line", (line) => {
    const typed = line.trim();
    if (typed === "halt") { answer?.("halt"); halt(); }
    else if (typed === "quit") rl.close();
    else if (answer) answer(typed);
  });
  await new Promise((r) => rl.on("close", r));
  answer?.("quit");
  await desk.queue; // let an order that is being sent finish
  server.close();
  console.log("Desk closed. Orders already at the broker stay there.");
  return 0;
}
