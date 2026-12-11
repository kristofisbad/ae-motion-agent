import assert from "node:assert/strict";
import { test } from "node:test";
import {
  TEXT_DOCUMENT_PATH,
  validateToolResult,
  type BatchOperation,
  type BatchKey,
  type HostBatch,
  type PlanOperation
} from "@ae-motion-agent/contracts";
import { applyPlan, capturePlanContext } from "@ae-motion-agent/core";
import { card, editingPlans, editPlan, title } from "../fixtures/plans";
import { FakeAe } from "./fake-ae";

for (const name of ["textEdits", "customEase"])
  test(
    "new native fixture " + name + " also passes the independent fake through the core",
    async () => {
      const ae = new FakeAe();
      const context = await capturePlanContext(ae, 12);
      const plan = editingPlans(context)[name]!;
      const result = await applyPlan(ae, plan, context, { requestId: "fixture_" + name });
      assert.equal(result.status, "ok", result.error?.message);
      assert.equal(ae.undoGroups, 1);
      assert.equal(ae.undoDepth, 0);
      const layers = ae.comps.get(12)!.layers;
      if (name === "textEdits") {
        assert.equal(layers.length, 2);
        assert.equal(layers[0]!.name, "Welcome title");
        assert.equal(layers[0]!.text!.text, "WELCOME ✓ 日本");
        assert.equal(layers[0]!.text!.size, 96);
        assert.deepEqual(layers[0]!.text!.fill, [1, 128 / 255, 0]);
      } else
        for (const op of ae.requests.find((request) => request.method === "applyBatch")!.params
          .batch.operations) {
          if (op.op !== "setKeyframes") continue;
          const property = layers[0]!.properties.find(
            (property) => property.path[1] === op.path[1]
          )!;
          assert.deepEqual(
            property.keys.map((key) => key.key),
            op.keys
          );
        }
    }
  );
const edits: PlanOperation[] = [
  { op: "setText", layer: { ref: "title" }, text: "WELCOME ✓ 日本" },
  { op: "setTextStyle", layer: { ref: "title" }, style: { size: 96, fill: "#FF8000" } },
  { op: "rename", layer: { ref: "title" }, name: "Welcome title" },
  { op: "setOrder", layer: { ref: "title" }, index: 1 }
];
test("core edits through fake host preserve non-targeted artwork, selected IDs and exact style patches", async () => {
  const ae = new FakeAe();
  const user = ae.addLayer("text", "Owner comment");
  user.name = "Artwork";
  user.selected = true;
  const before = structuredClone(user);
  const context = await capturePlanContext(ae, 12);
  const result = await applyPlan(ae, editPlan(context, [title, card, ...edits]), context, {
    requestId: "edit_refs"
  });
  assert.ok(validateToolResult(result));
  assert.equal(result.status, "ok", result.error?.message);
  assert.deepEqual(user, before);
  const refs = (result.data as { createdRefs: Record<string, number> }).createdRefs;
  const layers = ae.comps.get(12)!.layers;
  assert.equal(layers[0]!.id, refs.title);
  assert.equal(layers[1]!.id, refs.card);
  assert.equal(layers[2]!.id, user.id);
  assert.equal(layers[0]!.name, "Welcome title");
  assert.deepEqual(layers[0]!.text, {
    text: "WELCOME ✓ 日本",
    font: "ArialMT",
    size: 96,
    fill: [1, 128 / 255, 0],
    justify: "left",
    tracking: 0,
    leading: 0,
    applyStroke: false
  });
  assert.equal(
    layers[0]!.properties.find((p) => p.path[1] === TEXT_DOCUMENT_PATH[1])!.value,
    "WELCOME ✓ 日本"
  );
  assert.deepEqual(new Set(result.changedLayerIds), new Set(result.createdLayerIds));
  assert.equal(ae.undoGroups, 1);
  assert.equal(ae.undoDepth, 0);
});
test("explicit user-layer text edit needs no ownership takeover and does not reset unrequested styles", async () => {
  const ae = new FakeAe();
  ae.fonts.push("Verified-Bold");
  const user = ae.addLayer("text", "Owner comment");
  const other = ae.addLayer("shape", "Untouched shape");
  user.text!.size = 72;
  user.text!.fill = [0, 0, 1];
  const before = structuredClone(other);
  const context = await capturePlanContext(ae, 12);
  const result = await applyPlan(
    ae,
    editPlan(context, [
      { op: "setText", layer: { id: user.id }, text: "" },
      { op: "setTextStyle", layer: { id: user.id }, style: { font: "Verified-Bold" } },
      { op: "setOrder", layer: { id: user.id }, index: 1 }
    ]),
    context,
    { requestId: "edit_user" }
  );
  assert.equal(result.status, "ok", result.error?.message);
  assert.deepEqual(result.changedLayerIds, [user.id]);
  assert.deepEqual(result.createdLayerIds, []);
  assert.deepEqual(user.text, {
    text: "",
    font: "Verified-Bold",
    size: 72,
    fill: [0, 0, 1],
    justify: "left",
    tracking: 0,
    leading: 0,
    applyStroke: false
  });
  assert.equal(user.comment, "Owner comment");
  assert.equal(user.name, "Layer");
  assert.deepEqual(other, before);
});
for (const index of [0, 1, 2, 3])
  test(
    "fake native " +
      edits[index]!.op +
      " partial failure preserves earlier operations and actual IDs",
    async () => {
      const ae = new FakeAe();
      const context = await capturePlanContext(ae, 12);
      ae.failOperation = index + 2;
      const result = await applyPlan(ae, editPlan(context, [title, card, ...edits]), context, {
        requestId: "edit_failure"
      });
      assert.ok(validateToolResult(result));
      assert.equal(result.status, "partial");
      assert.equal(result.error?.operationIndex, index + 2);
      assert.equal(result.error?.partialChanges, true);
      assert.equal((result.data as { completedOperations: number }).completedOperations, index + 2);
      assert.equal(result.createdLayerIds.length, 2);
      assert.equal(ae.undoGroups, 1);
      assert.equal(ae.undoDepth, 0);
    }
  );
