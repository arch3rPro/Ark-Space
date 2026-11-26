import { describe, expect, it } from "vitest";
import { CONTEXT, SERVICE_CONTEXTS, SETUP_GOALS, contextForService, pageTabs } from "../src/tui/contexts.js";
import { currentProvider, initialState, reduce, rowCount, type State } from "../src/tui/controller.js";
import { serviceGuidance, shouldOfferGoals } from "../src/tui/guidance.js";
import { contextLabel, keyBar, pageLines } from "../src/tui/view.js";
import { msg } from "../src/tui/messages.js";

function empty(): State {
  return { ...initialState("en", ""), loading: false, snapshot: { providerOrder: ["exa", "tavily", "firecrawl"], providers: ["exa", "tavily", "firecrawl", "searxng"].map(id => ({
    id: id as "exa" | "tavily" | "firecrawl" | "searxng", enabled: id !== "searxng", keys: id === "searxng" ? [] : [{ reference: `env:${id.toUpperCase()}_API_KEY`, keyId: id, source: "missing", hasLocal: false, available: false, status: "enabled", ownedResources: 0 }], instances: [],
  })) } };
}

it("offers goals only for genuinely empty, successfully loaded configuration", () => {
  expect(shouldOfferGoals(empty())).toBe(true);
  expect(shouldOfferGoals({ ...empty(), loading: true })).toBe(false);
  expect(shouldOfferGoals({ ...empty(), snapshot: { providerOrder: [], providers: [] } })).toBe(false);
  expect(shouldOfferGoals({ ...empty(), connectionErrors: ["nitter"] })).toBe(false);
  const external = empty(); external.snapshot!.providers[0]!.keys[0]!.source = "environment";
  expect(shouldOfferGoals(external)).toBe(false);
  const registered = empty(); registered.snapshot!.providers[0]!.keys[0]!.reference = "env:MY_MISSING_EXA_KEY";
  expect(shouldOfferGoals(registered)).toBe(false);
  expect(shouldOfferGoals({ ...empty(), weknora: { baseUrl: "", allowRanges: [], source: "managed", available: false, hasLocal: true, status: "missing", sharedProviders: [], warnings: [] } })).toBe(false);
});

describe("goal selection", () => {
  it("defaults to Cancel without effects or snapshot changes", () => {
    const original = empty();
    const opened = reduce(original, { type: "goalIntent" });
    expect(opened.effects).toEqual([]);
    expect(opened.state.modal?.cursor).toBe(0);
    const cancelled = reduce(opened.state, { type: "modalPick" });
    expect(cancelled.effects).toEqual([]);
    expect(cancelled.state.snapshot).toBe(original.snapshot);
    expect(cancelled.state.page).toBe(original.page);
    expect(cancelled.state.modal).toBeNull();
  });

  it.each(SETUP_GOALS)("$id routes to its catalog page without any writes, tests or enablement", goal => {
    const original = empty();
    const opened = reduce(original, { type: "goalIntent" }).state;
    const index = opened.modal!.items.findIndex(item => item.value === goal.id);
    const selected = reduce({ ...opened, modal: { ...opened.modal!, cursor: index } }, { type: "modalPick" });
    const destination = SERVICE_CONTEXTS.find(context => context.index === goal.context)!;
    expect(selected.state.context).toBe(goal.context);
    expect(selected.state.page).toBe(destination.page);
    expect(selected.state.region).toBe(goal.id === "web" ? "top" : "content");
    expect(selected.state.snapshot).toBe(original.snapshot);
    expect(selected.effects).toEqual([]);
  });

  it("does not interrupt editing, testing, loading, or a dirty order draft", () => {
    const editing = reduce({ ...empty(), region: "content" }, { type: "keyAdd" }).state;
    expect(reduce(editing, { type: "goalIntent" }).state.modal).toBeNull();
    expect(reduce({ ...empty(), svcBusy: "op" }, { type: "goalIntent" }).state.modal).toBeNull();
    expect(reduce({ ...empty(), loading: true }, { type: "goalIntent" }).state.modal).toBeNull();
    const dirty = reduce({ ...empty(), page: "config", orderDraft: ["tavily", "exa"] }, { type: "goalIntent" });
    expect(dirty.state.modal).toBeNull();
    expect(dirty.state.statusWarn).toBe(true);
    expect(dirty.state.orderDraft).toEqual(["tavily", "exa"]);
  });
});

