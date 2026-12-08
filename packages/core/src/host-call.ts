// Browser-safe boundary: the only dynamic portion of evalScript is URI-encoded JSON.
import {
  HOST_CONTRACT,
  LIMITS,
  agentError,
  errorResult,
  validateHostRequest,
  validateHostResult,
  type HostRequest,
  type HostResult,
  type PackCall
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
  const loads = packLoadSteps(request);
  return (
    "($.global.AEMotionAgent && $.global.AEMotionAgent.execute" +
    (loads.length > 0 ? " && $.global.AEMotionAgent.packLoad" : "") +
    ") ? (" +
    loads.map((step) => step + ", ").join("") +
    "$.global.AEMotionAgent.execute(decodeURIComponent(" +
    encoded +
    "))) : 'AEMOTIONAGENT_HOST_NOT_LOADED'"
  );
}

const literal = (text: string): string =>
  "decodeURIComponent(" + JSON.stringify(encodeURIComponent(text)) + ")";

// Stage 16 (D19): pack files must load at script top level, because
// $.evalFile inside a host function keeps their declarations local. For each
// approved pack in an applyBatch, the host first re-checks approval and the
// files (packLoad answers "load", "skip" or "refused: ..."); only on "load"
// does this top-level script run $.evalFile on the approved paths and report
// packLoaded (with a Motion Dock tool's global `actions`). Paths and pack data
// are URI-encoded JSON literals, never code.
function packLoadSteps(request: HostRequest): string[] {
  if (request.method !== "applyBatch") return [];
  const batch = (request.params as { batch?: { operations?: unknown[] } }).batch;
  const seen = new Set<string>();
  const steps: string[] = [];
  for (const op of batch?.operations ?? []) {
    const pack = (op as { op?: string; pack?: PackCall }).pack;
    if ((op as { op?: string }).op !== "ownerAction" || !pack) continue;
    const key = pack.id + ":" + pack.fingerprint;
    if (seen.has(key)) continue;
    seen.add(key);
    const packJson = literal(JSON.stringify(pack));
    steps.push(
      "($.global.AEMotionAgent.packLoad(" +
        packJson +
        ') === "load" ? (' +
        pack.files
          .filter((file) => file.run !== true)
          .map((file) => "$.evalFile(new File(" + literal(file.path) + ")), ")
          .join("") +
        "$.global.AEMotionAgent.packLoaded(" +
        packJson +
        ', typeof actions === "undefined" ? null : actions)) : 0)'
    );
  }
  return steps;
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
    const mutates = HOST_CONTRACT.methods[request.method].mutates;
    const unknown = {
      partialChanges: mutates,
      hint: mutates
        ? "The mutation outcome may be unknown. Inspect AE; do not replay."
        : "Check AE for a modal dialog and inspect again."
    };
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
                ...unknown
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
              agentError(
                "HOST_EXCEPTION",
                "AE returned malformed or uncorrelated host data.",
                unknown
              )
            )
          );
        }
      });
    } catch {
      resolve(
        errorResult(
          request.requestId,
          agentError("HOST_EXCEPTION", "CEP host dispatch failed.", unknown)
        )
      );
    }
  });
}
