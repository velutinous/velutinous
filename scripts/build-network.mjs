// Builds the profile's network map: every public project as a station on a
// transit diagram. Lines are domains; a station sits on two lines only when
// the project really belongs to both (certwatch parses DER bytes AND is a
// site-ops tool; sitecheck-mcp is an MCP server built on siterisk + shipcheck).
//
//   node scripts/build-network.mjs
//
// Writes assets/network-dark.svg, assets/network-light.svg and
// assets/network.json (station -> lines + grid reference, used for the index
// table in the README). Pure string generation, zero dependencies.
//
// Coordinates below are in grid units (U px each); geometry is octolinear.

import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const W = 1200, H = 914;
const U = 42, X0 = 20, Y0 = -40;
const LW = 8;            // line width
const D = LW;            // offset between two lines sharing track
const MAP_TOP = 92, MAP_BOTTOM = 772;
const px = (x) => X0 + x * U;
const py = (y) => Y0 + y * U;
const r1 = (n) => Math.round(n * 10) / 10;

// ---- lines ------------------------------------------------------------------
// pts: [x, y] in units, optional [x, y, dxPx, dyPx] for shared-track offsets.
const LINES = [
  { id: "wire", name: "Wire", sub: "protocols, from the raw bytes up",
    pts: [[8.5, 4.5], [11.6, 4.5], [13, 5.9], [13, 11.9]], flag: "W" },
  { id: "engine", name: "Engine", sub: "engines and algorithms, from scratch",
    pts: [[2.2, 4.5], [4.9, 4.5], [6, 5.6], [6, 10]], flag: "W" },
  { id: "ship", name: "Ship", sub: "launch and run websites",
    pts: [[2.4, 8], [4.4, 10], [24, 10]], flag: "W" },
  { id: "guard", name: "Guard", sub: "security",
    pts: [[17.5, 6.1], [17.5, 10, 0, D], [19.75, 10, 0, D], [19.75, 13.7, 0, -D], [17.5, 13.7, 0, -D]],
    flag: "N", radius: 9 },
  { id: "context", name: "Context", sub: "MCP servers and tooling",
    pts: [[19.5, 4.5], [22.7, 4.5], [24, 5.8], [24, 17.6]], flag: "W" },
  { id: "toolkit", name: "Toolkit", sub: "tools for working with Claude Code",
    pts: [[2.2, 17.6], [2.2, 15.3], [2.9, 14.6], [8.1, 14.6], [9, 13.7], [24, 13.7]], flagAt: [2.2, 16.1] },
  { id: "prove", name: "Prove", sub: "test a change before you trust it",
    pts: [[2.2, 17.6], [24, 17.6]], flagAt: [2.2, 17.6] },
];

