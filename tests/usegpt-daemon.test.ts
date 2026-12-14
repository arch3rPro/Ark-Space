import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { unlinkSync, writeFileSync } from "node:fs";
import { lstat, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { daemonTemp } from "./fixtures/managed-temp.js";
import { join, resolve } from "node:path";
import { createConnection, Socket } from "node:net";
import { afterEach, expect, it, vi } from "vitest";
import { createUseGptDaemon, daemonRequest, daemonStatus, stopUseGptDaemon } from "../src/usegpt/daemon.js";

const supported = (() => {
  const [major = 0, minor = 0, patch = 0] = process.versions.node.split(".").map(Number);
  return major > 22 || major === 22 && (minor > 13 || minor === 13 && patch >= 0);
})();
const daemonIt = it.skipIf(!supported || process.platform === "win32");
const homes: string[] = [];
const cliDaemons: string[] = [];
afterEach(async () => {
  await Promise.all(cliDaemons.splice(0).map(dataDir => stopUseGptDaemon(dataDir)));
  await Promise.all(homes.splice(0).map(home => rm(home, { recursive: true, force: true })));
});

daemonIt("accepts a 100-byte Unix socket path and rejects 101 UTF-8 bytes before creation", async () => {
  const home = await daemonTemp(); homes.push(home);
  const prefix = join(home, "测试");
  const dataDir = prefix + "a".repeat(100 - Buffer.byteLength(join(prefix, ".daemon", "hub.sock")));
  const daemon = await createUseGptDaemon(dataDir);
  try {
    expect(Buffer.byteLength(daemon.endpoint)).toBe(100);
    expect((await daemonStatus(dataDir)).running).toBe(true);
  } finally { await daemon.close(); }
  await expect(createUseGptDaemon(`${dataDir}b`)).rejects.toThrow(/exceeds 100 UTF-8 bytes/);
  const rejected = await cli(["usegpt", "daemon", "start", "--data-dir", `${dataDir}b`], home);
  expect(rejected.code).toBe(1);
  expect(JSON.parse(rejected.stdout)).toMatchObject({ ok: false, error: { message: expect.stringContaining("100 UTF-8 bytes") } });
  await expect(lstat(`${dataDir}b`)).rejects.toMatchObject({ code: "ENOENT" });
});

daemonIt("retains the first startup error when cleanup of an occupied socket path fails", async () => {
  const home = await daemonTemp(); homes.push(home);
  const socket = join(home, ".daemon", "hub.sock");
  await mkdir(socket, { recursive: true, mode: 0o700 });
  await expect(createUseGptDaemon(home)).rejects.toMatchObject({
    cause: { syscall: "unlink", path: socket },
    errors: [{ path: socket }, { path: socket }],
  });
  await expect(lstat(join(home, ".daemon", "owner.json"))).rejects.toMatchObject({ code: "ENOENT" });
});

daemonIt("serves executeUseGpt over a durable local IPC endpoint and releases its lock", async () => {
  const home = await daemonTemp(); homes.push(home);
  const daemon = await createUseGptDaemon(home);
  try {
    expect((await daemonStatus(home)).running).toBe(true);
    const project = await daemonRequest(home, { protocolVersion: 1, capability: "usegpt.project.create", input: { name: "IPC project" } });
    expect(project).toMatchObject({ ok: true, data: { name: "IPC project" } });
    expect((await lstat(daemon.endpoint)).mode & 0o777).toBe(0o600);
  } finally { await daemon.close(); }
  expect((await daemonStatus(home)).running).toBe(false);
  await stopUseGptDaemon(home);
});

daemonIt("rejects a second daemon for the same data directory", async () => {
  const home = await daemonTemp(); homes.push(home);
  const first = await createUseGptDaemon(home);
  try { await expect(createUseGptDaemon(home)).rejects.toThrow(/already running/); }
  finally { await first.close(); }
});

daemonIt("reports stopped when the owner releases its lock after the liveness probe", async () => {
  const home = await daemonTemp(); homes.push(home);
  const runtime = join(home, ".daemon");
  const lock = join(runtime, "owner.json");
  await mkdir(runtime, { mode: 0o700 });
  await writeFile(lock, JSON.stringify({ pid: process.pid, token: randomUUID() }), { mode: 0o600 });
  const probe = vi.spyOn(process, "kill").mockImplementationOnce(() => {
    unlinkSync(lock);
    return true;
  });
  try {
    await expect(daemonStatus(home)).resolves.toEqual({ running: false, dataDir: home });
    expect(probe).toHaveBeenCalledWith(process.pid, 0);
  } finally { probe.mockRestore(); }
  await expect(daemonRequest(home, { type: "status" })).rejects.toThrow("UseGPT daemon is not running.");
});

function cli(args: string[], cwd: string) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((done, reject) => {
    const environment: NodeJS.ProcessEnv = { ...process.env, ARKSPACE_HOME: join(cwd, "missing-config") };
    delete environment.NODE_PATH;
    const child = spawn(process.execPath, [resolve("dist/cli/main.js"), ...args], { cwd, env: environment, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    child.stdout.on("data", chunk => { stdout += chunk; }); child.stderr.on("data", chunk => { stderr += chunk; });
    child.once("error", reject); child.once("close", code => done({ code, stdout, stderr }));
  });
}

daemonIt("starts outside the repo, persists task and artifact across restart, and stops idempotently", async () => {
  const home = await daemonTemp(); homes.push(home);
  const dataDir = join(home, "hub data");
  cliDaemons.push(dataDir);
  const run = (operation: string, ...args: string[]) => cli(["usegpt", "daemon", operation, "--data-dir", dataDir, ...args], home);
  const invoke = async (capability: string, input: Record<string, unknown>) => {
    const path = join(home, "request.json"); await writeFile(path, JSON.stringify({ protocolVersion: 1, capability, input }));
    const result = await run("invoke", "--input", path);
    expect(result.code, result.stdout + result.stderr).toBe(0);
    return JSON.parse(result.stdout).data;
  };
  const starts = await Promise.all([run("start"), run("start")]);
  for (const started of starts) expect(started.code, started.stderr + started.stdout).toBe(0);
  const first = JSON.parse(starts[0]!.stdout); expect(first).toMatchObject({ ok: true, running: true, dataDir });
  expect(JSON.parse(starts[1]!.stdout).pid).toBe(first.pid);
  expect(JSON.parse((await run("start")).stdout).pid).toBe(first.pid);
  const project = await invoke("usegpt.project.create", { name: "Persistent" });
  const task = await invoke("usegpt.task.create", { projectId: project.id, title: "Task", request: "Work" });
  const artifact = await invoke("usegpt.artifact.publish_inline", { projectId: project.id, taskId: task.id, name: "report.md", content: "durable 你好" });
  expect(JSON.parse((await run("status")).stdout)).toMatchObject({ running: true, pid: first.pid });
  process.kill(first.pid, "SIGTERM");
  const deadline = Date.now() + 5_000;
  while ((await daemonStatus(dataDir)).running && Date.now() < deadline) await new Promise(done => setTimeout(done, 25));
  expect((await daemonStatus(dataDir)).running).toBe(false);
  for (const file of ["owner.json", "hub.sock"]) {
    await expect(lstat(join(dataDir, ".daemon", file))).rejects.toMatchObject({ code: "ENOENT" });
  }
  expect((await run("start")).code).toBe(0);
  expect(await invoke("usegpt.task.get", { taskId: task.id })).toMatchObject({ title: "Task" });
  expect(await invoke("usegpt.artifact.read", { artifactId: artifact.id, revision: 1 })).toMatchObject({ content: "durable 你好" });
  expect(JSON.parse((await run("stop")).stdout)).toMatchObject({ ok: true, running: false });
  expect(JSON.parse((await run("stop")).stdout)).toMatchObject({ ok: true, running: false });
}, 20_000);

daemonIt("closes idle clients on shutdown and rejects malformed or oversized IPC frames", async () => {
  const home = await daemonTemp(); homes.push(home);
  const daemon = await createUseGptDaemon(home);
  try {
    const invalid = await daemonRequest(home, { protocolVersion: 1, capability: "usegpt.project.create", input: { name: "" } });
    expect(invalid).toMatchObject({ ok: false, error: { kind: "invalid-request" } });
    await expect(daemonRequest(home, { content: "x".repeat(1_300_000) })).rejects.toThrow(/exceeds/);
    const idle = createConnection(daemon.endpoint); idle.on("error", () => undefined);
    await once(idle, "connect");
    const disconnected = once(idle, "close");
    await stopUseGptDaemon(home); await disconnected; await daemon.closed;
    expect((await daemonStatus(home)).running).toBe(false);
  } finally { await daemon.close(); }
});

daemonIt("refuses symlink data directories and leaves their targets untouched", async () => {
  const home = await daemonTemp(); homes.push(home);
  const linked = `${home}-link`;
  await symlink(home, linked);
  try { await expect(createUseGptDaemon(linked)).rejects.toThrow(/Unsafe/); }
  finally { await rm(linked); }
  await expect(readFile(join(home, ".daemon", "owner.json"))).rejects.toMatchObject({ code: "ENOENT" });
});

daemonIt("reports command failures as JSON on stdout", async () => {
  const home = await daemonTemp(); homes.push(home);
  const path = join(home, "request.json"); await writeFile(path, "{}");
  const result = await cli(["usegpt", "daemon", "invoke", "--data-dir", home, "--input", path], home);
  expect(result.code).toBe(1);
  expect(JSON.parse(result.stdout)).toMatchObject({ ok: false, command: "usegpt.daemon.invoke" });
  const invalid = await cli(["usegpt", "daemon", "start", "--data-dir", "relative"], home);
  expect(invalid.code).toBe(1);
  expect(JSON.parse(invalid.stdout)).toMatchObject({ ok: false, command: "usegpt.daemon.start" });
});

vi.mock("node:net", async importOriginal => {
  const net = await importOriginal<typeof import("node:net")>();
  return { ...net, createConnection: vi.fn(net.createConnection) };
});

async function ownerFixture() {
  const home = await daemonTemp(); homes.push(home);
  const runtime = join(home, ".daemon");
  const lock = join(runtime, "owner.json");
  const owner = { pid: process.pid, token: randomUUID() };
  await mkdir(runtime, { mode: 0o700 });
  await writeFile(lock, JSON.stringify(owner), { mode: 0o600 });
  return { home, lock, owner };
}

function onNextWrite(respond: (socket: Socket) => void) {
  const socket = new Socket();
  const write = vi.spyOn(socket, "write").mockImplementation(() => {
    respond(socket);
    return true;
  });
  vi.mocked(createConnection).mockImplementationOnce(() => {
    queueMicrotask(() => socket.emit("connect"));
    return socket;
  });
  return write;
}

const brokenPipe = () => Object.assign(new Error("write EPIPE"), { code: "EPIPE" });

daemonIt.each(["EPIPE", "empty EOF", "close"])("checks for owner release after %s before reporting stopped", async kind => {
  const { home, lock } = await ownerFixture();
  const write = onNextWrite(socket => {
    if (kind === "EPIPE") socket.destroy(brokenPipe());
    else if (kind === "empty EOF") socket.push(null);
    else socket.destroy();
    setImmediate(() => unlinkSync(lock));
  });
  await expect(daemonStatus(home)).resolves.toEqual({ running: false, dataDir: home });
  await expect(lstat(lock)).rejects.toMatchObject({ code: "ENOENT" });
  expect(write).toHaveBeenCalledExactlyOnceWith('{"type":"status"}\n');
});

daemonIt("surfaces a live owner's write failure when ownership persists", async () => {
  const { home } = await ownerFixture();
  onNextWrite(socket => socket.destroy(brokenPipe()));
  await expect(daemonStatus(home)).rejects.toMatchObject({ code: "EPIPE" });
});

daemonIt("checks the replacement owner's token after losing the previous connection", async () => {
  const { home, lock } = await ownerFixture();
  const replacement = { pid: process.pid, token: randomUUID() };
  onNextWrite(socket => {
    writeFileSync(lock, JSON.stringify(replacement));
    socket.destroy();
    onNextWrite(next => {
      next.push(`${JSON.stringify({ ...replacement, running: true, dataDir: home })}\n`);
      next.push(null);
    });
  });
  await expect(daemonStatus(home)).resolves.toEqual({ running: true, pid: replacement.pid, dataDir: home });
});

daemonIt.each([
  ["malformed", /invalid JSON/],
  ["partial", /interrupted/],
  ["wrong shape", /Invalid daemon status/],
  ["wrong token", /does not match/],
] as const)("preserves %s status errors even during owner release", async (kind, expected) => {
  const { home, lock, owner } = await ownerFixture();
  onNextWrite(socket => {
    unlinkSync(lock);
    if (kind === "partial") {
      socket.emit("data", Buffer.from('{"running":'));
      socket.destroy(brokenPipe());
      return;
    }
    const wrongOwner = { ...owner, token: randomUUID(), running: true, dataDir: home };
    const body = { malformed: "not-json", "wrong shape": "{}", "wrong token": JSON.stringify(wrongOwner) };
    socket.push(`${body[kind]}\n`);
    socket.push(null);
  });
  await expect(daemonStatus(home)).rejects.toThrow(expected);
});

daemonIt.each(["EPIPE", "close", "invalid JSON"])("never replays a mutation after %s", async kind => {
  const { home, lock } = await ownerFixture();
  const request = { protocolVersion: 1, capability: "usegpt.project.create", input: { name: "once" } };
  const write = onNextWrite(socket => {
    unlinkSync(lock);
    if (kind === "EPIPE") socket.destroy(brokenPipe());
    else if (kind === "close") socket.destroy();
    else { socket.push("{"); socket.push(null); }
  });
  const pending = daemonRequest(home, request);
  if (kind === "EPIPE") await expect(pending).rejects.toMatchObject({ code: "EPIPE" });
  else await expect(pending).rejects.toThrow(/outcome may be unknown/);
  expect(write).toHaveBeenCalledExactlyOnceWith(`${JSON.stringify(request)}\n`);
});
