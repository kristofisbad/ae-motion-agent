// Stage 16 pack actions in real AE. Run only through `npm run test:ae:packs`,
// which installs and approves the two test packs and substitutes their
// approved calls below. Uses one owned scratch comp; never saves or resets.
(function () {
  var runner = $.global.AE_SELFTEST,
    CALLS = /*@PACK_CALLS@*/ null,
    passed = 0,
    failed = 0,
    lines = [],
    scratch = [],
    nonce =
      new Date().getTime().toString(36) + "_" + Math.floor(Math.random() * 2147483647).toString(36),
    owner = "AEMotionAgentTest:v1 packs=" + nonce,
    root = new File($.fileName).parent.parent.parent.parent.fullName,
    host = new File(root + "/dist/ae-panel/jsx/host.jsx"),
    comp,
    a,
    b,
    c,
    raw,
    before,
    hadMarks,
    count,
    level,
    originalItems,
    originalQueue;
  function itemIds() {
    var ids = [],
      i;
    for (i = 1; i <= app.project.numItems; i += 1) ids[ids.length] = app.project.item(i).id;
    return ids.join(",");
  }
  function check(condition, label) {
    if (condition) passed += 1;
    else {
      failed += 1;
      lines[lines.length] =
        label +
        (raw ? " | " + String(raw).substr(Math.max(0, String(raw).indexOf('"error":{')), 300) : "");
    }
  }
  function require(condition, label) {
    if (!condition) throw new Error(label);
  }
  // Serialize trusted test data, not executable strings. Never eval a response.
  function encode(value) {
    var out = [],
      i,
      key,
      text = "",
      code,
      hex;
    if (value === null) return "null";
    if (typeof value === "number" || typeof value === "boolean") return String(value);
    if (typeof value === "string") {
      for (i = 0; i < value.length; i += 1) {
        code = value.charCodeAt(i);
        if (code < 32 || code > 126 || code === 34 || code === 92) {
          hex = code.toString(16);
          while (hex.length < 4) hex = "0" + hex;
          text += "\\u" + hex;
        } else text += value.charAt(i);
      }
      return '"' + text + '"';
    }
    if (value instanceof Array) {
      for (i = 0; i < value.length; i += 1) out[out.length] = encode(value[i]);
      return "[" + out.join(",") + "]";
    }
    for (key in value)
      if (Object.prototype.hasOwnProperty.call(value, key))
        out[out.length] = encode(key) + ":" + encode(value[key]);
    return "{" + out.join(",") + "}";
  }
  function copy(value) {
    var out, key, i;
    if (value === null || typeof value !== "object") return value;
    if (value instanceof Array) {
      out = [];
      for (i = 0; i < value.length; i += 1) out[i] = copy(value[i]);
      return out;
    }
    out = {};
    for (key in value)
      if (Object.prototype.hasOwnProperty.call(value, key)) out[key] = copy(value[key]);
    return out;
  }
  function call(method, params) {
    return $.global.AEMotionAgent.execute(
      encode({ schemaVersion: 1, requestId: "native-packs", method: method, params: params })
    );
  }
  function ok(result) {
    return result.indexOf('"status":"ok"') >= 0;
  }
  function revision() {
    var result = call("inspectComp", { compId: comp.id }),
      match = /"revision":"(r1-[A-Za-z0-9_-]+)"/.exec(result);
    require(ok(result) && match, "Native inspect/revision failed: " + result);
    return match[1];
  }
  function packOp(action, layers, params, pack) {
    var targets = [],
      i;
    for (i = 0; i < layers.length; i += 1) targets[targets.length] = { id: layers[i].id };
    return {
      op: "ownerAction",
      action: action,
      targets: targets,
      ref: null,
      name: null,
      params: params,
      pack: pack || copy(CALLS[action])
    };
  }
  function apply(op) {
    return call("applyBatch", {
      batch: {
        schemaVersion: 1,
        taskId: "native_packs",
        summary: "Pack actions test",
        compId: comp.id,
        expectRevision: revision(),
        operations: [op]
      }
    });
  }
  function opacity(layer) {
    return layer.property("ADBE Transform Group").property("ADBE Opacity").value;
  }
  function card(name) {
    var layer = comp.layers.addShape();
    layer.name = name;
    return layer;
  }
  try {
    require(runner && runner.unattended, "Use npm run test:ae:packs.");
    require(/^2[67]\./.test(app.version), "After Effects 2026 or 2027 is required.");
    require(CALLS !== null, "Run through npm run test:ae:packs (pack calls not staged).");
    require(host.exists, "Build first.");
    originalItems = itemIds();
    originalQueue = app.project.renderQueue.numItems;
    hadMarks = typeof $.global["marks"] !== "undefined";
    $.evalFile(host);
    // The panel loads packs at script top level (core hostScript). This runner
    // wraps the test in a function, so load here and publish the pack's global
    // the way a top-level load would, then report it like the load script.
    raw = encode(CALLS["pack.aema-selftest.setOpacity"]);
    check($.global.AEMotionAgent.packLoad(raw) === "load", "packLoad allows the approved pack");
    $.evalFile(new File(CALLS["pack.aema-selftest.setOpacity"].files[0].path));
    $.global.AEMATestPack = AEMATestPack;
    check($.global.AEMotionAgent.packLoaded(raw, null) === "ok", "packLoaded records the pack");
    check($.global.AEMotionAgent.packLoad(raw) === "skip", "a loaded pack is not loaded again");
    raw = encode(CALLS["pack.aema-mdtest.tag"]);
    $.evalFile(new File(CALLS["pack.aema-mdtest.tag"].files[0].path));
    check($.global.AEMotionAgent.packLoaded(raw, actions) === "ok", "Motion Dock tool loaded");
    before = copy(CALLS["pack.aema-selftest.setOpacity"]);
    before.files[0].bytes += 1;
    check(
      $.global.AEMotionAgent.packLoad(encode(before)).indexOf("refused: ") === 0,
      "packLoad refuses changed files"
    );
    raw = "";
    app.beginUndoGroup("AE Motion Agent test fixture");
    try {
      comp = app.project.items.addComp("AE Motion Agent Packs " + nonce, 640, 360, 1, 4, 30);
      comp.comment = owner;
      scratch[scratch.length] = comp;
      a = card("A");
      b = card("B");
      c = card("C");
    } finally {
      app.endUndoGroup();
    }
    comp.openInViewer();
    a.selected = false;
    b.selected = false;
    c.selected = true;

    // Object args, a tool that opens its own undo group, an added layer.
    raw = apply(packOp("pack.aema-selftest.setOpacity", [a, b], { opacity: 30, addShape: true }));
    check(ok(raw), "setOpacity applied");
    check(opacity(a) === 30 && opacity(b) === 30 && opacity(c) === 100, "targets got the opacity");
    check(comp.numLayers === 4, "the pack's added layer exists");
    check(comp.layer(1).comment.indexOf("AEMotionAgent:v1") >= 0, "added layer carries the marker");
    check(
      raw.indexOf('"createdLayerIds":[' + comp.layer(1).id + "]") >= 0,
      "added layer reported created"
    );
    check(raw.indexOf('"controlLayerId":0') >= 0, "pack action reports no control layer");
    check(c.selected && !a.selected && !b.selected, "selection restored after the pack action");
    // One Ctrl+Z reverting the plan stays a manual owner check (never generic Undo).

    // Positional args.
    raw = apply(packOp("pack.aema-selftest.rename", [a, b], { prefix: "P", start: 5 }));
    check(ok(raw) && a.name === "P5" && b.name === "P6", "positional args renamed the targets");

    // A run action runs a whole script file with the targets selected.
    raw = apply(packOp("pack.aema-selftest.runRename", [b, c], {}));
    check(
      ok(raw) &&
        a.name === "P5" &&
        ((b.name === "Ran 1" && c.name === "Ran 2") || (b.name === "Ran 2" && c.name === "Ran 1")),
      "a run action ran the file on the selected targets"
    );
    raw = apply(packOp("pack.aema-selftest.runRename", [], {}));
    check(
      !ok(raw) && raw.indexOf("HOST_EXCEPTION") >= 0 && raw.indexOf("No selection") >= 0,
      "a run file's throw fails the plan with its message"
    );
    check(typeof $.global.comp === "undefined", "a run file defines nothing global");

    // A thrown error fails the plan at its index.
    raw = apply(packOp("pack.aema-selftest.boom", [], {}));
    check(
      !ok(raw) &&
        raw.indexOf("HOST_EXCEPTION") >= 0 &&
        raw.indexOf("boom from pack") >= 0 &&
        raw.indexOf('"operationIndex":0') >= 0,
      "a thrown error fails the plan with the tool's message"
    );

    // Motion Dock custom tool: marks and JSON in scope only during the call.
    raw = apply(packOp("pack.aema-mdtest.tag", [a], {}));
    check(ok(raw), "Motion Dock tool action applied");
    check(
      a.comment.indexOf("AEMotionAgentPack:aema-mdtest {") >= 0,
      "marks.set wrote the pack mark"
    );
    check((typeof $.global["marks"] !== "undefined") === hadMarks, "marks removed after the call");
    raw = apply(packOp("pack.aema-mdtest.refuse", [a], {}));
    check(
      !ok(raw) && raw.indexOf("refused: No selection") >= 0,
      "a {success:false} refusal fails the plan"
    );

    // Refusals before anything loads: wrong fingerprint, changed file.
    before = revision();
    count = comp.numLayers;
    level = opacity(a);
    raw = copy(CALLS["pack.aema-selftest.setOpacity"]);
    raw.fingerprint = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    raw = apply(
      packOp("pack.aema-selftest.setOpacity", [a], { opacity: 10, addShape: false }, raw)
    );
    check(!ok(raw) && raw.indexOf("is not approved") >= 0, "an unapproved fingerprint is refused");
    raw = copy(CALLS["pack.aema-selftest.setOpacity"]);
    raw.files[0].bytes += 1;
    raw = apply(
      packOp("pack.aema-selftest.setOpacity", [a], { opacity: 10, addShape: false }, raw)
    );
    check(
      !ok(raw) && raw.indexOf("changed since it was approved") >= 0,
      "a changed file is refused"
    );
    raw = "";
    check(
      revision() === before && comp.numLayers === count && opacity(a) === level,
      "refusals changed nothing"
    );
  } catch (error) {
    failed += 1;
    lines[lines.length] =
      "Fatal: " +
      (error && error.description ? error.description : String(error)) +
      (error && error.line ? " (line " + error.line + ")" : "") +
      (raw ? " last reply: " + String(raw).substring(0, 600) : "");
  } finally {
    $.global.AEMATestPack = undefined;
    for (var i = scratch.length - 1; i >= 0; i -= 1) {
      try {
        if (scratch[i].comment === owner) {
          app.beginUndoGroup("AE Motion Agent test fixture");
          try {
            scratch[i].remove();
          } finally {
            app.endUndoGroup();
          }
        }
      } catch (ignore) {}
    }
    if (originalItems !== undefined)
      check(
        itemIds() === originalItems && app.project.renderQueue.numItems === originalQueue,
        "cleanup preserved project items and render queue"
      );
  }
  if (runner)
    runner.report(
      failed === 0,
      passed + " passed, " + failed + " failed; AE " + app.version,
      lines
    );
})();
