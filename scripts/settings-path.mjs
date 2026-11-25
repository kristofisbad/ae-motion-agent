// Owner settings outside the repository (D15). The WSL launchers read this file
// and pass --expressions to the Windows process, which cannot see the WSL home.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const SETTINGS_FILE = join(homedir(), ".config/ae-motion-agent/settings.json");
export function readSettings() {
  try {
    const parsed = JSON.parse(readFileSync(SETTINGS_FILE, "utf8"));
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}
// AE_MOTION_EXPRESSIONS=1 or 0 beats the file, like packages/core settings.ts.
export function expressionsOn() {
  if (process.env.AE_MOTION_EXPRESSIONS === "1") return true;
  if (process.env.AE_MOTION_EXPRESSIONS === "0") return false;
  return readSettings().expressions === true;
}
