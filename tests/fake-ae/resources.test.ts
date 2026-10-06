import assert from "node:assert/strict";
import { test } from "node:test";
import {
  validateToolResult,
  type HostReply,
  type HostRequest,
  type PlanOperation
} from "@ae-motion-agent/contracts";
import { applyPlan, capturePlanContext, type PlanHost } from "@ae-motion-agent/core";
import { editPlan, resourcePlans } from "../fixtures/plans";
import { FakeAe } from "./fake-ae";
const control: PlanOperation = { op: "createNull", ref: "control", position: [100, 120] };
const solid: PlanOperation = {
  op: "createSolid",
  ref: "solid",
  size: [640, 360],
  fill: "#1234AB",
  position: [960, 540]
};
type ResourceData = {
  createdRefs: Record<string, number>;
  createdSourceRefs: Record<string, number>;
  createdItemIds: number[];
  createdFolderIds: number[];
  completedOperations: number;
};
for (const fps of [30, 24000 / 1001, 30000 / 1001])
  for (const name of ["nativeResources", "solidBounds"])
    test("independent fake executes resource fixture " + name + " at " + fps, async () => {
      const ae = new FakeAe(fps),
        comp = ae.comps.get(12)!;
      comp.pixelAspect = 1.5;
      const user = ae.addLayer("shape", "User content");
      user.selected = true;
      const before = structuredClone(user);
      const context = await capturePlanContext(ae, 12);
      const result = await applyPlan(ae, resourcePlans(context)[name], context, {
        requestId: "resource_fixture"
      });
      assert.ok(validateToolResult(result));
      assert.equal(result.status, "ok", result.error?.message);
      const data = result.data as ResourceData;
      for (const op of resourcePlans(context)[name]!.operations) {
        if (op.op !== "createNull" && op.op !== "createSolid") continue;
        const layer = comp.layers.find((layer) => layer.id === data.createdRefs[op.ref])!;
        const source = ae.items.get(data.createdSourceRefs[op.ref]!)!;
        assert.equal(layer.sourceId, source.id);
        assert.equal(source.kind, "footage");
        if (source.kind !== "footage") throw new Error("Missing fake source");
        assert.deepEqual(source.size, op.op === "createNull" ? [100, 100] : op.size);
        assert.equal(source.pixelAspect, 1.5);
        assert.equal(source.durationSeconds, 0);
        assert.match(source.comment, /^AEMotionAgent:v1 task=p_/);
        assert.equal(layer.type, op.op === "createNull" ? "null" : "footage");
        assert.equal(layer.name, op.name ?? op.ref);
        assert.equal(layer.threeD, false);
        assert.deepEqual(
          layer.properties[0]!.value,
          op.op === "createNull" ? [0, 0] : [op.size[0] / 2, op.size[1] / 2]
        );
        if (op.op === "createNull") assert.equal(layer.properties[4]!.value, 0);
      }
      assert.equal(
        new Set(Object.values(data.createdSourceRefs)).size,
        Object.keys(data.createdSourceRefs).length
      );
      assert.equal(data.createdFolderIds.length, 1);
      assert.equal(data.createdItemIds.length, Object.keys(data.createdSourceRefs).length + 1);
      assert.deepEqual(user, before);
      assert.equal(ae.undoGroups, 1);
      assert.equal(ae.undoDepth, 0);
      const inspection = await capturePlanContext(ae, 12);
      assert.equal(
        inspection.layers.filter((layer) => layer.owned).length,
        result.createdLayerIds.length
      );
    });
