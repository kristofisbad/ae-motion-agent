import assert from "node:assert/strict";
import { test } from "node:test";
import {
  validateToolResult,
  type OwnerAction,
  type PlanOperation
} from "@ae-motion-agent/contracts";
import { applyPlan, capturePlanContext } from "@ae-motion-agent/core";
import { editPlan } from "../fixtures/plans";
import { FakeAe } from "./fake-ae";

const TEST_RIG_ACTION: OwnerAction = {
  id: "test.rig",
  version: 1,
  source: {
    repo: "test-repo",
    commit: "0000000000000000000000000000000000000000",
    files: ["Rig.jsx"]
  },
  description: "Creates a control layer over 2-6 target layers.",
  params: [
    { name: "mode", type: "enum", description: "Mode", default: "2D", options: ["2D", "3D"] },
    { name: "spacing", type: "number", description: "Spacing", default: 100, min: 0, max: 1000 }
  ],
  minTargets: 2,
  maxTargets: 6,
  covered: true
};

function setupFakeAe(): FakeAe {
  const ae = new FakeAe();
  ae.ownerActions = [TEST_RIG_ACTION];
  ae.ownerActionHandlers.set("test.rig", ({ comp, op, allocateLayerId }) => {
    const controlId = allocateLayerId();
    const controlLayer = {
      id: controlId,
      name: op.name ?? "Test Rig Control",
      type: "shape" as const,
      locked: false,
      threeD: false,
      selected: false,
      parentId: null,
      comment: "",
      timing: { startTime: 0, inPoint: 0, outPoint: comp.durationSeconds },
      properties: [
        {
          path: ["ADBE Transform Group", "ADBE Anchor Point"] as const,
          value: [0, 0] as [number, number],
          keys: [],
          expressionEnabled: false,
          dimensionsSeparated: false,
          canVaryOverTime: true,
          rovingKeys: false
        },
        {
          path: ["ADBE Transform Group", "ADBE Position"] as const,
          value: [comp.width / 2, comp.height / 2] as [number, number],
          keys: [],
          expressionEnabled: false,
          dimensionsSeparated: false,
          canVaryOverTime: true,
          rovingKeys: false
        },
        {
          path: ["ADBE Transform Group", "ADBE Scale"] as const,
          value: [100, 100] as [number, number],
          keys: [],
          expressionEnabled: false,
          dimensionsSeparated: false,
          canVaryOverTime: true,
          rovingKeys: false
        },
        {
          path: ["ADBE Transform Group", "ADBE Rotate Z"] as const,
          value: 0,
          keys: [],
          expressionEnabled: false,
          dimensionsSeparated: false,
          canVaryOverTime: true,
          rovingKeys: false
        },
        {
          path: ["ADBE Transform Group", "ADBE Opacity"] as const,
          value: 100,
          keys: [],
          expressionEnabled: false,
          dimensionsSeparated: false,
          canVaryOverTime: true,
          rovingKeys: false
        }
      ],
      effects: []
    };
    return { controlLayer };
  });
  return ae;
}

async function apply(ae: FakeAe, operations: PlanOperation[]) {
  const context = await capturePlanContext(ae, 12);
  const result = await applyPlan(ae, editPlan(context, operations), context, {
    requestId: "oa_" + Math.random().toString(36).slice(2),
    ownerActions: ae.ownerActions
  });
  assert.ok(validateToolResult(result));
  return result;
}

