import { execFile } from "node:child_process";
import { mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

// macOS supplies /var/... via TMPDIR. Resolve only the system temp parent,
// before creating the fixture, so managed descendants still undergo lstat.
export async function managedTemp(prefix: string): Promise<string> {
  return mkdtemp(join(await realpath(tmpdir()), prefix));
}

export async function daemonTemp(): Promise<string> {
  // Leave room for the data directory and .daemon/hub.sock within 100 bytes.
  const parent = process.platform === "win32" ? tmpdir() : "/tmp";
  return mkdtemp(join(await realpath(parent), "ug-"));
}

export async function grantEveryoneRead(path: string, inherit = false): Promise<void> {
  const icacls = join(process.env.SystemRoot ?? process.env.SYSTEMROOT!, "System32", "icacls.exe");
  await promisify(execFile)(icacls, [path, "/grant", inherit ? "*S-1-1-0:(OI)(CI)R" : "*S-1-1-0:R"]);
}
