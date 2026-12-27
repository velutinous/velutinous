// The two editions of the map: a labelled poster and a 2:1 overview.
import { LINES, PROJECTS, figures } from "./projects.mjs";
import { C, audit, badge, drawNetwork, figureLine, monogram, network, strokes, text } from "./draw.mjs";

const frame = (W, H, title, desc, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="t d">
<title id="t">${title}</title>
<desc id="d">${desc}</desc>
<rect width="${W}" height="${H}" fill="${C.bg}"/>
${body}
</svg>
`;
const starts = (net, size, gap) => {
  const at = (id, x, y) => ({ name: `the ${id} badge`, ...badge(LINES.find((l) => l.id === id), x, y, size) });
  const { paths: p, st } = net, dx = size / 2 + gap;
  return [
    ...["ship", "engine", "wire", "context", "guard"].map((id) => at(id, p[id][0][0] - dx, p[id][0][1])),
    at("prove", st.donegate.x - dx - 2, p.prove[0][1]),
    at("toolkit", p.toolkit[1][0] - dx, net.badgeT),
  ].map(({ box, ...b }) => ({ ...b, ...box }));
};

export function poster() {
  const W = 1440, H = 1200, LW = 11;
  const xs = (i) => 110 + i * (1120 / 9), xt = (i) => 191 + i * (1039 / 12), xp = (i) => 110 + i * 112;
  const net = network({
    LW, R: 36, gutter: 6, S: 570, T: 810, P: 975, top: 290, drop: 60, xs, xt, xp, ctx: 1230, uturn: 62,
    eng: 110, quill: 224, engY: [392, 448, 504], wire: 466, miniws: 582, wireY: [408, 484], velvet: 640, cidr: 700,
    ctxStart: 962, findmcp: 1090, ctxDir: [1, 0], recall: 430, marshal: 892, own: [170, 110], gateLead: 26, badgeT: 892, sideY: [864, 890, 916], ctxY: [500, 650, 690, 730], turnY: [650, 730],
    above: ["gradlab", "quill", "minidns", "miniws", "datapeek", "findmcp", "richdata", "cfpages-lint", "certwatch", "pages-gate", "sitecheck-mcp",
      "review-tour", "claude-web-skills", "commitcraft", "envcheck", "mdlink", "claude-guard", "repomap", "patchtrial", "racedrill", "issuecapsule", "wakegraph", "upgradebench"],
  });
  const art = drawNetwork(net, {
    labels: PROJECTS.map((p) => p.id), size: 19, pad: 7,
    nudge: {
      litesearch: { dir: [0, 1] }, certwatch: { dir: [1, 0], anchor: "start", x: -4, y: -26 },
      "sitecheck-mcp": { dir: [1, 0] }, repomap: { dir: [1, 0] },
    },
  });
  const badges = starts(net, 26, 18);
  const body = [];
  body.push(monogram(64, 62, 104));
  body.push(text("Luca", 196, 146, 118, { weight: "black", track: -5 }).svg);
  body.push(text("Open-source project map", 1376, 112, 38, { anchor: "end", track: -0.6 }).svg);
  body.push(text(figureLine(), 1376, 146, 18, { weight: "regular", fill: C.dim, anchor: "end" }).svg);
  body.push(`<path d="M64 196H1376" stroke="${C.dim}" stroke-opacity=".35"/>`);
  body.push(art.svg, ...badges.map((b) => b.svg));
  // key
  const y0 = 1078;
  body.push(`<path d="M64 ${y0 - 34}H1376" stroke="${C.dim}" stroke-opacity=".35"/>`);
  LINES.forEach((l, i) => {
    const x = 78 + (i % 4) * 336, y = y0 + 6 + Math.floor(i / 4) * 54;
    body.push(badge(l, x, y, 28).svg, strokes(l.pattern, `M${x + 24} ${y}h44`, LW), text(l.name, x + 80, y - 1, 17).svg, text(l.sub, x + 80, y + 19, 14.5, { weight: "regular", fill: C.dim }).svg);
  });
  const kx = 78 + 3 * 336, ky = y0 + 60;
  body.push(`<circle cx="${kx}" cy="${ky}" r="11.2" fill="${C.bg}" stroke="${C.ink}" stroke-width="4.2"/>`, text("Transfer", kx + 80, ky - 1, 17).svg,
    text("project on two lines", kx + 80, ky + 19, 14.5, { weight: "regular", fill: C.dim }).svg);
  const f = figures();
  return {
    svg: frame(W, H, "Luca: open-source project map", `All ${f.projects} projects on ${f.lines} lines. ${LINES.map((l) => `${l.name} (${l.sub}): ${l.stops.join(", ")}`).join(". ")}.`, body.join("\n")),
    problems: audit(art, badges, { W, H, LW, clear: 5 }), names: art.boxes.map((b) => b.id), stations: Object.keys(net.st),
  };
}

export const KEY_STOPS = ["quill", "minidns", "siterisk", "donegate", "contractlab", "buildlens", "mcp-gauntlet"];

// The small layout: the overview draws it flat, the profile hero drapes it over hills.
export function smallNetwork() {
  const LW = 9;
  const xs = (i) => 72 + i * 95.5, xt = (i) => 131.5 + i * (800 / 12), xp = (i) => 72 + i * 85.95;
  return network({
    LW, R: 24, gutter: 4, S: 285, T: 366, P: 440, top: 166, drop: 34, xs, xt, xp, ctx: 931.5, uturn: 48,
    eng: 72, quill: 150, engY: [217, 237, 257], wire: 360, miniws: 440, wireY: [217, 249], velvet: 314, cidr: 338,
    ctxStart: 740, findmcp: 825, ctxDir: [-1, 0], recall: 222, marshal: 388, own: [110, 34], gateLead: 22, badgeT: 398, sideY: [385, 403, 421], ctxY: [252, 308, 326, 344], turnY: [313, 340],
    above: ["siterisk", "miniws", "donegate", "mcp-gauntlet"],
  });
}

export function overview() {
  const W = 1000, H = 500, LW = 9, net = smallNetwork();
  const art = drawNetwork(net, { labels: KEY_STOPS, size: 30, pad: 7,
    nudge: { minidns: { x: 50 }, donegate: { dir: [1, 0], anchor: "start", y: -28, x: -2 }, "mcp-gauntlet": { dir: [-1, 0], y: -28, x: 2 } } });
  const badges = starts(net, 28, 12);
  const body = [monogram(30, 26, 76), text("Luca", 122, 88, 88, { weight: "black", track: -4 }).svg,
    text("Open-source project map", 970, 62, 37, { anchor: "end", track: -0.7 }).svg,
    text(`${figures().projects} projects, ${figures().tryable} to try in your browser`, 970, 98, 25, { weight: "regular", fill: C.dim, anchor: "end" }).svg,
    art.svg, ...badges.map((b) => b.svg)];
  const f = figures();
  return {
    svg: frame(W, H, "Luca: open-source project map", `Overview of ${f.projects} projects on ${f.lines} lines: ${LINES.map((l) => l.name).join(", ")}. Named stops: ${KEY_STOPS.join(", ")}.`, body.join("\n")),
    problems: audit(art, badges, { W, H, LW, clear: 4 }), names: art.boxes.map((b) => b.id), stations: Object.keys(net.st),
  };
}
