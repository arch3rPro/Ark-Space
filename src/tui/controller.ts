/**
 * Pure workbench state machine (plan §2): (state, event) -> state + effects.
 * No IO, no rendering, no async — the host in index.ts owns loading and
 * command execution and feeds results back as plain events, so every
 * transition (including all form/draft/modal flows) is unit-testable.
 */
import { isAbsolute } from "node:path";
import type { ProviderId } from "../protocol/types.js";
import type { SetupSnapshot, WeknoraConnectionSnapshot, NitterConnectionSnapshot } from "../config/manage.js";
import { msg } from "./messages.js";
import type { TuiLang } from "./messages.js";
import { editForm, type FormEdit } from "./form-input.js";
import type { ConnectionId, UseGptStatus } from "../diagnostics/services.js";
export type { UseGptStatus } from "../diagnostics/services.js";

import { CONTEXT, ORDER_TAB, SETUP_GOALS, contextDefinition, contextForPage, isProviderContext, pageTabs, providerForContext, serviceLabel, type Page } from "./contexts.js";
export { ORDER_TAB, pageTabs } from "./contexts.js";
export type { Page } from "./contexts.js";

export type Region = "top" | "menu" | "content";
export type Mode = "browse" | "form";
export const MENU_VALUES = ["providers", "social", "knowledge", "tools", "settings", "exit"] as const;

export function selectedTab(state: State): number {
  return state.page === "config" ? ORDER_TAB : state.context;
}

/** Menu and tab navigation share the catalog; visiting a page never configures it. */
function switchPage(state: State, page: Page): State {
  const context = page === "providers" ? (isProviderContext(state.context) ? state.context : CONTEXT.exa)
    : page === "config" ? state.context : contextForPage(page) ?? state.context;
  const next = { ...state, page, context, row: 0 };
  return page === "config" ? { ...next, orderDraft: null } : next;
}

function tabTo(state: State, target: number): State {
  const context = contextDefinition(target);
  if (!context) return state;
  return target === ORDER_TAB ? switchPage(state, "config") : switchPage({ ...state, context: target }, context.page);
}

export interface PreviewSource { label: string; value: string }
/** Current stored value(s) of the key being edited; held in memory only while the form is open (ADR 0016). */
export interface CurrentValue { variable: string; sources: PreviewSource[] }
export interface DiagEntry { provider: string; when: string; ref: string; out: string; dur: number }

export interface TestRun {
  provider: string;
  mode: "pool" | "allKeys";
  total: number;
  completed: number;
  current: string | null;
}

export interface FormState {
  provider: ProviderId | "weknora" | "nitter" | "usegpt";
  reference: string | null;  // null = add, otherwise edit existing local key (or old instance URL)
  draft: string;             // typed value; secrets only ever held in memory (ADR 0016)
  caret?: number;            // grapheme offset; absent means end of the draft
  original?: string;         // prefilled value of an edit form; Esc discards silently while draft still equals it
  typing: boolean;           // Enter starts editing, Enter commits, Esc reverts
  intent: "remoteField" | "key" | "instAdd" | "instEdit" | "cidrAdd" | "cidrEdit" | "wekUrl" | "wekKey" | "wekKb" | "nitterUrl" | "nitterKey" | "usegptTunnel" | "usegptDir" | "usegptFiles" | "usegptKey";
  field: "secret" | "url" | "cidr" | "text";
  pending?: { url: string; oldUrl?: string | undefined }; // cidr second step carries the staged endpoint
  current?: CurrentValue | undefined; // masked current value of an edited key; Ctrl-R reveals it
  revealed?: boolean;
  previous?: string; // value being replaced by a field edit; shown as context, never prefilled
  readonly?: string; // set: read-only view of a key that cannot be edited here; text says where to change it
}

export interface ModalState {
  kind: "confirm" | "choose";
  title: string;
  items: { value: string; label: string }[];
  cursor: number;            // confirm: 0 = Cancel default
  tag: string;               // outcome routing, see modalPick below
  note?: string;             // consent body shown under the title (split on \n by the view)
  context?: { provider?: ProviderId; reference?: string | undefined; variable?: string | undefined };
}

export type VerifiedConnection = "weknora" | "nitter";
export interface ConnectionVerification {
  status: "running" | "success" | "failure" | "cancelled";
  detail?: string;
  checkedAt?: number;
}

export interface State {
  lang: TuiLang;
  credentialFile?: string;
  region: Region;
  menuCursor: number;
  page: Page;
  context: number;          // internal tab value from SERVICE_CONTEXTS
  row: number;
  mode: Mode;
  status: string;
  statusWarn: boolean;
  loading: boolean;
  snapshot: SetupSnapshot | null;
  modal: ModalState | null;
  form: FormState | null;
  orderDraft: ProviderId[] | null;
  diagnostics: DiagEntry[];
  testing: TestRun | null;   // live key/pool test in flight (host owns the abort)
  svcBusy: string | null;    // connection service action in flight (start/stop/verify)
  weknora: WeknoraConnectionSnapshot | null;
  nitter: NitterConnectionSnapshot | null;
  usegpt: UseGptStatus | null;
  usegptOperation?: string;
  connectionErrors?: ConnectionId[];
  connectionVerifications?: Partial<Record<VerifiedConnection, ConnectionVerification>>;
}

export type Op =
  | { kind: "addKey"; provider: ProviderId; secret: string }
  | { kind: "replaceKey"; provider: ProviderId; reference: string; secret: string }
  | { kind: "removeKey"; provider: ProviderId; reference: string }
  | { kind: "toggleKey"; provider: ProviderId; reference: string; enabled: boolean }
  | { kind: "toggleProvider"; provider: ProviderId; enabled: boolean }
  | { kind: "saveOrder"; order: ProviderId[] }
  | { kind: "setLanguage"; lang: TuiLang }
  // P4 connection writes
  | { kind: "addInstance"; baseUrl: string; allowRanges: string[] }
  | { kind: "editInstance"; oldBaseUrl: string; baseUrl: string; allowRanges: string[] }
  | { kind: "removeInstance"; baseUrl: string }
  | { kind: "wekSave"; field: "url" | "key" | "kb"; value: string; reuseSavedKey: boolean; secret?: string; replaceSavedKey?: boolean }
  | { kind: "wekRemove" }
  | { kind: "nitterSave"; field: "url" | "key"; value: string; reuseSavedKey: boolean; secret?: string; replaceSavedKey?: boolean }
  | { kind: "nitterRemove" }
  | { kind: "nitterKeyRemove" }
  | { kind: "wekKeyRemove" }
  // P6 connection parity writes (port of the retired v1 shells)
  | { kind: "remoteLibrary"; action: "verify" | "copy" | "start" | "stop" | "host" | "port" | "url" | "issue" | "revoke"; value?: string }
  | { kind: "usegptSave"; field: "tunnelId" | "dataDir" | "saveDirectory"; value: string }
  | { kind: "usegptKey"; secret: string; replaceSavedKey?: boolean }
  | { kind: "usegptKeyRemove" }
  | { kind: "usegptUnlink" };

