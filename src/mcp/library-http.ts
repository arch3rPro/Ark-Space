import { createServer } from "node:http";
import { once } from "node:events";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { resolveArkSpacePaths } from "../config/paths.js";
import { loadConfig } from "../config/store.js";
import { authorized, hostSchema, libraryAccess, portSchema } from "../usegpt/library-access.js";
import { createMcpServer } from "./server.js";

/** POST-only stateless Streamable HTTP. All RPCs, including discovery, require a current library token. */
export async function listenLibrary(environment: NodeJS.ProcessEnv, host: string, port: number, instance: string) {
  hostSchema.parse(host); portSchema.parse(port);
  const paths = resolveArkSpacePaths(environment);
  const handler = createMcpHandler(async () => createMcpServer(await loadConfig(paths.config), { paths, originalEnvironment: environment }, "library"));
  const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, async (req, res) => {
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    try {
      if (req.url === "/health" && req.method === "GET" && !req.headers.origin) { res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify({ instance })); return; }
      if (req.url !== "/mcp") { res.writeHead(404).end(); return; }
      if (req.headers.origin !== undefined) { res.writeHead(403).end(); return; }
      if (!authorized(await libraryAccess(paths.home), req.headers.authorization)) { res.writeHead(401, { "WWW-Authenticate": "Bearer" }).end(); return; }
      if (req.method !== "POST") { res.writeHead(405, { Allow: "POST" }).end(); return; }
      const chunks: Buffer[] = []; let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 65536) { res.writeHead(413).end(); return; }
        chunks.push(chunk);
      }
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (typeof value === "string" && (key === "accept" || key === "content-type" || key.startsWith("mcp-"))) headers.set(key, value);
      }
      const reply = await handler.fetch(new Request("http://localhost/mcp", { method: "POST", headers, body: Buffer.concat(chunks).toString("utf8"), signal: controller.signal }));
      res.writeHead(reply.status, Object.fromEntries(reply.headers));
      if (reply.body) await pipeline(Readable.from(reply.body), res, { signal: controller.signal });
      else res.end();
    } catch { if (!res.headersSent) res.writeHead(500); res.end(); }
  });
  try { server.listen(port, host); await once(server, "listening"); }
  catch (error) { await handler.close(); throw error; }
  return async () => { const closed = once(server, "close"); server.close(); server.closeAllConnections(); await handler.close(); await closed; };
}
