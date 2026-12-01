import type { TunnelInstallProgress } from "./tunnel-client.js";

const MAX_BYTES = 160 * 1024 * 1024;
const IDLE_MS = 120_000;
const DOWNLOAD_LIMIT_MS = 30 * 60_000;

/** The archive size is pinned with its digest. Only the verified archive is extracted. */
export async function downloadTunnelArchive(url: string, archiveBytes: number, signal?: AbortSignal, onProgress?: (progress: TunnelInstallProgress) => void): Promise<Buffer> {
  if (!Number.isSafeInteger(archiveBytes) || archiveBytes < 4 || archiveBytes > MAX_BYTES) throw new Error("Invalid release size");
  const controller = new AbortController();
  const deadline = AbortSignal.timeout(DOWNLOAD_LIMIT_MS);
  const combined = AbortSignal.any(signal ? [controller.signal, deadline, signal] : [controller.signal, deadline]);
  const idle = setTimeout(() => controller.abort(new DOMException("Download stalled", "TimeoutError")), IDLE_MS);
  let received = 0;
  let lastUpdate = -Infinity;
  const ranges = Array.from({ length: 4 }, (_, i) => ({ start: Math.floor(i * archiveBytes / 4), end: Math.floor((i + 1) * archiveBytes / 4) - 1 }));
  type Range = typeof ranges[number];
  const request = (range?: Range) => fetch(url, { signal: combined, redirect: "error", headers: {
    "Accept-Encoding": "identity", ...(range ? { Range: `bytes=${range.start}-${range.end}` } : {}),
  } });

  async function read(response: Response, range?: Range) {
    if (!response.body) throw new Error("Missing response body");
    if (range && (response.status !== 206 || response.headers.get("content-range") !== `bytes ${range.start}-${range.end}/${archiveBytes}` || ![null, "identity"].includes(response.headers.get("content-encoding")))) {
      throw new Error("Invalid partial response");
    }
    if (!range && response.status !== 200) throw new Error("Download failed");
    const length = Number(response.headers.get("content-length"));
    const identity = [null, "identity"].includes(response.headers.get("content-encoding"));
    const total = range ? archiveBytes : identity && Number.isSafeInteger(length) && length > 0 ? length : undefined;
    const limit = range ? range.end - range.start + 1 : MAX_BYTES;
    let size = 0;
    const chunks: Buffer[] = [];
    for await (const chunk of response.body) {
      combined.throwIfAborted();
      size += chunk.length;
      if (size > limit) throw new Error("Download exceeded its size limit");
      if (chunk.length) idle.refresh();
      chunks.push(Buffer.from(chunk));
      received += chunk.length;
      const now = performance.now();
      if (now - lastUpdate >= 200 || received === total) {
        lastUpdate = now;
        onProgress?.({ stage: "downloading", received, ...(total ? { total } : {}) });
      }
    }
    if (range && size !== limit) throw new Error("Incomplete partial response");
    return Buffer.concat(chunks, size);
  }

  try {
    const first = await request(ranges[0]);
    if (first.status === 200) return await read(first);
    if (first.status === 416 || first.status === 400) {
      await first.body?.cancel();
      return await read(await request());
    }
    if (first.status !== 206) throw new Error("Download failed");
    const pieces = await Promise.all(ranges.map(async (range, index) => read(index === 0 ? first : await request(range), range)));
    return Buffer.concat(pieces, archiveBytes);
  } catch (error) {
    combined.throwIfAborted();
    throw error;
  } finally {
    clearTimeout(idle);
    controller.abort(); // Cancel any sibling requests still reading after a failed range.
  }
}
