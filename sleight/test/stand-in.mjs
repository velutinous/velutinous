// Stands in for the Windows half on other systems: same address rules, same page policy.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
const web = fileURLToPath(new URL("../web", import.meta.url));
const policy = readFileSync(new URL("../windows/Sleight.cs", import.meta.url), "utf8").match(/Content-Security-Policy: ([^"]+)"/)[1];
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".task": "application/octet-stream" };
export function standIn() {
  const token = "ab".repeat(24), got = [];
  const server = createServer(async (q, r) => {
    const head = { "content-security-policy": policy };
    if (q.method === "POST" && q.url === "/do") { if (q.headers["x-sleight"] !== token) { r.writeHead(403, head); return r.end(); } let b = ""; for await (const c of q) b += c; got.push(...b.split("\n").filter(Boolean)); r.writeHead(200, head); return r.end("ok"); }
    try { const f = join(web, normalize(q.url === "/" ? "/index.html" : q.url)); const b = readFileSync(f); r.writeHead(200, { ...head, "content-type": types[extname(f)] }); r.end(b); } catch { r.writeHead(404, head); r.end(); }
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok({ got, server, url: `http://127.0.0.1:${server.address().port}/#${token}` })));
}
