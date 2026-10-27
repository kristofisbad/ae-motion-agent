import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BATCH_CONTRACT,
  EDIT_PLAN_SCHEMA,
  planProblem,
  validateToolResult,
  type PlanOperation
} from "@ae-motion-agent/contracts";
import { applyPlan, capturePlanContext, validatePlan } from "@ae-motion-agent/core";
import { card, editPlan } from "../fixtures/plans";
import { FakeAe } from "./fake-ae";

const owned = "AEMotionAgent:v1 task=earlier";
type Data = { createdRefs: Record<string, number>; createdSourceRefs: Record<string, number> };

async function apply(ae: FakeAe, operations: PlanOperation[]) {
  const context = await capturePlanContext(ae, 12);
  const result = await applyPlan(ae, editPlan(context, operations), context, {
    requestId: "switches"
  });
  assert.ok(validateToolResult(result));
  return result;
}
async function refusal(ae: FakeAe, operations: PlanOperation[]) {
  const context = await capturePlanContext(ae, 12);
  return validatePlan(editPlan(context, operations), context);
}

test("adjustment layers, blend modes, visibility and mattes apply in one plan", async () => {
  const ae = new FakeAe();
  const result = await apply(ae, [
    { ...card, ref: "map" },
    { ...card, ref: "art" },
    { op: "createAdjustment", ref: "grade", name: "Grade" },
    { op: "setBlendMode", layer: { ref: "art" }, mode: "screen" },
    { op: "setLayerEnabled", layer: { ref: "map" }, enabled: false },
    { op: "setTrackMatte", layer: { ref: "art" }, matte: { ref: "map" }, type: "lumaInverted" }
  ]);
  assert.equal(result.status, "ok", result.error?.message);
  const data = result.data as Data,
    comp = ae.comps.get(12)!,
    find = (ref: string) => comp.layers.find((layer) => layer.id === data.createdRefs[ref])!;
  const grade = find("grade");
  assert.equal(grade.adjustment, true);
  assert.equal(grade.name, "Grade");
  // Comp-size solid, centered; its source is a recorded created item.
  assert.deepEqual(
    grade.properties.filter((p) => p.path[1] !== "ADBE Scale").map((p) => p.value),
    [[960, 540], [960, 540], 0, 100]
  );
  assert.ok(data.createdSourceRefs.grade);
  assert.equal(find("art").blendMode, "screen");
  assert.equal(find("map").enabled, false);
  assert.deepEqual(find("art").trackMatte, { layerId: find("map").id, type: "lumaInverted" });

  // The summary and the plan context both report the new state.
  const context = await capturePlanContext(ae, 12);
  const art = context.layers.find((layer) => layer.id === find("art").id)!;
  assert.deepEqual(art.trackMatte, { layerId: find("map").id, type: "lumaInverted" });
  const summary = (await ae.request({
    schemaVersion: 1,
    requestId: "summary",
    method: "inspectComp",
    params: { compId: 12 }
  })) as unknown as { result: { data: { layers: Record<string, unknown>[] } } };
  const row = summary.result.data.layers.find((layer) => layer.id === find("grade").id)!;
  assert.deepEqual([row.adjustment, row.blendMode, row.trackMatte], [true, "normal", null]);
});

test("removing a matte link frees the matte layer for deletion in the same plan", async () => {
  const ae = new FakeAe(),
    matte = ae.addLayer("shape", owned),
    art = ae.addLayer("shape", owned);
  ae.edit(art, (layer) => (layer.trackMatte = { layerId: matte.id, type: "alpha" }));
  const blocked = await refusal(ae, [{ op: "delete", layer: { id: matte.id } }]);
  assert.equal(blocked?.code, "INVALID_VALUE");
  const result = await apply(ae, [
    { op: "setTrackMatte", layer: { id: art.id }, matte: null },
    { op: "delete", layer: { id: matte.id } }
  ]);
  assert.equal(result.status, "ok", result.error?.message);
  assert.equal(art.trackMatte, undefined);
  assert.ok(!ae.comps.get(12)!.layers.includes(matte));
});

