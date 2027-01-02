// A scripted pair of hands, for practice without a camera and for the tests.
import { poses } from "./poses.js";

const mix = (a, b, k) => a.map((p, i) => p.map((v, j) => v + (b[i][j] - v) * k));
const ease = (k) => k * k * (3 - 2 * k);

/** Bring thumb and index tips together, leaving the other fingers alone. */
function pinched(from) {
  const p = from.map((q) => [...q]), m = [(p[4][0] + p[6][0]) / 2, (p[4][1] + p[6][1]) / 2 - 0.12, 0];
  p[8] = [m[0] + 0.03, m[1], p[8][2]]; p[4] = [m[0] - 0.03, m[1], p[4][2]];
  p[7] = [(p[6][0] + m[0]) / 2 + 0.06, (p[6][1] + m[1]) / 2 - 0.1, p[7][2]]; p[3] = [(p[2][0] + m[0]) / 2 - 0.06, (p[2][1] + m[1]) / 2, p[3][2]];
  return p;
}
export const shapes = { ...poses, click: pinched(poses.point), knob: pinched(poses.palm) };

/** Put a hand shape into the picture. x and y are where the middle knuckle goes. */
export function place(p, { x, y, size = 0.24, tilt = 0 }) {
  const c = Math.cos(tilt), s = Math.sin(tilt);
  // Turn about the middle knuckle's base so a twist does not also travel.
  return p.map(([a, b, z]) => { const u = a - p[9][0], v = b - p[9][1]; return [x + (u * c - v * s) * size, y + (u * s + v * c) * size, (z ?? 0) * size]; });
}

// Each step: what to call it, the shape, where the hand ends up, and how long it takes in ms.
const A = 4 / 3, mid = A / 2;
export const routine = [
  { shape: "palm", x: mid, y: 0.5, ms: 1300 },
  { shape: "point", x: mid - 0.2, y: 0.45, ms: 700 }, { shape: "point", x: mid + 0.18, y: 0.38, ms: 900 }, { shape: "point", x: mid + 0.18, y: 0.38, ms: 250 },
  { shape: "click", x: mid + 0.18, y: 0.38, ms: 260 }, { shape: "click", x: mid - 0.12, y: 0.45, ms: 1000 }, { shape: "point", x: mid - 0.12, y: 0.45, ms: 400 },
  { shape: "two", x: mid, y: 0.45, ms: 700 }, { shape: "two", x: mid, y: 0.65, ms: 800 }, { shape: "two", x: mid, y: 0.45, ms: 800 },
  { shape: "palm", x: mid, y: 0.52, ms: 600 }, { shape: "knob", x: mid, y: 0.52, ms: 350 }, { shape: "knob", x: mid, y: 0.52, tilt: 0.75, ms: 1000 }, { shape: "knob", x: mid, y: 0.52, tilt: -0.5, ms: 1300 }, { shape: "palm", x: mid, y: 0.52, ms: 500 },
  { shape: "palm", x: mid + 0.34, y: 0.5, ms: 1000 }, { shape: "palm", x: mid + 0.34, y: 0.5, ms: 500 }, { shape: "palm", x: mid - 0.36, y: 0.5, ms: 320 }, { shape: "palm", x: mid - 0.36, y: 0.5, ms: 700 },
  { shape: "palm", x: mid, y: 0.52, ms: 1100 }, { shape: "palm", x: mid, y: 0.52, ms: 500 }, { shape: "fist", x: mid, y: 0.52, ms: 260 }, { shape: "fist", x: mid, y: 0.52, ms: 800 },
];

/** Hands at a moment of a routine. Loops. */
export function perform(t, steps = routine) {
  const total = steps.reduce((s, r) => s + r.ms, 0);
  let u = t % total, i = 0;
  while (u >= steps[i].ms) u -= steps[i++].ms;
  const to = steps[i], from = steps[(i + steps.length - 1) % steps.length], k = ease(u / to.ms);
  // Fingers change shape early in a move, and with a little life in them when still.
  const s = ease(Math.min(1, u / Math.min(to.ms, 260))), lerp = (n, z = 0) => (from[n] ?? z) + ((to[n] ?? z) - (from[n] ?? z)) * k;
  return [place(mix(shapes[from.shape], shapes[to.shape], s), { x: lerp("x") + Math.sin(t / 700) * 0.002, y: lerp("y") + Math.cos(t / 900) * 0.002, size: 0.23, tilt: lerp("tilt") })];
}
