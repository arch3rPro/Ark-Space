import { createHash } from "node:crypto";

import { validateCredentialValue } from "../config/credentials.js";
import type { ProviderConfig } from "../config/schema.js";
import { ProviderError } from "../errors/provider-error.js";
import { readJsonFile, withFileLock, writeJsonAtomic } from "../io/json-store.js";
import type { FailureKind, KeyId, ProviderId } from "../protocol/types.js";
import { ArkSpaceStateSchema, emptyState, type ArkSpaceState, type KeyState, type ProviderState } from "../state/schema.js";

export interface CredentialLease {
  keyId: KeyId;
  value: string;
}

export interface KeyPoolResult {
  ok: boolean;
  kind?: FailureKind;
  retryAfterMs?: number;
}

export async function selectCredential(
  statePath: string,
  provider: ProviderId,
  providerConfig: ProviderConfig,
  environment: NodeJS.ProcessEnv = process.env,
  now = Date.now(),
  signal?: AbortSignal,
): Promise<CredentialLease> {
  return withFileLock(statePath, async () => {
    const state = await loadState(statePath);
    signal?.throwIfAborted();
    const providerState = (state.providers[provider] ??= { cursor: 0, keys: {} });
    const selection = inspectCredentialPool(provider, providerConfig, environment, providerState, now);
    if ("error" in selection) throw selection.error;
    const { credential, nextCursor } = selection;
    const keyState = (providerState.keys[credential.keyId] ??= enabledKeyState());
    reviveAfterCooldown(keyState, now);
    providerState.cursor = nextCursor;
    await writeJsonAtomic(statePath, state);
    return credential;
  }, signal ? { signal } : {});
}

/** Inspect a snapshot without reserving a key. Selection rechecks it under the state lock. */
export function inspectCredentialPool(
  provider: ProviderId,
  config: ProviderConfig,
  environment: NodeJS.ProcessEnv,
  state: ProviderState | undefined,
  now: number,
): { credential: CredentialLease; nextCursor: number } | { error: ProviderError; missing?: boolean } {
  let disabled = false;
  let rejected = false;
  let earliest: { kind: "rate-limit" | "quota"; until: number } | undefined;
  // Validate every active override before choosing, preserving the original cursor domain.
  const candidates = config.keyRefs.flatMap(reference => {
    const keyId = keyIdFor(provider, reference);
    const metadata = state?.keys[keyId];
    if (metadata?.status === "disabled" && metadata.lastFailure === "operator-disabled") {
      disabled = true;
      return [];
    }
    const value = resolveEnvironmentReference(reference, environment);
    return value ? [{ keyId, value }] : [];
  });
  for (let offset = 0; offset < candidates.length; offset++) {
    const index = ((state?.cursor ?? 0) + offset) % candidates.length;
    const credential = candidates[index]!;
    const metadata = state?.keys[credential.keyId];
    if (metadata?.status === "disabled") {
      if (metadata.lastFailure === "auth") rejected = true;
      else disabled = true;
      continue;
    }
    if (metadata && isCooling(metadata, now)) {
      const until = metadata.cooldownUntil!;
      const kind = metadata.status === "exhausted" ? "quota" : "rate-limit";
      if (!earliest || until < earliest.until || (until === earliest.until && kind === "rate-limit")) {
        earliest = { kind, until };
      }
      continue;
    }
    return { credential, nextCursor: (index + 1) % candidates.length };
  }

  const prefix = `Provider ${provider} has no usable API key.`;
  if (earliest) {
    const retryAfterMs = earliest.until - now;
    const reason = earliest.kind === "quota" ? "Quota exhausted" : "Rate limited";
    return { error: new ProviderError(`${prefix} ${reason}. Earliest retry in ${retryAfterMs} ms.`, {
      kind: earliest.kind, retryAfterMs,
    }) };
  }
  if (rejected) return { error: new ProviderError(`${prefix} Credentials were rejected.`, { kind: "auth" }) };
  const reason = disabled ? "Disabled keys are unavailable." : "Credential configuration or values are missing.";
  return { error: new ProviderError(`${prefix} ${reason}`, { kind: "config" }), missing: !disabled };
}

function isCooling(state: KeyState, now: number): boolean {
  return (state.status === "cooldown" || state.status === "exhausted") && (state.cooldownUntil ?? 0) > now;
}

