import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  allowAction,
  forgetAction,
  listActions,
  listScripts,
  reviewAction,
  scriptHeader,
  scriptPackId,
  setActionEnabled
} from "../../apps/ae-panel/src/bridge/actions";

function withAppData(run: (actions: string, dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "panel-actions-"));
  const saved = process.env.APPDATA;
  process.env.APPDATA = dir;
  try {
    const actions = join(dir, "ae-motion-agent", "actions");
    mkdirSync(actions, { recursive: true });
    run(actions, dir);
  } finally {
    if (saved === undefined) delete process.env.APPDATA;
    else process.env.APPDATA = saved;
    rmSync(dir, { recursive: true, force: true });
  }
}

function fader(actions: string): void {
  const folder = join(actions, "fader");
  mkdirSync(join(folder, "host"), { recursive: true });
  writeFileSync(join(folder, "host", "main.jsx"), "var Fader = { fadeIn: function () {} };\n");
  writeFileSync(
    join(folder, "action.json"),
    JSON.stringify({
      schemaVersion: 1,
      id: "fader",
      name: "Fader",
      tool: { name: "Fader", version: "1.0" },
      files: ["host/main.jsx"],
      actions: [
        {
          name: "fadeIn",
          description: "Fade in.",
          call: "Fader.fadeIn",
          args: "none",
          params: [],
          minTargets: 0,
          maxTargets: 5
        }
      ]
    })
  );
}

test("script headers become plain description text", () => {
  assert.equal(
    scriptHeader("\uFEFF/**\n * Type+.jsx (v3)\n * A typewriter.\n */\n(function () {})();"),
    "Type+.jsx (v3) A typewriter."
  );
  assert.equal(scriptHeader("// Sorts layers\n// by in point\nvar a;"), "Sorts layers by in point");
  assert.equal(scriptHeader("{\n  // inside a block\n  var a;"), "inside a block");
  assert.equal(scriptHeader("var a; // late comment"), "");
  assert.equal(scriptHeader("/* " + "x".repeat(700) + " */").length, 600);
});

test("script pack ids are valid pack ids and never collide", () => {
  assert.equal(
    scriptPackId("C:\\S\\Sort Layers by In Point.jsx", new Set()),
    "script-sort-layers-by-in-point"
  );
  assert.equal(scriptPackId("C:\\S\\Type+.jsx", new Set()), "script-type");
  assert.equal(scriptPackId("C:\\S\\+++.jsxbin", new Set()), "script-script");
  assert.equal(scriptPackId("C:\\S\\Type.jsx", new Set(["script-type"])), "script-type-2");
  const long = scriptPackId("C:\\S\\" + "a".repeat(80) + ".jsx", new Set());
  assert.match(long, /^[a-z][a-z0-9-]{1,39}$/);
});

test("only top-level scripts File > Scripts lists are found", () => {
  withAppData((_actions, dir) => {
    const scripts = join(dir, "Scripts");
    mkdirSync(join(scripts, "ScriptUI Panels"), { recursive: true });
    writeFileSync(join(scripts, "b.jsx"), "");
    writeFileSync(join(scripts, "a.jsxbin"), "");
    writeFileSync(join(scripts, "(hidden).jsx"), "");
    writeFileSync(join(scripts, "notes.txt"), "");
    writeFileSync(join(scripts, "ScriptUI Panels", "panel.jsx"), "");
    assert.deepEqual(
      listScripts([scripts, join(dir, "missing")]).map((path) => path.slice(scripts.length + 1)),
      ["a.jsxbin", "b.jsx"]
    );
  });
});

test("actions list packs by status, then scripts not reviewed yet", () => {
  withAppData((actions, dir) => {
    fader(actions);
    mkdirSync(join(actions, "broken"));
    writeFileSync(join(actions, "broken", "action.json"), "{");
    const scripts = join(dir, "Scripts");
    mkdirSync(scripts);
    writeFileSync(join(scripts, "Sort.jsx"), "// Sorts\n");
    let list = listActions([scripts]);
    assert.deepEqual(
      list.map((entry) => [entry.id, entry.status]),
      [
        ["fader", "notApproved"],
        ["script-sort", "script"],
        ["broken", "invalid"]
      ]
    );
    assert.equal(list[0]!.detail, "Fader 1.0 · 1 action");
    assert.equal(list[1]!.script, join(scripts, "Sort.jsx"));

    const review = reviewAction("fader", null);
    assert.deepEqual(review.actions, ["fadeIn"]);
    assert.equal(review.runsScripts, false);
    assert.throws(() => allowAction("fader", "0".repeat(64)), /changed while you were reviewing/);
    allowAction("fader", review.fingerprint);
    assert.equal(listActions([])[0]!.status, "approved");
    setActionEnabled("fader", false);
    assert.equal(listActions([])[0]!.status, "disabled");
    writeFileSync(join(actions, "fader", "host", "main.jsx"), "var Fader = {};\n");
    assert.equal(listActions([])[0]!.status, "changed");
    forgetAction("fader");
    assert.equal(listActions([])[0]!.status, "notApproved");
    assert.throws(() => setActionEnabled("fader", true), /Only an allowed action/);
    assert.equal(
      readFileSync(join(actions, "fader", "host", "main.jsx"), "utf8"),
      "var Fader = {};\n",
      "Remove keeps the files"
    );
  });
});

test("reviewing a picked file refuses anything but scripts", () => {
  withAppData((_actions, dir) => {
    const file = join(dir, "notes.txt");
    writeFileSync(file, "");
    assert.throws(() => reviewAction("script-notes", file), /Only \.jsx and \.jsxbin/);
    writeFileSync(join(dir, "x.jsx"), "");
    assert.throws(() => reviewAction("../escape", join(dir, "x.jsx")), /Invalid script/);
  });
});
