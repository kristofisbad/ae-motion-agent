import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PROPERTY_ALIASES,
  type HostBatch,
  type HostReply,
  type PlanOperation
} from "@ae-motion-agent/contracts";
import { applyPlan, capturePlanContext, type PlanHost } from "@ae-motion-agent/core";
import { duplicatePlans, editPlan } from "../fixtures/plans";
import { FakeAe } from "./fake-ae";
for (const fps of [24, 30, 60, 30000 / 1001])
  for (const name of ["duplicateMotion", "duplicateResources", "duplicatePartial"])
    test(
      "handwritten duplication fixture through actual core/independent fake: " + name + "/" + fps,
      async () => {
        const ae = new FakeAe(fps),
          context = await capturePlanContext(ae, 12);
        const result = await applyPlan(ae, duplicatePlans(context)[name]!, context, {
          requestId: "fixture_" + name + "_" + String(fps).replace(/\W/g, "_")
        });
        assert.equal(result.status, "ok", result.error?.message);
        assert.equal(ae.undoGroups, 1);
        assert.equal(ae.undoDepth, 0);
        const layers = ae.comps.get(12)!.layers;
        if (name === "duplicateMotion") {
          assert.equal(layers[0]!.name, "Second copy");
          assert.equal(
            layers.find((layer) => layer.name === "card"),
            undefined
          );
          assert.equal(layers[0]!.properties[4]!.value, 55);
        } else if (name === "duplicateResources") {
          const original = layers.find((layer) => layer.name === "solid")!;
          assert.equal(
            layers.find((layer) => layer.name === "solidCopy")!.sourceId,
            original.sourceId
          );
          assert.equal(
            layers.find((layer) => layer.name === "secondSolid")!.sourceId,
            original.sourceId
          );
        } else {
          assert.equal(layers.find((layer) => layer.name === "copy")!.text!.text, "Changed copy");
          assert.equal(layers.find((layer) => layer.name === "second")!.text!.text, "HELLO");
        }
      }
    );
for (const kind of ["text", "shape", "null", "footage", "precomp"] as const)
  test(
    "independent fake copies native " + kind + " state without changing its original or source",
    async () => {
      const ae = new FakeAe(30000 / 1001),
        original = ae.addLayer(kind, "User\nAEMotionAgent:v1 task=prior tpl=old\nTail");
      const parent = ae.addLayer("shape", "Parent comment");
      original.parentId = parent.id;
      original.selected = true;
      original.timing = { startTime: 1, inPoint: 1.25, outPoint: 3 };
      original.properties[3]!.keys = [
        { time: 1, value: 10, key: { frame: 30, value: 10, interpolation: "linear" } },
        { time: 1.5, value: 70, key: { frame: 45, value: 70, interpolation: "hold" } }
      ];
      original.properties[4]!.expressionEnabled = true;
      if (kind === "footage" || kind === "null" || kind === "precomp") original.sourceId = 2001;
      const before = structuredClone(original),
        context = await capturePlanContext(ae, 12);
      const result = await applyPlan(
        ae,
        editPlan(context, [{ op: "duplicate", layer: { id: original.id }, ref: "copy" }]),
        context,
        { requestId: "copy_" + kind }
      );
      assert.equal(result.status, "ok", result.error?.message);
      assert.deepEqual(original, before);
      const clone = ae.comps
        .get(12)!
        .layers.find((layer) => layer.id === result.createdLayerIds[0])!;
      assert.notEqual(clone.id, original.id);
      assert.equal(clone.name, "copy");
      assert.equal(
        ae.comps.get(12)!.layers.indexOf(clone) + 1,
        ae.comps.get(12)!.layers.indexOf(original)
      );
      assert.equal(clone.parentId, parent.id);
      assert.equal(clone.sourceId, original.sourceId);
      assert.deepEqual(clone.timing, original.timing);
      assert.deepEqual(clone.properties, original.properties);
      assert.match(clone.comment, /^User\nTail\nAEMotionAgent:v1 task=p_/);
      assert.ok(!clone.comment.includes("task=prior"));
      clone.properties[3]!.keys[0]!.value = 45;
      assert.equal(original.properties[3]!.keys[0]!.value, 10);
      assert.equal(clone.selected, false);
      assert.equal(original.selected, true);
      assert.deepEqual(result.changedLayerIds, result.createdLayerIds);
      const data = result.data as Record<string, unknown>;
      assert.deepEqual(data.createdSourceRefs, {});
      assert.deepEqual(data.createdItemIds, []);
      assert.deepEqual(data.createdFolderIds, []);
      assert.equal(ae.undoGroups, 1);
      assert.equal(ae.undoDepth, 0);
    }
  );
