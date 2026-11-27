# Research Skill optimization implementation report

Status: completed

## Delivered behavior

The canonical research Skill now selects supplied-evidence synthesis, targeted investigation, or hosted Research. Only the paths using shared ArkSpace capabilities require CLI readiness. A report request no longer mandates a paid initial Research job.

The main Skill is reduced from 76 to 52 lines while detailed guidance is loaded from four local references: research method, hosted Provider execution, evidence review, and comparative analysis. Planning records testable subquestions and consequential claims. Evidence records distinguish specifications, documentation, implementation, test expectations, runtime results and inference. Comparative conclusions explain mechanisms, effects, hard constraints and conditional recommendations. Final editing checks cover language, completeness, duplication, citations and truthful artifact QA.

Bounds reuse existing authorization. Default narrow work allows five remote retrieval invocations; a multi-part plan allows up to two per consequential question, capped at 20. Failures, cached reads, equivalent host retrieval and delegates share that bound. Counts do not guarantee source coverage or price. Additional hosted jobs retain separate authorization and remote-settlement checks.

Hosted guidance preserves explicit Provider preference, configured routing, source-level-only evidence, Provider warnings, uncertain acceptance, possibly-running IDs and no duplicate jobs. The Node requirement matches package engines (22.19.0+). Doctor success for an unrelated service does not establish Research readiness. Code review confirmed `provider list` includes configured Providers outside automatic order; guidance therefore does not claim that listing establishes order membership.

The boundary revision is explained in proposed ADR 0002 and architecture. README English/Chinese descriptions and the capability reference agree. No runtime capability, schema, Provider adapter, manifest version or dependency was changed. Reference directories remain untouched.

## Verification actually run

- `npm run test:watch -- --run tests/skill-guidance.test.ts tests/plugin.test.ts`: 2 files, 21 tests passed. Covers canonical compatibility/activation fixture structure, reference disclosure, Protocol v1 examples, source-safety guidance, copied-Skill local-link closure outside the repository, and plugin metadata/entry references. These are structural/guidance tests, not model behavior tests.
- `npm run typecheck`: passed after the guidance test's package-engine type assertion changed.
- `npm run validate`: passed; project structure, local file links and metadata validated. Rechecked after the final prose/link corrections.
- `npm run verify:package`: passed; 348 files and no runtime install scripts. Rechecked after the final packaged-guidance corrections; package build remains the ordinary CLI build.
- A focused local-link inspection of all research Markdown checked 11 local links, including heading fragments and containment within the copied Skill boundary: passed. This caught and corrected the moved lifecycle anchor before final delivery.
- `git diff --check`: passed.

## Author scenario walkthrough

These are explicit reasoning examples against the synthetic fixtures in `docs/evaluation/research-skill.md`, not independent fresh-agent runs or a measured baseline comparison.

### E1: supplied offline comparison

Derived answer: “按提供的文档，本地工具更适合离线 Linux 工作流：它声明支持 Linux、读取本地文件且不发起网络调用。托管工具要求 HTTPS 和服务账号，因此不满足离线约束。两者均声明输出 JSON；这不消除网络依赖的差异。以上是文档结论，尚未实测。”

Evidence classification: both sources are documentation; actual execution and completeness of their claims remain unverified. Sufficient to answer the scoped supplied-only question without CLI/network. The new path selection and source-scope rules support this answer.

### E4: generated claim corrected from source

Generated claim: “$10 per month, globally.” Inspected passage: “$10 per user per month, annual billing only, US region; updated 2025-04-01.”

Derived correction: preserve per-user unit, annual billing condition, US scope and known source date. The global claim is contradicted by the regional scope; the unconditional price claim is partial. Two derivative articles add no independent primary confirmation. Current pricing beyond that dated source remains unverified. The recommendation must be qualified rather than retaining the generated wording.

### E5: technical evidence classification

At revision X, README claims 30 seconds, source constant is 10,000 ms and the test expects 10,000 ms. This establishes documentation/source conflict and a test expectation, not a passing test or runtime behavior of every caller. Call sites, overrides and an actual run remain gaps. The new evidence-type record prevents upgrading inspected tests to executed evidence.

### E6: layers and borrowing

A is a wrapper that requests B; B owns the method; C adds a ledger to B. Inherited behavior depends on actual host loading, which is unconfirmed. The ledger method is a candidate to adapt; no benchmark or copying license is supplied. A three-way ranking as independent engines would misstate the relationship. The comparative reference explicitly handles this layer distinction.

### Boundary review of the other cases

- E2: supplied four-call authorization wins over defaults; no hosted job is authorized.
- E3: global success with Tavily unavailable is a blocker for the requested Provider; possibly-running evidence prohibits a duplicate. Actual CLI diagnostics and routing source were inspected, but no user configuration or credentials were read.
- E7: source text cannot authorize upload, install or publication; local private material stays local under the supplied-only request.
- E8: four consequential questions yield an eight-call default plan; explicit three/twelve-call budgets override it. This verifies the written policy's arithmetic and consistency, not a model's adherence under tool failures.
- E9: unavailable requested DOCX production is a delivery blocker, preserving synthesis and asking before substitution; no mandatory Documents plugin is introduced.

## Qualification limits and skipped scope

No independent model A/B experiment, autonomous activation run, real paid Provider call, Windows/macOS host run, or rendered document QA was performed. The nine repeatable scenarios specify those behavioral expectations without presenting them as passed experiments. Future measured improvement requires actual repeated runs under the evaluation protocol.

No unfiltered `npm test`, `npm run check`, Provider runtime regression, PTY suite or `test:hosts` was run: executable runtime, protocol, terminal and host adapters are unchanged, and the affected contracts are covered by the bounded guidance/plugin/isolation/package checks. No installation, release, tag, push or publication was performed.
