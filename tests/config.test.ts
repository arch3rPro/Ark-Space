import { mkdtemp, readFile, readlink, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { addEnvironmentKey, initializeConfig, loadConfig } from "../src/config/store.js";
import { loadState } from "../src/key-pool/key-pool.js";
import { ArkSpaceConfigSchema, defaultConfig } from "../src/config/schema.js";

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("configuration evolution", () => {
  it("keeps ordinary reads strict and serializes concurrent first connections", async () => {
    const path = await configPath();
    await expect(loadConfig(path)).rejects.toMatchObject({ kind: "config" });
    const results = await Promise.all([loadConfig(path, { initializeIfMissing: true }), initializeConfig(path)]);
    expect(results).toEqual([defaultConfig(), defaultConfig()]);
    expect(await loadConfig(path)).toEqual(defaultConfig());
  });

  it.each(["{broken", "{}", "null"])("preserves invalid configuration on first connection (%s)", async contents => {
    const path = await configPath();
    await writeFile(path, contents);
    await expect(loadConfig(path, { initializeIfMissing: true })).rejects.toThrow();
    expect(await readFile(path, "utf8")).toBe(contents);
  });

  it.skipIf(process.platform === "win32")("preserves a dangling configuration symlink", async () => {
    const path = await configPath();
    await symlink("missing.json", path);
    await expect(loadConfig(path, { initializeIfMissing: true })).rejects.toMatchObject({ kind: "config" });
    expect(await readlink(path)).toBe("missing.json");
  });

  it("accepts per-capability enablement and distinct MCP/CLI names", () => {
    const config = ArkSpaceConfigSchema.parse({
      version: 1,
      providerOrder: ["exa"],
      providers: { exa: { baseUrl: "https://api.exa.ai", keyRefs: [] } },
      tools: { "web.search": { enabled: false, mcpName: "search_web", cliName: "search" } },
    });
    expect(config.tools["web.search"]).toEqual({ enabled: false, mcpName: "search_web", cliName: "search" });
  });

  it.each([false, true])("preserves archived settings and aliases across provider changes (Agent build %s)", async agent => {
    const path = await configPath();
    const initial = await initializeConfig(path);
    expect(JSON.stringify(initial)).not.toContain("usegpt");
    const connections = { usegpt: {
      enabled: true, tunnelId: "tunnel_12345678", apiKeyRef: "env:CONTROL_PLANE_API_KEY",
      dataDir: tmpdir(), saveDirectory: tmpdir(), tokenRef: "env:ARKSPACE_USEGPT_TOKEN",
      ...(agent ? { libraryEnabled: false, agentEnabled: true } : {}),
    } };
    const tools = {
      "usegpt.artifact.read": { enabled: false, mcpName: "archived_reader", cliName: "archived" },
      "browser.open": { enabled: false, mcpName: "archived_browser", cliName: "browser_old" },
      ...(agent ? { "usegpt.agent.dispatch": { enabled: true } } : {}),
    };
    const original = JSON.stringify({ ...initial, connections, tools });
    await writeFile(path, original);
    await initializeConfig(path);
    expect(await loadConfig(path, { initializeIfMissing: true })).toMatchObject({ connections, tools });
    expect(await readFile(path, "utf8")).toBe(original);
    await addEnvironmentKey(path, "exa", "EXA_OTHER");
    expect(await loadConfig(path)).toMatchObject({ connections, tools });
    expect(ArkSpaceConfigSchema.safeParse({ ...initial, tools: { "usegpt.unknown": {} } }).success).toBe(false);
    expect(ArkSpaceConfigSchema.safeParse({ ...initial, connections: { usegpt: { unknown: true } } }).success).toBe(false);
  });

  it("loads empty legacy Browser state and blocks active legacy sessions", async () => {
    const config = await configPath();
    const statePath = join(dirname(config), "state.json");
    await writeFile(statePath, JSON.stringify({ version: 1, providers: {}, resources: { browserSessions: {}, monitors: {}, siteMonitors: {} } }));
    await expect(loadState(statePath)).resolves.toEqual({ version: 1, providers: {}, resources: { monitors: {}, siteMonitors: {} } });
    await writeFile(statePath, JSON.stringify({ version: 1, providers: {}, resources: { browserSessions: { session: { provider: "firecrawl", keyId: "0123456789abcdef", createdAt: "2026-01-01T00:00:00.000Z" } }, monitors: {}, siteMonitors: {} } }));
    await expect(loadState(statePath)).rejects.toThrow(/Close all ArkSpace Browser sessions/);
  });

  it("rejects invalid tool names", () => {
    expect(() => ArkSpaceConfigSchema.parse({
      version: 1,
      providerOrder: ["exa"],
      providers: { exa: { baseUrl: "https://api.exa.ai", keyRefs: [] } },
      tools: { "web.search": { mcpName: "not valid" } },
    })).toThrow();
  });
  it("reads existing configuration without adding Provider defaults or rewriting it", async () => {
    const path = await configPath();
    await writeFile(
      path,
      JSON.stringify({
        version: 1,
        providerOrder: ["exa", "tavily"],
        providers: {
          exa: { baseUrl: "https://api.exa.ai", keyRefs: ["env:EXA_CUSTOM"] },
          tavily: { baseUrl: "https://api.tavily.com", keyRefs: ["env:TAVILY_API_KEY"] },
        },
      }),
    );

    const before = await readFile(path, "utf8");
    const config = await initializeConfig(path);

    expect(config.providers.exa?.keyRefs).toEqual(["env:EXA_CUSTOM"]);
    expect(config.providers.firecrawl).toBeUndefined();
    expect(config.providerOrder).toEqual(["exa", "tavily"]);
    expect(await readFile(path, "utf8")).toBe(before);
    expect(config.execution).toEqual({
      crawlPollIntervalMs: 1_000,
      extractPollIntervalMs: 1_000,
      researchPollIntervalMs: 2_000,
      cleanupTimeoutMs: 5_000,
    });
    expect(await readFile(path, "utf8")).not.toContain("secret");
  });

  it("can add a Firecrawl key reference to an older configuration", async () => {
    const path = await configPath();
    await writeFile(
      path,
      JSON.stringify({
        version: 1,
        providerOrder: ["exa"],
        providers: { exa: { baseUrl: "https://api.exa.ai", keyRefs: ["env:EXA_API_KEY"] } },
      }),
    );

    const config = await addEnvironmentKey(path, "firecrawl", "FIRECRAWL_API_KEY_2");

    expect(config.providers.firecrawl?.keyRefs).toEqual(["env:FIRECRAWL_API_KEY", "env:FIRECRAWL_API_KEY_2"]);
    expect(config.providerOrder).toEqual(["exa"]);
    expect(config.providers.tavily).toBeUndefined();
  });
});

async function configPath(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "arkspace-config-"));
  directories.push(directory);
  return join(directory, "config.json");
}
