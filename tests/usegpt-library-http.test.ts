import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer } from "node:net";
import { once } from "node:events";
import { promisify } from "node:util";
import { expect, it } from "vitest";
import { defaultConfig } from "../src/config/schema.js";
import { stopLibrary, libraryRuntime, verifyLibrary } from "../src/usegpt/library-service.js";
import { setLibraryAddress } from "../src/usegpt/library-access.js";

it("reads a version across processes, enforces the remote allowlist and revokes one agent", async () => {
  const home = await mkdtemp(join(tmpdir(), "arks-reader-"));
  const env = { ...process.env, ARKSPACE_HOME: home };
  const cli = async (...args: string[]) => (await promisify(execFile)(process.execPath, [resolve("dist/cli/main.js"), ...args], { env, timeout: 10000 })).stdout.trim();
  try {
    const config = defaultConfig(); config.connections = { usegpt: { enabled: true, dataDir: join(home, "hub") } };
    await writeFile(join(home, "config.json"), JSON.stringify(config));
    const reserve = createServer(); reserve.listen(0, "127.0.0.1"); await once(reserve, "listening");
    const address = reserve.address(); if (!address || typeof address === "string") throw Error();
    const closed = once(reserve, "close"); reserve.close(); await closed;
    await setLibraryAddress(home, "port", String(address.port));
    // Start via the same compiled supervisor as Setup, then let the launcher exit.
    const module = new URL("../dist/usegpt/library-service.js", import.meta.url);
    await promisify(execFile)(process.execPath, ["--input-type=module", "-e", `import { startLibrary } from ${JSON.stringify(module.href)}; await startLibrary(process.env);`], { env, timeout: 10000 });
    await verifyLibrary(home);
    expect(await libraryRuntime(home)).toBeDefined();
    const a = await cli("usegpt", "access", "issue", "B"), b = await cli("usegpt", "access", "issue", "C");
    const persisted = await readFile(join(home, "usegpt-library-access.json"), "utf8"); expect(persisted).not.toContain(a); expect(persisted).not.toContain(b);
    const url = `http://127.0.0.1:${address.port}/mcp`;
    const post = (token: string, method: string, params = {}) => fetch(url, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-11-25" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    const rpc = async (method: string, params = {}) => {
      const response = await post(a, method, params); expect(response.status).toBe(200);
      const body = await response.text(); return JSON.parse(/^data: (.+)$/m.exec(body)?.[1] ?? body);
    };
    expect((await post("bad", "tools/list")).status).toBe(401);
    expect((await rpc("initialize", { protocolVersion: "2025-11-25", clientInfo: { name: "remote-test", version: "1" }, capabilities: {} })).result.serverInfo.name).toBe("UseGPT Library");
    const names = (await rpc("tools/list")).result.tools.map((tool: { name: string }) => tool.name);
    expect(names.sort()).toEqual(["usegpt_file_info", "usegpt_list_files", "usegpt_project_list", "usegpt_read_file"]);
    const tool = (name: string, args = {}) => rpc("tools/call", { name, arguments: args });
    const denied = await tool("usegpt_save_text", { name: "x", content: "x" }); expect(Boolean(denied.error || denied.result?.isError)).toBe(true);
    const input = join(home, "request.json");
    const publish = async (fields: Record<string, unknown>) => { await writeFile(input, JSON.stringify({ protocolVersion: 1, capability: "usegpt.artifact.publish_inline", input: { name: "调研.md", ...fields } })); return JSON.parse(await cli("invoke", "usegpt.artifact.publish_inline", "--input", input)).data; };
    const first = await publish({ content: "hello，世界" });
    const hits = (await tool("usegpt_list_files", { name: "调研", since: "2020-01-01T00:00:00Z" })).result.structuredContent.data.artifacts;
    expect(hits).toMatchObject([{ artifactId: first.id, projectName: "Inbox", revision: 1 }]);
    const sameNameProject = JSON.parse(await cli("usegpt", "project", "create", "--name", "Second", "--json")).data;
    await publish({ projectId: sameNameProject.id, content: "another report" });
    const matches = (await tool("usegpt_list_files", { name: "调研" })).result.structuredContent.data.artifacts;
    expect(matches.map((file: { projectName: string }) => file.projectName).sort()).toEqual(["Inbox", "Second"]);
    expect((await tool("usegpt_list_files", { before: "2000-01-01T00:00:00Z" })).result.structuredContent.data.artifacts).toEqual([]);
    const page = async (offset: number) => (await tool("usegpt_read_file", { artifactId: first.id, revision: 1, offset, limit: 8 })).result.structuredContent.data;
    const one = await page(0); await publish({ artifactId: first.id, content: "updated" });
    const two = await page(one.nextOffset); expect(one.content + two.content).toBe("hello，世界");
    await cli("usegpt", "access", "revoke", "B"); expect((await post(a, "tools/list")).status).toBe(401); expect((await post(b, "tools/list")).status).toBe(200);
  } finally { await stopLibrary(home); await rm(home, { recursive: true, force: true }); }
}, 30000);
