import { rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { executeWebFetch } from "../src/capabilities/web-fetch.js";
import { executeWebSearch } from "../src/capabilities/web-search.js";
import { ArkSpaceConfigSchema, defaultConfig } from "../src/config/schema.js";
import { classifyHttpFailure, ProviderError } from "../src/errors/provider-error.js";
import { keyIdFor, loadState, recordKeyResult } from "../src/key-pool/key-pool.js";
import { resolveWebFetchInput, resolveWebSearchInput } from "../src/protocol/schema.js";
import type { ProviderId } from "../src/protocol/types.js";
import type { WebFetchProvider, WebSearchProvider } from "../src/providers/contracts.js";
import { managedTemp } from "./fixtures/managed-temp.js";

const directories: string[] = [];
const providers = ["exa", "tavily", "firecrawl"] as const;

afterEach(async () => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  await Promise.all(directories.splice(0).map(path => rm(path, { recursive: true, force: true })));
});

async function fixture(keyCounts = [1, 1, 1]) {
  const home = await managedTemp("arks-web-routing-");
  directories.push(home);
  const config = defaultConfig();
  const environment: NodeJS.ProcessEnv = {};
  const calls: string[] = [];
  const registry = new Map<ProviderId, WebSearchProvider & WebFetchProvider>();
  for (const [index, id] of providers.entries()) {
    const entry = config.providers[id]!;
    entry.keyRefs = Array.from({ length: keyCounts[index]! }, (_, i) => {
      const name = id.toUpperCase() + "_" + (i + 1);
      environment[name] = "synthetic-" + name;
      return "env:" + name;
    });
    const record = (apiKey: string) => {
      const position = entry.keyRefs.findIndex(ref => environment[ref.slice(4)] === apiKey);
      calls.push(id[0]!.toUpperCase() + (position + 1));
    };
    registry.set(id, {
      id,
      async search({ apiKey, input }) {
        record(apiKey);
        return { query: input.query, results: [] };
      },
      async fetch({ apiKey }) {
        record(apiKey);
        return { results: [], failedUrls: [] };
      },
    });
  }
  const context = { config, environment, statePath: join(home, "state.json"), providers: registry };
  const search = (provider?: ProviderId, signal?: AbortSignal) => executeWebSearch(
    resolveWebSearchInput({ query: "fixture", timeoutMs: 15_000, ...(provider && { provider }) }),
    { ...context, ...(signal && { signal }) },
  );
  const fetch = (provider?: "tavily" | "local") => executeWebFetch(
    resolveWebFetchInput({ urls: ["https://example.test"], timeoutMs: 15_000, ...(provider && { provider }) }), context,
  );
  return { ...context, calls, search, fetch };
}

describe("automatic web reads", () => {
  it("uses ordered first success and rotates only Exa keys by default", async () => {
    const f = await fixture([3, 5, 5]);
    for (let i = 0; i < 6; i++) await f.search();
    expect(f.calls).toEqual(["E1", "E2", "E3", "E1", "E2", "E3"]);
  });

  it("accepts opt-in rotation and rejects unknown strategies", () => {
    const config = defaultConfig();
    expect(ArkSpaceConfigSchema.safeParse({ ...config, webProviderStrategy: "round-robin" }).success).toBe(true);
    expect(ArkSpaceConfigSchema.safeParse({ ...config, webProviderStrategy: "random" }).success).toBe(false);
  });

  it("reserves one provider turn per request with independent key pools", async () => {
    const f = await fixture([3, 5, 5]);
    Object.assign(f.config, { webProviderStrategy: "round-robin" });
    for (let i = 0; i < 60; i++) await f.search();
    expect(f.calls.slice(0, 6)).toEqual(["E1", "T1", "F1", "E2", "T2", "F2"]);
    for (const [initial, counts] of [["E", [7, 7, 6]], ["T", [4, 4, 4, 4, 4]], ["F", [4, 4, 4, 4, 4]]] as const) {
      expect(counts.map((_, i) => f.calls.filter(call => call === initial + (i + 1)).length)).toEqual(counts);
    }
  });

  it.each([
    { status: 401, allowAuth: false, pinned: false, expected: ["auth", "auth"], calls: ["E"] },
    { status: 401, allowAuth: true, pinned: false, expected: ["tavily", "tavily"], calls: ["E", "T1", "T1"] },
    { status: 401, allowAuth: true, pinned: true, expected: ["auth", "auth"], calls: ["E"] },
    { status: 403, allowAuth: true, pinned: false, expected: ["permission", "permission"], calls: ["E", "E"] },
  ])("applies fallback on consecutive requests for $status, auth=$allowAuth, pinned=$pinned", async row => {
    const f = await fixture();
    if (row.allowAuth) f.config.providers.exa!.fallbackOn.push("auth");
    f.providers.get("exa")!.search = async () => {
      f.calls.push("E");
      throw new ProviderError("fixture", { kind: classifyHttpFailure(row.status, ""), status: row.status });
    };
    const run = () => f.search(row.pinned ? "exa" : undefined);
    const results = [await run(), await run()];
    expect({
      outcomes: results.map(result => result.ok ? result.provider : result.error.kind),
      calls: f.calls,
    }).toEqual({ outcomes: row.expected, calls: row.calls });
    if (row.status === 401) expect(results[1]!.attempts.map(a => a.provider)).toEqual(row.allowAuth && !row.pinned ? ["tavily"] : []);
  });

  it("reports the earliest cooldown without an attempt and schedules exactly at expiry", async () => {
    const f = await fixture([3, 0, 0]);
    const config = f.config.providers.exa!;
    vi.useFakeTimers({ toFake: ["Date"], now: 1_000 });
    for (const [index, seconds] of [90, 30, 300].entries()) {
      await recordKeyResult(f.statePath, "exa", keyIdFor("exa", config.keyRefs[index]!), config,
        { ok: false, kind: "rate-limit", retryAfterMs: seconds * 1000 });
    }
    expect(await f.search()).toMatchObject({
      ok: false, attempts: [], error: { kind: "rate-limit", retryable: true, message: expect.stringContaining("30000 ms") },
    });
    vi.setSystemTime(30_999);
    expect(await f.search("exa")).toMatchObject({ ok: false, attempts: [], error: { kind: "rate-limit" } });
    expect(f.calls).toEqual([]);
    vi.setSystemTime(31_000);
    expect(await f.search()).toMatchObject({ ok: true, provider: "exa" });
    expect(f.calls).toEqual(["E2"]);
  });

  it.each(["search", "fetch"] as const)("reserves part of the 15s %s deadline for healthy alternatives", async operation => {
    const f = await fixture();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now: 1_000 });
    vi.spyOn(AbortSignal, "timeout").mockImplementation(ms => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(), ms);
      return controller.signal;
    });
    let started!: () => void;
    const ready = new Promise<void>(resolve => { started = resolve; });
    let attempt!: AbortSignal;
    f.providers.get("exa")![operation] = async ({ signal }: { signal?: AbortSignal }) => {
      attempt = signal!;
      f.calls.push("E");
      started();
      return new Promise<never>(() => {});
    };
    const pending = f[operation]();
    await ready;
    await vi.advanceTimersByTimeAsync(5_025);
    if (!attempt.aborted) await vi.advanceTimersByTimeAsync(10_000);
    expect(await pending).toMatchObject({ ok: true, provider: "tavily", attempts: [
      { provider: "exa", ok: false, errorKind: "network" }, { provider: "tavily", ok: true },
    ] });
    expect(f.calls).toEqual(["E", "T1"]);
    expect(Date.now()).toBeLessThan(16_000);
  });
});
