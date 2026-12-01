import { spawn } from "node:child_process";
import { mkdtemp, mkdir, writeFile, readFile, chmod, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, expect, it } from "vitest";
import { initializeConfig } from "../src/config/store.js";
import { saveUseGptConfig } from "../src/config/usegpt.js";
import { resolveArkSpacePaths } from "../src/config/paths.js";

const homes: string[] = [], pids: number[] = [];
afterEach(async () => {
  for (const pid of pids.splice(0)) { try { process.kill(pid, "SIGTERM"); } catch {} }
  await Promise.all(homes.splice(0).map(home => rm(home, { recursive: true, force: true })));
});
function cli(args: string[], environment: NodeJS.ProcessEnv, entry = resolve("dist/cli/main.js")) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((done, reject) => {
    const child = spawn(process.execPath, [entry, ...args], { env: environment });
    let stdout = "", stderr = "";
    child.stdout.on("data", chunk => { stdout += chunk; }); child.stderr.on("data", chunk => { stderr += chunk; });
    child.once("error", reject); child.once("close", code => done({ code, stdout, stderr }));
  });
}
async function fixture() {
  const home = await mkdtemp(join(tmpdir(), "arks-tunnel-entry-")); homes.push(home);
  const paths = resolveArkSpacePaths({ ARKSPACE_HOME: home }); await initializeConfig(paths.config);
  await saveUseGptConfig(paths, { enabled: true, tunnelId: "tunnel_fixture_12345678", dataDir: join(home, "hub data"), apiKeyRef: "env:CONTROL_PLANE_API_KEY" });
  return { home, environment: { ...process.env, ARKSPACE_HOME: home, CONTROL_PLANE_API_KEY: "fixture-never-echo-secret", USEGPT_TUNNEL_CLIENT: undefined, PATH: "" } };
}
it("actual CLI returns actionable JSON for a missing client without exposing credentials", async () => {
  const f = await fixture();
  const result = await cli(["usegpt", "tunnel", "start"], f.environment);
  expect(result.code).toBe(1);
  expect(JSON.parse(result.stdout)).toMatchObject({ ok: false, running: false, error: { code: "client_missing", message: expect.stringContaining("arks setup usegpt") } });
  expect(result.stdout + result.stderr).not.toContain(f.environment.CONTROL_PLANE_API_KEY);
  const install = await cli(["usegpt", "tunnel", "install"], f.environment);
  expect(JSON.parse(install.stdout)).toMatchObject({ ok: false, error: { code: "consent_required" } });
});
it.skipIf(process.platform === "win32")("actual CLI reports immediate client exit and redacts credentials from both output and log", async () => {
  const f = await fixture(); const path = join(f.home, "exit client");
  await writeFile(path, `#!${process.execPath}\nconst key = process.env.CONTROL_PLANE_API_KEY; process.stderr.write(key.slice(0, 7)); setTimeout(() => { process.stderr.write(key.slice(7) + "\\n"); process.exit(7); }, 30);\n`); await chmod(path, 0o700);
  const result = await cli(["usegpt", "tunnel", "start"], { ...f.environment, USEGPT_TUNNEL_CLIENT: path });
  expect(result.code).toBe(1);
  expect(JSON.parse(result.stdout)).toMatchObject({ error: { code: "client_exited" }, running: false });
  expect(result.stdout + result.stderr).not.toContain(f.environment.CONTROL_PLANE_API_KEY);
  const log = await readFile(join(f.home, "hub data", ".tunnel", "tunnel.log"), "utf8");
  expect(log).not.toContain(f.environment.CONTROL_PLANE_API_KEY);
});
it.skipIf(process.platform === "win32").each([undefined, "18s"])("actual CLI uses PATH, respects the poll timeout (%s), and can stop the owned client", async pollTimeout => {
  const f = await fixture(); const bin = join(f.home, "bin"); await mkdir(bin);
  const path = join(bin, "tunnel-client");
  const observed = join(f.home, "poll-timeout");
  await writeFile(path, `#!${process.execPath}\nrequire('node:fs').writeFileSync(${JSON.stringify(observed)}, process.env.CONTROL_PLANE_POLL_TIMEOUT);\nsetInterval(() => {}, 1000);\n`); await chmod(path, 0o700);
  const dataDir = join(f.home, "custom data");
  const environment = { ...f.environment, PATH: bin, CONTROL_PLANE_POLL_TIMEOUT: pollTimeout };
  const entry = join(bin, "arks"); await symlink(resolve("dist/cli/main.js"), entry);
  const result = await cli(["usegpt", "tunnel", "start", "--data-dir", dataDir], environment, entry);
  const state = JSON.parse(result.stdout) as { pid: number };
  if (state.pid) pids.push(state.pid);
  expect(result.code).toBe(0);
  expect(state).toMatchObject({ ok: true, running: true, dataDir });
  expect(await readFile(observed, "utf8")).toBe(pollTimeout ?? "10s");
  const again = await cli(["usegpt", "tunnel", "start", "--data-dir", dataDir], environment);
  expect(JSON.parse(again.stdout)).toMatchObject({ running: true, pid: state.pid });
  const stop = await cli(["usegpt", "tunnel", "stop", "--data-dir", dataDir], environment);
  expect(stop.code).toBe(0);
  expect(JSON.parse(stop.stdout)).toMatchObject({ running: false });
});
