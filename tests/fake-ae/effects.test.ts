import assert from "node:assert/strict";
import { test } from "node:test";
import { validateToolResult, type PlanOperation } from "@ae-motion-agent/contracts";
import { applyPlan, capturePlanContext, compilePlan, validatePlan } from "@ae-motion-agent/core";
import { card, editPlan, effectPlans, planContext } from "../fixtures/plans";
import { FakeAe, fakeEffect, type FakeEffect, type FakeLayer } from "./fake-ae";

type Data = { createdRefs: Record<string, number> };
const param = (effect: FakeEffect, name: string) =>
  effect.params!.find((entry) => entry.name === name)!;
async function run(ae: FakeAe, name: string) {
  const context = await capturePlanContext(ae, 12);
  const result = await applyPlan(ae, effectPlans(context)[name]!, context, { requestId: name });
  assert.ok(validateToolResult(result));
  assert.equal(result.status, "ok", result.error?.message);
  const refs = (result.data as Data).createdRefs;
  return (ref: string) => ae.comps.get(12)!.layers.find((layer) => layer.id === refs[ref])!;
}

test("effect edits add, key, reorder, toggle, set and remove by plan refs", async () => {
  const ae = new FakeAe();
  const layer = await run(ae, "effectEdits");
  const effects = layer("card").effects!;
  assert.deepEqual(
    effects.map((effect) => [effect.matchName, effect.name, effect.enabled]),
    [
      ["ADBE Gaussian Blur 2", "Soft", true],
      ["ADBE Glo2", "Glow", false]
    ]
  );
  const [blur, glow] = effects as [FakeEffect, FakeEffect];
  // A static value replaces the parameter's keys.
  assert.equal(param(blur, "Blurriness").value, 4);
  assert.deepEqual(param(blur, "Blurriness").keys, []);
  assert.deepEqual(
    param(blur, "Repeat Edge Pixels").keys.map((key) => [key.value, key.ease]),
    [
      [true, "hold"],
      [false, "hold"]
    ]
  );
  assert.equal(param(glow, "Glow Colors").value, 2);
  assert.equal(param(glow, "Composite Original").value, 2);
  assert.equal(param(glow, "Color A").value, "#FF8800");
  assert.deepEqual(
    param(glow, "Glow Radius").keys.map((key) => [key.time, key.value, key.ease]),
    [
      [0, 10, "easeOut"],
      [20 / 30, 60, "ease"]
    ]
  );
});

test("layer parameters, point and color keys resolve on created layers", async () => {
  const ae = new FakeAe();
  const layer = await run(ae, "effectLinks");
  const [displace, ramp] = layer("bg").effects as [FakeEffect, FakeEffect];
  assert.equal(param(displace, "Displacement Map Layer").value, null);
  assert.equal(param(displace, "Use For Horizontal Displacement").value, 5);
  assert.deepEqual(
    param(ramp, "Start of Ramp").keys.map((key) => key.value),
    [
      [0, 0],
      [200, 150]
    ]
  );
  assert.deepEqual(
    param(ramp, "End Color").keys.map((key) => key.value),
    ["#000000", "#FFFFFF"]
  );
});

test("compiled effect batches carry catalog matchNames and resolved values", () => {
  const context = planContext();
  const batch = compilePlan(effectPlans(context).effectEdits!, context).batch;
  const add = batch.operations[1] as Extract<
    (typeof batch.operations)[number],
    { op: "addEffect" }
  >;
  assert.equal(add.effect, "ADBE Glo2");
  assert.deepEqual(add.params, [
    { param: "ADBE Glo2-0007", value: 2 },
    { param: "ADBE Glo2-0003", value: 40 },
    { param: "ADBE Glo2-0005", value: 2 },
    { param: "ADBE Glo2-0012", value: "#FF8800" }
  ]);
  const keys = batch.operations[3] as Extract<
    (typeof batch.operations)[number],
    { op: "setEffectKeys" }
  >;
  assert.equal(keys.param, "ADBE Glo2-0003");
  // Recompiling the resolved batch's plan form is byte-stable.
  assert.deepEqual(compilePlan(effectPlans(context).effectEdits!, context).batch, batch);
});

