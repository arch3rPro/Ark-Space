# Workbench presentation contract on the pi-tui engine

- **Status:** accepted (2026-10-27)
- **Class:** interaction and presentation
- **Supersedes:** the engine and presentation clauses of [ADR 0017](0017-workbench-modal-setup.md). The three-axis focus model, key bindings, confirmation defaults, and all security semantics of ADR 0017 are retained unchanged; this ADR records how they are rendered.

## Context and decision

The validated prototype (`.scratch/tui-prototype/d-workbench.mjs`) froze the
interaction contract. This ADR records the implementation-level decisions that the
prototype proved and the engine forced:

1. **Fixed-height framed panels.** pi-tui gives ordinary components only a width in
   `render(width)`; allocated height is not exposed. The application therefore computes
   `H = terminalRows - 4` itself, pads/clips every framed panel to `H`, and keeps the
   strip/status/footer rows single-line truncated. Borders must never move between
   states (verified across 0-key, populated, overlay, and busy states).
2. **Width-safe text.** All column padding goes through `visibleWidth`-aware helpers.
   Self-drawn strings use only unambiguous-ASCII symbols (`+ ~ ! ? - * / ...`); the
   East-Asian-Ambiguous set (`✓ • — … ⋯ ⏸ → ·`) is banned by a deny-list assertion in
   tests. Full-width CJK punctuation and box-drawing borders stay, matching engine
   assumptions.
3. **Top axis = page-scoped tabs.** The strip follows the active page: Search
   tab-cycles Exa/Tavily/Firecrawl/SearXNG plus the search-order tab, Knowledge
   carries WeKnora, Tools carries UseGPT; pages without a group render their
   centered full name, and while the menu owns focus the full name follows the
   menu cursor. Menu arrows switch pages live (Enter only steps into content).
   Context switches never enable a provider or issue requests
   (`arks setup weknora|usegpt` still deep-links).
4. **Overlay key fence.** While a modal is open every global shortcut is suppressed;
   modals carry Cancel as the first/default item; Escape always means cancel.
5. **Focus follows component swaps.** Entering form/details/preview moves terminal
   focus to the new component; stale-focus key delivery to the previous table is a
   known prototype bug the contract forbids.
6. **Dynamic key bar.** The bottom bar renders `[key] label` sets for the current
   region/page/mode, including busy progress with Esc-stop, instead of static help text.
7. **Terminal restoration.** Alternate screen, cursor, mouse, and bracketed-paste modes
   are restored on every exit path (q, ctrl+c, error, busy-cancel), and non-TTY invocations
   never enter the alternate screen.

## Guidance addendum

Current source uses one static TUI catalog for named context constants, labels, page grouping, deep links, connection row counts and guidance keys. Internal tab numbers remain local implementation details; Provider snapshots are selected by ID rather than array position. This is presentation metadata, not a runtime plugin registry or a new persistence contract.

An empty standalone setup offers a Cancel-default goal chooser for Web retrieval, owned Nitter/X reading, WeKnora knowledge, or UseGPT artifact handoffs. Existing configurations and explicit service deep links skip the automatic chooser; `g` reopens it in browse mode. Goal selection changes navigation only, without writes, enablement, routing changes or requests. Forms and active operations keep their input ownership; changed Order drafts must be saved or discarded first. The six menu entries and page-scoped focus model remain in place.

Service pages show capability coverage and next-step guidance derived from current local snapshots. They distinguish adding a key, Provider enablement and automatic routing, and separate local completion from optional live verification. UseGPT additionally distinguishes configuration, local process status and actual ChatGPT connectivity evidence. Guidance wraps inside the content frame; existing field rows, action hints and resource guards retain their behavior.

Connection verification progress and results belong to the connection page: the action row shows its outcome/time, and success updates the page's status and next step. This evidence stays in the owned setup session across navigation and identical refreshes, and clears on that connection's writes or visible endpoint/source changes. It contains only classified outcomes and timestamps, never credentials or fingerprints; it does not add persisted state or change doctor's local-only contract. The global footer retains navigation hints instead of carrying a transient verification toast.

## Consequences

- Human UX acceptance of ADR 0017 is re-baselined against this rendering; the PTY
  qualification suite (phase P5) asserts items 1, 2, 4, 5, 7 mechanically.
- ScrollView remains the only engine component allowed to grow, and only if a future
  page genuinely needs scrolling beyond the fixed frame.
