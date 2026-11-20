import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { HOST_CONTRACT, OWNER_ACTION_BUNDLES } from "@ae-motion-agent/contracts";

export function hostSource(): string {
  const ownerActionsJsx = OWNER_ACTION_BUNDLES.flatMap((bundle) =>
    bundle.files.map(
      (file) =>
        `// Owner action bundle: ${bundle.id}@${bundle.commit} (${file})\n` +
        readFileSync(`apps/ae-panel/jsx/owner-actions/${basename(file)}`, "utf8")
    )
  ).join("\n");
  return readFileSync("apps/ae-panel/jsx/host.jsx", "utf8")
    .replace("/* @OWNER_ACTIONS@ */", () => ownerActionsJsx)
    .replace("/* @BATCH_ENGINE@ */", () => readFileSync("apps/ae-panel/jsx/batch.jsx", "utf8"))
    .replace("/* @HOST_CONTRACT@ */ {}", () => JSON.stringify(HOST_CONTRACT));
}
