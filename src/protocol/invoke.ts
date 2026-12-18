import { resolveArkSpacePaths, type ArkSpacePaths } from "../config/paths.js";
import { X_CAPABILITIES } from "./x-schema.js";
import type { Capability } from "./types.js";

export const CAPABILITIES = [
  "weknora.connection.verify", "weknora.knowledge-bases.list", "weknora.knowledge-bases.get", "weknora.search", "web.search", "web.fetch", "web.content.get", "web.map", "web.crawl", "web.related", "web.extract", "code.context", "research.run",
  "browser.open", "browser.snapshot", "browser.interact", "browser.status", "browser.close",
  "monitor.create", "monitor.list", "monitor.status", "monitor.update", "monitor.pause", "monitor.resume", "monitor.trigger", "monitor.delete", "monitor.runs", "monitor.run.get",
  "monitor.site.create", "monitor.site.list", "monitor.site.status", "monitor.site.update", "monitor.site.pause", "monitor.site.resume", "monitor.site.trigger", "monitor.site.delete", "monitor.site.checks", "monitor.site.check.get",
  ...X_CAPABILITIES,
] as const satisfies readonly Capability[];

export interface InvokeOptions {
  paths?: ArkSpacePaths;
  environment?: NodeJS.ProcessEnv;
  /** Snapshot captured before credential hydration; never infer from environment. */
  originalEnvironment?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
}

export async function invokeCapability(capability: Capability, request: unknown, options: InvokeOptions = {}): Promise<{ ok: boolean }> {
  const paths = options.paths ?? resolveArkSpacePaths(capability.startsWith("weknora.") || capability.startsWith("x.") ? options.originalEnvironment ?? options.environment : options.environment);
  const { invokeProvider } = await import("./invoke-provider.js");
  return invokeProvider(capability, request, paths, options);
}

export function isCapability(value: string): value is Capability {
  return (CAPABILITIES as readonly string[]).includes(value);
}
