// Removes the installed AE Motion Agent panel from the user CEP folder. Keeps
// the repository pairing token, audit logs and every other extension.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { uninstallPanel } from "./install-artifacts.mjs";

const appData = execFileSync(
  "powershell.exe",
  ["-NoProfile", "-NonInteractive", "-Command", "$env:APPDATA"],
  { encoding: "utf8", timeout: 15_000 }
).trim();
if (!/^[A-Za-z]:\\/.test(appData)) throw new Error("Windows APPDATA is unavailable.");
const local =
  process.platform === "win32"
    ? appData
    : execFileSync("wslpath", ["-u", appData], { encoding: "utf8" }).trim();
const removed = await uninstallPanel({ userCepRoot: join(local, "Adobe/CEP/extensions") });
process.stdout.write(
  (removed === null
    ? "AE Motion Agent panel is not installed.\n"
    : "Removed " + removed + "\nClose the panel or restart AE to unload it.\n") +
    "To remove the MCP server from Claude Code: claude mcp remove ae-motion-agent\n"
);
