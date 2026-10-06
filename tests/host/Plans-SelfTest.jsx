// Node inserts trusted compiler DATA into this fixed ES3 harness. No AI code.
// One owner-ready session; scratch only, no empty/unsaved-project gate.
(function () {
  var runner = $.global.AE_SELFTEST,
    fixtures = /* @COMPILED_PLANS@ */ [],
    originalHost = $.global.AEMotionAgent,
    root = new File($.fileName).parent.parent.parent.fullName,
    nonce =
      new Date().getTime().toString(36) + "_" + Math.floor(Math.random() * 2147483647).toString(36),
    owner = "AEMotionAgentTest:v1 stage2=" + nonce,
    scratch = [],
    passed = 0,
    failed = 0,
    lines = [],
    originalItems,
    originalQueue,
    i,
    j,
    entry,
    comp,
    batch,
    raw,
    refs,
    layer,
    op,
    property,
    time,
    keyIndex,
    incoming,
    outgoing;
  function require(condition, label) {
    if (!condition) throw new Error(label);
  }
  function check(condition, label) {
    if (condition) passed += 1;
    else {
      failed += 1;
      lines[lines.length] = label;
    }
  }
  function near(a, b) {
    return Math.abs(a - b) < 0.00001;
  }
  function same(value, expected) {
    var i;
    if (expected instanceof Array) {
      if (!(value instanceof Array) || value.length < expected.length) return false;
      for (i = 0; i < expected.length; i += 1) if (!near(value[i], expected[i])) return false;
      return true;
    }
    return near(value, expected);
  }
  function ids() {
    var result = [],
      i;
    for (i = 1; i <= app.project.numItems; i += 1) result[result.length] = app.project.item(i).id;
    return result.join(",");
  }
  function encode(value) {
    var result = [],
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
      for (i = 0; i < value.length; i += 1) result[result.length] = encode(value[i]);
      return "[" + result.join(",") + "]";
    }
    for (key in value)
      if (Object.prototype.hasOwnProperty.call(value, key))
        result[result.length] = encode(key) + ":" + encode(value[key]);
    return "{" + result.join(",") + "}";
  }
  function call(method, params) {
    return $.global.AEMotionAgent.execute(
      encode({ schemaVersion: 1, requestId: "stage2_native", method: method, params: params })
    );
  }
  function revision(comp) {
    var raw = call("inspectComp", { compId: comp.id }),
      match = /"revision":"(r1-[A-Za-z0-9_-]+)"/.exec(raw);
    require(raw.indexOf('"status":"ok"') >= 0 && match, "Inspect/revision failed: " + raw);
    return match[1];
  }
  function createdRefs(raw) {
    var match = /"createdRefs":\{([^}]+)\}/.exec(raw),
      refs = {},
      pattern = /"([A-Za-z][A-Za-z0-9_-]*)":([0-9]+)/g,
      entry;
    require(match, "Missing created native refs: " + raw);
    while ((entry = pattern.exec(match[1])) !== null) refs[entry[1]] = Number(entry[2]);
    return refs;
  }
  function target(refs, target, comp) {
    var id = target.id,
      layer;
    if (typeof id === "undefined") id = refs[target.ref];
    layer = app.project.layerByID(id);
    require(layer && layer.containingComp.id === comp.id, "Native created layer ID disappeared.");
    return layer;
  }
  function fixtureWrite(run) {
    app.beginUndoGroup("AE Motion Agent plan fixture");
    try {
      return run();
    } finally {
      app.endUndoGroup();
    }
  }
  function createComp(label) {
    return fixtureWrite(function () {
      var comp = app.project.items.addComp(
        "AE Motion Agent plan " + label + " " + nonce,
        1920,
        1080,
        1,
        2,
        30
      );
      scratch[scratch.length] = comp;
      comp.comment = owner;
      return comp;
    });
  }
  function apply(comp, batch) {
    // Bind only the target fence to the fresh isolated native comp. Operation
    // data are byte-for-byte compiler output; no JSX-side plan compilation.
    batch.compId = comp.id;
    batch.expectRevision = revision(comp);
    return call("applyBatch", { batch: batch });
  }
  function removeScratch(comp) {
    var i, item;
    require(comp.comment === owner &&
      comp.width === 1920 &&
      comp.height === 1080 &&
      near(comp.frameRate, 30) &&
      near(comp.duration, 2), "Scratch ownership/settings changed; retained.");
    for (i = 1; i <= app.project.renderQueue.numItems; i += 1)
      require(app.project.renderQueue.item(i).comp.id !==
        comp.id, "Scratch comp is queued; retained.");
    for (i = 1; i <= app.project.numItems; i += 1) {
      item = app.project.item(i);
      if (item instanceof CompItem && item.id !== comp.id)
        for (var j = 1; j <= item.numLayers; j += 1)
          require(!item.layer(j).source ||
            item.layer(j).source.id !== comp.id, "Scratch comp has external use; retained.");
    }
    comp.remove();
  }
  try {
    require(app.project &&
      /^26\./.test(app.version), "Exactly one existing AE 2026 project API is required.");
    require(fixtures.length === 7, "Generate the seven trusted compiled fixtures first.");
    originalItems = ids();
    originalQueue = app.project.renderQueue.numItems;
    $.evalFile(new File(root + "/dist/ae-panel/jsx/host.jsx"));
    for (i = 0; i < fixtures.length; i += 1) {
      entry = fixtures[i];
      comp = createComp(entry.name);
      batch = entry.batch;
      raw = apply(comp, batch);
      require(raw.indexOf('"status":"ok"') >= 0, entry.name + " apply failed: " + raw);
      refs = createdRefs(raw);
      check(
        raw.indexOf('"completedOperations":' + batch.operations.length) >= 0,
        entry.name + " completion count"
      );
      if (entry.name === "textEdits") {
        layer = target(refs, { ref: "title" }, comp);
        property = layer.property("ADBE Text Properties").property("ADBE Text Document");
        check(
          property.numKeys === 0 && !property.expressionEnabled,
          "Static Source Text stays unkeyed and expression-free"
        );
        check(property.value.text === "WELCOME \u2713 \u65e5\u672c", "Unicode replacement text");
        check(
          near(property.value.fontSize, 96) &&
            property.value.font === batch.operations[0].style.font,
          "Patched exact font and size"
        );
        check(
          same(property.value.fillColor, [1, 128 / 255, 0]) &&
            property.value.applyFill &&
            !property.value.applyStroke,
          "Fill patch and unrequested stroke preserved"
        );
        check(layer.name === "Welcome title", "Explicit native rename");
        check(
          layer.comment.indexOf("AEMotionAgent:v1 task=" + batch.taskId) >= 0,
          "Text edits preserve ownership comment"
        );
        check(
          same(layer.property("ADBE Transform Group").property("ADBE Position").value, [960, 700]),
          "Text edits preserve position"
        );
        check(
          layer.index === 1 && comp.layer(2).id === refs.card && comp.numLayers === 2,
          "Final one-based order after creation and deletion"
        );
        check(!app.project.layerByID(refs.temporary), "Deleted temporary ID stays absent");
        check(comp.selectedLayers.length === 0, "Creation/order preserve original empty selection");
        continue;
      }
      for (j = 0; j < batch.operations.length; j += 1) {
        op = batch.operations[j];
        if (op.op === "createText" || op.op === "createShape") {
          layer = target(refs, { ref: op.ref }, comp);
          check(
            layer.comment.indexOf("AEMotionAgent:v1 task=" + batch.taskId) >= 0,
            entry.name + " ownership " + op.ref
          );
          check(layer.name === op.name, entry.name + " name " + op.ref);
          if (op.op === "createText") {
            property = layer.property("ADBE Text Properties").property("ADBE Text Document").value;
            check(
              property.text === op.text &&
                property.font === op.style.font &&
                near(property.fontSize, op.style.size),
              entry.name + " text/style"
            );
            check(same(property.fillColor, op.style.fill), entry.name + " text fill");
          }
        } else if (op.op === "setParent") {
          layer = target(refs, op.layer, comp);
          check(
            layer.parent && layer.parent.id === refs[op.parent.ref],
            entry.name + " native parent ID"
          );
          check(
            same(layer.property("ADBE Transform Group").property("ADBE Position").value, [60, 50]),
            entry.name + " local position preserved"
          );
        } else {
          layer = target(refs, op.layer, comp);
          property = layer.property(op.path[0]).property(op.path[1]);
          if (op.op === "setProperty")
            check(same(property.value, op.value), entry.name + " static " + op.path[1]);
          else if (op.op === "setKeyframes") {
            check(property.numKeys === op.keys.length, entry.name + " key count " + op.path[1]);
            for (var k = 0; k < op.keys.length; k += 1) {
              time = op.keys[k].frame * comp.frameDuration;
              keyIndex = property.nearestKeyIndex(time);
              check(
                near(property.keyTime(keyIndex), time) &&
                  same(property.keyValue(keyIndex), op.keys[k].value),
                entry.name + " frame/value " + op.keys[k].frame
              );
              incoming = KeyframeInterpolationType.LINEAR;
              outgoing = incoming;
              if (op.keys[k].interpolation === "hold") {
                incoming = KeyframeInterpolationType.HOLD;
                outgoing = incoming;
              }
              if (op.keys[k].interpolation === "bezier") {
                if (op.keys[k].inInterpolation === "bezier")
                  incoming = KeyframeInterpolationType.BEZIER;
                if (op.keys[k].outInterpolation === "bezier")
                  outgoing = KeyframeInterpolationType.BEZIER;
                check(
                  property.keyInTemporalEase(keyIndex).length === op.keys[k].incoming.length &&
                    property.keyOutTemporalEase(keyIndex).length === op.keys[k].outgoing.length,
                  entry.name + " temporal ease dimensions"
                );
                if (incoming === KeyframeInterpolationType.BEZIER)
                  for (var d = 0; d < op.keys[k].incoming.length; d += 1)
                    check(
                      near(
                        property.keyInTemporalEase(keyIndex)[d].influence,
                        op.keys[k].incoming[d].influence
                      ) &&
                        near(
                          property.keyInTemporalEase(keyIndex)[d].speed,
                          op.keys[k].incoming[d].speed
                        ),
                      entry.name + " incoming ease dimension " + d
                    );
                if (outgoing === KeyframeInterpolationType.BEZIER)
                  for (var e = 0; e < op.keys[k].outgoing.length; e += 1)
                    check(
                      near(
                        property.keyOutTemporalEase(keyIndex)[e].influence,
                        op.keys[k].outgoing[e].influence
                      ) &&
                        near(
                          property.keyOutTemporalEase(keyIndex)[e].speed,
                          op.keys[k].outgoing[e].speed
                        ),
                      entry.name + " outgoing ease dimension " + e
                    );
              }
              check(
                property.keyInInterpolationType(keyIndex) === incoming &&
                  property.keyOutInterpolationType(keyIndex) === outgoing,
                entry.name + " native interpolation"
              );
            }
          }
        }
      }
      raw = call("inspectLayers", { compId: comp.id, layerIds: [comp.layer(1).id] });
      check(
        raw.indexOf('"status":"ok"') >= 0 &&
          raw.indexOf('"rovingKeys":false') >= 0 &&
          raw.indexOf('"canVaryOverTime":true') >= 0,
        entry.name + " detailed compiler capabilities"
      );
    }
    // An implicitly named unowned scratch text proves edits do not take over
    // ownership, silently rename, or reset unspecified document styles.
    comp = createComp("implicitText");
    layer = fixtureWrite(function () {
      var layer = comp.layers.addText("Native initial"),
        source = layer.property("ADBE Text Properties").property("ADBE Text Document"),
        doc = source.value;
      layer.comment = "Scratch unowned text sentinel";
      doc.tracking = 77;
      doc.applyFill = false;
      doc.applyStroke = true;
      doc.strokeWidth = 3;
      source.setValue(doc);
      return layer;
    });
    var preservedName = layer.name,
      preservedFont = layer.property("ADBE Text Properties").property("ADBE Text Document")
        .value.font;
    batch = {
      schemaVersion: 1,
      taskId: "implicit_text",
      summary: "Preserve unrequested text state",
      compId: comp.id,
      expectRevision: revision(comp),
      operations: [
        { op: "setText", layer: { id: layer.id }, text: "Native replacement" },
        { op: "setTextStyle", layer: { id: layer.id }, style: { size: 72 } }
      ]
    };
    raw = apply(comp, batch);
    require(raw.indexOf('"status":"ok"') >= 0, "Implicit text edit failed: " + raw);
    property = layer.property("ADBE Text Properties").property("ADBE Text Document");
    check(
      layer.name === preservedName && layer.comment === "Scratch unowned text sentinel",
      "Unowned implicit name/comment preserved"
    );
    check(
      property.value.text === "Native replacement" && near(property.value.fontSize, 72),
      "Unowned explicit text/style edit"
    );
    check(
      property.value.font === preservedFont && near(property.value.tracking, 77),
      "Unrequested native font/tracking preserved"
    );
    check(
      !property.value.applyFill &&
        property.value.applyStroke &&
        near(property.value.strokeWidth, 3),
      "Unrequested fill/stroke state preserved"
    );
    batch.operations = [
      { op: "setTextStyle", layer: { id: layer.id }, style: { fill: [1, 0, 0] } }
    ];
    raw = apply(comp, batch);
    require(raw.indexOf('"status":"ok"') >= 0, "Fill-only text patch failed: " + raw);
    check(
      property.value.applyFill &&
        same(property.value.fillColor, [1, 0, 0]) &&
        property.value.applyStroke &&
        near(property.value.strokeWidth, 3),
      "Fill patch enables fill without removing stroke"
    );
    // Exercise new refusal paths against only this run's scratch text/shape.
    comp = scratch[5];
    layer = comp.layer(1);
    fixtureWrite(function () {
      comp.layer(2).selected = true;
      layer.selected = true;
    });
    var selectedFirst = comp.selectedLayers[0].id,
      selectedSecond = comp.selectedLayers[1].id;
    batch = {
      schemaVersion: 1,
      taskId: "order_selection",
      summary: "Order preserves selected IDs",
      compId: comp.id,
      expectRevision: revision(comp),
      operations: [{ op: "setOrder", layer: { id: layer.id }, index: 2 }]
    };
    raw = apply(comp, batch);
    require(raw.indexOf('"status":"ok"') >= 0, "Selected order failed: " + raw);
    check(
      layer.index === 2 &&
        comp.selectedLayers.length === 2 &&
        comp.selectedLayers[0].id === selectedFirst &&
        comp.selectedLayers[1].id === selectedSecond,
      "Reorder preserves captured selected IDs/order"
    );
    batch.operations = [{ op: "setOrder", layer: { id: layer.id }, index: 1 }];
    raw = apply(comp, batch);
    require(raw.indexOf('"status":"ok"') >= 0 &&
      layer.index === 1, "Restore fixture order failed: " + raw);
    property = layer.property("ADBE Text Properties").property("ADBE Text Document");
    fixtureWrite(function () {
      property.expression = "value";
      property.expressionEnabled = true;
    });
    batch = {
      schemaVersion: 1,
      taskId: "text_refusal",
      summary: "Static text refusal check",
      compId: comp.id,
      expectRevision: revision(comp),
      operations: [{ op: "setText", layer: { id: layer.id }, text: "Refused" }]
    };
    raw = apply(comp, batch);
    check(
      raw.indexOf('"code":"UNSUPPORTED"') >= 0 &&
        property.expressionEnabled &&
        property.value.text === "WELCOME \u2713 \u65e5\u672c",
      "Expression-driven text refuses without disabling expression"
    );
    fixtureWrite(function () {
      property.expression = "";
      property.setValueAtTime(0, property.value);
    });
    batch.operations = [{ op: "setTextStyle", layer: { id: layer.id }, style: { size: 72 } }];
    raw = apply(comp, batch);
    check(
      raw.indexOf('"code":"INVALID_VALUE"') >= 0 &&
        property.numKeys === 1 &&
        near(property.keyValue(1).fontSize, 96),
      "Keyed Source Text style refusal preserves keys"
    );
    batch.operations = [{ op: "setText", layer: { id: comp.layer(2).id }, text: "Wrong type" }];
    raw = apply(comp, batch);
    check(
      raw.indexOf('"code":"UNSUPPORTED"') >= 0 && comp.numLayers === 2,
      "Shape text edit refuses"
    );
    batch.operations = [{ op: "setOrder", layer: { id: layer.id }, index: 3 }];
    raw = apply(comp, batch);
    check(
      raw.indexOf('"code":"INVALID_VALUE"') >= 0 && layer.index === 1,
      "Out-of-range order refuses before moving layers"
    );
    // Prove ownership enforcement and selected deletion using only new scratch
    // artwork. A scratch comment deliberately stands in for unowned content.
    comp = scratch[0];
    layer = comp.layer(1);
    fixtureWrite(function () {
      layer.comment = "Scratch unowned deletion sentinel";
    });
    batch = {
      schemaVersion: 1,
      taskId: "delete_test",
      summary: "Owned delete check",
      compId: comp.id,
      expectRevision: revision(comp),
      operations: [{ op: "delete", layer: { id: layer.id } }]
    };
    raw = apply(comp, batch);
    check(
      raw.indexOf('"code":"UNSUPPORTED"') >= 0 && comp.numLayers === 1,
      "Unowned deletion refused"
    );
    fixtureWrite(function () {
      layer.comment = "Scratch note\nAEMotionAgent:v1 task=delete_test";
      layer.selected = true;
    });
    raw = apply(comp, batch);
    check(raw.indexOf('"status":"ok"') >= 0 && comp.numLayers === 0, "Owned selected deletion");
  } catch (error) {
    failed += 1;
    lines[lines.length] = error.description || "Unexpected native plan test failure.";
  } finally {
    // Restore the panel's prior module, never leave test host code adopted by a
    // live panel. Its old revision was invalidated by the scratch project edits.
    $.global.AEMotionAgent = originalHost;
    try {
      if (scratch.length > 0)
        fixtureWrite(function () {
          for (var i = scratch.length - 1; i >= 0; i -= 1) removeScratch(scratch[i]);
        });
      if (typeof originalItems === "string")
        check(
          ids() === originalItems && app.project.renderQueue.numItems === originalQueue,
          "Original item IDs and render queue preserved"
        );
    } catch (cleanupError) {
      failed += 1;
      lines[lines.length] = cleanupError.description || "Scratch cleanup refused; retained.";
    }
  }
  if (runner)
    runner.report(
      failed === 0,
      passed + " passed, " + failed + " failed; AE " + app.version,
      lines
    );
})();
