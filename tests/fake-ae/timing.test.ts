import assert from "node:assert/strict";
import { test } from "node:test";
import { PROPERTY_ALIASES, type HostBatch, type TimingPatch } from "@ae-motion-agent/contracts";
import { applyPlan, capturePlanContext } from "@ae-motion-agent/core";
import { card, editPlan, timingPlans } from "../fixtures/plans";
import { FakeAe } from "./fake-ae";
for (const fps of [24, 30, 60, 30000 / 1001])
  test("independent fake/core timing at actual fps " + fps, async () => {
    const ae = new FakeAe(fps),
      owner = ae.addLayer("shape", "Owner comment");
    owner.selected = true;
    const before = structuredClone(owner),
      context = await capturePlanContext(ae, 12);
    const result = await applyPlan(ae, timingPlans(context).timedMotion!, context, {
      requestId: "timed_" + String(fps).replace(/\W/g, "_")
    });
    assert.equal(result.status, "ok", result.error?.message);
    assert.equal(ae.undoGroups, 1);
    assert.equal(ae.undoDepth, 0);
    assert.deepEqual(owner, before);
    const layer = ae.comps.get(12)!.layers[0]!;
    assert.deepEqual(layer.timing, {
      startTime: -10 * context.comp.frameDuration,
      inPoint: -30 * context.comp.frameDuration,
      outPoint: -10 * context.comp.frameDuration
    });
    for (const property of layer.properties) {
      assert.equal(property.keys.length, 1);
      assert.ok(Math.abs(property.keys[0]!.time - 5 / fps) < 1e-7);
      assert.equal(property.keys[0]!.key.interpolation, "bezier");
    }
    const fresh = await capturePlanContext(ae, 12);
    assert.deepEqual(fresh.layers[0]!.timing, {
      startSeconds: layer.timing.startTime,
      inSeconds: layer.timing.inPoint,
      outSeconds: layer.timing.outPoint
    });
  });
for (const timing of [
  { inFrame: 60 },
  { outFrame: 0 },
  { inFrame: 5, outFrame: 5 },
  { startFrame: 400000 },
  { outFrame: 400000 }
])
  test(
    "independent native fake refuses later unsafe timing before earlier creation " +
      JSON.stringify(timing),
    async () => {
      const ae = new FakeAe(),
        owner = ae.addLayer("text", "Owner comment"),
        before = structuredClone(owner);
      const batch: HostBatch = {
        schemaVersion: 1,
        taskId: "timing_refusal",
        summary: "Direct host timing refusal",
        compId: 12,
        expectRevision: ae.revision(12),
        operations: [
          {
            op: "createShape",
            ref: "first",
            name: "First",
            shape: "rect",
            size: [10, 10],
            fill: [1, 0, 0],
            position: [0, 0]
          },
          { op: "setTiming", layer: { id: owner.id }, timing }
        ]
      };
      const reply = await ae.request(
        { schemaVersion: 1, requestId: "direct_timing", method: "applyBatch", params: { batch } },
        ae.hostSessionId
      );
      assert.equal(reply.result.status, "error");
      assert.equal(reply.result.error?.code, "INVALID_VALUE");
      assert.equal(reply.result.error?.operationIndex, 1);
      assert.equal(ae.undoGroups, 0);
      assert.deepEqual(owner, before);
      assert.equal(ae.comps.get(12)!.layers.length, 1);
    }
  );
