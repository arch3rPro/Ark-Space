import { describe, expect, it } from "vitest";
import { editForm, graphemes } from "../src/tui/form-input.js";
import { initialState, reduce, type FormState, type State } from "../src/tui/controller.js";
import { formInputLine, modalLines, pageViewport } from "../src/tui/view.js";
import { msg } from "../src/tui/messages.js";
import { visibleWidth } from "../src/tui/port.js";
import { CONTEXT } from "../src/tui/contexts.js";

const form = (over: Partial<FormState> = {}): FormState => ({ provider: "exa", reference: null, draft: "", typing: true, intent: "key", field: "secret", ...over });

it("inserts and deletes at the caret without splitting a grapheme", () => {
  let value = editForm({ draft: "A👩‍💻éZ", caret: 3 }, { type: "formBackspace" }, false);
  expect(value).toEqual({ draft: "A👩‍💻Z", caret: 2 });
  value = editForm(value, { type: "formMove", direction: "left" }, false);
  value = editForm(value, { type: "formDelete" }, false);
  expect(value).toEqual({ draft: "AZ", caret: 1 });
  value = editForm(value, { type: "formType", text: "中文" }, false);
  expect(value).toEqual({ draft: "A中文Z", caret: 3 });
  value = editForm(value, { type: "formMove", direction: "home" }, false);
  expect(editForm(value, { type: "formBackspace" }, false)).toEqual(value);
  value = editForm(value, { type: "formMove", direction: "end" }, false);
  expect(editForm(value, { type: "formDelete" }, false)).toEqual(value);
});

it("preserves path spaces, rejects control characters, and bounds pasted input", () => {
  expect(editForm({ draft: "" }, { type: "formType", text: "/tmp/My Files\n\x1b" }, false).draft).toBe("/tmp/My Files");
  expect(editForm({ draft: "" }, { type: "formType", text: " key with spaces\r\n" }, true).draft).toBe("keywithspaces");
  const bounded = editForm({ draft: "" }, { type: "formType", text: "👩‍💻".repeat(20_000) }, false);
  expect(bounded.draft.length).toBeLessThanOrEqual(16_384);
  expect(graphemes(bounded.draft).every(part => part === "👩‍💻")).toBe(true);
});

it("scrolls long fields to the caret and masks each secret grapheme before layout", () => {
  const secret = form({ draft: "秘密👩‍💻é" });
  expect(formInputLine(secret, 20)).toBe("****|");
  const path = form({ field: "text", draft: "/tmp/very-long-path/My Files", caret: 24 });
  const line = formInputLine(path, 12);
  expect(visibleWidth(line)).toBeLessThanOrEqual(12);
  expect(line).toContain("|");
  expect(line).not.toContain("/tmp");
  expect(formInputLine({ ...path, caret: 0 }, 12)).toBe("|/tmp/very-l");
});

it("keeps committed and read-only drafts unchanged by editing keys", () => {
  const initial: State = { ...initialState("en", ""), mode: "form", form: form({ draft: "original", typing: false }) };
  for (const state of [initial, { ...initial, form: form({ draft: "original", readonly: "external" }) }]) {
    for (const event of [{ type: "formType", text: "x" }, { type: "formDelete" }, { type: "formBackspace" }, { type: "formMove", direction: "home" }] as const) {
      expect(reduce(state, event).state.form).toEqual(state.form);
    }
  }
});

function providerState(keyCount: number, row: number): State {
  const keys = Array.from({ length: keyCount }, (_, i) => ({ reference: `env:KEY_${String(i).padStart(3, "0")}`, keyId: `key-${i}`, source: "local" as const, hasLocal: true, available: true, status: "enabled", ownedResources: 0,
    ...(i === row ? { healthReason: "rate-limit" as const, cooldownRemainingMs: 9000 } : {}),
  }));
  return { ...initialState("en", ""), loading: false, region: "content", row,
    snapshot: { providerOrder: ["exa"], providers: [{ id: "exa", enabled: true, automaticPosition: 1, keys, instances: [] }] } };
}

describe("provider viewport", () => {
  it.each([8, 18, 30])("keeps selection and anomaly evidence visible in a %i-row body", height => {
    for (const row of [0, 12, 24]) {
      const state = providerState(25, row);
      const viewport = pageViewport(state, 54, height);
      const text = viewport.lines.join("\n");
      expect(viewport.lines.length).toBeLessThanOrEqual(height);
      expect(text).toContain(state.snapshot!.providers[0]!.keys[row]!.reference);
      expect(text).toContain("cooldown left");
      expect(text).toContain("search priority");
      // The host translates a click on this visible table row back to the same key.
      const screenRow = 1 + row - viewport.firstRow;
      expect(screenRow).toBeGreaterThanOrEqual(1);
      expect(screenRow).toBeLessThanOrEqual(viewport.visibleRows);
      expect(viewport.firstRow + screenRow - 1).toBe(row);
    }
  });

  it("scrolls keyless instance lists with the same row mapping", () => {
    const state = providerState(0, 24);
    state.context = CONTEXT.searxng;
    state.snapshot!.providers[0] = { id: "searxng", enabled: true, keys: [], instances: Array.from({ length: 25 }, (_, i) => ({ baseUrl: `https://search-${i}.example`, allowRanges: [], status: "configured" })) };
    const viewport = pageViewport(state, 54, 18);
    expect(viewport.lines.join("\n")).toContain("search-24.ex");
    expect(viewport.firstRow).toBeGreaterThan(0);
  });
});

it.each(["en", "zh"] as const)("keeps %s health-impact consent visible in narrow modals", lang => {
  const note = msg(lang, "testScopeNote");
  const lines = modalLines({ kind: "choose", title: "Test", tag: "test-scope", cursor: 0, note, items: [{ value: "cancel", label: "Cancel" }] }, 42);
  expect(lines.every(line => visibleWidth(line) <= 42)).toBe(true);
  const joined = lines.join("").replace(/\s/g, "");
  expect(joined).toContain((lang === "en" ? "Updates checked time and health" : "会更新检测时间与健康状态").replace(/\s/g, ""));
  expect(note).not.toMatch(/never changes rotation or health|不改变轮询与健康状态/);
});
