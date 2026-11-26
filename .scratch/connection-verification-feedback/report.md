# Connection verification feedback report

Status: completed

## Result

- Nitter and the shared WeKnora connection page keep verification progress, success, failure and cancellation beside the Verify action. The global footer keeps navigation hints.
- Success displays a time on the action row, changes the page status to “Connection verified”, and updates the next step to using x-search or searching a knowledge base.
- Session evidence survives page navigation, notice expiry and identical snapshot refreshes. Connection writes, removal, visible endpoint/source changes and load errors invalidate it. Provider edits do not clear an unrelated connection result.
- Replaced the defensive Chinese next-step wording with a direct verification instruction. Simplified Nitter consent to the actual service/token checks and absence of a search.
- No credential/fingerprint collection, persistence schema change, doctor change or verification backend/network-policy change.

## Bounded checks

- Five affected TUI files: 129 tests passed (`tui-verification-feedback`, `tui-lifecycle`, `tui-guidance`, `tui-connections`, `tui-workbench`).
- Typecheck passed.
- Local build passed.
- Focused source PTY: English success, Chinese success and English 401 failure all passed, with 15 terminal restoration/redaction checks. Assertions cover right-pane placement, no footer result, status and next-step updates, timestamps, retained results after navigation, exact health/tools requests, and unchanged configuration/credentials.
- The transport fixture denies real network access and returns synthetic health/tools responses. No personal configuration was read or changed.

No full runtime suite or full setup PTY sweep was run for this local fix. Existing backend and installed-entry evidence was reused while those contracts stayed unchanged. INSTALL and the presentation ADR document session evidence placement and lifetime.
