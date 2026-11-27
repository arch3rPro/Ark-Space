# Hosted Provider run

Read this only for a hosted Research job. Supplied-evidence synthesis does not need `arks`, credentials, or network access.

## Readiness and routing

1. Run `arks --version`. Capability-backed paths require Node.js 22.19.0+ and the installed CLI. If unavailable, explain the dependency and ask before changing the user's environment; preserve any useful source analysis already completed.
2. Run `arks doctor --json` when readiness is unknown. Inspect the Exa/Tavily checks individually; global `ok` can mean an unrelated service is ready. Local readiness is not proof of network access, valid credentials or Research entitlement. If the installed CLI supports `doctor --service`, `arks doctor --service exa --json` or `arks doctor --service tavily --json` can narrow the check; older diagnostics do not require an automatic upgrade.
3. Use `arks provider list` for declared enablement/configuration if needed, not as proof of automatic-order membership: the listing also includes configured Providers outside that order. An automatic Research run uses the configured order filtered to Exa/Tavily; readiness does not add a Provider to it. Leave automatic selection to the runtime and report a routing failure if no eligible Research Provider is selected. Direct the human to inspect Search Order in `arks setup` when that is the blocker. Force Exa or Tavily only when the user requests it. Do not alter order, enablement, credentials, or fallback configuration to make a run proceed.
4. If credentials are missing, direct the human to run `arks setup` in a trusted local terminal. Never ask for an API key in conversation, read credential stores, or put a key in a command argument. Ask before configuration or environment changes. If hosted Research is blocked, describe any useful narrower path and its limitations; honor an explicitly required Provider rather than silently substituting.

## Submit

Build the prompt from the brief in [Research method](research-method.md). Include the testable questions, audience/decision, scope, source requirements, counterevidence and report expectations. Submit only public task context or material whose disclosure the user has authorized; local access is not upload consent.

Choose `concise` for a narrow job, `standard` for an ordinary multi-source investigation, and `deep` when broader coverage justifies higher latency and Provider cost. Depth selects Provider quality controls, not a guaranteed number of research passes. Protocol v1 has an operation timeout, not a common hard cost or query budget. A user hard price cap cannot be guaranteed by setting `timeoutMs` or depth; explain that limitation before committing to a capped job.

Save this Protocol v1 request to an owned temporary JSON file, replacing the illustrative prompt with the task brief:

```json
{
  "protocolVersion": 1,
  "capability": "research.run",
  "input": {
    "prompt": "Compare the current authentication models of these APIs. Prefer official documentation, cite material claims, and identify unresolved differences.",
    "depth": "standard",
    "timeoutMs": 600000
  }
}
```

```bash
arks invoke research.run --input <temporary-json-file>
```

For an explicitly requested Provider, add `"provider": "exa"` or `"provider": "tavily"`. Preserve configured key handling and safe fallback otherwise. Read the single JSON envelope and remove the owned temporary request file. Do not use repository source paths as the executable entry.

## Interpret and review

Treat `data.report` as a draft and `data.sources` as source metadata, not verified facts. `data.evidenceArtifact` is source-level-only, not fetched passages or claim proof. Exa's optional `data.grounding` is a Provider assertion of support; Tavily's source list does not claim passage-level grounding. `ok: true` does not mean the claims have been verified.

Follow [Evidence review](evidence-review.md) against the consequential questions in the brief. Keep `warnings` visible, including absent source evidence and budget-limited output. Identify the actual Provider; attempts are not completed research. Return a bounded synthesis or the requested artifact, not the raw Protocol envelope or entire Provider payload.

## Lifecycle

ArkSpace remains attached while the remote Research Job runs. Exa supports cancellation; ArkSpace waits for confirmed terminal settlement before considering fallback safe. Tavily documents polling but no cancellation endpoint. Protocol v1 has no detached Research status, resume, or manual cancel command.

If failure evidence says submission acceptance is unknown, check the Provider dashboard before retrying; neither Provider guarantees create idempotency. If a remote Job is `possibly-running`, report its Job ID and do not submit a duplicate. Stopping local polling is never proof that Provider-side work stopped. Retain lifecycle warnings even when the host can provide a useful partial answer from existing evidence.
