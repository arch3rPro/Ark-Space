import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
let packageJson;
let lock;
try {
  packageJson = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
  lock = JSON.parse(await readFile(resolve(root, "package-lock.json"), "utf8"));
} catch {
  process.stderr.write("Package verification requires readable, valid package.json and package-lock.json.\n");
  process.exit(1);
}
const npmrc = await readFile(resolve(root, ".npmrc"), "utf8");
const failures = [];

if (npmrc !== "ignore-scripts=true\nfund=false\n") failures.push(".npmrc must deny dependency lifecycle scripts by default.");
if (lock.version !== packageJson.version || lock.packages?.[""]?.version !== packageJson.version) failures.push("Root package-lock versions must match package.json.");
const lifecyclePackages = Object.entries(lock.packages).flatMap(([path, entry]) => entry.hasInstallScript ? [`${entry.name ?? path.replace(/^node_modules\//, "")}@${entry.version}`] : []);
const reviewedDeniedScripts = ["esbuild@0.28.2", "fsevents@2.3.3"];
if (JSON.stringify(lifecyclePackages.sort()) !== JSON.stringify(reviewedDeniedScripts.sort())) failures.push(`Lockfile lifecycle-script set changed: ${lifecyclePackages.join(", ") || "none"}. Review it before updating the deny list.`);
for (const [path, entry] of Object.entries(lock.packages)) if (entry.hasInstallScript && entry.dev !== true) failures.push(`Runtime dependency ${path} has an install script.`);

// npm 11 emits an array of reports; npm 12 emits one report keyed by package name.
function firstPackReport(json) {
  const parsed = JSON.parse(json);
  if (Array.isArray(parsed)) return parsed[0];
  const reports = Object.values(parsed);
  return reports.length === 1 ? reports[0] : undefined;
}

let report;
try {
  report = firstPackReport(execFileSync(npmCommand(), ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: root, encoding: "utf8" }));
} catch (error) {
  failures.push(`npm pack dry run failed: ${error instanceof Error ? error.message : String(error)}`);
}
if (report) {
  const names = report.files.map((file) => file.path);
  if (names.some(name => /usegpt/i.test(name))) failures.push("Packed artifact includes retired UseGPT files.");
  for (const required of ["dist/cli/main.js", "dist/cli/update.js", "dist/version.js", "skills/askme/SKILL.md", "skills/askme/references/recovery.md", "skills/askme/agents/openai.yaml", "skills/askme/assets/icon.svg", "skills/web/SKILL.md", "skills/research/SKILL.md", "skills/research/references/evidence-review.md", "skills/research/references/research-method.md", "skills/research/references/provider-run.md", "skills/research/references/comparative-analysis.md", "skills/research/references/presentation.md", "skills/browser/SKILL.md", "skills/monitor/SKILL.md", "skills/weknora/SKILL.md", "skills/gh-repo/SKILL.md", "skills/gh-repo/references/acquisition.md", "skills/gh-repo/references/discussions.md", "skills/gh-repo/scripts/view-issue-pr.mjs", ".claude-plugin/plugin.json", ".codex-plugin/plugin.json", "assets/plugin/icon.svg", "skills/gh-repo/assets/github-light.svg", "skills/gh-repo/assets/github-dark.svg", "README.md", "LICENSE"]) if (!names.includes(required)) failures.push(`Packed artifact is missing ${required}.`);
  for (const skill of ["browser", "gh-repo", "monitor", "research", "web", "weknora", "x-search"]) {
    for (const asset of ["agents/openai.yaml", "assets/icon.svg"]) {
      const required = `skills/${skill}/${asset}`;
      if (!names.includes(required)) failures.push(`Packed artifact is missing ${required}.`);
    }
  }
  for (const name of names) if (/^(?:src|tests|scripts|docs\/research|overlays|node_modules|\.git)(?:\/|$)/.test(name) || /(?:^|\/)(?:\.env(?:\.|$)|.*\.state\.json$|.*\.(?:pem|key)$)/.test(name)) failures.push(`Forbidden packed path: ${name}.`);
  if (report.size > 5_000_000 || report.unpackedSize > 10_000_000) failures.push(`Packed artifact exceeds the release budget (${report.size}/${report.unpackedSize} bytes).`);
  for (const file of report.files) if (file.size > 1_000_000) failures.push(`Packed file ${file.path} exceeds 1 MB.`);
  for (const file of report.files) {
    if (!/\.(?:js|json|md)$/.test(file.path)) continue;
    const content = await readFile(resolve(root, file.path), "utf8");
    if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(content) || /\b(?:sk|fc|tvly|exa)[_-][A-Za-z0-9_-]{24,}\b/.test(content)) failures.push(`Packed file ${file.path} contains a credential-like literal.`);
  }
}
const cli = await readFile(resolve(root, packageJson.bin.arks), "utf8");
if (!cli.startsWith("#!/usr/bin/env node\n")) failures.push("The packed arks entry must retain its Node shebang.");
const versionHome = await mkdtemp(join(tmpdir(), "arks-package-version-"));
try {
  const reportedVersion = execFileSync(process.execPath, [resolve(root, packageJson.bin.arks), "--version"], {
    cwd: versionHome,
    env: { ...process.env, HOME: versionHome, USERPROFILE: versionHome, ARKSPACE_HOME: versionHome, NODE_OPTIONS: "" },
    encoding: "utf8", timeout: 10_000, stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  if (reportedVersion !== packageJson.version) failures.push("Built CLI version must match package.json; rebuild before release.");
} catch {
  failures.push("Could not verify the built CLI version against package.json.");
} finally {
  await rm(versionHome, { recursive: true, force: true });
}
if (failures.length) {
  process.stderr.write(`${failures.map((failure) => `- ${failure}`).join("\n")}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`Package verification passed: ${report.files.length} files, ${report.size} packed bytes, no runtime install scripts.\n`);
}
function npmCommand() { return process.platform === "win32" ? "npm.cmd" : "npm"; }
