// Turns tracked hand points into intentions. No camera, screen or clock in here,
// so the same code runs in the app, the practice mode and the tests.
// Each hand is 21 [x, y] points, mirrored, in units of the picture's height.

const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Smooths hard when the hand is still and barely at all when it moves (One Euro filter). */
export class Smooth {
  constructor(min = 1.1, beta = 9) { this.min = min; this.beta = beta; this.x = null; }
  next(v, dt) {
    if (this.x === null || dt > 0.3) { this.x = v; this.v = 0; return v; }
    const a = (f) => 1 / (1 + 1 / (2 * Math.PI * f * dt));
    this.v += a(1) * ((v - this.x) / dt - this.v);
    this.x += a(this.min + this.beta * Math.abs(this.v)) * (v - this.x);
    return this.x;
  }
}

/** What shape is this hand in, whatever its size or tilt? */
export function shape(p, wasPinched = false) {
  const palm = Math.max(d(p[0], p[9]), d(p[5], p[17]) * 1.25, 1e-6);
  const open = [8, 12, 16, 20].map((t) => d(p[t], p[0]) / Math.max(1e-6, d(p[t - 2], p[0])));
  const gap = d(p[4], p[8]) / palm;
  const fist = open.every((o) => o < 0.9) && d(p[8], p[0]) / palm < 1.25;
  const pinch = !fist && gap < (wasPinched ? 0.36 : 0.22);
  const up = open.map((o) => o > 1.08), down = open.map((o) => o < 0.95);
  let pose = "other";
  if (fist) pose = "fist";
  else if (pinch) pose = "pinch";
  else if (up.every(Boolean)) pose = "palm";
  else if (up[0] && up[1] && down[2] && down[3]) pose = "two";
  else if (up[0] && down[1] && down[2]) pose = "point";
  return {
    pose, palm, gap,
    spread: up[1] && up[2] && up[3],
    centre: [(p[0][0] + p[5][0] + p[17][0]) / 3, (p[0][1] + p[5][1] + p[17][1]) / 3],
    knuckle: p[5],
    raised: p[9][1] < p[0][1],
    angle: Math.atan2(p[9][0] - p[0][0], p[0][1] - p[9][1]),
  };
}

const HOLD = 70; // a shape must last this long before it counts

