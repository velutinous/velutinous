// The four tools as plain functions. The command line and the MCP server both call these.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import * as tape from "./tapelens/engine.mjs";
import * as spread from "./spreadlab/engine.mjs";
import * as sign from "./signlens/engine.mjs";
import * as sound from "./soundbench/engine.mjs";

const number = { type: "number" }, string = { type: "string" };
const write = (path, data, overwrite) => {
  if (!overwrite && existsSync(path)) throw new Error(`${path} already exists. Choose another name`);
  writeFileSync(path, data, { flag: overwrite ? "w" : "wx" });
};

export const tools = {
  tapelens: {
    description: "Read a CSV of trades (time, price, size, optional side). Returns the volume profile levels with a check on how firm each one is, the time profile, net buying and stacked imbalances.",
    input: { file: { ...string, description: "Path to the CSV file" }, sample: { ...string, enum: ["balanced", "trend", "double"], description: "Use a made-up session instead of a file" }, tick: { ...number, description: "Price step" }, minutes: { ...number, description: "Bar length, 15 by default" } },
    run({ file, sample, tick, minutes = 15 }) {
      if (!file && !sample) throw new Error("Give a CSV file, or sample: balanced, trend or double");
      const { trades, inferred } = file ? tape.parseTrades(readFileSync(file, "utf8")) : { trades: tape.sampleTrades({ shape: sample }), inferred: 0 };
      return { source: file ?? `made-up session (${sample})`, sidesInferred: inferred, ...tape.report(trades, { ...(tick !== undefined ? { tick } : {}), barMs: minutes * 60e3 }) };
    },
  },
  spreadlab: {
    description: "Compare market-making strategies on the same simulated markets. Returns profit with a 95% range, split into what each fill earned and what holding stock cost. Simulation only: it places no orders.",
    input: { sessions: { ...number, description: "Markets to play, 40 by default" }, informed: { ...number, description: "Chance per step that a better-informed trader acts, 0 to 1" }, volatility: number, halfSpread: number, latency: number, maxPosition: number, steps: number, seed: string },
    run({ sessions = 40, ...options }) {
      const r = spread.compare(Object.keys(spread.strategies), options, sessions);
      return { ...r, rows: r.rows.map(({ totals, ...row }) => row) };
    },
  },
  signlens: {
    description: "Explain an Ethereum wallet request before it is signed: typed data, a transaction, call data, raw transaction bytes or a JSON-RPC request. Reads only. Never send it a private key.",
    input: { request: { ...string, description: "The request as JSON text or hex" }, file: { ...string, description: "Or a file that holds it" }, chainId: { ...number, description: "The network you are on" }, names: { type: "object", description: "Addresses you trust, as {address: label}" } },
    run({ request, file, chainId, names }) {
      if (!request && !file) throw new Error("Give the request, or a file that holds it");
      return JSON.parse(sign.toJson(sign.explain(request ?? readFileSync(file, "utf8"), { chainId, names })));
    },
  },
  soundbench: {
    description: "Measure a WAV file (loudness, loudness range, true peak, clipping, hum), and if an output path is given, clean and master it to a loudness target. Never overwrites a file.",
    input: { file: { ...string, description: "Path to a WAV file" }, out: { ...string, description: "Where to write the mastered WAV" }, lufs: { ...number, description: "Loudness target, -14 by default" }, peak: { ...number, description: "True peak ceiling in dBTP, -1 by default" }, noise: { ...number, description: "Steady noise reduction in dB, 0 to 40" }, hum: { type: "boolean", description: "Remove mains hum" }, bits: { ...number, enum: [16, 24] } },
    run({ file, out, bits = 24, ...options }) {
      if (!file) throw new Error("Give a WAV file");
      const audio = sound.readWav(readFileSync(file));
      if (!out) return { file, ...sound.measure(audio), hum: sound.findHum(audio) };
      if (existsSync(out)) throw new Error(`${out} already exists. Choose another name`);
      const { audio: done, ...rest } = sound.master(audio, options);
      write(out, sound.writeWav(done, bits));
      return { file, out, ...rest };
    },
  },
};

/** Check arguments against a tool's inputs, so mistakes get a clear answer. */
export function call(name, args = {}) {
  if (!Object.hasOwn(tools, name)) throw new Error(`There is no tool called "${name}". Choose from ${Object.keys(tools).join(", ")}`);
  const { input, run } = tools[name];
  for (const [k, v] of Object.entries(args)) {
    if (!Object.hasOwn(input, k)) throw new Error(`${name} has no option "${k}". It takes ${Object.keys(input).join(", ")}`);
    if (typeof v !== input[k].type || v === null || Number.isNaN(v)) throw new Error(`"${k}" should be a ${input[k].type}`);
    if (input[k].enum && !input[k].enum.includes(v)) throw new Error(`"${k}" should be one of ${input[k].enum.join(", ")}`);
  }
  return run(args);
}
