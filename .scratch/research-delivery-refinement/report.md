# Routing and delivery refinement report

Status: completed

## Implementation

1. **Tool routing:** exact URLs and their specific dependencies start with native host fetch/browser/read. Search discovers missing sources. Shared ArkSpace capability requests use the installed CLI. `gh-repo` activation now covers project-level architecture/maturity, substantive implementation chains and issue/PR work. Its existing acquisition and security rules remain in place for selected tasks. The web Skill checks path selection before readiness, and its Node requirement now matches the CLI engine.
2. **Presentation:** new canonical `presentation.md` maps comparison, dependency, choice, flow, rounds and quantities to appropriate forms. Renderer selection uses available host capabilities. Invocation versus sequence, alternative entry points, branch dependencies, narrow layouts, citation placement and actual visual QA have explicit checks.
3. **Progressive loading:** the main research entry includes the small-task workflow and essentials. Larger planning, extended review, complex comparison, presentation and Provider execution load on named triggers. A few supplied links can start collection immediately.
4. **Depth:** investigation depth and delivery depth are explicit separate decisions. Short usage questions lead with the relationship, choice and example; detailed research gets the necessary supporting explanation.
5. **Scenarios:** comparative analysis includes a shared task with inputs, work, output and selection conditions. The grilling replay uses designing a team knowledge base.
6. **Citations:** short labels sit near material claims, shared version information appears once, and complete source locations/support stay in working evidence.
7. **Investigation records:** ordinary acquisition details stay in the investigation record. User-facing information covers decisions, concrete gaps and meaningful execution effects.
8. **Evaluation:** E10–E15 add exact-file/project/issue routing, report depth, renderer availability, shared scenarios, citations and investigation records. A run template records actual actions, output and QA. Activation examples now distinguish exact-file comparison from project analysis.

Architecture, proposed boundaries ADR, capabilities reference and README English/Chinese descriptions agree. The package verifier includes the new presentation reference. Earlier research optimization files and reports were preserved.

## Actual case replay

Prompt: compare the three supplied grilling-family links and explain when to use each. Run type: same-session author replay. The development session had already read the relevant guidance while editing it; fresh-agent reference-loading trials are tracked separately.

Tools available for this replay: shell and file reads; inline Orca HTML; local Chromium. Source acquisition used a bounded HTTPS reader through the shell. It fetched the five previously identified paths at the previously verified full SHA, with five successful requests totalling 16,070 bytes. No repository metadata/authentication calls were needed. Exact request URLs, status, byte counts and SHA-256 hashes are in [manifest](evidence/manifest.json); source observations are in [ledger](source-ledger.md).

Output: [Chinese comparison answer](replay-answer.md), plus the chat's inline HTML relationship/rounds/scenario page. The visual contains exactly three invocation edges, two alternative entry points, a separate method illustration and five pinned source links. The scenario explains conversational understanding versus project terminology/decision records. Source facts and illustrative round questions are labelled separately. Target-host nested Skill execution is a pending check.

Stop reason: the two entry sources, shared method, domain-modeling method and author documentation establish the scoped relationship and usage answer. Additional retrieval is unnecessary for that question.

## Browser QA

Owned Chromium was launched locally with a fresh temporary profile; the page's HTTP(S) requests were blocked. The browser and profile were cleaned up after the run. [QA script](visual-check.mjs) records viewport geometry, active view, responsive layout, source links, edge count, JavaScript errors, network attempts and screenshots.

Six cases cover dependency view at widths 1000 and 390 in light and dark palettes, plus rounds view at 1000 dark and 390 light. Actual DOM click handlers switch both views. The desktop shows the directed SVG graph; narrow layouts reflow to readable invocation cards. Screenshot review corrected the final confirmation gate to occur after all interview questions are clarified. Final QA results are recorded in [results](visual-qa/results.json).

## Checks

- `npm run test:watch -- --run tests/skill-guidance.test.ts tests/plugin.test.ts`: 2 files, 21 tests passed. Includes isolated copied-Skill reference closure and valid Protocol request examples. The first run found a case-sensitive prose assertion after the opening sentence changed capitalization; its case-insensitive correction passed the targeted rerun.
- `npm run typecheck`: passed. The subsequent test adjustment changed only the string matcher.
- `npm run validate`: passed for canonical structure, local links and plugin metadata.
- `npm run verify:package`: passed, 349 files, 451,916 packed bytes, no runtime install scripts. Includes the ordinary CLI build and the new presentation reference.
- Focused research Markdown link/heading check: 17 local links passed, all contained in the Skill.
- `git diff --check`: passed.
- `node .scratch/research-delivery-refinement/visual-check.mjs <chat-html>`: six cases passed using Chrome 156.0.8078.47; zero JavaScript errors, zero page HTTP(S) attempts, no horizontal page overflow or checked text clipping. Both view-switch handlers passed. Browser shutdown and profile removal completed.
- All six screenshots were visually inspected; after the confirmation-gate correction, the two changed round-view screenshots were inspected again.

## Observed replay differences

| Area | Earlier conversation run | This fixed-revision author replay |
| --- | --- | --- |
| Acquisition | Repository guidance, REST commit lookup hit quota, gh readiness, Git ref resolution, then source reads | Five direct bounded raw-source reads using the already verified revision |
| Answer shape | Long text/table explanation | Compact choice answer plus interactive relationship/rounds visual and one shared scenario |
| Relationships | Explained in prose | Three labelled invocation edges; two alternative entries side by side |
| Verification record | Embedded several acquisition/tool details in the answer | Manifest, source ledger and browser QA are separate records |

The replay reuses source identity and session knowledge. Fresh-agent trials will separately measure reference-loading choices and repeatability.

## Follow-up scope

Fresh-agent executions and repeated baseline/optimized experiments are pending. This run records actual author retrieval, answer construction, browser interaction and screenshot inspection. The evaluation document defines the separate experiment and outcome fields.

Full regression, runtime Provider tests, PTY, installed-host integration and live paid Research were skipped for this guidance/package change. No dependencies, versions, manifests, credentials or runtime protocol implementations were changed.
