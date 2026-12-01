import { afterEach, expect, it, vi } from "vitest";
import { downloadTunnelArchive } from "../src/usegpt/tunnel-download.js";

const url = "https://fixture.invalid/runtime.zip";
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it("assembles four simultaneous ranges in byte order even when responses finish backwards", async () => {
  const contents = Buffer.from("abcdefghijklmnopq");
  const pending: Array<() => void> = [];
  vi.stubGlobal("fetch", async (_url: string, options: RequestInit) => {
    const header = new Headers(options.headers).get("range")!;
    const [start, end] = header.slice(6).split("-").map(Number) as [number, number];
    const body = new ReadableStream({ start(controller) {
      pending.push(() => { controller.enqueue(contents.subarray(start, end + 1)); controller.close(); });
    } });
    return new Response(body, { status: 206, headers: { "Content-Range": `bytes ${start}-${end}/${contents.length}` } });
  });
  const progress = vi.fn();
  const result = downloadTunnelArchive(url, contents.length, undefined, progress);
  await vi.waitFor(() => expect(pending).toHaveLength(4));
  for (const finish of pending.reverse()) finish();
  expect(await result).toEqual(contents);
  expect(progress).toHaveBeenLastCalledWith({ stage: "downloading", received: contents.length, total: contents.length });
});
it("uses one ordinary download when ranges are refused", async () => {
  const fetcher = vi.fn(async (_url: string, { headers }: RequestInit) => new Headers(headers).has("range")
    ? new Response(null, { status: 416 }) : new Response("abcd"));
  vi.stubGlobal("fetch", fetcher);
  expect((await downloadTunnelArchive(url, 4)).toString()).toBe("abcd");
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it.each(["bytes 0-1/16", "bytes 0-3/32", "bytes 4-7/16"])('rejects inconsistent Content-Range %s', async header => {
  vi.stubGlobal("fetch", async () => new Response("abcd", { status: 206, headers: { "Content-Range": header } }));
  await expect(downloadTunnelArchive(url, 16)).rejects.toThrow("Invalid partial response");
});
it("keeps a slow transfer alive past 120 seconds while bytes arrive, then aborts a stall", async () => {
  vi.useFakeTimers();
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  vi.stubGlobal("fetch", async (_url: string, { signal }: RequestInit) => new Response(new ReadableStream({ start(controller) {
    stream = controller;
    signal!.addEventListener("abort", () => controller.error(signal!.reason), { once: true });
  } })));
  const result = downloadTunnelArchive(url, 16);
  const timeout = expect(result).rejects.toMatchObject({ name: "TimeoutError" });
  for (let i = 0; i < 3; i++) {
    await vi.advanceTimersByTimeAsync(70_000);
    stream.enqueue(Uint8Array.of(i));
    await vi.advanceTimersByTimeAsync(0);
  }
  await vi.advanceTimersByTimeAsync(120_000);
  await timeout;
});
