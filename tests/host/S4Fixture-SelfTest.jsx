// Test-only S4 fixture finishing: adds what plans cannot create (effects, an
// expression, an adjustment flag) and selects the three cards. Touches only the
// plan-created, ownership-marked layers named in the trusted data.
(function () {
  var runner = $.global.AE_SELFTEST,
    data = /* @S4_FIXTURE@ */ {},
    passed = 0,
    failed = 0,
    lines = [];
  function require(ok, label) {
    if (!ok) throw new Error(label);
  }
  function owned(layer) {
    return /(^|\r?\n)AEMotionAgent:v1 task=[A-Za-z0-9_-]+/.test(layer.comment || "");
  }
  function layer(ref) {
    var found = app.project.layerByID(data.layers[ref]);
    require(found &&
      found.containingComp &&
      found.containingComp.id === data.compId, "Missing fixture layer " + ref);
    require(owned(found), "Fixture layer " + ref + " is not owned by AE Motion Agent; refused");
    return found;
  }
  try {
    var comp = app.project.itemByID(data.compId),
      ids = app.project.numItems,
      blur,
      i;
    require(comp instanceof CompItem && comp.name === "S4 fixture", "S4 fixture comp missing");
    app.beginUndoGroup("AE Motion Agent S4 fixture finishing");
    try {
      blur = layer("bg").property("ADBE Effect Parade").addProperty("ADBE Gaussian Blur 2");
      blur.property("ADBE Gaussian Blur 2-0001").setValue(10);
      layer("button").property("ADBE Effect Parade").addProperty("ADBE Drop Shadow");
      layer("dot").property("ADBE Transform Group").property("ADBE Position").expression =
        "wiggle(1, 30)";
      layer("adj").adjustmentLayer = true;
      for (i = 1; i <= comp.numLayers; i += 1) comp.layer(i).selected = false;
      layer("card1").selected = true;
      layer("card2").selected = true;
      layer("card3").selected = true;
    } finally {
      app.endUndoGroup();
    }
    require(app.project.numItems === ids, "Project inventory changed");
    require(comp.selectedLayers.length === 3, "Expected the three cards selected");
    passed += 1;
  } catch (error) {
    failed += 1;
    lines[lines.length] = error.description || error.message || "S4 fixture finishing failed";
  }
  if (runner)
    runner.report(
      failed === 0,
      passed + " passed, " + failed + " failed; AE " + app.version,
      lines
    );
})();
