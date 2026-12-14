import { spawn } from "node:child_process";
import { mkdir, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { grantEveryoneRead, managedTemp } from "./fixtures/managed-temp.js";
import { basename, dirname, join, resolve } from "node:path";
import { afterEach, expect, it } from "vitest";
import { assertPrivateWindowsPaths } from "../src/io/windows-acl.js";
const hubSupported = (() => { const [major = 0, minor = 0, patch = 0] = process.versions.node.split(".").map(Number); return major > 22 || major === 22 && (minor > 13 || minor === 13 && patch >= 0); })();
const hubIt = it.skipIf(!hubSupported);
import { defaultConfig } from "../src/config/schema.js";
import { resolveArkSpacePaths } from "../src/config/paths.js";
import { executeUseGpt } from "../src/capabilities/usegpt.js";
import { invokeCapability, isCapability } from "../src/protocol/invoke.js";
import { UseGptInputSchemas } from "../src/protocol/usegpt-schema.js";
import { createMcpServer } from "../src/mcp/server.js";

const homes: string[] = [];
afterEach(async () => { await Promise.all(homes.splice(0).map(home => rm(home, { recursive: true, force: true }))); });
async function fixture() {
  const home = await managedTemp("arks-hub-entry-"); homes.push(home);
  const config = defaultConfig();
  config.connections = { usegpt: { enabled: true, dataDir: join(home, "hub data") } };
  await writeFile(join(home, "config.json"), JSON.stringify(config));
  await writeFile(join(home, "credentials.json"), "malformed-private-credential");
  const environment = { ...process.env, ARKSPACE_HOME: home, CONTROL_PLANE_API_KEY: "", ARKSPACE_USEGPT_TOKEN: "" };
  return { home, environment, paths: resolveArkSpacePaths(environment) };
}
function cli(args: string[], environment: NodeJS.ProcessEnv) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((done, reject) => {
    const child = spawn(process.execPath, [resolve("dist/cli/main.js"), ...args], { cwd: dirname(environment.ARKSPACE_HOME!), env: environment, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    child.stdout.on("data", chunk => { stdout += chunk; }); child.stderr.on("data", chunk => { stderr += chunk; });
    child.on("error", reject); child.on("close", code => done({ code, stdout, stderr }));
  });
}

it("registers hub operations with matching MCP and generated request schemas", async () => {
  const server = createMcpServer();
  for (const operation of ["project.create", "project.list", "project.archive", "project.purge", "task.create", "task.complete", "task.wait", "artifact.publish_inline", "artifact.read", "handoff.create", "handoff.claim", "handoff.fail", "storage.usage", "delete.preview"]) {
    const capability = `usegpt.${operation}`;
    expect(isCapability(capability), capability).toBe(true);
    expect(server.toolInputSchemaJson(capability.replaceAll(".", "_")), capability).toBeDefined();
    const schema = JSON.parse(await readFile(resolve(`schemas/protocol/v1/${capability.replaceAll(".", "-")}-request.schema.json`), "utf8"));
    expect(schema.properties.capability.const).toBe(capability);
  }
});

it("reports a sanitized runtime error without loading the Hub on Node20", async () => {
  const f = await fixture();
  const originalNode = process.versions.node;
  Object.defineProperty(process.versions, "node", { value: "20.19.0", configurable: true });
  try {
    await expect(executeUseGpt({ protocolVersion: 1, capability: "usegpt.connection.status", input: {} }, f.paths, f.environment)).resolves.toMatchObject({ ok: false, error: { kind: "runtime-unsupported", message: "Artifact Hub requires Node.js 22.13.0 or newer." } });
  } finally { Object.defineProperty(process.versions, "node", { value: originalNode, configurable: true }); }
});

hubIt("dispatches locally without tunnel credentials and rejects legacy browser execution", async () => {
  const f = await fixture();
  const call = (capability: string, input = {}) => invokeCapability(capability as Parameters<typeof invokeCapability>[0], { protocolVersion: 1, capability, input }, f) as Promise<{ ok: boolean; data?: Record<string, unknown>; error?: { kind: string } }>;
  const project = await call("usegpt.project.create", { name: "Launch" });
  expect(project).toMatchObject({ ok: true, data: { name: "Launch" } });
  const task = await call("usegpt.task.create", { projectId: project.data!.id, title: "Research", request: "Prepare report" });
  expect(task).toMatchObject({ ok: true, data: { status: "queued" } });
  const artifact = await call("usegpt.artifact.publish_inline", { projectId: project.data!.id, taskId: task.data!.id, name: "report.md", content: "A你B" });
  expect(await call("usegpt.artifact.read", { artifactId: artifact.data!.id, revision: 1, limit: 4 })).toMatchObject({ ok: true, data: { content: "A你", eof: false } });
  expect(await call("usegpt.task.start", { requestId: "request_123", prompt: "Work", confirmed: true })).toMatchObject({ ok: false, error: { kind: "unsupported" } });
  const invalid = await call("usegpt.project.get", { projectId: "private/path/secret" });
  expect(invalid.ok).toBe(false); expect(JSON.stringify(invalid)).not.toContain("private/path/secret");
  expect(UseGptInputSchemas["usegpt.task.wait"].safeParse({ taskId: task.data!.id, timeoutMs: 60_001 }).success).toBe(false);
});

hubIt("uses the built CLI from outside the repository with isolated hub data", async () => {
  const f = await fixture();
  const created = await cli(["usegpt", "project", "create", "--name", "CLI project", "--json"], f.environment);
  expect(created.code, created.stderr + created.stdout).toBe(0);
  const project = JSON.parse(created.stdout).data;
  const request = join(f.home, "request.json");
  await writeFile(request, JSON.stringify({ protocolVersion: 1, capability: "usegpt.task.create", input: { projectId: project.id, title: "CLI task", request: "Work" } }));
  const taskResult = await cli(["invoke", "usegpt.task.create", "--input", request], f.environment);
  expect(taskResult.code, taskResult.stdout + taskResult.stderr).toBe(0);
  const task = JSON.parse(taskResult.stdout).data;
  const contentPath = join(f.home, "content.txt"); await writeFile(contentPath, "local file content");
  const published = await cli(["usegpt", "artifact", "publish-inline", "--project-id", project.id, "--task-id", task.id, "--name", "report.txt", "--input-file", contentPath], f.environment);
  expect(published.code, published.stdout + published.stderr).toBe(0);
  const artifact = JSON.parse(published.stdout).data;
  await writeFile(contentPath, Buffer.alloc(1_048_577));
  const [read, oversized] = await Promise.all([
    cli(["usegpt", "artifact", "read", artifact.id, "--revision", "1"], f.environment),
    cli(["usegpt", "artifact", "publish-inline", "--project-id", project.id, "--name", "too-big", "--input-file", contentPath], f.environment),
  ]);
  expect(read.code, read.stdout + read.stderr).toBe(0);
  expect(JSON.parse(read.stdout)).toMatchObject({ ok: true, data: { content: "local file content" } });
  expect(oversized.code).toBe(1); expect(oversized.stdout + oversized.stderr).not.toContain(contentPath);
});

hubIt("pulls one handoff into a fixed-revision secure input package and completes it", async () => {
  const f = await fixture();
  const projectResult = await cli(["usegpt", "project", "create", "--name", "Pull project", "--json"], f.environment);
  expect(projectResult.code, projectResult.stdout + projectResult.stderr).toBe(0);
  const project = JSON.parse(projectResult.stdout).data;
  const taskResult = await cli(["usegpt", "task", "create", "--project-id", project.id, "--title", "Pull task", "--request", "Continue", "--json"], f.environment);
  expect(taskResult.code, taskResult.stdout + taskResult.stderr).toBe(0);
  const task = JSON.parse(taskResult.stdout).data;
  const contentPath = join(f.home, "input.txt"); await writeFile(contentPath, "fixed input");
  const artifactResult = await cli(["usegpt", "artifact", "publish-inline", "--project-id", project.id, "--task-id", task.id, "--name", "input.txt", "--input-file", contentPath], f.environment);
  expect(artifactResult.code, artifactResult.stdout + artifactResult.stderr).toBe(0);
  const artifact = JSON.parse(artifactResult.stdout).data;
  const handoffResult = await cli(["usegpt", "handoff", "create", "--project-id", project.id, "--task-id", task.id, "--to", "agent:manual", "--instruction", "Continue from the fixed input", "--artifact-refs", JSON.stringify([{ artifactId: artifact.id, revision: 1 }])], f.environment);
  expect(handoffResult.code, handoffResult.stdout + handoffResult.stderr).toBe(0);
  await writeFile(contentPath, "newer input");
  const revisionResult = await cli(["usegpt", "artifact", "publish-inline", "--project-id", project.id, "--task-id", task.id, "--artifact-id", artifact.id, "--name", "input.txt", "--input-file", contentPath], f.environment);
  expect(revisionResult.code, revisionResult.stdout + revisionResult.stderr).toBe(0);

  const pulled = await cli(["usegpt", "handoff", "pull", "--to", "agent:manual", "--output-dir", f.home], f.environment);
  expect(pulled.code, pulled.stdout + pulled.stderr).toBe(0);
  expect(pulled.stdout.trim().split("\n")).toHaveLength(1);
  const receipt = JSON.parse(pulled.stdout);
  expect(receipt).toMatchObject({ ok: true, command: "usegpt.handoff.pull", data: { handoffId: expect.any(String), generation: 1 } });
  const { inputPath, completePath, failPath } = receipt.data;
  const directory = dirname(inputPath);
  expect(dirname(directory)).toBe(f.home);
  expect(basename(inputPath)).toBe("input.json");
  if (process.platform === "win32") {
    await assertPrivateWindowsPaths(directory, inputPath, completePath, failPath, join(directory, "attempt.json"), join(directory, "claim.json"));
  } else {
    expect((await stat(inputPath)).mode & 0o777).toBe(0o600);
    expect((await stat(directory)).mode & 0o777).toBe(0o700);
  }
  const packageValue = JSON.parse(await readFile(inputPath, "utf8"));
  expect(packageValue).toMatchObject({ handoff: { id: receipt.data.handoffId, generation: 1, artifactRefs: [{ artifactId: artifact.id, revision: 1 }] }, artifacts: [{ content: "fixed input", artifact: { revision: 1 } }] });

  const completed = await cli(["usegpt", "handoff", "complete", receipt.data.handoffId, "--claim-token", packageValue.handoff.claimToken, "--generation", "1"], f.environment);
  expect(completed.code, completed.stdout + completed.stderr).toBe(0);
  expect(JSON.parse(completed.stdout)).toMatchObject({ ok: true, data: { status: "completed" } });
}, 15_000);

hubIt("rejects unsafe handoff directories before claiming or writing private content", async () => {
  const f = await fixture();
  const target = join(f.home, "target");
  const link = join(f.home, "link");
  await mkdir(target);
  await symlink(target, link, process.platform === "win32" ? "junction" : "dir");
  const pull = (parent: string) => cli(["usegpt", "handoff", "pull", "--to", "agent:manual", "--handoff-id", "handoff_test", "--output-dir", parent], f.environment);
  const result = await pull(link);
  expect(result.code).toBe(1);
  expect(JSON.parse(result.stdout)).toMatchObject({ ok: false, data: { handoffId: "handoff_test", status: "unclaimed" } });
  expect(await readdir(target)).toEqual([]);
  if (process.platform === "win32") {
    await grantEveryoneRead(target, true);
    const insecure = await pull(target);
    expect(insecure.code).toBe(1);
    expect(JSON.parse(insecure.stdout)).toMatchObject({
      ok: false, data: { handoffId: "handoff_test", status: "unclaimed" },
      error: { kind: "pull-failed", message: expect.stringContaining("access controls must be private") },
    });
    expect(await readdir(target)).toEqual([]);
  }
});

hubIt("dispatches hub operations over the built MCP stdio entry", async () => {
  const f = await fixture();
  const child = spawn(process.execPath, [resolve("dist/cli/main.js"), "mcp", "serve", "--chatgpt"], { cwd: dirname(f.home), env: f.environment, stdio: ["pipe", "pipe", "pipe"] });
  const messages: Array<Record<string, unknown>> = []; let buffer = "", stderr = "";
  child.stderr.on("data", chunk => { stderr += chunk.toString(); });
  child.stdout.on("data", chunk => { buffer += chunk; const lines = buffer.split("\n"); buffer = lines.pop() ?? ""; for (const line of lines) if (line.trim()) messages.push(JSON.parse(line)); });
  const send = (value: unknown) => child.stdin.write(`${JSON.stringify(value)}\n`);
  const wait = async (id: number) => {
    const deadline = Date.now() + 5_000;
    while (Date.now() < deadline) { const message = messages.find(m => m.id === id); if (message) return message; await new Promise(r => setTimeout(r, 10)); }
    throw new Error(`No MCP response ${id}: ${stderr}`);
  };
  try {
    send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "hub-test", version: "1" } } }); expect(await wait(1)).toMatchObject({ result: { serverInfo: { name: "UseGPT" }, instructions: expect.stringContaining("文件编号") } });
    send({ jsonrpc: "2.0", method: "notifications/initialized" });
    send({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "usegpt_project_create", arguments: { name: "MCP project" } } });
    const created = await wait(2);
    expect(created).toMatchObject({ result: { isError: false, structuredContent: { ok: true, capability: "usegpt.project.create", data: { name: "MCP project" } } } });
    const { structuredContent } = created.result as { structuredContent: { data: { id: string } } };
    send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "usegpt_save_text", arguments: { projectId: structuredContent.data.id, name: "hello.md", content: "你好，ArkSpace" } } });
    const savedPath = join(f.home, "Saved files", "MCP project", "hello.md");
    expect(await wait(3)).toMatchObject({ result: { isError: false, content: [{ type: "text", text: expect.stringContaining(savedPath) }], structuredContent: { ok: true, data: { savedPath, id: expect.any(String), revision: 1 } } } });
    expect(await readFile(savedPath, "utf8")).toBe("你好，ArkSpace");
    for (const [id, content, filename] of [[4, "original", "report.md"], [5, "changed", "report (2).md"], [6, "changed", "report (2).md"]] as const) {
      send({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "usegpt_save_text", arguments: { name: "report.md", content } } });
      const path = join(f.home, "Saved files", filename);
      expect(await wait(id)).toMatchObject({ result: { structuredContent: { data: { savedPath: path } } } });
      expect(await readFile(path, "utf8")).toBe(content);
    }
    const folder = join(f.home, "Saved files");
    send({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "usegpt_save_text", arguments: { subdirectory: "docs/research", name: "notes.md", content: "complete" } } });
    expect(await wait(7)).toMatchObject({ result: { structuredContent: { data: { savedPath: join(folder, "docs", "research", "notes.md") } } } });
    await writeFile(join(folder, "occupied"), "keep");
    send({ jsonrpc: "2.0", id: 8, method: "tools/call", params: { name: "usegpt_save_text", arguments: { subdirectory: "occupied", name: "notes.md", content: "recover me" } } });
    expect(await wait(8)).toMatchObject({ result: { content: [{ text: expect.stringContaining("写入保存目录失败") }], structuredContent: { data: { revision: 1, fileSaveStatus: "library-only" } } } });
    expect(await readFile(join(folder, "occupied"), "utf8")).toBe("keep");
  } finally { child.kill("SIGTERM"); }
});
