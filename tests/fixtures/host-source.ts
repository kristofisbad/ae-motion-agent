import { readFileSync } from "node:fs";
import { HOST_CONTRACT } from "@ae-motion-agent/contracts";

export function hostSource(): string {
  return readFileSync("apps/ae-panel/jsx/host.jsx", "utf8")
    .replace("/* @BATCH_ENGINE@ */", () => readFileSync("apps/ae-panel/jsx/batch.jsx", "utf8"))
    .replace("/* @HOST_CONTRACT@ */ {}", () => JSON.stringify(HOST_CONTRACT));
}
