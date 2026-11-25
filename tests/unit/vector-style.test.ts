import assert from "node:assert/strict";
import { test } from "node:test";
import { createContext, runInContext } from "node:vm";
import {
  BATCH_CONTRACT,
  EDIT_PLAN_SCHEMA,
  batchProblem,
  contextProblem,
  planProblem,
  validateHostResult,
  vectorsProblem,
  type AgentError,
  type BatchOperation,
  type HostResult,
  type LayerState,
  type PlanContext,
  type PlanOperation,
  type VectorItemState
} from "@ae-motion-agent/contracts";
import { compilePlan, validatePlan } from "@ae-motion-agent/core";
import { card, editPlan, planContext, vectorStylePlans } from "../fixtures/plans";
import { hostSource } from "../fixtures/host-source";
import { nativeStub } from "../fixtures/native-stub";

const S = BATCH_CONTRACT.shapes;
const paint = (value: number | number[], keyed = false, expressionEnabled = false) => ({
  value,
  keyed,
  expressionEnabled
});
// Inspected user artwork: [1] group{rect, stroke, fill, group{fill}}, [2] gradient,
// [3] fill with keyed color, [4] stroke with an expression-driven width.
function userVectors(): VectorItemState[] {
  return [
    { path: [1], matchName: S.group },
    { path: [1, 1], matchName: S.rect },
    {
      path: [1, 2],
      matchName: S.stroke,
      color: paint([1, 1, 1]),
      opacity: paint(100),
      width: paint(2)
    },
    { path: [1, 3], matchName: S.fill, color: paint([0, 0, 1]), opacity: paint(100) },
    { path: [1, 4], matchName: S.group },
    { path: [1, 4, 1], matchName: S.fill, color: paint([0, 1, 0]), opacity: paint(50) },
    { path: [2], matchName: S.gradientFill },
    { path: [3], matchName: S.fill, color: paint([1, 0, 0], true), opacity: paint(100) },
    {
      path: [4],
      matchName: S.stroke,
      color: paint([0, 0, 0]),
      opacity: paint(100),
      width: paint(4, false, true)
    }
  ];
}
function shapeContext(vectors: LayerState["vectors"] = { complete: true, items: userVectors() }) {
  const context = planContext();
  context.layers.push({
    ...structuredClone(context.layers[0]!),
    id: 500,
    type: "shape",
    properties: context.layers[0]!.properties.slice(0, 5),
    vectors
  });
  context.comp.layerCount = 2;
  return context;
}
const user = { id: 500 };
function semantic(operations: PlanOperation[], context: PlanContext = shapeContext()) {
  return validatePlan(editPlan(context, operations), context);
}

