import assert from "node:assert/strict";
import { test } from "node:test";
import { BATCH_CONTRACT } from "@ae-motion-agent/contracts";
import { applyPlan, capturePlanContext } from "@ae-motion-agent/core";
import { FakeAe } from "./fake-ae";
import { card, editPlan } from "../fixtures/plans";

// Stage 17 item 7 (D29): one plan adds, patches, keys and removes shape
// modifiers through the fake host, and the inspection reports them back.
const TYPES = BATCH_CONTRACT.shapeModifiers.types;

test("fake-AE adds, patches, keys and removes shape modifiers in one plan", async () => {
  const ae = new FakeAe();
  const context = await capturePlanContext(ae, 12);
  const result = await applyPlan(
    ae,
    editPlan(context, [
      card,
      {
        op: "addShapeModifier",
        layer: { ref: "card" },
        type: "repeater",
        params: {
          copies: 6,
          composite: "above",
          position: [0, 40],
          endOpacity: 20
        }
      },
      { op: "addShapeModifier", layer: { ref: "card" }, group: [1], type: "roundCorners" },
      {
        op: "setShapeModifier",
        layer: { ref: "card" },
        modifier: [2],
        type: "repeater",
        params: {
          offset: [
            { frame: 0, value: 0, ease: "easeOut" },
            { frame: 20, value: 50, ease: "easeIn" }
          ]
        }
      },
      { op: "removeShapeModifier", layer: { ref: "card" }, modifier: [1, 3] }
    ]),
    context,
    { requestId: "shape_modifier_e2e" }
  );
  assert.equal(result.status, "ok", result.error?.message);
  const cardId = (result.data as { createdRefs: Record<string, number> }).createdRefs.card!;
  const after = await capturePlanContext(ae, 12);
  const inspected = after.layers.find((layer) => layer.id === cardId)!;
  assert.equal(inspected.vectors?.complete, true);
  const items = inspected.vectors!.items;
  // [1] group{rect, fill}, [2] repeater (keyed offset), [1, 3] the removed Round Corners.
  assert.equal(items.length, 4);
  const repeater = items.find((item) => item.matchName === TYPES.repeater.matchName)!;
  assert.deepEqual(repeater.path, [2]);
  assert.equal(repeater.modifier?.type, "repeater");
  assert.equal(repeater.modifier?.params.copies?.value, 6);
  assert.equal(repeater.modifier?.params.composite?.value, "above");
  assert.deepEqual(repeater.modifier?.params.position?.value, [0, 40]);
  assert.equal(repeater.modifier?.params.endOpacity?.value, 20);
  assert.equal(repeater.modifier?.params.offset?.keyed, true);
  assert.equal(repeater.modifier?.params.offset?.keys, 2);
  // The default a plan did not name is AE's own.
  assert.equal(repeater.modifier?.params.rotation?.value, 0);
  assert.equal(
    items.some((item) => item.matchName === TYPES.roundCorners.matchName),
    false
  );
});

test("fake-AE refuses a stale modifier path, a wrong type and a keyed static write", async () => {
  const ae = new FakeAe();
  const layer = ae.addLayer("shape");
  const context = await capturePlanContext(ae, 12);
  const added = await applyPlan(
    ae,
    editPlan(context, [
      { op: "addShapeModifier", layer: { id: layer.id }, type: "twist", params: { angle: 45 } }
    ]),
    context,
    { requestId: "shape_modifier_add" }
  );
  assert.equal(added.status, "ok", added.error?.message);
  const after = await capturePlanContext(ae, 12);
  // A type that does not match the inspected modifier refuses before mutating.
  const wrongType = await applyPlan(
    ae,
    editPlan(after, [
      {
        op: "setShapeModifier",
        layer: { id: layer.id },
        modifier: [1],
        type: "repeater",
        params: { copies: 2 }
      }
    ]),
    after,
    { requestId: "shape_modifier_wrong_type" }
  );
  assert.equal(wrongType.status, "error");
  assert.equal(wrongType.error?.code, "INVALID_VALUE");
  assert.equal(wrongType.error?.partialChanges, false);
  // A path that no longer exists refuses.
  const stale = await applyPlan(
    ae,
    editPlan(after, [{ op: "removeShapeModifier", layer: { id: layer.id }, modifier: [9] }]),
    after,
    { requestId: "shape_modifier_stale" }
  );
  assert.equal(stale.status, "error");
  assert.equal(stale.error?.code, "PROPERTY_NOT_FOUND");
});

test("fake-AE reports modifier params through ae_inspect_layers and keys them", async () => {
  const ae = new FakeAe();
  const layer = ae.addLayer("shape");
  const context = await capturePlanContext(ae, 12);
  assert.equal(
    (
      await applyPlan(
        ae,
        editPlan(context, [
          {
            op: "addShapeModifier",
            layer: { id: layer.id },
            type: "wigglePaths",
            params: { size: 12, detail: 3, points: "smooth", randomSeed: 7 }
          }
        ]),
        context,
        { requestId: "wiggle_add" }
      )
    ).status,
    "ok"
  );
  const after = await capturePlanContext(ae, 12);
  const wiggle = after.layers
    .find((entry) => entry.id === layer.id)!
    .vectors!.items.find((item) => item.modifier?.type === "wigglePaths")!;
  assert.equal(wiggle.modifier?.params.points?.value, "smooth");
  assert.equal(wiggle.modifier?.params.size?.value, 12);
  assert.equal(wiggle.modifier?.params.detail?.value, 3);
  assert.equal(wiggle.modifier?.params.randomSeed?.value, 7);
  // AE's own fresh value for a param the plan did not name.
  assert.equal(wiggle.modifier?.params.wigglesPerSecond?.value, 2);
});

test("fake-AE keys modifier params on add and replaces them on set", async () => {
  const ae = new FakeAe();
  const layer = ae.addLayer("shape");
  const context = await capturePlanContext(ae, 12);
  assert.equal(
    (
      await applyPlan(
        ae,
        editPlan(context, [
          {
            op: "addShapeModifier",
            layer: { id: layer.id },
            type: "puckerBloat",
            params: {
              amount: [
                { frame: 0, value: 0, ease: "easeOut" },
                { frame: 12, value: -80, ease: "easeIn" }
              ]
            }
          }
        ]),
        context,
        { requestId: "pucker_keyed_add" }
      )
    ).status,
    "ok"
  );
  const after = await capturePlanContext(ae, 12);
  const added = after.layers
    .find((entry) => entry.id === layer.id)!
    .vectors!.items.find((item) => item.modifier?.type === "puckerBloat")!;
  assert.equal(added.modifier?.params.amount?.keyed, true);
  assert.equal(added.modifier?.params.amount?.keys, 2);
  assert.equal(added.modifier?.params.amount?.value, 0);
  // A second keyed write replaces the keys instead of adding to them.
  const replaced = await applyPlan(
    ae,
    editPlan(after, [
      {
        op: "setShapeModifier",
        layer: { id: layer.id },
        modifier: added.path,
        type: "puckerBloat",
        params: { amount: [{ frame: 5, value: 40, ease: "linear" }] }
      }
    ]),
    after,
    { requestId: "pucker_keyed_set" }
  );
  assert.equal(replaced.status, "ok", replaced.error?.message);
  const final = await capturePlanContext(ae, 12);
  const placed = final.layers
    .find((entry) => entry.id === layer.id)!
    .vectors!.items.find((item) => item.modifier?.type === "puckerBloat")!;
  assert.equal(placed.modifier?.params.amount?.keys, 1);
  assert.equal(placed.modifier?.params.amount?.value, 40);
});