export type Event =
  | { type: "data"; snapshot: SetupSnapshot }
  | { type: "loadError"; text: string }
  | { type: "tab"; delta: 1 | -1 }
  | { type: "context"; delta: 1 | -1 }
  | { type: "move"; delta: 1 | -1 }
  | { type: "enter" }
  | { type: "escape" }
  | { type: "formCurrent"; reference: string; current: CurrentValue }
  | { type: "formReveal" }
  | { type: "notice"; text: string; warn?: boolean }
  | { type: "statusClear" }
  // P2 mutations and modals
  | { type: "keyAdd" }
  | { type: "keyEdit" }
  | { type: "keyRemoveStart" }
  | { type: "keyToggle" }
  | FormEdit
  | { type: "formEnter" }        // start typing / commit field
  | { type: "formSave" }         // Ctrl-S
  | { type: "formDone" }         // host: op succeeded, leave form
  | { type: "languageApply" }
  | { type: "orderMove"; delta: 1 | -1 }
  | { type: "orderToggle" }
  | { type: "orderSave" }
  | { type: "modalMove"; delta: 1 | -1 }
  | { type: "modalPick" }
  | { type: "contextSet"; index: number }
  | { type: "pageSet"; page: Page }
  | { type: "rowSet"; row: number }
  | { type: "opDone"; kind: Op["kind"] }
  | { type: "goalIntent" }
  | { type: "quitIntent" }
  | { type: "language"; lang: TuiLang }
  // P3 test flow (host feeds runner callbacks back as events; Esc stop lives in the host)
  | { type: "testIntent" }
  | { type: "testBegin"; provider: string; mode: "pool" | "allKeys"; total: number }
  | { type: "testProgress"; completed: number; total: number; current: string | null }
  | { type: "testResult"; provider: string; entry: DiagEntry }
  | { type: "testEnd"; cancelled: boolean }
  // P4 connection events
  | { type: "connData"; weknora: WeknoraConnectionSnapshot | null; nitter: NitterConnectionSnapshot | null; usegpt: UseGptStatus | null; errors?: ConnectionId[] }
  | { type: "connectionVerifyStart"; connection: VerifiedConnection }
  | { type: "connectionVerifyResult"; connection: VerifiedConnection; result: ConnectionVerification }
  | { type: "usegptOperation"; text: string }
  | { type: "usegptDiagnosis"; issues: string[] }
  | { type: "serviceBusy"; on: boolean; installingTunnel?: boolean };

export type Effect =
  | { type: "exit" }
  | { type: "op"; op: Op }
  | { type: "formCurrent"; provider: string; reference: string }
  | { type: "testRun"; provider: ProviderId; mode: "pool" | "allKeys"; references: string[] }
  | { type: "service"; action: "wekVerify" | "nitterVerify" | "usegptDiagnose" | "usegptHubStart" | "usegptHubStop" | "usegptTunnelStart" | "usegptTunnelInstallStart" | "usegptTunnelStop" };

export function initialState(lang: TuiLang, status: string, context: number = CONTEXT.exa): State {
  const page = contextDefinition(context)?.page ?? "providers";
  return {
    lang, region: isProviderContext(context) ? "top" : "content", menuCursor: MENU_VALUES.indexOf(page === "config" ? "providers" : page), page, context, row: 0,
    mode: "browse", status, statusWarn: false, loading: true, snapshot: null,
    modal: null, form: null,
    orderDraft: null, diagnostics: [], testing: null, svcBusy: null, weknora: null, nitter: null, usegpt: null, connectionVerifications: {},
  };
}

// Focus path is menu -> top -> content; only pages with several strip tabs (Search + its Order tab) have a top stop.
const hasTopStrip = (page: Page): page is "providers" | "config" => page === "providers" || page === "config";
const regionPath = (page: Page): Region[] => hasTopStrip(page) ? ["menu", "top", "content"] : ["menu", "content"];
const CONFIRM_ITEMS = (lang: TuiLang) => [
  { value: "no", label: msg(lang, "cancelDefault") },
  { value: "yes", label: msg(lang, "confirm") },
];

export function currentProvider(state: State) {
  const id = providerForContext(state.context);
  return state.snapshot?.providers.find(provider => provider.id === id) ?? null;
}

/** Only the selected singleton key row; never fabricates a pool or enable state. */
export function selectedConnectionKey(state: State) {
  if (state.context === CONTEXT.weknora && state.row === 1) {
    const wk = state.weknora;
    return { provider: "weknora" as const, reference: wk?.source === "environment" ? "env:WEKNORA_API_KEY" : "env:ARKSPACE_WEKNORA_API_KEY",
      hasLocal: wk?.hasLocal ?? false, external: Boolean(wk && wk.source !== "managed"), sharedProviders: wk?.sharedProviders ?? [] };
  }
  if (state.context === CONTEXT.nitter && state.row === 1) {
    const n = state.nitter;
    return { provider: "nitter" as const, reference: n?.source === "environment" ? "env:NITTER_API_TOKEN" : "env:ARKSPACE_NITTER_API_TOKEN",
      hasLocal: n?.hasLocal ?? false, external: Boolean(n && n.source !== "managed"), sharedProviders: n?.sharedProviders ?? [] };
  }
  if (state.context === CONTEXT.usegpt && state.row === 5) {
    const u = state.usegpt;
    return { provider: "usegpt" as const, reference: "env:CONTROL_PLANE_API_KEY", hasLocal: u?.savedKey ?? false,
      external: u?.keySource === "environment" || u?.keySource === "invalid", sharedProviders: u?.sharedProviders ?? [] };
  }
  return null;
}

/** Connection-page rows are either editable fields (a/e/Enter open the form) or one-shot actions (Enter). */
export function connectionRow(state: State): { kind: "edit"; filled: boolean } | { kind: "action" } | null {
  const w = state.weknora, n = state.nitter, u = state.usegpt;
  const fields: Record<number, Record<number, unknown>> = {
    [CONTEXT.weknora]: { 0: w?.baseUrl, 1: w?.hasLocal, 2: w?.defaultKnowledgeBaseId },
    [CONTEXT.nitter]: { 0: n?.baseUrl, 1: n?.hasLocal },
    [CONTEXT.usegpt]: { 3: u?.tunnelId, 4: u?.dataDir, 5: u?.savedKey, 7: u?.saveDirectory },
  };
  const page = fields[state.context];
  if (!page) return null;
  return state.row in page ? { kind: "edit", filled: Boolean(page[state.row]) } : { kind: "action" };
}

/** Rows available on the current content page (clamps for move/enter). */
export function rowCount(state: State): number {
  const snapshot = state.snapshot;
  if (!snapshot) return 0;
  if (state.page === "config") return orderRows(state).length;
  if (state.page === "settings") return 2;
  const context = contextDefinition(state.context);
  if (context?.kind === "connection") return context.rows;
  const provider = currentProvider(state);
  if (!provider) return 0;
  return provider.id === "searxng" ? provider.instances.length : provider.keys.length;
}

export function dirtyOrder(state: State): boolean {
  const saved = state.snapshot?.providerOrder ?? [];
  return orderRows(state).join(",") !== saved.join(",");
}

/** Rows on the order page: the saved order, with SearXNG appended by default until it is saved in. */
export function orderRows(state: State): ProviderId[] {
  if (state.orderDraft) return state.orderDraft;
  const saved = state.snapshot?.providerOrder ?? [];
  return saved.includes("searxng") || !saved.length ? saved : [...saved, "searxng"];
}



/** Leave transient modes; secret values are never retained past preview (ADR 0016). */
function rest(state: State): State {
  return { ...state, mode: "browse" };
}

function notice(state: State, text: string, warn = false): { state: State; effects: Effect[] } {
  return { state: { ...state, status: text, statusWarn: warn }, effects: [] };
}

function selectedKey(state: State) {
  return currentProvider(state)?.keys[state.row] ?? null;
}

function withForm(state: State, form: FormState | null): State {
  return { ...state, form, mode: form ? "form" : "browse" };
}

function connectionData(state: State, event: Extract<Event, { type: "connData" }>): State {
  const verifications = { ...state.connectionVerifications };
  for (const id of ["weknora", "nitter"] as const) {
    const before = state[id], after = event[id];
    if (Boolean(before) !== Boolean(after) || event.errors?.includes(id) || before && after && (before.baseUrl !== after.baseUrl || before.source !== after.source
      || before.hasLocal !== after.hasLocal || before.available !== after.available)) delete verifications[id];
  }
  return { ...state, weknora: event.weknora, nitter: event.nitter, usegpt: event.usegpt, connectionErrors: event.errors ?? [], connectionVerifications: verifications };
}

