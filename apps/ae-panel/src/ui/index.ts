import type { WebSocket } from "ws";
import { callHost, type CepHost } from "@ae-motion-agent/core/host-call";
import {
  BUILD_ID,
  LIMITS,
  VERSION,
  agentError,
  frame,
  parseEnvelope,
  type HostRequest
} from "@ae-motion-agent/contracts";
import type * as BridgeModule from "../bridge/embedded";
import { startChat } from "./chat";

declare global {
  interface Window {
    __adobe_cep__?: CepHost & { getSystemPath(name: string): string };
    require?: (name: string) => unknown;
    cep_node?: { require(name: string): unknown };
  }
}
const statusNode = document.querySelector<HTMLElement>("#status");
const taskNode = document.querySelector<HTMLElement>("#task");
const cancelNode = document.querySelector<HTMLButtonElement>("#cancel");
let bridge: typeof BridgeModule | undefined;
let socket: WebSocket | undefined;
let disposed = false;
let busy = false;
let applying: string | undefined;
let attempt = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | undefined;

function status(text: string, kind = "idle", detail = text): void {
  if (statusNode !== null) {
    statusNode.textContent = text;
    statusNode.dataset.kind = kind;
    statusNode.title = detail;
  }
}
function requireNode(name: string): unknown {
  const require = window.cep_node?.require ?? window.require;
  if (require === undefined) throw new Error("CEP Node is unavailable.");
  return require(name);
}
function extensionPath(): string {
  const raw = window.__adobe_cep__?.getSystemPath("extension");
  if (raw === undefined) throw new Error("CEP host API is unavailable.");
  return decodeURI(raw.replace(/^file:\/\/\//, ""));
}
function send(target: WebSocket, message: Parameters<typeof JSON.stringify>[0]): void {
  if (!disposed && target === socket && target.readyState === 1)
    target.send(JSON.stringify(message));
}
// Best-effort: the host stops before its next operation and reports partial.
function cancelApply(requestId: string): void {
  if (applying !== requestId) return;
  try {
    bridge?.requestCancel(requestId);
    if (taskNode !== null) taskNode.textContent = "Cancelling…";
    if (cancelNode !== null) cancelNode.disabled = true;
  } catch {
    if (taskNode !== null) taskNode.textContent = "Cancel failed; the plan continues.";
  }
}
function scheduleReconnect(): void {
  if (disposed || reconnectTimer !== undefined) return;
  const delay = Math.min(1000 * Math.pow(2, attempt++), 10_000);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = undefined;
    void connect();
  }, delay);
}
async function dispatch(target: WebSocket, sessionId: string, request: HostRequest): Promise<void> {
  if (busy) {
    send(
      target,
      frame(
        "error",
        bridge!.instanceId(),
        agentError("AE_BUSY", "The previous host call is still in flight."),
        request.requestId
      )
    );
    return;
  }
  const host = window.__adobe_cep__;
  if (host === undefined) {
    send(
      target,
      frame(
        "error",
        bridge!.instanceId(),
        agentError("UNSUPPORTED", "CEP host API is unavailable."),
        request.requestId
      )
    );
    return;
  }
  busy = true;
  if (request.method === "applyBatch") {
    applying = request.requestId;
    if (cancelNode !== null) {
      cancelNode.hidden = false;
      cancelNode.disabled = false;
    }
  }
  if (taskNode !== null)
    taskNode.textContent = request.method === "applyBatch" ? "Applying…" : "Inspecting…";
  const result = await callHost(host, request);
  // The fence is released only by AE's actual callback, not a client timeout.
  busy = false;
  if (applying === request.requestId) {
    applying = undefined;
    if (cancelNode !== null) cancelNode.hidden = true;
    try {
      bridge?.clearCancel(request.requestId);
    } catch {
      // A leftover marker names a finished request; npm run logs:clean removes it.
    }
  }
  send(
    target,
    frame("response", bridge!.instanceId(), { hostSessionId: sessionId, result }, request.requestId)
  );
  if (taskNode !== null)
    taskNode.textContent =
      result.status === "ok"
        ? request.method === "applyBatch"
          ? "Last task: " + request.params.batch.summary + "."
          : "Last task: " + request.method + "."
        : (result.error?.message ?? "Host call failed.");
}
async function connect(): Promise<void> {
  if (disposed) return;
  let opened: WebSocket | undefined;
  try {
    status("Connecting…");
    bridge ??= requireNode(extensionPath() + "/bridge/embedded.cjs") as typeof BridgeModule;
    const pairing = bridge.readPairing(extensionPath());
    const host = window.__adobe_cep__;
    if (host === undefined) throw new Error("CEP host API is unavailable.");
    const probe = await callHost(host, {
      schemaVersion: 1,
      requestId: bridge.instanceId(),
      method: "status",
      params: {}
    });
    if (probe.status !== "ok") throw new Error(probe.error?.message ?? "AE host is not ready.");
    await bridge.ensureBridge(pairing);
    if (disposed) {
      await bridge.shutdownOwnedBridge();
      return;
    }
    const sessionId = bridge.instanceId();
    const registrationId = bridge.instanceId();
    opened = bridge.createSocket(pairing.port);
    socket = opened;
    const current = opened;
    const handshake = setTimeout(() => {
      status("● Error — pairing timed out", "error");
      current.terminate();
    }, LIMITS.handshakeTimeoutMs);
    current.on("open", () =>
      send(
        current,
        frame("register", registrationId, {
          role: "panel",
          instanceId: sessionId,
          token: pairing.token,
          build: BUILD_ID
        })
      )
    );
    current.on("message", (raw, binary) => {
      if (disposed || socket !== current) return;
      try {
        if (binary) throw new Error("Unexpected binary message.");
        const message = parseEnvelope(raw.toString());
        if (message.kind === "registered" && message.replyTo === registrationId) {
          clearTimeout(handshake);
          attempt = 0;
          status("● Connected · v" + VERSION, "ok", "Build " + BUILD_ID);
        } else if (message.kind === "request") {
          void dispatch(current, sessionId, message.payload.request);
        } else if (message.kind === "cancel") {
          cancelApply(message.payload.requestId);
        } else if (message.kind === "error") {
          status("● Error — " + message.payload.message, "error", message.payload.hint);
        }
      } catch {
        status("● Error — incompatible bridge", "error");
        current.terminate();
      }
    });
    current.on("error", () => {
      status("● Error — bridge unavailable", "error");
    });
    current.on("close", () => {
      clearTimeout(handshake);
      if (socket === current) {
        socket = undefined;
        status("● Disconnected");
        scheduleReconnect();
      }
    });
  } catch (error) {
    opened?.terminate();
    status(
      "● Error — " + (error instanceof Error ? error.message : "Panel startup failed."),
      "error"
    );
    scheduleReconnect();
  }
}
window.addEventListener("beforeunload", () => {
  disposed = true;
  if (reconnectTimer !== undefined) clearTimeout(reconnectTimer);
  socket?.terminate();
  void bridge?.shutdownOwnedBridge();
});
cancelNode?.addEventListener("click", () => {
  if (applying !== undefined) cancelApply(applying);
});
void connect();
try {
  startChat(requireNode, extensionPath());
} catch {
  // The connection status above still works without the chat.
}
