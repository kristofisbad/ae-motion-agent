import assert from "node:assert/strict";
import { test } from "node:test";
import { applyPlan, capturePlanContext } from "@ae-motion-agent/core";
import { editPlan } from "../fixtures/plans";
import { FakeAe } from "./fake-ae";

for (const fps of [24, 30, 30000 / 1001])
  test(
    "independent fake/core stagger moves whole layers in one undo group at fps " + fps,
    async () => {
      const ae = new FakeAe(fps);
      // addLayer stacks new layers on top, so the stack is c, b, a.
      const a = ae.addLayer("shape"),
        b = ae.addLayer("shape"),
        c = ae.addLayer("text", "Owner comment");
      const frame = 1 / fps;
      ae.edit(b, (layer) => {
        layer.timing = { startTime: 0, inPoint: 6 * frame, outPoint: 40 * frame };
      });
      const setup = await capturePlanContext(ae, 12);
      const keyed = await applyPlan(
        ae,
        editPlan(setup, [
          {
            op: "setKeyframes",
            layer: { id: b.id },
            property: "opacity",
            keys: [{ frame: 10, value: 50, ease: "linear" }]
          }
        ]),
        setup,
        { requestId: "stagger_keys_" + String(fps).replace(/\W/g, "_") }
      );
      assert.equal(keyed.status, "ok", keyed.error?.message);
      b.selected = true;
      const context = await capturePlanContext(ae, 12);
      const plan = editPlan(context, [
        {
          op: "stagger",
          layers: [{ id: a.id }, { id: b.id }, { id: c.id }],
          stepFrames: 3,
          order: "topToBottom"
        }
      ]);
      const result = await applyPlan(ae, plan, context, {
        requestId: "stagger_" + String(fps).replace(/\W/g, "_")
      });
      assert.equal(result.status, "ok", result.error?.message);
      assert.equal(ae.undoGroups, 2);
      assert.equal(ae.undoDepth, 0);
      assert.ok(result.warnings.some((warning) => /stagger topToBottom, 3 frames/.test(warning)));
      assert.deepEqual(result.changedLayerIds.sort(), [a.id, b.id].sort());
      const close = (actual: number, frames: number) =>
        assert.ok(Math.abs(actual - frames * frame) < 1e-7, actual + " != " + frames + " frames");
      // c stays at 0; b's visible in-point moves 6 -> 3 (start -3); a moves to 6.
      close(c.timing.startTime, 0);
      close(b.timing.startTime, -3);
      close(b.timing.inPoint, 3);
      close(b.timing.outPoint, 37);
      const opacity = b.properties.find((property) => property.path.at(-1) === "ADBE Opacity")!;
      assert.equal(opacity.keys.length, 1);
      close(opacity.keys[0]!.time, 7);
      close(a.timing.startTime, 6);
      close(a.timing.inPoint, 6);
      assert.equal(b.selected, true);
    }
  );
