import { spawn } from "node:child_process";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, parse } from "node:path";
import { createInterface } from "node:readline";

// Only the fixed script goes on the command line. Paths travel as UTF-16LE
// data and every request reads a fresh security descriptor from the filesystem.
const inspectAcl = `
$ErrorActionPreference = 'Stop'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$user = $identity.User.Value
$admins = 'S-1-5-32-544'
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
$adminOwner = $identity.Owner.Value -eq $admins -and $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$trusted = @($user, 'S-1-5-18', $admins)
$full = [int][Security.AccessControl.FileSystemRights]::FullControl
function Test-Private([string]$path) {
  $attributes = [IO.File]::GetAttributes($path)
  if ($attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) { return $false }
  $directory = $attributes.HasFlag([IO.FileAttributes]::Directory)
  if ($PSVersionTable.PSEdition -eq 'Core') {
    $info = if ($directory) { [IO.DirectoryInfo]::new($path) } else { [IO.FileInfo]::new($path) }
    $acl = [IO.FileSystemAclExtensions]::GetAccessControl($info)
  } elseif ($directory) {
    $acl = [IO.Directory]::GetAccessControl($path)
  } else {
    $acl = [IO.File]::GetAccessControl($path)
  }
  $descriptor = [Security.AccessControl.RawSecurityDescriptor]::new($acl.GetSecurityDescriptorBinaryForm(), 0)
  $owner = $descriptor.Owner.Value
  if ($null -eq $descriptor.DiscretionaryAcl) { return $false }
  if ($owner -ne $user -and !($adminOwner -and $owner -eq $admins)) { return $false }
  $required = if ($owner -eq $user) { 1 } else { $full }
  $userAccess = $false
  foreach ($ace in $descriptor.DiscretionaryAcl) {
    $inheritOnly = $ace.AceFlags.HasFlag([Security.AccessControl.AceFlags]::InheritOnly)
    if ($ace.AceType -eq 'AccessDenied') {
      if (!$inheritOnly -and ($ace.AccessMask -band $required)) { return $false }
      continue
    }
    if ($ace.AceType -ne 'AccessAllowed') { return $false }
    $sid = $ace.SecurityIdentifier.Value
    if ($inheritOnly -and $sid -eq 'S-1-3-0') { continue }
    if ($trusted -notcontains $sid) { return $false }
    if (!$inheritOnly -and $sid -eq $user -and ($ace.AccessMask -band $required) -eq $required) { $userAccess = $true }
  }
  return $userAccess
}
while ($null -ne ($line = [Console]::ReadLine())) {
  $paths = [Text.Encoding]::Unicode.GetString([Convert]::FromBase64String($line))
  foreach ($path in $paths.Split('|')) {
    if (!(Test-Private $path)) { [Console]::WriteLine('unsafe'); exit 1 }
  }
  [Console]::WriteLine('private')
}`;

export class WindowsAclError extends Error {
  constructor(readonly reason: "unsafe" | "unavailable") {
    super(reason === "unsafe" ? "Windows access controls must be private." : "Cannot verify Windows access controls.");
  }
}

function installedPath(parent: string, name: string, directory: boolean) {
  const path = join(parent, name);
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (!info) return undefined;
  if (info.isSymbolicLink() || !(directory ? info.isDirectory() : info.isFile())) throw new WindowsAclError("unavailable");
  return path;
}

function packagedShell(programFiles: string) {
  // The OS protects staged MSIX files. Check the manifest in the same package
  // as the executable, independently of PATH, app aliases and the parent shell.
  const apps = installedPath(programFiles, "WindowsApps", true);
  if (!apps) return undefined;
  const names = readdirSync(apps).filter(name => /^Microsoft\.PowerShell_7\.\d+\.\d+\.\d+_x64__8wekyb3d8bbwe$/.test(name));
  for (const name of names.sort((a, b) => b.localeCompare(a, "en", { numeric: true }))) {
    const folder = installedPath(apps, name, true);
    if (!folder) continue;
    const manifest = installedPath(folder, "AppxManifest.xml", false);
    if (!manifest) continue;
    const identity = readFileSync(manifest, "utf8").match(/<Identity\s[^>]*>/)?.[0];
    if (!identity || !/\bName="Microsoft\.PowerShell"/.test(identity)
      || !/\bPublisher="CN=Microsoft Corporation, O=Microsoft Corporation, L=Redmond, S=Washington, C=US"/.test(identity)
      || !/\bProcessorArchitecture="x64"/i.test(identity)
      || !identity.includes(`Version="${name.split("_")[1]}"`)) throw new WindowsAclError("unavailable");
    const executable = installedPath(folder, "pwsh.exe", false);
    if (executable) return executable;
  }
  return undefined;
}

