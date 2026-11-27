# Research Skill optimization

Status: completed

## User task and completion

Turn the reference review into a concrete improvement of the canonical research Skill. Completion means the installed Skill can select a proportionate research path, plan an investigation, inspect consequential evidence, compare alternatives consistently, and deliver a clear answer with honest limits. All linked guidance must survive isolated installation. Remote-job safety remains intact.

## Findings and design

1. **Routing:** the current description covers general synthesis, but the body mandates an initial paid Research job. Select among supplied-evidence synthesis, targeted host investigation, and hosted Research. Simple retrieval remains `web`; repository implementation analysis remains `gh-repo` when available. No sibling is mandatory. A user-requested Provider/job is honored; a blocked path is disclosed rather than silently substituted.
2. **Planning:** before collection or submission, keep a compact brief in context: question/decision, audience, scope/version/date, testable subquestions, consequential claims, appropriate source classes, contrary evidence, deliverable, and stop/resource bounds. State reasonable assumptions; ask only consequential unresolved questions.
3. **Evidence:** apply independent source review to every path. Start from existing evidence, then investigate identified gaps. Track evidence type (specification/documentation/source/test/runtime/third-party), version/revision, inspected passage, support, inference premises, and limitations. Do not add a runtime claim-evidence protocol.
4. **Budget:** retain five remote retrieval calls as a fallback, not a universal work plan. Use existing explicit task authorization first. For a larger multi-part task without a numeric bound, state a finite plan of at most two retrieval calls per consequential subquestion, capped at 20 calls. Count failures and cached-content reads; batching is not a price cap. Initial hosted submission and its safe fallback are separate from retrieval. Further paid jobs require existing explicit authorization or approval and safe settlement. Private/local material is not implicitly authorized for upload.
5. **Comparison:** normalize level/version/environment/time, separate hard requirements from tradeoffs, distinguish unknown from unsupported, explain mechanism and impact, and give conditional recommendations.
6. **Delivery:** retain readable citations, uncertainty, user-selected formats and short answers. Add final editing checks. Documents, subagents and visual tools remain optional, with truthful capability and QA disclosure.
7. **Readiness:** only capability-backed paths need `arks` and Node.js >=22.19.0. Inspect relevant Provider readiness rather than the global doctor success flag. The provider listing includes configured Providers outside automatic order, so it cannot prove order membership; preserve automatic routing and disclose runtime eligibility failures. Support older installed diagnostics without requiring an upgrade.
8. **Evaluation:** add task scenarios with explicit expected behavior and failure conditions. Run static/link/protocol/isolation checks and a documented manual scenario walkthrough. Do not label guidance assertions or author walkthroughs as independent model behavior experiments.

## Implementation files

- `skills/research/SKILL.md`: activation, path selection, reference-loading, safety, completion.
- `skills/research/references/research-method.md`: brief, paths, finite bounds, source classes, evidence record.
- `skills/research/references/provider-run.md`: readiness, existing Protocol v1 example, remote results and lifecycle.
- `skills/research/references/evidence-review.md`: general source inspection, targeted operations and delivery contract.
- `skills/research/references/comparative-analysis.md`: comparable dimensions, implications and recommendations.
- `skills/research/agents/openai.yaml`: concise path-neutral default prompt.
- `docs/architecture.md`, initial-boundaries ADR, README pair, capabilities reference: align Skill selection with unchanged capability contract.
- `docs/evaluation/research-skill.md`: repeatable behavioral scenarios and real-model experiment instructions.
- Existing guidance/package checks: validate relocated request examples and isolated reference closure; add required packaged references.

## Decisions and non-goals

This revises the Skill boundary described in proposed ADR 0002 and architecture's initial Skill catalog. It does not change ADR 0006's `research.run` lifecycle or ADR 0007's source-level-only evidence contract. Update the boundary text and explain the revision in that ADR. No new Skill, runtime framework, dependency, installation, credential access, version change, publication or changes to reference sources. No required DOCX, subagent or particular model effort setting. Reference methods are adapted into repository-specific prose, not copied as an installed package.

## Acceptance criteria

- Supplied sufficient evidence works without CLI/network; public targeted work does not force a hosted job.
- Hosted mode checks Exa/Tavily specifically, preserves configured routing and unsafe-retry handling, and never claims internal passes or verified grounding.
- Plans contain testable questions and stopping bounds; authorized budgets are reused without repeated permission requests.
- Missing, conflicting, stale, inaccessible or derivative evidence stays visible; recommendations use checked evidence and scope.
- Comparison separates unknown/non-support and documentation/code/tests/run evidence.
- User format and language control delivery; files and rendered QA are claimed only when actually produced/inspected.
- Canonical links/examples remain valid and copied Skill requires no repository, sibling, reference checkout, or implicit plugin.

## Completion evidence

Implementation and bounded checks are complete. See [implementation report](report.md) for exact outcomes, author scenario examples, and the distinction between static validation and unexecuted independent model experiments.

## Verification scope

Changed behavior: guidance routing, evidence/review planning, comparison and handoff. Affected boundaries: canonical Skill activation, installed reference closure, protocol examples and package inclusion. Smallest checks: `npm run test:watch -- --run tests/skill-guidance.test.ts tests/plugin.test.ts`, `npm run validate`, and `npm run verify:package` (includes build). The copied-Skill tests provide filesystem isolation; no host adapter or executable runtime behavior changes, so no runtime Provider tests, PTY suite, installed-host suite, live paid jobs or full regression. Manual scenario review is recorded separately with its limits.
