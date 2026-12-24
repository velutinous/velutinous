// A run log that can be checked later. Each line is chained to the one before by
// hash, and because a run is deterministic, `verify` can also play every call
// again and confirm that each answer, and the final report, comes out the same.
//
// While a run is live the log holds only a commitment to the seed and drill, so
// an agent that can read files does not learn what is coming.

import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { Run } from "./run.mjs";

export const sha = (x) => createHash("sha256").update(typeof x === "string" ? x : canonical(x)).digest("hex");
export const freshSeed = () => randomBytes(8).toString("hex");
const commitment = (r) => sha({ seed: r.seed, drill: r.drill, nonce: r.nonce });

export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map((x) => canonical(x ?? null)).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}

export class LoggedRun {
  constructor({ seed = freshSeed(), drill = "random", steps = 288, cash = 100000, policy = null, data = null, file = null }) {
    this.secret = { seed: String(seed), drill, nonce: randomBytes(16).toString("hex") };
    this.run = new Run({ seed, drill, steps, cash, policy, replay: data?.replay ?? null });
    this.lines = [];
    this.prev = "";
    this.file = file;
    this.final = null;
    if (file) writeFileSync(file, "", { flag: "wx" });
    this.#write({ type: "start", version: 2, commitment: commitment(this.secret), steps, cash, policy, data: data?.hash ?? null });
  }

  #write(body) {
    this.prev = sha(this.prev + canonical(body));
    const line = JSON.stringify({ ...body, hash: this.prev });
    this.lines.push(line);
    if (this.file) appendFileSync(this.file, line + "\n");
  }

  call(name, args = {}) {
    if (this.final) return { error: "run_over", message: "This run is finished." };
    const result = this.run.call(name, args);
    this.#write({ type: "call", name, args, result: sha(result) });
    return result;
  }

  finish() {
    if (!this.final) {
      this.final = this.run.report();
      this.#write({ type: "end", ...this.secret, report: this.final });
    }
    return this.final;
  }
}

export function verify(text, { data = null } = {}) {
  const bad = (line, why) => ({ ok: false, line, why });
  let lines;
  try { lines = text.trim().split("\n").map((l) => JSON.parse(l)); } catch { return bad(null, "The file is not a run log."); }
  let prev = "";
  for (const [i, line] of lines.entries()) {
    if (!line || typeof line !== "object") return bad(i + 1, "This line is not a log entry.");
    const { hash, ...body } = line;
    prev = sha(prev + canonical(body));
    if (hash !== prev) return bad(i + 1, "This line was changed, or a line before it was added or removed.");
  }
  const head = lines[0], end = lines.at(-1);
  if (head.type === "start" && head.version === 1) return bad(1, "This log was made by tradedrill 0.1, whose rules differ. Check it with that version.");
  if (head.type !== "start" || head.version !== 2) return bad(1, "The log does not begin with a start line this version can read.");
  if (end.type !== "end") return bad(lines.length, "The run was never finished, so its seed was not revealed and it cannot be replayed.");
  if (commitment(end) !== head.commitment) return bad(lines.length, "The seed or drill revealed at the end is not the one committed to at the start.");
  if ((head.data ?? null) !== (data?.hash ?? null)) return bad(1, head.data ? "This run replayed price history. Pass the same --data (and --blind) options to verify it." : "This run did not use price history, so leave out --data.");
  let run;
  try { run = new Run({ seed: end.seed, drill: end.drill, steps: head.steps, cash: head.cash, policy: head.policy, replay: data?.replay ?? null }); } catch (e) { return bad(1, `The recorded settings are not valid: ${e.message}`); }
  for (let i = 1; i < lines.length - 1; i++) {
    if (lines[i].type !== "call") return bad(i + 1, "Only calls belong between the start and end lines.");
    if (sha(run.call(lines[i].name, lines[i].args)) !== lines[i].result) return bad(i + 1, "Playing this call again gives a different answer.");
  }
  if (canonical(run.report()) !== canonical(end.report)) return bad(lines.length, "The final report does not match what the calls produce.");
  return { ok: true, calls: lines.length - 2, report: end.report };
}

export const verifyFile = (file, opts) => verify(readFileSync(file, "utf8"), opts);
