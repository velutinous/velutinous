// The Model Context Protocol over stdio, written by hand with no SDK. It answers
// both the stateless 2026-07-28 revision and the older ones that open with
// `initialize`. State lives behind explicit ids, never in the connection.

import { createInterface } from "node:readline";
import { validate } from "./run.mjs";

const MODERN = "2026-07-28";
const LEGACY = ["2025-11-25", "2025-06-18", "2025-03-26"];
const VERSION_KEY = "io.modelcontextprotocol/protocolVersion";

export class Protocol {
  constructor({ info, instructions, tools, run }) {
    Object.assign(this, { info, instructions, tools, run });
  }

  async handle(msg) {
    if (!msg || typeof msg !== "object" || Array.isArray(msg) || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return error(msg?.id ?? null, -32600, "Invalid Request");
    if (msg.id === undefined) return null; // a notification needs no answer
    const { id, method } = msg, params = msg.params ?? {};
    const asked = params._meta?.[VERSION_KEY];

    if (method === "initialize") {
      return ok(id, { protocolVersion: LEGACY.includes(params.protocolVersion) ? params.protocolVersion : LEGACY[0], capabilities: { tools: {} }, serverInfo: this.info, instructions: this.instructions });
    }
    if (asked !== undefined && asked !== MODERN && !LEGACY.includes(asked)) return error(id, -32022, "Unsupported protocol version", { supported: [MODERN, ...LEGACY], requested: asked });
    const modern = asked === MODERN;
    const caps = params._meta?.["io.modelcontextprotocol/clientCapabilities"];
    if (modern && (caps === null || typeof caps !== "object")) return error(id, -32602, "Missing io.modelcontextprotocol/clientCapabilities in _meta");
    const done = (result, cache) => ok(id, modern ? { resultType: "complete", ...result, ...(cache ? { ttlMs: 3600000, cacheScope: "public" } : {}), _meta: { "io.modelcontextprotocol/serverInfo": this.info } } : result);

    if (method === "server/discover") {
      if (!modern) return error(id, -32602, `Missing ${VERSION_KEY} in _meta`);
      return done({ supportedVersions: [MODERN, ...LEGACY], capabilities: { tools: {} }, instructions: this.instructions }, true);
    }
    if (method === "ping" && !modern) return done({});
    if (method === "tools/list") return done({ tools: this.tools }, true);
    if (method === "tools/call") {
      const tool = this.tools.find((t) => t.name === params.name);
      if (!tool) return error(id, -32602, `Unknown tool: ${params.name}`);
      const args = params.arguments ?? {}, bad = validate(tool.inputSchema, args);
      const result = bad ? { error: "bad_arguments", message: bad } : await this.run(tool.name, args);
      return done({ content: [{ type: "text", text: JSON.stringify(result) }], isError: Boolean(result.error) });
    }
    return error(id, -32601, `Method not found: ${method}`);
  }
}

const ok = (id, result) => ({ jsonrpc: "2.0", id, result });
const error = (id, code, message, data) => ({ jsonrpc: "2.0", id, error: { code, message, ...(data ? { data } : {}) } });

export function serve(server, input = process.stdin, output = process.stdout) {
  const lines = createInterface({ input, crlfDelay: Infinity });
  let queue = Promise.resolve(); // answer in the order asked
  lines.on("line", (line) => { queue = queue.then(() => answer(line)); });
  const answer = async (line) => {
    if (!line.trim()) return;
    let reply;
    try { reply = await server.handle(JSON.parse(line)); } catch (e) {
      if (!(e instanceof SyntaxError)) console.error(e);
      reply = e instanceof SyntaxError ? error(null, -32700, "Parse error") : error(null, -32603, "Internal error");
    }
    if (reply) output.write(JSON.stringify(reply) + "\n");
  };
  return new Promise((resolve) => lines.on("close", () => resolve(queue)));
}
