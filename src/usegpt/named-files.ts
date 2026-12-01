import { createHash, randomUUID } from "node:crypto";
import { constants, createWriteStream } from "node:fs";
import { access, copyFile, link, lstat, mkdir, open, realpath, unlink } from "node:fs/promises";
import { extname, join, relative, isAbsolute, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import type { UseGptHubStore } from "./hub-store.js";

function component(value: string): string {
  let name = value.replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, "_").replace(/^\.+|[ .]+$/g, "_");
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)) name = `_${name}`;
  while (Buffer.byteLength(name) > 235) name = Array.from(name).slice(0, -1).join("");
  return name || "untitled";
}

export async function prepareSaveDirectory(directory: string): Promise<string> {
  if (!isAbsolute(directory)) throw Error("Absolute directory required");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const root = await realpath(directory);
  await access(root, constants.W_OK | constants.X_OK);
  return root;
}

async function sameFile(path: string, expected: Record<string, unknown>) {
  const stat = await lstat(path);
  if (!stat.isFile() || stat.size !== expected.sizeBytes) return false;
  const fd = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const current = await fd.stat();
    if (!current.isFile() || current.ino !== stat.ino || current.dev !== stat.dev || current.size !== expected.sizeBytes) return false;
    const hash = createHash("sha256");
    for await (const bytes of fd.createReadStream({ autoClose: false })) hash.update(bytes);
    return hash.digest("hex") === expected.sha256;
  } finally { await fd.close(); }
}

export async function saveNamedFile(store: UseGptHubStore, directory: string, artifact: Record<string, unknown>, projectFolder: string | null, signal?: AbortSignal, subdirectory?: string): Promise<string> {
  const root = await prepareSaveDirectory(directory);
  const segments = subdirectory ? subdirectory.split("/") : projectFolder === null ? [] : [projectFolder];
  let folder = root;
  const hub = await realpath(store.dataDir);
  for (const segment of ["", ...segments]) {
    if (segment) folder = join(folder, component(segment));
    const insideHub = relative(hub, folder);
    if (insideHub === "" || !(insideHub === ".." || insideHub.startsWith(`..${sep}`) || isAbsolute(insideHub))) throw Error("Choose a directory outside the private library");
    await mkdir(folder, { recursive: true, mode: 0o700 });
    if (await realpath(folder) !== folder) throw Error("Unsafe save directory");
  }
  const name = component(String(artifact.name));
  const extension = extname(name), stem = name.slice(0, name.length - extension.length);
  const temp = join(folder, `.arkspace-${randomUUID()}.tmp`);
  const { stream } = await store.exportArtifact({ artifactId: String(artifact.id), revision: Number(artifact.revision) });
  try {
    await pipeline(stream, createWriteStream(temp, { flags: "wx", mode: 0o600 }), { signal });
    for (let index = 1; index <= 10000; index++) {
      signal?.throwIfAborted();
      const path = join(folder, index === 1 ? name : `${stem} (${index})${extension}`);
      try {
        try { await link(temp, path); }
        catch (error) {
          const code = (error as NodeJS.ErrnoException).code;
          // FAT and some network mounts support exclusive creation but have no hard links.
          if (!code || !["ENOTSUP", "EOPNOTSUPP", "EPERM", "ENOSYS"].includes(code)) throw error;
          await copyFile(temp, path, constants.COPYFILE_EXCL);
        }
        return path;
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
      if (await sameFile(path, artifact)) return path;
    }
    throw Error("Too many filename conflicts");
  } finally { await unlink(temp).catch(error => { if (error.code !== "ENOENT") throw error; }); }
}
