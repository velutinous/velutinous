#!/usr/bin/env node
// Generate a self-hosted "at a glance" metrics card (assets/metrics.svg) for the
// profile README — no third-party widget, no tracking pixel, just an SVG this
// repo serves itself. A GitHub Action re-runs it on a schedule so it stays fresh.
//
// The numbers that can be read from GitHub (public repo count, stars, forks,
// language mix) are pulled live with `gh` when a token is present; the curated
// facts that GitHub can't count for me (live demos, runtime dependencies, the
// total test count across every repo) are kept here and are true as written.
// Nothing is invented: if a live value can't be fetched, the card falls back to
// the figure recorded below.

import { execSync } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
import { figures } from "./map/projects.mjs";

const map = figures();

// ---- curated, verified facts (update when they change) ----------------------
const CURATED = {
  projects: map.projects,      // public project repos (excludes this profile repo)
  liveDemos: map.tryable,     // projects with a demo you can use in the browser
  tests: 1700,       // test cases declared across all repos (counted 2026-12-24; shown as "1700+")
  zeroDeps: 41,      // projects with no third-party runtime dependencies
};

// Live metrics, filled from GitHub when possible.
const live = { repos: null, stars: 0, forks: 0, languages: {} };

function gh(path) {
  return JSON.parse(execSync(`gh api ${path} --paginate`, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
}

try {
  // Public, non-fork repos owned by the user. Works in Actions with the default token.
  const user = process.env.PROFILE_USER || "velutinous";
  const repos = gh(`users/${user}/repos?per_page=100&type=owner`).filter((r) => !r.fork);
  live.repos = repos.length;
  for (const r of repos) {
    live.stars += r.stargazers_count || 0;
    live.forks += r.forks_count || 0;
    if (r.language) live.languages[r.language] = (live.languages[r.language] || 0) + 1;
  }
  console.error(`fetched ${live.repos} repos, ${live.stars} stars`);
} catch (err) {
  console.error("live fetch unavailable, using curated figures:", err.message);
}

// ---- values to render -------------------------------------------------------
const projects = live.repos != null ? Math.max(live.repos - 1, CURATED.projects) : CURATED.projects; // -1 for the profile repo
const stars = live.stars;
const forks = live.forks;
const updated = new Date().toISOString().slice(0, 10);

// Language mix for the bar. Default to the real stack when GitHub gives nothing.
const DEFAULT_LANGS = { JavaScript: 16, HTML: 1, CSS: 1 };
const langs = Object.keys(live.languages).length ? live.languages : DEFAULT_LANGS;
const langTotal = Object.values(langs).reduce((a, b) => a + b, 0) || 1;
const LANG_COLOR = { JavaScript: "#f1e05a", HTML: "#e34c26", CSS: "#563d7c", TypeScript: "#3178c6", Shell: "#89e051", Svelte: "#ff3e00" };
const langBar = Object.entries(langs)
  .sort((a, b) => b[1] - a[1])
  .map(([name, n]) => ({ name, pct: (n / langTotal) * 100, color: LANG_COLOR[name] || "#8b949e" }));

// ---- SVG --------------------------------------------------------------------
const W = 860, H = 230;
const tiles = [
  { n: String(projects), l: "public projects" },
  { n: String(CURATED.liveDemos), l: "browser demos" },
  { n: `${CURATED.tests}+`, l: "automated tests" },
  { n: String(CURATED.zeroDeps), l: "with zero deps" },
];

const tileW = (W - 48 * 2 - 24 * 3) / 4; // padding 48, gaps 24
function tile(t, i) {
  const x = 48 + i * (tileW + 24);
  const cx = x + tileW / 2;
  return `
    <g class="tile" style="animation-delay:${(0.12 + i * 0.14).toFixed(2)}s">
      <rect x="${cx - 9}" y="82" width="18" height="3" rx="1.5" fill="url(#brand)"/>
      <text class="num" x="${cx}" y="124" text-anchor="middle">${t.n}</text>
      <text class="lbl" x="${cx}" y="146" text-anchor="middle">${t.l}</text>
    </g>`;
}

// Language bar
let bx = 48;
const barY = 168, barW = W - 96, barH = 10;
const segs = langBar
  .map((s, i) => {
    const w = (s.pct / 100) * barW;
    const seg = `<rect class="seg" style="animation-delay:${(0.5 + i * 0.1).toFixed(2)}s" x="${bx.toFixed(1)}" y="${barY}" width="${Math.max(w - 2, 1).toFixed(1)}" height="${barH}" rx="2" fill="${s.color}"/>`;
    bx += w;
    return seg;
  })
  .join("");
const legend = langBar
  .slice(0, 4)
  .map((s, i) => `<g transform="translate(${48 + i * 150},${barY + 34})"><circle cx="5" cy="-4" r="5" fill="${s.color}"/><text class="leg" x="16" y="0">${s.name} ${s.pct.toFixed(0)}%</text></g>`)
  .join("");

const starLine = stars > 0 || forks > 0 ? ` · ★ ${stars} · ⑂ ${forks}` : "";

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="At a glance: ${projects} public projects, ${CURATED.liveDemos} browser demos, ${CURATED.tests}+ tests, ${CURATED.zeroDeps} with zero third-party runtime dependencies.">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0B0B14"/><stop offset="1" stop-color="#0E1420"/>
    </linearGradient>
    <linearGradient id="brand" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#9B7BFF"/><stop offset="1" stop-color="#2CE59B"/>
    </linearGradient>
    <pattern id="grid" width="34" height="34" patternUnits="userSpaceOnUse">
      <path d="M34 0H0V34" fill="none" stroke="#FFFFFF" stroke-opacity=".04"/>
    </pattern>
    <linearGradient id="shimmer" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#9B7BFF"/>
      <stop offset="0.5" stop-color="#E9DEFF"/>
      <stop offset="1" stop-color="#2CE59B"/>
      <animateTransform attributeName="gradientTransform" type="translate" from="-1 0" to="1 0" dur="3.2s" repeatCount="indefinite"/>
    </linearGradient>
  </defs>
  <style>
    text { font-family: -apple-system, "Segoe UI", Inter, Roboto, Arial, sans-serif; }
    .title { fill:#ECECF1; font-size:15px; font-weight:700; letter-spacing:.02em; }
    .num { fill:#fff; font-size:38px; font-weight:800; letter-spacing:-.02em; }
    .lbl { fill:#9A9AB0; font-size:12px; letter-spacing:.04em; }
    .leg { fill:#9A9AB0; font-size:11px; }
    .foot { fill:#6E6E86; font-size:11px; }
    .tile { opacity:0; animation: rise .7s cubic-bezier(.2,.7,.2,1) forwards; }
    @keyframes rise { from { opacity:0; transform: translateY(14px); } to { opacity:1; transform: translateY(0); } }
    .seg { transform: scaleX(0); transform-box: fill-box; transform-origin: left center;
           animation: grow .9s cubic-bezier(.2,.7,.2,1) forwards; }
    @keyframes grow { to { transform: scaleX(1); } }
    .pulse { animation: pulse 2.4s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
    @keyframes pulse { 0%,100% { opacity:1; } 50% { opacity:.35; } }
    @media (prefers-reduced-motion: reduce) {
      .tile,.seg { animation: none; opacity:1; transform: none; }
      .pulse { animation: none; }
    }
  </style>
  <rect width="${W}" height="${H}" rx="18" fill="url(#bg)"/>
  <rect width="${W}" height="${H}" rx="18" fill="url(#grid)"/>
  <rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="17" fill="none" stroke="#2A2A37"/>
  <rect x="48" y="34" width="46" height="3" rx="1.5" fill="url(#shimmer)"/>
  <circle class="pulse" cx="112" cy="35.5" r="4" fill="#2CE59B"/>
  <text class="sans title" x="126" y="39">At a glance</text>
  ${tiles.map(tile).join("")}
  ${segs}
  ${legend}
  <text class="sans foot" x="${W - 48}" y="${barY + 34}" text-anchor="end">updated ${updated}${starLine} · self-hosted</text>
</svg>`;

mkdirSync("assets", { recursive: true });
writeFileSync("assets/metrics.svg", svg);
console.error(`wrote assets/metrics.svg (${projects} projects, langs: ${langBar.map((l) => l.name).join(",")})`);
