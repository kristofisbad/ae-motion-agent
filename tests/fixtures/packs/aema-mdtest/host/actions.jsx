// Test-only Motion Dock style custom tool for tests/host/Packs-SelfTest.jsx.
var actions = {
  tag: function (args) {
    var comp = app.project.activeItem,
      layers,
      i;
    if (!(comp instanceof CompItem)) return { success: false, error: "No active composition" };
    layers = comp.selectedLayers;
    if (!layers.length) return { success: false, error: "No selection" };
    for (i = 0; i < layers.length; i += 1) marks.set(layers[i], { batch: "t1", n: i });
    return { success: true, count: layers.length, text: JSON.stringify({ a: 1 }) };
  },
  refuse: function () {
    return { success: false, error: "No selection" };
  }
};
