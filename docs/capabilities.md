# Skill, Capability, and Provider Reference

This reference maps each canonical Skill to its public `arks` capabilities and Provider implementations. Use it to decide which Skill to activate and which Provider credentials an operation can require. Execution and failure semantics are defined in [Architecture](architecture.md#capability-handlers); request and result fields are defined by [`schemas/protocol/v1/`](../schemas/protocol/v1/).

## Skill abilities

| Skill | User-facing abilities |
| --- | --- |
| [`askme`](../skills/askme/SKILL.md) | Clarify consequential requirements, preserve agreed constraints, and recover alignment after execution drift using host conversation and context tools. |
| [`notes`](../skills/notes/SKILL.md) | Write a finished, retrievable note from research results using a complete template, verified and inferred statements, and a Skill-local lint check. |
| [`web`](../skills/web/SKILL.md) | Find public sources, retrieve exact pages, discover or crawl sites, extract schema-bound data, and collect implementation examples. |
| [`research`](../skills/research/SKILL.md) | Produce a bounded, cited synthesis from supplied material, targeted investigation, or hosted Research; explain comparisons and decision-relevant uncertainty. |
| [`browser`](../skills/browser/SKILL.md) | Open an owned remote browser session, inspect page state, perform confirmed structured interactions, verify results, and close the session. |
| [`monitor`](../skills/monitor/SKILL.md) | Create and manage persistent recurring searches or site-change checks, including lifecycle operations and run history. |
| [`weknora`](../skills/weknora/SKILL.md) | Search, ingest, inspect, and answer questions over a user's own WeKnora knowledge base through its REST API. |

`research` selects supplied evidence, native host retrieval or hosted Research according to the task. Exact GitHub files and their direct dependencies use the same lightweight host fetch/read path; project-level analysis and issue/PR work select `gh-repo`. ArkSpace paths require the CLI and applicable readiness; hosted `research.run` requires Exa/Tavily and keeps the lifecycle below. Small tasks start from the main workflow; planning, extended review, complex comparison and presentation references load by trigger. Reports separate investigation depth from answer depth, use helpful relationship visuals and shared scenarios, and keep routine logs in working records. Host renderers and sibling Skills are optional. See [Research Skill evaluation](evaluation/research-skill.md) for behavior cases.

`notes` is guidance with one Skill-local Node.js 20+ lint script and has no `arks` capability, Provider, network, or sibling-Skill dependency; see [ADR 0025](adr/accepted/0025-notes-skill.md).

`askme` is guidance-only and has no `arks` capability, Provider, network, or sibling-Skill dependency. Its [canonical instructions](../skills/askme/SKILL.md) define when to ask, when to continue, and how to distinguish a challenge from a requirement change.

`gh-repo` is an independent Skill for revision-pinned GitHub project analysis and supporting issue/PR inspection. It uses host tools and native GitHub CLI/API reads, not an `arks` capability or Provider. See its [canonical instructions](../skills/gh-repo/SKILL.md).

`weknora` remains independently usable with its environment variables and has no mandatory CLI or Provider dependency. Version 0.1.4 implements optional managed configuration and the verification/list/detail/search capabilities below. The canonical Skill selects the independent environment path or supported managed path without a mandatory CLI dependency.

## Optional WeKnora connection verification

`arks invoke weknora.connection.verify --input request.json` sends one `GET /auth/me` to the selected connection after explicit consent. Its strict request is:

```json
{"protocolVersion":1,"capability":"weknora.connection.verify","input":{"confirmed":true,"timeoutMs":5000}}
```

An explicit user request to read the configured instance authorizes contacting it; `confirmed: true` records that authorization, including for request logging. HTTP is supported; its plaintext credential warning is informational, and no separate permission is required. A complete external `WEKNORA_BASE_URL` / `WEKNORA_API_KEY` pair takes precedence; an incomplete pair fails without mixing sources. Otherwise the runtime resolves `connections.weknora` and its dedicated stored credential. The human configures the managed connection with `arks setup weknora` in a trusted terminal.

This capability is not a Web Provider: it does not join search order, rotation, or fallback. Its additive Protocol v1 response uses `connection: "weknora"`, not `provider` or `attempts`. Success reports only `source` and `data: {outcome: "accepted", status: 200}` (or another accepted 2xx status), never identity details. Failure reports a classified non-secret error with `retryable: false`; 403 is ambiguous permission/scope/policy evidence, not proof of an invalid key. Consumers must dispatch by capability and use its [request](../schemas/protocol/v1/weknora-connection-verify-request.schema.json) and [response](../schemas/protocol/v1/weknora-connection-verify-response.schema.json) schemas.

Configuration resolution and network execution share a maximum five-second deadline. Authenticated requests support valid localhost, private, and public destinations without CIDR exceptions, using validated DNS with a pinned address, verified TLS, 16 KiB response headers, and a 64 KiB response body. Redirects are refused and ambient proxies are not used. Cancellation aborts in-flight requests. Verification creates no content, session, persistent health, or key-pool state, and does not establish retrieval, ingestion, or chat permission. The optional execution boundary is recorded in [ADR 0019](adr/accepted/0019-optional-weknora-managed-connection.md).

## Optional WeKnora retrieval

| Capability | Input beyond common consent/transport/deadline | Data |
| --- | --- | --- |
| `weknora.knowledge-bases.list` | `page`, `pageSize` | `knowledgeBases`, optional pagination metadata |
| `weknora.knowledge-bases.get` | optional `knowledgeBaseId` | `knowledgeBase` with retrieval capability flags |
| `weknora.search` | `query`, optional `knowledgeBaseId`, `limit` | selected knowledge-base ID, query, bounded results with document/chunk references |

Use the same `arks invoke <capability> --input request.json` boundary and `confirmed: true` after network consent. Retrieval defaults to five seconds with a maximum of thirty seconds for the whole operation; headers are bounded to 16 KiB and the response body to 2 MiB. Common source selection, informational plaintext-HTTP warning, DNS pinning, redirect refusal, TLS validation, and no-fallback rules are unchanged. Legacy `allowHttp` request fields are accepted but ignored; omit them from new requests. Query content leaves the local host when searching; obtain consent before the first such submission.

Detail/search use the managed default knowledge-base ID only when no explicit ID is supplied. A missing selection fails before network activity. Search reads the target's detail first, requires vector or keyword retrieval, then submits documented `query_text` and `match_count` fields to its hybrid-search route with `resource_urls=handle`. No usable index is `no-index`, distinct from empty success. Null list/search results normalize to empty arrays. Responses are validated and projected; no parsing-state or passage-offset claims are fabricated.

All operations return the non-Web `connection: "weknora"` envelope. Request/response schemas are in [`schemas/protocol/v1/`](../schemas/protocol/v1/); supported bounds and examples are in the self-contained [managed Skill guide](../skills/weknora/references/managed.md). Imports, document/chunk operations, multi-base search, and chat remain independent REST/script operations using manually supplied environment credentials; the runtime never exports a stored key for them.

## Stateless operations and bounded jobs

| Skill | Capability | Ability | Providers | Provider behavior |
| --- | --- | --- | --- | --- |
| `web` | `web.search` | Search the public Web for ranked sources. | Exa, Tavily, Firecrawl, SearXNG (explicit instances) | Configured order and classified fallback; SearXNG uses instance rotation/failover without keys and is not added to the default order. |
| `web` | `web.related` | Find pages related to a known URL. | Exa | Single Provider. |
| `web` | `web.fetch` | Retrieve content from exact URLs and return bounded response IDs for later reads. | Exa, Tavily, Firecrawl, Local (explicit and disabled by default) | Remote Providers use configured order, key rotation, and classified fallback. Response bodies are held in a private bounded TTL cache; `web.content.get` reads them by opaque response ID. |
| `web` | `web.content.get` | Read cached fetch content with offset/limit and exact case-sensitive or case-insensitive text lookup. | Local cache | IDs expire and are bounded by configured count and bytes; search response IDs are not accepted. Case-insensitive literal lookup is Unicode-aware and preserves original UTF-16 offsets. |
| `web` | `web.map` | Discover URLs within a site. | Tavily, Firecrawl | Configured order, key rotation, and classified fallback. |
| `web` | `web.crawl` | Traverse and retrieve a bounded site area. | Tavily, Firecrawl | Fallback only after the prior remote outcome is safely settled. |
| `web` | `web.extract` | Extract schema-bound structured data from pages. | Firecrawl | Single Provider; model-backed remote job. |
| `web` | `code.context` | Retrieve current implementation examples and supporting context. | Exa | Single Provider. |
| `research` | `research.run` | Run a bounded multi-source research synthesis. | Exa, Tavily | Fallback only after the prior Research Job is safely settled. |

## Automatic Web reads

By default, `web.search` and remote `web.fetch` start at the beginning of `providerOrder` and return the first success, including an empty result. Each Provider rotates its own keys across requests. To distribute starting positions, add this top-level field to your existing `config.json` (JSON fragment).

```json
{ "webProviderStrategy": "round-robin" }
```

Remove the field or set it to `"ordered"` to restore the default. The stored position is used again if you re-enable rotation. Only include Providers authorized to receive the query or URLs. Each can become the first destination. A request with an explicit Provider stays pinned and leaves automatic positions alone. Local fetch requires explicit selection. Automatic SearXNG selection requires search and explicit inclusion in the order. Its namespaced options require explicit selection.

Round-robin follows the configured order after the last reserved Provider, wrapping to the beginning. It skips disabled, unconfigured and incompatible entries. If the previous Provider leaves the order, selection starts from the beginning. Search and fetch reserve their starts independently under the shared state lock before network I/O. A selected start counts once even on failure or subsequent cancellation. Key retries, SearXNG instance failover and Provider fallback spend no further turns. Old v1 files load directly. The optional `lastWebProvider` state field records Provider IDs only. Older builds with strict schemas reject files containing the new fields.

When a Provider permits `network` fallback, automatic reads divide the remaining deadline among eligible Providers. Its keys or instances share that Provider’s time. A timed-out attempt reports `network`. The next Provider can run only while retry is safe and the operation is active. User cancellation and total timeout stop the operation. An adapter that ignores abort may still be running when the caller stops waiting.

### Unavailable key pools

A selection failure adds no attempt. A valid available key wins. Otherwise, a mixed pool reports the earliest recovering key’s `rate-limit` or `quota` error and wait in milliseconds, with rate limiting winning a tie. Rejected credentials report `auth`. Operator-disabled keys and missing values have distinct `config` messages, with disablement taking precedence. Invalid active overrides fail validation. Protocol v1 exposes the wait in the error message. The CLI and MCP use the same classification.

A Provider’s `fallbackOn` governs classified failures, including later requests that encounter a still-restricted pool. The default permits `rate-limit`, `quota`, `network` and `transient`. A 401 disables the key and blocks default cross-Provider fallback when the pool has no other usable key. A 403 reports `permission` and leaves the key enabled. Operator disablement survives all results. A late success records checked time while preserving active cooldown, exhaustion or authentication disablement. Selection resumes at cooldown expiry. Replace or re-enable rejected credentials through Setup. New failures update health in the order recorded under the lock.

## SearXNG search

SearXNG and the rebuilt human Setup workbench are included in [0.1.3](../release/0.1.3.md); the release notes record verification evidence and qualification limits. Keyless Exa MCP access and Tavily/Firecrawl OAuth are research topics only, not implemented Providers or authentication backends.

Run `arks setup` in a trusted local terminal to append user-chosen instances and their individual CIDR exceptions. There is no public default endpoint. The earlier `arks provider configure searxng --base-url https://search.example.com` command explicitly replaces the list with a single instance. For private self-hosting, explicitly permit only the required IP CIDR (for example `127.0.0.1/32`); permissions belong to each `providers.searxng.instances` entry independently of `localFetch` and other instances. Legacy single-instance config remains readable.

Select it strictly with `arks web search "query" --provider searxng` or machine input `provider: "searxng"`. Configuration does not add it to `providerOrder`; operators may manually place `"searxng"` in that array to opt into ordered fallback governed by its `fallbackOn`. Explicit selection never switches Provider.

A persisted SearXNG instance list takes precedence over `SEARXNG_URL`, then `SEARXNG_BASE_URL` (each environment variable supplies one instance). Environment endpoints are resolved only at runtime and are never written to config. Endpoints must be credential-free HTTP(S) base URLs without a query or fragment; path prefixes are retained. No API key, authentication header, proxy, or automatic endpoint discovery is supported. `provider list` and `doctor` report configuration readiness only; they do not probe connectivity or JSON availability.

`web.search` accepts optional `options.searxng` fields: `categories` and `engines` (arrays), `language` (string), `page` (1–100), `safesearch` (0, 1, 2), and `timeRange` (`day`, `month`, `year`). Supply these through `arks invoke`; there are no dedicated human search flags for them. Categories are strict: empty results never trigger a general-category retry. Date ranges are instance/engine-dependent, not locally verified. Common domain filters are enforced locally on hostname boundaries before `maxResults` truncation. Publication strings are preserved, not interpreted as verified dates. Source engine/category metadata is returned when available.

Every request and redirect uses the bounded DNS-pinned local transport; nonpublic addresses are blocked without an explicit SearXNG CIDR exception. The instance must enable JSON search output. Invalid JSON, malformed results, unsafe source URLs, and oversized responses fail closed. Empty arrays are successful searches. Multiple instances use transactionally advanced persistent round-robin selection, classified safe failover, and independent cooldowns. Attempts omit `keyId`, may carry an anonymous `instanceId`, and never select or update key-pool state. Instance-state metadata contains anonymous IDs rather than private endpoint URLs. Explicit SearXNG selection can switch instances but never Provider; cancellation and the operation deadline bound the whole invocation. Other capabilities reject SearXNG selection. See [ADR 0013](adr/accepted/0013-searxng-keyless-self-hosted-search.md) and [ADR 0014](adr/accepted/0014-searxng-instance-rotation.md).

## Owned resources

Owned resources remain pinned to the Provider and credential key that created them. ArkSpace does not use cross-Provider fallback for later resource operations.

| Skill | Capabilities | Ability | Provider |
| --- | --- | --- | --- |
| `browser` | `browser.open`, `browser.snapshot`, `browser.interact`, `browser.status`, `browser.close` | Create, inspect, operate, query, and close an owned remote browser session. | Firecrawl |
| `monitor` | `monitor.create`, `monitor.list`, `monitor.status`, `monitor.update`, `monitor.pause`, `monitor.resume`, `monitor.trigger`, `monitor.delete`, `monitor.runs`, `monitor.run.get` | Manage Exa recurring-search monitors and inspect their runs. | Exa |
| `monitor` | `monitor.site.create`, `monitor.site.list`, `monitor.site.status`, `monitor.site.update`, `monitor.site.pause`, `monitor.site.resume`, `monitor.site.trigger`, `monitor.site.delete`, `monitor.site.checks`, `monitor.site.check.get` | Manage Firecrawl site-change monitors and inspect their checks. | Firecrawl |

## Provider behavior

- **Configured order** follows local ArkSpace configuration rather than Skill wording.
- **Key rotation** can try another configured key for the same Provider after a classified retryable failure, only when retry safety permits. Asynchronous creation does not retry or fall back while remote acceptance is uncertain.
- **Fallback** can try another Provider only when retry safety and remote completion state permit it.
- **Single Provider** means the capability has one current implementation; the Skill still invokes the provider-neutral `arks` capability.
- **Owned resource** operations resolve the locally stored owner record and use its creating Provider and key.
