import { createServer } from "node:http";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { checkTunnelPolling, classifyPolling } from "../src/usegpt/tunnel-health.js";

const now = Date.now();
const stamp = new Date(now).toISOString();
const sample = { component: "control-plane", state: "polling", status: "ok", snapshot_at: stamp, details: { last_success: stamp, consecutive_failures: 0 } };
it("requires recent successful contact from this run with no current failures", () => {
  const classify = (report: unknown) => classifyPolling(report, now, now - 600_000).status;
  expect(classify(sample)).toBe("contacted");
  expect(classify({ ...sample, details: { ...sample.details, consecutive_failures: 1 } })).toBe("failing");
  expect(classify({ ...sample, details: { consecutive_failures: 0 } })).toBe("unconfirmed");
  expect(classify({ ...sample, details: { last_success: new Date(now - 300_000).toISOString(), consecutive_failures: 0 } })).toBe("unconfirmed");
  expect(classify({ ...sample, snapshot_at: new Date(now - 60_000).toISOString() })).toBe("unknown");
});
it("checks the configured local client's control-plane report and rejects another instance", async () => {
  const data = await mkdtemp(join(tmpdir(), "arks-contact-"));
  const server = createServer((req, res) => {
    res.end(JSON.stringify(req.url === "/health" ? { runtime: { instance_id: "fixture", started_at: stamp } } : { ...sample, status: "degraded", details: { consecutive_failures: 60, last_success: stamp } }));
  });
  try {
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const address = server.address(); if (!address || typeof address === "string") throw Error();
    const environment = { HEALTH_LISTEN_ADDR: `127.0.0.1:${address.port}` };
    const dir = join(data, ".tunnel"); await mkdir(dir);
    await writeFile(join(dir, "tunnel.json"), JSON.stringify({ startedAt: stamp }));
    await writeFile(join(dir, "tunnel.log"), "component=controlplane client_instance_id=fixture\n");
    expect(await checkTunnelPolling(data, environment)).toMatchObject({ status: "failing", consecutiveFailures: 60 });
    await writeFile(join(dir, "tunnel.log"), "client_instance_id=another\n");
    expect(await checkTunnelPolling(data, environment)).toMatchObject({ status: "unknown" });
  } finally { server.close(); await rm(data, { recursive: true, force: true }); }
});
