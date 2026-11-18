// Trusted compiler data and independent native timing/control readback.
(function () {
  var runner = $.global.AE_SELFTEST,
    fixtures = /* @TIMING_PLANS@ */ [],
    priorHost = $.global.AEMotionAgent,
    root = new File($.fileName).parent.parent.parent.fullName,
    nonce =
      new Date().getTime().toString(36) + "_" + Math.floor(Math.random() * 2147483647).toString(36),
    owner = "AEMotionAgentTest:v1 timing=" + nonce,
    scratch = [],
    original = {},
    settings = {},
    originalIds,
    originalQueue,
    originalActive,
    callbacks = [],
    passed = 0,
    failed = 0,
    lines = [],
    i,
    j;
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
    return Math.abs(a - b) < 0.0000001;
  }
  function own(o, k) {
    return Object.prototype.hasOwnProperty.call(o, k);
  }
  function ids() {
    var a = [],
      i;
    for (i = 1; i <= app.project.numItems; i += 1) a[a.length] = app.project.item(i).id;
    return a.join(",");
  }
  function selected(comp) {
    var a = [],
      i;
    for (i = 0; i < comp.selectedLayers.length; i += 1) a[a.length] = comp.selectedLayers[i].id;
    return a.join(",");
  }
  function encode(value) {
    var a = [],
      text = "",
      i,
      code,
      hex,
      key;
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
      for (i = 0; i < value.length; i += 1) a[a.length] = encode(value[i]);
      return "[" + a.join(",") + "]";
    }
    for (key in value) if (own(value, key)) a[a.length] = encode(key) + ":" + encode(value[key]);
    return "{" + a.join(",") + "}";
  }
  function call(method, params) {
    return $.global.AEMotionAgent.execute(
      encode({ schemaVersion: 1, requestId: "timing_native", method: method, params: params })
    );
  }
  function revision(comp) {
    var raw = call("inspectComp", { compId: comp.id }),
      match = /"revision":"(r1-[A-Za-z0-9_-]+)"/.exec(raw);
    require(raw.indexOf('"status":"ok"') >= 0 && match, "Native inspection failed: " + raw);
    return match[1];
  }
  function evidence(phase) {
    var file = new File(root + "/.local/stage-2/timing-native-resources.json");
    file.encoding = "UTF-8";
    require(file.open("w"), "Native resource evidence write refused");
    try {
      file.write(
        encode({
          owner: owner,
          phase: phase,
          originalIds: originalIds || "",
          original: original,
          originalQueue: originalQueue || 0,
          originalActive: originalActive || null,
          settings: settings,
          callbacks: callbacks
        })
      );
    } finally {
      file.close();
    }
  }
  function apply(comp, batch) {
    var raw, match, map, key;
    batch.compId = comp.id;
    batch.expectRevision = revision(comp);
    evidence("before-native-call");
    raw = call("applyBatch", { batch: batch });
    callbacks[callbacks.length] = { compId: comp.id, raw: raw };
    match = /"createdRefs":\{/.exec(raw);
    if (match) {
      map = refs(raw);
      for (key in map) if (own(map, key)) remember(comp, map[key]);
    }
    evidence("native-call-complete");
    return raw;
  }
  function batch(operations) {
    return {
      schemaVersion: 1,
      taskId: "timing_" + nonce,
      summary: "Guarded native timing",
      compId: 1,
      expectRevision: "r1-rebind",
      operations: operations
    };
  }
  function refs(raw) {
    var match = /"createdRefs":\{([^}]*)\}/.exec(raw),
      out = {},
      pattern = /"([A-Za-z][A-Za-z0-9_-]*)":([0-9]+)/g,
      entry;
    require(match, "Missing native refs");
    while ((entry = pattern.exec(match[1])) !== null) out[entry[1]] = Number(entry[2]);
    return out;
  }
  function write(run) {
    app.beginUndoGroup("AE Motion Agent timing fixture");
    try {
      return run();
    } finally {
      app.endUndoGroup();
    }
  }
  function fixture(name, fps) {
    return write(function () {
      var comp = app.project.items.addComp(
          "AE Motion Agent timing " + name + " " + nonce,
          1920,
          1080,
          1.5,
          2,
          fps
        ),
        sentinel;
      scratch[scratch.length] = comp;
      comp.comment = owner;
      settings["$" + comp.id] = { fps: comp.frameRate, duration: comp.duration, layerIds: [] };
      sentinel = comp.layers.addShape();
      sentinel.name = "Scratch sentinel";
      sentinel.comment = "Scratch user comment";
      sentinel.property("ADBE Transform Group").property("ADBE Position").setValue([20, 30]);
      sentinel.selected = true;
      settings["$" + comp.id].layerIds[0] = sentinel.id;
      return { comp: comp, sentinel: sentinel };
    });
  }
  function remember(comp, id) {
    var known = settings["$" + comp.id].layerIds,
      i;
    for (i = 0; i < known.length; i += 1) if (known[i] === id) return;
    known[known.length] = id;
  }
  function selection(comp, sentinel) {
    check(
      selected(comp) === String(sentinel.id) &&
        sentinel.name === "Scratch sentinel" &&
        sentinel.comment === "Scratch user comment",
      "Exact sentinel selection/name/comment preserved"
    );
  }
  function controls(property, index) {
    var a = [],
      i;
    for (i = 0; i < property.keyInTemporalEase(index).length; i += 1)
      a[a.length] =
        property.keyInTemporalEase(index)[i].speed +
        ":" +
        property.keyInTemporalEase(index)[i].influence +
        ":" +
        property.keyOutTemporalEase(index)[i].speed +
        ":" +
        property.keyOutTemporalEase(index)[i].influence;
    return (
      a.join(",") +
      "|" +
      String(property.keyInInterpolationType(index)) +
      "|" +
      String(property.keyOutInterpolationType(index)) +
      "|" +
      property.keyTemporalAutoBezier(index) +
      "|" +
      property.keyTemporalContinuous(index)
    );
  }
  function removeScratch(comp) {
    var s = settings["$" + comp.id],
      i,
      known = {};
    require(comp.comment === owner &&
      s &&
      comp.width === 1920 &&
      comp.height === 1080 &&
      comp.pixelAspect === 1.5 &&
      near(comp.frameRate, s.fps) &&
      near(comp.duration, s.duration) &&
      comp.usedIn.length === 0, "Scratch settings/ownership/use changed; retained");
    for (i = 0; i < s.layerIds.length; i += 1) known["$" + s.layerIds[i]] = true;
    require(comp.numLayers === s.layerIds.length, "Scratch layer membership changed; retained");
    for (i = 1; i <= comp.numLayers; i += 1)
      require(own(known, "$" + comp.layer(i).id), "Unknown scratch layer; retained");
    for (i = 1; i <= app.project.renderQueue.numItems; i += 1)
      require(app.project.renderQueue.item(i).comp.id !== comp.id, "Scratch comp queued; retained");
    comp.remove();
  }
  try {
    require(runner &&
      runner.unattended &&
      app.project &&
      /^2[67]\./.test(app.version), "Guarded existing AE 2026 or 2027 required");
    require(fixtures.length === 3, "Compile three trusted timing fixtures first");
    require(app.project.numItems <= 10000, "Bounded inventory");
    originalIds = ids();
    originalQueue = app.project.renderQueue.numItems;
    originalActive = app.project.activeItem ? app.project.activeItem.id : null;
    for (i = 1; i <= app.project.numItems; i += 1) {
      var item = app.project.item(i);
      original["$" + item.id] = {
        comment: item.comment,
        parentId: item.parentFolder.id,
        selected: !!item.selected,
        layers: item instanceof CompItem ? selected(item) : null
      };
    }
    $.evalFile(new File(root + "/dist/ae-panel/jsx/host.jsx"));
    for (i = 0; i < fixtures.length; i += 1) {
      var entry = fixtures[i],
        c = fixture(entry.name, 30000 / 1001),
        comp = c.comp,
        sentinel = c.sentinel,
        raw,
        r,
        layer,
        p,
        expected;
      if (entry.name === "timingPartial")
        $.evalFile(new File(root + "/.local/stage-2/TimingFaultHost.jsx"));
      raw = apply(comp, entry.batch);
      r = refs(raw);
      require(typeof r.card === "number", "Actual returned timing layer ID");
      remember(comp, r.card);
      layer = app.project.layerByID(r.card);
      if (entry.name === "timingPartial") {
        check(
          raw.indexOf('"status":"partial"') >= 0 &&
            raw.indexOf('"operationIndex":2') >= 0 &&
            raw.indexOf('"completedOperations":2') >= 0 &&
            raw.indexOf('"partialChanges":true') >= 0,
          "Indexed completed timing partial failure"
        );
        check(
          near(layer.startTime, 10 * comp.frameDuration) &&
            near(layer.inPoint, 10 * comp.frameDuration) &&
            near(layer.outPoint, comp.duration + 10 * comp.frameDuration) &&
            layer.name === "card",
          "Earlier offset retained; later timing/rename not executed"
        );
        $.evalFile(new File(root + "/dist/ae-panel/jsx/host.jsx"));
      } else {
        require(raw.indexOf('"status":"ok"') >= 0, "Compiled timing failed: " + raw);
        check(
          raw.indexOf('"completedOperations":' + entry.batch.operations.length) >= 0,
          "Compiled completion count"
        );
        if (entry.name === "timedMotion") {
          check(
            near(layer.startTime, -10 * comp.frameDuration) &&
              near(layer.inPoint, -30 * comp.frameDuration) &&
              near(layer.outPoint, -10 * comp.frameDuration),
            "Explicit negative trim/start and keys outside trim"
          );
          for (j = 0; j < 5; j += 1) {
            p = layer
              .property("ADBE Transform Group")
              .property(
                [
                  "ADBE Anchor Point",
                  "ADBE Position",
                  "ADBE Scale",
                  "ADBE Rotate Z",
                  "ADBE Opacity"
                ][j]
              );
            check(
              p.numKeys === 1 && near(p.keyTime(1), 5 * comp.frameDuration),
              "Ordered removal after multiple offsets " + j
            );
            expected = 70;
            if (j < 3) expected = [70, 80];
            var value = p.keyValue(1);
            check(
              j >= 3 ? near(value, expected) : near(value[0], 70) && near(value[1], 80),
              "Retimed key value " + j
            );
            check(
              p.keyInInterpolationType(1) === KeyframeInterpolationType.BEZIER &&
                p.keyOutInterpolationType(1) === KeyframeInterpolationType.BEZIER,
              "Retimed interpolation " + j
            );
            check(
              near(p.keyInTemporalEase(1)[0].speed, 0) && near(p.keyOutTemporalEase(1)[0].speed, 0),
              "Unused endpoint speeds after retimed removal " + j
            );
          }
        } else
          check(
            near(layer.startTime, 30 * comp.frameDuration) &&
              near(layer.inPoint, 5 * comp.frameDuration) &&
              near(layer.outPoint, 30 * comp.frameDuration),
            "Disjoint/outside-comp intervals use safe native setter order"
          );
      }
      check(
        layer.comment.indexOf("AEMotionAgent:v1 task=" + entry.batch.taskId) >= 0 &&
          layer.containingComp.id === comp.id,
        "Timing identity/ownership unchanged"
      );
      selection(comp, sentinel);
    }
    for (var f = 0; f < 3; f += 1) {
      var fps = [24, 30, 60][f],
        c = fixture("existing-controls", fps),
        comp = c.comp,
        sentinel = c.sentinel,
        layer,
        p,
        before = [],
        keyTime,
        raw;
      write(function () {
        layer = comp.layers.addShape();
        layer.comment = owner;
        layer.name = "Existing timing target";
        remember(comp, layer.id);
        for (j = 0; j < 5; j += 1) {
          p = layer
            .property("ADBE Transform Group")
            .property(
              ["ADBE Anchor Point", "ADBE Position", "ADBE Scale", "ADBE Rotate Z", "ADBE Opacity"][
                j
              ]
            );
          p.setValueAtTime(0, j < 3 ? [10, 20] : 10);
          p.setValueAtTime(15 * comp.frameDuration, j < 3 ? [70, 80] : 70);
          for (var k = 1; k <= 2; k += 1) {
            p.setInterpolationTypeAtKey(
              k,
              KeyframeInterpolationType.BEZIER,
              KeyframeInterpolationType.BEZIER
            );
            p.setTemporalAutoBezierAtKey(k, false);
            p.setTemporalContinuousAtKey(k, false);
            var inc = [],
              out = [],
              n = j === 2 ? 3 : 1;
            for (var e = 0; e < n; e += 1) {
              inc[inc.length] = new KeyframeEase(k === 1 ? 0 : 8, 40);
              out[out.length] = new KeyframeEase(k === 1 ? 12 : 0, 60);
            }
            p.setTemporalEaseAtKey(k, inc, out);
          }
          before[j] = [controls(p, 1), controls(p, 2)];
        }
        layer.selected = false;
        sentinel.selected = true;
      });
      raw = apply(
        comp,
        batch([{ op: "setTiming", layer: { id: layer.id }, timing: { startFrame: 10 } }])
      );
      require(raw.indexOf('"status":"ok"') >= 0, "Existing timing apply failed: " + raw);
      for (j = 0; j < 5; j += 1) {
        p = layer
          .property("ADBE Transform Group")
          .property(
            ["ADBE Anchor Point", "ADBE Position", "ADBE Scale", "ADBE Rotate Z", "ADBE Opacity"][j]
          );
        check(
          near(p.keyTime(1), 10 * comp.frameDuration) &&
            near(p.keyTime(2), 25 * comp.frameDuration),
          "Existing transform keys shifted " + fps + "/" + j
        );
        check(
          before[j][0] === controls(p, 1) && before[j][1] === controls(p, 2),
          "All native easing controls preserved " + fps + "/" + j
        );
      }
      check(
        near(layer.inPoint, 10 * comp.frameDuration) &&
          near(layer.outPoint, comp.duration + 10 * comp.frameDuration),
        "Native start-only trim shift " + fps
      );
      selection(comp, sentinel);
      raw = apply(
        comp,
        batch([{ op: "setTiming", layer: { id: layer.id }, timing: { inFrame: 15, outFrame: 20 } }])
      );
      require(raw.indexOf('"status":"ok"') >= 0, "Native trim failed");
      check(
        layer.property("ADBE Transform Group").property("ADBE Rotate Z").numKeys === 2 &&
          near(
            layer.property("ADBE Transform Group").property("ADBE Rotate Z").keyTime(1),
            10 * comp.frameDuration
          ),
        "Trim preserves keys outside visible range " + fps
      );
      selection(comp, sentinel);
      var intervalBefore = [layer.startTime, layer.inPoint, layer.outPoint],
        rev = revision(comp);
      for (var mode = 0; mode < 4; mode += 1) {
        var patch = { inFrame: 20, outFrame: 20 };
        if (mode === 1) patch = { startFrame: 800000 };
        if (mode === 2) patch = { outFrame: -800000 };
        if (mode === 3) patch = { inFrame: "bad" };
        raw = apply(
          comp,
          batch([
            {
              op: "createShape",
              ref: "mustNotCreate",
              name: "Guard creation",
              shape: "rect",
              size: [10, 10],
              fill: [1, 0, 0],
              position: [0, 0]
            },
            { op: "setTiming", layer: { id: layer.id }, timing: patch }
          ])
        );
        check(
          raw.indexOf('"status":"error"') >= 0 &&
            raw.indexOf('"operationIndex":1') >= 0 &&
            raw.indexOf('"partialChanges":false') >= 0 &&
            comp.numLayers === 2,
          "Unsafe later timing refuses before creation " + fps + "/" + mode
        );
        check(
          revision(comp) === rev &&
            near(layer.startTime, intervalBefore[0]) &&
            near(layer.inPoint, intervalBefore[1]) &&
            near(layer.outPoint, intervalBefore[2]),
          "Refusal leaves timing/revision unchanged " + fps + "/" + mode
        );
      }
      $.evalFile(new File(root + "/.local/stage-2/TimingFaultHost.jsx"));
      raw = apply(
        comp,
        batch([
          { op: "setTiming", layer: { id: layer.id }, timing: { startFrame: 20 } },
          { op: "setTiming", layer: { id: layer.id }, timing: { inFrame: 20, outFrame: 30 } },
          { op: "setTiming", layer: { id: layer.id }, timing: { startFrame: 30 } }
        ])
      );
      check(
        raw.indexOf('"status":"partial"') >= 0 && raw.indexOf('"operationIndex":2') >= 0,
        "Timing-only native partial failure " + fps
      );
      selection(comp, sentinel);
      $.evalFile(new File(root + "/dist/ae-panel/jsx/host.jsx"));
    }
    // Native layer offset also preserves source/effect/marker keys, expression
    // text, roving state and stretch; it is not a five-property key rewrite.
    for (var stretchIndex = 0; stretchIndex < 3; stretchIndex += 1) {
      var c = fixture("source-controls", 30000 / 1001),
        comp = c.comp,
        sentinel = c.sentinel,
        layer,
        source,
        slider,
        markerProperty,
        position,
        opacity,
        beforeTimes = [],
        beforeText,
        beforeSlider,
        beforeMarkers,
        nativeProperties;
      var sliderVerified = false;
      for (var effectIndex = 0; effectIndex < app.effects.length; effectIndex += 1)
        if (app.effects[effectIndex].matchName === "ADBE Slider Control") sliderVerified = true;
      require(sliderVerified &&
        typeof MarkerValue ===
          "function", "Verify native slider/marker APIs before fixture creation");
      write(function () {
        layer = comp.layers.addText("Timing source");
        layer.comment = owner;
        remember(comp, layer.id);
        layer.stretch = [50, -100, 200][stretchIndex];
        source = layer.property("ADBE Text Properties").property("ADBE Text Document");
        var doc = source.value;
        doc.text = "First";
        source.setValueAtTime(0, doc);
        doc = source.value;
        doc.text = "Second";
        source.setValueAtTime(15 * comp.frameDuration, doc);
        slider = layer
          .property("ADBE Effect Parade")
          .addProperty("ADBE Slider Control")
          .property(1);
        slider.setValueAtTime(0, 10);
        slider.setValueAtTime(15 * comp.frameDuration, 20);
        markerProperty = layer.property("ADBE Marker");
        markerProperty.setValueAtTime(0, new MarkerValue("Scratch marker"));
        markerProperty.setValueAtTime(15 * comp.frameDuration, new MarkerValue("Second marker"));
        position = layer.property("ADBE Transform Group").property("ADBE Position");
        position.setValueAtTime(0, [0, 0]);
        position.setValueAtTime(15 * comp.frameDuration, [100, 100]);
        position.setValueAtTime(30 * comp.frameDuration, [200, 0]);
        position.setRovingAtKey(2, true);
        opacity = layer.property("ADBE Transform Group").property("ADBE Opacity");
        opacity.expression = "47";
        layer.selected = false;
        sentinel.selected = true;
      });
      nativeProperties = [source, slider, markerProperty, position];
      for (j = 0; j < nativeProperties.length; j += 1) {
        beforeTimes[j] = [];
        for (var nativeKey = 1; nativeKey <= nativeProperties[j].numKeys; nativeKey += 1)
          beforeTimes[j][beforeTimes[j].length] = nativeProperties[j].keyTime(nativeKey);
      }
      beforeText = [source.keyValue(1).text, source.keyValue(2).text];
      beforeSlider = [slider.keyValue(1), slider.keyValue(2)];
      beforeMarkers = [markerProperty.keyValue(1).comment, markerProperty.keyValue(2).comment];
      var startBefore = layer.startTime,
        inBefore = layer.inPoint,
        outBefore = layer.outPoint,
        nameBefore = layer.name,
        targetStart = 10 * comp.frameDuration,
        delta = targetStart - startBefore;
      var raw = apply(
        comp,
        batch([{ op: "setTiming", layer: { id: layer.id }, timing: { startFrame: 10 } }])
      );
      require(raw.indexOf('"status":"ok"') >= 0, "Native source-control timing failed: " + raw);
      check(
        near(layer.startTime, targetStart) &&
          near(layer.inPoint, inBefore + delta) &&
          near(layer.outPoint, outBefore + delta),
        "Trim moves with stretched native layer " + stretchIndex
      );
      for (j = 0; j < nativeProperties.length; j += 1) {
        var allShifted = nativeProperties[j].numKeys === beforeTimes[j].length;
        for (var nativeKey = 1; nativeKey <= nativeProperties[j].numKeys; nativeKey += 1)
          if (!near(nativeProperties[j].keyTime(nativeKey), beforeTimes[j][nativeKey - 1] + delta))
            allShifted = false;
        check(
          allShifted,
          "Native Source Text/effect/marker/roving key shift " + stretchIndex + "/" + j
        );
      }
      check(
        source.keyValue(1).text === beforeText[0] &&
          source.keyValue(2).text === beforeText[1] &&
          slider.keyValue(1) === beforeSlider[0] &&
          slider.keyValue(2) === beforeSlider[1] &&
          markerProperty.keyValue(1).comment === beforeMarkers[0] &&
          markerProperty.keyValue(2).comment === beforeMarkers[1],
        "Non-transform key values/marker comments preserved " + stretchIndex
      );
      check(
        position.keyRoving(2) &&
          opacity.expression === "47" &&
          opacity.expressionEnabled &&
          layer.stretch === [50, -100, 200][stretchIndex],
        "Stretch/roving/expression controls preserved " + stretchIndex
      );
      check(
        layer.comment === owner && layer.name === nameBefore,
        "Explicit timing does not rename/retag an existing layer"
      );
      selection(comp, sentinel);
      if (layer.inPoint > layer.outPoint) {
        var beforeRevision = revision(comp);
        var refused = apply(
          comp,
          batch([
            { op: "setTiming", layer: { id: layer.id }, timing: { inFrame: 30, outFrame: 0 } }
          ])
        );
        check(
          refused.indexOf('"code":"UNSUPPORTED"') >= 0 &&
            refused.indexOf('"partialChanges":false') >= 0 &&
            revision(comp) === beforeRevision,
          "Reverse trim refuses rather than using unstable native setter guesses"
        );
      }
    }
    var c = fixture("native-bounds", 30),
      comp = c.comp,
      sentinel = c.sentinel,
      raw,
      max = Math.floor(10800 / comp.frameDuration);
    raw = apply(
      comp,
      batch([
        {
          op: "setTiming",
          layer: { id: sentinel.id },
          timing: { startFrame: max, inFrame: max - 2, outFrame: max }
        }
      ])
    );
    require(raw.indexOf('"status":"ok"') >= 0, "Positive native boundary apply: " + raw);
    check(
      near(sentinel.startTime, max * comp.frameDuration) &&
        near(sentinel.outPoint, max * comp.frameDuration),
      "Positive timing bound"
    );
    raw = apply(
      comp,
      batch([
        {
          op: "setTiming",
          layer: { id: sentinel.id },
          timing: { startFrame: -max, inFrame: -max, outFrame: -max + 2 }
        }
      ])
    );
    require(raw.indexOf('"status":"ok"') >= 0, "Negative native boundary apply: " + raw);
    check(
      near(sentinel.inPoint, -max * comp.frameDuration) &&
        near(sentinel.startTime, -max * comp.frameDuration),
      "Negative timing bound"
    );
    raw = apply(
      comp,
      batch([{ op: "setTiming", layer: { id: sentinel.id }, timing: { startFrame: -max - 1 } }])
    );
    check(
      raw.indexOf('"status":"error"') >= 0 && raw.indexOf('"partialChanges":false') >= 0,
      "Native absolute overflow refused"
    );
  } catch (error) {
    failed += 1;
    lines[lines.length] = error.description || error.message || "Unexpected timing harness error";
  } finally {
    $.global.AEMotionAgent = priorHost;
    try {
      write(function () {
        for (var q = scratch.length - 1; q >= 0; q -= 1) removeScratch(scratch[q]);
      });
      if (originalIds !== undefined) {
        check(ids() === originalIds, "Original project IDs preserved");
        check(app.project.renderQueue.numItems === originalQueue, "Original queue count preserved");
        check(
          (app.project.activeItem ? app.project.activeItem.id : null) === originalActive,
          "Original active item preserved"
        );
        for (i = 1; i <= app.project.numItems; i += 1) {
          var item = app.project.item(i),
            s = original["$" + item.id];
          check(
            s &&
              s.comment === item.comment &&
              s.parentId === item.parentFolder.id &&
              s.selected === !!item.selected &&
              (!(item instanceof CompItem) || s.layers === selected(item)),
            "Original comments/folders/selection preserved"
          );
        }
      }
    } catch (error) {
      failed += 1;
      lines[lines.length] =
        error.description || "Unsafe timing cleanup refused; resources retained";
    }
  }
  if (originalIds !== undefined) {
    try {
      evidence(failed === 0 ? "native-complete-cleaned" : "native-complete-failed");
    } catch (evidenceError) {
      failed += 1;
      lines[lines.length] = "Final native evidence write failed";
    }
  }
  if (runner)
    runner.report(
      failed === 0,
      passed + " passed, " + failed + " failed; AE " + app.version,
      lines
    );
})();
