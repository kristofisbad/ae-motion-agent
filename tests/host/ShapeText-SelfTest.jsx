// Trusted Node-compiled Stage 14-1 shape and text DATA plus existing-ID checks; no AI code.
(function () {
  var runner = $.global.AE_SELFTEST,
    fixtures = /* @SHAPE_TEXT_PLANS@ */ [],
    priorHost = $.global.AEMotionAgent,
    root = new File($.fileName).parent.parent.parent.fullName,
    nonce =
      new Date().getTime().toString(36) + "_" + Math.floor(Math.random() * 2147483647).toString(36),
    owner = "AEMotionAgentTest:v1 shape-text=" + nonce,
    S = {
      root: "ADBE Root Vectors Group",
      group: "ADBE Vector Group",
      contents: "ADBE Vectors Group",
      rect: "ADBE Vector Shape - Rect",
      rectRoundness: "ADBE Vector Rect Roundness",
      fill: "ADBE Vector Graphic - Fill",
      fillColor: "ADBE Vector Fill Color",
      stroke: "ADBE Vector Graphic - Stroke",
      strokeColor: "ADBE Vector Stroke Color",
      trimPaths: "ADBE Vector Filter - Trim",
      trimPathsStart: "ADBE Vector Trim Start",
      trimPathsEnd: "ADBE Vector Trim End",
      trimPathsOffset: "ADBE Vector Trim Offset"
    },
    scratch = [],
    settings = {},
    originalIds,
    originalQueue,
    passed = 0,
    failed = 0,
    lines = [],
    i,
    comp,
    sentinel,
    existingShape,
    batch,
    raw,
    refs,
    titleLayer,
    boxLayer,
    doc,
    contents,
    trimProp,
    fillProp,
    strokeProp,
    inspected;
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
  function near(a, b) {
    return Math.abs(a - b) < 0.001;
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
      if (Object.prototype.hasOwnProperty.call(value, key))
        values[values.length] = encode(key) + ":" + encode(value[key]);
    return "{" + values.join(",") + "}";
  }
  function call(method, params) {
    return $.global.AEMotionAgent.execute(
      encode({ schemaVersion: 1, requestId: "shape_text_native", method: method, params: params })
    );
  }
  function revision(targetComp) {
    var out = call("inspectComp", { compId: targetComp.id }),
      match = /"revision":"(r1-[A-Za-z0-9_-]+)"/.exec(out);
    require(out.indexOf('"status":"ok"') >= 0 && match, "Native inspect failed: " + out);
    return match[1];
  }
  function apply(targetComp, payload) {
    payload.compId = targetComp.id;
    payload.expectRevision = revision(targetComp);
    return call("applyBatch", { batch: payload });
  }
  function findFont(fonts) {
    var idx;
    for (idx = 0; idx < fonts.length; idx += 1) if (fonts[idx]) return fonts[idx];
    return null;
  }
  try {
    require(app.project, "An open AE project is required.");
    require(parseInt(app.version, 10) >= 26 &&
      parseInt(app.version, 10) <= 27, "AE 2026 or 2027 is required.");
    originalIds = ids();
    originalQueue = app.project.renderQueue.numItems;
    settings.dialogs = app.beginSuppressDialogs;
    app.beginSuppressDialogs();
    $.evalFile(root + "/dist/ae-panel/jsx/host.jsx");
    require($.global.AEMotionAgent, "Host failed to initialize.");
    var fontsRaw = call("listFonts", {}),
      fontMatch = /"postScriptName":"([^"]+)"/.exec(fontsRaw),
      installed = fontMatch ? fontMatch[1] : null;
    require(installed, "An installed PostScript font is required.");
    comp = app.project.items.addComp("AEMotionAgent_ShapeText_" + nonce, 1920, 1080, 1, 3, 30);
    comp.comment = owner;
    scratch[scratch.length] = comp;
    // A shape layer, not addNull(): a null creates a solid footage item (and a
    // Solids folder) that removing the comp leaves behind in the project.
    sentinel = comp.layers.addShape();
    sentinel.name = "Sentinel";
    sentinel.selected = true;

    // 1. Compiled Stage 14-1 plan (tracking, justify, roundness, colorKeys, addTrimPaths).
    batch = fixtures[0].batch;
    for (i = 0; i < batch.operations.length; i += 1)
      if (batch.operations[i].op === "createText") batch.operations[i].style.font = installed;
    raw = apply(comp, batch);
    check(raw.indexOf('"status":"ok"') >= 0, "shapeText batch ok: " + raw);
    var titleMatch = /"title":(\d+)/.exec(raw),
      boxMatch = /"box":(\d+)/.exec(raw);
    require(titleMatch && boxMatch, "Created refs missing: " + raw);
    titleLayer = app.project.layerByID(parseInt(titleMatch[1], 10));
    boxLayer = app.project.layerByID(parseInt(boxMatch[1], 10));
    require(titleLayer && boxLayer, "Created layers missing.");
    doc = titleLayer.property("ADBE Text Properties").property("ADBE Text Document").value;
    check(near(doc.tracking, 120), "Text tracking updated to 120");
    check(
      doc.justification === ParagraphJustification.RIGHT_JUSTIFY,
      "Text justification updated to right"
    );
    contents = boxLayer.property(S.root).property(1).property(S.contents);
    check(
      near(contents.property(1).property(S.rectRoundness).value, 48),
      "Rect roundness updated to 48"
    );
    fillProp = contents.property(2).property(S.fillColor);
    check(fillProp.numKeys === 2, "Fill color keyed with 2 keys");
    strokeProp = contents.property(3).property(S.strokeColor);
    check(strokeProp.numKeys === 2, "Stroke color keyed with 2 keys");
    trimProp = contents.property(4);
    check(trimProp.matchName === S.trimPaths, "Trim Paths added at index 4");
    check(near(trimProp.property(S.trimPathsStart).value, 0), "Trim start = 0");
    check(trimProp.property(S.trimPathsEnd).numKeys === 2, "Trim end keyed with 2 keys");
    check(near(trimProp.property(S.trimPathsOffset).value, 45), "Trim offset = 45");

    // 2. Inspect layers reports tracking, justify, roundness, color keys count and trimPaths.
    inspected = call("inspectLayers", {
      compId: comp.id,
      layerIds: [titleLayer.id, boxLayer.id]
    });
    check(inspected.indexOf('"tracking":120') >= 0, "inspectLayers reports tracking");
    check(inspected.indexOf('"justify":"right"') >= 0, "inspectLayers reports justify");
    check(inspected.indexOf('"roundness":{"value":48') >= 0, "inspectLayers reports roundness");
    check(inspected.indexOf('"keys":2') >= 0, "inspectLayers reports keyed color keys count");

    // 3. Patch an existing inspected rect + trimPaths (set each value before next addProperty).
    existingShape = comp.layers.addShape();
    existingShape.name = "ExistingShape";
    // addShape selects the new layer; put the sentinel selection back so the
    // later check sees only what the host did.
    existingShape.selected = false;
    sentinel.selected = true;
    var g = existingShape.property(S.root).addProperty(S.group),
      gIdx = g.propertyIndex,
      gc = existingShape.property(S.root).property(gIdx).property(S.contents),
      r = gc.addProperty(S.rect);
    r.property(S.rectRoundness).setValue(10);
    gc = existingShape.property(S.root).property(gIdx).property(S.contents);
    var t = gc.addProperty(S.trimPaths);
    t.property(S.trimPathsStart).setValue(10);
    t.property(S.trimPathsEnd).setValue(90);
    t.property(S.trimPathsOffset).setValue(0);
    raw = apply(comp, {
      schemaVersion: 1,
      taskId: "patch_existing_st",
      summary: "Patch existing rect and trim",
      compId: comp.id,
      expectRevision: "",
      operations: [
        { op: "setRoundness", layer: { id: existingShape.id }, vector: [1, 1], roundness: 30 },
        {
          op: "setTrimPaths",
          layer: { id: existingShape.id },
          vector: [1, 2],
          trim: { start: 25, offset: 90 }
        }
      ]
    });
    check(raw.indexOf('"status":"ok"') >= 0, "Existing patch ok: " + raw);
    gc = existingShape.property(S.root).property(1).property(S.contents);
    check(near(gc.property(1).property(S.rectRoundness).value, 30), "Existing roundness patched");
    check(near(gc.property(2).property(S.trimPathsStart).value, 25), "Existing trim start patched");
    check(
      near(gc.property(2).property(S.trimPathsOffset).value, 90),
      "Existing trim offset patched"
    );

    // 4. Selection restored to sentinel only.
    check(
      comp.selectedLayers.length === 1 && comp.selectedLayers[0].id === sentinel.id,
      "Selection restored to sentinel"
    );
  } catch (err) {
    failed += 1;
    lines[lines.length] = "Exception: " + (err && err.description ? err.description : String(err));
  } finally {
    $.global.AEMotionAgent = priorHost;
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