for (const fps of [24, 30, 60, 30000 / 1001])
  test("core/fake ordered copy-of-copy timing and keys at " + fps, async () => {
    const ae = new FakeAe(fps),
      original = ae.addLayer("text", "Original comment");
    original.properties[3]!.keys = [
      { time: 0, value: 10, key: { frame: 0, value: 10, interpolation: "linear" } },
      { time: 15 / fps, value: 70, key: { frame: 15, value: 70, interpolation: "hold" } }
    ];
    const context = await capturePlanContext(ae, 12),
      operations: PlanOperation[] = [
        { op: "setTiming", layer: { id: original.id }, timing: { startFrame: 10 } },
        { op: "duplicate", layer: { id: original.id }, ref: "copy" },
        { op: "setTiming", layer: { id: original.id }, timing: { startFrame: 40 } },
        { op: "setTiming", layer: { ref: "copy" }, timing: { startFrame: 20 } },
        { op: "duplicate", layer: { ref: "copy" }, ref: "second" },
        { op: "setTiming", layer: { ref: "copy" }, timing: { startFrame: 30 } },
        { op: "removeKeyframes", layer: { ref: "second" }, property: "rotation", frames: [20, 35] },
        { op: "setProperty", layer: { ref: "second" }, property: "rotation", value: 45 }
      ];
    const result = await applyPlan(ae, editPlan(context, operations), context, {
      requestId: "copies_" + String(fps).replace(/\W/g, "_")
    });
    assert.equal(result.status, "ok", result.error?.message);
    const layers = ae.comps.get(12)!.layers,
      second = layers.find((layer) => layer.name === "second")!,
      first = layers.find((layer) => layer.name === "copy")!;
    assert.equal(second.properties[3]!.value, 45);
    assert.equal(second.properties[3]!.keys.length, 0);
    assert.ok(Math.abs(first.properties[3]!.keys[0]!.time - 30 / fps) < 1e-7);
    assert.ok(Math.abs(original.properties[3]!.keys[0]!.time - 40 / fps) < 1e-7);
  });
test("a duplicated resource shares exact backing footage while subsequent layer deletion retains it", async () => {
  const ae = new FakeAe(),
    context = await capturePlanContext(ae, 12);
  const result = await applyPlan(
    ae,
    editPlan(context, [
      { op: "createSolid", ref: "solid", size: [64, 48], fill: "#123456", position: [10, 20] },
      { op: "duplicate", layer: { ref: "solid" }, ref: "copy" },
      { op: "delete", layer: { ref: "solid" } }
    ]),
    context,
    { requestId: "shared_source" }
  );
  assert.equal(result.status, "ok", result.error?.message);
  const clone = ae.comps.get(12)!.layers[0]!;
  assert.equal(clone.name, "copy");
  assert.ok(ae.items.has(clone.sourceId!));
  const data = result.data as {
    createdSourceRefs: Record<string, number>;
    createdItemIds: number[];
  };
  assert.deepEqual(Object.keys(data.createdSourceRefs), ["solid"]);
  assert.equal(data.createdSourceRefs.solid, clone.sourceId);
});
for (const field of ["expressionEnabled", "dimensionsSeparated", "rovingKeys"] as const)
  test(
    "independent direct-host copy preserves " +
      field +
      " and refuses a later rewrite before copying",
    async () => {
      const ae = new FakeAe(),
        layer = ae.addLayer("shape", "Owner comment");
      layer.properties[1]![field] = true;
      const before = structuredClone(layer),
        batch: HostBatch = {
          schemaVersion: 1,
          taskId: "duplicate_direct",
          summary: "Direct guard",
          compId: 12,
          expectRevision: ae.revision(12),
          operations: [
            { op: "duplicate", layer: { id: layer.id }, ref: "copy", name: "Copy" },
            {
              op: "setProperty",
              layer: { ref: "copy" },
              path: PROPERTY_ALIASES.position,
              value: [1, 2]
            }
          ]
        };
      const reply = await ae.request(
        { schemaVersion: 1, requestId: "refuse_" + field, method: "applyBatch", params: { batch } },
        ae.hostSessionId
      );
      assert.equal(reply.result.error?.code, "UNSUPPORTED");
      assert.equal(reply.result.error?.operationIndex, 1);
      assert.equal(ae.undoGroups, 0);
      assert.deepEqual(layer, before);
      assert.equal(ae.comps.get(12)!.layers.length, 1);
    }
  );