for (const [label, operation, code] of [
  ["empty patch", { op: "setFill", layer: user, vector: [1, 3], fill: {} }, "INVALID_VALUE"],
  [
    "unknown field",
    { op: "setFill", layer: user, vector: [1, 3], fill: { width: 2 } },
    "INVALID_VALUE"
  ],
  [
    "short color",
    { op: "setFill", layer: user, vector: [1, 3], fill: { color: "#FFF" } },
    "INVALID_VALUE"
  ],
  [
    "named color",
    { op: "setStroke", layer: user, vector: [1, 2], stroke: { color: "red" } },
    "INVALID_VALUE"
  ],
  [
    "opacity above 100",
    { op: "setFill", layer: user, vector: [1, 3], fill: { opacity: 100.5 } },
    "INVALID_VALUE"
  ],
  [
    "negative opacity",
    { op: "setFill", layer: user, vector: [1, 3], fill: { opacity: -1 } },
    "INVALID_VALUE"
  ],
  [
    "negative width",
    { op: "setStroke", layer: user, vector: [1, 2], stroke: { width: -1 } },
    "INVALID_VALUE"
  ],
  [
    "oversized width",
    { op: "setStroke", layer: user, vector: [1, 2], stroke: { width: 16000.5 } },
    "INVALID_VALUE"
  ],
  [
    "empty item path",
    { op: "setFill", layer: user, vector: [], fill: { opacity: 5 } },
    "INVALID_VALUE"
  ],
  [
    "zero index",
    { op: "setFill", layer: user, vector: [1, 0], fill: { opacity: 5 } },
    "INVALID_VALUE"
  ],
  [
    "fractional index",
    { op: "setFill", layer: user, vector: [1.5], fill: { opacity: 5 } },
    "INVALID_VALUE"
  ],
  [
    "index above bound",
    { op: "setFill", layer: user, vector: [257], fill: { opacity: 5 } },
    "INVALID_VALUE"
  ],
  [
    "too deep",
    { op: "setFill", layer: user, vector: Array(17).fill(1), fill: { opacity: 5 } },
    "INVALID_VALUE"
  ],
  [
    "added group too deep",
    { op: "setFill", layer: user, group: Array(16).fill(1), index: 1, fill: { color: "#000000" } },
    "INVALID_VALUE"
  ],
  [
    "added fill without color",
    { op: "setFill", layer: user, group: [1], index: 1, fill: { opacity: 5 } },
    "INVALID_VALUE"
  ],
  [
    "added stroke without width",
    { op: "setStroke", layer: user, group: [1], index: 1, stroke: { color: "#000000" } },
    "INVALID_VALUE"
  ],
  [
    "added item zero index",
    { op: "setFill", layer: user, group: [1], index: 0, fill: { color: "#000000" } },
    "INVALID_VALUE"
  ],
  [
    "both target forms",
    {
      op: "setFill",
      layer: user,
      vector: [1, 3],
      group: [1],
      index: 1,
      fill: { color: "#000000" }
    },
    "VALIDATION_FAILED"
  ],
  [
    "addition without index",
    { op: "setFill", layer: user, group: [1], fill: { color: "#000000" } },
    "VALIDATION_FAILED"
  ],
  [
    "executable field",
    {
      op: "setFill",
      layer: user,
      vector: [1, 3],
      fill: { color: "#000000" },
      script: "app.quit()"
    },
    "VALIDATION_FAILED"
  ],
  [
    "name lookup",
    { op: "setFill", layer: user, name: "Fill 1", fill: { color: "#000000" } },
    "VALIDATION_FAILED"
  ],
  [
    "future ref",
    { op: "setFill", layer: { ref: "later" }, vector: [1, 2], fill: { color: "#000000" } },
    "VALIDATION_FAILED"
  ]
] as const)
  test("structural paint validation refuses " + label + " before dispatch", () => {
    const issue = planProblem({ ...editPlan(planContext()), operations: [operation] });
    assert.equal(issue?.code, code, JSON.stringify(issue));
    assert.equal(issue?.operationIndex, 0);
    assert.equal(issue?.partialChanges, false);
  });

test("paint operations compile deterministically to explicit batch forms", () => {
  const context = shapeContext(),
    plan = editPlan(context, [
      { op: "setFill", layer: user, vector: [1, 3], fill: { color: "#FF5A36" } },
      { op: "setFill", layer: user, group: [], index: 1, fill: { color: "#0000FF" } },
      // The root addition shifted the user's group from [1] to [2].
      { op: "setStroke", layer: user, vector: [2, 2], stroke: { width: 3 } },
      {
        op: "setStroke",
        layer: user,
        group: [2],
        index: 3,
        stroke: { color: "#00FF00", width: 2, opacity: 40 }
      }
    ]);
  const before = structuredClone(plan),
    compiled = compilePlan(plan, context);
  assert.deepEqual(compiled.batch.operations, [
    { op: "setFill", layer: user, vector: [1, 3], fill: { color: [1, 90 / 255, 54 / 255] } },
    { op: "addFill", layer: user, group: [], index: 1, fill: { color: [0, 0, 1], opacity: 100 } },
    { op: "setStroke", layer: user, vector: [2, 2], stroke: { width: 3 } },
    {
      op: "addStroke",
      layer: user,
      group: [2],
      index: 3,
      stroke: { color: [0, 1, 0], opacity: 40, width: 2 }
    }
  ]);
  assert.equal(JSON.stringify(compilePlan(plan, context)), JSON.stringify(compiled));
  assert.deepEqual(plan, before);
  assert.equal(batchProblem(compiled.batch), undefined);
});

