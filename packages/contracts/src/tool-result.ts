import { isId, isRecord, validateHostResult, type HostResult } from "./index";
export interface ToolResult extends HostResult {
  tool: string;
  hostSessionId?: string;
}
export function validateToolResult(value: unknown): value is ToolResult {
  if (
    !isRecord(value) ||
    !isId(value.tool) ||
    (value.hostSessionId !== undefined && !isId(value.hostSessionId))
  )
    return false;
  const { tool: _tool, hostSessionId: _session, ...host } = value;
  if (!validateHostResult(host)) return false;
  return host.status === "ok" || (host.status === "partial") === host.error!.partialChanges;
}
