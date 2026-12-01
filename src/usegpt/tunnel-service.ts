#!/usr/bin/env node
import { mkdir, writeFile, readFile, unlink } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { Transform } from "node:stream";
import { StringDecoder } from "node:string_decoder";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import { resolveArkSpacePaths } from "../config/paths.js";
import { loadUseGptHubConfig } from "./secure-config.js";
import { findTunnelClient, TunnelClientError } from "./tunnel-client.js";

const root = resolve(fileURLToPath(new URL("../../", import.meta.url)));
const background = process.argv.includes("--background");
const hasParent = Boolean(process.send);
function report(result: object) {
  if (process.send && process.connected) { process.send(result, () => { if (process.connected) process.disconnect(); }); }
  else process.stderr.write(`${JSON.stringify(result)}\n`);
}
try {
  const config = await loadUseGptHubConfig(resolveArkSpacePaths(process.env), process.env);
  const position = process.argv.indexOf("--data-dir");
  const dataDir = position >= 0 ? resolve(process.argv[position + 1]!) : config.dataDir;
  const client = await findTunnelClient(process.env);
  const tunnelDir = join(dataDir, ".tunnel");
  const statePath = join(tunnelDir, "tunnel.json");
  const logPath = join(tunnelDir, "tunnel.log");
  await mkdir(tunnelDir, { recursive: true, mode: 0o700 });
  const log = background ? createWriteStream(logPath, { flags: "a", mode: 0o600 }) : undefined;
  // Keep enough un-emitted text to redact keys split across stream chunks.
  const redactor = () => {
    const decoder = new StringDecoder("utf8"); let pending = "";
    const mask = (value: string) => value.replaceAll(config.apiKey, "*".repeat(config.apiKey.length));
    return new Transform({
      transform(chunk: Buffer, _encoding, done) {
        pending = mask(pending + decoder.write(chunk));
        const count = Math.max(0, pending.length - config.apiKey.length + 1);
        this.push(pending.slice(0, count)); pending = pending.slice(count); done();
      },
      flush(done) { this.push(mask(pending + decoder.end())); done(); },
    });
  };
  const child = spawn(client, [
    "run", "--mcp.command", `${JSON.stringify(process.execPath)} ${JSON.stringify(resolve(root, "dist/cli/main.js"))} mcp serve --chatgpt`,
    "--log.level=info", "--log.format=struct-text",
  ], {
    env: {
      ...process.env,
      // Finish idle polls before network paths that close idle connections after 30 seconds.
      CONTROL_PLANE_POLL_TIMEOUT: process.env.CONTROL_PLANE_POLL_TIMEOUT ?? "10s",
      CONTROL_PLANE_TUNNEL_ID: config.tunnelId,
      CONTROL_PLANE_API_KEY: config.apiKey,
    },
    detached: background, stdio: background ? ["ignore", "pipe", "pipe"] : "inherit",
  });
  if (log) {
    child.stdout!.pipe(redactor()).pipe(log, { end: false });
    child.stderr!.pipe(redactor()).pipe(log, { end: false });
    log.on("error", () => child.kill("SIGTERM"));
    child.once("close", () => log.end());
  }
  if (background) {
    let committed = false;
    const abandon = () => { if (!committed) child.kill("SIGTERM"); };
    process.once("disconnect", abandon);
    process.once("SIGTERM", abandon);
    await new Promise<void>((done, reject) => {
      const timer = setTimeout(done, 500);
      child.once("error", () => { clearTimeout(timer); reject(new TunnelClientError("client_spawn_failed", "Tunnel client could not execute. Check its platform and executable permissions.")); });
      child.once("exit", () => { clearTimeout(timer); reject(new TunnelClientError("client_exited", "Tunnel client exited during startup. Inspect the protected tunnel.log for connection or authentication errors.")); });
    });
    if (child.exitCode !== null || child.signalCode !== null || (hasParent && !process.connected)) {
      child.kill("SIGTERM");
      throw new TunnelClientError("client_exited", "Tunnel client exited or startup was interrupted. Check local status and the protected tunnel.log.");
    }
    const state = { pid: child.pid, startedAt: new Date().toISOString(), dataDir, logPath };
    try { await writeFile(statePath, `${JSON.stringify(state)}\n`, { mode: 0o600 }); }
    catch { child.kill("SIGTERM"); throw new Error("state_write_failed"); }
    committed = true;
    process.removeListener("disconnect", abandon);
    process.removeListener("SIGTERM", abandon);
    child.once("exit", async () => {
      try {
        const saved = JSON.parse(await readFile(statePath, "utf8")) as { pid?: number };
        if (saved.pid === child.pid) await unlink(statePath);
      } catch { /* State may already have been replaced or removed. */ }
    });
    report({ ok: true, running: true, ...state, evidence: "Local process only; ChatGPT connectivity is not verified." });
  } else {
    child.once("error", () => { report({ ok: false, error: { code: "client_spawn_failed", message: "Tunnel client could not execute." } }); process.exitCode = 1; });
    const stop = () => child.kill("SIGTERM");
    process.once("SIGINT", stop); process.once("SIGTERM", stop);
    child.once("exit", code => { process.removeListener("SIGINT", stop); process.removeListener("SIGTERM", stop); process.exitCode = code ?? 1; });
  }
} catch (error) {
  report({ ok: false, running: false, error: { code: error instanceof TunnelClientError ? error.code : "configuration_or_start_failed", message: error instanceof TunnelClientError ? error.message : "Check UseGPT configuration and local directory permissions with arks setup usegpt." } });
  process.exitCode = 1;
}
