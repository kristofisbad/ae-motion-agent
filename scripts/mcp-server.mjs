// MCP client entry from WSL: run the bundled server with Windows Node (WSL NAT
// cannot reach the Windows loopback bridge, D1) over inherited stdio.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { native, root, windowsNode } from "./windows-node.mjs";

const bundle = resolve(root, "dist/mcp-server.cjs");
const token = resolve(root, ".ae-motion-agent-token");
if (!existsSync(bundle) || !existsSync(token))
  throw new Error("Run npm run build and npm run panel:install first.");
const child = spawn(windowsNode(), [native(bundle), native(token)], { stdio: "inherit" });
child.on("exit", (code) => (process.exitCode = code ?? 1));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
