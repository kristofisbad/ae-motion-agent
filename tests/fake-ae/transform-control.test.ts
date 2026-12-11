import assert from "node:assert/strict";
import { test } from "node:test";
import { applyPlan, capturePlanContext, compilePlan } from "@ae-motion-agent/core";
import { editPlan } from "../fixtures/plans";
import { FakeAe, type FakeLayer } from "./fake-ae";

const position = (layer: FakeLayer) =>
  layer.properties.find((property) => property.path[1] === "ADBE Position")!;
const rotation = (layer: FakeLayer) =>
  layer.properties.find((property) => property.path[1] === "ADBE Rotate Z")!;
const child = (layer: FakeLayer, name: string) =>
  layer.properties.find((property) => property.path[1] === name);

async function run(
  ae: FakeAe,
  _layer: FakeLayer,
  operations: Parameters<typeof editPlan>[1],
  requestId: string
) {
  const context = await capturePlanContext(ae, 12);
  const result = await applyPlan(ae, editPlan(context, operations), context, { requestId });
  return { context, result };
}

test("fake-AE setKeyframes replace clears existing keys in the same plan step", async () => {
  const ae = new FakeAe(30),
    layer = ae.addLayer("shape");
  let { result } = await run(
    ae,
    layer,
    [
      {
        op: "setKeyframes",
        layer: { id: layer.id },
        property: "position",
        keys: [
          { frame: 0, value: [0, 0], ease: "linear" },
          { frame: 20, value: [200, 100], ease: "linear" }
        ]
      }
    ],
    "tc_replace_setup"
  );
  assert.equal(result.status, "ok", result.error?.message);
  assert.equal(position(layer).keys.length, 2);
  ({ result } = await run(
    ae,
    layer,
    [
      {
        op: "setKeyframes",
        layer: { id: layer.id },
        property: "position",
        replace: true,
        keys: [{ frame: 10, value: [50, 60], ease: "easeIn" }]
      }
    ],
    "tc_replace"
  ));
  assert.equal(result.status, "ok", result.error?.message);
  assert.equal(position(layer).keys.length, 1);
  assert.equal(position(layer).keys[0]!.time, 10 / 30);
  assert.deepEqual(position(layer).keys[0]!.value, [50, 60]);
  assert.equal(position(layer).keys[0]!.key.interpolation, "bezier");
});

test("fake-AE setKeyEase re-eases keys in place, all or by frame, and refuses unknown frames", async () => {
  const ae = new FakeAe(30),
    layer = ae.addLayer("shape");
  let { result } = await run(
    ae,
    layer,
    [
      {
        op: "setKeyframes",
        layer: { id: layer.id },
        property: "rotation",
        keys: [
          { frame: 0, value: 0, ease: "linear" },
          { frame: 10, value: 90, ease: "linear" },
          { frame: 20, value: 180, ease: "linear" }
        ]
      }
    ],
    "tc_ease_setup"
  );
  assert.equal(result.status, "ok", result.error?.message);
  ({ result } = await run(
    ae,
    layer,
    [{ op: "setKeyEase", layer: { id: layer.id }, property: "rotation", ease: "hold" }],
    "tc_ease_all"
  ));
  assert.equal(result.status, "ok", result.error?.message);
  assert.deepEqual(
    rotation(layer).keys.map((key) => key.key.interpolation),
    ["hold", "hold", "hold"]
  );
  // Values and times untouched.
  assert.deepEqual(
    rotation(layer).keys.map((key) => key.time),
    [0, 10 / 30, 20 / 30]
  );
  assert.deepEqual(
    rotation(layer).keys.map((key) => key.value),
    [0, 90, 180]
  );
  ({ result } = await run(
    ae,
    layer,
    [
      {
        op: "setKeyEase",
        layer: { id: layer.id },
        property: "rotation",
        frames: [10],
        ease: "custom",
        incoming: [{ speed: 12, influence: 40 }],
        outgoing: [{ speed: 0, influence: 40 }]
      }
    ],
    "tc_ease_frame"
  ));
  assert.equal(result.status, "ok", result.error?.message);
  const keys = rotation(layer).keys;
  assert.equal(keys[0]!.key.interpolation, "hold");
  assert.equal(keys[1]!.key.interpolation, "bezier");
  assert.deepEqual(keys[1]!.key.incoming, [{ speed: 12, influence: 40 }]);
  assert.equal(keys[2]!.key.interpolation, "hold");
  ({ result } = await run(
    ae,
    layer,
    [
      {
        op: "setKeyEase",
        layer: { id: layer.id },
        property: "rotation",
        frames: [7],
        ease: "linear"
      }
    ],
    "tc_ease_unknown"
  ));
  assert.equal(result.status, "error");
  assert.equal(result.error?.code, "INVALID_VALUE");
});