export function resolveOwnedCredential(
  provider: ProviderId,
  keyId: KeyId,
  providerConfig: ProviderConfig,
  environment: NodeJS.ProcessEnv = process.env,
): CredentialLease {
  for (const reference of providerConfig.keyRefs) {
    if (keyIdFor(provider, reference) !== keyId) continue;
    const value = resolveEnvironmentReference(reference, environment);
    if (value) return { keyId, value };
    break;
  }
  throw new ProviderError(`The configured credential that owns this ${provider} resource is unavailable.`, {
    kind: "config",
  });
}

export async function recordKeyResult(
  statePath: string,
  provider: ProviderId,
  keyId: KeyId,
  providerConfig: ProviderConfig,
  result: KeyPoolResult,
  now = Date.now(),
): Promise<void> {
  await withFileLock(statePath, async () => {
    const state = await loadState(statePath);
    const providerState = (state.providers[provider] ??= { cursor: 0, keys: {} });
    const keyState = (providerState.keys[keyId] ??= enabledKeyState());
    // Operator disable survives late results, including failures from in-flight leases; only the checked time is recorded.
    if (keyState.status === "disabled" && keyState.lastFailure === "operator-disabled") {
      keyState.lastCheckedAt = now;
      await writeJsonAtomic(statePath, state);
      return;
    }
    if (result.ok) {
      // A lease selected before a concurrent rejection or cooldown cannot clear it.
      if (keyState.status !== "disabled" && !isCooling(keyState, now)) {
        providerState.keys[keyId] = enabledKeyState();
      }
    } else if (result.kind) {
      applyFailure(keyState, result.kind, providerConfig, result.retryAfterMs, now);
    }
    (providerState.keys[keyId] ?? keyState).lastCheckedAt = now;
    await writeJsonAtomic(statePath, state);
  });
}

export async function readPublicState(statePath: string): Promise<ArkSpaceState> {
  return loadState(statePath);
}

function applyFailure(
  state: KeyState,
  kind: FailureKind,
  config: ProviderConfig,
  retryAfterMs: number | undefined,
  now: number,
): void {
  state.lastFailure = kind;
  state.consecutiveFailures += 1;
  switch (kind) {
    case "auth":
      state.status = "disabled";
      delete state.cooldownUntil;
      return;
    case "rate-limit":
      state.status = "cooldown";
      state.cooldownUntil = now + (retryAfterMs ?? config.cooldownSeconds * 1_000);
      return;
    case "quota":
      state.status = "exhausted";
      state.cooldownUntil = now + config.quotaCooldownSeconds * 1_000;
      return;
    case "permission":
    case "transient":
    case "network":
    case "invalid-request":
    case "invalid-response":
    case "config":
    case "unknown":
      return;
  }
}

export async function loadState(path: string): Promise<ArkSpaceState> {
  const value = await readJsonFile(path);
  if (value === undefined) return emptyState();
  const parsed = ArkSpaceStateSchema.safeParse(value);
  if (!parsed.success) {
    throw new ProviderError(`Invalid ArkSpace state at ${path}: ${parsed.error.message}`, { kind: "config" });
  }
  return parsed.data;
}

function enabledKeyState(): KeyState {
  return { status: "enabled", consecutiveFailures: 0 };
}

function reviveAfterCooldown(state: KeyState, now: number): void {
  if ((state.status === "cooldown" || state.status === "exhausted") && (state.cooldownUntil ?? 0) <= now) {
    state.status = "enabled";
    state.consecutiveFailures = 0;
    delete state.cooldownUntil;
    delete state.lastFailure;
  }
}

function resolveEnvironmentReference(reference: string, environment: NodeJS.ProcessEnv): string | undefined {
  if (!/^env:[A-Za-z_][A-Za-z0-9_]*$/.test(reference)) {
    throw new ProviderError("Invalid environment credential reference.", { kind: "config" });
  }
  const value = environment[reference.slice("env:".length)];
  if (value === undefined) return undefined;
  const validated = validateCredentialValue(value);
  if (!validated) {
    throw new ProviderError(`Invalid credential value for ${reference}.`, { kind: "config" });
  }
  return validated;
}

export function keyIdFor(provider: ProviderId, reference: string): KeyId {
  return createHash("sha256").update(`${provider}\0${reference}`).digest("hex").slice(0, 16) as KeyId;
}
