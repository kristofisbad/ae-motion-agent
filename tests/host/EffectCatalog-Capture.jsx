// Dev capture for the Stage 9b effect catalog. Lists app.effects, then adds each
// built-in entry (options.categories, minus options.exclude) to one marked
// scratch solid in a new scratch comp, records its parameters and removes it
// again. Other effects are never added: third-party plugin code (Mocha AE)
// reset this loop's counter in the first capture. A "start" line is appended
// before each effect, so a hang names it. Removes only its own comp, solid
// source and new empty Solids folder; never saves, closes or resets the project.
(function () {
  var runner = $.global.AE_SELFTEST;
  var options = /* @CAPTURE_OPTIONS@ */ {};
  var MARKER = "AEMotionAgent:v1";
  var out,
    comp,
    layer,
    beforeIds = {},
    captured = 0,
    blocked = 0,
    failures = [];

  function quote(text) {
    var result = '"',
      i,
      c,
      code;
    for (i = 0; i < text.length; i += 1) {
      c = text.charAt(i);
      code = text.charCodeAt(i);
      if (c === '"' || c === "\\") result += "\\" + c;
      else if (code < 32 || code > 126) {
        code = code.toString(16);
        while (code.length < 4) code = "0" + code;
        result += "\\u" + code;
      } else result += c;
    }
    return result + '"';
  }
  function encode(value) {
    var parts = [],
      key,
      i;
    if (value === null || value === undefined) return "null";
    if (typeof value === "string") return quote(value);
    if (typeof value === "number") return isFinite(value) ? String(value) : "null";
    if (typeof value === "boolean") return value ? "true" : "false";
    if (value instanceof Array) {
      for (i = 0; i < value.length; i += 1) parts[parts.length] = encode(value[i]);
      return "[" + parts.join(",") + "]";
    }
    for (key in value)
      if (Object.prototype.hasOwnProperty.call(value, key))
        parts[parts.length] = quote(key) + ":" + encode(value[key]);
    return "{" + parts.join(",") + "}";
  }
  function emit(record) {
    if (!out.open("a")) throw new Error("Cannot append to the capture file.");
    out.encoding = "UTF-8";
    out.writeln(encode(record));
    out.close();
  }
  function valueType(property) {
    var t = property.propertyValueType;
    if (t === PropertyValueType.OneD) return "number";
    if (t === PropertyValueType.TwoD || t === PropertyValueType.TwoD_SPATIAL) return "point2";
    if (t === PropertyValueType.ThreeD || t === PropertyValueType.ThreeD_SPATIAL) return "point3";
    if (t === PropertyValueType.COLOR) return "color";
    if (t === PropertyValueType.LAYER_INDEX) return "layer";
    if (t === PropertyValueType.MASK_INDEX) return "mask";
    if (t === PropertyValueType.CUSTOM_VALUE) return "custom";
    if (t === PropertyValueType.NO_VALUE) return "none";
    if (t === PropertyValueType.SHAPE) return "shape";
    if (t === PropertyValueType.TEXT_DOCUMENT) return "text";
    if (t === PropertyValueType.MARKER) return "marker";
    return "unknown";
  }
  function probe(property, value) {
    try {
      property.setValue(value);
      return property.value;
    } catch (error) {
      return null;
    }
  }
  function readParam(property, group) {
    var param = { matchName: property.matchName, name: property.name, type: valueType(property) },
      initial;
    if (group) param.group = group;
    try {
      param.keyable = property.canVaryOverTime;
    } catch (e1) {
      param.keyable = false;
    }
    try {
      if (property.unitsText) param.units = property.unitsText;
    } catch (e2) {}
    try {
      if (property.hasMin) param.min = property.minValue;
      if (property.hasMax) param.max = property.maxValue;
    } catch (e3) {}
    try {
      param.dropdown = property.isDropdownEffect === true;
    } catch (e4) {}
    try {
      if (property.propertyParameters) param.items = property.propertyParameters;
    } catch (e5) {}
    if (
      param.type === "number" ||
      param.type === "point2" ||
      param.type === "point3" ||
      param.type === "color" ||
      param.type === "layer" ||
      param.type === "mask"
    ) {
      try {
        initial = property.value;
        param.defaultValue = initial;
      } catch (e6) {}
    }
    // Checkboxes and popups snap set values to integers; sliders keep them.
    if (param.type === "number" && initial !== undefined && !property.isDropdownEffect) {
      param.probe = [probe(property, 0.5), probe(property, 2.5)];
      probe(property, initial);
    }
    return param;
  }
  function walk(group, groupName, params) {
    var i, property;
    for (i = 1; i <= group.numProperties; i += 1) {
      property = group.property(i);
      if (
        property.matchName === "ADBE Effect Built In Params" ||
        property.matchName === "ADBE Effect Mask Parade"
      )
        continue;
      if (property.propertyType === PropertyType.PROPERTY)
        params[params.length] = readParam(property, groupName);
      else walk(property, property.name, params);
    }
  }
  function clearEffects(parade) {
    while (parade.numProperties > 0) parade.property(parade.numProperties).remove();
  }
  function captureEffect(index, entry, parade) {
    var record = {
        event: "effect",
        index: index,
        matchName: entry.matchName,
        displayName: entry.displayName,
        category: entry.category,
        version: entry.version
      },
      effect,
      params = [];
    emit({ event: "start", index: index, matchName: entry.matchName });
    try {
      if (!parade.canAddProperty(entry.matchName)) {
        record.blocked = "Cannot be added to a solid layer.";
      } else {
        effect = parade.addProperty(entry.matchName);
        if (!effect) record.blocked = "addProperty returned no effect.";
        else {
          record.name = effect.name;
          walk(effect, "", params);
          record.params = params;
        }
      }
    } catch (error) {
      record.blocked = "Threw: " + (error && error.description ? error.description : String(error));
    }
    try {
      clearEffects(parade);
    } catch (cleanupError) {
      record.cleanup = String(cleanupError);
    }
    if (record.blocked) blocked += 1;
    else captured += 1;
    emit(record);
  }
  function listed(list, value) {
    var i;
    for (i = 0; i < list.length; i += 1) if (list[i] === value) return true;
    return false;
  }
  function cleanup() {
    var i, item, source;
    if (layer) source = layer.source;
    if (comp) comp.remove();
    if (source && !beforeIds["i" + source.id]) source.remove();
    for (i = app.project.numItems; i >= 1; i -= 1) {
      item = app.project.item(i);
      if (
        !beforeIds["i" + item.id] &&
        item instanceof FolderItem &&
        item.name === "Solids" &&
        item.numItems === 0
      )
        item.remove();
    }
  }

  var i, index, state, entry, effects, parade;
  try {
    if (!runner || !runner.unattended) throw new Error("Use the effect capture coordinator.");
    if (!app.project) throw new Error("AE project API is unavailable.");
    if (!options.output) throw new Error("Capture options are missing.");
    out = new File(options.output);
    for (i = 1; i <= app.project.numItems; i += 1) beforeIds["i" + app.project.item(i).id] = true;
    effects = app.effects;
    app.beginSuppressDialogs();
    app.beginUndoGroup("AEMA effect catalog capture");
    try {
      comp = app.project.items.addComp("AEMA effect catalog capture", 200, 200, 1, 1, 30);
      comp.comment = MARKER;
      layer = comp.layers.addSolid([0.5, 0.5, 0.5], "AEMA effect capture solid", 200, 200, 1);
      layer.comment = MARKER;
      parade = layer.property("ADBE Effect Parade");
      emit({ event: "begin", total: effects.length, aeVersion: app.version });
      for (i = 0; i < effects.length; i += 1)
        emit({
          event: "listed",
          index: i,
          matchName: effects[i].matchName,
          displayName: effects[i].displayName,
          category: effects[i].category,
          version: effects[i].version
        });
      // The counter lives in an object and is checked, so a plugin that
      // disturbs the loop stops the capture instead of repeating it.
      state = { next: 0 };
      while (state.next < effects.length) {
        index = state.next;
        entry = effects[index];
        if (
          !listed(options.categories || [], entry.category) ||
          listed(options.exclude || [], entry.matchName)
        ) {
          state.next = index + 1;
          continue;
        }
        if (listed(options.skip || [], entry.matchName)) {
          emit({
            event: "effect",
            index: index,
            matchName: entry.matchName,
            displayName: entry.displayName,
            category: entry.category,
            version: entry.version,
            blocked: "Skipped: hung AE in an earlier capture."
          });
          blocked += 1;
        } else captureEffect(index, entry, parade);
        if (state.next !== index)
          throw new Error("Capture loop changed after " + entry.matchName + ".");
        state.next = index + 1;
      }
      emit({ event: "end", captured: captured, blocked: blocked });
    } finally {
      try {
        cleanup();
      } catch (cleanupError) {
        failures[failures.length] = "Cleanup failed: " + cleanupError;
      }
      app.endUndoGroup();
      app.endSuppressDialogs(false);
    }
  } catch (error) {
    failures[failures.length] = String(error && error.description ? error.description : error);
  }
  if (runner && runner.report)
    runner.report(
      failures.length === 0,
      captured + " captured, " + blocked + " blocked, " + failures.length + " failed",
      failures
    );
})();
