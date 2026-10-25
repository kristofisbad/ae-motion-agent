// Append-only JSONL audit log, one file per MCP session in an ignored folder.
// Entries hold tool names, plans and results; the caller never passes secrets.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { JsonValue } from "@ae-motion-agent/contracts";

export interface AuditEntry {
  tool: string;
  arguments: JsonValue;
  status: "ok" | "error" | "partial" | "protocolError";
  durationMs: number;
  errorCode?: string;
  result?: JsonValue;
}
export type AuditSink = (entry: AuditEntry) => void;
export interface AuditLog {
  path: string;
  write: AuditSink;
}

export function createAuditLog(directory: string, sessionId: string): AuditLog {
  mkdirSync(directory, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const path = join(directory, stamp + "-" + sessionId.slice(0, 8) + ".jsonl");
  let sequence = 0;
  return {
    path,
    write(entry) {
      sequence += 1;
      const line = { time: new Date().toISOString(), sessionId, sequence, ...entry };
      appendFileSync(path, JSON.stringify(line) + "\n", { encoding: "utf8", mode: 0o600 });
    }
  };
}
