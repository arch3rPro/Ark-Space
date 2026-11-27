# Research routing and delivery refinement

Status: completed

## Task and completion

Implement the eight improvements identified in the live comparison of grill-me, grill-with-docs and grilling. Complete when source retrieval starts with suitable host tools, reference loading follows actual task needs, report depth matches the reader, useful diagrams are selected and semantically checked, scenario recommendations and citations are readable, and a concrete replay plus bounded checks are recorded.

## Eight changes

| Finding | Change | Acceptance |
| --- | --- | --- |
| GitHub routing too early | Host fetch/read first for exact links; direct dependency reads; reserve gh-repo for project-level analysis, substantive implementation traces and issue/PR | Exact-file task starts with content rather than GitHub metadata/authentication |
| Missing graphics | Add presentation reference with information-to-medium selection and diagram semantics/QA | Wrapper/primitive comparison includes a correctly directed relationship visual; branches stay optional |
| Excess reference loading | Essential rules in main; load method/review/comparison/presentation/provider only for their triggers | Small link comparison starts collection before loading broad planning/provider/repository guidance |
| Investigation/report depth coupled | Record investigation depth separately from delivery depth | Short choice question receives conclusion, relationship, comparison and relevant next step |
| Abstract recommendations | Compare one shared real-world task across alternatives | State goal, input, actual workflow, output and choice condition |
| Citation clutter | Short source labels near claims, grouped revision note, full ledger in work context | Important claims trace to pinned source, explanatory prose stays readable |
| Tool-log handoff | Separate investigation record from user report; retain concrete verification information | Routine tool inventory stays in the investigation record |
| Structural-only evaluation | Add routing/presentation cases, trace template and a real source replay with output | Actual retrievals, loaded references, sources, output and observed QA are recorded separately from pending fresh-agent trials |

## Boundaries

- Keep the research Skill usable without arks, siblings, subagents or rendering plugins. Optional renderer selection follows host discovery.
- ArkSpace capability paths still use arks. web remains the ArkSpace retrieval guide; add native-tool routing before its readiness gate rather than duplicating a general host-tool system.
- Update gh-repo activation boundary, architecture, the proposed boundaries ADR, capabilities and README pair consistently. Preserve remote acquisition/credential/ownership rules for tasks that select gh-repo.
- Adapt presentation methods into original self-contained guidance. No copied runtime assets, dependency installations, protocol/runtime edits, manifest/version changes, release, or modifications to reference checkouts.
- Keep earlier uncommitted research improvements and their completed reports intact. This follow-up has its own evidence and results.

## Files

Canonical research entry and relevant references, new `references/presentation.md`; web/gh-repo entries and gh-repo display prompt if required; existing activation/guidance/package checks; architecture/ADR/capabilities/README pair; evaluation documentation. Replay sources and report live under this effort; chat HTML lives in the chat scratch folder.

## Completion evidence

See [implementation and replay report](report.md), [replay answer](replay-answer.md), [source ledger](source-ledger.md) and [browser QA results](visual-qa/results.json). Targeted tests (21), typecheck, validation, package verification and 17 local reference/anchor checks passed. Six browser scenarios and screenshot inspection completed. Fresh-agent repeated trials are the recorded follow-up.

## Validation plan

Changed behavior: routing, progressive loading, evidence and presentation guidance. Affected boundaries: canonical activation, reference closure in isolated installation, JSON request examples and packaged references. Run the smallest related checks first: `npm run test:watch -- --run tests/skill-guidance.test.ts tests/plugin.test.ts`; `npm run typecheck` if TypeScript changes; `npm run validate`; `npm run verify:package` for the new packaged reference. Check relevant Markdown heading anchors explicitly.

Replay the supplied three-link comparison using the previously resolved full SHA, fetch the five known source files through bounded anonymous HTTPS, produce a compact Chinese answer with a relationship visual, and record actual calls and gaps. Only execute authored rendering/check tooling. Use an available browser for layout inspection; record exact QA performed. Fresh-agent multi-run experiments stay recorded as pending until executed. Skip full regression, runtime Provider suites, PTY and installed-host integration because these changes affect guidance and packaging only.
