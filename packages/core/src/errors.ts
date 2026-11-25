import { type AgentError } from "@ae-motion-agent/contracts";

export class MotionAgentError extends Error {
  readonly detail: AgentError;
  constructor(detail: AgentError) {
    super(detail.message);
    this.name = "MotionAgentError";
    this.detail = detail;
  }
}
export const MISMATCH_HINT =
  "Panel and MCP server builds differ. Run npm run build and npm run panel:install, reopen the AE panel, then restart the MCP client.";
export const AE_NOT_CONNECTED_HINT =
  "Open Window > Extensions > AE Motion Agent in After Effects (the panel hosts the bridge); keep it docked so it opens with AE.";
