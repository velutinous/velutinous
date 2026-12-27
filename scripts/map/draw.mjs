// Geometry, lettering and measurement for the project map. No dependencies.
import { readFileSync } from "node:fs";
import { LINES, figures } from "./projects.mjs";

const GLYPHS = JSON.parse(readFileSync(new URL("./glyphs.json", import.meta.url), "utf8"));
export const C = { bg: "#090a0c", ink: "#f4f5f6", dim: "#a7adb4" };
const r = (n) => Math.round(n * 10) / 10;
const line = (id) => LINES.find((l) => l.id === id);

// ---- lettering: outlined, so no viewer font can change a width ---------------
export function text(str, x, y, size, { weight = "bold", fill = C.ink, anchor = "start", track = 0 } = {}) {
  const set = GLYPHS[weight], k = size / 1000;
  let w = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const parts = [];
  for (const ch of str) {
    const g = set[ch];
    if (!g) throw new Error(`no glyph for "${ch}" in ${weight}`);
    if (g.b) {
      parts.push([w, g.d]);
      x0 = Math.min(x0, w + g.b[0] * k); x1 = Math.max(x1, w + g.b[2] * k);
      y0 = Math.min(y0, g.b[1] * k); y1 = Math.max(y1, g.b[3] * k);
    }
    w += g.w * k + track;
  }
  w -= track;
  const ox = x - (anchor === "middle" ? w / 2 : anchor === "end" ? w : 0);
  const svg = `<g fill="${fill}">` + parts.map(([dx, d]) => `<path transform="translate(${r(ox + dx)} ${r(y)})scale(${+k.toFixed(4)})" d="${d}"/>`).join("") + "</g>";
  return { svg, width: w, box: { x0: ox + x0, y0: y + y0, x1: ox + x1, y1: y + y1 } };
}

// ---- tracks: straight runs at 0/45/90 degrees joined by arcs of one radius ----
export function track(pts, R) {
  let d = `M${r(pts[0][0])} ${r(pts[0][1])}`;
  const poly = [pts[0]];
  let from = pts[0];
  for (let i = 1; i < pts.length; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
    const deg = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    if (Math.abs(deg / 45 - Math.round(deg / 45)) > 1e-6) throw new Error(`track runs at ${deg} degrees: ${a} to ${b}`);
    if (!c) { d += `L${r(b[0])} ${r(b[1])}`; poly.push(b); break; }
    const u = unit(a, b), v = unit(b, c);
    const turn = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1])));
    const t = R * Math.tan(turn / 2);
    if (dist(from, b) < t - 0.01 || dist(b, c) < t - 0.01) throw new Error(`no room for the bend at ${b}`);
    const p = [b[0] - u[0] * t, b[1] - u[1] * t], q = [b[0] + v[0] * t, b[1] + v[1] * t];
    d += `L${r(p[0])} ${r(p[1])}A${R} ${R} 0 0 ${u[0] * v[1] - u[1] * v[0] > 0 ? 1 : 0} ${r(q[0])} ${r(q[1])}`;
    // flattened copy, used only for measuring
    for (let s = 0; s <= 8; s++) { const f = s / 8; poly.push([0, 1].map((j) => (1 - f) ** 2 * p[j] + 2 * f * (1 - f) * b[j] + f * f * q[j])); }
    from = q;
  }
  return { d, poly };
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const unit = (a, b) => { const l = dist(a, b); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };

