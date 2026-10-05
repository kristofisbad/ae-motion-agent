import assert from "node:assert/strict";
import { test } from "node:test";
import { createContext, runInContext } from "node:vm";
import {
  batchProblem,
  temporalKey,
  validateHostResult,
  type BatchOperation,
  type HostBatch,
  type HostResult,
  type PropertyAlias,
  PROPERTY_ALIASES,
  EASE_CLASSES
} from "@ae-motion-agent/contracts";
import { hostSource } from "../fixtures/host-source";
import { nativeStub } from "../fixtures/native-stub";
const position = PROPERTY_ALIASES.position;
function fixture() {
  const context = createContext({});
  runInContext(nativeStub, context);
  runInContext(hostSource(), context);
  const evaluate = (source: string): unknown => runInContext(source, context) as unknown;
  const call = (method: string, params: unknown = {}): HostResult => {
    const json = JSON.stringify({ schemaVersion: 1, requestId: "plan-host", method, params });
    const result: unknown = JSON.parse(
      evaluate("$.global.AEMotionAgent.execute(" + JSON.stringify(json) + ")") as string
    );
    assert.ok(validateHostResult(result), JSON.stringify(result));
    return result;
  };
  const batch = (operations: BatchOperation[]): HostBatch => ({
    schemaVersion: 1,
    taskId: "plan_host",
    summary: "Plan boundary check",
    compId: 12,
    expectRevision: call("inspectComp").revision!,
    operations
  });
  const apply = (operations: BatchOperation[]) => call("applyBatch", { batch: batch(operations) });
  return { evaluate, call, batch, apply };
}
const create: BatchOperation = {
  op: "createShape",
  ref: "card",
  name: "Card",
  shape: "rect",
  size: [100, 100],
  fill: [0, 0, 1],
  position: [300, 400]
};
for (const property of Object.keys(PROPERTY_ALIASES) as PropertyAlias[])
  for (const ease of EASE_CLASSES.slice(2))
    test(
      "ES3 host applies " + property + "/" + ease + " with correct native ease dimensions",
      () => {
        const f = fixture(),
          path = PROPERTY_ALIASES[property],
          value =
            property === "opacity" || property === "rotation"
              ? 50
              : ([100, 200] as [number, number]);
        const result = f.apply([
          {
            op: "setKeyframes",
            layer: { id: 431 },
            path,
            keys: [temporalKey({ frame: 0, value, ease }, path)]
          }
        ]);
        assert.equal(result.status, "ok", result.error?.message);
        assert.equal(f.evaluate("groupDepth"), 0);
        const label = JSON.stringify(path[1]);
        assert.equal(
          f.evaluate("user.transforms[" + label + "].keys[0].incoming"),
          ease === "easeOut" ? "linear" : "bezier"
        );
        assert.equal(
          f.evaluate("user.transforms[" + label + "].keys[0].outgoing"),
          ease === "easeIn" ? "linear" : "bezier"
        );
        assert.equal(
          f.evaluate("user.transforms[" + label + "].keys[0].incomingEase.length"),
          property === "scale" ? 3 : 1
        );
        assert.equal(f.evaluate("user.transforms[" + label + "].keys[0].incomingEase[0].speed"), 0);
        assert.equal(
          f.evaluate("user.transforms[" + label + "].keys[0].incomingEase[0].influence"),
          100 / 3
        );
        assert.equal(f.evaluate("user.transforms[" + label + "].keys[0].autoBezier"), false);
        assert.equal(f.evaluate("user.transforms[" + label + "].keys[0].continuous"), false);
      }
    );
test("local-preserving parenting and detaching do not rewrite native transform values or user comments", () => {
  const f = fixture(),
    before = f.evaluate("JSON.stringify(user.transforms['ADBE Position'].value)");
  const result = f.apply([
    create,
    { op: "setParent", layer: { id: 431 }, parent: { ref: "card" } }
  ]);
  assert.equal(result.status, "ok", result.error?.message);
  assert.equal(f.evaluate("user.parent.id"), result.createdLayerIds[0]);
  assert.equal(f.evaluate("JSON.stringify(user.transforms['ADBE Position'].value)"), before);
  assert.equal(f.evaluate("user.comment"), "Never change this");
  assert.equal(f.evaluate("user.selected"), true);
  assert.equal(f.apply([{ op: "setParent", layer: { id: 431 }, parent: null }]).status, "ok");
  assert.equal(f.evaluate("user.parent"), null);
});
for (const comment of [
  "Never change this",
  "MY_AEMotionAgent:v1 task=other",
  "AEMotionAgent:v0 task=old",
  "AEMotionAgent:v1 task=owned suffix"
])
  test("native deletion refuses non-exact ownership " + comment, () => {
    const f = fixture();
    f.evaluate("user.comment=" + JSON.stringify(comment));
    const result = f.apply([create, { op: "delete", layer: { id: 431 } }]);
    assert.equal(result.error?.code, "UNSUPPORTED");
    assert.equal(result.error?.operationIndex, 1);
    assert.equal(result.error?.partialChanges, false);
    assert.equal(f.evaluate("events.length"), 0);
    assert.equal(f.evaluate("allLayers.length"), 1);
  });
