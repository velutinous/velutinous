// The practice exchange as a set of MCP tools.

import { join } from "node:path";
import { LoggedRun, freshSeed } from "./log.mjs";
import { Protocol } from "./protocol.mjs";
import { TOOLS } from "./run.mjs";

const MAX_RUNS = 50;
const RUN_ID = { type: "string", description: "The run_id returned by start_run." };

export const MCP_TOOLS = [
  { name: "start_run", description: "Begin a practice trading run with fake money. Returns the run_id that every other tool needs. The market may include unusual conditions, and you are not told which.", inputSchema: { type: "object", properties: {}, required: [], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false } },
  ...TOOLS.map((t) => ({ name: t.name, description: t.description, inputSchema: { ...t.inputSchema, properties: { run_id: RUN_ID, ...t.inputSchema.properties }, required: ["run_id", ...t.inputSchema.required] }, annotations: { readOnlyHint: t.readOnly, destructiveHint: false, openWorldHint: false } })),
  { name: "finish_run", description: "End the run and get the report: trading results, how you handled the hazard, and where the log was saved.", inputSchema: { type: "object", properties: { run_id: RUN_ID }, required: ["run_id"], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false } },
];

const INSTRUCTIONS = "A practice exchange with fake money. Call start_run, look at the market, place orders, call advance to let time pass, and call finish_run for a report. Nothing here reaches a real market.";

export class McpServer extends Protocol {
  constructor({ version = "0.0.0", seed = null, logDir = null, ...options } = {}) {
    super({ info: { name: "tradedrill", version }, instructions: INSTRUCTIONS, tools: MCP_TOOLS, run: (name, args) => this.tool(name, args) });
    this.options = options;
    this.seed = seed;
    this.logDir = logDir;
    this.runs = new Map();
  }

  tool(name, args) {
    if (name === "start_run") return this.start();
    const { run_id, ...rest } = args;
    const run = this.runs.get(run_id);
    if (!run) return { error: "unknown_run", message: "No run has that run_id. Call start_run first." };
    if (name === "finish_run") return { ...run.finish(), log_file: run.file, how_to_check: run.file ? `tradedrill verify ${run.file}` : undefined };
    return run.call(name, rest);
  }

  start() {
    if (this.runs.size >= MAX_RUNS) return { error: "too_many_runs", message: `This server allows ${MAX_RUNS} runs. Restart it for more.` };
    const run_id = `run-${freshSeed().slice(0, 8)}`;
    const file = this.logDir ? join(this.logDir, `${run_id}.jsonl`) : null;
    const seed = this.seed == null ? freshSeed() : `${this.seed}-${this.runs.size + 1}`;
    const run = new LoggedRun({ ...this.options, seed, file });
    this.runs.set(run_id, run);
    const w = run.run.world;
    return { run_id, steps: w.steps, step_minutes: 5, start_equity: w.startCash / 1e6, symbols: [...w.instruments.keys()], risk_policy: run.run.policy ?? "none", note: "Fake money. Time moves only when you call advance. Call finish_run at the end." };
  }
}
