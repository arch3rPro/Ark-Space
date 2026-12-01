import { open, readFile } from "node:fs/promises";
import { join } from "node:path";
import { get } from "node:http";
import { z } from "zod";

const runtimeSchema = z.object({ runtime: z.object({ instance_id: z.string().regex(/^[\w-]{1,160}$/), started_at: z.string() }) });
const pollSchema = z.object({ component: z.literal("control-plane"), status: z.string(), state: z.string(), snapshot_at: z.string(), details: z.object({ last_success: z.string().nullable().optional(), consecutive_failures: z.number().int().nonnegative() }) });
export function classifyPolling(value: unknown, now: number, startedAt: number) {
  const poll = pollSchema.parse(value);
  const success = Date.parse(poll.details.last_success ?? "");
  const snapshot = Date.parse(poll.snapshot_at);
  const fresh = Number.isFinite(snapshot) && Math.abs(now - snapshot) < 10_000;
  const recentSuccess = success >= startedAt && success <= snapshot && now - success < 300_000;
  const status = !fresh ? "unknown" : poll.details.consecutive_failures > 0 || poll.status === "degraded" ? "failing"
    : fresh && recentSuccess && poll.status === "ok" && poll.state === "polling" ? "contacted" : "unconfirmed";
  return { status, lastSuccess: Number.isFinite(success) ? new Date(success).toISOString() : null, consecutiveFailures: poll.details.consecutive_failures };
}

function localReport(port: number, path: string, signal: AbortSignal): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const req = get({ hostname: "127.0.0.1", port, path, signal, agent: false }, async response => {
      try {
        // A degraded component can still provide a diagnostic report on HTTP 503.
        if (response.statusCode !== 200 && response.statusCode !== 503) throw new Error();
        const chunks: Buffer[] = []; let size = 0;
        for await (const chunk of response) {
          size += chunk.length;
          if (size > 32_768) throw new Error();
          chunks.push(chunk);
        }
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (error) { response.destroy(); reject(error); }
    });
    req.on("error", reject);
  });
}

/** Only the explicit diagnostic reads the client's loopback endpoint. */
export async function checkTunnelPolling(dataDir: string, environment: NodeJS.ProcessEnv, signal?: AbortSignal) {
  const unknown = { status: "unknown", lastSuccess: null, consecutiveFailures: null } as const;
  const match = /^(?:127\.0\.0\.1|localhost|0\.0\.0\.0|):(\d+)$/.exec(environment.HEALTH_LISTEN_ADDR ?? "127.0.0.1:8080");
  if (!match || !Number(match[1]) || environment.HEALTH_UNIX_SOCKET) return unknown;
  const deadline = AbortSignal.timeout(2000);
  const bounded = signal ? AbortSignal.any([signal, deadline]) : deadline;
  const dir = join(dataDir, ".tunnel");
  try {
    const stateFile = join(dir, "tunnel.json");
    const state = await readFile(stateFile, "utf8");
    const startedAt = Date.parse(JSON.parse(state).startedAt);
    const runtime = runtimeSchema.parse(await localReport(Number(match[1]), "/health", bounded)).runtime;
    const started = Date.parse(runtime.started_at);
    if (!Number.isFinite(startedAt) || !Number.isFinite(started) || Math.abs(started - startedAt) > 5000) return unknown;
    // Another service can own the same default port. Match the client's instance to its private log.
    const log = await open(join(dir, "tunnel.log"), "r");
    try {
      const size = (await log.stat()).size;
      const tail = Buffer.alloc(Math.min(size, 65536));
      const read = await log.read(tail, 0, tail.length, size - tail.length);
      if (!new RegExp(`(?:^| )client_instance_id="?${runtime.instance_id}"?(?: |$)`, "m").test(tail.toString("utf8", 0, read.bytesRead))) return unknown;
    } finally { await log.close(); }
    const report = await localReport(Number(match[1]), "/health/control-plane", bounded);
    if (state !== await readFile(stateFile, "utf8")) return unknown;
    return classifyPolling(report, Date.now(), started);
  } catch { signal?.throwIfAborted(); return unknown; }
}
