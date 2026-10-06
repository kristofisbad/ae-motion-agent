import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { posix } from "node:path";
import { createContext, runInContext } from "node:vm";
import { test } from "node:test";
import ts from "typescript";
const lint = readFileSync("scripts/lint.mjs", "utf8")
  .replace(/^import .*;\n/gm, "")
  .replace("import.meta.dirname", '"/fixture/scripts"');
async function check(text: string): Promise<void> {
  await runInContext(
    "(async function () {" + lint + "})()",
    createContext({
      ts,
      resolve: posix.resolve,
      relative: posix.relative,
      async readdir() {
        return [{ name: "Fixture.jsx", isDirectory: () => false }];
      },
      async readFile() {
        return text;
      },
      process: { stdout: { write() {} } }
    })
  );
}
for (const [text, word] of [
  ["var native = 1;", "native"],
  ["var value = {native: 1};", "native"],
  ["var value = {}; value.native = 1;", "native"],
  ["var int = 1;", "int"],
  ["var value = {static: 1};", "static"]
] as const)
  test("ES3 lint rejects modern-valid reserved identifier: " + text, async () => {
    await assert.rejects(check(text), new RegExp("ES3 reserved identifier " + word));
  });
test("ES3 reserved words remain allowed inside quoted trusted data or comments", async () => {
  await check(
    '// native is an ES3 reserved word\nvar nativeLayer = {"native": 1}; nativeLayer["native"] = 2;'
  );
});
