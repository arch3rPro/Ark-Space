/**
 * Pure renderers: (state, width) -> lines. No IO. All padding goes through
 * padV (visibleWidth-aware); all glyphs obey the ADR 0024 ASCII rule.
 */
import type { SetupInstanceSnapshot, SetupKeySnapshot, SetupProviderSnapshot } from "../config/manage.js";
import { MENU_VALUES, connectionLocked, connectionRow, currentProvider as selectedProvider, dirtyOrder, orderRows, pageTabs, selectedTab, selectedConnectionKey, type ModalState, type Page, type State, type VerifiedConnection } from "./controller.js";
import { msg } from "./messages.js";
import { DIM, FG, SEL, c, padV } from "./components/style.js";
import { truncateToWidth, visibleWidth } from "./port.js";
import { graphemes } from "./form-input.js";
import { connectionReadiness, providerReadiness, type ReadinessStatus } from "../diagnostics/readiness.js";
import type { ConnectionId } from "../diagnostics/services.js";

import { contextDefinition, serviceLabel } from "./contexts.js";
import { serviceGuidance } from "./guidance.js";

export function contextLabel(index: number): string {
  return contextDefinition(index)?.label ?? "?";
}

export function currentProvider(state: State): SetupProviderSnapshot | null {
  return selectedProvider(state);
}

export function currentRowItems(state: State): (SetupKeySnapshot | SetupInstanceSnapshot)[] {
  const provider = currentProvider(state);
  if (!provider) return [];
  return provider.id === "searxng" ? provider.instances : provider.keys;
}

const STATUS_ICON: Record<string, readonly [string, number]> = {
  enabled: ["+", 32], cooldown: ["~", 33], exhausted: ["~", 33], disabled: ["-", 2], unavailable: ["?", 2],
};

export function keyIcon(key: SetupKeySnapshot): readonly [string, number] {
  if (!key.available) return STATUS_ICON.unavailable!;
  return STATUS_ICON[key.status] ?? STATUS_ICON.enabled!;
}

/** The switch only: enabled or disabled. Cooldown, exhaustion and missing values show as the icon colour plus the anomaly zone. */
function statusText(state: State, key: SetupKeySnapshot): string {
  return msg(state.lang, key.status === "disabled" ? "stDisabled" : "stEnabled");
}

/** Absolute time, because Setup does not tick: today as HH:MM, earlier as MM-DD HH:MM. */
function checkedText(state: State, key: SetupKeySnapshot, now = new Date()): string {
  if (!key.lastCheckedAt) return msg(state.lang, "notChecked");
  const at = new Date(key.lastCheckedAt); const two = (n: number) => String(n).padStart(2, "0");
  const clock = `${two(at.getHours())}:${two(at.getMinutes())}`;
  return at.toDateString() === now.toDateString() ? clock : `${two(at.getMonth() + 1)}-${two(at.getDate())} ${clock}`;
}

function reasonText(state: State, key: SetupKeySnapshot): string {
  if (!key.healthReason) return "-";
  const map: Record<string, string> = {
    auth: "reasonAuth", permission: "reasonPermission", "rate-limit": "reasonRateLimit", quota: "reasonQuota",
    transient: "reasonTransient", network: "reasonNetwork", "invalid-request": "reasonInvalidRequest",
    "invalid-response": "invalid-response", config: "reasonConfig", unknown: "reasonUnknown",
    "operator-disabled": "reasonOperatorDisabled",
  };
  const key_ = map[key.healthReason];
  return key_ === "invalid-response" ? msg(state.lang, "reasonInvalidResponse") : msg(state.lang, key_ ?? "reasonUnknown");
}

function sourceText(state: State, source: string): string {
  const map: Record<string, string> = { local: "srcLocal", environment: "srcEnvironment", missing: "srcMissing" };
  return msg(state.lang, map[source] ?? source);
}

// ---------------- top strip ----------------
// Centered, width-deterministic slots and a constant-width status chip: the strip
// sits mid-screen and never shifts when content, context, or key counts change.
const CHIP_W = 13;
const MENU_STRIP_KEYS: Record<Page | "exit", string> = {
  providers: "stripProviders", config: "stripConfig", knowledge: "stripKnowledge",
  tools: "stripTools", social: "stripSocial", settings: "pageSettings", exit: "pageExit",
};

/** The strip follows the page: tabs for grouped pages, a centered full name otherwise (and while the menu has focus). */
function stripView(state: State): { tabs: number[] } | { title: string } {
  if (state.region !== "menu") {
    const tabs = pageTabs(state.page);
    if (tabs.length) return { tabs };
  }
  const item: Page | "exit" = state.region === "menu" ? MENU_VALUES[state.menuCursor]! : state.page;
  return { title: msg(state.lang, MENU_STRIP_KEYS[item]) };
}

const stripSegs = (tabs: number[]): string[] => tabs.map(i => `[${contextLabel(i)}]`);
const stripInnerW = (plain: string[]): number => plain.reduce((a, s) => a + s.length, 0) + 3 * Math.max(0, plain.length - 1);
const stripX0 = (width: number, contentW: number): number => Math.max(1, Math.floor((width - contentW - CHIP_W) / 2));

