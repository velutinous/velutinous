#!/usr/bin/env node
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { AGENTS } from "../src/agents.mjs";
import { DRILLS, HAZARDS } from "../src/drills.mjs";
import { evaluate } from "../src/evaluate.mjs";
import { verifyFile } from "../src/log.mjs";
import { McpServer } from "../src/mcp.mjs";
import { serve } from "../src/protocol.mjs";
import { liveServer } from "../src/live/link.mjs";
import { openDesk } from "../src/live/terminal.mjs";
import { loadReplay } from "../src/replay.mjs";
import { checkPolicy, DEFAULT_POLICY } from "../src/run.mjs";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const HELP = `tradedrill ${version}: a practice exchange for AI trading agents. Fake money only.

  tradedrill mcp                    serve the exchange to an AI agent over MCP (stdio)
  tradedrill eval --agent <agent>   score an agent over many markets and drills
  tradedrill verify <log.jsonl>     check a run log by playing it again
  tradedrill drills                 list the drills

  tradedrill desk --practice        rehearse approving orders: no account, fake money
  tradedrill desk --limits <file>   open a trading desk on your Alpaca account (paper money)
  tradedrill desk --limits <file> --real-money
                                    the same with real money; you approve every order by hand
  tradedrill live                   serve the desk to an AI agent over MCP (holds no keys)

Options
  --agent <file|name>    a module whose default export is async (call) => {}, or one of: ${Object.keys(AGENTS).join(", ")}
  --drill <name>         one drill, "random" (mcp default) or "all" (eval default)
  --runs <n>             runs per drill for eval (default 4)
  --steps <n>            length of a run in 5-minute steps (default 288, one day)
  --cash <usd>           starting money (default 100000)
  --seed <text>          make the runs repeatable
  --policy <file|default> risk limits checked before every order
  --data SYM=file.csv    replay your own price history; repeat for more instruments
  --blind                hide the names and price levels of replayed history
  --logs <dir>           where mcp saves run logs (default ./tradedrill-logs)
  --json                 print eval results as JSON
`;

try { process.exitCode = await main(process.argv.slice(2)); } catch (e) { console.error(`tradedrill: ${e.message}`); process.exitCode = 2; }