// ---- stations ---------------------------------------------------------------
// [id, x, y, labelPos, tag, liveDemo, lines, opts]
// opts.cap: "v" = interchange capsule spanning two parallel tracks; dy = centre shift (px)
const STATIONS = [
  // Engine
  ["gradlab", 2.2, 4.5, "N", "autodiff", 1, ["engine"]],
  ["quill", 4.2, 4.5, "N", "bytecode VM", 1, ["engine"]],
  ["regexlab", 6, 6.3, "E", "NFA · O(n)", 1, ["engine"]],
  ["difflab", 6, 7.5, "E", "Myers O(ND)", 1, ["engine"]],
  ["miniraft", 6, 8.7, "E", "Raft", 1, ["engine"]],
  ["litesearch", 6, 10, "SW", "BM25", 1, ["engine", "ship"]],
  // Wire
  ["minidns", 8.5, 4.5, "N", "RFC 1035", 1, ["wire"]],
  ["miniws", 10.6, 4.5, "N", "RFC 6455", 1, ["wire"]],
  ["miniresp", 13, 6.7, "E", "RESP", 1, ["wire"]],
  ["minilb", 13, 8.3, "E", "health checks", 1, ["wire"]],
  ["certwatch", 13, 10, "SE", "X.509 · DER", 1, ["wire", "ship"]],
  ["cidrlab", 13, 11.9, "E", "VLSM", 1, ["wire"]],
  // Ship
  ["richdata", 2.4, 8, "N", "JSON-LD", 1, ["ship"]],
  ["addtocal", 3.4, 9, "SW", "RFC 5545", 1, ["ship"]],
  ["cfpages-lint", 8.8, 10, "S", "_headers", 1, ["ship"]],
  ["statuslight", 10.9, 10, "N", "uptime", 1, ["ship"]],
  ["shipcheck", 15.25, 10, "N", "pre-launch", 1, ["ship"]],
  ["pages-gate", 17.5, 10, "S", "password gate", 0, ["ship", "guard"], { cap: "v", dy: D / 2 }],
  ["siterisk", 19.75, 10, "N", "A–F grade", 1, ["ship", "guard"], { cap: "v", dy: D / 2 }],
  ["sitecheck-mcp", 24, 10, "SW", "MCP · no SDK", 0, ["ship", "context"]],
  // Guard
  ["ownproof", 17.5, 6.1, "E", "proof-gated", 0, ["guard"]],
  ["claude-guard", 19.75, 13.7, "SE", "PreToolUse", 0, ["guard", "toolkit"], { cap: "v", dy: -D / 2 }],
  ["secretsentry", 17.5, 13.7, "S", "PreToolUse", 0, ["guard", "toolkit"], { cap: "v", dy: -D / 2 }],
  // Context
  ["datapeek", 19.5, 4.5, "N", "SQL SELECT", 1, ["context"]],
  ["findmcp", 21.6, 4.5, "N", "BM25 search", 1, ["context"]],
  ["recall", 24, 7.6, "E", "memory", 1, ["context"]],
  ["repomap", 24, 13.7, "E", "symbols", 0, ["context", "toolkit"]],
  ["toolmarshal", 24, 15.6, "E", "policy gateway", 1, ["context"]],
  // Toolkit
  ["claude-web-skills", 4.8, 14.6, "S", "5 skills", 0, ["toolkit"]],
  ["autoformat", 3.6, 14.6, "N", "PostToolUse", 0, ["toolkit"]],
  ["testwatch", 6.4, 14.6, "N", "PostToolUse", 0, ["toolkit"]],
  ["commitcraft", 9.5, 13.7, "N", "skill", 0, ["toolkit"]],
  ["changelogger", 11.2, 13.7, "S", "skill", 0, ["toolkit"]],
  ["envcheck", 12.9, 13.7, "N", "skill", 0, ["toolkit"]],
  ["licensecheck", 14.5, 13.7, "S", "SPDX", 0, ["toolkit"]],
  ["mdlink", 16, 13.7, "N", "anchors", 0, ["toolkit"]],
  ["stayrun", 21.9, 13.7, "N", "durable jobs", 1, ["toolkit"]],
  ["review-tour", 2.2, 15.9, "E", "guided review", 0, ["toolkit"]],
  // Prove
  ["donegate", 2.2, 17.6, "S", "Stop hook", 0, ["toolkit", "prove"]],
  ["patchtrial", 5.1, 17.6, "N", "base vs head", 1, ["prove"]],
  ["contractlab", 7.6, 17.6, "S", "OpenAPI diff", 0, ["prove"]],
  ["racedrill", 10.3, 17.6, "N", "concurrency", 1, ["prove"]],
  ["lockdrill", 13, 17.6, "S", "Postgres locks", 0, ["prove"]],
  ["issuecapsule", 15.7, 17.6, "N", "Playwright", 1, ["prove"]],
  ["buildlens", 18.4, 17.6, "S", "webpack", 0, ["prove"]],
  ["wakegraph", 21.1, 17.6, "N", "impact graph", 1, ["prove"]],
  ["mcp-gauntlet", 24, 17.6, "S", "client rules", 0, ["prove", "context"]],
].map(([id, x, y, pos, tag, demo, lines, opts]) => ({ id, x, y, pos, tag, demo: !!demo, lines, ...(opts || {}) }));

