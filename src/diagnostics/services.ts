/** Read-only service snapshots shared by setup and doctor. Never probe remote services. */
import { loadCredentialStore, validateCredentialValue } from "../config/credentials.js";
import { getWeknoraConnectionSnapshot, getNitterConnectionSnapshot, type WeknoraConnectionSnapshot, type NitterConnectionSnapshot } from "../config/manage.js";
import { loadConfig } from "../config/store.js";
import { resolveWeknoraConnection } from "../config/weknora.js";
import { resolveNitterConnection } from "../config/nitter.js";
import { USEGPT_API_KEY_VARIABLE } from "../config/schema.js";
import type { ArkSpacePaths } from "../config/paths.js";
import { libraryAccess } from "../usegpt/library-access.js";
import { libraryRuntime } from "../usegpt/library-service.js";
import { defaultSaveDirectory } from "../usegpt/save-directory.js";
import { PROVIDER_IDS, type ProviderId } from "../protocol/types.js";
import { diagnoseUseGpt } from "../usegpt/services.js";

export type ConnectionId = "weknora" | "nitter" | "usegpt";
export interface UseGptStatus {
  remote?: { running: boolean; host: string; port: number; url: string; agents: string[] };
  client?: Awaited<ReturnType<typeof diagnoseUseGpt>>["client"];
  configured: boolean; daemonRunning: boolean; tunnelRunning: boolean; issues: string[];
  tunnelId?: string | undefined; dataDir?: string | undefined; saveDirectory?: string;
  keySource: "missing" | "file" | "environment" | "invalid"; savedKey: boolean; sharedProviders?: ProviderId[];
}
export interface ConnectionSnapshot {
  weknora: WeknoraConnectionSnapshot | null;
  nitter: NitterConnectionSnapshot | null;
  usegpt: UseGptStatus | null;
  errors: ConnectionId[];
}

export async function getConnections(paths: ArkSpacePaths, environment: NodeJS.ProcessEnv): Promise<ConnectionSnapshot> {
  const errors: ConnectionId[] = [];
  const capture = async <T>(id: ConnectionId, read: () => Promise<T>): Promise<T | null> => {
    try { return await read(); }
    catch { errors.push(id); return null; } // Never expose parser errors, endpoint strings or credentials.
  };
  const [weknora, nitter, usegpt] = await Promise.all([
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
    capture("usegpt", async (): Promise<UseGptStatus> => {
      const [config, store, d] = await Promise.all([
        loadConfig(paths.config), loadCredentialStore(paths.credentials),
        diagnoseUseGpt({ ...environment, ARKSPACE_HOME: paths.home }),
      ]);
      const [remote, runtime] = await Promise.all([libraryAccess(paths.home), libraryRuntime(paths.home)]);
      const ug = config.connections?.usegpt;
      const savedKey = store.values[USEGPT_API_KEY_VARIABLE] !== undefined;
      const external: unknown = environment[USEGPT_API_KEY_VARIABLE];
      const keySource = Object.hasOwn(environment, USEGPT_API_KEY_VARIABLE)
        ? (typeof external === "string" && validateCredentialValue(external) ? "environment" : "invalid")
        : savedKey ? "file" : "missing";
      return {
        remote: { running: Boolean(runtime), host: runtime?.host ?? remote.host, port: runtime?.port ?? remote.port, url: remote.url ?? "", agents: remote.agents.map(agent => agent.name) },
        client: d.client, configured: d.configured, daemonRunning: d.daemonRunning, tunnelRunning: d.tunnelRunning, issues: d.issues,
        tunnelId: ug?.tunnelId, dataDir: ug?.dataDir, saveDirectory: ug?.saveDirectory ?? defaultSaveDirectory(environment), keySource, savedKey,
        sharedProviders: PROVIDER_IDS.filter(id => config.providers[id]?.keyRefs.some(ref => ref === `env:${USEGPT_API_KEY_VARIABLE}`)),
      };
    }),
  ]);
  return { weknora, nitter, usegpt, errors: [...new Set(errors)].sort() };
}
