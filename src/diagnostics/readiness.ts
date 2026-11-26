import type { SetupProviderSnapshot } from "../config/manage.js";
import { getSetupSnapshot } from "../config/manage.js";
import type { ArkSpacePaths } from "../config/paths.js";
import { loadConfig } from "../config/store.js";
import { getConnections, type ConnectionId, type ConnectionSnapshot } from "./services.js";

export const SETUP_SERVICES = ["exa", "tavily", "firecrawl", "searxng", "weknora", "nitter", "usegpt"] as const;
export type SetupService = typeof SETUP_SERVICES[number];
export type ReadinessStatus = "ready" | "disabled" | "unavailable" | "cooldown" | "incomplete" | "error";
export interface LocalReadiness { configured: boolean; ready: boolean; status: ReadinessStatus }

/** Match the runtime's available, enabled, non-cooling selection without making a request. */
export function providerReadiness(provider: SetupProviderSnapshot): LocalReadiness & { available: number; eligible: number } {
  const available = provider.id === "searxng" ? provider.instances.length : provider.keys.filter(key => key.available).length;
  const eligible = provider.id === "searxng"
    ? provider.instances.filter(instance => instance.status !== "disabled" && instance.status !== "cooldown").length
    : provider.keys.filter(key => key.available && key.status === "enabled").length;
  const cooling = provider.id === "searxng" ? provider.instances.some(instance => instance.status === "cooldown")
    : provider.keys.some(key => key.available && (key.status === "cooldown" || key.status === "exhausted"));
  const ready = provider.enabled && eligible > 0;
  const configured = available > 0;
  return { configured, ready, available, eligible, status: !provider.enabled ? "disabled" : ready ? "ready" : cooling ? "cooldown" : configured ? "unavailable" : "incomplete" };
}

export function connectionReadiness(id: ConnectionId, connections: ConnectionSnapshot): LocalReadiness {
  if (connections.errors.includes(id)) return { configured: false, ready: false, status: "error" };
  if (id === "usegpt") {
    const value = connections.usegpt;
    const configured = value?.configured ?? false;
    const ready = configured && Boolean(value?.daemonRunning && value.tunnelRunning);
    return { configured, ready, status: ready ? "ready" : configured ? "unavailable" : "incomplete" };
  }
  const configured = connections[id]?.available ?? false;
  return { configured, ready: configured, status: configured ? "ready" : "incomplete" };
}

export interface ReadinessCheck extends Partial<LocalReadiness> {
  name: string; ok: boolean; detail: string; evidence: "local";
  eligible?: number;
}

/** Local diagnostics only; errors are fixed strings and never serialize raw exceptions. */
export async function inspectReadiness(paths: ArkSpacePaths, environment: NodeJS.ProcessEnv, service?: SetupService): Promise<{ ok: boolean; checks: ReadinessCheck[] }> {
  const checks: ReadinessCheck[] = [];
  try {
    await loadConfig(paths.config);
    checks.push({ name: "config", ok: true, detail: paths.config, evidence: "local" });
  } catch {
    return { ok: false, checks: [{ name: "config", ok: false, detail: "Configuration is missing or invalid; run arks setup in a trusted terminal.", evidence: "local", status: "error" }] };
  }
  const [providers, connections] = await Promise.allSettled([getSetupSnapshot(paths, environment), getConnections(paths, environment)]);
  for (const id of service ? [service] : SETUP_SERVICES) {
    if (id === "weknora" || id === "nitter" || id === "usegpt") {
      const local = connections.status === "fulfilled" ? connectionReadiness(id, connections.value) : { configured: false, ready: false, status: "error" as const };
      const detail = local.status === "error" ? "Connection configuration is invalid; inspect its setup page and external environment."
        : id === "usegpt" ? `${local.configured ? "configured" : "configuration incomplete"}; Hub ${connections.status === "fulfilled" && connections.value.usegpt?.daemonRunning ? "running" : "stopped"}; Tunnel ${connections.status === "fulfilled" && connections.value.usegpt?.tunnelRunning ? "running" : "stopped"} (local processes only)`
        : local.configured ? "Connection configured (not probed)." : "Connection incomplete; configure the address and credential.";
      checks.push({ name: `connection:${id}`, ...local, ok: local.ready, detail, evidence: "local" });
    } else {
      const provider = providers.status === "fulfilled" ? providers.value.providers.find(item => item.id === id) : undefined;
      if (!provider) checks.push({ name: `provider:${id}`, ok: false, detail: "Provider configuration or state is unreadable.", evidence: "local", status: "error", configured: false, ready: false });
      else {
        const local = providerReadiness(provider);
        checks.push({ name: `provider:${id}`, configured: local.configured, ready: local.ready, status: local.status, eligible: local.eligible, ok: local.ready, evidence: "local",
          detail: id === "searxng" ? `${provider.instances.length} keyless instances configured (not probed)` : `${local.available}/${provider.keys.length} referenced keys available; ${local.eligible} eligible (not probed)` });
      }
    }
  }
  return { ok: checks.some(check => check.name !== "config" && check.ok), checks };
}
