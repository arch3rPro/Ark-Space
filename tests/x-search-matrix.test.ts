import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { resolveArkSpacePaths } from "../src/config/paths.js";
import { defaultConfig } from "../src/config/schema.js";
import { writeJsonAtomic } from "../src/io/json-store.js";
import { invokeCapability } from "../src/protocol/invoke.js";
import { XEnvelopeSchemas, XSearchRequestSchema } from "../src/protocol/x-schema.js";

const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => { await Promise.all(cleanups.splice(0).map(cleanup => cleanup())); });
const envelope = (input: object) => ({ protocolVersion: 1, capability: "x.search", input: { confirmed: true, query: "pi", ...input } });
const tweet = (id: string) => ({ id, url: `https://x.com/fixture/status/${id}`, author: { username: "fixture", name: "Fixture", verified: false }, available: true, text: "pi", created_at: "2026-01-02T12:00:00Z" });
async function fixture(reply: (url: URL) => { status?: number; body: unknown; delay?: number } = () => ({ body: { data: { items: [], next_cursor: null, has_more: false } } })) {
  const seen: URL[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url!, "http://fixture"); seen.push(url);
    const result = reply(url);
    setTimeout(() => { response.writeHead(result.status ?? 200, { "content-type": "application/json" }); response.end(JSON.stringify(result.body)); }, result.delay ?? 0);
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(() => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }));
  const home = await mkdtemp(join(tmpdir(), "arks-search-matrix-")); cleanups.push(() => rm(home, { recursive: true, force: true }));
  const paths = resolveArkSpacePaths({ ARKSPACE_HOME: home }); await writeJsonAtomic(paths.config, defaultConfig());
  const environment = { NITTER_BASE_URL: `http://127.0.0.1:${(server.address() as { port: number }).port}`, NITTER_API_TOKEN: "fixture-search-matrix-token" };
  const run = (input: object, signal?: AbortSignal) => invokeCapability("x.search", envelope(input), { paths, originalEnvironment: environment, ...(signal ? { signal } : {}) });
  return { seen, run };
}

it.each(["latest", "top", "media"] as const)("forwards %s mode through the real search dispatcher", async mode => {
  const f = await fixture();
  expect(await f.run({ mode })).toMatchObject({ ok: true, contentTrust: "untrusted" });
  expect(f.seen).toHaveLength(1);
  expect(f.seen[0]!.pathname).toBe("/api/v1/search/tweets");
  expect(f.seen[0]!.searchParams.get("mode")).toBe(mode);
});

it.each(["media", "images", "videos", "links", "news", "quote", "mentions", "replies"] as const)("forwards the %s filter without adding a retry", async filter => {
  const f = await fixture();
  expect(await f.run({ filter })).toMatchObject({ ok: true });
  expect(f.seen).toHaveLength(1);
  expect(f.seen[0]!.searchParams.get("filter")).toBe(filter);
});

it("forwards combined dates, engagement, authors, retweets, maximum limit and an opaque cursor exactly", async () => {
  const f = await fixture();
  const result = await f.run({ query: "Pi 编程", from: ["@badlogicgames", "pidotdev"], since: "2026-01-01", until: "2026-12-01", minLikes: 100, includeRetweets: true, limit: 50, cursor: "opaque+/=cursor" });
  expect(XEnvelopeSchemas["x.search"].safeParse(result).success).toBe(true);
  expect(Object.fromEntries(f.seen[0]!.searchParams)).toEqual({ format: "json", query: "Pi 编程", from: "badlogicgames,pidotdev", since: "2026-01-01", until: "2026-12-01", min_likes: "100", mode: "latest", include_retweets: "true", limit: "50", cursor: "opaque+/=cursor" });
});

it("supports author-only search and defaults to latest without including retweets", async () => {
  const f = await fixture();
  expect(await f.run({ query: "", from: ["@badlogicgames"] })).toMatchObject({ ok: true });
  expect(Object.fromEntries(f.seen[0]!.searchParams)).toEqual({ format: "json", from: "badlogicgames", mode: "latest", limit: "20" });
});