test("fake-AE separate dimensions migrates keys to positionX/positionY and joins back", async () => {
  const ae = new FakeAe(30),
    layer = ae.addLayer("shape");
  let { result } = await run(
    ae,
    layer,
    [
      {
        op: "setKeyframes",
        layer: { id: layer.id },
        property: "position",
        keys: [
          { frame: 0, value: [10, 20], ease: "linear" },
          { frame: 10, value: [110, 220], ease: "linear" }
        ]
      }
    ],
    "tc_sep_setup"
  );
  assert.equal(result.status, "ok", result.error?.message);
  // positionX on an unseparated layer is refused by the validator.
  ({ result } = await run(
    ae,
    layer,
    [{ op: "setProperty", layer: { id: layer.id }, property: "positionX", value: 5 }],
    "tc_sep_refused"
  ));
  assert.equal(result.status, "error");
  assert.equal(result.error?.code, "VALIDATION_FAILED");
  // Separating in the same plan as a positionX edit is refused too.
  ({ result } = await run(
    ae,
    layer,
    [
      { op: "setSeparateDimensions", layer: { id: layer.id }, separate: true },
      { op: "setProperty", layer: { id: layer.id }, property: "positionX", value: 5 }
    ],
    "tc_sep_same_plan"
  ));
  assert.equal(result.status, "error");
  assert.equal(result.error?.code, "VALIDATION_FAILED");
  assert.equal(position(layer).dimensionsSeparated, false);
  ({ result } = await run(
    ae,
    layer,
    [{ op: "setSeparateDimensions", layer: { id: layer.id }, separate: true }],
    "tc_sep"
  ));
  assert.equal(result.status, "ok", result.error?.message);
  assert.equal(position(layer).dimensionsSeparated, true);
  assert.equal(position(layer).keys.length, 0, "leader keys migrated away");
  assert.deepEqual(
    child(layer, "ADBE Position_0")?.keys.map((key) => key.value),
    [10, 110]
  );
  assert.deepEqual(
    child(layer, "ADBE Position_1")?.keys.map((key) => key.value),
    [20, 220]
  );
  // A later plan can drive the separated children.
  ({ result } = await run(
    ae,
    layer,
    [
      { op: "removeKeyframes", layer: { id: layer.id }, property: "positionX", frames: [0, 10] },
      { op: "setProperty", layer: { id: layer.id }, property: "positionX", value: 42 }
    ],
    "tc_sep_x"
  ));
  assert.equal(result.status, "ok", result.error?.message);
  assert.equal(child(layer, "ADBE Position_0")?.value, 42);
  ({ result } = await run(
    ae,
    layer,
    [
      {
        op: "setKeyframes",
        layer: { id: layer.id },
        property: "positionY",
        replace: true,
        keys: [{ frame: 5, value: 7, ease: "easeOut" }]
      }
    ],
    "tc_sep_ky"
  ));
  assert.equal(result.status, "ok", result.error?.message);
  assert.equal(child(layer, "ADBE Position_1")?.keys.length, 1);
  // The separated leader itself is refused at the host level.
  ({ result } = await run(
    ae,
    layer,
    [{ op: "setProperty", layer: { id: layer.id }, property: "position", value: [1, 2] }],
    "tc_sep_leader"
  ));
  assert.equal(result.status, "error");
  assert.equal(result.error?.code, "UNSUPPORTED");
  // Key the separated X child once more so the join has keys to migrate back.
  ({ result } = await run(
    ae,
    layer,
    [
      {
        op: "setKeyframes",
        layer: { id: layer.id },
        property: "positionX",
        replace: true,
        keys: [{ frame: 3, value: 9, ease: "linear" }]
      }
    ],
    "tc_sep_x2"
  ));
  assert.equal(result.status, "ok", result.error?.message);
  // Joining removes the children again and migrates their keys back onto the
  // leader (native fact), so the leader is keyed again.
  ({ result } = await run(
    ae,
    layer,
    [{ op: "setSeparateDimensions", layer: { id: layer.id }, separate: false }],
    "tc_join"
  ));
  assert.equal(result.status, "ok", result.error?.message);
  assert.equal(position(layer).dimensionsSeparated, false);
  assert.equal(child(layer, "ADBE Position_0"), undefined);
  assert.equal(child(layer, "ADBE Position_1"), undefined);
  assert.deepEqual(
    position(layer).keys.map((key) => key.value),
    [[9, 7]]
  );
  // A static write to the keyed leader is refused until the keys are removed.
  ({ result } = await run(
    ae,
    layer,
    [{ op: "setProperty", layer: { id: layer.id }, property: "position", value: [1, 2] }],
    "tc_join_static"
  ));
  assert.equal(result.status, "error");
  assert.equal(result.error?.code, "INVALID_VALUE");
  ({ result } = await run(
    ae,
    layer,
    [
      { op: "removeKeyframes", layer: { id: layer.id }, property: "position", frames: [3] },
      { op: "setProperty", layer: { id: layer.id }, property: "position", value: [7, 8] }
    ],
    "tc_join_clear"
  ));
  assert.equal(result.status, "ok", result.error?.message);
  assert.deepEqual(position(layer).value, [7, 8]);
});

