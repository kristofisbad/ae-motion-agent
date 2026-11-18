// Trusted Node-compiled effect DATA plus fixed existing-ID batches; no AI code.
// Stage 9b: add/set/key/reorder/toggle/remove effects of each value type in
// marked scratch comps, inspected-index identity, layer links and refusals.
(function () {
  var runner = $.global.AE_SELFTEST,
    fixtures = /* @EFFECT_PLANS@ */ [],
    priorHost = $.global.AEMotionAgent,
    root = new File($.fileName).parent.parent.parent.fullName,
    nonce =
      new Date().getTime().toString(36) + "_" + Math.floor(Math.random() * 2147483647).toString(36),
    owner = "AEMotionAgentTest:v1 effects=" + nonce,
    E = {
      parade: "ADBE Effect Parade",
      blur: "ADBE Gaussian Blur 2",
      blurriness: "ADBE Gaussian Blur 2-0001",
      repeatEdges: "ADBE Gaussian Blur 2-0003",
      glow: "ADBE Glo2",
      glowRadius: "ADBE Glo2-0003",
      glowComposite: "ADBE Glo2-0005",
      glowColors: "ADBE Glo2-0007",
      glowColorA: "ADBE Glo2-0012",
      displace: "ADBE Displacement Map",
      displaceLayer: "ADBE Displacement Map-0001",
      displaceHorizontal: "ADBE Displacement Map-0002",
      displaceAmount: "ADBE Displacement Map-0003",
      ramp: "ADBE Ramp",
      rampStart: "ADBE Ramp-0001",
      rampStartColor: "ADBE Ramp-0002",
      rampEndColor: "ADBE Ramp-0004",
      tint: "ADBE Tint"
    },
    scratch = [],
    settings = {},
    original = {},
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
    return Math.abs(a - b) < 0.001;
  }
  function same(a, b) {
    var i;
    if (typeof b === "number") return typeof a === "number" && near(a, b);
    if (!(b instanceof Array)) return a === b;
    if (!(a instanceof Array) || a.length < b.length) return false;
    for (i = 0; i < b.length; i += 1) if (!same(a[i], b[i])) return false;
    return true;
  }
  function ids() {
    var values = [],
      i;
    for (i = 1; i <= app.project.numItems; i += 1) values[values.length] = app.project.item(i).id;
    return values.join(",");
  }
  function encode(value) {
    var values = [],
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
      for (i = 0; i < value.length; i += 1) values[values.length] = encode(value[i]);
      return "[" + values.join(",") + "]";
    }
    for (key in value)
      if (Object.prototype.hasOwnProperty.call(value, key))
        values[values.length] = encode(key) + ":" + encode(value[key]);
    return "{" + values.join(",") + "}";
  }
  function call(method, params) {
    return $.global.AEMotionAgent.execute(
      encode({ schemaVersion: 1, requestId: "effects_native", method: method, params: params })
    );
  }
  function revision(comp) {
    var raw = call("inspectComp", { compId: comp.id }),
      match = /"revision":"(r1-[A-Za-z0-9_-]+)"/.exec(raw);
    require(raw.indexOf('"status":"ok"') >= 0 && match, "Native inspect failed: " + raw);
    return match[1];
  }
  function apply(comp, batch) {
    // Rebind only the fresh fixture's fence; operation data remain compiler output.
    batch.compId = comp.id;
    batch.expectRevision = revision(comp);
    return call("applyBatch", { batch: batch });
  }
  function handwritten(comp, operations) {
    return call("applyBatch", {
      batch: {
        schemaVersion: 1,
        taskId: "effects_existing",
        summary: "Existing-ID effect check",
        compId: comp.id,
        expectRevision: revision(comp),
        operations: operations
      }
    });
  }
  function references(raw) {
    var match = /"createdRefs":\{([^}]*)\}/.exec(raw),
      result = {},
      pattern = /"([A-Za-z][A-Za-z0-9_-]*)":([0-9]+)/g,
      found;
    require(match, "Missing created refs: " + raw);
    while ((found = pattern.exec(match[1])) !== null) result[found[1]] = Number(found[2]);
    return result;
  }
  function writeFixture(run) {
    app.beginUndoGroup("AE Motion Agent effects fixture");
    try {
      return run();
    } finally {
      app.endUndoGroup();
    }
  }
  function fixture(label) {
    return writeFixture(function () {
      var comp = app.project.items.addComp(
          "AE Motion Agent effects " + label + " " + nonce,
          1920,
          1080,
          1,
          2,
          30000 / 1001
        ),
        sentinel;
      scratch[scratch.length] = comp;
      settings["$" + comp.id] = { fps: comp.frameRate, duration: comp.duration };
      comp.comment = owner;
      sentinel = comp.layers.addShape();
      sentinel.name = "Scratch sentinel";
      sentinel.comment = "Scratch user comment";
      sentinel.selected = true;
      return { comp: comp, sentinel: sentinel };
    });
  }
  function sentinelPreserved(comp, sentinel) {
    return (
      comp.selectedLayers.length === 1 &&
      comp.selectedLayers[0].id === sentinel.id &&
      sentinel.comment === "Scratch user comment" &&
      sentinel.name === "Scratch sentinel" &&
      sentinel.property(E.parade).numProperties === 0
    );
  }
  function removeScratch(comp) {
    var expected = settings["$" + comp.id],
      i;
    require(comp.comment === owner &&
      expected &&
      comp.width === 1920 &&
      comp.height === 1080 &&
      near(comp.frameRate, expected.fps) &&
      near(comp.duration, expected.duration) &&
      comp.usedIn.length === 0, "Scratch identity/settings/use changed; retained");
    for (i = 1; i <= app.project.renderQueue.numItems; i += 1)
      require(app.project.renderQueue.item(i).comp.id !==
        comp.id, "Scratch comp is queued; retained");
    comp.remove();
  }
  // Reacquire from the layer every time: indexed effect wrappers go stale.
  function effect(layer, index) {
    return layer.property(E.parade).property(index);
  }
  function param(layer, index, matchName) {
    return effect(layer, index).property(matchName);
  }
  function order(layer) {
    var parade = layer.property(E.parade),
      names = [],
      i;
    for (i = 1; i <= parade.numProperties; i += 1)
      names[names.length] = parade.property(i).matchName;
    return names.join(",");
  }
  function easeIs(property, index, incoming, outgoing) {
    return (
      property.keyInInterpolationType(index) === incoming &&
      property.keyOutInterpolationType(index) === outgoing
    );
  }
  function easedSides(property, index) {
    var all = property.keyInTemporalEase(index).concat(property.keyOutTemporalEase(index)),
      i;
    for (i = 0; i < all.length; i += 1)
      if (!near(all[i].speed, 0) || !near(all[i].influence, 100 / 3)) return false;
    return true;
  }
  // Existing user layer: [1] keyed blur, [2] tint, [3] ramp with an expression.
  function userLayer(comp) {
    return writeFixture(function () {
      var layer = comp.layers.addShape(),
        blurriness;
      layer.name = "User effects";
      layer.comment = "User effects comment";
      layer.selected = false;
      layer.property(E.parade).addProperty(E.blur);
      layer.property(E.parade).addProperty(E.tint);
      layer.property(E.parade).addProperty(E.ramp);
      blurriness = param(layer, 1, E.blurriness);
      blurriness.setValueAtTime(0, 3);
      blurriness.setValueAtTime(10 * comp.frameDuration, 8);
      param(layer, 3, E.rampStartColor).expression = "value";
      sentinel.selected = true;
      return layer;
    });
  }
  try {
    require(runner &&
      runner.unattended &&
      app.project &&
      /^2[67]\./.test(app.version), "Guarded existing AE 2026 or 2027 required");
    require(fixtures.length === 2, "Generate two trusted effect fixtures first");
    require(app.project.numItems <= 10000, "Bounded harness inventory");
    originalIds = ids();
    originalQueue = app.project.renderQueue.numItems;
    for (i = 1; i <= app.project.numItems; i += 1) {
      var item = app.project.item(i);
      original["$" + item.id] = { comment: item.comment, parentId: item.parentFolder.id };
    }
    $.evalFile(new File(root + "/dist/ae-panel/jsx/host.jsx"));
    for (i = 0; i < fixtures.length; i += 1) {
      entry = fixtures[i];
      var context = fixture(entry.name);
      comp = context.comp;
      sentinel = context.sentinel;
      batch = entry.batch;
      raw = apply(comp, batch);
      require(raw.indexOf('"status":"ok"') >= 0, entry.name + " apply failed: " + raw);
      refs = references(raw);
      check(
        raw.indexOf('"completedOperations":' + batch.operations.length) >= 0,
        entry.name + " completion count"
      );
      check(sentinelPreserved(comp, sentinel), entry.name + " restores the selection");
      if (entry.name === "effectEdits") {
        var card = app.project.layerByID(refs.card),
          radius;
        check(order(card) === E.blur + "," + E.glow, "Edits: final effect order");
        check(
          effect(card, 1).name === "Soft" && effect(card, 1).enabled && !effect(card, 2).enabled,
          "Edits: name and enabled flags"
        );
        check(
          near(param(card, 1, E.blurriness).value, 4) && param(card, 1, E.blurriness).numKeys === 0,
          "Edits: static value replaced the keys"
        );
        var edges = param(card, 1, E.repeatEdges);
        check(
          edges.numKeys === 2 &&
            edges.keyValue(1) === 1 &&
            edges.keyValue(2) === 0 &&
            easeIs(edges, 1, KeyframeInterpolationType.HOLD, KeyframeInterpolationType.HOLD),
          "Edits: checkbox hold keys"
        );
        check(
          param(card, 2, E.glowColors).value === 2 &&
            param(card, 2, E.glowComposite).value === 2 &&
            same(param(card, 2, E.glowColorA).value, [1, 0x88 / 255, 0]),
          "Edits: dropdown items by name and colour"
        );
        radius = param(card, 2, E.glowRadius);
        check(
          radius.numKeys === 2 &&
            near(radius.keyValue(1), 10) &&
            near(radius.keyValue(2), 60) &&
            near(radius.keyTime(2), 20 * comp.frameDuration) &&
            easeIs(radius, 1, KeyframeInterpolationType.LINEAR, KeyframeInterpolationType.BEZIER) &&
            easeIs(radius, 2, KeyframeInterpolationType.BEZIER, KeyframeInterpolationType.BEZIER) &&
            easedSides(radius, 2),
          "Edits: named eases on effect keys"
        );
        raw = call("inspectLayers", { compId: comp.id, layerIds: [card.id] });
        check(
          raw.indexOf('"effects":{"complete":true') >= 0 &&
            raw.indexOf('"value":"#FF8800"') >= 0 &&
            raw.indexOf('"name":"Soft"') >= 0,
          "Edits: inspection lists effects with plan-form values"
        );
      } else {
        var bg = app.project.layerByID(refs.bg),
          mapLayer = app.project.layerByID(refs["map"]),
          start;
        check(order(bg) === E.displace + "," + E.ramp, "Links: effect order");
        check(
          param(bg, 1, E.displaceLayer).value === 0 &&
            param(bg, 1, E.displaceHorizontal).value === 5 &&
            near(param(bg, 1, E.displaceAmount).value, 30),
          "Links: layer cleared, dropdown and amount set"
        );
        start = param(bg, 2, E.rampStart);
        check(
          start.numKeys === 2 &&
            same(start.keyValue(1), [0, 0]) &&
            same(start.keyValue(2), [200, 150]) &&
            same(param(bg, 2, E.rampStartColor).value, [0x11 / 255, 0x22 / 255, 0x33 / 255]),
          "Links: point keys and static colour"
        );
        check(
          param(bg, 2, E.rampEndColor).numKeys === 2 &&
            same(param(bg, 2, E.rampEndColor).keyValue(2), [1, 1, 1]),
          "Links: colour keys"
        );
        raw = handwritten(comp, [
          {
            op: "setEffectParams",
            layer: { id: bg.id },
            effect: { index: 1, matchName: E.displace },
            params: [{ param: E.displaceLayer, value: { id: mapLayer.id } }]
          }
        ]);
        check(
          raw.indexOf('"status":"ok"') >= 0 &&
            param(bg, 1, E.displaceLayer).value === mapLayer.index,
          "Links: layer parameter set by native ID"
        );
        raw = call("inspectLayers", { compId: comp.id, layerIds: [bg.id] });
        check(
          raw.indexOf('"value":{"id":' + mapLayer.id + "}") >= 0,
          "Links: inspection reports the linked layer ID"
        );
      }
    }
    // Existing user effects keep inspected-index identity through edits.
    var existing = fixture("existing");
    comp = existing.comp;
    sentinel = existing.sentinel;
    var user = userLayer(comp);
    raw = handwritten(comp, [
      { op: "removeEffect", layer: { id: user.id }, effect: { index: 2, matchName: E.tint } },
      {
        op: "setEffectOrder",
        layer: { id: user.id },
        effect: { index: 3, matchName: E.ramp },
        index: 1
      },
      {
        op: "setEffectParams",
        layer: { id: user.id },
        effect: { index: 1, matchName: E.blur },
        params: [{ param: E.blurriness, value: 9 }]
      },
      {
        op: "setEffectEnabled",
        layer: { id: user.id },
        effect: { index: 3, matchName: E.ramp },
        enabled: false
      }
    ]);
    check(raw.indexOf('"status":"ok"') >= 0, "Existing: apply " + raw.substr(0, 200));
    check(order(user) === E.ramp + "," + E.blur, "Existing: remove and move by inspected index");
    check(
      !effect(user, 1).enabled &&
        near(param(user, 2, E.blurriness).value, 9) &&
        param(user, 2, E.blurriness).numKeys === 0 &&
        param(user, 1, E.rampStartColor).expressionEnabled,
      "Existing: values, flags and the untouched expression"
    );
    check(
      user.comment === "User effects comment" && sentinelPreserved(comp, sentinel),
      "Existing: metadata and selection preserved"
    );
    var refusals = [
      [
        { op: "removeEffect", layer: { id: user.id }, effect: { index: 1, matchName: E.blur } },
        "PROPERTY_NOT_FOUND"
      ],
      [
        {
          op: "setEffectParams",
          layer: { id: user.id },
          effect: { index: 1, matchName: E.ramp },
          params: [{ param: E.rampStartColor, value: "#FFFFFF" }]
        },
        "UNSUPPORTED"
      ],
      [
        {
          op: "setEffectParams",
          layer: { id: user.id },
          effect: { index: 2, matchName: E.blur },
          params: [{ param: E.blurriness, value: "#FFFFFF" }]
        },
        "INVALID_VALUE"
      ],
      [
        {
          op: "setEffectParams",
          layer: { id: user.id },
          effect: { index: 2, matchName: E.blur },
          params: [{ param: E.blurriness, value: 40000 }]
        },
        "INVALID_VALUE"
      ],
      [
        {
          op: "addEffect",
          layer: { id: user.id },
          effect: "ADBE Basic Text",
          effectRef: null,
          name: null,
          params: []
        },
        "INVALID_VALUE"
      ],
      [
        {
          op: "setEffectKeys",
          layer: { id: user.id },
          effect: { index: 2, matchName: E.blur },
          param: E.blurriness,
          keys: [{ frame: 60, value: 1, ease: "linear" }]
        },
        "INVALID_VALUE"
      ]
    ];
    for (j = 0; j < refusals.length; j += 1) {
      before = revision(comp);
      raw = handwritten(comp, [
        {
          op: "setEffectEnabled",
          layer: { id: user.id },
          effect: { index: 2, matchName: E.blur },
          enabled: false
        },
        refusals[j][0]
      ]);
      check(
        raw.indexOf('"status":"error"') >= 0 &&
          raw.indexOf('"code":"' + refusals[j][1] + '"') >= 0 &&
          raw.indexOf('"operationIndex":1') >= 0 &&
          raw.indexOf('"partialChanges":false') >= 0,
        "Effect refusal index/code " + j + ": " + raw.substr(0, 200)
      );
      check(
        revision(comp) === before && effect(user, 2).enabled && sentinelPreserved(comp, sentinel),
        "Effect refusal is pre-mutation " + j
      );
    }
    // The per-layer bound counts existing effects: 2 + 15 additions > 16.
    var adds = [];
    for (j = 0; j < 15; j += 1)
      adds[adds.length] = {
        op: "addEffect",
        layer: { id: user.id },
        effect: E.tint,
        effectRef: null,
        name: null,
        params: []
      };
    before = revision(comp);
    raw = handwritten(comp, adds);
    check(
      raw.indexOf('"code":"LIMIT_EXCEEDED"') >= 0 &&
        raw.indexOf('"partialChanges":false') >= 0 &&
        revision(comp) === before &&
        user.property(E.parade).numProperties === 2,
      "Seventeenth effect refused before mutation"
    );
  } catch (error) {
    failed += 1;
    lines[lines.length] = error.description || error.message || "Native effects failure";
  } finally {
    if (scratch.length > 0) {
      try {
        writeFixture(function () {
          for (var i = scratch.length - 1; i >= 0; i -= 1) removeScratch(scratch[i]);
        });
      } catch (error) {
        failed += 1;
        lines[lines.length] = error.description || error.message || "Exact effects cleanup refused";
      }
    }
    $.global.AEMotionAgent = priorHost;
  }
  if (typeof originalIds === "string") {
    check(
      ids() === originalIds && app.project.renderQueue.numItems === originalQueue,
      "Original project inventory/queue preserved"
    );
    for (i = 1; i <= app.project.numItems; i += 1) {
      var item = app.project.item(i),
        prior = original["$" + item.id];
      check(
        prior && item.comment === prior.comment && item.parentFolder.id === prior.parentId,
        "Original project item metadata preserved " + item.id
      );
    }
  }
  var evidence = new File(new File($.fileName).parent.fullName + "/effects-native-readback.txt");
  evidence.encoding = "UTF-8";
  if (evidence.open("w")) {
    evidence.write(lines.join("\n") + "\n");
    evidence.close();
  }
  runner.report(failed === 0, passed + " passed, " + failed + " failed; AE " + app.version, lines);
})();
