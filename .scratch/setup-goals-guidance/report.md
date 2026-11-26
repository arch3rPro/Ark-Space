# Setup goals and guidance report

Status: completed

## Delivered

- Strengthened root AGENTS.md and CONTRIBUTING.md: local/small changes must use filtered relevant tests and bounded checks, never unfiltered npm test/check as a routine confidence step. Merely touching a shared file, multiple files or a platform concern does not justify full regression. Broader runs require an explicit request, release qualification, or demonstrated impact a bounded set cannot cover.
- Added one static TUI catalog for named context constants, labels, grouping, deep links, connection row counts and capability guidance keys. Preserved internal tab values; removed scattered numeric service comparisons and stale context counts. Provider lookup and Order labels now use service IDs, so snapshot order cannot select the wrong provider.
- Empty standalone setup opens a Cancel-default goal chooser for Web retrieval, owned Nitter/X, WeKnora knowledge and UseGPT artifact handoffs. `g` reopens it in browse mode; explicit deep links and existing/partial/error configurations skip automatic goals. Dirty Order drafts, forms and active operations retain input ownership.
- Goal selection only navigates. It does not write config/credentials, enable providers, change automatic routing, issue live requests or start services.
- Each service page includes wrapped capability and next-step guidance. It distinguishes saved keys, provider enablement, automatic order, optional live checks, and UseGPT configuration/local process/ChatGPT evidence.
- Updated INSTALL, the presentation ADR and both READMEs with aligned, explicitly unpublished source behavior.

## Bounded evidence

- `npm run test:watch -- --run tests/tui-guidance.test.ts tests/tui-workbench.test.ts tests/tui-connections.test.ts tests/tui-interaction.test.ts tests/tui-lifecycle.test.ts tests/readiness.test.ts`: 137 tests passed across six files.
- `npm run typecheck`: passed.
- `npm run test:setup`: 171 source and 171 offline-installed Linux PTY checks passed. Includes empty entry, Cancel defaults, every goal destination, explicit deep links, unchanged files/order/enablement, no requests, and existing setup terminal/security behavior.
- `npm run validate`: passed for the added local modules and changed guidance structure.
- 113 local link targets in the six affected guidance/rule documents exist; English/Chinese README facts aligned.
- `git diff --check`: passed.

No unfiltered `npm test` or `npm run check` was run in this batch. Untouched provider/protocol/service-execution contracts reuse the prior batch's passing evidence. Setup's installed-entry check used owned offline installation with lifecycle scripts disabled; no global installation or user configuration changes.

## Limits

No real service/ChatGPT calls, release/version changes or publication. Linux automated terminal evidence does not establish human usability or Windows/macOS terminal qualification. Initial unrelated worktree changes were preserved.
