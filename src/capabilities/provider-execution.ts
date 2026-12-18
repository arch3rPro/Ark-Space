import type { ArkSpaceConfig } from "../config/schema.js";
import { getProviderConfig, getSearxngConfig } from "../config/schema.js";
import { planWebRead, type AutomaticWebRead } from "./web-routing.js";
import { awaitWithAbort } from "./abortable.js";
import { ProviderError } from "../errors/provider-error.js";
import { recordKeyResult, selectCredential } from "../key-pool/key-pool.js";
import { recordInstanceResult, selectSearxngInstance } from "../providers/searxng-pool.js";
import type { AttemptEvidence, FailureKind, ProviderId } from "../protocol/types.js";

export interface ProviderExecutionContext {
  config: ArkSpaceConfig;
  statePath: string;
  environment?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
}

export type ProviderExecutionResult<Data, Provider extends ProviderId = ProviderId> =
  | { ok: true; provider: Provider; data: Data; attempts: AttemptEvidence[] }
  | { ok: false; error: ProviderError; attempts: AttemptEvidence[] };

export async function executeWithProviders<Data, Provider extends ProviderId>(options: {
  providerIds: Provider[];
  automaticWebRead?: AutomaticWebRead;
  timeoutMs: number;
  context: ProviderExecutionContext;
  invoke: (provider: Provider, apiKey: string, baseUrl: string, signal: AbortSignal, timeoutMs: number) => Promise<Data> | undefined;
  invokeKeyless?: (provider: "searxng", baseUrl: string, signal: AbortSignal, allowRanges: readonly string[], timeoutMs: number) => Promise<Data> | undefined;
}): Promise<ProviderExecutionResult<Data, Provider>> {
  const attempts: AttemptEvidence[] = [];
  const deadline = Date.now() + options.timeoutMs;
  const timeoutSignal = AbortSignal.timeout(options.timeoutMs);
  const operationSignal = options.context.signal
    ? AbortSignal.any([timeoutSignal, options.context.signal])
    : timeoutSignal;
  let lastError = new ProviderError("No configured provider can execute this capability.", { kind: "config" });
  const expired = () => operationSignal.aborted || Date.now() >= deadline;
  const interrupted = () => new ProviderError(
    options.context.signal?.aborted ? "Provider operation was cancelled." : "Provider operation timed out.",
    { kind: "transient", safeToRetry: false },
  );
  const readInterruption = () => expired()
    ? interrupted()
    : new ProviderError("Provider attempt timed out.", { kind: "network" });
  const cancelled = () => ({ ok: false as const, error: interrupted(), attempts });

  let providerIds = options.providerIds;
  if (options.automaticWebRead && !expired()) {
    try {
      providerIds = await awaitWithAbort(
        planWebRead(options.automaticWebRead, providerIds, options.context, operationSignal), operationSignal,
      );
    } catch (error) {
      if (expired()) return cancelled();
      return { ok: false, error: normalizeProviderError(error), attempts };
    }
  }

  providers: for (const [position, providerId] of providerIds.entries()) {
    if (expired()) return cancelled();
    const providerConfig = getProviderConfig(options.context.config, providerId, options.context.environment ?? process.env);
    if (!providerConfig?.enabled) continue;
    const alternatives = options.automaticWebRead && providerConfig.fallbackOn.includes("network")
      ? providerIds.length - position - 1 : 0;
    const startedAt = Date.now();
    const providerDeadline = alternatives
      ? startedAt + Math.max(1, Math.floor((deadline - startedAt) / (1 + alternatives)))
      : deadline;

    // Only this known Provider is keyless; an empty keyRefs list is not authorization.
    if (providerId === "searxng") {
      if (!options.invokeKeyless) {
        lastError = new ProviderError("SearXNG does not implement this capability.", { kind: "config" });
        if (providerIds.length === 1) break;
        continue;
      }
      const config = getSearxngConfig(options.context.config, options.context.environment ?? process.env)!;
      const excluded = new Set<string>();
      for (let index = 0; index < config.instances.length; index++) {
        let instance;
        try {
          instance = await awaitWithAbort(selectSearxngInstance(options.context.statePath, config, excluded, Date.now(), operationSignal), operationSignal);
        } catch {
          lastError = new ProviderError("SearXNG instance selection failed or was interrupted.", { kind: operationSignal.aborted ? "transient" : "config", safeToRetry: false });
          return { ok: false, error: lastError, attempts };
        }
        if (!instance) {
          if (!excluded.size) lastError = new ProviderError("All configured SearXNG instances are cooling down.", { kind: "rate-limit" });
          break;
        }
        excluded.add(instance.instanceId);
        if (expired()) return cancelled();
        const remaining = providerDeadline - Date.now();
        if (remaining <= 0) {
          lastError = new ProviderError("SearXNG attempt timed out.", { kind: "network" });
          break;
        }
        // Reserve an equal share for each still-untried instance, including sub-second shares.
        const budget = Math.max(1, Math.floor(remaining / instance.eligibleCount));
        const attemptSignal = AbortSignal.any([operationSignal, AbortSignal.timeout(budget)]);
        try {
          const operation = options.invokeKeyless("searxng", instance.baseUrl, attemptSignal, instance.allowRanges, budget);
          if (!operation) throw new ProviderError("SearXNG does not implement this capability.", { kind: "config" });
          const data = await awaitWithAbort(operation, attemptSignal);
          if (operationSignal.aborted) throw new ProviderError("SearXNG operation was cancelled or timed out.", { kind: "transient", safeToRetry: false });
          await awaitWithAbort(recordInstanceResult(options.context.statePath, config, instance.instanceId, { ok: true }, Date.now(), operationSignal), operationSignal);
          attempts.push({ provider: providerId, instanceId: instance.instanceId, ok: true });
          return { ok: true, provider: providerId, data, attempts };
        } catch (error) {
          lastError = operationSignal.aborted
            ? new ProviderError("SearXNG operation was cancelled or timed out.", { kind: "transient", safeToRetry: false })
            : attemptSignal.aborted
              ? new ProviderError("SearXNG instance timed out.", { kind: "network" })
              : normalizeProviderError(error);
          attempts.push({ provider: providerId, instanceId: instance.instanceId, ok: false, errorKind: lastError.kind, retryable: lastError.retryable,
            ...(lastError.safeToRetry ? {} : { safeToRetry: false }),
            ...(lastError.status === undefined ? {} : { status: lastError.status }) });
          if (operationSignal.aborted) return { ok: false, error: lastError, attempts };
          try {
            await awaitWithAbort(recordInstanceResult(options.context.statePath, config, instance.instanceId, { ok: false, kind: lastError.kind }, Date.now(), operationSignal), operationSignal);
          } catch {
            return { ok: false, error: new ProviderError("SearXNG health recording failed or was interrupted.", { kind: operationSignal.aborted ? "transient" : "config", safeToRetry: false }), attempts };
          }
          // Network authority/configuration failures are never an authorization to try elsewhere.
          if (!lastError.safeToRetry || lastError.kind === "config" || !config.fallbackOn.includes(lastError.kind)) {
            return { ok: false, error: lastError, attempts };
          }
        }
      }
      if (providerIds.length === 1 || !config.fallbackOn.includes(lastError.kind)) return { ok: false, error: lastError, attempts };
      continue;
    }

    const maximumKeyAttempts = Math.max(1, providerConfig.keyRefs.length);
    for (let keyAttempt = 0; keyAttempt < maximumKeyAttempts; keyAttempt += 1) {
      if (expired()) return cancelled();
      let credential;
      try {
        credential = await awaitWithAbort(selectCredential(
          options.context.statePath,
          providerId,
          providerConfig,
          options.context.environment ?? process.env,
          Date.now(),
          operationSignal,
        ), operationSignal);
      } catch (error) {
        if (expired()) return cancelled();
        const selectionError = normalizeProviderError(error);
        if (!selectionError.safeToRetry) return { ok: false, error: selectionError, attempts };
        // Unconfigured alternatives must not hide an earlier classified failure.
        if (selectionError.kind === "config" && lastError.kind !== "config") continue providers;
        lastError = selectionError;
        break;
      }

      // Selection may settle during the abort grace period, before any provider ran.
      if (expired()) return cancelled();
      const budget = providerDeadline - Date.now();
      if (budget <= 0) {
        lastError = new ProviderError("Provider attempt timed out.", { kind: "network" });
        break;
      }
      const attemptSignal = alternatives
        ? AbortSignal.any([operationSignal, AbortSignal.timeout(budget)])
        : operationSignal;
      const readAbort = options.automaticWebRead ? readInterruption : undefined;
      try {
        const operation = options.invoke(
          providerId,
          credential.value,
          providerConfig.baseUrl,
          attemptSignal,
          options.automaticWebRead ? budget : options.timeoutMs,
        );
        if (!operation) {
          lastError = new ProviderError(`Provider ${providerId} does not implement this capability.`, { kind: "config" });
          break;
        }
        // A provider may pass the signal through to its transport without actually
        // stopping its work. Do not let such a promise hold the invocation open;
        // resource-aware providers still report their own cleanup evidence when
        // they can confirm it.
        const data = await awaitWithAbort(operation, attemptSignal, readAbort);
        if (readAbort && (attemptSignal.aborted || Date.now() >= providerDeadline)) throw readAbort();
        await recordKeyResult(options.context.statePath, providerId, credential.keyId, providerConfig, { ok: true });
        attempts.push({ provider: providerId, keyId: credential.keyId, ok: true });
        return { ok: true, provider: providerId, data, attempts };
      } catch (error) {
        const failure = normalizeProviderError(error);
        const providerError = readAbort && attemptSignal.aborted && failure.safeToRetry ? readAbort() : failure;
        lastError = providerError;
        await recordKeyResult(options.context.statePath, providerId, credential.keyId, providerConfig, {
          ok: false,
          kind: providerError.kind,
          ...(providerError.retryAfterMs === undefined ? {} : { retryAfterMs: providerError.retryAfterMs }),
        });
        attempts.push({
          provider: providerId,
          keyId: credential.keyId,
          ok: false,
          errorKind: providerError.kind,
          retryable: providerError.retryable,
          ...(providerError.safeToRetry ? {} : { safeToRetry: false }),
          ...(providerError.status === undefined ? {} : { status: providerError.status }),
          ...(providerError.cleanup === undefined ? {} : { cleanup: providerError.cleanup }),
          ...(providerError.submission === undefined ? {} : { submission: providerError.submission }),
          ...(providerError.remoteJob === undefined ? {} : { remoteJob: providerError.remoteJob }),
        });
        if (operationSignal.aborted || !providerError.safeToRetry) {
          return { ok: false, error: providerError, attempts };
        }
        if (shouldTryAnotherKey(providerError.kind)) continue;
        break;
      }
    }

    if (providerIds.length === 1) break;
    if (lastError.kind === "config") continue;
    if (!providerConfig.fallbackOn.includes(lastError.kind)) break;
  }

  return { ok: false, error: lastError, attempts };
}

function shouldTryAnotherKey(kind: FailureKind): boolean {
  return kind === "auth" || kind === "rate-limit" || kind === "quota";
}

export function normalizeProviderError(error: unknown): ProviderError {
  if (error instanceof ProviderError) return error;
  return new ProviderError("Unexpected provider failure.", { kind: "unknown", cause: error });
}
