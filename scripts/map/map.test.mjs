// node --test scripts/map/map.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { FORKS, LINES, PROJECTS, START, STARTED, byId, figures, linesOf, repoUrl } from "./projects.mjs";
import { C } from "./draw.mjs";
import { KEY_STOPS, overview, poster } from "./editions.mjs";
import { profileBanner } from "./profile.mjs";

const root = new URL("../../", import.meta.url);
const read = (f) => readFileSync(new URL(f, root), "utf8");
const ids = PROJECTS.map((p) => p.id);
const editions = { poster: poster(), overview: overview() };

test("projects are unique and every one is on a line", () => {
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(new Set(LINES.flatMap((l) => l.stops)), new Set(ids));
  for (const l of LINES) assert.equal(new Set(l.stops).size, l.stops.length, l.name);
  for (const id of ids) assert.ok(linesOf(id).length <= 2, `${id} is on more than two lines`);
  assert.equal(new Set(LINES.map((l) => l.code)).size, LINES.length);
});
test("figures count unique projects and only checked demos", () => {
  const f = figures();
  assert.equal(f.projects, new Set(ids).size);
  assert.equal(f.tryable + f.samples + f.status, PROJECTS.filter((p) => p.demo?.checked).length);
  for (const p of PROJECTS) if (p.demo) { assert.match(p.demo.checked, /^\d{4}-\d\d-\d\d$/, p.id); assert.match(p.demo.kind, /^(try|sample|status)$/); }
});
test("both editions draw every station once; the poster names them all", () => {
  for (const [name, e] of Object.entries(editions)) assert.deepEqual([...e.stations].sort(), [...ids].sort(), name);
  assert.deepEqual([...editions.poster.names].sort(), [...ids].sort());
  assert.deepEqual(editions.overview.names, KEY_STOPS);
  assert.ok(KEY_STOPS.length >= 5 && KEY_STOPS.length <= 7);
});
test("no name collides with a name, station, track, badge or edge", () => {
  for (const [name, e] of Object.entries(editions)) assert.deepEqual(e.problems, [], name);
});
test("the images are static and need no fonts", () => {
  for (const e of Object.values(editions)) assert.doesNotMatch(e.svg, /<(text|style|script|animate|a|image|filter|linearGradient)\b|font-family|href=/);
});
test("text on the ink background meets 4.5:1, tracks meet 3:1", () => {
  const lum = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const c of [C.ink, C.dim]) assert.ok(ratio(c, C.bg) >= 4.5, c);
  for (const l of LINES) { assert.ok(ratio(l.hue, C.bg) >= 4.5, `${l.name} badge`); assert.ok(ratio(l.ink, "#ffffff") >= 3, `${l.name} light`); }
});
test("without colour, every line has a pattern of its own", () => {
  assert.equal(new Set(LINES.map((l) => l.pattern)).size, LINES.length);
});
test("the hero shows every station, hides no track and respects reduced motion", () => {
  const hero = profileBanner();
  assert.deepEqual([...hero.stations].sort(), [...ids].sort());
  assert.deepEqual(hero.hidden, []);
  assert.match(hero.svg, /prefers-reduced-motion:reduce/);
  assert.doesNotMatch(hero.svg, /NaN|<(text|script|image|a)\b|font-family|href=/);
});
test("the front page has a tile for every project that opens its demo or its code", () => {
  const front = read("README.md");
  for (const p of PROJECTS) {
    const to = p.demo?.kind === "try" ? p.demo.url : p.repo;
    assert.ok(front.includes(`<a href="${to}"><img src="assets/tiles/${p.id}.svg"`), p.id);
    assert.equal(read(`assets/tiles/${p.id}.svg`).includes("M") && /<path d="M[\d.]+ 31v22l19-11z"/.test(read(`assets/tiles/${p.id}.svg`)), p.demo?.kind === "try", p.id);
  }
});
test("the rest of the account is linked once, and velvet leads the front page", () => {
  const front = read("README.md");
  for (const id of [...STARTED, ...FORKS]) {
    assert.ok(!byId.has(id), id);
    assert.equal(front.split(`<a href="${repoUrl(id)}"><img src="assets/tiles/${id}.svg"`).length, 2, id);
  }
  assert.ok(front.indexOf("assets/velvet.svg") < front.indexOf("## Browser experiments"));
});
test("the index lists each line's projects with a purpose, and START is real", () => {
  const md = read("MAP.md");
  for (const l of LINES) {
    const part = md.split(`## ${l.name}\n`)[1].split("\n## ")[0];
    assert.deepEqual([...part.matchAll(/^- \*\*\[([\w-]+)\]/gm)].map((m) => m[1]), l.stops, l.name);
    for (const id of l.stops) assert.ok(part.includes(byId.get(id).purpose), id);
  }
  for (const s of START) assert.ok(byId.has(s.id));
});
test("generated files are current and local links resolve", () => {
  execFileSync(process.execPath, [fileURLToPath(new URL("scripts/build-map.mjs", root)), "--check"]);
  for (const f of ["README.md", "MAP.md"]) for (const [, u] of read(f).matchAll(/(?:src|srcset|href)="([^"#]+)"|\]\(([^)#]+)\)/g).map((m) => [0, m[1] ?? m[2]]))
    if (!/^(https?|mailto):/.test(u)) assert.ok(existsSync(new URL(u, root)), `${f}: ${u}`);
});
