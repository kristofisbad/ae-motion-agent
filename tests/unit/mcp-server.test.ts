import assert from "node:assert/strict";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { EDIT_PLAN_SCHEMA, type EditPlan, type ToolResult } from "@ae-motion-agent/contracts";
import { applyPlan, capturePlanContext } from "@ae-motion-agent/core";
import { createAeMcpServer, TOOLS } from "../../apps/mcp-server/src/server";
import { FakeAe } from "../fake-ae/fake-ae";
import { card, title } from "../fixtures/plans";

async function connect(ae: FakeAe) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createAeMcpServer(ae).connect(serverSide);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientSide);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = (await client.callTool({ name, arguments: args })) as {
      content: { type: string; text: string }[];
      isError?: boolean;
    };
    return { isError: result.isError === true, data: JSON.parse(result.content[0]!.text) };
  };
  return { client, call };
}
function plan(inspection: { compId: number; revision: string }, operations: unknown[]): EditPlan {
  return {
    schemaVersion: 1,
    target: { compId: inspection.compId, expectRevision: inspection.revision },
    intent: "MCP test plan",
    assumptions: [],
    operations: operations as EditPlan["operations"]
  };
}
const mutations = (ae: FakeAe) => ae.requests.filter((r) => r.method === "applyBatch").length;

