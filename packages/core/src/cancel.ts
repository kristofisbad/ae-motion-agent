// Ties an MCP request's abort signal to plan execution (Stage 8b): a mutation
// not yet dispatched is refused, a dispatched one is asked to stop between
// host operations. Reads are never interrupted.
import { HOST_CONTRACT, agentError } from "@ae-motion-agent/contracts";
import { MotionAgentError } from "./errors";
import type { PlanHost } from "./plan-executor";

export function cancellable(host: PlanHost, signal: AbortSignal): PlanHost {
  return {
    async request(request, hostSessionId, timeoutMs) {
      if (!HOST_CONTRACT.methods[request.method].mutates)
        return host.request(request, hostSessionId, timeoutMs);
      if (signal.aborted)
        throw new MotionAgentError(
          agentError("CANCELLED", "The plan was cancelled before it reached After Effects.", {
            hint: "Nothing changed. Inspect again before a new plan."
          })
        );
      const stop = (): void => host.cancelMutation?.();
      signal.addEventListener("abort", stop, { once: true });
      try {
        return await host.request(request, hostSessionId, timeoutMs);
      } finally {
        signal.removeEventListener("abort", stop);
      }
    }
  };
}
