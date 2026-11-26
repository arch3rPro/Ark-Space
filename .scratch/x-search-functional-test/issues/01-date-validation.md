# Validate calendar dates and search range order

Status: open
Priority: P2

## Observed

`XSearchRequestSchema` accepts `since: "2026-02-31"` and accepts a range with `since: "2026-12-01", until: "2026-01-01"`. The date helper currently checks only YYYY-MM-DD spelling; no cross-field range refinement is applied.

Evidence: [local observations](../local-observations.json), [request schema](../../../src/protocol/x-schema.ts).

## Expected improvement

Validate real calendar dates and the intended since/until ordering before contacting Nitter. Define whether equal boundaries are permitted, then add schema/dispatcher no-network regression tests. Preserve the existing protocol field names and classified `invalid-request`/`request-schema` result.

No malformed-date request was sent to the user's real instance. Production code was left unchanged in this testing task.
