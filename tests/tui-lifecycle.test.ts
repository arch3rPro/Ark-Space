import { installTunnelClient, tunnelInstallPlan, TunnelClientError } from "../src/usegpt/tunnel-client.js";
import { startUseGptService } from "../src/usegpt/services.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { resolveArkSpacePaths } from "../src/config/paths.js";
import { runSetupTui } from "../src/tui/index.js";
import { getConnections, getSetupSnapshot } from "../src/tui/data.js";
import { executeWeknoraVerify } from "../src/capabilities/weknora-verify.js";
import { verifyNitter } from "../src/capabilities/x-verify.js";
import type { SetupSnapshot } from "../src/config/manage.js";
import { weknoraVerifyFailure } from "../src/protocol/weknora-schema.js";

const host = vi.hoisted(() => ({ input: undefined as undefined | ((data: string) => unknown), stopped: false, starts: 0, lateCalls: 0, modals: [] as string[], frames: [] as string[] }));
vi.mock("../src/tui/port.js", async importOriginal => ({
  ...await importOriginal<typeof import("../src/tui/port.js")>(),
  ProcessTerminal: class {},
  TuiAltScreen: class {
    start() { host.starts++; }
    stop() { host.stopped = true; }
    root?: { render(width: number): string[] };
    setLayoutRoot(root: { render(width: number): string[] }) { this.root = root; if (host.stopped) host.lateCalls++; }
    requestRender() { if (host.stopped) host.lateCalls++; else if (this.root) host.frames.push(this.root.render(100).join("\n")); }
    showOverlay(component: { render(width: number): string[] }) { if (host.stopped) host.lateCalls++; host.modals.push(component.render(100).join("\n")); return { hide() { if (host.stopped) host.lateCalls++; } }; }
    addInputListener(listener: (data: string) => unknown) { host.input = listener; }
  },
}));
vi.mock("../src/tui/data.js", () => ({ getConnections: vi.fn(), getSetupSnapshot: vi.fn(), loadPreview: vi.fn() }));
vi.mock("../src/capabilities/x-verify.js", () => ({ verifyNitter: vi.fn() }));
vi.mock("../src/capabilities/weknora-verify.js", () => ({ executeWeknoraVerify: vi.fn() }));
vi.mock("../src/usegpt/tunnel-client.js", async importOriginal => ({ ...await importOriginal<typeof import("../src/usegpt/tunnel-client.js")>(), installTunnelClient: vi.fn() }));
vi.mock("../src/usegpt/services.js", async importOriginal => ({ ...await importOriginal<typeof import("../src/usegpt/services.js")>(), startUseGptService: vi.fn() }));
const snapshot = { providers: [], providerOrder: [] };
const connections = { weknora: null, nitter: null, usegpt: null, errors: [] };
const options = { paths: resolveArkSpacePaths({ ARKSPACE_HOME: "/unused-lifecycle-fixture" }), environment: {}, language: () => "en" as const, provider: "weknora" };
const send = (data: string) => host.input!(data);
beforeEach(() => {
  host.input = undefined; host.stopped = false; host.starts = 0; host.lateCalls = 0; host.modals = []; host.frames = [];
  vi.mocked(getSetupSnapshot).mockResolvedValue(snapshot);
  vi.mocked(getConnections).mockResolvedValue(connections);
  vi.mocked(executeWeknoraVerify).mockImplementation(async (_request, _paths, _environment, signal) => new Promise(resolve => {
    signal!.addEventListener("abort", () => resolve(weknoraVerifyFailure("cancelled")), { once: true });
  }));
});
afterEach(() => { vi.resetAllMocks(); });
async function openVerification() {
  const operation = runSetupTui(options);
  await vi.waitFor(() => expect(getConnections).toHaveBeenCalledTimes(1));
  await Promise.resolve();
  for (let i = 0; i < 3; i++) send("\x1b[B");
  send("\r"); send("\x1b[C"); send("\r");
  await vi.waitFor(() => expect(executeWeknoraVerify).toHaveBeenCalledTimes(1));
  return { operation, signal: vi.mocked(executeWeknoraVerify).mock.calls[0]![3]! };
}

it("Esc cancels verification while keeping the workbench open", async () => {
  const { operation, signal } = await openVerification();
  send("\x1b");
  expect(signal.aborted).toBe(true);
  await vi.waitFor(() => expect(getConnections).toHaveBeenCalledTimes(2));
  expect(host.stopped).toBe(false);
  send("\x03");
  await operation;
  expect(host.lateCalls).toBe(0);
});

it("Ctrl-C aborts the request and ignores every late completion after terminal restoration", async () => {
  const { operation, signal } = await openVerification();
  send("\x03");
  expect(host.stopped).toBe(true);
  expect(signal.aborted).toBe(true);
  await operation;
  expect(getConnections).toHaveBeenCalledTimes(1);
  expect(host.lateCalls).toBe(0);
});

it("waits for owned disk reads to settle without rendering a closed TUI", async () => {
  let finish: ((value: typeof snapshot) => void) | undefined;
  vi.mocked(getSetupSnapshot).mockImplementation(async () => new Promise(resolve => { finish = resolve; }));
  const operation = runSetupTui(options);
  await vi.waitFor(() => expect(getSetupSnapshot).toHaveBeenCalledTimes(1));
  send("\x03");
  expect(host.stopped).toBe(true);
  finish!(snapshot);
  await operation;
  expect(host.lateCalls).toBe(0);
});

