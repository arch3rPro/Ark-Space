import { constants } from "node:fs";
import { access, stat, mkdir, mkdtemp, writeFile, chmod, rename, rm } from "node:fs/promises";
import { delimiter, isAbsolute, join } from "node:path";
import { createHash } from "node:crypto";
import { inflateRawSync } from "node:zlib";
import { resolveArkSpacePaths } from "../config/paths.js";

import { downloadTunnelArchive } from "./tunnel-download.js";

// Official v0.0.21 runtime archives and SHA256SUMS.txt on persistent.oaistatic.com.
export const TUNNEL_VERSION = "0.0.21";
const releases: Record<string, { sha256: string; bytes: number }> = {
  "linux-x64": { sha256: "fa53182b766aeaceb652d86aee291c48daf7b90b5d73586dba370f4c1801325e", bytes: 8594610 },
  "linux-arm64": { sha256: "164b757ee0c0389508e6e17e129b0080f7733d8b3108e0bd1d7fe31e01016f97", bytes: 7711876 },
};
export class TunnelClientError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = "TunnelClientError"; }
}
export function tunnelInstallPlan(environment: NodeJS.ProcessEnv = process.env, platform: string = process.platform, arch: string = process.arch) {
  const release = releases[`${platform}-${arch}`];
  const directory = join(resolveArkSpacePaths(environment).home, "tools", `tunnel-client-${TUNNEL_VERSION}-${platform}-${arch}`);
  const path = join(directory, platform === "win32" ? "tunnel-client.exe" : "tunnel-client");
  const url = `https://persistent.oaistatic.com/tunnel-client/v${TUNNEL_VERSION}/tunnel-client-runtime-v${TUNNEL_VERSION}-${platform}-${arch === "x64" ? "amd64" : arch}.zip`;
  const guidance = platform === "darwin" ? "Install with brew install openai/tools/tunnel-client, then retry."
    : "Obtain the official client from https://github.com/openai/tunnel-client/releases and set USEGPT_TUNNEL_CLIENT to its absolute executable path.";
  return { supported: Boolean(release), version: TUNNEL_VERSION, directory, path, url, sha256: release?.sha256, bytes: release?.bytes, guidance };
}
async function executable(path: string) {
  try { return (await stat(path)).isFile() && (await access(path, process.platform === "win32" ? constants.F_OK : constants.X_OK), true); }
  catch { return false; }
}
export async function findTunnelClient(environment: NodeJS.ProcessEnv = process.env) {
  const explicit = environment.USEGPT_TUNNEL_CLIENT;
  if (explicit !== undefined) {
    if (!isAbsolute(explicit) || !await executable(explicit)) throw new TunnelClientError("client_invalid", "USEGPT_TUNNEL_CLIENT must name an existing executable using an absolute path.");
    return explicit;
  }
  const managed = tunnelInstallPlan(environment).path;
  if (await executable(managed)) return managed;
  for (const directory of (environment.PATH ?? "").split(delimiter).filter(isAbsolute)) {
    const path = join(directory, process.platform === "win32" ? "tunnel-client.exe" : "tunnel-client");
    if (await executable(path)) return path;
  }
  throw new TunnelClientError("client_missing", "Tunnel client is missing. Run arks setup usegpt to install it, or set USEGPT_TUNNEL_CLIENT to the official executable.");
}
export async function tunnelClientStatus(environment: NodeJS.ProcessEnv = process.env) {
  const plan = tunnelInstallPlan(environment);
  try { return { status: "ready" as const, path: await findTunnelClient(environment), plan }; }
  catch (error) { return { status: error instanceof TunnelClientError && error.code === "client_missing" ? "missing" as const : "invalid" as const, plan }; }
}

