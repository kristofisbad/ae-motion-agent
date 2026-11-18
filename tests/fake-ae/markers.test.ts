import assert from "node:assert/strict";
import { test } from "node:test";
import { validateToolResult, type PlanOperation } from "@ae-motion-agent/contracts";
import { applyPlan, capturePlanContext, validatePlan } from "@ae-motion-agent/core";
import { card, editPlan } from "../fixtures/plans";
import { FakeAe, type FakeMarker } from "./fake-ae";

const OWNER = { "AEMotionAgent:v1": "1" };
// Comp 12 runs 2 s at 30 fps: frames 0-59.
const user = (time: number, comment = "user"): FakeMarker => ({
  time,
  comment,
  duration: 0,
  label: 0,
  parameters: {}
});
const foreign = (time: number): FakeMarker => ({
  time,
  comment: "beat",
  duration: 0,
  label: 1,
  parameters: { "ideas-beat-markers": "1" }
});
const owned = (time: number): FakeMarker => ({
  time,
  comment: "old",
  duration: 0,
  label: 0,
  parameters: { ...OWNER }
});

async function apply(ae: FakeAe, operations: PlanOperation[]) {
  const context = await capturePlanContext(ae, 12);
  const result = await applyPlan(ae, editPlan(context, operations), context, {
    requestId: "markers_" + Math.random().toString(36).slice(2)
  });
  assert.ok(validateToolResult(result));
  return result;
}
async function refusal(ae: FakeAe, operations: PlanOperation[]) {
  const context = await capturePlanContext(ae, 12);
  return validatePlan(editPlan(context, operations), context);
}
const summary = (markers: FakeMarker[]) =>
  markers.map((marker) => [Math.round(marker.time * 30), marker.comment]);

test("comp markers are tagged, defaulted and change no layer", async () => {
  const ae = new FakeAe();
  const result = await apply(ae, [
    {
      op: "addMarkers",
      target: { comp: true },
      markers: [
        { frame: 0, comment: "1.1", label: 1 },
        { frame: 15, duration: 5 },
        { frame: 59, comment: "end" }
      ]
    }
  ]);
  assert.equal(result.status, "ok", result.error?.message);
  assert.deepEqual(result.changedLayerIds, []);
  const markers = ae.comps.get(12)!.markers!;
  assert.deepEqual(
    markers.map((marker) => [marker.time * 30, marker.comment, marker.duration * 30, marker.label]),
    [
      [0, "1.1", 0, 1],
      [15, "", 5, 0],
      [59, "end", 0, 0]
    ]
  );
  assert.ok(markers.every((marker) => marker.parameters["AEMotionAgent:v1"] === "1"));
  // The inspection reports counts only.
  const context = await capturePlanContext(ae, 12);
  assert.deepEqual([context.comp.compMarkers, context.comp.ownedMarkers], [3, 3]);
});

test("layer markers use comp time on a layer whose start is not zero and report the layer", async () => {
  const ae = new FakeAe(),
    layer = ae.addLayer("shape", "Owner layer");
  ae.edit(layer, (entry) => (entry.timing = { startTime: 10 / 30, inPoint: 10 / 30, outPoint: 2 }));
  const result = await apply(ae, [
    {
      op: "addMarkers",
      target: { layer: { id: layer.id } },
      markers: [{ frame: 20, comment: "x" }]
    }
  ]);
  assert.equal(result.status, "ok", result.error?.message);
  assert.deepEqual(result.changedLayerIds, [layer.id]);
  assert.deepEqual(summary(layer.markers!), [[20, "x"]]);
  // Moving the layer later in the same plan moves its markers with its keys:
  // "x" sits on frame 25 afterwards, so frame 25 collides and frame 20 is free.
  const moved = await apply(ae, [
    { op: "setTiming", layer: { id: layer.id }, timing: { startFrame: 15 } },
    { op: "addMarkers", target: { layer: { id: layer.id } }, markers: [{ frame: 25 }] }
  ]);
  assert.equal(moved.status, "error");
  assert.equal(moved.error?.code, "INVALID_VALUE");
  assert.deepEqual(summary(layer.markers!), [[20, "x"]]);
  const ok = await apply(ae, [
    { op: "setTiming", layer: { id: layer.id }, timing: { startFrame: 15 } },
    {
      op: "addMarkers",
      target: { layer: { id: layer.id } },
      markers: [{ frame: 20, comment: "y" }]
    }
  ]);
  assert.equal(ok.status, "ok", ok.error?.message);
  assert.deepEqual(summary(layer.markers!), [
    [20, "y"],
    [25, "x"]
  ]);
});

