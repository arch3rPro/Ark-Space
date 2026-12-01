import { checkTunnelPolling } from "./tunnel-health.js";
import { tunnelClientStatus, TunnelClientError } from "./tunnel-client.js";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { loadCredentialEnvironment, validateCredentialValue } from "../config/credentials.js";
import { resolveArkSpacePaths } from "../config/paths.js";
import { UseGptConfigSchema } from "../config/schema.js";
import { loadConfig } from "../config/store.js";
import { daemonStatus, defaultDaemonDataDir } from "./daemon.js";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export async function configuredUseGptDataDir(environment: NodeJS.ProcessEnv = process.env): Promise<string> {
  return (await loadConfig(resolveArkSpacePaths(environment).config)).connections?.usegpt?.dataDir ?? defaultDaemonDataDir();
}

export async function diagnoseUseGpt(environment: NodeJS.ProcessEnv = process.env, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const paths = resolveArkSpacePaths(environment);
  let configured = false;
  let dataDir = defaultDaemonDataDir();
  const issues: string[] = [];
  try {
    const parsed = UseGptConfigSchema.safeParse((await loadConfig(paths.config)).connections?.usegpt);
    if (parsed.success && parsed.data.dataDir) dataDir = parsed.data.dataDir;
    const effective = await loadCredentialEnvironment(paths.credentials, environment);
    configured = Boolean(parsed.success && parsed.data.enabled && parsed.data.tunnelId && parsed.data.apiKeyRef === "env:CONTROL_PLANE_API_KEY" && validateCredentialValue(effective.CONTROL_PLANE_API_KEY ?? ""));
    if (!configured) issues.push("configuration_incomplete");
  } catch { issues.push("configuration_unreadable"); }
  let daemonRunning = false;
  try { daemonRunning = (await daemonStatus(dataDir)).running; }
  catch { issues.push("hub_unavailable"); }
  let tunnelRunning = false;
  try {
    const state: unknown = JSON.parse(await readFile(join(dataDir, ".tunnel", "tunnel.json"), "utf8"));
    if (typeof state === "object" && state !== null && "pid" in state && typeof state.pid === "number" && Number.isSafeInteger(state.pid) && state.pid > 1) {
      process.kill(state.pid, 0); tunnelRunning = true;
    }
  } catch { /* Missing state or an exited process means the local Tunnel is stopped. */ }
  if (!daemonRunning) issues.push("hub_stopped");
  if (!tunnelRunning) issues.push("tunnel_stopped");
  const client = await tunnelClientStatus(environment);
  signal?.throwIfAborted();
  return { ok: configured && daemonRunning && tunnelRunning, client, configured, configFile: paths.config, dataDir, daemonRunning, tunnelRunning, issues,
    next: configured ? "arks setup usegpt --start" : "arks setup usegpt", evidence: "Local configuration and processes only; verify ChatGPT connectivity by publishing a test artifact." };
}

export async function diagnoseUseGptConnection(environment: NodeJS.ProcessEnv = process.env, signal?: AbortSignal) {
  const local = await diagnoseUseGpt(environment, signal);
  const polling = local.tunnelRunning ? await checkTunnelPolling(local.dataDir, environment, signal) : null;
  const issues = [...local.issues];
  if (polling && polling.status !== "contacted") issues.push(`poll_${polling.status}`);
  return { ...local, polling, issues, ok: issues.length === 0,
    next: polling && polling.status !== "contacted" ? "Check Tunnel connectivity to OpenAI and retry diagnosis." : local.next,
    evidence: "Local services and the Tunnel client's observed contact with OpenAI. Saving from ChatGPT requires a successful App call." };
}

export class UseGptServiceInterrupted extends Error {
  constructor(readonly reason: "cancelled" | "timeout", readonly outcomeUnknown: boolean) {
    super(`UseGPT service command ${reason}; inspect local service status before retrying.`);
    this.name = "UseGptServiceInterrupted";
  }
}

