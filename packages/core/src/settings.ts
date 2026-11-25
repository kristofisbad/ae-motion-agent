// Owner settings that live outside the repository (D15): AI-written expressions
// are off unless the owner turns them on. `npm run settings -- expressions on`
// writes the file; the WSL launchers pass the result to the Windows process as
// the AE_MOTION_EXPRESSIONS environment variable.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const SETTINGS_ENV = "AE_MOTION_EXPRESSIONS";
export function settingsFile(home: string = homedir()): string {
  return join(home, ".config", "ae-motion-agent", "settings.json");
}
let override: boolean | undefined;
/** Test and launcher hook: force the setting; undefined restores env/file lookup. */
export function setExpressionsOverride(value: boolean | undefined): void {
  override = value;
}
/** Launcher CLI hook (D15): --expressions=off forces false; --expressions forces true. */
export function applyExpressionsArg(args: readonly string[]): void {
  if (args.includes("--expressions=off")) setExpressionsOverride(false);
  else if (args.includes("--expressions")) setExpressionsOverride(true);
}
/** Order: override, AE_MOTION_EXPRESSIONS=1|0, then {"expressions": true} in the settings file. */
export function expressionsEnabled(
  env: Record<string, string | undefined> = process.env,
  file: string = settingsFile()
): boolean {
  if (override !== undefined) return override;
  if (env[SETTINGS_ENV] === "1") return true;
  if (env[SETTINGS_ENV] === "0") return false;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
    return (
      typeof parsed === "object" &&
      parsed !== null &&
      (parsed as { expressions?: unknown }).expressions === true
    );
  } catch {
    return false;
  }
}
