import assert from "node:assert/strict";
import { test } from "node:test";
import { validateToolResult } from "@ae-motion-agent/contracts";
import { applyPlan, capturePlanContext } from "@ae-motion-agent/core";
import { editPlan } from "../fixtures/plans";
import { FakeAe, type FakeVectorNode } from "./fake-ae";

test("FakeAe applies createText/setTextStyle tracking/justify, rect roundness, colorKeys and trimPaths", async () => {
  const ae = new FakeAe(30);
  const user = ae.addLayer("shape", "User layer");
  user.selected = true;
  const context = await capturePlanContext(ae, 12);
  const plan = editPlan(context, [
    {
      op: "createText",
      ref: "t1",
      text: "HELLO",
      style: { font: "ArialMT", size: 72, fill: "#FFFFFF", tracking: 50, justify: "center" },
      position: [960, 540]
    },
    { op: "setTextStyle", layer: { ref: "t1" }, style: { tracking: 120, justify: "right" } },
    {
      op: "createShape",
      ref: "box",
      shape: "rect",
      size: [400, 200],
      roundness: 20,
      fill: "#FF0000",
      position: [960, 540]
    },
    { op: "setRoundness", layer: { ref: "box" }, vector: [1, 1], roundness: 40 },
    {
      op: "setFill",
      layer: { ref: "box" },
      vector: [1, 2],
      fill: {
        colorKeys: [
          { frame: 0, value: "#FF0000", ease: "easeOut" },
          { frame: 15, value: "#00FF00", ease: "easeIn" }
        ]
      }
    },
    {
      op: "setTrimPaths",
      layer: { ref: "box" },
      group: [1],
      index: 3,
      trim: {
        start: 0,
        end: [
          { frame: 0, value: 0, ease: "easeOut" },
          { frame: 20, value: 100, ease: "easeIn" }
        ],
        offset: 90
      }
    },
    { op: "setTrimPaths", layer: { ref: "box" }, vector: [1, 3], trim: { offset: 180 } }
  ]);
  const result = await applyPlan(ae, plan, context, { requestId: "st_fake" });
  assert.ok(validateToolResult(result));
  assert.equal(result.status, "ok", result.error?.message);
  const refs = (result.data as { createdRefs: Record<string, number> }).createdRefs;
  const layers = ae.comps.get(12)!.layers;
  const t1 = layers.find((l) => l.id === refs.t1)!;
  const box = layers.find((l) => l.id === refs.box)!;
  assert.equal(t1.text?.tracking, 120);
  assert.equal(t1.text?.justify, "right");
  const contents = (box.vectors as FakeVectorNode[])[0]!.children!;
  assert.equal((contents[0] as unknown as { roundness: { value: number } }).roundness.value, 40);
  assert.equal(contents[1]!.color!.keyed, true);
  assert.equal((contents[1]!.color as unknown as { keys: number }).keys, 2);
  const trim = contents[2] as unknown as {
    start: { value: number };
    end: { keyed: boolean; keys: number };
    offset: { value: number };
  };
  assert.equal(trim.start.value, 0);
  assert.equal(trim.end.keyed, true);
  assert.equal(trim.end.keys, 2);
  assert.equal(trim.offset.value, 180);

  // Stale revision is rejected after mutation.
  const stale = await applyPlan(ae, plan, context, { requestId: "st_stale" });
  assert.equal(stale.status, "error");
  assert.equal(stale.error?.code, "STALE_STATE");

  // Selection restored.
  assert.deepEqual(
    layers.filter((l) => l.selected).map((l) => l.id),
    [user.id]
  );
});

// Checkpoint 14 found that a comp with trim paths refused every later plan:
// the executor dropped roundness and trim start/end/offset from the captured
// vectors, and the context validator requires them.
test("a later plan still runs in a comp that has trim paths, keyed colours and roundness", async () => {
  const ae = new FakeAe(30);
  const first = await capturePlanContext(ae, 12);
  const built = await applyPlan(
    ae,
    editPlan(first, [
      {
        op: "createShape",
        ref: "box",
        shape: "rect",
        size: [400, 200],
        roundness: 20,
        fill: "#FF0000",
        position: [960, 540]
      },
      {
        op: "setFill",
        layer: { ref: "box" },
        vector: [1, 2],
        fill: {
          colorKeys: [
            { frame: 0, value: "#FF0000", ease: "linear" },
            { frame: 10, value: "#0000FF", ease: "linear" }
          ]
        }
      },
      {
        op: "setTrimPaths",
        layer: { ref: "box" },
        group: [1],
        index: 3,
        trim: {
          start: 0,
          end: [
            { frame: 0, value: 0, ease: "linear" },
            { frame: 20, value: 100, ease: "linear" }
          ],
          offset: 0
        }
      }
    ]),
    first,
    { requestId: "trim_first" }
  );
  assert.equal(built.status, "ok", built.error?.message);
  const boxId = (built.data as { createdRefs: Record<string, number> }).createdRefs.box!;
  const second = await capturePlanContext(ae, 12);
  const box = second.layers.find((layer) => layer.id === boxId)!;
  const trim = (box.vectors as unknown as { items: Record<string, unknown>[] }).items.find(
    (item) => item.matchName === "ADBE Vector Filter - Trim"
  )!;
  assert.ok(trim.start && trim.end && trim.offset, "trim state survives context capture");
  const renamed = await applyPlan(
    ae,
    editPlan(second, [{ op: "rename", layer: { id: boxId }, name: "Box" }]),
    second,
    { requestId: "trim_second" }
  );
  assert.equal(renamed.status, "ok", renamed.error?.message);
});
