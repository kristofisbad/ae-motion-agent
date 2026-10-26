// Windows Node entry (D1): stdio MCP server -> paired loopback bridge. The token
// comes from a private file path, never a command-line value or log line. The
// session audit log goes to the ignored logs/audit folder beside the token.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { AeBridgeClient, createAuditLog } from "@ae-motion-agent/core";
import { createAeMcpServer } from "./server";

async function main(): Promise<void> {
  const tokenFile = process.argv[2];
  if (tokenFile === undefined) throw new Error("Usage: mcp-server <pairing-token-file>");
  const client = new AeBridgeClient({ token: readFileSync(tokenFile, "utf8").trim() });
  const audit = createAuditLog(join(dirname(tokenFile), "logs", "audit"), randomUUID());
  const server = createAeMcpServer(client, {
    audit: audit.write,
    panelBuild: () => client.panelBuild
  });
  server.onclose = () => void client.close();
  await server.connect(new StdioServerTransport());
}
void main().catch((error: unknown) => {
  // stdout carries the MCP protocol; report startup failures on stderr only.
  process.stderr.write((error instanceof Error ? error.message : "MCP server failed.") + "\n");
  process.exitCode = 1;
});