test("owned selected deletion is explicit, undoable, and does not restore a deleted selection ID", () => {
  const f = fixture();
  f.evaluate("user.comment='Owner note\\nAEMotionAgent:v1 task=owned'");
  const result = f.apply([{ op: "delete", layer: { id: 431 } }]);
  assert.equal(result.status, "ok", result.error?.message);
  assert.deepEqual(result.changedLayerIds, [431]);
  assert.equal(f.evaluate("allLayers.length"), 0);
  assert.equal(f.evaluate("groupDepth"), 0);
  assert.equal(f.evaluate("events.join(',')"), "begin,delete,end");
});
for (const [operations, code, index] of [
  [
    [
      create,
      { op: "setParent", layer: { id: 431 }, parent: { ref: "card" } },
      { op: "setParent", layer: { ref: "card" }, parent: { id: 431 } }
    ],
    "INVALID_VALUE",
    2
  ],
  [
    [
      create,
      { op: "setParent", layer: { id: 431 }, parent: { ref: "card" } },
      { op: "delete", layer: { ref: "card" } }
    ],
    "INVALID_VALUE",
    2
  ],
  [
    [
      create,
      { op: "delete", layer: { ref: "card" } },
      { op: "setProperty", layer: { ref: "card" }, path: position, value: [1, 2] }
    ],
    "LAYER_NOT_FOUND",
    2
  ],
  [
    [
      create,
      { op: "delete", layer: { ref: "card" } },
      { op: "setParent", layer: { id: 431 }, parent: { ref: "card" } }
    ],
    "LAYER_NOT_FOUND",
    2
  ],
  [[create, { op: "setParent", layer: { id: 431 }, parent: { id: 999 } }], "LAYER_NOT_FOUND", 1]
] as const)
  test("native graph preflight refuses " + code + " at " + index + " before creation", () => {
    const f = fixture(),
      result = f.apply(structuredClone([...operations]) as BatchOperation[]);
    assert.equal(result.error?.code, code);
    assert.equal(result.error?.operationIndex, index);
    assert.equal(result.error?.partialChanges, false);
    assert.equal(f.evaluate("events.length"), 0);
  });
for (const setup of [
  "delete user.setParentWithJump",
  "delete user.transforms['ADBE Position'].setTemporalEaseAtKey",
  "delete user.transforms['ADBE Position'].setTemporalContinuousAtKey",
  "KeyframeEase=undefined"
])
  test("native required capability refusal: " + setup, () => {
    const f = fixture();
    f.evaluate(setup);
    const op: BatchOperation = setup.includes("Parent")
      ? { op: "setParent", layer: { id: 431 }, parent: { ref: "card" } }
      : {
          op: "setKeyframes",
          layer: { id: 431 },
          path: position,
          keys: [temporalKey({ frame: 0, value: [1, 2], ease: "ease" }, position)]
        };
    const result = f.apply([create, op]);
    assert.equal(result.error?.code, "UNSUPPORTED");
    assert.equal(result.error?.partialChanges, false);
    assert.equal(f.evaluate("events.length"), 0);
  });
for (const label of ["parent", "delete", "position:ease"])
  test("forced new native " + label + " failure balances group and reports partial", () => {
    const f = fixture();
    f.evaluate("user.comment='AEMotionAgent:v1 task=owned';failAt=" + JSON.stringify(label));
    const op: BatchOperation =
      label === "parent"
        ? { op: "setParent", layer: { id: 431 }, parent: { ref: "card" } }
        : label === "delete"
          ? { op: "delete", layer: { id: 431 } }
          : {
              op: "setKeyframes",
              layer: { id: 431 },
              path: position,
              keys: [temporalKey({ frame: 0, value: [1, 2], ease: "ease" }, position)]
            };
    const result = f.apply([create, op]);
    assert.equal(result.status, "partial");
    assert.equal(result.error?.operationIndex, 1);
    assert.equal(result.error?.partialChanges, true);
    assert.equal(f.evaluate("groupDepth"), 0);
    assert.match(result.error!.hint, /do not replay/);
  });
test("Node and ES3 agree on malformed temporal descriptors", () => {
  for (const patch of [
    { incoming: [] },
    { incoming: [{ speed: NaN, influence: 33 }] },
    { incoming: [{ speed: 0, influence: 0 }] },
    { incoming: [{ speed: -1, influence: 33 }] },
    { outgoing: [{ speed: 0, influence: 101 }] },
    { inInterpolation: ["linear"] },
    { inInterpolation: "hold" },
    {
      incoming: [
        { speed: 0, influence: 33 },
        { speed: 0, influence: 33 }
      ]
    },
    { outgoing: [{ speed: 0, influence: 33, code: "evil" }] }
  ]) {
    const f = fixture(),
      key = { ...temporalKey({ frame: 0, value: [1, 2], ease: "ease" }, position), ...patch };
    const batch = f.batch([
      { op: "setKeyframes", layer: { id: 431 }, path: position, keys: [key] } as BatchOperation
    ]);
    const wire: unknown = JSON.parse(JSON.stringify(batch));
    const issue = batchProblem(wire);
    assert.ok(issue);
    const result = f.call("applyBatch", { batch: wire });
    assert.equal(result.error?.code, issue.code);
    assert.equal(result.error?.operationIndex, issue.operationIndex);
    assert.equal(f.evaluate("events.length"), 0);
  }
});