test("independent fake retains existing folder metadata and does not reuse equal sources", async () => {
  const ae = new FakeAe();
  ae.items.set(1900, {
    kind: "folder",
    id: 1900,
    name: "Owner folder",
    comment: "Owner note",
    parentId: 1
  });
  ae.solidsFolderId = 1900;
  const before = structuredClone(ae.items.get(1900));
  const context = await capturePlanContext(ae, 12);
  const result = await applyPlan(
    ae,
    editPlan(context, [solid, { ...solid, ref: "same", name: "solid" }]),
    context,
    { requestId: "same_solids" }
  );
  assert.equal(result.status, "ok", result.error?.message);
  const data = result.data as ResourceData;
  assert.deepEqual(ae.items.get(1900), before);
  assert.deepEqual(data.createdFolderIds, []);
  assert.equal(data.createdItemIds.length, 2);
  assert.notEqual(data.createdSourceRefs.solid, data.createdSourceRefs.same);
});
test("dry run exposes compiled resources but creates no native IDs, items or undo group", async () => {
  const ae = new FakeAe(),
    context = await capturePlanContext(ae, 12);
  const result = await applyPlan(ae, editPlan(context, [control, solid]), context, {
    requestId: "resources_dry",
    dryRun: true
  });
  assert.equal(result.status, "ok");
  assert.deepEqual(result.createdLayerIds, []);
  assert.equal(ae.items.size, 0);
  assert.equal(ae.undoGroups, 0);
  assert.equal(
    ae.requests.some((request) => request.method === "applyBatch"),
    false
  );
});
test("partial failure reports prior source identities and leaves sources intact after owned-layer deletion", async () => {
  const ae = new FakeAe(),
    context = await capturePlanContext(ae, 12);
  ae.failOperation = 1;
  const partial = await applyPlan(ae, editPlan(context, [solid, control]), context, {
    requestId: "resource_partial"
  });
  assert.ok(validateToolResult(partial));
  assert.equal(partial.status, "partial");
  assert.equal(partial.error?.operationIndex, 1);
  const data = partial.data as ResourceData;
  assert.equal(data.completedOperations, 1);
  assert.equal(Object.keys(data.createdSourceRefs).length, 1);
  assert.equal(data.createdItemIds.length, 2);
  const before = structuredClone([...ae.items]);
  ae.failOperation = undefined;
  const next = await capturePlanContext(ae, 12);
  const removed = await applyPlan(
    ae,
    editPlan(next, [{ op: "delete", layer: { id: partial.createdLayerIds[0]! } }]),
    next,
    { requestId: "remove_resource_layer" }
  );
  assert.equal(removed.status, "ok", removed.error?.message);
  assert.equal(ae.comps.get(12)!.layers.length, 0);
  assert.deepEqual([...ae.items], before);
  assert.equal(ae.undoDepth, 0);
});
test("native inventory refusal is authoritative even after a successful dry run", async () => {
  const ae = new FakeAe();
  for (let i = 0; i < 10000; i++)
    ae.items.set(20000 + i, {
      kind: "folder",
      id: 20000 + i,
      name: "Owner",
      comment: "",
      parentId: 1
    });
  const context = await capturePlanContext(ae, 12),
    plan = editPlan(context, [control, solid]);
  const dry = await applyPlan(ae, plan, context, { requestId: "large_dry", dryRun: true });
  assert.equal(dry.status, "ok");
  const result = await applyPlan(ae, plan, context, { requestId: "large_project" });
  assert.equal(result.error?.code, "LIMIT_EXCEEDED");
  assert.equal(result.error?.partialChanges, false);
  assert.equal(ae.undoGroups, 0);
  assert.equal(ae.items.size, 10000);
});
for (const malformed of [
  "missingSources",
  "missingItems",
  "missingFolders",
  "wrongRef",
  "invalidId",
  "duplicateSource",
  "duplicateItem",
  "duplicateFolder",
  "extraItem",
  "extraFolder",
  "missingSourceItem"
])
  test("executor refuses malformed resource success: " + malformed, async () => {
    const ae = new FakeAe(),
      context = await capturePlanContext(ae, 12);
    const host: PlanHost = {
      async request(request: HostRequest, pin?: string): Promise<HostReply> {
        const reply = await ae.request(request, pin);
        if (request.method !== "applyBatch") return reply;
        const data = reply.result.data as ResourceData;
        if (malformed === "missingSources")
          delete (data as Partial<ResourceData>).createdSourceRefs;
        if (malformed === "missingItems") delete (data as Partial<ResourceData>).createdItemIds;
        if (malformed === "missingFolders") delete (data as Partial<ResourceData>).createdFolderIds;
        if (malformed === "wrongRef") {
          data.createdSourceRefs.other = data.createdSourceRefs.solid!;
          delete data.createdSourceRefs.solid;
        }
        if (malformed === "invalidId") data.createdSourceRefs.solid = -1;
        if (malformed === "duplicateSource")
          data.createdSourceRefs.control = data.createdSourceRefs.solid!;
        if (malformed === "duplicateItem") data.createdItemIds[0] = data.createdItemIds[1]!;
        if (malformed === "duplicateFolder") data.createdFolderIds.push(data.createdFolderIds[0]!);
        if (malformed === "extraItem") data.createdItemIds.push(999);
        if (malformed === "extraFolder") {
          data.createdItemIds.push(999);
          data.createdFolderIds.push(999);
          data.createdItemIds.push(998);
          data.createdFolderIds.push(998);
        }
        if (malformed === "missingSourceItem") data.createdItemIds[1] = 999;
        return reply;
      }
    };
    const result = await applyPlan(host, editPlan(context, [control, solid]), context, {
      requestId: "bad_resources"
    });
    assert.equal(result.status, "partial");
    assert.equal(result.error?.code, "PROTOCOL_MISMATCH");
    assert.equal(result.error?.partialChanges, true);
    assert.equal(result.createdLayerIds.length, 2);
    assert.equal(ae.requests.filter((request) => request.method === "applyBatch").length, 1);
    assert.equal(ae.undoGroups, 1);
  });
