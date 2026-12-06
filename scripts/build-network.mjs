// Builds assets/hero.svg — a transit-map "network" banner for the profile.
// Each line is a domain; each station is a real project; interchanges are
// where domains meet. Signal pulses and trains ride the lines (CSS only,
// with a reduced-motion fallback). Pure string generation, zero deps.
//
//   node scripts/build-network.mjs            # writes assets/hero.svg
//
// Geometry is octolinear (segments at 0/45/90°) like a real metro map;
// corners are rounded by roundedPath(). Edit LINES below to retune.

import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const W = 1200;
const H = 470;

// ---- palette (cohesive with the rest of the profile) ----------------------
const BG0 = "#0B0B14";
const BG1 = "#0E1420";
const INK = "#E9E9F2";
const DIM = "#8B8BA3";
const FAINT = "#5A5A72";

// ---- the network ----------------------------------------------------------
// Each line: color, name, count badge, the octolinear point path, and the
// stations drawn on it. Station `o` = label offset direction.
const LINES = [
  {
    id: "sys",
    name: "Systems, from scratch",
    color: "#FF8A5B",
    count: 10,
    pts: [[392, 356], [540, 356], [600, 296], [600, 206], [600, 150], [784, 150], [1066, 150]],
    stations: [
      { x: 392, y: 356, name: "quill", o: "b" },
      { x: 540, y: 356, name: "gradlab", o: "b" },
      { x: 784, y: 150, name: "miniraft", o: "a" },
      { x: 1066, y: 150, name: "difflab", o: "r" },
    ],
  },
  {
    id: "ship",
    name: "Ship & run websites",
    color: "#2CE59B",
    count: 9,
    pts: [[340, 206], [600, 206], [1080, 206]],
    stations: [
      { x: 340, y: 206, name: "siterisk", o: "l" },
      { x: 820, y: 206, name: "statuslight", o: "a" },
      { x: 1080, y: 206, name: "certwatch", o: "r" },
    ],
  },
  {
    id: "ai",
    name: "AI tooling (MCP)",
    color: "#9B7BFF",
    count: 7,
    pts: [[392, 130], [548, 130], [646, 228], [646, 250], [710, 312], [988, 312]],
    stations: [
      { x: 392, y: 130, name: "datapeek", o: "a" },
      { x: 548, y: 130, name: "findmcp", o: "a" },
      { x: 988, y: 312, name: "recall", o: "r" },
    ],
  },
  {
    id: "cc",
    name: "Claude Code toolkit",
    color: "#4CC2FF",
    count: 9,
    pts: [[448, 330], [590, 330], [646, 274], [646, 250], [900, 250], [1000, 250]],
    stations: [
      { x: 448, y: 330, name: "secretsentry", o: "a" },
      { x: 1000, y: 250, name: "repomap", o: "r" },
    ],
  },
];

// Interchanges — where lines meet. Drawn on top as double-ring stations.
const INTERCHANGES = [
  { x: 600, y: 206, name: "" }, // sys × ship
  { x: 646, y: 250, name: "velutinous", hub: true }, // ai × cc
];

// ---- geometry helpers -----------------------------------------------------
function roundedPath(points, radius) {
  if (points.length < 2) return "";
  const p = points;
  let d = `M ${p[0][0]} ${p[0][1]}`;
  for (let i = 1; i < p.length - 1; i++) {
    const [x0, y0] = p[i - 1];
    const [x1, y1] = p[i];
    const [x2, y2] = p[i + 1];
    // vector in, vector out
    const inLen = Math.hypot(x1 - x0, y1 - y0);
    const outLen = Math.hypot(x2 - x1, y2 - y1);
    const r = Math.min(radius, inLen / 2, outLen / 2);
    const ix = x1 - ((x1 - x0) / inLen) * r;
    const iy = y1 - ((y1 - y0) / inLen) * r;
    const ox = x1 + ((x2 - x1) / outLen) * r;
    const oy = y1 + ((y2 - y1) / outLen) * r;
    d += ` L ${round(ix)} ${round(iy)} Q ${x1} ${y1} ${round(ox)} ${round(oy)}`;
  }
  const last = p[p.length - 1];
  d += ` L ${last[0]} ${last[1]}`;
  return d;
}
const round = (n) => Math.round(n * 10) / 10;