it("returns a valid empty page and forwards only the exact next-page cursor", async () => {
  const f = await fixture(url => ({ body: { data: { items: [tweet(url.searchParams.has("cursor") ? "2" : "1")], next_cursor: url.searchParams.has("cursor") ? null : "page+/=2", has_more: !url.searchParams.has("cursor") } } }));
  const first = XEnvelopeSchemas["x.search"].parse(await f.run({ limit: 1 }));
  if (!first.ok) throw new Error("Expected search page.");
  const second = await f.run({ limit: 1, cursor: first.data.nextCursor });
  expect(first).toMatchObject({ ok: true, data: { items: [{ id: "1" }], hasMore: true, nextCursor: "page+/=2" } });
  expect(second).toMatchObject({ ok: true, data: { items: [{ id: "2" }], hasMore: false, nextCursor: null } });
  expect(f.seen).toHaveLength(2);
  expect(f.seen[1]!.searchParams.get("cursor")).toBe("page+/=2");
  expect(await (await fixture()).run({ query: "no-match" })).toMatchObject({ ok: true, data: { items: [], nextCursor: null, hasMore: false } });
});

it.each([
  { query: "" }, { query: "   " }, { query: "x".repeat(501) }, { query: 1 },
  { from: Array(11).fill("fixture") }, { from: ["invalid handle"] },
  { limit: 0 }, { limit: 51 }, { minLikes: -1 }, { minLikes: 1_000_000_000 },
  { mode: "unknown" }, { filter: "unknown" }, { cursor: "" }, { cursor: "x".repeat(2001) },
  { since: "01-01-2026" }, { until: "bad-date" }, { includeRetweets: "true" },
  { timeoutMs: 0 }, { timeoutMs: 60001 }, { unexpected: true }, { confirmed: false },
])("rejects invalid search input before network (%#)", async input => {
  const f = await fixture();
  expect(await f.run(input)).toMatchObject({ ok: false, error: { kind: "invalid-request" } });
  expect(f.seen).toHaveLength(0);
});

it.each([
  { query: "x".repeat(500) }, { query: "", from: Array(10).fill("fixture") },
  { limit: 1 }, { limit: 50 }, { minLikes: 0 }, { minLikes: 999_999_999 },
  { cursor: "x".repeat(2000) }, { timeoutMs: 1 }, { timeoutMs: 60000 },
])("accepts declared schema bounds (%#)", input => {
  expect(XSearchRequestSchema.safeParse(envelope(input)).success).toBe(true);
});

it.each([
  [401, "unauthorized", "auth"], [403, "forbidden_origin", "permission"],
  [429, "rate_limited", "rate-limit"], [503, "upstream_unavailable", "transient"],
] as const)("classifies search HTTP %s without retry or raw upstream errors", async (status, code, kind) => {
  const f = await fixture(() => ({ status, body: { error: { code, message: "fixture-private-upstream-body", retry_after_s: 45 } } }));
  const result = await f.run({});
  expect(result).toMatchObject({ ok: false, error: { kind, status } });
  expect(f.seen).toHaveLength(1);
  expect(JSON.stringify(result)).not.toContain("fixture-private-upstream-body");
  if (kind === "rate-limit") expect(result).toMatchObject({ error: { retryAfterSeconds: 45 } });
});

it("distinguishes x.search timeout from explicit cancellation", async () => {
  const f = await fixture(() => ({ delay: 300, body: { data: { items: [], next_cursor: null, has_more: false } } }));
  expect(await f.run({ timeoutMs: 50 })).toMatchObject({ ok: false, error: { kind: "timeout" } });
  const controller = new AbortController();
  const operation = f.run({}, controller.signal); setTimeout(() => controller.abort(), 50);
  expect(await operation).toMatchObject({ ok: false, error: { kind: "cancelled" } });
  expect(f.seen).toHaveLength(2);
});