for (const [mode, code] of [
  ["expression", "UNSUPPORTED"],
  ["keys", "INVALID_VALUE"],
  ["missing", "PROPERTY_NOT_FOUND"],
  ["dimensions", "INVALID_VALUE"],
  ["locked", "LAYER_LOCKED"],
  ["font", "FONT_MISSING"],
  ["order", "INVALID_VALUE"],
  ["type", "UNSUPPORTED"]
] as const)
  test(
    "independent fake preflight, without the core validator, refuses " + mode + " before creation",
    async () => {
      const ae = new FakeAe();
      const user = ae.addLayer(mode === "type" ? "shape" : "text");
      const source = user.properties.find((p) => p.path[1] === TEXT_DOCUMENT_PATH[1]);
      if (mode === "expression") source!.expressionEnabled = true;
      if (mode === "keys")
        source!.keys.push({
          time: 0,
          value: 0,
          key: { frame: 0, value: 0, interpolation: "hold" }
        });
      if (mode === "missing") user.properties.pop();
      if (mode === "dimensions") source!.value = 0;
      if (mode === "locked") user.locked = true;
      const op: BatchOperation =
        mode === "order"
          ? { op: "setOrder", layer: { id: user.id }, index: 3 }
          : mode === "font"
            ? { op: "setTextStyle", layer: { id: user.id }, style: { font: "Missing-Bold" } }
            : { op: "setText", layer: { id: user.id }, text: "Replaced" };
      const batch: HostBatch = {
        schemaVersion: 1,
        compId: 12,
        taskId: "fake_edit",
        summary: "Independent fake preflight",
        expectRevision: ae.revision(12),
        operations: [
          {
            op: "createShape",
            ref: "card",
            name: "Card",
            shape: "rect",
            size: [100, 100],
            fill: [0, 0, 1],
            position: [0, 0]
          },
          op
        ]
      };
      const before = structuredClone(user);
      const result = (
        await ae.request(
          {
            schemaVersion: 1,
            requestId: "fake_preflight",
            method: "applyBatch",
            params: { batch }
          },
          ae.hostSessionId
        )
      ).result;
      assert.equal(result.error?.code, code);
      assert.equal(result.error?.operationIndex, 1);
      assert.equal(result.error?.partialChanges, false);
      assert.deepEqual(user, before);
      assert.equal(ae.comps.get(12)!.layers.length, 1);
      assert.equal(ae.undoGroups, 0);
    }
  );
