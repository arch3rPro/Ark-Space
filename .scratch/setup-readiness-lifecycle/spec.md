# Setup readiness and operation lifecycle

Status: completed

## Task and completion

Complete the second setup improvement batch: share local readiness semantics between setup and doctor; support all seven service contexts in diagnostics; isolate connection-load failures; cancel connection verification and bound UseGPT service command waits; prevent callbacks from updating a closed terminal.

## Contracts

- `arks doctor [--service exa|tavily|firecrawl|searxng|weknora|nitter|usegpt] [--json]` remains a human CLI diagnostic, outside Protocol v1. Its JSON retains `ok` and `checks`; readiness is local configuration/scheduling evidence, never a live verification claim. Without a selector, any locally ready service is sufficient; with a selector, that service must be ready. Invalid selectors fail before reading configuration. Config errors and per-service errors are redacted.
- Provider readiness excludes unavailable, disabled, and cooling keys/instances; config completeness, local readiness and live verification remain distinct. Connection environment-pair and managed-reference rules remain unchanged. UseGPT readiness additionally requires its local Hub/Tunnel processes.
- Connection loading returns independent values/errors. One invalid external pair must not hide unrelated providers/connections or their repair pages.
- Nitter verification has one total deadline across health/tools, no retries and no search. Cancellation stops further requests and remains distinct from timeout.
- Setup owns verification aborts. Esc cancels the active operation; Ctrl-C/termination closes the TUI and aborts active work. Closed dispatch/render paths ignore late callbacks; owned pending tasks settle before setup returns.
- UseGPT command cancellation/timeout terminates only the owned CLI child, bounds cleanup, and never claims rollback of service side effects. Interrupted starts/stops report uncertain outcome and require local status recheck.

## Placement and verification

Shared local diagnostics live under `src/diagnostics/`; TUI remains an adapter over these values. No provider/protocol/persistence schema changes. Start with focused readiness/connection/service tests and TypeScript checking, then built CLI diagnostics and Linux source/offline-installed PTY checks. Add shared-boundary/full checks only as justified by final scope. No real credentials, live providers, releases or global installation changes.
