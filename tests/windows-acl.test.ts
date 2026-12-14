import { spawn } from "node:child_process";
import { join, parse } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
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
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  Object.assign(store, initialStore);
});

it("fails closed without disclosing a path when the ACL inspector cannot start", async () => {
  const { spawn: launch } = await vi.importActual<typeof import("node:child_process")>("node:child_process");
  vi.stubEnv("SystemRoot", process.cwd());
  store.readable = false;
  vi.mocked(spawn).mockImplementationOnce(() => launch(join(process.cwd(), "missing-acl-tool.exe")));
  await expect(assertPrivateWindowsPaths(join(process.cwd(), "private-fixture"))).rejects.toMatchObject({
    reason: "unavailable", message: "Cannot verify Windows access controls.",
  });
  expect(spawn).toHaveBeenCalledOnce();
  expect(vi.mocked(spawn).mock.calls[0]?.[0]).toBe(join(process.cwd(), "System32", "WindowsPowerShell", "v1.0", "powershell.exe"));
});

it.each(["publisher", "link"])("rejects a Store package with an invalid %s before execution", async kind => {
  vi.stubEnv("SystemRoot", process.cwd());
  if (kind === "link") store.linked = true;
  else store.publisher = "CN=Untrusted";
  await expect(assertPrivateWindowsPaths(process.cwd())).rejects.toMatchObject({ reason: "unavailable" });
  expect(spawn).not.toHaveBeenCalled();
});

it("uses one inspector for successive checks and observes a changed verdict on the same path", async () => {
  const { spawn: launch } = await vi.importActual<typeof import("node:child_process")>("node:child_process");
  vi.stubEnv("SystemRoot", process.cwd());
  const path = join(process.cwd(), "private-fixture-你好");
  const script = `
    let count = 0;
    require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
      if (Buffer.from(line, 'base64').toString('utf16le') !== process.argv[1]) process.exit(1);
      console.log(++count === 1 ? 'private' : 'unsafe');
    });
  `;
  vi.mocked(spawn).mockImplementationOnce(() => launch(process.execPath, ["-e", script, path]));
  const inspector = new WindowsAclInspector();
  try {
    await inspector.check(path);
    await expect(inspector.check(path)).rejects.toMatchObject({ reason: "unsafe", message: "Windows access controls must be private." });
  } finally { await inspector.close(); }
  expect(spawn).toHaveBeenCalledOnce();
  expect(vi.mocked(spawn).mock.calls[0]?.[0]).toBe(join(parse(process.cwd()).root, "Program Files", "WindowsApps", store.name, "pwsh.exe"));
  expect(JSON.stringify(vi.mocked(spawn).mock.calls)).not.toContain("private-fixture");
});
