// Append-only JSONL audit log, one file per MCP session in an ignored folder.
// Entries hold tool names, plans and results; the caller never passes secrets.
// Retention (Stage 8d): a session rolls to a new part at maxBytes, and startup
// prunes our own *.jsonl files beyond keepFiles or older than maxAgeDays.
import { appendFileSync, mkdirSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import type { JsonValue } from "@ae-motion-agent/contracts";

export interface AuditEntry {
  tool: string;
  arguments: JsonValue;
  status: "ok" | "error" | "partial" | "protocolError";
  durationMs: number;
  errorCode?: string;
  result?: JsonValue;
  // Size of what the AI received: text characters and image count.
  resultChars?: number;
  images?: number;
}
export type AuditSink = (entry: AuditEntry) => void;
export interface AuditLog {
  path: string;
  write: AuditSink;
}
export interface AuditRetention {
  maxBytes?: number;
  keepFiles?: number;
  maxAgeDays?: number;
  now?: number;
}
export const AUDIT_RETENTION = { maxBytes: 10 * 1024 * 1024, keepFiles: 100, maxAgeDays: 30 };
const AUDIT_FILE = /^\d{4}-\d{2}-\d{2}T[\d-]+Z-[0-9a-f-]{8}(?:-\d+)?\.jsonl$/;

export function pruneAuditLogs(directory: string, retention: AuditRetention = {}): string[] {
  const keep = retention.keepFiles ?? AUDIT_RETENTION.keepFiles;
  const oldest =
    (retention.now ?? Date.now()) -
    (retention.maxAgeDays ?? AUDIT_RETENTION.maxAgeDays) * 24 * 60 * 60 * 1000;
  const files = readdirSync(directory)
    .filter((name) => AUDIT_FILE.test(name))
    .map((name) => ({ name, time: statSync(join(directory, name)).mtimeMs }))
    .sort((a, b) => b.time - a.time);
  const removed: string[] = [];
  for (const [index, file] of files.entries())
    if (index >= keep || file.time < oldest) {
      unlinkSync(join(directory, file.name));
      removed.push(file.name);
    }
  return removed;
}

export function createAuditLog(
  directory: string,
  sessionId: string,
  retention: AuditRetention = {}
): AuditLog {
  mkdirSync(directory, { recursive: true });
  try {
    pruneAuditLogs(directory, retention);
  } catch {
    process.stderr.write("Audit log pruning failed.\n");
  }
  const maxBytes = retention.maxBytes ?? AUDIT_RETENTION.maxBytes;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const base = join(directory, stamp + "-" + sessionId.slice(0, 8));
  let sequence = 0,
    part = 1,
    bytes = 0;
  const log: AuditLog = {
    path: base + ".jsonl",
    write(entry) {
      sequence += 1;
      const line =
        JSON.stringify({ time: new Date().toISOString(), sessionId, sequence, ...entry }) + "\n";
      const size = Buffer.byteLength(line);
      if (bytes > 0 && bytes + size > maxBytes) {
        part += 1;
        bytes = 0;
        log.path = base + "-" + part + ".jsonl";
      }
      appendFileSync(log.path, line, { encoding: "utf8", mode: 0o600 });
      bytes += size;
    }
  };
  return log;
}
