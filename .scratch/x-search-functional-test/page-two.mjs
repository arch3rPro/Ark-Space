// One continuation request using an already successful test case; keeps the total budget at 17.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { XEnvelopeSchemas } from "../../dist/protocol/x-schema.js";
const execute = promisify(execFile);
const directory = dirname(fileURLToPath(import.meta.url));
const summaryPath = resolve(directory, "live-summary.json");
const summary = JSON.parse(await readFile(summaryPath, "utf8"));
if (summary.liveCalls >= summary.requestBudget) throw new Error("Live request budget exhausted.");
const first = JSON.parse(await readFile(resolve(directory, "live/mode-top.result.json"), "utf8"));
const previous = JSON.parse(await readFile(resolve(directory, "live/mode-top.request.json"), "utf8"));
if (!first.ok || !first.data.hasMore || !first.data.nextCursor) throw new Error("No existing continuation cursor.");
const name = "cursor-page-2";
const path = resolve(directory, `live/${name}.request.json`);
await writeFile(path, JSON.stringify({ ...previous, input: { ...previous.input, cursor: first.data.nextCursor } }, null, 2) + "\n");
summary.liveCalls++;
await writeFile(summaryPath, JSON.stringify(summary, null, 2) + "\n");
const started = Date.now();
let output;
try { output = await execute(process.execPath, [resolve(directory, "../../dist/cli/main.js"), "invoke", "x.search", "--input", path], { timeout: 26000, maxBuffer: 8 * 1024 * 1024 }); }
catch (error) { output = { stdout: error.stdout ?? "" }; }
const result = XEnvelopeSchemas["x.search"].parse(JSON.parse(output.stdout));
await writeFile(resolve(directory, `live/${name}.result.json`), JSON.stringify(result, null, 2) + "\n");
const firstIds = new Set(first.data.items.map(item => item.id));
summary.cases.push({ name, continuedFrom: "mode-top", ok: result.ok, durationMs: Date.now() - started, ...(result.ok ? {
  count: result.data.items.length, hasMore: result.data.hasMore, hasCursor: result.data.nextCursor !== null,
  duplicateIdsFromPageOne: result.data.items.filter(item => firstIds.has(item.id)).map(item => item.id), cursorAdvanced: result.data.nextCursor !== first.data.nextCursor,
  samples: result.data.items.slice(0, 3).map(item => ({ id: item.id, url: item.url, author: item.author?.username, createdAt: item.createdAt })),
} : { errorKind: result.error.kind, retryAfterSeconds: result.error.retryAfterSeconds }) });
delete summary.paginationSkipped;
summary.finishedAt = new Date().toISOString();
await writeFile(summaryPath, JSON.stringify(summary, null, 2) + "\n");
console.log(JSON.stringify(summary.cases.at(-1)));
