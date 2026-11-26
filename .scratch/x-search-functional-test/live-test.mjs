import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { XEnvelopeSchemas } from "../../dist/protocol/x-schema.js";

const execute = promisify(execFile);
const directory = dirname(fileURLToPath(import.meta.url));
const entry = resolve(directory, "../../dist/cli/main.js");
const evidence = resolve(directory, "live");
await mkdir(evidence, { recursive: true });
const author = { query: "pi", from: ["@badlogicgames"], limit: 5 };
const cases = [
  { name: "latest-keywords", input: { query: "pi-dev", limit: 5 } },
  ...["top", "media"].map(mode => ({ name: `mode-${mode}`, input: { ...author, mode } })),
  ...["media", "images", "videos", "links", "news", "quote", "mentions", "replies"].map(filter => ({ name: `filter-${filter}`, input: { ...author, filter } })),
  { name: "authors-no-retweets-max-limit", input: { query: "", from: ["@badlogicgames", "pidotdev"], includeRetweets: false, limit: 50 } },
  { name: "authors-with-retweets-max-limit", input: { query: "", from: ["@badlogicgames", "pidotdev"], includeRetweets: true, limit: 50 } },
  { name: "dates-likes-min-limit", input: { ...author, since: "2026-01-01", until: "2026-12-01", minLikes: 100, limit: 1 } },
  { name: "unicode-query", input: { query: "Pi 编程", limit: 5 } },
  { name: "empty-results", input: { query: "arkspace_x_search_no_match_8e4b21c6_20261125", limit: 1 } },
];
const stopKinds = new Set(["config", "auth", "permission", "rate-limit", "network", "timeout", "cancelled", "transient", "upstream-error"]);
const report = { startedAt: new Date().toISOString(), requestBudget: 17, liveCalls: 0, cases: [], stopped: null };
let firstPage;
function observe(input, result) {
  if (!result.ok) return { errorKind: result.error.kind, reason: result.error.reason, status: result.error.status, retryAfterSeconds: result.error.retryAfterSeconds };
  const items = result.data.items;
  const visibleMedia = item => [...item.media ?? [], ...item.quote?.media ?? []];
  const predicates = {
    media: item => visibleMedia(item).length > 0,
    images: item => visibleMedia(item).some(media => /photo|image/i.test(media.type)),
    videos: item => visibleMedia(item).some(media => /video|gif/i.test(media.type)),
    links: item => /https?:\/\//i.test(item.text ?? "") || Boolean(item.card?.url || item.quote?.card?.url),
    quote: item => Boolean(item.quote),
    mentions: item => /@[A-Za-z0-9_]+/.test(item.text ?? "") || Boolean(item.replyingTo?.length),
    replies: item => Boolean(item.inReplyToId || item.replyingTo?.length),
  };
  const fields = { text: 0, author: 0, createdAt: 0, stats: 0, media: 0, quote: 0, card: 0, poll: 0, retweetedBy: 0, replyingTo: 0 };
  for (const item of items) for (const key of Object.keys(fields)) if (item[key] !== undefined) fields[key]++;
  const observations = {
    count: items.length, requestedLimit: input.limit ?? 20, exceedsRequestedLimit: items.length > (input.limit ?? 20), hasMore: result.data.hasMore,
    hasCursor: result.data.nextCursor !== null, locallyTruncated: result.warnings.some(warning => warning.includes("truncated locally")),
    warnings: result.warnings, fields, authors: [...new Set(items.map(item => item.author?.username).filter(Boolean))],
    samples: items.slice(0, 3).map(item => ({ id: item.id, url: item.url, author: item.author?.username, createdAt: item.createdAt })),
  };
  if (input.from?.length) {
    const allowed = new Set(input.from.map(name => name.replace(/^@/, "").toLowerCase()));
    observations.authorMismatches = items.filter(item => item.author && !allowed.has(item.author.username.toLowerCase()) && !(input.includeRetweets && item.retweetedBy && allowed.has(item.retweetedBy.username.toLowerCase()))).map(item => item.id);
  }
  if (input.includeRetweets === false) observations.unexpectedRetweets = items.filter(item => item.retweetedBy).map(item => item.id);
  if (input.filter && predicates[input.filter]) observations.filterMismatches = items.filter(item => item.available && !predicates[input.filter](item)).map(item => item.id);
  if (input.mode === "media") observations.mediaModeMismatches = items.filter(item => item.available && !predicates.media(item)).map(item => item.id);
  if (input.minLikes !== undefined) {
    observations.likesBelowMinimum = items.filter(item => item.stats && item.stats.likes < input.minLikes).map(item => item.id);
    observations.unreportedLikeCounts = items.filter(item => !item.stats).length;
  }
  if (input.since || input.until) observations.dateMismatches = items.filter(item => item.createdAt && (input.since && Date.parse(item.createdAt) < Date.parse(input.since) || input.until && Date.parse(item.createdAt) >= Date.parse(input.until))).map(item => item.id);
  return observations;
}
async function run(test) {
  const request = { protocolVersion: 1, capability: "x.search", input: { confirmed: true, timeoutMs: 20000, ...test.input } };
  const requestPath = resolve(evidence, `${test.name}.request.json`);
  await writeFile(requestPath, JSON.stringify(request, null, 2) + "\n");
  const started = Date.now();
  let output;
  report.liveCalls++;
  try { output = await execute(process.execPath, [entry, "invoke", "x.search", "--input", requestPath], { maxBuffer: 8 * 1024 * 1024, timeout: 26000 }); }
  catch (error) { output = { stdout: error.stdout ?? "", stderr: error.stderr ?? "", failed: true }; }
  let result;
  try { result = XEnvelopeSchemas["x.search"].parse(JSON.parse(output.stdout)); }
  catch {
    report.cases.push({ name: test.name, ok: false, durationMs: Date.now() - started, protocolFailure: true, outputBytes: Buffer.byteLength(output.stdout), stderrBytes: Buffer.byteLength(output.stderr) });
    report.stopped = "invalid CLI envelope";
    await save(); return;
  }
  await writeFile(resolve(evidence, `${test.name}.result.json`), JSON.stringify(result, null, 2) + "\n");
  const observations = observe(test.input, result);
  report.cases.push({ name: test.name, ok: result.ok, durationMs: Date.now() - started, ...observations });
  if (test.name === "latest-keywords" && result.ok) firstPage = result;
  if (test.name === "cursor-page-2" && result.ok && firstPage?.ok) {
    const firstIds = new Set(firstPage.data.items.map(item => item.id));
    Object.assign(report.cases.at(-1), { duplicateIdsFromPageOne: result.data.items.filter(item => firstIds.has(item.id)).map(item => item.id), cursorAdvanced: result.data.nextCursor !== firstPage.data.nextCursor });
  }
  if (!result.ok && stopKinds.has(result.error.kind)) report.stopped = result.error.kind;
  await save();
  console.log(JSON.stringify({ name: test.name, ok: result.ok, count: observations.count, errorKind: observations.errorKind, hasMore: observations.hasMore, durationMs: Date.now() - started }));
}
async function save() { await writeFile(resolve(directory, "live-summary.json"), JSON.stringify(report, null, 2) + "\n"); }
// Distinct, bounded test cases; no retries, polling, or parallel requests.
for (const test of cases) {
  if (report.stopped) break;
  await run(test);
}
if (!report.stopped && firstPage?.ok && firstPage.data.hasMore && firstPage.data.nextCursor) await run({ name: "cursor-page-2", input: { query: "pi-dev", limit: 5, cursor: firstPage.data.nextCursor } });
else report.paginationSkipped = report.stopped ?? "first page has no continuation";
report.finishedAt = new Date().toISOString();
await save();
console.log(JSON.stringify({ completed: report.cases.length, calls: report.liveCalls, stopped: report.stopped }));
