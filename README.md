<p align="center">
  <a href="https://velutinous.github.io/siterisk/">
    <img src="assets/hero.svg" alt="Hi, I'm Luca. I build fast, secure websites and tools that keep teams safe." width="100%" />
  </a>
</p>

<p align="center">
  <b>Web developer.</b> I build fast, secure websites for events and communities, and open-source tools that help teams ship safely — small, tested, and dependency-free.
</p>

<p align="center">
  <img src="assets/metrics.svg" alt="At a glance: 18 public projects, 13 live demos, 500+ tests passing, 0 runtime dependencies." width="86%" />
</p>

---

Everything below is built to one standard: **zero runtime dependencies, automated tests on every change, and an honest README that states what each tool does _and_ does not do.** Most ship with a live demo you can try in the browser.

### 🚀 Ship and run websites

Tools that take a site from build to production and keep it healthy there.

| Project | The problem it solves | Highlights |
|---|---|---|
| 🔎 **[siterisk](https://github.com/velutinous/siterisk)** | Teams rarely know how exposed their website is until something goes wrong. | Scans any site in seconds and returns an A–F grade with a plain-English fix for every finding, including whether anyone can send email pretending to be the company. Writes the settings file that applies the fixes, and runs in CI to block risky releases. **[Live demo](https://velutinous.github.io/siterisk/)**. |
| 🚢 **[shipcheck](https://github.com/velutinous/shipcheck)** | Sites go live with broken links, placeholder text, or a secret key in a public file, because nobody checks the finished build. | A pre-launch check with a clear ready / not-ready verdict and the exact fix for each problem. Runs in CI to block bad deploys. **[Live demo](https://velutinous.github.io/shipcheck/demo/)** — paste a page and watch the checks run. |
| 🟢 **[statuslight](https://github.com/velutinous/statuslight)** | Customers notice an outage before the team does, and hosted status pages cost money every month. | A free uptime monitor and public status page that runs entirely on GitHub, with an incident history customers can follow. **[Live demo](https://velutinous.github.io/statuslight/)**. |
| 🔐 **[certwatch](https://github.com/velutinous/certwatch)** | An expired TLS certificate takes a site down with no warning, and a lapsed domain can lose it outright. | Monitors certificates and domain registrations for expiry and warns before they lapse — reading the certificate straight from the raw DER bytes with a from-scratch X.509 parser, checking domains over RDAP, and exiting non-zero for cron or CI. **[Live demo](https://velutinous.github.io/certwatch/demo/)**. |
| 🏷️ **[richdata](https://github.com/velutinous/richdata)** | A site earns an enhanced Google listing (event dates, star ratings, FAQ dropdowns) only if its structured data meets Google's exact rules. | Generates the schema.org JSON-LD and validates it against Google's required and recommended fields, with clear fixes. CLI, GitHub Action and a live builder. **[Live demo](https://velutinous.github.io/richdata/demo/)**. |
| 📅 **[addtocal](https://github.com/velutinous/addtocal)** | Every event page wants an "Add to Calendar" button, but each provider takes a different link format and a real `.ics` file has strict rules. | Builds the RFC 5545 `.ics` file and ready-made links for every calendar from one event object — the same code in Node and the browser, checked against each other by a test. **[Live demo](https://velutinous.github.io/addtocal/demo/)**. |
| 🔍 **[litesearch](https://github.com/velutinous/litesearch)** | Static sites have no server to run a search box, so teams pay for a hosted service or ship a heavy script. | Full-text search in a build step: a site's pages become one small index (≈4 KB for the demo), and a ~3 KB browser client ranks them as you type with the same BM25 scoring search engines use. **[Live demo](https://velutinous.github.io/litesearch/demo/)**. |
| ⚙️ **[cfpages-lint](https://github.com/velutinous/cfpages-lint)** | Cloudflare Pages reads `_redirects`, `_headers` and `_routes.json` with strict rules, and a bad line is dropped silently at deploy. | Reads all three files the way Cloudflare does and reports what will be dropped or misread, with the line number and a plain fix. Zero-dep CLI, GitHub Action and a live checker, grounded in Cloudflare's own docs. **[Live demo](https://velutinous.github.io/cfpages-lint/demo/)**. |
| 🔐 **[pages-gate](https://github.com/velutinous/pages-gate)** | Putting a password on a staging or client preview site usually means heavy setup. | One file, no dependencies, signed sessions. Live in under a minute. |

### 🤖 Tools for AI-assisted development

Guard rails and context that make an AI coding assistant safe and useful.

| Project | The problem it solves | Highlights |
|---|---|---|
| 🛡️ **[claude-guard](https://github.com/velutinous/claude-guard)** | AI coding assistants run real commands and can delete work or leak credentials. | A one-file safety net that blocks destructive commands and secret leaks before they happen. Over 100 tested cases. |
| 🔌 **[sitecheck-mcp](https://github.com/velutinous/sitecheck-mcp)** | An AI assistant can write a website but can't check it, and giving it tools safely is hard. | A server that lets Claude scan sites and check builds itself, with strict limits on what it can reach. Implements the Model Context Protocol from the specification, with no SDK. |
| 📊 **[datapeek](https://github.com/velutinous/datapeek)** | An AI assistant can reason about your data, but only if it can read it — and handing it a live database is risky. | An MCP server (and CLI) that gives an assistant four **read-only** tools over a folder of CSV / JSON / JSONL: list, describe, preview and run a `SELECT`. No database, no write access, confined to a folder you choose. The hand-written query engine runs in the browser too. **[Try the live demo](https://velutinous.github.io/datapeek/demo/)**. |
| ⚡ **[claude-web-skills](https://github.com/velutinous/claude-web-skills)** | Launch, speed, accessibility and SEO reviews are slow and easy to skip. | Five one-command reviews that give a consistent, evidence-based report on any website. |
| 🧪 **[ownproof](https://github.com/velutinous/ownproof)** | People learning web security have nowhere safe to practise, and most scanning tools can be aimed at sites you don't own. | A deliberately insecure practice app that runs on your own machine, with guided walk-throughs of real flaws, plus a read-only auditor that only runs after you've proven you own the target. |

### 🧠 Systems built from scratch

The fundamentals, implemented by hand — no frameworks, so the harder work above rests on how things actually behave at the byte level.

| Project | The problem it solves | Highlights |
|---|---|---|
| 🧠 **[gradlab](https://github.com/velutinous/gradlab)** | Most people use AI frameworks without knowing how a network actually learns. | A neural-network engine written from scratch with every gradient mathematically verified, plus six kinds of AI on top: a 99.25%-accurate handwriting reader, a model that draws its own digits, a small GPT-style language model, an agent that learns to balance a pole, and word vectors learned from Shakespeare. **[Try all six on one page](https://velutinous.github.io/gradlab/)**. |
| 🌐 **[minidns](https://github.com/velutinous/minidns)** | Every language hides DNS behind a one-line helper, so few developers have seen what a DNS packet actually is. | A DNS resolver built from the raw bytes up (RFC 1035), over plain UDP and DNS-over-HTTPS, with name-compression decoding and a guard against malformed loops. The same codec runs in Node and the browser. **[Watch a packet decode](https://velutinous.github.io/minidns/demo/)**. |
| 🔌 **[miniws](https://github.com/velutinous/miniws)** | WebSocket feels like magic, so the small protocol underneath it goes unseen. | A WebSocket server and client built from the bytes up (RFC 6455) — handshake, frame encoding and masking all by hand, with a from-scratch SHA-1 so it needs no crypto library. **[Watch a frame become its wire bytes](https://velutinous.github.io/miniws/demo/)**. |
| 🗄️ **[miniresp](https://github.com/velutinous/miniresp)** | Redis is famous partly because its wire protocol is simple enough to speak by hand — but almost no one ever has. | A Redis-protocol server implementing RESP2 and RESP3 by hand, with a command engine for strings, lists, hashes, sets and expiry. A real `redis-cli` talks to it unchanged. **[Type commands, watch the bytes](https://velutinous.github.io/miniresp/demo/)**. |
| ⚖️ **[minilb](https://github.com/velutinous/minilb)** | A load balancer stands in front of every scaled web service, yet its routing and health logic is treated as a black box. | A reverse proxy and load balancer from scratch: round-robin, smooth-weighted, least-connections and ip-hash, with active and passive health checks that eject a failing backend and bring it back. **[Route traffic, then kill a backend](https://velutinous.github.io/minilb/demo/)**. |

### ✅ How I work

- **Tested.** Every project ships with automated tests that run on each change.
- **Documented.** Each README explains what the tool does, how to use it, and what it does not do.
- **Secure by default.** No secrets in code, no unnecessary dependencies, and honest limits stated up front.
- **Small and dependable.** I prefer one clear file that works over a framework that needs maintaining.

### 💼 Client work

I design and build production websites on **Cloudflare Pages**, including event sites and members-only areas such as **[privateparty.cc](https://privateparty.cc)** and the **Extreme BHP** track days and events site.

### 📬 Get in touch

For project enquiries, email **[bye@privateparty.cc](mailto:bye@privateparty.cc)**.

### 🛠️ Tech I use

<p align="left">
  <img src="assets/tech.svg" alt="JavaScript, Node.js, Cloudflare, HTML, CSS, Git, GitHub Actions, SVG" />
</p>

### 📈 Activity

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/velutinous/velutinous/output/github-snake-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/velutinous/velutinous/output/github-snake.svg" />
    <img alt="Animated contribution graph" src="https://raw.githubusercontent.com/velutinous/velutinous/output/github-snake-dark.svg" />
  </picture>
</p>
