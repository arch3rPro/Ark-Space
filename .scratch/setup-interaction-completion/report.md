# Setup interaction completion report

Status: completed

## Result

- Live-test consent now states that individual tests update checked time and health and can cool down/disable a key. INSTALL and architecture guidance match ADR 0027; ADR 0017 explicitly marks the superseded historical health contract.
- Provider key and SearXNG instance lists use a bounded viewport. The selected row remains visible, notes retain reserved space, and the header displays the visible range without shifting status/source columns. Mouse row selection uses that same viewport; components accept left-button press before the engine dispatches the completed click.
- Modal input routes Tab/Shift+Tab and directional arrows through the real terminal entry. Cancel stays the initial selection. Long consent notes wrap to the overlay width.
- Single-line forms support insertion, grapheme-aware caret movement and deletion, Home/End, and horizontal scrolling. Secret layout masks each grapheme before rendering. Nonsecret fields preserve internal spaces; terminal controls are removed and input is bounded to 16,384 UTF-16 code units without splitting an inserted grapheme. Read-only and committed drafts reject edit events.

## Passing evidence

- `npm test -- tests/tui-interaction.test.ts tests/tui-workbench.test.ts tests/tui-connections.test.ts tests/setup.test.ts tests/setup-key-tests.test.ts`: 133 tests across five files.
- `npm run typecheck`.
- `npm run validate`.
- `git diff --check`.
- All 41 local link targets in the three changed documentation files exist.
- Focused Linux PTY check: a real press/release on the first visible row of a 25-key scrolled list opens that exact key's editor.

## Linux terminal qualification

`npm run test:setup` passed: 131 checks on the source entry and 131 on an offline-installed entry. Coverage includes all seven service contexts, terminal restoration and non-TTY behavior, plus the new editing, spaced-directory, long-list/mouse and modal-navigation cases. The installed artifact used local runtime tarballs, an empty owned npm cache, and disabled lifecycle scripts. Only synthetic service responses were used.

## Scope and limits

No global installation, personal configuration, real credentials, live Provider requests, version changes, publication, or release actions. Existing unrelated worktree edits were left untouched. Full runtime regression and hosted Windows/macOS/human UX qualification are outside this change. Doctor/readiness, connection cancellation, onboarding, and context-ID cleanup remain the later batches from the review.
