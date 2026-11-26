# x.search functional test report

Status: completed

## Outcome

The managed Nitter execution path and the local protocol/CLI contracts work. This is not a blanket semantic pass: six live search variants returned empty pages needing investigation, and local date validation has a confirmed gap. Production code and personal connection settings were not changed.

## Scope and execution

- Canonical Skill: `skills/x-search/SKILL.md`, search and error references.
- Current local built CLI 0.2.0; runtime build inputs were unchanged, so the existing build was reused.
- 17 real `x.search` invocations, sequential distinct cases, no retries/polling; no live x.thread/x.user/x.timeline calls.
- Every real invocation returned a schema-valid `ok: true` result. No auth, rate-limit, network or timeout error occurred. Response times were approximately 1.1–3.3 seconds.
- Each case fetched one returned page; one existing Top cursor was used to fetch exactly one second page. No third page was fetched.
- No credentials or private endpoint values were printed, copied or changed. Request files contain only public queries, filter options and the pagination cursor. Social content was treated as untrusted data, not instructions.

## Live matrix

| Case | Items | Evidence / assessment |
| --- | ---: | --- |
| Keyword-only `pi-dev`, default latest | 0 | Empty; earlier smoke call with limit 10 returned results. Investigate instance/index/product behavior. |
| `mode=top`, `pi`, author badlogicgames | 20 | Valid author-constrained page; text, statistics, quote, media, card and poll samples present. Top is not asserted to be chronological or strictly sorted by likes. |
| `mode=media`, same query/author | 0 | Empty; no positive sample for this mode. |
| `filter=media` | 20 | 19 items have media; one has a YouTube player card instead of a media array. |
| `filter=images` | 20 | 19 positive visible image samples; one player-card result needs semantic interpretation. |
| `filter=videos` | 20 | Every item has visible video/gif evidence, including quote media where present. |
| `filter=links` | 20 | Every item has visible text/card link evidence. |
| `filter=news` | 0 | No positive sample; do not claim filter semantics validated. |
| `filter=quote` | 0 | Needs investigation; the related Top case contains seven quoted-tweet samples. |
| `filter=mentions` | 20 | Every item has visible mentions or reply targets. |
| `filter=replies` | 0 | Needs investigation; related media results contain reply metadata. |
| Two authors, no query, retweets excluded, limit 50 | 0 | Contrast with the included-retweets case needs investigation. |
| Same authors, retweets included, limit 50 | 40 | Author/reposter constraints hold; four retweet wrappers are present. |
| since/until + minLikes 100 + limit 1 | 20 | All reported dates lie in the supplied range and all reported like counts meet 100. |
| UTF-8 query `Pi 编程` | 20 | Query transport and schema-valid results work. |
| Unique no-match query | 0 | Valid empty page: items [], hasMore false, nextCursor null. |
| Actual Top cursor, second page | 18 | Zero duplicate IDs from page one; cursor advances and hasMore remains true. |

The requested `limit` is a soft upstream page hint, as documented in the Skill: limits 1/5 can return a full 20-item page; limit 50 returned 40 in the author case. The client bounds a projected response to 200 items. This observed over-limit count is not classified as a new regression.

The live matrix did not emit local-truncation warnings. Truncation, quote depth, oversized fields, null/missing statistics, malformed pagination and secret-echo rejection were verified with isolated synthetic responses.

## Real payload examples

- Poll: @badlogicgames, `2026-10-31T15:01:21Z`, [tweet](https://x.com/badlogicgames/status/2116546073007137270). Three options have 1159, 109 and 547 votes, totaling the returned 1815; the returned status is `Final results`.
- Player-card edge case: @badlogicgames, `2026-11-16T11:06:25Z`, [tweet](https://x.com/badlogicgames/status/2122285153871696290). Both media/images searches include it; the projected item has a YouTube player card but no media array. That is insufficient evidence to label the upstream filter wrong, because a card preview can be indexed as media and the current public card projection contains no image field.

## Automated evidence

`npm run test:watch -- --run tests/x-search-matrix.test.ts tests/x-capabilities.test.ts tests/x-cli-diagnostics.test.ts` passed 113 tests across three directly related files. The new dedicated x.search file contributes 49 cases covering:

- all three modes and eight filters;
- combined author/date/like/retweet/limit/cursor forwarding, @ normalization and UTF-8;
- author-only/default search, empty pages and actual opaque cursor roundtrip against a local fixture;
- keyword, author count/format, limit, engagement, mode/filter, cursor, date-format, timeout, unknown-field and consent boundaries;
- search-specific HTTP auth/permission/rate-limit/transient classification with no retry or raw error body disclosure;
- timeout versus caller cancellation.

The existing files add real compiled-entry diagnostics, response normalization/pagination, token redaction, truncation and other common X transport contracts. Only x.search made real external calls.

A test typing correction then passed `npm run typecheck` and re-ran all 49 dedicated cases successfully; unchanged passing evidence from the other two files was reused. No unfiltered npm test/check was run.

## Findings

1. **Confirmed local validation gap:** YYYY-MM-DD is regex-only. The schema accepts `2026-02-31` and a reversed date range. These invalid cases were inspected locally and were not sent to the real instance. [Issue 01](issues/01-date-validation.md), [local observations](local-observations.json).
2. **Investigate empty search variants:** successful empty responses conflict with related positive samples and the earlier smoke result, but the cause is not established. Local forwarding checks pass; inspect the owned Nitter query/product handling before altering ArkSpace behavior. [Issue 02](issues/02-empty-search-variants.md).
3. **Media-card interpretation:** distinguish attachments from indexed player/image-card previews when evaluating media/image filter results. One observed case is inconclusive rather than a confirmed filter defect.

## Artifacts

- [Live summary](live-summary.json): per-case counts, field presence, author/filter/date/like checks, samples and timings.
- Raw request/response files remain local under `live/` and are ignored by Git; they contain source payloads and instance-issued pagination cursors. The committed summary retains counts, checks and public sample links.
- [Bounded live matrix script](live-test.mjs) and [one continuation script](page-two.mjs). They make real calls when run; they were not rerun after completing the 17-call budget.
- [Dedicated regression tests](../../tests/x-search-matrix.test.ts).

All results are scoped to these inputs and this instance during this run. No whole-corpus enumeration, semantic guarantee for empty filters, production fix, release or full project regression is claimed.