export class Gestures {
  /** `aspect` is picture width over height. `reach` is how much of the picture covers the whole screen. */
  constructor({ aspect = 4 / 3, reach = 0.6 } = {}) { Object.assign(this, { aspect, reach }); this.reset(); }
  reset() {
    Object.assign(this, { awake: false, pose: "none", mode: "none", last: null, t: null, seen: 0, raw: "none", rawAt: 0, palmAt: null, trail: [], quietUntil: 0, rearm: true, played: false, zoom: null, pinched: false });
    this.sx = new Smooth(); this.sy = new Smooth(); this.sa = new Smooth(2, 2); this.sc = new Smooth(1.5, 9);
  }
  /** Feed one picture's hands and the time in ms. Returns what the person meant. */
  update(hands, t) {
    const out = [], say = (type, more) => out.push({ type, ...more });
    const dt = this.t === null ? 1 / 30 : Math.max(0.001, (t - this.t) / 1000);
    this.t = t;
    if (!hands.length) {
      if (this.seen && t - this.seen > 120) this.leave(say); // one missed picture is not a goodbye
      if (this.awake && t - this.seen > 900) { this.awake = false; say("sleep"); }
      if (this.seen && t - this.seen > 900) { this.palmAt = null; this.last = null; this.pose = "none"; }
      return out;
    }
    // Stay with the same hand from picture to picture.
    const all = hands.map((p) => ({ p, c: p[5] }));
    if (this.last) all.sort((a, b) => d(a.c, this.last) - d(b.c, this.last));
    const h = shape(all[0].p, this.pinched);
    this.last = h.knuckle; this.seen = t; this.pinched = h.pose === "pinch";

    if (h.pose !== this.raw) { this.raw = h.pose; this.rawAt = t; }
    const settled = t - this.rawAt >= HOLD;
    if (!this.awake) {
      this.pose = h.pose;
      if (h.pose === "palm" && h.raised) { this.palmAt ??= t; if (t - this.palmAt >= 350) { this.awake = true; this.pose = "palm"; this.trail = []; this.quietUntil = t + 400; say("wake"); } } else this.palmAt = null;
      return out;
    }

    // Two pinching hands stretch the page.
    const other = all[1] && shape(all[1].p, !!this.zoom);
    if (h.pose === "pinch" && other?.pose === "pinch") {
      const gap = d(h.knuckle, other.knuckle);
      if (!this.zoom) { this.leave(say); this.mode = "zoom"; this.zoom = gap; }
      const steps = Math.trunc(Math.log(gap / this.zoom) / Math.log(1.12));
      if (steps) { say("zoom", { steps }); this.zoom *= 1.12 ** steps; }
      return out;
    }
    if (this.zoom) { this.zoom = null; this.mode = "wait"; }
    if (this.mode === "wait") { if (h.pose === "pinch") return out; this.mode = "none"; }

    const was = this.pose;
    if (settled && h.pose !== was && h.pose !== "other") {
      if (this.mode === "drag" && h.pose !== "pinch") { this.mode = "none"; say("up"); }
      if (this.mode === "knob" && h.pose !== "pinch") this.mode = "none";
      if (h.pose === "pinch" && this.mode === "none") {
        // An open hand that closes finger and thumb holds a knob. A pointing one clicks.
        if (was === "palm" && h.spread) { this.mode = "knob"; this.sa.x = null; this.from = this.sa.next(h.angle, dt); say("grip"); }
        else { this.mode = "drag"; say("down"); }
      }
      if (h.pose === "fist" && was === "palm" && t - this.palmLast < 600 && t > this.quietUntil) { say("fist"); this.quietUntil = t + 500; }
      if (h.pose === "palm") { this.trail = []; this.rearm = false; this.restAt = t; }
      this.pose = h.pose;
    } else if (settled && this.mode === "drag" && h.pose === "other") { this.mode = "none"; say("up"); this.pose = "point"; }
    else if (settled && this.mode === "knob" && h.pose === "other") { this.mode = "none"; this.pose = "other"; }
    if (h.pose === "palm") this.palmLast = t;

    // The pointer follows the index knuckle, which stays still while the finger pinches.
    const moving = this.mode === "drag" || this.pose === "point" || (this.pose === "pinch" && this.mode !== "knob");
    if (moving) {
      const k = this.reach, x = (h.knuckle[0] / this.aspect - 0.5) / k + 0.5, y = (h.knuckle[1] - 0.52) / k + 0.5;
      const at = (s, v) => Math.min(1, Math.max(0, s.next(v, dt)));
      const pos = { x: at(this.sx, x), y: at(this.sy, y) };
      // Hold still while finger and thumb are closing, so the click lands where it was aimed.
      const closing = this.mode !== "drag" && h.gap < 0.45 && this.pose === "point";
      if (!closing) say("move", pos);
    } else { this.sx.x = null; this.sy.x = null; }

    if (this.pose === "two" && h.pose === "two") {
      const y = this.sc.next(h.centre[1], dt);
      if (this.scroll == null) this.scroll = y;
      const steps = Math.trunc((y - this.scroll) / 0.012);
      if (steps) { say("scroll", { steps }); this.scroll += steps * 0.012; }
    } else { this.scroll = null; this.sc.x = null; }

    // Letting go twists the hand a little, so stop turning once the fingers start to part.
    if (this.mode === "knob" && h.gap > 0.24) this.from = null;
    else if (this.mode === "knob") {
      const a = this.sa.next(h.angle, dt), step = (7 * Math.PI) / 180;
      this.from ??= a;
      const steps = Math.trunc((a - this.from) / step);
      if (steps) { say("volume", { steps }); this.from += steps * step; }
    }

    if (this.pose === "palm" && h.pose === "palm") {
      this.trail.push([t, ...h.centre]);
      while (this.trail.length && t - this.trail[0][0] > 260) this.trail.shift();
      const [t0, x0, y0] = this.trail[0], dx = (h.centre[0] - x0) / h.palm, dy = (h.centre[1] - y0) / h.palm;
      // After a swipe the hand has to come to rest, so the way back is not a second swipe.
      if (!this.rearm) { if (Math.abs(dx) > 0.35) this.restAt = t; else if (t - this.restAt > 160) this.rearm = true; }
      else if (t > this.quietUntil && t - t0 > 60 && Math.abs(dx) > 1.15 && Math.abs(dx) > 2 * Math.abs(dy)) {
        say("swipe", { direction: dx < 0 ? "left" : "right" });
        this.rearm = false; this.restAt = t; this.trail = [];
      }
    }
    return out;
  }
  leave(say) {
    if (this.mode === "drag") say("up");
    this.mode = "none"; this.zoom = null; this.scroll = null; this.trail = []; this.pinched = false;
    this.sx.x = null; this.sy.x = null;
  }
}

/** What each intention does on the computer, by what the person is doing. */
export const layouts = {
  desktop: { label: "Desktop", left: ["next-desktop", "Next desktop"], right: ["last-desktop", "Previous desktop"], fist: ["play", "Play or pause"] },
  music: { label: "Music", left: ["next-track", "Next track"], right: ["last-track", "Previous track"], fist: ["play", "Play or pause"] },
  slides: { label: "Slides", left: ["right", "Next slide"], right: ["left", "Previous slide"], fist: ["black", "Black screen"] },
};
/** The command line sent to the Windows half, or null when nothing should happen. */
export function command(e, layout) {
  const l = layouts[layout];
  switch (e.type) {
    case "move": return `move ${e.x.toFixed(5)} ${e.y.toFixed(5)}`;
    case "down": case "up": return e.type;
    case "sleep": return "up";
    case "scroll": return `scroll ${Math.max(-20, Math.min(20, e.steps)) * 40}`;
    case "zoom": return `zoom ${Math.max(-5, Math.min(5, e.steps))}`;
    case "volume": return `volume ${Math.max(-10, Math.min(10, e.steps))}`;
    case "swipe": return `key ${l[e.direction][0]}`;
    case "fist": return `key ${l.fist[0]}`;
    default: return null;
  }
}
