import assert from "node:assert/strict";
import { test } from "node:test";
import { applyPlan, capturePlanContext } from "@ae-motion-agent/core";
import { editPlan } from "../fixtures/plans";
import { FakeAe } from "./fake-ae";

async function keyed(fps: number) {
  const ae = new FakeAe(fps),
    layer = ae.addLayer("shape");
  const setup = await capturePlanContext(ae, 12);
  const result = await applyPlan(
    ae,
    editPlan(setup, [
      {
        op: "setKeyframes",
        layer: { id: layer.id },
        property: "opacity",
        keys: [
          { frame: 0, value: 0, ease: "linear" },
          {
            frame: 10,
            value: 100,
            ease: "custom",
            incoming: [{ speed: 60, influence: 40 }],
            outgoing: [{ speed: 30, influence: 20 }]
          },
          { frame: 20, value: 50, ease: "hold" }
        ]
      }
    ]),
    setup,
    { requestId: "retime_setup_" + String(fps).replace(/\W/g, "_") }
  );
  assert.equal(result.status, "ok", result.error?.message);
  return { ae, layer };
}
const opacity = (layer: ReturnType<FakeAe["addLayer"]>) =>
  layer.properties.find((property) => property.path[1] === "ADBE Opacity")!;

for (const fps of [24, 30, 30000 / 1001])
  test("independent fake/core offsetKeys and scaleKeyTiming at fps " + fps, async () => {
    const { ae, layer } = await keyed(fps);
    let context = await capturePlanContext(ae, 12);
    let result = await applyPlan(
      ae,
      editPlan(context, [{ op: "offsetKeys", layer: { id: layer.id }, frames: 5 }]),
      context,
      { requestId: "retime_offset_" + String(fps).replace(/\W/g, "_") }
    );
    assert.equal(result.status, "ok", result.error?.message);
    assert.deepEqual(result.changedLayerIds, [layer.id]);
    assert.deepEqual(
      opacity(layer).keys.map((entry) => Math.round(entry.time * fps)),
      [5, 15, 25]
    );
    context = await capturePlanContext(ae, 12);
    result = await applyPlan(
      ae,
      editPlan(context, [
        { op: "scaleKeyTiming", layer: { id: layer.id }, factor: 0.5, anchorFrame: 5 }
      ]),
      context,
      { requestId: "retime_scale_" + String(fps).replace(/\W/g, "_") }
    );
    assert.equal(result.status, "ok", result.error?.message);
    assert.equal(ae.undoGroups, 3);
    assert.equal(ae.undoDepth, 0);
    const keys = opacity(layer).keys;
    assert.deepEqual(
      keys.map((entry) => Math.round(entry.time * fps)),
      [5, 10, 15]
    );
    const middle = keys[1]!.key;
    assert.equal(middle.interpolation, "bezier");
    if (middle.interpolation === "bezier") {
      assert.deepEqual(middle.incoming, [{ speed: 120, influence: 40 }]);
      assert.deepEqual(middle.outgoing, [{ speed: 60, influence: 20 }]);
    }
  });

test("fake refuses retiming without keys and merged keys before mutation", async () => {
  const ae = new FakeAe(30),
    bare = ae.addLayer("shape");
  let context = await capturePlanContext(ae, 12);
  let result = await applyPlan(
    ae,
    editPlan(context, [{ op: "offsetKeys", layer: { id: bare.id }, frames: 2 }]),
    context,
    { requestId: "retime_bare" }
  );
  assert.equal(result.error?.code, "INVALID_VALUE");
  assert.equal(result.error?.partialChanges, false);
  const { ae: keyedAe, layer } = await keyed(30);
  context = await capturePlanContext(keyedAe, 12);
  // Core validation already sees the inspected merge; the fake agrees natively.
  result = await applyPlan(
    keyedAe,
    editPlan(context, [
      { op: "scaleKeyTiming", layer: { id: layer.id }, factor: 0.01, anchorFrame: 0 }
    ]),
    context,
    { requestId: "retime_merge" }
  );
  assert.equal(result.error?.code, "INVALID_VALUE");
  assert.equal(result.error?.partialChanges, false);
});