test("matte links refuse self, cycles, locked mattes and copied users of a deleted matte", async () => {
  const ae = new FakeAe(),
    a = ae.addLayer("shape", owned),
    b = ae.addLayer("shape", owned),
    locked = ae.addLayer("shape", owned);
  ae.edit(locked, (layer) => (layer.locked = true));
  ae.edit(b, (layer) => (layer.trackMatte = { layerId: a.id, type: "alpha" }));
  const cases: [PlanOperation[], string | undefined, number?][] = [
    [
      [{ op: "setTrackMatte", layer: { id: a.id }, matte: { id: a.id }, type: "alpha" }],
      "INVALID_VALUE",
      0
    ],
    // b already uses a: a using b would close a cycle.
    [
      [{ op: "setTrackMatte", layer: { id: a.id }, matte: { id: b.id }, type: "luma" }],
      "INVALID_VALUE",
      0
    ],
    [
      [{ op: "setTrackMatte", layer: { id: a.id }, matte: { id: locked.id }, type: "alpha" }],
      "LAYER_LOCKED",
      0
    ],
    [[{ op: "setBlendMode", layer: { id: locked.id }, mode: "add" }], "LAYER_LOCKED", 0],
    // A copy made after the link is removed has no matte, so a can go.
    [
      [
        { op: "setTrackMatte", layer: { id: b.id }, matte: null },
        { op: "duplicate", layer: { id: b.id }, ref: "copy" },
        { op: "delete", layer: { id: a.id } }
      ],
      undefined
    ],
    // A copy made before keeps using a.
    [
      [
        { op: "duplicate", layer: { id: b.id }, ref: "copy" },
        { op: "setTrackMatte", layer: { id: b.id }, matte: null },
        { op: "delete", layer: { id: a.id } }
      ],
      "INVALID_VALUE",
      2
    ]
  ];
  for (const [operations, code, index] of cases) {
    const issue = await refusal(ae, operations);
    assert.equal(issue?.code, code, JSON.stringify(operations));
    assert.equal(issue?.operationIndex, index);
  }
});

test("plan structure checks blend modes, matte types and adjustment fields", () => {
  const plan = (op: Record<string, unknown>) => ({
    schemaVersion: 1,
    target: { compId: 12, expectRevision: "r1-x" },
    intent: "Switches",
    assumptions: [],
    operations: [op]
  });
  const layer = { id: 431 };
  for (const [op, code] of [
    [{ op: "setBlendMode", layer, mode: "overlay" }, undefined],
    [{ op: "setBlendMode", layer, mode: "OVERLAY" }, "INVALID_VALUE"],
    [{ op: "setLayerEnabled", layer, enabled: 0 }, "INVALID_VALUE"],
    [{ op: "setTrackMatte", layer, matte: { id: 5 }, type: "alpha" }, undefined],
    [{ op: "setTrackMatte", layer, matte: null }, undefined],
    [{ op: "setTrackMatte", layer, matte: { id: 5 } }, "VALIDATION_FAILED"],
    [{ op: "setTrackMatte", layer, matte: null, type: "alpha" }, "VALIDATION_FAILED"],
    [{ op: "setTrackMatte", layer, matte: { id: 5 }, type: "red" }, "INVALID_VALUE"],
    [{ op: "setTrackMatte", layer, matte: { ref: "later" }, type: "alpha" }, "VALIDATION_FAILED"],
    [{ op: "createAdjustment", ref: "grade" }, undefined],
    [{ op: "createAdjustment", ref: "grade", position: [0, 0] }, "VALIDATION_FAILED"]
  ] as const)
    assert.equal(planProblem(plan(op))?.code, code, JSON.stringify(op));
  // Every blend mode has a schema entry and a native enum key.
  const schemas = (
    EDIT_PLAN_SCHEMA.properties.operations as {
      items: { oneOf: { properties: Record<string, { const?: string; enum?: string[] }> }[] };
    }
  ).items.oneOf;
  const blend = schemas.find((entry) => entry.properties.op!.const === "setBlendMode")!;
  assert.deepEqual(blend.properties.mode!.enum, Object.keys(BATCH_CONTRACT.blendModes));
  assert.equal(Object.keys(BATCH_CONTRACT.blendModes).length, 38);
});

test("linking an inspected matte hides it and reports it as changed", async () => {
  const ae = new FakeAe(),
    matte = ae.addLayer("shape"),
    art = ae.addLayer("shape");
  const result = await apply(ae, [
    { op: "setTrackMatte", layer: { id: art.id }, matte: { id: matte.id }, type: "alpha" }
  ]);
  assert.equal(result.status, "ok", result.error?.message);
  assert.equal(matte.enabled, false);
  assert.deepEqual(
    [...result.changedLayerIds].sort((a, b) => a - b),
    [matte.id, art.id].sort((a, b) => a - b)
  );
});
