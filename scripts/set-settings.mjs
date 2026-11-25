// npm run settings -- expressions on|off: enable or disable AI-written
// expressions (setExpression, D15). With no arguments prints the current state.
// Restart the MCP client (or the panel chat) afterwards.
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { SETTINGS_FILE, expressionsOn, readSettings } from "./settings-path.mjs";

const [name, value] = process.argv.slice(2);
if (name === undefined) {
  process.stdout.write(
    "expressions: " + (expressionsOn() ? "on" : "off") + " (" + SETTINGS_FILE + ")\n"
  );
  process.exit(0);
}
if (name !== "expressions" || (value !== "on" && value !== "off")) {
  process.stderr.write("Usage: npm run settings -- expressions on|off\n");
  process.exit(1);
}
const settings = { ...readSettings(), expressions: value === "on" };
mkdirSync(dirname(SETTINGS_FILE), { recursive: true, mode: 0o700 });
writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2) + "\n", { mode: 0o600 });
chmodSync(SETTINGS_FILE, 0o600);
process.stdout.write(
  "expressions: " + value + " (" + SETTINGS_FILE + "). Restart the MCP server or panel chat.\n"
);
