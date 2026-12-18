import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveArkSpacePaths } from "../src/config/paths.js";
import { addEnvironmentKey, initializeConfig, loadConfig } from "../src/config/store.js";
import { loadCredentialStore, storeCredential } from "../src/config/credentials.js";
import { getSetupSnapshot, saveWeknoraConnection } from "../src/config/manage.js";
import { runOp } from "../src/tui/commands.js";
import { loadPreview } from "../src/tui/data.js";
import { initialState, reduce, type State } from "../src/tui/controller.js";
import { actionDefs } from "../src/tui/view.js";

const homes: string[] = [];
afterEach(async () => { await Promise.all(homes.splice(0).map(h => rm(h, { recursive: true, force: true }))); });
async function fixture() {
  const home = await mkdtemp(join(tmpdir(), "arks-tui-connections-")); homes.push(home);
  const paths = resolveArkSpacePaths({ ARKSPACE_HOME: home });
  await initializeConfig(paths.config);
  return paths;
}
async function state(context: number): Promise<State> {
  const paths = await fixture();
  return { ...initialState("en", "", context), loading: false, snapshot: await getSetupSnapshot(paths, {}), row: 1 };
}

it.each(["CONTROL_PLANE_API_KEY", "ARKSPACE_USEGPT_TOKEN"])("protects archived %s when a provider shares the credential", async variable => {
  const paths = await fixture();
  const config = await loadConfig(paths.config);
  config.connections = { usegpt: { apiKeyRef: "env:CONTROL_PLANE_API_KEY", tokenRef: "env:ARKSPACE_USEGPT_TOKEN" } };
  await writeFile(paths.config, JSON.stringify(config));
  await storeCredential(paths.credentials, variable, "fixture-local-secret");
  await addEnvironmentKey(paths.config, "exa", variable);
  const reference = `env:${variable}`;
  expect((await runOp(paths, {}, { kind: "replaceKey", provider: "exa", reference, secret: "fixture-other-secret" })).ok).toBe(false);
  expect((await runOp(paths, {}, { kind: "removeKey", provider: "exa", reference })).ok).toBe(true);
  expect((await loadCredentialStore(paths.credentials)).values[variable]).toBe("fixture-local-secret");
});

it("WeKnora key rows expose real edit/remove actions without pool/toggle fiction", async () => {
  const s = await state(4);
  s.weknora = { baseUrl: "https://kb.example/api/v1", apiKeyRef: "env:ARKSPACE_WEKNORA_API_KEY", allowRanges: [], source: "managed", available: true, hasLocal: true, status: "configured (not tested)", sharedProviders: [], warnings: [] };
  const defs = actionDefs(s);
  expect(defs.map(d => d.key)).toEqual(["e", "d"]);
  expect(reduce(s, { type: "keyRemoveStart" }).state.modal?.cursor).toBe(0);
  expect(reduce(s, { type: "keyEdit" }).state.form?.field).toBe("secret");
  const adding = reduce(s, { type: "keyAdd" });
  expect(adding.state.mode).toBe("browse"); // a singleton cannot append another key
  expect(adding.effects).toEqual([]);
});

it("connection previews reuse masked multi-source preview data and never write", async () => {
  const paths = await fixture();
  await saveWeknoraConnection(paths, { baseUrl: "https://kb.example/api/v1" }, "fixture-weknora-secret", {}, {});
  const before = await readFile(paths.credentials, "utf8");
  expect(await loadPreview(paths, "weknora", "env:ARKSPACE_WEKNORA_API_KEY", { ARKSPACE_WEKNORA_API_KEY: "fixture-environment-secret" })).toEqual({ kind: "ok", variable: "ARKSPACE_WEKNORA_API_KEY", sources: [{ label: "local", value: "fixture-weknora-secret" }, { label: "env-over", value: "fixture-environment-secret" }] });
  expect(await loadPreview(paths, "weknora", "env:ARKSPACE_WEKNORA_API_KEY", {})).toMatchObject({ kind: "ok", variable: "ARKSPACE_WEKNORA_API_KEY" });
  expect(await loadPreview(paths, "weknora", "env:WEKNORA_API_KEY", { WEKNORA_BASE_URL: "https://external.example/api/v1", WEKNORA_API_KEY: "fixture-external-secret" })).toMatchObject({ kind: "ok", variable: "WEKNORA_API_KEY" });
  expect(await loadPreview(paths, "weknora", "env:ARKSPACE_WEKNORA_API_KEY", { ARKSPACE_WEKNORA_API_KEY: "" })).toEqual({ kind: "invalid-env" });
  expect(await readFile(paths.credentials, "utf8")).toBe(before);
});

