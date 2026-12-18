import { setImmediate } from "node:timers/promises";
import { ProviderError } from "../errors/provider-error.js";

/** Return promptly when the caller aborts, even if the operation cannot cancel itself. */
export async function awaitWithAbort<Data>(
  operation: Promise<Data>,
  signal: AbortSignal,
  // Stateless reads classify their attempt deadline independently of operation cancellation.
  readAbort?: () => ProviderError,
): Promise<Data> {
  const abortError = () => readAbort?.() ?? abortedProviderError(signal);
  if (signal.aborted) throw abortError();

  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(abortError());
    signal.addEventListener("abort", onAbort, { once: true });
  });

  try {
    return await Promise.race([operation, aborted]);
  } catch (error) {
    // Give providers whose abort handler performs bounded cleanup one turn to
    // report it, without allowing an uncooperative promise to hang forever.
    if (signal.aborted) {
      // Read adapters may veto retry in their abort handler. Let that rejection settle
      // this turn, reserving the longer cleanup window for resource-aware callers.
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const settled = await Promise.race([
          operation.then(value => ({ ok: true as const, value }), reason => ({ ok: false as const, reason })),
          readAbort ? setImmediate() : new Promise<undefined>(resolve => {
            timer = setTimeout(() => resolve(undefined), 25);
          }),
        ]);
        if (settled) {
          if (settled.ok) return settled.value;
          throw settled.reason;
        }
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    throw error;
  } finally {
    if (onAbort) signal.removeEventListener("abort", onAbort);
  }
}

function abortedProviderError(signal: AbortSignal): ProviderError {
  return new ProviderError("Provider operation was cancelled or timed out.", {
    kind: "transient",
    safeToRetry: false,
    cause: signal.reason,
  });
}
