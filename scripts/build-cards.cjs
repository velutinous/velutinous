// Builds polished "app window" card images from the real demo screenshots.
// Zero-config: uses the Playwright bundled in this sandbox. Output: assets/cards/<name>.png
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const THUMBS = path.join(ROOT, "assets", "thumbs");
const OUT = path.join(ROOT, "assets", "cards");
fs.mkdirSync(OUT, { recursive: true });

// name, title, url (display), tagline, thumb (optional), kind (pill text when there is no live demo), glyph (for no-shot cards), lines (terminal lines for no-shot)
const CARDS = [
  // Systems built from scratch
  { name: "quill", title: "quill", url: "velutinous.github.io/quill", thumb: "quill.jpg",
    tagline: "A programming language from scratch — compile to bytecode and run on a stack VM." },
  { name: "gradlab", title: "gradlab", url: "velutinous.github.io/gradlab", thumb: "gradlab.jpg",
    tagline: "A neural-net engine built from scratch — six kinds of AI you can try in the browser." },
  { name: "minidns", title: "minidns", url: "velutinous.github.io/minidns", thumb: "minidns.jpg",
    tagline: "A DNS resolver built from the raw bytes up — watch a packet decode live." },
  { name: "miniws", title: "miniws", url: "velutinous.github.io/miniws", thumb: "miniws.jpg",
    tagline: "A WebSocket codec by hand (RFC 6455) — see a frame become its wire bytes." },
  { name: "miniresp", title: "miniresp", url: "velutinous.github.io/miniresp", thumb: "miniresp.jpg",
    tagline: "A Redis-protocol server in pure JS — type commands, watch the RESP bytes." },
  { name: "minilb", title: "minilb", url: "velutinous.github.io/minilb", thumb: "minilb.jpg",
    tagline: "A load balancer with health checks — route traffic, then kill a backend." },
  { name: "regexlab", title: "regexlab", url: "velutinous.github.io/regexlab", thumb: "regexlab.jpg",
    tagline: "A regex engine built from scratch — watch it run as a linear-time state machine." },
  { name: "miniraft", title: "miniraft", url: "velutinous.github.io/miniraft", thumb: "miniraft.jpg",
    tagline: "Raft consensus from scratch — elect a leader, replicate a log, survive a partition." },
  { name: "cidrlab", title: "cidrlab", url: "velutinous.github.io/cidrlab/demo", thumb: "cidrlab.jpg",
    tagline: "An IPv4/IPv6 subnet & VLSM planner from scratch — carve a block, see the address map." },
  { name: "difflab", title: "difflab", url: "velutinous.github.io/difflab/demo", thumb: "difflab.jpg",
    tagline: "The diff engine behind git, from scratch — Myers' O(ND) algorithm, live line/word/char diffs." },
  // Ship & run websites
  { name: "siterisk", title: "siterisk", url: "velutinous.github.io/siterisk", thumb: "siterisk.jpg",
    tagline: "Scan any site for security risks and get an A–F grade with a fix for each finding." },
  { name: "shipcheck", title: "shipcheck", url: "velutinous.github.io/shipcheck", thumb: "shipcheck.jpg",
    tagline: "A pre-launch check with a clear ready / not-ready verdict and the fix for each." },
  { name: "statuslight", title: "statuslight", url: "velutinous.github.io/statuslight", thumb: "statuslight.jpg",
    tagline: "A free uptime monitor and status page that runs entirely on GitHub." },
  { name: "certwatch", title: "certwatch", url: "velutinous.github.io/certwatch", thumb: "certwatch.jpg",
    tagline: "Read a TLS certificate straight from the DER bytes and warn before it expires." },
  { name: "cfpages-lint", title: "cfpages-lint", url: "velutinous.github.io/cfpages-lint", thumb: "cfpages-lint.jpg",
    tagline: "Catch the Cloudflare Pages config mistakes that get dropped silently at deploy." },
  { name: "richdata", title: "richdata", url: "velutinous.github.io/richdata", thumb: "richdata.jpg",
    tagline: "Build schema.org rich-result markup and validate it against Google's rules, live." },
  { name: "addtocal", title: "addtocal", url: "velutinous.github.io/addtocal", thumb: "addtocal.jpg",
    tagline: "One event object becomes a real .ics file and an Add-to-Calendar button." },
  { name: "litesearch", title: "litesearch", url: "velutinous.github.io/litesearch", thumb: "litesearch.jpg",
    tagline: "Full-text search for static sites — one small index, ranked in the browser as you type." },
  { name: "datapeek", title: "datapeek", url: "velutinous.github.io/datapeek", thumb: "datapeek.jpg",
    tagline: "An MCP server giving an AI read-only SELECT over your CSV / JSON — runs here too." },
  { name: "findmcp", title: "findmcp", url: "velutinous.github.io/findmcp/demo", thumb: "findmcp.jpg",
    tagline: "An MCP server that lets Claude search and read your files — ranked BM25 search, from scratch." },
  { name: "recall", title: "recall", url: "velutinous.github.io/recall/demo", thumb: "recall.jpg",
    tagline: "An MCP server giving Claude a lasting memory — remember and recall notes kept as plain Markdown." },
  // Prove: test a change before you trust it
  { name: "mcp-gauntlet", title: "mcp-gauntlet", url: "github.com/velutinous/mcp-gauntlet", thumb: "mcp-gauntlet.jpg", kind: "CLI + Action",
    tagline: "Run your MCP server through every client's rules: Claude, Cursor, OpenAI, Gemini and VS Code." },
  { name: "patchtrial", title: "patchtrial", url: "velutinous.github.io/patchtrial", thumb: "patchtrial.jpg",
    tagline: "Check whether a change really fixes the bug: same checks on base and head, tampering flagged." },
  { name: "racedrill", title: "racedrill", url: "velutinous.github.io/racedrill", thumb: "racedrill.jpg",
    tagline: "Fire overlapping requests at your API, check your invariants, shrink the failure to a repro." },
  { name: "lockdrill", title: "lockdrill", url: "github.com/velutinous/lockdrill", thumb: "lockdrill.jpg", kind: "Python CLI",
    tagline: "Rehearse a PostgreSQL migration under load and see who waits on which lock, and for how long." },
  { name: "issuecapsule", title: "issuecapsule", url: "velutinous.github.io/issuecapsule/demo", thumb: "issuecapsule.jpg",
    tagline: "Turn a failing Playwright test into a redacted capsule anyone can inspect and re-run offline." },
  { name: "buildlens", title: "buildlens", url: "github.com/velutinous/buildlens", thumb: "buildlens.jpg", kind: "CLI + Action",
    tagline: "Find out why a webpack build got slower between two commits, with a confidence interval." },
  { name: "wakegraph", title: "wakegraph", url: "velutinous.github.io/wakegraph", thumb: "wakegraph.jpg",
    tagline: "See what a change could affect in a JS or TypeScript monorepo, and the path that explains why." },
  // Newer tooling on the Context and Toolkit lines
  { name: "toolmarshal", title: "toolmarshal", url: "velutinous.github.io/toolmarshal/demo", thumb: "toolmarshal.jpg",
    tagline: "A policy gateway for MCP tools: allow, deny or ask a human, call by call, with an audit trail." },
  { name: "stayrun", title: "stayrun", url: "velutinous.github.io/stayrun", thumb: "stayrun.jpg",
    tagline: "A durable runner for long AI coding jobs. Survives crashes and never blindly repeats a push." },
  { name: "review-tour", title: "review-tour", url: "github.com/velutinous/review-tour", thumb: "review-tour.jpg", kind: "Skill",
    tagline: "Turns any branch into a guided, chapter-by-chapter review your teammates will actually read." },
];