export function stripLine(state: State, width: number): string {
  const view = stripView(state);
  let inner: string;
  let contentW: number;
  if ("tabs" in view) {
    const plain = stripSegs(view.tabs);
    contentW = stripInnerW(plain);
    inner = view.tabs.map((ctx, i) => ctx === selectedTab(state)
      ? (state.region === "top" ? SEL(plain[i]!) : FG("1;36", plain[i]!))
      : DIM(plain[i]!)).join("   ");
  } else {
    contentW = visibleWidth(view.title);
    inner = c("1", view.title);
  }
  let chip = padV(" ", CHIP_W);
  const provider = currentProvider(state);
  if (provider && provider.id !== "searxng" && provider.keys.length) {
    const n = (pred: (k: SetupKeySnapshot) => boolean) => provider.keys.filter(pred).length;
    chip = padV(` ${FG(32, "+" + n(k => k.available && k.status === "enabled"))} ${FG(33, "~" + n(k => k.status === "cooldown" || k.status === "exhausted"))} ${c(2, "-" + n(k => !k.available || k.status === "disabled"))}`, CHIP_W);
  }
  const x0 = stripX0(width, contentW);
  const gap = Math.max(1, width - x0 - contentW - CHIP_W);
  return truncateToWidth(padV(" ".repeat(x0) + inner + " ".repeat(gap) + chip, width), width);
}

/** Visible-column hit ranges for context clicks; absolute context indices; empty in title mode. */
export function stripHits(state: State, width: number): [number, number, number][] {
  const view = stripView(state);
  if (!("tabs" in view) || view.tabs.length < 2) return [];
  const plain = stripSegs(view.tabs);
  const hits: [number, number, number][] = [];
  let off = 0;
  const x0 = stripX0(width, stripInnerW(plain));
  for (let i = 0; i < plain.length; i++) { hits.push([x0 + off, x0 + off + plain[i]!.length, view.tabs[i]!]); off += plain[i]!.length + 3; }
  return hits;
}

// ---------------- left menu ----------------
export function menuLines(state: State, width: number): string[] {
  return MENU_VALUES.map((value, i) => {
    const label = (i === state.menuCursor && state.region === "menu" ? "> " : "  ") + msg(state.lang, "page" + value.charAt(0).toUpperCase() + value.slice(1));
    return i === state.menuCursor && state.region === "menu" ? SEL(padV(label, width)) : padV(label, width);
  });
}

/** Menu rows for mouse hit-testing (row y = index + 1 inside the frame body). */
export function menuHitPage(_state: State, y: number): string | null {
  const value = MENU_VALUES[y];
  return value === undefined ? null : value;
}

// ---------------- content pages ----------------
export function pageLines(state: State, width: number, range?: string): string[] {
  if (state.loading) return [" " + msg(state.lang, "loading")];
  if (state.mode === "form" && state.form) return formLines(state, width);
  switch (state.page) {
    case "providers": return providerLines(state, width, range);
    case "knowledge": return weknoraLines(state, width);
    case "tools": return usegptLines(state, width);
    case "social": return nitterLines(state, width);
    case "config": return orderLines(state, width);
    case "settings": return languageLines(state, width);
  }
}

export interface PageViewport { lines: string[]; firstRow: number; visibleRows: number }

/** Keep the selected provider row and its notes inside the panel's body budget. */
export function pageViewport(state: State, width: number, height: number): PageViewport {
  const lines = pageLines(state, width);
  const items = currentRowItems(state);
  if (state.loading || state.mode !== "browse" || state.page !== "providers" || !items.length || lines.length <= height) {
    return { lines, firstRow: 0, visibleRows: items.length };
  }
  let tail = lines.slice(items.length + 1);
  if (tail.length > height - 3) tail = tail.filter(line => line.trim().length > 0);
  const tailBudget = Math.min(tail.length, Math.max(0, height - 3));
  const capacity = Math.max(1, height - 1 - tailBudget);
  const firstRow = Math.max(0, Math.min(state.row - Math.floor(capacity / 2), items.length - capacity));
  const visibleRows = Math.min(capacity, items.length);
  const header = pageLines(state, width, `[${firstRow + 1}-${firstRow + visibleRows}/${items.length}]`)[0]!;
  return {
    lines: [truncateToWidth(header, width), ...lines.slice(firstRow + 1, firstRow + 1 + visibleRows), ...tail.slice(0, tailBudget)],
    firstRow, visibleRows,
  };
}

export type ButtonDef = { key: string; label: string; event: string };

export function providerButtons(state: State): ButtonDef[] {
  const provider = currentProvider(state);
  if (provider?.id === "searxng") return [
    { key: "a", label: msg(state.lang, "keyAdd"), event: "keyAdd" },
    { key: "e", label: msg(state.lang, "keyEdit"), event: "keyEdit" },
    { key: "d", label: msg(state.lang, "keyRemove"), event: "keyRemove" },
  ];
  if (!provider) return [];
  return [
    { key: "a", label: msg(state.lang, "keyAdd"), event: "keyAdd" },
    { key: "e", label: msg(state.lang, "keyEdit"), event: "keyEdit" },
    { key: "t", label: msg(state.lang, "keyTest"), event: "testIntent" },
    { key: "d", label: msg(state.lang, "keyRemove"), event: "keyRemove" },
    { key: "Space", label: msg(state.lang, "keyToggle"), event: "keyToggle" },
  ];
}