// ---- themes -----------------------------------------------------------------
const THEMES = {
  dark: {
    bg: "#0A0D13", ink: "#EEF1F6", dim: "#98A2B3", faint: "#525B6B",
    grid: "#FFFFFF", gridOp: 0.045, border: "#FFFFFF", borderOp: 0.1,
    ringStroke: "#FFFFFF", ringFill: "#0A0D13", train: "#FFFFFF", flagInk: "#0A0D13",
    lines: { wire: "#FF6B4A", engine: "#F5B73B", ship: "#2CC98A", guard: "#F0539B", context: "#A084FF", toolkit: "#3DA9FC", prove: "#B7D63A" },
  },
  light: {
    bg: "#FBFAF6", ink: "#15171C", dim: "#5A6170", faint: "#A3A199",
    grid: "#000000", gridOp: 0.05, border: "#000000", borderOp: 0.12,
    ringStroke: "#15171C", ringFill: "#FFFFFF", train: "#FFFFFF", flagInk: "#FFFFFF",
    lines: { wire: "#E24A2B", engine: "#D9980F", ship: "#149E68", guard: "#D6337F", context: "#7B5BEA", toolkit: "#1E86DB", prove: "#6E8B0E" },
  },
};

// ---- geometry ---------------------------------------------------------------
const toPx = (p) => [px(p[0]) + (p[2] || 0), py(p[1]) + (p[3] || 0)];

function roundedPath(points, radius) {
  const p = points;
  let d = `M ${r1(p[0][0])} ${r1(p[0][1])}`;
  for (let i = 1; i < p.length - 1; i++) {
    const [x0, y0] = p[i - 1], [x1, y1] = p[i], [x2, y2] = p[i + 1];
    const a = Math.hypot(x1 - x0, y1 - y0), b = Math.hypot(x2 - x1, y2 - y1);
    const r = Math.min(radius, a / 2, b / 2);
    d += ` L ${r1(x1 - ((x1 - x0) / a) * r)} ${r1(y1 - ((y1 - y0) / a) * r)}`;
    d += ` Q ${r1(x1)} ${r1(y1)} ${r1(x1 + ((x2 - x1) / b) * r)} ${r1(y1 + ((y2 - y1) / b) * r)}`;
  }
  const l = p[p.length - 1];
  return d + ` L ${r1(l[0])} ${r1(l[1])}`;
}
const pathLen = (p) => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);
const mono = (s, size) => s.length * size * 0.6;

const DIR = {
  N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0],
  NE: [0.707, -0.707], SE: [0.707, 0.707], SW: [-0.707, 0.707], NW: [-0.707, -0.707],
};

function gridRef(s) {
  const col = "ABCDEF"[Math.min(5, Math.floor(px(s.x) / 200))];
  const row = 1 + Math.min(3, Math.max(0, Math.floor((py(s.y) - MAP_TOP) / ((MAP_BOTTOM - MAP_TOP) / 4))));
  return col + row;
}

