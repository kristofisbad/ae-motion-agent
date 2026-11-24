import assert from "node:assert/strict";
import { test } from "node:test";
import { createContext, runInContext } from "node:vm";
import type { HostResult } from "@ae-motion-agent/contracts";
import { hostSource } from "../fixtures/host-source";
import { nativeStub } from "../fixtures/native-stub";

function host() {
  const vm = createContext({});
  runInContext(nativeStub, vm);
  runInContext(hostSource(), vm);
  return (method: string, params: unknown): HostResult =>
    JSON.parse(
      runInContext(
        "$.global.AEMotionAgent.execute(" +
          JSON.stringify(
            JSON.stringify({ schemaVersion: 1, requestId: "preview", method, params })
          ) +
          ")",
        vm
      ) as string
    ) as HostResult;
}
const opacity = ["ADBE Transform Group", "ADBE Opacity"];

test("ES3 host validates preview overrides before touching the project", () => {
  const call = host();
  for (const overrides of [
    [],
    [{ layer: 1, property: opacity, value: 500 }],
    [{ layer: 1, property: ["ADBE Transform Group", "ADBE Nope"], value: 5 }],
    [{ layer: 1, property: ["ADBE Effect Parade", "0", "x"], value: 5 }],
    [{ layer: 1, property: ["ADBE Effect Parade", "1", "x"], value: { id: 2 } }],
    [
      { layer: 1, property: opacity, value: 5 },
      { layer: 1, property: opacity, value: 6 }
    ],
    [{ layer: 1, property: opacity, value: 5, extra: true }]
  ])
    assert.equal(
      call("renderPreview", { frames: [0], overrides }).error?.code,
      "VALIDATION_FAILED",
      JSON.stringify(overrides)
    );
  assert.equal(
    call("renderPreview", { frames: [0] }).error?.code,
    "VALIDATION_FAILED",
    "overrides are required"
  );
});

test("ES3 host refuses a layer outside the comp and a non-preview comp removal", () => {
  const call = host();
  assert.equal(
    call("renderPreview", {
      compId: 12,
      frames: [0],
      overrides: [{ layer: 424242, property: opacity, value: 5 }]
    }).error?.code,
    "LAYER_NOT_FOUND"
  );
  assert.equal(call("removePreview", { compId: 12 }).error?.code, "INVALID_VALUE");
  assert.equal(call("removePreview", { compId: 99999 }).error?.code, "COMP_NOT_FOUND");
});
