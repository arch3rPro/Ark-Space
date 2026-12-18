/** Read-only service snapshots shared by setup and doctor. Never probe remote services. */
import { getWeknoraConnectionSnapshot, getNitterConnectionSnapshot, type WeknoraConnectionSnapshot, type NitterConnectionSnapshot } from "../config/manage.js";
import { loadConfig } from "../config/store.js";
import { resolveWeknoraConnection } from "../config/weknora.js";
import { resolveNitterConnection } from "../config/nitter.js";
import type { ArkSpacePaths } from "../config/paths.js";

export type ConnectionId = "weknora" | "nitter";
export interface ConnectionSnapshot {
  weknora: WeknoraConnectionSnapshot | null;
  nitter: NitterConnectionSnapshot | null;
  errors: ConnectionId[];
}

export async function getConnections(paths: ArkSpacePaths, environment: NodeJS.ProcessEnv): Promise<ConnectionSnapshot> {
  const errors: ConnectionId[] = [];
  const capture = async <T>(id: ConnectionId, read: () => Promise<T>): Promise<T | null> => {
    try { return await read(); }
    catch { errors.push(id); return null; } // Never expose parser errors, endpoint strings or credentials.
  };
  const [weknora, nitter] = await Promise.all([
    capture("weknora", async () => {
      const snapshot = await getWeknoraConnectionSnapshot(paths, environment);
      if (snapshot?.available) {
        try { await resolveWeknoraConnection(await loadConfig(paths.config), paths.credentials, environment); }
        catch { errors.push("weknora"); return { ...snapshot, available: false, status: "conflict" as const }; }
      }
      return snapshot ?? null;
    }),
    capture("nitter", async () => {
      const snapshot = await getNitterConnectionSnapshot(paths, environment);
      if (snapshot?.available) {
        try { await resolveNitterConnection(await loadConfig(paths.config), paths.credentials, environment); }
        catch { errors.push("nitter"); return { ...snapshot, available: false, status: "conflict" as const }; }
      }
      return snapshot ?? null;
    }),
  ]);
  return { weknora, nitter, errors: [...new Set(errors)].sort() };
}
