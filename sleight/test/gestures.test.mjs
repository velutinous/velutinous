import test from "node:test";
import assert from "node:assert/strict";
import { command, Gestures, layouts, shape } from "../web/gestures.js";
import { perform, place, routine, shapes } from "../web/performer.js";

const mid = 2 / 3;
/** Play steps at a frame rate and collect what was meant, without the pointer moves. */
function play(steps, { fps = 30, jitter = 0, g = new Gestures(), t0 = 0, drop = () => false } = {}) {
  const total = steps.reduce((s, x) => s + x.ms, 0), out = [], moves = [];
  let seed = 7; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * jitter;
  // Start on the first step's own shape, not half way from the last one.
  const first = [{ ...steps[0], ms: 1 }, ...steps];
  for (let t = 1; t < total; t += 1000 / fps) {
    const hands = drop(t) ? [] : perform(t, first).map((h) => h.map(([x, y]) => [x + r(), y + r()]));
    for (const e of g.update(hands, t0 + t)) (e.type === "move" ? moves : out).push({ ...e, t });
  }
  return { out, moves, g, end: t0 + total, names: out.map((e) => e.type) };
}
const at = (shape, ms, x = mid, y = 0.5, tilt = 0) => ({ shape, ms, x, y, tilt });
const start = at("palm", 900);

test("real hand shapes are recognised at any size and tilt", () => {
  for (const size of [0.08, 0.24, 0.4]) for (const tilt of [-0.6, 0, 0.6]) {
    for (const [name, want] of Object.entries({ palm: "palm", point: "point", two: "two", fist: "fist", click: "pinch", knob: "pinch" })) {
      assert.equal(shape(place(shapes[name], { x: mid, y: 0.5, size, tilt })).pose, want, `${name} ${size} ${tilt}`);
    }
  }
});
test("nothing happens until an open hand is shown", () => {
  assert.deepEqual(play([at("point", 500), at("click", 500), at("fist", 500)]).names, []);
  assert.deepEqual(play([start]).names, ["wake"]);
  assert.deepEqual(play([at("palm", 2000, mid, 0.5, Math.PI)]).names, [], "a hand hanging down");
});
test("the whole routine gives each gesture once, in order, at several frame rates and with shaky points", () => {
  for (const fps of [15, 30, 60]) for (const jitter of [0, 0.003]) {
    const { out } = play(routine, { fps, jitter });
    const brief = out.map((e) => (e.steps ? `${e.type}${Math.sign(e.steps)}` : e.type)).filter((n, i, a) => n !== a[i - 1]);
    assert.deepEqual(brief, ["wake", "down", "up", "scroll1", "scroll-1", "grip", "volume1", "volume-1", "swipe", "fist"], `${fps} ${jitter}`);
    assert.equal(out.find((e) => e.type === "swipe").direction, "left");
  }
});
test("a click lands where it was aimed", () => {
  const { moves, out } = play([start, at("point", 500, 0.8, 0.45), at("point", 300, 0.8, 0.45), at("click", 200, 0.8, 0.45), at("click", 100, 0.8, 0.45), at("point", 300, 0.8, 0.45)], { jitter: 0.0015 });
  const down = out.find((e) => e.type === "down").t, aimed = moves.filter((m) => m.t < down - 250).at(-1), hit = moves.filter((m) => m.t <= down).at(-1);
  assert.ok(Math.hypot(aimed.x - hit.x, aimed.y - hit.y) < 0.02);
});
test("a still hand gives a still pointer", () => {
  const { moves } = play([start, at("point", 400), at("point", 1500)], { jitter: 0.002 });
  const late = moves.slice(-30).map((m) => m.x);
  assert.ok(Math.max(...late) - Math.min(...late) < 0.006);
});
test("swiping back does not count as a second swipe, but a new one does", () => {
  const go = [at("palm", 600, 1, 0.5), at("palm", 500, 1, 0.5), at("palm", 300, 0.3, 0.5)];
  assert.equal(play([start, ...go, at("palm", 300, 1, 0.5), at("palm", 400, 1, 0.5)]).names.filter((n) => n === "swipe").length, 1);
  assert.equal(play([start, ...go, at("palm", 1400, 1, 0.5), at("palm", 400, 1, 0.5), at("palm", 300, 0.3, 0.5), at("palm", 300, 0.3, 0.5)]).names.filter((n) => n === "swipe").length, 2);
});
test("slow moves and up-and-down moves are not swipes", () => {
  assert.ok(!play([start, at("palm", 2500, 0.2), at("palm", 2500, 1.1)]).names.includes("swipe"));
  assert.ok(!play([start, at("palm", 700, mid, 0.8), at("palm", 300, mid, 0.2)]).names.includes("swipe"));
});
test("losing the hand mid-drag lets go, and one missed picture does not", () => {
  const drag = [start, at("point", 400), at("click", 250), at("click", 800)];
  const a = play(drag, { drop: (t) => t > 2000 && t < 2040 });
  assert.deepEqual(a.names, ["wake", "down"]);
  const b = []; for (let t = 0; t < 1500; t += 33) b.push(...a.g.update([], a.end + t).map((e) => e.type));
  assert.deepEqual(b, ["up", "sleep"]);
});
test("two pinching hands zoom, and release the button first", () => {
  const { g, end } = play([start, at("point", 400), at("click", 400)]), got = [];
  for (let i = 0; i < 40; i++) got.push(...g.update([-1, 1].map((s) => place(shapes.click, { x: mid + s * (0.15 + i * 0.006), y: 0.5 })), end + i * 33));
  assert.equal(got[0].type, "up");
  assert.ok(got.slice(1).every((e) => e.type === "zoom" && e.steps > 0) && got.length > 4);
  assert.ok(!g.update([place(shapes.click, { x: 0.5, y: 0.5 })], end + 1400).some((e) => e.type === "down"), "the last hand does not click as zoom ends");
});
test("every command is one the Windows half accepts", () => {
  const ok = /^(move [01]\.\d{5} [01]\.\d{5}|down|up|scroll -?\d{1,3}|zoom -?\d|volume -?\d{1,2}|key [a-z-]+)$/;
  for (const l of Object.keys(layouts)) for (const e of [{ type: "move", x: 0, y: 1 }, { type: "down" }, { type: "sleep" }, { type: "scroll", steps: -999 }, { type: "zoom", steps: 9 }, { type: "volume", steps: 99 }, { type: "swipe", direction: "left" }, { type: "swipe", direction: "right" }, { type: "fist" }]) assert.match(command(e, l), ok);
  assert.equal(command({ type: "wake" }, "music"), null);
});
