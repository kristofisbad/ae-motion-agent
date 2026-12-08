// Startup/reuse pattern adapted from verified figma-to-ae 747a56d.
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket } from "ws";
import { BRIDGE_PORT, isId, isRecord, isToken, LIMITS } from "@ae-motion-agent/contracts";
import { AeBridgeClient, startBridge, type BridgeHandle } from "@ae-motion-agent/core";

export interface Pairing {
  schemaVersion: 1;
  port: number;
  token: string;
}
export interface Startup {
  state: "STARTED" | "OWNED_RUNNING" | "EXISTING_INSTANCE";
  port: number;
}
let owned: BridgeHandle | undefined;
let ownedToken: string | undefined;
let starting: Promise<Startup> | undefined;

export function readPairing(extensionPath: string): Pairing {
  const raw: unknown = JSON.parse(readFileSync(join(extensionPath, "pairing.json"), "utf8"));
  if (
    !isRecord(raw) ||
    raw.schemaVersion !== 1 ||
    raw.port !== BRIDGE_PORT ||
    !isToken(raw.token) ||
    Object.keys(raw).length !== 3
  )
    throw new Error("The panel is not paired. Reinstall the panel.");
  return { schemaVersion: 1, port: raw.port, token: raw.token };
}
export function instanceId(): string {
  return randomBytes(16).toString("hex");
}
export function createSocket(port: number): WebSocket {
  if (port !== BRIDGE_PORT) throw new Error("Invalid receiver port.");
  return new WebSocket("ws://127.0.0.1:" + port, {
    maxPayload: LIMITS.jsonBytes,
    handshakeTimeout: LIMITS.handshakeTimeoutMs
  });
}
export async function ensureBridge(pairing: Pairing): Promise<Startup> {
  if (owned?.isListening()) {
    if (ownedToken !== pairing.token || owned.port !== pairing.port)
      throw new Error("Close the old panel before changing pairing.");
    return { state: "OWNED_RUNNING", port: owned.port };
  }
  if (starting !== undefined) return starting;
  const attempt = startBridge({ port: pairing.port, token: pairing.token })
    .then((handle) => {
      owned = handle;
      ownedToken = pairing.token;
      return { state: "STARTED" as const, port: handle.port };
    })
    .catch(async (error: unknown) => {
      if (!isRecord(error) || error.code !== "EADDRINUSE") throw error;
      // A bound port is not proof of compatibility. Authenticate as a non-host.
      const probe = new AeBridgeClient({ port: pairing.port, token: pairing.token });
      try {
        await probe.connect();
      } finally {
        await probe.close();
      }
      return { state: "EXISTING_INSTANCE" as const, port: pairing.port };
    });
  starting = attempt;
  try {
    return await attempt;
  } finally {
    if (starting === attempt) starting = undefined;
  }
}
export async function shutdownOwnedBridge(): Promise<void> {
  const active = owned;
  owned = undefined;
  ownedToken = undefined;
  if (active?.isListening()) await active.close();
}

// Cancel markers (Stage 8b): the host checks for this file between operations.
// CEP Node's tmpdir and ExtendScript's Folder.temp are the same Windows %TEMP%.
const CANCEL_FOLDER = "ae-motion-agent-cancel";
function cancelMarker(requestId: string): string {
  if (!isId(requestId)) throw new Error("Invalid request ID.");
  return join(tmpdir(), CANCEL_FOLDER, requestId);
}
export function requestCancel(requestId: string): void {
  const path = cancelMarker(requestId);
  mkdirSync(join(tmpdir(), CANCEL_FOLDER), { recursive: true });
  writeFileSync(path, "");
}
export function clearCancel(requestId: string): void {
  rmSync(cancelMarker(requestId), { force: true });
}

export {
  allowAction,
  allowedCount,
  forgetAction,
  listActions,
  reviewAction,
  reviewPickedScript,
  setActionEnabled
} from "./actions";
