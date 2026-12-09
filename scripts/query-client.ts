import { readFileSync } from "node:fs";
import { AeBridgeClient } from "@ae-motion-agent/core";
import {
  HOST_CONTRACT,
  isRecord,
  type HostMethod,
  type HostParams
} from "@ae-motion-agent/contracts";

async function main(): Promise<void> {
  const [tokenFile, method = "status", raw = "{}"] = process.argv.slice(2);
  if (
    tokenFile === undefined ||
    !Object.prototype.hasOwnProperty.call(HOST_CONTRACT.methods, method)
  )
    throw new Error(
      "Usage: query-client <token-file> status|inspectProject|inspectComp|inspectLayers|explainLayers|listComps|listItems|listFonts|listEffects|panelContext [params-json]"
    );
  if (HOST_CONTRACT.methods[method as HostMethod].mutates)
    throw new Error(
      "ae:query is read-only; mutations require an inspected revision and pinned host session through the typed core."
    );
  const params: unknown = JSON.parse(raw);
  if (!isRecord(params)) throw new Error("Parameters must be a JSON object.");
  const client = new AeBridgeClient({ token: () => readFileSync(tokenFile, "utf8").trim() });
  try {
    const response = await client.call(method as HostMethod, params as HostParams[HostMethod]);
    process.stdout.write(JSON.stringify(response, null, 2) + "\n");
    if (response.result.status !== "ok") process.exitCode = 1;
  } finally {
    await client.close();
  }
}
void main().catch((error: unknown) => {
  process.stderr.write((error instanceof Error ? error.message : "Query failed.") + "\n");
  process.exitCode = 1;
});