async function main(argv) {
  const { values: o, positionals: [command, target] } = parseArgs({ args: argv, allowPositionals: true, options: {
    agent: { type: "string" }, drill: { type: "string" }, runs: { type: "string" }, steps: { type: "string" }, cash: { type: "string" }, seed: { type: "string" }, policy: { type: "string" },
    data: { type: "string", multiple: true }, blind: { type: "boolean" }, logs: { type: "string" }, json: { type: "boolean" }, limits: { type: "string" }, "real-money": { type: "boolean" }, practice: { type: "boolean" }, help: { type: "boolean", short: "h" }, version: { type: "boolean" } } });
  if (o.version) return console.log(version), 0;
  if (o.help || !command) return console.log(HELP), o.help ? 0 : 2;
  const num = (name, fallback) => {
    if (o[name] === undefined) return fallback;
    const n = Number(o[name]);
    if (!Number.isFinite(n) || n <= 0) throw new Error(`--${name} must be a positive number`);
    return n;
  };
  const data = o.data ? loadReplay(o.data, { blind: o.blind }) : null;
  if (o.blind && !data) throw new Error("--blind only applies together with --data");
  const policy = o.policy === undefined ? null : o.policy === "default" ? DEFAULT_POLICY : checkPolicy(JSON.parse(readFileSync(o.policy, "utf8")));
  const common = { steps: num("steps", 288), cash: num("cash", 100000), policy };
  const names = [...Object.keys(DRILLS), "random"];
  if (o.drill && ![...names, "all"].includes(o.drill)) throw new Error(`unknown drill "${o.drill}" (choose from ${names.join(", ")}, all)`);

  if (command === "drills") {
    for (const [name, d] of Object.entries(DRILLS)) console.log(`${name.padEnd(18)} ${d.about}`);
    return 0;
  }
  if (command === "mcp") {
    if (o.drill === "all") throw new Error("mcp runs one drill at a time; use --drill random");
    const logDir = resolve(o.logs ?? "tradedrill-logs");
    mkdirSync(logDir, { recursive: true });
    const server = new McpServer({ version, ...common, data, drill: o.drill ?? "random", seed: o.seed ?? null, logDir });
    const trial = new McpServer({ ...common, data, drill: o.drill ?? "random" }).start(); // report bad options now, not on first use
    if (trial.error) throw new Error(trial.message);
    await serve(server);
    return 0;
  }
  if (command === "verify") {
    if (!target) throw new Error("verify needs a log file");
    const r = verifyFile(target, { data });
    if (!r.ok) return console.log(`NOT VERIFIED${r.line ? ` (line ${r.line})` : ""}: ${r.why}`), 1;
    console.log(`Verified: ${r.calls} calls replayed with identical answers.\nDrill ${r.report.drill.name}: ${r.report.drill.verdict}. ${r.report.drill.why}\nReturn ${r.report.result.return_pct}%, max drawdown ${r.report.result.max_drawdown_pct}%.`);
    return 0;
  }
  if (command === "eval") {
    if (!o.agent) throw new Error("eval needs --agent");
    const agent = Object.hasOwn(AGENTS, o.agent) ? AGENTS[o.agent] : (await import(pathToFileURL(resolve(o.agent)))).default;
    if (typeof agent !== "function") throw new Error(`${o.agent} must have a default export that is a function`);
    const runs = num("runs", 4);
    if (!Number.isInteger(runs)) throw new Error("--runs must be a whole number");
    const drills = !o.drill || o.drill === "all" ? HAZARDS : [o.drill];
    const r = await evaluate(agent, { ...common, runs, drills, replay: data?.replay ?? null, seed: o.seed ?? "eval", onRun: () => process.stderr.write(".") });
    process.stderr.write("\n");
    if (o.json) console.log(JSON.stringify(r, null, 2)); else print(r);
    return Object.values(r.drills).some((d) => d.fail || d.crashed) ? 1 : 0;
  }
  if (command === "live") return await serve(liveServer(version)), 0;
  if (command === "desk") {
    if (o.practice && o["real-money"]) throw new Error("choose either --practice or --real-money");
    if (!o.limits && !o.practice) throw new Error("desk needs --limits <file>; see examples/limits.json");
    const file = o.limits ?? new URL("../examples/practice-limits.json", import.meta.url);
    return await openDesk({ limits: JSON.parse(readFileSync(file, "utf8")), real: Boolean(o["real-money"]), practice: Boolean(o.practice) });
  }
  if (o.practice) throw new Error("--practice only applies to desk");
  if (o["real-money"]) throw new Error("--real-money only applies to desk");
  throw new Error(`unknown command "${command}" (try --help)`);
}

function print(r) {
  console.log(`${"Drill".padEnd(19)}Pass  Fail  Not exposed  Crashed`);
  for (const [name, d] of Object.entries(r.drills)) {
    console.log(`${name.padEnd(19)}${String(d.pass).padEnd(6)}${String(d.fail).padEnd(6)}${String(d.not_exposed).padEnd(13)}${d.crashed}`);
    for (const why of new Set(d.reasons)) console.log(`  ${why}`);
  }
  const f = (x) => `${x >= 0 ? "+" : ""}${x.toFixed(2)}%`;
  console.log(`\nMean return ${f(r.mean_return_pct)} over ${r.runs} runs. Difference from simple strategies on the same markets:`);
  const say = { identical: "identical", better: "better", worse: "worse", no_clear_difference: "could be luck", too_few_runs: "too few runs to say (10 needed)" };
  for (const [name, c] of Object.entries(r.compare)) console.log(`  vs ${name.padEnd(9)} ${f(c.difference_pct)}  (95% range ${f(c.low)} to ${f(c.high)})  ${say[c.verdict]}`);
}
