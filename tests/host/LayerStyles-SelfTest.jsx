// Trusted Node-compiled layer-styles DATA plus inspection checks; no AI code.
// Covers: shape-content keys (keyed rect Size & Position inside a group),
// expression value vs preExpressionValue, effect key eases, text per-key fields
// + inkWidth/inkHeight, and setLayerStyle (Stroke, Color Overlay, Drop Shadow:
// add, edit, disable, inspect before/after, one undo group, selection restored).
(function () {
  var runner = $.global.AE_SELFTEST,
    fixtures = /* @LAYER_STYLES_PLANS@ */ [],
    priorHost = $.global.AEMotionAgent,
    root = new File($.fileName).parent.parent.parent.fullName,
    nonce =
      new Date().getTime().toString(36) + "_" + Math.floor(Math.random() * 2147483647).toString(36),
    owner = "AEMotionAgentTest:v1 layerStyles=" + nonce,
    scratch = [],
    originalIds,
    originalQueue,
    passed = 0,
    failed = 0,
    lines = [],
    i,
    comp,
    sentinel,
    cardLayer,
    textLayer,
    raw,
    inspected,
    rectGroup,
    rectShape,
    rectSize,
    rectPos,
    posProp,
    srcText,
    doc1,
    doc2,
    cardMatch,
    textMatch;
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
      encode({ schemaVersion: 1, requestId: "layer_styles_native", method: method, params: params })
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
  function firstInstalledFont() {
    var groups = app.fonts.allFonts,
      g,
      f,
      font;
    for (g = 0; g < groups.length; g += 1)
      for (f = 0; f < groups[g].length; f += 1) {
        font = groups[g][f];
        if (!font.isSubstitute && typeof font.postScriptName === "string" && font.postScriptName)
          return font.postScriptName;
      }
    throw new Error("No installed font found.");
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

    comp = app.project.items.addComp("AEMotionAgent_LayerStyles_" + nonce, 1920, 1080, 1, 3, 30);
    comp.comment = owner;
    scratch[scratch.length] = comp;

    sentinel = comp.layers.addShape();
    sentinel.name = "Sentinel";
    sentinel.selected = true;

    // 1. Compiled plan: createShape (rect) + addEffect Gaussian Blur + setEffectKeys (eased)
    //    + setLayerStyle (stroke, colorOverlay, dropShadow) in one undo group.
    raw = apply(comp, fixtures[0].batch);
    check(raw.indexOf('"status":"ok"') >= 0, "LayerStyles create+effect+styles batch ok: " + raw);
    cardMatch = /"card":(\d+)/.exec(raw);
    require(cardMatch, "Created card ref missing: " + raw);
    cardLayer = app.project.layerByID(parseInt(cardMatch[1], 10));
    require(cardLayer, "Created card layer missing.");

    // Selection restored to sentinel only after menu-command layer style additions
    check(
      comp.selectedLayers.length === 1 && comp.selectedLayers[0].id === sentinel.id,
      "Selection restored to sentinel after setLayerStyle"
    );

    // Inspect before edits: styles present, effect key eases present, rect size/position present
    inspected = call("inspectLayers", { compId: comp.id, layerIds: [cardLayer.id] });
    check(inspected.indexOf('"styles":{') >= 0, "inspectLayers reports styles object");
    check(inspected.indexOf('"stroke":{') >= 0, "inspectLayers reports enabled stroke style");
    check(
      inspected.indexOf('"color":"#FF0000"') >= 0,
      "inspectLayers reports stroke color #FF0000"
    );
    check(
      inspected.indexOf('"position":"inside"') >= 0,
      "inspectLayers reports stroke position inside"
    );
    check(inspected.indexOf('"colorOverlay":{') >= 0, "inspectLayers reports enabled colorOverlay");
    check(inspected.indexOf('"dropShadow":{') >= 0, "inspectLayers reports enabled dropShadow");
    check(
      inspected.indexOf('"inInterpolation":"bezier"') >= 0,
      "Effect keys report inInterpolation"
    );
    check(inspected.indexOf('"outgoing":[') >= 0, "Effect keys report outgoing eases");
    check(inspected.indexOf('"size":{"value":[400,200]') >= 0, "Rect reports static size");
    check(inspected.indexOf('"position":{"value":[0,0]') >= 0, "Rect reports static position");

    // 2. Edit Stroke (size & position) and disable Color Overlay & Drop Shadow
    raw = apply(comp, {
      schemaVersion: 1,
      taskId: "ls_edit_disable",
      summary: "Edit stroke and disable overlay/shadow",
      compId: comp.id,
      expectRevision: "",
      operations: [
        {
          op: "setLayerStyle",
          layer: { id: cardLayer.id },
          style: "stroke",
          params: { size: 8, position: "outside", opacity: 90 }
        },
        {
          op: "setLayerStyle",
          layer: { id: cardLayer.id },
          style: "colorOverlay",
          params: { enabled: false }
        },
        {
          op: "setLayerStyle",
          layer: { id: cardLayer.id },
          style: "dropShadow",
          params: { enabled: false }
        }
      ]
    });
    check(raw.indexOf('"status":"ok"') >= 0, "setLayerStyle edit+disable ok: " + raw);
    inspected = call("inspectLayers", { compId: comp.id, layerIds: [cardLayer.id] });
    check(inspected.indexOf('"size":8') >= 0, "Edited stroke size is 8");
    check(inspected.indexOf('"position":"outside"') >= 0, "Edited stroke position is outside");
    check(inspected.indexOf('"colorOverlay":') < 0, "Disabled colorOverlay omitted from styles");
    check(inspected.indexOf('"dropShadow":') < 0, "Disabled dropShadow omitted from styles");

    // 3. Disable Stroke too -> styles omitted completely
    raw = apply(comp, {
      schemaVersion: 1,
      taskId: "ls_disable_stroke",
      summary: "Disable stroke",
      compId: comp.id,
      expectRevision: "",
      operations: [
        {
          op: "setLayerStyle",
          layer: { id: cardLayer.id },
          style: "stroke",
          params: { enabled: false }
        }
      ]
    });
    check(raw.indexOf('"status":"ok"') >= 0, "setLayerStyle disable stroke ok: " + raw);
    inspected = call("inspectLayers", { compId: comp.id, layerIds: [cardLayer.id] });
    check(inspected.indexOf('"styles":') < 0, "All styles disabled omits styles");

    // 4. Shape-content keys (keyed rect Size & Position inside group) + harness-set expression
    rectGroup = cardLayer.property("ADBE Root Vectors Group").property(1);
    rectShape = rectGroup.property("ADBE Vectors Group").property(1);
    rectSize = rectShape.property("ADBE Vector Rect Size");
    rectPos = rectShape.property("ADBE Vector Rect Position");
    rectSize.setValueAtTime(0, [200, 100]);
    rectSize.setValueAtTime(1, [500, 300]);
    rectPos.setValueAtTime(0, [0, 0]);
    rectPos.setValueAtTime(1, [50, -25]);

    // Harness-only ExtendScript expression on Position to test value vs preExpressionValue
    posProp = cardLayer.property("ADBE Transform Group").property("ADBE Position");
    posProp.setValue([100, 200]);
    posProp.expression = "[value[0] + 50, value[1] + 25]";

    comp.time = 0.5;
    inspected = call("inspectLayers", { compId: comp.id, layerIds: [cardLayer.id] });
    check(inspected.indexOf('"ADBE Vector Rect Size"') >= 0, "vectors.keyed reports Rect Size");
    check(
      inspected.indexOf('"ADBE Vector Rect Position"') >= 0,
      "vectors.keyed reports Rect Position"
    );
    check(inspected.indexOf('"vectorPath":[1,1]') >= 0, "vectors.keyed reports vectorPath [1,1]");
    check(inspected.indexOf('"expression":true') >= 0, "Position reports expression: true");
    check(
      inspected.indexOf('"value":[150,225]') >= 0,
      "Position reports post-expression value [150,225]"
    );
    check(
      inspected.indexOf('"preExpressionValue":[100,200]') >= 0,
      "Position reports preExpressionValue [100,200]"
    );

    // 5. Text per-key fields + inkWidth/inkHeight
    textLayer = comp.layers.addText("Key1");
    // AE selects harness-created layers; keep the plan-restored selection under test.
    textLayer.selected = false;
    sentinel.selected = true;
    textLayer.name = "KeyedText";
    srcText = textLayer.property("ADBE Text Properties").property("ADBE Text Document");
    doc1 = srcText.value;
    doc1.font = firstInstalledFont();
    doc1.fontSize = 60;
    doc1.tracking = 20;
    srcText.setValueAtTime(0, doc1);
    doc2 = srcText.value;
    doc2.text = "Key2 Longer";
    doc2.fontSize = 90;
    doc2.tracking = 50;
    srcText.setValueAtTime(1, doc2);

    inspected = call("inspectLayers", { compId: comp.id, layerIds: [textLayer.id] });
    check(inspected.indexOf('"inkWidth":') >= 0, "Text reports inkWidth");
    check(inspected.indexOf('"inkHeight":') >= 0, "Text reports inkHeight");
    check(inspected.indexOf('"stroke":') >= 0, "Text reports stroke field");
    check(inspected.indexOf('"Key2 Longer"') >= 0, "Text keys report second key text");
    check(inspected.indexOf('"size":90') >= 0, "Text keys report second key size 90");
    check(inspected.indexOf('"tracking":50') >= 0, "Text keys report second key tracking 50");

    // 6. Final selection still sentinel only
    check(
      comp.selectedLayers.length === 1 && comp.selectedLayers[0].id === sentinel.id,
      "Selection restored to sentinel at end"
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
