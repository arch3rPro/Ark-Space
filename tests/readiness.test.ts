import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { resolveArkSpacePaths } from "../src/config/paths.js";
import { initializeConfig, loadConfig } from "../src/config/store.js";
import { addSetupKey, getSetupSnapshot, saveNitterConnection, saveWeknoraConnection, setSetupKeyEnabled } from "../src/config/manage.js";
import { keyIdFor, recordKeyResult } from "../src/key-pool/key-pool.js";
import { saveUseGptConfig } from "../src/config/usegpt.js";
import { storeCredential } from "../src/config/credentials.js";
import { inspectReadiness, providerReadiness } from "../src/diagnostics/readiness.js";
import { getConnections } from "../src/diagnostics/services.js";
import { initialState, reduce } from "../src/tui/controller.js";
import { pageLines } from "../src/tui/view.js";

vi.mock("../src/usegpt/daemon.js", () => ({ defaultDaemonDataDir: () => "/unused-readiness-fixture", daemonStatus: async () => ({ running: true }) }));
const homes: string[] = [];
afterEach(async () => { await Promise.all(homes.splice(0).map(home => rm(home, { recursive: true, force: true }))); });
async function fixture() {
  const home = await mkdtemp(join(tmpdir(), "arks-readiness-")); homes.push(home);
  const paths = resolveArkSpacePaths({ ARKSPACE_HOME: home });
  await initializeConfig(paths.config);
  return paths;
}

it("doctor and setup agree that disabled and cooling keys cannot be scheduled", async () => {
  const paths = await fixture();
  const reference = await addSetupKey(paths, "exa", "readiness-synthetic-key", {});
  await setSetupKeyEnabled(paths, "exa", reference, false);
  let snapshot = await getSetupSnapshot(paths, {});
  expect(providerReadiness(snapshot.providers[0]!)).toMatchObject({ configured: true, ready: false, eligible: 0 });
  expect(await inspectReadiness(paths, {}, "exa")).toMatchObject({ ok: false, checks: expect.arrayContaining([expect.objectContaining({ name: "provider:exa", configured: true, ready: false, eligible: 0 })]) });
  await setSetupKeyEnabled(paths, "exa", reference, true);
  const config = await loadConfig(paths.config);
  await recordKeyResult(paths.state, "exa", keyIdFor("exa", reference), config.providers.exa!, { ok: false, kind: "rate-limit" });
  snapshot = await getSetupSnapshot(paths, {});
  expect(providerReadiness(snapshot.providers[0]!)).toMatchObject({ ready: false, status: "cooldown" });
  expect((await inspectReadiness(paths, {}, "exa")).ok).toBe(false);
  const state = JSON.parse(await readFile(paths.state, "utf8"));
  state.providers.exa.keys[keyIdFor("exa", reference)].cooldownUntil = Date.now() - 1;
  await writeFile(paths.state, JSON.stringify(state));
  expect((await inspectReadiness(paths, {}, "exa")).ok).toBe(true);
});

it("incomplete external pairs affect only their connection and keep other setup pages usable", async () => {
  const paths = await fixture();
  await addSetupKey(paths, "exa", "fixture-ready-exa-key", {});
  await saveNitterConnection(paths, "https://fixture.example", "fixture-nitter-token", {}, {});
  const environment = { WEKNORA_BASE_URL: "https://private-fixture.example/api/v1" };
  const connections = await getConnections(paths, environment);
  expect(connections.errors).toEqual(["weknora"]);
  expect(connections.nitter?.available).toBe(true);
  const report = await inspectReadiness(paths, environment);
  expect(report.ok).toBe(true);
  expect(report.checks).toContainEqual(expect.objectContaining({ name: "connection:weknora", ok: false, status: "error" }));
  expect(report.checks).toContainEqual(expect.objectContaining({ name: "connection:nitter", ok: true }));
  let state = reduce(initialState("en", "", 4), { type: "data", snapshot: await getSetupSnapshot(paths, environment) }).state;
  state = reduce(state, { type: "connData", ...connections }).state;
  expect(pageLines(state, 120).join("\n")).toContain("Invalid connection");
  state = reduce(state, { type: "pageSet", page: "providers" }).state;
  expect(pageLines(state, 120).join("\n")).toContain("locally ready (not probed)");
  expect(JSON.stringify(report)).not.toContain("private-fixture.example");
});

it("checks a connection-only installation independently of web providers and stays offline", async () => {
  const paths = await fixture();
  await saveWeknoraConnection(paths, { baseUrl: "https://fixture.example/api/v1" }, "fixture-weknora-key", {}, {});
  const before = await Promise.all([paths.config, paths.credentials].map(path => readFile(path, "utf8")));
  const result = await inspectReadiness(paths, {}, "weknora");
  expect(result.ok).toBe(true);
  expect(result.checks.map(check => check.name)).toEqual(["config", "connection:weknora"]);
  expect(result.checks[1]).toMatchObject({ evidence: "local", detail: "Connection configured (not probed)." });
  expect((await inspectReadiness(paths, {})).ok).toBe(true);
  expect(await Promise.all([paths.config, paths.credentials].map(path => readFile(path, "utf8")))).toEqual(before);
  expect(JSON.stringify(result)).not.toContain("fixture-weknora-key");
});

it("rejects a short managed Nitter token consistently with the runtime resolver", async () => {
  const paths = await fixture();
  await saveNitterConnection(paths, "https://fixture.example", "short", {}, {});
  const connections = await getConnections(paths, {});
  expect(connections.errors).toEqual(["nitter"]);
  expect(connections.nitter).toMatchObject({ hasLocal: true, available: false });
  expect((await inspectReadiness(paths, {}, "nitter")).ok).toBe(false);
});

it("UseGPT readiness needs complete configuration and both local processes", async () => {
  const paths = await fixture();
  const dataDir = join(paths.home, "data");
  await saveUseGptConfig(paths, { enabled: true, tunnelId: "tunnel_fixture_12345678", dataDir, apiKeyRef: "env:CONTROL_PLANE_API_KEY" });
  await storeCredential(paths.credentials, "CONTROL_PLANE_API_KEY", "fixture-usegpt-key");
  expect((await inspectReadiness(paths, {}, "usegpt")).ok).toBe(false);
  await mkdir(join(dataDir, ".tunnel"), { recursive: true });
  await writeFile(join(dataDir, ".tunnel", "tunnel.json"), JSON.stringify({ pid: process.pid }));
  expect((await inspectReadiness(paths, {}, "usegpt")).ok).toBe(true);
});

it("keeps SearXNG edit/remove inert when the shared provider snapshot is unreadable", () => {
  const state = { ...initialState("en", "", 3), loading: false, snapshot: { providers: [], providerOrder: [] } };
  expect(pageLines(state, 100).join("\n")).toContain("failed to read config");
  expect(pageLines(state, 100).join("\n")).not.toContain("Artifact Hub");
  for (const type of ["keyEdit", "keyRemoveStart"] as const) {
    const result = reduce(state, { type });
    expect(result.effects).toEqual([]);
    expect(result.state.mode).toBe("browse");
    expect(result.state.statusWarn).toBe(true);
  }
});

it("returns only fixed diagnostics for malformed private configuration", async () => {
  const paths = await fixture();
  await writeFile(paths.config, '{"secret":"fixture-private-key",broken');
  const result = await inspectReadiness(paths, {});
  expect(result.ok).toBe(false);
  expect(JSON.stringify(result)).not.toContain("fixture-private-key");
  expect(result.checks[0]).toMatchObject({ name: "config", status: "error" });
});
