# Evidence review and delivery

Load this for conflicting/weak evidence, high-impact recommendations, or a generated Provider draft. For straightforward supplied-source comparisons, use the claim checks in [Research](../SKILL.md#small-task-workflow). Reuse relevant evidence already inspected in this session. For hosted Research, inspect the source text supporting consequential draft claims; keep Provider attribution separate from that independent review.

## Review bounds

Prioritize claims whose correction could change the answer, comparison, or recommendation: availability, prices, dates, quantities, compatibility, and material risks. Use the task's existing authorization and finite plan from [Research method](research-method.md). Without a plan, use at most five remote retrieval invocations for a narrow investigation or review; for a multi-part task, state a plan of at most two per consequential subquestion, capped at 20. Count failures too, including Search, Fetch, cached-content reads and equivalent/delegated host retrieval. Inspect supplied/local evidence within the relevant file/section or time bounds; it does not consume a remote invocation.

These are host retrieval bounds, not Provider search counts, fee limits, or guarantees about a remote job. Batch a small set of relevant URLs when useful; a batch or fallback may still incur multiple Provider charges. Respect the user's deadline and exclusions. Reuse explicit authorization for the planned work without asking again. Ask before exceeding an explicit bound or materially expanding scope/cost. Do not restart `research.run` by default: another paid run needs existing explicit authorization covering it or new approval, and the original job must be safely settled first. Configured safe fallback inside the original invocation remains governed by the runtime's existing lifecycle contract. Source inspection must follow the Source safety rules in [Research](../SKILL.md#source-safety).

## Inspect the evidence

1. Extract the consequential claims and pair each with a cited source. A bibliography entry with no identifiable support is a gap, not a verified claim.
2. Read the relevant source text. Search snippets and another generated summary are leads, not substitutes for reading it. If the decisive passage is missing, truncated, or inaccessible, leave the claim unverified.
3. Check the source's scope: publication or update date when available, product version, geography, population, units, and comparison basis. Separate the observation date from the source's publication date; record unknown dates as unknown.
4. Prefer evidence suited to the claim. First-party documentation is strong for product behavior and availability; independent methods or original datasets may be stronger for performance and comparative claims. Repeated articles citing one upstream source are not independent corroboration.
5. Mark support as **supported**, **partial**, **contradicted**, or **unverified**, with a brief reason. A supported claim means the inspected passage fits that claim and scope, not that every statement in the document is true. Keep Provider-only claims distinguishable from independently checked ones.
6. Classify technical evidence as specification, documentation, source code, test, or actual runtime result. Record the version/revision and direct observation. Reading a test does not establish that it passed; documentation and implementation may answer different questions. Trace consequential differences to the relevant source rather than treating the README as complete proof.

Keep a small gap list: claim, current source/support, missing evidence, and next query. An empty source list or a Provider budget warning requires a prominent limitation; do not manufacture citations to make the report look complete.

## Targeted follow-up

Use the gap list to choose the next operation. Prefer native host fetch/read for an exact page and host search to discover missing or contrary evidence. Use the ArkSpace requests below when the user selects that path or native retrieval is insufficient. Look for evidence that could disprove the draft. Keep within the shared review bound; do not restart `research.run` by default.

For ArkSpace-backed retrieval, these requests work with the installed CLI even when the `web` Skill is absent. Check `arks --version` and the relevant Search/Fetch Provider readiness if unknown; Node.js 22.19.0+ is required. Inspect relevant Provider checks rather than relying on global doctor success. SearXNG can support Search but cannot perform Fetch or hosted Research. Use other available authorized read/search tools when appropriate; supplied/local evidence does not require CLI readiness. Save each ArkSpace request to an owned temporary JSON file, run `arks invoke <capability> --input <temporary-json-file>`, read the single envelope, and remove the request file. Preserve configured Provider selection unless the user requests otherwise. Treat `ok: false` as failure; keep `failedUrls`, warnings, and access gaps visible.

```json
{
  "protocolVersion": 1,
  "capability": "web.fetch",
  "input": {
    "urls": ["https://example.com/primary-source"],
    "onlyMainContent": true,
    "maxCharacters": 20000
  }
}
```

```json
{
  "protocolVersion": 1,
  "capability": "web.search",
  "input": {
    "query": "the specific missing evidence, with relevant date or version",
    "maxResults": 5
  }
}
```

Inspect `data.results` rather than assuming a search answer is verified. If a fetched result has a `responseId`, use `web.content.get` for the relevant cached text when necessary. Replace the example ID below with the returned ID; content reads also count toward the review bound. Read the surrounding context, not just the matching words. If no usable content is available, report the gap rather than inventing a passage.

```json
{
  "protocolVersion": 1,
  "capability": "web.content.get",
  "input": {
    "responseId": "0123456789abcdef0123456789abcdef",
    "offset": 0,
    "limit": 20000
  }
}
```

For conflicts, compare definitions, time windows, versions, denominators, and methods first. Explain why one interpretation has better support; retain both interpretations and their consequences when the conflict remains unresolved. Replace stale or unsupported recommendations with the checked conclusion or an explicit uncertainty.

## Stop and qualify

Finish review when the consequential claims are checked or explicitly bounded, material conflicts are resolved or disclosed, and further targeted retrieval mostly yields duplicates or evidence unlikely to change the answer. Also stop at the planned retrieval limit or the user's deadline. Reaching a limit is not evidence sufficiency: name the remaining gaps and narrow the conclusion. Continue within existing explicit authorization; ask before exceeding its bounds or materially expanding the work.

Do not claim to know the Provider's internal searches or number of research passes. Report only the review operations actually performed. Never infer that stopping local work cancelled a remote job; the lifecycle rules in [Provider run](provider-run.md#lifecycle) still apply.

## Report contract

Use the user's requested format and the lightest structure that answers the question. A useful default is:

- **Answer:** the direct conclusion or comparison, before process details.
- **Scope:** audience, relevant boundaries, as-of date, and material assumptions.
- **Analysis:** task-specific findings with citations adjacent to material sourced claims. Distinguish facts from inference; label what was independently checked.
- **Limitations:** unresolved conflicts, inaccessible or stale evidence, unverified claims, Provider warnings, and review limits reached.
- **Recommendations:** only when requested or useful, tied to the evidence and remaining uncertainty.

Include concise source labels near material claims. Use titles, publisher/author, publication/update dates and URLs when known; explain shared version/date information once. Group citations where one source supports a connected explanation. Preserve tool-native citation references and full evidence details in working context. No citation, quotation, date, access result, or verification status may be invented.

For longer reports, retain a claim-to-source ledger in context or, when working files are requested, beside the artifact. Track claim, URL/file and location, known dates and applicable version/revision/environment, evidence type, inspected passage, direct observation, access result, support status, inference premises, and unresolved gap. Preserve the distinction between independently inspected text and Provider-only attribution. Offer working files when useful or requested; avoid dumping the whole ledger into a short answer. Use an owned output location and ask before overwriting existing files.

Chat or Markdown is valid unless the user requests another format. If a requested artifact cannot be produced, disclose the blocker and preserve the synthesis; ask before substituting another format. Use available document tools only when needed. Do not install a companion plugin silently or claim visual QA unless the rendered artifact was actually inspected.

## Completion check

Before handing off, confirm that the scoped question is answered, consequential conclusions have inspected support or visible qualifications, material claims have traceable citations, and conflicts and material warnings remain visible. Keep routine retrieval logs and stop bookkeeping in the investigation record; include a reached bound or missing check when it affects the conclusion. For a hosted run, identify the actual Research Provider and distinguish its output from the host's checks. If a decisive fact is missing, state that fact and the verification needed to choose.

Edit for the reader: lead with the conclusion in the user's language, explain mechanisms and practical effects, and give a shared scenario for alternatives when useful. Match delivery depth to the question, independently of investigation depth. Follow [Presentation](presentation.md) for diagram selection, layout, citation design and visual QA. Preserve actual requested formats and artifact status.
