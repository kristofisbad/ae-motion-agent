// Trusted test-fixture generation, never an AI/raw-script interface. Only the
// compiler's whitelisted batch DATA is inserted into the maintained ES3 harness.
import { readFileSync, writeFileSync } from "node:fs";
import { compilePlan } from "@ae-motion-agent/core";
import { editingPlans, handwrittenPlans, planContext } from "../tests/fixtures/plans";
const context = planContext();
context.layers = [];
context.comp.layerCount = 0;
const fixtures = Object.entries({ ...handwrittenPlans(context), ...editingPlans(context) }).map(
  ([name, plan]) => ({
    name,
    batch: compilePlan(plan, context).batch
  })
);
const source = readFileSync("tests/host/Plans-SelfTest.jsx", "utf8"),
  marker = "/* @COMPILED_PLANS@ */ []";
if (source.split(marker).length !== 2)
  throw new Error("Expected exactly one compiled fixture marker.");
writeFileSync(
  ".local/stage-2/CompiledPlans-SelfTest.jsx",
  source.replace(marker, () => JSON.stringify(fixtures)),
  "utf8"
);
process.stdout.write("Prepared seven trusted compiler fixtures. No AE requests sent.\n");