test("published schema exposes both paint target forms with required addition fields", () => {
  const operations = EDIT_PLAN_SCHEMA.properties.operations as {
    items: {
      oneOf: {
        properties: Record<string, { const?: string; required?: string[] }>;
        required: string[];
      }[];
    };
  };
  for (const [op, key, required] of [
    ["setFill", "fill", ["color"]],
    ["setStroke", "stroke", ["color", "width"]]
  ] as const) {
    const forms = operations.items.oneOf.filter((entry) => entry.properties.op!.const === op);
    assert.equal(forms.length, 2);
    assert.deepEqual(forms[0]!.required, ["op", "layer", "vector", key]);
    assert.deepEqual(forms[1]!.required, ["op", "layer", "group", "index", key]);
    assert.deepEqual(forms[1]!.properties[key]!.required, required);
  }
});

for (const [label, mutate] of [
  ["shape without vectors", (layer: Record<string, unknown>) => delete layer.vectors],
  ["text with vectors", (layer: Record<string, unknown>) => ((layer.type = "text"), undefined)],
  [
    "incomplete with items",
    (layer: Record<string, unknown>) => (
      (layer.vectors = { complete: false, items: userVectors() }),
      undefined
    )
  ],
  [
    "skipped sibling",
    (layer: Record<string, unknown>) => {
      (layer.vectors as { items: VectorItemState[] }).items.splice(1, 1);
    }
  ],
  [
    "child of a non-group",
    (layer: Record<string, unknown>) => {
      (layer.vectors as { items: VectorItemState[] }).items[0]!.matchName = S.rect;
    }
  ],
  [
    "fill without opacity",
    (layer: Record<string, unknown>) => {
      delete (layer.vectors as { items: VectorItemState[] }).items[3]!.opacity;
    }
  ],
  [
    "four-component color",
    (layer: Record<string, unknown>) => {
      (layer.vectors as { items: VectorItemState[] }).items[3]!.color!.value = [0, 0, 1, 1];
    }
  ],
  [
    "paint on a geometry item",
    (layer: Record<string, unknown>) => {
      (layer.vectors as { items: VectorItemState[] }).items[1]!.width = paint(1);
    }
  ],
  [
    "string keyed flag",
    (layer: Record<string, unknown>) => {
      (layer.vectors as { items: { opacity: { keyed: unknown } }[] }).items[3]!.opacity.keyed =
        "no";
    }
  ]
] as const)
  test("context validation fails closed for " + label, () => {
    const context = shapeContext();
    mutate(context.layers[1] as unknown as Record<string, unknown>);
    assert.equal(contextProblem(context)?.code, "PROTOCOL_MISMATCH");
  });
test("context accepts complete shape contents, bounded incomplete shapes and null elsewhere", () => {
  assert.equal(contextProblem(shapeContext()), undefined);
  assert.equal(contextProblem(shapeContext({ complete: false, items: [] })), undefined);
  assert.equal(vectorsProblem("text", null), false);
  assert.equal(vectorsProblem("shape", null), true);
});

