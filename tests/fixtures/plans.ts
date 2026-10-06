import {
  BATCH_CONTRACT,
  TEXT_DOCUMENT_PATH,
  type EditPlan,
  type PlanContext,
  type PlanOperation
} from "@ae-motion-agent/contracts";
export function planContext(fps = 30): PlanContext {
  return {
    schemaVersion: 1,
    hostSessionId: "fixture_session",
    revision: "r1-fixture",
    comp: {
      id: 12,
      width: 1920,
      height: 1080,
      frameRate: fps,
      frameDuration: 1 / fps,
      durationSeconds: 2,
      layerCount: 1
    },
    fonts: ["ArialMT"],
    layers: [
      {
        id: 431,
        parentId: null,
        type: "text",
        locked: false,
        threeD: false,
        owned: false,
        properties: [
          ...BATCH_CONTRACT.properties.map((spec) => ({
            path: [...spec.path],
            value: spec.dimensions === 1 ? 100 : [100, 100],
            keys: [],
            expressionEnabled: false,
            dimensionsSeparated: false,
            canVaryOverTime: true,
            rovingKeys: false
          })),
          {
            path: [...TEXT_DOCUMENT_PATH],
            value: "Owner text",
            keys: [],
            expressionEnabled: false,
            dimensionsSeparated: false,
            canVaryOverTime: true,
            rovingKeys: false
          }
        ]
      }
    ]
  };
}
export const title = {
  op: "createText",
  ref: "title",
  text: "HELLO",
  style: { font: "ArialMT", size: 120, fill: "#FFFFFF" },
  position: [960, 700]
} satisfies PlanOperation;
export const card = {
  op: "createShape",
  ref: "card",
  shape: "rect",
  size: [300, 200],
  fill: "#0080FF",
  position: [960, 540]
} satisfies PlanOperation;
export function editPlan(
  context: PlanContext,
  operations: PlanOperation[] = [structuredClone(title)]
): EditPlan {
  return {
    schemaVersion: 1,
    target: { compId: context.comp.id, expectRevision: context.revision },
    intent: "Handwritten motion plan",
    assumptions: [],
    operations: structuredClone(operations)
  };
}
// Additional Stage 2 slices stay ordinary plans, compiled by the same core.
export function editingPlans(context: PlanContext): Record<string, EditPlan> {
  return {
    textEdits: editPlan(context, [
      { ...title, style: { font: context.fonts[0]!, size: 120, fill: "#FFFFFF" } },
      card,
      { ...card, ref: "temporary" },
      { op: "setText", layer: { ref: "title" }, text: "" },
      { op: "setText", layer: { ref: "title" }, text: "WELCOME ✓ 日本" },
      { op: "setTextStyle", layer: { ref: "title" }, style: { size: 96, fill: "#FF8000" } },
      { op: "setTextStyle", layer: { ref: "title" }, style: { font: context.fonts[0]! } },
      { op: "rename", layer: { ref: "title" }, name: "Welcome title" },
      { op: "setOrder", layer: { ref: "title" }, index: 1 },
      { op: "delete", layer: { ref: "temporary" } },
      { op: "setOrder", layer: { ref: "card" }, index: 2 }
    ]),
    customEase: editPlan(context, [
      card,
      ...BATCH_CONTRACT.properties.map((spec, index): PlanOperation => ({
        op: "setKeyframes",
        layer: { ref: "card" },
        property: (["anchorPoint", "position", "scale", "rotation", "opacity"] as const)[index]!,
        keys: [5, 15].map((frame) => ({
          frame,
          value: spec.dimensions === 1 ? frame + 45 : [frame + 45, frame * 2 + 40],
          ease: "custom",
          incoming: Array.from({ length: spec.temporalDimensions }, (_, i) => ({
            speed: frame === 5 ? 0 : 12 * (i + 1),
            influence: 20 + i * 10
          })),
          outgoing: Array.from({ length: spec.temporalDimensions }, (_, i) => ({
            speed: frame === 15 ? 0 : 7 * (i + 1),
            influence: 80 - i * 10
          }))
        }))
      }))
    ])
  };
}
export function resourcePlans(context: PlanContext): Record<string, EditPlan> {
  return {
    nativeResources: editPlan(context, [
      { op: "createNull", ref: "control", position: [100, 120] },
      {
        op: "createSolid",
        ref: "background",
        name: "Backdrop",
        size: [640, 360],
        fill: "#1234AB",
        position: [960, 540]
      },
      { op: "setParent", layer: { ref: "background" }, parent: { ref: "control" } },
      {
        op: "setKeyframes",
        layer: { ref: "control" },
        property: "position",
        keys: [
          { frame: 0, value: [100, 120], ease: "easeOut" },
          { frame: 15, value: [180, 160], ease: "easeIn" }
        ]
      },
      {
        op: "setKeyframes",
        layer: { ref: "background" },
        property: "opacity",
        keys: [
          { frame: 0, value: 0, ease: "linear" },
          { frame: 15, value: 100, ease: "hold" }
        ]
      },
      { op: "setOrder", layer: { ref: "background" }, index: 2 }
    ]),
    resourcePartial: editPlan(context, [
      { op: "createSolid", ref: "partial", size: [64, 32], fill: "#FF8000", position: [20, 30] },
      { op: "rename", layer: { ref: "partial" }, name: "Not reached" }
    ]),
    solidBounds: editPlan(context, [
      { op: "createSolid", ref: "small", size: [4, 4], fill: "#00FF80", position: [-25, 50] },
      { op: "createSolid", ref: "wide", size: [30000, 4], fill: "#00FF80", position: [500, 0] },
      { op: "createSolid", ref: "tall", size: [4, 30000], fill: "#00FF80", position: [0, 500] },
      {
        op: "createSolid",
        ref: "same",
        name: "small",
        size: [4, 4],
        fill: "#00FF80",
        position: [-25, 50]
      },
      { op: "createNull", ref: "secondControl", name: "Other controller", position: [0, 0] }
    ])
  };
}
// The checkpoint fixtures are ordinary plans, not a second compiler/host API.
// Each uses only created refs so native tests never target owner artwork.
export function handwrittenPlans(context: PlanContext): Record<string, EditPlan> {
  const text = {
    ...title,
    style: { font: context.fonts[0]!, size: 120, fill: "#FFFFFF" }
  } as PlanOperation;
  return {
    textSlide: editPlan(context, [
      text,
      {
        op: "setKeyframes",
        layer: { ref: "title" },
        property: "position",
        keys: [
          { frame: 0, value: [960, 700], ease: "easeOut" },
          { frame: 15, value: [960, 500], ease: "easeIn" }
        ]
      }
    ]),
    shapePop: editPlan(context, [
      card,
      {
        op: "setKeyframes",
        layer: { ref: "card" },
        property: "scale",
        keys: [
          { frame: 0, value: [0, 0], ease: "easeOut" },
          { frame: 8, value: [115, 115], ease: "ease" },
          { frame: 15, value: [100, 100], ease: "easeIn" }
        ]
      }
    ]),
    opacityFade: editPlan(context, [
      text,
      {
        op: "setKeyframes",
        layer: { ref: "title" },
        property: "opacity",
        keys: [
          { frame: 0, value: 0, ease: "linear" },
          { frame: 15, value: 100, ease: "hold" }
        ]
      }
    ]),
    parentMove: editPlan(context, [
      { ...card, position: [300, 300] } as PlanOperation,
      { ...text, position: [60, 50] } as PlanOperation,
      { op: "setParent", layer: { ref: "title" }, parent: { ref: "card" } },
      {
        op: "setKeyframes",
        layer: { ref: "card" },
        property: "position",
        keys: [
          { frame: 0, value: [300, 300], ease: "linear" },
          { frame: 15, value: [500, 300], ease: "easeIn" }
        ]
      }
    ]),
    multiLayer: editPlan(context, [
      text,
      card,
      {
        ...card,
        ref: "circle",
        shape: "ellipse",
        size: [100, 100],
        fill: "#FF8000",
        position: [300, 400]
      } as PlanOperation,
      { op: "setProperty", layer: { ref: "title" }, property: "rotation", value: 15 },
      {
        op: "setKeyframes",
        layer: { ref: "circle" },
        property: "anchorPoint",
        keys: [
          { frame: 0, value: [0, 0], ease: "ease" },
          { frame: 15, value: [10, 20], ease: "ease" }
        ]
      }
    ])
  };
}
