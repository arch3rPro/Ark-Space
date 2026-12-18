import { rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { executeWebFetch } from "../src/capabilities/web-fetch.js";
import { executeWebSearch } from "../src/capabilities/web-search.js";
import { ArkSpaceConfigSchema, defaultConfig } from "../src/config/schema.js";
import { classifyHttpFailure, ProviderError } from "../src/errors/provider-error.js";
import { writeJsonAtomic } from "../src/io/json-store.js";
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

function mockDeadlines() {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now: 1_000 });
  vi.spyOn(AbortSignal, "timeout").mockImplementation(ms => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
  });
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
    f.config.webProviderStrategy = "round-robin";
    for (let i = 0; i < 60; i++) await f.search();
    expect(f.calls.slice(0, 6)).toEqual(["E1", "T1", "F1", "E2", "T2", "F2"]);
    for (const [initial, counts] of [["E", [7, 7, 6]], ["T", [4, 4, 4, 4, 4]], ["F", [4, 4, 4, 4, 4]]] as const) {
      expect(counts.map((_, i) => f.calls.filter(call => call === initial + (i + 1)).length)).toEqual(counts);
    }
  });

  it("interleaves independent search and fetch starts over shared per-provider key pools", async () => {
    const f = await fixture([3, 5, 5]);
    f.config.webProviderStrategy = "round-robin";
    for (let i = 0; i < 6; i++) {
      await f.search();
      await f.fetch();
    }
    expect(f.calls).toEqual(["E1", "E2", "T1", "T2", "F1", "F2", "E3", "E1", "T3", "T4", "F3", "F4"]);
  });

  it("keeps explicit reads pinned and does not count disabled, unavailable or incompatible alternatives", async () => {
    const f = await fixture();
    f.config.webProviderStrategy = "round-robin";
    f.config.providerOrder = ["local", "searxng", "exa", "tavily", "firecrawl"];
    f.environment.SEARXNG_URL = "https://search.example.test";
    f.config.providers.local = f.config.providers.exa;
    f.providers.set("local", f.providers.get("exa")!);
    f.providers.set("searxng", f.providers.get("exa")!);
    await f.search("tavily");
    await f.fetch("tavily");
    expect(await f.fetch("local")).toMatchObject({ ok: false, error: { kind: "config" }, attempts: [] });
    expect((await loadState(f.statePath)).lastWebProvider).toBeUndefined();
    await f.search();
    await f.fetch();
    f.config.providers.tavily!.enabled = false;
    await f.search();
    await f.fetch();
    f.config.providers.tavily!.enabled = true;
    delete f.environment.EXA_1;
    await f.search();
    await f.fetch();
    expect(f.calls).toEqual(["T1", "T1", "E1", "E1", "F1", "F1", "T1", "T1"]);
  });

  it("keeps the reserved start after key retry and permitted provider fallback", async () => {
    const f = await fixture([2, 1, 1]);
    f.config.webProviderStrategy = "round-robin";
    let attempts = 0;
    f.providers.get("exa")!.search = async () => {
      throw new ProviderError("fixture", { kind: ++attempts === 1 ? "rate-limit" : "network" });
    };
    expect(await f.search()).toMatchObject({ ok: true, provider: "tavily", attempts: [
      { provider: "exa", errorKind: "rate-limit" }, { provider: "exa", errorKind: "network" },
      { provider: "tavily", ok: true },
    ] });
    expect(await f.search()).toMatchObject({ ok: true, provider: "tavily", attempts: [{ provider: "tavily" }] });
    expect(attempts).toBe(2);
  });

  it("reserves three distinct starts before any concurrent call can complete", async () => {
    const f = await fixture();
    f.config.webProviderStrategy = "round-robin";
    const completions: (() => void)[] = [];
    for (const provider of f.providers.values()) {
      provider.search = async ({ input }) => {
        await new Promise<void>(resolve => completions.push(resolve));
        return { query: input.query, results: [] };
      };
    }
    const pending = providers.map(() => f.search());
    await vi.waitFor(() => expect(completions).toHaveLength(3), { timeout: 3_000 });
    for (const finish of completions.reverse()) finish();
    const results = await Promise.all(pending);
    expect(results.map(result => result.ok && result.provider).sort()).toEqual(["exa", "firecrawl", "tavily"]);
    expect((await loadState(f.statePath)).lastWebProvider).toEqual({ "web.search": "firecrawl" });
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

  it.each([0, 1, 2])("prioritizes operator disablement over missing credentials at position %i", async position => {
    const f = await fixture();
    delete f.environment.TAVILY_1;
    delete f.environment.FIRECRAWL_1;
    f.config.providerOrder = ["tavily", "firecrawl"];
    f.config.providerOrder.splice(position, 0, "exa");
    const id = keyIdFor("exa", f.config.providers.exa!.keyRefs[0]!);
    await writeJsonAtomic(f.statePath, { version: 1, providers: { exa: { cursor: 0, keys: {
      [id]: { status: "disabled", lastFailure: "operator-disabled", consecutiveFailures: 0 },
    } } } });
    expect(await f.search()).toMatchObject({
      ok: false, attempts: [], error: { kind: "config", message: expect.stringMatching(/disabled/i) },
    });
    expect(f.calls).toEqual([]);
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
    mockDeadlines();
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
    await vi.advanceTimersByTimeAsync(4_999);
    expect(attempt.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(attempt.aborted).toBe(true);
    expect(await pending).toMatchObject({ ok: true, provider: "tavily", attempts: [
      { provider: "exa", ok: false, errorKind: "network" }, { provider: "tavily", ok: true },
    ] });
    expect(f.calls).toEqual(["E", "T1"]);
    expect(Date.now()).toBe(6_000);
    const key = keyIdFor("exa", f.config.providers.exa!.keyRefs[0]!);
    expect((await loadState(f.statePath)).providers.exa!.keys[key]!.status).toBe("enabled");
  });

  it.each(["cancelled", "timed out"] as const)("stops when the operation is %s", async reason => {
    const f = await fixture();
    mockDeadlines();
    const controller = new AbortController();
    if (reason === "timed out") f.config.providers.exa!.fallbackOn = [];
    let started!: () => void;
    const ready = new Promise<void>(resolve => { started = resolve; });
    f.providers.get("exa")!.search = async () => {
      f.calls.push("E");
      started();
      return new Promise<never>(() => {});
    };
    const pending = f.search(undefined, controller.signal);
    await ready;
    if (reason === "cancelled") controller.abort();
    else await vi.advanceTimersByTimeAsync(15_000);
    expect(await pending).toMatchObject({
      ok: false, error: { message: expect.stringContaining(reason), kind: "transient", retryable: false },
      attempts: [{ provider: "exa", safeToRetry: false }],
    });
    expect(f.calls).toEqual(["E"]);
  });

  it("keeps a provider retry veto reported while the attempt aborts", async () => {
    const f = await fixture();
    mockDeadlines();
    let started!: () => void;
    const ready = new Promise<void>(resolve => { started = resolve; });
    f.providers.get("exa")!.search = async ({ signal }) => new Promise<never>((_, reject) => {
      signal!.addEventListener("abort", () => {
        reject(new ProviderError("retry veto", { kind: "network", safeToRetry: false }));
      });
      started();
    });
    const pending = f.search();
    await ready;
    await vi.advanceTimersByTimeAsync(5_025);
    expect(await pending).toMatchObject({ ok: false, attempts: [{ provider: "exa", safeToRetry: false }] });
    expect(f.calls).toEqual([]);
  });

  it("does not shorten the only healthy provider's budget or override a retry veto", async () => {
    const f = await fixture();
    mockDeadlines();
    f.config.providers.tavily!.enabled = false;
    const config = f.config.providers.firecrawl!;
    await recordKeyResult(f.statePath, "firecrawl", keyIdFor("firecrawl", config.keyRefs[0]!), config,
      { ok: false, kind: "quota" });
    const budgets: number[] = [];
    f.providers.get("exa")!.search = async ({ input }) => {
      budgets.push(input.timeoutMs);
      throw new ProviderError("fixture", { kind: "network", safeToRetry: false });
    };
    expect(await f.search()).toMatchObject({ ok: false, attempts: [{ provider: "exa", safeToRetry: false }] });
    f.config.providers.tavily!.enabled = true;
    expect(await f.search()).toMatchObject({ ok: false, attempts: [{ provider: "exa", safeToRetry: false }] });
    expect(budgets).toEqual([15_000, 7_500]);
    expect(f.calls).toEqual([]);
  });
});