for (const [label, operations, code, index] of [
  [
    "gradient fill",
    [{ op: "setFill", layer: user, vector: [2], fill: { opacity: 5 } }],
    "UNSUPPORTED",
    0
  ],
  [
    "fill on a stroke",
    [{ op: "setFill", layer: user, vector: [1, 2], fill: { opacity: 5 } }],
    "INVALID_VALUE",
    0
  ],
  [
    "stroke on a fill",
    [{ op: "setStroke", layer: user, vector: [1, 3], stroke: { width: 5 } }],
    "INVALID_VALUE",
    0
  ],
  [
    "fill on a group",
    [{ op: "setFill", layer: user, vector: [1], fill: { opacity: 5 } }],
    "INVALID_VALUE",
    0
  ],
  [
    "keyed color",
    [{ op: "setFill", layer: user, vector: [3], fill: { color: "#000000" } }],
    "INVALID_VALUE",
    0
  ],
  [
    "expression width",
    [{ op: "setStroke", layer: user, vector: [4], stroke: { width: 1 } }],
    "UNSUPPORTED",
    0
  ],
  [
    "missing item",
    [{ op: "setFill", layer: user, vector: [9], fill: { opacity: 5 } }],
    "PROPERTY_NOT_FOUND",
    0
  ],
  [
    "path through geometry",
    [{ op: "setFill", layer: user, vector: [1, 1, 1], fill: { opacity: 5 } }],
    "PROPERTY_NOT_FOUND",
    0
  ],
  [
    "addition into a fill",
    [{ op: "setFill", layer: user, group: [3], index: 1, fill: { color: "#000000" } }],
    "PROPERTY_NOT_FOUND",
    0
  ],
  [
    "addition past the end",
    [{ op: "setFill", layer: user, group: [1], index: 6, fill: { color: "#000000" } }],
    "INVALID_VALUE",
    0
  ],
  [
    "text layer",
    [{ op: "setFill", layer: { id: 431 }, vector: [1], fill: { opacity: 5 } }],
    "UNSUPPORTED",
    0
  ],
  [
    "created text",
    [
      {
        op: "createText",
        ref: "label",
        text: "A",
        style: { font: "ArialMT", size: 10, fill: "#FFFFFF" },
        position: [0, 0]
      },
      { op: "setFill", layer: { ref: "label" }, group: [], index: 1, fill: { color: "#000000" } }
    ],
    "UNSUPPORTED",
    1
  ],
  [
    "created geometry is not paint",
    [card, { op: "setFill", layer: { ref: "card" }, vector: [1, 1], fill: { opacity: 5 } }],
    "INVALID_VALUE",
    1
  ],
  [
    "stale index after an earlier addition",
    [
      {
        op: "setStroke",
        layer: user,
        group: [1],
        index: 1,
        stroke: { color: "#000000", width: 1 }
      },
      { op: "setFill", layer: user, vector: [1, 3], fill: { opacity: 5 } }
    ],
    "INVALID_VALUE",
    1
  ]
] as const)
  test("semantic paint preflight refuses " + label + " without altering the inspection", () => {
    const context = shapeContext(),
      before = structuredClone(context),
      issue = semantic(operations as unknown as PlanOperation[], context);
    assert.equal(issue?.code, code, JSON.stringify(issue));
    assert.equal(issue?.operationIndex, index);
    assert.deepEqual(context, before);
  });
test("incomplete inspected contents refuse paint but allow other edits", () => {
  const context = shapeContext({ complete: false, items: [] });
  assert.equal(
    semantic(
      [{ op: "setFill", layer: user, group: [], index: 1, fill: { color: "#000000" } }],
      context
    )?.code,
    "LIMIT_EXCEEDED"
  );
  assert.equal(semantic([{ op: "rename", layer: user, name: "Renamed" }], context), undefined);
});
test("semantic paint simulation follows additions, copies and unkeyed fields in order", () => {
  assert.equal(
    semantic([
      { op: "setFill", layer: user, vector: [1, 4, 1], fill: { color: "#123456", opacity: 0 } },
      { op: "setFill", layer: user, vector: [3], fill: { opacity: 40 } },
      { op: "setStroke", layer: user, vector: [4], stroke: { color: "#FFFFFF", opacity: 0 } },
      {
        op: "setStroke",
        layer: user,
        group: [1],
        index: 1,
        stroke: { color: "#000000", width: 1 }
      },
      { op: "setStroke", layer: user, vector: [1, 1], stroke: { width: 9 } },
      { op: "setFill", layer: user, vector: [1, 4], fill: { color: "#ABCDEF" } },
      { op: "setFill", layer: user, group: [1, 5], index: 2, fill: { color: "#000000" } },
      { op: "setFill", layer: user, vector: [1, 5, 2], fill: { opacity: 1 } },
      { op: "duplicate", layer: user, ref: "copy" },
      { op: "setStroke", layer: { ref: "copy" }, vector: [1, 1], stroke: { opacity: 10 } },
      { op: "setFill", layer: user, group: [], index: 5, fill: { color: "#000000" } },
      { op: "setFill", layer: { ref: "copy" }, vector: [5], fill: { opacity: 1 } }
    ])?.operationIndex,
    11,
    "the root addition belongs only to the original, not the earlier copy"
  );
  for (const plan of Object.values(vectorStylePlans(planContext())))
    assert.equal(validatePlan(plan, planContext()), undefined);
});

