/**
 * `arks setup` workbench (engine: pi-tui via port.ts only, ADR 0023/0024).
 * P2 scope: real data + full key/order/language management. The controller is
 * pure; this host maps raw terminal input to events, executes op effects
 * through commands.ts, and keeps terminal state restorable on every path.
 */
import {
  Box, HStack, Key, ProcessTerminal, TuiAltScreen, VStack, matchesKey,
  decodeKittyPrintable, isKeyRelease,
  type Component, type OverlayHandle, type TuiMouseEvent, type TuiMouseEventResult,
} from "./port.js";
import type { ArkSpacePaths } from "../config/paths.js";
import { setupSafeError } from "../cli/setup-language.js";
import { Framed } from "./components/framed.js";
import { Line } from "./components/line.js";
import { FG } from "./components/style.js";
import { msg } from "./messages.js";
import type { TuiLang } from "./messages.js";
import { connectionRow, initialState, reduce, selectedConnectionKey, type Event, type Op, type State } from "./controller.js";
import {
  actionHits, actionLine, contentTitle, currentProvider, keyBar, menuHitPage,
  menuLines, modalLines, pageViewport, stripHits, stripLine,
} from "./view.js";
import { getSetupSnapshot, getConnections, loadPreview } from "./data.js";
import { runOp } from "./commands.js";
import { verifyNitter } from "../capabilities/x-verify.js";
import { executeWeknoraVerify } from "../capabilities/weknora-verify.js";
import { installTunnelClient, tunnelDownloadSize, TunnelClientError } from "../usegpt/tunnel-client.js";
import { startUseGptService, stopUseGptService, diagnoseUseGptConnection, UseGptServiceInterrupted } from "../usegpt/services.js";
import { loadConfig } from "../config/store.js";
import { loadCredentialEnvironment } from "../config/credentials.js";
import { executeWebSearch } from "../capabilities/web-search.js";
import { resolveWebSearchInput } from "../protocol/schema.js";
import { createSearchProviderRegistry } from "../providers/registry.js";
import { testSetupKeys, type SetupKeyTestResult } from "../cli/setup-key-tests.js";
import type { FailureKind } from "../protocol/types.js";
import type { DiagEntry, Effect } from "./controller.js";
import { CONTEXT, contextForService } from "./contexts.js";
import { shouldOfferGoals } from "./guidance.js";

export interface SetupTuiOptions {
  paths: ArkSpacePaths;
  environment: NodeJS.ProcessEnv;
  language: () => TuiLang;
  provider?: string | undefined; // `arks setup <id>` deep-link: opens that context directly
  onLanguageChange?: ((lang: TuiLang) => void) | undefined;
  signal?: AbortSignal | undefined;
}

