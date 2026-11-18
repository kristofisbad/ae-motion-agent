// Trusted Node-compiled layer-switch DATA plus fixed existing-ID batches; no AI code.
// Stage 9b-4: adjustment layers, every blend mode and matte type, the video
// switch, a hidden displacement map layer, matte links and their refusals.
(function () {
  var runner = $.global.AE_SELFTEST,
    fixtures = /* @SWITCH_PLANS@ */ [],
    blendModes = /* @BLEND_MODES@ */ {},
    matteTypes = /* @MATTE_TYPES@ */ {},
    priorHost = $.global.AEMotionAgent,
    root = new File($.fileName).parent.parent.parent.fullName,
    nonce =
      new Date().getTime().toString(36) + "_" + Math.floor(Math.random() * 2147483647).toString(36),
    owner = "AEMotionAgentTest:v1 switches=" + nonce,
    scratch = [],
    sources = [],
    folders = [],
    observed = [],
    original = {},
    originalIds,
    originalQueue,
    passed = 0,
    failed = 0,
    lines = [],
    key,
    comp,
    sentinel,
    raw,
    refs,
    art,
    map,
    grade,
    spare,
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
      name;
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
    for (name in value)
      if (Object.prototype.hasOwnProperty.call(value, name))
        values[values.length] = encode(name) + ":" + encode(value[name]);
    return "{" + values.join(",") + "}";
  }
  function call(method, params) {
    return $.global.AEMotionAgent.execute(
      encode({ schemaVersion: 1, requestId: "switches_native", method: method, params: params })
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
        taskId: "switches_existing",
        summary: "Existing-ID layer switch check",
        compId: comp.id,
        expectRevision: revision(comp),
        operations: operations
      }
    });
  }
  function ok(raw) {
    return raw.indexOf('"status":"ok"') >= 0;
  }
  function detail(layer) {
    return call("inspectLayers", { compId: comp.id, layerIds: [layer.id] });
  }
  function numbers(raw, field) {
    var match = new RegExp('"' + field + '":\\{([^}]*)\\}').exec(raw),
      result = {},
      pattern = /"([A-Za-z][A-Za-z0-9_-]*)":([0-9]+)/g,
      found;
    require(match, "Missing " + field + ": " + raw);
    while ((found = pattern.exec(match[1])) !== null) result[found[1]] = Number(found[2]);
    return result;
  }
  function folderIds(raw) {
    var match = /"createdFolderIds":\[([0-9,]*)\]/.exec(raw),
      parts,
      result = [],
      i;
    require(match, "Missing created folder IDs: " + raw);
    parts = match[1].length > 0 ? match[1].split(",") : [];
    for (i = 0; i < parts.length; i += 1) result[result.length] = Number(parts[i]);
    return result;
  }
  function item(id) {
    var i;
    for (i = 1; i <= app.project.numItems; i += 1)
      if (app.project.item(i).id === id) return app.project.item(i);
    return null;
  }
  function writeFixture(run) {
    app.beginUndoGroup("AE Motion Agent switches fixture");
    try {
      return run();
    } finally {
      app.endUndoGroup();
    }
  }
  function fixture(label) {
    return writeFixture(function () {
      var comp = app.project.items.addComp(
          "AE Motion Agent switches " + label + " " + nonce,
          1920,
          1080,
          1,
          2,
          30
        ),
        sentinel;
      scratch[scratch.length] = comp;
      comp.comment = owner;
      sentinel = comp.layers.addShape();
      sentinel.name = "Scratch sentinel";
      sentinel.comment = "Scratch user comment";
      sentinel.selected = true;
      return { comp: comp, sentinel: sentinel };
    });
  }
  function sentinelPreserved() {
    return (
      comp.selectedLayers.length === 1 &&
      comp.selectedLayers[0].id === sentinel.id &&
      sentinel.comment === "Scratch user comment" &&
      sentinel.enabled &&
      !sentinel.hasTrackMatte &&
      !sentinel.isTrackMatte &&
      sentinel.blendingMode === BlendingMode.NORMAL
    );
  }
  function refused(operations, code, label) {
    var raw;
    before = revision(comp);
    raw = handwritten(comp, operations);
    check(
      raw.indexOf('"code":"' + code + '"') >= 0 &&
        raw.indexOf('"partialChanges":false') >= 0 &&
        revision(comp) === before,
      label + " refused before mutation: " + raw.substr(0, 300)
    );
  }
  // [time, comment, duration, label, owned] of every native marker, in key order.
  function markerRows(property) {
    var rows = [],
      i,
      value,
      parameters;
    for (i = 1; i <= property.numKeys; i += 1) {
      value = property.keyValue(i);
      parameters = value.getParameters();
      rows[rows.length] = [
        property.keyTime(i),
        value.comment,
        value.duration,
        value.label,
        parameters["AEMotionAgent:v1"] === "1"
      ];
    }
    return rows;
  }
  function seedMarker(property, time, comment, parameters) {
    var value = new MarkerValue(comment);
    if (parameters) value.setParameters(parameters);
    writeFixture(function () {
      property.setValueAtTime(time, value);
    });
  }
  function markerRow(rows, index, frame, comment, duration, label, owned) {
    var row = rows[index];
    return (
      !!row &&
      near(row[0], frame / 30) &&
      row[1] === comment &&
      near(row[2], duration / 30) &&
      row[3] === label &&
      row[4] === owned
    );
  }
  function markers() {
    var compMarkers = comp.markerProperty,
      holder,
      count,
      rows;
    require(typeof MarkerValue === "function" && compMarkers, "Native marker APIs required");
    writeFixture(function () {
      holder = comp.layers.addShape();
      holder.name = "Marker holder";
      // Starts 10 frames late: layer marker times must still read as comp time.
      holder.startTime = 10 / 30;
      holder.selected = false;
      sentinel.selected = true;
    });
    // Comp markers: tagged, durations and labels, no layer reported.
    raw = handwritten(comp, [
      {
        op: "addMarkers",
        target: { comp: true },
        markers: [
          { frame: 0, comment: "1.1", duration: 0, label: 1 },
          { frame: 15, comment: "beat", duration: 5, label: 0 }
        ],
        replaceOwned: false
      }
    ]);
    rows = markerRows(compMarkers);
    check(
      ok(raw) &&
        rows.length === 2 &&
        markerRow(rows, 0, 0, "1.1", 0, 1, true) &&
        markerRow(rows, 1, 15, "beat", 5, 0, true) &&
        /"changedLayerIds":\[\]/.test(raw),
      "Comp markers written and tagged: " + raw.substr(0, 300)
    );
    raw = call("inspectComp", { compId: comp.id });
    check(
      raw.indexOf('"compMarkers":2') >= 0 && raw.indexOf('"ownedMarkers":2') >= 0,
      "Inspection reports comp marker counts: " + raw.substr(0, 300)
    );
    // Layer markers on a layer that starts later: native key time is comp time.
    raw = handwritten(comp, [
      {
        op: "addMarkers",
        target: { layer: { id: holder.id } },
        markers: [{ frame: 20, comment: "layer", duration: 4, label: 2 }],
        replaceOwned: false
      }
    ]);
    rows = markerRows(holder.property("ADBE Marker"));
    observed[observed.length] =
      "layer start " +
      holder.startTime +
      " marker key time for frame 20: " +
      (rows.length > 0 ? rows[0][0] : "none");
    check(
      ok(raw) &&
        near(holder.startTime, 10 / 30) &&
        rows.length === 1 &&
        markerRow(rows, 0, 20, "layer", 4, 2, true) &&
        new RegExp('"changedLayerIds":\\[[0-9,]*\\b' + holder.id + "\\b").test(raw),
      "Layer marker key time equals comp time with a late start: " + raw.substr(0, 300)
    );
    raw = detail(holder);
    check(
      raw.indexOf('"markers":1') >= 0 && raw.indexOf('"ownedMarkers":1') >= 0,
      "Inspection reports layer marker counts: " + raw.substr(0, 200)
    );
    // Moving the layer moves its markers: frame 20 becomes frame 25.
    raw = handwritten(comp, [
      { op: "setTiming", layer: { id: holder.id }, timing: { startFrame: 15 } }
    ]);
    rows = markerRows(holder.property("ADBE Marker"));
    check(
      ok(raw) && rows.length === 1 && markerRow(rows, 0, 25, "layer", 4, 2, true),
      "Layer markers follow a start change: " + raw.substr(0, 200)
    );
    refused(
      [
        { op: "setTiming", layer: { id: holder.id }, timing: { startFrame: 10 } },
        {
          op: "addMarkers",
          target: { layer: { id: holder.id } },
          markers: [{ frame: 20, comment: "", duration: 0, label: 0 }],
          replaceOwned: false
        }
      ],
      "INVALID_VALUE",
      "Marker moved by an earlier setTiming collides at its new frame"
    );
    // replaceOwned removes every owned marker on the target first (both "1.1"
    // and "beat"); user and foreign-tool markers are never replaced or removed.
    seedMarker(compMarkers, 40 / 30, "mine");
    seedMarker(compMarkers, 45 / 30, "beat", { "ideas-beat-markers": "1" });
    raw = handwritten(comp, [
      {
        op: "addMarkers",
        target: { comp: true },
        markers: [
          { frame: 15, comment: "again", duration: 0, label: 0 },
          { frame: 50, comment: "late", duration: 0, label: 3 }
        ],
        replaceOwned: true
      }
    ]);
    rows = markerRows(compMarkers);
    check(
      ok(raw) &&
        rows.length === 4 &&
        markerRow(rows, 0, 15, "again", 0, 0, true) &&
        markerRow(rows, 1, 40, "mine", 0, 0, false) &&
        markerRow(rows, 2, 45, "beat", 0, 0, false) &&
        markerRow(rows, 3, 50, "late", 0, 3, true),
      "replaceOwned keeps user and foreign markers: " + raw.substr(0, 300)
    );
    // Without replaceOwned an owned marker also blocks its frame.
    count = markerRows(compMarkers).length;
    refused(
      [
        {
          op: "addMarkers",
          target: { comp: true },
          markers: [
            { frame: 7, comment: "", duration: 0, label: 0 },
            { frame: 40, comment: "clash", duration: 0, label: 0 }
          ],
          replaceOwned: true
        }
      ],
      "INVALID_VALUE",
      "A marker on a user marker's time"
    );
    check(markerRows(compMarkers).length === count, "Refused marker batch left markers unchanged");
    refused(
      [
        {
          op: "addMarkers",
          target: { comp: true },
          markers: [{ frame: 15, comment: "", duration: 0, label: 0 }],
          replaceOwned: false
        }
      ],
      "INVALID_VALUE",
      "A marker on an owned marker's time without replaceOwned"
    );
    refused(
      [
        {
          op: "addMarkers",
          target: { comp: true },
          markers: [{ frame: 60, comment: "", duration: 0, label: 0 }],
          replaceOwned: false
        }
      ],
      "INVALID_VALUE",
      "A marker frame past the comp end"
    );
    refused(
      [
        {
          op: "addMarkers",
          target: { comp: true },
          markers: [{ frame: 55, comment: "", duration: 6, label: 0 }],
          replaceOwned: false
        }
      ],
      "INVALID_VALUE",
      "A marker duration past the comp end"
    );
    writeFixture(function () {
      holder.locked = true;
    });
    refused(
      [
        {
          op: "addMarkers",
          target: { layer: { id: holder.id } },
          markers: [{ frame: 1, comment: "", duration: 0, label: 0 }],
          replaceOwned: false
        }
      ],
      "LAYER_LOCKED",
      "Markers on a locked layer"
    );
    writeFixture(function () {
      holder.locked = false;
    });
    // removeOwnedMarkers removes only owned markers; zero owned is not an error.
    raw = handwritten(comp, [
      { op: "removeOwnedMarkers", target: { comp: true } },
      { op: "removeOwnedMarkers", target: { layer: { id: holder.id } } },
      { op: "removeOwnedMarkers", target: { comp: true } }
    ]);
    rows = markerRows(compMarkers);
    check(
      ok(raw) &&
        rows.length === 2 &&
        markerRow(rows, 0, 40, "mine", 0, 0, false) &&
        markerRow(rows, 1, 45, "beat", 0, 0, false) &&
        holder.property("ADBE Marker").numKeys === 0,
      "removeOwnedMarkers removes only owned markers: " + raw.substr(0, 300)
    );
    raw = handwritten(comp, [{ op: "removeOwnedMarkers", target: { comp: true } }]);
    check(ok(raw) && markerRows(compMarkers).length === 2, "No owned markers is not an error");
  }
  try {
    require(runner &&
      runner.unattended &&
      app.project &&
      /^2[67]\./.test(app.version), "Guarded existing AE 2026 or 2027 required");
    require(fixtures.length === 1, "Generate the trusted layer switch fixture first");
    require(app.project.numItems <= 10000, "Bounded harness inventory");
    require(typeof BlendingMode !== "undefined" &&
      typeof TrackMatteType !== "undefined", "Native blend and matte enums required");
    originalIds = ids();
    originalQueue = app.project.renderQueue.numItems;
    for (var i = 1; i <= app.project.numItems; i += 1) {
      var entry = app.project.item(i);
      original["$" + entry.id] = { comment: entry.comment, parentId: entry.parentFolder.id };
    }
    $.evalFile(new File(root + "/dist/ae-panel/jsx/host.jsx"));
    var context = fixture(fixtures[0].name);
    comp = context.comp;
    sentinel = context.sentinel;
    raw = apply(comp, fixtures[0].batch);
    require(ok(raw), "Layer switch fixture applied: " + raw.substr(0, 400));
    refs = numbers(raw, "createdRefs");
    var sourceRefs = numbers(raw, "createdSourceRefs"),
      newFolders = folderIds(raw);
    for (key in sourceRefs)
      if (Object.prototype.hasOwnProperty.call(sourceRefs, key)) {
        require(!original["$" + sourceRefs[key]], "Generated source is new");
        sources[sources.length] = item(sourceRefs[key]);
      }
    for (i = 0; i < newFolders.length; i += 1) {
      require(!original["$" + newFolders[i]], "Generated folder is new");
      folders[folders.length] = item(newFolders[i]);
    }
    art = app.project.layerByID(refs.art);
    map = app.project.layerByID(refs["map"]);
    grade = app.project.layerByID(refs.grade);
    check(sources.length === 1 && sources[0].id === grade.source.id, "Adjustment source recorded");
    check(
      grade.adjustmentLayer &&
        grade.name === "Grade" &&
        grade.source.width === 1920 &&
        grade.source.height === 1080 &&
        near(grade.source.mainSource.color[0], 1) &&
        near(grade.source.mainSource.color[1], 1) &&
        near(grade.source.mainSource.color[2], 1) &&
        near(grade.property("ADBE Transform Group").property("ADBE Position").value[0], 960) &&
        near(grade.property("ADBE Transform Group").property("ADBE Position").value[1], 540) &&
        near(grade.inPoint, 0) &&
        near(grade.outPoint, comp.duration) &&
        /(^|\n)AEMotionAgent:v1 task=/.test(grade.comment),
      "Comp-size white adjustment layer, centered, spanning the comp, owned"
    );
    check(art.blendingMode === BlendingMode.SCREEN, "Screen blend mode");
    check(!map.enabled, "Map layer hidden");
    check(
      art.hasTrackMatte &&
        art.trackMatteLayer.id === map.id &&
        art.trackMatteType === TrackMatteType.LUMA &&
        map.isTrackMatte,
      "Luma track matte on the hidden map"
    );
    observed[observed.length] = "map enabled after matte " + map.enabled;
    check(
      art.property("ADBE Effect Parade").property(1).property("ADBE Displacement Map-0001")
        .value === map.index,
      "Displacement Map reads the hidden map layer"
    );
    check(sentinelPreserved(), "Selection and sentinel preserved after the fixture");
    raw = detail(art);
    check(
      raw.indexOf('"blendMode":"screen"') >= 0 &&
        raw.indexOf('"trackMatte":{"layerId":' + map.id + ',"type":"luma"}') >= 0 &&
        raw.indexOf('"adjustment":false') >= 0,
      "Inspection reports blend mode and matte: " + raw.substr(0, 200)
    );
    check(detail(grade).indexOf('"adjustment":true') >= 0, "Inspection reports adjustment");

    // Every blend mode round-trips through the host and the inspection.
    for (key in blendModes)
      if (Object.prototype.hasOwnProperty.call(blendModes, key)) {
        raw = handwritten(comp, [{ op: "setBlendMode", layer: { id: art.id }, mode: key }]);
        check(
          ok(raw) &&
            art.blendingMode === BlendingMode[blendModes[key]] &&
            detail(art).indexOf('"blendMode":"' + key + '"') >= 0,
          "Blend mode " + key + ": " + raw.substr(0, 200)
        );
      }
    for (key in matteTypes)
      if (Object.prototype.hasOwnProperty.call(matteTypes, key)) {
        raw = handwritten(comp, [
          { op: "setTrackMatte", layer: { id: art.id }, matte: { id: map.id }, type: key }
        ]);
        check(
          ok(raw) &&
            art.trackMatteType === TrackMatteType[matteTypes[key]] &&
            detail(art).indexOf('"trackMatte":{"layerId":' + map.id + ',"type":"' + key + '"}') >=
              0,
          "Matte type " + key + ": " + raw.substr(0, 200)
        );
      }

    // Does a fresh link change a visible matte's video switch?
    raw = handwritten(comp, [
      { op: "setLayerEnabled", layer: { id: map.id }, enabled: true },
      { op: "setTrackMatte", layer: { id: art.id }, matte: null, type: null }
    ]);
    check(ok(raw) && map.enabled && !art.hasTrackMatte && !map.isTrackMatte, "Matte removed");
    raw = handwritten(comp, [
      { op: "setTrackMatte", layer: { id: art.id }, matte: { id: map.id }, type: "alpha" }
    ]);
    check(ok(raw) && art.hasTrackMatte, "Matte relinked to a visible layer");
    observed[observed.length] = "visible matte enabled after setTrackMatte " + map.enabled;
    // AE 26.5 (2026-10-27): linking a matte turns the matte layer's video off.
    check(
      !map.enabled && new RegExp('"changedLayerIds":\\[[0-9,]*\\b' + map.id + "\\b").test(raw),
      "Linking hides the matte and reports it changed"
    );

    refused(
      [{ op: "setTrackMatte", layer: { id: map.id }, matte: { id: art.id }, type: "alpha" }],
      "INVALID_VALUE",
      "Matte cycle"
    );
    refused([{ op: "delete", layer: { id: map.id } }], "INVALID_VALUE", "Deleting a used matte");
    refused(
      [{ op: "precompose", layers: [{ id: map.id }], ref: "group", name: "Group" }],
      "UNSUPPORTED",
      "Precomposing a matte"
    );
    refused(
      [{ op: "precompose", layers: [{ id: art.id }], ref: "group", name: "Group" }],
      "UNSUPPORTED",
      "Precomposing a matted layer"
    );

    // An adjustment layer takes a matte too; removing the link frees the matte for deletion.
    raw = handwritten(comp, [
      {
        op: "createShape",
        ref: "spare",
        name: "Spare",
        shape: "ellipse",
        size: [400, 400],
        fill: [1, 1, 1],
        position: [960, 540]
      },
      { op: "setTrackMatte", layer: { id: grade.id }, matte: { ref: "spare" }, type: "alpha" }
    ]);
    require(ok(raw), "Spare matte created: " + raw.substr(0, 300));
    spare = app.project.layerByID(numbers(raw, "createdRefs").spare);
    check(grade.hasTrackMatte && grade.trackMatteLayer.id === spare.id, "Adjustment layer matte");
    var spareId = spare.id;
    raw = handwritten(comp, [
      { op: "setTrackMatte", layer: { id: grade.id }, matte: null, type: null },
      { op: "delete", layer: { id: spareId } }
    ]);
    check(
      ok(raw) && !grade.hasTrackMatte && app.project.layerByID(spareId) === null,
      "Matte removed then deleted in one batch"
    );

    // Markers (comp and layer): tagging, comp-time mapping on a layer that
    // starts later, replaceOwned scope, collisions and removal.
    markers();
    check(sentinelPreserved(), "Selection and sentinel preserved at the end");
  } catch (error) {
    failed += 1;
    lines[lines.length] = error.description || error.message || "Native switches failure";
  } finally {
    try {
      writeFixture(function () {
        var i, r;
        for (i = scratch.length - 1; i >= 0; i -= 1) {
          require(scratch[i].comment === owner &&
            scratch[i].usedIn.length === 0, "Exact unused scratch comp required for cleanup");
          for (r = 1; r <= app.project.renderQueue.numItems; r += 1)
            require(app.project.renderQueue.item(r).comp.id !==
              scratch[i].id, "Scratch comp is queued; retained");
          scratch[i].remove();
        }
        for (i = sources.length - 1; i >= 0; i -= 1) {
          require(sources[i] &&
            sources[i].usedIn.length === 0 &&
            /(^|\n)AEMotionAgent:v1 task=/.test(sources[i].comment), "Unused owned source");
          sources[i].remove();
        }
        for (i = folders.length - 1; i >= 0; i -= 1) {
          require(folders[i] && folders[i].numItems === 0, "Empty generated folder");
          folders[i].remove();
        }
      });
    } catch (error) {
      failed += 1;
      lines[lines.length] = error.description || error.message || "Exact switches cleanup refused";
    }
    $.global.AEMotionAgent = priorHost;
  }
  if (typeof originalIds === "string") {
    check(
      ids() === originalIds && app.project.renderQueue.numItems === originalQueue,
      "Original project inventory/queue preserved"
    );
    for (var j = 1; j <= app.project.numItems; j += 1) {
      var after = app.project.item(j),
        prior = original["$" + after.id];
      check(
        prior && after.comment === prior.comment && after.parentFolder.id === prior.parentId,
        "Original project item metadata preserved " + after.id
      );
    }
  }
  var evidence = new File(new File($.fileName).parent.fullName + "/switches-native-readback.txt");
  evidence.encoding = "UTF-8";
  if (evidence.open("w")) {
    evidence.write(observed.concat(lines).join("\n") + "\n");
    evidence.close();
  }
  // The coordinator parses this exact summary; observations go to the evidence file.
  runner.report(failed === 0, passed + " passed, " + failed + " failed; AE " + app.version, lines);
})();