function native() {
  const vm = createContext({});
  runInContext(nativeStub, vm);
  runInContext(hostSource(), vm);
  // Prepared native artwork mirrors userVectors(); fixtures bypass undo-group writes.
  runInContext(
    `var shape = makeLayer("shape"); shape.id = 500; shape.name = "User shape"; shape.comment = "User shape comment"; shape.selected = false; allLayers.push(shape);
    var g = vectorNode("ADBE Vector Group"), inner = vectorNode("ADBE Vector Group");
    g.children.push(vectorNode("ADBE Vector Shape - Rect"), vectorNode("ADBE Vector Graphic - Stroke"), vectorNode("ADBE Vector Graphic - Fill"), inner);
    inner.children.push(vectorNode("ADBE Vector Graphic - Fill"));
    g.children[2].properties["ADBE Vector Fill Color"].value = [0, 0, 1, 1];
    g.children[2].enabled = false;
    var keyed = vectorNode("ADBE Vector Graphic - Fill"); keyed.properties["ADBE Vector Fill Color"].keys.push({time: 0, value: [1, 0, 0, 1]});
    var expression = vectorNode("ADBE Vector Graphic - Stroke"); expression.properties["ADBE Vector Stroke Width"].expressionEnabled = true;
    shape.root.groups.push(g, vectorNode("ADBE Vector Graphic - G-Fill"), keyed, expression);`,
    vm
  );
  const evaluate = <T>(source: string): T => runInContext(source, vm) as T;
  function call(method: string, params: unknown = {}): HostResult {
    const json = JSON.stringify({ schemaVersion: 1, requestId: "paint_native", method, params });
    const result: unknown = JSON.parse(
      evaluate<string>("$.global.AEMotionAgent.execute(" + JSON.stringify(json) + ")")
    );
    assert.ok(validateHostResult(result), JSON.stringify(result));
    return result;
  }
  const apply = (operations: unknown[]) =>
    call("applyBatch", {
      batch: {
        schemaVersion: 1,
        taskId: "paint_check",
        summary: "Paint check",
        compId: 12,
        expectRevision: call("inspectComp").revision!,
        operations
      }
    });
  const order = (path = "shape.root.groups[0].children") =>
    evaluate<string>(
      path + ".map(function (n) { return n.name.replace('ADBE Vector ', ''); }).join(',')"
    );
  return { evaluate, call, apply, order };
}
test("ES3 inspection reports bounded pre-order contents, hints and paint flags", () => {
  const f = native(),
    data = f.call("inspectLayers", { layerIds: [500, 431] }).data as {
      layers: { vectors: { complete: boolean; items: Record<string, unknown>[] } | null }[];
    },
    vectors = data.layers[0]!.vectors!;
  assert.equal(data.layers[1]!.vectors, null);
  assert.equal(vectorsProblem("shape", vectors), true, "hints are not context fields");
  const stripPaint = (val: unknown) => {
    if (val && typeof val === "object" && !Array.isArray(val)) {
      const {
        expression: _e,
        preExpressionValue: _p,
        expressionError: _err,
        expressionText: _text,
        expressionLength: _length,
        ...rest
      } = val as Record<string, unknown>;
      return rest;
    }
    return val;
  };
  const normalized = {
    complete: vectors.complete,
    items: vectors.items.map(
      ({ name: _name, enabled: _enabled, size: _size, position: _position, ...item }) =>
        Object.fromEntries(Object.entries(item).map(([k, v]) => [k, stripPaint(v)]))
    )
  };
  assert.equal(vectorsProblem("shape", normalized), false);
  // Stub defaults: white paint, 100% opacity and 2px strokes unless prepared.
  const expected = userVectors();
  expected[1]!.roundness = paint(0);
  expected[5]!.color = paint([1, 1, 1]);
  expected[5]!.opacity = paint(100);
  expected[7]!.color = { ...paint([1, 1, 1], true), keys: 1 };
  expected[8]!.color = paint([1, 1, 1]);
  expected[8]!.width = paint(2, false, true);
  assert.deepEqual(normalized.items, expected);
  assert.equal(vectors.items[3]!.enabled, false);
  assert.equal(vectors.items[3]!.name, "Graphic - Fill");
});
test("ES3 inspection reports oversized or too-deep contents as incomplete", () => {
  for (const setup of [
    'for (var i = 0; i < 257; i++) shape.root.groups.push(vectorNode("ADBE Vector Shape - Rect"));',
    'var node = shape.root.groups[0]; for (var d = 1; d < 16; d++) { var next = vectorNode("ADBE Vector Group"); node.children.push(next); node = next; } node.children.push(vectorNode("ADBE Vector Shape - Rect"));'
  ]) {
    const f = native();
    f.evaluate(setup);
    const data = f.call("inspectLayers", { layerIds: [500] }).data as {
      layers: { vectors: { complete: boolean; items: unknown[] } }[];
    };
    assert.deepEqual(data.layers[0]!.vectors, { complete: false, items: [] });
    const result = f.apply([{ op: "setFill", layer: user, vector: [3], fill: { opacity: 5 } }]);
    assert.equal(result.error?.code, "LIMIT_EXCEEDED");
    assert.equal(result.error?.partialChanges, false);
  }
});
test("ES3 paint patches, ordered additions and moves write only requested fields", () => {
  const f = native();
  const result = f.apply([
    { op: "setFill", layer: user, vector: [1, 3], fill: { color: [1, 0.5, 0], opacity: 25 } },
    {
      op: "addStroke",
      layer: user,
      group: [1],
      index: 2,
      stroke: { color: [0, 0, 0], opacity: 70, width: 8 }
    },
    { op: "setStroke", layer: user, vector: [1, 3], stroke: { width: 1.5 } },
    { op: "addFill", layer: user, group: [], index: 5, fill: { color: [0, 1, 1], opacity: 100 } },
    {
      op: "addFill",
      layer: user,
      group: [1, 5],
      index: 1,
      fill: { color: [1, 0, 1], opacity: 10 }
    },
    { op: "setFill", layer: user, vector: [1, 5, 2], fill: { opacity: 30 } }
  ]);
  assert.equal(result.status, "ok", JSON.stringify(result.error));
  assert.deepEqual(result.changedLayerIds, [500]);
  assert.equal(f.order(), "Shape - Rect,Graphic - Stroke,Graphic - Stroke,Graphic - Fill,Group");
  assert.equal(
    f.order("shape.root.groups"),
    "Group,Graphic - G-Fill,Graphic - Fill,Graphic - Stroke,Graphic - Fill"
  );
  assert.equal(
    f.order("shape.root.groups[0].children[4].children"),
    "Graphic - Fill,Graphic - Fill"
  );
  const prop = (path: string, name: string) =>
    f.evaluate<string>("JSON.stringify(shape.root." + path + '.properties["' + name + '"].value)');
  assert.equal(prop("groups[0].children[3]", "ADBE Vector Fill Color"), "[1,0.5,0]");
  assert.equal(prop("groups[0].children[3]", "ADBE Vector Fill Opacity"), "25");
  assert.equal(prop("groups[0].children[1]", "ADBE Vector Stroke Color"), "[0,0,0]");
  assert.equal(prop("groups[0].children[1]", "ADBE Vector Stroke Width"), "8");
  assert.equal(prop("groups[0].children[1]", "ADBE Vector Stroke Opacity"), "70");
  // The user's original stroke moved to index 3; only its width changed.
  assert.equal(prop("groups[0].children[2]", "ADBE Vector Stroke Width"), "1.5");
  assert.equal(prop("groups[0].children[2]", "ADBE Vector Stroke Color"), "[1,1,1,1]");
  assert.equal(prop("groups[4]", "ADBE Vector Fill Color"), "[0,1,1]");
  assert.equal(prop("groups[0].children[4].children[0]", "ADBE Vector Fill Opacity"), "10");
  assert.equal(prop("groups[0].children[4].children[1]", "ADBE Vector Fill Opacity"), "30");
  assert.equal(f.evaluate<boolean>("shape.root.groups[0].children[3].enabled"), false);
  assert.equal(f.evaluate<string>("shape.comment"), "User shape comment");
  assert.equal(
    f.evaluate<boolean>("shape.selected"),
    false,
    "native writes must not keep selection"
  );
  assert.equal(
    f.evaluate<number>("events.filter(function (e) { return e === 'shape:move'; }).length"),
    2
  );
  assert.equal(f.evaluate<number>("groupDepth"), 0);
});
for (const [label, operations, code, index] of [
  [
    "gradient",
    [{ op: "setFill", layer: user, vector: [2], fill: { opacity: 1 } }],
    "UNSUPPORTED",
    0
  ],
  [
    "keyed color",
    [{ op: "setFill", layer: user, vector: [3], fill: { color: [0, 0, 0] } }],
    "INVALID_VALUE",
    0
  ],
  [
    "expression width",
    [{ op: "setStroke", layer: user, vector: [4], stroke: { width: 1 } }],
    "UNSUPPORTED",
    0
  ],
  [
    "wrong kind",
    [{ op: "setStroke", layer: user, vector: [1, 3], stroke: { width: 1 } }],
    "INVALID_VALUE",
    0
  ],
  [
    "missing",
    [{ op: "setFill", layer: user, vector: [1, 9], fill: { opacity: 1 } }],
    "PROPERTY_NOT_FOUND",
    0
  ],
  [
    "text layer",
    [{ op: "setFill", layer: { id: 431 }, vector: [1], fill: { opacity: 1 } }],
    "UNSUPPORTED",
    0
  ],
  [
    "index past end",
    [
      {
        op: "addFill",
        layer: user,
        group: [1, 4],
        index: 3,
        fill: { color: [0, 0, 0], opacity: 1 }
      }
    ],
    "INVALID_VALUE",
    0
  ],
  [
    "late refusal after an earlier addition",
    [
      { op: "addFill", layer: user, group: [1], index: 1, fill: { color: [0, 0, 0], opacity: 1 } },
      { op: "setStroke", layer: user, vector: [1, 2], stroke: { width: 1 } }
    ],
    "INVALID_VALUE",
    1
  ],
  [
    "copy of text",
    [
      { op: "duplicate", layer: { id: 431 }, ref: "copy", name: "Copy" },
      {
        op: "addFill",
        layer: { ref: "copy" },
        group: [],
        index: 1,
        fill: { color: [0, 0, 0], opacity: 1 }
      }
    ],
    "UNSUPPORTED",
    1
  ]
] as const)
  test("ES3 paint preflight refuses " + label + " before any write", () => {
    const f = native(),
      writes = f.evaluate<number>("events.length"),
      revision = f.call("inspectComp").revision;
    const result = f.apply(operations as unknown as BatchOperation[]);
    assert.equal(result.status, "error");
    assert.equal(result.error?.code, code, JSON.stringify(result.error));
    assert.equal(result.error?.operationIndex, index);
    assert.equal(result.error?.partialChanges, false);
    assert.equal(f.evaluate<number>("events.length"), writes);
    assert.equal(f.call("inspectComp").revision, revision);
  });
