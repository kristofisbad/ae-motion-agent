// Native AE suite for Stage 12-2 (autocarousel.create).
// One owner "ready" authorizes this session; no empty/unsaved-project gate.
// Create and clean only this harness's marked scratch comp, never owner items.
(function () {
  var runner = $.global.AE_SELFTEST,
    passed = 0,
    failed = 0,
    lines = [],
    named,
    scratch = [],
    priorHost = $.global.AEMotionAgent,
    nonce =
      new Date().getTime().toString(36) + "_" + Math.floor(Math.random() * 2147483647).toString(36),
    owner = "AEMotionAgentTest:v1 autocarousel=" + nonce,
    root = new File($.fileName).parent.parent.parent.fullName,
    host = new File(root + "/.local/stage-12/jsx/host.jsx"),
    bundleFiles = [
      "carouselMath.js",
      "carouselSchema.js",
      "RigStack.jsx",
      "CarouselShared.jsx",
      "Carousel2D.jsx",
      "Carousel3D.jsx"
    ],
    comp,
    c1,
    c2,
    c3,
    c4,
    raw,
    before,
    originalItems,
    originalQueue,
    i,
    selIds,
    carousels,
    resolved,
    ctrlLayer,
    failRaw,
    nullCard;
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
      encode({ schemaVersion: 1, requestId: "native-ac-test", method: method, params: params })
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
  function addRectCard(target, name) {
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
      .setValue([180, 260]);
    contents = layer.property("ADBE Root Vectors Group").property(1).property("ADBE Vectors Group");
    contents
      .addProperty("ADBE Vector Graphic - Fill")
      .property("ADBE Vector Fill Color")
      .setValue([0.2, 0.5, 0.9, 1]);
    return layer;
  }
  try {
    require(app && app.project, "Open a project before running AutoCarousel-SelfTest.");
    require(host.exists, "Missing .local/stage-12/jsx/host.jsx.");
    $.evalFile(host);
    for (i = 0; i < bundleFiles.length; i += 1) {
      $.evalFile(new File(root + "/apps/ae-panel/jsx/owner-actions/" + bundleFiles[i]));
    }
    originalItems = itemIds();
    originalQueue = app.project.renderQueue.numItems;
    comp = app.project.items.addComp("AE Motion Agent AutoCarousel " + nonce, 1920, 1080, 1, 5, 30);
    comp.comment = owner;
    scratch[scratch.length] = comp;

    c1 = addRectCard(comp, "Card 1");
    c2 = addRectCard(comp, "Card 2");
    c3 = addRectCard(comp, "Card 3");
    c4 = addRectCard(comp, "Card 4");
    comp.openInViewer();
    c1.selected = true;
    c2.selected = false;
    c3.selected = true;
    c4.selected = false;
    selIds = selectedLayerIds(comp);

    before = revision(comp);
    raw = call("applyBatch", {
      batch: {
        schemaVersion: 1,
        taskId: "ac_create_1",
        summary: "Create 3D ellipse carousel",
        compId: comp.id,
        expectRevision: before,
        operations: [
          {
            op: "ownerAction",
            action: "autocarousel.create",
            targets: [{ id: c1.id }, { id: c2.id }, { id: c3.id }, { id: c4.id }],
            ref: "carouselCtrl",
            name: "Hero Carousel",
            params: {
              mode: "3D",
              shape: "ellipse",
              spacing: 470,
              width: 1200,
              height: 400,
              depth: 800,
              arc: 360,
              radius: 260,
              frontCard: 0,
              speed: 0,
              otherScale: 85,
              otherOpacity: 70,
              otherZ: 100,
              range: 1.5,
              autoOrient: 2
            }
          },
          {
            op: "setProperty",
            layer: { ref: "carouselCtrl" },
            path: ["ADBE Transform Group", "ADBE Opacity"],
            value: 90
          }
        ]
      }
    });
    check(ok(raw), "autocarousel.create + setProperty batch succeeded: " + raw);
    check(comp.numLayers === 5, "comp has 4 cards + 1 controller layer");
    check(selectedLayerIds(comp) === selIds, "selection restored after autocarousel.create");
    check(c1.threeDLayer && c4.threeDLayer, "3D mode enabled 3D on card layers");

    carousels = acFindManagedCarousels(comp);
    check(carousels.length === 1, "standalone acFindManagedCarousels recognises rig");
    if (carousels.length === 1) {
      check(carousels[0].healthy === true, "carousel reported healthy");
      check(carousels[0].mode === "3D" && carousels[0].shape === "ellipse", "mode and shape match");
      check(carousels[0].cards.length === 4, "card count matches 4");
      resolved = acResolveInstance(comp, carousels[0].id);
      ctrlLayer = resolved.controller;
      check(ctrlLayer.name === "Hero Carousel", "controller name applied");
      check(
        ctrlLayer.comment.indexOf("AEMotionAgent:v1") >= 0,
        "controller carries AEMotionAgent:v1"
      );
      check(
        Math.abs(ctrlLayer.property("ADBE Transform Group").property("ADBE Opacity").value - 90) <
          0.01,
        "follow-up setProperty updated controller opacity"
      );
    }

    // Forced failure: 2D + sphere refuses cleanly and leaves no partial rig behind.
    before = revision(comp);
    failRaw = call("applyBatch", {
      batch: {
        schemaVersion: 1,
        taskId: "ac_create_fail",
        summary: "Forced AutoCarousel failure",
        compId: comp.id,
        expectRevision: before,
        operations: [
          {
            op: "ownerAction",
            action: "autocarousel.create",
            targets: [{ id: c1.id }, { id: c2.id }, { id: c3.id }, { id: c4.id }],
            ref: null,
            name: null,
            params: {
              mode: "2D",
              shape: "sphere",
              spacing: 470,
              width: 900,
              height: 400,
              depth: 900,
              arc: 360,
              radius: 260,
              frontCard: 0,
              speed: 0,
              otherScale: 100,
              otherOpacity: 100,
              otherZ: 0,
              range: 1,
              autoOrient: 1
            }
          }
        ]
      }
    });
    check(!ok(failRaw), "forced failure refused");
    check(failRaw.indexOf('"operationIndex":0') >= 0, "forced failure reports operationIndex 0");
    check(comp.numLayers === 5, "forced failure leaves no partial controller layer");
    check(selectedLayerIds(comp) === selIds, "selection restored after forced failure");
    check(failRaw.indexOf('"status":"error"') >= 0, "refusal before any write is a clean error");

    // An unusable card is refused by name and reason, before any write (video-scripts
    // fix list). An adjustment layer takes the same path as a null; addNull() would
    // leave a solid footage item in the project.
    // Fresh 2D cards: the 3D carousel above made Card 1-3 3D, which the generic
    // target check refuses before the card check runs.
    nullCard = addRectCard(comp, "Adjustment Card");
    nullCard.adjustmentLayer = true;
    c1 = addRectCard(comp, "Spare 1");
    c2 = addRectCard(comp, "Spare 2");
    c3 = addRectCard(comp, "Spare 3");
    before = revision(comp);
    failRaw = call("applyBatch", {
      batch: {
        schemaVersion: 1,
        taskId: "ac_create_null",
        summary: "AutoCarousel adjustment card",
        compId: comp.id,
        expectRevision: before,
        operations: [
          {
            op: "ownerAction",
            action: "autocarousel.create",
            targets: [{ id: nullCard.id }, { id: c1.id }, { id: c2.id }, { id: c3.id }],
            ref: null,
            name: null,
            params: {
              mode: "2D",
              shape: "ellipse",
              spacing: 470,
              width: 900,
              height: 400,
              depth: 900,
              arc: 360,
              radius: 260,
              frontCard: 0,
              speed: 0,
              otherScale: 100,
              otherOpacity: 100,
              otherZ: 0,
              range: 1,
              autoOrient: 1
            }
          }
        ]
      }
    });
    named =
      failRaw.indexOf("Card 1 (") >= 0 &&
      failRaw.indexOf("Adjustment Card") >= 0 &&
      failRaw.indexOf("is an adjustment layer") >= 0;
    check(
      named,
      "card refusal names the card and reason" + (named ? "" : ": " + failRaw.substring(0, 500))
    );
    check(failRaw.indexOf('"partialChanges":false') >= 0, "card refusal reports no changes");
    check(revision(comp) === before, "card refusal keeps the revision");
  } catch (fatal) {
    failed += 1;
    lines[lines.length] =
      "Fatal: " +
      (fatal && fatal.description ? fatal.description : String(fatal)) +
      (fatal && fatal.line ? " (line " + fatal.line + ")" : "") +
      (raw ? " last reply: " + String(raw).substring(0, 600) : "");
  } finally {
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