// label placement around a station
function labelAttrs(o) {
  switch (o) {
    case "a": return { dx: 0, dy: -18, anchor: "middle" };
    case "b": return { dx: 0, dy: 30, anchor: "middle" };
    case "l": return { dx: -16, dy: 5, anchor: "end" };
    case "r": return { dx: 16, dy: 5, anchor: "start" };
    default: return { dx: 0, dy: -18, anchor: "middle" };
  }
}

// ---- svg assembly ---------------------------------------------------------
function build() {
  const defs = [];
  const style = [];
  const body = [];

  // line paths (base glow + solid)
  LINES.forEach((ln) => {
    const d = roundedPath(ln.pts, 26);
    body.push(
      `<path d="${d}" fill="none" stroke="${ln.color}" stroke-opacity=".16" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`,
      `<path id="p_${ln.id}" d="${d}" fill="none" stroke="${ln.color}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>`
    );
    // signal pulse: a short bright dash that travels the line
    const totalLen = pathLen(ln.pts, 26);
    style.push(
      `.pulse_${ln.id}{stroke-dasharray:46 ${Math.round(totalLen)};stroke-dashoffset:${Math.round(totalLen) + 46};animation:run_${ln.id} 7s linear infinite;}`,
      `@keyframes run_${ln.id}{to{stroke-dashoffset:-${46};}}`
    );
    body.push(
      `<path class="pulse_${ln.id}" d="${d}" fill="none" stroke="#FFFFFF" stroke-opacity=".9" stroke-width="5.5" stroke-linecap="round"/>`
    );
  });

  // stations
  LINES.forEach((ln) => {
    ln.stations.forEach((s) => {
      body.push(station(s.x, s.y, ln.color));
      body.push(stationLabel(s.x, s.y, s.name, s.o));
    });
  });

  // interchanges on top
  INTERCHANGES.forEach((ix) => {
    body.push(interchange(ix.x, ix.y, ix.hub));
    if (ix.name) {
      // A small dark pill above the hub keeps the label legible over the lines.
      const tw = approxW(ix.name, 18) + 28;
      const px = ix.x - tw / 2;
      const py = ix.y - 82;
      body.push(
        `<g><rect x="${round(px)}" y="${py}" width="${tw}" height="30" rx="15" fill="${BG0}" fill-opacity=".82" stroke="#FFFFFF" stroke-opacity=".16"/>` +
          `<text class="sans" x="${ix.x}" y="${py + 20}" font-size="17" font-weight="800" text-anchor="middle" fill="${INK}" letter-spacing=".2">${ix.name}</text></g>`
      );
    }
  });

  // title cartouche (top-left)
  body.push(titleBlock());
  // legend (bottom)
  body.push(legend());

  const css = `
    .sans{font-family:-apple-system,"Segoe UI",Inter,Roboto,"Helvetica Neue",Arial,sans-serif;}
    .mono{font-family:ui-monospace,"SF Mono","Cascadia Code",Menlo,Consolas,monospace;}
    ${style.join("\n    ")}
    @media (prefers-reduced-motion: reduce){
      ${LINES.map((l) => `.pulse_${l.id}`).join(",")}{animation:none;opacity:0;}
    }
  `;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="t d">
  <title id="t">Luca — the network</title>
  <desc id="d">A transit map of everything Luca builds: four lines — systems from scratch, ship &amp; run websites, AI tooling, and a Claude Code toolkit — meeting at interchange stations, with live signal pulses running along each line.</desc>
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${BG0}"/><stop offset="1" stop-color="${BG1}"/></linearGradient>
    <pattern id="grid" width="34" height="34" patternUnits="userSpaceOnUse"><path d="M34 0H0V34" fill="none" stroke="#FFFFFF" stroke-opacity=".04"/></pattern>
    <radialGradient id="vignette" cx=".5" cy=".42" r=".75"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".45"/></radialGradient>
    <clipPath id="frame"><rect width="${W}" height="${H}" rx="24"/></clipPath>
  </defs>
  <style>${css}</style>
  <g clip-path="url(#frame)">
    <rect width="${W}" height="${H}" fill="url(#bg)"/>
    <rect width="${W}" height="${H}" fill="url(#grid)"/>
    ${body.join("\n    ")}
    <rect width="${W}" height="${H}" fill="url(#vignette)"/>
    <rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="24" fill="none" stroke="#FFFFFF" stroke-opacity=".08"/>
  </g>
</svg>
`;
}

function pathLen(points, radius) {
  // approximate: sum of segment lengths (rounding shortens slightly, ignore)
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    len += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  return len;
}

function station(x, y, color) {
  return `<g><circle cx="${x}" cy="${y}" r="8.5" fill="${BG0}" stroke="${color}" stroke-width="4"/><circle cx="${x}" cy="${y}" r="2.6" fill="${color}"/></g>`;
}

function stationLabel(x, y, name, o) {
  const a = labelAttrs(o);
  return `<text class="mono" x="${x + a.dx}" y="${y + a.dy}" font-size="15" font-weight="600" text-anchor="${a.anchor}" fill="${INK}">${name}</text>`;
}

function interchange(x, y, hub) {
  const outer = hub ? 16 : 12;
  const inner = hub ? 10 : 7;
  return `<g><circle cx="${x}" cy="${y}" r="${outer}" fill="${BG0}" stroke="#FFFFFF" stroke-width="3.5"/><circle cx="${x}" cy="${y}" r="${inner}" fill="#FFFFFF" fill-opacity=".9"/></g>`;
}

function titleBlock() {
  return `<g class="sans" transform="translate(44 54)">
      <g>
        <rect width="286" height="34" rx="17" fill="#FFFFFF" fill-opacity=".06" stroke="#FFFFFF" stroke-opacity=".14"/>
        <circle cx="20" cy="17" r="4" fill="#2CE59B"/>
        <text x="36" y="22" font-size="12.5" font-weight="700" letter-spacing="1.8" fill="#C9C9DA">WEB DEVELOPER · OPEN SOURCE</text>
      </g>
      <text x="0" y="104" font-size="62" font-weight="800" letter-spacing="-2" fill="#FFFFFF">Luca</text>
      <text class="mono" x="2" y="140" font-size="15" letter-spacing="3" fill="${DIM}">THE NETWORK</text>
      <text x="2" y="176" font-size="16" font-weight="500" fill="#C9C9DA">Everything I build, as one map.</text>
    </g>`;
}

function legend() {
  const items = LINES.map((l) => ({ name: l.name, color: l.color, count: l.count }));
  let x = 44;
  const y = H - 36;
  const parts = [`<g class="sans">`];
  items.forEach((it) => {
    const label = `${it.name}`;
    const wtext = approxW(label, 13) + 26 + 34;
    parts.push(
      `<g transform="translate(${x} ${y})">
        <rect x="0" y="-15" width="26" height="6" rx="3" fill="${it.color}"/>
        <text x="34" y="-6" font-size="13" font-weight="600" fill="${INK}">${label}</text>
        <text class="mono" x="${34 + approxW(label, 13) + 8}" y="-6" font-size="12" fill="${FAINT}">${it.count}</text>
      </g>`
    );
    x += wtext + 22;
  });
  parts.push(`</g>`);
  return parts.join("\n    ");
}

// rough text width for layout
function approxW(s, size) {
  return Math.round(s.length * size * 0.56);
}

const svg = build();
mkdirSync(join(ROOT, "assets"), { recursive: true });
writeFileSync(join(ROOT, "assets", "hero.svg"), svg);
console.log("wrote assets/hero.svg", svg.length, "bytes");
