import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { callHost, hostScript } from "@ae-motion-agent/core/host-call";
import { agentError, errorResult, type HostRequest } from "@ae-motion-agent/contracts";

const request: HostRequest = { schemaVersion: 1, requestId: "req", method: "status", params: {} };
test("fixed JSX entry receives data, never executable request text", () => {
  let received = "";
  const script = hostScript(request);
  const result = runInNewContext(script, {
    $: {
      global: {
        AEMotionAgent: {
          execute(json: string) {
            received = json;
            return "ok";
          }
        }
      }
    }
  });
  assert.equal(result, "ok");
  assert.deepEqual(JSON.parse(received), request);
  assert.equal(runInNewContext(script, { $: { global: {} } }), "AEMOTIONAGENT_HOST_NOT_LOADED");
});
test("reject executable or extra fields before any evalScript dispatch", async () => {
  let calls = 0;
  const result = await callHost(
    {
      evalScript() {
        calls++;
      }
    },
    { ...request, params: { code: "app.newProject()" } } as unknown as HostRequest
  );
  assert.equal(calls, 0);
  assert.equal(result.error?.code, "VALIDATION_FAILED");
});
for (const raw of [
  "",
  "EvalScript error.",
  "not json",
  "null",
  "{}",
  "AEMOTIONAGENT_HOST_NOT_LOADED"
]) {
  test("host failure is not success: " + JSON.stringify(raw), async () => {
    const result = await callHost(
      {
        evalScript(_script, callback) {
          callback(raw);
        }
      },
      request
    );
    assert.equal(result.status, "error");
    assert.ok(result.error);
    assert.deepEqual(result.createdLayerIds, []);
  });
}
test("host callback correlation rejects another request's result", async () => {
  const wrong = errorResult("other", agentError("NO_ACTIVE_COMP", "No comp"));
  const result = await callHost(
    {
      evalScript(_script, callback) {
        callback(JSON.stringify(wrong));
      }
    },
    request
  );
  assert.equal(result.error?.code, "HOST_EXCEPTION");
});
test("valid host errors are returned intact without retry", async () => {
  let calls = 0;
  const expected = errorResult(request.requestId, agentError("NO_ACTIVE_COMP", "No comp"));
  const result = await callHost(
    {
      evalScript(_script, callback) {
        calls++;
        callback(JSON.stringify(expected));
      }
    },
    request
  );
  assert.deepEqual(result, expected);
  assert.equal(calls, 1);
});
const mutation: HostRequest = {
  schemaVersion: 1,
  requestId: "mutation",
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
for (const raw of [
  "",
  "EvalScript error.",
  "not json",
  JSON.stringify(errorResult("other", agentError("HOST_EXCEPTION", "Wrong request")))
])
  test("uncertain mutation callback flags unknown changes: " + raw, async () => {
    const result = await callHost(
      {
        evalScript(_script, callback) {
          callback(raw);
        }
      },
      mutation
    );
    assert.equal(result.error?.partialChanges, true);
    assert.match(result.error!.hint, /do not replay/);
  });
test("missing host is a known pre-mutation refusal", async () => {
  const result = await callHost(
    {
      evalScript(_script, callback) {
        callback("AEMOTIONAGENT_HOST_NOT_LOADED");
      }
    },
    mutation
  );
  assert.equal(result.error?.partialChanges, false);
});
test("synchronous mutation dispatch failure preserves uncertainty", async () => {
  const result = await callHost(
    {
      evalScript() {
        throw new Error("Dispatch failed");
      }
    },
    mutation
  );
  assert.equal(result.error?.partialChanges, true);
});
test("trusted partial results preserve failing index, IDs and revision without retry", async () => {
  const expected = {
    ...errorResult(
      "mutation",
      agentError("HOST_EXCEPTION", "Native failure", { partialChanges: true, operationIndex: 1 })
    ),
    status: "partial",
    createdLayerIds: [123],
    revision: "r1-next"
  };
  let calls = 0;
  const result = await callHost(
    {
      evalScript(_script, callback) {
        calls++;
        callback(JSON.stringify(expected));
      }
    },
    mutation
  );
  assert.deepEqual(result, expected);
  assert.equal(calls, 1);
});
test("synchronous CEP exception becomes a structured failure", async () => {
  const result = await callHost(
    {
      evalScript() {
        throw new Error("Native failure");
      }
    },
    request
  );
  assert.equal(result.error?.code, "HOST_EXCEPTION");
});
