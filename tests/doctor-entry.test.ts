import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, expect, it } from "vitest";
import { defaultConfig } from "../src/config/schema.js";
import { keyIdFor } from "../src/key-pool/key-pool.js";

const homes: string[] = [];
afterEach(async () => { await Promise.all(homes.splice(0).map(home => rm(home, { recursive: true, force: true }))); });
async function fixture() {
  const home = await mkdtemp(join(tmpdir(), "arks-doctor-entry-")); homes.push(home);
  await writeFile(join(home, "config.json"), JSON.stringify(defaultConfig()));
  const guard = join(home, "network.mjs");
  await writeFile(guard, `
import { appendFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
const deny = () => { appendFileSync(process.env.NETWORK_TRACE, 'denied\\n'); throw new Error('Doctor must stay offline.'); };
globalThis.fetch = deny;
dns.lookup = dns.promises.lookup = http.request = https.request = net.Socket.prototype.connect = deny;
syncBuiltinESMExports();
`);
  const network = join(home, "network.log"); await writeFile(network, "");
  const invoke = (args: string[], extra: NodeJS.ProcessEnv = {}) => spawnSync(process.execPath, ["--import", pathToFileURL(guard).href, resolve("dist/cli/main.js"), "doctor", "--json", ...args], {
    cwd: tmpdir(), encoding: "utf8", timeout: 10_000,
    env: { PATH: process.env.PATH, HOME: home, XDG_CONFIG_HOME: home, ARKSPACE_HOME: home, NETWORK_TRACE: network, ...extra },
  });
  return { home, network, invoke };
}

it.each(["weknora", "nitter"] as const)("accepts a %s-only installation without probing or Web credentials", async service => {
  const { invoke, network } = await fixture();
  const environment = service === "weknora"
    ? { WEKNORA_BASE_URL: "https://doctor-fixture.invalid/api/v1", WEKNORA_API_KEY: "doctor-fixture-private-key" }
    : { NITTER_BASE_URL: "https://doctor-fixture.invalid", NITTER_API_TOKEN: "doctor-fixture-private-token" };
  for (const args of [["--service", service], []]) {
    const result = invoke(args, environment);
    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
    expect(JSON.parse(result.stdout)).toMatchObject({ ok: true, checks: expect.arrayContaining([expect.objectContaining({ name: `connection:${service}`, ok: true, configured: true, evidence: "local" })]) });
    expect(result.stdout).not.toContain("doctor-fixture-private");
    expect(result.stdout).not.toContain("doctor-fixture.invalid");
  }
  expect(await readFile(network, "utf8")).toBe("");
});

it("excludes operator-disabled keys and checks only the selected service", async () => {
  const { home, invoke, network } = await fixture();
  await writeFile(join(home, "state.json"), JSON.stringify({ version: 1, providers: { exa: { cursor: 0, keys: { [keyIdFor("exa", "env:EXA_API_KEY")]: { status: "disabled", lastFailure: "operator-disabled", consecutiveFailures: 0 } } } }, resources: { browserSessions: {}, monitors: {}, siteMonitors: {} } }));
  const result = invoke(["--service", "exa"], { EXA_API_KEY: "doctor-fixture-private-key", NITTER_BASE_URL: "https://doctor-fixture.invalid", NITTER_API_TOKEN: "doctor-fixture-token" });
  expect(result.status).toBe(1);
  const report = JSON.parse(result.stdout);
  expect(report.ok).toBe(false);
  expect(report.checks.map((check: { name: string }) => check.name)).toEqual(["config", "provider:exa"]);
  expect(report.checks[1]).toMatchObject({ configured: true, ready: false, eligible: 0 });
  expect(await readFile(network, "utf8")).toBe("");
});

it("returns one redacted JSON diagnostic even when config or credentials are malformed", async () => {
  const { home, invoke, network } = await fixture();
  for (const file of ["credentials.json", "config.json"]) {
    await writeFile(join(home, file), '{"secret":"doctor-private-broken-key",broken');
    const result = invoke([]);
    expect(result.status).toBe(1);
    expect(result.stderr).toBe("");
    expect(JSON.parse(result.stdout).ok).toBe(false);
    expect(result.stdout).not.toContain("doctor-private-broken-key");
  }
  const invalid = invoke(["--service", "doctor-private-broken-key"]);
  expect(invalid.status).toBe(1);
  expect(JSON.parse(invalid.stdout).checks[0].name).toBe("service");
  expect(invalid.stdout).not.toContain("doctor-private-broken-key");
  expect(await readFile(network, "utf8")).toBe("");
});
