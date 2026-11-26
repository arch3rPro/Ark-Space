/** Pure setup guidance from the same local snapshots used by the workbench. */
import type { State } from "./controller.js";
import { CONTEXT, contextDefinition, providerForContext } from "./contexts.js";
import { providerReadiness } from "../diagnostics/readiness.js";

export function shouldOfferGoals(state: State): boolean {
  if (state.loading || !state.snapshot || state.snapshot.providers.length !== 4 || state.connectionErrors?.length) return false;
  const existingProvider = state.snapshot.providers.some(provider => provider.instances.length > 0 || provider.keys.some(key =>
    key.hasLocal || key.source !== "missing" || key.reference !== `env:${provider.id.toUpperCase()}_API_KEY`));
  return !existingProvider && !state.weknora?.baseUrl && !state.weknora?.hasLocal && !state.nitter?.baseUrl && !state.nitter?.hasLocal
    && !state.usegpt?.tunnelId && !state.usegpt?.dataDir && !state.usegpt?.savedKey
    && (!state.usegpt || state.usegpt.keySource === "missing");
}

export function serviceGuidance(state: State): { capabilities: string | null; next: string } | null {
  const context = contextDefinition(state.context);
  if (!context?.capabilities) return null;
  const id = providerForContext(state.context);
  if (id) {
    const provider = state.snapshot?.providers.find(provider => provider.id === id);
    if (!provider) return null;
    const local = providerReadiness(provider);
    const next = !local.configured ? id === "searxng" ? "nextInstance" : "nextKey" : !provider.enabled ? "nextProviderEnable"
      : !local.ready ? "nextProviderHealth" : !provider.automaticPosition ? "nextProviderOrder" : "nextProviderReady";
    return { capabilities: context.capabilities, next };
  }
  if (state.context === CONTEXT.weknora || state.context === CONTEXT.nitter) {
    const connectionId = state.context === CONTEXT.weknora ? "weknora" : "nitter";
    if (state.connectionErrors?.includes(connectionId)) return { capabilities: context.capabilities, next: "connectionLoadError" };
    const connection = state[connectionId];
    const next = !connection?.baseUrl ? "nextEndpoint" : !connection.available ? "nextConnectionKey"
      : state.connectionVerifications?.[connectionId]?.status === "success" ? connectionId === "nitter" ? "nextNitterVerified" : "nextWeknoraVerified" : "nextConnectionReady";
    return { capabilities: context.capabilities, next };
  }
  const value = state.usegpt;
  const next = state.connectionErrors?.includes("usegpt") ? "connectionLoadError" : !value?.configured ? "nextUsegptConfig"
    : !value.daemonRunning || !value.tunnelRunning ? "nextUsegptStart" : "nextUsegptReady";
  return { capabilities: context.capabilities, next };
}