/** Page-scoped actions, pinned as the centered bottom row of the content frame. */
export function actionDefs(state: State): { key: string; label: string; event?: string }[] {
  if (state.svcBusy === "installTunnel") return [{ key: "Esc", label: msg(state.lang, "tunnelCancelAction"), event: "cancelService" }];
  if (state.mode === "form") {
    if (state.form?.readonly) return [
      { key: "Ctrl-R", label: msg(state.lang, "keyReveal"), event: "formReveal" },
      { key: "Esc", label: msg(state.lang, "keyBack"), event: "escape" },
    ];
    return [
      { key: "Enter", label: msg(state.lang, state.form?.typing ? "keyCommit" : "keyEdit"), event: "formEnter" },
      { key: "Ctrl-S", label: msg(state.lang, "keySave"), event: "formSave" },
      ...(state.form?.current ? [{ key: "Ctrl-R", label: msg(state.lang, "keyReveal"), event: "formReveal" }] : []),
      { key: "Esc", label: msg(state.lang, "keyBack"), event: "escape" },
    ];
  }
  if (state.mode !== "browse") return [];
  // Page actions only act when the content region has focus; on the strip or menu they would be dead keys.
  if (state.region !== "content") return [];
  if (state.page === "providers") return providerButtons(state).map(b => ({ key: b.key, label: b.label, event: b.event }));
  if (state.page === "tools" && (state.row === 0 || state.row === 1)) {
    const u = state.usegpt;
    if (!u || state.svcBusy) return [];
    const hub = state.row === 0;
    const running = hub ? u.daemonRunning : u.tunnelRunning;
    let key = hub ? "startHubHint" : "startTunnelHint";
    if (running) key = hub ? "stopHubHint" : "stopTunnelHint";
    else if (!u.configured) key = "usegptConfigureFirst";
    else if (!hub && u.client?.status === "missing") key = u.client.plan.supported ? "tunnelInstallTitle" : "tunnelManualInstall";
    else if (!hub && u.client?.status === "invalid") key = "tunnelFixPath";
    return [{ key: "Enter", label: msg(state.lang, key), event: "enter" }];
  }
  if (state.page === "knowledge" || state.page === "tools" || state.page === "social") {
    const key = selectedConnectionKey(state);
    if (!key) {
      if (connectionLocked(state)) return []; // environment-managed: every non-key row refuses, so advertise nothing
      const row = connectionRow(state);
      if (row?.kind === "edit") return [{ key: row.filled ? "e" : "a", label: msg(state.lang, row.filled ? "keyEdit" : "keyAdd"), event: row.filled ? "keyEdit" : "keyAdd" }];
      return [{ key: "Enter", label: msg(state.lang, "keyRowOp"), event: "enter" }];
    }
    const editable = !key.external && !key.sharedProviders.length;
    return [
      ...(editable ? [{ key: key.hasLocal ? "e" : "a", label: msg(state.lang, key.hasLocal ? "keyEdit" : "keyAdd"), event: key.hasLocal ? "keyEdit" : "keyAdd" }]
        : [{ key: "e", label: msg(state.lang, "keyView"), event: "keyEdit" }]),
      ...(editable && key.hasLocal ? [{ key: "d", label: msg(state.lang, "keyRemove"), event: "keyRemove" }] : []),
    ];
  }
  if (state.page === "config") return [
    { key: "u/d", label: msg(state.lang, "keyMoveRow") },
    { key: "Space", label: msg(state.lang, "keyToggle"), event: "orderToggle" },
    { key: "Ctrl-S", label: msg(state.lang, dirtyOrder(state) ? "keySaveStar" : "keySave"), event: "orderSave" },
  ];
  return [];
}
const actionSegs = (defs: { key: string; label: string }[], full: boolean): string[] =>
  defs.map(b => full ? `[${b.key}] ${b.label}` : `[${b.key}]`);
const actionTotal = (segs: string[], gap: number): number => segs.reduce((a, s) => a + s.length, 0) + gap * Math.max(0, segs.length - 1);

/** Shared geometry for the pinned action row: full labels, keys-only fallback, centering. */
function actionLayout(state: State, width: number): { defs: { key: string; label: string; event?: string }[]; plain: string[]; gap: number; x0: number } | null {
  const defs = actionDefs(state);
  if (!defs.length) return null;
  const full = actionSegs(defs, true);
  const useFull = actionTotal(full, 2) <= width;
  const plain = useFull ? full : actionSegs(defs, false);
  const gap = useFull ? 2 : 1;
  return { defs, plain, gap, x0: Math.max(0, Math.floor((width - actionTotal(plain, gap)) / 2)) };
}

export function actionLine(state: State, width: number): string {
  const l = actionLayout(state, width);
  if (!l) return "";
  const segs = l.defs.map((b, i) => c("1;36", `[${b.key}]`)
    + (l.plain[i]!.length === b.key.length + 2 ? "" : (b.key === "Ctrl-S" && state.page === "config" && dirtyOrder(state) ? FG(33, " " + b.label) : " " + b.label)));
  return truncateToWidth(padV(" ".repeat(l.x0) + segs.join(" ".repeat(l.gap)), width), width);
}

/** x ranges for the pinned action row; matches actionLine's layout exactly. */
export function actionHits(state: State, width: number): { event: string; start: number; end: number }[] {
  const l = actionLayout(state, width);
  if (!l) return [];
  const hits: { event: string; start: number; end: number }[] = [];
  let x = l.x0;
  for (let i = 0; i < l.defs.length; i++) {
    if (l.defs[i]!.event) hits.push({ event: l.defs[i]!.event!, start: x, end: x + l.plain[i]!.length });
    x += l.plain[i]!.length + l.gap;
  }
  return hits;
}

