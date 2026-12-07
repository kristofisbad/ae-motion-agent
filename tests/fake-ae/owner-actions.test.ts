import assert from "node:assert/strict";
import { test } from "node:test";
import {
  agentError,
  findOwnerAction,
  validateToolResult,
  type OwnerAction,
  type PlanOperation
} from "@ae-motion-agent/contracts";
import { MotionAgentError, applyPlan, capturePlanContext } from "@ae-motion-agent/core";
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

  const unregistered = await apply(ae, [
    { op: "ownerAction", action: "unknown.action", targets: [{ id: c1.id }, { id: c2.id }] }
  ]);
  assert.equal(unregistered.status, "error");
  assert.equal(unregistered.error?.code, "UNSUPPORTED");
});

test("autocarousel.create executes in FakeAe, updates cards and refuses invalid mode/shape", async () => {
  const ae = new FakeAe();
  const baseAction = findOwnerAction("autocarousel.create")!;
  const coveredAutoCarousel: OwnerAction = { ...baseAction, covered: true };
  ae.ownerActions = [coveredAutoCarousel];
  ae.ownerActionHandlers.set("autocarousel.create", ({ comp, targets, op, allocateLayerId }) => {
    const mode = op.params.mode === "2D" ? "2D" : "3D";
    const shape = String(op.params.shape ?? "ellipse");
    if (mode === "2D" && shape === "sphere") {
      throw new Error("AutoCarousel sphere shape requires 3D mode.");
    }
    if (mode === "2D" && typeof op.params.autoOrient === "number" && op.params.autoOrient > 2) {
      throw new Error("AutoCarousel 2D mode only supports autoOrient 1 (Off) or 2 (Path).");
    }
    if (mode === "3D") {
      for (const card of targets) card.threeD = true;
    }
    const controlLayer = {
      id: allocateLayerId(),
      name: op.name ?? "Carousel Controller",
      type: "shape" as const,
      locked: false,
      threeD: mode === "3D",
      selected: false,
      parentId: null,
      comment: "AC11|id=ac_test|mode=" + mode + "|shape=" + shape + "|role=Controller|sum=0|END",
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
    return { controlLayer, changedLayers: targets };
  });

  const c1 = ae.addLayer("shape", "Card 1");
  const c2 = ae.addLayer("shape", "Card 2");
  const c3 = ae.addLayer("shape", "Card 3");
  const c4 = ae.addLayer("shape", "Card 4");
  c2.selected = true;

  const ok = await apply(ae, [
    {
      op: "ownerAction",
      action: "autocarousel.create",
      targets: [{ id: c1.id }, { id: c2.id }, { id: c3.id }, { id: c4.id }],
      ref: "carouselCtrl",
      name: "Cards Carousel",
      params: { mode: "3D", shape: "ellipse", width: 1200, depth: 800 }
    },
    { op: "setProperty", layer: { ref: "carouselCtrl" }, property: "opacity", value: 90 }
  ]);
  assert.equal(ok.status, "ok", ok.error?.message);
  assert.equal(ae.undoGroups, 1);
  assert.equal(ae.undoDepth, 0);
  assert.equal(ok.createdLayerIds.length, 1);
  assert.equal(c1.threeD, true);
  assert.equal(c4.threeD, true);
  assert.equal(c2.selected, true);
  assert.equal(c1.selected, false);

  const c5 = ae.addLayer("shape", "Card 5");
  const c6 = ae.addLayer("shape", "Card 6");
  const c7 = ae.addLayer("shape", "Card 7");
  const c8 = ae.addLayer("shape", "Card 8");
  const badShape = await apply(ae, [
    {
      op: "ownerAction",
      action: "autocarousel.create",
      targets: [{ id: c5.id }, { id: c6.id }, { id: c7.id }, { id: c8.id }],
      params: { mode: "2D", shape: "sphere" }
    }
  ]);
  // Refused by validation before anything runs, not by the host mid-plan.
  assert.equal(badShape.status, "error");
  assert.equal(badShape.error?.code, "INVALID_VALUE");
  assert.equal(c5.selected, false);
});

test("cascade.create executes in FakeAe, updates followers and restores selection", async () => {
  const ae = new FakeAe();
  const baseAction = findOwnerAction("cascade.create")!;
  ae.ownerActions = [{ ...baseAction, covered: true }];
  ae.ownerActionHandlers.set("cascade.create", ({ comp, op, allocateLayerId }) => {
    const controlLayer = {
      id: allocateLayerId(),
      name: op.name ?? "Cascade Controls",
      type: "shape" as const,
      locked: false,
      threeD: false,
      selected: false,
      parentId: null,
      comment: "CascadeRig:v9;id=cas_test;role=controller;END",
      timing: { startTime: 0, inPoint: 0, outPoint: comp.durationSeconds },
      properties: [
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

  const l1 = ae.addLayer("shape", "Leader");
  const l2 = ae.addLayer("shape", "Follower 1");
  const l3 = ae.addLayer("shape", "Follower 2");
  l2.selected = true;

  const ok = await apply(ae, [
    {
      op: "ownerAction",
      action: "cascade.create",
      targets: [{ id: l1.id }, { id: l2.id }, { id: l3.id }],
      ref: "cascadeCtrl",
      name: "Hero Cascade",
      params: { order: "left", loop: "wave", delayFrames: 6 }
    },
    { op: "setProperty", layer: { ref: "cascadeCtrl" }, property: "opacity", value: 85 }
  ]);
  assert.equal(ok.status, "ok", ok.error?.message);
  assert.equal(ae.undoGroups, 1);
  assert.equal(ae.undoDepth, 0);
  assert.equal(ok.createdLayerIds.length, 1);
  assert.ok(ok.changedLayerIds.includes(l1.id));
  assert.ok(ok.changedLayerIds.includes(l2.id));
  assert.ok(ok.changedLayerIds.includes(l3.id));
  assert.equal(l2.selected, true);
  assert.equal(l1.selected, false);
});

test("proxrig.create executes in FakeAe, refuses invalid combinations and restores selection", async () => {
  const ae = new FakeAe();
  const baseAction = findOwnerAction("proxrig.create")!;
  ae.ownerActions = [{ ...baseAction, covered: true }];
  ae.ownerActionHandlers.set("proxrig.create", ({ comp, op, allocateLayerId }) => {
    const controlLayer = {
      id: allocateLayerId(),
      name: op.name ?? "ProxRig Guide",
      type: "shape" as const,
      locked: false,
      threeD: false,
      selected: false,
      parentId: null,
      comment: "ProxRig:v10;id=pr_test;role=controller;END",
      timing: { startTime: 0, inPoint: 0, outPoint: comp.durationSeconds },
      properties: [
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

  const d1 = ae.addLayer("shape", "Driver");
  const t1 = ae.addLayer("shape", "Target 1");
  const t2 = ae.addLayer("shape", "Target 2");
  d1.selected = true;
  t2.selected = true;

  const ok = await apply(ae, [
    {
      op: "ownerAction",
      action: "proxrig.create",
      targets: [{ id: d1.id }, { id: t1.id }, { id: t2.id }],
      ref: "proxCtrl",
      name: "Hero ProxRig",
      params: { driverCount: 1, position: true, scale: true, rotation: false, opacity: true }
    },
    { op: "setProperty", layer: { ref: "proxCtrl" }, property: "opacity", value: 80 }
  ]);
  assert.equal(ok.status, "ok", ok.error?.message);
  assert.equal(ae.undoGroups, 1);
  assert.equal(ae.undoDepth, 0);
  assert.equal(ok.createdLayerIds.length, 1);
  assert.ok(ok.changedLayerIds.includes(d1.id));
  assert.ok(ok.changedLayerIds.includes(t1.id));
  assert.ok(ok.changedLayerIds.includes(t2.id));
  assert.equal(d1.selected, true);
  assert.equal(t1.selected, false);
  assert.equal(t2.selected, true);

  const noReactions = await apply(ae, [
    {
      op: "ownerAction",
      action: "proxrig.create",
      targets: [{ id: d1.id }, { id: t1.id }],
      params: { position: false, scale: false, rotation: false, opacity: false }
    }
  ]);
  assert.equal(noReactions.status, "error");
  assert.equal(noReactions.error?.code, "INVALID_VALUE");

  const noTargets = await apply(ae, [
    {
      op: "ownerAction",
      action: "proxrig.create",
      targets: [{ id: d1.id }, { id: t1.id }],
      params: { driverCount: 2, scale: true }
    }
  ]);
  assert.equal(noTargets.status, "error");
  assert.equal(noTargets.error?.code, "INVALID_VALUE");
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

test("ownerAction refused before any change reports a clean error, not a partial result", async () => {
  const ae = setupFakeAe();
  ae.ownerActionHandlers.set("test.rig", () => {
    throw new MotionAgentError(
      agentError("HOST_EXCEPTION", 'Card 1 ("Null 1") is a null; nulls are not accepted as cards.')
    );
  });
  const c1 = ae.addLayer("shape", "Card 1");
  const c2 = ae.addLayer("shape", "Card 2");
  const before = (await capturePlanContext(ae, 12)).revision;
  const result = await apply(ae, [
    { op: "ownerAction", action: "test.rig", targets: [{ id: c1.id }, { id: c2.id }] }
  ]);
  assert.equal(result.status, "error");
  assert.equal(result.error?.partialChanges, false);
  assert.equal(result.error?.operationIndex, 0);
  assert.match(result.error?.message ?? "", /nulls are not accepted/);
  assert.deepEqual(result.createdLayerIds, []);
  assert.equal(ae.undoDepth, 0);
  // Nothing changed, so the inspected revision still applies.
  assert.equal((await capturePlanContext(ae, 12)).revision, before);
});