test("reverse timing is independently modeled: start shift succeeds and trim refuses", async () => {
  const ae = new FakeAe(),
    layer = ae.addLayer("shape", "Owner reverse comment");
  layer.timing = { startTime: 0, inPoint: 2, outPoint: 0 };
  const context = await capturePlanContext(ae, 12);
  const shifted = await applyPlan(
    ae,
    editPlan(context, [{ op: "setTiming", layer: { id: layer.id }, timing: { startFrame: 30 } }]),
    context,
    { requestId: "reverse_start" }
  );
  assert.equal(shifted.status, "ok");
  assert.deepEqual(layer.timing, { startTime: 1, inPoint: 3, outPoint: 1 });
  const batch: HostBatch = {
    schemaVersion: 1,
    taskId: "reverse_trim",
    summary: "Reverse trim refusal",
    compId: 12,
    expectRevision: ae.revision(12),
    operations: [
      { op: "rename", layer: { id: layer.id }, name: "Must not rename" },
      { op: "setTiming", layer: { id: layer.id }, timing: { inFrame: 90, outFrame: 30 } }
    ]
  };
  const reply = await ae.request(
    { schemaVersion: 1, requestId: "direct_reverse", method: "applyBatch", params: { batch } },
    ae.hostSessionId
  );
  assert.equal(reply.result.error?.code, "UNSUPPORTED");
  assert.equal(reply.result.error?.operationIndex, 1);
  assert.equal(ae.undoGroups, 1);
  assert.equal(layer.comment, "Owner reverse comment");
});
test("trim patch keeps keys and active expressions/roving modes, timing is not a property rewrite", async () => {
  const ae = new FakeAe(),
    layer = ae.addLayer("shape", "Owner comment");
  layer.properties[1]!.expressionEnabled = true;
  layer.properties[1]!.dimensionsSeparated = true;
  layer.properties[1]!.rovingKeys = true;
  layer.properties[1]!.keys = [
    {
      time: 0.5,
      value: [10, 20],
      key: { frame: 15, value: [10, 20], interpolation: "hold" },
      spatialAutoBezier: true,
      temporalAutoBezier: true
    }
  ];
  const before = structuredClone(layer.properties),
    context = await capturePlanContext(ae, 12);
  const result = await applyPlan(
    ae,
    editPlan(context, [
      { op: "setTiming", layer: { id: layer.id }, timing: { inFrame: 0, outFrame: 10 } }
    ]),
    context,
    { requestId: "trim_preserves" }
  );
  assert.equal(result.status, "ok");
  assert.deepEqual(layer.properties, before);
  assert.equal(layer.comment, "Owner comment");
});
test("native start offset preserves keyed Source Text values and modes in the independent fake", async () => {
  const ae = new FakeAe(),
    layer = ae.addLayer("text", "Owner comment"),
    source = layer.properties.at(-1)!;
  source.keys = [
    { time: 0, value: "First", key: { frame: 0, value: "First", interpolation: "hold" } },
    { time: 0.5, value: "Second", key: { frame: 15, value: "Second", interpolation: "hold" } }
  ];
  const context = await capturePlanContext(ae, 12),
    result = await applyPlan(
      ae,
      editPlan(context, [{ op: "setTiming", layer: { id: layer.id }, timing: { startFrame: 30 } }]),
      context,
      { requestId: "source_time" }
    );
  assert.equal(result.status, "ok");
  assert.deepEqual(
    source.keys.map((key) => [key.time, key.value, key.key.interpolation]),
    [
      [1, "First", "hold"],
      [1.5, "Second", "hold"]
    ]
  );
  assert.equal(layer.comment, "Owner comment");
});
test("existing keys shift together and cannot be removed at their old absolute frame", async () => {
  const ae = new FakeAe(),
    layer = ae.addLayer("text");
  layer.properties[3]!.keys = [
    { time: 0, value: 10, key: { frame: 0, value: 10, interpolation: "linear" } }
  ];
  const batch: HostBatch = {
    schemaVersion: 1,
    taskId: "timing_keys",
    summary: "Direct timing key-state refusal",
    compId: 12,
    expectRevision: ae.revision(12),
    operations: [
      { op: "setTiming", layer: { id: layer.id }, timing: { startFrame: 10 } },
      {
        op: "removeKeyframes",
        layer: { id: layer.id },
        path: PROPERTY_ALIASES.rotation,
        frames: [0]
      }
    ]
  };
  const reply = await ae.request(
    { schemaVersion: 1, requestId: "direct_old_frame", method: "applyBatch", params: { batch } },
    ae.hostSessionId
  );
  assert.equal(reply.result.error?.operationIndex, 1);
  assert.equal(ae.undoGroups, 0);
  batch.operations[1] = {
    op: "removeKeyframes",
    layer: { id: layer.id },
    path: PROPERTY_ALIASES.rotation,
    frames: [10]
  };
  const done = await ae.request(
    {
      schemaVersion: 1,
      requestId: "direct_shifted_frame",
      method: "applyBatch",
      params: { batch }
    },
    ae.hostSessionId
  );
  assert.equal(done.result.status, "ok");
  assert.equal(layer.properties[3]!.keys.length, 0);
});
test("dry run performs no timing/keys change, and partial execution keeps the completed offset", async () => {
  const ae = new FakeAe(),
    context = await capturePlanContext(ae, 12),
    plan = timingPlans(context).timingPartial!;
  const dry = await applyPlan(ae, plan, context, { requestId: "timing_dry", dryRun: true });
  assert.equal(dry.status, "ok");
  assert.equal(ae.undoGroups, 0);
  assert.equal(ae.comps.get(12)!.layers.length, 0);
  ae.failOperation = 2;
  const result = await applyPlan(ae, plan, context, { requestId: "timing_partial" });
  assert.equal(result.status, "partial");
  assert.equal(result.error?.operationIndex, 2);
  assert.equal(ae.comps.get(12)!.layers[0]!.timing.startTime, 1 / 3);
  assert.equal(ae.undoDepth, 0);
});
for (const timing of [
  { inFrame: 150, outFrame: 180 },
  { inFrame: -90, outFrame: -60 },
  { startFrame: -30 },
  { startFrame: 30, inFrame: 5, outFrame: 30 }
] satisfies TimingPatch[])
  test(
    "fake accepts explicit outside-comp but bounded native timing " + JSON.stringify(timing),
    async () => {
      const ae = new FakeAe(),
        context = await capturePlanContext(ae, 12);
      const result = await applyPlan(
        ae,
        editPlan(context, [card, { op: "setTiming", layer: { ref: "card" }, timing }]),
        context,
        { requestId: "timing_interval" }
      );
      assert.equal(result.status, "ok", result.error?.message);
    }
  );