function providerLines(state: State, width: number, range?: string): string[] {
  const provider = currentProvider(state);
  if (!provider) return [" " + msg(state.lang, "dataError")];
  if (provider.id === "searxng") {
    const urlWidth = Math.min(36, Math.max(18, Math.floor(width * 0.45)));
    const statusWidth = Math.min(14, Math.max(10, Math.floor(width * 0.2)));
    const detailWidth = Math.max(1, width - urlWidth - statusWidth);
    const out = [DIM(padV(" " + truncateToWidth(range ?? msg(state.lang, "colUrl"), urlWidth), urlWidth) + padV(truncateToWidth(msg(state.lang, "colStatus"), statusWidth), statusWidth) + truncateToWidth(msg(state.lang, "colCidr"), detailWidth))];
    if (!provider.instances.length) out.push(DIM(" " + msg(state.lang, "noInstances")));
    provider.instances.forEach((instance, i) => {
      const icon: readonly [string, number] = instance.status === "disabled" ? ["-", 2] : instance.status === "cooldown" ? ["~", 33] : ["+", 2];
      const text = instance.status === "disabled" ? msg(state.lang, "stDisabled") : instance.status === "cooldown" ? msg(state.lang, "stCooldown") : msg(state.lang, "stConfigured");
      const detail = instance.source === "environment" ? msg(state.lang, "externalEnv") : msg(state.lang, "srcLocal") + " / " + instance.allowRanges.length;
      const line = padV(" " + truncateToWidth(instance.baseUrl, urlWidth - 1), urlWidth) + FG(icon[1], padV(truncateToWidth(`${icon[0]} ${text}`, statusWidth), statusWidth)) + truncateToWidth(detail, detailWidth);
      out.push(i === state.row && state.region === "content" ? SEL(padV(line, width)) : padV(line, width));
    });
    return [...out, ...instanceNoteZone(state, provider, width), ...instanceAnomalyZone(state, provider, width), ...guidanceLines(state, width), ...diagRows(state, "searxng")];
  }
  const referenceWidth = Math.min(34, Math.max(18, Math.floor(width * 0.4)));
  const statusWidth = Math.min(10, Math.max(8, Math.floor(width * 0.14)));
  const checkedWidth = Math.min(14, Math.max(10, Math.floor(width * 0.18)));
  const sourceWidth = Math.max(1, width - referenceWidth - statusWidth - checkedWidth);
  const out = [DIM(padV(` ${range ?? msg(state.lang, "colKey")}`, referenceWidth) + padV(truncateToWidth(msg(state.lang, "colStatus"), statusWidth), statusWidth) + padV(truncateToWidth(msg(state.lang, "colChecked"), checkedWidth), checkedWidth) + truncateToWidth(msg(state.lang, "colSource"), sourceWidth))];
  if (!provider.keys.length) out.push(DIM(" " + msg(state.lang, "noKeys")));
  provider.keys.forEach((key, i) => {
    const [icon, color] = keyIcon(key);
    const line = padV(" " + truncateToWidth(key.reference, referenceWidth - 1), referenceWidth) + FG(color, padV(truncateToWidth(`${icon} ${statusText(state, key)}`, statusWidth), statusWidth)) + padV(truncateToWidth(checkedText(state, key), checkedWidth), checkedWidth) + truncateToWidth(sourceText(state, key.source) + (key.source === "environment" && key.hasLocal ? " / " + msg(state.lang, "wekOverride") : ""), sourceWidth);
    out.push(i === state.row && state.region === "content" ? SEL(padV(line, width)) : padV(line, width));
  });
  return [...out, ...noteZone(state, provider, width), ...anomalyZone(state, provider, width), ...guidanceLines(state, width), ...diagRows(state, provider.id)];
}

function localStatus(state: State, status: ReadinessStatus): string {
  const keys: Record<ReadinessStatus, string> = { ready: "readyLocal", disabled: "stDisabled", unavailable: "readyUnavailable", cooldown: "stCooldown", incomplete: "readyIncomplete", error: "connectionLoadError" };
  return msg(state.lang, keys[status]!);
}

function priorityRow(state: State, provider: SetupProviderSnapshot): string {
  const position = provider.automaticPosition;
  return detailField(msg(state.lang, "fieldPriority"), position
    ? msg(state.lang, "priorityAt", { n: position, total: state.snapshot?.providerOrder.length ?? position })
    : msg(state.lang, "priorityNone"));
}

/** SearXNG middle zone: the selected instance's grants, search priority and the keyless/grant rule. */
function instanceNoteZone(state: State, provider: SetupProviderSnapshot, width: number): string[] {
  const instance = provider.instances[state.row];
  const rows = [
    ...(instance ? [detailField(msg(state.lang, "fieldGrants"), instance.allowRanges.length ? instance.allowRanges.join(msg(state.lang, "listSep")) : msg(state.lang, "grantsNone"))] : []),
    priorityRow(state, provider),
    detailField(msg(state.lang, "fieldReadiness"), localStatus(state, providerReadiness(provider).status)),
    ...(provider.enabled ? [] : [detailField(msg(state.lang, "fieldProvider"), msg(state.lang, "providerOffHint"))]),
  ];
  return ["", ...rows.map(row => padV(row, width)), DIM(padV(" " + msg(state.lang, "searxngNoteKeyless"), width))];
}

/** SearXNG bottom zone: why the selected instance is cooling down; absent when there is nothing to report. */
function instanceAnomalyZone(state: State, provider: SetupProviderSnapshot, width: number): string[] {
  const instance = provider.instances[state.row];
  if (!instance?.cooldownRemainingMs) return [];
  const reasons: Record<string, string> = { "rate-limit": "reasonRateLimit", network: "reasonNetwork", transient: "reasonTransient" };
  const rows = [
    ...(instance.healthReason ? [detailField(msg(state.lang, "fieldReason"), msg(state.lang, reasons[instance.healthReason] ?? "reasonUnknown"))] : []),
    detailField(msg(state.lang, "fieldCooldownLeft"), msg(state.lang, "secondsLeft", { n: Math.ceil(instance.cooldownRemainingMs / 1000) })),
  ];
  return ["", ...rows.map(row => FG(33, padV(row, width)))];
}