const MAX_BYTES = 160 * 1024 * 1024;
// Never extract archive paths. Only return the root executable from a checksum-pinned ZIP.
export function tunnelExecutableFromZip(archive: Buffer, expectedHash: string): Buffer {
  if (archive.length > MAX_BYTES || createHash("sha256").update(archive).digest("hex") !== expectedHash) throw new TunnelClientError("checksum_failed", "Tunnel client download failed SHA-256 verification; retry the installation.");
  try {
    let end = archive.length - 22;
    while (end >= Math.max(0, archive.length - 65557) && archive.readUInt32LE(end) !== 0x06054b50) end--;
    if (end < 0 || archive.readUInt32LE(end) !== 0x06054b50) throw new Error();
    let cursor = archive.readUInt32LE(end + 16);
    const count = archive.readUInt16LE(end + 10);
    for (let index = 0; index < count; index++) {
      if (archive.readUInt32LE(cursor) !== 0x02014b50) throw new Error();
      const method = archive.readUInt16LE(cursor + 10), size = archive.readUInt32LE(cursor + 20), expanded = archive.readUInt32LE(cursor + 24);
      const nameLength = archive.readUInt16LE(cursor + 28);
      const name = archive.subarray(cursor + 46, cursor + 46 + nameLength).toString("utf8");
      if (name === "tunnel-client-runtime") {
        if (expanded === 0 || expanded > MAX_BYTES || (archive.readUInt16LE(cursor + 8) & 1)) throw new Error();
        const local = archive.readUInt32LE(cursor + 42);
        if (archive.readUInt32LE(local) !== 0x04034b50) throw new Error();
        const start = local + 30 + archive.readUInt16LE(local + 26) + archive.readUInt16LE(local + 28);
        if (start + size > archive.length) throw new Error();
        const compressed = archive.subarray(start, start + size);
        const result = method === 0 ? Buffer.from(compressed) : method === 8 ? inflateRawSync(compressed, { maxOutputLength: MAX_BYTES }) : undefined;
        if (!result || result.length !== expanded) throw new Error();
        return result;
      }
      cursor += 46 + nameLength + archive.readUInt16LE(cursor + 30) + archive.readUInt16LE(cursor + 32);
    }
  } catch { /* Use only a classified error, never downloaded text. */ }
  throw new TunnelClientError("archive_invalid", "Official Tunnel archive is invalid or lacks the client executable.");
}

export type TunnelInstallProgress =
  | { stage: "connecting" | "verifying" | "installing" }
  | { stage: "downloading"; received: number; total?: number };

/** Size text for both the interactive installer and CLI progress on stderr. */
export function tunnelDownloadSize(progress: Extract<TunnelInstallProgress, { stage: "downloading" }>) {
  const size = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
  if (!progress.total || progress.received > progress.total) return size(progress.received);
  return `${Math.floor(progress.received * 100 / progress.total)}% (${size(progress.received)} / ${size(progress.total)})`;
}

/** Explicit consent is required at the caller. No startup or snapshot path calls this. */
export async function installTunnelClient(environment: NodeJS.ProcessEnv, confirmed: boolean, signal?: AbortSignal, onProgress?: (progress: TunnelInstallProgress) => void) {
  if (!confirmed) throw new TunnelClientError("consent_required", "Confirm the official Tunnel client installation first.");
  signal?.throwIfAborted();
  if (environment.USEGPT_TUNNEL_CLIENT !== undefined) return findTunnelClient(environment);
  const plan = tunnelInstallPlan(environment);
  if (!plan.sha256 || !plan.bytes) throw new TunnelClientError("platform_unsupported", plan.guidance);
  if (await executable(plan.path)) return plan.path;
  const parent = join(resolveArkSpacePaths(environment).home, "tools");
  try { await mkdir(parent, { recursive: true, mode: 0o700 }); }
  catch { throw new TunnelClientError("install_failed", "Cannot create the private Tunnel tools directory; check local directory permissions."); }
  const lock = `${plan.directory}.lock`;
  try { await mkdir(lock, { mode: 0o700 }); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw new TunnelClientError("install_failed", "Cannot create the private Tunnel installation lock; check directory permissions.");
    throw new TunnelClientError("install_busy", "Another Tunnel installation is active. Retry after it finishes; remove a stale tools/*.lock directory only after checking no installation is running.");
  }
  let temporary: string | undefined;
  try {
    temporary = await mkdtemp(join(parent, ".tunnel-download-"));
    onProgress?.({ stage: "connecting" });
    const archive = await downloadTunnelArchive(plan.url, plan.bytes, signal, onProgress);
    signal?.throwIfAborted();
    onProgress?.({ stage: "verifying" });
    const binary = tunnelExecutableFromZip(archive, plan.sha256);
    onProgress?.({ stage: "installing" });
    const target = join(temporary, "tunnel-client");
    await writeFile(target, binary, { mode: 0o700 }); await chmod(target, 0o700);
    signal?.throwIfAborted();
    await rename(temporary, plan.directory);
    return plan.path;
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof TunnelClientError) throw error;
    throw new TunnelClientError(error instanceof Error && error.name === "TimeoutError" ? "install_timeout" : "install_failed", "Tunnel client installation failed or timed out. Check network access to persistent.oaistatic.com and retry; an incomplete download was not installed.");
  } finally {
    try { if (temporary) await rm(temporary, { recursive: true, force: true }); }
    finally { await rm(lock, { recursive: true, force: true }); }
  }
}
