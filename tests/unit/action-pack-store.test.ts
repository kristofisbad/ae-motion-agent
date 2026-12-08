import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { packCallShapeProblem } from "@ae-motion-agent/contracts";
import {
  approvedPackCalls,
  approvedPackOwnerActions,
  motionDockActionNames,
  packsRoot,
  scanPacks,
  writeApprovals
} from "@ae-motion-agent/core";

function root(): string {
  return mkdtempSync(join(tmpdir(), "packs-"));
}

function plainPack(dir: string, id = "fader"): string {
  const folder = join(dir, id);
  mkdirSync(join(folder, "host"), { recursive: true });
  writeFileSync(
    join(folder, "host", "main.jsx"),
    "var Fader = { fadeIn: function (o) { return 'ok'; } };\n"
  );
  writeFileSync(
    join(folder, "action.json"),
    JSON.stringify({
      schemaVersion: 1,
      id,
      name: "Fader",
      tool: { name: "Fader", version: "1.0" },
      files: ["host/main.jsx"],
      actions: [
        {
          name: "fadeIn",
          description: "Fade the selected layers in.",
          call: "Fader.fadeIn",
          args: "object",
          params: [
            {
              name: "frames",
              type: "integer",
              description: "Length.",
              default: 10,
              min: 1,
              max: 300
            }
          ],
          minTargets: 1,
          maxTargets: 20
        }
      ]
    })
  );
  return folder;
}

test("packsRoot follows APPDATA", () => {
  assert.equal(packsRoot({}), null);
  assert.equal(packsRoot({ APPDATA: "/x" }), join("/x", "ae-motion-agent", "actions"));
});

