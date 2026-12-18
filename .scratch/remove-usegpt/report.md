# UseGPT retirement verification

2026-12-18 · Linux x64 · Node v24.22.2 · npm 12.2.2

The implementation through `5ad161b` is based on local `main` at `f911646`. The original Agent and Setup development branch remains at `08e934c`. The independent reference-counting and stdio EOF fixes were carried over as `214bed1` and `63ea020`.

## Result

- Nine canonical Skills ship in the package. Research covers single-file Markdown and standalone HTML delivery, embedded CSS/SVG and attachment preservation.
- The CLI exposes 42 default stdio tools. All 84 generic Protocol v1 schema files match `main` byte for byte. The 70 UseGPT schemas on `main` were removed.
- Setup has five menu entries, three initial goals and six services. Doctor uses the same six services.
- The installed schema parsed the existing local configuration in memory and accepted all 35 archived tool IDs from `v0.3.0` and all 41 from `08e934c` with synthetic aliases. Write tests used isolated fixtures. New configurations omit archived settings. Provider key changes protect both old credential references.
- Historical release links resolve against the corresponding Git tags. All 163 checked local and tagged links in the updated guides, release notes and Research references resolved.

## Evidence

`npm run typecheck`, `npm run validate`, `npm run generate:schemas`, `npm run verify:package`, `npm run test:setup`, `npm run test:hosts` and `git diff --check` passed.

The targeted Vitest scope covered 349 distinct passing cases across 22 files. The first 21-file run retained a stale MCP assertion about attachment registration. The corrected MCP and CLI entry tests and Windows ACL fixtures passed on the current build. The Skill guidance checks passed again after the presentation edit.

- Configuration and credentials covered `config`, `credentials`, `setup`, `setup-management`, `setup-key-tests`, `nitter-setup`, `weknora-config` and `windows-acl`.
- Runtime and diagnostics covered `cli-entry`, `cli-diagnostics`, `x-cli-diagnostics`, `protocol`, `mcp` and `readiness`.
- Workbench checks covered `tui-connections`, `tui-guidance`, `tui-interaction`, `tui-lifecycle`, `tui-verification-feedback` and `tui-workbench`.
- Distribution covered `plugin` and `skill-guidance`. Each name identifies `tests/<name>.test.ts`.

Linux PTY checks passed 146 cases each against source and offline-installed entries. Non-TTY output matched byte for byte. Claude Code 2.1.346 initially skipped the connection probe in an untrusted directory. The host fixture uses an empty temporary workspace, its own Claude profile and a synthetic ArkSpace home. Claude plugin installation, Claude MCP connection, Codex MCP registration, tool invocation, cancellation and clean exit passed.

## Local package and rollback

The ignored local artifact `release/artifacts/arkspace-cli-0.3.0-local-1b008f18.tgz` contains 312 files and occupies 373,826 packed bytes. SHA-256 is `1b008f186db5a40872cc9a850889ee00bad48fbdf51daa9337ddacb19dcc33f1`.

An offline install from that tarball used local dependencies, a temporary npm cache and disabled lifecycle scripts. All installed package members matched the tarball. Checks covered help output, rejected old commands and HTTP options, unsupported capability envelopes, fresh Setup, archived configuration after an unrelated key addition, Doctor, MCP initialization and discovery, `monitor_list`, three rejected retired calls and EOF shutdown.

A before/after comparison around package and host verification matched 7,945 file hashes across named documents, private library data, ArkSpace configuration and the global CLI installation. The prior P3 tarball still has SHA-256 `3a1e4d240683cae70261ef75a9ad416f238860d3aff63a2dd5c25f2415423243`. See [upgrade and rollback](../../INSTALL.md#upgrading-from-usegpt).

The global installation and services were left in place. No version bump, push, publication, full regression, hosted OS qualification or live provider tests were performed. Native macOS and Windows terminal checks remain outside this Linux run.
