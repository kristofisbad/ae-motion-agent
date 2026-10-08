// Windows Node entry (D1): stdio MCP server -> paired loopback bridge. The token
// comes from a private file path, never a command-line value or log line.
import { readFileSync } from "node:fs";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { AeBridgeClient } from "@ae-motion-agent/core";
import { createAeMcpServer } from "./server";

async function main(): Promise<void> {
  const tokenFile = process.argv[2];
  if (tokenFile === undefined) throw new Error("Usage: mcp-server <pairing-token-file>");
  const client = new AeBridgeClient({ token: readFileSync(tokenFile, "utf8").trim() });
  const server = createAeMcpServer(client);
  server.onclose = () => void client.close();
  await server.connect(new StdioServerTransport());
}
void main().catch((error: unknown) => {
  // stdout carries the MCP protocol; report startup failures on stderr only.
  process.stderr.write((error instanceof Error ? error.message : "MCP server failed.") + "\n");
  process.exitCode = 1;
});