test("fake validates order against prior creations/deletions, never against a predicted total", async () => {
  const ae = new FakeAe();
  const context = await capturePlanContext(ae, 12);
  const result = await applyPlan(
    ae,
    editPlan(context, [
      title,
      card,
      { op: "setOrder", layer: { ref: "title" }, index: 1 },
      { op: "delete", layer: { ref: "card" } },
      { op: "setOrder", layer: { ref: "title" }, index: 1 }
    ]),
    context,
    { requestId: "live_order" }
  );
  assert.equal(result.status, "ok", result.error?.message);
  assert.equal(ae.comps.get(12)!.layers.length, 1);
});
for (const side of ["incoming", "outgoing"] as const)
  test(
    "independent fake host refuses nonzero unused " + side + " speeds without the core validator",
    async () => {
      const ae = new FakeAe();
      const custom = {
        frame: 15,
        value: 50,
        interpolation: "bezier" as const,
        inInterpolation: "bezier" as const,
        outInterpolation: "bezier" as const,
        incoming: [{ speed: 0, influence: 20 }],
        outgoing: [{ speed: 0, influence: 80 }]
      };
      custom[side][0]!.speed = 12;
      const batch: HostBatch = {
        schemaVersion: 1,
        taskId: "fake_endpoint",
        summary: "Independent endpoint refusal",
        compId: 12,
        expectRevision: ae.revision(12),
        operations: [
          {
            op: "createShape",
            ref: "card",
            name: "Card",
            shape: "rect",
            size: [100, 100],
            fill: [0, 0, 1],
            position: [0, 0]
          },
          {
            op: "setKeyframes",
            layer: { ref: "card" },
            path: ["ADBE Transform Group", "ADBE Opacity"],
            keys: [custom]
          }
        ]
      };
      const result = (
        await ae.request(
          { schemaVersion: 1, requestId: "endpoint", method: "applyBatch", params: { batch } },
          ae.hostSessionId
        )
      ).result;
      assert.equal(result.error?.code, "INVALID_VALUE");
      assert.equal(result.error?.operationIndex, 1);
      assert.equal(result.error?.partialChanges, false);
      assert.equal(ae.comps.get(12)!.layers.length, 0);
      assert.equal(ae.undoGroups, 0);
    }
  );
for (const mode of ["temporalAutoBezier", "temporalContinuous", "spatialAutoBezier"] as const)
  test(
    "fake preflight independently refuses unrequested " + mode + " and simulates explicit rewrites",
    async () => {
      const ae = new FakeAe();
      const layer = ae.addLayer("shape");
      const path = [
        "ADBE Transform Group",
        mode === "spatialAutoBezier" ? "ADBE Position" : "ADBE Scale"
      ] as const;
      const property = layer.properties.find((entry) => entry.path[1] === path[1])!;
      const dimensions = mode === "spatialAutoBezier" ? 1 : 3;
      const zero = Array.from({ length: dimensions }, () => ({ speed: 0, influence: 33 }));
      property.keys = [5, 15].map((frame) => ({
        time: frame / 30,
        value: [50, 50],
        key: {
          frame,
          value: [50, 50],
          interpolation: "bezier",
          inInterpolation: "bezier",
          outInterpolation: "bezier",
          incoming: zero,
          outgoing: zero
        }
      }));
      property.keys[0]![mode] = true;
      const before = structuredClone(layer);
      const batch: HostBatch = {
        schemaVersion: 1,
        taskId: "fake_modes",
        summary: "Independent automatic control refusal",
        compId: 12,
        expectRevision: ae.revision(12),
        operations: [
          {
            op: "createShape",
            ref: "extra",
            name: "Extra",
            shape: "rect",
            size: [100, 100],
            fill: [0, 0, 1],
            position: [0, 0]
          },
          {
            op: "setKeyframes",
            layer: { id: layer.id },
            path,
            keys: [{ frame: 10, value: [55, 60], interpolation: "linear" }]
          }
        ]
      };
      const call = async (requestId: string) =>
        (
          await ae.request(
            { schemaVersion: 1, requestId, method: "applyBatch", params: { batch } },
            ae.hostSessionId
          )
        ).result;
      const refusal = await call("mode_refusal");
      assert.equal(refusal.error?.code, "UNSUPPORTED");
      assert.equal(refusal.error?.operationIndex, 1);
      assert.equal(refusal.error?.partialChanges, false);
      assert.equal(ae.undoGroups, 0);
      assert.deepEqual(layer, before);
      const write: BatchOperation = {
        op: "setKeyframes",
        layer: { id: layer.id },
        path,
        keys: before.properties
          .find((entry) => entry.path[1] === path[1])!
          .keys.map((entry) => entry.key)
          .filter((key): key is BatchKey => {
            assert.notEqual(
              typeof key.value,
              "string",
              "Transform fixture cannot contain Source Text keys"
            );
            return true;
          })
      };
      const interior = batch.operations[1]!;
      batch.operations = [write];
      assert.equal((await call("mode_rewrite")).status, "ok");
      if (mode === "spatialAutoBezier") {
        assert.equal(property.keys[0]!.spatialAutoBezier, true);
        batch.expectRevision = ae.revision(12);
        batch.operations = [write, interior];
        const result = await call("mode_later");
        assert.equal(result.error?.code, "UNSUPPORTED");
        assert.equal(result.error?.operationIndex, 1);
        assert.equal(result.error?.partialChanges, false);
        assert.equal(ae.undoGroups, 1);
      } else assert.equal(property.keys[0]![mode], undefined);
    }
  );
