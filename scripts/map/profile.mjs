// The profile artwork: the project map as a night railway laid over engraved hills.
// Everything is computed here; the lettering is the map's outlined type.
import { C, strokes, text, track } from "./draw.mjs";
import { smallNetwork } from "./editions.mjs";
import { LINES, linesOf } from "./projects.mjs";

const W = 1440, H = 720;
const n1 = (v) => Math.round(v * 10) / 10;
const bell = (x) => Math.exp(-x * x);
const step = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };

// Ground height at a point. u runs left to right across the map and v runs back
// to front; the map itself covers 0 to 1 both ways, with mountains behind it.
function height(u, v) {
  const range = (1 - step(-0.62, 0.0, v)) * (0.72 + 0.28 * step(-1.05, -0.6, v));
  const peaks = 108 * bell((u - 0.735 - 0.12 * v) / 0.105) + 124 * bell((u - 0.93 + 0.1 * v) / 0.085) + 128 * bell((u - 0.545 + 0.06 * v) / 0.075)
    + 92 * bell((u - 1.12) / 0.09) + 40 * bell((u - 0.38) / 0.09) + 12 * Math.sin(31 * u + 5 * v) * bell((u - 0.75) / 0.3);
  return range * peaks
    + 52 * bell((u - 0.42) / 0.13) * bell((v - 0.66) / 0.3) + 40 * bell((u - 0.79) / 0.12) * bell((v - 0.2) / 0.28)
    + 34 * bell((u - 0.06) / 0.12) * bell((v - 0.45) / 0.3) - 26 * bell((u - 0.63) / 0.1) * bell((v - 0.85) / 0.3)
    + 10 * Math.sin(9 * u + 3.2 * v) + 7 * Math.cos(15 * u - 4 * v);
}
// The camera sits in front and above, so the far edge is narrower and flatter.
function project(u, v) {
  const near = 0.82 + 0.18 * v, y = 372 + 250 * (v * 0.78 + v * Math.abs(v) * 0.22);
  return [W / 2 + (u - 0.5) * 1270 * near, y - height(u, v) * near];
}

