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

test("pack batches load approved files at top level only when the host says load", () => {
  const pack = {
    id: "fader",
    fingerprint: "a".repeat(64),
    kind: "pack" as const,
    needs: [],
    files: [
      { path: "C:\\packs\\fa der\\main.jsx", bytes: 1, modified: 1000 },
      { path: "C:\\packs\\fa der\\sort.jsx", bytes: 1, modified: 1000, run: true as const }
    ],
    call: "Fader.fadeIn",
    args: "none" as const,
    params: [],
    minTargets: 0,
    maxTargets: 5
  };
  const batchRequest = {
    schemaVersion: 1,
    requestId: "req2",
    method: "applyBatch",
    params: {
      batch: {
        schemaVersion: 1,
        taskId: "p_1",
        summary: "pack",
        compId: 12,
        expectRevision: "r1-abc",
        operations: [
          {
            op: "ownerAction",
            action: "pack.fader.fadeIn",
            targets: [],
            ref: null,
            name: null,
            params: {},
            pack
          },
          {
            op: "ownerAction",
            action: "pack.fader.fadeIn",
            targets: [],
            ref: null,
            name: null,
            params: {},
            pack
          }
        ]
      }
    }
  } as unknown as HostRequest;
  const script = hostScript(batchRequest);
  assert.ok(!script.includes("fa der"), "paths are encoded literals, never raw text");
  // Run files are checked with the pack but only ever run by their action.
  for (const answer of ["load", "skip", "refused: not approved"]) {
    const events: string[] = [];
    const result = runInNewContext(script, {
      $: {
        global: {
          AEMotionAgent: {
            packLoad(json: string) {
              events.push("check:" + JSON.parse(json).id);
              return answer;
            },
            packLoaded(json: string, actions: unknown) {
              events.push("loaded:" + JSON.parse(json).fingerprint.length + ":" + String(actions));
              return "ok";
            },
            execute() {
              events.push("execute");
              return "ok";
            }
          }
        },
        evalFile(file: { path: string }) {
          events.push("evalFile:" + file.path);
        }
      },
      File: function (this: { path: string }, path: string) {
        this.path = path;
      }
    });
    assert.equal(result, "ok");
    assert.deepEqual(
      events,
      answer === "load"
        ? ["check:fader", "evalFile:C:\\packs\\fa der\\main.jsx", "loaded:64:null", "execute"]
        : ["check:fader", "execute"],
      answer
    );
  }
  assert.equal(
    runInNewContext(script, { $: { global: { AEMotionAgent: { execute: () => "ok" } } } }),
    "AEMOTIONAGENT_HOST_NOT_LOADED",
    "an older host without packLoad is refused, not half-run"
  );
});
