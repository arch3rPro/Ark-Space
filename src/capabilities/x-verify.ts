import { resolveNitterConnection } from "../config/nitter.js";
import type { ArkSpacePaths } from "../config/paths.js";
import { loadConfig } from "../config/store.js";
import { LocalHttpError, localHttpNitterGet } from "../providers/local-http.js";

/** Setup-only token/reachability check; one deadline covers health/tools, with no search or retry. */
export async function verifyNitter(paths: ArkSpacePaths, originalEnvironment: NodeJS.ProcessEnv, timeoutMs = 5000, signal?: AbortSignal): Promise<{ ok: boolean; detail: string }> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return { ok: false, detail: "config" };
  const controller = new AbortController();
  const active = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  const deadline = Date.now() + timeoutMs;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const interrupted = () => ({ ok: false, detail: signal?.aborted ? "cancelled" : "timeout" });
  let abort: (() => void) | undefined;
  const operation = async (): Promise<{ ok: boolean; detail: string }> => {
    if (active.aborted) return interrupted();
    let connection;
    try { connection = await resolveNitterConnection(await loadConfig(paths.config), paths.credentials, originalEnvironment); }
    catch { return active.aborted ? interrupted() : { ok: false, detail: "config" }; }
    if (active.aborted) return interrupted();
    if (!connection) return { ok: false, detail: "config" };
    const get = (path: string) => localHttpNitterGet(connection.baseUrl, connection.token, path, { timeoutMs: Math.max(1, deadline - Date.now()), signal: active });
    try {
      const health = await get("/api/v1/health");
      if (active.aborted) return interrupted();
      if (health.text.includes(connection.token)) return { ok: false, detail: "invalid-response" };
      if (health.status < 200 || health.status >= 300) {
        let state = "";
        try { const s = (JSON.parse(health.text) as { status?: unknown }).status; if (typeof s === "string" && /^[a-z_]{1,20}$/.test(s)) state = `/${s}`; } catch { /* non-JSON health body */ }
        return { ok: false, detail: `health/${health.status}${state}` };
      }
      if (Date.now() >= deadline) return { ok: false, detail: "timeout" };
      const tools = await get("/api/v1/tools");
      if (active.aborted) return interrupted();
      if (tools.text.includes(connection.token)) return { ok: false, detail: "invalid-response" };
      return { ok: tools.status >= 200 && tools.status < 300, detail: `tools/${tools.status}` };
    } catch (error) {
      if (active.aborted) return interrupted();
      return { ok: false, detail: error instanceof LocalHttpError ? error.kind : "network" };
    }
  };
  try {
    return await Promise.race([operation(), new Promise<{ ok: boolean; detail: string }>(resolve => {
      abort = () => resolve(interrupted());
      active.addEventListener("abort", abort, { once: true });
      if (active.aborted) abort();
    })]);
  } finally {
    clearTimeout(timer);
    if (abort) active.removeEventListener("abort", abort);
  }
}
