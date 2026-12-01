# ArkSpace

<p>
  <a href="README.zh-CN.md">中文</a> ·
  <a href="INSTALL.md">Install</a> ·
  <a href="docs/architecture.md">Architecture</a> ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

![ArkSpace as a futuristic ark-like workspace containing research, knowledge, workflow, toolbox, planning, and engineering capabilities.](./assets/readme/hero.png)

[![npm](https://img.shields.io/npm/v/%40arkspace%2Fcli?label=%40arkspace%2Fcli)](https://www.npmjs.com/package/@arkspace/cli)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.19-339933?logo=nodedotjs&logoColor=white)](package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Reusable Agent Skills for web evidence, cited research, browser work, and monitoring—backed by one secure local execution boundary when shared Provider access is required.**

ArkSpace gives coding Agents focused operating instructions instead of one oversized prompt. The current repository includes ten canonical Skills and the `arks` CLI, which coordinates Provider credentials, multiple-key rotation, fallback, owned remote resources, and machine-readable results.

## Start in two minutes

### Ask an Agent to install it

Paste this into your coding Agent:

```text
Install ArkSpace from https://github.com/arch3rPro/Ark-Space by following the repository's INSTALL.md. Ask before changing my global packages, Agent configuration, or MCP configuration. Never ask me to paste an API key into this conversation. When credentials are required, stop and ask me to run `arks setup` myself in a trusted local terminal. Verify the CLI, installed Skills, and Provider readiness before declaring success.
```

### Or install it yourself

See the [Roadmap](ROADMAP.md) for current progress and acceptance gates, and the [0.2.0 release notes](release/0.2.0.md) for release evidence.

```bash
npm install --global @arkspace/cli@latest
npx skills@latest add arch3rPro/Ark-Space
```

Then run the credential wizard yourself in a trusted local terminal:

```bash
arks setup
arks doctor
arks web search "agent skills"
```

> **Keep API keys out of Agent chats.** `arks setup` uses hidden terminal input and stores local credentials separately from configuration and state. Environment variables remain available for CI and externally managed secrets.

See [INSTALL.md](INSTALL.md) for host-specific installation, verification, update, uninstall, MCP, and credential details. The CLI updater shipped in 0.1.5. Install the released CLI with `@latest`, verify with `arks --version` (0.2.0), and update Skills separately.

### Check and update installed Skills

For Skills installed through the Skills CLI:

```bash
npx skills@latest check   # Check for available Skill updates
npx skills@latest update  # Manually update installed Skills
```

These commands apply to Skills tracked by the installer, not just ArkSpace. Back up local edits before updating; `npx` may download the tool and write its cache. CLI updates are separate, and native Codex/Claude plugins use their host's plugin update mechanism.

## Choose the Skill by outcome

| Skill | Use it to… |
| --- | --- |
| [`askme`](skills/askme/SKILL.md) | Clarify consequential requirements, preserve agreed constraints, and correct execution drift. |
| [`notes`](skills/notes/SKILL.md) | Write a finished, retrievable note from research results, with sourced facts and a lint check. |
| [`web`](skills/web/SKILL.md) | Find, retrieve, map, crawl, or extract public Web and implementation evidence. |
| [`research`](skills/research/SKILL.md) | Produce a bounded, cited synthesis from supplied evidence, targeted investigation, or hosted Research. |
| [`browser`](skills/browser/SKILL.md) | Inspect or change dynamic page state in an owned remote browser session. |
| [`monitor`](skills/monitor/SKILL.md) | Manage recurring searches and site-change checks beyond the current session. |
| [`weknora`](skills/weknora/SKILL.md) | Search, import, and answer questions over a WeKnora knowledge base through its REST API. |
| [`x-search`](skills/x-search/SKILL.md) | Read X posts, threads, profiles and timelines through your own Nitter instance. |
| [`usegpt`](skills/usegpt/SKILL.md) | Save ChatGPT reports and attachments by name in a local folder selected in `arks setup usegpt`. Set the default storage location in `arks setup usegpt` and ask ChatGPT to save to a subfolder such as `docs/research`. Remote agents can find and read saved text through the optional read-only HTTP MCP endpoint. |
| [`gh-repo`](skills/gh-repo/SKILL.md) | Analyze GitHub project architecture, maturity, and borrowing tradeoffs with revision-pinned source evidence; inspect supporting issues/PRs. |

`notes` is guidance plus one Skill-local lint script: drafting needs no tools, and only the lint step needs Node.js 20+. It needs no `arks` CLI, network, credentials, or sibling Skills, and works with any delivery target (local directory, Obsidian, WeKnora); it skips linking and indexing when the target lacks them.

`askme` is guidance-only: it needs conversational follow-up, with no CLI, network, credentials, or sibling Skills. It can be invoked explicitly or selected by the Agent when a consequential ambiguity or execution mismatch needs resolution. Clear tasks proceed directly; alignment does not add a universal approval step.

`research` selects the lightest investigation path that can answer the question. Supplied evidence uses host read tools; exact links, including GitHub files, start with native host fetch tools, and missing sources start with native search. `gh-repo` serves project-level analysis and issue/PR work. Shared ArkSpace calls require the CLI and applicable Provider readiness, and hosted `research.run` requires Exa or Tavily. Guidance loads by task; reports use meaningful visuals, concrete scenarios and readable citations at the requested depth. No sibling Skill, subagent, or document plugin is required.

See the [Skill, Capability, and Provider reference](docs/capabilities.md) for operation identifiers, Provider coverage, fallback behavior, and resource ownership.

### Optional managed WeKnora configuration (0.1.4)

Run `arks setup weknora` in your trusted terminal to manage its API root, masked key, and optional default knowledge base. Authenticated managed verification, list/detail, and search may target a valid localhost, private, or public address without a CIDR exception. They retain URL and address validation, DNS pinning, TLS verification, redirect refusal, no-proxy transport, deadlines, and response bounds. An explicit request to read the configured instance authorizes that network access; HTTP is supported with an informational plaintext-transport warning. The managed path does not join Web search order or fallback.

A manually supplied `WEKNORA_BASE_URL` / `WEKNORA_API_KEY` pair remains independent and needs no CLI. Imports, document/chunk operations, multi-base search, and streamed chat continue using that environment path. See [installation](INSTALL.md) and the [managed guide](skills/weknora/references/managed.md).

### Optional X reading through your own Nitter

`x-search` calls four read-only capabilities (`x.search`, `x.thread`, `x.user`, `x.timeline`) against a Nitter instance you operate. Run `arks setup nitter` to save its address and a masked token, or supply `NITTER_BASE_URL` and `NITTER_API_TOKEN` together. Every call spends your X session quota, and heavy use can get those accounts limited. Tweet text is returned as untrusted data. Nitter is not a Web search Provider. See [ADR 0026](docs/adr/proposed/0026-owned-nitter-instance-x-search.md).

## What the runtime adds

A Skill can remain pure guidance, carry a self-contained script, use an external application, or call a shared ArkSpace capability. `arks` is required only for the last case.

```text
Agent host
  └─ Agent Skill
      ├─ host tools / Skill-local scripts / external tools
      └─ arks invoke <capability> --input <file>
          ├─ Provider-neutral capability handler
          ├─ Exa / Tavily / Firecrawl / SearXNG adapter
          └─ credentials, key pool, fallback, and owned state
```

The shared runtime provides:

- **Stable machine output:** one Protocol v1 JSON envelope on stdout; diagnostics stay on stderr.
- **Credential isolation:** setup happens in a human-controlled terminal, while config and state retain references and non-secret metadata.
- **Multiple-key handling:** transactional round-robin selection, cooldown, disable states, and classified fallback.
- **Honest remote lifecycle:** timeout, cancellation, uncertain acceptance, partial output, and cleanup remain distinct outcomes.
- **Owned resources:** browser sessions and monitors stay bound to the credential that created them and require confirmation for material side effects.
- **One MCP adapter:** `arks mcp serve` exposes the same dispatcher instead of duplicating Provider logic.

## Human and machine entry points

Human-facing commands optimize for discovery:

```bash
arks provider list
arks web fetch "https://example.com/docs"
arks web crawl "https://docs.example.com" --max-pages 20 --max-depth 2
arks code context "current TypeScript SDK usage"
arks research run "compare current agent research APIs" --depth standard
arks browser open "https://example.com"
arks monitor status <monitor-id>
```

Skills use the stable machine boundary:

```bash
arks invoke web.search --input search-request.json
arks invoke research.run --input research-request.json
arks invoke browser.open --input browser-open-request.json
arks invoke monitor.create --input monitor-create-request.json
```

Protocol schemas are published under [`schemas/protocol/v1/`](schemas/protocol/v1/).

## Installation surfaces

- **Portable Skills:** compatible filesystem-based hosts can install the canonical `skills/` tree with the Agent Skills installer.
- **Claude Code plugin:** the repository marketplace manifest references canonical Skills directly.
- **Codex plugin metadata:** `.codex-plugin/plugin.json` points to the same canonical directory.
- **MCP stdio:** Claude Code, Codex, and other MCP hosts can register `arks mcp serve` when tool discovery is useful.

There are no generated plugin mirrors. Routine Skill changes update the canonical source; plugin version metadata changes only during an explicit release.

## Security model

- Never enter API keys in an Agent question, chat message, command argument, fixture, or tracked file.
- `arks setup` writes local keys to the user-level `credentials.json` file with restrictive permissions where supported.
- Explicit environment variables override locally stored values.
- `config.json` stores credential references; `state.json` stores anonymous key IDs and lifecycle metadata.
- Browser and monitor mutations require explicit confirmation; cleanup and uncertain remote outcomes remain visible.

The local credential file contains plaintext secrets and is not an operating-system keychain. Read [ADR 0009](docs/adr/accepted/0009-local-credential-setup.md) and [Security Policy](SECURITY.md) before choosing a credential strategy for a managed environment.

## Release status and limits

Version 0.2.0 was released on 2026-11-06. Install with `npm install --global @arkspace/cli@latest` and verify the installed version with `arks --version` (expected: `0.2.0`). See [0.2.0 release notes](release/0.2.0.md) and the [Roadmap](ROADMAP.md). Version 0.1.7 remains the historical comparison baseline; 0.1.5 introduced the manual CLI updater.

Setup currently has six menu entries: Search, Social media, Knowledge, Tools, Settings, and Exit. It manages seven service contexts: four Web providers (Exa, Tavily, Firecrawl, SearXNG), WeKnora, UseGPT, and Nitter. Search Order is a pseudo-context on the Search strip, not an eighth service. Automated Linux PTY coverage does not establish human usability, live-service behavior, or hosted Windows/macOS terminal qualification. See [ADR 0016](docs/adr/accepted/0016-tui-provider-setup.md), [ADR 0017](docs/adr/accepted/0017-workbench-modal-setup.md), [ADR 0023](docs/adr/accepted/0023-pi-tui-setup-engine.md), and [ADR 0024](docs/adr/accepted/0024-workbench-presentation-contract.md) for the interaction, security, engine, and presentation decisions.

Build the checkout as described in [INSTALL.md](INSTALL.md#source-development), then run `node dist/cli/main.js setup` (or append `exa`, `tavily`, `firecrawl`, or `searxng`) without replacing your global installation. Existing credential preview, environment precedence, ownership guards, narrow per-instance CIDR consent, live-test consent, cancellation, and terminal restoration remain as specified in the setup contract.

Current source also shares local readiness between Setup and `doctor`, excludes disabled/cooling credentials from scheduling readiness, and supports `node dist/cli/main.js doctor --service <id> --json` for any of the seven services. Connection-only installations can pass their own readiness check. These are local checks, not live validation; UseGPT additionally checks its local Hub/Tunnel processes. Esc cancels active connection verification or service-command waits, and interrupted service changes require a status recheck. These additions have not been published; see [installation and readiness](INSTALL.md#readiness-and-optional-live-tests). Empty standalone setup also offers a Cancel-default goal chooser (`g` reopens it); service pages explain capability coverage and the next step. Goal selection only navigates and does not configure or contact a service.

The current source also checks the official UseGPT Tunnel client before starting. If it is missing on Linux x64/ARM64, selecting Tunnel in Setup offers a Cancel-default, SHA-256-verified installation of pinned v0.0.21 and then starts the service. macOS uses the official Homebrew tap; other platforms receive manual instructions. Opening Setup stays offline. See [Tunnel client preparation](INSTALL.md#usegpt-tunnel-client-current-source).

Current limits:

- Node.js 22.19.0 or newer and a local host with shell, network, and persistent user storage are required. UseGPT Artifact Hub storage uses unflagged `node:sqlite`.
- Exa, Tavily, and Firecrawl operations require the applicable account and may incur Provider charges; SearXNG search instead requires an explicitly configured instance.
- Keyless Exa MCP access and Tavily/Firecrawl OAuth are research topics, not implemented authentication backends.
- Current progress and remaining acceptance gates are tracked in the [Roadmap](ROADMAP.md); historical migration backlog entries are not current implementation status.
- This release does not declare replacement cutover of the existing ArkSpace project; broader host, platform, and real-Provider qualification remains separate.

## Project guide

| Need | Read |
| --- | --- |
| Install, verify, update, or uninstall | [Installation](INSTALL.md) |
| Understand boundaries and execution models | [Architecture](docs/architecture.md) |
| Current progress and next acceptance gates | [Roadmap](ROADMAP.md) |
| Review migration history and cutover gates | [Migration plan](docs/migration.md) |
| Inspect 0.1 evidence and blockers | [Version 0.1 evidence](docs/migration/v1-evidence.md) |
| Record real-use friction and improvement evidence | [Field Testing Log](docs/field-testing.md) |
| Add or design a Skill | [Adding Skills](docs/adding-skills.md) |
| Configure MCP stdio | [MCP transport](docs/mcp.md) |
| Check intended host and OS support | [Platform Support](docs/platform-support.md) |
| Understand maintenance and release rules | [Maintenance](docs/maintenance.md) |

## Development

```bash
git clone https://github.com/arch3rPro/Ark-Space.git
cd Ark-Space
npm install
npm run check
```

Read [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md) before changing the project. Security reports follow [SECURITY.md](SECURITY.md).

## License

ArkSpace is available under the [MIT License](LICENSE).