it("WeKnora key removal retains settings, guards sharing, and can be added again", async () => {
  const paths = await fixture();
  await saveWeknoraConnection(paths, { baseUrl: "https://kb.example/api/v1" }, "fixture-weknora-secret", {}, {});
  const before = await readFile(paths.config, "utf8");
  expect(await runOp(paths, {}, { kind: "wekKeyRemove" })).toEqual({ ok: true });
  expect(await readFile(paths.config, "utf8")).toBe(before);
  expect((await loadCredentialStore(paths.credentials)).values.ARKSPACE_WEKNORA_API_KEY).toBeUndefined();
  expect(await runOp(paths, {}, { kind: "wekSave", field: "key", value: "fixture-new-secret", reuseSavedKey: false })).toEqual({ ok: true });
  await addEnvironmentKey(paths.config, "exa", "ARKSPACE_WEKNORA_API_KEY");
  expect((await runOp(paths, {}, { kind: "wekKeyRemove" })).ok).toBe(false);
  expect((await loadCredentialStore(paths.credentials)).values.ARKSPACE_WEKNORA_API_KEY).toBe("fixture-new-secret");
});

it("connection field rows follow the a/e contract: a adds an empty field, e edits a set one, action rows keep Enter", async () => {
  const { initialState, reduce, connectionRow } = await import("../src/tui/controller.js");
  const base = { ...initialState("en", "", 6), snapshot: { providers: [], providerOrder: [] }, loading: false };
  const nitter = (baseUrl: string, hasLocal: boolean) => ({ baseUrl, source: "managed", available: hasLocal, hasLocal, status: "configured (not tested)", sharedProviders: [], warnings: [] }) as never;
  const empty = { ...base, region: "content" as const };
  expect(connectionRow(empty)).toEqual({ kind: "edit", filled: false });
  expect(reduce(empty, { type: "keyAdd" }).state.form?.intent).toBe("nitterUrl");
  const set = { ...empty, nitter: nitter("http://n.example", true) };
  expect(connectionRow(set)).toEqual({ kind: "edit", filled: true });
  expect(reduce(set, { type: "keyAdd" }).state.form).toBeNull();
  expect(reduce(set, { type: "keyEdit" }).state.form?.intent).toBe("nitterUrl");
  const verify = { ...set, row: 2 };
  expect(connectionRow(verify)).toEqual({ kind: "action" });
  expect(reduce(verify, { type: "keyAdd" }).state.form).toBeNull();
});

it("saving an address or a key alone never chains into the other field and writes immediately", async () => {
  const { initialState, reduce } = await import("../src/tui/controller.js");
  const form = (intent: "nitterUrl" | "nitterKey" | "wekUrl" | "wekKey", draft: string, provider: "nitter" | "weknora") =>
    ({ ...initialState("en", "", provider === "nitter" ? 6 : 4), snapshot: { providers: [], providerOrder: [] }, loading: false, mode: "form" as const,
      form: { provider, reference: null, draft, typing: false, intent, field: intent.endsWith("Key") ? "secret" as const : "url" as const } });
  for (const [urlIntent, keyIntent, provider, kind, url] of [
    ["nitterUrl", "nitterKey", "nitter", "nitterSave", "http://n.example"],
    ["wekUrl", "wekKey", "weknora", "wekSave", "https://kb.example/api/v1"],
  ] as const) {
    const saveUrl = reduce(form(urlIntent, url, provider), { type: "formSave" });
    expect(saveUrl.state.form).toBeNull();
    expect(saveUrl.effects).toEqual([{ type: "op", op: { kind, field: "url", value: url, reuseSavedKey: false } }]);
    const saveKey = reduce(form(keyIntent, "secret-value", provider), { type: "formSave" });
    expect(saveKey.state.form).toBeNull();
    expect(saveKey.effects).toEqual([{ type: "op", op: { kind, field: "key", value: "secret-value", reuseSavedKey: false } }]);
  }
});

