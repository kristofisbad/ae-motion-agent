// MCP client entry from WSL: run the bundled server with Windows Node (WSL NAT
// cannot reach the Windows loopback bridge, D1) over inherited stdio.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const bundle = resolve(root, "dist/mcp-server.cjs");
const token = resolve(root, ".ae-motion-agent-token");
if (!existsSync(bundle) || !existsSync(token))
  throw new Error("Run npm run build and npm run panel:install first.");
let node = process.execPath,
  args = [bundle, token];
if (process.platform !== "win32") {
  const portable = resolve(root, ".local/runtime/windows-node/node.exe");
  node = process.env.AEMOTIONAGENT_WINDOWS_NODE ?? (existsSync(portable) ? portable : "node.exe");
  const version = spawnSync(node, ["--version"], { encoding: "utf8", timeout: 15_000 });
  if (version.error || version.status !== 0 || Number(/^v(\d+)\./.exec(version.stdout)?.[1]) < 22)
    throw new Error(
      "Windows Node 22+ is required. Install it or set AEMOTIONAGENT_WINDOWS_NODE to its WSL executable path."
    );
  const native = (path) => {
    const mapped = spawnSync("wslpath", ["-w", path], { encoding: "utf8", timeout: 15_000 });
    if (mapped.error || mapped.status !== 0)
      throw new Error("Cannot map the MCP server to Windows.");
    return mapped.stdout.trim();
  };
  args = [native(bundle), native(token)];
}
const child = spawn(node, args, { stdio: "inherit" });
child.on("exit", (code) => (process.exitCode = code ?? 1));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
