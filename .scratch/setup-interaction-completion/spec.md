# Setup interaction completion

Status: completed

## User task and completion

Complete the first improvement batch from the setup review: truthful live-test consent, visible selection in long provider lists, working modal navigation, and editable, horizontally scrolling form fields. Preserve trusted-terminal credential handling, cancel-default confirmations, environment precedence, ownership guards, and existing save semantics.

## Scope

- Align current guidance with ADR 0027: individual tests record checked time and health without advancing the shared cursor or changing configuration.
- Add a bounded provider-list viewport shared by rendering and mouse hit testing; keep table headers and selected-key notes visible.
- Route Tab/Shift+Tab and directional modal navigation through the actual terminal entry.
- Support grapheme-aware insertion, deletion, caret movement, Home/End, horizontal field scrolling, and spaces in nonsecret fields. Keep secret input masked and bounded.
- Leave doctor, service cancellation, onboarding, and context-ID cleanup for the following batches.

## Verification

Run directly related TUI/setup unit tests and typecheck, then the repository Linux source/offline-installed setup PTY qualification. Add terminal-entry cases for editing, modal navigation, and long-list selection. No real credentials or live services.