test("created layers take markers in the same plan", async () => {
  const ae = new FakeAe();
  const result = await apply(ae, [
    { ...card, ref: "card" },
    { op: "addMarkers", target: { layer: { ref: "card" } }, markers: [{ frame: 3 }] }
  ]);
  assert.equal(result.status, "ok", result.error?.message);
  const created = ae.comps.get(12)!.layers.find((entry) => entry.id === result.createdLayerIds[0])!;
  assert.deepEqual(summary(created.markers!), [[3, ""]]);
  assert.deepEqual(result.changedLayerIds, result.createdLayerIds);
});

test("replaceOwned removes only owned markers and keeps user and foreign ones", async () => {
  const ae = new FakeAe();
  const comp = ae.comps.get(12)!;
  comp.markers = [user(5 / 30, "mine"), foreign(10 / 30), owned(20 / 30), owned(25 / 30)];
  const result = await apply(ae, [
    {
      op: "addMarkers",
      target: { comp: true },
      markers: [
        { frame: 20, comment: "new" },
        { frame: 40, comment: "newer" }
      ],
      replaceOwned: true
    }
  ]);
  assert.equal(result.status, "ok", result.error?.message);
  assert.deepEqual(summary(comp.markers!), [
    [5, "mine"],
    [10, "beat"],
    [20, "new"],
    [40, "newer"]
  ]);
  assert.equal(comp.markers![1]!.parameters["ideas-beat-markers"], "1");
  const context = await capturePlanContext(ae, 12);
  assert.deepEqual([context.comp.compMarkers, context.comp.ownedMarkers], [4, 2]);
});

test("a collision with a user marker refuses and leaves everything unchanged", async () => {
  const ae = new FakeAe(),
    layer = ae.addLayer("shape", "Owner layer");
  layer.markers = [user(10 / 30), owned(30 / 30)];
  const before = structuredClone(layer.markers);
  const comp = ae.comps.get(12)!;
  const layerCount = comp.layers.length;
  for (const replaceOwned of [false, true]) {
    const result = await apply(ae, [
      { ...card, ref: "card" },
      {
        op: "addMarkers",
        target: { layer: { id: layer.id } },
        markers: [{ frame: 5 }, { frame: 10 }],
        replaceOwned
      }
    ]);
    assert.equal(result.status, "error");
    assert.equal(result.error?.code, "INVALID_VALUE");
    assert.equal(result.error?.partialChanges, false);
    assert.equal(result.error?.operationIndex, 1);
    assert.deepEqual(layer.markers, before);
    assert.equal(comp.layers.length, layerCount);
  }
  // An owned marker collides too unless replaceOwned removes it first.
  const plain = await apply(ae, [
    { op: "addMarkers", target: { layer: { id: layer.id } }, markers: [{ frame: 30 }] }
  ]);
  assert.equal(plain.error?.code, "INVALID_VALUE");
  const replaced = await apply(ae, [
    {
      op: "addMarkers",
      target: { layer: { id: layer.id } },
      markers: [{ frame: 30, comment: "fresh" }],
      replaceOwned: true
    }
  ]);
  assert.equal(replaced.status, "ok", replaced.error?.message);
  assert.deepEqual(summary(layer.markers!), [
    [10, "user"],
    [30, "fresh"]
  ]);
});