// ---- line patterns: how black-and-white railway maps tell their lines apart ----
// Each pattern is a stack of strokes along the same path: [width, colour, dashes].
const PATTERNS = {
  solid: [[1, C.ink]],
  grey: [[1, "#858b93"]],
  rails: [[1, C.ink], [0.56, C.bg]],
  triple: [[1, C.ink], [0.72, C.bg], [0.24, C.ink]],
  chequer: [[1, C.ink], [0.6, C.bg, [1.5, 1.5]]],
  sleepers: [[0.3, C.ink], [1, C.ink, [0.28, 0.5]]],
  dashes: [[1, C.ink, [2, 0.6]]],
};
export function strokes(pattern, d, LW, attrs = "") {
  if (!PATTERNS[pattern]) throw new Error(`no line pattern "${pattern}"`);
  return PATTERNS[pattern].map(([w, c, dash]) => `<path d="${d}" stroke="${c}" stroke-width="${r(LW * w)}"${dash ? ` stroke-dasharray="${dash.map((n) => r(n * LW)).join(" ")}"` : ""} fill="none"${attrs}/>`).join("");
}

// ---- the L monogram: a transfer ring, one bend and a terminal cap -------------
export function monogram(x, y, s, color = C.ink) {
  const w = s * 0.18, ring = s * 0.16, a = x + ring + w * 0.31, b = y + s - s * 0.2, e = x + s * 0.86, k = s * 0.26;
  return `<g fill="none" stroke="${color}" stroke-width="${r(w)}">` +
    `<path d="M${r(a)} ${r(y + ring)}V${r(b - k)}A${r(k)} ${r(k)} 0 0 0 ${r(a + k)} ${r(b)}H${r(e)}"/>` +
    `<path d="M${r(e)} ${r(b - s * 0.2)}V${r(b + s * 0.2)}"/>` +
    `<circle cx="${r(a)}" cy="${r(y + ring + w * 0.31)}" r="${r(ring)}" fill="${C.bg}" stroke-width="${r(w * 0.62)}"/></g>`;
}

export function badge(l, x, y, size) {
  const t = text(l.code, x, y + size * 0.225, size * 0.62, { weight: "black", fill: C.bg, anchor: "middle" });
  return { svg: `<rect x="${r(x - size / 2)}" y="${r(y - size / 2)}" width="${size}" height="${size}" rx="${r(size * 0.2)}" fill="${l.hue}"/>${t.svg}`,
    box: { x0: x - size / 2, y0: y - size / 2, x1: x + size / 2, y1: y + size / 2 } };
}

// ---- one network, two scales --------------------------------------------------
// Both editions share this topology; g holds the measurements that differ.
export function network(g) {
  const { S, T, P, top, LW, R, xs, xt, xp, ctx, gutter } = g;
  const off = LW + gutter;                      // centre to centre of a shared pair
  const st = {};
  const put = (id, x, y, extra = {}) => { st[id] = { id, x, y, dir: [0, 1], ...extra }; };
  const row = (id, xOf, y) => line(id).stops.forEach((s, i) => { if (!st[s]) put(s, xOf(i), y); });

  const X = { lit: xs(2), cert: xs(5), gate: xs(7), risk: xs(8) };
  const uturn = X.risk + g.uturn;
  row("ship", xs, S);
  const side = ["deadweight", "ctxline", "claude-plugins"];   // on Toolkit's climb out of Prove
  line("toolkit").stops.filter((s) => !side.includes(s)).forEach((s, i) => put(s, i ? xt(i - 1) : xp(0), T));
  st["donegate"].y = P;
  row("prove", xp, P);
  st["pages-gate"].pair = st["siterisk"].pair = off;       // Guard runs below Ship
  st["secretsentry"].pair = st["claude-guard"].pair = -off; // and above Toolkit

  const drop = g.drop;                          // size of the diagonal on each approach
  const E = [[g.eng, top], [X.lit - drop, top], [X.lit, top + drop], [X.lit, S]];
  const W = [[g.wire, top], [X.cert - drop, top], [X.cert, top + drop], [X.cert, g.cidr]];
  const K = [[g.ctxStart, top], [ctx - drop, top], [ctx, top + drop], [ctx, P]];
  const own = [X.gate - g.own[0], S + off + g.own[1]];
  const bend = X.gate - g.gateLead;
  const paths = {
    ship: [[xs(0), S], [ctx, S]],
    prove: [[xp(0), P], [ctx, P]],
    toolkit: [[xp(0), P], [xp(0), T], [ctx, T]],
    context: K, engine: E, wire: W,
    guard: [own, [bend - g.own[1], own[1]], [bend, S + off], [uturn, S + off], [uturn, T - off], [st["secretsentry"].x, T - off]],
  };
  const right = [1, 0], left = [-1, 0], up = [0, -1];
  put("gradlab", g.eng, top); put("quill", g.quill, top);
  g.engY.forEach((y, i) => put(["regexlab", "difflab", "miniraft"][i], X.lit, y, { dir: right }));
  put("minidns", g.wire, top); put("miniws", g.miniws, top);
  put("miniresp", X.cert, g.wireY[0], { dir: left }); put("minilb", X.cert, g.wireY[1], { dir: left });
  put("velvet", X.cert, g.velvet, { dir: left }); put("cidrlab", X.cert, g.cidr, { dir: left });
  put("datapeek", g.ctxStart, top); put("findmcp", g.findmcp, top);
  put("recall", ctx, g.recall, { dir: g.ctxDir }); put("toolmarshal", ctx, g.marshal, { dir: g.ctxDir });
  put("ownproof", own[0], own[1]);
  side.forEach((id, i) => put(id, xp(0), g.sideY[i], { dir: right }));
  ["logsift", "lanternkit", "tandemdesk", "tradedrill"].forEach((id, i) => put(id, ctx, g.ctxY[i], { dir: g.ctxDir }));
  ["weakspot", "bulwark"].forEach((id, i) => put(id, uturn, g.turnY[i], { dir: left }));
  for (const id of g.above) st[id].dir = up;
  return { st, paths, off, ...g };
}

