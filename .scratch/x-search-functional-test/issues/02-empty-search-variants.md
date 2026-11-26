# Investigate empty search variants against the owned Nitter instance

Status: open
Priority: P2

## Observed

The bounded live matrix returned valid successful envelopes with empty items for:

- `pi-dev`, default latest, limit 5 (the earlier smoke search of the same keyword with limit 10 returned results).
- query `pi`, author `badlogicgames`, mode media.
- the news, quote and replies filters for the same query/author.
- author-only `badlogicgames,pidotdev`, retweets excluded, limit 50.

Related positive samples exist: Top returned 20 items including seven quotes; filter media returned 20 including four reply markers; the author-only variant with retweets included returned 40 items, including four retweet wrappers. These observations warrant investigation, but do not independently prove that all empty searches are incorrect: ranking, product mode and index behavior are upstream-owned.

## Evidence and next investigation

See the committed [live summary](../live-summary.json) for the Top/media and paired excluded/included retweet observations. Full request/response pairs remain local under `live/` (ignored by Git), including `mode-top`, `filter-media`, `authors-no-retweets-max-limit`, and `authors-with-retweets-max-limit`. Local parameter-forwarding tests pass.

Compare the owned Nitter route's generated X query/product mode and response handling with these saved requests; do not silently replace an empty response with another provider or retry it in a loop. No extra live calls were made after the 17-call budget.
