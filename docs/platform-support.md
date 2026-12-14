# Platform Support

## Initial target

The first ArkSpace release targets local coding-agent environments that can:

- discover Agent Skills from the filesystem;
- execute local commands;
- access configured Provider endpoints;
- persist user-level configuration and state;
- request approval before installing software or causing material side effects.

Claude Code and Codex CLI are intended targets through both portable Skill installation and native plugin installation, but support is not claimed until installed-entry tests pass.

## Operating systems

The `arks` distribution and state model must pass on:

| Platform | Required evidence |
| --- | --- |
| macOS arm64 and x64 | CI on `macos-14` arm64 and `macos-15-intel`; release evidence still needs install, PATH, config/state, subprocess, network, and uninstall |
| Linux x64 and arm64 | CI on `ubuntu-latest` and `ubuntu-24.04-arm`; release evidence still needs install, XDG paths, permissions, signals, network, and uninstall |
| Windows x64 | CI on `windows-latest`; release evidence still needs install, PATH, AppData paths, locking, cancellation, network, and uninstall |

### Private files and UseGPT processes

On Windows, the Web response cache and UseGPT handoff packages use PowerShell to inspect filesystem access controls. The current user must own the directory and files and have a read grant. Windows can assign ownership to local Administrators when the active token has that default owner. In this case the token must also have the Administrator role and the user's own SID must have an applicable Full Control grant, either explicit or inherited. All grants are restricted to the current user, Local System and local Administrators, with an exception for inherit-only Creator Owner. The inspector reads fresh permissions before writing private content. An unsafe descriptor or unavailable inspection stops the operation.

The CLI looks for PowerShell 7 in the system drive's standard Program Files location and then in readable Microsoft PowerShell x64 packages under WindowsApps. It checks the package manifest identity and rejects linked paths. If neither installation is available, the CLI uses Windows PowerShell 5.1 in System32. Each inspection has a three-second deadline, including initial discovery and startup.

Local Hub storage and manual handoff commands run independently of the [POSIX Worker](usegpt-worker.md). The current daemon requires a Unix socket with a path of at most 100 UTF-8 bytes, including `/.daemon/hub.sock`. The Worker also requires POSIX process groups and owner-controlled permissions.

## Node runtime

ArkSpace requires a preinstalled Node.js runtime at version 22.19.0 or newer. This matches the package engine requirement and the current `pi-tui` dependency. CI exercises Node.js 22 and 24 on Linux, with Node.js 22 as the cross-operating-system baseline. npm and `npx` must expose identical machine-protocol behavior; no standalone executable is currently distributed.

## Hosted and restricted environments

A local CLI dependency does not work unchanged in hosts without shell execution, network access, persistent state, or runtime installation. ArkSpace does not claim those environments in the first release. A future connector, hosted API, or MCP transport requires its own security and lifecycle design.

## Plugin installation

Claude Code and Codex manifests reference canonical Skills directly. Routine development loads repository source and requires no Codex plugin build. A versioned release tests installation from the exact tag or source revision that the marketplace will expose. Repository CI is necessary evidence but does not by itself establish installed-host support.

Host support requires evidence for discovery, CLI availability, Skill invocation, upgrade, and uninstall. Manifest validation alone is insufficient.

## Skill portability

Guidance-only and self-contained Skills may support more hosts than `arks`-dependent Skills. Each Skill declares its own compatibility instead of inheriting a project-wide claim.
