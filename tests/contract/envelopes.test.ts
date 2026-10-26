import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import {
  BUILD_ID,
  LIMITS,
  PROTOCOL,
  VERSION,
  isBuildId,
  agentError,
  errorResult,
  frame,
  parseEnvelope,
  validateEnvelope,
  validateHostRequest,
  validateHostResult,
  type HostRequest,
  type HostResult
} from "@ae-motion-agent/contracts";

const request: HostRequest = { schemaVersion: 1, requestId: "req-1", method: "status", params: {} };
const token = "a".repeat(64); // Deliberately fake pairing for isolated test sockets.
test("round-trip every transport envelope", () => {
  const result: HostResult = {
    ...errorResult("req-1", agentError("HOST_EXCEPTION", "Test")),
    status: "ok"
  };
  delete result.error;
  for (const item of [
    frame("register", "reg-1", { role: "client", instanceId: "client-1", token, build: BUILD_ID }),
    frame("registered", "ack-1", { bridgeId: "bridge-1", build: BUILD_ID }, "reg-1"),
    frame("request", "req-1", { request, hostSessionId: "panel-1" }),
    frame("response", "result-1", { hostSessionId: "panel-1", result }, "req-1"),
    frame("error", "error-1", agentError("AE_NOT_CONNECTED", "Offline"), "req-1"),
    frame("ping", "ping-1", {}),
    frame("pong", "pong-1", {}, "ping-1")
  ])
    assert.deepEqual(parseEnvelope(JSON.stringify(item)), item);
});
for (const [label, patch] of [
  ["wrong version", { schemaVersion: 2 }],
  ["wrong protocol", { protocol: "figma-to-ae" }],
  ["unknown kind", { kind: "rawScript" }],
  ["invalid ID", { id: "bad\nID" }],
  ["extra envelope field", { code: "app.newProject()" }],
  ["missing params", { payload: { request: { ...request, params: undefined } } }],
  ["uncorrelated body", { payload: { request: { ...request, requestId: "other" } } }],
  ["unexpected replyTo", { replyTo: "other" }]
] as const)
  test("reject " + label, () =>
    assert.equal(
      validateEnvelope({ ...frame("request", request.requestId, { request }), ...patch }),
      false
    )
  );

for (const params of [
  { compId: -1 },
  { compId: 1.5 },
  { compId: "1" },
  { compId: null },
  { layerIds: [1, 1] },
  { layerIds: [0] },
  { layerIds: "selection" },
  { script: "app.newProject()" }
]) {
  test("invalid inspect params " + JSON.stringify(params), () =>
    assert.equal(validateHostRequest({ ...request, method: "inspectLayers", params }), false)
  );
}
test("implemented methods have strict bounded parameter contracts", () => {
  assert.ok(validateHostRequest({ ...request, method: "inspectComp", params: { compId: 12 } }));
  assert.ok(validateHostRequest({ ...request, method: "inspectLayers", params: { layerIds: [] } }));
  assert.ok(
    validateHostRequest({ ...request, method: "listFonts", params: { offset: 0, limit: 500 } })
  );
  assert.equal(
    validateHostRequest({ ...request, method: "listFonts", params: { limit: 501 } }),
    false
  );
  assert.equal(validateHostRequest({ ...request, method: "applyBatch", params: {} }), false);
  assert.equal(validateHostRequest({ ...request, method: "constructor" }), false);
});
test("payload size is UTF-8 bytes, not code units", () => {
  const text = JSON.stringify({
    ...frame("error", "err", agentError("HOST_EXCEPTION", "Test")),
    payload: { detail: "日".repeat(LIMITS.jsonBytes / 2) }
  });
  assert.throws(() => parseEnvelope(text), /payload limit/);
});
test("results require valid JSON, finite values and matched status/error", () => {
  const error = errorResult("req-1", agentError("HOST_EXCEPTION", "Test"));
  assert.ok(validateHostResult(error));
  assert.equal(validateHostResult({ ...error, error: undefined }), false);
  assert.equal(validateHostResult({ ...error, durationMs: Infinity }), false);
  assert.equal(validateHostResult({ ...error, createdLayerIds: [1, 1] }), false);
  assert.equal(validateHostResult({ ...error, data: JSON.parse('{"__proto__":{}}') }), false);
  assert.equal(validateHostResult({ ...error, status: "ok" }), false);
});
test("batch transport requires both revision and a pinned host session", () => {
  const batch = {
    schemaVersion: 1,
    requestId: "batch",
    method: "applyBatch",
    params: {
      batch: {
        schemaVersion: 1,
        taskId: "test",
        summary: "Set opacity",
        compId: 12,
        expectRevision: "r1-test",
        operations: [
          {
            op: "setProperty",
            layer: { id: 431 },
            path: ["ADBE Transform Group", "ADBE Opacity"],
            value: 50
          }
        ]
      }
    }
  };
  assert.ok(validateHostRequest(batch));
  assert.equal(
    validateEnvelope(frame("request", "batch", { request: batch as HostRequest })),
    false
  );
  assert.ok(
    validateEnvelope(
      frame("request", "batch", { request: batch as HostRequest, hostSessionId: "panel-1" })
    )
  );
  assert.equal(
    validateHostRequest({
      ...batch,
      params: { batch: { ...batch.params.batch, expectRevision: undefined } }
    }),
    false
  );
});
test("foreign protocol and registration secret shapes fail", () => {
  assert.equal(PROTOCOL, "ae-motion-agent/3");
  assert.equal(
    validateEnvelope({
      ...frame("request", request.requestId, { request }),
      protocol: "ae-motion-agent/1"
    }),
    false
  );
  assert.equal(
    validateEnvelope(
      frame("register", "reg", {
        role: "client",
        instanceId: "client",
        token: "short",
        build: BUILD_ID
      })
    ),
    false
  );
  assert.equal(
    validateEnvelope(frame("registered", "reg", { bridgeId: "bridge", build: BUILD_ID })),
    false
  );
});

test("the build ID pins version, protocol and host contract", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
  assert.equal(VERSION, pkg.version);
  assert.ok(isBuildId(BUILD_ID));
  assert.ok(BUILD_ID.startsWith(VERSION + "+"));
  for (const build of ["", "0.8.0", "0.8.0+XYZ", "0.8.0+1234567", 7])
    assert.equal(isBuildId(build), false);
  assert.equal(
    validateEnvelope(
      frame("register", "reg", {
        role: "panel",
        instanceId: "p",
        token: "c".repeat(64),
        build: "x"
      })
    ),
    false
  );
});
