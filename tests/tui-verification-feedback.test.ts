import { expect, it } from "vitest";
import { CONTEXT } from "../src/tui/contexts.js";
import { initialState, reduce, type ConnectionVerification, type State } from "../src/tui/controller.js";
import { keyBar, pageLines } from "../src/tui/view.js";
import { serviceGuidance } from "../src/tui/guidance.js";
import { msg } from "../src/tui/messages.js";

function configured(): State {
  return { ...initialState("en", "", CONTEXT.nitter), loading: false, snapshot: { providers: [], providerOrder: [] },
    nitter: { baseUrl: "https://fixture.invalid", source: "managed", hasLocal: true, available: true, status: "configured (not tested)", sharedProviders: [], warnings: [] },
    weknora: { baseUrl: "https://kb.fixture.invalid/api/v1", apiKeyRef: "env:ARKSPACE_WEKNORA_API_KEY", allowRanges: [], source: "managed", hasLocal: true, available: true, status: "configured (not tested)", sharedProviders: [], warnings: [] },
  };
}
const success: ConnectionVerification = { status: "success", detail: "tools/200", checkedAt: new Date(2026, 1, 2, 12, 34, 56).getTime() };
const finish = (state: State, result = success) => reduce(state, { type: "connectionVerifyResult", connection: "nitter", result }).state;
const refresh = (state: State, values: Partial<State> = {}) => reduce(state, { type: "connData", weknora: state.weknora, nitter: state.nitter, usegpt: state.usegpt, ...values }).state;

it("shows progress and Esc on the connection page while clearing global notices", () => {
  const busy = reduce(configured(), { type: "serviceBusy", on: true }).state;
  const state = reduce(busy, { type: "connectionVerifyStart", connection: "nitter" }).state;
  expect(state.status).toBe("");
  expect(pageLines(state, 100).join("\n")).toContain("Verifying connection...");
  expect(keyBar(state, 160)).toContain("[Esc]");
});

it.each(["en", "zh"] as const)("%s success updates the action row, status and next step without a global toast", lang => {
  const state = finish({ ...configured(), lang });
  const text = pageLines(state, 120).join("\n");
  const row = text.split("\n").find(line => line.includes(msg(lang, "rowVerify")))!;
  expect(row).toContain("12:34:56");
  expect(row).toContain(msg(lang, "connectionVerifySuccess", { time: "12:34:56" }));
  expect(text).toContain(msg(lang, "connectionVerified"));
  expect(text).toContain(msg(lang, "nextNitterVerified"));
  expect(text).not.toMatch(/未验证连接|不代表已通过联网验证|not probed|tools\/200/);
  expect(state.status).toBe("");
});

it("keeps results through navigation, notice expiry and identical connection refresh", () => {
  let state = finish(configured());
  state = reduce(state, { type: "statusClear" }).state;
  state = reduce(state, { type: "pageSet", page: "knowledge" }).state;
  state = refresh(state);
  state = reduce(state, { type: "pageSet", page: "social" }).state;
  expect(state.connectionVerifications?.nitter).toEqual(success);
  expect(pageLines(state, 100).join("\n")).toContain("Connection verified");
});

it("clears evidence after address/source changes, removal or connection write", () => {
  const state = finish(configured());
  for (const nitter of [null, { ...state.nitter!, baseUrl: "https://other.fixture.invalid" }, { ...state.nitter!, source: "environment" as const }]) {
    expect(refresh(state, { nitter }).connectionVerifications?.nitter).toBeUndefined();
  }
  for (const kind of ["nitterSave", "nitterKeyRemove", "nitterRemove"] as const) {
    const changed = reduce(state, { type: "opDone", kind }).state;
    expect(changed.connectionVerifications?.nitter).toBeUndefined();
    expect(serviceGuidance(changed)?.next).toBe("nextConnectionReady");
  }
  expect(reduce(state, { type: "opDone", kind: "addKey" }).state.connectionVerifications?.nitter).toEqual(success);
});

it("replaces old success with a useful page-local failure or cancellation", () => {
  const failed = finish(finish(configured()), { status: "failure", detail: "tools/401", checkedAt: Date.now() });
  const text = pageLines(failed, 100).join("\n");
  expect(text).toContain("Verification failed: auth");
  expect(text).toContain("HTTP 401");
  expect(text).not.toContain("Connection verified");
  expect(failed.status).toBe("");
  const cancelled = finish(failed, { status: "cancelled", checkedAt: Date.now() });
  expect(pageLines(cancelled, 100).join("\n")).toContain("Operation cancelled.");
  expect(pageLines(cancelled, 100).join("\n")).not.toContain("Connection verified");
});

it("uses the same feedback behavior on WeKnora without changing the other connection", () => {
  const state = reduce(finish(configured()), { type: "connectionVerifyResult", connection: "weknora", result: success }).state;
  const knowledge = reduce(state, { type: "pageSet", page: "knowledge" }).state;
  expect(pageLines(knowledge, 100).join("\n")).toContain("Connection verified");
  expect(serviceGuidance(knowledge)?.next).toBe("nextWeknoraVerified");
  const changed = reduce(knowledge, { type: "opDone", kind: "wekSave" }).state;
  expect(changed.connectionVerifications?.weknora).toBeUndefined();
  expect(changed.connectionVerifications?.nitter).toEqual(success);
});

it("uses direct instructions and describes what Nitter verification does", () => {
  expect(msg("zh", "nextConnectionReady")).toBe("配置已保存，选择“验证连接”检查服务。");
  expect(msg("zh", "nitterVerifyConsent")).toContain("检查服务和令牌，不执行搜索");
  expect(msg("zh", "nitterVerifyConsent")).not.toMatch(/不由.*保证|责任|风险/);
});