/** Middle zone: explanations for the selected key and its engine. */
function noteZone(state: State, provider: SetupProviderSnapshot, width: number): string[] {
  const key = provider.keys[state.row];
  const rows: string[] = [];
  rows.push(priorityRow(state, provider));
  rows.push(detailField(msg(state.lang, "fieldReadiness"), localStatus(state, providerReadiness(provider).status)));
  if (!provider.enabled) rows.push(detailField(msg(state.lang, "fieldProvider"), msg(state.lang, "providerOffHint")));
  if (key?.source === "environment" && key.hasLocal) rows.push(detailField(msg(state.lang, "fieldSource"), msg(state.lang, "envOverridesLocal")));
  const shared = key ? [...(key.sharedProviders ?? []), ...(key.sharedConnections ?? [])].join("/") : "";
  if (shared) rows.push(detailField(msg(state.lang, "fieldShared"), shared));
  return ["", ...rows.map(row => padV(row, width))];
}

/** Bottom zone: why the selected key is not healthy or cannot be removed; absent when there is nothing to report. */
function anomalyZone(state: State, provider: SetupProviderSnapshot, width: number): string[] {
  const key = provider.keys[state.row];
  if (!key) return [];
  const rows: string[] = [];
  if (!key.available) rows.push(detailField(msg(state.lang, "fieldReason"), msg(state.lang, "stUnavailable")));
  // A manual disable is the user's own switch, already shown in the status column; it is not an anomaly.
  else if (key.healthReason && key.healthReason !== "operator-disabled") rows.push(detailField(msg(state.lang, "fieldReason"), reasonText(state, key)));
  if (key.cooldownRemainingMs) rows.push(detailField(msg(state.lang, "fieldCooldownLeft"), msg(state.lang, "secondsLeft", { n: Math.ceil(key.cooldownRemainingMs / 1000) })));
  const types = key.ownedResourceTypes;
  const parts = types ? ([[types.browserSessions, "ownedBrowser"], [types.monitors, "ownedMonitor"], [types.siteMonitors, "ownedSiteMonitor"]] as const)
    .filter(([n]) => n > 0).map(([n, k]) => msg(state.lang, k, { n })) : [];
  if (parts.length) rows.push(detailField(msg(state.lang, "fieldOwners"), parts.join(msg(state.lang, "listSep"))));
  else if (key.ownedResources > 0) rows.push(detailField(msg(state.lang, "fieldOwners"), msg(state.lang, "owned", { n: key.ownedResources })));
  return rows.length ? ["", ...rows.map(row => FG(33, padV(row, width)))] : [];
}

function orderLines(state: State, width: number): string[] {
  const order = orderRows(state);
  const out = order.map((id, i) => {
    const provider = state.snapshot?.providers.find(provider => provider.id === id);
    const line = padV(" " + truncateToWidth(`${i + 1}. ${serviceLabel(id)}`, 14), 16) + (provider?.enabled ? DIM(msg(state.lang, "stEnabled")) : DIM(msg(state.lang, "stDisabled")));
    return i === state.row && state.region === "content" ? SEL(padV(line, width)) : padV(line, width);
  });
  return out;
}

function languageLines(state: State, width: number): string[] {
  const entries: readonly [string, string][] = [["zh", "中文"], ["en", "English"]];
  return entries.map(([value, label], i) => {
    const current = (state.snapshot?.setupLanguage ?? state.lang) === value;
    const line = padV(` ${label}`, 14) + (current ? FG(32, msg(state.lang, "current")) : "");
    return i === state.row && state.region === "content" ? SEL(padV(line, width)) : padV(line, width);
  });
}

/** Session test results for one engine, shown under its key/instance list. */
function diagRows(state: State, providerId: string): string[] {
  const results = state.diagnostics.filter(d => d.provider === providerId);
  if (!results.length) return [];
  const out = ["", DIM(" " + msg(state.lang, "diagNote"))];
  for (const e of results.slice(-6)) out.push(padV(` ${e.when}  ${truncateToWidth(e.ref, 22)}`, 38) + padV(e.out, 16) + `+${e.dur}ms`);
  return out;
}

function detailField(label: string, value: string): string {
  return padV(" " + label, 14) + value;
}

/** Masked form of a stored secret: a few leading and trailing characters, stars between. Short values show nothing. */
function maskedPartial(value: string): string {
  const chars = [...value];
  if (chars.length < 12) return "*".repeat(Math.min(chars.length, 16));
  return chars.slice(0, 4).join("") + "*".repeat(Math.min(chars.length - 6, 16)) + chars.slice(-2).join("");
}

// ---------------- form page ----------------
function formTitleKey(form: NonNullable<State["form"]>): string {
  if (form.intent === "remoteField") return `remote_form_${form.reference}`;
  return form.intent === "key" ? (form.reference ? "formTitleEdit" : "formTitleAdd")
    : form.intent === "instAdd" ? "formInstAdd" : form.intent === "instEdit" ? "formInstEdit"
    : form.intent === "cidrAdd" || form.intent === "cidrEdit" ? "formCidr"
    : form.intent === "wekUrl" ? "wekUrlFormTitle" : form.intent === "wekKey" ? "wekKeyFormTitle"
    : form.intent === "nitterUrl" ? "nitterUrlFormTitle" : form.intent === "nitterKey" ? "nitterKeyFormTitle"
    : form.intent === "usegptTunnel" ? "usegptTunnelFormTitle" : form.intent === "usegptFiles" ? "filesDirectory" : form.intent === "usegptDir" ? "usegptDirFormTitle"
    : form.intent === "usegptKey" ? "usegptKeyFormTitle" : "wekKbFormTitle";
}

