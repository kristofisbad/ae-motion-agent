import assert from "node:assert/strict";
import { test } from "node:test";
import { applyPlan, capturePlanContext } from "@ae-motion-agent/core";
import { textAnimatorPlans } from "../fixtures/plans";
import { FakeAe } from "./fake-ae";

// D28 regression: the fake AE models the real AE 26.5.4 numbering — basedOn
// lives on "ADBE Text Range Type2" (1-4), units stay percentage (1) — and the
// inspection reports both.
test("fake AE text animator plans inspect with basedOn on Type2 and units percentage", async () => {
  const ae = new FakeAe();
  const context = await capturePlanContext(ae, 12);
  const typewriter = await applyPlan(ae, textAnimatorPlans(context).typewriter, context, {
    requestId: "text_typewriter"
  });
  assert.equal(typewriter.status, "ok", typewriter.error?.message);
  const context2 = await capturePlanContext(ae, 12);
  const wordReveal = await applyPlan(ae, textAnimatorPlans(context2).wordReveal, context2, {
    requestId: "text_word_reveal"
  });
  assert.equal(wordReveal.status, "ok", wordReveal.error?.message);
  const after = await capturePlanContext(ae, 12);
  const title = after.layers.find(
    (layer) =>
      layer.id === (typewriter.data as { createdRefs: Record<string, number> }).createdRefs.title
  )!;
  const box = after.layers.find(
    (layer) =>
      layer.id === (wordReveal.data as { createdRefs: Record<string, number> }).createdRefs.box
  )!;
  const titleAnimators = title.textAnimators!;
  assert.equal(titleAnimators.complete, true);
  assert.equal(titleAnimators.items.length, 1);
  const titleSelector = titleAnimators.items[0]!.selectors[0]!;
  assert.equal(titleSelector.basedOn, "characters");
  assert.equal(titleSelector.units, "percentage");
  assert.equal(titleSelector.shape, "rampUp");
  assert.equal(titleSelector.end.value, 80);
  assert.equal(titleSelector.offset.keyed, true);
  assert.equal(titleSelector.offset.keys, 2);
  assert.equal(titleAnimators.items[0]!.properties.opacity?.value, 0);
  assert.deepEqual(titleAnimators.items[0]!.properties.position?.value, [0, -40, 0]);
  const boxAnimators = box.textAnimators!;
  assert.equal(boxAnimators.items.length, 1);
  const wordSelector = boxAnimators.items[0]!.selectors[0]!;
  assert.equal(boxAnimators.items[0]!.name, "Word reveal");
  assert.equal(wordSelector.basedOn, "words");
  assert.equal(wordSelector.units, "percentage");
  assert.equal(wordSelector.shape, "rampDown");
  assert.equal(wordSelector.start.value, 0);
  assert.equal(wordSelector.end.value, 100);
});

// Native caps are one fontCapsOption state: the word fixture's allCaps box
// keeps allCaps after a smallCaps false patch, and its fill colour animator
// inspects as RGB.
test("fake AE text caps follow the single native caps state", async () => {
  const ae = new FakeAe();
  const context = await capturePlanContext(ae, 12);
  const wordReveal = await applyPlan(ae, textAnimatorPlans(context).wordReveal, context, {
    requestId: "text_word_reveal"
  });
  assert.equal(wordReveal.status, "ok", wordReveal.error?.message);
  const boxId = (wordReveal.data as { createdRefs: Record<string, number> }).createdRefs.box!;
  const reply = await ae.request({
    schemaVersion: 1,
    requestId: "inspect_box",
    method: "inspectLayers",
    params: { compId: 12, layerIds: [boxId] }
  });
  const text = JSON.stringify(reply);
  assert.ok(text.includes('"allCaps":true'), text);
  assert.ok(text.includes('"smallCaps":false'), text);
  assert.ok(/"fillColor":\{"value":\[[^\],]+,[^\],]+,[^\],]+\],/.test(text), text);
});
