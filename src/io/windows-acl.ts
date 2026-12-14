import { execFile } from "node:child_process";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";

// Windows PowerShell 5.1 exposes native security descriptors through .NET.
// Use SIDs so the policy is independent of the machine's display language.
const inspectAcl = `
$ErrorActionPreference = 'Stop'
$user = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$trusted = @($user, 'S-1-5-18', 'S-1-5-32-544') # current user, SYSTEM, Administrators
foreach ($path in $env:ARKS_ACL_PATHS.Split('|')) {
  $attributes = [IO.File]::GetAttributes($path)
  if ($attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) { exit 1 }
  if ($attributes.HasFlag([IO.FileAttributes]::Directory)) {
    $acl = [IO.Directory]::GetAccessControl($path)
  } else {
    $acl = [IO.File]::GetAccessControl($path)
  }
  $descriptor = [Security.AccessControl.RawSecurityDescriptor]::new($acl.GetSecurityDescriptorBinaryForm(), 0)
  if ($descriptor.Owner.Value -ne $user -or $null -eq $descriptor.DiscretionaryAcl) { exit 1 }
  $userAccess = $false
  foreach ($ace in $descriptor.DiscretionaryAcl) {
    if ($ace.AceType -eq 'AccessDenied') { continue }
    if ($ace.AceType -ne 'AccessAllowed') { exit 1 }
    $sid = $ace.SecurityIdentifier.Value
    $inheritOnly = $ace.AceFlags.HasFlag([Security.AccessControl.AceFlags]::InheritOnly)
    if ($inheritOnly -and $sid -eq 'S-1-3-0') { continue } # CREATOR OWNER
    if ($trusted -notcontains $sid) { exit 1 }
    if (!$inheritOnly -and $sid -eq $user -and ($ace.AccessMask -band 1)) { $userAccess = $true }
  }
  if (!$userAccess) { exit 1 }
}
[Console]::WriteLine('private')`;

export async function assertPrivateWindowsPaths(...paths: string[]): Promise<void> {
  const root = process.env.SystemRoot ?? process.env.SYSTEMROOT;
  if (!root || !isAbsolute(root) || !paths.length || paths.some(path => !isAbsolute(path) || path.includes("|"))) {
    throw new Error("Cannot verify Windows access controls.");
  }
  const executable = join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  // Pass paths as data, never as PowerShell source. Suppress any raw diagnostic.
  const result = await promisify(execFile)(executable, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", inspectAcl], {
    env: { SystemRoot: root, windir: root, ARKS_ACL_PATHS: paths.join("|") },
    windowsHide: true, timeout: 3_000, maxBuffer: 4096,
  }).catch(() => undefined);
  if (result?.stdout.trim() !== "private") throw new Error("Windows access controls must be private.");
}
