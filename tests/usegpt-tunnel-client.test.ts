import { mkdtemp, mkdir, writeFile, chmod, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { deflateRawSync } from "node:zlib";
import { afterEach, expect, it, vi } from "vitest";
import { findTunnelClient, installTunnelClient, tunnelClientStatus, tunnelExecutableFromZip, tunnelInstallPlan } from "../src/usegpt/tunnel-client.js";

const homes: string[] = [];
afterEach(async () => { vi.unstubAllGlobals(); await Promise.all(homes.splice(0).map(home => rm(home, { recursive: true, force: true }))); });
async function fixture() { const home = await mkdtemp(join(tmpdir(), "arks-tunnel-")); homes.push(home); return { ARKSPACE_HOME: home, PATH: "" }; }
async function binary(path: string) { await mkdir(join(path, ".."), { recursive: true }); await writeFile(path, "fixture"); await chmod(path, 0o700); }
function zip(name: string, body: Buffer) {
  const encoded = Buffer.from(name), compressed = deflateRawSync(body);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(8, 8); local.writeUInt16LE(encoded.length, 26);
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50); central.writeUInt16LE(8, 10); central.writeUInt32LE(compressed.length, 20); central.writeUInt32LE(body.length, 24); central.writeUInt16LE(encoded.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 10); end.writeUInt32LE(local.length + encoded.length + compressed.length, 16);
  return Buffer.concat([local, encoded, compressed, central, encoded, end]);
}
const hash = (data: Buffer) => createHash("sha256").update(data).digest("hex");

it("finds explicit, managed and PATH executables in precedence order without chmodding external files", async () => {
  const environment = await fixture();
  const external = join(environment.ARKSPACE_HOME, "bin", process.platform === "win32" ? "tunnel-client.exe" : "tunnel-client");
  await binary(external);
  expect(await findTunnelClient({ ...environment, PATH: join(external, "..") })).toBe(external);
  const managed = tunnelInstallPlan(environment).path; await binary(managed);
  expect(await findTunnelClient({ ...environment, PATH: join(external, "..") })).toBe(managed);
  expect(await findTunnelClient({ ...environment, USEGPT_TUNNEL_CLIENT: external })).toBe(external);
  await expect(findTunnelClient({ ...environment, USEGPT_TUNNEL_CLIENT: "/missing-client" })).rejects.toMatchObject({ code: "client_invalid" });
  if (process.platform !== "win32") {
    await chmod(external, 0o600);
    await expect(findTunnelClient({ ...environment, USEGPT_TUNNEL_CLIENT: external })).rejects.toMatchObject({ code: "client_invalid" });
  }
});
it("snapshots are offline and installation requires explicit consent", async () => {
  const environment = await fixture(); const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
  expect(await tunnelClientStatus(environment)).toMatchObject({ status: "missing" });
  await expect(installTunnelClient(environment, false)).rejects.toMatchObject({ code: "consent_required" });
  expect(fetcher).not.toHaveBeenCalled(); expect(await readdir(environment.ARKSPACE_HOME)).toEqual([]);
});
it("verifies archive bytes before extracting only the root executable", () => {
  const body = Buffer.from("executable fixture"); const archive = zip("tunnel-client-runtime", body);
  expect(tunnelExecutableFromZip(archive, hash(archive))).toEqual(body);
  expect(() => tunnelExecutableFromZip(archive, "0".repeat(64))).toThrow(/SHA-256/);
  const traversal = zip("../tunnel-client-runtime", body);
  expect(() => tunnelExecutableFromZip(traversal, hash(traversal))).toThrow(/archive/i);
  const broken = Buffer.from("not a zip");
  expect(() => tunnelExecutableFromZip(broken, hash(broken))).toThrow(/archive/i);
});
it.each([true, false])("reports received bytes before verification (known length: %s)", async known => {
  if (process.platform !== "linux" || !["x64", "arm64"].includes(process.arch)) return;
  const environment = await fixture();
  vi.stubGlobal("fetch", async () => new Response("test", { headers: known ? { "Content-Length": "4" } : {} }));
  const progress = vi.fn();
  await expect(installTunnelClient(environment, true, undefined, progress)).rejects.toMatchObject({ code: "checksum_failed" });
  expect(progress.mock.calls.map(([event]) => event)).toEqual([
    { stage: "connecting" }, { stage: "downloading", received: 4, ...(known ? { total: 4 } : {}) }, { stage: "verifying" },
  ]);
});
it("rejects a corrupt download, cleans temporary state and allows a retry", async () => {
  if (process.platform !== "linux" || !["x64", "arm64"].includes(process.arch)) return;
  const environment = await fixture();
  const fetcher = vi.fn(async (_url: string, _options: RequestInit) => new Response("corrupt archive")); vi.stubGlobal("fetch", fetcher);
  await expect(installTunnelClient(environment, true)).rejects.toMatchObject({ code: "checksum_failed" });
  expect(await readdir(join(environment.ARKSPACE_HOME, "tools"))).toEqual([]);
  await expect(installTunnelClient(environment, true)).rejects.toMatchObject({ code: "checksum_failed" });
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(fetcher.mock.calls[0]?.[0]).toBe(tunnelInstallPlan(environment).url);
});
it("cancels a download and releases its installation lock", async () => {
  if (process.platform !== "linux" || !["x64", "arm64"].includes(process.arch)) return;
  const environment = await fixture(); const ac = new AbortController();
  vi.stubGlobal("fetch", vi.fn(async (_url: string, options: RequestInit) => new Promise((_done, reject) => {
    options.signal?.addEventListener("abort", () => reject(options.signal?.reason), { once: true });
    ac.abort();
  })));
  await expect(installTunnelClient(environment, true, ac.signal)).rejects.toThrow();
  expect(await readdir(join(environment.ARKSPACE_HOME, "tools"))).toEqual([]);
});
it("fences concurrent installations and releases the lock when the owner cancels", async () => {
  if (process.platform !== "linux" || !["x64", "arm64"].includes(process.arch)) return;
  const environment = await fixture(); const ac = new AbortController();
  const fetcher = vi.fn(async (_url: string, options: RequestInit) => new Promise((_done, reject) => {
    options.signal?.addEventListener("abort", () => reject(options.signal?.reason), { once: true });
  }));
  vi.stubGlobal("fetch", fetcher);
  const first = installTunnelClient(environment, true, ac.signal);
  const rejected = expect(first).rejects.toThrow();
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  await expect(installTunnelClient(environment, true)).rejects.toMatchObject({ code: "install_busy" });
  ac.abort(); await rejected;
  expect(await readdir(join(environment.ARKSPACE_HOME, "tools"))).toEqual([]);
});
it("uses official pinned Linux resources and provides platform-specific manual guidance", () => {
  const environment = { ARKSPACE_HOME: "/private/arks" };
  expect(tunnelInstallPlan(environment, "linux", "x64")).toMatchObject({ supported: true, sha256: expect.stringMatching(/^[a-f0-9]{64}$/), url: expect.stringContaining("linux-amd64.zip") });
  expect(tunnelInstallPlan(environment, "linux", "arm64").supported).toBe(true);
  expect(tunnelInstallPlan(environment, "darwin", "arm64")).toMatchObject({ supported: false, guidance: expect.stringContaining("brew install openai/tools/tunnel-client") });
  expect(tunnelInstallPlan(environment, "win32", "x64")).toMatchObject({ supported: false, guidance: expect.stringContaining("USEGPT_TUNNEL_CLIENT") });
});