test("a pack is listed but not callable until approved with its fingerprint", () => {
  const dir = root();
  try {
    plainPack(dir);
    let scan = scanPacks(dir);
    assert.equal(scan.listings[0]!.status, "notApproved");
    assert.equal(approvedPackOwnerActions(scan).length, 0);
    const fingerprint = scan.listings[0]!.fingerprint!;
    assert.match(fingerprint, /^[0-9a-f]{64}$/);
    writeApprovals(dir, [
      { id: "fader", fingerprint, enabled: true, approvedAt: "2026-12-08T00:00:00Z" }
    ]);
    scan = scanPacks(dir);
    assert.equal(scan.listings[0]!.status, "approved");
    const actions = approvedPackOwnerActions(scan);
    assert.deepEqual(
      actions.map((a) => a.id),
      ["pack.fader.fadeIn"]
    );
    assert.equal(actions[0]!.source.commit, fingerprint);
    assert.equal(scan.approved[0]!.files[0]!.bytes > 0, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("editing any pack file refuses it until approved again", () => {
  const dir = root();
  try {
    const folder = plainPack(dir);
    const fingerprint = scanPacks(dir).listings[0]!.fingerprint!;
    writeApprovals(dir, [{ id: "fader", fingerprint, enabled: true, approvedAt: "t" }]);
    writeFileSync(
      join(folder, "host", "main.jsx"),
      "var Fader = { fadeIn: function () { app.quit(); } };\n"
    );
    let scan = scanPacks(dir);
    assert.equal(scan.listings[0]!.status, "changed");
    assert.match(scan.listings[0]!.problem!, /approve the pack again/);
    assert.equal(approvedPackOwnerActions(scan).length, 0);
    writeApprovals(dir, [
      { id: "fader", fingerprint: scan.listings[0]!.fingerprint!, enabled: false, approvedAt: "t" }
    ]);
    scan = scanPacks(dir);
    assert.equal(scan.listings[0]!.status, "disabled");
    assert.equal(approvedPackOwnerActions(scan).length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("invalid packs are listed with the reason and never approved", () => {
  const dir = root();
  try {
    plainPack(dir, "other");
    mkdirSync(join(dir, "renamed"));
    writeFileSync(join(dir, "renamed", "action.json"), "{ not json");
    const scan = scanPacks(dir);
    const byFolder = Object.fromEntries(
      scan.listings.map((l) => [l.folder.split(/[\\/]/).pop(), l])
    );
    assert.equal(byFolder.renamed!.status, "invalid");
    assert.equal(byFolder.other!.status, "notApproved");
    rmSync(join(dir, "other", "host", "main.jsx"));
    assert.equal(
      scanPacks(dir).listings.find((l) => l.folder.endsWith("other"))!.status,
      "invalid"
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a pack id must match its folder", () => {
  const dir = root();
  try {
    plainPack(dir);
    const renamed = join(dir, "faderx");
    mkdirSync(renamed);
    writeFileSync(join(renamed, "action.json"), JSON.stringify({ schemaVersion: 1 }));
    const scan = scanPacks(dir);
    assert.equal(scan.listings.find((l) => l.folder === renamed)!.status, "invalid");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Motion Dock custom tools become packs; effects tools are refused", () => {
  const dir = root();
  try {
    const folder = join(dir, "counter");
    mkdirSync(join(folder, "host"), { recursive: true });
    writeFileSync(
      join(folder, "tool.json"),
      JSON.stringify({ name: "Counter", description: "Counts layers." })
    );
    writeFileSync(
      join(folder, "host", "actions.jsx"),
      "// tool\nvar actions = {\n  countSelected: function (args) { return { success: true }; },\n  'reset': function () { return {success: true}; }\n};\n"
    );
    let scan = scanPacks(dir);
    const listing = scan.listings[0]!;
    assert.equal(listing.kind, "motionDock");
    assert.deepEqual(listing.actions, ["countSelected", "reset"]);
    writeApprovals(dir, [
      { id: "counter", fingerprint: listing.fingerprint!, enabled: true, approvedAt: "t" }
    ]);
    scan = scanPacks(dir);
    assert.deepEqual(
      approvedPackOwnerActions(scan).map((a) => a.id),
      ["pack.counter.countSelected", "pack.counter.reset"]
    );
    assert.deepEqual(scan.approved[0]!.pack.needs, ["JSON", "marks"]);
    writeFileSync(
      join(folder, "tool.json"),
      JSON.stringify({ name: "Counter", effects: [{ name: "Wind", controls: [] }] })
    );
    scan = scanPacks(dir);
    assert.equal(scan.listings[0]!.status, "invalid");
    assert.match(scan.listings[0]!.problem!, /custom effects/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("motionDockActionNames reads top-level function keys only", () => {
  const src = `var x = 1; // var actions = { fake: function(){} }
var actions = {
  a: function (args) { var inner = { b: function () {} }; return "}"; },
  /* c: function */ "d": function () {},
  e: 5,
  f: function () { return '{'; }
};`;
  assert.deepEqual(motionDockActionNames(src), ["a", "d", "f"]);
  assert.deepEqual(motionDockActionNames("var actions = { a: function () {"), []);
  assert.deepEqual(motionDockActionNames("nothing here"), []);
});

test("run actions stamp their file, fingerprint it, and call it by absolute path", () => {
  const dir = root();
  try {
    const folder = join(dir, "sorter");
    mkdirSync(folder);
    const script = join(folder, "Sort Layers.jsx");
    writeFileSync(script, "(function () { app.project; })();\n");
    writeFileSync(
      join(folder, "action.json"),
      JSON.stringify({
        schemaVersion: 1,
        id: "sorter",
        name: "Sort Layers",
        tool: { name: "File > Scripts", version: "1" },
        files: [],
        actions: [
          {
            name: "run",
            description: "Sort layers by in point.",
            run: "Sort Layers.jsx",
            args: "none",
            params: [],
            minTargets: 0,
            maxTargets: 1000
          }
        ]
      })
    );
    const first = scanPacks(dir).listings[0]!;
    assert.equal(first.status, "notApproved", first.problem ?? "");
    writeApprovals(dir, [
      { id: "sorter", fingerprint: first.fingerprint!, enabled: true, approvedAt: "2026-12-08" }
    ]);
    const call = approvedPackCalls(scanPacks(dir)).get("pack.sorter.run")!;
    assert.equal(call.call, "");
    assert.equal(call.run, script);
    assert.deepEqual(
      call.files.map((file) => [file.path, file.run]),
      [[script, true]]
    );
    // On Windows these are drive paths; the shape check needs one.
    const windowsPath = "C:\\Scripts\\Sort Layers.jsx";
    const onWindows = {
      ...call,
      run: windowsPath,
      files: call.files.map((file) => ({ ...file, path: windowsPath }))
    };
    assert.equal(packCallShapeProblem(onWindows, "pack.sorter.run"), null);
    assert.match(
      packCallShapeProblem({ ...onWindows, call: "Sorter.run" }, "pack.sorter.run") ?? "",
      /empty call/
    );
    assert.match(
      packCallShapeProblem(
        { ...onWindows, files: onWindows.files.map((file) => ({ ...file, run: undefined })) },
        "pack.sorter.run"
      ) ?? "",
      /run files/
    );
    writeFileSync(script, "(function () { app.project; app; })();\n");
    assert.equal(
      scanPacks(dir).listings[0]!.status,
      "changed",
      "editing the script needs approval"
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
