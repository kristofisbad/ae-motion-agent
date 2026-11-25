// Trusted Node-compiled placeComp DATA plus native checks; no AI code.
// Covers: placeComp with defaults and with name/position/startFrame/above,
// follow-up op by ref, refusals of self, 2-level nested cycle, non-comp id and
// unknown id, source comp unchanged, one undo group, selection restored, and
// exact cleanup tracked by item ID set.
(function () {
  var runner = $.global.AE_SELFTEST,
    fixtures = /* @PLACE_COMP_PLANS@ */ [],
    priorHost = $.global.AEMotionAgent,
    root = new File($.fileName).parent.parent.parent.fullName,
    nonce =
      new Date().getTime().toString(36) + "_" + Math.floor(Math.random() * 2147483647).toString(36),
    owner = "AEMotionAgentTest:v1 placeComp=" + nonce,
    originalIds = "",
    originalItemSet = {},
    createdItemSet = {},
    originalQueue = 0,
    passed = 0,
    failed = 0,
    lines = [],
    origBeginUndo = app.beginUndoGroup,
    origEndUndo = app.endUndoGroup,
    undoHooked = false,
    undoBegins = 0,
    undoEnds = 0,
    sourceComp = null,
    targetComp = null,
    midComp = null,
    outerComp = null,
    nonCompFolder = null,
    srcShape,
    srcShapeId = 0,
    sentinel,
    anchorLayer,
    raw,
    batch,
    defId,
    optId,
    defLayer,
    optLayer,
    defPos,
    optPos,
    i,
    item;
  function own(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }
  function require(ok, label) {
    if (!ok) throw new Error(label);
  }
  function check(ok, label) {
    if (ok) passed += 1;
    else {
      failed += 1;
      lines[lines.length] = label;
    }
  }
  function near(actual, expected) {
    return typeof actual === "number" && isFinite(actual) && Math.abs(actual - expected) <= 0.05;
  }
  function ids() {
    var values = [],
      idx;
    for (idx = 1; idx <= app.project.numItems; idx += 1)
      values[values.length] = app.project.item(idx).id;
    return values.join(",");
  }
  function encode(value) {
    var values = [],
      text = "",
      idx,
      code,
      hex,
      key;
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
      for (idx = 0; idx < value.length; idx += 1) values[values.length] = encode(value[idx]);
      return "[" + values.join(",") + "]";
    }
    for (key in value)
      if (own(value, key)) values[values.length] = encode(key) + ":" + encode(value[key]);
    return "{" + values.join(",") + "}";
  }
  function call(method, params) {
    return $.global.AEMotionAgent.execute(
      encode({ schemaVersion: 1, requestId: "place_comp_native", method: method, params: params })
    );
  }
  function readString(json, key) {
    var match = new RegExp('"' + key + '":"([^"]*)"').exec(json);
    return match ? match[1] : "";
  }
  function readRef(json, refName) {
    var match = new RegExp('"' + refName + '":(\\d+)').exec(json);
    return match ? parseInt(match[1], 10) : 0;
  }
  function cloneValue(value) {
    var out, idx, key;
    if (value === null || typeof value !== "object") return value;
    if (value instanceof Array) {
      out = [];
      for (idx = 0; idx < value.length; idx += 1) out[idx] = cloneValue(value[idx]);
      return out;
    }
    out = {};
    for (key in value) if (own(value, key)) out[key] = cloneValue(value[key]);
    return out;
  }
  function findFixture(name) {
    var idx;
    for (idx = 0; idx < fixtures.length; idx += 1)
      if (fixtures[idx].name === name) return cloneValue(fixtures[idx].batch);
    throw new Error("Missing fixture " + name);
  }
  function addRectShape(target, name, size) {
    var layer = target.layers.addShape(),
      rootGroup = layer.property("ADBE Root Vectors Group"),
      group = rootGroup.addProperty("ADBE Vector Group"),
      contents = group.property("ADBE Vectors Group"),
      rect,
      fill;
    layer.name = name;
    rect = contents.addProperty("ADBE Vector Shape - Rect");
    rect.property("ADBE Vector Rect Size").setValue(size);
    contents = group.property("ADBE Vectors Group");
    fill = contents.addProperty("ADBE Vector Graphic - Fill");
    fill.property("ADBE Vector Fill Color").setValue([0.2, 0.5, 0.9]);
    return layer;
  }
  function selectOnly(target, layer) {
    var idx;
    for (idx = 1; idx <= target.numLayers; idx += 1)
      target.layer(idx).selected = target.layer(idx).id === layer.id;
  }
  function selectedIds(target) {
    var out = [],
      idx;
    for (idx = 0; idx < target.selectedLayers.length; idx += 1)
      out[out.length] = target.selectedLayers[idx].id;
    return out.join(",");
  }
  function revision(target) {
    var out = call("inspectComp", { compId: target.id }),
      rev = readString(out, "revision");
    require(readString(out, "status") === "ok" && rev.length > 0, "Native inspect failed: " + out);
    return rev;
  }
  function trackCreated(itemObj) {
    if (itemObj && !own(originalItemSet, "$" + itemObj.id)) createdItemSet["$" + itemObj.id] = true;
    return itemObj;
  }
  try {
    require(app.project, "An open AE project is required.");
    require(parseInt(app.version, 10) >= 26 &&
      parseInt(app.version, 10) <= 27, "AE 2026 or 2027 is required.");
    originalIds = ids();
    for (i = 1; i <= app.project.numItems; i += 1)
      originalItemSet["$" + app.project.item(i).id] = true;
    originalQueue = app.project.renderQueue.numItems;
    app.beginSuppressDialogs();
    $.evalFile(root + "/dist/ae-panel/jsx/host.jsx");
    require($.global.AEMotionAgent, "Host failed to initialize.");

    app.beginUndoGroup("AE Motion Agent PlaceComp Setup");
    try {
      sourceComp = trackCreated(
        app.project.items.addComp("AEMotionAgent_PC_Src_" + nonce, 640, 480, 1, 3, 30)
      );
      sourceComp.comment = owner;
      srcShape = addRectShape(sourceComp, "SrcRect", [200, 120]);
      srcShapeId = srcShape.id;

      targetComp = trackCreated(
        app.project.items.addComp("AEMotionAgent_PC_Dst_" + nonce, 1920, 1080, 1, 4, 30)
      );
      targetComp.comment = owner;
      anchorLayer = addRectShape(targetComp, "AnchorShape", [160, 160]);
      sentinel = addRectShape(targetComp, "Sentinel", [80, 80]);

      // Two-level cycle setup: outerComp -> midComp -> targetComp
      midComp = trackCreated(
        app.project.items.addComp("AEMotionAgent_PC_Mid_" + nonce, 1920, 1080, 1, 4, 30)
      );
      midComp.comment = owner;
      midComp.layers.add(targetComp);

      outerComp = trackCreated(
        app.project.items.addComp("AEMotionAgent_PC_Out_" + nonce, 1920, 1080, 1, 4, 30)
      );
      outerComp.comment = owner;
      outerComp.layers.add(midComp);

      nonCompFolder = trackCreated(app.project.items.addFolder("AEMotionAgent_PC_F_" + nonce));
    } finally {
      app.endUndoGroup();
    }

    // Hook undo group counters only if AE honours replacing app.beginUndoGroup.
    try {
      app.beginUndoGroup = function (name) {
        undoBegins += 1;
        return origBeginUndo.call(app, name);
      };
      app.endUndoGroup = function () {
        undoEnds += 1;
        return origEndUndo.call(app);
      };
      undoHooked = app.beginUndoGroup !== origBeginUndo;
    } catch (hookErr) {
      undoHooked = false;
    }

    // 1. placeComp with defaults + with position/startFrame/above + follow-up op by ref.
    selectOnly(targetComp, sentinel);
    batch = findFixture("placeDefaultsAndOptions");
    batch.compId = targetComp.id;
    batch.expectRevision = revision(targetComp);
    batch.operations[0].comp = sourceComp.id;
    batch.operations[1].comp = sourceComp.id;
    batch.operations[1].above = { id: anchorLayer.id };
    undoBegins = 0;
    undoEnds = 0;
    raw = call("applyBatch", { batch: batch });
    check(readString(raw, "status") === "ok", "placeComp plan ok: " + raw);
    check(raw.indexOf('"createdItemIds":[]') >= 0, "placeComp creates no project items");
    if (undoHooked) check(undoBegins === 1 && undoEnds === 1, "one undo group for placeComp plan");
    check(selectedIds(targetComp) === String(sentinel.id), "selection restored after placeComp");

    defId = readRef(raw, "def");
    optId = readRef(raw, "opt");
    check(defId > 0 && optId > 0 && defId !== optId, "distinct layer ids returned in createdRefs");
    defLayer = app.project.layerByID(defId);
    optLayer = app.project.layerByID(optId);
    check(!!defLayer && !!optLayer, "placed comp layers resolve by native id");
    if (defLayer) {
      defPos = defLayer.property("ADBE Transform Group").property("ADBE Position").value;
      check(defLayer.name === sourceComp.name, "default name matches source comp name");
      check(defLayer.source && defLayer.source.id === sourceComp.id, "def layer source matches");
      check(defLayer.index === 1, "default placement at top of stack");
      check(near(defPos[0], 960) && near(defPos[1], 540), "default position at target comp centre");
      check(near(defLayer.startTime, 0), "default startFrame is 0");
      check(
        near(defLayer.property("ADBE Transform Group").property("ADBE Opacity").value, 75),
        "follow-up setProperty by ref applied"
      );
      check(
        (defLayer.comment || "").indexOf("AEMotionAgent:v1") >= 0,
        "def layer has ownership marker"
      );
    }
    if (optLayer) {
      optPos = optLayer.property("ADBE Transform Group").property("ADBE Position").value;
      check(optLayer.name === "Custom Screen", "explicit name applied");
      check(optLayer.source && optLayer.source.id === sourceComp.id, "opt layer source matches");
      check(optLayer.index === anchorLayer.index - 1, "above places layer directly above target");
      check(near(optPos[0], 400) && near(optPos[1], 300), "explicit position applied");
      check(near(optLayer.startTime, 15 / 30), "explicit startFrame applied");
      check(
        (optLayer.comment || "").indexOf("AEMotionAgent:v1") >= 0,
        "opt layer has ownership marker"
      );
    }
    check(
      sourceComp.numLayers === 1 &&
        sourceComp.comment === owner &&
        sourceComp.layer(1).id === srcShapeId,
      "source comp unchanged"
    );

    // 2. Refusal: self
    batch = findFixture("placeSingle");
    batch.compId = targetComp.id;
    batch.expectRevision = revision(targetComp);
    batch.operations[0].comp = targetComp.id;
    raw = call("applyBatch", { batch: batch });
    check(readString(raw, "code") === "UNSUPPORTED", "self placeComp refused UNSUPPORTED: " + raw);

    // 3. Refusal: comp containing target (nested two levels)
    batch = findFixture("placeSingle");
    batch.compId = targetComp.id;
    batch.expectRevision = revision(targetComp);
    batch.operations[0].comp = outerComp.id;
    raw = call("applyBatch", { batch: batch });
    check(
      readString(raw, "code") === "UNSUPPORTED",
      "nested cycle placeComp refused UNSUPPORTED: " + raw
    );

    // 4. Refusal: non-comp item id
    batch = findFixture("placeSingle");
    batch.compId = targetComp.id;
    batch.expectRevision = revision(targetComp);
    batch.operations[0].comp = nonCompFolder.id;
    raw = call("applyBatch", { batch: batch });
    check(readString(raw, "code") === "INVALID_VALUE", "non-comp id refused INVALID_VALUE: " + raw);

    // 5. Refusal: unknown id
    batch = findFixture("placeSingle");
    batch.compId = targetComp.id;
    batch.expectRevision = revision(targetComp);
    batch.operations[0].comp = 99999999;
    raw = call("applyBatch", { batch: batch });
    check(
      readString(raw, "code") === "COMP_NOT_FOUND",
      "unknown comp id refused COMP_NOT_FOUND: " + raw
    );
  } catch (error) {
    failed += 1;
    lines[lines.length] = "Exception: " + String(error);
  } finally {
    try {
      if (undoHooked) {
        app.beginUndoGroup = origBeginUndo;
        app.endUndoGroup = origEndUndo;
      }
    } catch (restoreErr) {}
    try {
      app.beginUndoGroup("AE Motion Agent PlaceComp Cleanup");
      try {
        // Remove tracked scratch comps first (outer -> mid -> target -> source), then folders by exact ID set.
        if (outerComp && own(createdItemSet, "$" + outerComp.id)) outerComp.remove();
        if (midComp && own(createdItemSet, "$" + midComp.id)) midComp.remove();
        if (targetComp && own(createdItemSet, "$" + targetComp.id)) targetComp.remove();
        if (sourceComp && own(createdItemSet, "$" + sourceComp.id)) sourceComp.remove();
        for (i = app.project.numItems; i >= 1; i -= 1) {
          item = app.project.item(i);
          if (item && !own(originalItemSet, "$" + item.id) && own(createdItemSet, "$" + item.id))
            item.remove();
        }
      } finally {
        app.endUndoGroup();
      }
    } catch (cleanupErr) {
      failed += 1;
      lines[lines.length] = "Cleanup failed: " + String(cleanupErr);
    }
    try {
      app.endSuppressDialogs(false);
    } catch (dialogErr) {}
    $.global.AEMotionAgent = priorHost;
    check(ids() === originalIds, "exact project item IDs restored after cleanup");
    check(app.project.renderQueue.numItems === originalQueue, "render queue count unchanged");
    runner.report(
      failed === 0 && passed > 0,
      passed + " passed, " + failed + " failed; AE " + app.version,
      lines
    );
  }
})();
