// Trusted Node-compiled Stage 14-2 scene-effects DATA; no AI code.
(function () {
  var runner = $.global.AE_SELFTEST,
    fixtures = /* @SCENE_EFFECTS_PLANS@ */ [],
    priorHost = $.global.AEMotionAgent,
    root = new File($.fileName).parent.parent.parent.fullName,
    nonce =
      new Date().getTime().toString(36) + "_" + Math.floor(Math.random() * 2147483647).toString(36),
    owner = "AEMotionAgentTest:v1 scene-effects=" + nonce,
    E = {
      parade: "ADBE Effect Parade",
      glow: "ADBE Glo2",
      glowIntensity: "ADBE Glo2-0004",
      displace: "ADBE Displacement Map",
      displaceLayer: "ADBE Displacement Map-0001",
      displaceHoriz: "ADBE Displacement Map-0003",
      colorama: "APC Colorama",
      coloramaPhase: "APC Colorama-0008",
      coloramaPalette: "APC Colorama-0010",
      coloramaBlend: "APC Colorama-0036"
    },
    scratch = [],
    sources = [],
    folders = [],
    original = {},
    originalIds,
    originalQueue,
    passed = 0,
    failed = 0,
    lines = [],
    i,
    comp,
    sentinel,
    batch,
    raw,
    bgLayer,
    mapLayer,
    titleLayer,
    gradeLayer,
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
      encode({
        schemaVersion: 1,
        requestId: "scene_effects_native",
        method: method,
        params: params
      })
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
  function trackSource(layer) {
    var src = layer && layer.source,
      parent;
    if (!src) return;
    sources[sources.length] = src;
    parent = src.parentFolder;
    if (parent && parent !== app.project.rootFolder && !original["$" + parent.id]) {
      var seen = false,
        k;
      for (k = 0; k < folders.length; k += 1) if (folders[k].id === parent.id) seen = true;
      if (!seen) folders[folders.length] = parent;
    }
  }
  function writeFixture(run) {
    app.beginUndoGroup("AE Motion Agent scene-effects fixture");
    try {
      return run();
    } finally {
      app.endUndoGroup();
    }
  }
  try {
    require(app.project, "An open AE project is required.");
    require(parseInt(app.version, 10) >= 26 &&
      parseInt(app.version, 10) <= 27, "AE 2026 or 2027 is required.");
    require(fixtures.length === 2, "Expected two compiled scene-effects fixtures.");
    originalIds = ids();
    originalQueue = app.project.renderQueue.numItems;
    for (i = 1; i <= app.project.numItems; i += 1) {
      var item = app.project.item(i);
      original["$" + item.id] = { comment: item.comment, parentId: item.parentFolder.id };
    }
    app.beginSuppressDialogs();
    $.evalFile(root + "/dist/ae-panel/jsx/host.jsx");
    require($.global.AEMotionAgent, "Host failed to initialize.");
    var fontsRaw = call("listFonts", {}),
      fontMatch = /"postScriptName":"([^"]+)"/.exec(fontsRaw),
      installed = fontMatch ? fontMatch[1] : null;
    require(installed, "An installed PostScript font is required.");
    writeFixture(function () {
      comp = app.project.items.addComp("AEMotionAgent_SceneEffects_" + nonce, 1920, 1080, 1, 3, 30);
      comp.comment = owner;
      scratch[scratch.length] = comp;
      sentinel = comp.layers.addShape();
      sentinel.name = "Sentinel";
      sentinel.selected = true;
    });

    // 1. Compiled SceneSpec with Ramp, keyed Glow and Displacement Map -> map.
    batch = fixtures[0].batch;
    for (i = 0; i < batch.operations.length; i += 1)
      if (batch.operations[i].op === "createText") batch.operations[i].style.font = installed;
    raw = apply(comp, batch);
    check(raw.indexOf('"status":"ok"') >= 0, "sceneEffects batch ok: " + raw);
    var bgMatch = /"bg":(\d+)/.exec(raw),
      mapMatch = /"map":(\d+)/.exec(raw),
      titleMatch = /"title":(\d+)/.exec(raw);
    require(bgMatch && mapMatch && titleMatch, "Created scene refs missing: " + raw);
    bgLayer = app.project.layerByID(parseInt(bgMatch[1], 10));
    mapLayer = app.project.layerByID(parseInt(mapMatch[1], 10));
    titleLayer = app.project.layerByID(parseInt(titleMatch[1], 10));
    require(bgLayer && mapLayer && titleLayer, "Created scene layers missing.");
    trackSource(bgLayer);
    trackSource(mapLayer);
    check(titleLayer.property(E.parade).numProperties === 2, "Title has 2 effects");
    check(titleLayer.property(E.parade).property(1).matchName === E.glow, "Title effect 1 is Glow");
    check(
      titleLayer.property(E.parade).property(1).property(E.glowIntensity).numKeys === 2,
      "Glow Intensity keyed with 2 keys"
    );
    check(
      titleLayer.property(E.parade).property(2).matchName === E.displace,
      "Title effect 2 is Displacement Map"
    );
    check(
      titleLayer.property(E.parade).property(2).property(E.displaceLayer).value === mapLayer.index,
      "Displacement Map layer points to map layer"
    );
    check(
      near(titleLayer.property(E.parade).property(2).property(E.displaceHoriz).value, 24),
      "Displacement horizontal max is 24"
    );

    // 2. Follow-up plan: hide map layer + Colorama adjustment layer with keyed Phase Shift.
    batch = fixtures[1].batch;
    for (i = 0; i < batch.operations.length; i += 1)
      if (batch.operations[i].op === "setLayerEnabled") batch.operations[i].layer.id = mapLayer.id;
    raw = apply(comp, batch);
    check(raw.indexOf('"status":"ok"') >= 0, "sceneEffects followup ok: " + raw);
    var gradeMatch = /"grade":(\d+)/.exec(raw);
    require(gradeMatch, "Adjustment layer ref missing: " + raw);
    gradeLayer = app.project.layerByID(parseInt(gradeMatch[1], 10));
    require(gradeLayer, "Adjustment layer missing.");
    trackSource(gradeLayer);
    check(mapLayer.enabled === false, "Map layer hidden");
    check(gradeLayer.adjustmentLayer === true, "Grade layer is an adjustment layer");
    check(
      gradeLayer.property(E.parade).property(1).matchName === E.colorama,
      "Grade layer has Colorama"
    );
    check(
      gradeLayer.property(E.parade).property(1).property(E.coloramaPalette).value === 3,
      "Colorama preset palette is Hue Cycle (3)"
    );
    check(
      gradeLayer.property(E.parade).property(1).property(E.coloramaPhase).numKeys === 2,
      "Colorama Phase Shift keyed with 2 keys"
    );
    check(
      near(gradeLayer.property(E.parade).property(1).property(E.coloramaBlend).value, 25),
      "Colorama Blend With Original is 25"
    );

    // 3. Inspection and selection restore.
    inspected = call("inspectLayers", {
      compId: comp.id,
      layerIds: [titleLayer.id, mapLayer.id, gradeLayer.id]
    });
    check(
      inspected.indexOf('"matchName":"ADBE Displacement Map"') >= 0,
      "inspectLayers reports Displacement Map"
    );
    check(inspected.indexOf('"matchName":"APC Colorama"') >= 0, "inspectLayers reports Colorama");
    check(
      comp.selectedLayers.length === 1 && comp.selectedLayers[0].id === sentinel.id,
      "Selection restored to sentinel"
    );
  } catch (err) {
    failed += 1;
    lines[lines.length] = "Exception: " + (err && err.description ? err.description : String(err));
  } finally {
    $.global.AEMotionAgent = priorHost;
    try {
      writeFixture(function () {
        var idx;
        for (idx = scratch.length - 1; idx >= 0; idx -= 1)
          if (scratch[idx] && scratch[idx].comment === owner) scratch[idx].remove();
        for (idx = sources.length - 1; idx >= 0; idx -= 1)
          if (sources[idx] && sources[idx].usedIn.length === 0) sources[idx].remove();
        for (idx = folders.length - 1; idx >= 0; idx -= 1)
          if (folders[idx] && folders[idx].numItems === 0) folders[idx].remove();
      });
    } catch (cleanErr) {
      failed += 1;
      lines[lines.length] = "Cleanup failed: " + String(cleanErr);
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
