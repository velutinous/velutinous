<p align="center">
  <a href="https://velutinous.github.io/siterisk/">
    <img src="assets/hero.svg" alt="Hi, I'm Luca. I build fast, secure websites and tools that keep teams safe." width="100%" />
  </a>
</p>

<p align="center">
  <b>Web developer.</b> I build fast, secure websites for events and communities, and open-source tools that help teams ship safely.
</p>

---

### 🚀 What I've built

| Project | The problem it solves | Highlights |
|---|---|---|
| 🔎 **[siterisk](https://github.com/velutinous/siterisk)** | Teams rarely know how exposed their website is until something goes wrong. | Scans any site in seconds and returns an A to F grade with a plain-English fix for every finding, including whether anyone can send email pretending to be the company. It writes the settings file that applies the fixes, and runs in CI to block risky releases. **[See the live demo](https://velutinous.github.io/siterisk/)**. |
| 🟢 **[statuslight](https://github.com/velutinous/statuslight)** | Customers notice an outage before the team does, and hosted status pages cost money every month. | A free uptime monitor and public status page that runs entirely on GitHub, with an incident history customers can follow. **[See it live](https://velutinous.github.io/statuslight/)**. |
| 🧠 **[gradlab](https://github.com/velutinous/gradlab)** | Most people use AI frameworks without knowing how a network actually learns. | A neural network engine written from scratch, with every gradient mathematically verified, plus five kinds of AI built on it: a handwriting reader that is 99.25% accurate on unseen digits, a model that draws its own digits, a small GPT-style language model, an agent that teaches itself to balance a pole by trial and error, and a model that works out which words belong together just from reading Shakespeare. **[Try all six demos on one page](https://velutinous.github.io/gradlab/)**, or go straight to **[draw a digit and it reads it](https://velutinous.github.io/gradlab/draw.html)**. |
| 🌐 **[minidns](https://github.com/velutinous/minidns)** | Every language hides DNS behind a one-line helper, so few developers have ever seen what a DNS packet actually is. | A DNS resolver built from the raw bytes up — it constructs and parses the wire-format packets by hand (RFC 1035), over plain UDP and DNS-over-HTTPS, with name-compression decoding and a guard against malformed loops. Zero dependencies, with the exact same codec running in Node and in the browser. **[Look up any domain and watch the raw packet decode](https://velutinous.github.io/minidns/demo/)**. |
| 🔌 **[miniws](https://github.com/velutinous/miniws)** | WebSocket feels like magic — `new WebSocket(url)` and messages just flow — so the small protocol underneath it goes unseen. | A WebSocket server and client built from the bytes up (RFC 6455): the opening handshake, frame encoding and masking all by hand, with a from-scratch SHA-1 for the handshake so it needs no crypto library. Runs on raw TCP in Node, framing runs in the browser. Zero dependencies, 19 tests. **[Watch a frame become its exact wire bytes](https://velutinous.github.io/miniws/demo/)**. |
| 🗄️ **[miniresp](https://github.com/velutinous/miniresp)** | Redis is famous partly because its wire protocol is simple enough to speak by hand — but almost no one ever has. | A Redis-protocol server built from scratch: it implements RESP2 and RESP3 by hand and runs a command engine with strings, lists, hashes, sets and expiry. A real `redis-cli` talks to it unchanged (verified against 7.0.15). Zero dependencies, 21 tests. **[Type commands and watch the RESP bytes](https://velutinous.github.io/miniresp/demo/)**. |
| ⚖️ **[minilb](https://github.com/velutinous/minilb)** | A load balancer is the thing standing in front of every scaled web service, yet most people treat its routing and health logic as a black box. | A reverse proxy and load balancer built from scratch: round-robin, smooth-weighted, least-connections and ip-hash strategies, with active and passive health checks that eject a failing backend and bring it back (with hysteresis). Zero dependencies, 17 tests. **[Watch it route traffic, then kill a backend](https://velutinous.github.io/minilb/demo/)**. |
| 🔐 **[certwatch](https://github.com/velutinous/certwatch)** | An expired TLS certificate takes a site down with no warning, and a lapsed domain can lose it outright — the kind of silent deadline a managed-service team has to watch across dozens of clients. | Monitors certificates and domain registrations for expiry and warns before they lapse. It reads the certificate straight from the raw DER bytes with a from-scratch X.509 parser (no OpenSSL, no `node-forge`), checks domain expiry over RDAP, and exits non-zero for cron or CI. Zero dependencies, 19 tests. **[Paste a certificate and read it in your browser](https://velutinous.github.io/certwatch/demo/)**. |
| 🏷️ **[richdata](https://github.com/velutinous/richdata)** | A site can earn an enhanced Google listing (event dates, star ratings, FAQ dropdowns) only if its structured data meets Google's exact rules, which are fiddly and easy to get wrong. | Generates the schema.org JSON-LD and validates it against Google's required and recommended fields, with clear fixes. CLI, GitHub Action, and a live builder. Fits event sites especially, where the markup puts dates and venue straight in search. **[Try the live builder](https://velutinous.github.io/richdata/demo/)**. |
| 🔍 **[litesearch](https://github.com/velutinous/litesearch)** | Static sites have no server to run a search box, so teams pay for a hosted search service or ship a heavy script. | Full-text search with zero dependencies: a build step turns a site's pages into one small index file (about 4 KB for the demo), and a ~3 KB browser client ranks them as you type, using the same BM25 scoring that search engines use. **[Try the live demo](https://velutinous.github.io/litesearch/demo/)**. |
| 📅 **[addtocal](https://github.com/velutinous/addtocal)** | Every event page wants an "Add to Calendar" button, but each provider (Google, Apple, Outlook, Yahoo) takes a different link format and a real `.ics` file has strict rules that are easy to get wrong. | Builds the RFC 5545 `.ics` file and ready-made links for every calendar from one event object, with zero dependencies — the same code runs in Node and in the browser, checked against each other by a test. **[Try the live button](https://velutinous.github.io/addtocal/demo/)**. |
| ⚙️ **[cfpages-lint](https://github.com/velutinous/cfpages-lint)** | Cloudflare Pages configures redirects and headers through `_redirects` and `_headers` files with strict rules, and a bad line is dropped silently at deploy — so the redirect you needed just never happens. | Reads both files the way Cloudflare does and reports what will be dropped or misread, with the line number and a plain fix. Zero-dependency CLI, GitHub Action and a live two-pane checker. Grounded in Cloudflare's own docs. **[Try the live demo](https://velutinous.github.io/cfpages-lint/demo/)**. |
| 🧪 **[ownproof](https://github.com/velutinous/ownproof)** | People learning web security have nowhere safe to practise, and most scanning tools can be aimed at sites you don't own. | A deliberately insecure practice app that runs on your own machine, with guided walk-throughs of real flaws, plus a read-only auditor that only runs against a site after you have proven you own it. No attacks are ever sent at sites at large. |
| 🤖 **[sitecheck-mcp](https://github.com/velutinous/sitecheck-mcp)** | AI assistants can write a website but cannot check it, and giving them tools safely is hard. | A server that lets Claude scan sites and check builds itself, with strict limits on what it can reach. Implements the Model Context Protocol from the specification, with no SDK. |
| 🚢 **[shipcheck](https://github.com/velutinous/shipcheck)** | Websites go live with broken links, placeholder text, or a secret key in a public file, because nobody checks the finished build. | A pre-launch check that gives a clear ready or not ready verdict and the exact fix for each problem. Runs in CI to block bad deploys. **[Try the live demo](https://velutinous.github.io/shipcheck/demo/)** — paste a page and watch the checks run. |
| 🛡️ **[claude-guard](https://github.com/velutinous/claude-guard)** | AI coding assistants run real commands and can delete work or leak credentials. | A one-file safety net that blocks destructive commands and secret leaks before they happen. Over 100 tested cases. |
| ⚡ **[claude-web-skills](https://github.com/velutinous/claude-web-skills)** | Launch, speed, accessibility and SEO reviews are slow and easy to skip. | Five one-command reviews that give a consistent, evidence-based report on any website. |
| 🔐 **[pages-gate](https://github.com/velutinous/pages-gate)** | Putting a password on a staging or client preview site usually means heavy setup. | One file, no dependencies, signed sessions. Live in under a minute. |

### 🧩 How these fit together

They are three strands of one goal: ship small, dependable web software and keep it healthy in production.

- **Launch and run a site safely** — [siterisk](https://github.com/velutinous/siterisk) scans it for exposed mistakes, [shipcheck](https://github.com/velutinous/shipcheck) gives a pre-launch go/no-go, [statuslight](https://github.com/velutinous/statuslight) watches it once it's live, and [pages-gate](https://github.com/velutinous/pages-gate) and [litesearch](https://github.com/velutinous/litesearch) add a password wall and in-browser search to the static sites I build, [richdata](https://github.com/velutinous/richdata) gets them the right structured data for search, and [cfpages-lint](https://github.com/velutinous/cfpages-lint) catches mistakes in their Cloudflare Pages config before they deploy. For event sites the two pair up: richdata marks the event up for Google, and [addtocal](https://github.com/velutinous/addtocal) lets a visitor drop it into their own calendar.
- **Work well with AI tooling** — [claude-guard](https://github.com/velutinous/claude-guard) keeps an AI assistant from running destructive commands, [sitecheck-mcp](https://github.com/velutinous/sitecheck-mcp) hands it those scanners safely, and [ownproof](https://github.com/velutinous/ownproof) is a safe lab for learning the attacks these defend against.
- **Understand the fundamentals** — [gradlab](https://github.com/velutinous/gradlab) builds a neural-network engine from scratch, so the AI work rests on how the maths actually works, not on a framework, and [minidns](https://github.com/velutinous/minidns), [miniws](https://github.com/velutinous/miniws) and [miniresp](https://github.com/velutinous/miniresp) do the same for the network itself — resolving DNS, speaking WebSocket, serving the Redis protocol, and balancing load across backends, all from the raw bytes up.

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
  <img src="https://skillicons.dev/icons?i=js,html,css,nodejs,cloudflare,git,github,githubactions,vscode&theme=dark" alt="JavaScript, HTML, CSS, Node.js, Cloudflare, Git, GitHub, GitHub Actions, VS Code" />
</p>

### 📈 Activity

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/velutinous/velutinous/output/github-snake-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/velutinous/velutinous/output/github-snake.svg" />
    <img alt="Animated contribution graph" src="https://raw.githubusercontent.com/velutinous/velutinous/output/github-snake-dark.svg" />
  </picture>
</p>

<p align="center">
  <img src="https://streak-stats.demolab.com?user=velutinous&hide_border=true&background=0D1117&ring=7F5AF0&fire=2CB67D&currStrkLabel=7F5AF0&sideLabels=C9D1D9&dates=8B949E&currStrkNum=FFFFFF&sideNums=FFFFFF&stroke=30363D" alt="Contribution streak" />
</p>
