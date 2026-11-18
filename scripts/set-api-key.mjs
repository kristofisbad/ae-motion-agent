// npm run panel:api-key: store the Anthropic API key for the panel's API-key
// backend. Reads it from stdin without echo; prints only where it was saved.
// npm run panel:api-key -- --remove deletes it.
import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createInterface } from "node:readline";
import { API_KEY_FILE } from "./api-key-path.mjs";

if (process.argv.includes("--remove")) {
  rmSync(API_KEY_FILE, { force: true });
  process.stdout.write("Removed the panel API key.\n");
  process.exit(0);
}
const input = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
// Hide typed or pasted characters.
input._writeToOutput = () => {};
process.stdout.write("Paste the Anthropic API key and press Enter: ");
input.once("line", (line) => {
  input.close();
  process.stdout.write("\n");
  const key = line.trim();
  if (!/^sk-ant-[A-Za-z0-9_-]{20,300}$/.test(key)) {
    process.stderr.write("That does not look like an Anthropic API key. Nothing was saved.\n");
    process.exit(1);
  }
  mkdirSync(dirname(API_KEY_FILE), { recursive: true, mode: 0o700 });
  writeFileSync(API_KEY_FILE, key + "\n", { mode: 0o600 });
  chmodSync(API_KEY_FILE, 0o600);
  process.stdout.write("Saved to " + API_KEY_FILE + " (readable only by you).\n");
});
