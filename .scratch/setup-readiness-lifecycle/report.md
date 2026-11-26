# Setup readiness and lifecycle report

Status: completed

## Implemented behavior

- `doctor --service <id> --json` supports all seven setup services. Unfiltered success means at least one locally ready service; selected success requires that service. Service checks retain the CLI JSON's `ok`/`checks` shape and add `configured`, `ready`, `status`, `evidence: "local"` and applicable eligible counts. Invalid selectors are checked before configuration access.
- Setup and doctor use shared readiness functions and connection snapshots under `src/diagnostics/`. Disabled, unavailable and cooling credentials/instances cannot count as schedulable. Connection-only installations can pass. UseGPT additionally checks local Hub/Tunnel status. No local check is represented as remote verification.
- Independent connection loading fences malformed external pairs and reports fixed, non-secret errors on the affected page. A failed shared provider snapshot leaves connection pages usable. Empty SearXNG edit/remove paths are guarded.
- Nitter verification uses one total health/tools deadline, passes cancellation through the pinned HTTP transport, never starts tools after cancellation, and rejects reflected token bodies.
- Setup tracks owned asynchronous tasks, aborts active verification on Esc/Ctrl-C/termination, ignores callbacks after terminal restoration, and waits for pending owned tasks before returning.
- UseGPT selected and combined service commands share bounded child execution: 15 seconds plus at most one second for termination escalation. Interruption kills only the owned CLI child and reports uncertainty about service side effects; it does not claim daemon/tunnel rollback. The setup `--start` CLI reports interruption as one JSON result with possible partial changes.
- INSTALL, architecture, and English/Chinese README guidance distinguish local readiness, live verification and unpublished source behavior.

## Evidence

- Focused built-entry/contract checks: 213 tests across 12 files passed.
- Full `npm run check`: 742 tests across 65 files passed, including project validation and typecheck.
- A subsequent guard for an unreadable provider snapshot added one regression case; the final affected five-file set passed 123 tests. It checks that SearXNG edit/remove shortcuts stay inert and the page reports the read error rather than rendering an unrelated service. Typecheck and project validation passed again.
- Final `npm run verify:package`: passed, 339 files / 432,436 packed bytes, no runtime install scripts.
- Focused real Linux PTY checks passed for WeKnora and Nitter: Esc aborted the synthetic owned request while retaining setup, and Ctrl-C aborted it before process exit. No sockets or live services were used.
- Complete `npm run test:setup`: 153 source and 153 offline-installed Linux PTY checks passed, including connection-load isolation and WeKnora/Nitter cancellation. The final empty-snapshot guards were then checked with the affected unit suite, a rebuilt package, and a focused source PTY scenario with malformed shared state; that scenario preserved redaction, safe SearXNG shortcuts, and access to connection repair pages.

## Limits

No global installation, real credentials, live Provider/ChatGPT requests, package version changes, publication, or release operations. Hosted Windows/macOS terminal and human usability qualification remain unclaimed. Initial unrelated worktree edits remain untouched. First-use guidance and named context IDs remain the third improvement batch.
