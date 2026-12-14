import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, it, vi } from "vitest";

import { awaitWithAbort } from "../src/capabilities/abortable.js";
import { executeWithProviders } from "../src/capabilities/provider-execution.js";
import { ProviderError } from "../src/errors/provider-error.js";
import { defaultConfig } from "../src/config/schema.js";
import { withFileLock } from "../src/io/json-store.js";
import * as pool from "../src/key-pool/key-pool.js";

const homes: string[] = [];
async function statePath(): Promise<string> {
  const home = await mkdtemp(join(tmpdir(), "arkspace-abortable-"));
  homes.push(home);
  return join(home, "state.json");
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(homes.splice(0).map(home => rm(home, { recursive: true, force: true })));
});

// Exercise the real provider deadline independently of filesystem sync latency.
function readyCredential(provider: "exa" | "firecrawl") {
  const keyId = pool.keyIdFor(provider, `env:${provider.toUpperCase()}_API_KEY`);
  vi.spyOn(pool, "selectCredential").mockResolvedValueOnce({ keyId, value: "test-secret" });
}

describe("abortable provider waits", () => {
  it("returns at the execution deadline when a provider never settles", async () => {
    readyCredential("exa");
    const started = Date.now();
    const result = await executeWithProviders({
      providerIds: ["exa"],
      timeoutMs: 25,
      context: {
        config: defaultConfig(),
        statePath: await statePath(),
        environment: { EXA_API_KEY: "test-secret" },
      },
      invoke: async () => new Promise<never>(() => undefined),
    });

    expect(Date.now() - started).toBeLessThan(250);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.kind).toBe("transient");
      expect(result.error.safeToRetry).toBe(false);
      expect(result.attempts[0]).toMatchObject({
        provider: "exa",
        ok: false,
        errorKind: "transient",
        safeToRetry: false,
      });
      // The detached operation has not confirmed teardown. Absence of cleanup
      // evidence is intentional; it must not be reported as successful cleanup.
      expect(result.attempts[0]?.cleanup).toBeUndefined();
    }
  });

  it("preserves cleanup evidence when cancellation settles the provider", async () => {
    readyCredential("firecrawl");
    const cleanup = vi.fn();
    const result = await executeWithProviders({
      providerIds: ["firecrawl"],
      timeoutMs: 25,
      context: {
        config: defaultConfig(),
        statePath: await statePath(),
        environment: { FIRECRAWL_API_KEY: "test-secret" },
      },
      invoke: (_provider, _key, _baseUrl, signal) => new Promise<never>((_resolve, reject) => {
        signal.addEventListener("abort", () => {
          cleanup();
          reject(new ProviderError("cancelled", {
            kind: "transient",
            safeToRetry: false,
            cleanup: { resource: "crawl-job", attempted: true, ok: false },
          }));
        }, { once: true });
      }),
    });

    expect(result.ok).toBe(false);
    expect(cleanup).toHaveBeenCalledOnce();
    if (!result.ok) expect(result.attempts[0]?.cleanup).toEqual({ resource: "crawl-job", attempted: true, ok: false });
  });

  it("never starts or reports cleanup for a provider selected after its deadline", async () => {
    vi.spyOn(pool, "selectCredential").mockImplementationOnce(async () => {
      await delay(40);
      return { keyId: pool.keyIdFor("firecrawl", "env:FIRECRAWL_API_KEY"), value: "test-secret" };
    });
    const invoke = vi.fn(async () => "late");
    const result = await executeWithProviders({
      providerIds: ["firecrawl", "exa"], timeoutMs: 25,
      context: { config: defaultConfig(), statePath: await statePath(), environment: { FIRECRAWL_API_KEY: "test-secret" } },
      invoke,
    });
    expect(invoke).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: false, attempts: [], error: { kind: "transient", safeToRetry: false } });
    expect(pool.selectCredential).toHaveBeenCalledOnce();
  });

  it("expires while the credential state is locked without invoking or switching providers", async () => {
    const path = await statePath();
    const invoke = vi.fn(async () => "unexpected");
    await withFileLock(path, async () => {
      const result = await executeWithProviders({
        providerIds: ["firecrawl", "exa"], timeoutMs: 25,
        context: { config: defaultConfig(), statePath: path, environment: { FIRECRAWL_API_KEY: "test-secret" } },
        invoke,
      });
      expect(result).toMatchObject({ ok: false, attempts: [], error: { kind: "transient", safeToRetry: false } });
    });
    expect(invoke).not.toHaveBeenCalled();
  });

  it("preserves independently reported cleanup evidence", async () => {
    const controller = new AbortController();
    const operation = new Promise<string>((resolve) => {
      controller.signal.addEventListener("abort", () => resolve("finished"), { once: true });
    });
    controller.abort();

    await expect(awaitWithAbort(operation, controller.signal)).rejects.toMatchObject({
      kind: "transient",
    });
    await expect(operation).resolves.toBe("finished");
  });
});
