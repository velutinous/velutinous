// The one source of truth for the project map. Everything else (both SVGs, the
// line strips, MAP.md, the README block and every count) is derived from here.
//
// demo.kind:  "try"    = the page has working controls (ran in a real browser)
//             "sample" = recorded output or a read-only report
//             "status" = a live status page
// demo.checked: the date someone opened the published page and saw it load.
// No demo entry means the project links to its repository only.

export const LINES = [
  { id: "ship", code: "S", name: "Ship", sub: "launch and run websites", pattern: "solid", hue: "#f4f5f6", ink: "#15171c",
    stops: ["richdata", "addtocal", "litesearch", "cfpages-lint", "statuslight", "certwatch", "shipcheck", "pages-gate", "siterisk", "sitecheck-mcp"] },
  { id: "prove", code: "P", name: "Prove", sub: "test a change before you trust it", pattern: "rails", hue: "#f4f5f6", ink: "#15171c",
    stops: ["donegate", "patchtrial", "contractlab", "racedrill", "lockdrill", "issuecapsule", "buildlens", "wakegraph", "rewindci", "upgradebench", "mcp-gauntlet"] },
  { id: "toolkit", code: "T", name: "Toolkit", sub: "work with Claude Code", pattern: "triple", hue: "#f4f5f6", ink: "#15171c",
    stops: ["donegate", "deadweight", "ctxline", "claude-plugins", "review-tour", "autoformat", "claude-web-skills", "testwatch", "commitcraft", "changelogger", "envcheck", "licensecheck", "mdlink", "secretsentry", "claude-guard", "stayrun", "repomap"] },
  { id: "context", code: "C", name: "Context", sub: "MCP servers and tooling", pattern: "grey", hue: "#a7adb4", ink: "#6b727b",
    stops: ["datapeek", "findmcp", "recall", "sitecheck-mcp", "repomap", "toolmarshal", "mcp-gauntlet", "logsift", "lanternkit", "tandemdesk", "tradedrill"] },
  { id: "guard", code: "G", name: "Guard", sub: "security", pattern: "chequer", hue: "#f4f5f6", ink: "#15171c",
    stops: ["ownproof", "pages-gate", "siterisk", "claude-guard", "secretsentry", "weakspot", "bulwark"] },
  { id: "engine", code: "E", name: "Engine", sub: "algorithms, from scratch", pattern: "sleepers", hue: "#f4f5f6", ink: "#15171c",
    stops: ["gradlab", "quill", "regexlab", "difflab", "miniraft", "litesearch"] },
  { id: "wire", code: "W", name: "Wire", sub: "protocols, from the bytes up", pattern: "dashes", hue: "#f4f5f6", ink: "#15171c",
    stops: ["minidns", "miniws", "miniresp", "minilb", "certwatch", "velvet", "cidrlab"] },
];

const OWNER = "velutinous";
const page = (path) => `https://${OWNER}.github.io/${path}`;
const seen = "2026-12-24";
const tryIt = (path) => ({ kind: "try", url: page(path), checked: seen });
const sample = (path) => ({ kind: "sample", url: page(path), checked: seen });

const P = (id, purpose, demo = null) => ({ id, repo: `https://github.com/${OWNER}/${id}`, purpose, demo });

