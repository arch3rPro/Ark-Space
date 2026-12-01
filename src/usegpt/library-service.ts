import { request } from "node:http";
import { isIP } from "node:net";
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { resolveArkSpacePaths } from "../config/paths.js";
import { loadConfig } from "../config/store.js";
import { readJsonFile, withFileLock, writeJsonAtomic } from "../io/json-store.js";
import { libraryAccess } from "./library-access.js";

const runtimeSchema = z.object({ instance: z.uuid(), pid: z.number().int().positive(), host: z.string(), port: z.number().int() });
const runtimeFile = (home: string) => join(home, "usegpt-library-runtime.json");
export async function libraryRuntime(home: string) {
  const value = await readJsonFile(runtimeFile(home));
  if (!value) return undefined;
  const record = runtimeSchema.parse(value);
  try { process.kill(record.pid, 0); } catch { return undefined; }
  return record;
}

export async function verifyLibrary(home: string) {
  const record = await libraryRuntime(home);
  if (!record) throw Error("Setup: Read service is stopped.");
  const host = record.host === "0.0.0.0" ? "127.0.0.1" : record.host === "::" ? "::1" : record.host;
  if (!isIP(host)) throw Error("Setup: Invalid local listen address.");
  const verified = await new Promise<boolean>(done => {
    const req = request({ hostname: host, port: record.port, path: "/health", signal: AbortSignal.timeout(2000), agent: false }, res => {
      let body = "";
      res.on("data", chunk => { body += chunk; if (body.length > 1024) req.destroy(); });
      res.on("error", () => done(false));
      res.on("end", () => { try { done(res.statusCode === 200 && JSON.parse(body).instance === record.instance); } catch { done(false); } });
    });
    req.on("error", () => done(false)); req.end();
  });
  if (!verified) throw Error("Setup: The local HTTP listener did not answer. Check its address and restart the read service.");
}

export async function runLibrary(environment: NodeJS.ProcessEnv, signal: AbortSignal, listenHost?: string, listenPort?: number) {
  const paths = resolveArkSpacePaths(environment), path = runtimeFile(paths.home);
  const config = await libraryAccess(paths.home);
  const host = listenHost ?? config.host, port = listenPort ?? config.port;
  const instance = randomUUID();
  const stopFile = join(paths.home, `usegpt-stop-${instance}.json`);
  const { listenLibrary } = await import("../mcp/library-http.js");
  const close = await withFileLock(path, async () => {
    if (await libraryRuntime(paths.home)) throw Error("The library service is already running.");
    if (!(await loadConfig(paths.config)).connections?.usegpt?.enabled) throw Error("Enable UseGPT before starting remote reads.");
    const shutdown = await listenLibrary(environment, host, port, instance);
    try { await writeJsonAtomic(path, { instance, pid: process.pid, host, port }); } catch (error) { await shutdown(); throw error; }
    return shutdown;
  });
  try {
    if (process.send && process.connected) process.send({ ready: true }, () => { if (process.connected) process.disconnect(); });
    else process.stderr.write(`UseGPT library listening on ${host}:${port}/mcp\n`);
    while (!signal.aborted && !await readJsonFile(stopFile)) await delay(250);
  } finally {
    await close();
    await withFileLock(path, async () => {
      const saved = await libraryRuntime(paths.home);
      if (saved?.instance === instance) await rm(path, { force: true });
      await rm(stopFile, { force: true });
    });
  }
}

export async function startLibrary(environment: NodeJS.ProcessEnv) {
  const home = resolveArkSpacePaths(environment).home;
  if (await libraryRuntime(home)) { await verifyLibrary(home); return; }
  const child = fork(new URL("../cli/main.js", import.meta.url), ["mcp", "serve", "--transport", "http"], { detached: true, env: environment, execArgv: [], stdio: ["ignore", "ignore", "ignore", "ipc"] });
  try {
    await Promise.race([once(child, "message"), once(child, "exit").then(() => { throw Error("Setup: Library startup failed. Check the listen address, port and UseGPT configuration."); }), delay(10000, undefined, { ref: false }).then(() => { throw Error("Setup: Library startup timed out."); })]);
  } catch (error) { child.kill(); throw error; }
  finally { child.unref(); }
}
export async function stopLibrary(home: string) {
  const runtime = await libraryRuntime(home); if (!runtime) return;
  await writeJsonAtomic(join(home, `usegpt-stop-${runtime.instance}.json`), true);
  for (let n = 0; n < 50; n++) { if ((await libraryRuntime(home))?.instance !== runtime.instance) return; await delay(100); }
  throw Error("Setup: Library service is still stopping.");
}
