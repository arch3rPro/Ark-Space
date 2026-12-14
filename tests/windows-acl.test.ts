import { spawn } from "node:child_process";
import { join, parse } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { assertPrivateWindowsPaths, WindowsAclInspector } from "../src/io/windows-acl.js";

vi.mock("node:child_process", async importOriginal => {
  const child = await importOriginal<typeof import("node:child_process")>();
  return { ...child, spawn: vi.fn(child.spawn) };
});

const store = vi.hoisted(() => ({
  name: "Microsoft.PowerShell_7.7.1.0_x64__8wekyb3d8bbwe",
  publisher: "CN=Microsoft Corporation, O=Microsoft Corporation, L=Redmond, S=Washington, C=US",
  linked: false,
  readable: true,
}));
vi.mock("node:fs", () => ({
  lstatSync: (path: string) => {
    if (path.endsWith("PowerShell")) return undefined;
    const file = path.endsWith(".exe") || path.endsWith(".xml");
    return { isDirectory: () => !file, isFile: () => file, isSymbolicLink: () => store.linked && path.endsWith(".exe") };
  },
  readdirSync: () => {
    if (!store.readable) throw Object.assign(new Error("Access denied"), { code: "EACCES" });
    return ["Other.Package", store.name];
  },
  readFileSync: () => `<Identity Name="Microsoft.PowerShell" Publisher="${store.publisher}" Version="7.7.1.0" ProcessorArchitecture="x64" />`,
}));

const initialStore = { ...store };
const systemRoot = process.env.SystemRoot ?? process.env.SYSTEMROOT ?? process.cwd();
beforeEach(() => { vi.stubEnv("SystemRoot", systemRoot); });
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  Object.assign(store, initialStore);
});

it("fails closed without disclosing a path when the ACL inspector cannot start", async () => {
  const { spawn: launch } = await vi.importActual<typeof import("node:child_process")>("node:child_process");
  store.readable = false;
  vi.mocked(spawn).mockImplementationOnce(() => launch(join(process.cwd(), "missing-acl-tool.exe")));
  await expect(assertPrivateWindowsPaths(join(process.cwd(), "private-fixture"))).rejects.toMatchObject({
    reason: "unavailable", message: "Cannot verify Windows access controls.",
  });
  expect(spawn).toHaveBeenCalledOnce();
  expect(vi.mocked(spawn).mock.calls[0]?.[0]).toBe(join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"));
});

it.each(["publisher", "link"])("rejects a Store package with an invalid %s before execution", async kind => {
  if (kind === "link") store.linked = true;
  else store.publisher = "CN=Untrusted";
  await expect(assertPrivateWindowsPaths(process.cwd())).rejects.toMatchObject({ reason: "unavailable" });
  expect(spawn).not.toHaveBeenCalled();
});

it("uses one inspector for successive checks and observes a changed verdict on the same path", async () => {
  const { createHash } = await import("node:crypto");
  const path = join(process.cwd(), "private-fixture 你好-😀");
  // Check the exact bytes on both requests without putting the path in the fixture's argv.
  const digest = createHash("sha256").update(path, "utf16le").digest("hex");
  const script = `
    const { createHash } = require('node:crypto');
    let count = 0;
    const input = require('node:readline').createInterface({ input: process.stdin });
    input.on('line', line => {
      const bytes = Buffer.from(line, 'base64');
      if (createHash('sha256').update(bytes).digest('hex') !== process.argv[1]) process.exit(42);
      console.log(++count === 1 ? 'private' : 'unsafe');
    });
    input.on('close', () => { if (count !== 2) process.exitCode = 43; });
  `;
  const fixture = await mockInspector(script, digest);
  const inspector = new WindowsAclInspector();
  try {
    await inspector.check(path);
    await expect(inspector.check(path)).rejects.toMatchObject({ reason: "unsafe", message: "Windows access controls must be private." });
  } finally { await inspector.close(); }
  expect(fixture.exitCode).toBe(0);
  expect(spawn).toHaveBeenCalledOnce();
  expect(vi.mocked(spawn).mock.calls[0]?.[0]).toBe(join(parse(systemRoot).root, "Program Files", "WindowsApps", store.name, "pwsh.exe"));
  expect(JSON.stringify(vi.mocked(spawn).mock.calls)).not.toContain("private-fixture");
});

it.each([
  ["empty", ""], ["partial", "priv"], ["invalid", "unexpected\n"],
] as const)("fails closed on %s inspector output", async (_kind, reply) => {
  const fixture = await mockInspector(`process.stdin.once('data', () => process.stdout.end(${JSON.stringify(reply)}, () => process.exit(0)))`);
  await expect(assertPrivateWindowsPaths(join(process.cwd(), "private-fixture"))).rejects.toMatchObject({
    reason: "unavailable", message: "Cannot verify Windows access controls.",
  });
  expect(fixture.exitCode).toBe(0);
  expect(spawn).toHaveBeenCalledOnce();
});

async function mockInspector(script: string, ...args: string[]) {
  const { spawn: launch } = await vi.importActual<typeof import("node:child_process")>("node:child_process");
  const fixture: { exitCode?: number | null } = {};
  vi.mocked(spawn).mockImplementationOnce(() => {
    // Keep the actual Windows system root and isolate the child from worker-specific variables.
    const child = launch(process.execPath, ["-e", script, ...args], { env: { SystemRoot: systemRoot } });
    child.once("close", code => { fixture.exitCode = code; });
    return child;
  });
  return fixture;
}