test("fake-AE setAutoOrient stores the mode on the layer", async () => {
  const ae = new FakeAe(30),
    layer = ae.addLayer("shape");
  const { result } = await run(
    ae,
    layer,
    [{ op: "setAutoOrient", layer: { id: layer.id }, mode: "alongPath" }],
    "tc_orient"
  );
  assert.equal(result.status, "ok", result.error?.message);
  assert.equal(layer.autoOrient, "alongPath");
  const back = await run(
    ae,
    layer,
    [{ op: "setAutoOrient", layer: { id: layer.id }, mode: "off" }],
    "tc_orient_off"
  );
  assert.equal(back.result.status, "ok", back.result.error?.message);
  assert.equal(layer.autoOrient, "off");
});

test("fake-AE stores per-key spatial interpolation and tangents on Position keys", async () => {
  const ae = new FakeAe(30),
    layer = ae.addLayer("shape");
  const { result } = await run(
    ae,
    layer,
    [
      {
        op: "setKeyframes",
        layer: { id: layer.id },
        property: "position",
        keys: [
          { frame: 0, value: [0, 0], ease: "linear", spatial: "linear" },
          {
            frame: 10,
            value: [100, 0],
            ease: "ease",
            spatial: "bezier",
            inTangent: [-20, 0],
            outTangent: [20, 0]
          },
          { frame: 20, value: [200, 100], ease: "ease", spatial: "auto" },
          { frame: 30, value: [300, 100], ease: "linear", spatial: "continuous" }
        ]
      }
    ],
    "tc_spatial"
  );
  assert.equal(result.status, "ok", result.error?.message);
  const keys = position(layer).keys;
  assert.equal(keys[0]!.spatialAutoBezier, false);
  assert.equal(keys[1]!.spatialAutoBezier, false);
  assert.deepEqual(keys[1]!.spatialInTangent, [-20, 0]);
  assert.deepEqual(keys[1]!.spatialOutTangent, [20, 0]);
  assert.equal(keys[2]!.spatialAutoBezier, true);
  assert.equal(keys[2]!.spatialContinuous, false);
  assert.equal(keys[3]!.spatialAutoBezier, true);
  assert.equal(keys[3]!.spatialContinuous, true);
});

test("fake-AE setEffectKeys accepts custom eases on effect parameters", async () => {
  const ae = new FakeAe(30),
    layer = ae.addLayer("shape");
  const operations: Parameters<typeof editPlan>[1] = [
    {
      op: "addEffect",
      layer: { id: layer.id },
      effect: "ADBE Gaussian Blur 2",
      effectRef: "blur",
      params: { "ADBE Gaussian Blur 2-0001": 10 }
    },
    {
      op: "setEffectKeys",
      layer: { id: layer.id },
      effect: { ref: "blur" },
      param: "ADBE Gaussian Blur 2-0001",
      keys: [
        {
          frame: 0,
          value: 0,
          ease: "custom",
          incoming: [{ speed: 0, influence: 50 }],
          outgoing: [{ speed: 20, influence: 50 }]
        },
        { frame: 20, value: 40, ease: "easeOut" }
      ]
    }
  ];
  const { result } = await run(ae, layer, operations, "tc_effectkeys");
  assert.equal(result.status, "ok", result.error?.message);
  const blur = layer.effects![0]!;
  const blurriness = blur.params!.find((entry) => entry.name === "Blurriness")!;
  assert.deepEqual(
    blurriness.keys.map((key) => [key.time, key.value, key.ease]),
    [
      [0, 0, "custom"],
      [20 / 30, 40, "easeOut"]
    ]
  );
  // The compiled batch carries the custom descriptors for the host to replicate.
  const context = await capturePlanContext(ae, 12);
  const compiled = compilePlan(editPlan(context, operations), context);
  const keyed = compiled.batch.operations.find((op) => op.op === "setEffectKeys") as Extract<
    (typeof compiled.batch.operations)[number],
    { op: "setEffectKeys" }
  >;
  assert.deepEqual(keyed.keys[0], {
    frame: 0,
    value: 0,
    ease: "custom",
    incoming: [{ speed: 0, influence: 50 }],
    outgoing: [{ speed: 20, influence: 50 }]
  });
});

test("fake-AE refuses setKeyEase together with a key retime in one plan", async () => {
  const ae = new FakeAe(30),
    layer = ae.addLayer("shape");
  const { result } = await run(
    ae,
    layer,
    [
      {
        op: "setKeyframes",
        layer: { id: layer.id },
        property: "rotation",
        keys: [
          { frame: 0, value: 0, ease: "linear" },
          { frame: 10, value: 90, ease: "linear" }
        ]
      }
    ],
    "tc_conflict_setup"
  );
  assert.equal(result.status, "ok", result.error?.message);
  const conflict = await run(
    ae,
    layer,
    [
      { op: "offsetKeys", layer: { id: layer.id }, frames: 5 },
      { op: "setKeyEase", layer: { id: layer.id }, property: "rotation", ease: "hold" }
    ],
    "tc_conflict"
  );
  assert.equal(conflict.result.status, "error");
  assert.equal(conflict.result.error?.code, "VALIDATION_FAILED");
});