for (const removed of [5, 15])
  test(
    "fake raw preflight refuses discarding a surviving custom speed when removing " + removed,
    async () => {
      const ae = new FakeAe();
      const batch: HostBatch = {
        schemaVersion: 1,
        taskId: "fake_removal",
        summary: "Independent speed preservation",
        compId: 12,
        expectRevision: ae.revision(12),
        operations: [
          {
            op: "createShape",
            ref: "card",
            name: "Card",
            shape: "rect",
            size: [100, 100],
            fill: [0, 0, 1],
            position: [0, 0]
          },
          {
            op: "setKeyframes",
            layer: { ref: "card" },
            path: ["ADBE Transform Group", "ADBE Opacity"],
            keys: [5, 15].map((frame) => ({
              frame,
              value: 50,
              interpolation: "bezier",
              inInterpolation: "bezier",
              outInterpolation: "bezier",
              incoming: [{ speed: frame === 5 ? 0 : 12, influence: 20 }],
              outgoing: [{ speed: frame === 15 ? 0 : 7, influence: 80 }]
            }))
          },
          {
            op: "removeKeyframes",
            layer: { ref: "card" },
            path: ["ADBE Transform Group", "ADBE Opacity"],
            frames: [removed]
          }
        ]
      };
      const result = (
        await ae.request(
          { schemaVersion: 1, requestId: "discard_speed", method: "applyBatch", params: { batch } },
          ae.hostSessionId
        )
      ).result;
      assert.equal(result.error?.code, "INVALID_VALUE");
      assert.equal(result.error?.operationIndex, 2);
      assert.equal(result.error?.partialChanges, false);
      assert.equal(ae.comps.get(12)!.layers.length, 0);
      assert.equal(ae.undoGroups, 0);
    }
  );
test("custom easing is copied independently by the fake host and preserves other keys", async () => {
  const ae = new FakeAe();
  const context = await capturePlanContext(ae, 12);
  const result = await applyPlan(
    ae,
    editPlan(context, [
      title,
      {
        op: "setKeyframes",
        layer: { ref: "title" },
        property: "opacity",
        keys: [{ frame: 15, value: 100, ease: "hold" }]
      },
      {
        op: "setKeyframes",
        layer: { ref: "title" },
        property: "opacity",
        keys: [
          {
            frame: 0,
            value: 0,
            ease: "custom",
            incoming: [{ speed: 0, influence: 20 }],
            outgoing: [{ speed: 7, influence: 80 }]
          }
        ]
      }
    ]),
    context,
    { requestId: "custom_fake" }
  );
  assert.equal(result.status, "ok", result.error?.message);
  const keys = ae.comps.get(12)!.layers[0]!.properties[4]!.keys;
  assert.deepEqual(
    keys.map((key) => key.time),
    [0, 0.5]
  );
  assert.equal(keys[1]!.key.interpolation, "hold");
  const custom = keys[0]!.key;
  assert.equal(custom.interpolation, "bezier");
  if (custom.interpolation !== "bezier") return;
  assert.deepEqual(custom.incoming, [{ speed: 0, influence: 20 }]);
  assert.deepEqual(custom.outgoing, [{ speed: 7, influence: 80 }]);
  assert.equal(custom.inInterpolation, "bezier");
  assert.equal(custom.outInterpolation, "bezier");
});
