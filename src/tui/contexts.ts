/** Static setup presentation metadata; tab numbers stay internal to the workbench. */
import type { SetupService } from "../diagnostics/readiness.js";

export type Page = "providers" | "config" | "knowledge" | "tools" | "social" | "settings";
export const CONTEXT = { exa: 0, tavily: 1, firecrawl: 2, searxng: 3, weknora: 4, usegpt: 5, order: 6, nitter: 7 } as const;
export const ORDER_TAB = CONTEXT.order;

export const SERVICE_CONTEXTS = [
  { index: CONTEXT.exa, service: "exa", label: "Exa", page: "providers", kind: "provider", rows: 0, capabilities: "capExa" },
  { index: CONTEXT.tavily, service: "tavily", label: "Tavily", page: "providers", kind: "provider", rows: 0, capabilities: "capTavily" },
  { index: CONTEXT.firecrawl, service: "firecrawl", label: "Firecrawl", page: "providers", kind: "provider", rows: 0, capabilities: "capFirecrawl" },
  { index: CONTEXT.searxng, service: "searxng", label: "SearXNG", page: "providers", kind: "provider", rows: 0, capabilities: "capSearxng" },
  { index: CONTEXT.weknora, service: "weknora", label: "WeKnora", page: "knowledge", kind: "connection", rows: 5, capabilities: "capWeknora" },
  { index: CONTEXT.usegpt, service: "usegpt", label: "UseGPT", page: "tools", kind: "connection", rows: 8, capabilities: "capUsegpt" },
  { index: CONTEXT.order, service: null, label: "Order", page: "config", kind: "order", rows: 0, capabilities: null },
  { index: CONTEXT.nitter, service: "nitter", label: "Nitter", page: "social", kind: "connection", rows: 4, capabilities: "capNitter" },
] as const satisfies readonly { index: number; service: SetupService | null; label: string; page: Page; kind: "provider" | "connection" | "order"; rows: number; capabilities: string | null }[];

export const contextDefinition = (index: number) => SERVICE_CONTEXTS.find(context => context.index === index);
export const contextForService = (id: string) => SERVICE_CONTEXTS.find(context => context.service === id)?.index;
export const serviceLabel = (id: string) => SERVICE_CONTEXTS.find(context => context.service === id)?.label ?? id;
export const contextForPage = (page: Page) => SERVICE_CONTEXTS.find(context => context.page === page)?.index;
export const isProviderContext = (index: number) => contextDefinition(index)?.kind === "provider";
export function providerForContext(index: number) {
  const context = contextDefinition(index);
  return context?.kind === "provider" ? context.service : undefined;
}
export function pageTabs(page: Page): number[] {
  return SERVICE_CONTEXTS.filter(context => page === "providers" || page === "config"
    ? context.page === "providers" || context.page === "config" : context.page === page).map(context => context.index);
}

/** Goal selection only chooses a destination; it grants no execution or write authority. */
export const SETUP_GOALS = [
  { id: "web", label: "goalWeb", context: CONTEXT.exa },
  { id: "social", label: "goalSocial", context: CONTEXT.nitter },
  { id: "knowledge", label: "goalKnowledge", context: CONTEXT.weknora },
  { id: "artifacts", label: "goalArtifacts", context: CONTEXT.usegpt },
] as const;