// ---- render -----------------------------------------------------------------
function render(themeName) {
  const T = THEMES[themeName];
  const out = [];
  const css = [];
  const isIx = (s) => s.lines.length > 1;

  // grid + references
  const rowH = (MAP_BOTTOM - MAP_TOP) / 4;
  const g = [];
  for (let i = 1; i < 6; i++) g.push(`<path d="M${i * 200} ${MAP_TOP}V${MAP_BOTTOM}"/>`);
  for (let j = 1; j < 4; j++) g.push(`<path d="M0 ${MAP_TOP + j * rowH}H${W}"/>`);
  out.push(`<g stroke="${T.grid}" stroke-opacity="${T.gridOp}" stroke-dasharray="2 6">${g.join("")}</g>`);
  const refs = [];
  for (let i = 0; i < 6; i++) {
    const x = i * 200 + 100;
    refs.push(`<text x="${x}" y="${MAP_TOP + 5}" text-anchor="middle">${"ABCDEF"[i]}</text>`);
    refs.push(`<text x="${x}" y="${MAP_BOTTOM - 7}" text-anchor="middle">${"ABCDEF"[i]}</text>`);
  }
  for (let j = 0; j < 4; j++) {
    const y = MAP_TOP + j * rowH + rowH / 2 + 4;
    refs.push(`<text x="14" y="${y}" text-anchor="middle">${j + 1}</text>`);
    refs.push(`<text x="${W - 14}" y="${y}" text-anchor="middle">${j + 1}</text>`);
  }
  out.push(`<g class="mono" font-size="11" fill="${T.faint}">${refs.join("")}</g>`);

  // lines
  LINES.forEach((ln, i) => {
    const pts = ln.pts.map(toPx);
    const d = roundedPath(pts, ln.radius || 20);
    const color = T.lines[ln.id];
    out.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="${LW}" stroke-linecap="butt" stroke-linejoin="round"/>`);
    // trains: two per line, travelling in opposite directions
    const len = pathLen(pts);
    const dash = r1((26 / len) * 1000);
    const dur = Math.round(len / 46);
    css.push(
      `.t_${ln.id}{stroke-dasharray:${dash} ${1000 - dash};animation:t_${ln.id} ${dur}s linear infinite;}`,
      `.t_${ln.id}.b{animation-direction:reverse;animation-delay:-${Math.round(dur * 0.37)}s;}`,
      `@keyframes t_${ln.id}{from{stroke-dashoffset:1000}to{stroke-dashoffset:0}}`
    );
    out.push(
      `<path class="train t_${ln.id}" d="${d}" pathLength="1000" fill="none" stroke="${T.train}" stroke-width="3.6" stroke-linecap="round"/>`,
      `<path class="train t_${ln.id} b" d="${d}" pathLength="1000" fill="none" stroke="${T.train}" stroke-width="3.6" stroke-linecap="round"/>`
    );
    // terminus bars + line flag at the first end
    const ends = [[pts[0], pts[1], ln.pts[0]], [pts[pts.length - 1], pts[pts.length - 2], ln.pts[ln.pts.length - 1]]];
    const flag = (e) => {
      const label = ln.name.toUpperCase();
      const fw = Math.round(label.length * 7.4 + 16);
      let fx, fy;
      if (ln.flag === "N") { fx = e[0] - fw / 2; fy = e[1] - 34; }
      else { fx = e[0] - 16 - fw; fy = e[1] - 9.5; }
      out.push(
        `<rect x="${r1(fx)}" y="${r1(fy)}" width="${fw}" height="19" rx="4" fill="${color}"/>`,
        `<text class="sans" x="${r1(fx + fw / 2)}" y="${r1(fy + 13.5)}" font-size="10.5" font-weight="800" letter-spacing="1.2" text-anchor="middle" fill="${T.flagInk}">${label}</text>`
      );
    };
    ends.forEach(([e, n, raw], k) => {
      const st = STATIONS.find((s) => s.x === raw[0] && s.y === raw[1]);
      if (st && isIx(st)) return;
      const vx = e[0] - n[0], vy = e[1] - n[1], vl = Math.hypot(vx, vy);
      const nx = -vy / vl, ny = vx / vl;
      out.push(`<path d="M${r1(e[0] - nx * 11)} ${r1(e[1] - ny * 11)}L${r1(e[0] + nx * 11)} ${r1(e[1] + ny * 11)}" stroke="${color}" stroke-width="${LW}" stroke-linecap="butt"/>`);
      if (k === 0 && !ln.flagAt) flag(e);
    });
    // lines that start at an interchange have no terminus, so place their flag by hand
    if (ln.flagAt) flag(toPx(ln.flagAt));
  });

  // stations
  STATIONS.forEach((s) => {
    const x = px(s.x), y = py(s.y) + (s.dy || 0);
    const color = T.lines[s.lines[0]];
    const [dx, dy] = DIR[s.pos];
    const ix = isIx(s);
    const term = LINES.some((l) => {
      const a = l.pts[0], b = l.pts[l.pts.length - 1];
      return (a[0] === s.x && a[1] === s.y) || (b[0] === s.x && b[1] === s.y);
    });
    if (ix) {
      const dot = s.demo ? `<circle cx="${x}" cy="${r1(y)}" r="3.4" fill="${T.ringStroke}"/>` : "";
      if (s.cap) {
        out.push(`<rect x="${x - 9.5}" y="${r1(y - 13.5)}" width="19" height="27" rx="9.5" fill="${T.ringFill}" stroke="${T.ringStroke}" stroke-width="3.2"/>${dot}`);
      } else {
        out.push(`<circle cx="${x}" cy="${y}" r="9.5" fill="${T.ringFill}" stroke="${T.ringStroke}" stroke-width="3.2"/>${dot}`);
      }
    } else if (!term) {
      const a = LW / 2 - 1, b = LW / 2 + 7;
      out.push(`<path d="M${r1(x + dx * a)} ${r1(y + dy * a)}L${r1(x + dx * b)} ${r1(y + dy * b)}" stroke="${color}" stroke-width="5.5"/>`);
    }
    // label
    const gap = s.cap ? 22 : ix ? 18 : term ? 16 : 14;
    let tx, ty, anchor, tagDy;
    if (s.pos === "N") { tx = x; ty = y - gap; anchor = "middle"; tagDy = -16; }
    else if (s.pos === "S") { tx = x; ty = y + gap + 12; anchor = "middle"; tagDy = 15; }
    else if (s.pos === "E") { tx = x + gap + 3; ty = y + 5; anchor = "start"; tagDy = 15; }
    else if (s.pos === "W") { tx = x - gap - 3; ty = y + 5; anchor = "end"; tagDy = 15; }
    else if (s.pos === "SE") { tx = x + gap - 3; ty = y + gap + 9; anchor = "start"; tagDy = 15; }
    else if (s.pos === "SW") { tx = x - gap + 3; ty = y + gap + 9; anchor = "end"; tagDy = 15; }
    else { tx = x + gap - 3; ty = y - gap + 2; anchor = "start"; tagDy = -16; }
    const live = s.demo ? `<tspan font-size="8" dy="-2.5" fill="${T.ink}"> ●</tspan>` : "";
    out.push(
      `<text class="mono" x="${r1(tx)}" y="${r1(ty)}" font-size="15.5" font-weight="700" text-anchor="${anchor}" fill="${T.ink}">${s.id}${live}</text>`,
      `<text class="mono" x="${r1(tx)}" y="${r1(ty + tagDy)}" font-size="11" text-anchor="${anchor}" fill="${T.dim}">${s.tag}</text>`
    );
  });

  // title band
  const nIx = STATIONS.filter(isIx).length;
  const nLive = STATIONS.filter((s) => s.demo).length;
  out.push(`<g>
    <text class="sans" x="40" y="58" font-size="40" font-weight="800" letter-spacing="-1.2" fill="${T.ink}">Luca</text>
    <text class="mono" x="142" y="40" font-size="12.5" font-weight="700" letter-spacing="3.2" fill="${T.ink}">NETWORK MAP</text>
    <text class="sans" x="142" y="60" font-size="13.5" fill="${T.dim}">Every station is a real project: tested, documented and open source.</text>
    <text class="mono" x="${W - 40}" y="40" font-size="12.5" text-anchor="end" fill="${T.ink}">${STATIONS.length} stations · ${LINES.length} lines · ${nIx} interchanges · ${nLive} live</text>
    <text class="mono" x="${W - 40}" y="60" font-size="11.5" text-anchor="end" fill="${T.dim}">web developer · open source · edition 2026.12</text>
    <path d="M40 ${MAP_TOP - 12}H${W - 40}" stroke="${T.border}" stroke-opacity="${T.borderOp}"/>
  </g>`);

  // key band
  const ky = MAP_BOTTOM + 18;
  const key = [`<path d="M40 ${ky - 6}H${W - 40}" stroke="${T.border}" stroke-opacity="${T.borderOp}"/>`];
  LINES.forEach((ln, i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const kx = 40 + col * 400, y = ky + 22 + row * 24;
    const n = STATIONS.filter((s) => s.lines.includes(ln.id)).length;
    key.push(
      `<path d="M${kx} ${y - 4.5}h30" stroke="${T.lines[ln.id]}" stroke-width="${LW}"/>`,
      `<text class="sans" x="${kx + 40}" y="${y}" font-size="13.5" font-weight="700" fill="${T.ink}">${ln.name}</text>`,
      `<text class="sans" x="${kx + 108}" y="${y}" font-size="12.5" fill="${T.dim}">${ln.sub}</text>`,
      `<text class="mono" x="${kx + 370}" y="${y}" font-size="11.5" text-anchor="end" fill="${T.faint}">${String(n).padStart(2, "0")}</text>`
    );
  });
  const sx = 860, c0 = T.lines.ship;
  key.push(
    // station tick
    `<path d="M${sx} ${ky + 17}h26" stroke="${c0}" stroke-width="${LW}"/><path d="M${sx + 13} ${ky + 14}v-9" stroke="${c0}" stroke-width="5.5"/>`,
    `<text class="sans" x="${sx + 38}" y="${ky + 22}" font-size="12.5" fill="${T.dim}">station</text>`,
    // interchange
    `<path d="M${sx} ${ky + 41.5}h26" stroke="${c0}" stroke-width="${LW}"/><circle cx="${sx + 13}" cy="${ky + 41.5}" r="8" fill="${T.ringFill}" stroke="${T.ringStroke}" stroke-width="2.8"/>`,
    `<text class="sans" x="${sx + 38}" y="${ky + 46}" font-size="12.5" fill="${T.dim}">interchange: belongs to both lines</text>`,
    // live
    `<text class="mono" x="${sx + 13}" y="${ky + 69}" font-size="9" text-anchor="middle" fill="${T.ink}">●</text>`,
    `<text class="sans" x="${sx + 38}" y="${ky + 70}" font-size="12.5" fill="${T.dim}">runs live in your browser</text>`,
    // terminus
    `<path d="M${sx + 150} ${ky + 17}h20" stroke="${c0}" stroke-width="${LW}"/><path d="M${sx + 170} ${ky + 6}v22" stroke="${c0}" stroke-width="${LW}"/>`,
    `<text class="sans" x="${sx + 186}" y="${ky + 22}" font-size="12.5" fill="${T.dim}">terminus</text>`
  );
  out.push(`<g>${key.join("")}</g>`);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="t d">
  <title id="t">Luca: network map</title>
  <desc id="d">A transit map of ${STATIONS.length} open-source projects on ${LINES.length} lines: ${LINES.map((l) => `${l.name} (${l.sub})`).join("; ")}. Stations that sit on two lines belong to both domains. Trains run along every line.</desc>
  <style>
    .sans{font-family:-apple-system,"Segoe UI",Inter,Roboto,"Helvetica Neue",Arial,sans-serif;}
    .mono{font-family:ui-monospace,"SF Mono","Cascadia Code",Menlo,Consolas,"Liberation Mono",monospace;}
    ${css.join("\n    ")}
    @media (prefers-reduced-motion: reduce){.train{animation:none;opacity:0;}}
  </style>
  <rect width="${W}" height="${H}" rx="18" fill="${T.bg}"/>
  <rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="18" fill="none" stroke="${T.border}" stroke-opacity="${T.borderOp}"/>
  ${out.join("\n  ")}
</svg>
`;
}

// ---- per-line strip headers (README section headers) ------------------------
// Station order along each line, as a rider would meet them.
const ORDER = {
  wire: ["minidns", "miniws", "miniresp", "minilb", "certwatch", "cidrlab"],
  engine: ["gradlab", "quill", "regexlab", "difflab", "miniraft", "litesearch"],
  ship: ["richdata", "addtocal", "litesearch", "cfpages-lint", "statuslight", "certwatch", "shipcheck", "pages-gate", "siterisk", "sitecheck-mcp"],
  guard: ["ownproof", "pages-gate", "siterisk", "claude-guard", "secretsentry"],
  context: ["datapeek", "findmcp", "recall", "sitecheck-mcp", "repomap", "toolmarshal", "mcp-gauntlet"],
  toolkit: ["donegate", "review-tour", "autoformat", "claude-web-skills", "testwatch", "commitcraft", "changelogger", "envcheck", "licensecheck", "mdlink", "secretsentry", "claude-guard", "stayrun", "repomap"],
  prove: ["donegate", "patchtrial", "contractlab", "racedrill", "lockdrill", "issuecapsule", "buildlens", "wakegraph", "mcp-gauntlet"],
};

function renderStrip(ln, themeName) {
  const T = THEMES[themeName];
  const SW = 1200, SH = 62, y = 46;
  const color = T.lines[ln.id];
  const ids = ORDER[ln.id];
  const pageBg = themeName === "dark" ? "#0d1117" : "#ffffff";
  const label = ln.name.toUpperCase() + " LINE";
  const fw = Math.round(label.length * 10.4 + 26);
  const x0 = 14, x1 = SW - 14;
  const marks = ids.map((id, i) => {
    const x = r1(x0 + ((x1 - x0) * (i + 0.5)) / ids.length);
    const st = STATIONS.find((s) => s.id === id);
    return st.lines.length > 1
      ? `<circle cx="${x}" cy="${y}" r="8" fill="${pageBg}" stroke="${T.ringStroke}" stroke-width="2.8"/>`
      : `<path d="M${x} ${y - 3}v-10" stroke="${color}" stroke-width="5.5"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SW} ${SH}" width="${SW}" height="${SH}" role="img" aria-label="${ln.name} line: ${ln.sub}. ${ids.length} stations.">
  <style>.sans{font-family:-apple-system,"Segoe UI",Inter,Roboto,"Helvetica Neue",Arial,sans-serif;}.mono{font-family:ui-monospace,"SF Mono","Cascadia Code",Menlo,Consolas,"Liberation Mono",monospace;}</style>
  <rect x="0" y="0" width="${fw}" height="27" rx="5" fill="${color}"/>
  <text class="sans" x="${fw / 2}" y="19" font-size="15" font-weight="800" letter-spacing="1.6" text-anchor="middle" fill="${T.flagInk}">${label}</text>
  <text class="sans" x="${fw + 14}" y="19" font-size="16" fill="${T.dim}">${ln.sub}</text>
  <text class="mono" x="${SW}" y="19" font-size="13" text-anchor="end" fill="${T.dim}">${String(ids.length).padStart(2, "0")} stations</text>
  <path d="M${x0} ${y}H${x1}" stroke="${color}" stroke-width="${LW}"/>
  <path d="M${x0} ${y - 11}v22M${x1} ${y - 11}v22" stroke="${color}" stroke-width="${LW}"/>
  ${marks.join("\n  ")}
</svg>
`;
}

mkdirSync(join(ROOT, "assets", "lines"), { recursive: true });
for (const theme of Object.keys(THEMES)) {
  const svg = render(theme);
  writeFileSync(join(ROOT, "assets", `network-${theme}.svg`), svg);
  console.log(`wrote assets/network-${theme}.svg`, svg.length, "bytes");
}
for (const ln of LINES) for (const theme of Object.keys(THEMES)) {
  writeFileSync(join(ROOT, "assets", "lines", `${ln.id}-${theme}.svg`), renderStrip(ln, theme));
}
console.log("wrote assets/lines/*.svg");
const index = STATIONS.map((s) => ({ id: s.id, lines: s.lines, grid: gridRef(s), tag: s.tag, demo: s.demo }))
  .sort((a, b) => a.id.localeCompare(b.id));
writeFileSync(join(ROOT, "assets", "network.json"), JSON.stringify({ lines: LINES.map((l) => ({ id: l.id, name: l.name, sub: l.sub, stations: ORDER[l.id] })), stations: index }, null, 2) + "\n");
console.log("wrote assets/network.json", index.length, "stations");
