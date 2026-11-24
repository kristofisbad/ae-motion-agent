// Native checks for ae_render_frame previews; no AI code and no compiled fixtures.
// Covers: one host renderFrame call per frame on two scratch comps (complete PNG files,
// IEND tail), renderPreview on a keyed Position (with spatial tangents and bezier eases),
// a keyed effect parameter and a static Opacity: the copy carries the overrides (keys
// dropped, static values), the ORIGINAL comp's full property tree (keys, times, values,
// interpolation, temporal eases, spatial tangents, effect params) is identical before and
// after, removePreview deletes only the marked copy, the project item list and project
// selection and the layer selection are restored, a stale preview comp is swept by the next
// preview, a foreign comp is refused by removePreview, and each call is one undo group.
// The time budget, compIds grouping and AE_BUSY answers live in the MCP server and bridge
// (fake-AE and bridge unit tests); ExtendScript cannot show them.
(function () {
  var runner = $.global.AE_SELFTEST,
    priorHost = $.global.AEMotionAgent,
    root = new File($.fileName).parent.parent.parent.fullName,
    nonce =
      new Date().getTime().toString(36) + "_" + Math.floor(Math.random() * 2147483647).toString(36),
    owner = "AEMotionAgentTest:v1 renderPreview=" + nonce,
    scratch = [],
    originalIds,
    selectionBefore,
    originalQueue,
    origBeginUndo = app.beginUndoGroup,
    origEndUndo = app.endUndoGroup,
    undoBegins = 0,
    undoEnds = 0,
    undoHooked = false,
    passed = 0,
    failed = 0,
    lines = [],
    i,
    compA,
    compB,
    sentinelA,
    subject,
    before,
    out,
    data,
    copy,
    copyLayer,
    stale,
    requestCounter = 0;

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
  function ids() {
    var values = [],
      idx;
    for (idx = 1; idx <= app.project.numItems; idx += 1)
      values[values.length] = app.project.item(idx).id;
    return values.join(",");
  }
  function selectedItemIds() {
    var values = [],
      idx;
    for (idx = 0; idx < app.project.selection.length; idx += 1)
      values[values.length] = app.project.selection[idx].id;
    values.sort();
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
      if (Object.prototype.hasOwnProperty.call(value, key))
        values[values.length] = encode(key) + ":" + encode(value[key]);
    return "{" + values.join(",") + "}";
  }
  function call(method, params) {
    requestCounter += 1;
    return $.global.AEMotionAgent.execute(
      encode({
        schemaVersion: 1,
        requestId: "preview_native_" + requestCounter,
        method: method,
        params: params
      })
    );
  }
  function field(text, name) {
    var match = new RegExp('"' + name + '":(-?[0-9]+)').exec(text);
    return match ? parseInt(match[1], 10) : -1;
  }
  function filePath(text, index) {
    var match = /"path":"([^"]+)"/g,
      found = null,
      n;
    for (n = 0; n <= index; n += 1) found = match.exec(text);
    return found ? found[1].replace(/\\\\/g, "\\").replace(/\\\//g, "/") : "";
  }
  // AE returns before the PNG is complete (D4): wait for the IEND tail.
  function completePng(path) {
    var file,
      waited = 0,
      tail;
    while (waited < 20000) {
      file = new File(path);
      if (file.exists && file.length > 100) {
        file.encoding = "BINARY";
        if (file.open("r")) {
          file.seek(file.length - 8, 0);
          tail = file.read(4);
          file.close();
          if (tail === "IEND") return true;
        }
      }
      $.sleep(100);
      waited += 100;
    }
    return false;
  }
  function easeText(eases) {
    var parts = [],
      d;
    for (d = 0; d < eases.length; d += 1)
      parts[parts.length] = eases[d].speed + "/" + eases[d].influence;
    return parts.join(",");
  }
  function propText(property) {
    var parts = [property.matchName, property.numKeys, String(property.value)],
      k;
    for (k = 1; k <= property.numKeys; k += 1) {
      parts[parts.length] = property.keyTime(k) + "=" + String(property.keyValue(k));
      parts[parts.length] =
        property.keyInInterpolationType(k) + ":" + property.keyOutInterpolationType(k);
      try {
        parts[parts.length] =
          easeText(property.keyInTemporalEase(k)) + "|" + easeText(property.keyOutTemporalEase(k));
      } catch (easeError) {}
      if (property.isSpatial)
        parts[parts.length] =
          String(property.keyInSpatialTangent(k)) + "|" + String(property.keyOutSpatialTangent(k));
    }
    return parts.join(";");
  }
  function groupText(group) {
    var parts = [],
      k,
      member;
    for (k = 1; k <= group.numProperties; k += 1) {
      member = group.property(k);
      if (member.propertyType === PropertyType.PROPERTY) parts[parts.length] = propText(member);
      else parts[parts.length] = member.matchName + "{" + groupText(member) + "}";
    }
    return parts.join("\n");
  }
  // Full property tree of every layer: transforms, effects and their parameters.
  function treeText(comp) {
    var parts = [comp.name, comp.numLayers],
      k,
      layer;
    for (k = 1; k <= comp.numLayers; k += 1) {
      layer = comp.layer(k);
      parts[parts.length] = layer.name + "#" + layer.id + ":" + layer.locked + ":" + layer.enabled;
      parts[parts.length] = groupText(layer.property("ADBE Transform Group"));
      parts[parts.length] = groupText(layer.property("ADBE Effect Parade"));
    }
    return parts.join("\n");
  }
  function itemById(id) {
    var idx;
    for (idx = 1; idx <= app.project.numItems; idx += 1)
      if (app.project.item(idx).id === id) return app.project.item(idx);
    return null;
  }
  function previewCount() {
    var count = 0,
      idx;
    for (idx = 1; idx <= app.project.numItems; idx += 1)
      if (app.project.item(idx).comment === "AEMotionAgent:preview:v1") count += 1;
    return count;
  }
  function makeEases(dims, speed, influence) {
    var list = [],
      d;
    for (d = 0; d < dims; d += 1) list[list.length] = new KeyframeEase(speed, influence);
    return list;
  }
  function resetSelection() {
    var k;
    for (k = 1; k <= compA.numLayers; k += 1) compA.layer(k).selected = false;
    sentinelA.selected = true;
  }
  function countedUndo() {
    app.beginUndoGroup = function (name) {
      undoBegins += 1;
      return origBeginUndo.call(app, name);
    };
    app.endUndoGroup = function () {
      undoEnds += 1;
      return origEndUndo.call(app);
    };
    // Native AE may ignore assignments to app methods; count only when hooked.
    undoHooked = app.beginUndoGroup !== origBeginUndo;
  }

  try {
    require(app.project, "An open AE project is required.");
    require(parseInt(app.version, 10) >= 26 &&
      parseInt(app.version, 10) <= 27, "AE 2026 or 2027 is required.");
    originalIds = ids();
    originalQueue = app.project.renderQueue.numItems;
    app.beginSuppressDialogs();
    $.evalFile(root + "/dist/ae-panel/jsx/host.jsx");
    require($.global.AEMotionAgent, "Host failed to initialize.");

    compA = app.project.items.addComp("AEMotionAgent_PreviewA_" + nonce, 640, 360, 1, 3, 30);
    compA.comment = owner;
    scratch[scratch.length] = compA;
    compB = app.project.items.addComp("AEMotionAgent_PreviewB_" + nonce, 320, 180, 1, 2, 24);
    compB.comment = owner;
    scratch[scratch.length] = compB;
    sentinelA = compA.layers.addShape();
    sentinelA.name = "Sentinel";
    subject = compA.layers.addShape();
    subject.name = "Subject";
    // Keyed Position with spatial tangents and bezier temporal eases, keyed effect
    // parameter, static Opacity.
    (function () {
      var transform = subject.property("ADBE Transform Group"),
        position = transform.property("ADBE Position"),
        blur = subject.property("ADBE Effect Parade").addProperty("ADBE Gaussian Blur 2"),
        param = blur.property("ADBE Gaussian Blur 2-0001");
      position.setValueAtTime(0, [100, 100]);
      position.setValueAtTime(1, [500, 250]);
      position.setInterpolationTypeAtKey(
        1,
        KeyframeInterpolationType.BEZIER,
        KeyframeInterpolationType.BEZIER
      );
      position.setInterpolationTypeAtKey(
        2,
        KeyframeInterpolationType.BEZIER,
        KeyframeInterpolationType.BEZIER
      );
      position.setTemporalEaseAtKey(1, makeEases(1, 0, 33), makeEases(1, 0, 70));
      position.setTemporalEaseAtKey(2, makeEases(1, 0, 20), makeEases(1, 0, 33));
      position.setSpatialTangentsAtKey(1, [0, 0, 0], [60, -40, 0]);
      position.setSpatialTangentsAtKey(2, [-30, 20, 0], [0, 0, 0]);
      param.setValueAtTime(0, 5);
      param.setValueAtTime(1, 40);
      transform.property("ADBE Opacity").setValue(80);
    })();
    resetSelection();

    // 1. One host renderFrame call per frame, on two comps: complete PNG per call.
    for (i = 0; i < 3; i += 1) {
      out = call("renderFrame", { compId: compA.id, frames: [i * 10] });
      check(out.indexOf('"status":"ok"') >= 0, "renderFrame A frame " + i * 10 + " ok: " + out);
      check(completePng(filePath(out, 0)), "PNG A frame " + i * 10 + " is complete");
    }
    out = call("renderFrame", { compId: compB.id, frames: [0] });
    check(out.indexOf('"status":"ok"') >= 0, "renderFrame B ok: " + out);
    check(completePng(filePath(out, 0)), "PNG B is complete");

    // 2. Preview with overrides: the original tree is untouched, the copy carries them.
    before = treeText(compA);
    selectionBefore = selectedItemIds();
    countedUndo();
    out = call("renderPreview", {
      compId: compA.id,
      frames: [0, 15],
      overrides: [
        {
          layer: subject.id,
          property: ["ADBE Transform Group", "ADBE Position"],
          value: [320, 180]
        },
        { layer: subject.id, property: ["ADBE Transform Group", "ADBE Opacity"], value: 25 },
        {
          layer: subject.id,
          property: ["ADBE Effect Parade", "1", "ADBE Gaussian Blur 2-0001"],
          value: 12
        }
      ]
    });
    check(out.indexOf('"status":"ok"') >= 0, "renderPreview ok: " + out);
    check(!undoHooked || (undoBegins === 1 && undoEnds === 1), "renderPreview is one undo group");
    data = field(out, "previewCompId");
    copy = itemById(data);
    check(copy !== null && copy instanceof CompItem, "the preview copy exists");
    check(completePng(filePath(out, 0)) && completePng(filePath(out, 1)), "preview PNGs complete");
    check(treeText(compA) === before, "original property tree identical after the render");
    check(previewCount() === 1, "exactly one preview copy exists");
    if (copy !== null) {
      copyLayer = copy.layer(subject.index);
      check(copyLayer.name === "Subject", "copy layer matches by index");
      check(
        copyLayer.property("ADBE Transform Group").property("ADBE Position").numKeys === 0,
        "copy Position keys dropped"
      );
      check(
        String(copyLayer.property("ADBE Transform Group").property("ADBE Position").value) ===
          "320,180,0" ||
          String(copyLayer.property("ADBE Transform Group").property("ADBE Position").value) ===
            "320,180",
        "copy Position holds the override"
      );
      check(
        copyLayer.property("ADBE Transform Group").property("ADBE Opacity").value === 25,
        "copy Opacity override"
      );
      check(
        copyLayer.property("ADBE Effect Parade").property(1).property("ADBE Gaussian Blur 2-0001")
          .numKeys === 0 &&
          copyLayer.property("ADBE Effect Parade").property(1).property("ADBE Gaussian Blur 2-0001")
            .value === 12,
        "copy effect parameter: keys dropped, static override"
      );
    }
    undoBegins = 0;
    undoEnds = 0;
    out = call("removePreview", { compId: data });
    check(out.indexOf('"status":"ok"') >= 0, "removePreview ok: " + out);
    check(!undoHooked || (undoBegins === 1 && undoEnds === 1), "removePreview is one undo group");
    check(previewCount() === 0 && itemById(data) === null, "the preview copy is gone");
    check(itemById(compA.id) !== null && itemById(compB.id) !== null, "scratch comps remain");
    check(selectedItemIds() === selectionBefore, "project item selection restored");
    check(treeText(compA) === before, "original property tree identical after removal");
    check(
      compA.selectedLayers.length === 1 && compA.selectedLayers[0].id === sentinelA.id,
      "layer selection restored"
    );

    // 3. A stale preview is swept by the next preview; a foreign comp is never removed.
    out = call("renderPreview", {
      compId: compA.id,
      frames: [0],
      overrides: [
        { layer: subject.id, property: ["ADBE Transform Group", "ADBE Opacity"], value: 10 }
      ]
    });
    check(out.indexOf('"status":"ok"') >= 0, "second preview ok: " + out);
    stale = field(out, "previewCompId");
    out = call("renderPreview", {
      compId: compA.id,
      frames: [0],
      overrides: [
        { layer: subject.id, property: ["ADBE Transform Group", "ADBE Opacity"], value: 20 }
      ]
    });
    check(out.indexOf('"status":"ok"') >= 0, "third preview ok: " + out);
    check(itemById(stale) === null && previewCount() === 1, "the stale preview copy was swept");
    check(completePng(filePath(out, 0)), "third preview PNG complete");
    call("removePreview", { compId: field(out, "previewCompId") });
    check(previewCount() === 0, "no preview copy left");
    out = call("removePreview", { compId: compB.id });
    check(
      out.indexOf('"code":"INVALID_VALUE"') >= 0 && itemById(compB.id) !== null,
      "a foreign comp is refused and kept"
    );
    out = call("renderPreview", {
      compId: compA.id,
      frames: [0],
      overrides: [
        { layer: 99999999, property: ["ADBE Transform Group", "ADBE Opacity"], value: 10 }
      ]
    });
    check(
      out.indexOf('"code":"LAYER_NOT_FOUND"') >= 0 && previewCount() === 0,
      "a missing layer fails before any copy exists"
    );
    check(treeText(compA) === before, "original tree identical at the end");
  } catch (err) {
    failed += 1;
    lines[lines.length] = "Exception: " + (err && err.description ? err.description : String(err));
  } finally {
    app.beginUndoGroup = origBeginUndo;
    app.endUndoGroup = origEndUndo;
    $.global.AEMotionAgent = priorHost;
    try {
      while (previewCount() > 0)
        for (i = 1; i <= app.project.numItems; i += 1)
          if (app.project.item(i).comment === "AEMotionAgent:preview:v1") {
            app.project.item(i).remove();
            break;
          }
    } catch (previewErr) {
      failed += 1;
      lines[lines.length] = "Preview cleanup failed: " + String(previewErr);
    }
    for (i = scratch.length - 1; i >= 0; i -= 1) {
      try {
        if (scratch[i] && scratch[i].comment === owner) scratch[i].remove();
      } catch (cleanErr) {
        failed += 1;
        lines[lines.length] = "Cleanup failed: " + String(cleanErr);
      }
    }
    try {
      app.endSuppressDialogs(false);
    } catch (dialogErr) {}
    if (originalIds !== undefined) {
      check(ids() === originalIds, "Project items restored (" + originalIds + " -> " + ids() + ")");
      check(app.project.renderQueue.numItems === originalQueue, "Render queue unchanged");
    }
    if (runner)
      runner.report(
        failed === 0 && passed > 0,
        passed + " passed, " + failed + " failed; AE " + app.version,
        lines
      );
  }
})();