const PASTE_RE = /^\u001b\[200~([\s\S]*)\u001b\[201~$/;
const REASON_KEYS: Record<FailureKind, string> = {
  auth: "reasonAuth", permission: "reasonPermission", "rate-limit": "reasonRateLimit", quota: "reasonQuota",
  transient: "reasonTransient", network: "reasonNetwork", "invalid-request": "reasonInvalidRequest",
  "invalid-response": "reasonInvalidResponse", config: "reasonConfig", unknown: "reasonUnknown",
};
const stamp = () => new Date().toTimeString().slice(0, 8);
// Printable text is validated by the form editor; nonsecret paths may contain spaces.

// Printable character across keyboard protocols: legacy raw byte, kitty CSI-u (flag 1),
// modifyOtherKeys level 2. "" for anything that is not plain/shift text input.
const printableChar = (data: string): string => {
  if (data && !/[\u0000-\u001f\u007f-\u009f]/u.test(data)) return data;
  const kitty = decodeKittyPrintable(data);
  if (kitty !== undefined) return kitty;
  const mok = /^\x1b\[27;(\d+);(\d+)~$/.exec(data);
  if (mok && (Number(mok[1]) === 1 || Number(mok[1]) === 2)) return String.fromCodePoint(Number(mok[2]));
  return "";
};

export async function runSetupTui(options: SetupTuiOptions): Promise<void> {
  if (options.signal?.aborted) return;
  const context = options.provider ? contextForService(options.provider) ?? CONTEXT.exa : CONTEXT.exa;
  let state: State = { ...initialState(options.language(), msg(options.language(), "loading"), context), credentialFile: options.paths.credentials };
  const terminal = new ProcessTerminal();
  const tui = new TuiAltScreen(terminal, false, undefined, { mouse: true });
  let modal: OverlayHandle | undefined;
  let closed = false;
  let exitResolve: (() => void) | undefined;
  const exited = new Promise<void>(resolve => { exitResolve = resolve; });
  const pending = new Set<Promise<void>>();
  let ioBusy = false; // serialise async reads/writes; keys during IO are dropped (local IO, sub-100ms)
  const registry = createSearchProviderRegistry();
  let testAbort: AbortController | undefined;
  let serviceAbort: AbortController | undefined;

  function launch(task: Promise<void>): void {
    const owned = task.catch(() => {
      if (!closed) dispatch({ type: "notice", text: msg(state.lang, "opFailed", { reason: msg(state.lang, "reasonUnknown") }), warn: true });
    }).finally(() => pending.delete(owned));
    pending.add(owned);
  }

  // --- components read live `state`; the engine only asks them to render ---
  const strip: Component = {
    invalidate() {},
    render: (w) => [stripLine(state, w)],
    handleMouse: (e: TuiMouseEvent): TuiMouseEventResult | undefined => {
      if (e.type === "press" && e.button === "left") return { handled: true };
      if (e.type !== "click") return undefined;
      for (const [a, b, i] of stripHits(state, e.width)) if (e.x >= a && e.x <= b) return (dispatch({ type: "contextSet", index: i }), { handled: true });
      return undefined;
    },
  };
  const menu: Component = {
    invalidate() {},
    render: (w) => menuLines(state, w),
    handleMouse: (e: TuiMouseEvent): TuiMouseEventResult | undefined => {
      if (e.type === "press" && e.button === "left") return { handled: true };
      if (e.type !== "click") return undefined;
      const value = menuHitPage(state, e.y);
      if (value === null) return undefined;
      if (value === "exit") return dispatch({ type: "quitIntent" }), { handled: true };
      dispatch({ type: "pageSet", page: value as "providers" | "knowledge" | "tools" | "social" | "settings" });
      return { handled: true };
    },
  };
  let lastInnerW = 1;
  let lastFrameH = 0;
  let firstVisibleRow = 0;
  let visibleRows = 0;
  const page: Component = {
    invalidate() {},
    render: (w) => {
      lastInnerW = w;
      const viewport = pageViewport(state, w, Math.max(1, lastFrameH - 3));
      firstVisibleRow = viewport.firstRow;
      visibleRows = viewport.visibleRows;
      return viewport.lines;
    },
    handleMouse: (e: TuiMouseEvent): TuiMouseEventResult | undefined => {
      if (state.mode !== "browse") return undefined;
      if (e.type === "press" && e.button === "left") return { handled: true };
      if (e.type !== "click") return undefined;
      if (lastFrameH >= 4 && e.y === lastFrameH - 3) { // the pinned action row, in child-local coordinates
        for (const hit of actionHits(state, lastInnerW)) if (e.x >= hit.start && e.x <= hit.end) return fireButton(hit.event), { handled: true };
      }
      if (state.page === "providers" && state.region !== "menu") {
        if (e.y >= 1 && e.y <= visibleRows) dispatch({ type: "rowSet", row: firstVisibleRow + e.y - 1 });
        return { handled: true };
      }
      if (e.y >= 1) dispatch({ type: "rowSet", row: e.y - 1 });
      return { handled: true };
    },
  };
  const modalBox: Component = {
    invalidate() {},
    render: (w) => state.modal ? modalLines(state.modal, w) : [""],
  };
  const MENU_W = 22; // the global key row centers on the content column behind it
  const statusLine = new Line();
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  let lastNotice = "";

  function render(): void {
    if (closed) return;
    const rows = process.stdout.rows || 24; // winsize race can report 0/undefined at startup
    const height = Math.max(8, rows - 3);  // strip + body + single bottom row; keep constant or borders jump
    const left = new Framed(menu, () => msg(state.lang, "menuTitle"));
    left.setH(height);
    const right = new Framed(page, () => contentTitle(state));
    right.setH(height);
    right.setFooter(w => actionLine(state, w));
    lastFrameH = height;
    const stripBox = new Box(1, 0);
    stripBox.addChild(strip);
    tui.setLayoutRoot(new VStack([
      { component: stripBox, basis: 1 },
      { component: new HStack([{ component: left, basis: MENU_W, shrink: 0 }, { component: right, basis: 0, grow: 1 }]), basis: height, grow: 0 },
      { component: statusLine, basis: 1 },
    ]));
    // one bottom row: notices show briefly over the global key hints, then fall back
    const footer = state.svcBusy === "installTunnel" && state.usegptOperation ? `[Esc] ${state.usegptOperation}` : state.status;
    statusLine.set(footer ? " " + (state.statusWarn ? FG(33, footer) : footer) : keyBar(state, process.stdout.columns || 80, MENU_W));
    if (state.status !== lastNotice) {
      lastNotice = state.status;
      if (noticeTimer) clearTimeout(noticeTimer);
      if (state.status) {
        noticeTimer = setTimeout(() => { if (!closed) dispatch({ type: "statusClear" }); }, 6000);
        noticeTimer.unref?.();
      }
    }
    tui.requestRender(true);
  }

  function syncModal(): void {
    if (state.modal && !modal) {
      modal = tui.showOverlay(new Framed(modalBox, () => state.modal?.title ?? ""), { width: "62%", anchor: "center" });
    } else if (!state.modal && modal) {
      modal.hide();
      modal = undefined;
    }
  }

  function dispatch(event: Event): void {
    if (closed) return;
    const result = reduce(state, event);
    state = result.state;
    for (const effect of result.effects) {
      if (effect.type === "exit") close();
      else if (effect.type === "testRun") launch(runTest(effect));
      else if (effect.type === "service") launch(runService(effect.action));
      else if (effect.type === "formCurrent") launch(loadCurrent(effect.provider, effect.reference));
      else launch(applyOp(effect.op));
    }
    if (closed) return;
    render();
    syncModal();
    tui.requestRender(true);
  }

  function close(): void {
    if (closed) return;
    closed = true;
    if (noticeTimer) clearTimeout(noticeTimer);
    testAbort?.abort();
    serviceAbort?.abort();
    options.signal?.removeEventListener("abort", close);
    tui.stop(); // restores alt-screen, cursor, mouse, bracketed paste on every path
    exitResolve?.();
  }
  options.signal?.addEventListener("abort", close);

  async function refresh(): Promise<void> {
    if (closed) return;
    const [snapshot, connections] = await Promise.allSettled([getSetupSnapshot(options.paths, options.environment), getConnections(options.paths, options.environment)]);
    dispatch({ type: "data", snapshot: snapshot.status === "fulfilled" ? snapshot.value : { providers: [], providerOrder: [] } });
    if (connections.status === "fulfilled") {
      const conn = connections.value;
      dispatch({ type: "connData", weknora: conn.weknora, nitter: conn.nitter, usegpt: conn.usegpt, errors: conn.errors });
    } else dispatch({ type: "connData", weknora: null, nitter: null, usegpt: null, errors: ["weknora", "nitter", "usegpt"] });
    if (snapshot.status === "rejected") dispatch({ type: "loadError", text: msg(state.lang, "dataError") });
  }

  async function applyOp(op: Op): Promise<void> {
    if (ioBusy) return;
    ioBusy = true;
    if (op.kind === "addKey" || op.kind === "replaceKey") dispatch({ type: "notice", text: msg(state.lang, "formBusy") });
    const result = await runOp(options.paths, options.environment, op);
    ioBusy = false;
    if (!result.ok) {
      const known = setupSafeError(state.lang, `Setup: ${result.reason}`);
      return void dispatch({ type: "notice", text: known ?? msg(state.lang, "opFailed", { reason: result.reason }), warn: true });
    }
    await refresh();
    dispatch({ type: "opDone", kind: op.kind });
    switch (op.kind) {
      case "addKey": dispatch({ type: "formDone" }); dispatch({ type: "notice", text: msg(state.lang, "opAdded", { ref: result.detail ?? "" }) }); break;
      case "replaceKey": dispatch({ type: "formDone" }); dispatch({ type: "notice", text: msg(state.lang, "opReplaced", { ref: op.reference }) }); break;
      case "removeKey": dispatch({ type: "notice", text: msg(state.lang, "opRemoved", { ref: op.reference }) }); break;
      case "toggleKey": dispatch({ type: "notice", text: msg(state.lang, op.enabled ? "opKeyOn" : "opKeyOff", { ref: op.reference }) }); break;
      case "toggleProvider": {
        const label = currentProvider(state)?.id ?? op.provider;
        dispatch({ type: "notice", text: msg(state.lang, op.enabled ? "opProviderOn" : "opProviderOff", { name: label }) });
        break;
      }
      case "saveOrder": dispatch({ type: "notice", text: msg(state.lang, "opOrderSaved") }); break;
      case "addInstance": dispatch({ type: "notice", text: msg(state.lang, "instAdded") }); break;
      case "editInstance": dispatch({ type: "notice", text: msg(state.lang, "instUpdated") }); break;
      case "removeInstance": dispatch({ type: "notice", text: msg(state.lang, "instRemoved") }); break;
      case "wekSave":
        if (op.field === "key" || (op.field === "url" && op.secret === undefined)) dispatch({ type: "formDone" });
        dispatch({ type: "notice", text: msg(state.lang, "wekSaved") });
        break;
      case "nitterSave":
        if (op.field === "key" || (op.field === "url" && op.secret === undefined)) dispatch({ type: "formDone" });
        dispatch({ type: "notice", text: msg(state.lang, "nitterSaved") });
        break;
      case "nitterKeyRemove": dispatch({ type: "notice", text: msg(state.lang, "connectionKeyRemoved") }); break;
      case "nitterRemove": dispatch({ type: "notice", text: msg(state.lang, "nitterRemoved") }); break;
      case "wekKeyRemove": dispatch({ type: "notice", text: msg(state.lang, "connectionKeyRemoved") }); break;
      case "wekRemove": dispatch({ type: "notice", text: msg(state.lang, "wekRemoved") }); break;
      case "remoteLibrary": {
        if (result.clipboardConfig) terminal.write(`\x1b]52;c;${Buffer.from(result.clipboardConfig).toString("base64")}\x07`);
        dispatch({ type: "notice", text: msg(state.lang, result.clipboardConfig ? "remoteCopied" : op.action === "verify" ? "remoteVerified" : "remoteSaved") });
        break;
      }
      case "usegptSave": dispatch({ type: "notice", text: msg(state.lang, "usegptConfigSaved") }); break;
      case "usegptKey":
        dispatch({ type: "formDone" });
        dispatch({ type: "notice", text: msg(state.lang, "usegptKeySaved") });
        break;
      case "usegptKeyRemove": dispatch({ type: "notice", text: msg(state.lang, "usegptKeyRemoved") }); break;
      case "usegptUnlink": dispatch({ type: "notice", text: msg(state.lang, "usegptUnlinked") }); break;
      case "setLanguage":
        options.onLanguageChange?.(op.lang);
        dispatch({ type: "language", lang: op.lang });
        dispatch({ type: "notice", text: msg(state.lang, "opLangSaved") });
        break;
    }
  }

  /** Connection service actions run outside the op lane: busy fence + notice + refresh. */
  async function runService(action: Extract<Effect, { type: "service" }>["action"]): Promise<void> {
    if (ioBusy || closed) return;
    const ac = new AbortController();
    serviceAbort = ac;
    ioBusy = true;
    const installingTunnel = action === "usegptTunnelInstallStart";
    let preparingClient = installingTunnel;
    dispatch({ type: "serviceBusy", on: true, installingTunnel });
    const connection = action === "wekVerify" ? "weknora" : action === "nitterVerify" ? "nitter" : undefined;
    if (connection) dispatch({ type: "connectionVerifyStart", connection });
    let detail = "";
    try {
      if (action === "wekVerify") {
        const envelope = await executeWeknoraVerify({ protocolVersion: 1, capability: "weknora.connection.verify", input: { confirmed: true, timeoutMs: 5000 } }, options.paths, options.environment, ac.signal);
        ac.signal.throwIfAborted();
        detail = envelope.ok ? `2xx/${envelope.data.status}` : `${envelope.error.kind}${envelope.error.status ? `/${envelope.error.status}` : ""}`;
        dispatch({ type: "connectionVerifyResult", connection: "weknora", result: { status: envelope.ok ? "success" : "failure", detail, checkedAt: Date.now() } });
      } else if (action === "nitterVerify") {
        const result = await verifyNitter(options.paths, options.environment, 5000, ac.signal);
        ac.signal.throwIfAborted();
        dispatch({ type: "connectionVerifyResult", connection: "nitter", result: { status: result.ok ? "success" : "failure", detail: result.detail, checkedAt: Date.now() } });
      } else if (action === "usegptDiagnose") {
        const d = await diagnoseUseGptConnection(options.environment, ac.signal);
        ac.signal.throwIfAborted();
        detail = d.issues.length ? d.issues.join(", ") : "clean";
        const issueKeys: Record<string, string> = {
          poll_unknown: "pollUnknown", poll_failing: "pollFailing", poll_unconfirmed: "pollUnconfirmed",
          configuration_incomplete: "usegptIssueConfig", configuration_unreadable: "usegptIssueConfigFile",
          hub_stopped: "usegptIssueHub", hub_unavailable: "usegptIssueHubUnavailable", tunnel_stopped: "usegptIssueTunnel",
        };
        const lines = d.issues.map(issue => msg(state.lang, issueKeys[issue] ?? "svcDiag", { issues: issue, count: d.polling?.consecutiveFailures ?? 0 }));
        if (d.polling?.status === "contacted") lines.push(msg(state.lang, "pollContacted"));
        if (d.polling?.lastSuccess) lines.push(msg(state.lang, "pollLastSuccess", { time: new Date(d.polling.lastSuccess).toLocaleString(state.lang) }));
        dispatch({ type: "usegptDiagnosis", issues: lines });
      } else {
        if (installingTunnel) {
          const started = Date.now();
          let phase = msg(state.lang, "tunnelConnecting");
          const show = () => {
            if (!ac.signal.aborted) dispatch({ type: "usegptOperation", text: `${phase} / ${Math.floor((Date.now() - started) / 1000)}s` });
          };
          show();
          const clock = setInterval(show, 1000);
          try {
            await installTunnelClient(options.environment, true, ac.signal, progress => {
              phase = progress.stage === "downloading" ? msg(state.lang, "tunnelDownloading", { size: tunnelDownloadSize(progress) })
                : msg(state.lang, { connecting: "tunnelConnecting", verifying: "tunnelVerifying", installing: "tunnelInstalling" }[progress.stage]);
              show();
            });
            ac.signal.throwIfAborted();
          } finally { clearInterval(clock); }
          preparingClient = false;
          dispatch({ type: "usegptOperation", text: msg(state.lang, "tunnelStarting") });
        }
        const service = action === "usegptHubStart" || action === "usegptHubStop" ? "daemon" : "tunnel";
        const starting = action.endsWith("Start");
        const d = await (starting ? startUseGptService : stopUseGptService)(service, options.environment, ac.signal);
        ac.signal.throwIfAborted();
        const running = service === "daemon" ? d.daemonRunning : d.tunnelRunning;
        const good = running === starting;
        detail = `${service === "daemon" ? "Artifact Hub" : "Tunnel"}: ${msg(state.lang, running ? "svcRunning" : "svcStopped")}`;
        dispatch({ type: "usegptOperation", text: detail + (good ? "" : " / " + msg(state.lang, starting ? "svcStartBad" : "svcStopBad")) });
      }
    } catch (error) {
      if (connection) {
        dispatch({ type: "connectionVerifyResult", connection, result: { status: ac.signal.aborted ? "cancelled" : "failure", detail: ac.signal.aborted ? "cancelled" : "unknown", checkedAt: Date.now() } });
      } else if (ac.signal.aborted || error instanceof UseGptServiceInterrupted) {
        const mutation = action !== "usegptDiagnose";
        dispatch({ type: "usegptOperation", text: msg(state.lang, preparingClient ? "tunnelInstallCancelled" : mutation ? "serviceInterrupted" : "serviceCancelled") });
      } else if (error instanceof TunnelClientError) {
        dispatch({ type: "usegptOperation", text: `${error.code}: ${error.message}` });
      } else {
        const message = error instanceof Error ? error.message : "unexpected error";
        const reason = message.startsWith("Setup:") ? message.slice(6).trim() : "(details suppressed)";
        dispatch({ type: "usegptOperation", text: msg(state.lang, action.endsWith("Stop") ? "stopBad" : "startBad", { reason }) });
      }
    } finally {
      try { await refresh(); }
      finally {
        serviceAbort = undefined;
        ioBusy = false;
        dispatch({ type: "serviceBusy", on: false });
      }
    }
  }

  function toDiag(row: SetupKeyTestResult, provider: string): DiagEntry {
    const status = row.status === "success" ? "stSuccess" : row.status === "failure" ? "stFailure"
      : row.status === "skipped" ? "stSkipped" : row.status === "cancelled" ? "stCancelled" : "stNotTested";
    const out = msg(state.lang, status) + (row.errorKind ? " / " + msg(state.lang, REASON_KEYS[row.errorKind]!) : "");
    return { provider, when: stamp(), ref: row.reference, out, dur: row.durationMs ?? 0 };
  }

  async function runTest(effect: Extract<Effect, { type: "testRun" }>): Promise<void> {
    if (state.testing || testAbort) return; // single runner; controller also fences testIntent
    const ac = new AbortController();
    testAbort = ac;
    try {
      const config = await loadConfig(options.paths.config);
      const environment = await loadCredentialEnvironment(options.paths.credentials, options.environment);
      if (effect.mode === "allKeys") {
        const entry = config.providers[effect.provider];
        if (!entry?.enabled || effect.references.some(r => !(entry.keyRefs as string[]).includes(r))) {
          dispatch({ type: "notice", text: msg(state.lang, "configChanged"), warn: true });
          return;
        }
        dispatch({ type: "testBegin", provider: effect.provider, mode: "allKeys", total: effect.references.length });
        const report = await testSetupKeys({
          config: { ...config, providers: { ...config.providers, [effect.provider]: { ...entry, keyRefs: effect.references } } },
          provider: effect.provider as "exa" | "tavily" | "firecrawl",
          environment, providers: registry, signal: ac.signal, recordStatePath: options.paths.state,
          onStart: (reference, index, total) => dispatch({ type: "testProgress", completed: index - 1, total, current: reference }),
          onResult: (row, completed, total) => {
            dispatch({ type: "testResult", provider: effect.provider, entry: toDiag(row, effect.provider) });
            dispatch({ type: "testProgress", completed, total, current: null });
          },
        });
        for (const row of report.results) dispatch({ type: "testResult", provider: effect.provider, entry: toDiag(row, effect.provider) }); // cache tail/not-tested rows too
        const passed = report.results.filter(r => r.status === "success").length;
        dispatch({ type: "testEnd", cancelled: report.cancelled });
        dispatch({ type: "notice", text: msg(state.lang, "testPassed", {
          passed, total: report.results.length, stopped: report.cancelled ? msg(state.lang, "stoppedSuffix") : "",
        }), warn: report.cancelled || passed < report.results.length });
      } else {
        dispatch({ type: "testBegin", provider: effect.provider, mode: "pool", total: 1 });
        const startedAt = Date.now();
        const result = await executeWebSearch(resolveWebSearchInput({ query: "Agent Skills documentation", provider: effect.provider, maxResults: 1, timeoutMs: 5_000 }), {
          config, statePath: options.paths.state, providers: registry, environment, signal: ac.signal,
        });
        const kind = result.ok ? "stSuccess" : "stFailure";
        dispatch({ type: "testResult", provider: effect.provider, entry: {
          when: stamp(), provider: effect.provider, ref: effect.provider, dur: Date.now() - startedAt,
          out: msg(state.lang, kind) + (!result.ok && result.error ? " / " + msg(state.lang, REASON_KEYS[result.error.kind]!) : ""),
        } });
        dispatch({ type: "testEnd", cancelled: ac.signal.aborted });
        dispatch({ type: "notice", text: msg(state.lang, "testPoolSummary", { res: msg(state.lang, kind), n: result.attempts.length })
          + " / " + result.attempts.map(a => `${a.provider} ${a.ok ? msg(state.lang, "stSuccess") : msg(state.lang, REASON_KEYS[(a.errorKind ?? "unknown") as FailureKind]!)}`).join(", "), warn: !result.ok });
      }
    } catch {
      // testSetupKeys/executeWebSearch sanitize their own failures, but display nothing raw from here (ADR 0016)
      dispatch({ type: "testEnd", cancelled: true });
      dispatch({ type: "notice", text: msg(state.lang, "testInfra"), warn: true });
    } finally {
      testAbort = undefined;
      await refresh();
    }
  }

  /** Fetch the stored value of the key being edited; the form shows it masked until Ctrl-R. Missing or changed keys just show no current value. */
  async function loadCurrent(owner: string, reference: string): Promise<void> {
    try {
      const outcome = await loadPreview(options.paths, owner, reference, options.environment);
      if (outcome.kind !== "ok") return;
      const labels: Record<string, string> = {
        local: msg(state.lang, "srcLocalValue"), env: msg(state.lang, "srcEnvValue"), "env-over": msg(state.lang, "srcEnvOver"),
      };
      dispatch({ type: "formCurrent", reference, current: { variable: outcome.variable, sources: outcome.sources.map(s => ({ label: labels[s.label] ?? s.label, value: s.value })) } });
    } catch { /* the form still works without a current value */ }
  }

  function fireButton(event: string): void {
    if (event === "cancelService") { serviceAbort?.abort(); return; }
    if (ioBusy || state.modal || state.testing || state.svcBusy) return;
    switch (event) {
      case "enter": dispatch({ type: "enter" }); break;
      case "formEnter": dispatch({ type: "formEnter" }); break;
      case "formSave": dispatch({ type: "formSave" }); break;
      case "escape": dispatch({ type: "escape" }); break;
      case "keyAdd": dispatch({ type: "keyAdd" }); break;
      case "keyEdit": dispatch({ type: "keyEdit" }); break;
      case "keyRemove": dispatch({ type: "keyRemoveStart" }); break;
      case "keyToggle": dispatch({ type: "keyToggle" }); break;
      case "testIntent": dispatch({ type: "testIntent" }); break;
      case "orderSave": dispatch({ type: "orderSave" }); break;
      case "orderToggle": dispatch({ type: "orderToggle" }); break;
      default: dispatch({ type: "notice", text: msg(state.lang, "pendingP3"), warn: true });
    }
  }

  tui.addInputListener((data) => {
    if (process.env.ARKS_TUI_DEBUG) process.stderr.write(state.mode === "form" && state.form?.typing ? `key:len${data.length}\n` : `key:${JSON.stringify(data)}\n`); // opt-in stdin trace; masked typing is length-only
    if (closed) return { consume: true };
    if (matchesKey(data, "ctrl+c")) { close(); return { consume: true }; }
    // Flag-2 kitty terminals also emit key-release events; the engine's own filter
    // lives on the focused-component path, which this global listener bypasses.
    if (isKeyRelease(data)) return { consume: true };
    const ch = printableChar(data); // CSI-u / modifyOtherKeys printables decode to the plain character

    if (state.modal) {
      if (matchesKey(data, Key.up) || matchesKey(data, Key.left) || matchesKey(data, "shift+tab")) dispatch({ type: "modalMove", delta: -1 });
      else if (matchesKey(data, Key.down) || matchesKey(data, Key.right) || matchesKey(data, "tab")) dispatch({ type: "modalMove", delta: 1 });
      else if (matchesKey(data, Key.enter)) dispatch({ type: "modalPick" });
      else if (matchesKey(data, Key.escape)) dispatch({ type: "escape" });
      else if (ch === "y" && state.modal.kind === "confirm" && state.modal.items[1]?.value === "yes") { state = { ...state, modal: { ...state.modal, cursor: 1 } }; dispatch({ type: "modalPick" }); }
      else if (ch === "n") dispatch({ type: "escape" });
      return { consume: true };
    }

    if (state.mode === "form") {
      const paste = PASTE_RE.exec(data);
      if (matchesKey(data, Key.escape)) dispatch({ type: "escape" });
      else if (matchesKey(data, "ctrl+s")) dispatch({ type: "formSave" });
      else if (matchesKey(data, "ctrl+r")) dispatch({ type: "formReveal" });
      else if (matchesKey(data, Key.enter)) dispatch({ type: "formEnter" });
      else if (matchesKey(data, Key.backspace)) dispatch({ type: "formBackspace" });
      else if (matchesKey(data, Key.delete)) dispatch({ type: "formDelete" });
      else if (matchesKey(data, Key.left)) dispatch({ type: "formMove", direction: "left" });
      else if (matchesKey(data, Key.right)) dispatch({ type: "formMove", direction: "right" });
      else if (matchesKey(data, Key.home)) dispatch({ type: "formMove", direction: "home" });
      else if (matchesKey(data, Key.end)) dispatch({ type: "formMove", direction: "end" });
      else if (paste && state.form?.typing) dispatch({ type: "formType", text: paste[1]! });
      else if (state.form?.typing && ch) dispatch({ type: "formType", text: ch });
      return { consume: true };
    }

    if (serviceAbort && matchesKey(data, Key.escape)) { serviceAbort.abort(); return { consume: true }; }
    if (ioBusy && !state.svcBusy) return { consume: true }; // ordinary file writes own the input lane
    if (state.testing && matchesKey(data, Key.escape)) { testAbort?.abort(); return { consume: true }; } // Esc stops the run, keeps partial rows
    const onConfig = state.region === "content" && state.page === "config";
    const onProviderList = state.region === "content" && state.page === "providers";
    const onConnField = state.region === "content" && connectionRow(state)?.kind === "edit";
    const onKeyList = onProviderList || (state.region === "content" && selectedConnectionKey(state) !== null);
    // Browse keys are page-scoped: arrows move lists and switch context; every action
    // letter acts only on the list it is displayed above. No letter aliases.
    if (ch === "q") dispatch({ type: "quitIntent" });
    else if (ch === "g") dispatch({ type: "goalIntent" });
    else if (matchesKey(data, "tab")) dispatch({ type: "tab", delta: 1 });
    else if (matchesKey(data, "shift+tab")) dispatch({ type: "tab", delta: -1 });
    else if (matchesKey(data, Key.up)) dispatch({ type: "move", delta: -1 });
    else if (matchesKey(data, Key.down)) dispatch({ type: "move", delta: 1 });
    else if (state.region === "top" && matchesKey(data, Key.left)) dispatch({ type: "context", delta: -1 }); // arrows belong to the focused region only
    else if (state.region === "top" && matchesKey(data, Key.right)) dispatch({ type: "context", delta: 1 });
    else if (onConfig && ch === "u") dispatch({ type: "orderMove", delta: -1 });
    else if (onConfig && ch === "d") dispatch({ type: "orderMove", delta: 1 });
    else if (onConfig && ch === " ") dispatch({ type: "orderToggle" });
    else if (onConfig && matchesKey(data, "ctrl+s")) dispatch({ type: "orderSave" });
    else if (matchesKey(data, Key.enter)) dispatch({ type: "enter" });
    else if (matchesKey(data, Key.escape)) dispatch({ type: "escape" });
    else if ((onKeyList || onConnField) && ch === "a") dispatch({ type: "keyAdd" });
    else if ((onKeyList || onConnField) && ch === "e") dispatch({ type: "keyEdit" });
    else if (onKeyList && ch === "d") dispatch({ type: "keyRemoveStart" });
    else if (onProviderList && ch === " ") dispatch({ type: "keyToggle" });
    else if (onProviderList && ch === "t") dispatch({ type: "testIntent" });
    return { consume: true };
  });

  try {
    render();
    tui.start();
    if (options.signal?.aborted) close();
    else launch((async () => {
      await refresh();
      if (!closed && !options.provider && shouldOfferGoals(state)) dispatch({ type: "goalIntent" });
    })());
    await exited;
    await Promise.allSettled([...pending]);
  } finally { close(); }
}
