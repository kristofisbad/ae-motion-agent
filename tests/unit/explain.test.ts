import assert from "node:assert/strict";
import { test } from "node:test";
import { createContext, runInContext } from "node:vm";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { validateHostResult, type HostResult } from "@ae-motion-agent/contracts";
import { applyPlan, capturePlanContext } from "@ae-motion-agent/core";
import { createAeMcpServer } from "../../apps/mcp-server/src/server";
import { FakeAe } from "../fake-ae/fake-ae";
import { editPlan } from "../fixtures/plans";
import { nativeStub } from "../fixtures/native-stub";
import { hostSource } from "../fixtures/host-source";

async function connect(ae: FakeAe) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createAeMcpServer(ae).connect(serverSide);
  const client = new Client({ name: "explain-test", version: "0.0.0" });
  await client.connect(clientSide);
  return async (name: string, args: Record<string, unknown> = {}) => {
    const result = (await client.callTool({ name, arguments: args })) as {
      content: { text: string }[];
      isError?: boolean;
    };
    return { isError: result.isError === true, data: JSON.parse(result.content[0]!.text) };
  };
}

test("ae_explain_comp reports hierarchy, keys, expressions, effects and limits", async () => {
  const ae = new FakeAe(),
    icon = ae.addLayer("shape"),
    control = ae.addLayer("null"),
    title = ae.addLayer("text");
  icon.parentId = control.id;
  icon.effects = [{ matchName: "ADBE Gaussian Blur 2", name: "Gaussian Blur", enabled: true }];
  title.expressions = { "ADBE Opacity": "wiggle(2, 20)" };
  title.threeD = true;
  const context = await capturePlanContext(ae, 12);
  const keyed = await applyPlan(
    ae,
    editPlan(context, [
      {
        op: "setKeyframes",
        layer: { id: icon.id },
        property: "position",
        keys: [
          { frame: 0, value: [0, 0], ease: "linear" },
          { frame: 10, value: [100, 0], ease: "linear" }
        ]
      }
    ]),
    context,
    { requestId: "explain_setup" }
  );
  assert.equal(keyed.status, "ok", keyed.error?.message);
  const call = await connect(ae);
  const { isError, data } = await call("ae_explain_comp", { compId: 12 });
  assert.equal(isError, false);
  assert.equal(data.paging.layerCount, 3);
  assert.equal(data.paging.nextOffset, null);
  assert.deepEqual(data.hierarchy.children, { [control.id]: [icon.id] });
  assert.ok(!data.hierarchy.roots.includes(icon.id));
  assert.equal(data.totals.keyedLayers, 1);
  assert.equal(data.totals.expressions, 1);
  assert.equal(data.totals.effects, 1);
  const byId = Object.fromEntries(data.layers.map((layer: { id: number }) => [layer.id, layer]));
  assert.deepEqual(byId[icon.id].unsupported, ["effects (read-only)"]);
  assert.deepEqual(byId[title.id].unsupported, [
    "3D layer (not writable)",
    "expressions (read-only)"
  ]);
  assert.equal(byId[title.id].expressions[0].expression, "wiggle(2, 20)");
  assert.equal(byId[icon.id].keyed[0].matchName, "ADBE Position");
});

test("ae_explain_comp pages layers and refuses an out-of-range limit", async () => {
  const ae = new FakeAe();
  for (let index = 0; index < 7; index++) ae.addLayer("shape");
  const call = await connect(ae);
  const first = await call("ae_explain_comp", { compId: 12, limit: 3 });
  assert.equal(first.data.layers.length, 3);
  assert.equal(first.data.paging.nextOffset, 3);
  const last = await call("ae_explain_comp", { compId: 12, offset: 6, limit: 3 });
  assert.equal(last.data.layers.length, 1);
  assert.equal(last.data.paging.nextOffset, null);
  await assert.rejects(call("ae_explain_comp", { compId: 12, limit: 51 }));
});

test("ae_inspect_comp pages large comps and summarizes all layers", async () => {
  const ae = new FakeAe();
  for (let index = 0; index < 205; index++) ae.addLayer(index % 2 ? "shape" : "text");
  const call = await connect(ae);
  const first = await call("ae_inspect_comp", { compId: 12 });
  assert.equal(first.data.layers.length, 200);
  assert.deepEqual(first.data.paging, {
    layerCount: 205,
    offset: 0,
    returned: 200,
    nextOffset: 200
  });
  assert.deepEqual(first.data.summary.types, { text: 103, shape: 102 });
  assert.match(first.data.warnings[0], /1-200 of 205/);
  const rest = await call("ae_inspect_comp", { compId: 12, offset: 200 });
  assert.equal(rest.data.layers.length, 5);
  assert.equal(rest.data.paging.nextOffset, null);
  assert.equal(rest.data.revision, first.data.revision);
  const small = await call("ae_inspect_comp", { compId: 12, offset: 0, limit: 2 });
  assert.equal(small.data.layers.length, 2);
  assert.equal(small.data.summary, undefined);
});

test("ES3 explainLayers walks every keyed property and reports bounded structure", () => {
  const context = createContext({});
  runInContext(nativeStub, context);
  runInContext(hostSource(), context);
  runInContext(
    "user.transforms['ADBE Opacity'].keys=[{time:0,value:0},{time:0.5,value:100}];" +
      "user.transforms['ADBE Rotate Z'].expressionEnabled=true;user.transforms['ADBE Rotate Z'].expression='time*90';" +
      "user.marker.keys=[{time:0,value:0}];",
    context
  );
  const json = JSON.stringify({
    schemaVersion: 1,
    requestId: "explain_native",
    method: "explainLayers",
    params: { compId: 12 }
  });
  const result = JSON.parse(
    runInContext("$.global.AEMotionAgent.execute(" + JSON.stringify(json) + ")", context) as string
  ) as HostResult;
  assert.ok(validateHostResult(result));
  assert.equal(result.status, "ok", result.error?.message);
  assert.match(result.revision!, /^r1-/);
  const layer = (result.data as { layers: Record<string, unknown>[] }).layers[0]!;
  assert.deepEqual(layer.keyed, [
    { path: ["Transform", "opacity"], matchName: "Stub opacity", keys: 2 }
  ]);
  assert.deepEqual(layer.expressions, [
    {
      path: ["Transform", "rotation"],
      matchName: "Stub rotation",
      expression: "time*90",
      expressionTruncated: false
    }
  ]);
  assert.equal(layer.effects instanceof Array && layer.effects.length, 0);
  assert.equal(layer.masks, 0);
  assert.equal(layer.truncated, false);
});
