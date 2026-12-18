# Presentation and reader experience

Load this for a relationship/flow visual or a formal/detailed answer. Choose the visual from verified information and the reader's question.

## Choose the form before drafting

| Information | Useful form | Reader benefit |
| --- | --- | --- |
| Comparable properties | Compact table | Compare the same dimension across options |
| Wrappers, engines, extensions, dependencies | Relationship diagram | See what invokes, contains or extends what |
| Conditional choice | Decision diagram or scenario table | Choose using actual constraints |
| Ordered stages and handoffs | Flow or sequence diagram | Understand order and transitions |
| Decisions unblocked across rounds | Layered round diagram | See which answers unlock later questions |
| Real quantities over time or alternatives | Properly labelled chart | Compare magnitude or change |
| Simple fact or one-step action | Plain prose | Read the answer immediately |

Use a visual when it makes a consequential relationship easier to understand. For a wrapper-versus-primitive comparison, include a relationship diagram unless the requested medium or length excludes it. A second visual should explain different information; use prose for the implication rather than repeating the same structure. Quantitative charts require real measurements, units, dates and sources.

## Deliver a report file

When the user requests a file, follow their format choice. Otherwise choose one format based on how the reader will use the report. Prefer Markdown for text, code, and documents meant for editing. Use standalone HTML when the reader needs precise layout, architecture diagrams, or a visual walkthrough. Embed CSS and SVG so the report works offline. Keep source links accessible and label diagrams in text. Preserve supplied attachments in their original formats unless the user requests conversion.

## Select an available renderer

1. Honor the requested medium, host capabilities and existing installed tools. For an inline report, prefer an available chat-native visual renderer or visual Skill. Read its instructions only when actually using it. If Orca's `orca-chat-visuals` is available and `ORCA_CHAT_SCRATCH_DIR` is set, it can provide inline HTML; follow its storage and embed rules.
2. For a small static engineering diagram, use Mermaid when the host renders it or the user needs the source. For exact layout or shareable graphics, use an available SVG/image/document tool. An HTML page can combine diagrams, source links and controls when that benefits the reader.
3. Keep the Skill usable with ordinary host tools. If rendering is unavailable, keep the core relationship in prose or a table and offer diagram source when useful. Say which source/structural checks were performed. Request consent before installing anything.

Chat visuals belong in the renderer's chat storage. Create project report files only when requested. Use self-contained assets, escape external text, omit credentials and unrelated network requests, and follow the renderer's allowed-library and theme rules. Avoid copying a host's visual Skill into this Skill or introducing a renderer dependency.

## Check meaning before appearance

- Define what nodes and edges mean. Label edges such as **invokes**, **extends**, **produces**, **next** or **optional**; use one direction consistently.
- A calls B and C means two outgoing edges from A. Preserve the distinction between parallel dependencies and sequential steps.
- Alternative user entry points belong side by side or behind a choice. Draw a sequence only when the evidence establishes order. Reuse of an underlying method is a dependency, not an extra mandatory stage.
- For rounds, put independent decisions in the same layer and show which settled answers unlock later decisions. Use an explicitly illustrative example when the source describes a method rather than a fixed question list.
- Mark assumptions and optional transitions in text and edge labels. Keep source-backed relationships distinguishable from suggested workflows.

For example, a wrapper that invokes an interview primitive and a modeling primitive has two edges labelled **invokes**. A separate plain-interview wrapper points to the same interview primitive. Showing the wrappers as successive stages would change the meaning.

## Check rendered output

When a browser or renderer is available, inspect the actual output at a normal desktop width and a narrow width. Check text clipping, node/edge alignment, reading order, contrast, long labels, source links and light/dark behavior where applicable. Keep text readable and use labels as well as color. Reflow complex graphs or provide accessible overflow on small screens.

Record exactly what was checked: source structure, syntax, screenshots, or rendered pages. Visual review is complete only after the rendered output has been inspected. Correct semantic errors before polishing appearance. Preserve essential conclusions in the accompanying answer.

## Match investigation and delivery depth

Investigate deeply enough to answer reliably, then choose the report depth independently:

| Reader request | Suggested delivery |
| --- | --- |
| “What differs; when do I use each?” | Direct answer, useful relationship visual, compact difference/scenario table, relevant dependency note |
| Multi-constraint selection | Constraints, comparison, one shared scenario, conditional recommendation and decisive gaps |
| Detailed report | Executive answer followed by evidence, mechanisms, effects, scenarios and actionable checks |

Use the user's language. Explain unfamiliar terms where they first matter. A documentation page, its underlying Skill and a wrapper may need an object-level explanation before a comparison table.

## Citations and investigation records

Give sources short descriptive labels such as **entry source**, **interview rules**, or **domain modeling**, linked to the relevant page/passage. Place citations beside material claims or in the relevant matrix row. Explain a shared commit/date once. Group references when one passage supports the surrounding explanation; keep distinct claims traceable.

Retain full URL/path, revision, location, observed evidence and support status in context or requested working notes. Use mutable links with an observation date when that is the actual evidence; use immutable revision links when a version was verified. Avoid repeating long URLs and revision strings throughout the prose.

Keep acquisition attempts, authentication readiness, budgets, retries and tool names in the investigation record. User-facing execution details should explain a material cost, privacy boundary, evidence gap, actual Provider, remote lifecycle state or requested constraint. State concrete verification: “Inspected both entry files and their referenced primitives; nested loading awaits a target-host run.”

## Final edit

Check that the answer leads with the conclusion, answers every user question, explains causes and implications, gives usable choice conditions, and uses each paragraph/table/visual for a distinct purpose. Remove duplicate findings and process narration. Preserve prices, dates, versions, access failures, unresolved evidence, warnings and other facts that change the recommendation. Match claimed artifact and visual QA status to actual work.
