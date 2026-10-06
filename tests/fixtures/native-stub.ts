// Native-API boundary stub for ES3 host unit tests, not the Stage 2 fake-AE engine.
export const nativeStub = `
var events = [], groupDepth = 0, nextLayerId = 100, failAt = "";
function CompItem() {}
function TextLayer() {}
function ShapeLayer() {}
function CameraLayer() {}
function LightLayer() {}
var KeyframeInterpolationType = { LINEAR: "linear", HOLD: "hold", BEZIER: "bezier" };
function KeyframeEase(speed, influence) { this.speed = speed; this.influence = influence; }
var comp = new CompItem();
comp.id = 12; comp.name = "Test comp"; comp.width = 3840; comp.height = 2160;
comp.frameRate = 30; comp.frameDuration = 1 / 30; comp.duration = 2; comp.time = 0;
var app = { version: "26.5-stub", project: { revision: 1, numItems: 1, dirty: false, file: null, activeItem: comp, renderQueue: { numItems: 0 }, item: function () { return comp; }, layerByID: function (id) { for (var i = 0; i < allLayers.length; i++) if (allLayers[i].id === id) return allLayers[i]; return null; } },
  fonts: { allFonts: [[{ postScriptName: "ArialMT", isSubstitute: false }]] },
  beginUndoGroup: function () { if (failAt === "begin") throw { description: "Begin failed" }; events.push("begin"); groupDepth++; },
  endUndoGroup: function () { events.push("end"); groupDepth--; if (failAt === "end") throw { description: "End failed" }; }
};
function write(label) {
  if (groupDepth !== 1) throw { description: "Mutation outside one group" };
  events.push(label); app.project.revision++; app.project.dirty = true;
  if (failAt === label) throw { description: "Forced " + label, toString: function () { throw new Error("Unsafe coercion"); } };
}
function nativeProperty(initial, label) {
  var p = { value: initial, keys: [], canVaryOverTime: true, expressionEnabled: false, isSpatial: false,
    setValue: function (value) { write(label + ":value"); if (p.keys.length) throw { description: "Static write over keys" }; p.value = value; },
    setValueAtTime: function (time, value) { write(label + ":key"); var index = p.keys.findIndex(function (key) { return Math.abs(key.time - time) < 0.0000001; }); if (index >= 0) p.keys[index].value = value; else p.keys.push({time: time, value: value}); p.keys.sort(function(a,b) {return a.time-b.time}); },
    nearestKeyIndex: function (time) { var best = 0; for (var i = 1; i < p.keys.length; i++) if (Math.abs(p.keys[i].time-time) < Math.abs(p.keys[best].time-time)) best = i; return best+1; },
    keyTime: function (i) { return p.keys[i-1].time; }, keyValue: function (i) { return p.keys[i-1].value; },
    keyInInterpolationType: function(i) { return p.keys[i-1].incoming || 'linear'; }, keyOutInterpolationType: function(i) { return p.keys[i-1].outgoing || 'linear'; },
    keyInTemporalEase: function(i) { return p.keys[i-1].incomingEase || Array.from({length: label === 'scale' ? 3 : 1}, function() {return new KeyframeEase(0,33);}); },
    keyOutTemporalEase: function(i) { return p.keys[i-1].outgoingEase || Array.from({length: label === 'scale' ? 3 : 1}, function() {return new KeyframeEase(0,33);}); },
    keyTemporalAutoBezier: function(i) { return !!p.keys[i-1].autoBezier; }, keyTemporalContinuous: function(i) { return !!p.keys[i-1].continuous; },
    keySpatialAutoBezier: function(i) { return !!p.keys[i-1].spatialAuto; }, keySpatialContinuous: function(i) { return !!p.keys[i-1].spatialContinuous; },
    keyInSpatialTangent: function(i) { return p.keys[i-1].spatialIncoming || [0,0,0]; }, keyOutSpatialTangent: function(i) { return p.keys[i-1].spatialOutgoing || [0,0,0]; },
    setSpatialAutoBezierAtKey: function(i, value) {write(label + ':spatialAuto'); p.keys[i-1].spatialAuto = value;},
    setSpatialContinuousAtKey: function(i, value) {write(label + ':spatialContinuous'); p.keys[i-1].spatialContinuous = value;},
    setSpatialTangentsAtKey: function(i, incoming, outgoing) {write(label + ':spatialTangents'); p.keys[i-1].spatialIncoming = incoming.slice(); p.keys[i-1].spatialOutgoing = outgoing.slice();},
    setInterpolationTypeAtKey: function(i, incoming, outgoing) { write(label + ":interpolation"); p.keys[i-1].incoming = incoming; p.keys[i-1].outgoing = outgoing; },
    setTemporalEaseAtKey: function(i, incoming, outgoing) { write(label + ":ease"); var dimensions = label === "scale" ? 3 : 1; if (incoming.length !== dimensions || outgoing.length !== dimensions) throw {description: "Wrong temporal ease dimensions"}; p.keys[i-1].incomingEase = incoming; p.keys[i-1].outgoingEase = outgoing; },
    setTemporalAutoBezierAtKey: function(i, enabled) { write(label + ":autoBezier"); p.keys[i-1].autoBezier = enabled; },
    setTemporalContinuousAtKey: function(i, enabled) { write(label + ":continuous"); p.keys[i-1].continuous = enabled; },
    removeKey: function(i) { write(label + ":remove"); p.keys.splice(i-1,1); }, keyRoving: function () { return false; }
  };
  Object.defineProperty(p, "numKeys", { get: function () { return p.keys.length; } }); return p;
}
function shapeRoot(layer) {
  var groups = [], generation = 0;
  function contents(group) {
    var captured = group.generation;
    return { addProperty: function (name) {
      if (captured !== group.generation) throw {description: "Stale indexed-group wrapper"};
      if (!["ADBE Vector Shape - Rect", "ADBE Vector Shape - Ellipse", "ADBE Vector Graphic - Fill"].includes(name)) throw {description: "Unverified matchName"};
      write("shape:" + name); group.generation++;
      var child = {name: name, properties: {}};
      if (name === "ADBE Vector Graphic - Fill") child.properties["ADBE Vector Fill Color"] = nativeProperty([1,1,1], "fill");
      else child.properties[name === "ADBE Vector Shape - Rect" ? "ADBE Vector Rect Size" : "ADBE Vector Ellipse Size"] = nativeProperty([100,100], "size");
      group.children.push(child);
      return {property: function (key) {return child.properties[key];}};
    }};
  }
  return {groups: groups, addProperty: function (name) { if (name !== "ADBE Vector Group") throw {description: "Wrong vector group"}; write("shape:group"); groups.push({generation: 0, children: []}); return {propertyIndex: groups.length}; },
    property: function (index) { var group = groups[index-1]; return {property: function (name) { if (name !== "ADBE Vectors Group") throw {description: "Wrong contents"}; return contents(group); }}; }
  };
}
var allLayers = [];
function makeLayer(type) {
  var layer = type === "text" ? new TextLayer() : new ShapeLayer();
  layer.id = nextLayerId++; layer.name = "New"; layer.comment = "Native default comment"; layer.containingComp = comp;
  layer.inPoint = 0; layer.outPoint = comp.duration; layer.startTime = 0; layer.locked = false; layer.enabled = true; layer.selected = true; layer.parent = null; layer.threeDLayer = false;
  layer.transforms = { "ADBE Anchor Point": nativeProperty([0,0,0], "anchor"), "ADBE Position": nativeProperty([0,0,0], "position"), "ADBE Scale": nativeProperty([100,100,100], "scale"), "ADBE Rotate Z": nativeProperty(0, "rotation"), "ADBE Opacity": nativeProperty(100, "opacity") };
  var doc = {text: "", font: "ArialMT", fontSize: 12, applyFill: true, fillColor: [1,1,1]};
  Object.defineProperty(doc, "fontObject", {get: function () {return {postScriptName: doc.font};}, set: function(font) {doc.font = font.postScriptName;}});
  layer.sourceText = nativeProperty(doc, "text"); layer.root = shapeRoot(layer);
  layer.property = function(name) { if (name === "ADBE Transform Group") return {property: function(key) {return layer.transforms[key] || null;}}; if (name === "ADBE Text Properties") return {property: function(key) {return key === "ADBE Text Document" ? layer.sourceText : null;}}; if (name === "ADBE Root Vectors Group") return layer.root; return null; };
  layer.sourceRectAtTime = function () { return {left:0, top:0, width:100, height:100}; };
  layer.setParentWithJump = function (parent) { write("parent"); layer.parent = parent; };
  layer.remove = function () { write("delete"); allLayers.splice(allLayers.indexOf(layer), 1); };
  layer.moveBefore = function (other) { write("order:before"); allLayers.splice(allLayers.indexOf(layer), 1); allLayers.splice(allLayers.indexOf(other), 0, layer); };
  layer.moveAfter = function (other) { write("order:after"); allLayers.splice(allLayers.indexOf(layer), 1); allLayers.splice(allLayers.indexOf(other) + 1, 0, layer); };
  Object.defineProperty(layer, "index", {get: function() {return allLayers.indexOf(layer)+1;}});
  return layer;
}
comp.layers = {addText: function (text) {write("create:text"); var layer = makeLayer("text"); layer.sourceText.value.text = text; allLayers.forEach(function(l) {l.selected=false;}); allLayers.unshift(layer); return layer;}, addShape: function () {write("create:shape"); var layer=makeLayer("shape"); allLayers.forEach(function(l) {l.selected=false;}); allLayers.unshift(layer); return layer;}};
comp.layer = function (i) {return allLayers[i-1];};
Object.defineProperty(comp, "numLayers", {get: function() {return allLayers.length;}});
Object.defineProperty(comp, "selectedLayers", {get: function() {return allLayers.filter(function(l) {return l.selected;});}});
var user = makeLayer("text"); user.name="User artwork"; user.comment="Never change this"; user.id = 431; allLayers.push(user);
var $ = {global:{}};
`;
