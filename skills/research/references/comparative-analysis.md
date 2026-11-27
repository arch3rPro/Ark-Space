# Comparative analysis

Load this for multi-constraint selection, migration, layered alternatives or a detailed comparison. For straightforward differences/usage questions, begin with the small-task workflow in Research. Use inspected investigation evidence or supplied materials. Missing cells stay unconfirmed.

## Establish a comparable basis

1. Identify the decision: explain differences, map scenarios, select an option, or assess migration. Do not force a winner for a differences-only question.
2. Normalize object level, date, version/revision, runtime/host, configuration, geography and measurement conditions. An entry point, its underlying capability and an extension are related objects, not automatically independent competitors. Explain the relationship before comparing them.
3. Derive dimensions from the user's task. Separate hard requirements, tradeoffs and irrelevant attributes. Useful dimensions can include mechanism, input/output, dependency, cost, security boundary, failure behavior, compatibility and maintenance.
4. Mark absent evidence as **unconfirmed**, an irrelevant dimension as **not applicable**, and a negative only when inspected evidence supports it. Distinguish a documented promise from implementation and actual runtime results.

## Explain consequences

For each decision-relevant difference, connect the evidence to the mechanism and then the practical effect. For example, a stateful remote service may provide durable jobs while introducing ownership, cancellation and billing concerns; a local guidance path may avoid service setup while depending on host tools. Check that these statements apply to the actual objects rather than assuming them from their labels.

Use a compact matrix when dimensions are comparable:

| Dimension | Option A | Option B | Consequence / evidence |
| --- | --- | --- | --- |
| Required environment | Inspected requirement | Confirmed requirement or unconfirmed | Effect on the user's hard constraint |
| Mechanism and dependencies | Supported fact | Supported fact | Workflow or operating cost |
| Failure and recovery | Known boundary | Known boundary | Risk and reversal condition |

Adapt or omit the template. Cite material cells or the associated explanation. Do not repeat the full table in prose; use prose for the reason and implication.

## Use one shared scenario

Choose a concrete task close to the user's goal. For each alternative, explain the input/preconditions, what the user and tool actually do, what result remains, and when that result is valuable. State any extra setup, persistence, cost or review work. Keep the scenario illustrative and base its mechanics on inspected evidence.

For example, when comparing a plain interview wrapper and a wrapper that also records a domain model, use the same team-knowledge-base design question. One path clarifies goals and decisions in conversation; the other additionally resolves terms and records suitable decisions in project documents. Explain when durable records justify that extra work. A shared example makes the choice conditions concrete.

For layered objects, load [Presentation](presentation.md) and show their invocation/extension relationships. Put alternative entry points beside each other; only draw a sequential process when the sources establish that order. Short descriptive source labels can support a whole connected explanation.

## Recommend conditionally

First exclude options proven to violate hard constraints. For remaining choices, state the goal, supporting evidence, tradeoff and circumstances that would reverse the recommendation. If a decisive feature remains unconfirmed, give a conditional conclusion and the precise verification needed rather than treating missing evidence as failure.

For borrowing, distinguish the reusable method from its prerequisites and adaptation cost. Check applicable licensing before copying code or assets; a useful pattern is not permission to reproduce an implementation. Research does not authorize installation, migration or implementation.

Avoid numeric scores unless requested or justified by comparable measurements and explicit weights. Never invent benchmarks, treat missing values as zero, or claim a causal explanation from correlation alone.

## Handoff check

The answer should establish: comparable scope; evidence for important differences; mechanisms and practical effects; a shared scenario with goal, workflow and output; suitable choice conditions; unresolved facts that could change the choice. Keep investigation details in working context and deliver the depth the user requested. Check diagram relationships against the source before layout polish. Use quantitative charts only with meaningful measurements.
