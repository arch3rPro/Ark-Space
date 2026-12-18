import { getSearxngConfig } from "../config/schema.js";
import { ProviderError } from "../errors/provider-error.js";
import { withFileLock, writeJsonAtomic } from "../io/json-store.js";
import { inspectCredentialPool, loadState } from "../key-pool/key-pool.js";
import type { ProviderId } from "../protocol/types.js";
import { searxngInstanceIdFor } from "../providers/searxng-pool.js";
import type { ArkSpaceState } from "../state/schema.js";
import type { ProviderExecutionContext } from "./provider-execution.js";

export type AutomaticWebRead = "web.search" | "web.fetch";

/** Reserve only the start. Each real attempt still obtains its own key or instance lease. */
export async function planWebRead<Provider extends ProviderId>(
  capability: AutomaticWebRead,
  providerIds: Provider[],
  context: ProviderExecutionContext,
  signal: AbortSignal,
): Promise<Provider[]> {
  const { config, statePath } = context;
  const rotate = config.webProviderStrategy === "round-robin";
  const environment = context.environment ?? process.env;

  async function plan() {
    const state = await loadState(statePath);
    signal.throwIfAborted();
    const now = Date.now();
    const order = rotate ? [...new Set(providerIds)] : providerIds;
    const previous = rotate && state.lastWebProvider?.[capability];
    const start = previous ? order.findIndex(id => id === previous) + 1 : 0;
    const eligible: Provider[] = [];
    let unavailable: ProviderError | undefined;
    let missing: ProviderError | undefined;
    for (const id of [...order.slice(start), ...order.slice(0, start)]) {
      const entry = id === "searxng" ? getSearxngConfig(config, environment) : config.providers[id];
      if (!entry?.enabled) continue;
      let error: ProviderError | undefined;
      try {
        if ("instances" in entry) {
          const { instances } = entry;
          if (instances.length > 1 && instances.every(instance =>
            (state.searxng?.instances[searxngInstanceIdFor(instance.baseUrl)]?.cooldownUntil ?? 0) > now)) {
            error = new ProviderError("All configured SearXNG instances are cooling down.", { kind: "rate-limit" });
          }
        } else {
          const pool = inspectCredentialPool(id, entry, environment, state.providers[id], now);
          if ("error" in pool) {
            if (pool.missing) {
              missing ??= pool.error;
              continue;
            }
            error = pool.error;
          }
        }
      } catch (cause) {
        // Do not let malformed later credentials prevent an earlier first success.
        if (eligible.length === 0) throw cause;
        break;
      }
      if (!error) {
        eligible.push(id);
        continue;
      }
      if (error.kind !== "config" && !entry.fallbackOn.includes(error.kind)) {
        if (!eligible.length) throw error;
        break;
      }
      if (!unavailable || unavailable.kind === "config" ||
        (error.retryAfterMs ?? Infinity) < (unavailable.retryAfterMs ?? Infinity)) unavailable = error;
    }
    const first = eligible[0];
    const failure = unavailable ?? missing;
    if (!first && failure) throw failure;
    if (rotate && first) {
      reserveStart(state, capability, first);
      signal.throwIfAborted();
      await writeJsonAtomic(statePath, state);
    }
    return eligible;
  }

  return rotate ? withFileLock(statePath, plan, { signal }) : plan();
}

function reserveStart(state: ArkSpaceState, capability: AutomaticWebRead, first: ProviderId): void {
  const cursor = (state.lastWebProvider ??= {});
  if (first === "local" || (first === "searxng" && capability === "web.fetch")) {
    throw new ProviderError("Unsupported automatic Web provider.", { kind: "config" });
  }
  if (first === "searxng") cursor["web.search"] = first;
  else cursor[capability] = first;
}