function userLayer(ae: FakeAe): FakeLayer {
  const layer = ae.addLayer("footage", "User solid");
  ae.edit(layer, (user) => {
    user.effects = [
      fakeEffect("ADBE Gaussian Blur 2"),
      { matchName: "VIDEOCOPILOT OpticalFlares", name: "Optical Flares", enabled: true },
      fakeEffect("ADBE Tint")
    ];
  });
  return layer;
}
test("inspected effects keep their index identity through removes and moves", async () => {
  const ae = new FakeAe(),
    user = userLayer(ae),
    context = await capturePlanContext(ae, 12);
  const effects = context.layers[0]!.effects!;
  assert.deepEqual(
    effects.items.map((item) => [item.matchName, item.params === null]),
    [
      ["ADBE Gaussian Blur 2", false],
      ["VIDEOCOPILOT OpticalFlares", true],
      ["ADBE Tint", false]
    ]
  );
  const target = (index: number, matchName: string) => ({ index, matchName });
  const layer = { id: user.id };
  const result = await applyPlan(
    ae,
    editPlan(context, [
      { op: "removeEffect", layer, effect: target(2, "VIDEOCOPILOT OpticalFlares") },
      { op: "setEffectOrder", layer, effect: target(3, "ADBE Tint"), index: 1 },
      // Index 1 still names the inspected blur, now second.
      {
        op: "setEffectParams",
        layer,
        effect: target(1, "ADBE Gaussian Blur 2"),
        params: { Blurriness: 7 }
      },
      {
        op: "setEffectParams",
        layer,
        effect: target(3, "ADBE Tint"),
        params: { "Map White To": "#00ff00" }
      }
    ]),
    context,
    { requestId: "inspected" }
  );
  assert.equal(result.status, "ok", result.error?.message);
  assert.deepEqual(
    user.effects!.map((effect) => effect.matchName),
    ["ADBE Tint", "ADBE Gaussian Blur 2"]
  );
  assert.equal(param(user.effects![1]!, "Blurriness").value, 7);
  assert.equal(param(user.effects![0]!, "Map White To").value, "#00FF00");
});

const glow = (extra: Partial<Extract<PlanOperation, { op: "addEffect" }>> = {}): PlanOperation => ({
  op: "addEffect",
  layer: { ref: "card" },
  effect: "ADBE Glo2",
  effectRef: "glow",
  ...extra
});
const refusals: [string, PlanOperation[], string, number][] = [
  ["third-party effect", [card, glow({ effect: "VIDEOCOPILOT OpticalFlares" })], "UNSUPPORTED", 1],
  ["blocked effect", [card, glow({ effect: "ADBE Basic Text" })], "UNSUPPORTED", 1],
  ["ambiguous display name", [card, glow({ effect: "Noise" })], "INVALID_VALUE", 1],
  ["unknown parameter", [card, glow({ params: { Wobble: 1 } })], "PROPERTY_NOT_FOUND", 1],
  ["out of range", [card, glow({ params: { "Glow Radius": 5000 } })], "INVALID_VALUE", 1],
  [
    "unknown dropdown item",
    [card, glow({ params: { "Glow Colors": "Rainbow" } })],
    "INVALID_VALUE",
    1
  ],
  [
    "same param twice",
    [card, glow({ params: { "Glow Radius": 1, "ADBE Glo2-0003": 2 } })],
    "INVALID_VALUE",
    1
  ],
  [
    "mask parameter",
    [
      card,
      { op: "addEffect", layer: { ref: "card" }, effect: "ADBE Fill", params: { "Fill Mask": 1 } }
    ],
    "UNSUPPORTED",
    1
  ],
  [
    "eased checkbox key",
    [
      card,
      { op: "addEffect", layer: { ref: "card" }, effect: "ADBE Gaussian Blur 2", effectRef: "b" },
      {
        op: "setEffectKeys",
        layer: { ref: "card" },
        effect: { ref: "b" },
        param: "Repeat Edge Pixels",
        keys: [{ frame: 0, value: true, ease: "ease" }]
      }
    ],
    "INVALID_VALUE",
    2
  ],
  [
    "keyed layer parameter",
    [
      card,
      { op: "addEffect", layer: { ref: "card" }, effect: "ADBE Displacement Map", effectRef: "d" },
      {
        op: "setEffectKeys",
        layer: { ref: "card" },
        effect: { ref: "d" },
        param: "Displacement Map Layer",
        keys: [{ frame: 0, value: 1, ease: "hold" }]
      }
    ],
    "PROPERTY_NOT_ANIMATABLE",
    2
  ],
  [
    "effect ref on another layer",
    [
      card,
      glow(),
      { ...card, ref: "other" },
      { op: "removeEffect", layer: { ref: "other" }, effect: { ref: "glow" } }
    ],
    "VALIDATION_FAILED",
    3
  ],
  [
    "inspected index on a created layer",
    [
      card,
      { op: "removeEffect", layer: { ref: "card" }, effect: { index: 1, matchName: "ADBE Glo2" } }
    ],
    "VALIDATION_FAILED",
    1
  ],
  [
    "use after remove",
    [
      card,
      glow(),
      { op: "removeEffect", layer: { ref: "card" }, effect: { ref: "glow" } },
      { op: "setEffectEnabled", layer: { ref: "card" }, effect: { ref: "glow" }, enabled: false }
    ],
    "PROPERTY_NOT_FOUND",
    3
  ],
  [
    "order beyond the effect count",
    [
      card,
      glow(),
      { op: "setEffectOrder", layer: { ref: "card" }, effect: { ref: "glow" }, index: 2 }
    ],
    "INVALID_VALUE",
    2
  ],
  [
    "seventeenth effect",
    [
      card,
      ...Array.from({ length: 17 }, (): PlanOperation => ({
        op: "addEffect",
        layer: { ref: "card" },
        effect: "ADBE Tint"
      }))
    ],
    "LIMIT_EXCEEDED",
    17
  ],
  [
    "deleted layer parameter",
    [
      card,
      { ...card, ref: "map" },
      { op: "delete", layer: { ref: "map" } },
      {
        op: "addEffect",
        layer: { ref: "card" },
        effect: "Displacement Map",
        params: { "Displacement Map Layer": { ref: "map" } }
      }
    ],
    "LAYER_NOT_FOUND",
    3
  ],
  [
    "key outside the comp",
    [
      card,
      glow(),
      {
        op: "setEffectKeys",
        layer: { ref: "card" },
        effect: { ref: "glow" },
        param: "Glow Radius",
        keys: [{ frame: 60, value: 1, ease: "linear" }]
      }
    ],
    "INVALID_VALUE",
    2
  ]
];
for (const [label, operations, code, index] of refusals)
  test("effect plans refuse " + label, () => {
    const context = planContext();
    const issue = validatePlan(editPlan(context, operations), context);
    assert.equal(issue?.code, code, issue?.message);
    assert.equal(issue?.operationIndex, index);
  });