// Tools with no live demo — rendered as honest terminal cards (no fake screenshot).
const SPECS = [
  { name: "claude-guard", title: "claude-guard", url: "github.com/velutinous/claude-guard", kind: "Safety hook",
    tagline: "A one-file safety net that blocks destructive commands and secret leaks before they run.",
    lines: [["prompt","$ claude is about to run"],["cmd","  rm -rf /  "],["gap",""],["block","⛔  blocked — destructive command"],["dim","   100+ tested cases"]] },
  { name: "sitecheck-mcp", title: "sitecheck-mcp", url: "github.com/velutinous/sitecheck-mcp", kind: "MCP server",
    tagline: "Lets Claude scan sites and check builds itself — the Model Context Protocol, no SDK.",
    lines: [["prompt","▸ scan_website"],["cmd","  privateparty.cc"],["gap",""],["ok","grade: A   ·   2 findings"],["dim","email: SPF + DMARC ok"]] },
  { name: "claude-web-skills", title: "claude-web-skills", url: "github.com/velutinous/claude-web-skills", kind: "Skills",
    tagline: "Five one-command website reviews — launch, speed, accessibility and SEO — with evidence.",
    lines: [["prompt","$ /speed-check"],["cmd","  your-site.com"],["gap",""],["ok","LCP 1.2s   ·   CLS 0.01"],["dim","5 evidence-based reviews"]] },
  { name: "ownproof", title: "ownproof", url: "github.com/velutinous/ownproof", kind: "Security lab",
    tagline: "A practice app with real flaws, plus an auditor that runs only after you prove you own the target.",
    lines: [["prompt","$ ownproof verify"],["cmd","  example.com"],["gap",""],["ok","✓ ownership proven"],["dim","read-only audit unlocked"]] },
  { name: "pages-gate", title: "pages-gate", url: "github.com/velutinous/pages-gate", kind: "One file",
    tagline: "Password-protect a staging or client preview site in under a minute. Signed sessions, zero deps.",
    lines: [["prompt","$ add pages-gate"],["gap",""],["ok","🔒 preview locked"],["dim","signed sessions · 0 deps"]] },

  // Claude Code toolkit — plugins, skills, hooks and an MCP server (no live demo; honest terminal cards)
  { name: "autoformat", title: "autoformat", url: "github.com/velutinous/autoformat", kind: "Plugin",
    tagline: "Runs your project's formatter the moment Claude edits a file — Prettier, Ruff, Black, gofmt, rustfmt.",
    lines: [["prompt","claude edits app.js"],["cmd","  → prettier --write"],["gap",""],["ok","✓ formatted · 3 changes"],["dim","runs after every edit"]] },
  { name: "commitcraft", title: "commitcraft", url: "github.com/velutinous/commitcraft", kind: "Skill",
    tagline: "Turns your staged diff into an accurate Conventional Commit message and PR description.",
    lines: [["prompt","$ /commit"],["cmd","  staged: 4 files"],["gap",""],["ok","feat(auth): add OAuth login"],["dim","written from the real diff"]] },
  { name: "secretsentry", title: "secretsentry", url: "github.com/velutinous/secretsentry", kind: "Hook",
    tagline: "Blocks Claude from writing an API key, token or private key into a file — before it lands.",
    lines: [["prompt","claude tries to write"],["cmd","  AWS_KEY = AKIA…"],["gap",""],["block","⛔ blocked — secret"],["dim","11 providers · redacted"]] },
  { name: "testwatch", title: "testwatch", url: "github.com/velutinous/testwatch", kind: "Hook",
    tagline: "Runs the edited file's test the moment Claude changes it and reports a failure straight back.",
    lines: [["prompt","claude edits cart.js"],["cmd","  → cart.test.js"],["gap",""],["ok","✓ 12 passed"],["dim","silent on green"]] },
  { name: "repomap", title: "repomap", url: "github.com/velutinous/repomap", kind: "MCP server",
    tagline: "Gives an AI a structural map of your codebase — find a symbol, outline a file, list the exports.",
    lines: [["prompt","▸ find_symbol"],["cmd","  parseOrder"],["gap",""],["ok","orders.js:42 · exported"],["dim","JS · Python · Go · Rust"]] },
  { name: "changelogger", title: "changelogger", url: "github.com/velutinous/changelogger", kind: "Skill",
    tagline: "Turns your commits since the last tag into a grouped Keep a Changelog section.",
    lines: [["prompt","$ /changelog"],["cmd","  v1.2.0..HEAD"],["gap",""],["ok","Added · Fixed · Breaking"],["dim","grouped, user-facing"]] },
  { name: "envcheck", title: "envcheck", url: "github.com/velutinous/envcheck", kind: "Skill",
    tagline: "Audits every env var your code reads against .env.example and flags what's missing or stale.",
    lines: [["prompt","$ /envcheck"],["cmd","  scanning src/"],["gap",""],["block","! DB_URL undocumented"],["dim","vs .env.example"]] },
  { name: "licensecheck", title: "licensecheck", url: "github.com/velutinous/licensecheck", kind: "Skill",
    tagline: "Flags a dependency whose license clashes with your own — a GPL or AGPL package in an MIT project.",
    lines: [["prompt","$ /licensecheck"],["cmd","  42 dependencies"],["gap",""],["block","✖ some-lib  GPL-3.0"],["dim","in an MIT project"]] },
  { name: "mdlink", title: "mdlink", url: "github.com/velutinous/mdlink", kind: "Skill",
    tagline: "Finds broken links and dead anchors in your Markdown docs — no network calls.",
    lines: [["prompt","$ /mdlink docs/"],["cmd","  47 links checked"],["gap",""],["block","✖ dead anchor #setup"],["dim","files · anchors · refs"]] },
  { name: "donegate", title: "donegate", url: "github.com/velutinous/donegate", kind: "Stop hook",
    tagline: "Claude can't call a task done until your checks pass. Failures go straight back to be fixed.",
    lines: [["prompt","claude: \"Done!\""],["cmd","  → npm test"],["gap",""],["block","✗ not done yet · 1 check failed"],["dim","skipped tests are caught too"]] },
  { name: "contractlab", title: "contractlab", url: "github.com/velutinous/contractlab", kind: "CLI + Action",
    tagline: "Find out which API changes break which consumers before you ship them. OpenAPI and GraphQL.",
    lines: [["prompt","orders-api 1.5.0"],["cmd","  enum changed"],["gap",""],["block","✖ breaking: billing dashboard"],["dim","confirmed by a runtime replay"]] },
];

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function specHTML(c) {
  const rowCls = { prompt:"#8A7FB8", cmd:"#FF7B9C", block:"#FF5F7A", ok:"#2CE59B", dim:"#6E6690", gap:"" };
  const body = c.lines.map(([k, t]) =>
    k === "gap" ? `<div style="height:14px"></div>` :
    `<div class="ln" style="color:${rowCls[k]}">${esc(t)}</div>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  * { margin:0; padding:0; box-sizing:border-box; }
  html,body { width:820px; }
  body { font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,Helvetica,Arial,sans-serif; }
  .card { width:820px; padding:3px; border-radius:20px; background:linear-gradient(135deg,#9B7BFF 0%,#2CE59B 100%); }
  .inner { background:#0E0A1F; border-radius:17px; overflow:hidden; }
  .bar { height:40px; display:flex; align-items:center; gap:14px; padding:0 18px; background:#1A1333; border-bottom:1px solid #2A2150; }
  .dots { display:flex; gap:8px; } .dot { width:12px; height:12px; border-radius:50%; }
  .r{background:#FF5F57;} .y{background:#FEBC2E;} .g{background:#28C840;}
  .url { color:#9A8FC7; font-size:14px; font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; }
  .term { height:380px; padding:34px 40px; background:
      radial-gradient(1200px 300px at 20% 0%, rgba(155,123,255,.14), transparent 60%),
      radial-gradient(900px 300px at 100% 100%, rgba(44,229,155,.12), transparent 55%), #0B0820;
      display:flex; flex-direction:column; justify-content:center; }
  .ln { font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; font-size:24px; line-height:1.65; letter-spacing:.3px; }
  .meta { padding:20px 24px 22px; }
  .trow { display:flex; align-items:center; gap:14px; margin-bottom:9px; }
  .title { color:#fff; font-size:30px; font-weight:800; letter-spacing:-.4px; }
  .pill { display:inline-flex; align-items:center; gap:7px; color:#B6A6FF; font-size:13px; font-weight:700;
    text-transform:uppercase; letter-spacing:.8px; background:rgba(155,123,255,.14);
    border:1px solid rgba(155,123,255,.4); padding:5px 11px; border-radius:999px; }
  .desc { color:#B9B2D6; font-size:18px; line-height:1.5; }
  </style></head><body>
  <div class="card"><div class="inner">
    <div class="bar"><span class="dots"><span class="dot r"></span><span class="dot y"></span><span class="dot g"></span></span>
      <span class="url">${esc(c.url)}</span></div>
    <div class="term">${body}</div>
    <div class="meta">
      <div class="trow"><span class="title">${esc(c.title)}</span><span class="pill">${esc(c.kind)}</span></div>
      <div class="desc">${esc(c.tagline)}</div>
    </div>
  </div></div></body></html>`;
}

function cardHTML(c) {
  const img = fs.readFileSync(path.join(THUMBS, c.thumb));
  const dataUrl = "data:image/jpeg;base64," + img.toString("base64");
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  * { margin:0; padding:0; box-sizing:border-box; }
  html,body { width:820px; }
  body { font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,Helvetica,Arial,sans-serif; }
  .card {
    width:820px; padding:3px; border-radius:20px;
    background:linear-gradient(135deg,#9B7BFF 0%,#2CE59B 100%);
  }
  .inner { background:#0E0A1F; border-radius:17px; overflow:hidden; }
  .win { background:#120D26; }
  .bar { height:40px; display:flex; align-items:center; gap:14px; padding:0 18px;
    background:#1A1333; border-bottom:1px solid #2A2150; }
  .dots { display:flex; gap:8px; }
  .dot { width:12px; height:12px; border-radius:50%; }
  .r{background:#FF5F57;} .y{background:#FEBC2E;} .g{background:#28C840;}
  .url { color:#9A8FC7; font-size:14px; font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
    letter-spacing:.2px; }
  .shot { width:820px; height:380px; background-size:cover; background-position:top center; background-repeat:no-repeat; }
  .meta { padding:20px 24px 22px; }
  .trow { display:flex; align-items:center; gap:14px; margin-bottom:9px; }
  .title { color:#fff; font-size:30px; font-weight:800; letter-spacing:-.4px; }
  .pill { display:inline-flex; align-items:center; gap:7px; color:#2CE59B; font-size:13px; font-weight:700;
    text-transform:uppercase; letter-spacing:.8px; background:rgba(44,229,155,.12);
    border:1px solid rgba(44,229,155,.35); padding:5px 11px; border-radius:999px; }
  .static { color:#B6A6FF; background:rgba(155,123,255,.14); border-color:rgba(155,123,255,.4); }
  .live { width:8px; height:8px; border-radius:50%; background:#2CE59B; box-shadow:0 0 8px #2CE59B; }
  .desc { color:#B9B2D6; font-size:18px; line-height:1.5; }
  </style></head><body>
  <div class="card"><div class="inner">
    <div class="win">
      <div class="bar"><span class="dots"><span class="dot r"></span><span class="dot y"></span><span class="dot g"></span></span>
        <span class="url">${esc(c.url)}</span></div>
      <div class="shot" style="background-image:url('${dataUrl}')"></div>
    </div>
    <div class="meta">
      <div class="trow"><span class="title">${esc(c.title)}</span>${c.kind ? `<span class="pill static">${esc(c.kind)}</span>` : `<span class="pill"><span class="live"></span>Live demo</span>`}</div>
      <div class="desc">${esc(c.tagline)}</div>
    </div>
  </div></div>
  </body></html>`;
}

// node scripts/build-cards.cjs [name ...]  (no names: build every card)
const only = process.argv.slice(2);
const wanted = (c) => !only.length || only.includes(c.name);

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const page = await browser.newPage({ deviceScaleFactor: 1.5 });
  for (const c of CARDS.filter(wanted)) {
    await page.setViewportSize({ width: 820, height: 600 });
    await page.setContent(cardHTML(c), { waitUntil: "load" });
    const el = await page.$(".card");
    const outPath = path.join(OUT, c.name + ".png");
    await el.screenshot({ path: outPath });
    console.log("wrote", path.relative(ROOT, outPath));
  }
  for (const c of SPECS.filter(wanted)) {
    await page.setViewportSize({ width: 820, height: 600 });
    await page.setContent(specHTML(c), { waitUntil: "load" });
    const el = await page.$(".card");
    const outPath = path.join(OUT, c.name + ".png");
    await el.screenshot({ path: outPath });
    console.log("wrote", path.relative(ROOT, outPath));
  }
  await browser.close();
})();
