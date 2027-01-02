#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { call, tools } from "./tools.mjs";

const help = `workbench <tool> [options]

  tapelens <trades.csv> [--tick 0.5] [--minutes 15]     Which price levels matter, and how firm they are
  spreadlab [--informed 0.1] [--sessions 40]            Compare market-making strategies
  signlens <request.json | 0x...> [--chainId 1]         What a wallet request does before you sign it
  soundbench <in.wav> [--out out.wav] [--lufs -14]      Measure or master a recording
  mcp                                                   Offer all four to an AI agent

No file to hand? Try: tapelens --sample double
Use - as the file to read from standard input with signlens. Add --json for the full result.`;

function parse(name, argv) {
  const input = tools[name].input, args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) {
      if (args.file !== undefined || args.request !== undefined) throw new Error(`Unexpected "${a}"`);
      if (name === "signlens" && (a === "-" || /^(0x|\{)/.test(a.trim()))) args.request = a === "-" ? readFileSync(0, "utf8") : a;
      else args.file = a;
      continue;
    }
    const k = a.slice(2);
    if (!Object.hasOwn(input, k)) throw new Error(`${name} has no option --${k}. It takes ${Object.keys(input).map((x) => "--" + x).join(", ")}`);
    if (input[k].type === "boolean") { args[k] = true; continue; }
    const v = argv[++i];
    if (v === undefined) throw new Error(`--${k} needs a value`);
    args[k] = input[k].type === "number" ? Number(v) : input[k].type === "object" ? JSON.parse(readFileSync(v, "utf8")) : v;
  }
  return args;
}

const f = (x, d = 1) => (x === null || x === undefined ? "none" : Number(x).toFixed(d));
const print = {
  tapelens(r) {
    const row = (n, l) => `  ${n.padEnd(18)} ${String(l.price).padStart(10)}   ${`${l.low} to ${l.high}`.padEnd(22)} ${l.verdict}`;
    return [`${r.trades} trades from ${r.source}`, r.sidesInferred ? `${r.sidesInferred} had no side, so it was worked out from the price move` : null, "",
      `  ${"Level".padEnd(18)} ${"Price".padStart(10)}   ${"90% of redraws".padEnd(22)} Verdict`,
      row("Point of control", r.levels.pointOfControl), row("Value area high", r.levels.valueAreaHigh), row("Value area low", r.levels.valueAreaLow), "",
      `Net buying ${r.delta}. ${r.stackedImbalances.length} stacked imbalances.`].filter((x) => x !== null).join("\n");
  },
  spreadlab(r) {
    return [`${r.sessions} simulated sessions, same markets for every strategy`, "",
      `  ${"Strategy".padEnd(12)} ${"Profit".padStart(8)}   ${"95% range".padEnd(20)} ${"From fills".padStart(10)} ${"Holding".padStart(9)}   Verdict`,
      ...r.rows.map((x) => `  ${x.name.padEnd(12)} ${f(x.total.mean).padStart(8)}   ${`${f(x.total.low)} to ${f(x.total.high)}`.padEnd(20)} ${f(x.atFill).padStart(10)} ${f(x.holding).padStart(9)}   ${x.verdict}`), "",
      r.clear ? `${r.best} did best, and the gap to each of the others is larger than luck explains.` : `${r.best} did best, but at least one other is too close to call.`].join("\n");
  },
  signlens(r) {
    return [r.verdict, r.network ? `Network: ${r.network}` : null, "", ...r.does.map((d) => `  ${d}`), "", ...r.findings.map((x) => `  ${x.level.toUpperCase().padEnd(8)} ${x.title}. ${x.why}`), r.digest ? `\n  Hash to sign: ${r.digest}` : null, "", r.limits].filter((x) => x !== null).join("\n");
  },
  soundbench(r) {
    const m = (x) => `${f(x.integrated)} LUFS, true peak ${f(x.truePeak)} dBTP, loudness range ${f(x.loudnessRange)} LU`;
    if (!r.out) return [`${f(r.seconds)} seconds: ${m(r)}`, r.hum ? `Mains hum at ${r.hum.found.join(", ")} Hz` : "No mains hum found", r.clippedRuns ? `Clipped in ${r.clippedRuns} places` : "No clipping found"].join("\n");
    return [`Before  ${m(r.before)}`, `After   ${m(r.after)}`, "", ...r.steps.map((s) => `  ${s}`), ...r.warnings.map((w) => `  Warning: ${w}`), "", `Wrote ${r.out}`].join("\n");
  },
};

const [name, ...rest] = process.argv.slice(2);
if (!name || name === "help" || name === "--help") console.log(help);
else if (name === "mcp") (await import("./mcp.mjs")).serve();
else try {
  if (!Object.hasOwn(tools, name)) throw new Error(`There is no tool called "${name}".\n\n${help}`);
  const json = rest.includes("--json");
  const result = call(name, parse(name, rest.filter((a) => a !== "--json")));
  console.log(json ? JSON.stringify(result, null, 2) : print[name](result));
  if (name === "signlens" && result.level === "danger") process.exitCode = 2;
} catch (e) { console.error(e.message); process.exitCode = 1; }
