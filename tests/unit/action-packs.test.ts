import assert from "node:assert/strict";
import { test } from "node:test";
import {
  extractPackSource,
  findOwnerAction,
  isPackActionId,
  ownerActionParamsProblem,
  packOwnerActions,
  parseActionPack,
  type ActionPack
} from "@ae-motion-agent/contracts";

function pack(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id: "kease",
    name: "Kease easing",
    tool: { name: "Kease", version: "2.4.5" },
    needs: ["JSON"],
    files: [
      "C:\\Program Files (x86)\\Common Files\\Adobe\\CEP\\extensions\\Kease\\jsx\\KeaseHost.jsx"
    ],
    actions: [
      {
        name: "simplifyPath",
        description: "Simplify the selected layers' position path.",
        call: "KeaseDavBos.simplifyPositionPath",
        args: "none",
        params: [],
        minTargets: 1,
        maxTargets: 50
      },
      {
        name: "applyCurve",
        description: "Apply an ease curve to selected keys.",
        call: "KeaseDavBos.applyCurve",
        args: "object",
        params: [
          {
            name: "influence",
            type: "number",
            description: "Influence %.",
            default: 60,
            min: 0.1,
            max: 100
          },
          {
            name: "mode",
            type: "enum",
            description: "Curve mode.",
            default: "ease",
            options: ["ease", "bounce"]
          }
        ],
        minTargets: 0,
        maxTargets: 10
      }
    ],
    ...overrides
  };
}

function problem(value: unknown): string {
  const result = parseActionPack(value);
  assert.equal(result.ok, false, "expected a refusal");
  return result.ok ? "" : result.problem;
}

function withAction(change: Record<string, unknown>): Record<string, unknown> {
  const base = pack();
  const actions = base.actions as Record<string, unknown>[];
  return { ...base, actions: [{ ...actions[0], ...change }] };
}

test("a valid pack parses with defaults for optional lists", () => {
  const result = parseActionPack({ ...pack(), needs: undefined });
  assert.ok(result.ok);
  assert.deepEqual(result.pack.needs, []);
  assert.deepEqual(result.pack.extract, []);
  assert.equal(result.pack.actions.length, 2);
});

test("manifest shape refusals name the field", () => {
  assert.match(problem(null), /JSON object/);
  assert.match(problem(pack({ schemaVersion: 2 })), /schemaVersion/);
  assert.match(problem(pack({ id: "Kease" })), /^id /);
  assert.match(problem(pack({ extra: 1 })), /Unknown field "extra"/);
  assert.match(problem(pack({ tool: { name: "Kease" } })), /^tool /);
  assert.match(problem(pack({ needs: ["fs"] })), /^needs /);
  assert.match(problem(pack({ files: [] })), /^files /);
  assert.match(problem(pack({ actions: [] })), /^actions /);
});

test("file paths stay inside the pack or name an installed file by drive", () => {
  assert.ok(parseActionPack(pack({ files: ["host/actions.jsx", "lib/x.jsxbin"] })).ok);
  assert.match(problem(pack({ files: ["../escape.jsx"] })), /\.\./);
  assert.match(problem(pack({ files: ["/etc/x.jsx"] })), /pack-relative/);
  assert.match(problem(pack({ files: ["\\\\server\\share\\x.jsx"] })), /pack-relative/);
  assert.match(problem(pack({ files: ["host/actions.js"] })), /\.jsx or \.jsxbin/);
  assert.match(problem(pack({ files: ["a.jsx", "A.JSX"] })), /repeat/);
  assert.match(problem(pack({ files: ["a?.jsx"] })), /characters/);
});

test("calls must reach pack functions, never built-ins", () => {
  for (const call of [
    "app.quit",
    "system.callSystem",
    "$.evalFile",
    "eval",
    "File",
    "AEMotionAgent.execute"
  ])
    assert.match(problem(withAction({ call })), /built-in/, call);
  assert.match(problem(withAction({ call: "a.b.c.d.e" })), /four/);
  assert.match(problem(withAction({ call: "x.constructor" })), /reserved/);
  assert.match(problem(withAction({ call: "x..y" })), /invalid/);
  assert.ok(parseActionPack(withAction({ call: "actions.countSelected" })).ok);
});

test("action and param rules", () => {
  assert.match(problem(withAction({ args: "spread" })), /args/);
  assert.match(
    problem(withAction({ params: [{ name: "x", type: "number", description: "x", default: 1 }] })),
    /empty when args is "none"/
  );
  const param = (p: Record<string, unknown>) =>
    problem(
      withAction({
        args: "object",
        params: [{ name: "x", type: "number", description: "x", default: 1, ...p }]
      })
    );
  assert.match(param({ default: 500, max: 100 }), /default is invalid/);
  assert.match(param({ min: 5, max: 1, default: 3 }), /min must be <= max/);
  assert.match(param({ options: ["a"] }), /only applies to enum/);
  assert.match(param({ name: "var" }), /identifier/);
  assert.match(param({ type: "color" }), /type/);
  assert.match(
    problem(
      withAction({
        args: "object",
        params: [{ name: "m", type: "enum", description: "m", default: "a", options: ["a", "a"] }]
      })
    ),
    /unique/
  );
  assert.match(problem(withAction({ minTargets: 3, maxTargets: 2 })), /minTargets/);
  const repeated = pack();
  (repeated.actions as Record<string, unknown>[])[1]!.name = "simplifyPath";
  assert.match(problem(repeated), /repeated/);
});

test("extracts write a pack-relative jsx that files load", () => {
  const extract = {
    output: "md/module.jsx",
    from: "C:\\MD\\assets\\main.js",
    start: "/*S*/",
    end: "/*E*/"
  };
  assert.ok(parseActionPack(pack({ files: ["md/module.jsx"], extract: [extract] })).ok);
  assert.match(problem(pack({ files: ["other.jsx"], extract: [extract] })), /listed in files/);
  assert.match(
    problem(pack({ files: ["md/module.jsx"], extract: [{ ...extract, start: "" }] })),
    /start must be a marker/
  );
  assert.match(
    problem(
      pack({ files: ["C:\\x\\module.jsx"], extract: [{ ...extract, output: "C:\\x\\module.jsx" }] })
    ),
    /pack-relative \.jsx/
  );
});

test("extractPackSource cuts between unique markers", () => {
  assert.equal(extractPackSource("aa/*S*/body/*E*/zz", "/*S*/", "/*E*/"), "body");
  assert.equal(extractPackSource("no markers", "/*S*/", "/*E*/"), null);
  assert.equal(extractPackSource("/*S*/x/*S*/y/*E*/", "/*S*/", "/*E*/"), null);
  assert.equal(extractPackSource("/*S*/x", "/*S*/", "/*E*/"), null);
});

test("approved pack actions validate like owner actions", () => {
  const result = parseActionPack(pack());
  assert.ok(result.ok);
  const actions = packOwnerActions(result.pack as ActionPack, "f".repeat(64));
  assert.deepEqual(
    actions.map((action) => action.id),
    ["pack.kease.simplifyPath", "pack.kease.applyCurve"]
  );
  assert.ok(actions.every((action) => isPackActionId(action.id)));
  const curve = findOwnerAction("pack.kease.applyCurve", actions)!;
  assert.equal(ownerActionParamsProblem(curve, { influence: 50, mode: "bounce" }), null);
  assert.match(ownerActionParamsProblem(curve, { influence: 500 })!.message, /<= 100/);
  assert.match(ownerActionParamsProblem(curve, { nope: 1 })!.message, /Unknown parameter/);
});