/** Bound only the owned CLI child; interruption cannot roll back a daemon/tunnel side effect. */
async function runServiceCommand(service: "daemon" | "tunnel", action: "start" | "stop", environment: NodeJS.ProcessEnv, signal?: AbortSignal) {
  if (signal?.aborted) throw new UseGptServiceInterrupted("cancelled", false);
  const before = await diagnoseUseGpt(environment, signal);
  if (signal?.aborted) throw new UseGptServiceInterrupted("cancelled", false);
  if (action === "start" && !before.configured) throw new Error("UseGPT configuration is incomplete. Run arks setup usegpt first.");
  const entry = process.argv[1];
  if (!entry) throw new Error("Cannot locate the arks entry point.");
  await new Promise<void>((done, reject) => {
    const child = spawn(process.execPath, [resolve(entry), "usegpt", service, action, "--data-dir", before.dataDir], { stdio: ["ignore", "pipe", "pipe"], env: environment, shell: false });
    let output = "";
    child.stdout?.on("data", (chunk: Buffer) => { if (output.length < 16_384) output += chunk.toString("utf8").slice(0, 16_384 - output.length); });
    child.stderr?.resume();
    let settled = false;
    let interruption: UseGptServiceInterrupted | undefined;
    let cleanup: ReturnType<typeof setTimeout> | undefined;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer); clearTimeout(cleanup);
      signal?.removeEventListener("abort", abort);
      if (error) reject(error); else done();
    };
    const interrupt = (reason: "cancelled" | "timeout") => {
      if (settled || interruption) return;
      interruption = new UseGptServiceInterrupted(reason, true);
      child.kill("SIGTERM");
      if (!settled) cleanup = setTimeout(() => { child.kill("SIGKILL"); finish(interruption); }, 1000);
    };
    const abort = () => interrupt("cancelled");
    const timer = setTimeout(() => interrupt("timeout"), 15_000);
    child.once("error", () => finish(interruption ?? new Error(`UseGPT ${service} could not ${action}.`)));
    child.once("close", code => {
      let failure: Error | undefined;
      if (code !== 0) {
        failure = new Error(`UseGPT ${service} could not ${action}.`);
        try {
          const parsed = JSON.parse(output) as { error?: { code?: string } };
          const messages: Record<string, string> = {
            client_missing: "Tunnel client is missing. Run arks setup usegpt to install it.",
            client_invalid: "USEGPT_TUNNEL_CLIENT must name an existing executable using an absolute path.",
            client_spawn_failed: "Tunnel client could not execute. Check platform and executable permissions.",
            client_exited: "Tunnel client exited during startup. Inspect the protected tunnel.log for connection or authentication errors.",
            startup_timeout: "Tunnel startup timed out. Check local status and the protected tunnel.log before retrying.",
            configuration_or_start_failed: "Check UseGPT configuration and local directory permissions.",
          };
          const key = parsed.error?.code;
          if (key && Object.hasOwn(messages, key)) failure = new TunnelClientError(key, messages[key]!);
        } catch { /* Never surface raw child output. */ }
      }
      finish(interruption ?? failure);
    });
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
  });
  return diagnoseUseGpt(environment, signal);
}

/** Starts only the selected service; opening setup never starts network activity. */
export async function startUseGptService(service: "daemon" | "tunnel", environment: NodeJS.ProcessEnv = process.env, signal?: AbortSignal) {
  return runServiceCommand(service, "start", environment, signal);
}

export async function stopUseGptService(service: "daemon" | "tunnel", environment: NodeJS.ProcessEnv = process.env, signal?: AbortSignal) {
  return runServiceCommand(service, "stop", environment, signal);
}

export async function startUseGptServices(environment: NodeJS.ProcessEnv = process.env, signal?: AbortSignal) {
  const before = await diagnoseUseGpt(environment, signal);
  if (!before.configured) throw new Error("UseGPT configuration is incomplete. Run arks setup usegpt first.");
  for (const service of ["daemon", "tunnel"] as const) await startUseGptService(service, environment, signal);
  return diagnoseUseGpt(environment, signal);
}

export async function stopUseGptServices(environment: NodeJS.ProcessEnv = process.env, signal?: AbortSignal) {
  for (const service of ["tunnel", "daemon"] as const) await stopUseGptService(service, environment, signal);
  return diagnoseUseGpt(environment, signal);
}
