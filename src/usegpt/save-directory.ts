import { homedir } from "node:os";
import { join } from "node:path";

export function defaultSaveDirectory(environment: NodeJS.ProcessEnv = process.env): string {
  return environment.ARKSPACE_HOME ? join(environment.ARKSPACE_HOME, "Saved files") : join(homedir(), "Documents", "ArkSpace");
}