function inspectorExecutable(root: string) {
  const inbox = join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const programFiles = installedPath(parse(root).root, "Program Files", true);
  if (!programFiles) return inbox;
  const powershell = installedPath(programFiles, "PowerShell", true);
  const stable = powershell && installedPath(powershell, "7", true);
  const executable = stable && installedPath(stable, "pwsh.exe", false);
  if (executable) return executable;
  try { return packagedShell(programFiles) ?? inbox; }
  catch (error) {
    // Windows may deny enumeration of WindowsApps to a standard user.
    if (["EACCES", "EPERM"].includes((error as NodeJS.ErrnoException).code ?? "")) return inbox;
    throw error;
  }
}

function startInspector() {
  const root = process.env.SystemRoot ?? process.env.SYSTEMROOT;
  if (!root || !isAbsolute(root)) throw new WindowsAclError("unavailable");
  const system = join(root, "System32");
  const executable = inspectorExecutable(root);
  const child = spawn(executable, ["-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(inspectAcl, "utf16le").toString("base64")], {
    env: {
      SystemRoot: root, windir: root, SystemDrive: parse(root).root.slice(0, -1),
      ComSpec: join(system, "cmd.exe"), PATH: system, PSModulePath: join(dirname(executable), "Modules"),
      TEMP: process.env.TEMP, TMP: process.env.TMP, USERPROFILE: process.env.USERPROFILE,
      APPDATA: process.env.APPDATA, LOCALAPPDATA: process.env.LOCALAPPDATA,
      POWERSHELL_TELEMETRY_OPTOUT: "1", POWERSHELL_UPDATECHECK: "Off",
    },
    cwd: system, windowsHide: true, stdio: ["pipe", "pipe", "ignore"],
  });
  const reader = createInterface({ input: child.stdout });
  const lines = reader[Symbol.asyncIterator]();
  const closed = new Promise<void>(resolve => child.once("close", () => {
    reader.close();
    resolve();
  }));
  child.on("error", () => reader.close());
  child.stdin.on("error", () => child.kill());
  return { child, lines, closed };
}

// One short-lived inspector per cache transaction or handoff. Calls are
// sequential, including the recheck inside the lock and each pre-write check.
export class WindowsAclInspector {
  private session?: ReturnType<typeof startInspector>;

  async check(...paths: string[]): Promise<void> {
    if (!paths.length || paths.some(path => !isAbsolute(path) || /[|\0]/.test(path))) throw new WindowsAclError("unavailable");
    try {
      const deadline = performance.now() + 3_000;
      const { child, lines } = this.session ??= startInspector();
      const timer = setTimeout(() => child.kill(), Math.max(1, deadline - performance.now()));
      try {
        child.stdin.write(Buffer.from(paths.join("|"), "utf16le").toString("base64") + "\n");
        const reply = await lines.next();
        if (reply.value === "unsafe") throw new WindowsAclError("unsafe");
        if (child.killed || reply.done || reply.value !== "private") throw new WindowsAclError("unavailable");
      } finally { clearTimeout(timer); }
    } catch (error) {
      if (error instanceof WindowsAclError) throw error;
      throw new WindowsAclError("unavailable");
    }
  }

  async close(): Promise<void> {
    if (!this.session) return;
    const { child, closed } = this.session;
    child.stdin.end();
    const timer = setTimeout(() => child.kill(), 3_000);
    try { await closed; } finally { clearTimeout(timer); }
  }
}

export async function assertPrivateWindowsPaths(...paths: string[]): Promise<void> {
  const inspector = new WindowsAclInspector();
  try { await inspector.check(...paths); }
  finally { await inspector.close(); }
}