test("removeOwnedMarkers removes only owned markers; none owned is not an error", async () => {
  const ae = new FakeAe(),
    layer = ae.addLayer("shape", "Owner layer");
  layer.markers = [user(5 / 30), owned(10 / 30), foreign(15 / 30), owned(20 / 30)];
  const result = await apply(ae, [
    { op: "removeOwnedMarkers", target: { layer: { id: layer.id } } },
    { op: "removeOwnedMarkers", target: { comp: true } }
  ]);
  assert.equal(result.status, "ok", result.error?.message);
  assert.deepEqual(result.changedLayerIds, [layer.id]);
  assert.deepEqual(summary(layer.markers!), [
    [5, "user"],
    [15, "beat"]
  ]);
  assert.deepEqual(ae.comps.get(12)!.markers ?? [], []);
  // Removing then adding on one frame works in one plan; adding twice does not.
  layer.markers = [owned(10 / 30)];
  const swap = await apply(ae, [
    { op: "removeOwnedMarkers", target: { layer: { id: layer.id } } },
    {
      op: "addMarkers",
      target: { layer: { id: layer.id } },
      markers: [{ frame: 10, comment: "swap" }]
    }
  ]);
  assert.equal(swap.status, "ok", swap.error?.message);
  assert.deepEqual(summary(layer.markers!), [[10, "swap"]]);
  const twice = await apply(ae, [
    { op: "addMarkers", target: { comp: true }, markers: [{ frame: 4 }] },
    { op: "addMarkers", target: { comp: true }, markers: [{ frame: 4 }] }
  ]);
  assert.equal(twice.error?.code, "INVALID_VALUE");
  assert.equal(twice.error?.operationIndex, 1);
  assert.deepEqual(ae.comps.get(12)!.markers ?? [], []);
});

test("validation refuses out-of-range frames, durations, locked, missing and deleted layers", async () => {
  const ae = new FakeAe(),
    layer = ae.addLayer("shape", "AEMotionAgent:v1 task=earlier"),
    locked = ae.addLayer("shape", "Owner layer");
  ae.edit(locked, (entry) => (entry.locked = true));
  const cases: [PlanOperation[], string | undefined, number?][] = [
    [[{ op: "addMarkers", target: { comp: true }, markers: [{ frame: 59 }] }], undefined],
    [[{ op: "addMarkers", target: { comp: true }, markers: [{ frame: 60 }] }], "INVALID_VALUE", 0],
    [
      [{ op: "addMarkers", target: { comp: true }, markers: [{ frame: 50, duration: 10 }] }],
      undefined
    ],
    [
      [{ op: "addMarkers", target: { comp: true }, markers: [{ frame: 50, duration: 11 }] }],
      "INVALID_VALUE",
      0
    ],
    [
      [{ op: "addMarkers", target: { layer: { id: locked.id } }, markers: [{ frame: 1 }] }],
      "LAYER_LOCKED",
      0
    ],
    [[{ op: "removeOwnedMarkers", target: { layer: { id: locked.id } } }], "LAYER_LOCKED", 0],
    [
      [{ op: "addMarkers", target: { layer: { id: 999999 } }, markers: [{ frame: 1 }] }],
      "LAYER_NOT_FOUND",
      0
    ],
    [
      [
        { op: "delete", layer: { id: layer.id } },
        { op: "addMarkers", target: { layer: { id: layer.id } }, markers: [{ frame: 1 }] }
      ],
      "LAYER_NOT_FOUND",
      1
    ],
    [
      [{ op: "addMarkers", target: { layer: { ref: "later" } }, markers: [{ frame: 1 }] }],
      "VALIDATION_FAILED",
      0
    ]
  ];
  for (const [operations, code, index] of cases) {
    const issue = await refusal(ae, operations);
    assert.equal(issue?.code, code, JSON.stringify(operations));
    assert.equal(issue?.operationIndex, index);
  }
});

test("markers on a 3D layer are allowed because they are not a transform edit", async () => {
  const ae = new FakeAe(),
    layer = ae.addLayer("shape", "Owner layer");
  ae.edit(layer, (entry) => (entry.threeD = true));
  const result = await apply(ae, [
    { op: "addMarkers", target: { layer: { id: layer.id } }, markers: [{ frame: 2 }] }
  ]);
  assert.equal(result.status, "ok", result.error?.message);
});
