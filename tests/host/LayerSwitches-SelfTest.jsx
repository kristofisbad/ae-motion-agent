// Trusted Node-compiled setLayerSwitches DATA plus fixed existing-ID batches; no AI code.
// Stage 17 item 9: motionBlur, shy, locked, solo, collapseTransformation, adjustmentLayer,
// quality (LayerQuality) and label (0-16), plus camera/light and locked-layer behaviour.
(function () {
  var runner = $.global.AE_SELFTEST,
    fixtures = /* @LAYER_SWITCHES_PLANS@ */ [],
    qualities = /* @LAYER_QUALITIES@ */ {},
    priorHost = $.global.AEMotionAgent,
    root = new File($.fileName).parent.parent.parent.fullName,
    nonce =
      new Date().getTime().toString(36) + "_" + Math.floor(Math.random() * 2147483647).toString(36),
    owner = "AEMotionAgentTest:v1 layerSwitches=" + nonce,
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
    comp,
    nestedComp,
    sentinel,
    raw,
    refs,
    hero,
    plate,
    precomp,
    txt,
    cam,
    light,
    before,
    key,
    i;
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
      if (Object.prototype.hasOwnProperty.call(value, name))
        values[values.length] = encode(name) + ":" + encode(value[name]);
    return "{" + values.join(",") + "}";
  }
  function call(method, params) {
    return $.global.AEMotionAgent.execute(
      encode({
        schemaVersion: 1,
        requestId: "layer_switches_native",
        method: method,
        params: params
      })
    );
  }
  function revision(targetComp) {
    var out = call("inspectComp", { compId: targetComp.id }),
      match = /"revision":"(r1-[A-Za-z0-9_-]+)"/.exec(out);
    require(out.indexOf('"status":"ok"') >= 0 && match, "Native inspect failed: " + out);
    return match[1];
  }
  function apply(targetComp, batch) {
    batch.compId = targetComp.id;
    batch.expectRevision = revision(targetComp);
    return call("applyBatch", { batch: batch });
  }
  function handwritten(targetComp, operations) {
    return call("applyBatch", {
      batch: {
        schemaVersion: 1,
        taskId: "layer_switches_existing",
        summary: "Existing-ID setLayerSwitches check",
        compId: targetComp.id,
        expectRevision: revision(targetComp),
        operations: operations
      }
    });
  }
  function ok(out) {
    return out.indexOf('"status":"ok"') >= 0;
  }
  function detail(layer) {
    return call("inspectLayers", { compId: comp.id, layerIds: [layer.id] });
  }
  function numbers(out, field) {
    var match = new RegExp('"' + field + '":\\{([^}]*)\\}').exec(out),
      result = {},
      pattern = /"([A-Za-z][A-Za-z0-9_-]*)":([0-9]+)/g,
      found;
    require(match, "Missing " + field + ": " + out);
    while ((found = pattern.exec(match[1])) !== null) result[found[1]] = Number(found[2]);
    return result;
  }
  function folderIds(out) {
    var match = /"createdFolderIds":\[([0-9,]*)\]/.exec(out),
      parts,
      result = [],
      idx;
    require(match, "Missing created folder IDs: " + out);
    parts = match[1].length > 0 ? match[1].split(",") : [];
    for (idx = 0; idx < parts.length; idx += 1) result[result.length] = Number(parts[idx]);
    return result;
  }
  function item(id) {
    var idx;
    for (idx = 1; idx <= app.project.numItems; idx += 1)
      if (app.project.item(idx).id === id) return app.project.item(idx);
    return null;
  }
  function writeFixture(run) {
    app.beginUndoGroup("AE Motion Agent layerSwitches fixture");
    try {
      return run();
    } finally {
      app.endUndoGroup();
    }
  }
  function refused(operations, code, label) {
    var out;
    before = revision(comp);
    out = handwritten(comp, operations);
    check(
      out.indexOf('"code":"' + code + '"') >= 0 &&
        out.indexOf('"partialChanges":false') >= 0 &&
        revision(comp) === before,
      label + " refused before mutation: " + out.substr(0, 300)
    );
  }
  function errorText(err) {
    if (!err) return "unknown";
    if (typeof err.description === "string" && err.description.length > 0) return err.description;
    if (typeof err.message === "string" && err.message.length > 0) return err.message;
    return String(err);
  }
  function checkCollapse(layer, label) {
    var can =
        typeof layer.canSetCollapseTransformation === "boolean"
          ? layer.canSetCollapseTransformation
          : "absent",
      insp,
      r1,
      r2;
    observed[observed.length] =
      "collapse[" + label + "] canSet=" + can + " initial=" + String(layer.collapseTransformation);
    insp = detail(layer);
    if (typeof layer.canSetCollapseTransformation === "boolean") {
      check(
        insp.indexOf(
          '"canSetCollapseTransformation":' + String(layer.canSetCollapseTransformation)
        ) >= 0,
        "Inspection reports canSetCollapseTransformation for " + label
      );
    }
    if (can === true) {
      r1 = handwritten(comp, [
        {
          op: "setLayerSwitches",
          layer: { id: layer.id },
          switches: { collapseTransformation: true }
        }
      ]);
      check(
        ok(r1) &&
          layer.collapseTransformation === true &&
          detail(layer).indexOf('"collapseTransformation":true') >= 0,
        "collapseTransformation true round-trips on " + label + ": " + r1.substr(0, 200)
      );
      r2 = handwritten(comp, [
        {
          op: "setLayerSwitches",
          layer: { id: layer.id },
          switches: { collapseTransformation: false }
        }
      ]);
      check(
        ok(r2) &&
          layer.collapseTransformation === false &&
          detail(layer).indexOf('"collapseTransformation":false') >= 0,
        "collapseTransformation false round-trips on " + label + ": " + r2.substr(0, 200)
      );
    } else if (can === false) {
      refused(
        [
          {
            op: "setLayerSwitches",
            layer: { id: layer.id },
            switches: { collapseTransformation: true }
          }
        ],
        "UNSUPPORTED",
        "collapseTransformation refused when canSetCollapseTransformation is false on " + label
      );
    }
  }
  try {
    require(runner &&
      runner.unattended &&
      app.project &&
      /^2[67]\./.test(app.version), "Guarded existing AE 2026 or 2027 required");
    require(fixtures.length === 1, "Generate the trusted layerSwitches fixture first");
    require(app.project.numItems <= 10000, "Bounded harness inventory");
    require(typeof LayerQuality !== "undefined", "Native LayerQuality enum required");
    originalIds = ids();
    originalQueue = app.project.renderQueue.numItems;
    for (i = 1; i <= app.project.numItems; i += 1) {
      var entry = app.project.item(i);
      original["$" + entry.id] = { comment: entry.comment, parentId: entry.parentFolder.id };
    }
    $.evalFile(new File(root + "/dist/ae-panel/jsx/host.jsx"));
    writeFixture(function () {
      // Push nestedComp before comp so reverse-order cleanup removes comp first
      // (clearing nestedComp.usedIn before removing nestedComp).
      nestedComp = app.project.items.addComp(
        "AE Motion Agent layerSwitches nested " + nonce,
        640,
        360,
        1,
        2,
        30
      );
      nestedComp.comment = owner;
      scratch[scratch.length] = nestedComp;
      comp = app.project.items.addComp(
        "AE Motion Agent layerSwitches " + nonce,
        1920,
        1080,
        1,
        2,
        30
      );
      comp.comment = owner;
      scratch[scratch.length] = comp;
      sentinel = comp.layers.addShape();
      sentinel.name = "Scratch sentinel";
      sentinel.comment = "Scratch user comment";
      sentinel.selected = true;
    });

    // 1. Compiled fixture: creates shape + solid, sets switches and locks plate last.
    raw = apply(comp, fixtures[0].batch);
    require(ok(raw), "Compiled layerSwitches fixture applied: " + raw.substr(0, 400));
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
    hero = app.project.layerByID(refs.hero);
    plate = app.project.layerByID(refs.plate);
    check(
      hero.motionBlur === true &&
        hero.shy === true &&
        hero.solo === true &&
        hero.quality === LayerQuality.DRAFT &&
        hero.label === 7 &&
        hero.locked === false,
      "Compiled fixture applied hero switches"
    );
    check(
      plate.adjustmentLayer === true &&
        plate.quality === LayerQuality.WIREFRAME &&
        plate.label === 16 &&
        plate.locked === true,
      "Compiled fixture applied plate switches and locked last"
    );
    raw = detail(hero);
    check(
      raw.indexOf('"motionBlur":true') >= 0 &&
        raw.indexOf('"shy":true') >= 0 &&
        raw.indexOf('"solo":true') >= 0 &&
        raw.indexOf('"quality":"draft"') >= 0 &&
        raw.indexOf('"label":7') >= 0 &&
        raw.indexOf('"locked":false') >= 0,
      "Inspection reports hero switch states: " + raw.substr(0, 300)
    );
    raw = detail(plate);
    check(
      raw.indexOf('"adjustment":true') >= 0 &&
        raw.indexOf('"quality":"wireframe"') >= 0 &&
        raw.indexOf('"label":16') >= 0 &&
        raw.indexOf('"locked":true') >= 0,
      "Inspection reports plate switch states: " + raw.substr(0, 300)
    );

    // 2. Every LayerQuality enum value round-trips.
    for (key in qualities)
      if (Object.prototype.hasOwnProperty.call(qualities, key)) {
        raw = handwritten(comp, [
          { op: "setLayerSwitches", layer: { id: hero.id }, switches: { quality: key } }
        ]);
        check(
          ok(raw) &&
            hero.quality === LayerQuality[qualities[key]] &&
            detail(hero).indexOf('"quality":"' + key + '"') >= 0,
          "Quality enum " + key + " round-trips: " + raw.substr(0, 200)
        );
      }

    // 3. Label range 0..16 round-trips; out-of-range refuses INVALID_VALUE.
    var testLabels = [0, 1, 8, 16];
    for (i = 0; i < testLabels.length; i += 1) {
      raw = handwritten(comp, [
        { op: "setLayerSwitches", layer: { id: hero.id }, switches: { label: testLabels[i] } }
      ]);
      check(
        ok(raw) &&
          hero.label === testLabels[i] &&
          detail(hero).indexOf('"label":' + testLabels[i]) >= 0,
        "Label " + testLabels[i] + " round-trips"
      );
    }
    refused(
      [{ op: "setLayerSwitches", layer: { id: hero.id }, switches: { label: -1 } }],
      "INVALID_VALUE",
      "Label -1"
    );
    refused(
      [{ op: "setLayerSwitches", layer: { id: hero.id }, switches: { label: 17 } }],
      "INVALID_VALUE",
      "Label 17"
    );

    // 4. Boolean switches toggle off cleanly.
    raw = handwritten(comp, [
      {
        op: "setLayerSwitches",
        layer: { id: hero.id },
        switches: { motionBlur: false, shy: false, solo: false, adjustmentLayer: false }
      }
    ]);
    check(
      ok(raw) && !hero.motionBlur && !hero.shy && !hero.solo && !hero.adjustmentLayer,
      "Boolean switches toggle false cleanly"
    );

    // 5. Native AE locked-layer error probe (verify AE actually throws on locked edits).
    var lockProbeThrewName = false,
      lockProbeThrewShy = false,
      lockProbeThrewProp = false;
    writeFixture(function () {
      try {
        plate.name = "ShouldFailOnLocked";
      } catch (errName) {
        lockProbeThrewName = true;
        observed[observed.length] = "AE locked name error: " + errorText(errName);
      }
      try {
        plate.shy = true;
      } catch (errShy) {
        lockProbeThrewShy = true;
        observed[observed.length] = "AE locked shy error: " + errorText(errShy);
      }
      try {
        plate.property("ADBE Transform Group").property("ADBE Opacity").setValue(50);
      } catch (errProp) {
        lockProbeThrewProp = true;
        observed[observed.length] = "AE locked opacity error: " + errorText(errProp);
      }
    });
    check(
      lockProbeThrewName || lockProbeThrewShy || lockProbeThrewProp,
      "Native AE throws on edits to a locked layer"
    );

    // 6. Locked-layer batch rules: refuse while locked, unlock+edit+relock, refuse after locked:true.
    refused(
      [{ op: "rename", layer: { id: plate.id }, name: "Blocked" }],
      "LAYER_LOCKED",
      "Rename on locked layer"
    );
    refused(
      [{ op: "setLayerSwitches", layer: { id: plate.id }, switches: { shy: true } }],
      "LAYER_LOCKED",
      "Switch without unlock on locked layer"
    );
    refused(
      [{ op: "setLayerSwitches", layer: { id: plate.id }, switches: { locked: true } }],
      "LAYER_LOCKED",
      "Re-lock already locked layer"
    );
    refused(
      [
        { op: "setLayerSwitches", layer: { id: hero.id }, switches: { locked: true } },
        { op: "rename", layer: { id: hero.id }, name: "AfterLock" }
      ],
      "LAYER_LOCKED",
      "Op after locked: true"
    );
    refused(
      [
        { op: "setLayerSwitches", layer: { id: hero.id }, switches: { locked: true } },
        { op: "setLayerSwitches", layer: { id: hero.id }, switches: { locked: false } }
      ],
      "LAYER_LOCKED",
      "Unlock after locked: true in same batch"
    );
    raw = handwritten(comp, [
      { op: "setLayerSwitches", layer: { id: plate.id }, switches: { locked: false, shy: true } },
      { op: "rename", layer: { id: plate.id }, name: "Unlocked Plate" },
      { op: "setLayerSwitches", layer: { id: plate.id }, switches: { label: 9, locked: true } }
    ]);
    check(
      ok(raw) &&
        plate.locked === true &&
        plate.shy === true &&
        plate.label === 9 &&
        plate.name === "Unlocked Plate",
      "Unlock, edit and re-lock in one batch: " + raw.substr(0, 300)
    );
    // Unlock plate for collapse check below.
    raw = handwritten(comp, [
      { op: "setLayerSwitches", layer: { id: plate.id }, switches: { locked: false } }
    ]);
    check(ok(raw) && plate.locked === false, "Unlock plate standalone");

    // 7. collapseTransformation across precomp, shape, text and solid.
    writeFixture(function () {
      precomp = comp.layers.add(nestedComp);
      precomp.name = "Nested Precomp";
      txt = comp.layers.addText("Switches");
      txt.name = "Switch Text";
      precomp.selected = false;
      txt.selected = false;
      sentinel.selected = true;
    });
    check(
      precomp.canSetCollapseTransformation === true,
      "Precomp reports canSetCollapseTransformation === true"
    );
    checkCollapse(precomp, "precomp");
    checkCollapse(hero, "shape");
    checkCollapse(txt, "text");
    checkCollapse(plate, "solid");

    // 8. Camera and Light layers: refuse AV switches, allow non-AV switches, quality === null.
    writeFixture(function () {
      cam = comp.layers.addCamera("Switch Cam", [960, 540]);
      light = comp.layers.addLight("Switch Light", [960, 540]);
      cam.selected = false;
      light.selected = false;
      sentinel.selected = true;
    });
    check(detail(cam).indexOf('"quality":null') >= 0, "Camera inspects quality: null");
    check(detail(light).indexOf('"quality":null') >= 0, "Light inspects quality: null");
    var avList = [
      { motionBlur: true },
      { collapseTransformation: true },
      { adjustmentLayer: true },
      { quality: "draft" },
      { solo: true }
    ];
    for (i = 0; i < avList.length; i += 1) {
      refused(
        [{ op: "setLayerSwitches", layer: { id: cam.id }, switches: avList[i] }],
        "UNSUPPORTED",
        "Camera AV switch #" + i
      );
      refused(
        [{ op: "setLayerSwitches", layer: { id: light.id }, switches: avList[i] }],
        "UNSUPPORTED",
        "Light AV switch #" + i
      );
    }
    raw = handwritten(comp, [
      { op: "setLayerSwitches", layer: { id: cam.id }, switches: { shy: true, label: 4 } },
      {
        op: "setLayerSwitches",
        layer: { id: light.id },
        switches: { shy: true, label: 5, locked: true }
      }
    ]);
    check(
      ok(raw) &&
        cam.shy === true &&
        cam.label === 4 &&
        light.shy === true &&
        light.label === 5 &&
        light.locked === true,
      "Camera and light allow non-AV switches: " + raw.substr(0, 200)
    );

    // 9. 3D AV layer allows switches; AE 26.5 keeps a locked layer selected, so the restore keeps both.
    writeFixture(function () {
      hero.threeDLayer = true;
      hero.selected = true;
      sentinel.selected = true;
    });
    raw = handwritten(comp, [
      {
        op: "setLayerSwitches",
        layer: { id: hero.id },
        switches: { motionBlur: true, quality: "best", shy: true, label: 3, locked: true }
      }
    ]);
    check(
      ok(raw) &&
        hero.motionBlur === true &&
        hero.quality === LayerQuality.BEST &&
        hero.shy === true &&
        hero.label === 3 &&
        hero.locked === true &&
        comp.selectedLayers.length === 2 &&
        hero.selected === true &&
        sentinel.selected === true,
      "3D AV switches; the locked layer stays selected with the sentinel: " + raw.substr(0, 300)
    );
  } catch (error) {
    failed += 1;
    lines[lines.length] = errorText(error);
  } finally {
    try {
      writeFixture(function () {
        var idx, r;
        for (idx = scratch.length - 1; idx >= 0; idx -= 1) {
          require(scratch[idx].comment === owner &&
            scratch[idx].usedIn.length === 0, "Exact unused scratch comp required for cleanup");
          for (r = 1; r <= app.project.renderQueue.numItems; r += 1)
            require(app.project.renderQueue.item(r).comp.id !==
              scratch[idx].id, "Scratch comp is queued; retained");
          scratch[idx].remove();
        }
        for (idx = sources.length - 1; idx >= 0; idx -= 1) {
          require(sources[idx] &&
            sources[idx].usedIn.length === 0 &&
            /(^|\n)AEMotionAgent:v1 task=/.test(sources[idx].comment), "Unused owned source");
          sources[idx].remove();
        }
        for (idx = folders.length - 1; idx >= 0; idx -= 1) {
          require(folders[idx] && folders[idx].numItems === 0, "Empty generated folder");
          folders[idx].remove();
        }
      });
    } catch (cleanError) {
      failed += 1;
      lines[lines.length] = errorText(cleanError);
    }
    $.global.AEMotionAgent = priorHost;
  }
  if (typeof originalIds === "string") {
    check(
      ids() === originalIds && app.project.renderQueue.numItems === originalQueue,
      "Original project inventory/queue preserved"
    );
    for (i = 1; i <= app.project.numItems; i += 1) {
      var after = app.project.item(i),
        prior = original["$" + after.id];
      check(
        prior && after.comment === prior.comment && after.parentFolder.id === prior.parentId,
        "Original project item metadata preserved " + after.id
      );
    }
  }
  var evidence = new File(
    new File($.fileName).parent.fullName + "/layer-switches-native-readback.txt"
  );
  evidence.encoding = "UTF-8";
  if (evidence.open("w")) {
    evidence.write(observed.concat(lines).join("\n") + "\n");
    evidence.close();
  }
  runner.report(failed === 0, passed + " passed, " + failed + " failed; AE " + app.version, lines);
})();
