import { type AgentError } from "@ae-motion-agent/contracts";

export class MotionAgentError extends Error {
  readonly detail: AgentError;
  constructor(detail: AgentError) {
    super(detail.message);
    this.name = "MotionAgentError";
    this.detail = detail;
  }
}
