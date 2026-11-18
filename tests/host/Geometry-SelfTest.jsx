// Trusted Node-compiled geometry DATA; no AI code or second compiler.
(function () {
  var runner = $.global.AE_SELFTEST,
    fixtures = /* @GEOMETRY_PLANS@ */ [],
    priorHost = $.global.AEMotionAgent,
    root = new File($.fileName).parent.parent.parent.fullName,
    nonce =
      new Date().getTime().toString(36) + "_" + Math.floor(Math.random() * 2147483647).toString(36),
    owner = "AEMotionAgentTest:v1 geometry=" + nonce,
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
    op,
    layer,
    contents,
    geometry,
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
  // Native paths use subpixel storage, not arbitrary JS floating precision.
  function near(a, b) {
    return Math.abs(a - b) < 0.0001;
  }
  function same(a, b) {
    var i;
    if (typeof b === "number") return typeof a === "number" && near(a, b);
    if (!(b instanceof Array)) return a === b;
    if (!(a instanceof Array) || a.length !== b.length) return false;
    for (i = 0; i < b.length; i += 1) if (!same(a[i], b[i])) return false;
    return true;
  }
  function samePoints(actual, expected, label) {
    var i,
      j,
      difference = 0;
    if (!(actual instanceof Array) || actual.length !== expected.length) return false;
    for (i = 0; i < expected.length; i += 1) {
      if (!(actual[i] instanceof Array) || actual[i].length !== 2) return false;
      for (j = 0; j < 2; j += 1)
        difference = Math.max(difference, Math.abs(actual[i][j] - expected[i][j]));
    }
    lines[lines.length] = label + " maximum native coordinate error: " + difference;
    // AE 26.5's 16000px circle fixture reads back with at most 0.001412px
    // error. Do not demand JS double precision; require <0.002px, while keeping
    // exact point counts, dimensions and closed flags. Integer bounds are exact.
    return difference < 0.002;
  }
  function copy(value) {
    var result, i, key;
    if (!value || typeof value !== "object") return value;
    if (value instanceof Array) {
      result = [];
      for (i = 0; i < value.length; i += 1) result[result.length] = copy(value[i]);
    } else {
      result = {};
      for (key in value)
        if (Object.prototype.hasOwnProperty.call(value, key)) result[key] = copy(value[key]);
    }
    return result;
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
      encode({ schemaVersion: 1, requestId: "geometry_native", method: method, params: params })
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
  function references(raw) {
    var match = /"createdRefs":\{([^}]*)\}/.exec(raw),
      result = {},
      pattern = /"([A-Za-z][A-Za-z0-9_-]*)":([0-9]+)/g,
      entry;
    require(match, "Missing created refs: " + raw);
    while ((entry = pattern.exec(match[1])) !== null) result[entry[1]] = Number(entry[2]);
    return result;
  }
  function writeFixture(run) {
    app.beginUndoGroup("AE Motion Agent geometry fixture");
    try {
      return run();
    } finally {
      app.endUndoGroup();
    }
  }
  function fixture(label) {
    return writeFixture(function () {
      var comp = app.project.items.addComp(
          "AE Motion Agent geometry " + label + " " + nonce,
          1920,
          1080,
          1.5,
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
      same(
        sentinel.property("ADBE Transform Group").property("ADBE Position").value.slice(0, 2),
        [20, 30]
      )
    );
  }
  function removeScratch(comp) {
    var expected = settings["$" + comp.id],
      i;
    require(comp.comment === owner &&
      expected &&
      comp.width === 1920 &&
      comp.height === 1080 &&
      comp.pixelAspect === 1.5 &&
      near(comp.frameRate, expected.fps) &&
      near(comp.duration, expected.duration) &&
      comp.usedIn.length === 0, "Scratch identity/settings/use changed; retained");
    for (i = 1; i <= app.project.renderQueue.numItems; i += 1)
      require(app.project.renderQueue.item(i).comp.id !==
        comp.id, "Scratch comp is queued; retained");
    comp.remove();
  }
  function pathOperation(ref) {
    return {
      op: "createShape",
      ref: ref,
      name: "Guard path",
      shape: "path",
      geometry: {
        vertices: [
          [0, 0],
          [100, 100]
        ],
        inTangents: [
          [0, 0],
          [0, 0]
        ],
        outTangents: [
          [0, 0],
          [0, 0]
        ],
        closed: false
      },
      fill: [1, 0, 0],
      position: [10, 20]
    };
  }
  function polygonOperation(ref) {
    return {
      op: "createShape",
      ref: ref,
      name: "Guard polygon",
      shape: "polygon",
      points: 6,
      radius: 70,
      fill: [0, 1, 0],
      position: [30, 40]
    };
  }
  try {
    require(runner &&
      runner.unattended &&
      app.project &&
      /^2[67]\./.test(app.version), "Guarded existing AE 2026 or 2027 required");
    require(fixtures.length === 3, "Generate three trusted geometry fixtures first");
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
      if (entry.name === "geometryPartial")
        $.evalFile(new File(root + "/.local/stage-2/GeometryFaultHost.jsx"));
      raw = apply(comp, batch);
      refs = references(raw);
      if (entry.name === "geometryPartial") {
        check(
          raw.indexOf('"status":"partial"') >= 0 &&
            raw.indexOf('"operationIndex":1') >= 0 &&
            raw.indexOf('"completedOperations":1') >= 0 &&
            raw.indexOf('"partialChanges":true') >= 0,
          "Indexed geometry partial failure"
        );
        check(
          typeof refs.polygon === "number" && !refs.curve && comp.numLayers === 2,
          "Partial creation IDs retained without later creation"
        );
        $.evalFile(new File(root + "/dist/ae-panel/jsx/host.jsx"));
      } else {
        require(raw.indexOf('"status":"ok"') >= 0, entry.name + " apply failed: " + raw);
        check(
          raw.indexOf('"completedOperations":' + batch.operations.length) >= 0,
          entry.name + " completion count"
        );
        for (j = 0; j < batch.operations.length; j += 1) {
          op = batch.operations[j];
          if (op.op !== "createShape") continue;
          layer = app.project.layerByID(refs[op.ref]);
          require(layer instanceof ShapeLayer &&
            layer.containingComp.id === comp.id, "Native shape identity");
          check(
            layer.name === op.name &&
              layer.comment.indexOf("AEMotionAgent:v1 task=" + batch.taskId) >= 0,
            op.ref + " name/ownership"
          );
          contents = layer
            .property("ADBE Root Vectors Group")
            .property(1)
            .property("ADBE Vectors Group");
          check(
            contents.numProperties === 2 &&
              contents.property(2).matchName === "ADBE Vector Graphic - Fill",
            op.ref + " editable geometry and fill only"
          );
          check(
            same(
              contents.property(2).property("ADBE Vector Fill Color").value.slice(0, 3),
              op.fill
            ),
            op.ref + " exact RGB fill"
          );
          check(
            layer.threeDLayer === false && !layer.source,
            op.ref + " native source-free 2D shape"
          );
          if (op.shape === "polygon") {
            geometry = contents.property(1);
            check(
              geometry.matchName === "ADBE Vector Shape - Star" &&
                geometry.property("ADBE Vector Star Type").value === 2,
              op.ref + " native polygon not star/path approximation"
            );
            check(
              geometry.property("ADBE Vector Star Points").value === op.points,
              op.ref + " integer point count"
            );
            check(
              Math.abs(geometry.property("ADBE Vector Star Outer Radius").value - op.radius) <
                0.002,
              op.ref + " polygon radius"
            );
            check(
              same(geometry.property("ADBE Vector Star Position").value, [0, 0]) &&
                near(geometry.property("ADBE Vector Star Rotation").value, 0) &&
                near(geometry.property("ADBE Vector Star Outer Roundess").value, 0),
              op.ref + " deterministic polygon geometry defaults"
            );
          } else {
            check(
              contents.property(1).matchName === "ADBE Vector Shape - Group",
              op.ref + " native editable path"
            );
            geometry = contents.property(1).property("ADBE Vector Shape").value;
            check(geometry.closed === op.geometry.closed, op.ref + " closed flag");
            check(
              samePoints(geometry.vertices, op.geometry.vertices, op.ref + " vertices"),
              op.ref + " vertices at native subpixel precision"
            );
            check(
              samePoints(geometry.inTangents, op.geometry.inTangents, op.ref + " incoming"),
              op.ref + " incoming relative tangents including open endpoints"
            );
            check(
              samePoints(geometry.outTangents, op.geometry.outTangents, op.ref + " outgoing"),
              op.ref + " outgoing relative tangents including open endpoints"
            );
          }
        }
        if (entry.name === "editableGeometry") {
          var curve = app.project.layerByID(refs.curve),
            property = curve.property("ADBE Transform Group").property("ADBE Position");
          check(
            curve.parent && curve.parent.id === refs.polygon,
            "Geometry parenting preserves local path"
          );
          check(app.project.layerByID(refs.closedCurve).index === 1, "Geometry stack ordering");
          check(
            near(
              app.project
                .layerByID(refs.polygon)
                .property("ADBE Transform Group")
                .property("ADBE Rotate Z").value,
              45
            ),
            "Layer rotation distinct from geometry rotation"
          );
          check(
            property.numKeys === 2 &&
              near(property.keyTime(1), 0) &&
              near(property.keyTime(2), 15 * comp.frameDuration),
            "Geometry integer frames use native fractional fps"
          );
          check(
            same(property.keyValue(1).slice(0, 2), [600, 500]) &&
              same(property.keyValue(2).slice(0, 2), [700, 450]),
            "Parented local positions preserved"
          );
          check(
            property.keyOutInterpolationType(1) === KeyframeInterpolationType.BEZIER &&
              property.keyInInterpolationType(2) === KeyframeInterpolationType.BEZIER,
            "Geometry animation easing"
          );
        }
      }
      check(
        sentinelPreserved(comp, sentinel),
        entry.name + " original scratch artwork/selection preserved"
      );
      check(
        raw.indexOf('"createdSourceRefs":{}') >= 0 &&
          raw.indexOf('"createdItemIds":[]') >= 0 &&
          raw.indexOf('"createdFolderIds":[]') >= 0,
        entry.name + " no backing resources"
      );
    }
    var context = fixture("refusals");
    comp = context.comp;
    sentinel = context.sentinel;
    var invalid = [];
    op = polygonOperation("invalid");
    op.points = 2;
    invalid.push({ op: op, code: "INVALID_VALUE" });
    op = polygonOperation("invalid");
    op.points = 129;
    invalid.push({ op: op, code: "INVALID_VALUE" });
    op = polygonOperation("invalid");
    op.points = 3.5;
    invalid.push({ op: op, code: "INVALID_VALUE" });
    op = polygonOperation("invalid");
    op.radius = 0;
    invalid.push({ op: op, code: "INVALID_VALUE" });
    op = polygonOperation("invalid");
    op.radius = 16001;
    invalid.push({ op: op, code: "INVALID_VALUE" });
    op = polygonOperation("invalid");
    op.size = [100, 100];
    invalid.push({ op: op, code: "VALIDATION_FAILED" });
    op = pathOperation("invalid");
    op.geometry.closed = true;
    invalid.push({ op: op, code: "INVALID_VALUE" });
    op = pathOperation("invalid");
    op.geometry.inTangents = [[0, 0]];
    invalid.push({ op: op, code: "INVALID_VALUE" });
    op = pathOperation("invalid");
    op.geometry.outTangents = [
      [0, 0],
      [0, 0],
      [0, 0]
    ];
    invalid.push({ op: op, code: "INVALID_VALUE" });
    op = pathOperation("invalid");
    op.geometry.vertices[0] = [0, 0, 0];
    invalid.push({ op: op, code: "INVALID_VALUE" });
    op = pathOperation("invalid");
    op.geometry.vertices[0] = [100000, 0];
    invalid.push({ op: op, code: "INVALID_VALUE" });
    op = pathOperation("invalid");
    op.geometry.vertices[1] = [-16001, 0];
    invalid.push({ op: op, code: "INVALID_VALUE" });
    op = pathOperation("invalid");
    op.geometry.inTangents[1] = [0, 16001];
    invalid.push({ op: op, code: "INVALID_VALUE" });
    op = pathOperation("invalid");
    op.geometry.outTangents[0] = [0, -16001];
    invalid.push({ op: op, code: "INVALID_VALUE" });
    op = pathOperation("invalid");
    op.geometry.closed = "false";
    invalid.push({ op: op, code: "INVALID_VALUE" });
    op = pathOperation("invalid");
    op.geometry.script = "app.newProject()";
    invalid.push({ op: op, code: "INVALID_VALUE" });
    op = pathOperation("invalid");
    op.geometry.vertices = [];
    op.geometry.inTangents = [];
    op.geometry.outTangents = [];
    for (j = 0; j < 257; j += 1) {
      op.geometry.vertices.push([j, 0]);
      op.geometry.inTangents.push([0, 0]);
      op.geometry.outTangents.push([0, 0]);
    }
    invalid.push({ op: op, code: "INVALID_VALUE" });
    for (i = 0; i < invalid.length; i += 1) {
      var before = revision(comp),
        count = comp.numLayers;
      batch = {
        schemaVersion: 1,
        taskId: "geometry_guard",
        summary: "Geometry preflight guard",
        compId: comp.id,
        expectRevision: before,
        operations: [polygonOperation("earlier"), copy(invalid[i].op)]
      };
      raw = call("applyBatch", { batch: batch });
      check(
        raw.indexOf('"status":"error"') >= 0 &&
          raw.indexOf('"code":"' + invalid[i].code + '"') >= 0 &&
          raw.indexOf('"operationIndex":1') >= 0 &&
          raw.indexOf('"partialChanges":false') >= 0,
        "Geometry refusal index/code " + i
      );
      check(
        comp.numLayers === count && revision(comp) === before && sentinelPreserved(comp, sentinel),
        "Geometry refusal is pre-mutation " + i
      );
    }
    // Delete only known current-run created shape IDs; preserve sentinel.
    comp = scratch[1];
    sentinel = comp.layer(comp.numLayers);
    layer = comp.layer(1);
    batch = {
      schemaVersion: 1,
      taskId: "geometry_delete",
      summary: "Delete owned geometry",
      compId: comp.id,
      expectRevision: revision(comp),
      operations: [{ op: "delete", layer: { id: layer.id } }]
    };
    var deletedId = layer.id;
    raw = call("applyBatch", { batch: batch });
    check(
      raw.indexOf('"status":"ok"') >= 0 &&
        !app.project.layerByID(deletedId) &&
        sentinelPreserved(comp, sentinel),
      "Owned geometry deletion preserves scratch user selection"
    );
  } catch (error) {
    failed += 1;
    lines[lines.length] = error.description || error.message || "Native geometry failure";
  } finally {
    if (scratch.length > 0) {
      try {
        writeFixture(function () {
          for (var i = scratch.length - 1; i >= 0; i -= 1) removeScratch(scratch[i]);
        });
      } catch (error) {
        failed += 1;
        lines[lines.length] =
          error.description || error.message || "Exact geometry cleanup refused";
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
  var evidence = new File(new File($.fileName).parent.fullName + "/geometry-native-readback.txt");
  evidence.encoding = "UTF-8";
  if (evidence.open("w")) {
    evidence.write(lines.join("\n") + "\n");
    evidence.close();
  }
  runner.report(failed === 0, passed + " passed, " + failed + " failed; AE " + app.version, lines);
})();
