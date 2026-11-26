# Connection verification feedback

Status: completed

Fix Nitter setup feedback: keep verification progress/results on the connection page, reflect successful verification in its status and next step, and replace defensive wording with direct instructions. Apply the same shared connection-row behavior to WeKnora.

Verification evidence is session-only, contains classified details/timestamps without secrets or fingerprints, survives page navigation and identical snapshot refresh, and clears after that connection's writes or visible target/source changes. Do not change runtime/config/state schemas, doctor semantics, Provider tests, or network consent.

Run only affected TUI/guidance/lifecycle tests, typecheck, and a focused connection-feedback PTY scenario. Rebuild the local CLI for manual testing. Do not run unfiltered npm test/check or repeat unrelated runtime qualification.