// ---- drawing ------------------------------------------------------------------
export function drawNetwork(net, { labels, size, pad, nudge = {} }) {
  const { st, paths, LW, R } = net;
  const out = [], tracks = {}, boxes = [], shapes = [];
  for (const l of LINES) tracks[l.id] = track(paths[l.id], R);
  for (const l of LINES) out.push(strokes(l.pattern, tracks[l.id].d, LW));

  // terminal caps, only where a line ends at an ordinary station
  const lines = (id) => LINES.filter((l) => l.stops.includes(id));
  const capped = new Set();
  for (const l of LINES) {
    const p = paths[l.id];
    for (const [e, n] of [[p[0], p[1]], [p.at(-1), p.at(-2)]]) {
      const s = Object.values(st).find((q) => q.x === e[0] && Math.abs(q.y - e[1]) <= Math.abs(q.pair || 0) + 0.01);
      if (!s) throw new Error(`${l.id} ends away from a station at ${e}`);
      if (lines(s.id).length > 1) continue;
      const [ux, uy] = unit(e, n), h = LW * 1.25;
      out.push(`<path d="M${r(e[0] - uy * h)} ${r(e[1] + ux * h)}L${r(e[0] + uy * h)} ${r(e[1] - ux * h)}" stroke="${l.hue}" stroke-width="${LW}"/>`);
      capped.add(s.id);
      shapes.push({ id: s.id, x0: e[0] - (uy ? h : LW / 2), x1: e[0] + (uy ? h : LW / 2), y0: e[1] - (ux ? h : LW / 2), y1: e[1] + (ux ? h : LW / 2) });
    }
  }
  const ring = LW * 1.02, sw = LW * 0.38, tick = LW * 0.95, reach = LW * 1.45; // one offset for every name, so baselines line up
  for (const s of Object.values(st)) {
    const ls = lines(s.id);
    if (!ls.length) throw new Error(`${s.id} is on no line`);
    if (ls.length > 1) {
      const a = Math.min(0, s.pair || 0), b = Math.max(0, s.pair || 0), o = ring + sw / 2;
      out.push(`<rect x="${r(s.x - ring)}" y="${r(s.y + a - ring)}" width="${r(ring * 2)}" height="${r(b - a + ring * 2)}" rx="${r(ring)}" fill="${C.bg}" stroke="${C.ink}" stroke-width="${r(sw)}"/>`);
      s.reach = { up: -a + reach, down: b + reach, side: reach };
      shapes.push({ id: s.id, x0: s.x - o, x1: s.x + o, y0: s.y + a - o, y1: s.y + b + o });
    } else if (!capped.has(s.id)) {
      const [dx, dy] = s.dir, a = LW / 2 - 1, b = LW / 2 + tick;
      out.push(`<path d="M${r(s.x + dx * a)} ${r(s.y + dy * a)}L${r(s.x + dx * b)} ${r(s.y + dy * b)}" stroke="${ls[0].hue}" stroke-width="${r(LW * 0.72)}"/>`);
      const w = LW * 0.36;
      shapes.push({ id: s.id, x0: s.x + Math.min(dx * b, -w * !!dy), x1: s.x + Math.max(dx * b, w * !!dy), y0: s.y + Math.min(dy * b, -w * !!dx), y1: s.y + Math.max(dy * b, w * !!dx) });
      s.reach = { up: reach, down: reach, side: reach };
    } else s.reach = { up: reach, down: reach, side: reach };
  }
  // names
  for (const id of labels) {
    const s = st[id], n = nudge[id] || {}, [dx, dy] = n.dir || s.dir, cap = size * 0.727;
    const x = s.x + dx * (s.reach.side + pad) + (n.x || 0);
    const y = (dy < 0 ? s.y - s.reach.up - pad - size * 0.06 : dy > 0 ? s.y + s.reach.down + pad + cap : s.y + cap / 2) + (n.y || 0);
    const t = text(id, x, y, size, { anchor: n.anchor || (dx > 0 ? "start" : dx < 0 ? "end" : "middle") });
    out.push(t.svg);
    boxes.push({ id, ...t.box });
  }
  return { svg: out.join("\n"), boxes, shapes, tracks };
}

