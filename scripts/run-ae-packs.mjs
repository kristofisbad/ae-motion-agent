// Real-AE suite for Stage 16 pack actions (D19). Installs the two test packs
// from tests/fixtures/packs into the owner's %APPDATA% pack folder, approves
// them for this run only (approved.json is backed up and restored), stages the
// self-test with their approved calls, and removes the test packs afterwards.
import { existsSync } from "node:fs";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { execFileSync, spawnSync } from "node:child_process";
import { resolve, join } from "node:path";
import { build } from "esbuild";
import { requireRunningAe, withAeSession } from "./ae-session.mjs";

const root = resolve(import.meta.dirname, "..");
if (process.argv.slice(2).length !== 1 || process.argv[2] !== "--owner-ready")
  throw new Error(
    "Owner consent is required. Once the owner says ready, pass --owner-ready. Tests use only owned scratch comps and never reset, save or close the project."
  );
if (process.platform === "win32")
  throw new Error("Run from WSL with the linked ae-extendscript-wsl skill.");
const runner = resolve(root, ".agents/skills/ae-extendscript-wsl/scripts/run-ae-selftest.mjs");
const host = resolve(root, "dist/ae-panel/jsx/host.jsx");
if (!existsSync(runner) || !existsSync(host))
  throw new Error("Build first and link the required ae-extendscript-wsl skill.");
requireRunningAe();

const TEST_PACKS = ["aema-selftest", "aema-mdtest"];
const stage = resolve(root, ".local/stage-16");
await mkdir(resolve(stage, "host"), { recursive: true });
const storeFile = resolve(stage, "pack-store.cjs");
await build({
  stdin: {
    contents:
      'export { scanPacks, approvedPackCalls, writeApprovals, readApprovals } from "./packages/core/src/action-pack-store";',
    resolveDir: root,
    loader: "ts"
  },
  bundle: true,
  platform: "node",
  target: "node22",
  format: "cjs",
  outfile: storeFile,
  logLevel: "error"
});
const { createRequire } = await import("node:module");
const store = createRequire(import.meta.url)(storeFile);

const appData = execFileSync("cmd.exe", ["/c", "echo %APPDATA%"], {
  encoding: "utf8",
  cwd: "/mnt/c"
}).trim();
const appDataWsl = execFileSync("wslpath", ["-u", appData], { encoding: "utf8" }).trim();
const packsRoot = join(appDataWsl, "ae-motion-agent", "actions");
const approvalsFile = join(packsRoot, "approved.json");
const toWindows = (path) => execFileSync("wslpath", ["-w", path], { encoding: "utf8" }).trim();

await mkdir(packsRoot, { recursive: true });
for (const id of TEST_PACKS)
  if (existsSync(join(packsRoot, id)))
    throw new Error(`${join(packsRoot, id)} already exists; remove the leftover test pack first.`);
const backup = existsSync(approvalsFile) ? await readFile(approvalsFile) : null;
const logFile = resolve(stage, "packs-last.log");
try {
  for (const id of TEST_PACKS)
    await cp(resolve(root, "tests/fixtures/packs", id), join(packsRoot, id), { recursive: true });
  let scan = store.scanPacks(packsRoot);
  const approvals = store
    .readApprovals(packsRoot)
    .filter((entry) => !TEST_PACKS.includes(entry.id));
  for (const id of TEST_PACKS) {
    const listing = scan.listings.find((entry) => entry.id === id);
    if (!listing || !listing.fingerprint)
      throw new Error(`Test pack ${id} did not load: ${listing ? listing.problem : "missing"}`);
    approvals.push({
      id,
      fingerprint: listing.fingerprint,
      enabled: true,
      approvedAt: new Date().toISOString()
    });
  }
  store.writeApprovals(packsRoot, approvals);
  scan = store.scanPacks(packsRoot);
  const calls = {};
  for (const [actionId, call] of store.approvedPackCalls(scan))
    if (TEST_PACKS.includes(call.id))
      calls[actionId] = {
        ...call,
        ...(call.run === undefined ? {} : { run: toWindows(call.run) }),
        files: call.files.map((file) => ({ ...file, path: toWindows(file.path) }))
      };
  if (Object.keys(calls).length !== 6) throw new Error("Expected 6 approved test pack actions.");
  const source = await readFile(resolve(root, "tests/host/Packs-SelfTest.jsx"), "utf8");
  const placeholder = /\/\*@PACK_CALLS@\*\/\s*null/;
  if (!placeholder.test(source)) throw new Error("Self-test placeholder missing.");
  const staged = resolve(stage, "host/Packs-SelfTest.jsx");
  await writeFile(
    staged,
    source.replace(placeholder, () => JSON.stringify(calls)),
    "utf8"
  );
  await withAeSession("ae-motion-agent-packs", async (session) => {
    const ownerFile = resolve(stage, "selftest-owner.json");
    await writeFile(ownerFile, JSON.stringify(session.owner) + "\n");
    session.markLaunched();
    const result = spawnSync(
      process.execPath,
      [runner, "--lease-owner", ownerFile, "--timeout", "180", staged],
      { cwd: root, encoding: "utf8", maxBuffer: 1024 * 1024 }
    );
    const output = (result.stdout ?? "") + (result.stderr ?? "");
    await writeFile(logFile, output);
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    if (result.error) throw result.error;
    if (/^(PASS|FAIL) Packs-SelfTest\.jsx: \d+ passed, \d+ failed; AE /m.test(output))
      session.confirmComplete();
    if (result.status !== 0) throw new Error(`Native suite failed; inspect ${logFile}.`);
  });
} finally {
  // Restore approvals without deleting anything of the owner's; remove only
  // the two test-pack folders this run copied in.
  await writeFile(approvalsFile, backup ?? "[]\n");
  for (const id of TEST_PACKS) await rm(join(packsRoot, id), { recursive: true, force: true });
}
