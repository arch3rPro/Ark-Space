# Research method

Load this for broad discovery, unknown source classes, a large corpus, delegation or a larger retrieval plan. For a few exact sources, start with the small-task workflow in [Research](../SKILL.md#small-task-workflow).

## Brief before collection

Keep the brief in context; write a file only when the task calls for working files. Record:

- **Question and decision:** what the answer must establish, who will use it, and whether recommendations are requested.
- **Scope:** entities, date/time window, geography, versions/revisions, environment, and exclusions. Separate the date inspected from a source's publication date.
- **Subquestions:** a small set of testable questions, including the claims whose correction would change the conclusion.
- **Evidence plan:** the source classes suited to each consequential claim, what would contradict it, and material access gaps.
- **Execution and bounds:** supplied evidence, targeted investigation, or hosted Research; finite retrieval/time bounds and any user cost limit.
- **Investigation depth:** which claims need source passages, dependency tracing, implementation inspection or actual runtime verification.
- **Delivery depth:** brief explanation, decision support or detailed report; language, requested format, useful visuals and the concrete questions the reader needs answered.
- **Completion:** sufficient coverage and the resource/deadline conditions for stopping.

For example, a tool comparison might ask: Which options satisfy the required host/version? How are credentials handled? What are the usage and migration constraints? Which evidence could reverse the recommendation? Prefer official support and terms for availability, implementation for mechanism, and comparable independent methods for performance.

User-specified sources take priority as investigation inputs, but may still contain errors. A source can establish its own content without a second citation; high-impact comparative claims need evidence proportionate to their consequences. Do not invent a source-count requirement.

## Choose and execute

**Supplied evidence:** inspect the actual relevant passages. Identify missing metadata and limit findings to what the supplied scope supports. If the user says to use only those materials, retain unresolved gaps rather than searching outside them. No readiness check is needed.

**Targeted investigation:** use native host fetch/browser/read tools first for supplied links, including GitHub file URLs. Follow specific referenced files directly. Use host search for missing sources and inspect actual content. For version-sensitive conclusions, reuse a known full SHA or make a bounded revision check; keep this separate from a project-wide inventory. Select `gh-repo` for project architecture/maturity, substantive implementation tracing or issue/PR work. Load only the branch required by the user's question.

When native retrieval cannot supply the evidence, or the user requests ArkSpace, use the installed `arks invoke` boundary and the request examples in [Evidence review](evidence-review.md). For technical behavior distinguish specification, documentation, source, tests, releases and actual execution. Preserve configured credential handling and classify access/rate-limit failures before recovery. Keep file reads bounded even when shell is the available host interface.

**Hosted Research:** turn the brief into the Provider prompt, including question-specific source classes, exclusions, counterevidence and required output. Follow [Provider run](provider-run.md). Review the resulting draft against the brief; the remote service does not determine whether the user's question has been answered.

For broad discovery, first identify terminology, claim families and source classes, then follow the gap list for stronger or contrary evidence. For an already narrow task, begin at the gap. These are observable host activities, not claims about a Provider's internal research passes.

Optional delegation may isolate a substantial investigation. Give a worker the whole brief, evidence requirements and remaining shared budget; request claims with source locations, contradictions, gaps and stop reason. The coordinator owns final synthesis and independently inspects decisive evidence. Delegate only when the host supports it, avoid duplicate collection, and never claim a child model or effort setting the tool did not confirm. No subagent is required.

## Work bounds

Use an existing explicit budget or investigation plan first, including authorization already given in this session. Do not ask for approval again merely because the next planned read starts another pass.

If no bound exists:

- A narrow investigation or hosted-report review gets at most five remote retrieval invocations.
- For a multi-part investigation, state a finite plan before retrieval: at most two remote retrieval invocations per consequential subquestion, capped at 20 total. Use fewer when existing evidence is adequate. For example, four consequential questions permit up to eight retrieval calls; check the resulting evidence against each claim.
- Local/supplied evidence stays within the relevant files and sections named by the brief; no exhaustive repository scan. State a file/time limit for a large local corpus.

Count failures too. Search, Fetch, cached-content reads, equivalent host network retrievals, and delegated reads share the same remote retrieval bound. A batch counts as one invocation but can incur multiple Provider charges; an invocation bound is not a hard price or internal-query cap. Honor tighter user limits first. State any revised plan that fits existing authorization; ask before exceeding an explicit user bound or materially expanding scope/cost.

The initial hosted job and its configured safe fallback have a separate lifecycle and timeout. A paid hosted job must fit the user's request and cost constraints; never silently escalate a supplied-only or low-cost task. Do not restart `research.run` by default. Another hosted job needs explicit authorization already covering additional runs, or new approval, and the original job must be safely settled first. A host plan cannot cancel or cap Provider-side work.

Stop at the retrieval/deadline bound. If sufficient evidence arrives earlier, stop when further targeted work mostly yields duplicates, weaker sources or facts unlikely to change the answer. Reaching a bound requires naming gaps and narrowing the conclusion; it does not justify a stronger recommendation.

## Evidence record

Keep records compact and tied to consequential claims; a short answer does not need a separate file. For longer work, retain a claim-to-source ledger:

| Field | Record |
| --- | --- |
| Claim and ID | A testable statement and a task-local reference |
| Source and location | URL/file, title if known, relevant passage/section/line |
| Scope | Version/revision, environment, geography/time window, known source date and inspection date |
| Evidence type | Specification, documentation, source code, test, actual runtime result, original data, or third-party account |
| Observation | What the inspected material directly establishes |
| Support | supported, partial, contradicted, or unverified, with reason |
| Interpretation | Inference premises or recommendation, separate from the observation |
| Limits and next step | Missing evidence, provenance/independence, access failure and next useful query |

A test file establishes an asserted test contract; record a passing result only after execution. A successful run establishes behavior for its actual version/environment. Treat Provider source metadata and grounding as attribution and inspect the underlying passages for decisive claims. Preserve these distinctions when transferring evidence to comparison or writing.

## Investigation record and delivery

Keep source locations, actual retrievals, loaded references, access failures, budget/stop reason and checks in the investigation record. Files are optional unless requested. Separate investigation depth from delivery depth: reading a complete dependency chain can support a concise user answer. Follow [Presentation](presentation.md) when relationships benefit from a diagram or a detailed report needs layout/citation design. State specific observations and open checks in the final answer; retain routine acquisition details in the record.
