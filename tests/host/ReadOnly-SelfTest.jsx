// Read-only smoke harness. Never creates, saves, closes, resets or undoes a project.
(function () {
  var runner = $.global.AE_SELFTEST;
  var passed = 0,
    failed = 0,
    lines = [],
    beforeItems,
    beforeQueue,
    beforeDirty,
    beforeIds;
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
  function call(method, params) {
    return $.global.AEMotionAgent.execute(
      '{"schemaVersion":1,"requestId":"host-test","method":"' +
        method +
        '","params":' +
        (params || "{}") +
        "}"
    );
  }
  try {
    if (!runner || !runner.unattended) throw new Error("Use the guarded read-only test runner.");
    if (!app.project) throw new Error("AE project API is unavailable.");
    beforeIds = itemIds();
    beforeItems = app.project.numItems;
    beforeQueue = app.project.renderQueue.numItems;
    beforeDirty = app.project.dirty;
    var host = new File(
      new File($.fileName).parent.parent.parent.fullName + "/dist/ae-panel/jsx/host.jsx"
    );
    if (!host.exists) throw new Error("Build the host before testing.");
    $.evalFile(host);
    check(call("status").indexOf('"status":"ok"') >= 0, "status succeeds");
    var inspected = call("inspectComp"),
      missingId = 1,
      itemIndex,
      existingIds = {};
    if (app.project.activeItem instanceof CompItem)
      check(
        inspected.indexOf('"status":"ok"') >= 0 ||
          inspected.indexOf('"code":"LIMIT_EXCEEDED"') >= 0,
        "active comp inspection succeeds or reports its size limit"
      );
    else check(inspected.indexOf('"code":"NO_ACTIVE_COMP"') >= 0, "no active comp fails clearly");
    for (itemIndex = 1; itemIndex <= app.project.numItems; itemIndex += 1)
      existingIds["i" + app.project.item(itemIndex).id] = true;
    while (existingIds["i" + missingId]) missingId += 1;
    check(
      call("inspectComp", '{"compId":' + missingId + "}").indexOf('"code":"COMP_NOT_FOUND"') >= 0,
      "missing comp fails clearly"
    );
    var fonts = call("listFonts", '{"limit":1}');
    check(
      fonts.indexOf('"status":"ok"') >= 0 && fonts.indexOf('"postScriptName":') >= 0,
      "installed PostScript fonts are enumerated"
    );
    var effects = call("listEffects");
    check(
      effects.indexOf('"status":"ok"') >= 0 && effects.indexOf('"ADBE Gaussian Blur 2"') >= 0,
      "installed effect matchNames are enumerated"
    );
    check(
      call("rawScript", '{"code":"app.newProject()"}').indexOf('"code":"VALIDATION_FAILED"') >= 0,
      "raw script is refused"
    );
    check(
      $.global.AEMotionAgent.execute(
        '{"schemaVersion":1,"requestId":"bad","method":"status","params":{},"params":{}}'
      ).indexOf('"code":"VALIDATION_FAILED"') >= 0,
      "duplicate JSON keys are refused"
    );
  } catch (error) {
    failed += 1;
    lines[lines.length] =
      error && error.description ? error.description : "Unexpected harness failure.";
    if (error && typeof error.line === "number") lines[lines.length] = "Error line " + error.line;
  } finally {
    if (typeof beforeItems === "number")
      check(
        app.project.numItems === beforeItems &&
          app.project.renderQueue.numItems === beforeQueue &&
          app.project.dirty === beforeDirty &&
          itemIds() === beforeIds,
        "project and queue remain unchanged"
      );
  }
  if (runner)
    runner.report(
      failed === 0,
      passed + " passed, " + failed + " failed; AE " + app.version,
      lines
    );
})();