// ---- collision audit: every name against everything else ------------------------
export function audit({ boxes, shapes, tracks }, others, { W, H, LW, clear }) {
  const bad = [];
  const hit = (a, b, m) => a.x0 - m < b.x1 && a.x1 + m > b.x0 && a.y0 - m < b.y1 && a.y1 + m > b.y0;
  boxes.forEach((a, i) => {
    if (a.x0 < 20 || a.x1 > W - 20 || a.y0 < 12 || a.y1 > H - 12) bad.push(`${a.id} is too close to the edge`);
    boxes.slice(i + 1).forEach((b) => hit(a, b, clear) && bad.push(`${a.id} touches the name ${b.id}`));
    shapes.forEach((s) => hit(a, s, s.id === a.id ? 1 : clear) && bad.push(`${a.id} touches the station ${s.id}`));
    others.forEach((o) => hit(a, o, clear) && bad.push(`${a.id} touches ${o.name}`));
    for (const [id, t] of Object.entries(tracks)) {
      for (let k = 1; k < t.poly.length; k++) {
        const [p, q] = [t.poly[k - 1], t.poly[k]], n = Math.ceil(dist(p, q) / 2) || 1;
        let near = false;
        for (let j = 0; j <= n && !near; j++) {
          const x = p[0] + ((q[0] - p[0]) * j) / n, y = p[1] + ((q[1] - p[1]) * j) / n;
          const gap = Math.hypot(Math.max(a.x0 - x, 0, x - a.x1), Math.max(a.y0 - y, 0, y - a.y1)) - LW / 2;
          near = gap < clear;
        }
        if (near) { bad.push(`${a.id} is within ${clear}px of the ${id} track`); break; }
      }
    }
  });
  return bad;
}

export const figureLine = () => { const f = figures(); return `${f.projects} projects · ${f.lines} lines · ${f.interchanges} interchanges · ${f.tryable} to try in your browser`; };