for (const operation of [
  { op: "setFill", layer: user, vector: [1, 3], fill: {} },
  { op: "setFill", layer: user, vector: [1, 3], fill: { color: [1.5, 0, 0] } },
  { op: "setStroke", layer: user, vector: [1, 2], stroke: { width: 16001 } },
  { op: "addFill", layer: user, group: [1], index: 1, fill: { color: [0, 0, 0] } },
  { op: "addStroke", layer: user, group: [1], index: 1, stroke: { color: [0, 0, 0], opacity: 1 } },
  { op: "setFill", layer: user, vector: Array(17).fill(1), fill: { opacity: 1 } },
  {
    op: "addFill",
    layer: user,
    group: Array(16).fill(1),
    index: 1,
    fill: { color: [0, 0, 0], opacity: 1 }
  },
  { op: "setFill", layer: user, vector: [1, 3], fill: { opacity: 1, script: "x" } }
])
  test(
    "Node and ES3 paint structural validation agree: " + JSON.stringify(operation).slice(0, 90),
    () => {
      const batch = {
        schemaVersion: 1,
        taskId: "paint_parity",
        summary: "Parity",
        compId: 12,
        expectRevision: "r1-parity",
        operations: [operation]
      };
      const node = batchProblem(batch) as AgentError;
      const result = native().apply([operation]);
      assert.ok(node);
      assert.equal(result.error?.code, node.code);
      assert.equal(result.error?.operationIndex, 0);
    }
  );
test("ES3 paint write failure reports an indexed partial change in one closed group", () => {
  const f = native();
  f.evaluate('failAt = "stroke:width:value"');
  const result = f.apply([
    { op: "setFill", layer: user, vector: [1, 3], fill: { opacity: 5 } },
    {
      op: "addStroke",
      layer: user,
      group: [1],
      index: 2,
      stroke: { color: [0, 0, 0], opacity: 1, width: 3 }
    }
  ]);
  assert.equal(result.status, "partial");
  assert.equal(result.error?.operationIndex, 1);
  assert.equal(result.error?.partialChanges, true);
  assert.equal((result.data as { completedOperations: number }).completedOperations, 1);
  assert.equal(f.evaluate<number>("groupDepth"), 0);
});