export function reduce(state: State, event: Event): { state: State; effects: Effect[] } {
  // ---- modal owns the keyboard while open; Cancel is row 0 (ADR 0024 item 4) ----
  if (state.modal) {
    const modal = state.modal;
    if (event.type === "modalMove" || event.type === "move" || event.type === "tab") {
      const delta = event.type === "modalMove" ? event.delta : event.type === "move" ? event.delta : event.delta === 1 ? 1 : -1;
      return { state: { ...state, modal: { ...modal, cursor: Math.max(0, Math.min(modal.items.length - 1, modal.cursor + delta)) } }, effects: [] };
    }
    if (event.type === "escape") return { state: { ...state, modal: null }, effects: [] };
    if (event.type === "statusClear") return { state: { ...state, status: "", statusWarn: false }, effects: [] }; // notices age out even while a modal is open
    if (event.type === "serviceBusy") return { state: { ...state, svcBusy: event.on ? (event.installingTunnel ? "installTunnel" : "op") : null }, effects: [] };
    if (event.type === "enter" || event.type === "modalPick") {
      const picked = modal.items[modal.cursor] ?? modal.items[0]!;
      const closed: State = { ...state, modal: null };
      switch (modal.tag) {
        case "remoteLibrary": {
          const action = picked.value;
          if (action === "start" || action === "stop" || action === "verify" || action === "copy") return { state: closed, effects: [{ type: "op", op: { kind: "remoteLibrary", action } }] };
          if (action === "revoke") return { state: { ...closed, modal: { kind: "choose", tag: "remoteRevoke", cursor: 0, title: msg(state.lang, "remoteRevoke"), items: [{ value: "", label: msg(state.lang, "keyBack") }, ...(state.usegpt?.remote?.agents ?? []).map(name => ({ value: name, label: name }))] } }, effects: [] };
          if (["issue", "url", "port", "host"].includes(action)) return { state: withForm(closed, { provider: "usegpt", reference: action, draft: "", typing: true, intent: "remoteField", field: "text" }), effects: [] };
          return { state: closed, effects: [] };
        }
        case "remoteRevoke": return { state: closed, effects: picked.value ? [{ type: "op", op: { kind: "remoteLibrary", action: "revoke", value: picked.value } }] : [] };
        case "setup-goal": {
          const goal = SETUP_GOALS.find(item => item.id === picked.value);
          if (!goal) return { state: closed, effects: [] };
          const next = tabTo(closed, goal.context);
          return { state: { ...next, region: isProviderContext(goal.context) ? "top" : "content", menuCursor: MENU_VALUES.indexOf(next.page === "config" ? "providers" : next.page) }, effects: [] };
        }
        case "exit":
          return picked.value === "yes" ? { state: closed, effects: [{ type: "exit" }] } : { state: closed, effects: [] };
        case "remove-key": {
          if (picked.value !== "yes" || !modal.context?.provider || !modal.context.reference) return { state: closed, effects: [] };
          return { state: closed, effects: [{ type: "op", op: { kind: "removeKey", provider: modal.context.provider, reference: modal.context.reference } }] };
        }
        case "overwrite": {
          if (picked.value !== "yes" || !closed.form) return { state: closed, effects: [] };
          const form = closed.form;
          return { state: closed, effects: [{ type: "op", op: { kind: "replaceKey", provider: form.provider as ProviderId, reference: form.reference!, secret: form.draft } }] };
        }
        case "form-discard":
          return picked.value === "yes" ? { state: withForm(closed, null), effects: [] } : { state: closed, effects: [] };
        case "order-save-consent":
          if (picked.value !== "yes") return { state: closed, effects: [] };
          return { state: closed, effects: [{ type: "op", op: { kind: "saveOrder", order: [...orderRows(state)] } }] };
        case "order-discard":
          return picked.value === "yes"
            ? { state: { ...closed, orderDraft: null, status: msg(state.lang, "draftDiscarded"), statusWarn: false }, effects: [] }
            : { state: closed, effects: [] };
        case "cidr-grant": {
          if (picked.value === "cancel" || !modal.context?.variable) return { state: closed, effects: [] };
          const url = modal.context.variable;
          const oldUrl = modal.context.reference;
          if (picked.value === "grant") {
            const cidr = privateGrant(url);
            return instanceWrite(closed, oldUrl, url, cidr ? [cidr] : []);
          }
          const form: FormState = { provider: "searxng", reference: null, draft: "", typing: true, intent: oldUrl ? "cidrEdit" : "cidrAdd", field: "cidr", pending: { url, oldUrl } };
          return { state: { ...closed, form, mode: "form" as Mode }, effects: [] };
        }
        case "inst-remove":
          if (picked.value !== "yes" || !modal.context?.reference) return { state: closed, effects: [] };
          return { state: closed, effects: [{ type: "op", op: { kind: "removeInstance", baseUrl: modal.context.reference } }] };
        case "wek-url-reuse": {
          if (picked.value !== "yes" || !modal.context?.variable) return { state: closed, effects: [] };
          return { state: closed, effects: [{ type: "op", op: { kind: "wekSave", field: "url", value: modal.context.variable, reuseSavedKey: true } }] };
        }
        case "wek-key-replace":
          if (picked.value !== "yes" || !closed.form) return { state: closed, effects: [] };
          return { state: closed, effects: [{ type: "op", op: { kind: "wekSave", field: "key", value: closed.form.draft, reuseSavedKey: false, replaceSavedKey: true } }] };
        case "nitter-url-reuse": {
          if (picked.value !== "yes" || !modal.context?.variable) return { state: closed, effects: [] };
          return { state: closed, effects: [{ type: "op", op: { kind: "nitterSave", field: "url", value: modal.context.variable, reuseSavedKey: true } }] };
        }
        case "nitter-key-replace":
          if (picked.value !== "yes" || !closed.form) return { state: closed, effects: [] };
          return { state: closed, effects: [{ type: "op", op: { kind: "nitterSave", field: "key", value: closed.form.draft, reuseSavedKey: false, replaceSavedKey: true } }] };
        case "nitter-verify":
          return { state: closed, effects: picked.value === "yes" ? [{ type: "service", action: "nitterVerify" }] : [] };
        case "nitter-remove":
          return { state: closed, effects: picked.value === "yes" ? [{ type: "op", op: { kind: "nitterRemove" } }] : [] };
        case "nitter-key-remove":
          return { state: closed, effects: picked.value === "yes" ? [{ type: "op", op: { kind: "nitterKeyRemove" } }] : [] };
        case "usegpt-install":
          return { state: closed, effects: picked.value === "yes" ? [{ type: "service", action: "usegptTunnelInstallStart" }] : [] };
        case "wek-verify": case "usegpt-hub": case "usegpt-tunnel":
          if (picked.value !== "yes") return { state: closed, effects: [] };
          return { state: closed, effects: [{ type: "service", action: modal.tag === "wek-verify" ? "wekVerify" : modal.tag === "usegpt-hub" ? (state.usegpt?.daemonRunning ? "usegptHubStop" : "usegptHubStart") : (state.usegpt?.tunnelRunning ? "usegptTunnelStop" : "usegptTunnelStart") }] };
        case "wek-remove":
          return { state: closed, effects: picked.value === "yes" ? [{ type: "op", op: { kind: "wekRemove" } }] : [] };
        case "usegpt-key-replace":
          if (picked.value !== "yes" || !closed.form) return { state: closed, effects: [] };
          return { state: closed, effects: [{ type: "op", op: { kind: "usegptKey", secret: closed.form.draft, replaceSavedKey: true } }] };
        case "wek-key-remove":
          return { state: closed, effects: picked.value === "yes" ? [{ type: "op", op: { kind: "wekKeyRemove" } }] : [] };
        case "usegpt-key-remove":
          return { state: closed, effects: picked.value === "yes" ? [{ type: "op", op: { kind: "usegptKeyRemove" } }] : [] };
        case "usegpt-unlink":
          return { state: closed, effects: picked.value === "yes" ? [{ type: "op", op: { kind: "usegptUnlink" } }] : [] };
        case "test-scope": {
          if (picked.value === "cancel") return { state: closed, effects: [] };
          const provider = currentProvider(state);
          if (!provider) return { state: closed, effects: [] };
          const references = provider.keys.map(k => k.reference);
          if (picked.value === "all" && !references.length) return { state: closed, effects: [] };
          return { state: closed, effects: [{ type: "testRun", provider: provider.id, mode: picked.value === "pool" ? "pool" : "allKeys", references }] };
        }
        case "test-live": {
          if (picked.value !== "yes" || !modal.context?.provider) return { state: closed, effects: [] };
          return { state: closed, effects: [{ type: "testRun", provider: modal.context.provider, mode: "pool", references: [] }] };
        }
        default:
          return { state: closed, effects: [] };
      }
    }
    return { state, effects: [] };
  }

  // ---- an in-flight test or service action owns the mutation keys; navigation stays live ----
  if (state.testing || state.svcBusy) {
    switch (event.type) {
      case "testBegin": case "testProgress": case "testResult": case "testEnd":
      case "serviceBusy": case "connData": case "usegptDiagnosis": case "usegptOperation":
      case "connectionVerifyStart": case "connectionVerifyResult":
      case "notice": case "data": case "language": case "tab": case "context":
      case "contextSet": case "move": case "pageSet": case "rowSet": case "statusClear":
        break; // handled by the main switch below
      case "testIntent":
        return notice(state, msg(state.lang, "testBusy"), true);
      default:
        return { state, effects: [] }; // mutations are fenced until the run ends
    }
  }

  // ---- form owns the keyboard while open ----
  if (state.mode === "form" && state.form) {
    const form = state.form;
    switch (event.type) {
      case "formType": case "formBackspace": case "formDelete": case "formMove":
        return form.readonly || !form.typing ? { state, effects: [] }
          : { state: withForm(state, { ...form, ...editForm(form, event, form.field === "secret") }), effects: [] };
      case "formEnter":
        if (form.readonly) return { state: withForm(rest(state), null), effects: [] };
        return form.typing
          ? { state: withForm(state, { ...form, typing: false }), effects: [] } // commit draft into the field
          : { state: withForm(state, { ...form, typing: true }), effects: [] };  // start editing
      case "formSave": return form.readonly ? { state, effects: [] } : formSaveEvent(state, form);
      case "formCurrent": return event.reference === form.reference ? { state: withForm(state, { ...form, current: event.current, revealed: false }), effects: [] } : { state, effects: [] };
      case "formReveal": return form.current ? { state: withForm(state, { ...form, revealed: !form.revealed }), effects: [] } : { state, effects: [] };
      case "formDone": return { state: withForm(rest(state), null), effects: [] };
      case "escape": {
        // One Esc leaves an untouched form, typing or not; only a changed draft asks before it is discarded.
        if (form.draft !== (form.original ?? "")) {
          const title = msg(state.lang, form.field === "secret" ? "discardFormConfirm" : "discardFormInput");
          return { state: { ...state, modal: { kind: "confirm", title, items: CONFIRM_ITEMS(state.lang), cursor: 0, tag: "form-discard" } }, effects: [] };
        }
        return { state: withForm(rest(state), null), effects: [] };
      }
      // read-only events must pass through: refresh() lands while the form is still
      // open (applyOp order), and swallowing opFailed notices hid write errors (P5 fix)
      case "data": {
        const next = { ...state, snapshot: event.snapshot, loading: false };
        const settled = state.loading ? { ...next, status: "", statusWarn: false } : next;
        return { state: { ...settled, row: Math.max(0, Math.min(next.row, Math.max(0, rowCount(next) - 1))) }, effects: [] };
      }
      case "statusClear":
        if (state.loading || state.testing) return { state, effects: [] };
        return { state: { ...state, status: "", statusWarn: false }, effects: [] };
      case "connData":
        return { state: connectionData(state, event), effects: [] };
      case "loadError":
        return { state: { ...state, loading: false, status: event.text, statusWarn: true }, effects: [] };
      case "notice":
        return notice(state, event.text, event.warn);
      default: return { state, effects: [] };
    }
  }

  switch (event.type) {
    case "data": {
      const first = state.loading;
      const next = { ...state, snapshot: event.snapshot, loading: false };
      const settled = first ? { ...next, status: "", statusWarn: false } : next; // "loading config..." clears itself once data lands
      return { state: { ...settled, row: Math.max(0, Math.min(next.row, Math.max(0, rowCount(next) - 1))) }, effects: [] };
    }
    case "statusClear":
      // the bottom row reverts to the global key hints after a notice ages out
      if (state.loading || state.testing) return { state, effects: [] };
      return { state: { ...state, status: "", statusWarn: false }, effects: [] };
    case "loadError": return { state: { ...state, loading: false, status: event.text, statusWarn: true }, effects: [] };
    case "language": return { state: { ...state, lang: event.lang }, effects: [] };
    case "notice": return notice(state, event.text, event.warn);

    case "tab": {
      const path = regionPath(state.page); const at = path.indexOf(state.region);
      const region = at < 0 ? "menu" : path[(at + (event.delta === 1 ? 1 : path.length - 1)) % path.length]!;
      return { state: { ...rest(state), region }, effects: [] };
    }
    case "context": {
      // Context arrows live in the strip region only (user rule: an area owns its arrows),
      // and cycle within the current page's tab group.
      const tabs = pageTabs(state.page);
      if (!tabs.length) return { state, effects: [] };
      const at = Math.max(0, tabs.indexOf(selectedTab(state)));
      return { state: { ...rest(tabTo(state, tabs[(at + event.delta + tabs.length) % tabs.length]!)), row: 0 }, effects: [] };
    }
    case "contextSet": {
      if (!pageTabs(state.page).includes(event.index)) return { state, effects: [] };
      return { state: { ...rest(tabTo(state, event.index)), row: 0 }, effects: [] };
    }
    case "pageSet":
      return { state: { ...rest(switchPage(state, event.page)), region: "content" as Region }, effects: [] };
    case "rowSet": {
      const max = Math.max(0, rowCount(state) - 1);
      return { state: { ...state, region: "content", row: Math.max(0, Math.min(max, event.row)) }, effects: [] };
    }
    case "opDone": {
      // any attempted managed write invalidates session diagnostics conservatively (ADR 0017 semantics)
      const connectionVerifications = { ...state.connectionVerifications };
      if (event.kind.startsWith("nitter")) delete connectionVerifications.nitter;
      if (event.kind.startsWith("wek")) delete connectionVerifications.weknora;
      const cleared = { ...state, diagnostics: [], connectionVerifications };
      if (event.kind === "saveOrder") return { state: { ...cleared, orderDraft: null }, effects: [] };
      return { state: cleared, effects: [] };
    }

    case "move": {
      if (state.mode !== "browse") return { state: rest(state), effects: [] };
      if (state.region === "top") return { state, effects: [] }; // the strip is one row; vertical arrows act on the list you are in
      if (state.region === "menu") {
        // menu navigation switches the page live (P8); Enter only steps into the content
        const cursor = Math.max(0, Math.min(MENU_VALUES.length - 1, state.menuCursor + event.delta));
        const value = MENU_VALUES[cursor]!;
        const page = value === "exit" ? state.page : value as Page;
        return { state: { ...rest({ ...switchPage(state, page), menuCursor: cursor } as State), region: "menu" as Region, menuCursor: cursor }, effects: [] };
      }
      return { state: { ...state, row: Math.max(0, Math.min(Math.max(0, rowCount(state) - 1), state.row + event.delta)) }, effects: [] };
    }

    case "enter": {
      if (state.mode !== "browse") return { state: rest(state), effects: [] };
      if (state.region === "top") return { state: { ...state, region: "content" }, effects: [] };
      if (state.region === "menu") {
        const value = MENU_VALUES[state.menuCursor]!;
        if (value === "exit") return { state: { ...state, modal: { kind: "confirm", title: msg(state.lang, "exitConfirm"), items: CONFIRM_ITEMS(state.lang), cursor: 0, tag: "exit" } }, effects: [] };
        return { state: { ...state, region: hasTopStrip(state.page) ? "top" as Region : "content" as Region }, effects: [] }; // the page already followed the cursor
      }
      if (state.page === "settings") return reduce(state, { type: "languageApply" });
      if (state.page === "knowledge" || state.page === "tools" || state.page === "social") {
        return connectionEnter(state);
      }
      return { state, effects: [] };
    }

    case "escape": {
      if (state.mode !== "browse") return { state: rest(state), effects: [] };
      if (state.page === "config" && state.region === "content") {
        if (dirtyOrder(state)) {
          const title = msg(state.lang, "discardOrderConfirm");
          return { state: { ...state, modal: { kind: "confirm", title, items: CONFIRM_ITEMS(state.lang), cursor: 0, tag: "order-discard" } }, effects: [] };
        }
      }
      if (state.region === "content") {
        if (hasTopStrip(state.page)) return { state: { ...state, region: "top" as Region }, effects: [] };
        const cursor = MENU_VALUES.indexOf(state.page);
        return { state: { ...state, region: "menu" as Region, menuCursor: cursor >= 0 ? cursor : state.menuCursor }, effects: [] };
      }
      if (state.region === "top") {
        // order lives on the strip; the menu has no row for it, so leaving the strip returns to Search
        return { state: { ...(state.page === "config" ? switchPage(state, "providers") : state), region: "menu" as Region, menuCursor: MENU_VALUES.indexOf("providers") }, effects: [] };
      }
      return { state, effects: [] };
    }


    case "testIntent": {
      if (!isProviderContext(state.context)) return { state, effects: [] }; // connection pages use their own verification
      const provider = currentProvider(state);
      if (!provider) return notice(state, msg(state.lang, "noRows"), true);
      const name = serviceLabel(provider.id);
      if (provider.id === "searxng") {
        if (!provider.instances.length) return notice(state, msg(state.lang, "searxngNoInst"), true);
        const modal: ModalState = { kind: "confirm", title: msg(state.lang, "testLive", { name }), note: msg(state.lang, "testLiveNote"), items: CONFIRM_ITEMS(state.lang), cursor: 0, tag: "test-live", context: { provider: provider.id } };
        return { state: { ...state, modal }, effects: [] };
      }
      const references = provider.keys.map(k => k.reference);
      if (!references.length) return notice(state, msg(state.lang, "noKeysToTest"), true);
      const items = [
        { value: "cancel", label: msg(state.lang, "cancelDefault") },
        { value: "pool", label: msg(state.lang, "poolTest") },
        { value: "all", label: msg(state.lang, "allKeysTest", { n: references.length }) },
      ];
      const modal: ModalState = { kind: "choose", title: msg(state.lang, "testScope", { name }), note: msg(state.lang, "testScopeNote"), items, cursor: 0, tag: "test-scope" };
      return { state: { ...state, modal }, effects: [] };
    }
    case "testBegin": {
      const testing: TestRun = { provider: event.provider, mode: event.mode, total: event.total, completed: 0, current: null };
      // a pool run moves global health/cursor, so earlier session rows are stale by contract
      const diagnostics = event.mode === "pool" ? [] : state.diagnostics;
      const status = event.mode === "pool" ? msg(state.lang, "testingPool") : msg(state.lang, "testingKeys", { done: 0, total: event.total });
      return { state: { ...state, testing, diagnostics, status, statusWarn: false }, effects: [] };
    }
    case "testProgress": {
      if (!state.testing) return { state, effects: [] };
      const status = event.current
        ? msg(state.lang, "testCurrent", { ref: event.current.slice(4), done: event.completed, total: event.total })
        : msg(state.lang, "testingKeys", { done: event.completed, total: event.total });
      return { state: { ...state, testing: { ...state.testing, completed: event.completed, total: event.total, current: event.current }, status }, effects: [] };
    }
    case "testResult": {
      const kept = state.diagnostics.filter(d => d.ref !== event.entry.ref); // cache per reference, newest wins
      return { state: { ...state, diagnostics: [...kept, event.entry].slice(-60) }, effects: [] };
    }
    case "testEnd":
      return { state: { ...state, testing: null }, effects: [] };

    case "connectionVerifyStart":
      return { state: { ...state, status: "", statusWarn: false, connectionVerifications: { ...state.connectionVerifications, [event.connection]: { status: "running" } } }, effects: [] };
    case "connectionVerifyResult":
      return { state: { ...state, connectionVerifications: { ...state.connectionVerifications, [event.connection]: event.result } }, effects: [] };
    case "connData":
      return { state: connectionData(state, event), effects: [] };
    case "usegptOperation":
      return { state: { ...state, usegptOperation: event.text }, effects: [] };
    case "usegptDiagnosis": {
      const note = event.issues.length ? event.issues.join("\n") : msg(state.lang, "svcDiagClean");
      return { state: { ...state, modal: { kind: "confirm", title: msg(state.lang, "usegptDiagTitle"), note, items: [{ value: "cancel", label: msg(state.lang, "keyBack") }], cursor: 0, tag: "usegpt-diagnose" } }, effects: [] };
    }
    case "serviceBusy":
      return { state: { ...state, svcBusy: event.on ? (event.installingTunnel ? "installTunnel" : "op") : null, status: event.on ? msg(state.lang, "svcBusy") : state.status === msg(state.lang, "svcBusy") ? "" : state.status }, effects: [] };

    case "goalIntent": {
      if (state.loading || !state.snapshot) return { state, effects: [] };
      if (dirtyOrder(state) && state.orderDraft) return notice(state, msg(state.lang, "goalDraftFirst"), true);
      const items = [{ value: "cancel", label: msg(state.lang, "cancelDefault") }, ...SETUP_GOALS.map(goal => ({ value: goal.id, label: msg(state.lang, goal.label) }))];
      return { state: { ...state, modal: { kind: "choose", title: msg(state.lang, "goalTitle"), note: msg(state.lang, "goalNote"), items, cursor: 0, tag: "setup-goal" } }, effects: [] };
    }

    case "quitIntent":
      return { state: { ...state, modal: { kind: "confirm", title: msg(state.lang, "exitConfirm"), items: CONFIRM_ITEMS(state.lang), cursor: 0, tag: "exit" } }, effects: [] };

    // ---------------- P2 mutations ----------------
    case "keyAdd": {
      const connection = selectedConnectionKey(state);
      if (connection) {
        if (connection.hasLocal) return notice(state, msg(state.lang, "singletonKey"), true);
        return connectionEnter(state);
      }
      const provider = currentProvider(state);
      if (provider?.id === "searxng") {
        if (provider.external) return notice(state, msg(state.lang, "instEnvGuarded"), true);
        return { state: withForm(state, { provider: "searxng", reference: null, draft: "", typing: true, intent: "instAdd", field: "url" }), effects: [] };
      }
      if (!isProviderContext(state.context)) {
        const row = connectionRow(state);
        if (row?.kind !== "edit") return { state, effects: [] }; // the host never sends this event here
        return row.filled ? notice(state, msg(state.lang, "fieldSet"), true) : connectionEnter(state);
      }
      if (!provider) return { state, effects: [] }; // the host never sends this event here
      return { state: withForm(state, { provider: provider.id, reference: null, draft: "", typing: true, intent: "key", field: "secret" }), effects: [] };
    }
    case "keyEdit": {
      if (state.context === CONTEXT.searxng) {
        const provider = currentProvider(state);
        const instance = provider?.instances[state.row];
        if (!instance) return notice(state, msg(state.lang, "noRows"), true);
        if (instance.source === "environment") return notice(state, msg(state.lang, "instEnvGuarded"), true);
        return { state: withForm(state, { provider: "searxng", reference: instance.baseUrl, draft: "", typing: true, intent: "instEdit", field: "url", previous: instance.baseUrl }), effects: [] };
      }
      if (!isProviderContext(state.context)) return connectionEnter(state);
      const key = selectedKey(state);
      if (!key) return notice(state, msg(state.lang, "noRows"));
      const why = key.source === "environment" ? "envGuarded" : (key.sharedProviders?.length || key.sharedConnections?.length) ? "sharedGuarded"
        : key.ownedResources ? "ownedGuarded" : !key.hasLocal || !key.available ? "previewMissing" : null;
      // A key that cannot be replaced here still opens its form, read-only, so the stored value can be inspected.
      return { state: withForm(state, { provider: currentProvider(state)!.id, reference: key.reference, draft: "", typing: !why, intent: "key", field: "secret", ...(why ? { readonly: msg(state.lang, why) } : {}) }), effects: [{ type: "formCurrent", provider: currentProvider(state)!.id, reference: key.reference }] };
    }
    case "keyRemoveStart": {
      const connection = selectedConnectionKey(state);
      if (connection) {
        if (connection.external) return notice(state, msg(state.lang, "envGuarded"), true);
        if (connection.sharedProviders.length) return notice(state, msg(state.lang, "sharedGuarded"), true);
        if (!connection.hasLocal) return notice(state, msg(state.lang, "previewMissing"), true);
        return { state: { ...state, modal: { kind: "confirm", title: msg(state.lang, "removeConfirm", { ref: connection.reference }), note: msg(state.lang, "connectionKeyRemoveConsent"), items: CONFIRM_ITEMS(state.lang), cursor: 0, tag: connection.provider === "weknora" ? "wek-key-remove" : connection.provider === "nitter" ? "nitter-key-remove" : "usegpt-key-remove" } }, effects: [] };
      }
      if (state.context === CONTEXT.searxng) {
        const provider = currentProvider(state);
        const instance = provider?.instances[state.row];
        if (!provider || !instance) return notice(state, msg(state.lang, "noRows"), true);
        if (instance.source === "environment") return notice(state, msg(state.lang, "instEnvGuarded"), true);
        const last = provider.instances.filter(i => i.source !== "environment").length === 1;
        const title = last ? msg(state.lang, "instRemoveLast") : msg(state.lang, "removeConfirm", { ref: instance.baseUrl });
        return { state: { ...state, modal: { kind: "confirm", title, items: CONFIRM_ITEMS(state.lang), cursor: 0, tag: "inst-remove", context: { reference: instance.baseUrl } } }, effects: [] };
      }
      if (!isProviderContext(state.context)) return { state, effects: [] };
      const key = selectedKey(state);
      if (!key) return notice(state, msg(state.lang, "noRows"));
      const provider = currentProvider(state)!;
      const title = msg(state.lang, "removeConfirm", { ref: key!.reference });
      return { state: { ...state, modal: { kind: "confirm", title, items: CONFIRM_ITEMS(state.lang), cursor: 0, tag: "remove-key", context: { provider: provider.id, reference: key!.reference } } }, effects: [] };
    }
    case "keyToggle": {
      if (state.context === CONTEXT.searxng) return notice(state, msg(state.lang, "searxngNoToggle"), true);
      if (!isProviderContext(state.context)) return { state, effects: [] };
      const key = selectedKey(state);
      if (!key) return notice(state, msg(state.lang, "noRows"));
      const provider = currentProvider(state);
      if (!provider) return { state, effects: [] }; // the host never sends this event here
      // currently disabled/cooldown -> enable; otherwise disable (matches the retired workbench mapping)
      const enabled = key.status === "disabled" || key.status === "cooldown";
      return { state, effects: [{ type: "op", op: { kind: "toggleKey", provider: provider.id, reference: key.reference, enabled } }] };
    }
    case "languageApply": {
      const target = (state.row === 1 ? "en" : "zh") as TuiLang;
      return { state, effects: [{ type: "op", op: { kind: "setLanguage", lang: target } }] };
    }

    // ---------------- order draft ----------------
    case "orderMove": {
      const draft = [...orderRows(state)]; // copy: the previous render still reads the old array
      const i = state.row;
      const j = event.delta === -1 ? i - 1 : i + 1;
      if (j < 0 || j >= draft.length) return { state, effects: [] };
      [draft[i], draft[j]] = [draft[j]!, draft[i]!];
      return { state: { ...state, orderDraft: draft, row: j }, effects: [] };
    }
    case "orderToggle": {
      const id = orderRows(state)[state.row];
      const provider = id ? state.snapshot?.providers.find(p => p.id === id) : undefined;
      if (!provider) return notice(state, msg(state.lang, "noRows"), true);
      return { state, effects: [{ type: "op", op: { kind: "toggleProvider", provider: provider.id, enabled: !provider.enabled } }] };
    }
    case "orderSave": {
      if (!dirtyOrder(state)) return notice(state, msg(state.lang, "orderNoop"));
      const saved = state.snapshot?.providerOrder ?? [];
      const draft = orderRows(state);
      const adding = draft.filter(id => !saved.includes(id));
      if (adding.length) {
        const title = msg(state.lang, "orderConsent", { names: adding.map(id => serviceLabel(id)).join(", ") });
        return { state: { ...state, modal: { kind: "confirm", title, items: CONFIRM_ITEMS(state.lang), cursor: 0, tag: "order-save-consent" } }, effects: [] };
      }
      return { state, effects: [{ type: "op", op: { kind: "saveOrder", order: [...draft] } }] };
    }

    default: return { state, effects: [] };
  }
}

