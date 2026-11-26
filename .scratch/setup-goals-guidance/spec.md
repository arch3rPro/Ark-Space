# Setup goals and service guidance

Status: completed

## Completion

Finish the third setup review batch: lightweight first-use guidance, per-service capability/next-step feedback, and centralized named service context metadata. Also strengthen AGENTS.md so local/small changes never trigger unfiltered npm test/check.

## Scope and placement

- One static TUI-owned catalog supplies named context constants, service labels, page grouping, deep-link resolution, row counts and guidance keys. Keep the internal tab values so existing callers/tests do not need an unrelated migration; remove scattered service-number comparisons and lookup by provider ID rather than snapshot array position.
- An empty standalone setup opens a Cancel-default goal chooser. `g` reopens it in browse mode. Goals navigate to Web retrieval, owned Nitter/X, WeKnora knowledge or UseGPT artifact pages. Deep links and existing configurations skip automatic guidance. Selection changes only navigation, never configuration, credentials, provider enablement, order or network activity.
- Content pages explain service capabilities and the next action, including missing settings, provider routing/enablement, optional live verification and local-service completion. Local readiness is never presented as live verification.
- Keep six menu entries and existing page-scoped focus, modal, ownership and terminal contracts. No new persistent schema, CLI command, dependency, host adapter or framework.

## Verification

Bounded TUI/onboarding/navigation/readiness unit tests, TypeScript checking and setup-only Linux PTY source/offline-installed entry checks; document/link checks for changed guidance. Do not run unfiltered npm test or npm run check. Preserve prior passing evidence for untouched provider/runtime contracts.
