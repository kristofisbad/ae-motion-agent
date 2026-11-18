// One owner "ready" authorizes this session; no empty/unsaved-project gate.
// Create and clean only this harness's marked scratch comps, never owner items.
(function () {
  var runner = $.global.AE_SELFTEST,
    passed = 0,
    failed = 0,
    lines = [],
    scratch = [],
    nonce =
      new Date().getTime().toString(36) + "_" + Math.floor(Math.random() * 2147483647).toString(36),
    owner = "AEMotionAgentTest:v1 " + nonce,
    root = new File($.fileName).parent.parent.parent.fullName,
    host = new File(root + "/dist/ae-panel/jsx/host.jsx"),
    failureHost = new File(root + "/.local/stage-1/failure-host.jsx"),
    position = ["ADBE Transform Group", "ADBE Position"],
    opacity = ["ADBE Transform Group", "ADBE Opacity"],
    font,
    comp,
    layer,
    raw,
    before,
    original,
    originalItems,
    originalQueue;
  function itemIds() {
    var ids = [],
      i;
    for (i = 1; i <= app.project.numItems; i += 1) ids[ids.length] = app.project.item(i).id;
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
  // Serialize trusted test data, not executable strings. Never eval a response.
  function encode(value) {
    var out = [],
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
      for (i = 0; i < value.length; i += 1) out[out.length] = encode(value[i]);
      return "[" + out.join(",") + "]";
    }
    for (key in value)
      if (Object.prototype.hasOwnProperty.call(value, key))
        out[out.length] = encode(key) + ":" + encode(value[key]);
    return "{" + out.join(",") + "}";
  }
  function call(method, params) {
    return $.global.AEMotionAgent.execute(
      encode({ schemaVersion: 1, requestId: "native-test", method: method, params: params })
    );
  }
  function ok(result) {
    return result.indexOf('"status":"ok"') >= 0;
  }
  function revision(target) {
    var result = call("inspectComp", { compId: target.id }),
      match = /"revision":"(r1-[A-Za-z0-9_-]+)"/.exec(result);
    require(ok(result) && match, "Native inspect/revision failed: " + result);
    return match[1];
  }
  function apply(target, ops, token) {
    return call("applyBatch", {
      batch: {
        schemaVersion: 1,
        taskId: "native_test",
        summary: "Native checkpoint test",
        compId: target.id,
        expectRevision: token || revision(target),
        operations: ops
      }
    });
  }
  function textOp(ref) {
    return {
      op: "createText",
      ref: ref,
      name: "Title",
      text: "\u00dcn\u00efc\u00f8d\u00e9 \u2713 \u65e5\u672c",
      style: { font: font, size: 120, fill: [1, 1, 1] },
      position: [960, 700]
    };
  }
  // Fixture changes have separate groups; never wrap/nest a host batch in one.
  function fixtureWrite(run) {
    app.beginUndoGroup("AE Motion Agent test fixture");
    try {
      return run();
    } finally {
      app.endUndoGroup();
    }
  }
  function createComp(fps) {
    return fixtureWrite(function () {
      var target = app.project.items.addComp(
        "AE Motion Agent test " + nonce + " " + fps,
        3840,
        2160,
        1,
        2,
        fps
      );
      scratch[scratch.length] = target;
      target.comment = owner;
      return target;
    });
  }
  function created(result) {
    var match = /"createdLayerIds":\[([0-9]+)/.exec(result);
    require(match, "No created native layer ID: " + result);
    return app.project.layerByID(Number(match[1]));
  }
  function fingerprint(target) {
    var out = [
        app.project.revision,
        app.project.numItems,
        app.project.renderQueue.numItems,
        target.numLayers,
        app.project.dirty
      ],
      i,
      current,
      property,
      j;
    for (i = 1; i <= target.numLayers; i += 1) {
      current = target.layer(i);
      out[out.length] = current.id;
      out[out.length] = current.name;
      out[out.length] = current.comment;
      out[out.length] = current.selected;
      property = current.property("ADBE Transform Group").property("ADBE Position");
      out[out.length] = encode(property.value);
      for (j = 1; j <= property.numKeys; j += 1) {
        out[out.length] = property.keyTime(j);
        out[out.length] = encode(property.keyValue(j));
      }
    }
    return out.join("|");
  }
  function refusal(target, operation, code) {
    var token = revision(target),
      state = fingerprint(target),
      result = apply(target, [textOp("should_not_exist"), operation], token);
    check(
      result.indexOf('"code":"' + code + '"') >= 0 &&
        result.indexOf('"operationIndex":1') >= 0 &&
        result.indexOf('"partialChanges":false') >= 0 &&
        fingerprint(target) === state,
      "Preflight " + code + " at operation 1 leaves project unchanged"
    );
  }
  try {
    require(runner && runner.unattended, "Use the guarded runner for the authorized session.");
    require(/^2[67]\./.test(app.version), "After Effects 2026 or 2027 is required.");
    require(app.project, "AE project API is unavailable.");
    originalItems = itemIds();
    originalQueue = app.project.renderQueue.numItems;
    require(host.exists && failureHost.exists, "Build and use the guarded mutation runner.");
    check(app.project === app.project, "Repeated app.project access has stable identity");
    require(typeof app.project.revision === "number", "Native project revision must be available.");
    $.evalFile(host);
    var groups = app.fonts.allFonts,
      g,
      f,
      candidate,
      rates = [24, 30, 60, 24000 / 1001, 30000 / 1001],
      r,
      property,
      keys,
      token,
      shape,
      contents;
    for (g = 0; g < groups.length && !font; g += 1)
      for (f = 0; f < groups[g].length; f += 1) {
        candidate = groups[g][f];
        if (!candidate.isSubstitute && typeof candidate.postScriptName === "string") {
          font = candidate.postScriptName;
          break;
        }
      }
    require(font, "At least one installed non-substitute PostScript font is required.");
    for (r = 0; r < rates.length; r += 1) {
      comp = createComp(rates[r]);
      token = revision(comp);
      check(
        revision(comp) === token,
        "Unchanged inspection has stable revision at " + rates[r] + " fps"
      );
      raw = apply(
        comp,
        [
          textOp("title"),
          {
            op: "setKeyframes",
            layer: { ref: "title" },
            path: position,
            keys: [
              { frame: 0, value: [960, 700], interpolation: "linear" },
              { frame: 15, value: [960, 500], interpolation: "hold" }
            ]
          }
        ],
        token
      );
      require(ok(raw), "Native text/key batch failed: " + raw);
      layer = created(raw);
      property = layer.property("ADBE Transform Group").property("ADBE Position");
      check(
        layer.containingComp.id === comp.id &&
          property.numKeys === 2 &&
          Math.abs(property.keyTime(2) - 15 * comp.frameDuration) < 0.0000001 &&
          property.keyValue(1)[1] === 700 &&
          property.keyValue(2)[1] === 500 &&
          property.keyOutInterpolationType(1) === KeyframeInterpolationType.LINEAR &&
          property.keyOutInterpolationType(2) === KeyframeInterpolationType.HOLD,
        "Native IDs, position keys and interpolation at " + rates[r] + " fps"
      );
      var doc = layer.property("ADBE Text Properties").property("ADBE Text Document").value;
      check(
        doc.text === textOp("title").text &&
          doc.font === font &&
          doc.fontSize === 120 &&
          doc.applyFill &&
          doc.fillColor[0] === 1 &&
          layer.comment.indexOf("AEMotionAgent:v1 task=native_test") >= 0,
        "Unicode, exact font/style and ownership at " + rates[r] + " fps"
      );
      raw = call("inspectLayers", { compId: comp.id, layerIds: [layer.id] });
      check(
        ok(raw) && raw.indexOf('"value":[960,500]') >= 0 && raw.indexOf('"text":') >= 0,
        "Production detail readback normalizes native 2D values"
      );
      before = fingerprint(comp);
      raw = apply(comp, [textOp("stale")], token);
      check(
        raw.indexOf('"code":"STALE_STATE"') >= 0 && fingerprint(comp) === before,
        "Old revision refuses mutation after native changes"
      );
      raw = apply(comp, [
        { op: "removeKeyframes", layer: { id: layer.id }, path: position, frames: [0, 15] },
        { op: "setProperty", layer: { id: layer.id }, path: position, value: [900, 400] }
      ]);
      check(
        ok(raw) && property.numKeys === 0 && property.value[0] === 900 && property.value[1] === 400,
        "Explicit key removal followed by static write"
      );
    }
    comp = scratch[1];
    layer = comp.layer(1);
    original = layer.comment;
    fixtureWrite(function () {
      layer.comment = "User-authored note";
    });
    raw = apply(comp, [{ op: "setProperty", layer: { id: layer.id }, path: opacity, value: 50 }]);
    check(
      ok(raw) &&
        layer.comment === "User-authored note" &&
        layer.property("ADBE Transform Group").property("ADBE Opacity").value === 50,
      "Explicit existing-layer write never re-marks its comment"
    );
    fixtureWrite(function () {
      layer.comment = original;
    });
    raw = apply(comp, [
      {
        op: "setProperty",
        layer: { id: layer.id },
        path: ["ADBE Transform Group", "ADBE Anchor Point"],
        value: [10, 20]
      },
      {
        op: "setProperty",
        layer: { id: layer.id },
        path: ["ADBE Transform Group", "ADBE Scale"],
        value: [80, 120]
      },
      {
        op: "setProperty",
        layer: { id: layer.id },
        path: ["ADBE Transform Group", "ADBE Rotate Z"],
        value: 45
      },
      {
        op: "setKeyframes",
        layer: { id: layer.id },
        path: opacity,
        keys: [
          { frame: 0, value: 0, interpolation: "linear" },
          { frame: 15, value: 100, interpolation: "linear" }
        ]
      }
    ]);
    var transforms = layer.property("ADBE Transform Group");
    check(
      ok(raw) &&
        transforms.property("ADBE Anchor Point").value[1] === 20 &&
        transforms.property("ADBE Scale").value[0] === 80 &&
        transforms.property("ADBE Rotate Z").value === 45 &&
        transforms.property("ADBE Opacity").numKeys === 2,
      "All five whitelisted transform paths support native scalar/2D writes"
    );
    raw = apply(comp, [
      { op: "removeKeyframes", layer: { id: layer.id }, path: opacity, frames: [15] }
    ]);
    check(
      ok(raw) &&
        transforms.property("ADBE Opacity").numKeys === 1 &&
        transforms.property("ADBE Opacity").keyValue(1) === 0,
      "Exact key removal preserves an unspecified scalar key"
    );
    for (r = 0; r < 2; r += 1) {
      shape = "rect";
      if (r === 1) shape = "ellipse";
      raw = apply(comp, [
        {
          op: "createShape",
          ref: "shape",
          name: "Shape",
          shape: shape,
          size: [300, 200],
          fill: [0, 0.5, 1],
          position: [300, 400]
        }
      ]);
      require(ok(raw), "Native shape failed: " + raw);
      var shapeLayer = created(raw),
        sizeName = "ADBE Vector Rect Size";
      if (r === 1) sizeName = "ADBE Vector Ellipse Size";
      contents = shapeLayer
        .property("ADBE Root Vectors Group")
        .property(1)
        .property("ADBE Vectors Group");
      check(
        contents.property(1).property(sizeName).value[0] === 300 &&
          contents.property(1).property(sizeName).value[1] === 200 &&
          contents.property(2).property("ADBE Vector Fill Color").value[1] === 0.5,
        "Native " + shape + " geometry/fill and indexed-group reacquisition"
      );
    }
    refusal(
      comp,
      { op: "setProperty", layer: { id: 999999999 }, path: opacity, value: 50 },
      "LAYER_NOT_FOUND"
    );
    fixtureWrite(function () {
      layer.locked = true;
    });
    refusal(
      comp,
      { op: "setProperty", layer: { id: layer.id }, path: opacity, value: 50 },
      "LAYER_LOCKED"
    );
    fixtureWrite(function () {
      layer.locked = false;
    });
    refusal(
      comp,
      {
        op: "setProperty",
        layer: { id: layer.id },
        path: ["ADBE Transform Group", "ADBE Imaginary"],
        value: 50
      },
      "PROPERTY_NOT_FOUND"
    );
    refusal(
      comp,
      { op: "setProperty", layer: { id: layer.id }, path: opacity, value: [50, 50] },
      "INVALID_VALUE"
    );
    var missing = textOp("missing");
    missing.style.font = "__AEMotionAgent_MISSING_FONT__";
    refusal(comp, missing, "FONT_MISSING");
    refusal(
      comp,
      {
        op: "setKeyframes",
        layer: { id: layer.id },
        path: position,
        keys: [{ frame: 60, value: [1, 2], interpolation: "linear" }]
      },
      "INVALID_VALUE"
    );
    token = revision(comp);
    fixtureWrite(function () {
      layer.name = "Manual change";
    });
    before = fingerprint(comp);
    raw = apply(comp, [textOp("stale")], token);
    check(
      raw.indexOf('"code":"STALE_STATE"') >= 0 && fingerprint(comp) === before,
      "Manual native edit invalidates prior inspection"
    );
    token = revision(comp);
    $.evalFile(host);
    before = fingerprint(comp);
    raw = apply(comp, [textOp("reload")], token);
    check(
      raw.indexOf('"code":"STALE_STATE"') >= 0 && fingerprint(comp) === before,
      "Host reload invalidates revisions without changing the project"
    );
    // Fault lives only in an ignored source copy, never an operation or production switch.
    $.evalFile(failureHost);
    before = comp.numLayers;
    raw = apply(comp, [
      textOp("partial"),
      { op: "setProperty", layer: { ref: "partial" }, path: opacity, value: 50 }
    ]);
    check(
      raw.indexOf('"status":"partial"') >= 0 &&
        raw.indexOf('"partialChanges":true') >= 0 &&
        raw.indexOf('"operationIndex":1') >= 0 &&
        comp.numLayers === before + 1 &&
        created(raw).comment.indexOf("AEMotionAgent:v1 task=native_test") >= 0,
      "Injected real-host failure reports partial, IDs and operation index; no rollback"
    );
    $.evalFile(host);
  } catch (error) {
    failed += 1;
    lines[lines.length] =
      error && error.description ? error.description : "Unexpected native batch test failure.";
    if (error && typeof error.line === "number") lines[lines.length] = "Error line " + error.line;
  } finally {
    try {
      if (host.exists && scratch.length > 0) $.evalFile(host);
    } catch (reloadError) {
      failed += 1;
      lines[lines.length] = "Production host reload failed.";
    }
    for (var cleanup = scratch.length - 1; cleanup >= 0; cleanup -= 1) {
      try {
        if (scratch[cleanup].comment !== owner) throw new Error("Scratch ownership mismatch");
        fixtureWrite(function () {
          scratch[cleanup].remove();
        });
      } catch (cleanupError) {
        failed += 1;
        lines[lines.length] = "Owned scratch cleanup failed; inspect before continuing.";
      }
    }
    if (typeof originalItems === "string")
      check(
        itemIds() === originalItems && app.project.renderQueue.numItems === originalQueue,
        "Owned scratch comps removed; original project items and queue preserved (not saved/reset)"
      );
  }
  if (runner)
    runner.report(
      failed === 0,
      passed + " passed, " + failed + " failed; AE " + app.version,
      lines
    );
})();