export const PROJECTS = [
  // Ship
  P("richdata", "Builds schema.org JSON-LD and checks it for rich results.", tryIt("richdata/demo/")),
  P("addtocal", "Turns one event into an .ics file and Add to Calendar links.", tryIt("addtocal/demo/")),
  P("litesearch", "Adds ranked full-text search to a static site, with no server.", tryIt("litesearch/demo/")),
  P("cfpages-lint", "Finds mistakes in Cloudflare Pages redirects, headers and routes before you deploy.", tryIt("cfpages-lint/demo/")),
  P("statuslight", "Monitors uptime and publishes a status page, run entirely by GitHub.", { kind: "status", url: page("statuslight/"), checked: seen }),
  P("certwatch", "Reads TLS certificates and warns before they or the domain expire.", tryIt("certwatch/demo/")),
  P("shipcheck", "Checks a website build and says whether it is ready to launch.", tryIt("shipcheck/demo/")),
  P("pages-gate", "Password-protects a Cloudflare Pages site with one file."),
  P("siterisk", "Scans a website for common security risks and gives a grade with fixes.", sample("siterisk/")),
  P("sitecheck-mcp", "Lets an AI assistant scan a live site or check a build, read-only."),
  // Prove
  P("donegate", "Stops Claude Code calling a task done until your checks pass."),
  P("patchtrial", "Checks whether a proposed change really fixes the reported problem.", sample("patchtrial/")),
  P("contractlab", "Compares two API contracts and shows which consumers a change breaks.", sample("contractlab/")),
  P("racedrill", "Fires overlapping requests at an HTTP API to expose race conditions.", sample("racedrill/")),
  P("lockdrill", "Rehearses PostgreSQL migrations under load and records who waited on which lock.", sample("lockdrill/")),
  P("issuecapsule", "Packs a failing Playwright test into a redacted capsule others can re-run.", sample("issuecapsule/demo/")),
  P("buildlens", "Explains why a webpack build got slower between two commits.", sample("buildlens/")),
  P("wakegraph", "Shows what a change could affect in a JavaScript or TypeScript monorepo, and why.", tryIt("wakegraph/")),
  P("mcp-gauntlet", "Runs an MCP server through every client's rules and says what will break."),
  P("rewindci", "Rebuilds a failed GitHub Actions job on your machine and says whether it reproduced."),
  P("upgradebench", "Compares a Node.js app before and after a dependency upgrade, with tests and timings."),
  // Toolkit
  P("review-tour", "Turns a branch into a guided, chapter-by-chapter review."),
  P("autoformat", "Runs your project's formatter right after Claude edits a file."),
  P("claude-web-skills", "Five Claude Code skills that review a website's launch, speed, access, SEO and config."),
  P("testwatch", "Runs a file's related test the moment Claude edits it."),
  P("commitcraft", "Writes a Conventional Commit message from your staged diff."),
  P("changelogger", "Turns commits since the last release into a grouped changelog section."),
  P("envcheck", "Compares the environment variables your code reads with .env.example."),
  P("licensecheck", "Flags dependencies whose licence clashes with your own."),
  P("mdlink", "Finds broken links and dead anchors in Markdown docs."),
  P("secretsentry", "Blocks Claude from writing a secret into a file."),
  P("claude-guard", "Blocks destructive commands and keeps secrets out of Claude Code."),
  P("stayrun", "Runs long AI coding jobs that survive crashes and never blindly repeat a push.", sample("stayrun/")),
  P("repomap", "Gives an AI assistant a map of a codebase's functions, types and exports."),
  P("deadweight", "Finds unused files, exports and dependencies in a JavaScript or TypeScript project."),
  P("ctxline", "A Claude Code status line showing context left, cost, rate-limit pace and git state."),
  P("claude-plugins", "One marketplace for all my Claude Code plugins."),
  // Context
  P("datapeek", "Lets an AI assistant run read-only queries over CSV and JSON files.", tryIt("datapeek/demo/")),
  P("findmcp", "Lets an AI assistant search and read one local folder.", tryIt("findmcp/demo/")),
  P("recall", "Gives an AI assistant a lasting memory kept as plain Markdown files.", tryIt("recall/demo/")),
  P("toolmarshal", "Allows, denies or asks a human about each MCP tool call, with an audit trail.", sample("toolmarshal/demo/")),
  P("logsift", "Boils huge log files down to patterns an AI assistant can read."),
  P("tandemdesk", "Runs AI models and coding agents side by side, with live gauges and any model API you add.", tryIt("tandemdesk/preview/")),
  P("lanternkit", "Twenty local-first AI tools that show their evidence, one command each.", sample("lanternkit/")),
  { ...P("tradedrill", "Lets AI agents practise trading on a simulated exchange."), repo: `https://github.com/${OWNER}/${OWNER}/tree/main/tradedrill` },
  // Guard
  P("ownproof", "A practice security lab, plus audits only for sites you prove you own."),
  P("weakspot", "Finds security weaknesses in websites you own, proves them safely and says how to fix them.", sample("weakspot/")),
  P("bulwark", "Triages issues, writes and tests fixes, and opens draft pull requests for a human to merge."),
  // Engine
  P("gradlab", "A neural network engine with models you can use in the browser.", tryIt("gradlab/")),
  P("quill", "A small programming language with a bytecode compiler and virtual machine.", tryIt("quill/demo/")),
  P("regexlab", "A regular-expression engine you can watch run as a state machine.", tryIt("regexlab/demo/")),
  P("difflab", "A text diff engine built on Myers' algorithm.", tryIt("difflab/demo/")),
  P("miniraft", "Raft consensus you can watch elect a leader and survive a split.", tryIt("miniraft/demo/")),
  // Wire
  P("minidns", "A DNS resolver that builds and decodes raw packets.", tryIt("minidns/demo/")),
  P("miniws", "A WebSocket server and client written from the protocol up.", tryIt("miniws/demo/")),
  P("miniresp", "A server that speaks the Redis protocol.", tryIt("miniresp/demo/")),
  P("minilb", "A reverse proxy and load balancer with health checks.", tryIt("minilb/demo/")),
  { ...P("velvet", "Turns an iPhone into a free 4K webcam for Windows, sending video over its own protocol."), repo: `https://github.com/${OWNER}/iphone-webcam` },
  P("cidrlab", "Plans IPv4 and IPv6 subnets and summarises routes.", tryIt("cidrlab/demo/")),
];

// The rest of the public account, shown under the map: nothing to try yet, or somebody else's project.
export const STARTED = ["reelwave"];
export const FORKS = ["authentik", "autosubmit", "awesome-mcp-devtools", "claude-bughunter", "claude-code-action", "llm4s", "shelfmark", "tomlkit", "ttml-validator"];
export const repoUrl = (name) => `https://github.com/${OWNER}/${name}`;

// The three links under the overview: a verb, a short outcome, a project.
export const START = [
  { id: "minidns", text: "Look up a domain and read the raw DNS packet" },
  { id: "contractlab", text: "See which clients an API change breaks" },
  { id: "buildlens", text: "Find out why a webpack build got slower" },
];

export const byId = new Map(PROJECTS.map((p) => [p.id, p]));
export const linesOf = (id) => LINES.filter((l) => l.stops.includes(id));

export function figures() {
  const ids = new Set(LINES.flatMap((l) => l.stops));
  const kind = (k) => [...ids].filter((id) => byId.get(id)?.demo?.kind === k && byId.get(id).demo.checked).length;
  return {
    projects: ids.size,
    lines: LINES.length,
    interchanges: [...ids].filter((id) => linesOf(id).length > 1).length,
    tryable: kind("try"), samples: kind("sample"), status: kind("status"),
  };
}
