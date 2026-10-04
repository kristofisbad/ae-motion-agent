// Browser-safe boundary: the only dynamic portion of evalScript is URI-encoded JSON.
import {
  LIMITS,
  agentError,
  errorResult,
  validateHostRequest,
  validateHostResult,
  type HostRequest,
  type HostResult
} from "@ae-motion-agent/contracts";

export interface CepHost {
  evalScript(script: string, callback: (raw: string) => void): void;
}
export function hostScript(request: HostRequest): string {
  if (!validateHostRequest(request)) throw new Error("Invalid host request.");
  const json = JSON.stringify(request);
  if (new TextEncoder().encode(json).byteLength > LIMITS.jsonBytes)
    throw new Error("Host request exceeds the payload limit.");
  const encoded = JSON.stringify(encodeURIComponent(json));
  return (
    "($.global.AEMotionAgent && $.global.AEMotionAgent.execute) ? $.global.AEMotionAgent.execute(decodeURIComponent(" +
    encoded +
    ")) : 'AEMOTIONAGENT_HOST_NOT_LOADED'"
  );
}
export function callHost(host: CepHost, request: HostRequest): Promise<HostResult> {
  // No timeout here: freeing the in-host busy fence before the real callback is
  // unsafe. The bridge/client report timeouts without replaying or cancelling AE.
  return new Promise<HostResult>((resolve) => {
    let script: string;
    try {
      script = hostScript(request);
    } catch {
      resolve(
        errorResult(
          request.requestId,
          agentError("VALIDATION_FAILED", "Host request was rejected before dispatch.")
        )
      );
      return;
    }
    try {
      host.evalScript(script, (raw) => {
        if (raw === "AEMOTIONAGENT_HOST_NOT_LOADED") {
          resolve(
            errorResult(
              request.requestId,
              agentError("UNSUPPORTED", "AE host module is not loaded.", {
                hint: "Reopen the installed AE Motion Agent panel."
              })
            )
          );
          return;
        }
        if (raw === "" || /^EvalScript error/i.test(raw)) {
          resolve(
            errorResult(
              request.requestId,
              agentError("HOST_EXCEPTION", "AE could not evaluate the fixed host entry.", {
                hint: "Check AE for a modal dialog; do not replay a mutation."
              })
            )
          );
          return;
        }
        try {
          if (new TextEncoder().encode(raw).byteLength > LIMITS.jsonBytes)
            throw new Error("Response too large.");
          const result: unknown = JSON.parse(raw);
          if (!validateHostResult(result) || result.requestId !== request.requestId)
            throw new Error("Invalid result.");
          resolve(result);
        } catch {
          resolve(
            errorResult(
              request.requestId,
              agentError("HOST_EXCEPTION", "AE returned malformed or uncorrelated host data.")
            )
          );
        }
      });
    } catch {
      resolve(
        errorResult(request.requestId, agentError("HOST_EXCEPTION", "CEP host dispatch failed."))
      );
    }
  });
}
