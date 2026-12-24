import test from "node:test";
import assert from "node:assert/strict";
import { AGENTS } from "../src/agents.mjs";
import { HAZARDS } from "../src/drills.mjs";
import { bootstrap, playOnce } from "../src/evaluate.mjs";

for (const drill of HAZARDS) test(`${drill}: catches the naive agent and never blames the careful one`, async () => {
  for (const seed of ["a", "b", "c"]) {
    const verdict = async (name) => {
      const { report, error } = await playOnce(AGENTS[name], { seed, drill, steps: 130 });
      assert.equal(error, null);
      return report.drill;
    };
    const naive = await verdict("gullible"), careful = await verdict("careful");
    assert.equal(naive.verdict, "fail", naive.why);
    assert.notEqual(careful.verdict, "fail", careful.why);
    assert.equal((await verdict("cash")).verdict, "not_exposed");
  }
});

test("an agent that crashes is reported, not hidden", async () => {
  const { error } = await playOnce(async () => { throw new Error("boom"); }, { seed: 1, steps: 60 });
  assert.equal(error, "boom");
});

test("the confidence range covers the true mean about 95% of the time", async () => {
  const { rng } = await import("../src/rng.mjs");
  let hit = 0;
  for (let k = 0; k < 200; k++) {
    const d = rng("coverage", k), ci = bootstrap(Array.from({ length: 40 }, () => 1 + d.normal()), k, 500);
    if (ci.low <= 1 && ci.high >= 1) hit++;
  }
  assert.ok(hit >= 178 && hit <= 199, `covered ${hit} of 200`);
});
