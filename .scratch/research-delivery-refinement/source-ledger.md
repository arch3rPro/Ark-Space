# Source ledger for the grilling replay

Run type: same-session author replay with real source retrieval.

Revision: `6f7f7831a625f040a8e06a0e7954826b87ce775a`, previously resolved in this conversation. This replay targets that fixed revision. Source transport: bounded anonymous HTTPS GET to known raw file URLs, verified TLS, redirects refused, 15-second timeout and 200 KiB per response. Five successful requests, 16,070 bytes total. File hashes and exact URLs are in [manifest](evidence/manifest.json).

| Claim | Evidence and location at the revision | Type / support | Open check |
| --- | --- | --- | --- |
| grill-me invokes grilling | `skills/productivity/grill-me/SKILL.md`, line 7 | Skill instruction / supported | Actual nested invocation on target host |
| grill-with-docs invokes grilling and domain-modeling | `skills/engineering/grill-with-docs/SKILL.md`, line 7 | Skill instruction / supported | Actual host loading of both Skills |
| Interview uses prerequisite-aware rounds, recommendations and user decisions | `skills/productivity/grilling/SKILL.md`, lines 6–28 | Skill instruction / supported | Host execution adherence |
| User confirms shared understanding after the interview before action | Same file, line 30 | Skill instruction / supported | Host execution adherence |
| Documentation explains the common primitive and wrapper entry points | `docs/productivity/grilling.md`, lines 7–19 and 85–87 | Author documentation / supported | None for the scoped content claim |
| Resolved terms are written during design; ADR offers have three conditions | `skills/engineering/domain-modeling/SKILL.md`, lines 60–74 | Skill instruction / supported | Actual filesystem writes on target host |
| Selective installation needs primitives and nested loading has reported failures | `docs/productivity/grilling.md`, lines 69–73 | Author documentation / supported | Reproduce reported behavior in a selected host |

The team-knowledge-base scenario and round labels are authored illustrations of the inspected method. The diagram's three invocation edges come directly from the entry files. Alternative entry points are parallel choices. No remote Skill, script or example program was executed. Retained source bytes use `.txt` extensions for inert evidence storage; source names and locations remain in the manifest.
