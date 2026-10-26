import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import {
  BUILD_ID,
  VERSION,
  agentError,
  errorResult,
  frame,
  parseEnvelope,
  type Envelope,
  type HostResult
} from "@ae-motion-agent/contracts";

const nextTick = () => new Promise<void>((resolve) => setImmediate(resolve));
async function fixture() {
  const bundle = await build({
    entryPoints: ["apps/ae-panel/src/ui/index.ts"],
    bundle: true,
    write: false,
    platform: "browser",
    target: "chrome99",
    format: "iife"
  });
  const status = { textContent: "", dataset: { kind: "" }, title: "" };
  const task = { textContent: "" };
  let serial = 0,
    closed = 0,
    shutdown = 0,
    hostCalls = 0;
  let release: (() => void) | undefined;
  const lifecycle = new Map<string, () => void>();
  const sent: Envelope[] = [];
  class Socket extends EventEmitter {
    readyState = 1;
    send(text: string): void {
      const message = parseEnvelope(text);
      sent.push(message);
      if (message.kind === "register")
        queueMicrotask(() =>
          this.emit(
            "message",
            JSON.stringify(
              frame("registered", "registered", { bridgeId: "bridge", build: BUILD_ID }, message.id)
            ),
            false
          )
        );
    }
    terminate(): void {
      if (this.readyState === 3) return;
      this.readyState = 3;
      closed++;
      this.emit("close");
    }
  }
  const socket = new Socket();
  const bridge = {
    instanceId() {
      return "mock-" + ++serial;
    },
    readPairing() {
      return { schemaVersion: 1, port: 38422, token: "e".repeat(64) };
    },
    async ensureBridge() {
      return { state: "STARTED", port: 38422 };
    },
    createSocket() {
      queueMicrotask(() => socket.emit("open"));
      return socket;
    },
    async shutdownOwnedBridge() {
      shutdown++;
    }
  };
  const window = {
    require() {
      return bridge;
    },
    __adobe_cep__: {
      getSystemPath() {
        return "file:///C:/CEP/AE%20Motion%20Agent";
      },
      evalScript(script: string, callback: (raw: string) => void) {
        let requestId = "";
        hostCalls++;
        const result: string = runInNewContext(script, {
          $: {
            global: {
              AEMotionAgent: {
                execute(json: string) {
                  requestId = (JSON.parse(json) as { requestId: string }).requestId;
                  const value: HostResult = errorResult(
                    requestId,
                    agentError("HOST_EXCEPTION", "test")
                  );
                  delete value.error;
                  value.status = "ok";
                  value.data = { aeVersion: "fake" };
                  return JSON.stringify(value);
                }
              }
            }
          }
        });
        if (requestId === "slow") release = () => callback(result);
        else callback(result);
      }
    },
    addEventListener(name: string, callback: () => void) {
      lifecycle.set(name, callback);
    }
  };
  runInNewContext(bundle.outputFiles[0]!.text, {
    window,
    document: {
      querySelector(selector: string) {
        return selector === "#status" ? status : task;
      }
    },
    TextEncoder,
    setTimeout,
    clearTimeout
  });
  for (let i = 0; i < 5; i++) await nextTick();
  function request(requestId: string): void {
    socket.emit(
      "message",
      JSON.stringify(
        frame("request", requestId, {
          request: { schemaVersion: 1, requestId, method: "status", params: {} }
        })
      ),
      false
    );
  }
  return {
    status,
    task,
    sent,
    request,
    release: () => release?.(),
    calls: () => hostCalls,
    dispose: () => lifecycle.get("beforeunload")?.(),
    counts: () => ({ closed, shutdown })
  };
}
test("actual browser bundle pairs, shows Connected, and shuts down only its owned bridge", async () => {
  const f = await fixture();
  assert.equal(f.status.textContent, "● Connected · v" + VERSION);
  assert.equal(f.status.dataset.kind, "ok");
  assert.equal(f.sent[0]!.kind, "register");
  f.dispose();
  await nextTick();
  assert.deepEqual(f.counts(), { closed: 1, shutdown: 1 });
});
test("panel forwards the actual fixed host call and reports last task", async () => {
  const f = await fixture();
  try {
    f.request("inspect");
    await nextTick();
    const response = f.sent.find((item) => item.kind === "response");
    assert.equal(response?.kind, "response");
    if (response?.kind === "response") {
      assert.equal(response.replyTo, "inspect");
      assert.equal(response.payload.result.requestId, "inspect");
    }
    assert.equal(f.task.textContent, "Last task: status.");
    const html = readFileSync("apps/ae-panel/src/ui/index.html", "utf8");
    assert.match(html, /aria-live="polite"/);
    // Stage 6: the only controls are the chat composer (one textarea, Send, Stop).
    assert.doesNotMatch(html, /<input|<select/i);
    assert.equal(html.match(/<textarea/g)?.length, 1);
    assert.equal(html.match(/<button/g)?.length, 2);
    assert.match(html, /img-src data:/);
    assert.match(html, /connect-src 'none'/);
  } finally {
    f.dispose();
  }
});
test("panel keeps the busy fence until AE's real callback, including after a caller timeout", async () => {
  const f = await fixture();
  try {
    f.request("slow");
    f.request("second");
    await nextTick();
    const busy = f.sent.find((item) => item.kind === "error");
    assert.equal(busy?.kind, "error");
    if (busy?.kind === "error") assert.equal(busy.payload.code, "AE_BUSY");
    assert.equal(f.calls(), 2); // one startup probe, one slow call, no second dispatch
    f.release();
    await nextTick();
    f.request("third");
    await nextTick();
    assert.equal(f.calls(), 3);
  } finally {
    f.dispose();
  }
});
