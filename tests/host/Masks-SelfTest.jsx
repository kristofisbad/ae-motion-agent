// Trusted Node-compiled mask DATA plus fixed existing-ID batches; no AI code.
// Stage 17 item 2: addMask, setMask, setMaskKeys, removeMask and maskItems inspection
// in marked scratch comps, including all 7 MaskModes, shapes, keys, index stability,
// duplicate + addMask, camera/locked/keyed/expression/incomplete refusals and cleanup.
(function () {
  var runner = $.global.AE_SELFTEST,
    fixtures = /* @MASK_PLANS@ */ [],
    priorHost = $.global.AEMotionAgent,
    root = new File($.fileName).parent.parent.parent.fullName,
    nonce =
      new Date().getTime().toString(36) + "_" + Math.floor(Math.random() * 2147483647).toString(36),
    owner = "AEMotionAgentTest:v1 masks=" + nonce,
    M = {
      parade: "ADBE Mask Parade",
      atom: "ADBE Mask Atom",
      shape: "ADBE Mask Shape",
      feather: "ADBE Mask Feather",
      opacity: "ADBE Mask Opacity",
      expansion: "ADBE Mask Offset"
    },
    scratch = [],
    settings = {},
    original = {},
    createdSources = {},
    createdFolders = {},
    originalIds,
    originalQueue,
    passed = 0,
    failed = 0,
    lines = [],
    i,
    j,
    comp,
    sentinel,
    batch,
    raw,
    refs,
    entry,
    before;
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
    return Math.abs(a - b) < 0.01;
  }
  function samePair(a, b) {
    return a && b && near(a[0], b[0]) && near(a[1], b[1]);
  }
  function ids() {
    var values = [],
      k;
    for (k = 1; k <= app.project.numItems; k += 1) values[values.length] = app.project.item(k).id;
    return values.join(",");
  }
  function encode(value) {
    var values = [],
      text = "",
      k,
      code,
      hex,
      key;
    if (value === null) return "null";
    if (typeof value === "number" || typeof value === "boolean") return String(value);
    if (typeof value === "string") {
      for (k = 0; k < value.length; k += 1) {
        code = value.charCodeAt(k);
        if (code < 32 || code > 126 || code === 34 || code === 92) {
          hex = code.toString(16);
          while (hex.length < 4) hex = "0" + hex;
          text += "\\u" + hex;
        } else text += value.charAt(k);
      }
      return '"' + text + '"';
    }
    if (value instanceof Array) {
      for (k = 0; k < value.length; k += 1) values[values.length] = encode(value[k]);
      return "[" + values.join(",") + "]";
    }
    for (key in value)
      if (Object.prototype.hasOwnProperty.call(value, key))
        values[values.length] = encode(key) + ":" + encode(value[key]);
    return "{" + values.join(",") + "}";
  }
  function call(method, params) {
    return $.global.AEMotionAgent.execute(
      encode({ schemaVersion: 1, requestId: "masks_native", method: method, params: params })
    );
  }
  function revision(comp) {
    var r = call("inspectComp", { compId: comp.id }),
      match = /"revision":"(r1-[A-Za-z0-9_-]+)"/.exec(r);
    require(r.indexOf('"status":"ok"') >= 0 && match, "Native inspect failed: " + r);
    return match[1];
  }
  function recordCreatedItems(rawReply) {
    var mSources = /"createdItemIds":\[([^\]]*)\]/.exec(rawReply),
      mFolders = /"createdFolderIds":\[([^\]]*)\]/.exec(rawReply),
      p = /[0-9]+/g,
      found;
    if (mFolders) {
      while ((found = p.exec(mFolders[1])) !== null) createdFolders["$" + found[0]] = true;
    }
    p = /[0-9]+/g;
    if (mSources) {
      while ((found = p.exec(mSources[1])) !== null)
        if (!createdFolders["$" + found[0]]) createdSources["$" + found[0]] = true;
    }
  }
  function apply(comp, b) {
    b.compId = comp.id;
    b.expectRevision = revision(comp);
    var r = call("applyBatch", { batch: b });
    recordCreatedItems(r);
    return r;
  }
  function handwritten(comp, operations) {
    var r = call("applyBatch", {
      batch: {
        schemaVersion: 1,
        taskId: "masks_existing",
        summary: "Existing-ID mask check",
        compId: comp.id,
        expectRevision: revision(comp),
        operations: operations
      }
    });
    recordCreatedItems(r);
    return r;
  }
  function references(rawReply) {
    var match = /"createdRefs":\{([^}]*)\}/.exec(rawReply),
      result = {},
      pattern = /"([A-Za-z][A-Za-z0-9_-]*)":([0-9]+)/g,
      found;
    require(match, "Missing created refs: " + rawReply);
    while ((found = pattern.exec(match[1])) !== null) result[found[1]] = Number(found[2]);
    return result;
  }
  function writeFixture(run) {
    app.beginUndoGroup("AE Motion Agent masks fixture");
    try {
      return run();
    } finally {
      app.endUndoGroup();
    }
  }
  function fixture(label) {
    return writeFixture(function () {
      var c = app.project.items.addComp(
          "AE Motion Agent masks " + label + " " + nonce,
          1920,
          1080,
          1,
          2,
          30
        ),
        s;
      scratch[scratch.length] = c;
      settings["$" + c.id] = { fps: c.frameRate, duration: c.duration };
      c.comment = owner;
      s = c.layers.addShape();
      s.name = "Scratch sentinel";
      s.comment = "Scratch user comment";
      s.selected = true;
      return { comp: c, sentinel: s };
    });
  }
  function sentinelPreserved(c, s) {
    return (
      c.selectedLayers.length === 1 &&
      c.selectedLayers[0].id === s.id &&
      s.comment === "Scratch user comment" &&
      s.name === "Scratch sentinel" &&
      s.property(M.parade).numProperties === 0
    );
  }
  function removeScratch(c) {
    var expected = settings["$" + c.id],
      k;
    require(c.comment === owner &&
      expected &&
      c.width === 1920 &&
      c.height === 1080 &&
      near(c.frameRate, expected.fps) &&
      near(c.duration, expected.duration) &&
      c.usedIn.length === 0, "Scratch identity/settings/use changed; retained");
    for (k = 1; k <= app.project.renderQueue.numItems; k += 1)
      require(app.project.renderQueue.item(k).comp.id !== c.id, "Scratch comp is queued; retained");
    c.remove();
  }
  function maskAtom(layer, index) {
    return layer.property(M.parade).property(index);
  }
  function maskProp(layer, index, matchName) {
    return maskAtom(layer, index).property(matchName);
  }
  function easeIs(property, index, incoming, outgoing) {
    return (
      property.keyInInterpolationType(index) === incoming &&
      property.keyOutInterpolationType(index) === outgoing
    );
  }
  function runAll() {
    var plate, card, label, shapeVal, ellipseVal, pathVal, openVal, textVal;
    var cam, user, dup, large, inspected, explained, k;
    var modes = [
      ["none", MaskMode.NONE],
      ["add", MaskMode.ADD],
      ["subtract", MaskMode.SUBTRACT],
      ["intersect", MaskMode.INTERSECT],
      ["lighten", MaskMode.LIGHTEN],
      ["darken", MaskMode.DARKEN],
      ["difference", MaskMode.DIFFERENCE]
    ];
    var modeOps = [];

    // 1. Compiled fixture 1: shapes (rect, ellipse, Bezier path, open path), modes, solid/shape/text, setMask
    entry = fixture("shapes");
    comp = entry.comp;
    sentinel = entry.sentinel;
    batch = fixtures[0].batch;
    raw = apply(comp, batch);
    check(raw.indexOf('"status":"ok"') >= 0, "compiled maskShapesAndModes applied: " + raw);
    refs = references(raw);
    plate = app.project.layerByID(refs.plate);
    card = app.project.layerByID(refs.card);
    label = app.project.layerByID(refs.label);
    check(plate && plate.property(M.parade).numProperties === 3, "plate has 3 masks");
    check(card && card.property(M.parade).numProperties === 1, "shape layer has 1 mask");
    check(label && label.property(M.parade).numProperties === 1, "text layer has 1 mask");

    // Verify rect mask + setMask patch preserved untouched fields
    shapeVal = maskProp(plate, 1, M.shape).value;
    check(
      shapeVal.vertices.length === 4 && shapeVal.closed === true,
      "rect mask has 4 closed verts"
    );
    check(
      samePair(shapeVal.vertices[0], [40, 30]) && samePair(shapeVal.vertices[2], [360, 230]),
      "rect mask corners match layer-space px"
    );
    check(maskAtom(plate, 1).maskMode === MaskMode.LIGHTEN, "setMask patched mode to LIGHTEN");
    check(maskAtom(plate, 1).inverted === false, "setMask preserved inverted=false");
    check(
      samePair(maskProp(plate, 1, M.feather).value, [12, 8]),
      "setMask preserved feather [12,8]"
    );
    check(near(maskProp(plate, 1, M.expansion).value, 6), "setMask preserved expansion 6");
    check(near(maskProp(plate, 1, M.opacity).value, 70), "setMask patched opacity to 70");
    check(maskAtom(plate, 1).name === "Rect Patched", "setMask patched mask name");

    // Verify ellipse mask geometry (4 verts, 0.5523 tangent factor)
    ellipseVal = maskProp(plate, 2, M.shape).value;
    check(
      ellipseVal.vertices.length === 4 && ellipseVal.closed === true,
      "ellipse mask has 4 closed verts"
    );
    check(
      samePair(ellipseVal.vertices[0], [200, 50]) &&
        samePair(ellipseVal.vertices[1], [300, 100]) &&
        samePair(ellipseVal.vertices[2], [200, 150]) &&
        samePair(ellipseVal.vertices[3], [100, 100]),
      "ellipse vertices at top/right/bottom/left"
    );
    check(
      samePair(ellipseVal.outTangents[0], [55.23, 0]) &&
        samePair(ellipseVal.inTangents[1], [0, -27.615]),
      "ellipse tangent handles use 0.5523 factor"
    );
    check(maskAtom(plate, 2).maskMode === MaskMode.SUBTRACT, "ellipse mode SUBTRACT");
    check(maskAtom(plate, 2).inverted === true, "ellipse inverted true");
    check(near(maskProp(plate, 2, M.expansion).value, -4), "ellipse expansion -4");
    check(near(maskProp(plate, 2, M.opacity).value, 60), "ellipse opacity 60");

    // Verify custom Bezier path and open path without tangents
    pathVal = maskProp(plate, 3, M.shape).value;
    check(
      pathVal.vertices.length === 3 &&
        pathVal.closed === true &&
        samePair(pathVal.inTangents[0], [-10, 0]) &&
        samePair(pathVal.outTangents[2], [-10, 0]),
      "custom Bezier path preserves vertices and relative tangents"
    );
    check(maskAtom(plate, 3).maskMode === MaskMode.INTERSECT, "path mode INTERSECT");
    openVal = maskProp(card, 1, M.shape).value;
    check(
      openVal.vertices.length === 3 && openVal.closed === false,
      "open path mask on shape layer preserves closed=false"
    );
    check(maskAtom(card, 1).maskMode === MaskMode.NONE, "open path mode NONE");
    textVal = maskProp(label, 1, M.shape).value;
    check(textVal.vertices.length === 4 && textVal.closed === true, "rect mask on text layer ok");

    // Inspect maskItems on plate
    inspected = call("inspectLayers", { compId: comp.id, layerIds: [plate.id] });
    check(
      inspected.indexOf('"maskItems":{"complete":true') >= 0,
      "inspectLayers reports maskItems"
    );
    check(inspected.indexOf('"name":"Rect Patched"') >= 0, "maskItems reports patched name");
    check(inspected.indexOf('"mode":"lighten"') >= 0, "maskItems reports lighten mode");
    check(
      inspected.indexOf('"mode":"subtract","inverted":true') >= 0,
      "maskItems reports subtract+inverted"
    );
    check(
      inspected.indexOf('"vertices":3,"closed":true') >= 0,
      "maskItems reports path vertex count"
    );
    check(sentinelPreserved(comp, sentinel), "sentinel and selection preserved after fixture 1");

    // 2. Compiled fixture 2: setMaskKeys on all 4 properties + eases + removeMask
    entry = fixture("keys");
    comp = entry.comp;
    sentinel = entry.sentinel;
    batch = fixtures[1].batch;
    raw = apply(comp, batch);
    check(raw.indexOf('"status":"ok"') >= 0, "compiled maskWipeKeysAndRemove applied: " + raw);
    refs = references(raw);
    plate = app.project.layerByID(refs.plate);
    check(plate.property(M.parade).numProperties === 1, "removeMask removed temporary mask");
    check(maskAtom(plate, 1).name === "Wipe", "surviving mask is Wipe");
    check(maskProp(plate, 1, M.shape).numKeys === 2, "path has 2 keys");
    check(
      easeIs(
        maskProp(plate, 1, M.shape),
        1,
        KeyframeInterpolationType.LINEAR,
        KeyframeInterpolationType.BEZIER
      ) &&
        easeIs(
          maskProp(plate, 1, M.shape),
          2,
          KeyframeInterpolationType.BEZIER,
          KeyframeInterpolationType.LINEAR
        ),
      "path keys received easeOut and easeIn"
    );
    check(
      samePair(maskProp(plate, 1, M.shape).keyValue(2).vertices[1], [800, 200]),
      "path key 2 morphed rect to ellipse"
    );
    check(maskProp(plate, 1, M.feather).numKeys === 2, "feather has 2 keys");
    check(
      samePair(maskProp(plate, 1, M.feather).keyValue(2), [40, 20]) &&
        easeIs(
          maskProp(plate, 1, M.feather),
          1,
          KeyframeInterpolationType.LINEAR,
          KeyframeInterpolationType.LINEAR
        ) &&
        easeIs(
          maskProp(plate, 1, M.feather),
          2,
          KeyframeInterpolationType.BEZIER,
          KeyframeInterpolationType.BEZIER
        ),
      "feather keys default linear + ease applied on 2D property"
    );
    check(maskProp(plate, 1, M.opacity).numKeys === 2, "opacity has 2 keys");
    check(
      near(maskProp(plate, 1, M.opacity).keyValue(1), 0) &&
        easeIs(
          maskProp(plate, 1, M.opacity),
          1,
          KeyframeInterpolationType.HOLD,
          KeyframeInterpolationType.HOLD
        ),
      "opacity key 1 has hold ease"
    );
    check(maskProp(plate, 1, M.expansion).numKeys === 2, "expansion has 2 keys");
    check(
      near(maskProp(plate, 1, M.expansion).keyValue(1), -20) &&
        near(maskProp(plate, 1, M.expansion).keyValue(2), 12),
      "expansion key values written"
    );
    inspected = call("inspectLayers", { compId: comp.id, layerIds: [plate.id] });
    check(
      inspected.indexOf('"keyed":true,"expressionEnabled":false,"keys":2') >= 0,
      "inspectLayers reports keyed mask properties with key count"
    );
    check(sentinelPreserved(comp, sentinel), "sentinel preserved after fixture 2");

    // 3. All 7 MaskModes + inspected index stability after removeMask + setMaskKeys replace + duplicate
    entry = fixture("modes_and_existing");
    comp = entry.comp;
    sentinel = entry.sentinel;
    user = writeFixture(function () {
      var l = comp.layers.addShape();
      l.name = "Existing AV";
      return l;
    });
    for (k = 0; k < modes.length; k += 1) {
      modeOps[modeOps.length] = {
        op: "addMask",
        layer: { id: user.id },
        ref: "mode" + k,
        mask: {
          shape: { rect: { x: 0, y: 0, width: 100, height: 100 } },
          mode: modes[k][0],
          name: "Mode " + modes[k][0]
        }
      };
    }
    raw = handwritten(comp, modeOps);
    check(raw.indexOf('"status":"ok"') >= 0, "all 7 MaskModes added: " + raw);
    for (k = 0; k < modes.length; k += 1) {
      check(
        maskAtom(user, k + 1).maskMode === modes[k][1],
        "MaskMode " + modes[k][0] + " === " + modes[k][1]
      );
    }
    inspected = call("inspectLayers", { compId: comp.id, layerIds: [user.id] });
    for (k = 0; k < modes.length; k += 1) {
      check(
        inspected.indexOf('"mode":"' + modes[k][0] + '"') >= 0,
        "inspectLayers round-trips mode " + modes[k][0]
      );
    }

    // Remove index 1, then patch original index 2 (now native 1) + duplicate with addMask in one batch
    raw = handwritten(comp, [
      { op: "removeMask", layer: { id: user.id }, mask: { index: 1 } },
      { op: "setMask", layer: { id: user.id }, mask: { index: 2 }, patch: { opacity: 42 } },
      { op: "duplicate", layer: { id: user.id }, ref: "dup", name: "Duplicated" },
      {
        op: "addMask",
        layer: { ref: "dup" },
        ref: "dupMask",
        mask: { shape: { rect: { x: 10, y: 10, width: 80, height: 80 } }, name: "On Clone" }
      },
      { op: "setMask", layer: { ref: "dup" }, mask: { ref: "dupMask" }, patch: { opacity: 33 } }
    ]);
    check(
      raw.indexOf('"status":"ok"') >= 0,
      "remove index 1 + patch index 2 + duplicate addMask: " + raw
    );
    refs = references(raw);
    dup = app.project.layerByID(refs.dup);
    check(user.property(M.parade).numProperties === 6, "user has 6 masks after remove");
    check(
      maskAtom(user, 1).name === "Mode add" && near(maskProp(user, 1, M.opacity).value, 42),
      "inspected index 2 resolved to native 1 after index 1 removed"
    );
    check(dup && dup.property(M.parade).numProperties === 7, "clone kept 6 masks + 1 added = 7");
    check(
      maskAtom(dup, 7).name === "On Clone" && near(maskProp(dup, 7, M.opacity).value, 33),
      "addMask + setMask ref on duplicate resolved to native index 7"
    );

    // 4. Native refusals: keyed static write, expression-driven, locked mask, camera layer, >32 incomplete
    entry = fixture("refusals");
    comp = entry.comp;
    sentinel = entry.sentinel;
    user = writeFixture(function () {
      var l = comp.layers.addShape(),
        p = l.property(M.parade),
        a1,
        a2,
        a3;
      l.name = "Guarded masks";
      a1 = p.addProperty(M.atom);
      a1.name = "KeyedMask";
      a1.property(M.opacity).setValueAtTime(0, 50);
      a1.property(M.opacity).setValueAtTime(0.5, 100);
      a2 = p.addProperty(M.atom);
      a2.name = "ExprMask";
      a2.property(M.expansion).expression = "10";
      a3 = p.addProperty(M.atom);
      a3.name = "LockedMask";
      a3.locked = true;
      return l;
    });
    cam = writeFixture(function () {
      return comp.layers.addCamera("Test Cam", [960, 540]);
    });
    large = writeFixture(function () {
      var l = comp.layers.addShape(),
        p = l.property(M.parade),
        idx;
      l.name = "33 masks";
      for (idx = 0; idx < 33; idx += 1) p.addProperty(M.atom);
      return l;
    });
    // AE selects layers the fixtures add; put the sentinel selection back.
    writeFixture(function () {
      var k;
      for (k = 1; k <= comp.numLayers; k += 1) comp.layer(k).selected = false;
      sentinel.selected = true;
    });

    before = revision(comp);
    raw = handwritten(comp, [
      { op: "setMask", layer: { id: user.id }, mask: { index: 1 }, patch: { opacity: 80 } }
    ]);
    check(
      raw.indexOf('"code":"INVALID_VALUE"') >= 0 && revision(comp) === before,
      "setMask refuses keyed opacity before mutation: " + raw
    );

    // Patching an unkeyed property on the same keyed mask succeeds
    raw = handwritten(comp, [
      { op: "setMask", layer: { id: user.id }, mask: { index: 1 }, patch: { expansion: 5 } }
    ]);
    check(
      raw.indexOf('"status":"ok"') >= 0 && near(maskProp(user, 1, M.expansion).value, 5),
      "setMask allows unkeyed expansion on mask with keyed opacity"
    );

    // Replacing existing opacity keys via setMaskKeys succeeds
    raw = handwritten(comp, [
      {
        op: "setMaskKeys",
        layer: { id: user.id },
        mask: { index: 1 },
        property: "opacity",
        keys: [{ frame: 3, value: 90, ease: "linear" }]
      }
    ]);
    check(
      raw.indexOf('"status":"ok"') >= 0 &&
        maskProp(user, 1, M.opacity).numKeys === 1 &&
        near(maskProp(user, 1, M.opacity).keyValue(1), 90),
      "setMaskKeys replaces existing keys cleanly"
    );

    before = revision(comp);
    raw = handwritten(comp, [
      { op: "setMask", layer: { id: user.id }, mask: { index: 2 }, patch: { expansion: 15 } }
    ]);
    check(
      raw.indexOf('"code":"UNSUPPORTED"') >= 0 && revision(comp) === before,
      "setMask refuses expression-driven expansion: " + raw
    );
    raw = handwritten(comp, [
      {
        op: "setMaskKeys",
        layer: { id: user.id },
        mask: { index: 2 },
        property: "expansion",
        keys: [{ frame: 0, value: 15, ease: "linear" }]
      }
    ]);
    check(
      raw.indexOf('"code":"UNSUPPORTED"') >= 0 && revision(comp) === before,
      "setMaskKeys refuses expression-driven expansion: " + raw
    );

    raw = handwritten(comp, [
      { op: "setMask", layer: { id: user.id }, mask: { index: 3 }, patch: { opacity: 25 } }
    ]);
    check(
      raw.indexOf('"code":"LAYER_LOCKED"') >= 0 && revision(comp) === before,
      "setMask refuses locked mask before mutation: " + raw
    );

    raw = handwritten(comp, [
      {
        op: "addMask",
        layer: { id: cam.id },
        ref: null,
        mask: { shape: { rect: { x: 0, y: 0, width: 100, height: 100 } } }
      }
    ]);
    check(
      raw.indexOf('"code":"UNSUPPORTED"') >= 0 && revision(comp) === before,
      "addMask refuses camera layer before mutation: " + raw
    );

    raw = handwritten(comp, [{ op: "removeMask", layer: { id: large.id }, mask: { index: 1 } }]);
    check(
      raw.indexOf('"code":"LIMIT_EXCEEDED"') >= 0 && revision(comp) === before,
      "removeMask refuses >32 incomplete mask layer: " + raw
    );

    // Inspect camera (null), >32 incomplete, and explainLayers masks count
    inspected = call("inspectLayers", { compId: comp.id, layerIds: [cam.id, large.id] });
    check(inspected.indexOf('"maskItems":null') >= 0, "camera inspects maskItems: null");
    check(
      inspected.indexOf('"maskItems":{"complete":false,"items":[]}') >= 0,
      "33-mask layer inspects maskItems complete:false"
    );
    explained = call("explainLayers", { compId: comp.id, offset: 0, limit: 10 });
    check(explained.indexOf('"masks":33') >= 0, "explainLayers keeps masks count (33)");
    check(sentinelPreserved(comp, sentinel), "sentinel preserved after refusals");
  }
  try {
    require(app.project, "No project open");
    require(app.version.indexOf("26.") === 0 ||
      app.version.indexOf("27.") === 0, "Unsupported AE version: " + app.version);
    require(fixtures.length === 2, "Expected 2 compiled mask fixtures");
    originalIds = ids();
    originalQueue = app.project.renderQueue.numItems;
    for (i = 1; i <= app.project.numItems; i += 1) original["$" + app.project.item(i).id] = true;
    $.evalFile(new File(root + "/dist/ae-panel/jsx/host.jsx"));
    runAll();
  } catch (fatal) {
    failed += 1;
    lines[lines.length] = "FATAL: " + fatal;
  } finally {
    try {
      for (i = scratch.length - 1; i >= 0; i -= 1) removeScratch(scratch[i]);
      // Remove only newly created solid sources and empty new folders recorded by this run.
      for (i = app.project.numItems; i >= 1; i -= 1) {
        entry = app.project.item(i);
        if (
          !original["$" + entry.id] &&
          createdSources["$" + entry.id] &&
          entry.usedIn.length === 0
        )
          entry.remove();
      }
      for (i = app.project.numItems; i >= 1; i -= 1) {
        entry = app.project.item(i);
        if (
          !original["$" + entry.id] &&
          createdFolders["$" + entry.id] &&
          entry instanceof FolderItem &&
          entry.numItems === 0
        )
          entry.remove();
      }
      check(ids() === originalIds, "Project items restored exactly");
      check(app.project.renderQueue.numItems === originalQueue, "Render queue untouched");
    } catch (cleanError) {
      failed += 1;
      lines[lines.length] = "CLEANUP: " + cleanError;
    }
    $.global.AEMotionAgent = priorHost;
    var summary = passed + " passed, " + failed + " failed; AE " + app.version;
    if (lines.length > 0) summary += " | " + lines.join(" ; ");
    if (runner && typeof runner.report === "function") runner.report(failed === 0, summary);
  }
})();