test("cloned parent links prevent deleting an inherited parent even after deleting the source", async () => {
  const ae = new FakeAe(),
    parent = ae.addLayer("shape", "AEMotionAgent:v1 task=owned"),
    original = ae.addLayer("shape", "AEMotionAgent:v1 task=owned");
  original.parentId = parent.id;
  const batch: HostBatch = {
    schemaVersion: 1,
    taskId: "duplicate_graph",
    summary: "Cloned parent guard",
    compId: 12,
    expectRevision: ae.revision(12),
    operations: [
      { op: "duplicate", layer: { id: original.id }, ref: "copy", name: "Copy" },
      { op: "delete", layer: { id: original.id } },
      { op: "delete", layer: { id: parent.id } }
    ]
  };
  const result = await ae.request(
    { schemaVersion: 1, requestId: "clone_graph", method: "applyBatch", params: { batch } },
    ae.hostSessionId
  );
  assert.equal(result.result.error?.operationIndex, 2);
  assert.equal(result.result.error?.code, "INVALID_VALUE");
  assert.equal(ae.undoGroups, 0);
});
test("later copy failure keeps actual first clone and stops without changing the source", async () => {
  const ae = new FakeAe(),
    original = ae.addLayer("text", "User comment"),
    before = structuredClone(original),
    context = await capturePlanContext(ae, 12);
  ae.failOperation = 1;
  const result = await applyPlan(
    ae,
    editPlan(context, [
      { op: "duplicate", layer: { id: original.id }, ref: "copy" },
      { op: "duplicate", layer: { ref: "copy" }, ref: "second" },
      { op: "setText", layer: { id: original.id }, text: "Must not run" }
    ]),
    context,
    { requestId: "copy_partial" }
  );
  assert.equal(result.status, "partial");
  assert.equal(result.error?.operationIndex, 1);
  assert.equal(result.createdLayerIds.length, 1);
  assert.deepEqual(result.changedLayerIds, result.createdLayerIds);
  assert.deepEqual(original, before);
  assert.equal(ae.undoDepth, 0);
});
test("copy dry run makes no layers; dispatched timeout retains the fence and never replays", async () => {
  const ae = new FakeAe(),
    original = ae.addLayer("shape", "User comment"),
    context = await capturePlanContext(ae, 12),
    plan = editPlan(context, [{ op: "duplicate", layer: { id: original.id }, ref: "copy" }]);
  assert.equal(
    (await applyPlan(ae, plan, context, { requestId: "copy_dry", dryRun: true })).status,
    "ok"
  );
  assert.equal(ae.undoGroups, 0);
  ae.timeoutNextMutation = true;
  const timed = await applyPlan(ae, plan, context, { requestId: "copy_timeout" });
  assert.equal(timed.status, "partial");
  assert.equal(timed.error?.code, "TIMEOUT");
  assert.equal(ae.comps.get(12)!.layers.length, 1);
  const busy = await applyPlan(ae, plan, context, { requestId: "copy_busy" });
  assert.equal(busy.error?.code, "AE_BUSY");
  const callback = ae.completePending();
  assert.equal(callback.result.status, "ok");
  assert.equal(ae.comps.get(12)!.layers.length, 2);
  assert.equal(ae.requests.filter((request) => request.method === "applyBatch").length, 1);
});
for (const malformed of ["oldId", "sourceChanged"])
  test(
    "executor rejects untrusted clone success " + malformed + " as unknown changes",
    async () => {
      const ae = new FakeAe(),
        original = ae.addLayer("shape", "User comment");
      const host: PlanHost = {
        async request(request, pin): Promise<HostReply> {
          const reply = await ae.request(request, pin);
          if (request.method === "applyBatch" && reply.result.status === "ok") {
            if (malformed === "oldId") {
              reply.result.createdLayerIds = [original.id];
              reply.result.changedLayerIds = [original.id];
              (reply.result.data as { createdRefs: Record<string, number> }).createdRefs.copy =
                original.id;
            } else reply.result.changedLayerIds.push(original.id);
          }
          return reply;
        }
      };
      const context = await capturePlanContext(host, 12),
        result = await applyPlan(
          host,
          editPlan(context, [{ op: "duplicate", layer: { id: original.id }, ref: "copy" }]),
          context,
          { requestId: "bad_copy_" + malformed }
        );
      assert.equal(result.error?.code, "PROTOCOL_MISMATCH");
      assert.equal(result.status, "partial");
      assert.equal(result.error?.partialChanges, true);
      assert.equal(ae.requests.filter((request) => request.method === "applyBatch").length, 1);
      assert.equal(original.comment, "User comment");
    }
  );
test("clone returned-ID guards use the inspection snapshot even if caller mutates context during awaits", async () => {
  const ae = new FakeAe(),
    original = ae.addLayer("shape", "Owner comment");
  const context = await capturePlanContext(ae, 12);
  const host: PlanHost = {
    async request(request, pin) {
      const reply = await ae.request(request, pin);
      if (request.method === "applyBatch") {
        context.layers = [];
        reply.result.createdLayerIds = [original.id];
        reply.result.changedLayerIds = [original.id];
        (reply.result.data as { createdRefs: Record<string, number> }).createdRefs.copy =
          original.id;
      }
      return reply;
    }
  };
  const result = await applyPlan(
    host,
    editPlan(context, [{ op: "duplicate", layer: { id: original.id }, ref: "copy" }]),
    context,
    { requestId: "copy_snapshot" }
  );
  assert.equal(result.error?.code, "PROTOCOL_MISMATCH");
  assert.equal(result.status, "partial");
});
