// Handwritten ES3 fragment inserted inside host.jsx's private closure, not evaluated.
var revisionNonce =
  new Date().getTime().toString(36) + "_" + Math.floor(Math.random() * 2147483647).toString(36);
var revisionProject = null,
  revisionEpoch = 0,
  mutationSerial = 0;
function revisionHash(signature) {
  var hash = 2166136261,
    i;
  for (i = 0; i < signature.length; i += 1) {
    hash ^= signature.charCodeAt(i);
    hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
  }
  return (hash >>> 0).toString(36);
}
function revisionProjectFor() {
  var p = project();
  // Conservative wrapper comparison: an unfamiliar project always invalidates IDs.
  // Real-AE checkpoint must verify stable repeated app.project access and revision.
  if (p !== revisionProject) {
    revisionProject = p;
    revisionEpoch += 1;
  }
  if (!integer(p.revision, 0)) fail("UNSUPPORTED", "Native project revision is unavailable.");
  return p;
}
// Project-scoped fence for createComp plans; any native project edit changes it.
function projectRevision() {
  var p = revisionProjectFor(),
    active = "none";
  if (p.activeItem) active = p.activeItem.id;
  return (
    "r1-" +
    revisionNonce +
    "_" +
    revisionEpoch +
    "_" +
    p.revision +
    "_" +
    mutationSerial +
    "_p_" +
    revisionHash(p.numItems + ":" + active)
  );
}
function stateRevision(comp) {
  var p = revisionProjectFor(),
    signature,
    i,
    layer;
  if (comp.numLayers > contract.limits.inspectLayers)
    fail("LIMIT_EXCEEDED", "Comp exceeds the current state-fencing limit.");
  // D8: comp time and layer selection stay out, so scrubbing or clicking
  // layers never makes a plan stale. Execution captures the live selection.
  signature = compSummary(comp);
  signature.timeSeconds = null;
  signature = stringify(signature);
  for (i = 1; i <= comp.numLayers; i += 1) {
    layer = comp.layer(i);
    signature += "|" + layer.id + ":" + layer.index;
  }
  return (
    "r1-" +
    revisionNonce +
    "_" +
    revisionEpoch +
    "_" +
    p.revision +
    "_" +
    mutationSerial +
    "_" +
    comp.id +
    "_" +
    revisionHash(signature)
  );
}
function batchFail(code, message, index) {
  throw { agentCode: code, description: message, operationIndex: index };
}
function exactFields(value, names) {
  var key, i, found;
  if (!record(value)) return false;
  for (i = 0; i < names.length; i += 1) if (!own(value, names[i])) return false;
  for (key in value)
    if (own(value, key)) {
      found = false;
      for (i = 0; i < names.length; i += 1) if (key === names[i]) found = true;
      if (!found) return false;
    }
  return true;
}
function boundedNumber(value, min, max) {
  return typeof value === "number" && isFinite(value) && value >= min && value <= max;
}
function vectorMatches(value, dimensions, min, max) {
  var i;
  if (!(value instanceof Array) || value.length !== dimensions) return false;
  for (i = 0; i < value.length; i += 1) if (!boundedNumber(value[i], min, max)) return false;
  return true;
}
function boundedText(value, max) {
  return (
    typeof value === "string" && value.length >= 1 && value.length <= max && !/[\x00]/.test(value)
  );
}
function batchRef(value) {
  return (
    typeof value === "string" &&
    /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(value) &&
    value !== "constructor" &&
    value !== "prototype" &&
    value !== "__proto__"
  );
}
function writeSpec(path) {
  var i, spec;
  if (!(path instanceof Array) || path.length !== 2) return null;
  for (i = 0; i < contract.batch.properties.length; i += 1) {
    spec = contract.batch.properties[i];
    if (path[0] === spec.path[0] && path[1] === spec.path[1]) return spec;
  }
  return null;
}
function writeValueMatches(value, spec) {
  if (spec.dimensions === 1) return boundedNumber(value, spec.min, spec.max);
  return vectorMatches(value, spec.dimensions, spec.min, spec.max);
}
// Stage 9b effect values: number, checkbox boolean, "#RRGGBB", 2D/3D point,
// same-comp layer target or null. The native parameter type is checked in AE.
function effectValue(value) {
  var bound = contract.batch.effects.valueBound;
  return (
    value === null ||
    typeof value === "boolean" ||
    boundedNumber(value, -bound, bound) ||
    (typeof value === "string" && /^#[0-9A-Fa-f]{6}$/.test(value)) ||
    (value instanceof Array &&
      (value.length === 2 || value.length === 3) &&
      vectorMatches(value, value.length, -bound, bound)) ||
    (exactFields(value, ["self"]) && value.self === true) ||
    batchField(value, "layer")
  );
}
function effectEase(value) {
  return (
    value === "linear" ||
    value === "hold" ||
    value === "ease" ||
    value === "easeIn" ||
    value === "easeOut"
  );
}
function effectField(value, type) {
  var i, seen;
  if (type === "boolean") return typeof value === "boolean";
  if (type === "effectMatchName")
    return typeof value === "string" && listed(contract.batch.effects.matchNames, value);
  if (type === "effectRef") return value === null || batchRef(value);
  if (type === "effectName") return value === null || boundedText(value, 256);
  if (type === "paramMatchName") return boundedText(value, 256);
  if (type === "effectTarget")
    return (
      (exactFields(value, ["ref"]) && batchRef(value.ref)) ||
      (exactFields(value, ["index", "matchName"]) &&
        integer(value.index, 1, contract.batch.limits.inspectEffects) &&
        boundedText(value.matchName, 256))
    );
  if (type === "effectParams" || type === "effectParamPatch") {
    if (
      !(value instanceof Array) ||
      value.length > contract.batch.limits.effectParams ||
      (type === "effectParamPatch" && value.length < 1)
    )
      return false;
    seen = {};
    for (i = 0; i < value.length; i += 1) {
      if (
        !exactFields(value[i], ["param", "value"]) ||
        !boundedText(value[i].param, 256) ||
        !effectValue(value[i].value) ||
        own(seen, "$" + value[i].param)
      )
        return false;
      seen["$" + value[i].param] = true;
    }
    return true;
  }
  if (type === "effectKeys") {
    if (!(value instanceof Array) || value.length < 1 || value.length > contract.batch.limits.keys)
      return false;
    for (i = 0; i < value.length; i += 1)
      if (
        !exactFields(value[i], ["frame", "value", "ease"]) ||
        !integer(value[i].frame, 0) ||
        !effectValue(value[i].value) ||
        value[i].value === null ||
        record(value[i].value) ||
        !effectEase(value[i].ease) ||
        (i > 0 && value[i].frame <= value[i - 1].frame)
      )
        return false;
    return true;
  }
  return false;
}
function batchField(value, type) {
  var i, key;
  if (
    type === "boolean" ||
    type === "effectMatchName" ||
    type === "effectRef" ||
    type === "effectName" ||
    type === "paramMatchName" ||
    type === "effectTarget" ||
    type === "effectParams" ||
    type === "effectParamPatch" ||
    type === "effectKeys"
  )
    return effectField(value, type);
  if (type === "ref") return batchRef(value);
  if (type === "markerTarget")
    return (
      (exactFields(value, ["comp"]) && value.comp === true) ||
      (exactFields(value, ["layer"]) && batchField(value.layer, "layer"))
    );
  if (type === "markers") {
    if (
      !(value instanceof Array) ||
      value.length < 1 ||
      value.length > contract.batch.markers.perOperation
    )
      return false;
    for (i = 0; i < value.length; i += 1)
      if (
        !exactFields(value[i], ["frame", "comment", "duration", "label"]) ||
        !integer(value[i].frame, 0) ||
        typeof value[i].comment !== "string" ||
        value[i].comment.length > contract.batch.markers.commentLength ||
        /[\x00]/.test(value[i].comment) ||
        !integer(value[i].duration, 0) ||
        !integer(value[i].label, 0, contract.batch.markers.labels)
      )
        return false;
    return true;
  }
  if (type === "name") return boundedText(value, 256);
  if (type === "blendMode")
    return typeof value === "string" && own(contract.batch.blendModes, value);
  if (type === "matteType")
    return value === null || (typeof value === "string" && own(contract.batch.matteTypes, value));
  if (type === "text") return boundedText(value, contract.batch.limits.textLength);
  if (type === "replacementText")
    return (
      typeof value === "string" &&
      value.length <= contract.batch.limits.textLength &&
      !/[\x00]/.test(value)
    );
  if (type === "index") return integer(value, 1);
  if (type === "pair") return vectorMatches(value, 2, -100000, 100000);
  if (type === "size") return vectorMatches(value, 2, 1, 32000);
  if (type === "solidSize")
    return vectorMatches(value, 2, 4, 30000) && integer(value[0], 4) && integer(value[1], 4);
  if (type === "rgb") return vectorMatches(value, 3, 0, 1);
  if (type === "shape") return typeof value === "string" && own(contract.batch.shapeFields, value);
  if (type === "polygonPoints")
    return integer(value, 3) && value <= contract.batch.limits.polygonPoints;
  if (type === "radius") return boundedNumber(value, 1, contract.batch.geometryCoordinate);
  if (type === "geometry") return validShapeGeometry(value);
  if (type === "style") return validTextStyle(value, true);
  if (type === "roundness") return boundedNumber(value, 0, contract.batch.geometryCoordinate);
  if (type === "trimPatch") return validTrimPatch(value);
  if (type === "imageFile") return validImageFile(value);
  if (type === "fitSize")
    return vectorMatches(value, 2, 0, 32000) && (value[0] === 0) === (value[1] === 0);
  if (type === "frameOffset") return integer(value, -9007199254740991) && value !== 0;
  if (type === "signedFrame") return integer(value, -9007199254740991);
  if (type === "timeFactor")
    return (
      boundedNumber(value, contract.batch.timeFactor.min, contract.batch.timeFactor.max) &&
      value !== 1
    );
  if (type === "timingPatch") {
    if (!record(value)) return false;
    i = 0;
    for (key in value)
      if (own(value, key)) {
        if (key !== "inFrame" && key !== "outFrame" && key !== "startFrame") return false;
        if (!integer(value[key], -9007199254740991)) return false;
        i += 1;
      }
    return i > 0;
  }
  if (type === "compSize")
    return vectorMatches(value, 2, 4, 30000) && integer(value[0], 4) && integer(value[1], 4);
  if (type === "frameRate") return boundedNumber(value, 1, 999);
  if (type === "pixelAspect") return boundedNumber(value, 0.01, 100);
  if (type === "actionId")
    return typeof value === "string" && /^[a-z][a-z0-9_.-]{0,63}$/.test(value);
  if (type === "optionalRef") return value === null || batchRef(value);
  if (type === "optionalName") return value === null || boundedText(value, 256);
  if (type === "ownerActionParams") {
    if (!record(value)) return false;
    i = 0;
    for (key in value)
      if (own(value, key)) {
        i += 1;
        if (i > 32) return false;
        if (typeof value[key] === "number") {
          if (!isFinite(value[key])) return false;
        } else if (typeof value[key] === "boolean") {
          // valid
        } else if (typeof value[key] === "string") {
          if (value[key].indexOf("\0") !== -1 || value[key].length > 256) return false;
        } else return false;
      }
    return true;
  }
  if (type === "layers") {
    if (
      !(value instanceof Array) ||
      value.length < 1 ||
      value.length > contract.limits.inspectLayers
    )
      return false;
    key = {};
    for (i = 0; i < value.length; i += 1) {
      if (!batchField(value[i], "layer") || own(key, targetIdentity(value[i]))) return false;
      key[targetIdentity(value[i])] = true;
    }
    return true;
  }
  if (type === "vectorPath" || type === "groupPath") {
    i = 0;
    if (type === "groupPath") i = 1;
    if (
      !(value instanceof Array) ||
      value.length < 1 - i ||
      value.length > contract.batch.limits.vectorDepth - i
    )
      return false;
    for (i = 0; i < value.length; i += 1)
      if (!integer(value[i], 1, contract.batch.limits.vectorItems)) return false;
    return true;
  }
  if (
    type === "fillPatch" ||
    type === "strokePatch" ||
    type === "fillStyle" ||
    type === "strokeStyle"
  )
    return validPaint(value, type);
  if (type === "stylePatch") return validTextStyle(value, false);
  if (type === "layer")
    return (
      (exactFields(value, ["id"]) && integer(value.id, 1)) ||
      (exactFields(value, ["ref"]) && batchRef(value.ref))
    );
  if (type === "parent") return value === null || batchField(value, "layer");
  if (type === "path") return !!writeSpec(value);
  if (type === "value")
    return boundedNumber(value, -1000000, 1000000) || vectorMatches(value, 2, -1000000, 1000000);
  if (type === "keys" || type === "frames") {
    if (!(value instanceof Array) || value.length < 1 || value.length > contract.batch.limits.keys)
      return false;
    for (i = 0; i < value.length; i += 1) {
      key = value[i];
      if (type === "frames") {
        if (!integer(key, 0) || (i > 0 && key <= value[i - 1])) return false;
      } else if (
        !validBatchKeyFields(key) ||
        !integer(key.frame, 0) ||
        !batchField(key.value, "value") ||
        (key.interpolation !== "linear" &&
          key.interpolation !== "hold" &&
          key.interpolation !== "bezier") ||
        (i > 0 && key.frame <= value[i - 1].frame)
      )
        return false;
    }
    return true;
  }
  if (type === "frame") return integer(value, 0);
  if (type === "parentKeep") return value === "world" || value === "values";
  if (type === "layerStyleName")
    return typeof value === "string" && own(contract.batch.layerStyles.writable, value);
  if (type === "layerStyleParams") {
    if (!record(value)) return false;
    for (i in value) if (own(value, i)) return true;
    return false;
  }
  return false;
}
function validLayerStyleParams(style, params) {
  var ls = contract.batch.layerStyles,
    spec = ls.writable[style],
    allowed = spec.fields,
    key,
    count = 0;
  if (!record(params)) return false;
  for (key in params) {
    if (!own(params, key)) continue;
    if (!listed(allowed, key)) return false;
    count += 1;
  }
  if (count === 0) return false;
  if (own(params, "enabled") && typeof params.enabled !== "boolean") return false;
  if (own(params, "size") && !boundedNumber(params.size, 0, ls.sizeMax)) return false;
  if (own(params, "color") && !vectorMatches(params.color, 3, 0, 1)) return false;
  if (
    own(params, "position") &&
    (typeof params.position !== "string" || !own(ls.strokePositions, params.position))
  )
    return false;
  if (own(params, "opacity") && !boundedNumber(params.opacity, 0, 100)) return false;
  if (own(params, "angle") && !boundedNumber(params.angle, -ls.angleBound, ls.angleBound))
    return false;
  if (own(params, "distance") && !boundedNumber(params.distance, 0, ls.distanceMax)) return false;
  return true;
}
// Absolute local drive path to a PNG/JPEG (the contract pattern), no "." or "..".
function validImageFile(value) {
  var parts, i;
  if (
    typeof value !== "string" ||
    value.length > contract.batch.imageFile.maxLength ||
    !new RegExp(contract.batch.imageFile.pattern, "i").test(value)
  )
    return false;
  parts = value.split("\\");
  for (i = 0; i < parts.length; i += 1) if (parts[i] === ".." || parts[i] === ".") return false;
  return true;
}
// Native preflight: an existing, bounded file AE can import as footage.
function preflightImage(op) {
  var file = new File(op.file);
  if (typeof ImportOptions !== "function" || typeof project().importFile !== "function")
    fail("UNSUPPORTED", "Native image import is unavailable.");
  // AE reports a folder path as existing in both File and Folder; only a
  // File for a folder has length -1.
  if (!file.exists || file.length < 0) fail("INVALID_VALUE", "The image file does not exist.");
  if (!(file.length > 0) || file.length > contract.batch.imageFile.maxBytes)
    fail("LIMIT_EXCEEDED", "The image file is empty or larger than the import limit.");
  if (!new ImportOptions(file).canImportAs(ImportAsType.FOOTAGE))
    fail("UNSUPPORTED", "After Effects cannot import this file as footage.");
}
function ownedComment(comment) {
  return /(^|\r?\n)AEMotionAgent:v1 task=[A-Za-z0-9_-]+( tpl=[A-Za-z0-9_-]+)?(\r?\n|$)/.test(
    comment
  );
}
function ownedItem(item) {
  return ownedComment(item.comment || "");
}
// Imports into one owned assets folder (reused, created when missing).
function importBatchImage(comp, op, taskId, context, sourceRefs, itemIds, folderIds) {
  var p = project(),
    item,
    folder = null,
    i,
    candidate,
    layer;
  for (i = 1; i <= p.numItems; i += 1) {
    candidate = p.item(i);
    if (
      candidate instanceof FolderItem &&
      candidate.name === "AE Motion Agent Assets" &&
      candidate.parentFolder === p.rootFolder &&
      ownedItem(candidate)
    ) {
      folder = candidate;
      break;
    }
  }
  item = p.importFile(new ImportOptions(new File(op.file)));
  if (!(item instanceof FootageItem) || own(context.originalItems, "$" + item.id))
    fail("HOST_EXCEPTION", "Native import did not return new footage.");
  sourceRefs[op.ref] = item.id;
  uniqueId(itemIds, item.id);
  if (!folder) {
    folder = p.items.addFolder("AE Motion Agent Assets");
    uniqueId(itemIds, folder.id);
    uniqueId(folderIds, folder.id);
    markCreated(folder, taskId);
  }
  item.parentFolder = folder;
  markCreated(item, taskId);
  layer = comp.layers.add(item);
  return layer;
}
function validShapeGeometry(value) {
  var arrays,
    i,
    j,
    min = 2,
    bound = contract.batch.geometryCoordinate;
  if (
    !exactFields(value, ["vertices", "inTangents", "outTangents", "closed"]) ||
    typeof value.closed !== "boolean" ||
    !(value.vertices instanceof Array)
  )
    return false;
  if (value.closed) min = 3;
  if (value.vertices.length < min || value.vertices.length > contract.batch.limits.pathVertices)
    return false;
  arrays = [value.vertices, value.inTangents, value.outTangents];
  for (i = 0; i < arrays.length; i += 1) {
    if (!(arrays[i] instanceof Array) || arrays[i].length !== value.vertices.length) return false;
    for (j = 0; j < arrays[i].length; j += 1)
      if (!vectorMatches(arrays[i][j], 2, -bound, bound)) return false;
  }
  return true;
}
function validNamedKeys(value, checkValue) {
  var i, key;
  if (!(value instanceof Array) || value.length < 1 || value.length > contract.batch.limits.keys)
    return false;
  for (i = 0; i < value.length; i += 1) {
    key = value[i];
    if (
      !exactFields(key, ["frame", "value", "ease"]) ||
      !integer(key.frame, 0) ||
      !checkValue(key.value) ||
      !effectEase(key.ease) ||
      (i > 0 && key.frame <= value[i - 1].frame)
    )
      return false;
  }
  return true;
}
function validRgb(value) {
  return vectorMatches(value, 3, 0, 1);
}
function validTrimField(value, min, max) {
  if (boundedNumber(value, min, max)) return true;
  return validNamedKeys(value, function (v) {
    return boundedNumber(v, min, max);
  });
}
function validTrimPatch(value) {
  var key, count;
  if (!record(value)) return false;
  count = 0;
  for (key in value)
    if (own(value, key)) {
      if (key !== "start" && key !== "end" && key !== "offset") return false;
      count += 1;
    }
  if (count === 0) return false;
  return (
    (!own(value, "start") || validTrimField(value.start, 0, 100)) &&
    (!own(value, "end") || validTrimField(value.end, 0, 100)) &&
    (!own(value, "offset") ||
      validTrimField(value.offset, -contract.batch.trimOffset, contract.batch.trimOffset))
  );
}
function validPaint(value, type) {
  var isStroke = type === "strokePatch" || type === "strokeStyle",
    isPatch = type === "fillPatch" || type === "strokePatch",
    names = ["color", "opacity"],
    required = ["color", "opacity"],
    key,
    i,
    count = 0,
    found;
  if (isPatch) names[names.length] = "colorKeys";
  if (isStroke) {
    names[names.length] = "width";
    required[required.length] = "width";
  }
  if (!record(value)) return false;
  for (key in value)
    if (own(value, key)) {
      found = false;
      for (i = 0; i < names.length; i += 1) if (key === names[i]) found = true;
      if (!found) return false;
      count += 1;
    }
  if (!isPatch) {
    if (count !== required.length) return false;
  } else if (count === 0) return false;
  if (isPatch && own(value, "color") && own(value, "colorKeys")) return false;
  return (
    (!own(value, "color") || vectorMatches(value.color, 3, 0, 1)) &&
    (!own(value, "colorKeys") || validNamedKeys(value.colorKeys, validRgb)) &&
    (!own(value, "opacity") || boundedNumber(value.opacity, 0, 100)) &&
    (!own(value, "width") || boundedNumber(value.width, 0, contract.batch.strokeWidth))
  );
}
function validTextStyle(value, create) {
  var key,
    count = 0;
  if (!record(value)) return false;
  for (key in value)
    if (own(value, key)) {
      if (
        key !== "font" &&
        key !== "size" &&
        key !== "fill" &&
        key !== "tracking" &&
        key !== "justify"
      )
        return false;
      count += 1;
    }
  if (create) {
    if (!own(value, "font") || !own(value, "size") || !own(value, "fill")) return false;
  } else if (count === 0) return false;
  return (
    (!own(value, "font") || boundedText(value.font, 256)) &&
    (!own(value, "size") || boundedNumber(value.size, 1, 1296)) &&
    (!own(value, "fill") || vectorMatches(value.fill, 3, 0, 1)) &&
    (!own(value, "tracking") ||
      boundedNumber(
        value.tracking,
        contract.batch.textTracking.min,
        contract.batch.textTracking.max
      )) &&
    (!own(value, "justify") ||
      value.justify === "left" ||
      value.justify === "center" ||
      value.justify === "right")
  );
}
function validTemporalArray(value) {
  var i, ease;
  if (!(value instanceof Array) || value.length < 1 || value.length > 3) return false;
  for (i = 0; i < value.length; i += 1) {
    ease = value[i];
    if (
      !exactFields(ease, ["speed", "influence"]) ||
      !boundedNumber(ease.speed, 0, 1000000) ||
      !boundedNumber(ease.influence, 0.1, 100)
    )
      return false;
  }
  return true;
}
function validBatchKeyFields(key) {
  if (record(key) && key.interpolation === "bezier")
    return (
      exactFields(key, [
        "frame",
        "value",
        "interpolation",
        "inInterpolation",
        "outInterpolation",
        "incoming",
        "outgoing"
      ]) &&
      (key.inInterpolation === "linear" || key.inInterpolation === "bezier") &&
      (key.outInterpolation === "linear" || key.outInterpolation === "bezier") &&
      validTemporalArray(key.incoming) &&
      validTemporalArray(key.outgoing)
    );
  return exactFields(key, ["frame", "value", "interpolation"]);
}
// Effect refs name an earlier addEffect on the same layer; inspected indices
// address inspected layer IDs only. Layer parameter refs must already exist.
function validateEffectOperation(op, refs, effectRefs, index) {
  var identity = targetIdentity(op.layer),
    values = [],
    i;
  if (op.op === "setEffectKeys")
    for (i = 0; i < op.keys.length; i += 1) values[values.length] = op.keys[i].value;
  if (op.op === "addEffect" || op.op === "setEffectParams")
    for (i = 0; i < op.params.length; i += 1) values[values.length] = op.params[i].value;
  for (i = 0; i < values.length; i += 1)
    if (record(values[i]) && own(values[i], "ref") && !own(refs, "$" + values[i].ref))
      batchFail("VALIDATION_FAILED", "Layer reference must be created before use.", index);
  if (op.op === "addEffect") {
    if (op.effectRef === null) return;
    if (own(effectRefs, "$" + op.effectRef))
      batchFail("VALIDATION_FAILED", "Duplicate effect reference.", index);
    effectRefs["$" + op.effectRef] = identity;
    return;
  }
  if (own(op.effect, "ref")) {
    if (!own(effectRefs, "$" + op.effect.ref) || effectRefs["$" + op.effect.ref] !== identity)
      batchFail(
        "VALIDATION_FAILED",
        "Effect references must name an earlier addEffect on the same layer.",
        index
      );
  } else if (!own(op.layer, "id"))
    batchFail(
      "VALIDATION_FAILED",
      "Inspected effect indices address inspected layer IDs; use effect refs on created layers.",
      index
    );
}
var ownerActionHandlers = {};
ownerActionHandlers["autocarousel.create"] = function (comp, targets, op) {
  var params = op.params || {},
    mode = params.mode === "2D" ? "2D" : "3D",
    shape = String(params.shape || "ellipse"),
    schema,
    byKey = {},
    values = {},
    i,
    key,
    created,
    errMessage;
  if (mode === "2D" && shape === "sphere")
    fail("INVALID_VALUE", "AutoCarousel sphere shape requires 3D mode.");
  if (mode === "2D" && typeof params.autoOrient === "number" && params.autoOrient > 2)
    fail("INVALID_VALUE", "AutoCarousel 2D mode only supports autoOrient 1 (Off) or 2 (Path).");
  if (!AC_FFX_ROOT)
    fail("HOST_EXCEPTION", "AutoCarousel preset folder (AC_FFX_ROOT) is unavailable.");
  schema = acSchema(mode, shape);
  for (i = 0; i < schema.length; i += 1) if (schema[i].key) byKey[schema[i].key] = schema[i].type;
  for (key in params) {
    if (!own(params, key) || key === "mode" || key === "shape") continue;
    if (own(byKey, key) && byKey[key] !== "layer") values[key] = params[key];
  }
  try {
    created = acCreateCarouselCore(comp, targets, {
      mode: mode,
      shape: shape,
      values: values
    });
  } catch (error) {
    if (error && typeof error.description === "string") errMessage = error.description;
    else if (error && typeof error.message === "string") errMessage = error.message;
    else errMessage = "AutoCarousel create failed.";
    fail(error && error.agentCode ? error.agentCode : "HOST_EXCEPTION", errMessage);
  }
  if (op.name !== null && op.name !== "") created.controller.name = op.name;
  return {
    controlLayer: created.controller,
    changedLayers: created.cardLayers
  };
};
ownerActionHandlers["cascade.create"] = function (comp, targets, op) {
  var params = op.params || {},
    orderId = typeof params.order === "string" ? params.order : "left",
    loopId = typeof params.loop === "string" ? params.loop : "off",
    delayFrames = typeof params.delayFrames === "number" ? params.delayFrames : 4,
    created,
    delayEffect,
    errMessage;
  try {
    created = CASCADE_LIBRARY.createRigCore(comp, targets, orderId, loopId);
  } catch (error) {
    if (error && typeof error.description === "string") errMessage = error.description;
    else if (error && typeof error.message === "string") errMessage = error.message;
    else errMessage = "Cascade create failed.";
    fail(error && error.agentCode ? error.agentCode : "HOST_EXCEPTION", errMessage);
  }
  delayEffect = created.controller.property("ADBE Effect Parade").property("Delay");
  if (delayEffect && delayEffect.property(1)) delayEffect.property(1).setValue(delayFrames);
  if (op.name !== null && op.name !== "") created.controller.name = op.name;
  return {
    controlLayer: created.controller,
    changedLayers: created.layers
  };
};
ownerActionHandlers["proxrig.create"] = function (comp, targets, op) {
  var params = op.params || {},
    driverCount = typeof params.driverCount === "number" ? params.driverCount : 1,
    propertyIds = [],
    drivers,
    reactTargets,
    created,
    errMessage;
  if (driverCount < 1 || driverCount >= targets.length)
    fail(
      "INVALID_VALUE",
      "ProxRig driverCount must be less than the number of targets (at least one reacting target is required)."
    );
  if (params.position === true) propertyIds[propertyIds.length] = "position";
  if (params.scale === true || !own(params, "scale")) propertyIds[propertyIds.length] = "scale";
  if (params.rotation === true) propertyIds[propertyIds.length] = "rotation";
  if (params.opacity === true) propertyIds[propertyIds.length] = "opacity";
  if (propertyIds.length === 0)
    fail(
      "INVALID_VALUE",
      "ProxRig requires at least one reaction (position, scale, rotation, or opacity)."
    );
  drivers = targets.slice(0, driverCount);
  reactTargets = targets.slice(driverCount);
  if (
    typeof $ !== "undefined" &&
    $.global &&
    $.global.AE_SELFTEST &&
    typeof $.global.__PROXRIG_TEST_FAIL__ === "string" &&
    $.global.__PROXRIG_TEST_FAIL__
  )
    PROXRIG_LIBRARY.setFault($.global.__PROXRIG_TEST_FAIL__);
  try {
    created = PROXRIG_LIBRARY.createRigCore(comp, drivers, reactTargets, propertyIds, null);
  } catch (error) {
    if (error && typeof error.description === "string") errMessage = error.description;
    else if (error && typeof error.message === "string") errMessage = error.message;
    else errMessage = "ProxRig create failed.";
    fail(error && error.agentCode ? error.agentCode : "HOST_EXCEPTION", errMessage);
  } finally {
    PROXRIG_LIBRARY.setFault("");
  }
  if (op.name !== null && op.name !== "") created.controller.name = op.name;
  return {
    controlLayer: created.controller,
    changedLayers: created.targets
  };
};
function findContractOwnerAction(id) {
  var list = contract.ownerActions,
    i;
  if (!(list instanceof Array)) return null;
  for (i = 0; i < list.length; i += 1) if (list[i].id === id) return list[i];
  return null;
}
function validateOwnerAction(op, refs, index) {
  var i,
    j,
    action,
    byName = {},
    key,
    param,
    val,
    maxLength,
    found;
  for (i = 0; i < op.targets.length; i += 1)
    if (own(op.targets[i], "ref") && !own(refs, "$" + op.targets[i].ref))
      batchFail("VALIDATION_FAILED", "Layer reference must be created before use.", index);
  if (op.ref !== null) {
    if (own(refs, "$" + op.ref))
      batchFail("VALIDATION_FAILED", "Duplicate created-layer reference.", index);
    refs["$" + op.ref] = true;
  }
  action = findContractOwnerAction(op.action);
  if (!action || !action.covered)
    batchFail("UNSUPPORTED", 'Owner action "' + op.action + '" is not available.', index);
  if (op.targets.length < action.minTargets || op.targets.length > action.maxTargets)
    batchFail(
      "INVALID_VALUE",
      "Owner action " +
        action.id +
        " requires " +
        action.minTargets +
        ".." +
        action.maxTargets +
        " target layers.",
      index
    );
  for (i = 0; i < action.params.length; i += 1)
    byName["$" + action.params[i].name] = action.params[i];
  for (key in op.params)
    if (own(op.params, key) && !own(byName, "$" + key))
      batchFail(
        "INVALID_VALUE",
        'Unknown parameter "' + key + '" for owner action ' + action.id + ".",
        index
      );
  for (i = 0; i < action.params.length; i += 1) {
    param = action.params[i];
    if (!own(op.params, param.name)) continue;
    val = op.params[param.name];
    if (param.type === "boolean") {
      if (typeof val !== "boolean")
        batchFail(
          "INVALID_VALUE",
          "Owner action " + action.id + ' parameter "' + param.name + '" must be a boolean.',
          index
        );
    } else if (param.type === "integer" || param.type === "number") {
      if (typeof val !== "number" || !isFinite(val))
        batchFail(
          "INVALID_VALUE",
          "Owner action " + action.id + ' parameter "' + param.name + '" must be a finite number.',
          index
        );
      if (param.type === "integer" && Math.floor(val) !== val)
        batchFail(
          "INVALID_VALUE",
          "Owner action " + action.id + ' parameter "' + param.name + '" must be an integer.',
          index
        );
      if (typeof param.min === "number" && val < param.min)
        batchFail(
          "INVALID_VALUE",
          "Owner action " +
            action.id +
            ' parameter "' +
            param.name +
            '" must be >= ' +
            param.min +
            ".",
          index
        );
      if (typeof param.max === "number" && val > param.max)
        batchFail(
          "INVALID_VALUE",
          "Owner action " +
            action.id +
            ' parameter "' +
            param.name +
            '" must be <= ' +
            param.max +
            ".",
          index
        );
    } else if (param.type === "enum") {
      found = false;
      if (typeof val === "string" && param.options instanceof Array)
        for (j = 0; j < param.options.length; j += 1)
          if (param.options[j] === val) {
            found = true;
            break;
          }
      if (!found)
        batchFail(
          "INVALID_VALUE",
          "Owner action " + action.id + ' parameter "' + param.name + '" has an invalid option.',
          index
        );
    } else if (param.type === "string") {
      maxLength = typeof param.maxLength === "number" ? param.maxLength : 256;
      if (typeof val !== "string" || val.indexOf("\0") !== -1 || val.length > maxLength)
        batchFail(
          "INVALID_VALUE",
          "Owner action " +
            action.id +
            ' parameter "' +
            param.name +
            '" must be a string <= ' +
            maxLength +
            " chars.",
          index
        );
    } else
      batchFail(
        "INVALID_VALUE",
        "Unsupported parameter type for " + action.id + "." + param.name + ".",
        index
      );
  }
  if (action.id === "autocarousel.create") {
    val = own(op.params, "mode") ? op.params.mode : "3D";
    if (val === "2D" && (own(op.params, "shape") ? op.params.shape : "ellipse") === "sphere")
      batchFail("INVALID_VALUE", "AutoCarousel sphere shape requires 3D mode.", index);
    if (val === "2D" && own(op.params, "autoOrient") && op.params.autoOrient > 2)
      batchFail(
        "INVALID_VALUE",
        "AutoCarousel 2D mode only supports autoOrient 1 (Off) or 2 (Path).",
        index
      );
  } else if (action.id === "proxrig.create") {
    val = own(op.params, "driverCount") ? op.params.driverCount : 1;
    if (val >= op.targets.length)
      batchFail(
        "INVALID_VALUE",
        "ProxRig driverCount must be less than the number of targets (at least one reacting target is required).",
        index
      );
    if (
      (own(op.params, "position") ? op.params.position : false) !== true &&
      (own(op.params, "scale") ? op.params.scale : true) !== true &&
      (own(op.params, "rotation") ? op.params.rotation : false) !== true &&
      (own(op.params, "opacity") ? op.params.opacity : false) !== true
    )
      batchFail(
        "INVALID_VALUE",
        "ProxRig requires at least one reaction (position, scale, rotation, or opacity).",
        index
      );
  }
}
function validateBatch(batch) {
  var refs = {},
    effectRefs = {},
    effectOperations = 0,
    budgets = {},
    created = 0,
    i,
    j,
    op,
    fields,
    names,
    key,
    spec,
    identity,
    easeDimensions,
    count;
  if (
    !exactFields(batch, [
      "schemaVersion",
      "taskId",
      "summary",
      "compId",
      "expectRevision",
      "operations"
    ]) ||
    batch.schemaVersion !== 1 ||
    !batchRef(batch.taskId) ||
    !boundedText(batch.summary, 200) ||
    !(batch.compId === null || integer(batch.compId, 1)) ||
    typeof batch.expectRevision !== "string" ||
    !/^r1-[A-Za-z0-9_-]{1,240}$/.test(batch.expectRevision) ||
    !(batch.operations instanceof Array) ||
    batch.operations.length === 0
  )
    fail("VALIDATION_FAILED", "Invalid batch header or empty operations.");
  if (batch.operations.length > contract.batch.limits.operations)
    fail("LIMIT_EXCEEDED", "Too many batch operations.");
  for (i = 0; i < batch.operations.length; i += 1) {
    op = batch.operations[i];
    if (!record(op) || typeof op.op !== "string" || !own(contract.batch.operations, op.op))
      batchFail("VALIDATION_FAILED", "Unwhitelisted batch operation.", i);
    fields = {};
    for (key in contract.batch.operations[op.op])
      if (own(contract.batch.operations[op.op], key))
        fields[key] = contract.batch.operations[op.op][key];
    if (
      op.op === "createShape" &&
      typeof op.shape === "string" &&
      own(contract.batch.shapeFields, op.shape)
    )
      for (key in contract.batch.shapeFields[op.shape])
        if (own(contract.batch.shapeFields[op.shape], key))
          fields[key] = contract.batch.shapeFields[op.shape][key];
    if ((op.op === "createComp") !== (batch.compId === null))
      batchFail(
        "VALIDATION_FAILED",
        "Project-scoped batches contain only createComp; comp batches cannot create comps.",
        i
      );
    names = ["op"];
    for (key in fields) if (own(fields, key)) names[names.length] = key;
    if (op.op === "createShape" && op.shape === "rect" && own(op, "roundness")) {
      names[names.length] = "roundness";
      if (!batchField(op.roundness, "roundness"))
        batchFail("INVALID_VALUE", "Invalid roundness for createShape.", i);
    }
    if (!exactFields(op, names))
      batchFail("VALIDATION_FAILED", "Missing or unexpected operation field.", i);
    for (key in fields)
      if (own(fields, key) && !batchField(op[key], fields[key])) {
        if (fields[key] === "path")
          batchFail("PROPERTY_NOT_FOUND", "Unsupported property path.", i);
        if (fields[key] === "layerStyleName" && typeof op[key] === "string")
          batchFail("UNSUPPORTED", "Unsupported layer style.", i);
        batchFail("INVALID_VALUE", "Invalid " + key + " for " + op.op + ".", i);
      }
    if (op.op === "setLayerStyle" && !validLayerStyleParams(op.style, op.params))
      batchFail("INVALID_VALUE", "Invalid layer style parameters for " + op.style + ".", i);
    if (
      op.op === "createComp" &&
      op.durationFrames / op.frameRate > contract.batch.createdCompSeconds
    )
      batchFail("LIMIT_EXCEEDED", "Created comps are limited to 120 seconds.", i);
    if (op.op === "precompose")
      for (j = 0; j < op.layers.length; j += 1)
        if (own(op.layers[j], "ref") && !own(refs, "$" + op.layers[j].ref))
          batchFail("VALIDATION_FAILED", "Layer reference must be created before use.", i);
    if (op.op === "ownerAction") {
      validateOwnerAction(op, refs, i);
      created += 1;
      if (created > contract.batch.limits.createdLayers)
        batchFail("LIMIT_EXCEEDED", "Too many layers or comps created by one batch.", i);
      continue;
    }
    if (
      own(contract.batch.layerTypes, op.op) ||
      op.op === "duplicate" ||
      op.op === "createComp" ||
      op.op === "precompose"
    ) {
      if (op.op === "duplicate" && own(op.layer, "ref") && !own(refs, "$" + op.layer.ref))
        batchFail("VALIDATION_FAILED", "Layer reference must be created before use.", i);
      if (own(refs, "$" + op.ref))
        batchFail("VALIDATION_FAILED", "Duplicate created-layer reference.", i);
      refs["$" + op.ref] = true;
      created += 1;
      if (created > contract.batch.limits.createdLayers)
        batchFail("LIMIT_EXCEEDED", "Too many layers or comps created by one batch.", i);
    } else {
      if (op.op === "addMarkers" || op.op === "removeOwnedMarkers") {
        if (
          own(op.target, "layer") &&
          own(op.target.layer, "ref") &&
          !own(refs, "$" + op.target.layer.ref)
        )
          batchFail("VALIDATION_FAILED", "Layer reference must be created before use.", i);
        if (op.op === "addMarkers") {
          names = {};
          for (j = 0; j < op.markers.length; j += 1) {
            if (own(names, "$" + op.markers[j].frame))
              batchFail("INVALID_VALUE", "Two markers in one operation share a frame.", i);
            names["$" + op.markers[j].frame] = true;
          }
        }
        continue;
      }
      if (own(op.layer, "ref") && !own(refs, "$" + op.layer.ref))
        batchFail("VALIDATION_FAILED", "Layer reference must be created before use.", i);
      if (op.op === "setParent") {
        if (op.parent !== null && own(op.parent, "ref") && !own(refs, "$" + op.parent.ref))
          batchFail("VALIDATION_FAILED", "Parent reference must be created before use.", i);
        continue;
      }
      if (op.op === "setTrackMatte") {
        if ((op.matte === null) !== (op.type === null))
          batchFail(
            "INVALID_VALUE",
            "A track matte needs a type; removing one (matte null) takes none.",
            i
          );
        if (op.matte !== null && own(op.matte, "ref") && !own(refs, "$" + op.matte.ref))
          batchFail("VALIDATION_FAILED", "Matte reference must be created before use.", i);
        continue;
      }
      if (listed(contract.batch.effectOperations, op.op)) {
        validateEffectOperation(op, refs, effectRefs, i);
        effectOperations += 1;
        if (effectOperations > contract.batch.limits.effectOperations)
          batchFail("LIMIT_EXCEEDED", "Too many effect operations in one batch.", i);
        continue;
      }
      if (op.op === "offsetKeys" || op.op === "scaleKeyTiming") {
        if (!own(op.layer, "id"))
          batchFail("VALIDATION_FAILED", "Key retiming targets an inspected layer ID.", i);
        continue;
      }
      if (
        op.op === "delete" ||
        op.op === "setText" ||
        op.op === "setTextStyle" ||
        op.op === "rename" ||
        op.op === "setOrder" ||
        op.op === "setTiming" ||
        op.op === "setFill" ||
        op.op === "addFill" ||
        op.op === "setStroke" ||
        op.op === "addStroke" ||
        op.op === "setRoundness" ||
        op.op === "setTrimPaths" ||
        op.op === "addTrimPaths" ||
        op.op === "setBlendMode" ||
        op.op === "setLayerEnabled" ||
        op.op === "setGuideLayer" ||
        op.op === "setLayerStyle" ||
        op.op === "centerAnchor"
      )
        continue;
      spec = writeSpec(op.path);
      if (op.op === "setProperty" && !writeValueMatches(op.value, spec))
        batchFail("INVALID_VALUE", "Value does not match the property dimensions or range.", i);
      if (op.op === "setKeyframes") {
        for (j = 0; j < op.keys.length; j += 1)
          if (!writeValueMatches(op.keys[j].value, spec))
            batchFail(
              "INVALID_VALUE",
              "Key value does not match the property dimensions or range.",
              i
            );
        easeDimensions = spec.temporalDimensions;
        for (j = 0; j < op.keys.length; j += 1)
          if (
            op.keys[j].interpolation === "bezier" &&
            (op.keys[j].incoming.length !== easeDimensions ||
              op.keys[j].outgoing.length !== easeDimensions)
          )
            batchFail("INVALID_VALUE", "Temporal ease dimensions do not match the property.", i);
        identity = "$ref:" + op.layer.ref;
        if (own(op.layer, "id")) identity = "$id:" + op.layer.id;
        identity += "/" + spec.path.join("/");
        count = (budgets[identity] || 0) + op.keys.length;
        budgets[identity] = count;
        if (count > contract.batch.limits.keys)
          batchFail("LIMIT_EXCEEDED", "Too many keys for one property in this batch.", i);
      }
    }
  }
  validateKeyRetimeConflicts(batch.operations);
}
function listed(list, value) {
  var i;
  for (i = 0; i < list.length; i += 1) if (list[i] === value) return true;
  return false;
}
// A retimed layer is exclusive to its key operation within one batch.
function validateKeyRetimeConflicts(operations) {
  var retimed = {},
    seen = {},
    any = false,
    i,
    j,
    op,
    targets,
    key;
  for (i = 0; i < operations.length; i += 1)
    if (listed(contract.batch.keyRetimeOperations, operations[i].op)) {
      retimed["$" + operations[i].layer.id] = true;
      any = true;
    }
  if (!any) return;
  for (i = 0; i < operations.length; i += 1) {
    op = operations[i];
    if (!listed(contract.batch.keyRetimeConflicts, op.op)) continue;
    // Trim-only timing never moves keys, so it may accompany a retime.
    if (op.op === "setTiming" && !own(op.timing, "startFrame")) continue;
    if (op.op === "setFill" && !own(op.fill, "colorKeys")) continue;
    if (op.op === "setStroke" && !own(op.stroke, "colorKeys")) continue;
    if (
      (op.op === "setTrimPaths" || op.op === "addTrimPaths") &&
      !(op["trim"].start instanceof Array) &&
      !(op["trim"].end instanceof Array) &&
      !(op["trim"].offset instanceof Array)
    )
      continue;
    targets = [op.layer];
    if (op.op === "precompose") targets = op.layers;
    for (j = 0; j < targets.length; j += 1) {
      if (!own(targets[j], "id")) continue;
      key = "$" + targets[j].id;
      if (!own(retimed, key)) continue;
      if (!listed(contract.batch.keyRetimeOperations, op.op) || own(seen, key))
        batchFail(
          "VALIDATION_FAILED",
          "A retimed layer cannot be keyed, re-timed, duplicated, deleted, precomposed or retimed again in the same batch.",
          i
        );
      seen[key] = true;
    }
  }
}
function installedFont(name) {
  var groups, g, f, font;
  if (!app.fonts || !app.fonts.allFonts)
    fail("UNSUPPORTED", "Installed font enumeration is unavailable.");
  groups = app.fonts.allFonts;
  for (g = 0; g < groups.length; g += 1)
    for (f = 0; f < groups[g].length; f += 1) {
      font = groups[g][f];
      if (!font.isSubstitute && font.postScriptName === name) return font;
    }
  fail("FONT_MISSING", "The requested PostScript font is not installed.");
}
function targetLayer(comp, target, anyKind) {
  var layer;
  if (typeof project().layerByID !== "function")
    fail("UNSUPPORTED", "Native layer ID lookup is unavailable.");
  layer = project().layerByID(target.id);
  if (!layer || !layer.containingComp || layer.containingComp.id !== comp.id)
    fail("LAYER_NOT_FOUND", "A target layer is missing from the requested comp.");
  if (layer.locked) fail("LAYER_LOCKED", "The target layer is locked.");
  if (
    !anyKind &&
    (layer.threeDLayer || layer instanceof CameraLayer || layer instanceof LightLayer)
  )
    fail("UNSUPPORTED", "Writes support 2D layers only.");
  return layer;
}
// Markers. The ownership parameter is the only thing that identifies the
// agent's own markers; user and other tools' markers never carry it.
function markerValueOwned(value) {
  var parameters;
  try {
    parameters = value.getParameters();
  } catch (readError) {
    return false;
  }
  return (
    !!parameters &&
    parameters[contract.batch.markers.ownerKey] === contract.batch.markers.ownerValue
  );
}
function markerProperty(comp, layer) {
  var property;
  if (layer) property = layer.property("ADBE Marker");
  else property = comp.markerProperty;
  if (!property || typeof property.setValueAtTime !== "function")
    fail("UNSUPPORTED", "Native markers are unavailable on this target.");
  return property;
}
// {total, owned} counts for inspection; read-only.
function markerCounts(property) {
  var total = 0,
    owned = 0,
    i;
  if (property && typeof property.numKeys === "number") {
    total = property.numKeys;
    for (i = 1; i <= total; i += 1) if (markerValueOwned(property.keyValue(i))) owned += 1;
  }
  return { total: total, owned: owned };
}
// Ordered preflight model of one target's markers: [{time, owned}] in comp seconds.
function nativeMarkerModel(property, shift) {
  var list = [],
    i;
  if (property.numKeys > contract.batch.markers.preflightMarkers)
    fail("LIMIT_EXCEEDED", "The target has too many markers for safe preflight.");
  for (i = 1; i <= property.numKeys; i += 1)
    list[list.length] = {
      time: property.keyTime(i) + shift,
      owned: markerValueOwned(property.keyValue(i))
    };
  return list;
}
function copyMarkerModel(model) {
  var copy = [],
    i;
  for (i = 0; i < model.length; i += 1)
    copy[copy.length] = { time: model[i].time, owned: model[i].owned };
  return copy;
}
function markerIndexAt(model, time) {
  var i;
  for (i = 0; i < model.length; i += 1) if (Math.abs(model[i].time - time) < 0.0000001) return i;
  return -1;
}
function dropOwnedMarkers(model) {
  var kept = [],
    i;
  for (i = 0; i < model.length; i += 1) if (!model[i].owned) kept[kept.length] = model[i];
  model.length = 0;
  for (i = 0; i < kept.length; i += 1) model[model.length] = kept[i];
}
function preflightMarkerSupport(op) {
  var probe,
    duration = false,
    label = false,
    i;
  if (typeof MarkerValue !== "function")
    fail("UNSUPPORTED", "Native marker values are unavailable.");
  probe = new MarkerValue("");
  if (typeof probe.getParameters !== "function")
    fail("UNSUPPORTED", "Native marker parameters are unavailable.");
  if (op.op === "removeOwnedMarkers") return;
  if (typeof probe.setParameters !== "function")
    fail("UNSUPPORTED", "Native marker parameters are unavailable.");
  for (i = 0; i < op.markers.length; i += 1) {
    if (op.markers[i].duration > 0) duration = true;
    if (op.markers[i].label > 0) label = true;
  }
  if (duration && typeof probe.duration !== "number")
    fail("UNSUPPORTED", "Native marker durations are unavailable.");
  if (label && typeof probe.label !== "number")
    fail("UNSUPPORTED", "Native marker labels are unavailable.");
}
// Mutates the target's model like the real write would; refuses before any write.
function preflightMarkerOperation(op, comp, model) {
  var frames = Math.round(comp.duration / comp.frameDuration),
    i,
    marker,
    time;
  preflightMarkerSupport(op);
  if (op.op === "removeOwnedMarkers" || op.replaceOwned) dropOwnedMarkers(model);
  if (op.op === "removeOwnedMarkers") return;
  for (i = 0; i < op.markers.length; i += 1) {
    marker = op.markers[i];
    if (marker.frame >= frames)
      fail("INVALID_VALUE", "Marker frame must fall inside the target composition.");
    if (marker.frame + marker.duration > frames)
      fail("INVALID_VALUE", "A marker must end inside the target composition.");
    time = marker.frame * comp.frameDuration;
    if (markerIndexAt(model, time) >= 0)
      fail(
        "INVALID_VALUE",
        "A marker already exists at frame " +
          marker.frame +
          " of the target; replaceOwned removes only the agent's own markers."
      );
    model[model.length] = { time: time, owned: true };
  }
  if (model.length > contract.batch.markers.preflightMarkers)
    fail("LIMIT_EXCEEDED", "The target would hold too many markers.");
}
function applyMarkerOperation(op, layer, comp) {
  var property = markerProperty(comp, layer),
    parameters = {},
    i,
    marker,
    time,
    value,
    index;
  if (op.op === "removeOwnedMarkers" || op.replaceOwned)
    for (i = property.numKeys; i >= 1; i -= 1)
      if (markerValueOwned(property.keyValue(i))) property.removeKey(i);
  if (op.op === "removeOwnedMarkers") return;
  parameters[contract.batch.markers.ownerKey] = contract.batch.markers.ownerValue;
  for (i = 0; i < op.markers.length; i += 1) {
    marker = op.markers[i];
    // Layer property key times are comp time, like every other key written here.
    time = marker.frame * comp.frameDuration;
    value = new MarkerValue(marker.comment);
    if (marker.duration > 0) value.duration = marker.duration * comp.frameDuration;
    if (marker.label > 0) value.label = marker.label;
    value.setParameters(parameters);
    property.setValueAtTime(time, value);
    index = property.nearestKeyIndex(time);
    if (
      Math.abs(property.keyTime(index) - time) >= 0.0000001 ||
      !markerValueOwned(property.keyValue(index))
    )
      fail("HOST_EXCEPTION", "Native marker readback did not match the requested marker.");
  }
}
function targetProperty(layer, path, animated) {
  var property = layer,
    i,
    spec = writeSpec(path),
    value;
  for (i = 0; i < path.length && property; i += 1) property = property.property(path[i]);
  if (!property) fail("PROPERTY_NOT_FOUND", "The target property does not exist.");
  if (property.isSeparationLeader && property.dimensionsSeparated)
    fail("UNSUPPORTED", "Separated Position is unsupported; no property was changed.");
  if (property.expressionEnabled)
    fail("UNSUPPORTED", "Expression-driven properties are not writable.");
  if (typeof property.setValue !== "function")
    fail("PROPERTY_NOT_FOUND", "The target property is not writable.");
  if (animated && !property.canVaryOverTime)
    fail("PROPERTY_NOT_ANIMATABLE", "The target property cannot be animated.");
  value = propertyValue(property.value, spec.dimensions);
  if (spec.dimensions === 1) {
    if (typeof value !== "number" || !isFinite(value))
      fail("INVALID_VALUE", "Native property has an unexpected value type.");
  } else if (!vectorMatches(value, spec.dimensions, -9007199254740991, 9007199254740991))
    fail("INVALID_VALUE", "Native property has an unexpected value type.");
  return property;
}
function targetText(layer) {
  var path = contract.batch.textDocumentPath,
    source;
  if (!(layer instanceof TextLayer)) fail("UNSUPPORTED", "Text edits require a text layer.");
  source = layer.property(path[0]);
  if (source) source = source.property(path[1]);
  if (!source || typeof source.setValue !== "function")
    fail("PROPERTY_NOT_FOUND", "Source Text is unavailable.");
  if (source.expressionEnabled)
    fail("UNSUPPORTED", "Expression-driven Source Text is not writable.");
  if (source.numKeys > 0) fail("INVALID_VALUE", "Static text edits refuse keyed Source Text.");
  if (!source.value || typeof source.value.text !== "string")
    fail("INVALID_VALUE", "Source Text has an unexpected value type.");
  return source;
}
function timeIndex(times, time) {
  var i;
  for (i = 0; i < times.length; i += 1) if (Math.abs(times[i] - time) < 0.0000001) return i;
  return -1;
}
function easeData(nativeValues) {
  var values = [],
    i;
  for (i = 0; i < nativeValues.length; i += 1)
    values[values.length] = { speed: nativeValues[i].speed, influence: nativeValues[i].influence };
  return values;
}
function nativeKeyState(property, index) {
  var incoming = property.keyInInterpolationType(index),
    outgoing = property.keyOutInterpolationType(index),
    bezier =
      incoming === KeyframeInterpolationType.BEZIER ||
      outgoing === KeyframeInterpolationType.BEZIER,
    state;
  if (!bezier && !property.isSpatial) return null;
  state = {
    time: property.keyTime(index),
    interpolation: "linear",
    inInterpolation: "linear",
    outInterpolation: "linear",
    nativeIncoming: incoming,
    nativeOutgoing: outgoing,
    incoming: [],
    outgoing: [],
    automatic: false,
    spatial: property.isSpatial,
    spatialAuto: false,
    spatialContinuous: false,
    spatialIncoming: [],
    spatialOutgoing: []
  };
  if (bezier) {
    state.interpolation = "bezier";
    if (incoming === KeyframeInterpolationType.BEZIER) state.inInterpolation = "bezier";
    if (outgoing === KeyframeInterpolationType.BEZIER) state.outInterpolation = "bezier";
    state.incoming = easeData(property.keyInTemporalEase(index));
    state.outgoing = easeData(property.keyOutTemporalEase(index));
    state.automatic =
      property.keyTemporalAutoBezier(index) || property.keyTemporalContinuous(index);
  }
  if (property.isSpatial) {
    state.spatialAuto = property.keySpatialAutoBezier(index);
    state.spatialContinuous = property.keySpatialContinuous(index);
    state.spatialIncoming = property.keyInSpatialTangent(index).slice(0);
    state.spatialOutgoing = property.keyOutSpatialTangent(index).slice(0);
  }
  return state;
}
function keyWritten(op, comp, time) {
  var i;
  if (op.op === "setKeyframes") {
    for (i = 0; i < op.keys.length; i += 1)
      if (Math.abs(frameTime(comp, op.keys[i].frame) - time) < 0.0000001) return true;
  } else {
    for (i = 0; i < op.frames.length; i += 1)
      if (Math.abs(frameTime(comp, op.frames[i]) - time) < 0.0000001) return true;
  }
  return false;
}
function updateKeyStates(states, op, comp, times) {
  var i,
    j,
    key,
    state,
    replaced = [];
  for (i = states.length - 1; i >= 0; i -= 1)
    if (keyWritten(op, comp, states[i].time)) {
      replaced[replaced.length] = states[i];
      states.splice(i, 1);
    }
  for (i = 0; i < states.length; i += 1) {
    state = states[i];
    if (state.automatic || state.spatialAuto)
      fail(
        "UNSUPPORTED",
        "Explicitly target automatic/continuous temporal or automatic spatial keys; untouched automatic controls cannot be preserved."
      );
    validateTemporalSpeedNeighbors(times, state.time, state);
  }
  if (op.op === "setKeyframes")
    for (i = 0; i < op.keys.length; i += 1) {
      key = op.keys[i];
      state = {
        time: frameTime(comp, key.frame),
        interpolation: key.interpolation,
        inInterpolation: key.inInterpolation,
        outInterpolation: key.outInterpolation,
        incoming: key.incoming,
        outgoing: key.outgoing,
        automatic: false,
        spatialAuto: false
      };
      // Value/temporal writes do not disable spatial automatic controls.
      for (j = 0; j < replaced.length; j += 1)
        if (Math.abs(replaced[j].time - state.time) < 0.0000001 && replaced[j].spatialAuto)
          state.spatialAuto = true;
      if (key.interpolation === "bezier" || state.spatialAuto) states[states.length] = state;
    }
}
function captureUntouchedKeys(property, op, comp) {
  var states = [],
    i,
    state;
  for (i = 1; i <= property.numKeys; i += 1)
    if (!keyWritten(op, comp, property.keyTime(i))) {
      state = nativeKeyState(property, i);
      if (state && (state.automatic || state.spatialAuto))
        fail("UNSUPPORTED", "An unrequested automatic key changed after preflight.");
      if (state) states[states.length] = state;
    }
  return states;
}
function linearSpatialKey(property, index) {
  var tangent = property.keyInSpatialTangent(index),
    i;
  for (i = 0; i < tangent.length; i += 1) tangent[i] = 0;
  property.setSpatialAutoBezierAtKey(index, false);
  property.setSpatialContinuousAtKey(index, false);
  property.setSpatialTangentsAtKey(index, tangent, tangent);
}
function sameNativeNumbers(a, b) {
  var i;
  if (a.length !== b.length) return false;
  for (i = 0; i < a.length; i += 1) if (Math.abs(a[i] - b[i]) > 0.0000001) return false;
  return true;
}
function sameNativeEase(a, b) {
  var i;
  if (a.length !== b.length) return false;
  for (i = 0; i < a.length; i += 1)
    if (
      Math.abs(a[i].speed - b[i].speed) > 0.0000001 ||
      Math.abs(a[i].influence - b[i].influence) > 0.0000001
    )
      return false;
  return true;
}
function restoreUntouchedKeys(property, states) {
  var i, state, current, index;
  for (i = 0; i < states.length; i += 1) {
    state = states[i];
    index = property.nearestKeyIndex(state.time);
    if (Math.abs(property.keyTime(index) - state.time) >= 0.0000001)
      fail("INVALID_VALUE", "An unrequested key disappeared during execution.");
    current = nativeKeyState(property, index);
    if (!current)
      fail("INVALID_VALUE", "An unrequested key's interpolation changed during execution.");
    if (
      state.spatial &&
      (!sameNativeNumbers(state.spatialIncoming, current.spatialIncoming) ||
        !sameNativeNumbers(state.spatialOutgoing, current.spatialOutgoing) ||
        state.spatialAuto !== current.spatialAuto ||
        state.spatialContinuous !== current.spatialContinuous)
    ) {
      property.setSpatialAutoBezierAtKey(index, state.spatialAuto);
      property.setSpatialContinuousAtKey(index, state.spatialContinuous);
      property.setSpatialTangentsAtKey(index, state.spatialIncoming, state.spatialOutgoing);
    }
    if (
      state.interpolation === "bezier" &&
      (!sameNativeEase(state.incoming, current.incoming) ||
        !sameNativeEase(state.outgoing, current.outgoing) ||
        current.automatic)
    ) {
      property.setInterpolationTypeAtKey(
        index,
        KeyframeInterpolationType.BEZIER,
        KeyframeInterpolationType.BEZIER
      );
      property.setTemporalAutoBezierAtKey(index, false);
      property.setTemporalContinuousAtKey(index, false);
      property.setTemporalEaseAtKey(index, nativeEase(state.incoming), nativeEase(state.outgoing));
      property.setInterpolationTypeAtKey(index, state.nativeIncoming, state.nativeOutgoing);
    }
  }
}
function validateTemporalSpeedNeighbors(times, time, key) {
  var i,
    earlier = false,
    later = false;
  if (key.interpolation !== "bezier") return;
  for (i = 0; i < times.length; i += 1) {
    if (times[i] < time - 0.0000001) earlier = true;
    if (times[i] > time + 0.0000001) later = true;
  }
  for (i = 0; i < key.incoming.length; i += 1)
    if (key.inInterpolation === "bezier" && !earlier && key.incoming[i].speed !== 0)
      fail("INVALID_VALUE", "Nonzero incoming speed requires an earlier key at this operation.");
  for (i = 0; i < key.outgoing.length; i += 1)
    if (key.outInterpolation === "bezier" && !later && key.outgoing[i].speed !== 0)
      fail("INVALID_VALUE", "Nonzero outgoing speed requires a later key at this operation.");
}
function frameTime(comp, frame) {
  var time = frame * comp.frameDuration;
  if (!isFinite(time) || time >= comp.duration - 0.0000001)
    fail("INVALID_VALUE", "Key frame must fall inside the target composition.");
  return time;
}
function targetIdentity(target) {
  if (own(target, "id")) return "$id:" + target.id;
  return "$ref:" + target.ref;
}
function ownedLayer(layer) {
  return ownedComment(layer.comment || "");
}
// A precomp layer is only as deletable as its contents: precompose may move user
// layers, and deleting their owned container would remove them from the comp.
function holdsUserLayers(layer, seen) {
  var source = layer ? layer.source : null,
    i,
    inner;
  if (!(source instanceof CompItem)) return false;
  seen = seen || {};
  if (own(seen, "$" + source.id)) return false;
  seen["$" + source.id] = true;
  for (i = 1; i <= source.numLayers; i += 1) {
    inner = source.layer(i);
    if (!ownedLayer(inner) || holdsUserLayers(inner, seen)) return true;
  }
  return false;
}
function nextBatchTiming(previous, patch, comp) {
  var start = previous.startTime,
    incoming,
    outgoing,
    delta,
    reversed = previous.inPoint > previous.outPoint;
  if (reversed && (own(patch, "inFrame") || own(patch, "outFrame")))
    fail("UNSUPPORTED", "Reverse-time trim is unsupported; native start-only offsets are allowed.");
  if (own(patch, "startFrame")) start = patch.startFrame * comp.frameDuration;
  delta = start - previous.startTime;
  incoming = previous.inPoint + delta;
  outgoing = previous.outPoint + delta;
  if (own(patch, "inFrame")) incoming = patch.inFrame * comp.frameDuration;
  if (own(patch, "outFrame")) outgoing = patch.outFrame * comp.frameDuration;
  if (
    !boundedNumber(start, -contract.batch.timingSeconds, contract.batch.timingSeconds) ||
    !boundedNumber(incoming, -contract.batch.timingSeconds, contract.batch.timingSeconds) ||
    !boundedNumber(outgoing, -contract.batch.timingSeconds, contract.batch.timingSeconds) ||
    (reversed ? incoming <= outgoing : incoming >= outgoing)
  )
    fail(
      "INVALID_VALUE",
      "Timing requires a nonempty interval within native +/-10800-second bounds."
    );
  return { startTime: start, inPoint: incoming, outPoint: outgoing, delta: delta };
}
function editBatchTiming(layer, patch, comp) {
  var timing = nextBatchTiming(layer, patch, comp);
  if (own(patch, "startFrame")) layer.startTime = timing.startTime;
  if (own(patch, "inFrame") || own(patch, "outFrame")) {
    // AE swaps an interval when outPoint is set before an earlier inPoint.
    // Widen first, move the leading edge, then set the requested trailing edge.
    if (layer.outPoint <= timing.inPoint) layer.outPoint = timing.outPoint;
    layer.inPoint = timing.inPoint;
    layer.outPoint = timing.outPoint;
  }
  if (
    Math.abs(layer.startTime - timing.startTime) > 0.0000001 ||
    Math.abs(layer.inPoint - timing.inPoint) > 0.0000001 ||
    Math.abs(layer.outPoint - timing.outPoint) > 0.0000001
  )
    fail("HOST_EXCEPTION", "Native timing readback did not match the requested interval.");
}
function copyBatchKeyStates(states) {
  var copied = [],
    i,
    key,
    state;
  for (i = 0; i < states.length; i += 1) {
    state = {};
    for (key in states[i])
      if (own(states[i], key)) {
        state[key] = states[i][key];
        if (state[key] instanceof Array) state[key] = state[key].slice(0);
      }
    copied[copied.length] = state;
  }
  return copied;
}
function paintVectorNode(matchName) {
  var flags = { keyed: false, expressionEnabled: false },
    node = { matchName: matchName, children: null, paint: { color: flags, opacity: flags } };
  if (matchName === contract.batch.shapes.stroke) node.paint.width = flags;
  return node;
}
function trimVectorNode(trim) {
  var sKeyed = trim && trim.start instanceof Array,
    eKeyed = trim && trim.end instanceof Array,
    oKeyed = trim && trim.offset instanceof Array;
  return {
    matchName: contract.batch.shapes.trimPaths,
    children: null,
    paint: {
      start: { keyed: sKeyed, expressionEnabled: false },
      end: { keyed: eKeyed, expressionEnabled: false },
      offset: { keyed: oKeyed, expressionEnabled: false }
    }
  };
}
function createdVectorNodes(op) {
  var shapes = contract.batch.shapes,
    geometry = shapes.rect,
    geomPaint = null;
  if (op.op !== "createShape") return null;
  if (op.shape === "rect") geomPaint = { roundness: { keyed: false, expressionEnabled: false } };
  if (op.shape === "ellipse") geometry = shapes.ellipse;
  if (op.shape === "polygon") geometry = shapes.polygon;
  if (op.shape === "path") geometry = shapes.pathGroup;
  return [
    {
      matchName: shapes.group,
      children: [
        { matchName: geometry, children: null, paint: geomPaint },
        paintVectorNode(shapes.fill)
      ],
      paint: null
    }
  ];
}
function copyVectorNodes(nodes) {
  var copied = [],
    i;
  if (nodes === null) return null;
  for (i = 0; i < nodes.length; i += 1)
    copied[copied.length] = {
      matchName: nodes[i].matchName,
      children: copyVectorNodes(nodes[i].children),
      paint: nodes[i].paint
    };
  return copied;
}
// Bounded native model of a layer's current shape contents for ordered preflight.
function nativeVectorNodes(layer) {
  var shapes = contract.batch.shapes,
    limits = contract.batch.limits,
    count = 0;
  function flags(item, name) {
    var property = item.property(name);
    if (!property) return null;
    return { keyed: property.numKeys > 0, expressionEnabled: !!property.expressionEnabled };
  }
  function read(group, depth) {
    var nodes = [],
      i,
      item,
      node,
      contents;
    for (i = 1; i <= group.numProperties; i += 1) {
      count += 1;
      if (count > limits.vectorItems)
        fail("LIMIT_EXCEEDED", "The shape contents exceed the inspected vector bound.");
      item = group.property(i);
      node = { matchName: item.matchName, children: null, paint: null };
      if (item.matchName === shapes.fill)
        node.paint = {
          color: flags(item, shapes.fillColor),
          opacity: flags(item, shapes.fillOpacity)
        };
      if (item.matchName === shapes.stroke)
        node.paint = {
          color: flags(item, shapes.strokeColor),
          opacity: flags(item, shapes.strokeOpacity),
          width: flags(item, shapes.strokeWidth)
        };
      if (item.matchName === shapes.rect)
        node.paint = { roundness: flags(item, shapes.rectRoundness) };
      if (item.matchName === shapes.trimPaths)
        node.paint = {
          start: flags(item, shapes.trimPathsStart),
          end: flags(item, shapes.trimPathsEnd),
          offset: flags(item, shapes.trimPathsOffset)
        };
      if (item.matchName === shapes.group) {
        contents = item.property(shapes.contents);
        if (!contents) fail("PROPERTY_NOT_FOUND", "A vector group has no contents.");
        if (depth >= limits.vectorDepth && contents.numProperties > 0)
          fail("LIMIT_EXCEEDED", "The shape contents exceed the inspected vector depth.");
        node.children = read(contents, depth + 1);
      }
      nodes[nodes.length] = node;
    }
    return nodes;
  }
  if (!(layer instanceof ShapeLayer))
    fail("UNSUPPORTED", "Fill and stroke edits require a shape layer.");
  return read(layer.property(shapes.root), 1);
}
function vectorGroupNodes(nodes, path) {
  var i, node;
  for (i = 0; i < path.length; i += 1) {
    node = nodes[path[i] - 1];
    if (!node || node.children === null)
      fail("PROPERTY_NOT_FOUND", "The vector group path does not exist.");
    nodes = node.children;
  }
  return nodes;
}
function preflightPaint(nodes, op, comp) {
  var shapes = contract.batch.shapes,
    kind = "fill",
    gradient = shapes.gradientFill,
    style = op.fill,
    group,
    node,
    key,
    paintKey,
    i;
  if (op.op === "setStroke" || op.op === "addStroke") {
    kind = "stroke";
    gradient = shapes.gradientStroke;
    style = op.stroke;
  }
  if (op.op === "addFill" || op.op === "addStroke") {
    group = vectorGroupNodes(nodes, op.group);
    if (op.index > group.length + 1)
      fail("INVALID_VALUE", "The added item's index exceeds the group's item count.");
    group.splice(op.index - 1, 0, paintVectorNode(shapes[kind]));
    return;
  }
  group = vectorGroupNodes(nodes, op.vector.slice(0, op.vector.length - 1));
  node = group[op.vector[op.vector.length - 1] - 1];
  if (!node) fail("PROPERTY_NOT_FOUND", "The vector item does not exist.");
  if (node.matchName === gradient) fail("UNSUPPORTED", "Gradient paint is not writable.");
  if (node.matchName !== shapes[kind])
    fail("INVALID_VALUE", "The addressed vector item is not a solid " + kind + ".");
  for (key in style)
    if (own(style, key)) {
      paintKey = key === "colorKeys" ? "color" : key;
      if (!node.paint[paintKey]) fail("PROPERTY_NOT_FOUND", "The paint property is unavailable.");
      if (node.paint[paintKey].expressionEnabled)
        fail("UNSUPPORTED", "Expression-driven paint properties are not writable.");
      if (key === "colorKeys") {
        for (i = 0; i < style.colorKeys.length; i += 1) frameTime(comp, style.colorKeys[i].frame);
        node.paint[paintKey].keyed = true;
      } else if (node.paint[paintKey].keyed)
        fail("INVALID_VALUE", "Static paint edits refuse keyed paint properties.");
    }
}
function preflightRoundness(nodes, op) {
  var shapes = contract.batch.shapes,
    group = vectorGroupNodes(nodes, op.vector.slice(0, op.vector.length - 1)),
    node = group[op.vector[op.vector.length - 1] - 1];
  if (!node) fail("PROPERTY_NOT_FOUND", "The vector item does not exist.");
  if (node.matchName !== shapes.rect)
    fail("INVALID_VALUE", "The addressed vector item is not a rectangle.");
  if (!node.paint || !node.paint.roundness)
    fail("PROPERTY_NOT_FOUND", "The roundness property is unavailable.");
  if (node.paint.roundness.expressionEnabled)
    fail("UNSUPPORTED", "Expression-driven roundness is not writable.");
  if (node.paint.roundness.keyed)
    fail("INVALID_VALUE", "Static roundness edits refuse keyed roundness.");
}
function preflightTrim(nodes, op, comp) {
  var shapes = contract.batch.shapes,
    trimPatch = op["trim"],
    group,
    node,
    key,
    i;
  for (key in trimPatch)
    if (own(trimPatch, key) && trimPatch[key] instanceof Array)
      for (i = 0; i < trimPatch[key].length; i += 1) frameTime(comp, trimPatch[key][i].frame);
  if (op.op === "addTrimPaths") {
    group = vectorGroupNodes(nodes, op.group);
    if (op.index > group.length + 1)
      fail("INVALID_VALUE", "The added item's index exceeds the group's item count.");
    group.splice(op.index - 1, 0, trimVectorNode(trimPatch));
    return;
  }
  group = vectorGroupNodes(nodes, op.vector.slice(0, op.vector.length - 1));
  node = group[op.vector[op.vector.length - 1] - 1];
  if (!node) fail("PROPERTY_NOT_FOUND", "The vector item does not exist.");
  if (node.matchName !== shapes.trimPaths)
    fail("INVALID_VALUE", "The addressed vector item is not Trim Paths.");
  for (key in trimPatch)
    if (own(trimPatch, key)) {
      if (!node.paint || !node.paint[key])
        fail("PROPERTY_NOT_FOUND", "The trim property is unavailable.");
      if (node.paint[key].expressionEnabled)
        fail("UNSUPPORTED", "Expression-driven trim properties are not writable.");
      if (trimPatch[key] instanceof Array) node.paint[key].keyed = true;
      else if (node.paint[key].keyed)
        fail("INVALID_VALUE", "Static trim edits refuse keyed trim properties.");
    }
}
// In-place key retiming (Stage 4a probe contract). Value types AE scripting
// can read and write back exactly; everything else refuses before mutation.
function retimableValueType(type) {
  return (
    type === PropertyValueType.OneD ||
    type === PropertyValueType.TwoD ||
    type === PropertyValueType.TwoD_SPATIAL ||
    type === PropertyValueType.ThreeD ||
    type === PropertyValueType.ThreeD_SPATIAL ||
    type === PropertyValueType.COLOR ||
    type === PropertyValueType.SHAPE ||
    type === PropertyValueType.TEXT_DOCUMENT
  );
}
// Shape and color properties report isSpatial but refuse spatial key APIs.
function spatialValue(property) {
  return (
    property.isSpatial &&
    (property.propertyValueType === PropertyValueType.TwoD_SPATIAL ||
      property.propertyValueType === PropertyValueType.ThreeD_SPATIAL)
  );
}
function keyedProperties(group, list) {
  var i, property;
  for (i = 1; i <= group.numProperties; i += 1) {
    property = group.property(i);
    if (!property) continue;
    if (property.propertyType === PropertyType.PROPERTY) {
      if (property.matchName !== "ADBE Marker" && property.numKeys > 0)
        list[list.length] = property;
    } else if (property.numProperties > 0) keyedProperties(property, list);
  }
  return list;
}
function retimeMap(op, comp) {
  var frame = comp.frameDuration;
  if (op.op === "offsetKeys")
    return function (time) {
      return time + op.frames * frame;
    };
  return function (time) {
    return Math.round(op.anchorFrame + (time / frame - op.anchorFrame) * op.factor) * frame;
  };
}
function lowInfluence(eases) {
  var i;
  for (i = 0; i < eases.length; i += 1) if (eases[i].influence < 0.1) return true;
  return false;
}
// Native preflight: every keyed property must be rewritable exactly.
function retimeTargets(layer, op, comp) {
  var list,
    map = retimeMap(op, comp),
    total = 0,
    i,
    j,
    property,
    time,
    previous,
    roving,
    automatic;
  if (layer.stretch !== 100) fail("UNSUPPORTED", "Key retiming refuses time-stretched layers.");
  if (typeof KeyframeEase !== "function")
    fail("UNSUPPORTED", "Native temporal easing is unavailable.");
  list = keyedProperties(layer, []);
  if (list.length === 0) fail("INVALID_VALUE", "The layer has no keyframes to retime.");
  for (i = 0; i < list.length; i += 1) {
    property = list[i];
    if (!retimableValueType(property.propertyValueType))
      fail("UNSUPPORTED", "The layer has keys of a type AE scripting cannot rewrite exactly.");
    total += property.numKeys;
    if (total > contract.limits.inspectKeys)
      fail("LIMIT_EXCEEDED", "The layer has too many keys for safe retiming.");
    previous = null;
    for (j = 1; j <= property.numKeys; j += 1) {
      time = map(property.keyTime(j));
      if (!isFinite(time) || Math.abs(time) > contract.batch.timingSeconds)
        fail("INVALID_VALUE", "Retimed keys would leave native +/-10800-second bounds.");
      if (previous !== null && time <= previous + 0.0000001)
        fail("INVALID_VALUE", "Retiming would merge keys of one property onto one frame.");
      previous = time;
      if (property.propertyValueType === PropertyValueType.TEXT_DOCUMENT) continue;
      roving = spatialValue(property) && property.keyRoving(j);
      automatic = property.keyTemporalAutoBezier(j);
      if (
        !roving &&
        !automatic &&
        ((property.keyInInterpolationType(j) === KeyframeInterpolationType.BEZIER &&
          lowInfluence(property.keyInTemporalEase(j))) ||
          (property.keyOutInterpolationType(j) === KeyframeInterpolationType.BEZIER &&
            lowInfluence(property.keyOutTemporalEase(j))))
      )
        fail(
          "UNSUPPORTED",
          "A Bezier key side has influence below 0.1, which AE scripting cannot write back."
        );
    }
  }
  return list;
}
function retimeEase(eases, factor) {
  var copy = [],
    i;
  // Linear/hold sides can read 0; AE accepts 0.1-100 and reads them back unchanged.
  for (i = 0; i < eases.length; i += 1)
    copy[copy.length] = new KeyframeEase(
      eases[i].speed / factor,
      Math.max(eases[i].influence, 0.1)
    );
  return copy;
}
function retimeKeyState(property, index, spatial) {
  var text = property.propertyValueType === PropertyValueType.TEXT_DOCUMENT,
    state = {
      time: property.keyTime(index),
      value: property.keyValue(index),
      inType: property.keyInInterpolationType(index),
      outType: property.keyOutInterpolationType(index),
      text: text,
      selected: property.keySelected(index),
      label: null,
      roving: false
    };
  if (typeof property.keyLabel === "function") state.label = property.keyLabel(index);
  if (!text) {
    state.inEase = property.keyInTemporalEase(index);
    state.outEase = property.keyOutTemporalEase(index);
    state.continuous = property.keyTemporalContinuous(index);
    state.automatic = property.keyTemporalAutoBezier(index);
  }
  if (spatial) {
    state.inTangent = property.keyInSpatialTangent(index);
    state.outTangent = property.keyOutSpatialTangent(index);
    state.spatialContinuous = property.keySpatialContinuous(index);
    state.spatialAuto = property.keySpatialAutoBezier(index);
    state.roving = property.keyRoving(index);
  }
  return state;
}
function keyIndexAt(property, time) {
  var i;
  for (i = 1; i <= property.numKeys; i += 1)
    if (Math.abs(property.keyTime(i) - time) < 0.0000001) return i;
  fail("INVALID_VALUE", "A key changed during retiming.");
}
function retimeProperty(property, map, factor) {
  var spatial = spatialValue(property),
    states = [],
    order = [],
    later = [],
    i,
    state,
    target;
  for (i = 1; i <= property.numKeys; i += 1)
    states[states.length] = retimeKeyState(property, i, spatial);
  // Frozen (non-roving) keys keep their times while neighbors move.
  for (i = 0; i < states.length; i += 1)
    if (states[i].roving) property.setRovingAtKey(i + 1, false);
  // Strictly increasing maps processed outward from fixed points never collide,
  // and the property never loses its last key (Time Remapping stays enabled).
  for (i = 0; i < states.length; i += 1) {
    target = map(states[i].time);
    if (target < states[i].time - 0.0000001) order[order.length] = i;
    else if (target > states[i].time + 0.0000001) later[later.length] = i;
  }
  for (i = later.length - 1; i >= 0; i -= 1) order[order.length] = later[i];
  for (i = 0; i < order.length; i += 1) {
    state = states[order[i]];
    property.setValueAtTime(map(state.time), state.value);
    property.removeKey(keyIndexAt(property, state.time));
  }
  for (i = 0; i < states.length; i += 1) {
    state = states[i];
    // Ease first: writing an ease converts linear/hold sides to Bezier. AE
    // derives the ease of temporal auto-Bezier and roving keys itself.
    if (!state.text && !state.automatic && !state.roving)
      property.setTemporalEaseAtKey(
        i + 1,
        retimeEase(state.inEase, factor),
        retimeEase(state.outEase, factor)
      );
    property.setInterpolationTypeAtKey(i + 1, state.inType, state.outType);
    if (!state.text) {
      property.setTemporalContinuousAtKey(i + 1, state.continuous);
      property.setTemporalAutoBezierAtKey(i + 1, state.automatic);
    }
    if (spatial) {
      property.setSpatialTangentsAtKey(i + 1, state.inTangent, state.outTangent);
      property.setSpatialContinuousAtKey(i + 1, state.spatialContinuous);
      property.setSpatialAutoBezierAtKey(i + 1, state.spatialAuto);
    }
    if (state.label !== null) property.setLabelAtKey(i + 1, state.label);
    property.setSelectedAtKey(i + 1, state.selected);
  }
  for (i = 0; i < states.length; i += 1) if (states[i].roving) property.setRovingAtKey(i + 1, true);
}
function retimeLayerKeys(layer, op, comp) {
  var list = retimeTargets(layer, op, comp),
    map = retimeMap(op, comp),
    factor = 1,
    i;
  if (op.op === "scaleKeyTiming") factor = op.factor;
  for (i = 0; i < list.length; i += 1) retimeProperty(list[i], map, factor);
}
function preflightBatch(batch) {
  var comp = getComp(batch.compId),
    targets = {},
    origins = {},
    originalLayers = {},
    fonts = {},
    createdTypes = {},
    models = {},
    keyStates = {},
    timingModels = {},
    vectorModels = {},
    effectModels = {},
    markerModels = {},
    installed = null,
    graph = {},
    mattes = {},
    deleted = {},
    userContent = {},
    selections = [],
    originalItems = null,
    layerCount = comp.numLayers,
    i,
    j,
    op,
    identity,
    layer,
    parent,
    ancestor,
    property,
    times,
    states,
    state,
    time,
    timing,
    propertyIdentity,
    cloneIdentity,
    index,
    moved,
    key;
  if (stateRevision(comp) !== batch.expectRevision)
    fail("STALE_STATE", "The project or comp changed since inspection. Inspect again.");
  if (
    !boundedNumber(comp.frameDuration, 0.000001, 1000) ||
    !boundedNumber(comp.duration, 0.000001, 10000000)
  )
    fail("INVALID_VALUE", "Invalid native composition timing.");
  for (i = 0; i < comp.selectedLayers.length; i += 1)
    selections[selections.length] = comp.selectedLayers[i].id;
  for (i = 1; i <= comp.numLayers; i += 1) {
    layer = comp.layer(i);
    originalLayers["$" + layer.id] = true;
    graph["$id:" + layer.id] = layer.parent ? "$id:" + layer.parent.id : null;
    // Track matte links: layer -> its matte layer ("$native" when AE names none).
    if (layer.hasTrackMatte)
      mattes["$id:" + layer.id] = layer.trackMatteLayer
        ? "$id:" + layer.trackMatteLayer.id
        : "$native";
  }
  function resolve(target, anyKind) {
    var identity = targetIdentity(target),
      layer = null;
    if (own(deleted, identity))
      fail("LAYER_NOT_FOUND", "A layer was deleted or precomposed earlier in this batch.");
    if (own(target, "id")) {
      layer = targetLayer(comp, target, anyKind);
      targets[identity] = layer;
    } else {
      if (!own(targets, identity)) fail("LAYER_NOT_FOUND", "Unknown created-layer reference.");
      // A clone's native origin supplies unchanged capabilities and uncached
      // property snapshots. Ordered times/controls are independently copied below.
      layer = origins[identity] || null;
    }
    return layer;
  }
  for (i = 0; i < batch.operations.length; i += 1) {
    op = batch.operations[i];
    try {
      if (own(contract.batch.layerTypes, op.op)) {
        if (
          op.op === "createShape" &&
          (typeof comp.layers.addShape !== "function" ||
            (op.shape === "path" && typeof Shape !== "function"))
        )
          fail("UNSUPPORTED", "Native shape creation is unavailable.");
        if (op.op === "createImage") preflightImage(op);
        if (
          op.op === "createNull" ||
          op.op === "createSolid" ||
          op.op === "createAdjustment" ||
          op.op === "createImage"
        ) {
          if (
            !boundedNumber(comp.pixelAspect, 0.01, 100) ||
            !boundedNumber(comp.duration, 0.000001, 10800)
          )
            fail("INVALID_VALUE", "Invalid native null/solid timing or pixel aspect.");
          if (
            (op.op === "createNull" && typeof comp.layers.addNull !== "function") ||
            ((op.op === "createSolid" || op.op === "createAdjustment") &&
              typeof comp.layers.addSolid !== "function")
          )
            fail("UNSUPPORTED", "Native null/solid creation is unavailable.");
          if (!originalItems) {
            if (project().numItems > contract.batch.limits.sourceInventory)
              fail("LIMIT_EXCEEDED", "Project exceeds the safe source-creation inventory limit.");
            originalItems = {};
            originalItems["$" + project().rootFolder.id] = true;
            for (j = 1; j <= project().numItems; j += 1)
              originalItems["$" + project().item(j).id] = true;
          }
        }
        layerCount += 1;
        if (layerCount > contract.limits.inspectLayers)
          fail("LIMIT_EXCEEDED", "Created layers would exceed the comp state-fencing limit.");
        targets["$ref:" + op.ref] = null;
        graph["$ref:" + op.ref] = null;
        createdTypes["$ref:" + op.ref] = op.op;
        vectorModels["$ref:" + op.ref] = createdVectorNodes(op);
        effectModels["$ref:" + op.ref] = [];
        timingModels["$ref:" + op.ref] = {
          startTime: 0,
          inPoint: 0,
          outPoint: comp.duration,
          shift: 0
        };
        if (op.op === "createText") {
          fonts["$" + op.ref] = installedFont(op.style.font);
          if (own(op.style, "justify")) justifyEnum(op.style.justify);
        }
        continue;
      }
      if (op.op === "ownerAction") {
        if (!own(ownerActionHandlers, op.action))
          fail("UNSUPPORTED", 'Owner action "' + op.action + '" has no host handler.');
        for (j = 0; j < op.targets.length; j += 1) resolve(op.targets[j]);
        layerCount += 1;
        if (layerCount > contract.limits.inspectLayers)
          fail("LIMIT_EXCEEDED", "Created layers would exceed the comp state-fencing limit.");
        if (op.ref !== null) {
          targets["$ref:" + op.ref] = null;
          graph["$ref:" + op.ref] = null;
          createdTypes["$ref:" + op.ref] = "ownerAction";
          vectorModels["$ref:" + op.ref] = null;
          effectModels["$ref:" + op.ref] = "incomplete";
          timingModels["$ref:" + op.ref] = {
            startTime: 0,
            inPoint: 0,
            outPoint: comp.duration,
            shift: 0
          };
        }
        continue;
      }
      if (op.op === "precompose") {
        if (typeof comp.layers.precompose !== "function")
          fail("UNSUPPORTED", "Native precompose is unavailable.");
        moved = {};
        for (j = 0; j < op.layers.length; j += 1) {
          layer = resolve(op.layers[j]);
          moved[targetIdentity(op.layers[j])] = true;
          if (
            own(userContent, targetIdentity(op.layers[j])) ||
            (own(op.layers[j], "id") && layer && (!ownedLayer(layer) || holdsUserLayers(layer)))
          )
            userContent["$ref:" + op.ref] = true;
        }
        for (key in mattes)
          if (
            own(mattes, key) &&
            !own(deleted, key) &&
            mattes[key] !== null &&
            (own(moved, key) || own(moved, mattes[key]))
          )
            fail(
              "UNSUPPORTED",
              "Precompose refuses layers with track matte links; remove the matte first."
            );
        // AE rewrites parent links crossing the moved set; require them to move together.
        for (key in graph)
          if (
            own(graph, key) &&
            !own(deleted, key) &&
            graph[key] !== null &&
            own(moved, key) !== own(moved, graph[key])
          )
            fail(
              "UNSUPPORTED",
              "Precompose would break a parent link with the remaining comp; detach it first."
            );
        for (key in moved) if (own(moved, key)) deleted[key] = true;
        layerCount += 1 - op.layers.length;
        targets["$ref:" + op.ref] = null;
        graph["$ref:" + op.ref] = null;
        createdTypes["$ref:" + op.ref] = "precompose";
        vectorModels["$ref:" + op.ref] = null;
        effectModels["$ref:" + op.ref] = [];
        timingModels["$ref:" + op.ref] = {
          startTime: 0,
          inPoint: 0,
          outPoint: comp.duration,
          shift: 0
        };
        continue;
      }
      if (op.op === "addMarkers" || op.op === "removeOwnedMarkers") {
        if (own(op.target, "comp")) {
          identity = "$comp";
          layer = null;
        } else {
          identity = targetIdentity(op.target.layer);
          layer = resolve(op.target.layer, true);
        }
        if (!own(markerModels, identity)) {
          markerModels[identity] = [];
          if (own(op.target, "comp"))
            markerModels[identity] = nativeMarkerModel(markerProperty(comp, null), 0);
          else if (layer) {
            // Marker key times on stretched layers are not modelled: refuse them.
            if (layer.stretch !== 100)
              fail("UNSUPPORTED", "Markers on time-stretched layers are unsupported.");
            property = 0;
            if (own(timingModels, identity)) property = timingModels[identity].shift;
            markerModels[identity] = nativeMarkerModel(markerProperty(comp, layer), property);
          }
        }
        preflightMarkerOperation(op, comp, markerModels[identity]);
        continue;
      }
      identity = targetIdentity(op.layer);
      layer = resolve(op.layer);
      if (op.op === "offsetKeys" || op.op === "scaleKeyTiming") {
        retimeTargets(layer, op, comp);
        continue;
      }
      if (listed(contract.batch.effectOperations, op.op)) {
        if (!own(effectModels, identity)) {
          if (!layer) fail("UNSUPPORTED", "This layer type cannot hold effects.");
          effectModels[identity] = nativeEffectSlots(layer);
          if (own(op.layer, "ref"))
            for (j = 0; j < effectModels[identity].length; j += 1) {
              effectModels[identity][j].token = "-";
              effectModels[identity][j].nativeIndex = 0;
            }
        }
        if (installed === null && op.op === "addEffect") installed = installedEffects();
        preflightEffect(
          op,
          effectModels[identity],
          layer,
          comp,
          { targets: targets },
          deleted,
          installed
        );
        continue;
      }
      if (op.op === "duplicate") {
        if (layer && typeof layer.duplicate !== "function")
          fail("UNSUPPORTED", "Native layer duplication is unavailable.");
        layerCount += 1;
        if (layerCount > contract.limits.inspectLayers)
          fail("LIMIT_EXCEEDED", "Created layers would exceed the comp state-fencing limit.");
        cloneIdentity = "$ref:" + op.ref;
        targets[cloneIdentity] = null;
        origins[cloneIdentity] = layer;
        if (own(userContent, identity) || (own(op.layer, "id") && holdsUserLayers(layer)))
          userContent[cloneIdentity] = true;
        graph[cloneIdentity] = graph[identity];
        if (own(mattes, identity)) mattes[cloneIdentity] = mattes[identity];
        createdTypes[cloneIdentity] = createdTypes[identity];
        if (layer instanceof TextLayer) createdTypes[cloneIdentity] = "createText";
        // Without an ordered model, the clone reads its unchanged native origin.
        if (own(vectorModels, identity))
          vectorModels[cloneIdentity] = copyVectorNodes(vectorModels[identity]);
        if (own(markerModels, identity))
          markerModels[cloneIdentity] = copyMarkerModel(markerModels[identity]);
        // Copied effects are addressable by later addEffect refs only.
        if (own(effectModels, identity)) {
          effectModels[cloneIdentity] = [];
          for (j = 0; j < effectModels[identity].length; j += 1)
            effectModels[cloneIdentity][j] = {
              token: "-",
              matchName: effectModels[identity][j].matchName,
              nativeIndex: 0
            };
        }
        timing = timingModels[identity];
        if (!timing)
          timing = {
            startTime: layer.startTime,
            inPoint: layer.inPoint,
            outPoint: layer.outPoint,
            shift: 0
          };
        timingModels[cloneIdentity] = {
          startTime: timing.startTime,
          inPoint: timing.inPoint,
          outPoint: timing.outPoint,
          shift: timing.shift
        };
        for (propertyIdentity in models)
          if (own(models, propertyIdentity) && propertyIdentity.indexOf(identity + "/") === 0) {
            key = cloneIdentity + propertyIdentity.substr(identity.length);
            models[key] = models[propertyIdentity].slice(0);
            keyStates[key] = copyBatchKeyStates(keyStates[propertyIdentity]);
          }
        continue;
      }
      if (op.op === "setParent") {
        if (op.keep === "values" && layer && typeof layer.setParentWithJump !== "function")
          fail("UNSUPPORTED", "Native local-preserving parenting is unavailable.");
        parent = null;
        if (op.parent !== null) {
          resolve(op.parent);
          parent = targetIdentity(op.parent);
        }
        ancestor = parent;
        for (j = 0; ancestor !== null; j += 1) {
          if (ancestor === identity || j > contract.limits.inspectLayers)
            fail("INVALID_VALUE", "Parenting would create a cycle.");
          if (!own(graph, ancestor))
            fail("LAYER_NOT_FOUND", "Parent hierarchy is missing from the comp.");
          ancestor = graph[ancestor];
        }
        graph[identity] = parent;
        continue;
      }
      if (op.op === "centerAnchor") {
        if (op.frame * comp.frameDuration >= comp.duration - 0.0000001)
          fail("INVALID_VALUE", "centerAnchor frame must be inside the comp duration.");
        preflightCenterAnchor(layer, identity, models);
        continue;
      }
      if (op.op === "delete") {
        if (own(op.layer, "id") && layer && !ownedLayer(layer))
          fail("UNSUPPORTED", "Delete requires a complete current-version ownership marker.");
        if (own(userContent, identity) || (own(op.layer, "id") && holdsUserLayers(layer)))
          fail("UNSUPPORTED", "Delete refuses a precomp layer whose comp holds user layers.");
        if (layer && typeof layer.remove !== "function")
          fail("UNSUPPORTED", "Layer deletion is unavailable.");
        for (key in graph)
          if (own(graph, key) && !own(deleted, key) && graph[key] === identity)
            fail(
              "INVALID_VALUE",
              "Explicitly detach or delete children before deleting their parent."
            );
        for (key in mattes)
          if (own(mattes, key) && !own(deleted, key) && mattes[key] === identity)
            fail(
              "INVALID_VALUE",
              "Remove the track matte from layers using this one before deleting it."
            );
        deleted[identity] = true;
        layerCount -= 1;
        continue;
      }
      if (op.op === "setTiming") {
        if (!own(timingModels, identity))
          timingModels[identity] = {
            startTime: layer.startTime,
            inPoint: layer.inPoint,
            outPoint: layer.outPoint,
            shift: 0
          };
        timing = nextBatchTiming(timingModels[identity], op.timing, comp);
        timing.shift = timingModels[identity].shift + timing.delta;
        timingModels[identity] = timing;
        // Native start changes move layer markers along with the keys.
        if (own(markerModels, identity))
          for (j = 0; j < markerModels[identity].length; j += 1)
            markerModels[identity][j].time += timing.delta;
        for (propertyIdentity in models)
          if (own(models, propertyIdentity) && propertyIdentity.indexOf(identity + "/") === 0) {
            for (j = 0; j < models[propertyIdentity].length; j += 1)
              models[propertyIdentity][j] += timing.delta;
            for (j = 0; j < keyStates[propertyIdentity].length; j += 1)
              keyStates[propertyIdentity][j].time += timing.delta;
          }
        continue;
      }
      if (op.op === "rename" || op.op === "setLayerEnabled" || op.op === "setGuideLayer") continue;
      if (op.op === "setLayerStyle") {
        preflightLayerStyle(layer, op);
        continue;
      }
      if (op.op === "setBlendMode") {
        if (
          typeof BlendingMode === "undefined" ||
          typeof BlendingMode[contract.batch.blendModes[op.mode]] === "undefined" ||
          (layer && typeof layer.blendingMode === "undefined")
        )
          fail("UNSUPPORTED", "This After Effects build lacks the requested blending mode.");
        continue;
      }
      if (op.op === "setTrackMatte") {
        if (
          typeof TrackMatteType === "undefined" ||
          (layer &&
            (typeof layer.setTrackMatte !== "function" ||
              typeof layer.removeTrackMatte !== "function"))
        )
          fail("UNSUPPORTED", "Native track matte links are unavailable.");
        parent = null;
        if (op.matte !== null) {
          if (typeof TrackMatteType[contract.batch.matteTypes[op.type]] === "undefined")
            fail("UNSUPPORTED", "This After Effects build lacks the requested matte type.");
          resolve(op.matte);
          parent = targetIdentity(op.matte);
          ancestor = parent;
          for (j = 0; ancestor !== null; j += 1) {
            if (ancestor === identity || j > contract.limits.inspectLayers)
              fail("INVALID_VALUE", "Track mattes would form a cycle.");
            ancestor = own(mattes, ancestor) ? mattes[ancestor] : null;
          }
        }
        mattes[identity] = parent;
        continue;
      }
      if (
        op.op === "setFill" ||
        op.op === "addFill" ||
        op.op === "setStroke" ||
        op.op === "addStroke" ||
        op.op === "setRoundness" ||
        op.op === "setTrimPaths" ||
        op.op === "addTrimPaths"
      ) {
        if (!own(vectorModels, identity)) {
          if (!layer) fail("UNSUPPORTED", "Vector edits require a shape layer.");
          vectorModels[identity] = nativeVectorNodes(layer);
        }
        if (vectorModels[identity] === null)
          fail("UNSUPPORTED", "Vector edits require a shape layer.");
        if (op.op === "setRoundness") preflightRoundness(vectorModels[identity], op);
        else if (op.op === "setTrimPaths" || op.op === "addTrimPaths")
          preflightTrim(vectorModels[identity], op, comp);
        else preflightPaint(vectorModels[identity], op, comp);
        continue;
      }
      if (op.op === "setOrder") {
        if (op.index > layerCount)
          fail("INVALID_VALUE", "Order index exceeds the live layer count at this operation.");
        if (
          layer &&
          (typeof layer.moveBefore !== "function" || typeof layer.moveAfter !== "function")
        )
          fail("UNSUPPORTED", "Native layer reordering is unavailable.");
        continue;
      }
      if (op.op === "setText" || op.op === "setTextStyle") {
        if (layer) targetText(layer);
        else if (createdTypes[identity] !== "createText")
          fail("UNSUPPORTED", "Text edits require a text layer.");
        if (op.op === "setTextStyle") {
          if (own(op.style, "font")) fonts["$op:" + i] = installedFont(op.style.font);
          if (own(op.style, "justify")) justifyEnum(op.style.justify);
        }
        continue;
      }
      property = null;
      if (layer) property = targetProperty(layer, op.path, op.op !== "setProperty");
      timing = timingModels[identity];
      identity += "/" + op.path.join("/");
      if (!own(models, identity)) {
        times = [];
        states = [];
        if (property) {
          if (property.numKeys > contract.limits.inspectKeys)
            fail("LIMIT_EXCEEDED", "Property has too many keys for safe preflight.");
          for (j = 1; j <= property.numKeys; j += 1) {
            if (property.isSpatial && property.keyRoving(j))
              fail("UNSUPPORTED", "Roving keys are unsupported.");
            time = 0;
            if (timing) time = timing.shift;
            times[times.length] = property.keyTime(j) + time;
            state = nativeKeyState(property, j);
            if (state) {
              state.time += time;
              states[states.length] = state;
            }
          }
        }
        models[identity] = times;
        keyStates[identity] = states;
      }
      times = models[identity];
      if (op.op === "setProperty" && times.length > 0)
        fail("INVALID_VALUE", "Explicitly remove existing keys before assigning a static value.");
      if (op.op === "setKeyframes") {
        for (j = 0; j < op.keys.length; j += 1) {
          if (
            op.keys[j].interpolation === "bezier" &&
            (typeof KeyframeEase !== "function" ||
              (property &&
                (typeof property.setTemporalEaseAtKey !== "function" ||
                  typeof property.setTemporalAutoBezierAtKey !== "function" ||
                  typeof property.setTemporalContinuousAtKey !== "function")))
          )
            fail("UNSUPPORTED", "Native temporal easing is unavailable.");
          time = frameTime(comp, op.keys[j].frame);
          if (timeIndex(times, time) < 0) times[times.length] = time;
          if (times.length > contract.limits.inspectKeys)
            fail("LIMIT_EXCEEDED", "Resulting property exceeds the key inspection limit.");
        }
        for (j = 0; j < op.keys.length; j += 1)
          validateTemporalSpeedNeighbors(times, frameTime(comp, op.keys[j].frame), op.keys[j]);
      }
      if (op.op === "removeKeyframes")
        for (j = 0; j < op.frames.length; j += 1) {
          time = frameTime(comp, op.frames[j]);
          index = timeIndex(times, time);
          if (index < 0) fail("INVALID_VALUE", "No key exists at a requested removal frame.");
          times.splice(index, 1);
        }
      if (op.op === "setKeyframes" || op.op === "removeKeyframes")
        updateKeyStates(keyStates[identity], op, comp, times);
    } catch (error) {
      error.operationIndex = i;
      throw error;
    }
  }
  // Keep every original selection ID until execution finishes. A scheduled
  // delete may never run after a partial failure; filter actual survivors then.
  return {
    comp: comp,
    targets: targets,
    originalLayers: originalLayers,
    fonts: fonts,
    selections: selections,
    originalItems: originalItems
  };
}
function preflightProject(batch) {
  if (projectRevision() !== batch.expectRevision)
    fail("STALE_STATE", "The project changed since inspection. Inspect again.");
  if (typeof project().items.addComp !== "function")
    batchFail("UNSUPPORTED", "Native comp creation is unavailable.", 0);
  return { comp: null, targets: {}, originalLayers: {}, fonts: {}, selections: [] };
}
function createBatchComp(op, batch, compRefs, itemIds) {
  var comp = project().items.addComp(
    op.name,
    op.size[0],
    op.size[1],
    op.pixelAspect,
    op.durationFrames / op.frameRate,
    op.frameRate
  );
  if (!(comp instanceof CompItem) || !integer(comp.id, 1))
    fail("HOST_EXCEPTION", "Native comp creation did not return a comp.");
  // Record the identity before metadata/configuration writes can fail.
  compRefs[op.ref] = comp.id;
  uniqueId(itemIds, comp.id);
  markCreated(comp, batch.taskId);
  comp.bgColor = op.background;
  if (
    comp.width !== op.size[0] ||
    comp.height !== op.size[1] ||
    Math.abs(comp.pixelAspect - op.pixelAspect) > 0.0001 ||
    Math.abs(comp.frameRate - op.frameRate) > 0.001 ||
    Math.abs(comp.duration / comp.frameDuration - op.durationFrames) > 0.001
  )
    fail("HOST_EXCEPTION", "Native comp settings did not match the requested comp.");
}
function precomposeBatchLayers(op, batch, context, result, refs, compRefs, movedIds, itemIds) {
  var comp = context.comp,
    layers = [],
    oldIds = [],
    indices = [],
    nested,
    container = null,
    layer,
    i,
    j;
  for (i = 0; i < op.layers.length; i += 1) {
    layer = context.targets[targetIdentity(op.layers[i])];
    for (j = layers.length; j > 0 && layers[j - 1].index > layer.index; j -= 1)
      layers[j] = layers[j - 1];
    layers[j] = layer;
  }
  for (i = 0; i < layers.length; i += 1) {
    oldIds[oldIds.length] = layers[i].id;
    indices[indices.length] = layers[i].index;
    uniqueId(result.changedLayerIds, layers[i].id);
  }
  nested = comp.layers.precompose(indices, op.name, true);
  if (!(nested instanceof CompItem) || nested.id === comp.id)
    fail("HOST_EXCEPTION", "Native precompose did not return a new comp.");
  compRefs[op.ref] = nested.id;
  uniqueId(itemIds, nested.id);
  for (i = 1; i <= comp.numLayers; i += 1)
    if (comp.layer(i).source && comp.layer(i).source.id === nested.id) {
      if (container) fail("HOST_EXCEPTION", "Native precompose left an ambiguous comp layer.");
      container = comp.layer(i);
    }
  if (!container || own(context.originalLayers, "$" + container.id))
    fail("HOST_EXCEPTION", "Native precompose did not create one new comp layer.");
  uniqueId(result.createdLayerIds, container.id);
  uniqueId(result.changedLayerIds, container.id);
  refs[op.ref] = container.id;
  context.targets["$ref:" + op.ref] = container;
  // Moved layers keep their stack order inside the new comp, with new IDs.
  if (nested.numLayers !== layers.length)
    fail("HOST_EXCEPTION", "Native precompose moved an unexpected layer count.");
  for (i = 0; i < oldIds.length; i += 1) movedIds[String(oldIds[i])] = nested.layer(i + 1).id;
  for (i = 0; i < oldIds.length; i += 1)
    if (project().layerByID(oldIds[i]))
      fail("HOST_EXCEPTION", "A precomposed layer kept its former native ID.");
  // AE copies the original comp's comment into the precomposed comp.
  replaceOwnership(nested, batch.taskId);
  markCreated(container, batch.taskId);
}
function uniqueId(ids, value) {
  var i;
  for (i = 0; i < ids.length; i += 1) if (ids[i] === value) return;
  ids[ids.length] = value;
}
function markCreated(layer, taskId) {
  var comment = layer.comment || "";
  if (comment.length > 0) comment += "\n";
  layer.comment = comment + "AEMotionAgent:v1 task=" + taskId;
}
// Copies (duplicates, precomposed comps) inherit native comments. Keep every
// other line but replace complete current-version ownership lines with ours.
function replaceOwnership(target, taskId) {
  var lines = (target.comment || "").split("\n"),
    kept = [],
    i;
  for (i = 0; i < lines.length; i += 1)
    if (!/^AEMotionAgent:v1 task=[A-Za-z0-9_-]+( tpl=[A-Za-z0-9_-]+)?\r?$/.test(lines[i]))
      kept[kept.length] = lines[i];
  target.comment = kept.join("\n");
  markCreated(target, taskId);
}
function duplicateBatchLayer(source, op, batch, context, result, refs) {
  var layer, i;
  if (typeof source.duplicate !== "function")
    fail("UNSUPPORTED", "Native layer duplication is unavailable.");
  layer = source.duplicate();
  if (
    !layer ||
    !integer(layer.id, 1) ||
    !layer.containingComp ||
    layer.containingComp.id !== context.comp.id ||
    layer.id === source.id ||
    own(context.originalLayers, "$" + layer.id)
  )
    fail("HOST_EXCEPTION", "Native duplication did not return a new layer in the target comp.");
  for (i = 0; i < result.createdLayerIds.length; i += 1)
    if (result.createdLayerIds[i] === layer.id)
      fail("HOST_EXCEPTION", "Native duplication reused an earlier created layer ID.");
  // Preserve actual identity even if the following metadata writes fail.
  uniqueId(result.createdLayerIds, layer.id);
  uniqueId(result.changedLayerIds, layer.id);
  refs[op.ref] = layer.id;
  context.targets["$ref:" + op.ref] = layer;
  replaceOwnership(layer, batch.taskId);
  layer.name = op.name;
  return layer;
}
function recordBatchSource(layer, op, taskId, context, sourceRefs, itemIds, folderIds) {
  var source = layer.source,
    folder,
    newFolder = false,
    i;
  if (
    !(source instanceof FootageItem) ||
    !(source.mainSource instanceof SolidSource) ||
    own(context.originalItems, "$" + source.id)
  )
    fail("HOST_EXCEPTION", "Native creation did not return new solid-source footage.");
  // Record every native identity before comment/configuration writes can fail.
  sourceRefs[op.ref] = source.id;
  uniqueId(itemIds, source.id);
  folder = source.parentFolder;
  if (folder instanceof FolderItem && !own(context.originalItems, "$" + folder.id)) {
    newFolder = true;
    for (i = 0; i < folderIds.length; i += 1) if (folderIds[i] === folder.id) newFolder = false;
    uniqueId(itemIds, folder.id);
    uniqueId(folderIds, folder.id);
  }
  markCreated(source, taskId);
  if (newFolder) markCreated(folder, taskId);
}
function justifyEnum(name) {
  if (typeof ParagraphJustification === "undefined")
    fail("UNSUPPORTED", "Text justification is unavailable in this AE build.");
  if (name === "left") return ParagraphJustification.LEFT_JUSTIFY;
  if (name === "center") return ParagraphJustification.CENTER_JUSTIFY;
  if (name === "right") return ParagraphJustification.RIGHT_JUSTIFY;
  fail("INVALID_VALUE", "Unsupported text justification.");
}
function configureBatchLayer(layer, op, font) {
  var source,
    doc,
    root,
    groupIndex,
    contents,
    geometry,
    sizeName,
    path,
    shapes = contract.batch.shapes;
  layer.name = op.name;
  if (op.op === "createText") {
    source = layer.property("ADBE Text Properties").property("ADBE Text Document");
    doc = source.value;
    doc.fontObject = font;
    doc.fontSize = op.style.size;
    doc.applyFill = true;
    doc.fillColor = op.style.fill;
    doc.applyStroke = false;
    if (own(op.style, "tracking")) doc.tracking = op.style.tracking;
    if (own(op.style, "justify")) doc.justification = justifyEnum(op.style.justify);
    source.setValue(doc);
  } else if (op.op === "createShape") {
    root = layer.property(shapes.root);
    groupIndex = root.addProperty(shapes.group).propertyIndex;
    contents = root.property(groupIndex).property(shapes.contents);
    if (op.shape === "path") {
      path = contents.addProperty(shapes.pathGroup).property(shapes.pathValue);
      geometry = new Shape();
      geometry.vertices = op.geometry.vertices;
      geometry.inTangents = op.geometry.inTangents;
      geometry.outTangents = op.geometry.outTangents;
      geometry.closed = op.geometry.closed;
      path.setValue(geometry);
    } else if (op.shape === "polygon") {
      path = contents.addProperty(shapes.polygon);
      path.property(shapes.polygonType).setValue(2);
      path.property(shapes.polygonPoints).setValue(op.points);
      path.property(shapes.polygonRadius).setValue(op.radius);
      path.property(shapes.polygonPosition).setValue([0, 0]);
      path.property(shapes.polygonRotation).setValue(0);
      path.property(shapes.polygonRoundness).setValue(0);
    } else {
      geometry = shapes.rect;
      sizeName = shapes.rectSize;
      if (op.shape === "ellipse") {
        geometry = shapes.ellipse;
        sizeName = shapes.ellipseSize;
      }
      path = contents.addProperty(geometry);
      path.property(sizeName).setValue(op.size);
      if (op.shape === "rect" && own(op, "roundness"))
        path.property(shapes.rectRoundness).setValue(op.roundness);
    }
    // Adding to an indexed group invalidates held wrappers: reacquire every time.
    contents = root.property(groupIndex).property(shapes.contents);
    contents.addProperty(shapes.fill).property(shapes.fillColor).setValue(op.fill);
  }
  if (op.op === "createImage" && op.fit[0] > 0)
    layer
      .property("ADBE Transform Group")
      .property("ADBE Scale")
      .setValue([
        Math.min(op.fit[0] / layer.source.width, op.fit[1] / layer.source.height) * 100,
        Math.min(op.fit[0] / layer.source.width, op.fit[1] / layer.source.height) * 100
      ]);
  if (
    op.op === "createNull" ||
    op.op === "createSolid" ||
    op.op === "createAdjustment" ||
    op.op === "createImage"
  ) {
    layer.startTime = 0;
    layer.inPoint = 0;
    layer.outPoint = layer.containingComp.duration;
  }
  // addSolid centers the comp-size adjustment solid; it has no plan position.
  if (op.op === "createAdjustment") layer.adjustmentLayer = true;
  else layer.property("ADBE Transform Group").property("ADBE Position").setValue(op.position);
}
function editBatchText(layer, op, font) {
  var source = targetText(layer),
    doc = source.value,
    name = layer.name;
  if (op.op === "setText") doc.text = op.text;
  else {
    if (own(op.style, "font")) doc.fontObject = font;
    if (own(op.style, "size")) doc.fontSize = op.style.size;
    if (own(op.style, "fill")) {
      doc.applyFill = true;
      doc.fillColor = op.style.fill;
    }
    if (own(op.style, "tracking")) doc.tracking = op.style.tracking;
    if (own(op.style, "justify")) doc.justification = justifyEnum(op.style.justify);
  }
  source.setValue(doc);
  // AE may rename implicitly named text when content changes. Text edits do
  // not grant rename permission; preserve the visible name in the same group.
  if (layer.name !== name) layer.name = name;
}
function vectorContents(layer, path) {
  var shapes = contract.batch.shapes,
    group = layer.property(shapes.root),
    item,
    i;
  for (i = 0; i < path.length; i += 1) {
    if (!group || path[i] > group.numProperties)
      fail("PROPERTY_NOT_FOUND", "A vector group changed after preflight.");
    item = group.property(path[i]);
    if (item.matchName !== shapes.group)
      fail("PROPERTY_NOT_FOUND", "A vector group changed after preflight.");
    group = item.property(shapes.contents);
  }
  if (!group) fail("PROPERTY_NOT_FOUND", "A vector group changed after preflight.");
  return group;
}
function vectorItem(layer, path, matchName) {
  var group = vectorContents(layer, path.slice(0, path.length - 1)),
    index = path[path.length - 1],
    item;
  if (index > group.numProperties)
    fail("PROPERTY_NOT_FOUND", "A vector item changed after preflight.");
  item = group.property(index);
  if (item.matchName !== matchName) fail("INVALID_VALUE", "A vector item changed after preflight.");
  return item;
}
function writeNamedKeys(property, keys, comp) {
  var i, time, keyIndex;
  clearEffectKeys(property);
  for (i = 0; i < keys.length; i += 1)
    property.setValueAtTime(frameTime(comp, keys[i].frame), keys[i].value);
  for (i = 0; i < keys.length; i += 1) {
    time = frameTime(comp, keys[i].frame);
    keyIndex = property.nearestKeyIndex(time);
    easeEffectKey(property, keyIndex, keys[i].ease);
  }
}
function editBatchPaint(layer, op, comp) {
  var shapes = contract.batch.shapes,
    name = shapes.fill,
    style = op.fill,
    color = shapes.fillColor,
    opacity = shapes.fillOpacity,
    path = op.vector,
    group,
    count;
  if (op.op === "setStroke" || op.op === "addStroke") {
    name = shapes.stroke;
    style = op.stroke;
    color = shapes.strokeColor;
    opacity = shapes.strokeOpacity;
  }
  if (op.op === "addFill" || op.op === "addStroke") {
    group = vectorContents(layer, op.group);
    if (typeof group.canAddProperty !== "function" || !group.canAddProperty(name))
      fail("UNSUPPORTED", "The target vector group cannot hold this paint item.");
    count = group.numProperties;
    group.addProperty(name);
    // Additions/moves invalidate held indexed wrappers: reacquire every time.
    group = vectorContents(layer, op.group);
    if (group.numProperties !== count + 1 || group.property(count + 1).matchName !== name)
      fail("HOST_EXCEPTION", "Native paint addition did not append exactly one item.");
    if (op.index !== count + 1) group.property(count + 1).moveTo(op.index);
    path = op.group.concat([op.index]);
  }
  // Static writes: only requested fields; AE keeps the unrequested alpha/modes.
  if (own(style, "color")) vectorItem(layer, path, name).property(color).setValue(style.color);
  if (own(style, "colorKeys"))
    writeNamedKeys(vectorItem(layer, path, name).property(color), style.colorKeys, comp);
  if (own(style, "opacity"))
    vectorItem(layer, path, name).property(opacity).setValue(style.opacity);
  if (own(style, "width"))
    vectorItem(layer, path, name).property(shapes.strokeWidth).setValue(style.width);
}
function editBatchRoundness(layer, op) {
  var shapes = contract.batch.shapes;
  vectorItem(layer, op.vector, shapes.rect).property(shapes.rectRoundness).setValue(op.roundness);
}
function editBatchTrim(layer, op, comp) {
  var shapes = contract.batch.shapes,
    trimPatch = op["trim"],
    path = op.vector,
    group,
    count,
    item,
    writeField = function (propName, val) {
      var prop = item.property(propName);
      if (val instanceof Array) writeNamedKeys(prop, val, comp);
      else prop.setValue(val);
    };
  if (op.op === "addTrimPaths") {
    group = vectorContents(layer, op.group);
    if (typeof group.canAddProperty !== "function" || !group.canAddProperty(shapes.trimPaths))
      fail("UNSUPPORTED", "The target vector group cannot hold Trim Paths.");
    count = group.numProperties;
    group.addProperty(shapes.trimPaths);
    group = vectorContents(layer, op.group);
    if (
      group.numProperties !== count + 1 ||
      group.property(count + 1).matchName !== shapes.trimPaths
    )
      fail("HOST_EXCEPTION", "Native Trim Paths addition did not append exactly one item.");
    if (op.index !== count + 1) group.property(count + 1).moveTo(op.index);
    path = op.group.concat([op.index]);
  }
  item = vectorItem(layer, path, shapes.trimPaths);
  if (own(trimPatch, "start")) writeField(shapes.trimPathsStart, trimPatch.start);
  if (own(trimPatch, "end")) writeField(shapes.trimPathsEnd, trimPatch.end);
  if (own(trimPatch, "offset")) writeField(shapes.trimPathsOffset, trimPatch.offset);
}
function preflightLayerStyle(layer, op) {
  var ls = contract.batch.layerStyles,
    spec = ls.writable[op.style],
    inspectSpec = ls.inspect[op.style],
    stylesGroup,
    styleGroup,
    present = false,
    paramKey,
    propSpec,
    prop;
  if (layer) {
    try {
      stylesGroup = layer.property(ls.group);
    } catch (groupErr) {
      stylesGroup = null;
    }
    if (!stylesGroup) fail("UNSUPPORTED", "This layer cannot hold layer styles.");
    try {
      styleGroup = stylesGroup.property(spec.matchName);
    } catch (styleErr) {
      styleGroup = null;
    }
    present = !!(styleGroup && styleGroup.canSetEnabled);
  }
  if (!present && op.params.enabled !== false) {
    if (typeof app.executeCommand !== "function" || !app.activeViewer)
      fail("UNSUPPORTED", "Adding a layer style needs After Effects' comp viewer.");
  }
  if (present) {
    for (paramKey in op.params) {
      if (!own(op.params, paramKey) || paramKey === "enabled") continue;
      propSpec = inspectSpec.props[paramKey];
      if (!propSpec) continue;
      prop = styleGroup.property(propSpec.matchName);
      if (!prop) fail("PROPERTY_NOT_FOUND", "Layer style property is unavailable: " + paramKey);
      if (prop.expressionEnabled)
        fail("UNSUPPORTED", "Expression-driven layer style property is not writable: " + paramKey);
      if (prop.numKeys > 0)
        fail("INVALID_VALUE", "Static layer style edit refuses keyed property: " + paramKey);
    }
  }
}
function applyLayerStyle(comp, layer, op) {
  var ls = contract.batch.layerStyles,
    spec = ls.writable[op.style],
    inspectSpec = ls.inspect[op.style],
    stylesGroup = layer.property(ls.group),
    styleGroup,
    present,
    previous,
    selected,
    k,
    paramKey,
    propSpec,
    prop,
    val;
  if (!stylesGroup) fail("UNSUPPORTED", "This layer cannot hold layer styles.");
  styleGroup = stylesGroup.property(spec.matchName);
  present = !!(styleGroup && styleGroup.canSetEnabled);
  if (!present) {
    if (op.params.enabled === false) return;
    // The command acts on the selected layers of the comp in the active
    // viewer; a comp created in the same script needs setActive() as well.
    previous = project().activeItem;
    comp.openInViewer();
    if (app.activeViewer) app.activeViewer.setActive();
    selected = comp.selectedLayers;
    for (k = 0; k < selected.length; k += 1) selected[k].selected = false;
    layer.selected = true;
    app.executeCommand(spec.command);
    if (previous instanceof CompItem && previous !== comp) previous.openInViewer();
    stylesGroup = layer.property(ls.group);
    styleGroup = stylesGroup ? stylesGroup.property(spec.matchName) : null;
    if (!styleGroup || !styleGroup.canSetEnabled)
      fail("UNSUPPORTED", "After Effects did not add the requested layer style.");
  }
  for (paramKey in op.params) {
    if (!own(op.params, paramKey) || paramKey === "enabled") continue;
    propSpec = inspectSpec.props[paramKey];
    if (!propSpec) continue;
    prop = styleGroup.property(propSpec.matchName);
    if (!prop) fail("PROPERTY_NOT_FOUND", "Layer style property is unavailable: " + paramKey);
    val = op.params[paramKey];
    if (propSpec.type === "strokePosition") val = ls.strokePositions[val];
    prop.setValue(val);
  }
  styleGroup.enabled = op.params.enabled !== false;
}
function restoreBatchSelection(comp, ids) {
  var i,
    layer,
    surviving = [],
    current = comp.selectedLayers,
    unchanged;
  for (i = 0; i < ids.length; i += 1) {
    layer = project().layerByID(ids[i]);
    if (layer && layer.containingComp && layer.containingComp.id === comp.id)
      surviving[surviving.length] = ids[i];
  }
  ids = surviving;
  unchanged = current.length === ids.length;
  if (unchanged)
    for (i = 0; i < ids.length; i += 1) if (current[i].id !== ids[i]) unchanged = false;
  if (unchanged) return;
  for (i = 0; i < current.length; i += 1) current[i].selected = false;
  // Restore captured click order, not comp index order; never infer by name.
  for (i = 0; i < ids.length; i += 1) {
    layer = project().layerByID(ids[i]);
    if (!layer || !layer.containingComp || layer.containingComp.id !== comp.id)
      fail("LAYER_NOT_FOUND", "A selected layer disappeared during the batch.");
    layer.selected = true;
  }
}
// Stage 9b effects. Effects have no native IDs: a batch tracks each layer's
// effects as ordered tokens ("i:<n>" inspected index, "r:<ref>" addEffect
// ref, "-" otherwise) and reacquires wrappers by index after every change.
function effectParade(layer) {
  var parade = layer.property(contract.batch.effects.parade);
  if (!parade || typeof parade.addProperty !== "function")
    fail("UNSUPPORTED", "This layer type cannot hold effects.");
  return parade;
}
function effectToken(target) {
  if (own(target, "ref")) return "r:" + target.ref;
  return "i:" + target.index;
}
// Parameters can sit inside native property groups; built-in params and the
// effect's mask list are never parameters.
function findEffectParam(group, matchName) {
  var i, property, found;
  for (i = 1; i <= group.numProperties; i += 1) {
    property = group.property(i);
    if (listed(contract.batch.effects.skippedGroups, property.matchName)) continue;
    if (property.propertyType === PropertyType.PROPERTY) {
      if (property.matchName === matchName) return property;
    } else {
      found = findEffectParam(property, matchName);
      if (found) return found;
    }
  }
  return null;
}
function installedEffects() {
  var names = {},
    i;
  if (!app.effects || typeof app.effects.length !== "number")
    fail("UNSUPPORTED", "Installed effect enumeration is unavailable.");
  for (i = 0; i < app.effects.length; i += 1) names["$" + app.effects[i].matchName] = true;
  return names;
}
function nativeEffectSlots(layer) {
  var parade = effectParade(layer),
    slots = [],
    i;
  for (i = 1; i <= parade.numProperties; i += 1)
    slots[slots.length] = {
      token: "i:" + i,
      matchName: parade.property(i).matchName,
      nativeIndex: i
    };
  return slots;
}
function effectSlotIndex(slots, op) {
  var token = effectToken(op.effect),
    i;
  for (i = 0; i < slots.length; i += 1)
    if (slots[i].token === token) {
      if (own(op.effect, "matchName") && slots[i].matchName !== op.effect.matchName)
        fail("PROPERTY_NOT_FOUND", "The inspected effect index names another effect.");
      return i;
    }
  fail("PROPERTY_NOT_FOUND", "The effect does not exist or was removed earlier in this batch.");
}
// Native authority over parameter type and range for a self-describing value.
function checkEffectValue(property, value, keyed) {
  var type = property.propertyValueType,
    wanted = null;
  if (property.expressionEnabled)
    fail("UNSUPPORTED", "Expression-driven effect parameters are not writable.");
  if (typeof property.setValue !== "function")
    fail("PROPERTY_NOT_FOUND", "The effect parameter is not writable.");
  if (keyed && !property.canVaryOverTime)
    fail("PROPERTY_NOT_ANIMATABLE", "The effect parameter cannot be animated.");
  if (typeof value === "boolean" || typeof value === "number") wanted = PropertyValueType.OneD;
  else if (typeof value === "string") wanted = PropertyValueType.COLOR;
  else if (value === null || record(value)) wanted = PropertyValueType.LAYER_INDEX;
  else if (value.length === 2) {
    wanted = PropertyValueType.TwoD;
    if (type === PropertyValueType.TwoD_SPATIAL) wanted = type;
  } else {
    wanted = PropertyValueType.ThreeD;
    if (type === PropertyValueType.ThreeD_SPATIAL) wanted = type;
  }
  if (type !== wanted) fail("INVALID_VALUE", "The value does not match the effect parameter type.");
  if (typeof value === "number") {
    if (
      (property.hasMin && value < property.minValue) ||
      (property.hasMax && value > property.maxValue)
    )
      fail("INVALID_VALUE", "The value is outside the effect parameter's native range.");
    if (property.isDropdownEffect && Math.floor(value) !== value)
      fail("INVALID_VALUE", "Dropdown values are 1-based item indexes.");
  }
}
function nativeEffectValue(value, comp, context, selfLayer) {
  var layer;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "string")
    return [
      parseInt(value.substr(1, 2), 16) / 255,
      parseInt(value.substr(3, 2), 16) / 255,
      parseInt(value.substr(5, 2), 16) / 255,
      1
    ];
  if (value === null) return 0;
  if (record(value)) {
    if (own(value, "self") && value.self === true) return selfLayer.index;
    layer = context.targets[targetIdentity(value)];
    if (!layer || !layer.containingComp || layer.containingComp.id !== comp.id)
      fail("LAYER_NOT_FOUND", "A layer parameter names a missing layer.");
    return layer.index;
  }
  return value;
}
// Layer parameters may name any live layer of the comp, locked or not, or {self: true}.
function preflightEffectLink(value, comp, context, deleted) {
  var identity, layer;
  if (!record(value)) return;
  if (own(value, "self") && value.self === true) return;
  identity = targetIdentity(value);
  if (own(deleted, identity))
    fail("LAYER_NOT_FOUND", "A layer parameter names a deleted or precomposed layer.");
  if (own(value, "ref")) {
    if (!own(context.targets, identity))
      fail("LAYER_NOT_FOUND", "A layer parameter names an unknown layer reference.");
    return;
  }
  layer = project().layerByID(value.id);
  if (!layer || !layer.containingComp || layer.containingComp.id !== comp.id)
    fail("LAYER_NOT_FOUND", "A layer parameter names a layer outside the comp.");
  context.targets[identity] = layer;
}
function preflightEffect(op, slots, layer, comp, context, deleted, installed) {
  var i, index, slot, values, property, effect, keyed;
  if (op.op === "addEffect") {
    if (!own(installed, "$" + op.effect))
      fail("UNSUPPORTED", "After Effects no longer lists this effect.");
    if (layer && !effectParade(layer).canAddProperty(op.effect))
      fail("UNSUPPORTED", "This layer cannot hold the requested effect.");
    if (slots.length >= contract.batch.limits.effectsPerLayer)
      fail("LIMIT_EXCEEDED", "A layer holds at most 16 effects after an add.");
    for (i = 0; i < op.params.length; i += 1)
      preflightEffectLink(op.params[i].value, comp, context, deleted);
    slot = { token: "-", matchName: op.effect, nativeIndex: 0 };
    if (op.effectRef !== null) slot.token = "r:" + op.effectRef;
    slots[slots.length] = slot;
    return;
  }
  index = effectSlotIndex(slots, op);
  slot = slots[index];
  if (op.op === "removeEffect") slots.splice(index, 1);
  else if (op.op === "setEffectOrder") {
    if (op.index > slots.length)
      fail("INVALID_VALUE", "Effect index exceeds the layer's effect count at this operation.");
    slots.splice(index, 1);
    slots.splice(op.index - 1, 0, slot);
  } else if (op.op === "setEffectParams" || op.op === "setEffectKeys") {
    if (!listed(contract.batch.effects.matchNames, slot.matchName))
      fail("UNSUPPORTED", "Parameters of effects outside the catalog are not writable.");
    values = [];
    keyed = op.op === "setEffectKeys";
    if (keyed)
      for (i = 0; i < op.keys.length; i += 1) {
        frameTime(comp, op.keys[i].frame);
        values[values.length] = { param: op.param, value: op.keys[i].value };
      }
    else values = op.params;
    for (i = 0; i < values.length; i += 1) {
      preflightEffectLink(values[i].value, comp, context, deleted);
      // Native checks need the unchanged native effect; added effects are
      // checked by the core against the catalog captured in real AE.
      if (slot.nativeIndex > 0 && layer) {
        effect = effectParade(layer).property(slot.nativeIndex);
        property = findEffectParam(effect, values[i].param);
        if (!property) fail("PROPERTY_NOT_FOUND", "The effect has no such parameter.");
        checkEffectValue(property, values[i].value, keyed);
      }
    }
  }
}
function clearEffectKeys(property) {
  var i;
  for (i = property.numKeys; i >= 1; i -= 1) property.removeKey(i);
}
// Named easing as in setKeyframes; ease arrays take AE's own length per key.
function easeEffectKey(property, index, ease) {
  var count, eases, i, incoming, outgoing;
  if (ease === "hold") {
    property.setInterpolationTypeAtKey(
      index,
      KeyframeInterpolationType.HOLD,
      KeyframeInterpolationType.HOLD
    );
    return;
  }
  if (ease === "linear") {
    property.setInterpolationTypeAtKey(
      index,
      KeyframeInterpolationType.LINEAR,
      KeyframeInterpolationType.LINEAR
    );
    return;
  }
  property.setInterpolationTypeAtKey(
    index,
    KeyframeInterpolationType.BEZIER,
    KeyframeInterpolationType.BEZIER
  );
  property.setTemporalAutoBezierAtKey(index, false);
  property.setTemporalContinuousAtKey(index, false);
  count = property.keyInTemporalEase(index).length;
  eases = [];
  for (i = 0; i < count; i += 1) eases[eases.length] = new KeyframeEase(0, 100 / 3);
  property.setTemporalEaseAtKey(index, eases, eases);
  incoming = KeyframeInterpolationType.BEZIER;
  outgoing = KeyframeInterpolationType.BEZIER;
  if (ease === "easeOut") incoming = KeyframeInterpolationType.LINEAR;
  if (ease === "easeIn") outgoing = KeyframeInterpolationType.LINEAR;
  property.setInterpolationTypeAtKey(index, incoming, outgoing);
}
function applyEffect(op, layer, tokens, comp, context) {
  var parade = effectParade(layer),
    index,
    effect,
    property,
    i,
    key,
    time;
  if (op.op === "addEffect") {
    parade.addProperty(op.effect);
    index = effectParade(layer).numProperties;
    if (op.name !== null) effectParade(layer).property(index).name = op.name;
    effect = effectParade(layer).property(index);
    for (i = 0; i < op.params.length; i += 1) {
      property = findEffectParam(effect, op.params[i].param);
      if (!property) fail("PROPERTY_NOT_FOUND", "The added effect has no such parameter.");
      checkEffectValue(property, op.params[i].value, false);
      property.setValue(nativeEffectValue(op.params[i].value, comp, context, layer));
    }
    tokens[tokens.length] = "-";
    if (op.effectRef !== null) tokens[tokens.length - 1] = "r:" + op.effectRef;
    return;
  }
  key = effectToken(op.effect);
  index = -1;
  for (i = 0; i < tokens.length; i += 1) if (tokens[i] === key) index = i;
  if (index < 0) fail("PROPERTY_NOT_FOUND", "The effect changed after preflight.");
  effect = parade.property(index + 1);
  if (own(op.effect, "matchName") && effect.matchName !== op.effect.matchName)
    fail("PROPERTY_NOT_FOUND", "The effect changed after preflight.");
  if (op.op === "removeEffect") {
    effect.remove();
    tokens.splice(index, 1);
  } else if (op.op === "setEffectEnabled") effect.enabled = op.enabled;
  else if (op.op === "setEffectOrder") {
    effect.moveTo(op.index);
    tokens.splice(index, 1);
    tokens.splice(op.index - 1, 0, key);
  } else if (op.op === "setEffectParams")
    for (i = 0; i < op.params.length; i += 1) {
      property = findEffectParam(effectParade(layer).property(index + 1), op.params[i].param);
      if (!property) fail("PROPERTY_NOT_FOUND", "The effect has no such parameter.");
      checkEffectValue(property, op.params[i].value, false);
      // A static value replaces the parameter's keys (operations contract).
      clearEffectKeys(property);
      property.setValue(nativeEffectValue(op.params[i].value, comp, context, layer));
    }
  else {
    property = findEffectParam(effect, op.param);
    if (!property) fail("PROPERTY_NOT_FOUND", "The effect has no such parameter.");
    for (i = 0; i < op.keys.length; i += 1) checkEffectValue(property, op.keys[i].value, true);
    // The key list replaces every existing key; values first, then easing.
    clearEffectKeys(property);
    for (i = 0; i < op.keys.length; i += 1)
      property.setValueAtTime(
        frameTime(comp, op.keys[i].frame),
        nativeEffectValue(op.keys[i].value, comp, context)
      );
    for (i = 0; i < op.keys.length; i += 1) {
      time = frameTime(comp, op.keys[i].frame);
      key = property.nearestKeyIndex(time);
      easeEffectKey(property, key, op.keys[i].ease);
      // Effect points can report isSpatial with a non-spatial TwoD value type
      // (Gradient Ramp, AE 26.5); only spatial value types take tangents.
      if (
        property.propertyValueType === PropertyValueType.TwoD_SPATIAL ||
        property.propertyValueType === PropertyValueType.ThreeD_SPATIAL
      )
        linearSpatialKey(property, key);
    }
  }
}
function nativeEase(descriptors) {
  var result = [],
    i;
  for (i = 0; i < descriptors.length; i += 1)
    result[result.length] = new KeyframeEase(descriptors[i].speed, descriptors[i].influence);
  return result;
}
// Cancel (Stage 8b): the panel's Node side writes this marker while the batch
// runs; checking it between operations is the only safe stopping point.
function cancelRequested(requestId) {
  return new File(Folder.temp.fsName + "/ae-motion-agent-cancel/" + requestId).exists;
}
function preflightCenterAnchor(layer, identity, models) {
  var group,
    anchorProp,
    posProp,
    scaleProp,
    rotProp,
    px,
    py,
    checkPaths = [
      "ADBE Transform Group/ADBE Anchor Point",
      "ADBE Transform Group/ADBE Scale",
      "ADBE Transform Group/ADBE Rotate Z"
    ],
    k,
    mkey;
  for (k = 0; k < checkPaths.length; k += 1) {
    mkey = identity + "|" + checkPaths[k];
    if (own(models, mkey) && models[mkey].length > 0)
      fail("UNSUPPORTED", "centerAnchor refuses keyed Anchor Point, Scale or Rotation.");
  }
  if (!layer) return;
  group = layer.property("ADBE Transform Group");
  if (!group) fail("PROPERTY_NOT_FOUND", "Required 2D transform group is unavailable.");
  anchorProp = group.property("ADBE Anchor Point");
  posProp = group.property("ADBE Position");
  scaleProp = group.property("ADBE Scale");
  rotProp = group.property("ADBE Rotate Z");
  if (!anchorProp || !posProp || !scaleProp || !rotProp)
    fail("PROPERTY_NOT_FOUND", "Required 2D transform property is unavailable.");
  if (anchorProp.numKeys > 0 || anchorProp.expressionEnabled)
    fail("UNSUPPORTED", "centerAnchor refuses keyed or expression-driven Anchor Point.");
  if (scaleProp.numKeys > 0 || scaleProp.expressionEnabled)
    fail("UNSUPPORTED", "centerAnchor refuses keyed or expression-driven Scale.");
  if (rotProp.numKeys > 0 || rotProp.expressionEnabled)
    fail("UNSUPPORTED", "centerAnchor refuses keyed or expression-driven Rotation.");
  if (posProp.dimensionsSeparated) {
    px = group.property("ADBE Position_0");
    py = group.property("ADBE Position_1");
    if (!px || !py) fail("PROPERTY_NOT_FOUND", "Separated Position properties are unavailable.");
    if (px.expressionEnabled || py.expressionEnabled)
      fail("UNSUPPORTED", "centerAnchor refuses expression-driven Position.");
  } else if (posProp.expressionEnabled) {
    fail("UNSUPPORTED", "centerAnchor refuses expression-driven Position.");
  }
}
function applySetParent(layer, op, context, result) {
  var parent = null,
    beforePos,
    afterPos,
    dx,
    dy,
    dist;
  if (op.parent !== null) parent = context.targets[targetIdentity(op.parent)];
  if (op.keep === "values") {
    beforePos = layerWorldAnchor(layer, 0);
    layer.setParentWithJump(parent);
    afterPos = layerWorldAnchor(layer, 0);
    if (beforePos && afterPos) {
      dx = afterPos[0] - beforePos[0];
      dy = afterPos[1] - beforePos[1];
      dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > 50)
        result.warnings[result.warnings.length] =
          'Check: setParent keep="values" moved layer "' +
          layer.name +
          '" (' +
          layer.id +
          ") by " +
          Math.round(dist) +
          " px at frame 0.";
    }
  } else {
    layer.parent = parent;
  }
}
function applyCenterAnchor(layer, op, comp) {
  var time = op.frame * comp.frameDuration,
    group = layer.property("ADBE Transform Group"),
    anchorProp = group.property("ADBE Anchor Point"),
    posProp = group.property("ADBE Position"),
    scaleProp = group.property("ADBE Scale"),
    rotProp = group.property("ADBE Rotate Z"),
    rect,
    oldAnchor,
    newAnchor,
    scale,
    rot,
    rad,
    cos,
    sin,
    sdx,
    sdy,
    dx,
    dy,
    k,
    val,
    px,
    py;
  if (typeof layer.sourceRectAtTime === "function") rect = layer.sourceRectAtTime(time, false);
  else if (layer.source)
    rect = { left: 0, top: 0, width: layer.source.width, height: layer.source.height };
  else fail("UNSUPPORTED", "Layer has no measurable source rectangle.");
  oldAnchor = anchorProp.value;
  newAnchor = [rect.left + rect.width / 2, rect.top + rect.height / 2];
  scale = scaleProp.value;
  rot = rotProp.value;
  sdx = (newAnchor[0] - oldAnchor[0]) * (scale[0] / 100);
  sdy = (newAnchor[1] - oldAnchor[1]) * (scale[1] / 100);
  rad = (rot * Math.PI) / 180;
  cos = Math.cos(rad);
  sin = Math.sin(rad);
  dx = cos * sdx - sin * sdy;
  dy = sin * sdx + cos * sdy;
  anchorProp.setValue(newAnchor);
  if (posProp.dimensionsSeparated) {
    px = group.property("ADBE Position_0");
    py = group.property("ADBE Position_1");
    if (px.numKeys > 0) {
      for (k = 1; k <= px.numKeys; k += 1) px.setValueAtKey(k, px.keyValue(k) + dx);
    } else px.setValue(px.value + dx);
    if (py.numKeys > 0) {
      for (k = 1; k <= py.numKeys; k += 1) py.setValueAtKey(k, py.keyValue(k) + dy);
    } else py.setValue(py.value + dy);
  } else if (posProp.numKeys > 0) {
    for (k = 1; k <= posProp.numKeys; k += 1) {
      val = posProp.keyValue(k);
      if (val.length >= 3) posProp.setValueAtKey(k, [val[0] + dx, val[1] + dy, val[2]]);
      else posProp.setValueAtKey(k, [val[0] + dx, val[1] + dy]);
    }
  } else {
    val = posProp.value;
    if (val.length >= 3) posProp.setValue([val[0] + dx, val[1] + dy, val[2]]);
    else posProp.setValue([val[0] + dx, val[1] + dy]);
  }
}
function applyBatch(batch, result) {
  var context,
    comp,
    refs = {},
    compRefs = {},
    movedIds = {},
    sourceRefs = {},
    itemIds = [],
    folderIds = [],
    ownerActions = [],
    ownerResult,
    ownerTargets,
    ownerCreatedIds,
    ownerChangedIds,
    opened = false,
    attempted = false,
    i = 0,
    j,
    op,
    layer,
    property,
    time,
    keyIndex,
    interpolation,
    untouched,
    originalTimes,
    caught = null,
    effectTokens = {},
    completed = 0;
  if (batch.compId === null) context = preflightProject(batch);
  else context = preflightBatch(batch);
  comp = context.comp;
  try {
    app.beginUndoGroup("AE Motion Agent: " + batch.summary.substr(0, 80));
    opened = true;
    for (i = 0; i < batch.operations.length; i += 1) {
      op = batch.operations[i];
      if (cancelRequested(result.requestId))
        batchFail("CANCELLED", "The plan was cancelled before operation " + i + ".", i);
      attempted = true;
      /* @HOST_TEST_OPERATION_BOUNDARY@ */
      if (op.op === "createComp") {
        createBatchComp(op, batch, compRefs, itemIds);
        completed += 1;
        continue;
      }
      if (op.op === "precompose") {
        precomposeBatchLayers(op, batch, context, result, refs, compRefs, movedIds, itemIds);
        completed += 1;
        continue;
      }
      if (op.op === "ownerAction") {
        ownerTargets = [];
        for (j = 0; j < op.targets.length; j += 1)
          ownerTargets[ownerTargets.length] = context.targets[targetIdentity(op.targets[j])];
        ownerResult = ownerActionHandlers[op.action](comp, ownerTargets, op, batch.taskId);
        ownerCreatedIds = [];
        ownerChangedIds = [];
        if (ownerResult && ownerResult.controlLayer) {
          uniqueId(result.createdLayerIds, ownerResult.controlLayer.id);
          uniqueId(result.changedLayerIds, ownerResult.controlLayer.id);
          uniqueId(ownerCreatedIds, ownerResult.controlLayer.id);
          uniqueId(ownerChangedIds, ownerResult.controlLayer.id);
          markCreated(ownerResult.controlLayer, batch.taskId);
          if (op.ref !== null) {
            refs[op.ref] = ownerResult.controlLayer.id;
            context.targets["$ref:" + op.ref] = ownerResult.controlLayer;
          }
        }
        if (ownerResult && ownerResult.createdLayers)
          for (j = 0; j < ownerResult.createdLayers.length; j += 1) {
            uniqueId(result.createdLayerIds, ownerResult.createdLayers[j].id);
            uniqueId(result.changedLayerIds, ownerResult.createdLayers[j].id);
            uniqueId(ownerCreatedIds, ownerResult.createdLayers[j].id);
            uniqueId(ownerChangedIds, ownerResult.createdLayers[j].id);
            markCreated(ownerResult.createdLayers[j], batch.taskId);
          }
        if (ownerResult && ownerResult.changedLayers)
          for (j = 0; j < ownerResult.changedLayers.length; j += 1) {
            uniqueId(result.changedLayerIds, ownerResult.changedLayers[j].id);
            uniqueId(ownerChangedIds, ownerResult.changedLayers[j].id);
          }
        for (j = 0; j < ownerTargets.length; j += 1) {
          uniqueId(result.changedLayerIds, ownerTargets[j].id);
          uniqueId(ownerChangedIds, ownerTargets[j].id);
        }
        ownerActions[ownerActions.length] = {
          operationIndex: i,
          action: op.action,
          controlLayerId: ownerResult && ownerResult.controlLayer ? ownerResult.controlLayer.id : 0,
          createdLayerIds: ownerCreatedIds,
          changedLayerIds: ownerChangedIds
        };
        completed += 1;
        continue;
      }
      if (op.op === "addMarkers" || op.op === "removeOwnedMarkers") {
        layer = null;
        if (own(op.target, "layer")) {
          layer = context.targets[targetIdentity(op.target.layer)];
          uniqueId(result.changedLayerIds, layer.id);
        }
        applyMarkerOperation(op, layer, comp);
        completed += 1;
        continue;
      }
      if (own(contract.batch.layerTypes, op.op)) {
        if (op.op === "createText") layer = comp.layers.addText(op.text);
        else if (op.op === "createShape") layer = comp.layers.addShape();
        else if (op.op === "createNull") layer = comp.layers.addNull(comp.duration);
        else if (op.op === "createImage")
          layer = importBatchImage(comp, op, batch.taskId, context, sourceRefs, itemIds, folderIds);
        else if (op.op === "createAdjustment")
          layer = comp.layers.addSolid(
            [1, 1, 1],
            op.name,
            comp.width,
            comp.height,
            comp.pixelAspect,
            comp.duration
          );
        else
          layer = comp.layers.addSolid(
            op.fill,
            op.name,
            op.size[0],
            op.size[1],
            comp.pixelAspect,
            comp.duration
          );
        uniqueId(result.createdLayerIds, layer.id);
        uniqueId(result.changedLayerIds, layer.id);
        refs[op.ref] = layer.id;
        context.targets["$ref:" + op.ref] = layer;
        if (op.op === "createNull" || op.op === "createSolid" || op.op === "createAdjustment")
          recordBatchSource(layer, op, batch.taskId, context, sourceRefs, itemIds, folderIds);
        markCreated(layer, batch.taskId);
        configureBatchLayer(layer, op, context.fonts["$" + op.ref]);
      } else {
        layer = context.targets["$ref:" + op.layer.ref];
        if (own(op.layer, "id")) layer = context.targets["$id:" + op.layer.id];
        if (op.op === "duplicate") {
          duplicateBatchLayer(layer, op, batch, context, result, refs);
          completed += 1;
          continue;
        }
        uniqueId(result.changedLayerIds, layer.id);
        if (op.op === "setParent") applySetParent(layer, op, context, result);
        else if (op.op === "centerAnchor") applyCenterAnchor(layer, op, comp);
        else if (op.op === "delete") {
          layer.remove();
        } else if (op.op === "setTiming") editBatchTiming(layer, op.timing, comp);
        else if (op.op === "offsetKeys" || op.op === "scaleKeyTiming")
          retimeLayerKeys(layer, op, comp);
        else if (op.op === "rename") layer.name = op.name;
        else if (op.op === "setBlendMode")
          layer.blendingMode = BlendingMode[contract.batch.blendModes[op.mode]];
        else if (op.op === "setLayerEnabled") layer.enabled = op.enabled;
        else if (op.op === "setGuideLayer") layer.guideLayer = op.guide;
        else if (op.op === "setLayerStyle") applyLayerStyle(comp, layer, op);
        else if (op.op === "setTrackMatte") {
          if (op.matte === null) layer.removeTrackMatte();
          else {
            // AE 26.5 turns the matte layer's video off when linking it.
            property = context.targets[targetIdentity(op.matte)];
            uniqueId(result.changedLayerIds, property.id);
            layer.setTrackMatte(property, TrackMatteType[contract.batch.matteTypes[op.type]]);
          }
        } else if (listed(contract.batch.effectOperations, op.op)) {
          property = targetIdentity(op.layer);
          if (!own(effectTokens, property)) {
            effectTokens[property] = [];
            for (j = 1; j <= effectParade(layer).numProperties; j += 1)
              effectTokens[property][j - 1] = own(op.layer, "id") ? "i:" + j : "-";
          }
          applyEffect(op, layer, effectTokens[property], comp, context);
        } else if (
          op.op === "setFill" ||
          op.op === "addFill" ||
          op.op === "setStroke" ||
          op.op === "addStroke"
        )
          editBatchPaint(layer, op, comp);
        else if (op.op === "setRoundness") editBatchRoundness(layer, op);
        else if (op.op === "setTrimPaths" || op.op === "addTrimPaths")
          editBatchTrim(layer, op, comp);
        else if (op.op === "setOrder") {
          if (layer.index > op.index) layer.moveBefore(comp.layer(op.index));
          else if (layer.index < op.index) layer.moveAfter(comp.layer(op.index));
        } else if (op.op === "setText" || op.op === "setTextStyle")
          editBatchText(layer, op, context.fonts["$op:" + i]);
        else {
          property = targetProperty(layer, op.path, op.op !== "setProperty");
          if (op.op === "setKeyframes" || op.op === "removeKeyframes")
            untouched = captureUntouchedKeys(property, op, comp);
          if (op.op === "setProperty") property.setValue(op.value);
          else if (op.op === "setKeyframes") {
            originalTimes = [];
            for (j = 1; j <= property.numKeys; j += 1)
              originalTimes[originalTimes.length] = property.keyTime(j);
            // AE can reset earlier Scale speeds when a later key value is
            // inserted. Establish the entire operation's values before easing.
            for (j = 0; j < op.keys.length; j += 1)
              property.setValueAtTime(frameTime(comp, op.keys[j].frame), op.keys[j].value);
            for (j = 0; j < op.keys.length; j += 1) {
              time = frameTime(comp, op.keys[j].frame);
              keyIndex = property.nearestKeyIndex(time);
              interpolation = KeyframeInterpolationType.LINEAR;
              if (op.keys[j].interpolation === "hold")
                interpolation = KeyframeInterpolationType.HOLD;
              if (op.keys[j].interpolation === "bezier") {
                // Establish both Bezier sides before touching flags/ease; AE only
                // applies temporal-auto/continuous controls to Bezier keys.
                property.setInterpolationTypeAtKey(
                  keyIndex,
                  KeyframeInterpolationType.BEZIER,
                  KeyframeInterpolationType.BEZIER
                );
                property.setTemporalAutoBezierAtKey(keyIndex, false);
                property.setTemporalContinuousAtKey(keyIndex, false);
                property.setTemporalEaseAtKey(
                  keyIndex,
                  nativeEase(op.keys[j].incoming),
                  nativeEase(op.keys[j].outgoing)
                );
                interpolation = KeyframeInterpolationType.LINEAR;
                if (op.keys[j].inInterpolation === "bezier")
                  interpolation = KeyframeInterpolationType.BEZIER;
                time = KeyframeInterpolationType.LINEAR;
                if (op.keys[j].outInterpolation === "bezier")
                  time = KeyframeInterpolationType.BEZIER;
                property.setInterpolationTypeAtKey(keyIndex, interpolation, time);
              } else property.setInterpolationTypeAtKey(keyIndex, interpolation, interpolation);
              // Deterministic straight spatial segments for new keys, independent
              // of owner preferences. Existing keys retain their spatial controls.
              if (
                property.isSpatial &&
                timeIndex(originalTimes, frameTime(comp, op.keys[j].frame)) < 0
              )
                linearSpatialKey(property, keyIndex);
            }
          } else if (op.op === "removeKeyframes")
            for (j = op.frames.length - 1; j >= 0; j -= 1) {
              time = frameTime(comp, op.frames[j]);
              keyIndex = property.nearestKeyIndex(time);
              if (Math.abs(property.keyTime(keyIndex) - time) >= 0.0000001)
                fail("INVALID_VALUE", "The removal key changed after preflight.");
              property.removeKey(keyIndex);
            }
          if (op.op === "setKeyframes" || op.op === "removeKeyframes")
            restoreUntouchedKeys(property, untouched);
        }
      }
      completed += 1;
    }
  } catch (error) {
    caught = error;
  } finally {
    if (opened) {
      try {
        // Native key/property writes can select an existing target too. Restore
        // after every attempted batch, not just creation/deletion/reordering.
        if (attempted && comp) restoreBatchSelection(comp, context.selections);
      } catch (selectionError) {
        if (!caught) caught = selectionError;
      } finally {
        try {
          app.endUndoGroup();
        } catch (undoError) {
          if (!caught) caught = undoError;
        }
      }
    }
  }
  if (attempted) mutationSerial += 1;
  result.data = {
    compId: comp ? comp.id : null,
    completedOperations: completed,
    createdRefs: refs,
    createdSourceRefs: sourceRefs,
    createdItemIds: itemIds,
    createdFolderIds: folderIds,
    createdCompRefs: compRefs,
    movedLayerIds: movedIds,
    ownerActions: ownerActions
  };
  try {
    if (comp) result.revision = stateRevision(comp);
    else result.revision = projectRevision();
  } catch (revisionError) {
    if (!caught) caught = revisionError;
  }
  if (caught) {
    caught.operationIndex = Math.min(i, batch.operations.length - 1);
    caught.partialChanges = attempted;
    throw caught;
  }
  return result.data;
}