it("uses one catalog for deep links, labels, grouping and connection row counts", () => {
  expect(SERVICE_CONTEXTS.filter(context => context.service)).toHaveLength(7);
  expect(new Set(SERVICE_CONTEXTS.map(context => context.index)).size).toBe(8);
  for (const definition of SERVICE_CONTEXTS) {
    expect(contextLabel(definition.index)).toBe(definition.label);
    expect(pageTabs(definition.page)).toContain(definition.index);
    if (!definition.service) continue;
    expect(contextForService(definition.service)).toBe(definition.index);
    const state = { ...empty(), ...initialState("en", "", definition.index), loading: false, snapshot: empty().snapshot };
    expect(state.page).toBe(definition.page);
    if (definition.kind === "connection") expect(rowCount(state)).toBe(definition.rows);
  }
  expect(contextForService("unknown")).toBeUndefined();
});

it("finds provider data by ID even when snapshot order changes", () => {
  const state = empty(); state.snapshot!.providers.reverse();
  expect(currentProvider(state)?.id).toBe("exa");
  expect(pageLines(state, 120).join("\n")).toContain("EXA_API_KEY");
  state.context = CONTEXT.firecrawl;
  expect(currentProvider(state)?.id).toBe("firecrawl");
  expect(pageLines(state, 120).join("\n")).toContain("FIRECRAWL_API_KEY");
});

it("distinguishes saving a key, enabling the provider and including it in automatic routing", () => {
  const state = empty();
  expect(serviceGuidance(state)?.next).toBe("nextKey");
  const provider = state.snapshot!.providers[0]!;
  Object.assign(provider.keys[0]!, { available: true, hasLocal: true, source: "local" });
  provider.enabled = false;
  expect(serviceGuidance(state)?.next).toBe("nextProviderEnable");
  provider.enabled = true;
  expect(serviceGuidance(state)?.next).toBe("nextProviderOrder");
  provider.automaticPosition = 1;
  expect(serviceGuidance(state)?.next).toBe("nextProviderReady");
  provider.keys[0]!.status = "cooldown";
  expect(serviceGuidance(state)?.next).toBe("nextProviderHealth");
  const searxng = { ...empty(), context: CONTEXT.searxng };
  expect(serviceGuidance(searxng)?.next).toBe("nextInstance");
});

it("distinguishes connection configuration, local services and a real ChatGPT completion check", () => {
  const state = { ...empty(), context: CONTEXT.weknora };
  expect(serviceGuidance(state)?.next).toBe("nextEndpoint");
  state.weknora = { baseUrl: "https://fixture.invalid/api/v1", allowRanges: [], source: "managed", hasLocal: false, available: false, status: "missing", sharedProviders: [], warnings: [] };
  expect(serviceGuidance(state)?.next).toBe("nextConnectionKey");
  state.weknora.available = true;
  expect(serviceGuidance(state)?.next).toBe("nextConnectionReady");
  const tools = { ...empty(), context: CONTEXT.usegpt };
  expect(serviceGuidance(tools)?.next).toBe("nextUsegptConfig");
  tools.usegpt = { configured: true, daemonRunning: false, tunnelRunning: false, issues: [], keySource: "file", savedKey: true };
  expect(serviceGuidance(tools)?.next).toBe("nextUsegptStart");
  tools.usegpt.daemonRunning = tools.usegpt.tunnelRunning = true;
  expect(serviceGuidance(tools)?.next).toBe("nextUsegptReady");
});

it.each(["en", "zh"] as const)("renders %s capability and next-step guidance without a new menu destination", lang => {
  const state = { ...empty(), lang };
  const text = pageLines(state, 120).join("\n");
  expect(text).toContain(msg(lang, "guideCapabilities", { text: msg(lang, "capExa") }));
  expect(text).toContain(msg(lang, "guideNext", { text: msg(lang, "nextKey") }));
  expect(keyBar(state, 160)).toContain("[g]");
});