// ---------------- P4 connection helpers ----------------

const PRIVATE_V4 = /^(10\.|127\.|0\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;

/** IP-literal private host -> exact /32 or /128 grant candidate (mirrors the retired workbench gate); domains and public IPs get nothing automatic. */
export function privateGrant(url: string): string | null {
  let host: string;
  try { host = new URL(url).hostname; } catch { return null; }
  const h = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  if (PRIVATE_V4.test(h)) return `${h}/32`;
  if (/^::1$/.test(h) || /^f[cd]/i.test(h) || /^fe80:/i.test(h)) return `${h}/128`;
  return null;
}

function parseCidrs(text: string): string[] | null {
  const list = text.split(",").map(s => s.trim()).filter(Boolean);
  if (!list.length || list.length > 20) return null;
  return list.every(c => /^[^/\s]+\/\d{1,3}$/.test(c)) ? list : null;
}

function instanceWrite(state: State, oldUrl: string | undefined, url: string, ranges: string[]) {
  return oldUrl === undefined
    ? { state: { ...state, form: null, mode: "browse" as Mode }, effects: [{ type: "op" as const, op: { kind: "addInstance" as const, baseUrl: url, allowRanges: ranges } }] }
    : { state: { ...state, form: null, mode: "browse" as Mode }, effects: [{ type: "op" as const, op: { kind: "editInstance" as const, oldBaseUrl: oldUrl, baseUrl: url, allowRanges: ranges } }] };
}

/** Private endpoints need an explicit per-instance grant before any request could succeed (ADR 0014: grants never migrate between instances). */
function cidrGate(state: State, url: string, oldUrl?: string) {
  const grant = privateGrant(url);
  const items = [
    { value: "cancel", label: msg(state.lang, "cancelDefault") },
    ...(grant ? [{ value: "grant", label: msg(state.lang, "cidrGrant", { cidr: grant }) }] : []),
    { value: "manual", label: msg(state.lang, "cidrManual") },
  ];
  const modal: ModalState = { kind: "choose", title: msg(state.lang, "cidrConsent"), items, cursor: 0, tag: "cidr-grant", context: { provider: "searxng", variable: url, reference: oldUrl } };
  return { state: { ...state, form: null, mode: "browse" as Mode, modal }, effects: [] as Effect[] };
}

function formSaveEvent(state: State, form: FormState): { state: State; effects: Effect[] } {
  const draft = form.draft.trim();
  switch (form.intent) {
    case "key":
      if (!form.draft) return notice(state, msg(state.lang, "emptySecret"), true);
      if (form.reference === null) return { state, effects: [{ type: "op", op: { kind: "addKey", provider: form.provider as ProviderId, secret: form.draft } }] };
      return { state: { ...state, modal: { kind: "confirm", title: msg(state.lang, "overwriteConfirm", { ref: form.reference }), items: CONFIRM_ITEMS(state.lang), cursor: 0, tag: "overwrite" } }, effects: [] };
    case "instAdd": case "instEdit": {
      if (!draft) return notice(state, msg(state.lang, "urlEmpty"), true);
      const oldUrl = form.intent === "instEdit" ? form.reference ?? undefined : undefined;
      const instance = oldUrl !== undefined ? currentProvider(state)?.instances.find(i => i.baseUrl === oldUrl) : undefined;
      if (oldUrl !== undefined && draft === oldUrl) return instanceWrite(state, oldUrl, draft, instance?.allowRanges ?? []);
      if (privateGrant(draft)) return cidrGate(state, draft, oldUrl);
      return instanceWrite(state, oldUrl, draft, []);
    }
    case "cidrAdd": case "cidrEdit": {
      const ranges = parseCidrs(draft);
      if (!ranges) return notice(state, msg(state.lang, "cidrInvalid"), true);
      return instanceWrite(state, form.pending?.oldUrl, form.pending?.url ?? draft, ranges);
    }
    case "wekUrl": {
      if (!draft) return notice(state, msg(state.lang, "urlEmpty"), true);
      const wk = state.weknora;
      if (wk && wk.baseUrl === draft) return notice(state, msg(state.lang, "noopSave"));
      // Address and key are saved independently; only changing an existing address with a saved key needs consent.
      if (wk?.baseUrl && wk.hasLocal) return { state: { ...state, modal: { kind: "confirm", title: msg(state.lang, "wekUrlReuseConsent"), items: CONFIRM_ITEMS(state.lang), cursor: 0, tag: "wek-url-reuse", context: { variable: draft } } }, effects: [] };
      return { state: { ...state, form: null, mode: "browse" as Mode }, effects: [{ type: "op", op: { kind: "wekSave", field: "url", value: draft, reuseSavedKey: false } }] };
    }
    case "wekKey":
      if (!form.draft) return notice(state, msg(state.lang, "emptySecret"), true);
      if (state.weknora?.hasLocal) return { state: { ...state, modal: { kind: "confirm", title: msg(state.lang, "overwriteConfirm", { ref: "env:ARKSPACE_WEKNORA_API_KEY" }), items: CONFIRM_ITEMS(state.lang), cursor: 0, tag: "wek-key-replace" } }, effects: [] };
      return { state: { ...state, form: null, mode: "browse" as Mode }, effects: [{ type: "op", op: { kind: "wekSave", field: "key", value: form.draft, reuseSavedKey: false } }] };
    case "nitterUrl": {
      if (!draft) return notice(state, msg(state.lang, "urlEmpty"), true);
      const n = state.nitter;
      if (n && n.baseUrl === draft) return notice(state, msg(state.lang, "noopSave"));
      if (n?.baseUrl && n.hasLocal) return { state: { ...state, modal: { kind: "confirm", title: msg(state.lang, "nitterUrlReuseConsent"), items: CONFIRM_ITEMS(state.lang), cursor: 0, tag: "nitter-url-reuse", context: { variable: draft } } }, effects: [] };
      return { state: { ...state, form: null, mode: "browse" as Mode }, effects: [{ type: "op", op: { kind: "nitterSave", field: "url", value: draft, reuseSavedKey: false } }] };
    }
    case "nitterKey":
      if (!form.draft) return notice(state, msg(state.lang, "emptySecret"), true);
      if (state.nitter?.hasLocal) return { state: { ...state, modal: { kind: "confirm", title: msg(state.lang, "overwriteConfirm", { ref: "env:ARKSPACE_NITTER_API_TOKEN" }), items: CONFIRM_ITEMS(state.lang), cursor: 0, tag: "nitter-key-replace" } }, effects: [] };
      return { state: { ...state, form: null, mode: "browse" as Mode }, effects: [{ type: "op", op: { kind: "nitterSave", field: "key", value: form.draft, reuseSavedKey: false } }] };
    case "wekKb":
      return { state: { ...state, form: null, mode: "browse" as Mode }, effects: [{ type: "op", op: { kind: "wekSave", field: "kb", value: draft, reuseSavedKey: false } }] };
    case "usegptTunnel":
      if (!/^tunnel_[A-Za-z0-9_-]{8,128}$/.test(draft)) return notice(state, msg(state.lang, "usegptTunnelInvalid"), true);
      return { state: { ...state, form: null, mode: "browse" as Mode }, effects: [{ type: "op", op: { kind: "usegptSave", field: "tunnelId", value: draft } }] };
    case "remoteField": {
      const action = form.reference;
      if (action !== "issue" && action !== "url" && action !== "host" && action !== "port") return { state, effects: [] };
      return { state: { ...state, form: null, mode: "browse" }, effects: [{ type: "op", op: { kind: "remoteLibrary", action, value: draft } }] };
    }
    case "usegptFiles":
    case "usegptDir":
      if (!isAbsolute(draft) || /[\u0000-\u001f\u007f]/.test(draft) || draft.split(/[\\/]+/).includes("..")) return notice(state, msg(state.lang, "usegptDirInvalid"), true);
      return { state: { ...state, form: null, mode: "browse" as Mode }, effects: [{ type: "op", op: { kind: "usegptSave", field: form.intent === "usegptFiles" ? "saveDirectory" : "dataDir", value: draft } }] };
    case "usegptKey":
      if (!form.draft) return notice(state, msg(state.lang, "emptySecret"), true);
      if (state.usegpt?.savedKey) return { state: { ...state, modal: { kind: "confirm", title: msg(state.lang, "overwriteConfirm", { ref: "env:CONTROL_PLANE_API_KEY" }), items: CONFIRM_ITEMS(state.lang), cursor: 0, tag: "usegpt-key-replace" } }, effects: [] };
      return { state: { ...state, form: null, mode: "browse" as Mode }, effects: [{ type: "op", op: { kind: "usegptKey", secret: form.draft } }] };
  }
}

function connectionKeyIntent(provider: "weknora" | "nitter" | "usegpt"): FormState["intent"] {
  return provider === "weknora" ? "wekKey" : provider === "nitter" ? "nitterKey" : "usegptKey";
}

/** True when the page's endpoint is managed outside Setup (environment or conflicting), so its rows cannot be changed here. */
export function connectionLocked(state: State): boolean {
  const c = state.context === CONTEXT.weknora ? state.weknora : state.context === CONTEXT.nitter ? state.nitter : null;
  return Boolean(c && (c.status === "conflict" || c.source === "environment"));
}

/** Opening a connection's key form also fetches its stored value, so the form can show it masked. */
function connectionEnter(state: State): { state: State; effects: Effect[] } {
  const result = connectionEnterRaw(state);
  const key = selectedConnectionKey(state);
  const form = result.state.form;
  if (!key || !form || form.field !== "secret" || form.readonly || !key.hasLocal) return result;
  return { state: withForm(result.state, { ...form, reference: key.reference }), effects: [{ type: "formCurrent", provider: key.provider, reference: key.reference }] };
}

function connectionEnterRaw(state: State): { state: State; effects: Effect[] } {
  const key = selectedConnectionKey(state);
  if (key && (key.external || key.sharedProviders.length)) {
    // The key cannot be replaced here, but its stored value can still be inspected read-only.
    const readonly = msg(state.lang, key.external ? "envGuarded" : "sharedGuarded");
    return { state: withForm(state, { provider: key.provider, reference: key.reference, draft: "", typing: false, intent: connectionKeyIntent(key.provider), field: "secret", readonly }),
      effects: [{ type: "formCurrent", provider: key.provider, reference: key.reference }] };
  }
  if (state.context === CONTEXT.weknora) {
    const wk = state.weknora;
    if (wk && (wk.status === "conflict" || wk.source === "environment")) {
      return notice(state, msg(state.lang, wk.status === "conflict" ? "wekConflictGuard" : "wekExternalGuard"), true);
    }
    const base = { provider: "weknora" as const, reference: null, typing: false };
    switch (state.row) {
      case 0: return { state: withForm(state, { ...base, draft: "", typing: true, intent: "wekUrl", field: "url", ...(wk?.baseUrl ? { previous: wk.baseUrl } : {}) }), effects: [] };
      case 1: return { state: withForm(state, { ...base, draft: "", typing: true, intent: "wekKey", field: "secret" }), effects: [] };
      case 2: return { state: withForm(state, { ...base, draft: "", typing: true, intent: "wekKb", field: "text", ...(wk?.defaultKnowledgeBaseId ? { previous: wk.defaultKnowledgeBaseId } : {}) }), effects: [] };
      case 3: return { state: { ...state, modal: { kind: "confirm", title: msg(state.lang, "rowVerify"), note: msg(state.lang, "wekVerifyConsent"), items: CONFIRM_ITEMS(state.lang), cursor: 0, tag: "wek-verify" } }, effects: [] };
      case 4: return { state: { ...state, modal: { kind: "confirm", title: msg(state.lang, "rowRemoveConn"), note: msg(state.lang, "wekRemoveConsent"), items: CONFIRM_ITEMS(state.lang), cursor: 0, tag: "wek-remove" } }, effects: [] };
    }
    return { state, effects: [] };
  }
  if (state.context === CONTEXT.nitter) {
    const n = state.nitter;
    if (n && (n.status === "conflict" || n.source === "environment")) {
      return notice(state, msg(state.lang, n.status === "conflict" ? "nitterConflictGuard" : "nitterExternalGuard"), true);
    }
    const base = { provider: "nitter" as const, reference: null, typing: false };
    switch (state.row) {
      case 0: return { state: withForm(state, { ...base, draft: "", typing: true, intent: "nitterUrl", field: "url", ...(n?.baseUrl ? { previous: n.baseUrl } : {}) }), effects: [] };
      case 1: return { state: withForm(state, { ...base, draft: "", typing: true, intent: "nitterKey", field: "secret" }), effects: [] };
      case 2:
        if (!n?.available) return notice(state, msg(state.lang, "nitterNotConfigured"), true);
        return { state: { ...state, modal: { kind: "confirm", title: msg(state.lang, "rowVerify"), note: msg(state.lang, "nitterVerifyConsent"), items: CONFIRM_ITEMS(state.lang), cursor: 0, tag: "nitter-verify" } }, effects: [] };
      case 3: return { state: { ...state, modal: { kind: "confirm", title: msg(state.lang, "rowRemoveConn"), note: msg(state.lang, "nitterRemoveConsent"), items: CONFIRM_ITEMS(state.lang), cursor: 0, tag: "nitter-remove" } }, effects: [] };
    }
    return { state, effects: [] };
  }
  const u = state.usegpt;
  switch (state.row) {
    case 0:
      if (!u?.daemonRunning && !u?.configured) return notice(state, msg(state.lang, "usegptConfigureFirst"), true);
      return { state: { ...state, modal: { kind: "confirm", title: msg(state.lang, "rowHub"), note: msg(state.lang, u.daemonRunning ? "hubStopConsent" : "hubStartConsent"), items: CONFIRM_ITEMS(state.lang), cursor: 0, tag: "usegpt-hub" } }, effects: [] };
    case 1:
      if (!u?.tunnelRunning && !u?.configured) return notice(state, msg(state.lang, "usegptConfigureFirst"), true);
      if (!u.tunnelRunning && u.client?.status === "invalid") return { state: { ...state, usegptOperation: msg(state.lang, "tunnelClientInvalid") }, effects: [] };
      if (!u.tunnelRunning && u.client?.status === "missing") {
        const plan = u.client.plan;
        if (!plan.supported) return { state: { ...state, usegptOperation: plan.guidance }, effects: [] };
        return { state: { ...state, modal: { kind: "confirm", title: msg(state.lang, "tunnelInstallTitle"), note: msg(state.lang, "tunnelInstallConsent", { version: plan.version, path: plan.path, url: plan.url }), items: CONFIRM_ITEMS(state.lang), cursor: 0, tag: "usegpt-install" } }, effects: [] };
      }
      return { state: { ...state, modal: { kind: "confirm", title: msg(state.lang, "rowTunnel"), note: msg(state.lang, u.tunnelRunning ? "tunnelStopConsent" : "tunnelStartConsent"), items: CONFIRM_ITEMS(state.lang), cursor: 0, tag: "usegpt-tunnel" } }, effects: [] };
    case 2: return { state, effects: [{ type: "service", action: "usegptDiagnose" }] };
    case 3: return { state: withForm(state, { provider: "usegpt", reference: null, draft: "", typing: true, intent: "usegptTunnel", field: "text", ...(u?.tunnelId ? { previous: u.tunnelId } : {}) }), effects: [] };
    case 4: return { state: withForm(state, { provider: "usegpt", reference: null, draft: "", typing: true, intent: "usegptDir", field: "text", ...(u?.dataDir ? { previous: u.dataDir } : {}) }), effects: [] };
    case 5: return { state: withForm(state, { provider: "usegpt", reference: null, draft: "", typing: true, intent: "usegptKey", field: "secret" }), effects: [] };
    case 8: {
      const remote = u?.remote;
      const actions = [remote?.running ? "stop" : "start", "url", "host", "port", "issue", "revoke", "copy", "verify"];
      return { state: { ...state, modal: { kind: "choose", title: msg(state.lang, "remoteLibrary"), note: msg(state.lang, "remoteDetails", { listen: `${remote?.host ?? "127.0.0.1"}:${remote?.port ?? 8787}`, url: remote?.url || "-", agents: remote?.agents.join(", ") || "-" }), items: [{ value: "cancel", label: msg(state.lang, "keyBack") }, ...actions.map(value => ({ value, label: msg(state.lang, `remote_${value}`) }))], cursor: 0, tag: "remoteLibrary" } }, effects: [] };
    }
    case 7: return { state: withForm(state, { provider: "usegpt", reference: null, draft: "", typing: true, intent: "usegptFiles", field: "text", ...(u?.saveDirectory ? { previous: u.saveDirectory } : {}) }), effects: [] };
    case 6: return { state: { ...state, modal: { kind: "confirm", title: msg(state.lang, "rowRestoreUseGpt"), note: msg(state.lang, "usegptRestoreConsent"), items: CONFIRM_ITEMS(state.lang), cursor: 0, tag: "usegpt-unlink" } }, effects: [] };
    default: return { state, effects: [] };
  }
}
