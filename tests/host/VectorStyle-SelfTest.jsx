// Trusted Node-compiled paint DATA plus fixed existing-ID batches; no AI code.
(function () {
  var runner = $.global.AE_SELFTEST,
    fixtures = /* @VECTOR_STYLE_PLANS@ */ [],
    priorHost = $.global.AEMotionAgent,
    root = new File($.fileName).parent.parent.parent.fullName,
    nonce =
      new Date().getTime().toString(36) + "_" + Math.floor(Math.random() * 2147483647).toString(36),
    owner = "AEMotionAgentTest:v1 vector-style=" + nonce,
    S = {
      root: "ADBE Root Vectors Group",
      group: "ADBE Vector Group",
      contents: "ADBE Vectors Group",
      rect: "ADBE Vector Shape - Rect",
      ellipse: "ADBE Vector Shape - Ellipse",
      star: "ADBE Vector Shape - Star",
      fill: "ADBE Vector Graphic - Fill",
      stroke: "ADBE Vector Graphic - Stroke",
      gradient: "ADBE Vector Graphic - G-Fill",
      fillColor: "ADBE Vector Fill Color",
      fillOpacity: "ADBE Vector Fill Opacity",
      fillRule: "ADBE Vector Fill Rule",
      strokeColor: "ADBE Vector Stroke Color",
      strokeOpacity: "ADBE Vector Stroke Opacity",
      strokeWidth: "ADBE Vector Stroke Width",
      lineCap: "ADBE Vector Stroke Line Cap",
      lineJoin: "ADBE Vector Stroke Line Join",
      miterLimit: "ADBE Vector Stroke Miter Limit",
      dashes: "ADBE Vector Stroke Dashes",
      dash1: "ADBE Vector Stroke Dash 1",
      offset: "ADBE Vector Stroke Offset"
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
    entry;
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
    return Math.abs(a - b) < 0.00001;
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
      encode({ schemaVersion: 1, requestId: "vector_native", method: method, params: params })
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
        taskId: "vector_existing",
        summary: "Existing-ID paint check",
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
    app.beginUndoGroup("AE Motion Agent vector style fixture");
    try {
      return run();
    } finally {
      app.endUndoGroup();
    }
  }
  function fixture(label) {
    return writeFixture(function () {
      var comp = app.project.items.addComp(
          "AE Motion Agent vector style " + label + " " + nonce,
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
      sentinel.property("ADBE Transform Group").property("ADBE Position").setValue([20, 30]);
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
      sentinel.property(S.root).numProperties === 0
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
  // Reacquire from the layer root every time: indexed wrappers go stale.
  function at(layer, path) {
    var group = layer.property(S.root),
      item = null,
      i;
    for (i = 0; i < path.length; i += 1) {
      if (i > 0) group = item.property(S.contents);
      item = group.property(path[i]);
    }
    return item;
  }
  function order(layer, path) {
    var group = layer.property(S.root),
      names = [],
      i;
    if (path.length > 0) group = at(layer, path).property(S.contents);
    for (i = 1; i <= group.numProperties; i += 1)
      names[names.length] = group.property(i).matchName.replace("ADBE Vector ", "");
    return names.join(",");
  }
  function value(layer, path, name) {
    return at(layer, path).property(name).value;
  }
  // The dashes group always holds seven fixed slots (Dash 1, Gap 1 .. Gap 3,
  // Offset); a slot is active (drawn, writable) only while canSetExpression is
  // true. Active slots report "matchName=value", inactive ones "matchName=-",
  // in native order.
  function dashList(layer, path) {
    var group = at(layer, path).property(S.dashes),
      names = [],
      item,
      i;
    if (!group) return "missing";
    for (i = 1; i <= group.numProperties; i += 1) {
      item = group.property(i);
      names[names.length] =
        item.matchName + (item.canSetExpression === true ? "=" + item.value : "=-");
    }
    return names.join(",");
  }
  function rgb(hex) {
    return [
      parseInt(hex.substr(1, 2), 16) / 255,
      parseInt(hex.substr(3, 2), 16) / 255,
      parseInt(hex.substr(5, 2), 16) / 255
    ];
  }
  function checkDefaults(layer, path, label) {
    var item = at(layer, path);
    if (item.matchName === S.stroke)
      check(
        item.property(S.lineCap).value === 1 &&
          item.property(S.lineJoin).value === 1 &&
          item.property("ADBE Vector Blend Mode").value === 1,
        label + " keeps native unrequested stroke modes"
      );
    else
      check(
        item.property(S.fillRule).value === 1 &&
          item.property("ADBE Vector Blend Mode").value === 1,
        label + " keeps native unrequested fill modes"
      );
  }
  // Prepared user artwork: [1] group{rect, red stroke, hidden blue fill, group{ellipse,
  // green fill}}, [2] gradient fill, [3] keyed fill color, [4] expression stroke width.
  function userArtwork(comp) {
    return writeFixture(function () {
      var layer = comp.layers.addShape(),
        rootGroup,
        contents,
        item,
        color;
      layer.name = "User artwork";
      layer.comment = "User artwork comment";
      layer.selected = false;
      rootGroup = layer.property(S.root);
      rootGroup.addProperty(S.group);
      at(layer, [1]).property(S.contents).addProperty(S.rect);
      at(layer, [1]).property(S.contents).addProperty(S.stroke);
      at(layer, [1]).property(S.contents).addProperty(S.fill);
      at(layer, [1]).property(S.contents).addProperty(S.group);
      at(layer, [1, 4]).property(S.contents).addProperty(S.ellipse);
      at(layer, [1, 4]).property(S.contents).addProperty(S.fill);
      item = at(layer, [1, 2]);
      item.property(S.strokeColor).setValue([1, 0, 0]);
      item.property(S.strokeWidth).setValue(5);
      item.property(S.lineCap).setValue(2);
      item.property(S.lineJoin).setValue(2);
      item = at(layer, [1, 3]);
      item.property(S.fillColor).setValue([0, 0, 1]);
      item.property(S.fillRule).setValue(2);
      item.enabled = false;
      at(layer, [1, 4, 2]).property(S.fillColor).setValue([0, 1, 0]);
      at(layer, [1, 4, 2]).property(S.fillOpacity).setValue(50);
      contents = layer.property(S.root);
      require(contents.canAddProperty(S.gradient), "Verified gradient matchName");
      contents.addProperty(S.gradient);
      layer.property(S.root).addProperty(S.fill);
      color = at(layer, [3]).property(S.fillColor);
      color.setValueAtTime(0, [1, 0, 0]);
      color.setValueAtTime(15 * comp.frameDuration, [0, 0, 1]);
      layer.property(S.root).addProperty(S.stroke);
      at(layer, [4]).property(S.strokeWidth).expression = "value";
      return layer;
    });
  }
  try {
    require(runner &&
      runner.unattended &&
      app.project &&
      /^2[67]\./.test(app.version), "Guarded existing AE 2026 or 2027 required");
    require(fixtures.length === 5, "Generate five trusted vector style fixtures first");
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
      if (entry.name === "paintPartial")
        $.evalFile(new File(root + "/.local/stage-2/VectorStyleFaultHost.jsx"));
      raw = apply(comp, batch);
      refs = references(raw);
      if (entry.name === "paintPartial") {
        $.evalFile(new File(root + "/dist/ae-panel/jsx/host.jsx"));
        check(
          raw.indexOf('"status":"partial"') >= 0 &&
            raw.indexOf('"operationIndex":2') >= 0 &&
            raw.indexOf('"completedOperations":2') >= 0 &&
            raw.indexOf('"partialChanges":true') >= 0,
          "Indexed paint partial failure"
        );
        var partial = app.project.layerByID(refs.card);
        check(
          order(partial, [1]) === "Shape - Rect,Graphic - Stroke,Graphic - Fill",
          "Partial keeps the completed stroke addition"
        );
        check(
          same(value(partial, [1, 2], S.strokeColor), [1, 1, 1]) &&
            near(value(partial, [1, 2], S.strokeWidth), 4) &&
            same(value(partial, [1, 3], S.fillColor), rgb("#0080FF")),
          "Partial stops before the later fill patch"
        );
      } else {
        require(raw.indexOf('"status":"ok"') >= 0, entry.name + " apply failed: " + raw);
        check(
          raw.indexOf('"completedOperations":' + batch.operations.length) >= 0,
          entry.name + " completion count"
        );
      }
      if (entry.name === "paintEdits") {
        var card = app.project.layerByID(refs.card),
          ring = app.project.layerByID(refs.ring);
        check(
          order(card, [1]) === "Shape - Rect,Graphic - Stroke,Graphic - Fill",
          "Stroke added above the fill"
        );
        check(
          same(value(card, [1, 2], S.strokeColor), [1, 1, 1]) &&
            near(value(card, [1, 2], S.strokeOpacity), 50) &&
            near(value(card, [1, 2], S.strokeWidth), 12.5),
          "Added stroke then patched opacity/width"
        );
        check(
          same(value(card, [1, 3], S.fillColor), rgb("#112233")) &&
            near(value(card, [1, 3], S.fillOpacity), 60),
          "Shifted fill patched at its new index; earlier opacity kept"
        );
        check(near(value(card, [1, 3], S.fillColor)[3], 1), "Native alpha preserved");
        checkDefaults(card, [1, 2], "Added stroke");
        checkDefaults(card, [1, 3], "Patched fill");
        check(order(ring, []) === "Group,Graphic - Fill", "Root-level fill appended without move");
        check(
          same(value(ring, [2], S.fillColor), [0, 1, 0]) &&
            near(value(ring, [2], S.fillOpacity), 25),
          "Root-level fill style"
        );
        check(
          order(ring, [1]) === "Shape - Ellipse,Graphic - Fill,Graphic - Stroke",
          "Stroke appended last"
        );
        check(
          same(value(ring, [1, 3], S.strokeColor), [0, 0, 0]) &&
            near(value(ring, [1, 3], S.strokeWidth), 0) &&
            near(value(ring, [1, 3], S.strokeOpacity), 0),
          "Zero-width zero-opacity stroke bounds"
        );
        check(
          same(value(ring, [1, 2], S.fillColor), rgb("#336699")),
          "Created ring fill untouched"
        );
      }
      if (entry.name === "strokeJoins") {
        var joined = app.project.layerByID(refs.card);
        check(
          value(joined, [1, 2], S.lineCap) === 2 &&
            value(joined, [1, 2], S.lineJoin) === 2 &&
            near(value(joined, [1, 2], S.miterLimit), 4),
          "Plan wrote a round join over bevel; the native miter limit reads 4"
        );
      }
      if (entry.name === "strokeDetails") {
        var detailed = app.project.layerByID(refs.card);
        check(
          order(detailed, [1]) === "Shape - Rect,Graphic - Stroke,Graphic - Fill",
          "Plan stroke added above the fill"
        );
        check(
          near(value(detailed, [1, 2], S.strokeWidth), 6) &&
            value(detailed, [1, 2], S.lineCap) === 1 &&
            value(detailed, [1, 2], S.lineJoin) === 1 &&
            near(value(detailed, [1, 2], S.miterLimit), 2),
          "Plan wrote cap/join/miter (later patch wins)"
        );
        check(
          dashList(detailed, [1, 2]) ===
            "ADBE Vector Stroke Dash 1=10,ADBE Vector Stroke Gap 1=4," +
              "ADBE Vector Stroke Dash 2=2,ADBE Vector Stroke Gap 2=6," +
              "ADBE Vector Stroke Dash 3=-,ADBE Vector Stroke Gap 3=-,ADBE Vector Stroke Offset=5",
          "Plan dashes activate two pairs plus offset; Dash 3/Gap 3 stay inactive"
        );
        check(same(value(detailed, [1, 2], S.strokeColor), [1, 1, 1]), "Plan stroke colour");
      }
      if (entry.name === "paintCopies") {
        var badge = app.project.layerByID(refs.polygon),
          badgeCopy = app.project.layerByID(refs.badgeCopy);
        check(
          badge.id !== badgeCopy.id && badgeCopy.index === badge.index - 1,
          "Distinct copy directly above"
        );
        check(
          order(badge, [1]) === "Shape - Star,Graphic - Stroke,Graphic - Fill",
          "Original contents"
        );
        check(
          order(badgeCopy, [1]) === "Graphic - Fill,Shape - Star,Graphic - Stroke,Graphic - Fill",
          "Copy contents with a fill moved to index 1"
        );
        check(
          same(value(badge, [1, 2], S.strokeColor), [1, 1, 0]) &&
            near(value(badge, [1, 2], S.strokeWidth), 3) &&
            near(value(badge, [1, 2], S.strokeOpacity), 80),
          "Original stroke unaffected by the copy patch"
        );
        check(
          same(value(badge, [1, 3], S.fillColor), [0, 1, 1]),
          "Original fill patched after copying"
        );
        check(
          same(value(badgeCopy, [1, 3], S.strokeColor), [1, 0, 0]) &&
            near(value(badgeCopy, [1, 3], S.strokeWidth), 3),
          "Copy stroke patched independently"
        );
        check(
          same(value(badgeCopy, [1, 4], S.fillColor), rgb("#12AB34")),
          "Copy keeps pre-patch fill"
        );
        check(same(value(badgeCopy, [1, 1], S.fillColor), [0, 0, 1]), "Copy addition at index 1");
      }
      check(sentinelPreserved(comp, sentinel), entry.name + " scratch artwork/selection preserved");
      check(
        raw.indexOf('"createdSourceRefs":{}') >= 0 && raw.indexOf('"createdItemIds":[]') >= 0,
        entry.name + " no backing resources"
      );
    }
    // Existing-ID user artwork: inspection, explicit edits and refusals.
    var existing = fixture("existing");
    comp = existing.comp;
    sentinel = existing.sentinel;
    var user = userArtwork(comp),
      text = writeFixture(function () {
        var layer = comp.layers.addText("Scratch text");
        user.selected = false;
        layer.selected = false;
        sentinel.selected = true;
        return layer;
      });
    raw = call("inspectLayers", { compId: comp.id, layerIds: [user.id, text.id, sentinel.id] });
    check(
      raw.indexOf('"status":"ok"') >= 0 && raw.indexOf('"complete":true') >= 0,
      "Inspection complete"
    );
    check(
      raw.indexOf('"path":[1,3],"matchName":"' + S.fill + '"') >= 0 &&
        raw.indexOf(
          '"enabled":false,"color":{"value":[0,0,1],"keyed":false,"expressionEnabled":false},"opacity":{"value":100,"keyed":false,"expressionEnabled":false}'
        ) >= 0,
      "Inspection reports hidden fill path, values and flags"
    );
    check(
      raw.indexOf('"path":[1,4,2],"matchName":"' + S.fill + '"') >= 0 &&
        raw.indexOf('"path":[2],"matchName":"' + S.gradient + '"') >= 0,
      "Inspection reports nested and gradient items in pre-order"
    );
    check(
      raw.indexOf('"width":{"value":5,"keyed":false,"expressionEnabled":false}') >= 0 &&
        raw.indexOf('"keyed":true,"expressionEnabled":false') >= 0 &&
        raw.indexOf('"expressionEnabled":true') >= 0,
      "Inspection reports stroke width, keyed color and expression flags"
    );
    check(
      raw.indexOf('"vectors":null') >= 0 &&
        raw.indexOf('"vectors":{"complete":true,"items":[]}') >= 0,
      "Text reports null vectors; an empty shape reports no items"
    );
    var before = revision(comp);
    raw = handwritten(comp, [
      { op: "setFill", layer: { id: user.id }, vector: [1, 3], fill: { color: [1, 0.5, 0] } },
      { op: "setStroke", layer: { id: user.id }, vector: [1, 2], stroke: { width: 9 } },
      {
        op: "addStroke",
        layer: { id: user.id },
        group: [1, 4],
        index: 2,
        stroke: { color: [0, 0, 0], opacity: 100, width: 2 }
      },
      { op: "setFill", layer: { id: user.id }, vector: [1, 4, 3], fill: { opacity: 75 } },
      { op: "setFill", layer: { id: user.id }, vector: [3], fill: { opacity: 40 } },
      { op: "setStroke", layer: { id: user.id }, vector: [4], stroke: { color: [0, 1, 0] } },
      {
        op: "addFill",
        layer: { id: user.id },
        group: [],
        index: 1,
        fill: { color: [1, 1, 0], opacity: 100 }
      }
    ]);
    check(raw.indexOf('"status":"ok"') >= 0, "Existing-ID paint batch: " + raw.substr(0, 300));
    check(
      raw.indexOf('"changedLayerIds":[' + user.id + "]") >= 0,
      "Only the explicit target changed"
    );
    check(revision(comp) !== before, "Paint edits invalidate the inspected revision");
    check(
      order(user, []) === "Graphic - Fill,Group,Graphic - G-Fill,Graphic - Fill,Graphic - Stroke",
      "Root fill moved to index 1"
    );
    check(
      same(value(user, [2, 3], S.fillColor), [1, 0.5, 0]) &&
        at(user, [2, 3]).enabled === false &&
        value(user, [2, 3], S.fillRule) === 2 &&
        near(value(user, [2, 3], S.fillOpacity), 100),
      "Hidden fill recolored; enabled/rule/opacity kept"
    );
    check(
      near(value(user, [2, 2], S.strokeWidth), 9) &&
        same(value(user, [2, 2], S.strokeColor), [1, 0, 0]) &&
        value(user, [2, 2], S.lineCap) === 2 &&
        value(user, [2, 2], S.lineJoin) === 2,
      "Stroke width patched; color/cap/join kept"
    );
    check(
      order(user, [2, 4]) === "Shape - Ellipse,Graphic - Stroke,Graphic - Fill",
      "Nested stroke inserted at index 2"
    );
    check(
      near(value(user, [2, 4, 3], S.fillOpacity), 75) &&
        same(value(user, [2, 4, 3], S.fillColor), [0, 1, 0]),
      "Shifted nested fill patched at its new index"
    );
    var keyed = at(user, [4]).property(S.fillColor);
    check(
      keyed.numKeys === 2 &&
        same(keyed.keyValue(1), [1, 0, 0]) &&
        near(value(user, [4], S.fillOpacity), 40),
      "Keyed color keys untouched while opacity patched"
    );
    var expressionWidth = at(user, [5]).property(S.strokeWidth);
    check(
      expressionWidth.expressionEnabled &&
        expressionWidth.expression === "value" &&
        same(value(user, [5], S.strokeColor), [0, 1, 0]),
      "Expression width untouched while color patched"
    );
    check(same(value(user, [1], S.fillColor), [1, 1, 0]), "Root addition style");
    check(
      user.comment === "User artwork comment" && user.name === "User artwork",
      "User metadata preserved"
    );
    check(sentinelPreserved(comp, sentinel), "Existing-ID edit restores scratch selection");
    var refusals = [
      [{ op: "setFill", layer: { id: user.id }, vector: [3], fill: { opacity: 1 } }, "UNSUPPORTED"],
      [
        { op: "setFill", layer: { id: user.id }, vector: [4], fill: { color: [0, 0, 0] } },
        "INVALID_VALUE"
      ],
      [
        { op: "setStroke", layer: { id: user.id }, vector: [5], stroke: { width: 1 } },
        "UNSUPPORTED"
      ],
      [
        { op: "setStroke", layer: { id: user.id }, vector: [2, 3], stroke: { width: 1 } },
        "INVALID_VALUE"
      ],
      [
        { op: "setFill", layer: { id: user.id }, vector: [2], fill: { opacity: 1 } },
        "INVALID_VALUE"
      ],
      [
        { op: "setFill", layer: { id: user.id }, vector: [2, 9], fill: { opacity: 1 } },
        "PROPERTY_NOT_FOUND"
      ],
      [
        {
          op: "addFill",
          layer: { id: user.id },
          group: [2, 4],
          index: 5,
          fill: { color: [0, 0, 0], opacity: 1 }
        },
        "INVALID_VALUE"
      ],
      [
        {
          op: "addFill",
          layer: { id: user.id },
          group: [2, 1],
          index: 1,
          fill: { color: [0, 0, 0], opacity: 1 }
        },
        "PROPERTY_NOT_FOUND"
      ],
      [{ op: "setFill", layer: { id: text.id }, vector: [1], fill: { opacity: 1 } }, "UNSUPPORTED"],
      [
        { op: "setFill", layer: { id: user.id }, vector: [1], fill: { color: [1.5, 0, 0] } },
        "INVALID_VALUE"
      ],
      [
        { op: "setStroke", layer: { id: user.id }, vector: [2, 2], stroke: { width: 16001 } },
        "INVALID_VALUE"
      ],
      [
        { op: "setFill", layer: { id: user.id }, vector: [1], fill: { opacity: 101 } },
        "INVALID_VALUE"
      ],
      [
        {
          op: "addStroke",
          layer: { id: user.id },
          group: [2],
          index: 1,
          stroke: { color: [0, 0, 0], opacity: 1 }
        },
        "INVALID_VALUE"
      ],
      [
        {
          op: "setFill",
          layer: { id: user.id },
          vector: [1],
          fill: { opacity: 1, script: "app.quit()" }
        },
        "INVALID_VALUE"
      ]
    ];
    for (j = 0; j < refusals.length; j += 1) {
      before = revision(comp);
      raw = handwritten(comp, [
        { op: "setFill", layer: { id: user.id }, vector: [1], fill: { opacity: 33 } },
        refusals[j][0]
      ]);
      check(
        raw.indexOf('"status":"error"') >= 0 &&
          raw.indexOf('"code":"' + refusals[j][1] + '"') >= 0 &&
          raw.indexOf('"operationIndex":1') >= 0 &&
          raw.indexOf('"partialChanges":false') >= 0,
        "Paint refusal index/code " + j + ": " + raw.substr(0, 200)
      );
      check(
        revision(comp) === before &&
          near(value(user, [1], S.fillOpacity), 100) &&
          sentinelPreserved(comp, sentinel),
        "Paint refusal is pre-mutation " + j
      );
    }
    // Stroke details: caps, joins, miter limit and dashes on existing artwork.
    var strokePath = [2, 2],
      beforeJoin = value(user, [2, 2], S.lineJoin),
      beforeMiter = value(user, [2, 2], S.miterLimit),
      detailProblem;
    raw = handwritten(comp, [
      {
        op: "setStroke",
        layer: { id: user.id },
        vector: strokePath,
        stroke: { lineCap: "butt" }
      }
    ]);
    check(
      raw.indexOf('"status":"ok"') >= 0 && value(user, strokePath, S.lineCap) === 1,
      "Butt line cap: " + raw.substr(0, 240)
    );
    check(
      value(user, strokePath, S.lineJoin) === beforeJoin &&
        near(value(user, strokePath, S.miterLimit), beforeMiter),
      "Unrequested join and miter limit kept"
    );
    raw = handwritten(comp, [
      {
        op: "setStroke",
        layer: { id: user.id },
        vector: strokePath,
        stroke: { lineCap: "round" }
      }
    ]);
    check(
      raw.indexOf('"status":"ok"') >= 0 && value(user, strokePath, S.lineCap) === 2,
      "Round line cap: " + raw.substr(0, 240)
    );
    raw = handwritten(comp, [
      {
        op: "setStroke",
        layer: { id: user.id },
        vector: strokePath,
        stroke: { lineJoin: "miter", miterLimit: 8 }
      }
    ]);
    check(
      raw.indexOf('"status":"ok"') >= 0 &&
        value(user, strokePath, S.lineJoin) === 1 &&
        near(value(user, strokePath, S.miterLimit), 8),
      "Miter join and miter limit 8: " + raw.substr(0, 240)
    );
    // AE keeps a miter limit only under a Miter join (another join resets it
    // to 4), so a limit with a bevel join is refused before anything runs.
    raw = handwritten(comp, [
      {
        op: "setStroke",
        layer: { id: user.id },
        vector: strokePath,
        stroke: { lineJoin: "bevel", miterLimit: 8 }
      }
    ]);
    check(
      raw.indexOf('"code":"INVALID_VALUE"') >= 0 &&
        value(user, strokePath, S.lineJoin) === 1 &&
        near(value(user, strokePath, S.miterLimit), 8),
      "Miter limit with a bevel join refused, stroke unchanged: " + raw.substr(0, 240)
    );
    raw = handwritten(comp, [
      {
        op: "setStroke",
        layer: { id: user.id },
        vector: strokePath,
        stroke: { lineJoin: "bevel" }
      }
    ]);
    check(
      raw.indexOf('"status":"ok"') >= 0 &&
        value(user, strokePath, S.lineJoin) === 3 &&
        near(value(user, strokePath, S.miterLimit), 4),
      "Bevel join resets the native miter limit to 4: " + raw.substr(0, 240)
    );
    raw = handwritten(comp, [
      {
        op: "setStroke",
        layer: { id: user.id },
        vector: strokePath,
        stroke: {
          dashes: {
            pattern: [
              { dash: 10, gap: 4 },
              { dash: 2, gap: 6 }
            ],
            offset: 5
          }
        }
      }
    ]);
    check(
      raw.indexOf('"status":"ok"') >= 0 &&
        dashList(user, strokePath) ===
          "ADBE Vector Stroke Dash 1=10,ADBE Vector Stroke Gap 1=4," +
            "ADBE Vector Stroke Dash 2=2,ADBE Vector Stroke Gap 2=6," +
            "ADBE Vector Stroke Dash 3=-,ADBE Vector Stroke Gap 3=-,ADBE Vector Stroke Offset=5",
      "Two dash pairs plus offset: five slots active, Dash 3/Gap 3 inactive: " + raw.substr(0, 240)
    );
    raw = call("inspectLayers", { compId: comp.id, layerIds: [user.id] });
    check(
      raw.indexOf('"lineCap":{"value":"round"') >= 0 &&
        raw.indexOf('"lineJoin":{"value":"bevel"') >= 0 &&
        raw.indexOf('"miterLimit":{"value":4,"keyed":false,"expressionEnabled":false}') >= 0 &&
        raw.indexOf(
          '"dashes":{"pattern":[{"dash":10,"gap":4},{"dash":2,"gap":6}],"offset":5,' +
            '"keyed":false,"expressionEnabled":false}'
        ) >= 0,
      "Inspection reports caps, joins, the miter limit and the dash set"
    );
    raw = handwritten(comp, [
      {
        op: "setStroke",
        layer: { id: user.id },
        vector: strokePath,
        stroke: { dashes: { pattern: [{ dash: 7, gap: 3 }] } }
      }
    ]);
    check(
      raw.indexOf('"status":"ok"') >= 0 &&
        dashList(user, strokePath) ===
          "ADBE Vector Stroke Dash 1=7,ADBE Vector Stroke Gap 1=3," +
            "ADBE Vector Stroke Dash 2=-,ADBE Vector Stroke Gap 2=-,ADBE Vector Stroke Dash 3=-,ADBE Vector Stroke Gap 3=-,ADBE Vector Stroke Offset=-",
      "One-pair replacement leaves only Dash 1/Gap 1 active: " + raw.substr(0, 240)
    );
    raw = call("inspectLayers", { compId: comp.id, layerIds: [user.id] });
    check(
      raw.indexOf(
        '"dashes":{"pattern":[{"dash":7,"gap":3}],"offset":null,' +
          '"keyed":false,"expressionEnabled":false}'
      ) >= 0,
      "Inspection reports the one-pair pattern; an inactive offset reads null"
    );
    raw = handwritten(comp, [
      {
        op: "setStroke",
        layer: { id: user.id },
        vector: strokePath,
        stroke: { dashes: null }
      }
    ]);
    check(
      raw.indexOf('"status":"ok"') >= 0 &&
        dashList(user, strokePath) ===
          "ADBE Vector Stroke Dash 1=-,ADBE Vector Stroke Gap 1=-,ADBE Vector Stroke Dash 2=-,ADBE Vector Stroke Gap 2=-,ADBE Vector Stroke Dash 3=-,ADBE Vector Stroke Gap 3=-,ADBE Vector Stroke Offset=-",
      "dashes null deactivates every slot: " + raw.substr(0, 240)
    );
    raw = call("inspectLayers", { compId: comp.id, layerIds: [user.id] });
    check(raw.indexOf('"dashes":null') >= 0, "Inspection reports no dashes after clearing");
    raw = handwritten(comp, [
      {
        op: "addStroke",
        layer: { id: user.id },
        group: [2],
        index: 1,
        stroke: {
          color: [0, 0, 1],
          opacity: 100,
          width: 3,
          lineCap: "projecting",
          lineJoin: "miter",
          miterLimit: 2,
          dashes: { pattern: [{ dash: 1, gap: 2 }] }
        }
      }
    ]);
    check(
      raw.indexOf('"status":"ok"') >= 0 &&
        order(user, [2]) ===
          "Graphic - Stroke,Shape - Rect,Graphic - Stroke,Graphic - Fill,Group" &&
        value(user, [2, 1], S.lineCap) === 3 &&
        value(user, [2, 1], S.lineJoin) === 1 &&
        near(value(user, [2, 1], S.miterLimit), 2) &&
        near(value(user, [2, 1], S.strokeWidth), 3) &&
        dashList(user, [2, 1]) ===
          "ADBE Vector Stroke Dash 1=1,ADBE Vector Stroke Gap 1=2," +
            "ADBE Vector Stroke Dash 2=-,ADBE Vector Stroke Gap 2=-,ADBE Vector Stroke Dash 3=-,ADBE Vector Stroke Gap 3=-,ADBE Vector Stroke Offset=-",
      "Added stroke carries its details and dashes: " + raw.substr(0, 240)
    );
    check(
      value(user, [2, 3], S.lineCap) === 2 &&
        value(user, [2, 3], S.lineJoin) === 3 &&
        dashList(user, [2, 3]) ===
          "ADBE Vector Stroke Dash 1=-,ADBE Vector Stroke Gap 1=-,ADBE Vector Stroke Dash 2=-,ADBE Vector Stroke Gap 2=-,ADBE Vector Stroke Dash 3=-,ADBE Vector Stroke Gap 3=-,ADBE Vector Stroke Offset=-",
      "The earlier stroke keeps its cap, join and no active dashes"
    );
    for (detailProblem = 0; detailProblem < 2; detailProblem += 1) {
      check(
        handwritten(comp, [
          detailProblem === 0
            ? {
                op: "setStroke",
                layer: { id: user.id },
                vector: [2, 3],
                stroke: { lineCap: "square" }
              }
            : {
                op: "setFill",
                layer: { id: user.id },
                vector: [2, 3],
                fill: { lineCap: "round" }
              }
        ]).indexOf('"code":"INVALID_VALUE"') >= 0,
        "Stroke detail refusal " + detailProblem
      );
    }
    // Native-only activation: the harness itself adds Dash 1 + Offset to the
    // earlier stroke; the other slots stay inactive and the inspection reports
    // the lone pair with a null gap plus the offset.
    writeFixture(function () {
      at(user, [2, 3]).property(S.dashes).addProperty(S.dash1);
      at(user, [2, 3]).property(S.dashes).addProperty(S.offset);
      at(user, [2, 3]).property(S.dashes).property(S.dash1).setValue(8);
      at(user, [2, 3]).property(S.dashes).property(S.offset).setValue(3);
    });
    check(
      dashList(user, [2, 3]) ===
        "ADBE Vector Stroke Dash 1=8,ADBE Vector Stroke Gap 1=-,ADBE Vector Stroke Dash 2=-,ADBE Vector Stroke Gap 2=-,ADBE Vector Stroke Dash 3=-,ADBE Vector Stroke Gap 3=-,ADBE Vector Stroke Offset=3",
      "Native Dash 1 + Offset activation; the other slots stay inactive"
    );
    raw = call("inspectLayers", { compId: comp.id, layerIds: [user.id] });
    check(
      raw.indexOf(
        '"dashes":{"pattern":[{"dash":8,"gap":null}],"offset":3,' +
          '"keyed":false,"expressionEnabled":false}'
      ) >= 0,
      "Inspection reports the lone active dash with a null gap and the offset"
    );
    // Contents beyond the inspected bound report incomplete and refuse paint edits.
    var large = writeFixture(function () {
      var layer = comp.layers.addShape(),
        k;
      layer.name = "Large artwork";
      layer.selected = false;
      for (k = 0; k < 257; k += 1) layer.property(S.root).addProperty(S.rect);
      layer.selected = false;
      sentinel.selected = true;
      return layer;
    });
    raw = call("inspectLayers", { compId: comp.id, layerIds: [large.id] });
    check(
      raw.indexOf('"vectors":{"complete":false,"items":[]}') >= 0,
      "Oversized contents inspect as incomplete"
    );
    before = revision(comp);
    raw = handwritten(comp, [
      {
        op: "addFill",
        layer: { id: large.id },
        group: [],
        index: 1,
        fill: { color: [0, 0, 0], opacity: 1 }
      }
    ]);
    check(
      raw.indexOf('"code":"LIMIT_EXCEEDED"') >= 0 &&
        raw.indexOf('"partialChanges":false') >= 0 &&
        revision(comp) === before,
      "Oversized contents refuse paint before mutation"
    );
    check(large.property(S.root).numProperties === 257, "Oversized artwork unchanged");
  } catch (error) {
    failed += 1;
    lines[lines.length] = error.description || error.message || "Native vector style failure";
  } finally {
    if (scratch.length > 0) {
      try {
        writeFixture(function () {
          for (var i = scratch.length - 1; i >= 0; i -= 1) removeScratch(scratch[i]);
        });
      } catch (error) {
        failed += 1;
        lines[lines.length] = error.description || error.message || "Exact vector cleanup refused";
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
        before = original["$" + item.id];
      check(
        before && item.comment === before.comment && item.parentFolder.id === before.parentId,
        "Original project item metadata preserved " + item.id
      );
    }
  }
  var evidence = new File(new File($.fileName).parent.fullName + "/vector-native-readback.txt");
  evidence.encoding = "UTF-8";
  if (evidence.open("w")) {
    evidence.write(lines.join("\n") + "\n");
    evidence.close();
  }
  runner.report(failed === 0, passed + " passed, " + failed + " failed; AE " + app.version, lines);
})();