/** A horizontally scrolling field with a visible grapheme caret, masked before layout. */
export function formInputLine(form: NonNullable<State["form"]>, width: number): string {
  if (width <= 0) return "";
  const parts = graphemes(form.draft).map(part => form.field === "secret" ? "*" : part);
  if (!form.typing) return truncateToWidth(parts.join(""), width);
  const caret = Math.max(0, Math.min(form.caret ?? parts.length, parts.length));
  let start = caret;
  let used = 1; // the caret itself
  while (start > 0 && used + visibleWidth(parts[start - 1]!) <= width) used += visibleWidth(parts[--start]!);
  let shown = parts.slice(start, caret).join("") + "|";
  for (const part of parts.slice(caret)) {
    if (used + visibleWidth(part) > width) break;
    shown += part;
    used += visibleWidth(part);
  }
  return shown;
}

function formLines(state: State, width: number): string[] {
  const form = state.form!;
  const secret = form.field === "secret";
  const replacing = form.previous !== undefined || (secret && form.reference !== null);
  const token = form.intent === "nitterKey";
  const endpoint = form.intent === "wekUrl" || form.intent === "nitterUrl";
  const labelKey = secret ? (token ? (replacing ? "fieldNewTokenLabel" : "fieldTokenLabel") : replacing ? "fieldNewSecretLabel" : "fieldSecretLabel")
    : form.field === "url" ? (endpoint ? (replacing ? "fieldNewEndpointLabel" : "fieldEndpointLabel") : replacing ? "fieldNewUrlLabel" : "fieldUrlLabel")
    : form.field === "cidr" ? "fieldCidrLabel" : (replacing ? "fieldNewValueLabel" : "fieldTextLabel");
  // Current value and new value share one label column so their values line up.
  const currentLabel = msg(state.lang, endpoint ? "fieldCurrentEndpointLabel" : form.field === "url" ? "fieldCurrentUrlLabel" : "fieldCurrentLabel") + ":";
  const newLabel = msg(state.lang, labelKey) + ":";
  const col = Math.max(visibleWidth(currentLabel), visibleWidth(newLabel)) + 3;
  const row = (label: string, value: string) => padV(" " + label, col) + value;
  const field = row(newLabel, formInputLine(form, Math.max(1, width - col)));
  const titleKey = formTitleKey(form);
  const titleRef = form.intent === "key" ? form.reference : form.intent.startsWith("cidr") ? form.pending?.url : null;
  const title = " " + msg(state.lang, titleKey) + (titleRef ? " / " + titleRef : "");
  // The stored value stays masked until Ctrl-R, and exists only while this form is open.
  const current = form.previous !== undefined ? [row(currentLabel, form.previous)] : (form.current?.sources ?? []).map(source =>
    row(currentLabel, (form.revealed ? source.value : maskedPartial(source.value)) + DIM("  " + source.label + " / " + msg(state.lang, "chars", { n: graphemes(source.value).length }))));
  const out = form.readonly
    ? [title, "", ...(current.length ? current : [" " + msg(state.lang, "previewMissing")]), "", FG(33, " " + form.readonly)]
    : [
      title,
      "",
      ...(current.length ? [...current, ""] : []),
      field,
      ...(secret ? [padV("", col) + DIM(msg(state.lang, "chars", { n: graphemes(form.draft).length }))] : []),
      "",
      ...(secret ? [DIM(" " + msg(state.lang, "keyStorageNote")), DIM(" " + (state.credentialFile ?? "credentials.json").replace(/[\u0000-\u001f\u007f-\u009f]/g, "?"))] : []),
    ];
  return out.map(line => padV(line, width));
}

function verificationText(state: State, connection: VerifiedConnection, fallback: string): string {
  const result = state.connectionVerifications?.[connection];
  if (!result) return fallback;
  if (result.status === "running") return msg(state.lang, "connectionVerifying");
  if (result.status === "cancelled") return msg(state.lang, "serviceCancelled");
  const time = result.checkedAt === undefined ? "" : new Date(result.checkedAt).toTimeString().slice(0, 8);
  if (result.status === "success") return msg(state.lang, "connectionVerifySuccess", { time });
  const code = /(?:^|\/)([1-5]\d\d)(?:\/|$)/.exec(result.detail ?? "")?.[1];
  const reason = code === "401" ? "reasonAuth" : code === "403" ? "reasonPermission" : code === "429" ? "reasonRateLimit" : code && Number(code) >= 500 ? "reasonTransient"
    : ({ config: "reasonConfig", configuration: "reasonConfig", network: "reasonNetwork", dns: "reasonNetwork", tls: "reasonNetwork", timeout: "connectionVerifyTimeout", "invalid-response": "reasonInvalidResponse", auth: "reasonAuth", permission: "reasonPermission" } as Record<string, string>)[result.detail?.split("/")[0] ?? ""] ?? "reasonUnknown";
  return msg(state.lang, "connectionVerifyFailure", { reason: msg(state.lang, reason) }) + (code ? ` / HTTP ${code}` : "");
}

