// Test-only pack for tests/host/Packs-SelfTest.jsx. Opens and closes its own
// undo group, as many third-party scripts do, to check the plan's group holds.
var AEMATestPack = {
  setOpacity: function (options) {
    var comp = app.project.activeItem,
      layers,
      i,
      extra;
    if (!(comp instanceof CompItem)) return { success: false, error: "No active composition" };
    layers = comp.selectedLayers;
    if (!layers.length) return { success: false, error: "No selection" };
    app.beginUndoGroup("AEMA test pack");
    for (i = 0; i < layers.length; i += 1)
      layers[i].property("ADBE Transform Group").property("ADBE Opacity").setValue(options.opacity);
    if (options.addShape) {
      extra = comp.layers.addShape();
      extra.name = "Pack Shape";
    }
    app.endUndoGroup();
    return { success: true, count: layers.length };
  },
  rename: function (prefix, start) {
    var layers = app.project.activeItem.selectedLayers,
      i;
    for (i = 0; i < layers.length; i += 1) layers[i].name = prefix + (start + i);
    return "renamed";
  },
  boom: function () {
    throw new Error("boom from pack");
  }
};
