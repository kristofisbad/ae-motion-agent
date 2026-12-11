// Trusted Node-compiled shape modifier DATA plus fixed handwritten batches; no AI code.
// Stage 17 item 7 (D29): every native filter matchName and property matchName the
// host resolves, AE's own defaults, add/patch/key/remove through the host, the
// inspection readback and every refusal with nothing changed on refusal.
(function () {
  var runner = $.global.AE_SELFTEST,
    fixtures = /* @SHAPE_MODIFIER_PLANS@ */ [],
    specs = /* @SHAPE_MODIFIER_SPECS@ */ {},
    priorHost = $.global.AEMotionAgent,
    root = new File($.fileName).parent.parent.parent.fullName,
    nonce =
      new Date().getTime().toString(36) + "_" + Math.floor(Math.random() * 2147483647).toString(36),
    owner = "AEMotionAgentTest:v1 shapeModifiers=" + nonce,
    scratch = [],
    layers = [],
    observed = [],
    original = {},
    originalIds,
    passed = 0,
    failed = 0,
    lines = [],
    comp,
    i;
  function own(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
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
  function note(label) {
    observed[observed.length] = label;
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
      name;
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
    for (name in value)
      if (own(value, name)) values[values.length] = encode(name) + ":" + encode(value[name]);
    return "{" + values.join(",") + "}";
  }
  function call(method, params) {
    return $.global.AEMotionAgent.execute(
      encode({
        schemaVersion: 1,
        requestId: "shape_modifiers_native",
        method: method,
        params: params
      })
    );
  }
  function ok(out) {
    return out.indexOf('"status":"ok"') >= 0;
  }
  function code(out) {
    var match = /"code":"([A-Z_]+)"/.exec(out);
    return match ? match[1] : "";
  }
  function revision(targetComp) {
    var out = call("inspectComp", { compId: targetComp.id }),
      match = /"revision":"(r1-[A-Za-z0-9_-]+)"/.exec(out);
    require(ok(out) && match, "Native inspect failed: " + out);
    return match[1];
  }
  function createdId(out, ref) {
    var match = new RegExp('"' + ref + '":([0-9]+)').exec(out);
    require(match, "Missing created layer id for " + ref + ": " + out);
    return Number(match[1]);
  }
  function apply(targetComp, batch) {
    batch.compId = targetComp.id;
    batch.expectRevision = revision(targetComp);
    return call("applyBatch", { batch: batch });
  }
  function handwritten(targetComp, operations) {
    return apply(targetComp, {
      schemaVersion: 1,
      taskId: "shape_modifiers_handwritten",
      summary: "Handwritten shape modifier check",
      operations: operations
    });
  }
  function layerById(id) {
    var idx;
    for (idx = 1; idx <= comp.numLayers; idx += 1)
      if (comp.layer(idx).id === id) return comp.layer(idx);
    return null;
  }
  function errorText(err) {
    if (!err) return "unknown";
    if (typeof err.description === "string" && err.description.length > 0) return err.description;
    if (typeof err.message === "string" && err.message.length > 0) return err.message;
    return String(err);
  }
  // Cleanup runs after any exception and has to finish every item even when one
  // removal throws, so each one is guarded on its own.
  function cleanupLayers() {
    var idx, layer;
    for (idx = layers.length - 1; idx >= 0; idx -= 1) {
      layer = layers[idx];
      try {
        if (layer && layer.containingComp === comp) layer.remove();
      } catch (layerError) {
        failed += 1;
        lines[lines.length] = "Layer cleanup failed: " + errorText(layerError);
      }
    }
  }
  function cleanupScratch() {
    var idx, item;
    for (idx = scratch.length - 1; idx >= 0; idx -= 1) {
      item = scratch[idx];
      try {
        if (item.comment !== owner || item.usedIn.length !== 0) {
          failed += 1;
          lines[lines.length] = "Scratch comp is not the unused owned item: " + item.name;
          continue;
        }
        item.remove();
      } catch (compError) {
        failed += 1;
        lines[lines.length] = "Scratch comp cleanup failed: " + errorText(compError);
      }
    }
  }
  // A failing matchName must name the real children in one run.
  function dumpChildren(item, label) {
    var names = [],
      idx,
      child;
    for (idx = 1; idx <= item.numProperties; idx += 1) {
      child = item.property(idx);
      names[names.length] = child && child.matchName ? child.matchName : "?";
    }
    note(label + " children: " + names.join(", "));
  }
  function paramProperty(item, param) {
    var holder = item,
      idx;
    for (idx = 0; idx < param.prop.length - 1; idx += 1) {
      holder = item.property(param.prop[idx]);
      if (!holder) return null;
    }
    return holder.property(param.prop[param.prop.length - 1]);
  }
  function refusal(targetComp, operations, expected, label, before) {
    var out = handwritten(targetComp, operations);
    check(
      code(out) === expected &&
        out.indexOf('"partialChanges":false') >= 0 &&
        revision(targetComp) === before,
      label + " refused " + expected + " before mutation: " + out.substr(0, 300)
    );
  }
  function enumKeys(values) {
    var keys = [],
      key;
    for (key in values) if (own(values, key)) keys[keys.length] = key;
    return keys;
  }
  function near(a, b) {
    return typeof a === "number" && Math.abs(a - b) < 0.001;
  }
  // 1. The native filter and property matchNames, and AE's own defaults.
  function probeType(type) {
    var spec = specs[type],
      layer,
      before,
      item,
      key,
      param,
      property,
      value,
      keys,
      keysIndex,
      other;
    if (!spec) {
      check(false, "contract spec for " + type);
      return;
    }
    layer = comp.layers.addShape();
    layer.comment = owner;
    layers[layers.length] = layer;
    before = layer.property("ADBE Root Vectors Group").numProperties;
    app.beginUndoGroup("AE Motion Agent shape modifier probe");
    try {
      item = layer.property("ADBE Root Vectors Group").addProperty(spec.matchName);
    } catch (addError) {
      item = null;
      note(type + " addProperty threw: " + errorText(addError));
    } finally {
      app.endUndoGroup();
    }
    check(
      item !== null && item.matchName === spec.matchName,
      type + " native matchName is " + spec.matchName
    );
    if (!item) return;
    check(
      layer.property("ADBE Root Vectors Group").numProperties === before + 1 &&
        layer.property("ADBE Root Vectors Group").property(before + 1).matchName === spec.matchName,
      type + " appends at the end of the group contents"
    );
    dumpChildren(item, type);
    for (key in spec.params)
      if (own(spec.params, key)) {
        param = spec.params[key];
        property = paramProperty(item, param);
        check(
          !!property,
          type + "." + key + " property " + param.prop[param.prop.length - 1] + " exists"
        );
        if (!property) continue;
        check(
          property.matchName === param.prop[param.prop.length - 1],
          type +
            "." +
            key +
            " resolves to native matchName " +
            param.prop[param.prop.length - 1] +
            " (got " +
            property.matchName +
            ")"
        );
        value = property.value;
        if (param.kind === "enum") {
          check(
            value === param.values[param.default],
            type + "." + key + " defaults to " + param.default + " (" + value + ")"
          );
          // AE numbers popup items in UI list order: every declared number has to
          // read back, so the order is confirmed natively instead of assumed.
          keys = enumKeys(param.values);
          for (keysIndex = 0; keysIndex < keys.length; keysIndex += 1) {
            other = keys[keysIndex];
            app.beginUndoGroup("AE Motion Agent shape modifier enum probe");
            try {
              property.setValue(param.values[other]);
              check(
                property.value === param.values[other],
                type +
                  "." +
                  key +
                  " writes " +
                  other +
                  " as " +
                  param.values[other] +
                  " (got " +
                  property.value +
                  ")"
              );
            } catch (enumError) {
              check(false, type + "." + key + " enum write " + other + ": " + errorText(enumError));
            } finally {
              app.endUndoGroup();
            }
          }
          app.beginUndoGroup("AE Motion Agent shape modifier enum restore");
          try {
            property.setValue(param.values[param.default]);
          } catch (restoreError) {
            check(false, type + "." + key + " enum restore: " + errorText(restoreError));
          } finally {
            app.endUndoGroup();
          }
        } else if (param.kind === "pair") {
          check(
            value instanceof Array &&
              near(value[0], param.default[0]) &&
              near(value[1], param.default[1]),
            type +
              "." +
              key +
              " defaults to [" +
              param.default[0] +
              ", " +
              param.default[1] +
              "] (got [" +
              (value instanceof Array ? value.join(", ") : value) +
              "])"
          );
        } else {
          check(
            near(value, param.default),
            type + "." + key + " defaults to " + param.default + " (got " + value + ")"
          );
        }
      }
  }
  try {
    require(runner &&
      runner.unattended &&
      app.project &&
      /^2[67]\./.test(app.version), "Guarded existing AE 2026 or 2027 required");
    require(fixtures.length === 2, "Generate the trusted shape modifier fixtures first");
    require(app.project.numItems <= 10000, "Bounded harness inventory");
    originalIds = ids();
    for (i = 1; i <= app.project.numItems; i += 1)
      original["$" + app.project.item(i).id] = app.project.item(i).comment;
    $.evalFile(new File(root + "/dist/ae-panel/jsx/host.jsx"));
    app.beginUndoGroup("AE Motion Agent shape modifier scratch comp");
    try {
      comp = app.project.items.addComp(
        "AE Motion Agent shapeModifiers " + nonce,
        1920,
        1080,
        1,
        2,
        30
      );
      comp.comment = owner;
      scratch[scratch.length] = comp;
    } finally {
      app.endUndoGroup();
    }
    require(comp instanceof CompItem, "Scratch comp created");

    // 1. Native matchNames and defaults for every supported modifier.
    var type;
    for (type in specs) if (own(specs, type)) probeType(type);

    // 2. The compiled mixed fixture: add, patch with keys, remove.
    var mixed = apply(comp, fixtures[0].batch);
    require(ok(mixed), "Compiled mixed shape modifier fixture applied: " + mixed.substr(0, 400));
    var mixedLayer = layerById(createdId(mixed, "badge")),
      mixedRoot = mixedLayer.property("ADBE Root Vectors Group"),
      mixedRepeater = mixedRoot.property(2),
      mixedOffset = mixedRepeater.property("ADBE Vector Repeater Offset"),
      mixedAnchor = mixedRepeater
        .property("ADBE Vector Repeater Transform")
        .property("ADBE Vector Repeater Anchor").value;
    check(
      mixedRoot.numProperties === 2 && mixedRepeater.matchName === specs.repeater.matchName,
      "Mixed fixture appended the repeater at the end of the root contents"
    );
    check(
      near(mixedRepeater.property("ADBE Vector Repeater Copies").value, 6) &&
        near(
          mixedRepeater
            .property("ADBE Vector Repeater Transform")
            .property("ADBE Vector Repeater Opacity 2").value,
          15
        ),
      "Mixed fixture wrote copies and end opacity natively"
    );
    check(
      mixedAnchor instanceof Array && near(mixedAnchor[0], 10) && near(mixedAnchor[1], 20),
      "Mixed fixture wrote the repeater transform anchor natively (" +
        mixedAnchor[0] +
        "," +
        mixedAnchor[1] +
        ")"
    );
    check(
      mixedRepeater.property("ADBE Vector Repeater Order").value ===
        specs.repeater.params.composite.values.above,
      "Mixed fixture set Composite above natively"
    );
    check(
      mixedOffset.numKeys === 2 && near(mixedOffset.keyValue(2), 60),
      "Mixed fixture keyed the repeater offset (2 keys, last 60)"
    );
    check(
      mixedRoot.property(1).property("ADBE Vectors Group").numProperties === 2,
      "Mixed fixture removed Round Corners from the shape group"
    );
    var mixedInspection = call("inspectLayers", {
      compId: comp.id,
      layerIds: [mixedLayer.id]
    });
    check(
      mixedInspection.indexOf('"type":"repeater"') >= 0 &&
        mixedInspection.indexOf('"copies":{"value":6') >= 0 &&
        mixedInspection.indexOf('"composite":{"value":"above"') >= 0 &&
        mixedInspection.indexOf('"anchor":{"value":[10,20]') >= 0 &&
        mixedInspection.indexOf('"offset":{"value":0,"keyed":true') >= 0 &&
        mixedInspection.indexOf('"keys":2') >= 0,
      "Inspection reports the repeater type, params and the keyed offset: " +
        mixedInspection.substr(0, 400)
    );
    check(
      mixedInspection.indexOf(specs.roundCorners.matchName) === -1,
      "Inspection no longer lists the removed Round Corners"
    );

    // 3. The compiled static fixture: every remaining type, order preserved.
    var statics = apply(comp, fixtures[1].batch);
    require(ok(statics), "Compiled static shape modifier fixture applied: " +
      statics.substr(0, 400));
    var staticLayer = layerById(createdId(statics, "badge")),
      staticRoot = staticLayer.property("ADBE Root Vectors Group");
    // The static plan adds: offsetPaths, twist, zigZag, puckerBloat, mergePaths, wigglePaths.
    check(staticRoot.numProperties === 7, "Static fixture holds the group and six modifiers");
    note("static root matchNames: " + staticRoot.property(1).matchName);
    check(
      staticRoot.property(2).matchName === specs.offsetPaths.matchName &&
        staticRoot.property(3).matchName === specs.twist.matchName &&
        staticRoot.property(4).matchName === specs.zigZag.matchName &&
        staticRoot.property(5).matchName === specs.puckerBloat.matchName &&
        staticRoot.property(6).matchName === specs.mergePaths.matchName &&
        staticRoot.property(7).matchName === specs.wigglePaths.matchName,
      "Static fixture kept the planned modifier order"
    );
    check(
      near(staticRoot.property(2).property("ADBE Vector Offset Amount").value, 40),
      "Static fixture patched the offset amount to 40"
    );
    check(
      staticRoot.property(2).property("ADBE Vector Offset Line Join").value ===
        specs.offsetPaths.params.lineJoin.values.miter &&
        near(staticRoot.property(2).property("ADBE Vector Offset Miter Limit").value, 8),
      "Static fixture set the miter join and limit"
    );
    check(
      staticRoot.property(5).property("ADBE Vector PuckerBloat Amount").value === -35,
      "Static fixture set Pucker & Bloat to -35"
    );
    check(
      staticRoot.property(6).property("ADBE Vector Merge Type").value ===
        specs.mergePaths.params.mode.values.add,
      "Static fixture set the merge mode to add"
    );
    check(
      staticRoot.property(7).property("ADBE Vector Roughen Points").value ===
        specs.wigglePaths.params.points.values.smooth &&
        near(staticRoot.property(7).property("ADBE Vector Random Seed").value, 7),
      "Static fixture set the wiggle points and random seed"
    );
    var twistAngle = staticRoot.property(3).property("ADBE Vector Twist Angle");
    check(
      twistAngle.numKeys === 2 && near(twistAngle.keyValue(2), 180),
      "Static fixture keyed the twist angle"
    );
    var staticInspection = call("inspectLayers", {
      compId: comp.id,
      layerIds: [staticLayer.id]
    });
    check(
      staticInspection.indexOf('"mode":{"value":"add"') >= 0 &&
        staticInspection.indexOf('"points":{"value":"smooth"') >= 0 &&
        staticInspection.indexOf('"lineJoin":{"value":"miter"') >= 0 &&
        staticInspection.indexOf('"angle":{"value":0,"keyed":true') >= 0 &&
        staticInspection.indexOf('"keys":2') >= 0,
      "Inspection reports named enums and the keyed angle: " + staticInspection.substr(0, 400)
    );

    // 4. Refusals: every one before mutation, with the native state unchanged.
    var before = revision(comp),
      staticCount = staticRoot.numProperties,
      refused = staticLayer;
    refusal(
      comp,
      [
        {
          op: "addShapeModifier",
          layer: { id: refused.id },
          group: [],
          type: "repeater",
          params: { speed: 2 }
        }
      ],
      "UNSUPPORTED",
      "Unknown param",
      before
    );
    refusal(
      comp,
      [
        {
          op: "addShapeModifier",
          layer: { id: refused.id },
          group: [],
          type: "puckerBloat",
          params: { amount: 500 }
        }
      ],
      "INVALID_VALUE",
      "Amount above 100",
      before
    );
    refusal(
      comp,
      [
        {
          op: "addShapeModifier",
          layer: { id: refused.id },
          group: [1, 1],
          type: "repeater",
          params: {}
        }
      ],
      "PROPERTY_NOT_FOUND",
      "Group path into geometry",
      before
    );
    refusal(
      comp,
      [
        {
          op: "setShapeModifier",
          layer: { id: refused.id },
          vector: [2],
          type: "twist",
          params: { angle: 10 }
        }
      ],
      "INVALID_VALUE",
      "Wrong type for the addressed modifier",
      before
    );
    refusal(
      comp,
      [
        {
          op: "setShapeModifier",
          layer: { id: refused.id },
          vector: [2],
          type: "offsetPaths",
          params: { lineJoin: "round", miterLimit: 6 }
        }
      ],
      "INVALID_VALUE",
      "Miter limit under a round join",
      before
    );
    refusal(
      comp,
      [
        {
          op: "removeShapeModifier",
          layer: { id: refused.id },
          vector: [1]
        }
      ],
      "INVALID_VALUE",
      "Remove a shape group",
      before
    );
    refusal(
      comp,
      [
        {
          op: "addShapeModifier",
          layer: { id: refused.id },
          group: [],
          type: "spherify",
          params: {}
        }
      ],
      "INVALID_VALUE",
      "Unknown modifier type",
      before
    );
    check(staticRoot.numProperties === staticCount, "Refusals left the modifier count unchanged");

    // 5. A static write over a keyed param refuses too.
    before = revision(comp);
    refusal(
      comp,
      [
        {
          op: "setShapeModifier",
          layer: { id: refused.id },
          vector: [3],
          type: "twist",
          params: { angle: 45 }
        }
      ],
      "INVALID_VALUE",
      "Static write over a keyed angle",
      before
    );
  } catch (error) {
    failed += 1;
    lines[lines.length] = errorText(error);
  } finally {
    try {
      app.beginUndoGroup("AE Motion Agent shape modifier cleanup");
      try {
        cleanupLayers();
        cleanupScratch();
      } finally {
        app.endUndoGroup();
      }
    } catch (cleanError) {
      failed += 1;
      lines[lines.length] = "Cleanup failed: " + errorText(cleanError);
    } finally {
      $.global.AEMotionAgent = priorHost;
    }
  }
  if (typeof originalIds === "string") {
    check(ids() === originalIds, "Original project inventory preserved");
    for (i = 1; i <= app.project.numItems; i += 1) {
      var after = app.project.item(i);
      check(
        original["$" + after.id] === after.comment,
        "Original project item comment preserved " + after.id + " " + after.name
      );
    }
  }
  var evidence = new File(
    new File($.fileName).parent.fullName + "/shape-modifiers-native-readback.txt"
  );
  evidence.encoding = "UTF-8";
  if (evidence.open("w")) {
    evidence.write(observed.concat(lines).join("\n") + "\n");
    evidence.close();
  }
  runner.report(failed === 0, passed + " passed, " + failed + " failed; AE " + app.version, lines);
})();
