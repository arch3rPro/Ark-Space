import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { join } from "node:path";
import { z } from "zod";
import { readJsonFile, withFileLock, writeJsonAtomic } from "../io/json-store.js";

const nameSchema = z.string().trim().min(1).max(80).regex(/^[\p{L}\p{N} _.-]+$/u);
export const hostSchema = z.string().refine(value => isIP(value) !== 0);
export const portSchema = z.coerce.number().int().min(1).max(65535);
const urlSchema = z.string().max(2048).url().refine(value => {
  const url = new URL(value);
  const hostname = url.hostname.toLowerCase();
  const localOnly = hostname === "localhost" || hostname.endsWith(".localhost") || hostname.startsWith("127.") || ["0.0.0.0", "[::]", "[::1]"].includes(hostname);
  return !localOnly && ["http:", "https:"].includes(url.protocol) && url.pathname === "/mcp" && !url.username && !url.password && !url.search && !url.hash;
}).transform(value => new URL(value).href);
const schema = z.object({ host: hostSchema.default("127.0.0.1"), port: portSchema.default(8787), url: urlSchema.optional(),  agents: z.array(z.object({ name: nameSchema, digest: z.string().regex(/^[a-f0-9]{64}$/) })).max(256).default([]) });
export type LibraryAccess = z.infer<typeof schema>;
const file = (home: string) => join(home, "usegpt-library-access.json");
export async function libraryAccess(home: string) { return schema.parse(await readJsonFile(file(home)) ?? {}); }
async function update(home: string, change: (config: LibraryAccess) => void) {
  await withFileLock(file(home), async () => {
    const config = await libraryAccess(home); change(config); await writeJsonAtomic(file(home), schema.parse(config));
  });
}
export async function setLibraryAddress(home: string, field: "host" | "port" | "url", value: string) {
  await update(home, config => {
    if (field === "port") config.port = portSchema.parse(value);
    else if (field === "host") config.host = hostSchema.parse(value);
    else config.url = urlSchema.parse(value);
  });
}
const digest = (token: string) => createHash("sha256").update(token).digest();
export async function issueAgent(home: string, label: string) {
  const name = nameSchema.parse(label), token = randomBytes(32).toString("base64url");
  await update(home, config => {
    if (config.agents.some(agent => agent.name === name)) throw Error("Setup: Agent name already exists.");
    config.agents.push({ name, digest: digest(token).toString("hex") });
  });
  return token;
}
export async function revokeAgent(home: string, name: string) {
  await update(home, config => { const index = config.agents.findIndex(agent => agent.name === name); if (index < 0) throw Error("Setup: Agent not found."); config.agents.splice(index, 1); });
}
export function authorized(config: LibraryAccess, header?: string) {
  if (!header || !/^Bearer [\w-]{43}$/.test(header)) return false;
  const presented = digest(header.slice(7));
  return config.agents.some(agent => timingSafeEqual(presented, Buffer.from(agent.digest, "hex")));
}
