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
const child = spawn(windowsNode(), [native(bundle), native(token)], {
  stdio: ["pipe", "inherit", "inherit"]
});
// stdin is piped, not inherited: when this launcher ends for any reason, even
// a hard kill, the Windows server sees its stdin close and exits.
process.stdin.pipe(child.stdin);
child.stdin.on("error", () => undefined);
const stop = () => {
  child.stdin.end();
  child.kill();
};
process.stdin.on("end", stop);
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, stop);
child.on("exit", (code) => process.exit(code ?? 1));
