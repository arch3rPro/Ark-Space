import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import type { MonitorId } from "../src/protocol/types.js";
import { ExaMonitorProvider } from "../src/providers/exa-monitor.js";
import type { FetchLike } from "../src/providers/http.js";

async function fixture(name: string): Promise<unknown> { return JSON.parse(await readFile(resolve("tests/fixtures", name), "utf8")); }

describe("Exa Monitor provider", () => {
  it("creates a recurring search and separates the one-time secret", async () => {
    let captured: { url: string; init?: RequestInit } | undefined;
    const fetcher: FetchLike = async (url, init) => {
      captured = { url: String(url), ...(init ? { init } : {}) };
      return Response.json(await fixture("exa-monitor-create-response.json"), { status: 201 });
    };
    const result = await new ExaMonitorProvider(fetcher).create("exa-secret", { name: "Agent releases", query: "new agent coding tool releases", numResults: 10, period: "1d", webhookUrl: "https://example.com/hook", webhookSecretPath: "/private/secret", confirmed: true, timeoutMs: 30_000 });
    expect(captured?.url).toBe("https://api.exa.ai/monitors");
    expect(new Headers(captured?.init?.headers).get("authorization")).toBe("Bearer exa-secret");
    expect(JSON.parse(String(captured?.init?.body))).toMatchObject({ search: { query: "new agent coding tool releases", numResults: 10 }, trigger: { type: "interval", period: "1d" }, webhook: { url: "https://example.com/hook" } });
    expect(result.webhookSecret).toBe("whsec-redacted-fixture");
    expect(JSON.stringify(result.monitor)).not.toContain("whsec-redacted-fixture");
  });

  it("normalizes bounded run history", async () => {
    const fetcher: FetchLike = async () => Response.json(await fixture("exa-monitor-runs-response.json"));
    const runs = await new ExaMonitorProvider(fetcher).runs("exa-secret", "monitor-fixture" as MonitorId, 10, 30_000);
    expect(runs).toEqual([{ runId: "run-fixture", monitorId: "monitor-fixture", status: "completed", results: [{ title: "ArkSpace release", url: "https://example.com/release", snippet: "A release was found.", published: "2026-01-01" }], summary: "One new release was found.", startedAt: "2026-01-01T00:00:01.000Z", completedAt: "2026-01-01T00:00:05.000Z", durationMs: 4000 }]);
  });
});