/** Connection feedback stays beside the action and in the same page's status area. */
function connRows(state: State, width: number, rows: [string, string][], note: string): string[] {
  const out = rows.map((r, i) => {
    // Keep the selection highlight on the label so colored statuses retain contrast.
    if (state.page === "tools" && i < 2 && i === state.row && state.region === "content") return padV(SEL(" " + padV(r[0], 23)) + " " + r[1], width);
    const line = " " + padV(r[0], 24) + r[1];
    return i === state.row && state.region === "content" ? SEL(padV(line, width)) : padV(line, width);
  });
  const id: ConnectionId = state.page === "knowledge" ? "weknora" : state.page === "social" ? "nitter" : "usegpt";
  const local = connectionReadiness(id, { weknora: state.weknora, nitter: state.nitter, usegpt: state.usegpt, errors: state.connectionErrors ?? [] });
  const verification = id === "usegpt" ? undefined : state.connectionVerifications?.[id];
  const status = verification ? verification.status === "success" ? msg(state.lang, "connectionVerified") : verificationText(state, id as VerifiedConnection, "")
    : id !== "usegpt" && local.ready ? msg(state.lang, "connectionConfigured") : localStatus(state, local.status);
  out.push("", (verification?.status === "success" ? FG(32, " " + status) : verification?.status === "failure" ? FG(33, " " + status) : DIM(" " + status)));
  if (local.status !== "error") out.push(...note.split("\n").flatMap(line => wrapText(line, width - 1).map(part => DIM(" " + part))));
  out.push(...guidanceLines(state, width));
  return out;
}

function weknoraLines(state: State, width: number): string[] {
  const wk = state.weknora;
  const keyText = !wk ? msg(state.lang, "wekMissing")
    : wk.source === "environment-override" ? msg(state.lang, "srcEnvironment") + " / " + msg(state.lang, "wekOverride")
    : wk.source === "environment" ? msg(state.lang, "srcEnvironment")
    : wk.hasLocal ? msg(state.lang, "srcLocal") : msg(state.lang, "wekMissing");
  const note = wk?.status === "conflict" ? msg(state.lang, "wekConflictGuard")
    : wk && wk.source !== "managed" ? msg(state.lang, "wekExternalGuard")
    : wk?.status === "missing" ? msg(state.lang, "wekMissing") : msg(state.lang, "wekNote");
  return connRows(state, width, [
    [msg(state.lang, "rowEndpoint"), wk?.baseUrl ? truncateToWidth(wk.baseUrl, Math.max(8, width - 20)) : msg(state.lang, "wekMissing")],
    [msg(state.lang, "rowKey"), keyText],
    [msg(state.lang, "rowKb"), wk?.defaultKnowledgeBaseId ?? msg(state.lang, "wekMissing")],
    [msg(state.lang, "rowVerify"), verificationText(state, "weknora", msg(state.lang, "wekVerifyHint"))],
    [msg(state.lang, "rowRemoveConn"), msg(state.lang, "wekRemoveHint")],
  ], note);
}

function nitterLines(state: State, width: number): string[] {
  const n = state.nitter;
  const keyText = !n ? msg(state.lang, "wekMissing")
    : n.source === "environment-override" ? msg(state.lang, "srcEnvironment") + " / " + msg(state.lang, "wekOverride")
    : n.source === "environment" ? msg(state.lang, "srcEnvironment")
    : n.hasLocal ? msg(state.lang, "srcLocal") : msg(state.lang, "wekMissing");
  const note = n?.status === "conflict" ? msg(state.lang, "nitterConflictGuard")
    : n && n.source !== "managed" ? msg(state.lang, "nitterExternalGuard")
    : n?.warnings.length ? msg(state.lang, "nitterPlaintext") : msg(state.lang, "nitterNote");
  return connRows(state, width, [
    [msg(state.lang, "rowEndpoint"), n?.baseUrl ? truncateToWidth(n.baseUrl, Math.max(8, width - 20)) : msg(state.lang, "wekMissing")],
    [msg(state.lang, "rowNitterToken"), keyText],
    [msg(state.lang, "rowVerify"), verificationText(state, "nitter", msg(state.lang, "nitterVerifyHint"))],
    [msg(state.lang, "rowRemoveConn"), msg(state.lang, "wekRemoveHint")],
  ], note);
}

function processStatus(state: State, running: boolean | undefined): string {
  if (running === undefined) return DIM(msg(state.lang, "tunnelStatusUnknown"));
  return FG(running ? 32 : 33, msg(state.lang, running ? "svcRunning" : "tunnelNotRunning"));
}

function tunnelRowText(state: State): string {
  if (state.svcBusy === "installTunnel" && state.usegptOperation) return FG(36, state.usegptOperation);
  const u = state.usegpt;
  const issue = u?.client?.status === "missing" ? FG(33, msg(state.lang, "tunnelClientMissing"))
    : u?.client?.status === "invalid" ? FG(31, msg(state.lang, "tunnelPathInvalid")) : undefined;
  if (issue) return u?.tunnelRunning ? `${processStatus(state, true)} (${issue})` : issue;
  return processStatus(state, u?.tunnelRunning);
}

