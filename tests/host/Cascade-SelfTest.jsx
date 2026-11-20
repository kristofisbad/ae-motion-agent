// Native AE suite for Stage 12-3 (cascade.create).
// One owner "ready" authorizes this session; no empty/unsaved-project gate.
// Create and clean only this harness's marked scratch comp, never owner items.
(function () {
  var runner = $.global.AE_SELFTEST,
    passed = 0,
    failed = 0,
    lines = [],
    scratch = [],
    priorHost = $.global.AEMotionAgent,
    CASCADE_LIBRARY = {},
    nonce =
      new Date().getTime().toString(36) + "_" + Math.floor(Math.random() * 2147483647).toString(36),
    owner = "AEMotionAgentTest:v1 cascade=" + nonce,
    root = new File($.fileName).parent.parent.parent.fullName,
    host = new File(root + "/.local/stage-12/jsx/host.jsx"),
    comp,
    l1,
    l2,
    l3,
    raw,
    before,
    originalItems,
    originalQueue,
    i,
    selIds,
    controllers,
    controlMatch,
    rigId,
    rig,
    ctrlLayer,
    delayEffect,
    failRaw;
  function itemIds() {
    var ids = [],
      idx;
    for (idx = 1; idx <= app.project.numItems; idx += 1) ids[ids.length] = app.project.item(idx).id;
    return ids.join(",");
  }
  function check(condition, label) {
    if (condition) passed += 1;
    else {
      failed += 1;
      lines[lines.length] = label;
    }
  }
  function require(condition, label) {
    if (!condition) throw new Error(label);
  }
  function encode(value) {
    var out = [],
      idx,
      key,
      text = "",
      code,
      hex;
    if (value === null) return "null";
    if (typeof value === "number" || typeof value === "boolean") return String(value);
    if (typeof value === "string") {
      for (idx = 0; idx < value.length; idx += 1) {
        code = value.charCodeAt(idx);
        if (code < 32 || code > 126 || code === 34 || code === 92) {
          hex = code.toString(16);
          while (hex.length < 4) hex = "0" + hex;
          text += "\\u" + hex;
        } else text += value.charAt(idx);
      }
      return '"' + text + '"';
    }
    if (value instanceof Array) {
      for (idx = 0; idx < value.length; idx += 1) out[out.length] = encode(value[idx]);
      return "[" + out.join(",") + "]";
    }
    for (key in value)
      if (Object.prototype.hasOwnProperty.call(value, key))
        out[out.length] = encode(key) + ":" + encode(value[key]);
    return "{" + out.join(",") + "}";
  }
  function call(method, params) {
    return $.global.AEMotionAgent.execute(
      encode({ schemaVersion: 1, requestId: "native-cascade-test", method: method, params: params })
    );
  }
  function ok(result) {
    return result.indexOf('"status":"ok"') >= 0;
  }
  function revision(target) {
    var result = call("inspectComp", { compId: target.id }),
      match = /"revision":"([^"]+)"/.exec(result);
    require(match, "Missing comp revision.");
    return match[1];
  }
  function selectedLayerIds(target) {
    var ids = [],
      idx;
    for (idx = 0; idx < target.selectedLayers.length; idx += 1)
      ids[ids.length] = target.selectedLayers[idx].id;
    return ids.join(",");
  }
  function addRectShape(target, name, xPos) {
    // Adding a property invalidates earlier references in the same group, so
    // set each value before the next addProperty.
    var layer = target.layers.addShape(),
      contents;
    layer.name = name;
    layer.property("ADBE Root Vectors Group").addProperty("ADBE Vector Group");
    contents = layer.property("ADBE Root Vectors Group").property(1).property("ADBE Vectors Group");
    contents
      .addProperty("ADBE Vector Shape - Rect")
      .property("ADBE Vector Rect Size")
      .setValue([120, 120]);
    contents = layer.property("ADBE Root Vectors Group").property(1).property("ADBE Vectors Group");
    contents
      .addProperty("ADBE Vector Graphic - Fill")
      .property("ADBE Vector Fill Color")
      .setValue([0.3, 0.7, 0.9, 1]);
    layer.property("ADBE Transform Group").property("ADBE Position").setValue([xPos, 540]);
    return layer;
  }
  try {
    require(app && app.project, "Open a project before running Cascade-SelfTest.");
    require(host.exists, "Missing .local/stage-12/jsx/host.jsx.");
    $.evalFile(host);
    $.evalFile(new File(root + "/apps/ae-panel/jsx/owner-actions/Cascade.jsx"));
    originalItems = itemIds();
    originalQueue = app.project.renderQueue.numItems;
    comp = app.project.items.addComp("AE Motion Agent Cascade " + nonce, 1920, 1080, 1, 5, 30);
    comp.comment = owner;
    scratch[scratch.length] = comp;

    l1 = addRectShape(comp, "Leader", 400);
    l1.property("ADBE Transform Group").property("ADBE Position").setValueAtTime(0, [400, 540]);
    l1.property("ADBE Transform Group").property("ADBE Position").setValueAtTime(1, [400, 340]);
    l2 = addRectShape(comp, "Follower 1", 700);
    l3 = addRectShape(comp, "Follower 2", 1000);
    comp.openInViewer();
    l1.selected = false;
    l2.selected = true;
    l3.selected = false;
    selIds = selectedLayerIds(comp);

    before = revision(comp);
    raw = call("applyBatch", {
      batch: {
        schemaVersion: 1,
        taskId: "cascade_create_1",
        summary: "Create cascade rig",
        compId: comp.id,
        expectRevision: before,
        operations: [
          {
            op: "ownerAction",
            action: "cascade.create",
            targets: [{ id: l1.id }, { id: l2.id }, { id: l3.id }],
            ref: "cascadeCtrl",
            name: "Hero Cascade",
            params: {
              order: "left",
              loop: "wave",
              delayFrames: 6
            }
          },
          {
            op: "setProperty",
            layer: { ref: "cascadeCtrl" },
            path: ["ADBE Transform Group", "ADBE Opacity"],
            value: 85
          }
        ]
      }
    });
    check(ok(raw), "cascade.create + setProperty batch succeeded: " + raw);
    check(comp.numLayers === 4, "comp has 3 member layers + 1 controller layer");
    check(selectedLayerIds(comp) === selIds, "selection restored after cascade.create");

    // The action reports its control layer; the tool's own lookup must find
    // exactly that controller for the rig ID it wrote.
    controlMatch = /"controlLayerId":(\d+)/.exec(raw);
    ctrlLayer = controlMatch ? app.project.layerByID(Number(controlMatch[1])) : null;
    rigId = ctrlLayer ? CASCADE_LIBRARY.layerRigId(ctrlLayer) : null;
    controllers = rigId ? CASCADE_LIBRARY.findControllers(comp, rigId) : [];
    check(
      controllers.length === 1 && controllers[0].id === ctrlLayer.id,
      "standalone Cascade.findControllers recognises rig"
    );
    if (controllers.length === 1) {
      rig = CASCADE_LIBRARY.validateRig(comp, rigId, true);
      check(Boolean(rig), "standalone Cascade.validateRig recognises healthy rig");
      check(rig && rig.members.length === 3, "member count matches 3");
      check(ctrlLayer.name === "Hero Cascade", "controller name applied");
      check(
        ctrlLayer.comment.indexOf("AEMotionAgent:v1") >= 0,
        "controller carries AEMotionAgent:v1"
      );
      delayEffect = ctrlLayer.property("ADBE Effect Parade").property("Delay");
      check(
        delayEffect && Math.abs(delayEffect.property(1).value - 6) < 0.01,
        "delayFrames applied to Delay slider"
      );
      check(
        Math.abs(ctrlLayer.property("ADBE Transform Group").property("ADBE Opacity").value - 85) <
          0.01,
        "follow-up setProperty updated controller opacity"
      );
    }

    // Forced failure: __CASCADE_TEST_FAIL__ fails mid-create and leaves comp unchanged.
    before = revision(comp);
    $.global.__CASCADE_TEST_FAIL__ = "Create Cascade";
    try {
      failRaw = call("applyBatch", {
        batch: {
          schemaVersion: 1,
          taskId: "cascade_create_fail",
          summary: "Forced Cascade failure",
          compId: comp.id,
          expectRevision: before,
          operations: [
            {
              op: "ownerAction",
              action: "cascade.create",
              targets: [{ id: l1.id }, { id: l2.id }, { id: l3.id }],
              ref: null,
              name: null,
              params: {
                order: "left",
                loop: "off",
                delayFrames: 4
              }
            }
          ]
        }
      });
    } finally {
      $.global.__CASCADE_TEST_FAIL__ = undefined;
    }
    check(!ok(failRaw), "forced failure refused");
    check(failRaw.indexOf('"operationIndex":0') >= 0, "forced failure reports operationIndex 0");
    check(comp.numLayers === 4, "forced failure leaves no partial controller layer");
    check(selectedLayerIds(comp) === selIds, "selection restored after forced failure");
  } catch (fatal) {
    failed += 1;
    lines[lines.length] =
      "Fatal: " +
      (fatal && fatal.description ? fatal.description : String(fatal)) +
      (fatal && fatal.line ? " (line " + fatal.line + ")" : "") +
      (raw ? " last reply: " + String(raw).substring(0, 600) : "");
  } finally {
    $.global.__CASCADE_TEST_FAIL__ = undefined;
    $.global.AEMotionAgent = priorHost;
    for (i = scratch.length - 1; i >= 0; i -= 1) {
      try {
        if (scratch[i] && scratch[i].comment === owner) scratch[i].remove();
      } catch (ignore) {}
    }
    if (originalItems !== undefined)
      check(itemIds() === originalItems, "cleanup preserved project items");
    if (originalQueue !== undefined)
      check(app.project.renderQueue.numItems === originalQueue, "cleanup preserved render queue");
  }
  if (runner)
    runner.report(
      failed === 0,
      passed + " passed, " + failed + " failed; AE " + app.version,
      lines
    );
})();
