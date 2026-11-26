import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { resolveArkSpacePaths } from "../src/config/paths.js";
import { initializeConfig } from "../src/config/store.js";
import { verifyNitter } from "../src/capabilities/x-verify.js";
import { localHttpNitterGet, LocalHttpError, type LocalHttpResponse } from "../src/providers/local-http.js";

vi.mock("../src/providers/local-http.js", async importOriginal => ({ ...await importOriginal<typeof import("../src/providers/local-http.js")>(), localHttpNitterGet: vi.fn() }));
const homes: string[] = [];
afterEach(async () => { vi.useRealTimers(); vi.resetAllMocks(); await Promise.all(homes.splice(0).map(home => rm(home, { recursive: true, force: true }))); });
async function fixture() {
  const home = await mkdtemp(join(tmpdir(), "arks-nitter-cancel-")); homes.push(home);
  const paths = resolveArkSpacePaths({ ARKSPACE_HOME: home }); await initializeConfig(paths.config);
  return { paths, environment: { NITTER_BASE_URL: "https://fixture.invalid", NITTER_API_TOKEN: "fixture-nitter-token" } };
}
const response = { status: 200, text: '{"status":"ok"}', contentType: "application/json" } as LocalHttpResponse;

it("pre-cancelled verification makes no request", async () => {
  const { paths, environment } = await fixture();
  const controller = new AbortController(); controller.abort();
  expect(await verifyNitter(paths, environment, 5000, controller.signal)).toEqual({ ok: false, detail: "cancelled" });
  expect(localHttpNitterGet).not.toHaveBeenCalled();
});

it("aborts the health request and never starts tools after cancellation", async () => {
  const { paths, environment } = await fixture();
  vi.mocked(localHttpNitterGet).mockImplementation(async (_url, _key, _path, options) => new Promise((_resolve, reject) => {
    options!.signal!.addEventListener("abort", () => reject(new LocalHttpError("cancelled")), { once: true });
  }));
  const controller = new AbortController();
  const operation = verifyNitter(paths, environment, 5000, controller.signal);
  await vi.waitFor(() => expect(localHttpNitterGet).toHaveBeenCalledTimes(1));
  controller.abort();
  expect(await operation).toEqual({ ok: false, detail: "cancelled" });
  expect(vi.mocked(localHttpNitterGet).mock.calls[0]![3]!.signal!.aborted).toBe(true);
  expect(localHttpNitterGet).toHaveBeenCalledTimes(1);
});

it("uses one total deadline rather than resetting the budget for tools", async () => {
  const { paths, environment } = await fixture();
  let finishHealth: ((response: LocalHttpResponse) => void) | undefined;
  vi.mocked(localHttpNitterGet).mockImplementation(async (_url, _key, path, options) => path.endsWith("health")
    ? new Promise(resolve => { finishHealth = resolve; })
    : new Promise((_resolve, reject) => { options!.signal!.addEventListener("abort", () => reject(new LocalHttpError("cancelled")), { once: true }); }));
  vi.useFakeTimers();
  const operation = verifyNitter(paths, environment, 5000);
  await vi.waitFor(() => expect(localHttpNitterGet).toHaveBeenCalledTimes(1));
  await vi.advanceTimersByTimeAsync(3000);
  finishHealth!(response);
  await vi.waitFor(() => expect(localHttpNitterGet).toHaveBeenCalledTimes(2));
  expect(vi.mocked(localHttpNitterGet).mock.calls[1]![3]!.timeoutMs).toBeLessThanOrEqual(2000);
  await vi.advanceTimersByTimeAsync(2000);
  expect(await operation).toEqual({ ok: false, detail: "timeout" });
  expect(vi.getTimerCount()).toBe(0);
});