export function profileBanner() {
  const net = smallNetwork(), LW = 8;
  const [x0, x1, y0, y1] = [net.xs(0), net.ctx, net.top, net.P];
  const at = (x, y) => { const v = (y - y0) / (y1 - y0); return [...project((x - x0) / (x1 - x0), v), v]; };
  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="t d">`,
    '<title id="t">Luca, web developer</title><desc id="d">The project map drawn as a railway crossing engraved hills, with a few trains running.</desc>',
    '<defs><linearGradient id="light" gradientUnits="userSpaceOnUse" x1="0" x2="1440"><stop stop-color="#2b2e33"/><stop offset=".3" stop-color="#555a61"/><stop offset=".5" stop-color="#b4b8bd"/><stop offset=".64" stop-color="#fafafa"/><stop offset=".8" stop-color="#a7adb4"/><stop offset="1" stop-color="#565c64"/></linearGradient>',
    `<linearGradient id="near" x2="0" y2="1"><stop offset=".5" stop-color="${C.bg}" stop-opacity="0"/><stop offset="1" stop-color="${C.bg}" stop-opacity=".55"/></linearGradient>`,
    `<radialGradient id="sky" gradientUnits="userSpaceOnUse" cx="250" cy="150" r="420" gradientTransform="matrix(1 0 0 .55 0 68)"><stop offset=".55" stop-color="${C.bg}"/><stop offset="1" stop-color="${C.bg}" stop-opacity="0"/></radialGradient></defs>`,
    // Trains are the only movement, and they stop for people who ask for less motion.
    "<style>.t{fill:none;stroke:#fff;animation:run linear infinite}@keyframes run{to{stroke-dashoffset:0}}@media (prefers-reduced-motion:reduce){.t{animation:none;stroke-opacity:0}}</style>",
    `<rect width="${W}" height="${H}" fill="${C.bg}"/>`,
  ];

  // hills, back to front: each opaque row hides whatever lies behind it
  const rows = [];
  for (let j = 0; j <= 100; j++) {
    const v = -1 + (2.4 * j) / 100, pts = [];
    for (let i = 0; i <= 200; i++) pts.push(project(-0.45 + (1.9 * i) / 200, v));
    rows.push({ v, pts });
    const fade = 0.34 + 0.66 * (1 - step(-0.35, 0.05, v));
    out.push(`<path d="M${pts.map((p) => p.map(n1).join(",")).join(" ")}V${H + 40}H-400Z" fill="${C.bg}" stroke="url(#light)" stroke-opacity="${n1(fade * 10) / 10}" stroke-width="1.25"/>`);
  }
  out.push(`<rect width="${W}" height="${H}" fill="url(#near)"/><rect width="${W}" height="330" fill="url(#sky)"/>`);

  // tracks, resampled finely enough to follow the ground
  const laid = {};
  for (const l of LINES) {
    const { poly } = track(net.paths[l.id], net.R), pts = [];
    for (let i = 1; i < poly.length; i++) {
      const [a, b] = [poly[i - 1], poly[i]], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 9));
      for (let s = i === 1 ? 0 : 1; s <= n; s++) pts.push(at(a[0] + ((b[0] - a[0]) * s) / n, a[1] + ((b[1] - a[1]) * s) / n));
    }
    let length = 0;
    for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    laid[l.id] = { pts, length, d: "M" + pts.map(([x, y]) => `${n1(x)},${n1(y)}`).join(" ") };
  }
  const hidden = Object.entries(laid).flatMap(([id, t]) => t.pts.filter((p) => behind(rows, p)).map(() => id));
  for (const l of LINES) out.push(`<path d="${laid[l.id].d}" stroke="${C.bg}" stroke-width="${LW + 8}" fill="none" stroke-linejoin="round"/>`);
  for (const l of LINES) out.push(strokes(l.pattern, laid[l.id].d, LW, ' stroke-linejoin="round"'));

  // trains: three cars each
  for (const [id, seconds, delay] of [["toolkit", 44, -15], ["context", 30, -7], ["prove", 38, -22], ["engine", 26, -9]]) {
    const { d, length } = laid[id], L = Math.ceil(length);
    out.push(`<path class="t" d="${d}" stroke-width="${LW + 5}" stroke-dasharray="20 4 20 4 20 ${L + 68}" stroke-dashoffset="${L + 136}" style="animation-duration:${seconds}s;animation-delay:${delay}s"/>`);
  }

  // stations: a dot for each project, a ring where two lines meet
  for (const s of Object.values(net.st)) {
    const [x, y] = at(s.x, s.y + (s.pair || 0) / 2).map(n1), two = linesOf(s.id).length > 1;
    out.push(two ? `<ellipse cx="${x}" cy="${y}" rx="11" ry="${s.pair ? 14 : 9.5}" fill="${C.bg}" stroke="${C.ink}" stroke-width="4"/>`
      : `<ellipse cx="${x}" cy="${y}" rx="5.8" ry="5" fill="${C.ink}" stroke="${C.bg}" stroke-width="3"/>`);
  }
  out.push(text("Luca", 52, 196, 206, { weight: "regular", track: -12 }).svg,
    text("Web developer", 64, 258, 38, { weight: "regular", track: -1, fill: "#b6b9be" }).svg, "</svg>\n");
  return { svg: out.join("\n"), hidden, stations: Object.keys(net.st) };
}
// A point is hidden when a row of ground in front of it rises above it.
function behind(rows, [x, y, v]) {
  return rows.some((row) => {
    const { pts } = row, k = ((x - pts[0][0]) / (pts.at(-1)[0] - pts[0][0])) * (pts.length - 1), i = Math.floor(k);
    if (row.v <= v || i < 0 || i >= pts.length - 1) return false;
    return pts[i][1] + (pts[i + 1][1] - pts[i][1]) * (k - i) < y - 1;
  });
}

// Three line studies. The labels are outlined to render without a web font.
export function experiment(id) {
  const out = ['<svg xmlns="http://www.w3.org/2000/svg" width="420" height="318" viewBox="0 0 420 318" role="img">',
    '<title>'+id+'</title><rect width="420" height="318" rx="16" fill="#0c0d0f"/>'];
  const v = x => +x.toFixed(1);
  const path = (points, opacity, fill="none", stroke=1.7) => {
    out.push('<polyline points="'+points.map(([x,y])=>v(x)+','+v(y)).join(' ')+'" fill="'+fill+'" stroke="#e8ebef" stroke-opacity="'+v(opacity)+'" stroke-width="'+stroke+'" stroke-linejoin="round"/>');
  };
  if (id === "gradlab") {
    for(let i=0;i<24;i++) {
      const f = i/23, line = [];
      for(let j=0;j<=48;j++){
        const a = j/48, x = 60 + 234*a + 65*f;
        const y = 100+52*f + 30*a - 100*Math.exp(-((a-.46)**2+(f-.29)**2)*15)
          + 49*Math.exp(-((a-.72)**2+(f-.74)**2)*16);
        line.push([x,y]);
      }
      path(line,1-f*.6);
    }
  } else if (id === "quill") {
    for(let j=0;j<7;j++){
      const y = 163-14*j;
      path([[210,y-42],[320,y],[210,y+42],[100,y],[210,y-42]],.43+j*.09,"#0c0d0f",2.1);
    }
    for(let i=0;i<6;i++) {
      const x=137+i*14,y=70+i*5.35;
      path([[x,y],[x+34+(i%3)*13,y-13-(i%3)*4.96]],.86, "none",3);
    }
  } else if(id === "minidns") {
    out.push('<g transform="translate(210,115) rotate(-24)" fill="none" stroke="#e8ebef" stroke-width="1.6">');
    for(let i=1;i<=8;i++) out.push('<ellipse rx="'+v(87*Math.sin(i*Math.PI/16))+'" ry="87" opacity=".68"/>');
    for(let i=-5;i<=5;i++) {
      const a=i*Math.PI/12,w=v(87*Math.cos(a)), y=v(87*Math.sin(a));
      out.push('<path d="M-'+w+' '+y+'Q0 '+(y+v(w*.24))+' '+w+' '+y+'" opacity=".76"/>');
    }
    out.push('<ellipse rx="144" ry="28" stroke-width="2.6"/><circle cx="127" cy="13" r="7" fill="#fff"/></g>');
  } else throw new Error("Missing illustration for "+id);
  out.push(text(id,210,276,58,{weight:"regular",track:-2,anchor:"middle",fill:"#f3f4f5"}).svg,"</svg>\n");
  return out.join("\n");
}

// Velvet, the newest project: an iPhone, a cable and a laptop in front of a curtain.
export function feature() {
  const W = 1200, H = 330, ink = "#e8ebef", v = (x) => +x.toFixed(1);
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="t d">`,
    '<title id="t">velvet</title><desc id="d">An iPhone sends its picture along a cable to a laptop, in front of a velvet curtain.</desc>',
    `<defs><clipPath id="c"><rect width="${W}" height="${H}" rx="16"/></clipPath><linearGradient id="f"><stop offset=".36" stop-color="#0c0d0f"/><stop offset=".62" stop-color="#0c0d0f" stop-opacity="0"/></linearGradient></defs>`,
    `<g clip-path="url(#c)"><rect width="${W}" height="${H}" fill="#0c0d0f"/>`];
  // the curtain: upright threads that crowd together in the folds
  for (let i = 0; i <= 150; i++) {
    const u = i / 150, x = 400 + 830 * u, fold = Math.sin(u * 46), pts = [];
    for (let y = -6; y <= H + 6; y += 12) pts.push(v(x + 11 * Math.sin(u * 46 + 1.6) + 5 * Math.sin(y / 70 + u * 9) * (y / H)) + "," + y);
    out.push(`<path d="M${pts.join(" ")}" fill="none" stroke="${ink}" stroke-width="1.3" stroke-opacity="${v(0.2 + 0.17 * fold)}"/>`);
  }
  out.push(`<rect width="${W}" height="${H}" fill="url(#f)"/>`);
  const person = (x, y, s) => `<circle cx="${x}" cy="${v(y - 17 * s)}" r="${v(15 * s)}"/><path d="M${v(x - 31 * s)} ${v(y + 33 * s)}a${v(31 * s)} ${v(29 * s)} 0 0 1 ${v(62 * s)} 0"/>`;
  out.push(`<g fill="#0c0d0f" stroke="${ink}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">`,
    '<path d="M704 236v26q0 22 22 22h64q22 0 22-22v-20" fill="none"/>',
    '<rect x="656" y="62" width="96" height="174" rx="17"/>', person(704, 150, 1), '<path d="M692 77h24"/>',
    '<rect x="828" y="62" width="276" height="164" rx="11"/><path d="M800 226h332l-14 17H814z"/>', person(966, 152, 1.55), "</g>");
  out.push(text("velvet", 56, 156, 112, { weight: "regular", track: -5, fill: "#f3f4f5" }).svg,
    text("Your iPhone as a 4K webcam", 62, 212, 32, { weight: "regular", track: -0.5, fill: "#b6b9be" }).svg,
    text("Free, for Windows", 62, 254, 32, { weight: "regular", track: -0.5, fill: "#b6b9be" }).svg,
    `</g><rect x=".75" y=".75" width="${W - 1.5}" height="${H - 1.5}" rx="15.25" fill="none" stroke="#2a2d32" stroke-width="1.5"/>`, "</svg>\n");
  return out.join("\n");
}
