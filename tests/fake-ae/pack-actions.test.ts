import assert from "node:assert/strict";
import { test } from "node:test";
import {
  packOwnerActions,
  parseActionPack,
  validateToolResult,
  type PackCall
} from "@ae-motion-agent/contracts";
import { applyPlan, capturePlanContext } from "@ae-motion-agent/core";
import { editPlan } from "../fixtures/plans";
import { FakeAe } from "./fake-ae";

const FINGERPRINT = "a".repeat(64);
const parsed = parseActionPack({
  schemaVersion: 1,
  id: "fader",
  name: "Fader",
  tool: { name: "Fader", version: "1" },
  files: ["C:\\packs\\fader\\main.jsx"],
  actions: [
    {
      name: "fadeIn",
      description: "Fade the selected layers in.",
      call: "Fader.fadeIn",
      args: "object",
      params: [
        { name: "frames", type: "integer", description: "Length.", default: 10, min: 1, max: 300 }
      ],
      minTargets: 0,
      maxTargets: 20
    }
  ]
});
assert.ok(parsed.ok);
const ACTIONS = packOwnerActions(parsed.pack, FINGERPRINT);
const CALL: PackCall = {
  id: "fader",
  fingerprint: FINGERPRINT,
  kind: "pack",
  needs: [],
  files: [{ path: "C:\\packs\\fader\\main.jsx", bytes: 10, modified: 1000 }],
  call: "Fader.fadeIn",
  args: "object",
  params: [...parsed.pack.actions[0]!.params],
  minTargets: 0,
  maxTargets: 20
};

function setup(): { ae: FakeAe; seen: unknown[] } {
  const ae = new FakeAe();
  const seen: unknown[] = [];
  ae.ownerActions = ACTIONS;
  ae.addLayer("shape", "Card 1");
  ae.ownerActionHandlers.set("pack.fader.fadeIn", ({ op, targets }) => {
    seen.push({ pack: op.pack, params: op.params, targets: targets.map((t) => t.id), ref: op.ref });
    return { controlLayer: null, changedLayers: targets };
  });
  return { ae, seen };
}

test("an approved pack action runs with its pack call attached and no control layer", async () => {
  const { ae, seen } = setup();
  const context = await capturePlanContext(ae, 12);
  const id = context.layers[0]!.id;
  const result = await applyPlan(
    ae,
    editPlan(context, [
      { op: "ownerAction", action: "pack.fader.fadeIn", targets: [{ id }], params: { frames: 20 } }
    ]),
    context,
    {
      requestId: "pk_" + Date.now(),
      ownerActions: ACTIONS,
      packCalls: new Map([["pack.fader.fadeIn", CALL]])
    }
  );
  assert.ok(validateToolResult(result));
  assert.equal(result.status, "ok", JSON.stringify(result.error));
  assert.deepEqual(result.createdLayerIds, []);
  assert.ok(result.changedLayerIds.includes(id));
  assert.deepEqual(seen, [{ pack: CALL, params: { frames: 20 }, targets: [id], ref: null }]);
});

test("pack actions refuse without an approved call, with a ref, or with bad params", async () => {
  const { ae, seen } = setup();
  const context = await capturePlanContext(ae, 12);
  const id = context.layers[0]!.id;
  const run = (op: Record<string, unknown>, calls = new Map([["pack.fader.fadeIn", CALL]])) =>
    applyPlan(ae, editPlan(context, [op as never]), context, {
      requestId: "pk_" + Math.random().toString(36).slice(2),
      ownerActions: ACTIONS,
      packCalls: calls
    });
  const base = { op: "ownerAction", action: "pack.fader.fadeIn", targets: [{ id }] };
  let result = await run(base, new Map());
  assert.equal(result.status, "error");
  assert.match(result.error!.message, /not approved or its files changed/);
  result = await run({ ...base, ref: "rig" });
  assert.equal(result.status, "error");
  assert.match(result.error!.message, /ref must be null/);
  result = await run({ ...base, params: { frames: 0 } });
  assert.equal(result.status, "error");
  assert.match(result.error!.message, />= 1/);
  result = await run({ ...base, action: "pack.fader.missing" });
  assert.equal(result.status, "error");
  assert.equal(seen.length, 0);
});

test("a pack action may run on no targets when its manifest allows it", async () => {
  const { ae, seen } = setup();
  const context = await capturePlanContext(ae, 12);
  const result = await applyPlan(
    ae,
    editPlan(context, [{ op: "ownerAction", action: "pack.fader.fadeIn", targets: [] }]),
    context,
    {
      requestId: "pk_empty",
      ownerActions: ACTIONS,
      packCalls: new Map([["pack.fader.fadeIn", CALL]])
    }
  );
  assert.equal(result.status, "ok", JSON.stringify(result.error));
  assert.equal(seen.length, 1);
});
