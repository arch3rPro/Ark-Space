import type { ArkSpaceConfig } from "../config/schema.js";
import { SearxngProvider } from "../providers/searxng.js";
import { correctionFor } from "../errors/provider-error.js";
import type { FailureEnvelope, SuccessEnvelope, WebSearchInput } from "../protocol/types.js";
import { PROTOCOL_VERSION } from "../protocol/types.js";
import type { SearchProviderRegistry } from "../providers/registry.js";
import { executeWithProviders } from "./provider-execution.js";

export interface WebSearchContext {
  config: ArkSpaceConfig;
  statePath: string;
  providers: SearchProviderRegistry;
  environment?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
}

export async function executeWebSearch(
  input: WebSearchInput,
  context: WebSearchContext,
): Promise<SuccessEnvelope | FailureEnvelope<"web.search">> {
  if (input.options?.searxng && input.provider !== "searxng") {
    return {
      protocolVersion: PROTOCOL_VERSION, ok: false, capability: "web.search", attempts: [], warnings: [],
      error: { kind: "invalid-request", message: "SearXNG options require provider searxng.", retryable: false },
    };
  }
  const providerIds = input.provider ? [input.provider] : context.config.providerOrder.filter(id => {
    const adapter = context.providers.get(id);
    return id !== "local" && adapter && (id === "searxng") === (adapter instanceof SearxngProvider);
  });
  const result = await executeWithProviders({
    providerIds,
    ...(!input.provider && { automaticWebRead: "web.search" }),
    timeoutMs: input.timeoutMs,
    context,
    invoke: (providerId, apiKey, baseUrl, signal, timeoutMs) => {
      const provider = context.providers.get(providerId);
      if (provider instanceof SearxngProvider) return undefined;
      return provider?.search({ input: { ...input, timeoutMs }, apiKey, baseUrl, signal });
    },
    invokeKeyless: (providerId, baseUrl, signal, allowRanges, timeoutMs) => {
      const provider = context.providers.get(providerId);
      if (!(provider instanceof SearxngProvider)) return undefined;
      return provider.search({ input: { ...input, timeoutMs }, baseUrl, signal, allowRanges });
    },
  });

  if (result.ok) {
    return {
      protocolVersion: PROTOCOL_VERSION,
      ok: true,
      capability: "web.search",
      provider: result.provider,
      data: result.data,
      attempts: result.attempts,
      warnings: [],
    };
  }

  const correction = correctionFor(result.error.kind);
  return {
    protocolVersion: PROTOCOL_VERSION,
    ok: false,
    capability: "web.search",
    error: {
      kind: result.error.kind,
      message: result.error.message,
      retryable: result.error.retryable,
      ...(correction ? { correction } : {}),
    },
    attempts: result.attempts,
    warnings: [],
  };
}
