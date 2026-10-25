import assert from "node:assert/strict";
import { test } from "node:test";
import { planProblem, type SceneSpec } from "@ae-motion-agent/contracts";
import { MotionAgentError, compileScene, STYLES } from "@ae-motion-agent/core";
import { editPlan, planContext } from "../fixtures/plans";

const fonts = ["ArialMT", "Arial-BoldMT", "Geist-Regular", "Geist-Bold"];
function spec(overrides: Partial<SceneSpec> = {}): SceneSpec {
  return {
    schemaVersion: 1,
    comp: { name: "Intro", size: [1920, 1080], frameRate: 30, durationFrames: 150 },
    style: "midnight",
    elements: [
      { id: "bg", type: "solid" },
      { id: "rig", type: "group", layout: { position: [960, 700] } },
      {
        id: "dot",
        type: "shape",
        shape: "ellipse",
        size: [40, 40],
        parent: "rig",
        layout: { position: [1000, 700] }
      },
      {
        id: "title",
        type: "text",
        text: "BUILD",
        size: 100,
        role: "display",
        layout: { align: { h: "center", v: "center" } }
      },
      {
        id: "tag",
        type: "text",
        text: "something great",
        size: 40,
        fill: "muted",
        maxWidth: 800,
        layout: { align: { h: "left", v: "bottom" }, offset: [0, -10] }
      }
    ],
    animations: [
      {
        target: "title",
        property: "opacity",
        keys: [
          { frame: 0, value: 0, ease: "linear" },
          { frame: 15, value: 100, ease: "easeOut" }
        ]
      }
    ],
    ...overrides
  };
}

test("a scene compiles to a comp plan and a valid layer plan with palette, fonts and layout", () => {
  const compiled = compileScene(spec(), fonts);
  const palette = STYLES.midnight.palette;
  assert.deepEqual(compiled.comp, {
    op: "createComp",
    ref: "scene",
    name: "Intro",
    size: [1920, 1080],
    frameRate: 30,
    durationFrames: 150,
    background: palette.background
  });
  assert.deepEqual(
    compiled.operations.map((op) => op.op),
    [
      "createSolid",
      "createNull",
      "createShape",
      "createText",
      "createText",
      "setParent",
      "setKeyframes"
    ]
  );
  assert.deepEqual(compiled.owners, ["bg", "rig", "dot", "title", "tag", "dot", "title"]);
  const [bg, rig, dot, title, tag] = compiled.operations as Record<string, unknown>[];
  assert.deepEqual(bg, {
    op: "createSolid",
    ref: "bg",
    name: "bg",
    size: [1920, 1080],
    fill: palette.background,
    position: [960, 540]
  });
  assert.deepEqual(rig!.position, [960, 700]);
  // Parenting keeps local values, so the child is created in parent space.
  assert.deepEqual(dot!.position, [40, 0]);
  assert.equal(dot!.fill, palette.accent);
  assert.deepEqual(title!.style, { font: "Geist-Bold", size: 100, fill: palette.text });
  // Centered text: baseline below the visual middle by about half the cap height.
  assert.deepEqual(title!.position, [960, 576]);
  assert.deepEqual((tag!.style as { font: string; fill: string }).font, "Geist-Regular");
  assert.equal((tag!.style as { fill: string }).fill, palette.muted);
  // Left/bottom inside the 5% safe area, from the estimated text box.
  const tagPosition = tag!.position as number[];
  assert.ok(Math.abs(tagPosition[0]! - (96 + (15 * 40 * 0.56) / 2)) < 0.01);
  assert.deepEqual(
    compiled.texts.map((text) => [text.id, text.maxWidth, text.positionKeyed]),
    [
      ["title", 1728, false],
      ["tag", 800, false]
    ]
  );
  const context = planContext();
  context.layers = [];
  context.comp.layerCount = 0;
  context.fonts = fonts;
  assert.equal(planProblem(editPlan(context, compiled.operations)), undefined);
  assert.deepEqual(compileScene(spec(), fonts), compiled, "deterministic");
});

test("fonts fall back to the first installed candidate and exact fonts must exist", () => {
  const arialOnly = compileScene(spec(), ["ArialMT", "Arial-BoldMT"]);
  assert.deepEqual(arialOnly.fonts, { title: "Arial-BoldMT", tag: "ArialMT" });
  const bold = compileScene(spec({ style: "bold" }), [
    "ArialMT",
    "Arial-BoldMT",
    "BebasNeue-Regular",
    "Bahnschrift"
  ]);
  assert.equal(bold.fonts.title, "BebasNeue-Regular");
  assert.throws(
    () =>
      compileScene(
        spec({
          elements: [{ id: "t", type: "text", text: "x", size: 10, font: "Nope-Font" }],
          animations: []
        }),
        fonts
      ),
    (error: unknown) => error instanceof MotionAgentError && error.detail.code === "FONT_MISSING"
  );
  assert.throws(
    () => compileScene(spec(), ["Courier"]),
    (error: unknown) => error instanceof MotionAgentError && error.detail.code === "FONT_MISSING"
  );
});

for (const [name, broken, pattern] of [
  [
    "duplicate ids",
    {
      elements: [
        { id: "a", type: "null" },
        { id: "a", type: "null" }
      ]
    },
    /duplicate id a/
  ],
  [
    "missing parent",
    { elements: [{ id: "a", type: "null", parent: "ghost" }] },
    /parent ghost is not an element/
  ],
  [
    "parent cycle",
    {
      elements: [
        { id: "a", type: "null", parent: "b" },
        { id: "b", type: "null", parent: "a" }
      ]
    },
    /cycle/
  ],
  [
    "bad color role",
    { elements: [{ id: "a", type: "shape", shape: "rect", size: [1, 1], fill: "pink" }] },
    /fill is #RRGGBB or a palette role/
  ],
  [
    "position and align",
    {
      elements: [
        { id: "a", type: "null", layout: { position: [0, 0], align: { h: "left", v: "top" } } }
      ]
    },
    /exactly one of position or align/
  ],
  [
    "unknown target",
    {
      animations: [
        { target: "ghost", property: "opacity", keys: [{ frame: 0, value: 1, ease: "linear" }] }
      ]
    },
    /target is not an element/
  ],
  ["bad id", { elements: [{ id: "1st", type: "null" }] }, /id must start with a letter/],
  [
    "unknown field",
    { elements: [{ id: "a", type: "null", color: "#FFFFFF" }] },
    /unexpected or missing fields/
  ],
  ["unknown style", { style: "neon" }, /unknown style preset/]
] as [string, Partial<SceneSpec>, RegExp][])
  test("scene validation refuses " + name, () => {
    assert.throws(
      () => compileScene({ ...spec(), ...broken }, fonts),
      (error: unknown) =>
        error instanceof MotionAgentError &&
        error.detail.code === "VALIDATION_FAILED" &&
        pattern.test(error.detail.message)
    );
  });
