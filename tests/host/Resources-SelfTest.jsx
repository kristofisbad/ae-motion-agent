// Trusted compiler data only. Native null/solid sources are separate project
// resources: preserve original items, and clean only this run's recorded assets.
(function () {
  var runner = $.global.AE_SELFTEST,
    fixtures = /* @RESOURCE_PLANS@ */ [],
    priorHost = $.global.AEMotionAgent,
    root = new File($.fileName).parent.parent.parent.fullName,
    nonce =
      new Date().getTime().toString(36) + "_" + Math.floor(Math.random() * 2147483647).toString(36),
    owner = "AEMotionAgentTest:v1 resources=" + nonce,
    scratch = [],
    scratchSettings = {},
    sources = [],
    folders = [],
    original = {},
    originalIds,
    originalQueue,
    passed = 0,
    failed = 0,
    lines = [],
    i,
    j,
    comp,
    batch,
    raw,
    refs,
    sourceRefs,
    folderIds,
    itemIds,
    op,
    layer,
    source,
    property,
    entry;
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
  function same(a, b) {
    if (!(a instanceof Array) || a.length < b.length) return false;
    for (var i = 0; i < b.length; i += 1) if (!near(a[i], b[i])) return false;
    return true;
  }
  function ids() {
    var result = [];
    for (var i = 1; i <= app.project.numItems; i += 1)
      result[result.length] = app.project.item(i).id;
    return result.join(",");
  }
  function item(id) {
    for (var i = 1; i <= app.project.numItems; i += 1)
      if (app.project.item(i).id === id) return app.project.item(i);
    return null;
  }
  function encode(value) {
    var output = [],
      text = "",
      i,
      key,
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
      for (i = 0; i < value.length; i += 1) output[output.length] = encode(value[i]);
      return "[" + output.join(",") + "]";
    }
    for (key in value)
      if (Object.prototype.hasOwnProperty.call(value, key))
        output[output.length] = encode(key) + ":" + encode(value[key]);
    return "{" + output.join(",") + "}";
  }
  function call(method, params) {
    return $.global.AEMotionAgent.execute(
      encode({ schemaVersion: 1, requestId: "resources_native", method: method, params: params })
    );
  }
  function references(raw, field) {
    var match = new RegExp('"' + field + '":\\{([^}]*)\\}').exec(raw),
      result = {},
      pattern = /"([A-Za-z][A-Za-z0-9_-]*)":([0-9]+)/g,
      entry;
    require(match, "Missing native " + field + ": " + raw);
    while ((entry = pattern.exec(match[1])) !== null) result[entry[1]] = Number(entry[2]);
    return result;
  }
  function numbers(raw, field) {
    var match = new RegExp('"' + field + '":\\[([0-9,]*)\\]').exec(raw),
      result = [],
      parts;
    require(match, "Missing native " + field + ": " + raw);
    if (match[1].length > 0) {
      parts = match[1].split(",");
      for (var i = 0; i < parts.length; i += 1) result[result.length] = Number(parts[i]);
    }
    return result;
  }
  function revision(comp) {
    var raw = call("inspectComp", { compId: comp.id }),
      match = /"revision":"(r1-[A-Za-z0-9_-]+)"/.exec(raw);
    require(raw.indexOf('"status":"ok"') >= 0 && match, "Native inspection failed: " + raw);
    return match[1];
  }
  function apply(comp, batch) {
    batch.compId = comp.id;
    batch.expectRevision = revision(comp);
    return call("applyBatch", { batch: batch });
  }
  function writeFixture(run) {
    app.beginUndoGroup("AE Motion Agent resource fixture");
    try {
      return run();
    } finally {
      app.endUndoGroup();
    }
  }
  function fixture(label) {
    return writeFixture(function () {
      var comp = app.project.items.addComp(
          "AE Motion Agent resources " + label + " " + nonce,
          1920,
          1080,
          1.5,
          2,
          30000 / 1001
        ),
        sentinel = comp.layers.addShape();
      scratch[scratch.length] = comp;
      scratchSettings["$" + comp.id] = { fps: comp.frameRate, duration: comp.duration };
      comp.comment = owner;
      sentinel.name = "Scratch user sentinel";
      sentinel.comment = "Scratch user comment";
      sentinel.property("ADBE Transform Group").property("ADBE Position").setValue([20, 30]);
      sentinel.selected = true;
      return { comp: comp, sentinel: sentinel };
    });
  }
  function marked(resource, taskId) {
    return new RegExp("(^|\\r?\\n)AEMotionAgent:v1 task=" + taskId + "(\\r?\\n|$)").test(
      resource.comment || ""
    );
  }
  function remember(raw, batch) {
    var sourceRefs = references(raw, "createdSourceRefs"),
      folderIds = numbers(raw, "createdFolderIds"),
      source,
      folder,
      key;
    for (key in sourceRefs)
      if (Object.prototype.hasOwnProperty.call(sourceRefs, key)) {
        source = item(sourceRefs[key]);
        require(source instanceof FootageItem &&
          !original["$" + source.id] &&
          marked(source, batch.taskId), "Exact new source ownership");
        sources[sources.length] = {
          item: source,
          comment: source.comment,
          width: source.width,
          height: source.height,
          par: source.pixelAspect,
          color: source.mainSource.color.slice(0)
        };
      }
    for (var i = 0; i < folderIds.length; i += 1) {
      folder = item(folderIds[i]);
      require(folder instanceof FolderItem &&
        !original["$" + folder.id] &&
        folder.id !== app.project.rootFolder.id &&
        marked(folder, batch.taskId), "Exact new folder ownership");
      folders[folders.length] = { item: folder, comment: folder.comment };
    }
  }
  function emptyBatch(comp, task) {
    return {
      schemaVersion: 1,
      taskId: task,
      summary: "Native resource guard",
      compId: comp.id,
      expectRevision: revision(comp),
      operations: []
    };
  }
  try {
    require(app.project && /^2[67]\./.test(app.version), "Existing AE 2026 or 2027 required");
    require(fixtures.length === 3, "Generate three trusted resource fixtures first");
    originalIds = ids();
    originalQueue = app.project.renderQueue.numItems;
    for (i = 1; i <= app.project.numItems; i += 1) {
      source = app.project.item(i);
      original["$" + source.id] = { comment: source.comment, parentId: source.parentFolder.id };
    }
    $.evalFile(new File(root + "/dist/ae-panel/jsx/host.jsx"));
    for (i = 0; i < fixtures.length; i += 1) {
      entry = fixtures[i];
      var context = fixture(entry.name),
        sentinel = context.sentinel,
        existingFolderComments = [];
      comp = context.comp;
      batch = entry.batch;
      for (j = 0; j < folders.length; j += 1) existingFolderComments[j] = folders[j].item.comment;
      if (entry.name === "resourcePartial")
        $.evalFile(new File(root + "/.local/stage-2/ResourceFaultHost.jsx"));
      raw = apply(comp, batch);
      remember(raw, batch);
      refs = references(raw, "createdRefs");
      sourceRefs = references(raw, "createdSourceRefs");
      folderIds = numbers(raw, "createdFolderIds");
      itemIds = numbers(raw, "createdItemIds");
      for (j = 0; j < existingFolderComments.length; j += 1)
        check(
          folders[j].item.comment === existingFolderComments[j],
          "Existing generated folder not re-tagged by later batch"
        );
      check(
        comp.selectedLayers.length === 1 &&
          comp.selectedLayers[0].id === sentinel.id &&
          sentinel.comment === "Scratch user comment" &&
          sentinel.name === "Scratch user sentinel" &&
          same(sentinel.property("ADBE Transform Group").property("ADBE Position").value, [20, 30]),
        entry.name + " original scratch selection/artwork preserved"
      );
      if (entry.name === "resourcePartial") {
        check(
          raw.indexOf('"status":"partial"') >= 0 &&
            raw.indexOf('"operationIndex":1') >= 0 &&
            raw.indexOf('"completedOperations":1') >= 0 &&
            raw.indexOf('"partialChanges":true') >= 0,
          "Native mid-plan failure reports indexed partial changes"
        );
        layer = app.project.layerByID(refs.partial);
        check(
          layer &&
            layer.name === "partial" &&
            layer.source.id === sourceRefs.partial &&
            itemIds.length === 1 &&
            folderIds.length === 0,
          "Partial source IDs remain inspectable"
        );
        $.evalFile(new File(root + "/dist/ae-panel/jsx/host.jsx"));
        continue;
      }
      require(raw.indexOf('"status":"ok"') >= 0, entry.name + " native apply failed: " + raw);
      check(
        raw.indexOf('"completedOperations":' + batch.operations.length) >= 0,
        entry.name + " completed operations"
      );
      var expectedItems = folderIds.length,
        seen = {};
      for (j = 0; j < batch.operations.length; j += 1) {
        op = batch.operations[j];
        if (op.op === "createNull" || op.op === "createSolid") {
          layer = app.project.layerByID(refs[op.ref]);
          source = item(sourceRefs[op.ref]);
          require(layer &&
            source &&
            layer.source.id === source.id, "Native layer/source identities correlate");
          check(!seen["$" + source.id], entry.name + " distinct backing source " + op.ref);
          seen["$" + source.id] = true;
          expectedItems += 1;
          check(
            layer.name === op.name && !layer.threeDLayer && marked(layer, batch.taskId),
            entry.name + " layer name/2D/ownership " + op.ref
          );
          check(
            source instanceof FootageItem &&
              source.mainSource instanceof SolidSource &&
              marked(source, batch.taskId),
            entry.name + " owned native footage " + op.ref
          );
          check(
            near(source.pixelAspect, comp.pixelAspect) &&
              source.duration === 0 &&
              source.mainSource.isStill,
            entry.name + " actual comp PAR and still source " + op.ref
          );
          check(
            near(layer.startTime, 0) &&
              near(layer.inPoint, 0) &&
              near(layer.outPoint, comp.duration),
            entry.name + " full comp timing " + op.ref
          );
          property = layer.property("ADBE Transform Group");
          check(
            same(property.property("ADBE Position").value, op.position),
            entry.name + " requested position " + op.ref
          );
          check(
            same(property.property("ADBE Scale").value, [100, 100]) &&
              near(property.property("ADBE Rotate Z").value, 0),
            entry.name + " native scale/rotation defaults " + op.ref
          );
          if (op.op === "createNull") {
            check(
              layer.nullLayer &&
                source.width === 100 &&
                source.height === 100 &&
                same(property.property("ADBE Anchor Point").value, [0, 0]) &&
                property.property("ADBE Opacity").value === 0,
              "True native null defaults " + op.ref
            );
          } else {
            check(
              !layer.nullLayer && source.width === op.size[0] && source.height === op.size[1],
              "Exact integer solid size " + op.ref
            );
            check(
              same(source.mainSource.color, op.fill) &&
                same(property.property("ADBE Anchor Point").value, [
                  op.size[0] / 2,
                  op.size[1] / 2
                ]),
              "Exact solid color/center anchor " + op.ref
            );
          }
        } else if (op.op === "setParent") {
          layer = app.project.layerByID(refs[op.layer.ref]);
          check(
            layer.parent.id === refs[op.parent.ref] &&
              same(
                layer.property("ADBE Transform Group").property("ADBE Position").value,
                [960, 540]
              ),
            "Solid parenting to null preserves local position"
          );
        } else if (op.op === "setKeyframes") {
          layer = app.project.layerByID(refs[op.layer.ref]);
          property = layer.property(op.path[0]).property(op.path[1]);
          for (var k = 0; k < op.keys.length; k += 1) {
            var key = op.keys[k],
              index = property.nearestKeyIndex(key.frame * comp.frameDuration),
              value = property.keyValue(index),
              correctValue;
            if (key.value instanceof Array) correctValue = same(value, key.value);
            else correctValue = near(value, key.value);
            check(
              near(property.keyTime(index), key.frame * comp.frameDuration) && correctValue,
              "Actual fractional-fps frame/value on native source layer"
            );
          }
        } else if (op.op === "setOrder")
          check(
            app.project.layerByID(refs[op.layer.ref]).index === op.index,
            "Native source layer final ordering"
          );
      }
      check(itemIds.length === expectedItems, entry.name + " exact created project-item count");
      if (entry.name === "solidBounds")
        check(
          sourceRefs.small !== sourceRefs.same,
          "Equal dimensions/color/name never reuse a source"
        );
      raw = call("inspectLayers", {
        compId: comp.id,
        layerIds: [refs.control || refs.secondControl]
      });
      check(
        raw.indexOf('"status":"ok"') >= 0 &&
          raw.indexOf('"type":"null"') >= 0 &&
          raw.indexOf('"owned":true') >= 0,
        "Normalized native null inspection"
      );
    }
    comp = scratch[0];
    layer = comp.layer(2); // Only the just-created, named backdrop fixture.
    require(layer.name === "Backdrop" &&
      layer.parent &&
      layer.parent.nullLayer, "Known owned resource fixture");
    var nullLayer = layer.parent,
      keptSource = layer.source,
      beforeIds = ids();
    batch = emptyBatch(comp, "resource_parent_refusal");
    batch.operations = [
      { op: "createNull", ref: "notCreated", name: "Not created", position: [0, 0] },
      { op: "delete", layer: { id: nullLayer.id } }
    ];
    raw = apply(comp, batch);
    check(
      raw.indexOf('"code":"INVALID_VALUE"') >= 0 &&
        raw.indexOf('"partialChanges":false') >= 0 &&
        ids() === beforeIds,
      "Parent deletion refuses before any earlier null/source creation"
    );
    batch = emptyBatch(comp, "resource_delete");
    batch.operations = [
      { op: "setParent", layer: { id: layer.id }, parent: null, keep: "values" },
      { op: "delete", layer: { id: layer.id } },
      { op: "delete", layer: { id: nullLayer.id } }
    ];
    raw = apply(comp, batch);
    check(
      raw.indexOf('"status":"ok"') >= 0 &&
        item(keptSource.id) &&
        keptSource.usedIn.length === 0 &&
        ids() === beforeIds,
      "Owned layer deletion retains backing footage, no implicit source cleanup"
    );
    for (i = 0; i < 5; i += 1) {
      batch = emptyBatch(comp, "resource_value_refusal");
      op = {
        op: "createSolid",
        ref: "badSolid",
        name: "Refused",
        size: [4, 4],
        fill: [0, 0, 1],
        position: [0, 0]
      };
      if (i === 0) op.size = [3, 4];
      if (i === 1) op.size = [4.5, 4];
      if (i === 2) op.size = [4, 30001];
      if (i === 3) op.fill = [0, 0, 1.1];
      if (i === 4) op.sourceId = keptSource.id;
      batch.operations = [
        { op: "createNull", ref: "notCreated", name: "Not created", position: [0, 0] },
        op
      ];
      raw = apply(comp, batch);
      check(
        raw.indexOf('"status":"error"') >= 0 &&
          raw.indexOf('"operationIndex":1') >= 0 &&
          raw.indexOf('"partialChanges":false') >= 0 &&
          ids() === beforeIds &&
          comp.numLayers === 1,
        "Native invalid source data refuses before mutation " + i
      );
    }
  } catch (error) {
    failed += 1;
    lines[lines.length] = error.description || "Unexpected native resource failure.";
  } finally {
    $.global.AEMotionAgent = priorHost;
    try {
      if (scratch.length > 0)
        writeFixture(function () {
          var i, comp, source, folder, record;
          for (i = scratch.length - 1; i >= 0; i -= 1) {
            comp = scratch[i];
            require(comp.comment === owner &&
              comp.width === 1920 &&
              comp.height === 1080 &&
              near(comp.pixelAspect, 1.5) &&
              near(comp.frameRate, scratchSettings["$" + comp.id].fps) &&
              near(comp.duration, scratchSettings["$" + comp.id].duration) &&
              comp.usedIn.length === 0, "Exact unused scratch comp required for cleanup");
            for (var q = 1; q <= app.project.renderQueue.numItems; q += 1)
              require(app.project.renderQueue.item(q).comp.id !==
                comp.id, "Scratch comp is queued; retained");
            comp.remove();
          }
          for (i = sources.length - 1; i >= 0; i -= 1) {
            record = sources[i];
            source = record.item;
            require(source.comment === record.comment &&
              source.width === record.width &&
              source.height === record.height &&
              near(source.pixelAspect, record.par) &&
              same(source.mainSource.color, record.color) &&
              source.usedIn.length ===
                0, "Exact unchanged unused generated source required for cleanup");
            source.remove();
          }
          for (i = folders.length - 1; i >= 0; i -= 1) {
            record = folders[i];
            folder = record.item;
            require(folder.comment === record.comment &&
              folder.numItems === 0, "Exact empty generated folder required for cleanup");
            folder.remove();
          }
        });
      if (typeof originalIds === "string") {
        check(
          ids() === originalIds && app.project.renderQueue.numItems === originalQueue,
          "Original project IDs/queue and exact scratch cleanup"
        );
        var metadataSame = true;
        for (i = 1; i <= app.project.numItems; i += 1) {
          source = app.project.item(i);
          if (
            !original["$" + source.id] ||
            source.comment !== original["$" + source.id].comment ||
            source.parentFolder.id !== original["$" + source.id].parentId
          )
            metadataSame = false;
        }
        check(metadataSame, "Original project item comments/folders preserved");
      }
    } catch (cleanupError) {
      failed += 1;
      lines[lines.length] = cleanupError.description || "Resource cleanup refused; retained.";
    }
  }
  if (runner)
    runner.report(
      failed === 0,
      passed + " passed, " + failed + " failed; AE " + app.version,
      lines
    );
})();