test("effect plans refuse more than the per-plan effect operation budget", () => {
  const context = planContext();
  const toggles = Array.from({ length: 64 }, (): PlanOperation => ({
    op: "setEffectEnabled",
    layer: { ref: "card" },
    effect: { ref: "glow" },
    enabled: true
  }));
  const issue = validatePlan(editPlan(context, [card, glow(), ...toggles]), context);
  assert.equal(issue?.code, "LIMIT_EXCEEDED");
  assert.equal(issue?.operationIndex, 65);
});

test("inspected effect state refuses mismatched, expression, foreign and incomplete targets", async () => {
  const ae = new FakeAe(),
    user = userLayer(ae);
  param(user.effects![0]!, "Blurriness").expressionEnabled = true;
  const context = await capturePlanContext(ae, 12);
  const layer = { id: user.id };
  const cases: [PlanOperation, string][] = [
    [
      { op: "removeEffect", layer, effect: { index: 1, matchName: "ADBE Tint" } },
      "PROPERTY_NOT_FOUND"
    ],
    [
      {
        op: "setEffectParams",
        layer,
        effect: { index: 1, matchName: "ADBE Gaussian Blur 2" },
        params: { Blurriness: 1 }
      },
      "UNSUPPORTED"
    ],
    [
      {
        op: "setEffectParams",
        layer,
        effect: { index: 2, matchName: "VIDEOCOPILOT OpticalFlares" },
        params: { Brightness: 1 }
      },
      "UNSUPPORTED"
    ],
    [
      { op: "removeEffect", layer, effect: { index: 4, matchName: "ADBE Tint" } },
      "PROPERTY_NOT_FOUND"
    ]
  ];
  for (const [op, code] of cases) {
    const issue = validatePlan(editPlan(context, [op]), context);
    assert.equal(issue?.code, code, JSON.stringify(op) + ": " + issue?.message);
  }
  ae.edit(user, (entry) => {
    entry.effects = Array.from({ length: 33 }, () => fakeEffect("ADBE Tint"));
  });
  const crowded = await capturePlanContext(ae, 12);
  assert.equal(crowded.layers[0]!.effects!.complete, false);
  const issue = validatePlan(
    editPlan(crowded, [
      {
        op: "setEffectEnabled",
        layer,
        effect: { index: 1, matchName: "ADBE Tint" },
        enabled: false
      }
    ]),
    crowded
  );
  assert.equal(issue?.code, "LIMIT_EXCEEDED");
});
