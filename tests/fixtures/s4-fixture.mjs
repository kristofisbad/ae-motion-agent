// Stage 4 S4 fixture: a 20-layer launch slide built only from ordinary plans.
// Names are deliberately generic ("Text 1", "Shape Layer 4") for the rename prompt.
export const S4_COMP = {
  op: "createComp",
  ref: "s4",
  name: "S4 fixture",
  size: [1920, 1080],
  frameRate: 30,
  durationFrames: 150,
  background: "#000000"
};
const BLUE = "#2F6BFF";
const text = (ref, name, value, font, size, fill, position) => ({
  op: "createText",
  ref,
  name,
  text: value,
  style: { font, size, fill },
  position
});
const shape = (ref, name, kind, size, fill, position) => ({
  op: "createShape",
  ref,
  name,
  shape: kind,
  size,
  fill,
  position
});
const keys = (ref, property, list) => ({
  op: "setKeyframes",
  layer: { ref },
  property,
  keys: list.map(([frame, value, ease]) => ({ frame, value, ease }))
});
// Bottom of the stack first; each creation lands on top.
export const S4_LAYERS = [
  {
    op: "createSolid",
    ref: "bg",
    name: "Dark Gray Solid 1",
    size: [1920, 1080],
    fill: "#1E1E24",
    position: [960, 540]
  },
  {
    op: "createSolid",
    ref: "adj",
    name: "Adjustment Layer 1",
    size: [1920, 1080],
    fill: "#FFFFFF",
    position: [960, 540]
  },
  shape("card1", "Shape Layer 4", "rect", [320, 260], BLUE, [560, 770]),
  shape("card2", "Shape Layer 5", "rect", [320, 260], "#2A2A33", [960, 770]),
  shape("card3", "Shape Layer 6", "rect", [320, 260], "#2A2A33", [1360, 770]),
  shape("icon1", "Shape Layer 1", "ellipse", [120, 120], BLUE, [560, 720]),
  shape("icon2", "Shape Layer 2", "ellipse", [120, 120], BLUE, [960, 720]),
  shape("icon3", "Shape Layer 3", "ellipse", [120, 120], BLUE, [1360, 720]),
  text("label1", "Text 4", "Fast", "ArialMT", 36, "#FFFFFF", [560, 860]),
  text("label2", "Text 5", "Safe", "ArialMT", 36, "#FFFFFF", [960, 860]),
  text("label3", "Text 6", "Simple", "ArialMT", 36, "#FFFFFF", [1360, 860]),
  shape("accent", "Shape Layer 7", "rect", [400, 6], BLUE, [960, 430]),
  text("title", "Text 1", "LAUNCH DAY", "Arial-BoldMT", 120, "#FFFFFF", [960, 300]),
  text("subtitle", "Text 2", "Everything you need to ship", "ArialMT", 48, "#C8C8D0", [960, 380]),
  text("section", "Text 3", "FEATURES", "Arial-BoldMT", 96, "#FFFFFF", [960, 560]),
  shape("button", "Shape Layer 8", "rect", [360, 90], BLUE, [960, 980]),
  text("cta", "Text 7", "Get started", "Arial-BoldMT", 40, "#FFFFFF", [960, 994]),
  {
    op: "createShape",
    ref: "logo",
    name: "Shape Layer 9",
    shape: "polygon",
    points: 6,
    radius: 50,
    fill: "#FFFFFF",
    position: [140, 110]
  },
  shape("dot", "Shape Layer 10", "ellipse", [16, 16], "#FFFFFF", [1700, 200]),
  { op: "createNull", ref: "null1", name: "Null 1", position: [960, 540] },
  keys("title", "position", [
    [0, [960, 340], "easeOut"],
    [15, [960, 300], "easeOut"]
  ]),
  keys("title", "opacity", [
    [0, 0, "linear"],
    [15, 100, "linear"]
  ]),
  keys("subtitle", "opacity", [
    [10, 0, "linear"],
    [25, 100, "linear"]
  ]),
  keys("accent", "scale", [
    [15, [0, 100], "easeOut"],
    [30, [100, 100], "easeOut"]
  ]),
  keys("section", "opacity", [
    [30, 0, "linear"],
    [40, 100, "linear"]
  ]),
  ...[1, 2, 3].map((n) =>
    keys("icon" + n, "scale", [
      [36 + n * 4, [0, 0], "easeOut"],
      [48 + n * 4, [100, 100], "easeOut"]
    ])
  ),
  ...[1, 2, 3].map((n) =>
    keys("card" + n, "position", [
      [40, [160 + n * 400, 830], "easeOut"],
      [55, [160 + n * 400, 770], "easeOut"]
    ])
  ),
  ...[1, 2, 3].map((n) =>
    keys("label" + n, "opacity", [
      [55, 0, "linear"],
      [65, 100, "linear"]
    ])
  ),
  keys("button", "scale", [
    [70, [0, 0], "easeOut"],
    [80, [110, 110], "ease"],
    [85, [100, 100], "ease"]
  ]),
  keys("cta", "opacity", [
    [80, 0, "linear"],
    [88, 100, "linear"]
  ]),
  keys("logo", "rotation", [
    [0, 0, "linear"],
    [149, 360, "linear"]
  ])
];
