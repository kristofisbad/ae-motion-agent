import { rm } from "node:fs/promises";
import { resolve } from "node:path";
const root = resolve(import.meta.dirname, "..");
// Never remove session leases, pairing, test evidence, user artwork or active AEPs.
for (const name of ["dist", ".build"])
  await rm(resolve(root, name), { recursive: true, force: true });
process.stdout.write("Removed dist/ and .build/ only. Pairing and evidence preserved.\n");
