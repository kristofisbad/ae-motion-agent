import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { createContext, runInContext } from "node:vm";

test("mutation runner refuses missing confirmation before Windows interop or lease acquisition", () => {
  const result = spawnSync(process.execPath, ["scripts/run-ae-batch.mjs"], { encoding: "utf8" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Ask the owner.*empty, unsaved throwaway/);
  assert.equal(result.stdout, "");
});
for (const project of [
  null,
  { numItems: 1, renderQueue: { numItems: 0 }, file: null, dirty: false },
  { numItems: 0, renderQueue: { numItems: 1 }, file: null, dirty: false },
  { numItems: 0, renderQueue: { numItems: 0 }, file: { fsName: "owner.aep" }, dirty: false },
  { numItems: 0, renderQueue: { numItems: 0 }, file: null, dirty: true }
])
  test(
    "native suite refuses unsafe context before loading or mutating: " + JSON.stringify(project),
    () => {
      let reports = 0,
        loads = 0;
      const context = createContext({
        app: { version: "26.5", project },
        File: function () {
          return { exists: true, parent: { parent: { parent: { fullName: "C:/fixture" } } } };
        },
        $: {
          fileName: "C:/fixture/tests/host/Batch-SelfTest.jsx",
          evalFile() {
            loads++;
            throw new Error("Unexpected host load");
          },
          global: {
            AE_SELFTEST: {
              unattended: true,
              report(pass: boolean) {
                assert.equal(pass, false);
                reports++;
              }
            }
          }
        }
      });
      runInContext(readFileSync("tests/host/Batch-SelfTest.jsx", "utf8"), context);
      assert.equal(reports, 1);
      assert.equal(loads, 0);
    }
  );
