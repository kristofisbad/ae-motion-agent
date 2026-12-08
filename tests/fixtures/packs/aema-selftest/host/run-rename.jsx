// Self-contained run-file script, like one in File > Scripts: it renames the
// active comp's selected layers when it runs and defines nothing global.
(function () {
  var comp = app.project.activeItem,
    layers,
    i;
  if (!(comp instanceof CompItem)) throw new Error("No active comp");
  layers = comp.selectedLayers;
  if (layers.length === 0) throw new Error("No selection");
  for (i = 0; i < layers.length; i += 1) layers[i].name = "Ran " + (i + 1);
})();