test("ownerAction executes in one undo group, reports control layer, created/changed IDs and restores selection", async () => {
  const ae = setupFakeAe();
  const c1 = ae.addLayer("shape", "Card 1");
  const c2 = ae.addLayer("shape", "Card 2");
  c1.selected = true;

  const result = await apply(ae, [
    {
      op: "ownerAction",
      action: "test.rig",
      targets: [{ id: c1.id }, { id: c2.id }],
      ref: "rigCtrl",
      name: "My Rig",
      params: { spacing: 250 }
    },
    { op: "setProperty", layer: { ref: "rigCtrl" }, property: "opacity", value: 75 }
  ]);

  assert.equal(result.status, "ok", result.error?.message);
  assert.equal(ae.undoGroups, 1);
  assert.equal(ae.undoDepth, 0);
  assert.equal(result.createdLayerIds.length, 1);
  const controlId = result.createdLayerIds[0]!;
  assert.ok(result.changedLayerIds.includes(controlId));
  assert.ok(result.changedLayerIds.includes(c1.id));
  assert.ok(result.changedLayerIds.includes(c2.id));

  const data = result.data as {
    createdRefs: Record<string, number>;
    ownerActions: {
      operationIndex: number;
      action: string;
      controlLayerId: number;
      createdLayerIds: number[];
      changedLayerIds: number[];
    }[];
  };
  assert.equal(data.createdRefs.rigCtrl, controlId);
  assert.deepEqual(data.ownerActions, [
    {
      operationIndex: 0,
      action: "test.rig",
      controlLayerId: controlId,
      createdLayerIds: [controlId],
      changedLayerIds: [controlId, c1.id, c2.id]
    }
  ]);

  const controlLayer = ae.comps.get(12)!.layers.find((l) => l.id === controlId)!;
  assert.equal(controlLayer.name, "My Rig");
  assert.ok(controlLayer.comment.includes("AEMotionAgent:v1"));
  assert.equal(controlLayer.properties.find((p) => p.path[1] === "ADBE Opacity")?.value, 75);
  assert.equal(c1.selected, true);
  assert.equal(c2.selected, false);
});

test("ownerAction works without ref and refuses missing, locked or uncovered targets", async () => {
  const ae = setupFakeAe();
  const c1 = ae.addLayer("shape", "Card 1");
  const c2 = ae.addLayer("shape", "Card 2");

  const okNoRef = await apply(ae, [
    { op: "ownerAction", action: "test.rig", targets: [{ id: c1.id }, { id: c2.id }] }
  ]);
  assert.equal(okNoRef.status, "ok");
  assert.equal(okNoRef.createdLayerIds.length, 1);

  c2.locked = true;
  const locked = await apply(ae, [
    { op: "ownerAction", action: "test.rig", targets: [{ id: c1.id }, { id: c2.id }] }
  ]);
  assert.equal(locked.status, "error");
  assert.equal(locked.error?.code, "LAYER_LOCKED");

  c2.locked = false;
  const missing = await apply(ae, [
    { op: "ownerAction", action: "test.rig", targets: [{ id: c1.id }, { id: 999999 }] }
  ]);
  assert.equal(missing.status, "error");
  assert.equal(missing.error?.code, "LAYER_NOT_FOUND");

  const uncovered = await apply(ae, [
    { op: "ownerAction", action: "autocarousel.create", targets: [{ id: c1.id }, { id: c2.id }] }
  ]);
  assert.equal(uncovered.status, "error");
  assert.equal(uncovered.error?.code, "UNSUPPORTED");
});

test("ownerAction partial failure reports indexed error inside one closed undo group", async () => {
  const ae = setupFakeAe();
  const c1 = ae.addLayer("shape", "Card 1");
  const c2 = ae.addLayer("shape", "Card 2");
  ae.failOperation = 1;

  const result = await apply(ae, [
    {
      op: "ownerAction",
      action: "test.rig",
      targets: [{ id: c1.id }, { id: c2.id }],
      ref: "rigCtrl"
    },
    { op: "setProperty", layer: { ref: "rigCtrl" }, property: "opacity", value: 50 }
  ]);

  assert.equal(result.status, "partial");
  assert.equal(result.error?.operationIndex, 1);
  assert.equal(result.error?.partialChanges, true);
  assert.equal(ae.undoGroups, 1);
  assert.equal(ae.undoDepth, 0);
  assert.equal(result.createdLayerIds.length, 1);
});