it("Nitter success remains on its page after refresh and never becomes a footer toast", async () => {
  vi.mocked(getConnections).mockResolvedValue({ ...connections, nitter: { baseUrl: "https://fixture.invalid", source: "managed", available: true, hasLocal: true, status: "configured (not tested)", sharedProviders: [], warnings: [] } });
  vi.mocked(verifyNitter).mockResolvedValue({ ok: true, detail: "tools/200" });
  const operation = runSetupTui({ ...options, provider: "nitter" });
  try {
    await vi.waitFor(() => expect(getConnections).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    send("\x1b[B"); send("\x1b[B"); send("\r"); send("\x1b[C"); send("\r");
    await vi.waitFor(() => expect(getConnections).toHaveBeenCalledTimes(2));
    const frame = host.frames.at(-1)!;
    expect(frame).toContain("Connection verified");
    expect(frame).toContain("Use x-search");
    expect(frame).not.toContain("locally ready (not probed)");
    expect(frame.split("\n").at(-1)).not.toMatch(/Verified|Verify|tools\/200/);
  } finally { send("\x03"); await operation; }
  expect(host.lateCalls).toBe(0);
});

it("offers goals on empty standalone entry, reopens with g, and treats g as ordinary form input", async () => {
  const blank: SetupSnapshot = { providerOrder: ["exa", "tavily", "firecrawl"], providers: (["exa", "tavily", "firecrawl", "searxng"] as const).map(id => ({ id, enabled: id !== "searxng", instances: [], keys: id === "searxng" ? [] : [{ reference: `env:${id.toUpperCase()}_API_KEY`, keyId: id, source: "missing", available: false, hasLocal: false, status: "enabled", ownedResources: 0 }] })) };
  vi.mocked(getSetupSnapshot).mockResolvedValue(blank);
  const operation = runSetupTui({ ...options, provider: undefined });
  await vi.waitFor(() => expect(host.modals[0]).toContain("What would you like to set up?"));
  send("\x1b"); send("g");
  expect(host.modals).toHaveLength(2);
  send("\x1b"); send("\r"); send("a"); send("g");
  expect(host.modals).toHaveLength(2);
  expect(executeWeknoraVerify).not.toHaveBeenCalled();
  send("\x03"); await operation;
  expect(host.lateCalls).toBe(0);
});

async function openTunnelInstall() {
  vi.mocked(getConnections).mockResolvedValue({ ...connections, usegpt: {
    configured: true, daemonRunning: true, tunnelRunning: false, issues: [], keySource: "file", savedKey: true,
    client: { status: "missing", plan: tunnelInstallPlan(options.environment, "linux", "x64") },
  } });
  const operation = runSetupTui({ ...options, provider: "usegpt" });
  await vi.waitFor(() => expect(getConnections).toHaveBeenCalledTimes(1));
  await Promise.resolve();
  send("\x1b[B"); send("\r");
  expect(host.modals.at(-1)).toContain("Install and start Tunnel");
  expect(installTunnelClient).not.toHaveBeenCalled();
  send("\x1b[C"); send("\r");
  await vi.waitFor(() => expect(installTunnelClient).toHaveBeenCalledTimes(1));
  return { operation };
}
it("Esc cancels the consented Tunnel download without starting a service or closing setup", async () => {
  vi.mocked(installTunnelClient).mockImplementation(async (_environment, _confirmed, signal) => new Promise((_done, reject) => {
    signal!.addEventListener("abort", () => reject(signal!.reason), { once: true });
  }));
  const { operation } = await openTunnelInstall();
  const signal = vi.mocked(installTunnelClient).mock.calls[0]![2]!;
  send("\x1b");
  expect(signal.aborted).toBe(true);
  await vi.waitFor(() => expect(getConnections).toHaveBeenCalledTimes(2));
  expect(startUseGptService).not.toHaveBeenCalled();
  expect(host.stopped).toBe(false);
  send("\x03"); await operation;
  expect(host.lateCalls).toBe(0);
});
it("starts Tunnel only after the consented client installation completes", async () => {
  vi.mocked(installTunnelClient).mockResolvedValue("/private/tunnel-client");
  vi.mocked(startUseGptService).mockResolvedValue({ ok: true, configured: true, daemonRunning: true, tunnelRunning: true,
    client: { status: "ready", path: "/private/tunnel-client", plan: tunnelInstallPlan(options.environment) },
    configFile: "/private/config.json", dataDir: "/private/hub", issues: [], next: "arks setup usegpt", evidence: "local" });
  const { operation } = await openTunnelInstall();
  await vi.waitFor(() => expect(startUseGptService).toHaveBeenCalledTimes(1));
  expect(vi.mocked(startUseGptService).mock.calls[0]?.[0]).toBe("tunnel");
  expect(vi.mocked(installTunnelClient).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(startUseGptService).mock.invocationCallOrder[0]!);
  await vi.waitFor(() => expect(getConnections).toHaveBeenCalledTimes(2));
  expect(host.frames.at(-1)).toContain("Tunnel: running");
  send("\x03"); await operation;
  expect(host.lateCalls).toBe(0);
});
it("Tunnel download errors remain visible on the UseGPT page after refresh", async () => {
  vi.mocked(installTunnelClient).mockRejectedValue(new TunnelClientError("checksum_failed", "Retry installation."));
  const { operation } = await openTunnelInstall();
  await vi.waitFor(() => expect(getConnections).toHaveBeenCalledTimes(2));
  expect(host.frames.at(-1)).toContain("checksum_failed");
  expect(startUseGptService).not.toHaveBeenCalled();
  send("\x03"); await operation;
  expect(host.lateCalls).toBe(0);
});
it("never enters the alternate-screen engine for an already-aborted session", async () => {
  const controller = new AbortController(); controller.abort();
  await runSetupTui({ ...options, signal: controller.signal });
  expect(host.starts).toBe(0);
  expect(getConnections).not.toHaveBeenCalled();
});
