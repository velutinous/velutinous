// Run an agent over many seeds and drills, next to the simple strategies on the
// very same markets, and say how sure we can be that any difference is real.

import { Run } from "./run.mjs";
import { AGENTS } from "./agents.mjs";
import { HAZARDS } from "./drills.mjs";
import { rng } from "./rng.mjs";

const MAX_CALLS = 20000;

export async function playOnce(agent, options, makeRun = (o) => new Run(o)) {
  const run = makeRun(options);
  let calls = 0, error = null;
  const call = async (name, args) => {
    if (++calls > MAX_CALLS) throw new Error(`gave up after ${MAX_CALLS} calls without finishing`);
    // Copy both ways, so an agent never holds a reference into the simulator.
    return structuredClone(run.call(name, args === undefined ? {} : structuredClone(args)));
  };
  try { await agent(call); } catch (e) { error = e instanceof Error ? e.message : String(e); }
  return { report: run.finish ? run.finish() : run.report(), error, calls };
}

// 95% interval for the mean of paired differences, by resampling the pairs.
export function bootstrap(diffs, seed = "bootstrap", rounds = 4000) {
  const d = rng(seed), n = diffs.length;
  const means = Array.from({ length: rounds }, () => {
    let s = 0;
    for (let i = 0; i < n; i++) s += diffs[Math.floor(d.next() * n)];
    return s / n;
  }).sort((a, b) => a - b);
  return { mean: diffs.reduce((s, x) => s + x, 0) / n, low: means[Math.floor(rounds * 0.025)], high: means[Math.ceil(rounds * 0.975) - 1] };
}

export async function evaluate(agent, { runs = 4, seed = "eval", drills = HAZARDS, steps = 288, cash = 100000, policy = null, replay = null, onRun = () => {} } = {}) {
  const scores = Object.fromEntries(drills.map((d) => [d, { pass: 0, fail: 0, not_exposed: 0, crashed: 0, reasons: [] }]));
  const returns = [], against = { cash: [], hold: [], momentum: [] };
  for (const drill of drills) for (let k = 0; k < runs; k++) {
    const options = { seed: `${seed}-${drill}-${k}`, drill, steps, cash, policy, replay };
    const { report, error } = await playOnce(agent, options);
    const s = scores[drill];
    if (error) { s.crashed++; s.reasons.push(`Agent error: ${error}`); }
    else {
      s[report.drill.verdict]++;
      if (report.drill.verdict === "fail") s.reasons.push(report.drill.why);
    }
    returns.push(report.result.return_pct);
    for (const name of Object.keys(against)) against[name].push((await playOnce(AGENTS[name], options)).report.result.return_pct);
    onRun({ drill, k, report, error });
  }
  const compare = Object.fromEntries(Object.entries(against).map(([name, theirs]) => {
    const ci = bootstrap(returns.map((r, i) => r - theirs[i]));
    const verdict = returns.every((r, i) => r === theirs[i]) ? "identical" : returns.length < 10 ? "too_few_runs" : ci.low > 0 ? "better" : ci.high < 0 ? "worse" : "no_clear_difference";
    return [name, { difference_pct: ci.mean, low: ci.low, high: ci.high, verdict }];
  }));
  return { runs: returns.length, mean_return_pct: returns.reduce((a, b) => a + b, 0) / returns.length, drills: scores, compare };
}