test("lists exactly the demo tools with the contracts' EditPlan schema and instructions", async () => {
  const { client } = await connect(new FakeAe());
  const tools = (await client.listTools()).tools;
  assert.deepEqual(
    tools.map((tool) => tool.name),
    ["ae_status", "ae_inspect_comp", "ae_list_fonts", "ae_apply_plan"]
  );
  const apply = tools.find((tool) => tool.name === "ae_apply_plan")!;
  assert.deepEqual((apply.inputSchema.properties as { plan: unknown }).plan, EDIT_PLAN_SCHEMA);
  assert.deepEqual(
    TOOLS.map((tool) => tool.inputSchema.type),
    ["object", "object", "object", "object"]
  );
  assert.match(client.getInstructions()!, /never send scripts/);
});
test("status, inspection and fonts are read-only and carry the fences a plan needs", async () => {
  const ae = new FakeAe(),
    user = ae.addLayer("text", "User comment");
  user.name = "Headline";
  const { call } = await connect(ae);
  const status = await call("ae_status");
  assert.equal(status.isError, false);
  assert.match(status.data.projectRevision, /^r1-/);
  const inspection = await call("ae_inspect_comp");
  assert.equal(inspection.data.compId, 12);
  assert.equal(inspection.data.revision, ae.revision(12));
  assert.equal(inspection.data.layers[0].name, "Headline");
  assert.equal(inspection.data.layers[0].id, user.id);
  const fonts = await call("ae_list_fonts", { query: "arial" });
  assert.deepEqual(fonts.data.fonts, ["ArialMT"]);
  assert.equal(mutations(ae), 0);
});
test("an MCP plan equals the direct core call on an identical fake", async () => {
  const viaMcp = new FakeAe(),
    direct = new FakeAe();
  const { call } = await connect(viaMcp);
  const inspection = await call("ae_inspect_comp");
  const source = plan(inspection.data, [
    title,
    card,
    {
      op: "setKeyframes",
      layer: { ref: "title" },
      property: "position",
      keys: [
        { frame: 0, value: [960, 700], ease: "easeOut" },
        { frame: 15, value: [960, 500], ease: "easeIn" }
      ]
    }
  ]);
  const mcp = await call("ae_apply_plan", { plan: source });
  assert.equal(mcp.isError, false, JSON.stringify(mcp.data));
  const context = await capturePlanContext(direct, 12);
  const core = await applyPlan(
    direct,
    { ...source, target: { compId: 12, expectRevision: context.revision } },
    context,
    {
      requestId: "direct"
    }
  );
  const strip = (result: ToolResult) => {
    const {
      requestId: _r,
      durationMs: _d,
      hostSessionId: _h,
      revision: _v,
      warnings: _w,
      data,
      ...rest
    } = result;
    const { compId: _c, ...shape } = data as Record<string, unknown>;
    return { ...rest, data: shape };
  };
  assert.deepEqual(strip(mcp.data as ToolResult), strip(core));
  assert.ok((mcp.data as ToolResult).warnings.some((warning) => /Ctrl\+Z/.test(warning)));
  assert.deepEqual(
    viaMcp.comps.get(12)!.layers.map((layer) => [layer.name, layer.type]),
    direct.comps.get(12)!.layers.map((layer) => [layer.name, layer.type])
  );
});
test("dry run, stale revisions, raw scripts and invalid plans never mutate", async () => {
  const ae = new FakeAe();
  const { call } = await connect(ae);
  const inspection = await call("ae_inspect_comp");
  const dry = await call("ae_apply_plan", { plan: plan(inspection.data, [card]), dryRun: true });
  assert.equal(dry.isError, false);
  assert.equal(dry.data.data.dryRun, true);
  ae.addLayer("shape");
  const stale = await call("ae_apply_plan", { plan: plan(inspection.data, [card]) });
  assert.equal(stale.isError, true);
  assert.equal(stale.data.error.code, "STALE_STATE");
  const fresh = await call("ae_inspect_comp");
  for (const operation of [
    { op: "rawScript", code: "app.newProject()" },
    { ...card, fill: "red" }
  ]) {
    const refused = await call("ae_apply_plan", { plan: plan(fresh.data, [operation]) });
    assert.equal(refused.isError, true);
    assert.equal(refused.data.error.partialChanges, false);
  }
  const notAPlan = await call("ae_apply_plan", { plan: "app.quit()" });
  assert.equal(notAPlan.data.error.code, "VALIDATION_FAILED");
  assert.equal(mutations(ae), 0);
});
test("project-targeted plans create comps from the status projectRevision", async () => {
  const ae = new FakeAe();
  const { call } = await connect(ae);
  const status = await call("ae_status");
  const result = await call("ae_apply_plan", {
    plan: {
      schemaVersion: 1,
      target: { project: true, expectRevision: status.data.projectRevision },
      intent: "Create intro comp",
      assumptions: [],
      operations: [
        { op: "createComp", ref: "intro", size: [1920, 1080], frameRate: 30, durationFrames: 150 }
      ]
    }
  });
  assert.equal(result.isError, false, JSON.stringify(result.data));
  const id = result.data.data.createdCompRefs.intro as number;
  const inspection = await call("ae_inspect_comp", { compId: id });
  assert.equal(inspection.data.comp.layerCount, 0);
});
test("an uncertain dispatched mutation is reported, never replayed", async () => {
  const ae = new FakeAe();
  const { call } = await connect(ae);
  const inspection = await call("ae_inspect_comp");
  ae.timeoutNextMutation = true;
  const result = await call("ae_apply_plan", { plan: plan(inspection.data, [card]) });
  assert.equal(result.isError, true);
  assert.equal(result.data.error.partialChanges, true);
  assert.equal(mutations(ae), 1);
  const busy = await call("ae_inspect_comp");
  assert.equal(busy.data.error.code, "AE_BUSY");
  assert.equal(mutations(ae), 1);
});
test("unknown tools and malformed arguments are protocol errors", async () => {
  const { client } = await connect(new FakeAe());
  for (const [name, args] of [
    ["ae_raw_script", {}],
    ["ae_status", { verbose: true }],
    ["ae_inspect_comp", { compId: "12" }],
    ["ae_list_fonts", { limit: 0 }],
    ["ae_apply_plan", {}],
    ["ae_apply_plan", { plan: {}, dryRun: "yes" }]
  ] as const)
    await assert.rejects(client.callTool({ name, arguments: args }));
});
