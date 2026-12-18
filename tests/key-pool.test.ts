import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { rm } from "node:fs/promises";

import { defaultConfig } from "../src/config/schema.js";
import { keyIdFor, readPublicState, recordKeyResult, resolveOwnedCredential, selectCredential } from "../src/key-pool/key-pool.js";

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("key pool", () => {
  it("records when a key was last checked, on success and failure, and tolerates states without it", async () => {
    const statePath = await temporaryStatePath();
    const config = defaultConfig().providers.exa!;
    config.keyRefs = ["env:EXA_API_KEY"];
    const lease = await selectCredential(statePath, "exa", config, { EXA_API_KEY: "secret-one" });
    expect((await readPublicState(statePath)).providers.exa?.keys[lease.keyId]?.lastCheckedAt).toBeUndefined();
    await recordKeyResult(statePath, "exa", lease.keyId, config, { ok: true }, 1_000);
    expect((await readPublicState(statePath)).providers.exa?.keys[lease.keyId]?.lastCheckedAt).toBe(1_000);
    await recordKeyResult(statePath, "exa", lease.keyId, config, { ok: false, kind: "rate-limit" }, 2_000);
    const failed = (await readPublicState(statePath)).providers.exa?.keys[lease.keyId];
    expect([failed?.status, failed?.lastCheckedAt]).toEqual(["cooldown", 2_000]);
  });

  it("keeps a manually disabled key disabled but still records that it was checked", async () => {
    const statePath = await temporaryStatePath();
    const config = defaultConfig().providers.exa!;
    config.keyRefs = ["env:EXA_API_KEY"];
    const lease = await selectCredential(statePath, "exa", config, { EXA_API_KEY: "secret-one" });
    const state = await readPublicState(statePath);
    state.providers.exa!.keys[lease.keyId] = { status: "disabled", consecutiveFailures: 0, lastFailure: "operator-disabled" };
    await writeFile(statePath, JSON.stringify(state));
    await recordKeyResult(statePath, "exa", lease.keyId, config, { ok: true }, 5_000);
    await recordKeyResult(statePath, "exa", lease.keyId, config, { ok: false, kind: "auth" }, 6_000);
    const key = (await readPublicState(statePath)).providers.exa?.keys[lease.keyId];
    expect([key?.status, key?.lastFailure, key?.lastCheckedAt]).toEqual(["disabled", "operator-disabled", 6_000]);
  });

  it.each(["rate-limit", "quota", "auth", "operator-disabled"] as const)(
    "keeps a newer %s restriction in both completion orders", async kind => {
      const config = defaultConfig().providers.exa!;
      const environment = { EXA_API_KEY: "synthetic-one" };
      for (const successFirst of [true, false]) {
        const path = await temporaryStatePath();
        const first = await selectCredential(path, "exa", config, environment, 100);
        const second = await selectCredential(path, "exa", config, environment, 101);
        const success = () => recordKeyResult(path, "exa", first.keyId, config, { ok: true }, 103);
        if (successFirst) await success();
        if (kind === "operator-disabled") {
          const state = await readPublicState(path);
          state.providers.exa!.keys[second.keyId] = { status: "disabled", lastFailure: kind, consecutiveFailures: 0 };
          await writeFile(path, JSON.stringify(state));
        } else {
          await recordKeyResult(path, "exa", second.keyId, config, { ok: false, kind, retryAfterMs: 30_000 }, 103);
        }
        if (!successFirst) await success();
        const key = (await readPublicState(path)).providers.exa!.keys[first.keyId]!;
        const third = await selectCredential(path, "exa", config, environment, 104).then(() => "selected", () => "blocked");
        expect({ successFirst, third, reason: key.lastFailure }).toEqual({ successFirst, third: "blocked", reason: kind });
        if (kind === "rate-limit" || kind === "quota") {
          const retryAt = kind === "rate-limit" ? 30_103 : 103 + config.quotaCooldownSeconds * 1_000;
          expect(key.cooldownUntil).toBe(retryAt);
          const recovered = await selectCredential(path, "exa", config, environment, retryAt);
          expect(recovered.keyId).toBe(first.keyId);
        }
      }
    },
  );

  it.each([
    ["missing", "config", /missing/i],
    ["manual", "config", /disabled/i],
    ["quota", "quota", /exhausted/i],
    ["auth", "auth", /rejected/i],
    ["mixed", "rate-limit", /30000 ms/],
  ] as const)("classifies %s pools using old state without checked timestamps", async (scenario, kind, message) => {
    const path = await temporaryStatePath();
    const config = defaultConfig().providers.exa!;
    const keys = {
      missing: undefined,
      manual: { status: "disabled", lastFailure: "operator-disabled" },
      auth: { status: "disabled", lastFailure: "auth" },
      quota: { status: "exhausted", cooldownUntil: 91_000 },
      cooling: { status: "cooldown", cooldownUntil: 31_000 },
    };
    const names = scenario === "mixed" ? Object.keys(keys) as (keyof typeof keys)[] : [scenario];
    config.keyRefs = names.map(name => "env:" + name);
    const state = { version: 1, providers: { exa: { cursor: 0, keys: Object.fromEntries(
      names.filter(name => keys[name]).map(name => [keyIdFor("exa", "env:" + name), { ...keys[name], consecutiveFailures: 1 }]),
    ) } } };
    await writeFile(path, JSON.stringify(state));
    const env = { manual: "synthetic-a", auth: "synthetic-b", quota: "synthetic-c", cooling: "synthetic-d" };
    const selection = selectCredential(path, "exa", config, env, 1_000);
    await expect(selection).rejects.toThrow(message);
    await expect(selection).rejects.toMatchObject({ kind });
  });

  it("selects concurrent callers through one round-robin transaction", async () => {
    const statePath = await temporaryStatePath();
    const config = defaultConfig().providers.exa!;
    config.keyRefs = ["env:EXA_API_KEY_1", "env:EXA_API_KEY_2"];
    const environment = { EXA_API_KEY_1: "secret-one", EXA_API_KEY_2: "secret-two" };

    const leases = await Promise.all([
      selectCredential(statePath, "exa", config, environment),
      selectCredential(statePath, "exa", config, environment),
    ]);

    expect(new Set(leases.map((lease) => lease.value))).toEqual(new Set(["secret-one", "secret-two"]));
    const persisted = await readFile(statePath, "utf8");
    expect(persisted).not.toContain("secret-one");
    expect(persisted).not.toContain("EXA_API_KEY_1");
  });

  it("cools a rate-limited key and selects the next key", async () => {
    const statePath = await temporaryStatePath();
    const config = defaultConfig().providers.exa!;
    config.keyRefs = ["env:EXA_API_KEY_1", "env:EXA_API_KEY_2"];
    const environment = { EXA_API_KEY_1: "secret-one", EXA_API_KEY_2: "secret-two" };
    const now = 1_000_000;

    const first = await selectCredential(statePath, "exa", config, environment, now);
    await recordKeyResult(statePath, "exa", first.keyId, config, { ok: false, kind: "rate-limit" }, now);
    const second = await selectCredential(statePath, "exa", config, environment, now);

    expect(first.value).toBe("secret-one");
    expect(second.value).toBe("secret-two");
    const state = await readPublicState(statePath);
    expect(state.providers.exa?.keys[first.keyId]?.status).toBe("cooldown");
  });

  it("rejects unsafe values rather than silently rotating to another key", async () => {
    const statePath = await temporaryStatePath();
    const config = defaultConfig().providers.exa!;
    config.keyRefs = ["env:BAD_KEY", "env:GOOD_KEY"];
    const environment = { BAD_KEY: "secret\nInjected: header", GOOD_KEY: "real-key" };

    await expect(selectCredential(statePath, "exa", config, environment)).rejects.toMatchObject({ kind: "config" });
    const lease = await selectCredential(statePath, "exa", config, { BAD_KEY: "valid-key" });
    expect(() => resolveOwnedCredential("exa", lease.keyId, config, environment)).toThrow(/Invalid credential value/);
    await expect(readFile(statePath, "utf8")).resolves.not.toContain("valid-key");
  });

  it("rejects malformed references at the resolver boundary", async () => {
    const config = defaultConfig().providers.exa!;
    config.keyRefs = ["env:SAFE\nINJECTED"];
    await expect(selectCredential(await temporaryStatePath(), "exa", config, { SAFE: "valid" })).rejects.toMatchObject({ kind: "config" });
  });

  it("preserves explicit environment precedence even when its value is unsafe", async () => {
    const statePath = await temporaryStatePath();
    const config = defaultConfig().providers.exa!;
    await expect(selectCredential(statePath, "exa", config, { EXA_API_KEY: "placeholder" })).rejects.toMatchObject({ kind: "config" });
    await expect(selectCredential(statePath, "exa", config, { EXA_API_KEY: "  " })).rejects.toMatchObject({ kind: "config" });
    await expect(selectCredential(statePath, "exa", config, {})).rejects.toMatchObject({ kind: "config" });
  });

  it("disables an invalid key without storing its value", async () => {
    const statePath = await temporaryStatePath();
    const config = defaultConfig().providers.tavily!;
    const lease = await selectCredential(statePath, "tavily", config, { TAVILY_API_KEY: "bad-secret" });

    await recordKeyResult(statePath, "tavily", lease.keyId, config, { ok: false, kind: "auth" });

    await expect(selectCredential(statePath, "tavily", config, { TAVILY_API_KEY: "bad-secret" })).rejects.toThrow(
      /no usable API key/,
    );
    expect(await readFile(statePath, "utf8")).not.toContain("bad-secret");
  });
});

async function temporaryStatePath(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "arkspace-key-pool-"));
  directories.push(directory);
  return join(directory, "state.json");
}
