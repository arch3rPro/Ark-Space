import { spawn, spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { defaultConfig } from "../src/config/schema.js";
import { writeJsonAtomic } from "../src/io/json-store.js";
import { keyIdFor, recordKeyResult } from "../src/key-pool/key-pool.js";
import { createMcpServer } from "../src/mcp/server.js";
import { CAPABILITIES } from "../src/protocol/invoke.js";

const directories: string[] = [];
afterEach(async () => Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))));

describe("MCP stdio transport", () => {
  it("registers one schema-backed tool for every Protocol capability", () => {
    const server = createMcpServer();
    for (const capability of CAPABILITIES) {
      expect(server.toolInputSchemaJson(capability.replaceAll(".", "_")), capability).toBeDefined();
    }
  });

  it("keeps archived tools and their aliases out of discovery", () => {
    const config = defaultConfig();
    config.tools["usegpt.artifact.publish_file"] = { enabled: true, mcpName: "web_search" };
    config.tools["usegpt.agent.dispatch"] = { mcpName: "archived_agent" };
    const server = createMcpServer(config);
    expect(server.toolInputSchemaJson("web_search")).toBeDefined();
    expect(server.toolInputSchemaJson("archived_agent")).toBeUndefined();
    expect(server.toolInputSchemaJson("usegpt_artifact_publish_file")).toBeUndefined();
    expect(CAPABILITIES).toHaveLength(37);
  });

  it("initializes a fresh host without setup and serves the installed version and Protocol envelopes", async () => {
    const home = await mkdtemp(join(tmpdir(), "arkspace-mcp-"));
    directories.push(home);
    const packageRoot = join(home, "package");
    await mkdir(packageRoot);
    await cp(resolve("dist"), join(packageRoot, "dist"), { recursive: true });
    const metadata = JSON.parse(await readFile(resolve("package.json"), "utf8"));
    metadata.version = "1.2.3";
    await writeFile(join(packageRoot, "package.json"), JSON.stringify(metadata));
    await symlink(resolve("node_modules"), join(packageRoot, "node_modules"), process.platform === "win32" ? "junction" : "dir");
    const profile = join(home, "首次连接 MCP");
    const configHome = join(profile, process.platform === "win32" ? "ArkSpace" : "arkspace");
    const env: NodeJS.ProcessEnv = { ...process.env, APPDATA: profile, XDG_CONFIG_HOME: profile, EXA_API_KEY: "fixture-first-run" };
    delete env.ARKSPACE_HOME;
    const child = spawn(process.execPath, [join(packageRoot, "dist/cli/main.js"), "mcp", "serve"], {
      cwd: home,
      env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    const messages: Array<Record<string, unknown>> = [];
    let buffer = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) if (line.trim()) messages.push(JSON.parse(line) as Record<string, unknown>);
    });

    try {
      send(child, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "arkspace-test", version: "1" } } });
      expect(await waitFor(messages, 1)).toHaveProperty("result.serverInfo.version", "1.2.3");
      expect(await readdir(configHome)).toEqual(["config.json"]);
      expect(JSON.parse(await readFile(join(configHome, "config.json"), "utf8"))).toEqual(defaultConfig());
      send(child, { jsonrpc: "2.0", method: "notifications/initialized" });
      send(child, { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
      const listed = await waitFor(messages, 2);
      const result = listed.result as { tools: Array<{ name: string; _meta?: Record<string, unknown>; annotations?: Record<string, unknown> }> };
      expect(result.tools.map(tool => tool.name).sort()).toEqual(CAPABILITIES.map(id => id.replaceAll(".", "_")).sort());
      expect(result.tools.every(tool => !tool._meta?.["openai/fileParams"])).toBe(true);
      expect(result.tools.map((tool) => tool.name)).not.toContain("browser_interact");
      expect(result.tools.map((tool) => tool.name)).toContain("monitor_create");

      send(child, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "monitor_list", arguments: { limit: 5 } } });
      const called = await waitFor(messages, 3);
      expect(called.result).toMatchObject({
        isError: false,
        structuredContent: { protocolVersion: 1, ok: true, capability: "monitor.list", provider: "exa", data: { monitors: [] } },
      });
      send(child, { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "usegpt_artifact_publish_file", arguments: { projectId: "project_test", name: "data.csv", file: "https://example.com/private?cookie=secret" } } });
      const rejected = await waitFor(messages, 4);
      expect(JSON.stringify(rejected)).not.toContain("cookie=secret");
      expect(rejected).toHaveProperty("error.code", -32602);
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        const closed = new Promise(resolveClose => child.once("close", resolveClose));
        child.kill("SIGTERM");
        await closed;
      }
    }
  });

  it("reports a cooling key through both built invoke and MCP without a provider attempt", async () => {
    const home = await mkdtemp(join(tmpdir(), "arkspace-mcp-pool-"));
    directories.push(home);
    const config = defaultConfig();
    const exa = config.providers.exa!;
    exa.baseUrl = "http://127.0.0.1:1";
    await writeJsonAtomic(join(home, "config.json"), config);
    await recordKeyResult(join(home, "state.json"), "exa", keyIdFor("exa", exa.keyRefs[0]!), exa,
      { ok: false, kind: "rate-limit" });
    const env = { ...process.env, ARKSPACE_HOME: home, EXA_API_KEY: "synthetic-pool-value" };
    const entry = resolve("dist/cli/main.js");
    const input = { query: "fixture", provider: "exa" };
    const cli = spawnSync(process.execPath, [entry, "invoke", "web.search", "--input", "-"], {
      env, encoding: "utf8", input: JSON.stringify({ protocolVersion: 1, capability: "web.search", input }),
    });
    const child = spawn(process.execPath, [entry, "mcp", "serve"], { env, stdio: ["pipe", "pipe", "pipe"] });
    const messages: Array<Record<string, unknown>> = [];
    let buffer = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      const lines = (buffer + chunk).split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) if (line.trim()) messages.push(JSON.parse(line));
    });
    try {
      send(child, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "pool", version: "1" } } });
      await waitFor(messages, 1);
      send(child, { jsonrpc: "2.0", method: "notifications/initialized" });
      send(child, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "web_search", arguments: input } });
      const response = await waitFor(messages, 2);
      const expected = { ok: false, error: { kind: "rate-limit", retryable: true }, attempts: [] };
      expect(cli.status).toBe(1);
      expect.soft(JSON.parse(cli.stdout)).toMatchObject(expected);
      expect.soft(response.result).toMatchObject({ isError: true, structuredContent: expected });
      expect(cli.stdout + cli.stderr + JSON.stringify(response)).not.toContain(env.EXA_API_KEY);
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        const closed = new Promise(resolveClose => child.once("close", resolveClose));
        child.kill("SIGTERM");
        await closed;
      }
    }
  });

  it.each(["notification", "EOF"])("cancels Provider I/O on MCP %s", async mode => {
    const home = await mkdtemp(join(tmpdir(), "arkspace-mcp-cancel-"));
    directories.push(home);
    const config = defaultConfig();
    config.providerOrder = ["tavily"];
    let markSubmitted: () => void = () => undefined;
    let markCancelled: () => void = () => undefined;
    const submitted = new Promise<void>((resolvePromise) => { markSubmitted = resolvePromise; });
    const cancelled = new Promise<void>((resolvePromise) => { markCancelled = resolvePromise; });
    const fixture = createServer((_request, response) => { markSubmitted(); response.once("close", markCancelled); });
    await new Promise<void>((resolvePromise) => fixture.listen(0, "127.0.0.1", resolvePromise));
    const address = fixture.address();
    if (!address || typeof address === "string") throw new Error("Could not bind MCP cancellation fixture.");
    config.providers.tavily!.baseUrl = `http://127.0.0.1:${address.port}`;
    await writeJsonAtomic(join(home, "config.json"), config);
    const child = spawn(process.execPath, [resolve("dist/cli/main.js"), "mcp", "serve"], { cwd: resolve("."), env: { ...process.env, ARKSPACE_HOME: home, TAVILY_API_KEY: "mcp-cancel-secret" }, stdio: ["pipe", "pipe", "pipe"] });
    const messages: Array<Record<string, unknown>> = [];
    let buffer = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => { buffer += chunk; const lines = buffer.split("\n"); buffer = lines.pop() ?? ""; for (const line of lines) if (line.trim()) messages.push(JSON.parse(line) as Record<string, unknown>); });
    send(child, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "arkspace-cancel-test", version: "1" } } });
    await waitFor(messages, 1);
    send(child, { jsonrpc: "2.0", method: "notifications/initialized" });
    send(child, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "web_search", arguments: { query: "cancel this request", provider: "tavily", timeoutMs: 60_000 } } });
    await submitted;
    const closed = new Promise<void>(resolveClose => child.once("close", () => resolveClose()));
    try {
      if (mode === "EOF") child.stdin.end();
      else send(child, { jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 2, reason: "test" } });
      await within(cancelled, 3_000, "Provider I/O was not aborted.");
      if (mode === "EOF") await within(closed, 1_000, "The stdio server did not exit.");
      else {
        send(child, { jsonrpc: "2.0", id: 3, method: "ping", params: {} });
        expect(await waitFor(messages, 3)).toMatchObject({ result: {} });
      }
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
      await closed;
      await new Promise<void>((resolvePromise) => fixture.close(() => resolvePromise()));
    }
  });
});

function send(child: ReturnType<typeof spawn>, message: unknown): void {
  child.stdin!.write(`${JSON.stringify(message)}\n`);
}

async function within<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([promise, new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error(message)), timeoutMs); })]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function waitFor(messages: Array<Record<string, unknown>>, id: number): Promise<Record<string, unknown>> {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const message = messages.find((candidate) => candidate.id === id);
    if (message) return message;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 10));
  }
  throw new Error(`Timed out waiting for MCP response ${id}.`);
}