it("Esc closes an unchanged edit form at once and only asks before discarding real changes", async () => {
  const { initialState, reduce } = await import("../src/tui/controller.js");
  const nitter = { baseUrl: "http://n.example", hasLocal: true, available: true, sharedProviders: [], warnings: [], source: "managed", status: "ok" };
  const open = { ...initialState("en", "", 6), snapshot: { providers: [], providerOrder: [] }, loading: false, region: "content" as const, nitter } as never;
  const edit = reduce(open, { type: "keyEdit" }).state;
  expect(edit.mode).toBe("form");
  // the address form opens empty and already typing; the old address is context, not a prefilled draft
  expect(edit.form).toMatchObject({ draft: "", typing: true, previous: "http://n.example" });
  expect(reduce(edit, { type: "escape" }).state.mode).toBe("browse");
  const typed = reduce(edit, { type: "formType", text: "x" }).state;
  expect(reduce(typed, { type: "escape" }).state.modal?.tag).toBe("form-discard");
  // typing then deleting back to empty is untouched again
  expect(reduce(reduce(typed, { type: "formBackspace" }).state, { type: "escape" }).state.mode).toBe("browse");
});

describe("connection address and text forms", () => {
  const strip = (text: string) => text.replace(/\x1b\[[0-9;]*m/g, "");
  const wek = { baseUrl: "https://kb.example/api/v1", apiKeyRef: "env:ARKSPACE_WEKNORA_API_KEY", allowRanges: [], source: "managed", available: true, hasLocal: true, status: "ok", sharedProviders: [], warnings: [], defaultKnowledgeBaseId: "kb1" };
  const base = async (context: number, row: number, extra: object) => {
    const { initialState } = await import("../src/tui/controller.js");
    return { ...initialState("en", "", context), snapshot: { providers: [], providerOrder: [] }, loading: false, region: "content" as const, row, ...extra } as never;
  };

  it("opens typing with an empty draft and shows the old value above the new one, aligned", async () => {
    const { reduce } = await import("../src/tui/controller.js");
    const { pageLines } = await import("../src/tui/view.js");
    const cases: [number, number, object, string, string][] = [
      [4, 0, { weknora: wek }, "https://kb.example/api/v1", "new endpoint"], [4, 2, { weknora: wek }, "kb1", "new value"],
    ];
    for (const [context, row, extra, old, label] of cases) {
      const form = reduce(await base(context, row, extra), { type: "keyEdit" }).state;
      expect(form.form).toMatchObject({ draft: "", typing: true, previous: old });
      const lines = pageLines(form, 100).map(strip);
      const cur = lines.find(l => l.includes(old))!, next = lines.find(l => l.includes(label))!;
      expect(cur.indexOf(old)).toBe(next.indexOf("|"));
      expect(lines.join("\n")).not.toMatch(/\d+ characters/); // no length line for plain values
    }
  });

  it("an empty save is refused for addresses, while the default knowledge base keeps its documented 'empty clears'", async () => {
    const { reduce } = await import("../src/tui/controller.js");
    const wekUrl = reduce(await base(4, 0, { weknora: wek }), { type: "keyEdit" }).state;
    expect(reduce(wekUrl, { type: "formSave" }).effects).toEqual([]);
    const kb = reduce(await base(4, 2, { weknora: wek }), { type: "keyEdit" }).state;
    expect(reduce(kb, { type: "formSave" }).effects[0]).toMatchObject({ op: { kind: "wekSave", field: "kb", value: "" } });
  });

  it("uses one name per concept: endpoint and token labels match their rows", async () => {
    const { reduce } = await import("../src/tui/controller.js");
    const { pageLines } = await import("../src/tui/view.js");
    const nitter = { ...wek, defaultKnowledgeBaseId: undefined };
    const token = reduce(await base(6, 1, { nitter }), { type: "keyEdit" }).state;
    expect(pageLines(token, 100).map(strip).join("\n")).toContain("new token");
    const empty = reduce(await base(6, 1, { nitter: { ...nitter, hasLocal: false } }), { type: "keyEdit" }).state;
    expect(pageLines(empty, 100).map(strip).join("\n")).toContain("API token");
    const add = reduce(await base(6, 0, { nitter: null }), { type: "keyEdit" }).state;
    expect(pageLines(add, 100).map(strip).join("\n")).toContain("API endpoint");
  });

  it("an environment-managed connection advertises no dead e/Enter on its non-key rows", async () => {
    const { actionDefs } = await import("../src/tui/view.js");
    const external = { ...wek, source: "environment", hasLocal: false };
    for (const row of [0, 2, 3, 4]) expect(actionDefs(await base(4, row, { weknora: external }))).toEqual([]);
    expect(actionDefs(await base(4, 1, { weknora: external })).map(d => d.key)).toEqual(["e"]); // the key row still opens read-only
    expect(actionDefs(await base(4, 0, { weknora: wek })).map(d => d.key)).toEqual(["e"]);
  });
});