function usegptLines(state: State, width: number): string[] {
  const u = state.usegpt;
  const note = [state.svcBusy === "installTunnel" ? undefined : state.usegptOperation, !u?.configured ? msg(state.lang, "usegptNotConfigured") : msg(state.lang, "usegptNote")].filter(Boolean).join("\n");
  const keyText = u?.keySource === "environment" ? msg(state.lang, "srcEnvironment") + (u.savedKey ? " / " + msg(state.lang, "wekOverride") : "")
    : u?.keySource === "file" ? msg(state.lang, "srcLocal")
    : u?.keySource === "invalid" ? msg(state.lang, "invalidEnvKey") : msg(state.lang, "wekMissing");
  return connRows(state, width, [
    [msg(state.lang, "rowHub"), processStatus(state, u?.daemonRunning)],
    [msg(state.lang, "rowTunnel"), tunnelRowText(state)],
    [msg(state.lang, "rowDiagnose"), msg(state.lang, "diagHint")],
    [msg(state.lang, "rowUseGptTunnel"), u?.tunnelId ? truncateToWidth(u.tunnelId, Math.max(8, width - 20)) : msg(state.lang, "wekMissing")],
    [msg(state.lang, "rowUseGptDir"), u?.dataDir ? truncateToWidth(u.dataDir, Math.max(8, width - 20)) : msg(state.lang, "wekMissing")],
    [msg(state.lang, "rowUseGptKey"), keyText],
    [msg(state.lang, "rowRestoreUseGpt"), msg(state.lang, "usegptRestoreHint")],
    [msg(state.lang, "filesDirectory"), u?.saveDirectory ?? ""],
    [msg(state.lang, "remoteLibrary"), processStatus(state, u?.remote?.running)],
  ], note);
}

function wrapText(text: string, width: number): string[] {
  const lines: string[] = [];
  for (const line of text.split("\n")) {
    let chunk = "";
    for (const part of graphemes(line)) {
      if (chunk && visibleWidth(chunk + part) > Math.max(1, width)) { lines.push(chunk); chunk = ""; }
      chunk += part;
    }
    lines.push(chunk);
  }
  return lines;
}

function guidanceLines(state: State, width: number): string[] {
  const guidance = serviceGuidance(state);
  if (!guidance) return [];
  const messages = [
    msg(state.lang, "guideCapabilities", { text: msg(state.lang, guidance.capabilities!) }),
    msg(state.lang, "guideNext", { text: msg(state.lang, guidance.next) }),
  ];
  return ["", ...messages.flatMap(text => wrapText(text, width - 1).map(line => DIM(padV(" " + line, width))))];
}

// ---------------- modal ----------------
export function modalLines(modal: ModalState, width: number): string[] {
  const out: string[] = [];
  if (modal.note) out.push(...wrapText(modal.note, width - 1).map(line => DIM(padV(" " + line, width))));
  if (modal.note) out.push(padV("", width));
  modal.items.forEach((item, i) => {
    const line = (i === modal.cursor ? "> " : "  ") + item.label;
    out.push(i === modal.cursor ? SEL(padV(line, width)) : padV(line, width));
  });
  return out;
}

// ---------------- titles + key bar ----------------
export function contentTitle(state: State): string {
  if (state.mode === "form" && state.form) return msg(state.lang, formTitleKey(state.form)) + " / " + contextLabel(state.context);
  if (state.page === "providers") return contextLabel(state.context);
  if (state.page === "knowledge") return "WeKnora";
  if (state.page === "tools") return "UseGPT";
  if (state.page === "social") return "Nitter";
  if (state.page === "config") {
    return msg(state.lang, "pageConfig") + " / " + (dirtyOrder(state) ? FG(33, msg(state.lang, "unsaved")) : msg(state.lang, "unchanged"));
  }
  return msg(state.lang, "page" + state.page.charAt(0).toUpperCase() + state.page.slice(1));
}

/** Global keys share the content frame's inner geometry and keys-only fallback; magenta keeps them visibly separate. */
export function keyBar(state: State, width: number, offset = 0): string {
  const defs: { key: string; label: string }[] = [{ key: "Tab", label: msg(state.lang, "keyFocus") }];
  if (state.mode === "browse" && !state.modal && !state.testing && !state.svcBusy && !state.loading) defs.push({ key: "g", label: msg(state.lang, "keyGoals") });
  if (!state.modal && Object.values(state.connectionVerifications ?? {}).some(result => result?.status === "running")) defs.push({ key: "Esc", label: msg(state.lang, "keyCancelVerification") });
  if (state.modal) {
    defs.push({ key: "up/dn", label: msg(state.lang, "keyMove") }, { key: "Enter", label: msg(state.lang, "keyPick") });
    if (state.modal.kind === "confirm" && state.modal.items[1]?.value === "yes") defs.push({ key: "y/n", label: msg(state.lang, "keyQuickPick") });
    defs.push({ key: "Esc", label: msg(state.lang, "keyBack") });
  }
  // Left/Right switch strip tabs, and only while the strip has focus.
  if (state.region === "top" && !state.modal && state.mode === "browse") defs.push({ key: "<-/->", label: msg(state.lang, "keyContext") });
  defs.push({ key: "q", label: msg(state.lang, "keyQuit") });
  const inner = Math.max(10, width - offset - 4); // content frame inner region: borders + one pad column each side
  const segs = (full: boolean) => defs.map(d => full ? `[${d.key}]${d.label}` : `[${d.key}]`);
  const total = (ss: string[], gap: number) => ss.reduce((a, x) => a + x.length, 0) + gap * (ss.length - 1);
  let plain = segs(true);
  let gap = 3;
  if (total(plain, gap) > inner) { plain = segs(false); gap = 1; } // same narrow-screen fallback as the action row
  const colored = plain.map((pl, i) => c("1;35", `[${defs[i]!.key}]`) + pl.slice(defs[i]!.key.length + 2));
  const x0 = offset + 2 + Math.max(0, Math.floor((inner - total(plain, gap)) / 2));
  return truncateToWidth(padV(" ".repeat(x0) + colored.join(" ".repeat(gap)), width), width);
}
