import { randomBytes } from "node:crypto";
import { WebSocket } from "ws";
import {
  BRIDGE_PORT,
  LIMITS,
  agentError,
  frame,
  isToken,
  parseEnvelope,
  validateHostRequest,
  type Envelope,
  type HostMethod,
  type HostParams,
  type HostReply,
  type HostRequest
} from "@ae-motion-agent/contracts";
import { MotionAgentError } from "./errors";

export interface ClientOptions {
  token: string;
  port?: number;
  timeoutMs?: number;
  handshakeTimeoutMs?: number;
}
interface Pending {
  timer: ReturnType<typeof setTimeout>;
  resolve(message: Envelope): void;
  reject(error: Error): void;
}
function id(): string {
  return randomBytes(16).toString("hex");
}

export class AeBridgeClient {
  private socket: WebSocket | undefined;
  private connecting: Promise<void> | undefined;
  private readonly pending = new Map<string, Pending>();
  private readonly options: ClientOptions;
  readonly instanceId = id();
  bridgeId: string | undefined;

  constructor(options: ClientOptions) {
    if (!isToken(options.token)) throw new Error("Invalid pairing token.");
    const port = options.port ?? BRIDGE_PORT;
    if (!Number.isInteger(port) || port < 1 || port > 65535 || port === 38421)
      throw new Error("Invalid or reserved bridge port.");
    for (const value of [options.timeoutMs, options.handshakeTimeoutMs]) {
      if (value !== undefined && (!Number.isFinite(value) || value < 1))
        throw new Error("Client timeouts must be positive.");
    }
    this.options = { ...options, port };
  }
  private failPending(error: Error): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }
  async connect(): Promise<void> {
    if (this.connecting !== undefined) return this.connecting;
    if (this.socket?.readyState === WebSocket.OPEN) return;
    const socket = new WebSocket("ws://127.0.0.1:" + this.options.port, {
      handshakeTimeout: this.options.handshakeTimeoutMs ?? LIMITS.handshakeTimeoutMs,
      maxPayload: LIMITS.jsonBytes
    });
    this.socket = socket;
    socket.on("error", () => {
      if (this.socket === socket)
        this.failPending(
          new MotionAgentError(
            agentError("AE_NOT_CONNECTED", "The loopback bridge is unavailable.")
          )
        );
    });
    socket.on("close", () => {
      if (this.socket !== socket) return;
      this.socket = undefined;
      this.bridgeId = undefined;
      this.failPending(
        new MotionAgentError(
          agentError("AE_NOT_CONNECTED", "The bridge disconnected; no request was replayed.")
        )
      );
    });
    socket.on("message", (raw, binary) => {
      if (this.socket !== socket) return;
      try {
        if (binary) throw new Error("Unexpected binary response.");
        const message = parseEnvelope(raw.toString());
        if (!("replyTo" in message) || message.replyTo === undefined) return;
        const pending = this.pending.get(message.replyTo);
        if (pending === undefined) return;
        this.pending.delete(message.replyTo);
        clearTimeout(pending.timer);
        if (message.kind === "error") pending.reject(new MotionAgentError(message.payload));
        else pending.resolve(message);
      } catch {
        this.failPending(
          new MotionAgentError(agentError("PROTOCOL_MISMATCH", "The bridge returned invalid data."))
        );
        socket.terminate();
      }
    });
    const attempt = (async () => {
      await new Promise<void>((resolve, reject) => {
        const failed = (): void =>
          reject(
            new MotionAgentError(
              agentError("AE_NOT_CONNECTED", "Open the paired AE Motion Agent panel first.")
            )
          );
        socket.once("error", failed);
        socket.once("close", failed);
        socket.once("open", () => {
          socket.removeListener("error", failed);
          socket.removeListener("close", failed);
          resolve();
        });
      });
      const registration = frame("register", id(), {
        role: "client",
        instanceId: this.instanceId,
        token: this.options.token
      });
      const reply = await this.exchange(
        registration,
        this.options.handshakeTimeoutMs ?? LIMITS.handshakeTimeoutMs
      );
      if (reply.kind !== "registered")
        throw new MotionAgentError(
          agentError("PROTOCOL_MISMATCH", "Unexpected bridge registration reply.")
        );
      this.bridgeId = reply.payload.bridgeId;
    })();
    this.connecting = attempt;
    try {
      await attempt;
    } catch (error) {
      socket.terminate();
      throw error;
    } finally {
      if (this.connecting === attempt) this.connecting = undefined;
    }
  }
  private exchange(message: Envelope, timeoutMs: number): Promise<Envelope> {
    const socket = this.socket;
    if (socket?.readyState !== WebSocket.OPEN)
      return Promise.reject(
        new MotionAgentError(agentError("AE_NOT_CONNECTED", "Bridge is disconnected."))
      );
    const text = JSON.stringify(message);
    if (Buffer.byteLength(text) > LIMITS.jsonBytes)
      return Promise.reject(
        new MotionAgentError(agentError("LIMIT_EXCEEDED", "Request exceeds the payload limit."))
      );
    if (this.pending.has(message.id))
      return Promise.reject(
        new MotionAgentError(agentError("VALIDATION_FAILED", "Request ID is already in flight."))
      );
    return new Promise<Envelope>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(message.id);
        reject(
          new MotionAgentError(
            agentError("TIMEOUT", "Request timed out; it was not replayed.", {
              hint: "Check the AE panel. Inspect before issuing a new request."
            })
          )
        );
      }, timeoutMs);
      this.pending.set(message.id, { timer, resolve, reject });
      socket.send(text, (error) => {
        // Node writable callbacks may report success as null or undefined.
        if (error == null) return;
        const pending = this.pending.get(message.id);
        if (pending !== undefined) {
          this.pending.delete(message.id);
          clearTimeout(timer);
          reject(
            new MotionAgentError(agentError("AE_NOT_CONNECTED", "Request could not be sent."))
          );
        }
      });
    });
  }
  async request(request: HostRequest, hostSessionId?: string): Promise<HostReply> {
    if (!validateHostRequest(request))
      throw new MotionAgentError(agentError("VALIDATION_FAILED", "Invalid host request."));
    // Reconnect only before a NEW request. No failed/in-flight request is replayed.
    await this.connect();
    const reply = await this.exchange(
      frame("request", request.requestId, {
        request,
        ...(hostSessionId === undefined ? {} : { hostSessionId })
      }),
      this.options.timeoutMs ?? LIMITS.requestTimeoutMs
    );
    if (reply.kind !== "response")
      throw new MotionAgentError(agentError("PROTOCOL_MISMATCH", "Unexpected host reply."));
    return reply.payload;
  }
  call<M extends HostMethod>(
    method: M,
    params: HostParams[M],
    hostSessionId?: string
  ): Promise<HostReply> {
    return this.request(
      { schemaVersion: 1, requestId: id(), method, params } as HostRequest,
      hostSessionId
    );
  }
  async close(): Promise<void> {
    const socket = this.socket;
    this.socket = undefined;
    this.bridgeId = undefined;
    this.failPending(
      new MotionAgentError(
        agentError("AE_NOT_CONNECTED", "Client closed; requests were not replayed.")
      )
    );
    if (socket !== undefined && socket.readyState !== WebSocket.CLOSED) {
      await new Promise<void>((resolve) => {
        socket.once("close", resolve);
        socket.terminate();
      });
    }
  }
}
