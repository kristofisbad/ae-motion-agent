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
// After AE closes the project this engine last saw (an AE restart with the
// panel's engine kept, or a project reopen), comparing with that dead wrapper
// throws "Object is invalid": treat it as an unfamiliar project, never as an
// error that blocks every request until the panel is reopened.
function sameRevisionProject(p) {
  try {
    return p === revisionProject;
  } catch (invalidProject) {
    return false;
  }
}
function revisionProjectFor() {
  var p = project();
  // Conservative wrapper comparison: an unfamiliar project always invalidates IDs.
  // Real-AE checkpoint must verify stable repeated app.project access and revision.
  if (!sameRevisionProject(p)) {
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
// "generated:<hash>" or an absolute drive path to a .ffx without "." / ".." parts.
function validPresetFile(value) {
  var presets = contract.batch.presets,
    parts,
    i,
    rest;
  if (typeof value !== "string" || value.length === 0 || value.indexOf("\0") !== -1) return false;
  if (value.substr(0, presets.generated.length) === presets.generated)
    return new RegExp(presets.generatedPattern).test(value);
  if (value.length > presets.maxPath || !/^[A-Za-z]:[\\\/]/.test(value)) return false;
  if (value.substr(value.length - presets.extension.length).toLowerCase() !== presets.extension)
    return false;
  rest = value.substr(2);
  if (/[<>"|?*%]/.test(rest) || rest.indexOf(":") !== -1) return false;
  parts = rest.split(/[\\\/]/);
  for (i = 0; i < parts.length; i += 1) if (parts[i] === ".." || parts[i] === ".") return false;
  return true;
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
// D15: mirror of packages/contracts/src/expression.ts expressionTextProblem. The
// text is data for AE's expression engine; this scanner is belt-and-braces. It
// refuses what it cannot classify with certainty (regex and template literals,
// backslash escapes outside strings, \u and \x anywhere) instead of guessing.
function exprLineTerminator(code) {
  return code === 10 || code === 13 || code === 0x2028 || code === 0x2029;
}
function expressionTextProblem(source) {
  var limits = contract.batch.expressions,
    n = source.length,
    i = 0,
    prev = "none",
    prevWord = "",
    parens = [],
    closedCondition = false,
    c,
    next,
    end,
    j,
    word,
    division,
    escaped,
    condition;
  if (typeof source !== "string" || n === 0 || n > limits.maxLength)
    return "Expressions are 1-" + limits.maxLength + " characters.";
  if (source.indexOf("\0") !== -1) return "Expressions cannot contain NUL characters.";
  while (i < n) {
    c = source.charAt(i);
    if (c === " " || c === "\t" || c === "\n" || c === "\r") {
      i += 1;
      continue;
    }
    if (c === "/") {
      next = source.charAt(i + 1);
      if (next === "/") {
        // A line comment ends at any JS line terminator (LF, CR, U+2028, U+2029).
        i += 2;
        while (i < n && !exprLineTerminator(source.charCodeAt(i))) i += 1;
        continue;
      }
      if (next === "*") {
        end = source.indexOf("*/", i + 2);
        if (end < 0) return "Unterminated comment.";
        i = end + 2;
        continue;
      }
      division = prev === "value" && !closedCondition;
      if (prev === "keyword" && !listed(limits.regexKeywords, prevWord)) division = true;
      if (!division)
        return "Regular expression literals are not supported; use plain string and math code.";
      prev = "operator";
      closedCondition = false;
      i += 1;
      continue;
    }
    if (c === '"' || c === "'") {
      i += 1;
      for (;;) {
        if (i >= n || source.charAt(i) === "\n" || source.charAt(i) === "\r")
          return "Unterminated string.";
        if (source.charAt(i) === c) break;
        if (source.charAt(i) === "\\") {
          escaped = source.charAt(i + 1);
          if (escaped === "") return "Unterminated string.";
          if (escaped === "u" || escaped === "x" || escaped === "U" || escaped === "X")
            return "Backslash-u and backslash-x escapes are not supported.";
          i += 2;
          continue;
        }
        i += 1;
      }
      i += 1;
      prev = "value";
      closedCondition = false;
      continue;
    }
    if (source.charCodeAt(i) > 126)
      return "Use plain ASCII outside strings and comments (no other spaces or line separators).";
    if (c === "`") return "Template literals are not supported.";
    if (c === "\\") return "Backslash escapes outside strings are not supported.";
    if (c === "#" || c === "@")
      return "Directives (#include, @include, @target) are not supported.";
    if (/[A-Za-z_$]/.test(c)) {
      j = i + 1;
      while (j < n && /[A-Za-z0-9_$]/.test(source.charAt(j))) j += 1;
      word = source.substring(i, j);
      if (listed(limits.blocked, word)) return "'" + word + "' is not allowed in expressions.";
      prevWord = word;
      prev = "value";
      if (listed(limits.regexKeywords, word) || listed(limits.conditionKeywords, word))
        prev = "keyword";
      closedCondition = false;
      i = j;
      continue;
    }
    if (/[0-9]/.test(c)) {
      // Scan the literal only, so a name chained on it (1..constructor) is checked.
      j =
        i +
        /^(?:0[xX][0-9A-Fa-f]+|[0-9]+(?:\.[0-9]*)?(?:[eE][+-]?[0-9]+)?)/.exec(source.substr(i))[0]
          .length;
      if (j < n && /[A-Za-z0-9_$]/.test(source.charAt(j)))
        return "Numbers must be followed by an operator or space.";
      prev = "value";
      closedCondition = false;
      i = j;
      continue;
    }
    if (c === "(") {
      parens[parens.length] = prev === "keyword" && listed(limits.conditionKeywords, prevWord);
      prev = "operator";
      closedCondition = false;
    } else if (c === ")") {
      condition = false;
      if (parens.length > 0) condition = parens.pop();
      prev = "value";
      closedCondition = condition;
    } else if (c === "]") {
      prev = "value";
      closedCondition = false;
    } else if (c === "}") {
      prev = "brace";
      closedCondition = false;
    } else {
      prev = "operator";
      closedCondition = false;
    }
    i += 1;
  }
  return "";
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
  if (type === "presetFile") return validPresetFile(value);
  if (type === "presetKeep") {
    if (value === null) return true;
    if (
      !(value instanceof Array) ||
      value.length < 1 ||
      value.length > contract.batch.presets.maxKeep
    )
      return false;
    for (i = 0; i < value.length; i += 1)
      if (typeof value[i] !== "string" || !listed(contract.batch.effects.matchNames, value[i]))
        return false;
    return true;
  }
  if (type === "expressionEffect") return value === null || effectField(value, "effectTarget");
  if (type === "expressionProperty") return boundedText(value, 256) || !!writeSpec(value);
  if (type === "expressionText")
    return (
      value === null ||
      (typeof value === "string" &&
        value.length >= 1 &&
        value.length <= contract.batch.expressions.maxLength)
    );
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
  if (type === "optionalName") return value === null || boundedText(value, 256);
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
  if (type === "optionalPair") return value === null || vectorMatches(value, 2, -100000, 100000);
  if (type === "optionalCopyLayer") return value === null || batchField(value, "copyLayer");
  if (type === "optionalLayer") return value === null || batchField(value, "layer");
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
    return (
      typeof value === "string" &&
      (/^[a-z][a-z0-9_.-]{0,63}$/.test(value) ||
        /^pack\.[a-z][a-z0-9-]{1,39}\.[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(value))
    );
  if (type === "optionalRef") return value === null || batchRef(value);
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
  if (type === "ownerTargets")
    return value instanceof Array && (value.length === 0 || batchField(value, "layers"));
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
  if (type === "copyLayer") return validCopyLayer(value);
  if (type === "copyTargets") return validCopyTargets(value);
  if (type === "copyProperties") return validCopyProperties(value);
  if (type === "copyEffectSelectors") return validCopyEffectSelectors(value);
  if (type === "recolorMap") return validRecolorMap(value);
  if (type === "optionalCompIds") return validOptionalCompIds(value);
  if (type === "optionalRecolorLayers") return validOptionalRecolorLayers(value);
  if (type === "fitFontLayers") return validFitFontLayers(value);
  if (type === "fitFontKeep") return value === "width" || value === "size";
  return false;
}
function validRecolorMap(value) {
  var seen = {},
    i,
    entry,
    re = /^#[0-9A-F]{6}$/;
  if (
    !(value instanceof Array) ||
    value.length < 1 ||
    value.length > contract.batch.recolorLimits.maxPairs
  )
    return false;
  for (i = 0; i < value.length; i += 1) {
    entry = value[i];
    if (
      !exactFields(entry, ["from", "to", "rgb"]) ||
      typeof entry.from !== "string" ||
      !re.test(entry.from) ||
      typeof entry.to !== "string" ||
      !re.test(entry.to) ||
      !vectorMatches(entry.rgb, 3, 0, 1) ||
      own(seen, "$" + entry.from)
    )
      return false;
    seen["$" + entry.from] = true;
  }
  return true;
}
function validOptionalCompIds(value) {
  var seen = {},
    i;
  if (value === null) return true;
  if (
    !(value instanceof Array) ||
    value.length < 1 ||
    value.length > contract.batch.recolorLimits.maxComps
  )
    return false;
  for (i = 0; i < value.length; i += 1) {
    if (!integer(value[i], 1) || own(seen, "$" + value[i])) return false;
    seen["$" + value[i]] = true;
  }
  return true;
}
function validOptionalRecolorLayers(value) {
  var seen = {},
    i,
    key;
  if (value === null) return true;
  if (
    !(value instanceof Array) ||
    value.length < 1 ||
    value.length > contract.batch.recolorLimits.maxLayers
  )
    return false;
  for (i = 0; i < value.length; i += 1) {
    if (!validCopyLayer(value[i])) return false;
    key = copyLayerKey(value[i]);
    if (own(seen, key)) return false;
    seen[key] = true;
  }
  return true;
}
function validFitFontLayers(value) {
  var seen = {},
    i,
    key;
  if (
    !(value instanceof Array) ||
    value.length < 1 ||
    value.length > contract.batch.fitFontLimits.maxLayers
  )
    return false;
  for (i = 0; i < value.length; i += 1) {
    if (!batchField(value[i], "layer")) return false;
    key = "$ref:" + value[i].ref;
    if (own(value[i], "id")) key = "$id:" + value[i].id;
    if (own(seen, key)) return false;
    seen[key] = true;
  }
  return true;
}
function validateRecolorOperation(op, compId, refs, index) {
  var i,
    skipSet = {},
    compSet = null,
    seen = {},
    allSkipped,
    target,
    targetComp,
    key;
  if (compId !== null) {
    if (op.comps !== null)
      for (i = 0; i < op.comps.length; i += 1)
        if (op.comps[i] !== compId)
          batchFail(
            "VALIDATION_FAILED",
            "Cross-comp recolor requires a project-targeted plan ({project: true, expectRevision}).",
            index
          );
    if (op.skipComps !== null)
      for (i = 0; i < op.skipComps.length; i += 1)
        if (op.skipComps[i] === compId)
          batchFail("INVALID_VALUE", "skipComps cannot exclude the plan's target comp.", index);
  }
  if (op.skipComps !== null)
    for (i = 0; i < op.skipComps.length; i += 1) skipSet["$" + op.skipComps[i]] = true;
  if (op.comps !== null) {
    compSet = {};
    allSkipped = true;
    for (i = 0; i < op.comps.length; i += 1) {
      compSet["$" + op.comps[i]] = true;
      if (!own(skipSet, "$" + op.comps[i])) allSkipped = false;
    }
    if (op.skipComps !== null && allSkipped)
      batchFail("INVALID_VALUE", "No comps left to recolor after skipComps.", index);
  }
  if (op.layers !== null) {
    for (i = 0; i < op.layers.length; i += 1) {
      target = op.layers[i];
      if (compId === null) {
        if (!own(target, "compId"))
          batchFail(
            "VALIDATION_FAILED",
            "Project-targeted recolor layers must be addressed as {compId, id}.",
            index
          );
      } else {
        if (own(target, "compId") && target.compId !== compId)
          batchFail(
            "VALIDATION_FAILED",
            "Cross-comp recolor requires a project-targeted plan ({project: true, expectRevision}).",
            index
          );
        if (own(target, "ref") && !own(refs, "$" + target.ref))
          batchFail("VALIDATION_FAILED", "Layer reference must be created before use.", index);
      }
      targetComp = compId;
      if (own(target, "compId")) targetComp = target.compId;
      if (targetComp !== null) {
        if (own(skipSet, "$" + targetComp))
          batchFail("INVALID_VALUE", "recolor layer belongs to a comp listed in skipComps.", index);
        if (compSet !== null && !own(compSet, "$" + targetComp))
          batchFail("INVALID_VALUE", "recolor layer belongs to a comp outside comps.", index);
      }
      key = "$ref:" + target.ref;
      if (own(target, "id")) key = "$comp:" + targetComp + ":id:" + target.id;
      if (own(seen, key)) batchFail("INVALID_VALUE", "Duplicate layer in recolor.", index);
      seen[key] = true;
    }
  }
}
function wildcardMatches(pattern, name) {
  var p = 0,
    n = 0,
    starIdx = -1,
    matchIdx = 0;
  while (n < name.length) {
    if (p < pattern.length && pattern.charAt(p) === name.charAt(n)) {
      p += 1;
      n += 1;
    } else if (p < pattern.length && pattern.charAt(p) === "*") {
      starIdx = p;
      matchIdx = n;
      p += 1;
    } else if (starIdx !== -1) {
      p = starIdx + 1;
      matchIdx += 1;
      n = matchIdx;
    } else return false;
  }
  while (p < pattern.length && pattern.charAt(p) === "*") p += 1;
  return p === pattern.length;
}
function wildcardCount(pattern) {
  var count = 0,
    i;
  for (i = 0; i < pattern.length; i += 1) if (pattern.charAt(i) === "*") count += 1;
  return count;
}
function copyLayerKey(target, fallbackCompId) {
  var cid = fallbackCompId;
  if (own(target, "compId")) cid = target.compId;
  if (own(target, "ref")) return "$ref:" + target.ref;
  if (cid === null || typeof cid === "undefined") return "$id:" + target.id;
  return "$comp:" + cid + ":id:" + target.id;
}
function validCopyLayer(value) {
  return (
    (exactFields(value, ["id"]) && integer(value.id, 1)) ||
    (exactFields(value, ["ref"]) && batchRef(value.ref)) ||
    (exactFields(value, ["compId", "id"]) && integer(value.compId, 1) && integer(value.id, 1))
  );
}
function validCopyTargets(value) {
  var i, seen, k;
  if (value instanceof Array) {
    if (value.length < 1) return false;
    seen = {};
    for (i = 0; i < value.length; i += 1) {
      if (!validCopyLayer(value[i])) return false;
      k = copyLayerKey(value[i], null);
      if (own(seen, k)) return false;
      seen[k] = true;
    }
    return true;
  }
  if (!exactFields(value, ["comps", "match"])) return false;
  if (!(value.comps instanceof Array) || value.comps.length < 1 || !boundedText(value.match, 256))
    return false;
  seen = {};
  for (i = 0; i < value.comps.length; i += 1) {
    if (!integer(value.comps[i], 1)) return false;
    k = "$" + value.comps[i];
    if (own(seen, k)) return false;
    seen[k] = true;
  }
  return true;
}
function validCopyPropertyPath(value) {
  var parts, i;
  if (!boundedText(value, 512)) return false;
  parts = value.split("/");
  if (parts.length < 1 || parts.length > contract.batch.copyLimits.maxPathSegments) return false;
  for (i = 0; i < parts.length; i += 1) {
    if (
      parts[i].length < 1 ||
      parts[i].length > 256 ||
      parts[i] === "__proto__" ||
      parts[i] === "constructor" ||
      parts[i] === "prototype"
    )
      return false;
  }
  return true;
}
function validCopyProperties(value) {
  var i, seen;
  if (!(value instanceof Array) || value.length < 1) return false;
  seen = {};
  for (i = 0; i < value.length; i += 1) {
    if (!validCopyPropertyPath(value[i]) || own(seen, "$" + value[i])) return false;
    seen["$" + value[i]] = true;
  }
  return true;
}
function validCopyEffectSelectors(value) {
  var i, seen, k;
  if (value === null) return true;
  if (!(value instanceof Array) || value.length < 1) return false;
  seen = {};
  for (i = 0; i < value.length; i += 1) {
    if (typeof value[i] === "number") {
      if (!integer(value[i], 1, contract.batch.limits.inspectEffects)) return false;
      k = "$i:" + value[i];
    } else if (typeof value[i] === "string") {
      if (!boundedText(value[i], 256)) return false;
      k = "$m:" + value[i];
    } else return false;
    if (own(seen, k)) return false;
    seen[k] = true;
  }
  return true;
}
function copyRootAllowed(roots, name) {
  var r;
  for (r = 0; r < roots.length; r += 1) if (roots[r] === name) return true;
  return false;
}
function validateCopyOperation(op, compId, refs, index) {
  var limits = contract.batch.copyLimits,
    fromKey,
    seen = {},
    comps = {},
    compCount = 0,
    i,
    tKey,
    cid;
  function checkScope(target) {
    if (compId === null) {
      if (!own(target, "compId"))
        batchFail(
          "VALIDATION_FAILED",
          "Project-targeted copy operations must address layers as {compId, id}.",
          index
        );
      return;
    }
    if (own(target, "compId") && target.compId !== compId)
      batchFail(
        "VALIDATION_FAILED",
        "Cross-comp copy requires a project-targeted plan ({project: true, expectRevision}).",
        index
      );
    if (own(target, "ref") && !own(refs, "$" + target.ref))
      batchFail("VALIDATION_FAILED", "Layer reference must be created before use.", index);
  }
  checkScope(op.from);
  fromKey = copyLayerKey(op.from, compId);
  if (op.to instanceof Array) {
    if (op.to.length > limits.maxTargets)
      batchFail(
        "LIMIT_EXCEEDED",
        "Copy operations accept at most " + limits.maxTargets + " target layers.",
        index
      );
    for (i = 0; i < op.to.length; i += 1) {
      checkScope(op.to[i]);
      tKey = copyLayerKey(op.to[i], compId);
      if (tKey === fromKey)
        batchFail("INVALID_VALUE", "Target layer cannot be the source layer itself.", index);
      if (own(seen, tKey))
        batchFail("INVALID_VALUE", "Duplicate target layer in copy operation.", index);
      seen[tKey] = true;
      cid = compId;
      if (own(op.to[i], "compId")) cid = op.to[i].compId;
      if (cid !== null && !own(comps, "$" + cid)) {
        comps["$" + cid] = true;
        compCount += 1;
      }
    }
    if (compCount > limits.maxComps)
      batchFail(
        "LIMIT_EXCEEDED",
        "Copy operations accept at most " + limits.maxComps + " target comps.",
        index
      );
  } else {
    if (op.to.comps.length > limits.maxComps)
      batchFail(
        "LIMIT_EXCEEDED",
        "Copy operations accept at most " + limits.maxComps + " target comps.",
        index
      );
    if (wildcardCount(op.to.match) > limits.maxWildcards)
      batchFail(
        "LIMIT_EXCEEDED",
        "Wildcard pattern accepts at most " + limits.maxWildcards + " * wildcards.",
        index
      );
    if (compId !== null)
      for (i = 0; i < op.to.comps.length; i += 1)
        if (op.to.comps[i] !== compId)
          batchFail(
            "VALIDATION_FAILED",
            "Cross-comp copy requires a project-targeted plan ({project: true, expectRevision}).",
            index
          );
  }
  if (op.op === "copyAnimation") {
    if (op.properties.length > limits.maxProperties)
      batchFail(
        "LIMIT_EXCEEDED",
        "copyAnimation accepts at most " + limits.maxProperties + " property paths.",
        index
      );
    for (i = 0; i < op.properties.length; i += 1)
      if (!copyRootAllowed(limits.roots, op.properties[i].split("/")[0]))
        batchFail(
          "INVALID_VALUE",
          "copyAnimation property paths start at " + limits.roots.join(", ") + ".",
          index
        );
  } else if (op.effects !== null) {
    if (op.effects.length > contract.batch.limits.inspectEffects)
      batchFail("LIMIT_EXCEEDED", "Too many effect selectors in copyEffects.", index);
    for (i = 0; i < op.effects.length; i += 1)
      if (
        typeof op.effects[i] === "string" &&
        !listed(contract.batch.effects.matchNames, op.effects[i])
      )
        batchFail(
          "UNSUPPORTED",
          'Effect "' + op.effects[i] + '" is not a supported catalog effect.',
          index
        );
  }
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
  if (op.op === "addEffect" || op.op === "setEffectParams" || op.op === "applyPreset")
    for (i = 0; i < op.params.length; i += 1) values[values.length] = op.params[i].value;
  for (i = 0; i < values.length; i += 1)
    if (record(values[i]) && own(values[i], "ref") && !own(refs, "$" + values[i].ref))
      batchFail("VALIDATION_FAILED", "Layer reference must be created before use.", index);
  if (op.op === "addEffect" || op.op === "applyPreset") {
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
// Why a target cannot be an AutoCarousel card, or "". The pinned core only
// says "Select at least four unlocked visual layers" for every cause.
function carouselCardProblem(layer, mode) {
  if (layer.locked) return "is locked";
  if (layer.nullLayer)
    return "is a null; nulls are not accepted as cards (their opacity does not reach parented layers), so use one visual layer or precomp per card";
  if (layer.adjustmentLayer) return "is an adjustment layer";
  if (layer.matchName === "ADBE Camera Layer" || layer.matchName === "ADBE Light Layer")
    return "is a camera or light";
  if (mode === "2D" && layer.threeDLayer) return "is a 3D layer; 2D carousels take 2D layers";
  if (!acIsVisualLayer(layer)) return "already belongs to a carousel";
  return "";
}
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
    problem,
    errMessage;
  if (mode === "2D" && shape === "sphere")
    fail("INVALID_VALUE", "AutoCarousel sphere shape requires 3D mode.");
  if (mode === "2D" && typeof params.autoOrient === "number" && params.autoOrient > 2)
    fail("INVALID_VALUE", "AutoCarousel 2D mode only supports autoOrient 1 (Off) or 2 (Path).");
  if (!AC_FFX_ROOT)
    fail("HOST_EXCEPTION", "AutoCarousel preset folder (AC_FFX_ROOT) is unavailable.");
  for (i = 0; i < targets.length; i += 1) {
    problem = carouselCardProblem(targets[i], mode);
    if (problem !== "")
      fail("UNSUPPORTED", "Card " + (i + 1) + ' ("' + targets[i].name + '") ' + problem + ".");
  }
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
// Stage 16 (D19): user-installed action packs. The core attaches op.pack only
// for packs a person approved in the panel; the host checks approved.json and
// each file's size and modification time again before loading anything. Pack
// files are local files a person approved, never content received from the AI.
var PACK_ACTION_PATTERN = /^pack\.([a-z][a-z0-9-]{1,39})\.([A-Za-z_][A-Za-z0-9_]{0,63})$/;
// A call must reach a function the pack defines, not an ExtendScript or AE
// built-in the AI could drive with its own arguments.
var PACK_BLOCKED_ROOTS =
  /^(\$|app|system|eval|Function|File|Folder|Socket|ExternalObject|BridgeTalk|XML|Window|CSXSEvent|Object|Array|String|Number|Boolean|Math|Date|RegExp|Error|JSON|marks|AEMotionAgent|AE_SELFTEST)$/;
var loadedPacks = {};
function isPackAction(actionId) {
  return typeof actionId === "string" && PACK_ACTION_PATTERN.test(actionId);
}
function packsFolderPath() {
  return Folder.userData.fsName + "/ae-motion-agent/actions";
}
function packFileText(path) {
  var file = new File(path),
    text;
  file.encoding = "UTF-8";
  if (!file.exists || !file.open("r")) return null;
  try {
    text = file.read();
  } finally {
    file.close();
  }
  return text;
}
function packCallPath(call, kind) {
  var parts, i;
  if (typeof call !== "string" || call.length > 200) return false;
  parts = call.split(".");
  if (parts.length < 1 || parts.length > 4) return false;
  for (i = 0; i < parts.length; i += 1)
    if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(parts[i]) || es3Reserved(parts[i])) return false;
  if (PACK_BLOCKED_ROOTS.test(parts[0]) && !(kind === "motionDock" && parts[0] === "actions"))
    return false;
  if (kind === "motionDock") return parts.length === 2 && parts[0] === "actions";
  return true;
}
function es3Reserved(word) {
  return /^(break|case|catch|continue|default|delete|do|else|finally|for|function|if|in|instanceof|new|return|switch|this|throw|try|typeof|var|void|while|with|abstract|boolean|byte|char|class|const|debugger|double|enum|export|extends|final|float|goto|implements|import|int|interface|long|native|package|private|protected|public|short|static|super|synchronized|throws|transient|volatile|null|true|false|undefined|prototype|constructor|__proto__)$/.test(
    word
  );
}
function packShapeProblem(op) {
  var pack = op.pack,
    match = PACK_ACTION_PATTERN.exec(op.action),
    i,
    file;
  if (!record(pack)) return "pack is missing.";
  if (
    !exactFields(
      pack,
      [
        "id",
        "fingerprint",
        "kind",
        "needs",
        "files",
        "call",
        "args",
        "params",
        "minTargets",
        "maxTargets"
      ].concat(own(pack, "run") ? ["run"] : [])
    )
  )
    return "pack has missing or unexpected fields.";
  if (!match || pack.id !== match[1]) return "pack.id does not match the action.";
  if (typeof pack.fingerprint !== "string" || !/^[0-9a-f]{64}$/.test(pack.fingerprint))
    return "pack.fingerprint is invalid.";
  if (pack.kind !== "pack" && pack.kind !== "motionDock") return "pack.kind is invalid.";
  if (!(pack.needs instanceof Array)) return "pack.needs is invalid.";
  for (i = 0; i < pack.needs.length; i += 1)
    if (pack.needs[i] !== "JSON" && pack.needs[i] !== "marks") return "pack.needs is invalid.";
  if (!(pack.files instanceof Array) || pack.files.length < 1 || pack.files.length > 32)
    return "pack.files is invalid.";
  for (i = 0; i < pack.files.length; i += 1) {
    file = pack.files[i];
    if (
      !record(file) ||
      !exactFields(file, ["path", "bytes", "modified"].concat(own(file, "run") ? ["run"] : [])) ||
      (own(file, "run") && file.run !== true) ||
      typeof file.path !== "string" ||
      !/^[A-Za-z]:[\\\/]/.test(file.path) ||
      !/\.(jsx|jsxbin)$/i.test(file.path) ||
      typeof file.bytes !== "number" ||
      Math.floor(file.bytes) !== file.bytes ||
      file.bytes < 0 ||
      typeof file.modified !== "number" ||
      Math.floor(file.modified) !== file.modified ||
      file.modified < 0
    )
      return "pack.files is invalid.";
  }
  if (
    pack.kind === "motionDock" &&
    (pack.files.length !== 1 || !/\.jsx$/i.test(pack.files[0].path))
  )
    return "Motion Dock packs load one host/actions.jsx file.";
  if (own(pack, "run")) {
    if (pack.kind !== "pack" || pack.call !== "" || !packRunFile(pack))
      return "pack.run must be one of the pack's run files, with an empty call.";
    if (pack.args !== "none" || !(pack.params instanceof Array) || pack.params.length > 0)
      return "pack.run actions take no params.";
  } else if (!packCallPath(pack.call, pack.kind)) return "pack.call is invalid.";
  if (pack.args !== "none" && pack.args !== "object" && pack.args !== "positional")
    return "pack.args is invalid.";
  if (!(pack.params instanceof Array) || pack.params.length > 32) return "pack.params is invalid.";
  for (i = 0; i < pack.params.length; i += 1)
    if (!record(pack.params[i]) || typeof pack.params[i].name !== "string")
      return "pack.params is invalid.";
  if (
    typeof pack.minTargets !== "number" ||
    typeof pack.maxTargets !== "number" ||
    Math.floor(pack.minTargets) !== pack.minTargets ||
    Math.floor(pack.maxTargets) !== pack.maxTargets ||
    pack.minTargets < 0 ||
    pack.maxTargets < pack.minTargets ||
    pack.maxTargets > 1000
  )
    return "pack.minTargets/maxTargets are invalid.";
  return "";
}
function packApproved(pack) {
  var text = packFileText(packsFolderPath() + "/approved.json"),
    list,
    i;
  if (text === null) return false;
  try {
    list = parseJson(text.replace(/^\uFEFF/, ""));
  } catch (ignore) {
    return false;
  }
  if (!(list instanceof Array)) return false;
  for (i = 0; i < list.length; i += 1)
    if (
      record(list[i]) &&
      list[i].id === pack.id &&
      list[i].fingerprint === pack.fingerprint &&
      list[i].enabled === true
    )
      return true;
  return false;
}
// Seconds: ExtendScript's File.modified does not keep milliseconds.
function packFilesProblem(pack) {
  var i, entry, file, modified;
  for (i = 0; i < pack.files.length; i += 1) {
    entry = pack.files[i];
    file = new File(entry.path);
    if (!file.exists) return entry.path + " is missing";
    modified = file.modified;
    if (
      file.length !== entry.bytes ||
      !(modified instanceof Date) ||
      Math.floor(modified.getTime() / 1000) !== Math.floor(entry.modified / 1000)
    )
      return file.displayName + " changed since it was approved";
  }
  return "";
}
// The owner-action shape the shared validation reads, after the pack checks.
function packContractAction(op, index) {
  var problem = packShapeProblem(op);
  if (problem !== "") batchFail("VALIDATION_FAILED", problem, index);
  if (op.ref !== null)
    batchFail("INVALID_VALUE", "Pack actions create no control layer; ref must be null.", index);
  if (!packApproved(op.pack))
    batchFail(
      "UNSUPPORTED",
      'Pack "' + op.pack.id + '" is not approved in the AE Motion Agent panel.',
      index
    );
  problem = packFilesProblem(op.pack);
  if (problem !== "")
    batchFail(
      "UNSUPPORTED",
      'Pack "' + op.pack.id + '": ' + problem + "; approve it again in the panel.",
      index
    );
  return {
    id: op.action,
    covered: true,
    params: op.pack.params,
    minTargets: op.pack.minTargets,
    maxTargets: op.pack.maxTargets
  };
}
function packMarkMatches(value, data) {
  var key;
  if (data === undefined || data === null) return true;
  if (!record(value)) return false;
  for (key in data) if (own(data, key) && value[key] !== data[key]) return false;
  return true;
}
// Motion Dock's `marks` API for custom tools, stored as one comment line per
// pack ("AEMotionAgentPack:<id> <json>") beside the user's own comment text.
function packMarks(packId) {
  var tag = "AEMotionAgentPack:" + packId;
  function lines(item) {
    var text = String(item.comment || "");
    return text === "" ? [] : text.split(/\r?\n/);
  }
  function find(list) {
    var i;
    for (i = 0; i < list.length; i += 1)
      if (list[i] === tag || list[i].indexOf(tag + " ") === 0) return i;
    return -1;
  }
  function get(item) {
    var list = lines(item),
      at = find(list),
      text;
    if (at < 0) return null;
    text = list[at].substring(tag.length + 1);
    if (text === "") return null;
    try {
      return parseJson(text);
    } catch (ignore) {
      return null;
    }
  }
  function has(item) {
    return find(lines(item)) >= 0;
  }
  return {
    set: function (item, data) {
      var list = lines(item),
        at = find(list),
        line = data === undefined || data === null ? tag : tag + " " + stringify(data);
      if (at >= 0) list[at] = line;
      else list[list.length] = line;
      item.comment = list.join("\n");
    },
    has: has,
    get: get,
    clear: function (item) {
      var list = lines(item),
        at = find(list);
      if (at < 0) return;
      list.splice(at, 1);
      item.comment = list.join("\n");
    },
    layers: function (comp, data) {
      var out = [],
        i,
        layer;
      for (i = 1; i <= comp.numLayers; i += 1) {
        layer = comp.layer(i);
        if (has(layer) && packMarkMatches(get(layer), data)) out[out.length] = layer;
      }
      return out;
    },
    items: function (data) {
      var out = [],
        i,
        item,
        p = project();
      for (i = 1; i <= p.numItems; i += 1) {
        item = p.item(i);
        if (has(item) && packMarkMatches(get(item), data)) out[out.length] = item;
      }
      return out;
    }
  };
}
function packJsonShim() {
  return {
    parse: function (text) {
      return parseJson(String(text));
    },
    stringify: function (value) {
      return stringify(value);
    }
  };
}
// Pack files must load at script top level: $.evalFile inside a host function
// keeps their declarations local (verified AE 26.5). The core's top-level host
// script asks packLoad first, runs $.evalFile itself when told "load", then
// reports packLoaded; runPackAction calls only a pack loaded this way.
function packLoadRequest(json) {
  var pack, problem;
  try {
    pack = parseJson(String(json));
  } catch (ignore) {
    return "refused: malformed pack";
  }
  if (!record(pack) || typeof pack.id !== "string") return "refused: malformed pack";
  problem = packShapeProblem({ action: "pack." + pack.id + ".load", pack: pack });
  if (problem !== "") return "refused: " + problem;
  if (!packApproved(pack)) return "refused: not approved";
  problem = packFilesProblem(pack);
  if (problem !== "") return "refused: " + problem;
  if (loadedPacks["$" + pack.id] && loadedPacks["$" + pack.id].fingerprint === pack.fingerprint)
    return "skip";
  return "load";
}
function packLoadedReport(json, actions) {
  var pack;
  if (packLoadRequest(json) !== "load") return "refused";
  pack = parseJson(String(json));
  if (pack.kind === "motionDock") {
    // Clear the global the tool's file declared, so tools do not share it.
    $.global["actions"] = undefined;
    if (!record(actions)) return "refused: no actions object";
  }
  loadedPacks["$" + pack.id] = {
    fingerprint: pack.fingerprint,
    actions: pack.kind === "motionDock" ? actions : null
  };
  return "ok";
}
// Helpers a pack asked for, in the global scope only while its action runs.
function packNeedsIn(pack) {
  var globals = $.global,
    saved = [],
    i,
    key;
  for (i = 0; i < pack.needs.length; i += 1) {
    key = pack.needs[i] === "JSON" ? "JSON" : "marks";
    if (key === "JSON" && typeof globals[key] !== "undefined") continue;
    saved[saved.length] = { key: key, had: own(globals, key), value: globals[key] };
    globals[key] = key === "JSON" ? packJsonShim() : packMarks(pack.id);
  }
  return saved;
}
function packNeedsOut(saved) {
  var globals = $.global,
    i;
  for (i = saved.length - 1; i >= 0; i -= 1) {
    if (saved[i].had) globals[saved[i].key] = saved[i].value;
    else if (!delete globals[saved[i].key]) globals[saved[i].key] = undefined;
  }
}
function packFunction(pack, entry) {
  var parts = pack.call.split("."),
    owner = $.global,
    i = 0,
    fn;
  if (pack.kind === "motionDock") {
    owner = entry.actions;
    i = 1;
  }
  for (; i < parts.length - 1; i += 1) {
    if (owner === null || owner === undefined) return null;
    owner = owner[parts[i]];
  }
  if (owner === null || owner === undefined) return null;
  fn = owner[parts[parts.length - 1]];
  return typeof fn === "function" ? { owner: owner, fn: fn } : null;
}
// Many scripts open their own undo group. AE nests groups (verified AE 26.5:
// begin/end inside the plan's group raises no warning), so a pack's own calls
// stay inside the plan's one undo step. app.beginUndoGroup cannot be replaced
// by a script (assignment is ignored), so there is no guard to add.
function packErrorText(error) {
  if (error && error.description) return String(error.description);
  if (error && error.message) return String(error.message);
  return String(error);
}
// Runs one approved pack action with the targets as the comp's selection; the
// batch restores the selection afterwards. Layers the action adds are reported
// as created (and get the ownership marker); the targets as changed.
function packRunFile(pack) {
  var i;
  if (typeof pack.run !== "string" || !(pack.files instanceof Array)) return false;
  for (i = 0; i < pack.files.length; i += 1)
    if (record(pack.files[i]) && pack.files[i].run === true && pack.files[i].path === pack.run)
      return true;
  return false;
}
// A run action runs the whole file inside this function, the way File >
// Scripts does: the script's own declarations stay local, which is what a
// self-contained script expects. It cannot return a refusal.
function runPackAction(comp, targets, op) {
  var pack = op.pack,
    entry,
    target,
    before = {},
    previous = project().activeItem,
    args = [],
    values,
    created = [],
    result,
    saved,
    i,
    name;
  if (packFilesProblem(pack) !== "")
    fail("UNSUPPORTED", 'Pack "' + pack.id + '" changed during the plan; approve it again.');
  entry = loadedPacks["$" + pack.id];
  if (!entry || entry.fingerprint !== pack.fingerprint)
    fail(
      "UNSUPPORTED",
      'Pack "' + pack.id + '" is not loaded; the AE Motion Agent panel loads approved packs.'
    );
  target = own(pack, "run") ? { run: pack.run } : packFunction(pack, entry);
  if (!target)
    fail("UNSUPPORTED", 'Pack "' + pack.id + '" does not define the function ' + pack.call + ".");
  for (i = 1; i <= comp.numLayers; i += 1) before["$" + comp.layer(i).id] = true;
  if (previous !== comp) comp.openInViewer();
  for (i = 1; i <= comp.numLayers; i += 1)
    if (comp.layer(i).selected) comp.layer(i).selected = false;
  for (i = 0; i < targets.length; i += 1) targets[i].selected = true;
  if (pack.args === "object") {
    values = {};
    for (i = 0; i < pack.params.length; i += 1) {
      name = pack.params[i].name;
      if (own(op.params, name)) values[name] = op.params[name];
    }
    args[0] = values;
  } else if (pack.args === "positional")
    for (i = 0; i < pack.params.length; i += 1) args[i] = op.params[pack.params[i].name];
  saved = packNeedsIn(pack);
  try {
    if (own(target, "run")) $.evalFile(new File(target.run));
    else result = target.fn.apply(target.owner, args);
  } catch (error) {
    fail("HOST_EXCEPTION", "Pack action " + op.action + " failed: " + packErrorText(error));
  } finally {
    packNeedsOut(saved);
    if (previous instanceof CompItem && previous !== comp) {
      try {
        previous.openInViewer();
      } catch (ignore) {}
    }
  }
  if (record(result) && result.success === false)
    fail(
      "UNSUPPORTED",
      "Pack action " +
        op.action +
        " refused: " +
        (result.error ? String(result.error) : "no reason given") +
        "."
    );
  for (i = 1; i <= comp.numLayers; i += 1)
    if (!own(before, "$" + comp.layer(i).id)) created[created.length] = comp.layer(i);
  return { createdLayers: created, changedLayers: targets };
}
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
  if (own(op, "pack") && !isPackAction(op.action))
    batchFail("VALIDATION_FAILED", "Only pack actions carry a pack.", index);
  action = isPackAction(op.action)
    ? packContractAction(op, index)
    : findContractOwnerAction(op.action);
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
    if (op.op === "createComp" && batch.compId !== null)
      batchFail("VALIDATION_FAILED", "Comp batches cannot create comps.", i);
    if (batch.compId === null && !listed(contract.batch.projectOperations, op.op))
      batchFail(
        "VALIDATION_FAILED",
        "Project-scoped batches contain only createComp, copyAnimation, copyEffects, recolor or createImage (with like).",
        i
      );
    names = ["op"];
    for (key in fields) if (own(fields, key)) names[names.length] = key;
    if (op.op === "ownerAction" && own(op, "pack")) names[names.length] = "pack";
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
    if (op.op === "setExpression") {
      if ((op.effect === null) !== op.property instanceof Array)
        batchFail(
          "INVALID_VALUE",
          "setExpression takes a transform property path, or an effect with a parameter name.",
          i
        );
      if (typeof op.expression === "string" && expressionTextProblem(op.expression) !== "")
        batchFail("UNSUPPORTED", "setExpression: " + expressionTextProblem(op.expression), i);
    }
    if (op.op === "applyPreset") {
      if (
        (op.effectRef !== null || op.name !== null || op.params.length > 0) &&
        (op.keep === null || op.keep.length !== 1)
      )
        batchFail(
          "INVALID_VALUE",
          "applyPreset names, refs or sets params of one kept effect: keep must list exactly one matchName.",
          i
        );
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
      if (
        op.op === "placeComp" &&
        op.above !== null &&
        own(op.above, "ref") &&
        !own(refs, "$" + op.above.ref)
      )
        batchFail("VALIDATION_FAILED", "Layer reference must be created before use.", i);
      if (op.op === "createImage") {
        if (op.position === null && op.like === null)
          batchFail("VALIDATION_FAILED", "createImage requires position unless like is given.", i);
        if (batch.compId === null) {
          if (op.like === null || !own(op.like, "compId"))
            batchFail(
              "VALIDATION_FAILED",
              "Project-targeted createImage requires like as {compId, id}.",
              i
            );
        } else if (op.like !== null) {
          if (own(op.like, "compId") && op.like.compId !== batch.compId)
            batchFail(
              "VALIDATION_FAILED",
              "Cross-comp createImage requires a project-targeted plan ({project: true, expectRevision}).",
              i
            );
          if (own(op.like, "ref") && !own(refs, "$" + op.like.ref))
            batchFail("VALIDATION_FAILED", "Layer reference must be created before use.", i);
        }
      }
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
      if (op.op === "copyAnimation" || op.op === "copyEffects") {
        validateCopyOperation(op, batch.compId, refs, i);
        continue;
      }
      if (op.op === "recolor") {
        validateRecolorOperation(op, batch.compId, refs, i);
        continue;
      }
      if (op.op === "fitFont") {
        for (j = 0; j < op.layers.length; j += 1)
          if (own(op.layers[j], "ref") && !own(refs, "$" + op.layers[j].ref))
            batchFail("VALIDATION_FAILED", "Layer reference must be created before use.", i);
        if (op.respace === true && op.layers.length < 2)
          batchFail("INVALID_VALUE", "fitFont with respace: true requires at least 2 layers.", i);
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
      if (op.op === "setExpression") {
        if (op.effect !== null) validateEffectOperation(op, refs, effectRefs, i);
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
    if ((op.op === "copyAnimation" || op.op === "copyEffects") && !(op.to instanceof Array))
      batchFail(
        "VALIDATION_FAILED",
        "Wildcard copy operations cannot share a batch with key retiming.",
        i
      );
    targets = [op.layer];
    if (op.op === "precompose" || op.op === "fitFont") targets = op.layers;
    if (op.op === "copyAnimation" || op.op === "copyEffects") targets = op.to;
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
function compHoldsUserLayers(sourceComp, seen) {
  var i, inner;
  if (!(sourceComp instanceof CompItem)) return false;
  seen = seen || {};
  if (own(seen, "$" + sourceComp.id)) return false;
  seen["$" + sourceComp.id] = true;
  for (i = 1; i <= sourceComp.numLayers; i += 1) {
    inner = sourceComp.layer(i);
    if (!ownedLayer(inner) || holdsUserLayers(inner, seen)) return true;
  }
  return false;
}
function holdsUserLayers(layer, seen) {
  return compHoldsUserLayers(layer ? layer.source : null, seen);
}
function findProjectItemById(itemId) {
  var p = project(),
    i,
    item;
  for (i = 1; i <= p.numItems; i += 1) {
    item = p.item(i);
    if (item && item.id === itemId) return item;
  }
  return null;
}
function compContainsComp(rootComp, targetCompId) {
  var maxDepth = contract.batch.limits.compNestDepth,
    maxComps = contract.batch.limits.compNestComps,
    visited = {},
    visitedCount = 0;
  function walk(current, depth) {
    var i, layer, src;
    if (current.id === targetCompId) return true;
    if (own(visited, "$" + current.id)) return false;
    if (depth > maxDepth)
      fail("LIMIT_EXCEEDED", "Composition nesting exceeds the safe cycle-check depth limit.");
    visitedCount += 1;
    if (visitedCount > maxComps)
      fail("LIMIT_EXCEEDED", "Composition nesting exceeds the safe cycle-check item limit.");
    visited["$" + current.id] = true;
    for (i = 1; i <= current.numLayers; i += 1) {
      layer = current.layer(i);
      src = layer ? layer.source : null;
      if (src instanceof CompItem && walk(src, depth + 1)) return true;
    }
    return false;
  }
  return walk(rootComp, 0);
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
var SKIPPED_COPY_GROUPS = [
  "ADBE Effect Built In Params",
  "ADBE Effect Mask Parade",
  "ADBE Layer Styles",
  "ADBE Mask Parade",
  "ADBE Audio Group",
  "ADBE Material Options Group",
  "ADBE Plane Options Group",
  "ADBE Extrsn Options Group"
];
function captureCompSelection(comp, compSelections) {
  var key = "$" + comp.id,
    ids = [],
    i;
  if (own(compSelections, key)) return;
  for (i = 0; i < comp.selectedLayers.length; i += 1) ids[ids.length] = comp.selectedLayers[i].id;
  compSelections[key] = { comp: comp, ids: ids };
}
function resolveCopySource(from, defaultComp, targetsMap, originsMap, deletedMap, compSelections) {
  var srcComp = defaultComp,
    ident,
    layer = null;
  if (typeof project().layerByID !== "function")
    fail("UNSUPPORTED", "Native layer ID lookup is unavailable.");
  if (own(from, "compId")) srcComp = getComp(from.compId);
  if (!srcComp) fail("COMP_NOT_FOUND", "Source composition is unavailable.");
  captureCompSelection(srcComp, compSelections);
  if (own(from, "ref")) {
    ident = "$ref:" + from.ref;
    if (own(deletedMap, ident))
      fail("LAYER_NOT_FOUND", "Source layer was deleted or precomposed earlier in this batch.");
    if (!own(targetsMap, ident)) fail("LAYER_NOT_FOUND", "Unknown source layer reference.");
    layer = targetsMap[ident];
    if (!layer && originsMap && own(originsMap, ident)) layer = originsMap[ident];
    return { comp: srcComp, layer: layer, refIdentity: ident };
  }
  if (defaultComp && srcComp.id === defaultComp.id && own(deletedMap, "$id:" + from.id))
    fail("LAYER_NOT_FOUND", "Source layer was deleted or precomposed earlier in this batch.");
  layer = project().layerByID(from.id);
  if (!layer || !layer.containingComp || layer.containingComp.id !== srcComp.id)
    fail("LAYER_NOT_FOUND", "Source layer is missing from comp " + srcComp.id + ".");
  if (layer.threeDLayer || layer instanceof CameraLayer || layer instanceof LightLayer)
    fail("UNSUPPORTED", "Copy operations support 2D layers only.");
  return { comp: srcComp, layer: layer, refIdentity: null };
}
function resolveCopyTargets(to, srcInfo, defaultComp, targetsMap, deletedMap, compSelections) {
  var resolved = [],
    srcId = srcInfo.layer ? srcInfo.layer.id : 0,
    hasWildcard,
    i,
    j,
    item,
    dstComp,
    dstLayer,
    ident,
    matches,
    candidate;
  if (to instanceof Array) {
    for (i = 0; i < to.length; i += 1) {
      item = to[i];
      dstComp = defaultComp;
      if (own(item, "compId")) dstComp = getComp(item.compId);
      if (!dstComp) fail("COMP_NOT_FOUND", "Target composition is unavailable.");
      captureCompSelection(dstComp, compSelections);
      if (own(item, "ref")) {
        ident = "$ref:" + item.ref;
        if (own(deletedMap, ident))
          fail("LAYER_NOT_FOUND", "Target layer was deleted or precomposed earlier in this batch.");
        if (!own(targetsMap, ident)) fail("LAYER_NOT_FOUND", "Unknown target layer reference.");
        dstLayer = targetsMap[ident];
        resolved[resolved.length] = { comp: dstComp, layer: dstLayer, refIdentity: ident };
      } else {
        if (defaultComp && dstComp.id === defaultComp.id && own(deletedMap, "$id:" + item.id))
          fail("LAYER_NOT_FOUND", "Target layer was deleted or precomposed earlier in this batch.");
        dstLayer = targetLayer(dstComp, { id: item.id }, false);
        if (srcId && dstLayer.id === srcId)
          fail("INVALID_VALUE", "Target layer cannot be the source layer itself.");
        targetsMap["$id:" + dstLayer.id] = dstLayer;
        resolved[resolved.length] = { comp: dstComp, layer: dstLayer, refIdentity: null };
      }
    }
    return resolved;
  }
  hasWildcard = to.match.indexOf("*") !== -1;
  for (i = 0; i < to.comps.length; i += 1) {
    dstComp = getComp(to.comps[i]);
    captureCompSelection(dstComp, compSelections);
    matches = [];
    for (j = 1; j <= dstComp.numLayers; j += 1) {
      candidate = dstComp.layer(j);
      if (srcId && candidate.id === srcId) continue;
      if (defaultComp && dstComp.id === defaultComp.id && own(deletedMap, "$id:" + candidate.id))
        continue;
      if (wildcardMatches(to.match, candidate.name)) matches[matches.length] = candidate;
    }
    if (matches.length === 0)
      fail(
        "INVALID_VALUE",
        'Pattern "' +
          to.match +
          '" matched 0 layers in comp "' +
          dstComp.name +
          '" (' +
          dstComp.id +
          ")."
      );
    if (matches.length > 1 && !hasWildcard)
      fail(
        "INVALID_VALUE",
        'Pattern "' +
          to.match +
          '" matched ' +
          matches.length +
          ' layers in comp "' +
          dstComp.name +
          '" (' +
          dstComp.id +
          "); a * wildcard is required for multiple matches."
      );
    for (j = 0; j < matches.length; j += 1) {
      candidate = matches[j];
      if (candidate.locked)
        fail("LAYER_LOCKED", 'Matched target layer "' + candidate.name + '" is locked.');
      if (
        candidate.threeDLayer ||
        candidate instanceof CameraLayer ||
        candidate instanceof LightLayer
      )
        fail("UNSUPPORTED", "Writes support 2D layers only.");
      if (defaultComp && dstComp.id === defaultComp.id)
        targetsMap["$id:" + candidate.id] = candidate;
      resolved[resolved.length] = { comp: dstComp, layer: candidate, refIdentity: null };
      if (resolved.length > contract.batch.copyLimits.maxTargets)
        fail(
          "LIMIT_EXCEEDED",
          "Pattern matched more than " + contract.batch.copyLimits.maxTargets + " target layers."
        );
    }
  }
  return resolved;
}
function resolvePropertyNode(root, pathString) {
  var parts = pathString.split("/"),
    current = root,
    i,
    k,
    seg,
    idx,
    found,
    count,
    child;
  for (i = 0; i < parts.length; i += 1) {
    if (!current || typeof current.property !== "function")
      fail("PROPERTY_NOT_FOUND", 'Property path "' + pathString + '" does not exist.');
    seg = parts[i];
    if (/^[1-9][0-9]*$/.test(seg)) {
      idx = parseInt(seg, 10);
      if (typeof current.numProperties === "number" && (idx < 1 || idx > current.numProperties))
        fail("PROPERTY_NOT_FOUND", 'Property path "' + pathString + '" does not exist.');
      child = current.property(idx);
      if (!child) fail("PROPERTY_NOT_FOUND", 'Property path "' + pathString + '" does not exist.');
      current = child;
    } else if (
      i > 0 &&
      typeof PropertyType !== "undefined" &&
      current.propertyType === PropertyType.INDEXED_GROUP &&
      typeof current.numProperties === "number"
    ) {
      found = null;
      count = 0;
      for (k = 1; k <= current.numProperties; k += 1) {
        child = current.property(k);
        if (child && child.matchName === seg) {
          found = child;
          count += 1;
        }
      }
      if (count === 0)
        fail("PROPERTY_NOT_FOUND", 'Property path "' + pathString + '" does not exist.');
      if (count > 1)
        fail(
          "INVALID_VALUE",
          'Ambiguous matchName "' + seg + '" in "' + pathString + '"; use a 1-based index.'
        );
      current = found;
    } else {
      found = current.property(seg);
      if (
        found &&
        found.matchName &&
        found.matchName !== seg &&
        found.matchName.indexOf("Stub ") !== 0
      )
        found = null;
      if (!found && typeof current.numProperties === "number") {
        for (k = 1; k <= current.numProperties; k += 1) {
          child = current.property(k);
          if (child && child.matchName === seg) {
            found = child;
            break;
          }
        }
      }
      if (!found) fail("PROPERTY_NOT_FOUND", 'Property path "' + pathString + '" does not exist.');
      current = found;
    }
  }
  return current;
}
function stubShapePropertyNames(matchName) {
  var s = contract.batch.shapes;
  if (matchName === s.rect) return [s.rectSize, s.rectRoundness, s.rectPosition];
  if (matchName === s.ellipse) return [s.ellipseSize, s.ellipsePosition];
  if (matchName === s.fill) return [s.fillColor, s.fillOpacity];
  if (matchName === s.stroke) return [s.strokeColor, s.strokeOpacity, s.strokeWidth];
  if (matchName === s.trimPaths) return [s.trimPathsStart, s.trimPathsEnd, s.trimPathsOffset];
  if (matchName === s.pathGroup) return [s.pathValue];
  if (matchName === s.polygon)
    return [
      s.polygonType,
      s.polygonPoints,
      s.polygonRadius,
      s.polygonPosition,
      s.polygonRotation,
      s.polygonRoundness
    ];
  return [];
}
function collectCopyPairs(srcLayer, dstLayer, pathString, out) {
  var srcTf, dstTf, srcPos, dstPos, srcSep, dstSep, tfNames, i, sNode, dNode;
  if (pathString === "ADBE Transform Group") {
    srcTf = srcLayer.property("ADBE Transform Group");
    dstTf = dstLayer.property("ADBE Transform Group");
    if (!srcTf || !dstTf) fail("PROPERTY_NOT_FOUND", "Transform group is unavailable.");
    srcPos = srcTf.property("ADBE Position");
    dstPos = dstTf.property("ADBE Position");
    srcSep = !!(srcPos && srcPos.isSeparationLeader && srcPos.dimensionsSeparated);
    dstSep = !!(dstPos && dstPos.isSeparationLeader && dstPos.dimensionsSeparated);
    if (srcSep !== dstSep)
      fail("UNSUPPORTED", "Position separated-dimensions state differs between source and target.");
    if (srcSep)
      tfNames = [
        "ADBE Anchor Point",
        "ADBE Position_0",
        "ADBE Position_1",
        "ADBE Scale",
        "ADBE Rotate Z",
        "ADBE Opacity"
      ];
    else
      tfNames = [
        "ADBE Anchor Point",
        "ADBE Position",
        "ADBE Scale",
        "ADBE Rotate Z",
        "ADBE Opacity"
      ];
    for (i = 0; i < tfNames.length; i += 1) {
      sNode = srcTf.property(tfNames[i]);
      dNode = dstTf.property(tfNames[i]);
      if (!sNode || !dNode)
        fail("PROPERTY_NOT_FOUND", "Transform property is unavailable: " + tfNames[i]);
      out[out.length] = {
        src: sNode,
        dst: dNode,
        path: "ADBE Transform Group/" + tfNames[i],
        explicit: false
      };
    }
    return;
  }
  sNode = resolvePropertyNode(srcLayer, pathString);
  dNode = resolvePropertyNode(dstLayer, pathString);
  function walk(sGroup, dGroup, curPath, isExplicit) {
    var k, sChild, dChild, names;
    if (sGroup.propertyType === PropertyType.PROPERTY) {
      if (dGroup.propertyType !== PropertyType.PROPERTY)
        fail("PROPERTY_NOT_FOUND", 'Target property kind mismatch at "' + curPath + '".');
      out[out.length] = { src: sGroup, dst: dGroup, path: curPath, explicit: isExplicit };
      return;
    }
    if (dGroup.propertyType === PropertyType.PROPERTY)
      fail("PROPERTY_NOT_FOUND", 'Target property kind mismatch at "' + curPath + '".');
    if (sGroup.matchName && dGroup.matchName && sGroup.matchName !== dGroup.matchName)
      fail("PROPERTY_NOT_FOUND", 'Target layer lacks matching structure at "' + curPath + '".');
    if (sGroup.matchName && listed(SKIPPED_COPY_GROUPS, sGroup.matchName)) return;
    if (typeof sGroup.numProperties === "number") {
      if (typeof dGroup.numProperties !== "number" || sGroup.numProperties !== dGroup.numProperties)
        fail("PROPERTY_NOT_FOUND", 'Target layer lacks matching structure at "' + curPath + '".');
      for (k = 1; k <= sGroup.numProperties; k += 1) {
        sChild = sGroup.property(k);
        dChild = dGroup.property(k);
        if (!sChild || !dChild || sChild.matchName !== dChild.matchName)
          fail("PROPERTY_NOT_FOUND", 'Target layer lacks matching structure at "' + curPath + '".');
        walk(sChild, dChild, curPath + "/" + sChild.matchName, false);
      }
      return;
    }
    // Stub shape groups in unit tests expose named properties without numProperties.
    if (sGroup.matchName === contract.batch.shapes.group) {
      sChild = sGroup.property(contract.batch.shapes.contents);
      dChild = dGroup.property(contract.batch.shapes.contents);
      if (!sChild || !dChild)
        fail("PROPERTY_NOT_FOUND", 'Target vector group lacks contents at "' + curPath + '".');
      walk(sChild, dChild, curPath + "/" + contract.batch.shapes.contents, false);
      return;
    }
    names = stubShapePropertyNames(sGroup.matchName);
    for (k = 0; k < names.length; k += 1) {
      sChild = sGroup.property(names[k]);
      dChild = dGroup.property(names[k]);
      if (sChild && dChild) walk(sChild, dChild, curPath + "/" + names[k], false);
    }
  }
  walk(sNode, dNode, pathString, true);
}
function convertTimingValue(seconds, dstComp, label) {
  var rawFrame = seconds / dstComp.frameDuration,
    rounded = Math.round(rawFrame),
    converted;
  if (Math.abs(rawFrame - rounded) > contract.batch.copyLimits.frameTolerance)
    fail(
      "INVALID_VALUE",
      "Source " +
        label +
        " does not align to a whole frame in comp " +
        dstComp.id +
        " (" +
        dstComp.frameRate +
        " fps)."
    );
  converted = rounded * dstComp.frameDuration;
  if (!boundedNumber(converted, -contract.batch.timingSeconds, contract.batch.timingSeconds))
    fail("INVALID_VALUE", "Copied timing exceeds native +/-10800-second bounds.");
  return converted;
}
function computeTargetTiming(srcLayer, dstComp) {
  var newStart = convertTimingValue(srcLayer.startTime, dstComp, "startTime"),
    newIn = convertTimingValue(srcLayer.inPoint, dstComp, "inPoint"),
    newOut = convertTimingValue(srcLayer.outPoint, dstComp, "outPoint");
  if (newIn >= newOut)
    fail("UNSUPPORTED", "Copying reversed or empty layer timing intervals is unsupported.");
  return { startTime: newStart, inPoint: newIn, outPoint: newOut };
}
function mapCopiedKeyTime(srcTime, srcStart, dstStart, dstComp, isRoving) {
  var rawTime = dstStart + (srcTime - srcStart),
    rawFrame = rawTime / dstComp.frameDuration,
    rounded = Math.round(rawFrame),
    mapped;
  if (!isRoving && Math.abs(rawFrame - rounded) > contract.batch.copyLimits.frameTolerance)
    fail(
      "INVALID_VALUE",
      "Key at source time " +
        Math.round(srcTime * 1000) / 1000 +
        "s lands at frame " +
        Math.round(rawFrame * 1000) / 1000 +
        " in comp " +
        dstComp.id +
        " (more than 0.01 frame between frames)."
    );
  mapped = isRoving ? rawTime : rounded * dstComp.frameDuration;
  if (!boundedNumber(mapped, -contract.batch.timingSeconds, contract.batch.timingSeconds))
    fail("INVALID_VALUE", "Copied key time exceeds native +/-10800-second bounds.");
  return mapped;
}
function cloneNativeValue(val) {
  if (val instanceof Array) return val.slice(0);
  return val;
}
function sameCopyValue(a, b) {
  var i;
  if (a instanceof Array) {
    if (!(b instanceof Array) || a.length !== b.length) return false;
    for (i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
    return true;
  }
  return (typeof a === "number" || typeof a === "boolean") && a === b;
}
function readStaticPropValue(prop) {
  if (prop.expressionEnabled && typeof prop.valueAtTime === "function")
    return cloneNativeValue(prop.valueAtTime(0, true));
  return cloneNativeValue(prop.value);
}
function snapshotKeyedProp(srcProp) {
  var spatial = spatialValue(srcProp),
    isText = srcProp.propertyValueType === PropertyValueType.TEXT_DOCUMENT,
    keys = [],
    k,
    roving,
    autoBez,
    inType,
    outType,
    inEase = null,
    outEase = null,
    entry;
  for (k = 1; k <= srcProp.numKeys; k += 1) {
    roving = spatial && !!srcProp.keyRoving(k);
    inType = srcProp.keyInInterpolationType(k);
    outType = srcProp.keyOutInterpolationType(k);
    autoBez = false;
    if (!isText) {
      autoBez = !!srcProp.keyTemporalAutoBezier(k);
      inEase = easeData(srcProp.keyInTemporalEase(k));
      outEase = easeData(srcProp.keyOutTemporalEase(k));
      if (
        !roving &&
        !autoBez &&
        ((inType === KeyframeInterpolationType.BEZIER && lowInfluence(inEase)) ||
          (outType === KeyframeInterpolationType.BEZIER && lowInfluence(outEase)))
      )
        fail(
          "UNSUPPORTED",
          "A Bezier key side has influence below 0.1, which AE scripting cannot write back."
        );
    }
    entry = {
      srcTime: srcProp.keyTime(k),
      value: cloneNativeValue(srcProp.keyValue(k)),
      inType: inType,
      outType: outType,
      isText: isText,
      inEase: inEase,
      outEase: outEase,
      continuous: isText ? false : !!srcProp.keyTemporalContinuous(k),
      automatic: autoBez,
      spatial: spatial,
      roving: roving,
      inTangent: spatial ? srcProp.keyInSpatialTangent(k).slice(0) : null,
      outTangent: spatial ? srcProp.keyOutSpatialTangent(k).slice(0) : null,
      spatialContinuous: spatial ? !!srcProp.keySpatialContinuous(k) : false,
      spatialAuto: spatial ? !!srcProp.keySpatialAutoBezier(k) : false
    };
    keys[keys.length] = entry;
  }
  return keys;
}
function writeCopiedKeys(dstProp, keySnapshots, targetTimes) {
  var spatial = spatialValue(dstProp),
    k,
    idx,
    snap;
  for (k = dstProp.numKeys; k >= 1; k -= 1) dstProp.removeKey(k);
  for (k = 0; k < keySnapshots.length; k += 1)
    dstProp.setValueAtTime(targetTimes[k], cloneNativeValue(keySnapshots[k].value));
  for (k = 0; k < keySnapshots.length; k += 1) {
    idx = k + 1;
    snap = keySnapshots[k];
    if (!snap.isText) {
      if (
        !snap.automatic &&
        !snap.roving &&
        (snap.inType === KeyframeInterpolationType.BEZIER ||
          snap.outType === KeyframeInterpolationType.BEZIER)
      ) {
        dstProp.setInterpolationTypeAtKey(
          idx,
          KeyframeInterpolationType.BEZIER,
          KeyframeInterpolationType.BEZIER
        );
        dstProp.setTemporalAutoBezierAtKey(idx, false);
        dstProp.setTemporalContinuousAtKey(idx, false);
        dstProp.setTemporalEaseAtKey(idx, retimeEase(snap.inEase, 1), retimeEase(snap.outEase, 1));
      }
      dstProp.setInterpolationTypeAtKey(idx, snap.inType, snap.outType);
      dstProp.setTemporalContinuousAtKey(idx, snap.continuous);
      dstProp.setTemporalAutoBezierAtKey(idx, snap.automatic);
    }
    if (spatial) {
      dstProp.setSpatialTangentsAtKey(idx, snap.inTangent.slice(0), snap.outTangent.slice(0));
      dstProp.setSpatialContinuousAtKey(idx, snap.spatialContinuous);
      dstProp.setSpatialAutoBezierAtKey(idx, snap.spatialAuto);
    }
  }
  if (spatial) {
    for (k = 0; k < keySnapshots.length; k += 1)
      if (keySnapshots[k].roving) dstProp.setRovingAtKey(k + 1, true);
  }
}
function checkAndPrepareCopyPair(pair, srcStart, dstStart, dstComp, dstLayerKey, keyBudgets) {
  var srcProp = pair.src,
    dstProp = pair.dst,
    sVal,
    dVal,
    canRead = true,
    snapshots,
    times,
    k,
    prevTime,
    mapped,
    budgetKey,
    totalKeys;
  if (!pair.explicit) {
    if (srcProp.matchName === "ADBE Marker") return null;
    if (srcProp.isSeparationLeader && srcProp.dimensionsSeparated) return null;
    if (!retimableValueType(srcProp.propertyValueType)) {
      if (srcProp.numKeys > 0)
        fail("UNSUPPORTED", 'Property "' + pair.path + '" has keys of an unsupported type.');
      return null;
    }
    if (srcProp.numKeys === 0) {
      if (srcProp.enabled === false || dstProp.enabled === false) return null;
      if (typeof dstProp.setValue !== "function") return null;
      try {
        sVal = readStaticPropValue(srcProp);
        dVal = dstProp.value;
      } catch (readErr) {
        canRead = false;
      }
      if (!canRead) return null;
    }
  } else {
    if (!retimableValueType(srcProp.propertyValueType))
      fail("UNSUPPORTED", 'Property "' + pair.path + '" has an unsupported value type.');
    if (srcProp.isSeparationLeader && srcProp.dimensionsSeparated)
      fail("UNSUPPORTED", "Separated Position must be addressed via Transform Group or X/Y.");
    if (typeof dstProp.setValue !== "function" || dstProp.enabled === false)
      fail("UNSUPPORTED", 'Target property "' + pair.path + '" is not writable.');
  }
  if (dstProp.expressionEnabled)
    fail("UNSUPPORTED", 'Expression-driven target property "' + pair.path + '" is not writable.');
  if (dstProp.isSeparationLeader && dstProp.dimensionsSeparated)
    fail("UNSUPPORTED", 'Target property "' + pair.path + '" has separated dimensions.');
  if (srcProp.propertyValueType !== dstProp.propertyValueType)
    fail("INVALID_VALUE", 'Property value type mismatch at "' + pair.path + '".');
  sVal = srcProp.numKeys > 0 ? srcProp.keyValue(1) : readStaticPropValue(srcProp);
  dVal = dstProp.numKeys > 0 ? dstProp.keyValue(1) : dstProp.value;
  if (
    sVal instanceof Array !== dVal instanceof Array ||
    (sVal instanceof Array && sVal.length !== dVal.length)
  )
    fail("INVALID_VALUE", 'Value dimensions differ at "' + pair.path + '".');
  // An unkeyed target that already holds the value needs no write. This also
  // keeps group copies off UI-hidden properties (3D materials, unused
  // options), which AE refuses to set (native-verified AE 26.5).
  if (srcProp.numKeys === 0 && dstProp.numKeys === 0 && sameCopyValue(sVal, dVal)) return null;
  if (srcProp.numKeys === 0)
    return { pair: pair, keyed: false, staticValue: sVal, keys: null, times: null };
  if (!dstProp.canVaryOverTime)
    fail("PROPERTY_NOT_ANIMATABLE", 'Target property "' + pair.path + '" cannot be animated.');
  if (typeof KeyframeEase !== "function")
    fail("UNSUPPORTED", "Native temporal easing is unavailable.");
  budgetKey = dstLayerKey + "|" + pair.path;
  totalKeys = (keyBudgets[budgetKey] || 0) + srcProp.numKeys;
  if (totalKeys > contract.batch.limits.keys)
    fail("LIMIT_EXCEEDED", "Too many keys for one property in this batch.");
  keyBudgets[budgetKey] = totalKeys;
  snapshots = snapshotKeyedProp(srcProp);
  times = [];
  prevTime = null;
  for (k = 0; k < snapshots.length; k += 1) {
    mapped = mapCopiedKeyTime(
      snapshots[k].srcTime,
      srcStart,
      dstStart,
      dstComp,
      snapshots[k].roving
    );
    if (prevTime !== null && mapped <= prevTime + 0.0000001)
      fail("INVALID_VALUE", "Copied keys would collide on one frame in comp " + dstComp.id + ".");
    prevTime = mapped;
    times[times.length] = mapped;
  }
  return { pair: pair, keyed: true, staticValue: null, keys: snapshots, times: times };
}
function hasCopiedProp(copiedProps, layerKey, propPath) {
  var prefix = layerKey + "/",
    key,
    rec;
  if (!copiedProps) return false;
  if (own(copiedProps, prefix + propPath)) return true;
  for (key in copiedProps) {
    if (!own(copiedProps, key) || key.indexOf(prefix) !== 0) continue;
    rec = key.substr(prefix.length);
    if (propPath.indexOf(rec + "/") === 0 || rec.indexOf(propPath + "/") === 0) return true;
  }
  return false;
}
// fitFont and centerAnchor read or write only these transform properties.
var PLACEMENT_PATHS = [
  "ADBE Transform Group/ADBE Anchor Point",
  "ADBE Transform Group/ADBE Position",
  "ADBE Transform Group/ADBE Position_0",
  "ADBE Transform Group/ADBE Position_1",
  "ADBE Transform Group/ADBE Scale",
  "ADBE Transform Group/ADBE Rotate Z"
];
function hasCopiedPlacement(copiedProps, layerKey) {
  var k;
  for (k = 0; k < PLACEMENT_PATHS.length; k += 1)
    if (hasCopiedProp(copiedProps, layerKey, PLACEMENT_PATHS[k])) return true;
  return false;
}
function hasCopiedLayer(copiedProps, layerKey) {
  var key;
  if (!copiedProps) return false;
  for (key in copiedProps)
    if (own(copiedProps, key) && key.indexOf(layerKey + "/") === 0) return true;
  return false;
}
function runCopyAnimation(
  op,
  defaultComp,
  targetsMap,
  originsMap,
  deletedMap,
  compSelections,
  timingModels,
  keyBudgets,
  copiedProps,
  mutate
) {
  var srcInfo = resolveCopySource(
      op.from,
      defaultComp,
      targetsMap,
      originsMap,
      deletedMap,
      compSelections
    ),
    dstList = resolveCopyTargets(
      op.to,
      srcInfo,
      defaultComp,
      targetsMap,
      deletedMap,
      compSelections
    ),
    plans = [],
    reports = [],
    i,
    j,
    p,
    dst,
    dstTiming,
    dstStart,
    srcStart,
    pairs,
    seenPaths,
    prepared,
    item,
    keyedCount,
    staticCount,
    keyTotal,
    exprItems,
    dstKey,
    copiedLayerKey;
  if (!srcInfo.layer) return [];
  srcStart = srcInfo.layer.startTime;
  if (srcInfo.refIdentity && timingModels && own(timingModels, srcInfo.refIdentity))
    srcStart = timingModels[srcInfo.refIdentity].startTime;
  for (i = 0; i < dstList.length; i += 1) {
    dst = dstList[i];
    if (defaultComp && dst.comp.id === defaultComp.id) {
      copiedLayerKey = dst.refIdentity ? dst.refIdentity : "$id:" + dst.layer.id;
    } else {
      copiedLayerKey =
        "$comp:" + dst.comp.id + ":id:" + (dst.layer ? dst.layer.id : dst.refIdentity);
    }
    if (!dst.layer) {
      if (op.timing && dst.refIdentity && timingModels) {
        dstTiming = computeTargetTiming(srcInfo.layer, dst.comp);
        timingModels[dst.refIdentity] = {
          startTime: dstTiming.startTime,
          inPoint: dstTiming.inPoint,
          outPoint: dstTiming.outPoint,
          shift: 0
        };
      }
      if (!mutate && copiedProps) {
        for (p = 0; p < op.properties.length; p += 1) {
          if (hasCopiedProp(copiedProps, copiedLayerKey, op.properties[p]))
            fail(
              "VALIDATION_FAILED",
              "Cannot write to a property copied earlier in this plan; split into a later plan."
            );
          copiedProps[copiedLayerKey + "/" + op.properties[p]] = true;
        }
      }
      continue;
    }
    dstTiming = null;
    if (op.timing) {
      if (dst.layer.inPoint >= dst.layer.outPoint)
        fail(
          "UNSUPPORTED",
          "Copying timing onto a layer with reversed or empty timing is unsupported."
        );
      dstTiming = computeTargetTiming(srcInfo.layer, dst.comp);
      dstStart = dstTiming.startTime;
      if (defaultComp && dst.comp.id === defaultComp.id && timingModels) {
        dstKey = dst.refIdentity ? dst.refIdentity : "$id:" + dst.layer.id;
        timingModels[dstKey] = {
          startTime: dstTiming.startTime,
          inPoint: dstTiming.inPoint,
          outPoint: dstTiming.outPoint,
          shift: dstTiming.startTime - dst.layer.startTime
        };
      }
    } else {
      dstStart = dst.layer.startTime;
      dstKey = dst.refIdentity ? dst.refIdentity : "$id:" + dst.layer.id;
      if (
        defaultComp &&
        dst.comp.id === defaultComp.id &&
        timingModels &&
        own(timingModels, dstKey)
      )
        dstStart = timingModels[dstKey].startTime;
    }
    pairs = [];
    for (p = 0; p < op.properties.length; p += 1)
      collectCopyPairs(srcInfo.layer, dst.layer, op.properties[p], pairs);
    seenPaths = {};
    prepared = [];
    dstKey = "$comp:" + dst.comp.id + ":id:" + dst.layer.id;
    for (j = 0; j < pairs.length; j += 1) {
      if (own(seenPaths, "$" + pairs[j].path)) continue;
      seenPaths["$" + pairs[j].path] = true;
      if (!mutate && copiedProps) {
        if (hasCopiedProp(copiedProps, copiedLayerKey, pairs[j].path))
          fail(
            "VALIDATION_FAILED",
            "Cannot write to a property copied earlier in this plan; split into a later plan."
          );
        copiedProps[copiedLayerKey + "/" + pairs[j].path] = true;
      }
      item = checkAndPrepareCopyPair(pairs[j], srcStart, dstStart, dst.comp, dstKey, keyBudgets);
      if (item) prepared[prepared.length] = item;
    }
    exprItems = [];
    if (op.expressions) {
      seenPaths = {};
      for (j = 0; j < pairs.length; j += 1) {
        if (own(seenPaths, "$" + pairs[j].path) || !pairs[j].src.expressionEnabled) continue;
        seenPaths["$" + pairs[j].path] = true;
        item = expressionTextProblem(pairs[j].src.expression);
        if (item !== "")
          fail("UNSUPPORTED", 'The expression on "' + pairs[j].path + '" is refused: ' + item);
        if (!pairs[j].dst.canSetExpression)
          fail("UNSUPPORTED", 'Target property "' + pairs[j].path + '" cannot take an expression.');
        exprItems[exprItems.length] = pairs[j];
      }
      if (exprItems.length > 0) requireExpressionEngine();
    }
    plans[plans.length] = {
      dst: dst,
      dstTiming: dstTiming,
      prepared: prepared,
      expressions: exprItems
    };
  }
  if (!mutate) return [];
  for (i = 0; i < plans.length; i += 1) {
    dst = plans[i].dst;
    dstTiming = plans[i].dstTiming;
    prepared = plans[i].prepared;
    if (dstTiming) {
      dst.layer.startTime = dstTiming.startTime;
      if (dst.layer.outPoint <= dstTiming.inPoint) dst.layer.outPoint = dstTiming.outPoint;
      dst.layer.inPoint = dstTiming.inPoint;
      dst.layer.outPoint = dstTiming.outPoint;
    }
    keyedCount = 0;
    staticCount = 0;
    keyTotal = 0;
    exprItems = plans[i].expressions;
    for (j = 0; j < prepared.length; j += 1) {
      item = prepared[j];
      if (item.keyed) {
        writeCopiedKeys(item.pair.dst, item.keys, item.times);
        keyedCount += 1;
        keyTotal += item.keys.length;
      } else {
        for (p = item.pair.dst.numKeys; p >= 1; p -= 1) item.pair.dst.removeKey(p);
        item.pair.dst.setValue(cloneNativeValue(item.staticValue));
        staticCount += 1;
      }
    }
    for (j = 0; j < exprItems.length; j += 1) {
      exprItems[j].dst.expression = exprItems[j].src.expression;
      evaluateExpressionOrRemove(exprItems[j].dst, dst.layer, dst.comp, "copyAnimation");
    }
    reports[reports.length] = {
      compId: dst.comp.id,
      layerId: dst.layer.id,
      keyedProperties: keyedCount,
      staticProperties: staticCount,
      keys: keyTotal,
      expressions: exprItems.length,
      timing: !!op.timing
    };
  }
  return reports;
}
function snapshotSourceEffectParams(group, srcLayer, srcComp, copyKeys, out) {
  var i, prop, vType, layerRef, srcIdx, refLayer, keys, staticVal, readable;
  for (i = 1; i <= group.numProperties; i += 1) {
    prop = group.property(i);
    if (!prop) continue;
    if (listed(contract.batch.effects.skippedGroups, prop.matchName)) continue;
    if (prop.propertyType !== PropertyType.PROPERTY) {
      snapshotSourceEffectParams(prop, srcLayer, srcComp, copyKeys, out);
      continue;
    }
    vType = prop.propertyValueType;
    if (!settableEffectParam(prop)) {
      if (copyKeys && prop.numKeys > 0)
        fail(
          "UNSUPPORTED",
          'Effect parameter "' + prop.name + '" has keyframes of an unsupported type.'
        );
      continue;
    }
    layerRef = null;
    keys = null;
    staticVal = null;
    readable = true;
    if (vType === PropertyValueType.LAYER_INDEX) {
      srcIdx = prop.value;
      if (typeof srcIdx === "number" && srcIdx >= 1 && srcIdx <= srcComp.numLayers) {
        refLayer = srcComp.layer(srcIdx);
        if (refLayer.id === srcLayer.id) layerRef = { self: true };
        else layerRef = { name: refLayer.name };
      } else {
        staticVal = 0;
      }
    } else if (copyKeys && prop.numKeys > 0) {
      if (typeof KeyframeEase !== "function")
        fail("UNSUPPORTED", "Native temporal easing is unavailable.");
      keys = snapshotKeyedProp(prop);
    } else {
      try {
        staticVal = readStaticPropValue(prop);
      } catch (readErr) {
        readable = false;
      }
      if (!readable) continue;
    }
    out[out.length] = {
      matchName: prop.matchName,
      name: prop.name,
      valueType: vType,
      enabled: prop.enabled !== false,
      layerRef: layerRef,
      staticValue: staticVal,
      keys: keys
    };
  }
}
function snapshotSourceEffects(srcLayer, srcComp, op, installed) {
  var parade = effectParade(srcLayer),
    indices = [],
    seenIdx = {},
    snapshots = [],
    i,
    j,
    sel,
    fx,
    matched,
    params;
  if (op.effects === null) {
    if (parade.numProperties === 0) fail("INVALID_VALUE", "Source layer has no effects to copy.");
    for (i = 1; i <= parade.numProperties; i += 1) indices[indices.length] = i;
  } else {
    for (i = 0; i < op.effects.length; i += 1) {
      sel = op.effects[i];
      if (typeof sel === "number") {
        if (sel < 1 || sel > parade.numProperties)
          fail("PROPERTY_NOT_FOUND", "Source effect index " + sel + " does not exist.");
        if (own(seenIdx, "$" + sel))
          fail("INVALID_VALUE", "Duplicate source effect selected in copyEffects.");
        seenIdx["$" + sel] = true;
        indices[indices.length] = sel;
      } else {
        matched = 0;
        for (j = 1; j <= parade.numProperties; j += 1) {
          fx = parade.property(j);
          if (fx.matchName !== sel) continue;
          if (own(seenIdx, "$" + j))
            fail("INVALID_VALUE", "Duplicate source effect selected in copyEffects.");
          seenIdx["$" + j] = true;
          indices[indices.length] = j;
          matched += 1;
        }
        if (matched === 0) fail("PROPERTY_NOT_FOUND", 'Source layer has no effect "' + sel + '".');
      }
    }
  }
  for (i = 0; i < indices.length; i += 1) {
    fx = parade.property(indices[i]);
    if (!listed(contract.batch.effects.matchNames, fx.matchName))
      fail(
        "UNSUPPORTED",
        'Effect "' + fx.matchName + '" is outside the supported catalog and cannot be copied.'
      );
    if (!own(installed, "$" + fx.matchName))
      fail("UNSUPPORTED", 'After Effects no longer lists effect "' + fx.matchName + '".');
    params = [];
    snapshotSourceEffectParams(fx, srcLayer, srcComp, op.keys !== false, params);
    snapshots[snapshots.length] = {
      matchName: fx.matchName,
      name: fx.name,
      enabled: !!fx.enabled,
      params: params
    };
  }
  return snapshots;
}
function resolveNamedLayerIndex(comp, layerName, paramName, deletedMap, isDefaultComp) {
  var matches = [],
    i,
    candidate;
  for (i = 1; i <= comp.numLayers; i += 1) {
    candidate = comp.layer(i);
    if (isDefaultComp && own(deletedMap, "$id:" + candidate.id)) continue;
    if (candidate.name === layerName) matches[matches.length] = candidate;
  }
  if (matches.length === 0)
    fail(
      "INVALID_VALUE",
      'Effect layer parameter "' +
        paramName +
        '" references layer "' +
        layerName +
        '", which was not found in comp "' +
        comp.name +
        '" (' +
        comp.id +
        ")."
    );
  if (matches.length > 1)
    fail(
      "INVALID_VALUE",
      'Effect layer parameter "' +
        paramName +
        '" is ambiguous: multiple layers named "' +
        layerName +
        '" exist in comp "' +
        comp.name +
        '" (' +
        comp.id +
        ")."
    );
  return matches[0].index;
}
function runCopyEffects(
  op,
  defaultComp,
  targetsMap,
  originsMap,
  deletedMap,
  compSelections,
  effectModels,
  effectTokens,
  timingModels,
  keyBudgets,
  effectOpsState,
  installed,
  copiedEffects,
  mutate
) {
  var srcInfo = resolveCopySource(
      op.from,
      defaultComp,
      targetsMap,
      originsMap,
      deletedMap,
      compSelections
    ),
    dstList = resolveCopyTargets(
      op.to,
      srcInfo,
      defaultComp,
      targetsMap,
      deletedMap,
      compSelections
    ),
    fxSnapshots,
    replaceNames = {},
    targetPlans = [],
    reports = [],
    srcStart,
    srcIdent,
    srcEffectKey,
    dstEffectKey,
    i,
    j,
    p,
    k,
    dst,
    dstParade,
    dstIdent,
    slots,
    survivingCount,
    dstStart,
    fxSnap,
    pSnap,
    preparedFx,
    preparedParams,
    resolvedLayerIdx,
    times,
    prevTime,
    mapped,
    budgetKey,
    totalKeys,
    removedCount,
    addedIndex,
    addedFx,
    dstProp,
    paramCount,
    keyCount,
    tokens;
  if (!mutate && defaultComp && srcInfo.comp && srcInfo.comp.id === defaultComp.id) {
    srcIdent = srcInfo.refIdentity ? srcInfo.refIdentity : "$id:" + srcInfo.layer.id;
    if (effectModels && own(effectModels, srcIdent) && effectModels[srcIdent].sealed)
      fail("UNSUPPORTED", sealedEffectsMessage());
  }
  if (!mutate && copiedEffects && srcInfo.comp) {
    if (defaultComp && srcInfo.comp.id === defaultComp.id) {
      srcEffectKey = srcInfo.refIdentity ? srcInfo.refIdentity : "$id:" + srcInfo.layer.id;
    } else {
      srcEffectKey =
        "$comp:" +
        srcInfo.comp.id +
        ":id:" +
        (srcInfo.layer ? srcInfo.layer.id : srcInfo.refIdentity);
    }
    if (own(copiedEffects, srcEffectKey))
      fail(
        "VALIDATION_FAILED",
        "Cannot copy effects from a layer written by copyEffects in the same plan; split into a later plan."
      );
  }
  if (!srcInfo.layer) return [];
  fxSnapshots = snapshotSourceEffects(srcInfo.layer, srcInfo.comp, op, installed);
  effectOpsState.count += dstList.length * fxSnapshots.length;
  if (effectOpsState.count > contract.batch.limits.effectOperations)
    fail("LIMIT_EXCEEDED", "Too many effect operations in one batch.");
  for (i = 0; i < fxSnapshots.length; i += 1) replaceNames["$" + fxSnapshots[i].matchName] = true;
  srcStart = srcInfo.layer.startTime;
  if (srcInfo.refIdentity && timingModels && own(timingModels, srcInfo.refIdentity))
    srcStart = timingModels[srcInfo.refIdentity].startTime;
  for (i = 0; i < dstList.length; i += 1) {
    dst = dstList[i];
    dstIdent = dst.refIdentity ? dst.refIdentity : "$id:" + dst.layer.id;
    if (!mutate && defaultComp && dst.comp.id === defaultComp.id) {
      if (effectModels && own(effectModels, dstIdent) && effectModels[dstIdent].sealed)
        fail("UNSUPPORTED", sealedEffectsMessage());
    }
    if (!mutate && copiedEffects) {
      if (defaultComp && dst.comp.id === defaultComp.id) {
        dstEffectKey = dstIdent;
      } else {
        dstEffectKey =
          "$comp:" + dst.comp.id + ":id:" + (dst.layer ? dst.layer.id : dst.refIdentity);
      }
      if (own(copiedEffects, dstEffectKey))
        fail(
          "VALIDATION_FAILED",
          "Cannot edit effects on a layer written by copyEffects in the same plan; split into a later plan."
        );
      copiedEffects[dstEffectKey] = true;
    }
    if (!dst.layer) {
      if (effectModels && own(effectModels, dstIdent) && effectModels[dstIdent] instanceof Array) {
        slots = effectModels[dstIdent];
        if (op.replace) {
          for (j = slots.length - 1; j >= 0; j -= 1)
            if (own(replaceNames, "$" + slots[j].matchName)) slots.splice(j, 1);
        }
        if (slots.length + fxSnapshots.length > contract.batch.limits.effectsPerLayer)
          fail("LIMIT_EXCEEDED", "A layer holds at most 16 effects after copyEffects.");
        for (j = 0; j < fxSnapshots.length; j += 1)
          slots[slots.length] = { token: "-", matchName: fxSnapshots[j].matchName, nativeIndex: 0 };
      }
      continue;
    }
    dstParade = effectParade(dst.layer);
    if (dstParade.numProperties > contract.batch.limits.inspectEffects)
      fail("LIMIT_EXCEEDED", "Target layer exceeds the inspected effect bound.");
    for (j = 0; j < fxSnapshots.length; j += 1)
      if (!dstParade.canAddProperty(fxSnapshots[j].matchName))
        fail("UNSUPPORTED", "Target layer cannot hold effect " + fxSnapshots[j].matchName + ".");
    if (!mutate && defaultComp && dst.comp.id === defaultComp.id && effectModels) {
      if (!own(effectModels, dstIdent)) effectModels[dstIdent] = nativeEffectSlots(dst.layer);
      slots = effectModels[dstIdent];
      if (op.replace) {
        for (j = slots.length - 1; j >= 0; j -= 1)
          if (own(replaceNames, "$" + slots[j].matchName)) slots.splice(j, 1);
      }
      survivingCount = slots.length;
      for (j = 0; j < fxSnapshots.length; j += 1)
        slots[slots.length] = { token: "-", matchName: fxSnapshots[j].matchName, nativeIndex: 0 };
    } else {
      survivingCount = 0;
      for (j = 1; j <= dstParade.numProperties; j += 1) {
        if (op.replace && own(replaceNames, "$" + dstParade.property(j).matchName)) continue;
        survivingCount += 1;
      }
    }
    if (survivingCount + fxSnapshots.length > contract.batch.limits.effectsPerLayer)
      fail("LIMIT_EXCEEDED", "A layer holds at most 16 effects after copyEffects.");
    dstStart = dst.layer.startTime;
    if (
      defaultComp &&
      dst.comp.id === defaultComp.id &&
      timingModels &&
      own(timingModels, dstIdent)
    )
      dstStart = timingModels[dstIdent].startTime;
    preparedFx = [];
    for (j = 0; j < fxSnapshots.length; j += 1) {
      fxSnap = fxSnapshots[j];
      preparedParams = [];
      for (p = 0; p < fxSnap.params.length; p += 1) {
        pSnap = fxSnap.params[p];
        resolvedLayerIdx = null;
        times = null;
        if (pSnap.layerRef !== null) {
          if (pSnap.layerRef.self === true) resolvedLayerIdx = -1;
          else
            resolvedLayerIdx = resolveNamedLayerIndex(
              dst.comp,
              pSnap.layerRef.name,
              pSnap.name,
              deletedMap,
              !!(defaultComp && dst.comp.id === defaultComp.id)
            );
        } else if (pSnap.keys !== null) {
          budgetKey =
            "$comp:" + dst.comp.id + ":id:" + dst.layer.id + "|fx:" + j + ":" + pSnap.matchName;
          totalKeys = (keyBudgets[budgetKey] || 0) + pSnap.keys.length;
          if (totalKeys > contract.batch.limits.keys)
            fail("LIMIT_EXCEEDED", "Too many keys for one property in this batch.");
          keyBudgets[budgetKey] = totalKeys;
          times = [];
          prevTime = null;
          for (k = 0; k < pSnap.keys.length; k += 1) {
            mapped = mapCopiedKeyTime(
              pSnap.keys[k].srcTime,
              srcStart,
              dstStart,
              dst.comp,
              pSnap.keys[k].roving
            );
            if (prevTime !== null && mapped <= prevTime + 0.0000001)
              fail(
                "INVALID_VALUE",
                "Copied effect keys would collide on one frame in comp " + dst.comp.id + "."
              );
            prevTime = mapped;
            times[times.length] = mapped;
          }
        }
        preparedParams[preparedParams.length] = {
          snap: pSnap,
          resolvedLayerIdx: resolvedLayerIdx,
          times: times
        };
      }
      preparedFx[preparedFx.length] = { fx: fxSnap, params: preparedParams };
    }
    targetPlans[targetPlans.length] = { dst: dst, dstIdent: dstIdent, effects: preparedFx };
  }
  if (!mutate) return [];
  for (i = 0; i < targetPlans.length; i += 1) {
    dst = targetPlans[i].dst;
    dstIdent = targetPlans[i].dstIdent;
    preparedFx = targetPlans[i].effects;
    tokens = null;
    if (defaultComp && dst.comp.id === defaultComp.id && effectTokens) {
      if (!own(effectTokens, dstIdent)) {
        effectTokens[dstIdent] = [];
        for (j = 1; j <= effectParade(dst.layer).numProperties; j += 1)
          effectTokens[dstIdent][j - 1] = dst.refIdentity ? "-" : "i:" + j;
      }
      tokens = effectTokens[dstIdent];
    }
    removedCount = 0;
    if (op.replace) {
      for (j = effectParade(dst.layer).numProperties; j >= 1; j -= 1) {
        if (own(replaceNames, "$" + effectParade(dst.layer).property(j).matchName)) {
          effectParade(dst.layer).property(j).remove();
          if (tokens) tokens.splice(j - 1, 1);
          removedCount += 1;
        }
      }
    }
    paramCount = 0;
    keyCount = 0;
    for (j = 0; j < preparedFx.length; j += 1) {
      fxSnap = preparedFx[j].fx;
      preparedParams = preparedFx[j].params;
      effectParade(dst.layer).addProperty(fxSnap.matchName);
      addedIndex = effectParade(dst.layer).numProperties;
      if (fxSnap.name) effectParade(dst.layer).property(addedIndex).name = fxSnap.name;
      effectParade(dst.layer).property(addedIndex).enabled = fxSnap.enabled;
      if (tokens) tokens[tokens.length] = "-";
      for (p = 0; p < preparedParams.length; p += 1) {
        addedFx = effectParade(dst.layer).property(addedIndex);
        pSnap = preparedParams[p].snap;
        dstProp = findEffectParam(addedFx, pSnap.matchName);
        if (!dstProp) continue;
        if (preparedParams[p].resolvedLayerIdx !== null) {
          dstProp.setValue(
            preparedParams[p].resolvedLayerIdx === -1
              ? dst.layer.index
              : preparedParams[p].resolvedLayerIdx
          );
          paramCount += 1;
        } else if (pSnap.keys !== null) {
          writeCopiedKeys(dstProp, pSnap.keys, preparedParams[p].times);
          paramCount += 1;
          keyCount += pSnap.keys.length;
        } else {
          if (!pSnap.enabled && dstProp.enabled === false) continue;
          dstProp.setValue(cloneNativeValue(pSnap.staticValue));
          paramCount += 1;
        }
      }
    }
    reports[reports.length] = {
      compId: dst.comp.id,
      layerId: dst.layer.id,
      effects: preparedFx.length,
      removedEffects: removedCount,
      params: paramCount,
      keys: keyCount
    };
  }
  return reports;
}
function preflightBatch(batch) {
  var comp = getComp(batch.compId),
    targets = {},
    origins = {},
    originalLayers = {},
    fonts = {},
    placedComps = {},
    createdTypes = {},
    models = {},
    keyStates = {},
    timingModels = {},
    vectorModels = {},
    effectModels = {},
    expressionModels = {},
    markerModels = {},
    compSelections = {},
    copyKeyBudgets = {},
    copiedProps = {},
    copiedEffects = {},
    effectOpsState = { count: 0 },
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
    likeIdent,
    sourceItem,
    aboveIdent,
    aboveLayer,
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
        if (op.op === "createImage") {
          preflightImage(op);
          if (op.like !== null)
            preflightImageLike(op, comp, targets, origins, deleted, compSelections);
        }
        if (op.op === "placeComp") {
          if (typeof comp.layers.add !== "function")
            fail("UNSUPPORTED", "Native comp placement is unavailable.");
          sourceItem = findProjectItemById(op.comp);
          if (!sourceItem) fail("COMP_NOT_FOUND", "The requested source comp does not exist.");
          if (!(sourceItem instanceof CompItem))
            fail("INVALID_VALUE", "placeComp target item is not a composition.");
          if (sourceItem.id === comp.id)
            fail("UNSUPPORTED", "Cannot place a composition inside itself.");
          if (compContainsComp(sourceItem, comp.id))
            fail("UNSUPPORTED", "Cannot place a composition that contains the target composition.");
          if (op.startFrame * comp.frameDuration >= comp.duration - 0.0000001)
            fail("INVALID_VALUE", "placeComp startFrame must be inside the comp duration.");
          if (op.above !== null) {
            aboveIdent = targetIdentity(op.above);
            if (own(deleted, aboveIdent))
              fail(
                "LAYER_NOT_FOUND",
                "The above layer was deleted or precomposed earlier in this batch."
              );
            if (own(op.above, "id")) {
              aboveLayer = project().layerByID(op.above.id);
              if (
                !aboveLayer ||
                !aboveLayer.containingComp ||
                aboveLayer.containingComp.id !== comp.id
              )
                fail("LAYER_NOT_FOUND", "The above layer is not in the target comp.");
              targets[aboveIdent] = aboveLayer;
            } else if (!own(targets, aboveIdent)) {
              fail("VALIDATION_FAILED", "Layer reference must be created before use.");
            }
          }
          placedComps["$" + op.ref] = sourceItem;
          if (compHoldsUserLayers(sourceItem)) userContent["$ref:" + op.ref] = true;
        }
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
        if (op.op === "createImage" && op.like !== null) {
          likeIdent = targetIdentity(op.like);
          graph["$ref:" + op.ref] = own(graph, likeIdent) ? graph[likeIdent] : null;
          if (own(mattes, likeIdent)) mattes["$ref:" + op.ref] = mattes[likeIdent];
        } else {
          graph["$ref:" + op.ref] = null;
        }
        createdTypes["$ref:" + op.ref] = op.op;
        vectorModels["$ref:" + op.ref] = createdVectorNodes(op);
        effectModels["$ref:" + op.ref] = [];
        timingModels["$ref:" + op.ref] =
          op.op === "placeComp"
            ? {
                startTime: op.startFrame * comp.frameDuration,
                inPoint: op.startFrame * comp.frameDuration,
                outPoint: op.startFrame * comp.frameDuration + sourceItem.duration,
                shift: 0
              }
            : {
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
        if (!isPackAction(op.action) && !own(ownerActionHandlers, op.action))
          fail("UNSUPPORTED", 'Owner action "' + op.action + '" has no host handler.');
        for (j = 0; j < op.targets.length; j += 1) resolve(op.targets[j]);
        if (!isPackAction(op.action)) layerCount += 1;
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
      if (op.op === "copyAnimation") {
        runCopyAnimation(
          op,
          comp,
          targets,
          origins,
          deleted,
          compSelections,
          timingModels,
          copyKeyBudgets,
          copiedProps,
          false
        );
        continue;
      }
      if (op.op === "copyEffects") {
        if (installed === null) installed = installedEffects();
        runCopyEffects(
          op,
          comp,
          targets,
          origins,
          deleted,
          compSelections,
          effectModels,
          null,
          timingModels,
          copyKeyBudgets,
          effectOpsState,
          installed,
          copiedEffects,
          false
        );
        continue;
      }
      if (op.op === "recolor") {
        runRecolor(op, comp, targets, deleted, compSelections, null, false);
        continue;
      }
      if (op.op === "fitFont") {
        if (op.frame * comp.frameDuration >= comp.duration - 0.0000001)
          fail("INVALID_VALUE", "fitFont frame must be inside the comp duration.");
        fonts["$op:" + i] = installedFont(op.font);
        for (j = 0; j < op.layers.length; j += 1) {
          if (hasCopiedPlacement(copiedProps, targetIdentity(op.layers[j])))
            fail(
              "VALIDATION_FAILED",
              "Cannot run fitFont on a layer written by copyAnimation in the same plan; split into a later plan."
            );
        }
        preflightFitFont(op, comp, targets, createdTypes, deleted, models, expressionModels);
        continue;
      }
      identity = targetIdentity(op.layer);
      layer = resolve(op.layer);
      if (op.op === "offsetKeys" || op.op === "scaleKeyTiming") {
        if (op.properties && op.properties.length > 0) {
          for (j = 0; j < op.properties.length; j += 1) {
            if (hasCopiedProp(copiedProps, identity, op.properties[j].join("/")))
              fail(
                "VALIDATION_FAILED",
                "Cannot retime a property written by copyAnimation in the same plan; split into a later plan."
              );
          }
        } else if (hasCopiedLayer(copiedProps, identity)) {
          fail(
            "VALIDATION_FAILED",
            "Cannot retime a layer written by copyAnimation in the same plan; split into a later plan."
          );
        }
        retimeTargets(layer, op, comp);
        continue;
      }
      if (op.op === "setExpression") {
        if (op.effect === null && hasCopiedProp(copiedProps, identity, op.property.join("/")))
          fail(
            "VALIDATION_FAILED",
            "Cannot edit a property written by copyAnimation in the same plan; split into a later plan."
          );
        if (op.effect !== null) {
          if (own(copiedEffects, identity))
            fail(
              "VALIDATION_FAILED",
              "Cannot edit effects on a layer written by copyEffects in the same plan; split into a later plan."
            );
          effectModels[identity] = ensureEffectModel(effectModels, identity, op, layer);
          if (typeof effectModels[identity] === "string")
            fail(
              "UNSUPPORTED",
              "The effects of this layer are not modelled; inspect it after the plan."
            );
        }
        preflightExpression(
          op,
          // A same-plan duplicate reads its unchanged native origin, like other models.
          !layer && op.effect === null && own(origins, identity) ? origins[identity] : layer,
          op.effect === null ? null : effectModels[identity],
          expressionModels,
          identity
        );
        continue;
      }
      if (listed(contract.batch.effectOperations, op.op)) {
        if (own(copiedEffects, identity))
          fail(
            "VALIDATION_FAILED",
            "Cannot edit effects on a layer written by copyEffects in the same plan; split into a later plan."
          );
        effectOpsState.count += 1;
        if (effectOpsState.count > contract.batch.limits.effectOperations)
          fail("LIMIT_EXCEEDED", "Too many effect operations in one batch.");
        effectModels[identity] = ensureEffectModel(effectModels, identity, op, layer);
        if (
          installed === null &&
          (op.op === "addEffect" || (op.op === "applyPreset" && op.keep !== null))
        )
          installed = installedEffects();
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
        for (key in expressionModels)
          if (own(expressionModels, key) && key.indexOf(identity + "/") === 0)
            expressionModels[cloneIdentity + key.substr(identity.length)] = expressionModels[key];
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
        if (hasCopiedPlacement(copiedProps, identity))
          fail(
            "VALIDATION_FAILED",
            "Cannot run centerAnchor on a layer written by copyAnimation in the same plan; split into a later plan."
          );
        preflightCenterAnchor(layer, identity, models, expressionModels);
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
      if (hasCopiedProp(copiedProps, identity, op.path.join("/")))
        fail(
          "VALIDATION_FAILED",
          "Cannot edit a property written by copyAnimation in the same plan; split into a later plan."
        );
      if (own(expressionModels, identity + "/" + op.path.join("/")))
        if (expressionModels[identity + "/" + op.path.join("/")])
          fail("UNSUPPORTED", "Expression-driven properties are not writable.");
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
    placedComps: placedComps,
    selections: selections,
    compSelections: compSelections,
    installed: installed,
    originalItems: originalItems
  };
}
function preflightProject(batch) {
  var compSelections = {},
    targets = {},
    copyKeyBudgets = {},
    copiedProps = {},
    copiedEffects = {},
    effectOpsState = { count: 0 },
    installed = null,
    originalItems = null,
    compLayerCounts = {},
    likeInfo,
    compKey,
    i,
    j,
    op;
  if (projectRevision() !== batch.expectRevision)
    fail("STALE_STATE", "The project changed since inspection. Inspect again.");
  for (i = 0; i < batch.operations.length; i += 1) {
    op = batch.operations[i];
    try {
      if (op.op === "createComp") {
        if (typeof project().items.addComp !== "function")
          fail("UNSUPPORTED", "Native comp creation is unavailable.");
      } else if (op.op === "createImage") {
        preflightImage(op);
        likeInfo = preflightImageLike(op, null, targets, null, {}, compSelections);
        if (
          !boundedNumber(likeInfo.comp.pixelAspect, 0.01, 100) ||
          !boundedNumber(likeInfo.comp.duration, 0.000001, 10800)
        )
          fail("INVALID_VALUE", "Invalid native comp timing or pixel aspect.");
        compKey = "$" + likeInfo.comp.id;
        if (!own(compLayerCounts, compKey)) compLayerCounts[compKey] = likeInfo.comp.numLayers;
        compLayerCounts[compKey] += 1;
        if (compLayerCounts[compKey] > contract.limits.inspectLayers)
          fail("LIMIT_EXCEEDED", "Created layers would exceed the comp state-fencing limit.");
        if (!originalItems) {
          if (project().numItems > contract.batch.limits.sourceInventory)
            fail("LIMIT_EXCEEDED", "Project exceeds the safe source-creation inventory limit.");
          originalItems = {};
          originalItems["$" + project().rootFolder.id] = true;
          for (j = 1; j <= project().numItems; j += 1)
            originalItems["$" + project().item(j).id] = true;
        }
      } else if (op.op === "copyAnimation") {
        runCopyAnimation(
          op,
          null,
          targets,
          null,
          {},
          compSelections,
          null,
          copyKeyBudgets,
          copiedProps,
          false
        );
      } else if (op.op === "copyEffects") {
        if (installed === null) installed = installedEffects();
        runCopyEffects(
          op,
          null,
          targets,
          null,
          {},
          compSelections,
          null,
          null,
          null,
          copyKeyBudgets,
          effectOpsState,
          installed,
          copiedEffects,
          false
        );
      } else if (op.op === "recolor") {
        runRecolor(op, null, targets, {}, compSelections, null, false);
      }
    } catch (error) {
      error.operationIndex = i;
      throw error;
    }
  }
  return {
    comp: null,
    targets: targets,
    originalLayers: {},
    fonts: {},
    selections: [],
    compSelections: compSelections,
    installed: installed,
    originalItems: originalItems
  };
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
function preflightImageLike(op, defaultComp, targetsMap, originsMap, deletedMap, compSelections) {
  var info = resolveCopySource(
      op.like,
      defaultComp,
      targetsMap,
      originsMap,
      deletedMap,
      compSelections
    ),
    src = info.layer,
    tf,
    pos,
    names,
    i,
    prop;
  if (!src) return info;
  if (src.inPoint >= src.outPoint)
    fail("UNSUPPORTED", "createImage like refuses reversed or empty layer timing intervals.");
  if (typeof src.stretch === "number" && src.stretch < 0)
    fail("UNSUPPORTED", "createImage like refuses negative layer stretch.");
  tf = src.property("ADBE Transform Group");
  if (!tf) fail("PROPERTY_NOT_FOUND", "The like layer has no Transform Group.");
  names = ["ADBE Anchor Point", "ADBE Scale", "ADBE Rotate Z", "ADBE Opacity"];
  if (op.position === null) {
    pos = tf.property("ADBE Position");
    if (pos && pos.dimensionsSeparated) {
      names[names.length] = "ADBE Position_0";
      names[names.length] = "ADBE Position_1";
    } else {
      names[names.length] = "ADBE Position";
    }
  }
  for (i = 0; i < names.length; i += 1) {
    if (names[i] === "ADBE Scale" && op.fit[0] > 0) continue;
    prop = tf.property(names[i]);
    if (prop && prop.numKeys > 0) {
      if (typeof KeyframeEase !== "function")
        fail("UNSUPPORTED", "Native temporal easing is unavailable.");
      snapshotKeyedProp(prop);
    }
  }
  return info;
}
function scaleEaseData(eases, factor) {
  var out = [],
    i;
  if (!eases) return null;
  for (i = 0; i < eases.length; i += 1)
    out[out.length] = { speed: eases[i].speed * factor, influence: eases[i].influence };
  return out;
}
function scaleVectorXY(arr, mul) {
  var out = arr.slice(0);
  if (out.length >= 1) out[0] = out[0] * mul;
  if (out.length >= 2) out[1] = out[1] * mul;
  return out;
}
function scaleVectorAll(arr, mul) {
  var out = [],
    i;
  for (i = 0; i < arr.length; i += 1) out[out.length] = arr[i] * mul;
  return out;
}
function mapAnchorVector(arr, anchorInfo) {
  var out = arr.slice(0);
  if (out.length >= 1)
    out[0] = anchorInfo.newCx + (out[0] - anchorInfo.likeCx) * anchorInfo.invFactor;
  if (out.length >= 2)
    out[1] = anchorInfo.newCy + (out[1] - anchorInfo.likeCy) * anchorInfo.invFactor;
  return out;
}
function copyLikeTransformProp(srcProp, dstProp, scaleMul, anchorInfo) {
  var val, snaps, times, k;
  if (!srcProp || !dstProp) return;
  if (srcProp.numKeys === 0) {
    val = readStaticPropValue(srcProp);
    if (scaleMul !== null && val instanceof Array) {
      val = scaleVectorXY(val, scaleMul);
    } else if (anchorInfo !== null && val instanceof Array) {
      val = mapAnchorVector(val, anchorInfo);
    }
    dstProp.setValue(val);
    return;
  }
  snaps = snapshotKeyedProp(srcProp);
  times = [];
  for (k = 0; k < snaps.length; k += 1) {
    times[times.length] = snaps[k].srcTime;
    if (scaleMul !== null && snaps[k].value instanceof Array) {
      snaps[k].value = scaleVectorXY(snaps[k].value, scaleMul);
      snaps[k].inEase = scaleEaseData(snaps[k].inEase, scaleMul);
      snaps[k].outEase = scaleEaseData(snaps[k].outEase, scaleMul);
    } else if (anchorInfo !== null && snaps[k].value instanceof Array) {
      snaps[k].value = mapAnchorVector(snaps[k].value, anchorInfo);
      if (snaps[k].inTangent) {
        snaps[k].inTangent = scaleVectorAll(snaps[k].inTangent, anchorInfo.invFactor);
      }
      if (snaps[k].outTangent) {
        snaps[k].outTangent = scaleVectorAll(snaps[k].outTangent, anchorInfo.invFactor);
      }
      snaps[k].inEase = scaleEaseData(snaps[k].inEase, anchorInfo.invFactor);
      snaps[k].outEase = scaleEaseData(snaps[k].outEase, anchorInfo.invFactor);
    }
  }
  writeCopiedKeys(dstProp, snaps, times);
}
function configureBatchImageLike(layer, likeLayer, op, opIndex) {
  var srcTf = likeLayer.property("ADBE Transform Group"),
    dstTf = layer.property("ADBE Transform Group"),
    srcPos = srcTf.property("ADBE Position"),
    dstPos = dstTf.property("ADBE Position"),
    likeIsFootage =
      likeLayer.source &&
      likeLayer.source instanceof FootageItem &&
      !(likeLayer.source.mainSource instanceof SolidSource) &&
      likeLayer.source.width > 0 &&
      likeLayer.source.height > 0 &&
      layer.source &&
      layer.source.width > 0 &&
      layer.source.height > 0,
    coverFactor = null,
    fitScale,
    anchorInfo = null,
    scaleProp,
    reportedScale;
  layer.name = op.name;
  layer.moveBefore(likeLayer);
  layer.startTime = likeLayer.startTime;
  if (layer.outPoint <= likeLayer.inPoint) layer.outPoint = likeLayer.outPoint;
  layer.inPoint = likeLayer.inPoint;
  layer.outPoint = likeLayer.outPoint;
  if (likeLayer.parent) layer.parent = likeLayer.parent;
  layer.blendingMode = likeLayer.blendingMode;
  if (
    likeLayer.hasTrackMatte &&
    likeLayer.trackMatteLayer &&
    likeLayer.trackMatteType !== TrackMatteType.NO_TRACK_MATTE &&
    typeof layer.setTrackMatte === "function"
  ) {
    layer.setTrackMatte(likeLayer.trackMatteLayer, likeLayer.trackMatteType);
  }
  if (op.fit[0] === 0 && likeIsFootage) {
    coverFactor = Math.max(
      likeLayer.source.width / layer.source.width,
      likeLayer.source.height / layer.source.height
    );
    anchorInfo = {
      newCx: layer.source.width / 2,
      newCy: layer.source.height / 2,
      likeCx: likeLayer.source.width / 2,
      likeCy: likeLayer.source.height / 2,
      invFactor: 1 / coverFactor
    };
  }
  copyLikeTransformProp(
    srcTf.property("ADBE Anchor Point"),
    dstTf.property("ADBE Anchor Point"),
    null,
    anchorInfo
  );
  if (op.position !== null) {
    dstPos.setValue(op.position);
  } else if (srcPos && srcPos.dimensionsSeparated) {
    dstPos.dimensionsSeparated = true;
    copyLikeTransformProp(
      srcTf.property("ADBE Position_0"),
      dstTf.property("ADBE Position_0"),
      null,
      null
    );
    copyLikeTransformProp(
      srcTf.property("ADBE Position_1"),
      dstTf.property("ADBE Position_1"),
      null,
      null
    );
  } else {
    copyLikeTransformProp(srcPos, dstPos, null, null);
  }
  if (op.fit[0] > 0) {
    fitScale = Math.min(op.fit[0] / layer.source.width, op.fit[1] / layer.source.height) * 100;
    dstTf.property("ADBE Scale").setValue([fitScale, fitScale]);
  } else if (coverFactor !== null) {
    copyLikeTransformProp(
      srcTf.property("ADBE Scale"),
      dstTf.property("ADBE Scale"),
      coverFactor,
      null
    );
  } else {
    copyLikeTransformProp(srcTf.property("ADBE Scale"), dstTf.property("ADBE Scale"), null, null);
  }
  copyLikeTransformProp(
    srcTf.property("ADBE Rotate Z"),
    dstTf.property("ADBE Rotate Z"),
    null,
    null
  );
  copyLikeTransformProp(srcTf.property("ADBE Opacity"), dstTf.property("ADBE Opacity"), null, null);
  scaleProp = dstTf.property("ADBE Scale");
  reportedScale = scaleProp.numKeys > 0 ? scaleProp.keyValue(1) : scaleProp.value;
  return {
    operationIndex: opIndex,
    ref: op.ref,
    compId: layer.containingComp.id,
    layerId: layer.id,
    likeLayerId: likeLayer.id,
    scale: [reportedScale[0], reportedScale[1]],
    coverFactor: coverFactor
  };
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
// In a freshly started AE the Layer > Layer Styles commands do nothing until
// any Effect menu command has run once in the session (native-verified on AE
// 26.5, 2026-11-24). Prime once per host load: apply Effect > Generate >
// Stroke to the selected target layer and remove exactly that effect again,
// inside the plan's undo group, so the layer ends unchanged.
var layerStyleCommandsPrimed = false;
function primeLayerStyleCommands(layer) {
  var parade, before, added, id;
  if (layerStyleCommandsPrimed) return;
  id = typeof app.findMenuCommandId === "function" ? app.findMenuCommandId("Stroke") : 0;
  parade = layer.property("ADBE Effect Parade");
  if (!id || !parade) return;
  before = parade.numProperties;
  app.executeCommand(id);
  if (parade.numProperties === before + 1) {
    added = parade.property(parade.numProperties);
    if (added && added.matchName === "ADBE Stroke") added.remove();
    else fail("HOST_EXCEPTION", "Priming layer style commands added an unexpected effect.");
    // Removing the applied effect leaves no layer selected for the next
    // command; select the target again (native-verified AE 26.5).
    layer.selected = false;
    layer.selected = true;
    layerStyleCommandsPrimed = true;
  } else if (parade.numProperties !== before)
    fail("HOST_EXCEPTION", "Priming layer style commands changed the effect stack.");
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
    try {
      comp.openInViewer();
      if (app.activeViewer) app.activeViewer.setActive();
      selected = comp.selectedLayers;
      for (k = 0; k < selected.length; k += 1) selected[k].selected = false;
      layer.selected = true;
      primeLayerStyleCommands(layer);
      app.executeCommand(spec.command);
    } finally {
      if (previous instanceof CompItem && previous !== comp) previous.openInViewer();
    }
    stylesGroup = layer.property(ls.group);
    styleGroup = stylesGroup ? stylesGroup.property(spec.matchName) : null;
    if (!styleGroup || !styleGroup.canSetEnabled)
      fail(
        "UNSUPPORTED",
        "After Effects did not add the requested layer style (its Layer Styles commands may be unavailable in this AE session)."
      );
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
function ensureEffectModel(effectModels, identity, op, layer) {
  var j;
  if (own(effectModels, identity)) return effectModels[identity];
  if (!layer) fail("UNSUPPORTED", "This layer type cannot hold effects.");
  effectModels[identity] = nativeEffectSlots(layer);
  if (own(op.layer, "ref"))
    for (j = 0; j < effectModels[identity].length; j += 1) {
      effectModels[identity][j].token = "-";
      effectModels[identity][j].nativeIndex = 0;
    }
  return effectModels[identity];
}
function effectTokensFor(effectTokens, op, layer) {
  var identity = targetIdentity(op.layer),
    j;
  if (!own(effectTokens, identity)) {
    effectTokens[identity] = [];
    for (j = 1; j <= effectParade(layer).numProperties; j += 1)
      effectTokens[identity][j - 1] = own(op.layer, "id") ? "i:" + j : "-";
  }
  return effectTokens[identity];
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
  if (typeof slots === "string")
    fail("UNSUPPORTED", "The effects of this layer are not modelled; inspect it after the plan.");
  if (op.op === "applyPreset") {
    preflightPreset(op, layer, slots, comp, context, deleted, installed);
    return;
  }
  if (slots.sealed) fail("UNSUPPORTED", sealedEffectsMessage());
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
  if (op.op === "applyPreset") return applyPresetOperation(op, layer, tokens, comp, context);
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
// ---- D15 expressions and D16 presets ----
function requireExpressionEngine() {
  var engine = null;
  try {
    engine = project().expressionEngine;
  } catch (engineError) {
    engine = null;
  }
  if (engine !== contract.batch.expressions.engine)
    fail(
      "UNSUPPORTED",
      "Expressions need the JavaScript expression engine (Project Settings > Expressions); the legacy ExtendScript engine is refused."
    );
}
// The transform property or effect parameter a setExpression names; null when absent.
// tokens: the layer's effect tokens (effect targets only).
function expressionTarget(op, layer, tokens) {
  var property = layer,
    token,
    effect = null,
    i;
  if (op.effect === null) {
    for (i = 0; i < op.property.length && property; i += 1)
      property = property.property(op.property[i]);
    return property;
  }
  token = effectToken(op.effect);
  for (i = 0; i < tokens.length; i += 1)
    if (tokens[i] === token) effect = effectParade(layer).property(i + 1);
  if (!effect) return null;
  if (own(op.effect, "matchName") && effect.matchName !== op.effect.matchName) return null;
  return findEffectParam(effect, op.property);
}
function checkExpressionTarget(property) {
  if (!property) fail("PROPERTY_NOT_FOUND", "The expression target property does not exist.");
  if (property.isSeparationLeader && property.dimensionsSeparated)
    fail("UNSUPPORTED", "Separated Position takes expressions on its X and Y.");
  if (!property.canSetExpression) fail("UNSUPPORTED", "The property cannot take an expression.");
}
function expressionErrorText(property, thrown) {
  var text = "";
  try {
    if (typeof property.expressionError === "string") text = property.expressionError;
  } catch (readError) {
    text = "";
  }
  if (text === "" && thrown) text = String(thrown.description || thrown.message || thrown);
  return text.substr(0, contract.batch.expressions.errorText);
}
// Forces evaluation at the layer's in point and the comp middle, then reads
// AE's own error text. A failing expression is removed again.
function evaluateExpressionOrRemove(property, layer, comp, label) {
  var times = [layer.inPoint, comp.duration / 2],
    thrown = null,
    message,
    i;
  for (i = 0; i < times.length; i += 1) {
    try {
      property.valueAtTime(times[i], false);
    } catch (evalError) {
      thrown = evalError;
    }
  }
  message = expressionErrorText(property, thrown);
  if (message === "" && !property.expressionEnabled)
    message = "After Effects disabled the expression.";
  if (message !== "") {
    try {
      property.expression = "";
    } catch (removeError) {
      fail("HOST_EXCEPTION", "The expression failed and could not be removed: " + message);
    }
    fail("INVALID_VALUE", label + " expression error: " + message);
  }
}
function applySetExpression(op, layer, tokens, comp) {
  var property = expressionTarget(op, layer, tokens);
  checkExpressionTarget(property);
  if (op.expression === null) {
    property.expression = "";
    return;
  }
  requireExpressionEngine();
  property.expression = op.expression;
  evaluateExpressionOrRemove(property, layer, comp, "setExpression");
}
function preflightExpression(op, layer, slots, expressionModels, identity) {
  var key, property, index, slot, effect, model;
  if (op.expression !== null) requireExpressionEngine();
  if (op.effect === null) {
    key = identity + "/" + op.property.join("/");
    if (layer) {
      property = expressionTarget(op, layer, null);
      checkExpressionTarget(property);
    }
  } else {
    if (slots.sealed) fail("UNSUPPORTED", sealedEffectsMessage());
    index = effectSlotIndex(slots, op);
    slot = slots[index];
    if (!listed(contract.batch.effects.matchNames, slot.matchName))
      fail("UNSUPPORTED", "Parameters of effects outside the catalog take no expressions.");
    key = identity + "/effect:" + slot.token + "/" + op.property;
    if (slot.nativeIndex > 0 && layer) {
      effect = effectParade(layer).property(slot.nativeIndex);
      property = findEffectParam(effect, op.property);
      checkExpressionTarget(property);
    }
  }
  if (!own(expressionModels, key)) {
    model = false;
    if (property) model = !!property.expressionEnabled;
    expressionModels[key] = model;
  }
  if (op.expression === null && !expressionModels[key])
    fail("INVALID_VALUE", "The property has no expression to remove.");
  expressionModels[key] = op.expression !== null;
}
function sealedEffectsMessage() {
  return "applyPreset adds effects this plan cannot address; apply it last on the layer and inspect it again before editing its effects.";
}
// ---- presets ----
function presetRoots() {
  var presets = contract.batch.presets,
    roots = [],
    year = 2000 + parseInt(String(app.version), 10),
    base;
  try {
    base = Folder.appPackage.fsName;
    if (base) roots[roots.length] = normalizeRoot(base + "/" + presets.installFolder);
  } catch (installError) {
    base = null;
  }
  try {
    base = Folder.myDocuments.fsName;
    if (base && isFinite(year))
      roots[roots.length] = normalizeRoot(
        base + "/Adobe/After Effects " + year + "/" + presets.userFolder
      );
  } catch (documentsError) {
    base = null;
  }
  base = $.getenv("LOCALAPPDATA");
  if (base) roots[roots.length] = normalizeRoot(base + "/" + presets.generatedFolder);
  return roots;
}
function normalizeRoot(path) {
  return String(path).replace(/\\/g, "/").replace(/\/+/g, "/").replace(/\/$/, "");
}
function pathInsideRoots(path, roots) {
  var lower = normalizeRoot(path).toLowerCase(),
    i;
  for (i = 0; i < roots.length; i += 1)
    if (lower.substr(0, roots[i].length + 1) === roots[i].toLowerCase() + "/") return true;
  return false;
}
// The File for a preset reference: "generated:<hash>" or an allowed absolute path.
function resolvePresetFile(reference) {
  var presets = contract.batch.presets,
    roots = presetRoots(),
    folder,
    path,
    file;
  if (reference.substr(0, presets.generated.length) === presets.generated) {
    folder = $.getenv("LOCALAPPDATA");
    if (!folder) fail("UNSUPPORTED", "The generated preset folder is unavailable.");
    path =
      normalizeRoot(folder + "/" + presets.generatedFolder) +
      "/colorama-" +
      reference.substr(presets.generated.length) +
      presets.extension;
  } else path = normalizeRoot(reference);
  if (!pathInsideRoots(path, roots))
    fail(
      "UNSUPPORTED",
      "Presets load only from After Effects' own Presets folder, the user's Adobe/After Effects <year>/User Presets folder or the generated preset folder."
    );
  file = new File(path);
  if (!file.fsName || !pathInsideRoots(file.fsName, roots))
    fail(
      "UNSUPPORTED",
      "Presets load only from After Effects' own Presets folder, the user's Adobe/After Effects <year>/User Presets folder or the generated preset folder."
    );
  if (!file.exists) fail("PROPERTY_NOT_FOUND", "The preset file does not exist.");
  if (file.alias) fail("UNSUPPORTED", "Preset links and aliases are refused.");
  if (!(file.length > 12) || file.length > 20 * 1024 * 1024)
    fail("INVALID_VALUE", "The preset file is empty or too large.");
  return file;
}
function checkPresetHeader(file) {
  var head = "";
  try {
    file.encoding = "BINARY";
    if (file.open("r")) {
      head = file.read(12);
      file.close();
    }
  } catch (readError) {
    head = "";
  }
  if (head.substr(0, 4) !== "RIFX" || head.substr(8, 4) !== "FaFX")
    fail("INVALID_VALUE", "The file is not an After Effects preset (.ffx).");
}
function preflightPreset(op, layer, slots, comp, context, deleted, installed) {
  var i, slot;
  if (slots.sealed) fail("UNSUPPORTED", sealedEffectsMessage());
  if (layer && typeof layer.applyPreset !== "function")
    fail("UNSUPPORTED", "Native preset application is unavailable.");
  checkPresetHeader(resolvePresetFile(op.file));
  for (i = 0; i < op.params.length; i += 1)
    preflightEffectLink(op.params[i].value, comp, context, deleted);
  if (op.keep === null) {
    slots.sealed = true;
    return;
  }
  if (!own(installed, "$" + op.keep[0]))
    fail("UNSUPPORTED", "After Effects no longer lists this effect.");
  if (slots.length >= contract.batch.limits.effectsPerLayer)
    fail("LIMIT_EXCEEDED", "A layer holds at most 16 effects after an add.");
  slot = { token: "-", matchName: op.keep[0], nativeIndex: 0 };
  if (op.effectRef !== null) slot.token = "r:" + op.effectRef;
  slots[slots.length] = slot;
}
// Expression-driven properties of the layer by matchName path (effects by their
// original position), bounded. block {start, count} marks the preset's effects.
function scanLayerExpressions(layer, block) {
  var found = [],
    state = { nodes: 0 };
  function walk(group, prefix, depth, isParade, inBlock) {
    var i, child, origin, added, key;
    if (depth > 12) fail("LIMIT_EXCEEDED", "The layer's property tree is too deep to scan.");
    for (i = 1; i <= group.numProperties; i += 1) {
      state.nodes += 1;
      if (state.nodes > 6000) fail("LIMIT_EXCEEDED", "The layer has too many properties to scan.");
      child = group.property(i);
      origin = i;
      added = inBlock;
      if (isParade && block) {
        if (i > block.start && i <= block.start + block.count) added = true;
        else if (i > block.start) origin = i - block.count;
      }
      key = prefix + "/" + child.matchName + "#" + origin;
      if (child.propertyType === PropertyType.PROPERTY) {
        // A preset's expressions may not report expressionEnabled until AE
        // evaluates them, so non-empty expression text counts too.
        if (child.expressionEnabled || (child.canSetExpression && child.expression !== ""))
          found[found.length] = { key: key, property: child, added: added };
      } else if (child.numProperties > 0)
        walk(child, key, depth + 1, child.matchName === contract.batch.effects.parade, added);
    }
  }
  walk(layer, "", 0, false, false);
  return found;
}
function effectMatchNames(layer) {
  var parade = effectParade(layer),
    names = [],
    i;
  for (i = 1; i <= parade.numProperties; i += 1) names[names.length] = parade.property(i).matchName;
  return names;
}
// Where the preset's effects sit: after the old stack (the usual) or before it.
function presetBlockStart(before, after) {
  var delta = after.length - before.length,
    starts = [before.length, 0],
    s,
    i,
    ok;
  if (delta < 0) return -1;
  for (s = 0; s < starts.length; s += 1) {
    ok = true;
    for (i = 0; i < before.length && ok; i += 1)
      if (after[i < starts[s] ? i : i + delta] !== before[i]) ok = false;
    if (ok) return starts[s];
  }
  return -1;
}
function removeAddedEffects(layer, start, count, keepIndexes) {
  var parade = effectParade(layer),
    removed = [],
    i;
  for (i = start + count; i > start; i -= 1)
    if (!own(keepIndexes, "$" + i)) {
      removed[removed.length] = parade.property(i).matchName;
      parade.property(i).remove();
    }
  return removed;
}
// layer.applyPreset(file) with readback: the preset's effects must be catalog
// effects (or exactly the kept one); expressions the preset brought are removed
// unless op.expressions. Returns the report data.
function applyPresetOperation(op, layer, tokens, comp, context) {
  var beforeNames = effectMatchNames(layer),
    beforeExpr = {},
    scan,
    file,
    afterNames,
    start,
    count,
    keepIndexes = {},
    kept = [],
    removed = [],
    foreign = [],
    report = { file: op.file, added: [], removed: [], expressionsRemoved: 0, expressionsKept: 0 },
    parade,
    effect,
    property,
    selected,
    i,
    j,
    mn;
  function stripPresetExpressions(block) {
    var exprScan, idx;
    if (op.expressions) return;
    exprScan = scanLayerExpressions(layer, block);
    for (idx = 0; idx < exprScan.length; idx += 1)
      if (exprScan[idx].added || !own(beforeExpr, "$" + exprScan[idx].key))
        exprScan[idx].property.expression = "";
  }
  file = resolvePresetFile(op.file);
  checkPresetHeader(file);
  scan = scanLayerExpressions(layer, null);
  for (i = 0; i < scan.length; i += 1) beforeExpr["$" + scan[i].key] = true;
  // AE applies a preset to the comp's selected layers, not to the layer it is
  // called on (native-verified AE 26.5, 2026-11-24): select only the target.
  // The batch restores the user's selection afterwards.
  selected = comp.selectedLayers;
  for (i = 0; i < selected.length; i += 1) selected[i].selected = false;
  layer.selected = true;
  layer.applyPreset(file);
  afterNames = effectMatchNames(layer);
  if (afterNames.length === beforeNames.length) {
    stripPresetExpressions(null);
    fail("UNSUPPORTED", "The preset added no effects to the layer.");
  }
  start = presetBlockStart(beforeNames, afterNames);
  if (start < 0) {
    stripPresetExpressions(null);
    fail(
      "UNSUPPORTED",
      "The preset changed the existing effect stack; inspect the layer and undo."
    );
  }
  count = afterNames.length - beforeNames.length;
  for (i = 1; i <= count; i += 1) {
    mn = afterNames[start + i - 1];
    if (!listed(contract.batch.effects.matchNames, mn)) foreign[foreign.length] = mn;
    if (op.keep !== null && listed(op.keep, mn)) kept[kept.length] = start + i;
  }
  if (op.keep === null && foreign.length > 0) {
    removeAddedEffects(layer, start, count, {});
    stripPresetExpressions(null);
    fail(
      "UNSUPPORTED",
      "The preset adds effects outside the supported catalog (" +
        foreign.join(", ") +
        "); its effects were removed again."
    );
  }
  if (op.keep !== null) {
    if (kept.length !== 1) {
      removeAddedEffects(layer, start, count, {});
      stripPresetExpressions(null);
      fail(
        "UNSUPPORTED",
        "The preset does not hold exactly one " +
          op.keep[0] +
          " effect; its effects were removed again."
      );
    }
    keepIndexes["$" + kept[0]] = true;
    removed = removeAddedEffects(layer, start, count, keepIndexes);
    count = 1;
  }
  report.removed = removed;
  // Expressions the preset brought (new properties; its effects counted as new).
  scan = scanLayerExpressions(layer, { start: start, count: count });
  for (i = 0; i < scan.length; i += 1)
    if (scan[i].added || !own(beforeExpr, "$" + scan[i].key)) {
      if (op.expressions) report.expressionsKept += 1;
      else {
        scan[i].property.expression = "";
        report.expressionsRemoved += 1;
      }
    }
  parade = effectParade(layer);
  if (op.keep !== null) {
    effect = parade.property(start + 1);
    if (op.name !== null) {
      effect.name = op.name;
      parade = effectParade(layer);
      effect = parade.property(start + 1);
    }
    for (i = 0; i < op.params.length; i += 1) {
      property = findEffectParam(effect, op.params[i].param);
      if (!property) fail("PROPERTY_NOT_FOUND", "The preset effect has no such parameter.");
      checkEffectValue(property, op.params[i].value, false);
      clearEffectKeys(property);
      property.setValue(nativeEffectValue(op.params[i].value, comp, context, layer));
    }
    for (j = 0; j < 1; j += 1)
      tokens.splice(start, 0, op.effectRef === null ? "-" : "r:" + op.effectRef);
  } else for (j = 0; j < count; j += 1) tokens.splice(start + j, 0, "-");
  for (i = 1; i <= count; i += 1)
    report.added[report.added.length] = {
      index: start + i,
      matchName: parade.property(start + i).matchName
    };
  return report;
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
function preflightCenterAnchor(layer, identity, models, expressionModels) {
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
    exprPaths = [
      "ADBE Transform Group/ADBE Anchor Point",
      "ADBE Transform Group/ADBE Scale",
      "ADBE Transform Group/ADBE Rotate Z",
      "ADBE Transform Group/ADBE Position",
      "ADBE Transform Group/ADBE Position_0",
      "ADBE Transform Group/ADBE Position_1"
    ],
    k,
    mkey;
  for (k = 0; k < checkPaths.length; k += 1) {
    mkey = identity + "/" + checkPaths[k];
    if (own(models, mkey) && models[mkey].length > 0)
      fail("UNSUPPORTED", "centerAnchor refuses keyed Anchor Point, Scale or Rotation.");
  }
  if (expressionModels) {
    for (k = 0; k < exprPaths.length; k += 1) {
      if (own(expressionModels, identity + "/" + exprPaths[k]))
        fail(
          "UNSUPPORTED",
          "centerAnchor refuses layers whose transform expressions changed earlier in this plan."
        );
    }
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
function shiftLayerPosition(layer, dx, dy) {
  var group = layer.property("ADBE Transform Group"),
    posProp = group.property("ADBE Position"),
    k,
    val,
    px,
    py;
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
function applyCenterAnchor(layer, op, comp) {
  var time = op.frame * comp.frameDuration,
    group = layer.property("ADBE Transform Group"),
    anchorProp = group.property("ADBE Anchor Point"),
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
    dy;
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
  shiftLayerPosition(layer, dx, dy);
}
function hexByte8(n) {
  var digits = "0123456789ABCDEF";
  return digits.charAt((n >> 4) & 15) + digits.charAt(n & 15);
}
function rgbToHex8(rgb) {
  var r, g, b;
  if (!rgb || rgb.length < 3) return null;
  if (typeof rgb[0] !== "number" || typeof rgb[1] !== "number" || typeof rgb[2] !== "number")
    return null;
  if (!isFinite(rgb[0]) || !isFinite(rgb[1]) || !isFinite(rgb[2])) return null;
  if (
    rgb[0] < -0.002 ||
    rgb[0] > 1.002 ||
    rgb[1] < -0.002 ||
    rgb[1] > 1.002 ||
    rgb[2] < -0.002 ||
    rgb[2] > 1.002
  )
    return null;
  r = Math.max(0, Math.min(255, Math.round(rgb[0] * 255)));
  g = Math.max(0, Math.min(255, Math.round(rgb[1] * 255)));
  b = Math.max(0, Math.min(255, Math.round(rgb[2] * 255)));
  return "#" + hexByte8(r) + hexByte8(g) + hexByte8(b);
}
function colorWithAlpha(oldVal, newRgb) {
  if (oldVal && oldVal.length >= 4 && typeof oldVal[3] === "number" && isFinite(oldVal[3]))
    return [newRgb[0], newRgb[1], newRgb[2], oldVal[3]];
  return [newRgb[0], newRgb[1], newRgb[2]];
}
function emptyRecolorCounts() {
  return { shapes: 0, effects: 0, text: 0, layerStyles: 0, solids: 0 };
}
function runRecolor(
  op,
  defaultComp,
  targetsMap,
  deletedMap,
  compSelections,
  changedLayerIds,
  doWrite
) {
  var colorMap = {},
    skipSet = {},
    chosenComps = [],
    chosenCompSet = {},
    compById = {},
    changedByComp = {},
    explicitByComp = null,
    explicitLayerSet = null,
    totalWrites = 0,
    counts = emptyRecolorCounts(),
    byComp = [],
    skipped = [],
    skippedTruncated = false,
    handledSolids = {},
    maxWrites = contract.batch.recolorLimits.maxWrites,
    maxSkipped = contract.batch.recolorLimits.maxSkipped,
    p = project(),
    i,
    j,
    item,
    comp,
    compCounts,
    compWrites,
    layersList,
    layer,
    target,
    ident,
    layerCompId,
    k;
  function recordCompChanged(cId, lId) {
    if (own(changedByComp, "$" + cId)) uniqueId(changedByComp["$" + cId], lId);
  }
  function recordSkip(cId, lId, category, propName, reason) {
    var entry;
    if (skipped.length >= maxSkipped) {
      skippedTruncated = true;
      return;
    }
    entry = { compId: cId, layerId: lId, category: category, reason: reason };
    if (propName) entry.property = propName;
    skipped[skipped.length] = entry;
  }
  function countWrite(category, layerObj) {
    totalWrites += 1;
    if (totalWrites > maxWrites)
      fail("LIMIT_EXCEEDED", "recolor exceeds the " + maxWrites + "-write limit.");
    counts[category] += 1;
    compCounts[category] += 1;
    compWrites += 1;
    if (doWrite && layerObj) {
      if (changedLayerIds) uniqueId(changedLayerIds, layerObj.id);
      if (comp) recordCompChanged(comp.id, layerObj.id);
    }
  }
  function recolorColorProp(prop, cId, lId, category, propLabel, layerObj) {
    var hex, entry, oldVal, kIdx, val;
    if (!prop) return;
    if (prop.expressionEnabled) {
      recordSkip(cId, lId, category, propLabel, "expression");
      return;
    }
    if (prop.numKeys > 0) {
      for (kIdx = 1; kIdx <= prop.numKeys; kIdx += 1) {
        try {
          oldVal = prop.keyValue(kIdx);
        } catch (readKeyErr) {
          continue;
        }
        hex = rgbToHex8(oldVal);
        if (hex && own(colorMap, "$" + hex)) {
          entry = colorMap["$" + hex];
          if (entry.to === hex) continue;
          countWrite(category, layerObj);
          if (doWrite) {
            val = colorWithAlpha(oldVal, entry.rgb);
            prop.setValueAtKey(kIdx, val);
          }
        }
      }
    } else {
      try {
        oldVal = prop.value;
      } catch (readValErr) {
        return;
      }
      hex = rgbToHex8(oldVal);
      if (hex && own(colorMap, "$" + hex)) {
        entry = colorMap["$" + hex];
        if (entry.to === hex) return;
        countWrite(category, layerObj);
        if (doWrite) {
          val = colorWithAlpha(oldVal, entry.rgb);
          prop.setValue(val);
        }
      }
    }
  }
  function walkShapeGroup(group, depth, cId, lId, layerObj) {
    var idx,
      child,
      sub,
      colorProp,
      shapes = contract.batch.shapes;
    if (!group || depth > contract.batch.limits.vectorDepth) return;
    for (idx = 1; idx <= group.numProperties; idx += 1) {
      child = group.property(idx);
      if (!child) continue;
      if (child.matchName === shapes.group) {
        sub = child.property(shapes.contents);
        if (sub) walkShapeGroup(sub, depth + 1, cId, lId, layerObj);
      } else if (child.matchName === shapes.fill) {
        colorProp = child.property(shapes.fillColor);
        recolorColorProp(colorProp, cId, lId, "shapes", shapes.fillColor, layerObj);
      } else if (child.matchName === shapes.stroke) {
        colorProp = child.property(shapes.strokeColor);
        recolorColorProp(colorProp, cId, lId, "shapes", shapes.strokeColor, layerObj);
      } else if (
        child.matchName === shapes.gradientFill ||
        child.matchName === shapes.gradientStroke
      ) {
        recordSkip(cId, lId, "shapes", child.matchName, "gradient");
      }
    }
  }
  function walkEffectGroup(group, effectMatch, depth, cId, lId, layerObj) {
    var idx, child;
    if (!group || depth > 8) return;
    for (idx = 1; idx <= group.numProperties; idx += 1) {
      child = group.property(idx);
      if (!child) continue;
      if (listed(contract.batch.effects.skippedGroups, child.matchName)) continue;
      if (child.propertyType === PropertyType.PROPERTY) {
        if (child.propertyValueType === PropertyValueType.COLOR)
          recolorColorProp(
            child,
            cId,
            lId,
            "effects",
            effectMatch + "/" + child.matchName,
            layerObj
          );
      } else if (child.numProperties > 0) {
        walkEffectGroup(child, effectMatch, depth + 1, cId, lId, layerObj);
      }
    }
  }
  function recolorTextLayer(layerObj, cId) {
    var path = contract.batch.textDocumentPath,
      source = layerObj.property(path[0]),
      doc,
      kIdx,
      hex,
      entry,
      changedDoc,
      origName;
    if (source) source = source.property(path[1]);
    if (!source) return;
    if (source.expressionEnabled) {
      recordSkip(cId, layerObj.id, "text", path[1], "expression");
      return;
    }
    origName = layerObj.name;
    if (source.numKeys > 0) {
      for (kIdx = 1; kIdx <= source.numKeys; kIdx += 1) {
        doc = source.keyValue(kIdx);
        changedDoc = false;
        if (doc.applyFill) {
          hex = rgbToHex8(doc.fillColor);
          if (hex && own(colorMap, "$" + hex) && colorMap["$" + hex].to !== hex) {
            entry = colorMap["$" + hex];
            countWrite("text", layerObj);
            if (doWrite) {
              doc.fillColor = [entry.rgb[0], entry.rgb[1], entry.rgb[2]];
              changedDoc = true;
            }
          }
        }
        if (doc.applyStroke) {
          hex = rgbToHex8(doc.strokeColor);
          if (hex && own(colorMap, "$" + hex) && colorMap["$" + hex].to !== hex) {
            entry = colorMap["$" + hex];
            countWrite("text", layerObj);
            if (doWrite) {
              doc.strokeColor = [entry.rgb[0], entry.rgb[1], entry.rgb[2]];
              changedDoc = true;
            }
          }
        }
        if (doWrite && changedDoc) {
          source.setValueAtKey(kIdx, doc);
          if (layerObj.name !== origName) layerObj.name = origName;
        }
      }
    } else {
      doc = source.value;
      changedDoc = false;
      if (doc.applyFill) {
        hex = rgbToHex8(doc.fillColor);
        if (hex && own(colorMap, "$" + hex) && colorMap["$" + hex].to !== hex) {
          entry = colorMap["$" + hex];
          countWrite("text", layerObj);
          if (doWrite) {
            doc.fillColor = [entry.rgb[0], entry.rgb[1], entry.rgb[2]];
            changedDoc = true;
          }
        }
      }
      if (doc.applyStroke) {
        hex = rgbToHex8(doc.strokeColor);
        if (hex && own(colorMap, "$" + hex) && colorMap["$" + hex].to !== hex) {
          entry = colorMap["$" + hex];
          countWrite("text", layerObj);
          if (doWrite) {
            doc.strokeColor = [entry.rgb[0], entry.rgb[1], entry.rgb[2]];
            changedDoc = true;
          }
        }
      }
      if (doWrite && changedDoc) {
        source.setValue(doc);
        if (layerObj.name !== origName) layerObj.name = origName;
      }
    }
  }
  function recolorLayerStyles(layerObj, cId) {
    var ls = contract.batch.layerStyles,
      group,
      styleKey,
      spec,
      styleGroup,
      propKey,
      propSpec,
      prop;
    if (layerObj instanceof CameraLayer || layerObj instanceof LightLayer) return;
    try {
      group = layerObj.property(ls.group);
    } catch (lsErr) {
      return;
    }
    if (!group) return;
    for (styleKey in ls.inspect) {
      if (!own(ls.inspect, styleKey)) continue;
      spec = ls.inspect[styleKey];
      try {
        styleGroup = group.property(spec.matchName);
      } catch (stErr) {
        styleGroup = null;
      }
      if (!styleGroup || !styleGroup.canSetEnabled || !styleGroup.enabled) continue;
      for (propKey in spec.props) {
        if (!own(spec.props, propKey)) continue;
        propSpec = spec.props[propKey];
        if (propSpec.type !== "color") continue;
        try {
          prop = styleGroup.property(propSpec.matchName);
        } catch (pErr) {
          prop = null;
        }
        if (prop)
          recolorColorProp(prop, cId, layerObj.id, "layerStyles", propSpec.matchName, layerObj);
      }
    }
  }
  function recolorSolidSource(layerObj, cId) {
    var src,
      mainSrc,
      hex,
      entry,
      used,
      uIdx,
      uComp,
      lIdx,
      otherLayer,
      allInside = true,
      hasLocked = false;
    if (
      layerObj instanceof TextLayer ||
      layerObj instanceof ShapeLayer ||
      layerObj instanceof CameraLayer ||
      layerObj instanceof LightLayer ||
      layerObj.nullLayer
    )
      return;
    src = layerObj.source;
    if (!src || !(src instanceof FootageItem)) return;
    mainSrc = src.mainSource;
    if (!mainSrc || !(mainSrc instanceof SolidSource)) return;
    hex = rgbToHex8(mainSrc.color);
    if (!hex || !own(colorMap, "$" + hex) || colorMap["$" + hex].to === hex) return;
    if (own(handledSolids, "$" + src.id)) return;
    handledSolids["$" + src.id] = true;
    used = src.usedIn;
    if (used && used.length > 0) {
      for (uIdx = 0; uIdx < used.length; uIdx += 1) {
        uComp = used[uIdx];
        if (!own(chosenCompSet, "$" + uComp.id)) {
          allInside = false;
          continue;
        }
        for (lIdx = 1; lIdx <= uComp.numLayers; lIdx += 1) {
          otherLayer = uComp.layer(lIdx);
          if (otherLayer.source && otherLayer.source.id === src.id) {
            if (
              deletedMap &&
              defaultComp &&
              uComp.id === defaultComp.id &&
              own(deletedMap, "$id:" + otherLayer.id)
            )
              continue;
            if (otherLayer.locked) hasLocked = true;
            if (
              explicitLayerSet !== null &&
              !own(explicitLayerSet, "$" + uComp.id + ":" + otherLayer.id)
            )
              allInside = false;
          }
        }
      }
    }
    if (hasLocked) {
      recordSkip(cId, layerObj.id, "solids", src.name, "locked");
      return;
    }
    if (!allInside) {
      recordSkip(cId, layerObj.id, "solids", src.name, "sharedOutsideScope");
      return;
    }
    entry = colorMap["$" + hex];
    countWrite("solids", layerObj);
    if (doWrite) {
      mainSrc.color = [entry.rgb[0], entry.rgb[1], entry.rgb[2]];
      // Also record every other matching layer in the chosen comps that uses this solid
      if (used) {
        for (uIdx = 0; uIdx < used.length; uIdx += 1) {
          uComp = used[uIdx];
          for (lIdx = 1; lIdx <= uComp.numLayers; lIdx += 1) {
            otherLayer = uComp.layer(lIdx);
            if (otherLayer.source && otherLayer.source.id === src.id) {
              if (changedLayerIds) uniqueId(changedLayerIds, otherLayer.id);
              recordCompChanged(uComp.id, otherLayer.id);
            }
          }
        }
      }
    }
  }
  for (i = 0; i < op["map"].length; i += 1) colorMap["$" + op["map"][i].from] = op["map"][i];
  if (op.skipComps !== null) {
    for (i = 0; i < op.skipComps.length; i += 1) {
      getComp(op.skipComps[i]);
      skipSet["$" + op.skipComps[i]] = true;
    }
  }
  if (defaultComp !== null) {
    chosenComps[0] = defaultComp;
    chosenCompSet["$" + defaultComp.id] = true;
    compById["$" + defaultComp.id] = defaultComp;
  } else if (op.comps !== null) {
    for (i = 0; i < op.comps.length; i += 1) {
      comp = getComp(op.comps[i]);
      if (!own(skipSet, "$" + comp.id)) {
        chosenComps[chosenComps.length] = comp;
        chosenCompSet["$" + comp.id] = true;
        compById["$" + comp.id] = comp;
      }
    }
  } else if (op.layers !== null) {
    for (i = 0; i < op.layers.length; i += 1) {
      layerCompId = op.layers[i].compId;
      if (!own(chosenCompSet, "$" + layerCompId)) {
        comp = getComp(layerCompId);
        chosenComps[chosenComps.length] = comp;
        chosenCompSet["$" + comp.id] = true;
        compById["$" + comp.id] = comp;
      }
    }
  } else {
    for (i = 1; i <= p.numItems; i += 1) {
      item = p.item(i);
      if (item instanceof CompItem && !own(skipSet, "$" + item.id)) {
        chosenComps[chosenComps.length] = item;
        chosenCompSet["$" + item.id] = true;
        compById["$" + item.id] = item;
      }
    }
  }
  if (chosenComps.length === 0) fail("INVALID_VALUE", "No comps left to recolor.");
  if (op.layers !== null) {
    explicitByComp = {};
    explicitLayerSet = {};
    for (i = 0; i < op.layers.length; i += 1) {
      target = op.layers[i];
      if (own(target, "ref")) {
        ident = "$ref:" + target.ref;
        if (deletedMap && own(deletedMap, ident))
          fail("LAYER_NOT_FOUND", "Target layer was deleted earlier in the batch.");
        layer = targetsMap ? targetsMap[ident] : null;
        if (doWrite && !layer) fail("LAYER_NOT_FOUND", "Target layer reference is missing.");
        if (layer) {
          if (layer.locked) fail("LAYER_LOCKED", "Target layer is locked.");
          layerCompId = defaultComp.id;
          if (!own(explicitByComp, "$" + layerCompId)) explicitByComp["$" + layerCompId] = [];
          explicitByComp["$" + layerCompId][explicitByComp["$" + layerCompId].length] = layer;
          explicitLayerSet["$" + layerCompId + ":" + layer.id] = true;
        }
      } else {
        layerCompId = own(target, "compId") ? target.compId : defaultComp.id;
        if (deletedMap && own(deletedMap, "$id:" + target.id))
          fail("LAYER_NOT_FOUND", "Target layer was deleted earlier in the batch.");
        layer = p.layerByID(target.id);
        if (!layer || !layer.containingComp || layer.containingComp.id !== layerCompId)
          fail("LAYER_NOT_FOUND", "Target layer is missing from comp " + layerCompId + ".");
        if (layer.locked) fail("LAYER_LOCKED", "Target layer is locked.");
        if (!own(explicitByComp, "$" + layerCompId)) explicitByComp["$" + layerCompId] = [];
        explicitByComp["$" + layerCompId][explicitByComp["$" + layerCompId].length] = layer;
        explicitLayerSet["$" + layerCompId + ":" + layer.id] = true;
      }
    }
  }
  for (i = 0; i < chosenComps.length; i += 1) changedByComp["$" + chosenComps[i].id] = [];
  for (i = 0; i < chosenComps.length; i += 1) {
    comp = chosenComps[i];
    captureCompSelection(comp, compSelections);
    compCounts = emptyRecolorCounts();
    compWrites = 0;
    if (explicitByComp !== null) {
      layersList = own(explicitByComp, "$" + comp.id) ? explicitByComp["$" + comp.id] : [];
    } else {
      layersList = [];
      for (j = 1; j <= comp.numLayers; j += 1) {
        layer = comp.layer(j);
        if (
          deletedMap &&
          defaultComp &&
          comp.id === defaultComp.id &&
          own(deletedMap, "$id:" + layer.id)
        )
          continue;
        layersList[layersList.length] = layer;
      }
    }
    for (j = 0; j < layersList.length; j += 1) {
      layer = layersList[j];
      if (!layer) continue;
      if (layer.locked) {
        recordSkip(comp.id, layer.id, "layer", null, "locked");
        continue;
      }
      if (layer instanceof ShapeLayer) {
        walkShapeGroup(layer.property(contract.batch.shapes.root), 0, comp.id, layer.id, layer);
      }
      if (layer instanceof TextLayer) {
        recolorTextLayer(layer, comp.id);
      }
      if (!(layer instanceof CameraLayer || layer instanceof LightLayer)) {
        item = layer.property(contract.batch.effects.parade);
        if (item) {
          for (k = 1; k <= item.numProperties; k += 1)
            walkEffectGroup(
              item.property(k),
              item.property(k).matchName,
              0,
              comp.id,
              layer.id,
              layer
            );
        }
        recolorLayerStyles(layer, comp.id);
        recolorSolidSource(layer, comp.id);
      }
    }
    byComp[byComp.length] = {
      compId: comp.id,
      writes: compWrites,
      counts: compCounts,
      changedLayerIds: changedByComp["$" + comp.id]
    };
  }
  item = {
    totalWrites: totalWrites,
    counts: counts,
    byComp: byComp,
    skipped: skipped
  };
  if (skippedTruncated) item.skippedTruncated = true;
  return item;
}
function textDocHasMultipleStyles(doc) {
  var len, full, i, first, cur, ch;
  if (!doc || typeof doc.text !== "string") return false;
  len = doc.text.length;
  if (len <= 1 || typeof doc.characterRange !== "function") return false;
  try {
    full = doc.characterRange(0, len);
    if (full) {
      if (typeof full.font === "undefined" || full.font === null) return true;
      if (typeof full.fontSize === "undefined" || full.fontSize === null) return true;
    }
  } catch (rangeErr) {
    return true;
  }
  try {
    first = null;
    for (i = 0; i < len && i < 256; i += 1) {
      ch = doc.text.charAt(i);
      if (ch === " " || ch === "\r" || ch === "\n" || ch === "\t") continue;
      cur = doc.characterRange(i, i + 1);
      if (!cur) continue;
      if (first === null) {
        first = { font: cur.font, size: cur.fontSize };
      } else if (cur.font !== first.font || Math.abs(cur.fontSize - first.size) > 0.01) {
        return true;
      }
    }
  } catch (charErr) {}
  return false;
}
function preflightFitFont(
  op,
  comp,
  targetsMap,
  createdTypes,
  deletedMap,
  models,
  expressionModels
) {
  var path = contract.batch.textDocumentPath,
    time = op.frame * comp.frameDuration,
    i,
    target,
    ident,
    layer,
    source,
    k,
    group,
    scaleProp,
    rotProp,
    posProp,
    px,
    py,
    checkPaths = ["ADBE Transform Group/ADBE Scale", "ADBE Transform Group/ADBE Rotate Z"],
    exprPaths = [
      "ADBE Transform Group/ADBE Anchor Point",
      "ADBE Transform Group/ADBE Scale",
      "ADBE Transform Group/ADBE Rotate Z",
      "ADBE Transform Group/ADBE Position",
      "ADBE Transform Group/ADBE Position_0",
      "ADBE Transform Group/ADBE Position_1"
    ],
    mkey;
  if (op.respace === true && op.layers.length < 2)
    fail("INVALID_VALUE", "fitFont with respace: true requires at least 2 layers.");
  for (i = 0; i < op.layers.length; i += 1) {
    target = op.layers[i];
    if (own(target, "ref"))
      fail("UNSUPPORTED", "fitFont refuses same-plan layer refs; apply fitFont in a later plan.");
    ident = targetIdentity(target);
    if (own(deletedMap, ident))
      fail("LAYER_NOT_FOUND", "Target layer was deleted earlier in the batch.");
    layer = own(targetsMap, ident) ? targetsMap[ident] : null;
    if (own(target, "id") && !layer) {
      layer = targetLayer(comp, target);
      targetsMap[ident] = layer;
    }
    for (k = 0; k < checkPaths.length; k += 1) {
      mkey = ident + "/" + checkPaths[k];
      if (own(models, mkey) && models[mkey].length > 0)
        fail("UNSUPPORTED", "fitFont refuses keyed Scale or Rotation.");
    }
    if (expressionModels) {
      for (k = 0; k < exprPaths.length; k += 1) {
        if (own(expressionModels, ident + "/" + exprPaths[k]))
          fail(
            "UNSUPPORTED",
            "fitFont refuses layers whose transform expressions changed earlier in this plan."
          );
      }
    }
    if (!layer) {
      if (createdTypes[ident] !== "createText")
        fail("UNSUPPORTED", "fitFont requires text layers.");
      continue;
    }
    if (!(layer instanceof TextLayer)) fail("UNSUPPORTED", "fitFont requires text layers.");
    if (layer.locked) fail("LAYER_LOCKED", "Target layer is locked.");
    if (layer.threeDLayer) fail("UNSUPPORTED", "Only 2D layers are writable.");
    source = layer.property(path[0]);
    if (source) source = source.property(path[1]);
    if (!source || typeof source.setValue !== "function")
      fail("PROPERTY_NOT_FOUND", "Source Text is unavailable.");
    if (source.expressionEnabled)
      fail("UNSUPPORTED", "Expression-driven Source Text is not writable.");
    if (source.numKeys > 0) {
      for (k = 1; k <= source.numKeys; k += 1)
        if (textDocHasMultipleStyles(source.keyValue(k)))
          fail("UNSUPPORTED", "fitFont refuses text documents with multiple styles.");
    } else if (textDocHasMultipleStyles(source.value)) {
      fail("UNSUPPORTED", "fitFont refuses text documents with multiple styles.");
    }
    group = layer.property("ADBE Transform Group");
    if (!group) fail("PROPERTY_NOT_FOUND", "Required 2D transform group is unavailable.");
    scaleProp = group.property("ADBE Scale");
    rotProp = group.property("ADBE Rotate Z");
    posProp = group.property("ADBE Position");
    if (!scaleProp || !rotProp || !posProp)
      fail("PROPERTY_NOT_FOUND", "Required 2D transform property is unavailable.");
    if (scaleProp.numKeys > 0 || scaleProp.expressionEnabled)
      fail("UNSUPPORTED", "fitFont refuses keyed or expression-driven Scale.");
    if (rotProp.numKeys > 0 || rotProp.expressionEnabled)
      fail("UNSUPPORTED", "fitFont refuses keyed or expression-driven Rotation.");
    if (posProp.dimensionsSeparated) {
      px = group.property("ADBE Position_0");
      py = group.property("ADBE Position_1");
      if (!px || !py) fail("PROPERTY_NOT_FOUND", "Separated Position properties are unavailable.");
      if (px.expressionEnabled || py.expressionEnabled)
        fail("UNSUPPORTED", "fitFont refuses expression-driven Position.");
    } else if (posProp.expressionEnabled) {
      fail("UNSUPPORTED", "fitFont refuses expression-driven Position.");
    }
    if (measureLayerWorld(layer, time) === null)
      fail("UNSUPPORTED", "fitFont requires 2D parent hierarchy.");
  }
}
function applyFitFont(op, comp, targetsMap, fontObj, changedLayerIds) {
  var path = contract.batch.textDocumentPath,
    time = op.frame * comp.frameDuration,
    minSize = contract.batch.fitFontLimits.minSize,
    maxSize = contract.batch.fitFontLimits.maxSize,
    layers = [],
    states = [],
    oldGaps = [],
    i,
    k,
    layer,
    source,
    origName,
    oldRect,
    oldWorld,
    origSizes,
    oldSize,
    ratio1,
    ratio2,
    rect1,
    rect2,
    newRect,
    group,
    scale,
    rot,
    rad,
    cos,
    sin,
    dLocalX,
    dLocalY,
    sdx,
    sdy,
    dx,
    dy,
    curWorlds,
    shifts,
    oldGroupCenter,
    newGroupCenter,
    groupOffset,
    parentMat,
    det,
    localDx,
    localDy,
    reportLayers = [];
  function clampSize(val) {
    if (val < minSize) return minSize;
    if (val > maxSize) return maxSize;
    return val;
  }
  function writeFontScaled(layerObj, srcProp, baseSizes, ratio, nameBackup) {
    var doc, kIdx;
    if (srcProp.numKeys > 0) {
      for (kIdx = 1; kIdx <= srcProp.numKeys; kIdx += 1) {
        doc = srcProp.keyValue(kIdx);
        doc.fontObject = fontObj;
        if (ratio !== null) doc.fontSize = clampSize(baseSizes[kIdx - 1] * ratio);
        srcProp.setValueAtKey(kIdx, doc);
      }
    } else {
      doc = srcProp.value;
      doc.fontObject = fontObj;
      if (ratio !== null) doc.fontSize = clampSize(baseSizes[0] * ratio);
      srcProp.setValue(doc);
    }
    if (layerObj.name !== nameBackup) layerObj.name = nameBackup;
  }
  // 1. Capture pre-swap metrics for all layers
  for (i = 0; i < op.layers.length; i += 1) {
    layer = targetsMap[targetIdentity(op.layers[i])];
    layers[i] = layer;
    source = layer.property(path[0]).property(path[1]);
    origName = layer.name;
    oldRect = layer.sourceRectAtTime(time, false);
    oldWorld = measureLayerWorld(layer, time);
    if (!oldWorld) fail("UNSUPPORTED", "fitFont requires 2D parent hierarchy.");
    origSizes = [];
    if (source.numKeys > 0) {
      for (k = 1; k <= source.numKeys; k += 1) origSizes[k - 1] = source.keyValue(k).fontSize;
      oldSize = source.valueAtTime(time, true).fontSize;
    } else {
      origSizes[0] = source.value.fontSize;
      oldSize = origSizes[0];
    }
    states[i] = {
      layer: layer,
      source: source,
      origName: origName,
      oldRect: oldRect,
      oldWorld: oldWorld,
      origSizes: origSizes,
      oldSize: oldSize
    };
  }
  if (op.respace) {
    for (i = 1; i < states.length; i += 1) {
      oldGaps[i] =
        states[i].oldWorld.box[0] - (states[i - 1].oldWorld.box[0] + states[i - 1].oldWorld.box[2]);
    }
  }
  // 2. Swap font, fit width (2 iterations if keep === "width"), and compensate visual centre
  for (i = 0; i < states.length; i += 1) {
    layer = states[i].layer;
    source = states[i].source;
    origName = states[i].origName;
    oldRect = states[i].oldRect;
    origSizes = states[i].origSizes;
    uniqueId(changedLayerIds, layer.id);
    if (op.keep === "size") {
      writeFontScaled(layer, source, origSizes, null, origName);
    } else {
      writeFontScaled(layer, source, origSizes, 1, origName);
      rect1 = layer.sourceRectAtTime(time, false);
      if (oldRect.width > 0.001 && rect1.width > 0.001) {
        ratio1 = oldRect.width / rect1.width;
        writeFontScaled(layer, source, origSizes, ratio1, origName);
        rect2 = layer.sourceRectAtTime(time, false);
        if (rect2.width > 0.001) {
          ratio2 = ratio1 * (oldRect.width / rect2.width);
          writeFontScaled(layer, source, origSizes, ratio2, origName);
        }
      }
    }
    newRect = layer.sourceRectAtTime(time, false);
    dLocalX = newRect.left + newRect.width / 2 - (oldRect.left + oldRect.width / 2);
    dLocalY = newRect.top + newRect.height / 2 - (oldRect.top + oldRect.height / 2);
    group = layer.property("ADBE Transform Group");
    scale = group.property("ADBE Scale").value;
    rot = group.property("ADBE Rotate Z").value;
    sdx = dLocalX * (scale[0] / 100);
    sdy = dLocalY * (scale[1] / 100);
    rad = (rot * Math.PI) / 180;
    cos = Math.cos(rad);
    sin = Math.sin(rad);
    dx = -(cos * sdx - sin * sdy);
    dy = -(sin * sdx + cos * sdy);
    if (Math.abs(dx) > 0.000001 || Math.abs(dy) > 0.000001) shiftLayerPosition(layer, dx, dy);
    states[i].newRect = newRect;
    states[i].newSize =
      source.numKeys > 0 ? source.valueAtTime(time, true).fontSize : source.value.fontSize;
  }
  // 3. Optional respace: preserve horizontal gaps between consecutive world ink boxes
  if (op.respace) {
    curWorlds = [];
    shifts = [];
    for (i = 0; i < states.length; i += 1) {
      curWorlds[i] = measureLayerWorld(states[i].layer, time);
      shifts[i] = 0;
    }
    for (i = 1; i < states.length; i += 1) {
      shifts[i] =
        curWorlds[i - 1].box[0] +
        curWorlds[i - 1].box[2] +
        shifts[i - 1] +
        oldGaps[i] -
        curWorlds[i].box[0];
    }
    oldGroupCenter =
      (states[0].oldWorld.box[0] +
        (states[states.length - 1].oldWorld.box[0] + states[states.length - 1].oldWorld.box[2])) /
      2;
    newGroupCenter =
      (curWorlds[0].box[0] +
        shifts[0] +
        (curWorlds[states.length - 1].box[0] +
          curWorlds[states.length - 1].box[2] +
          shifts[states.length - 1])) /
      2;
    groupOffset = newGroupCenter - oldGroupCenter;
    for (i = 0; i < states.length; i += 1) {
      dx = shifts[i] - groupOffset;
      if (Math.abs(dx) <= 0.000001) continue;
      layer = states[i].layer;
      if (!layer.parent) {
        shiftLayerPosition(layer, dx, 0);
      } else {
        parentMat = layerMatrix(layer.parent, time, 0);
        if (!parentMat) fail("UNSUPPORTED", "fitFont requires 2D parent hierarchy.");
        det = parentMat[0] * parentMat[3] - parentMat[1] * parentMat[2];
        if (Math.abs(det) < 0.000000001) fail("UNSUPPORTED", "Parent transform is singular.");
        localDx = (parentMat[3] * dx) / det;
        localDy = (-parentMat[1] * dx) / det;
        shiftLayerPosition(layer, localDx, localDy);
      }
    }
  }
  for (i = 0; i < states.length; i += 1) {
    reportLayers[reportLayers.length] = {
      layerId: states[i].layer.id,
      oldSize: states[i].oldSize,
      newSize: states[i].newSize,
      oldWidth: states[i].oldRect.width,
      newWidth: states[i].newRect.width
    };
  }
  return {
    font: op.font,
    keep: op.keep,
    respace: op.respace,
    frame: op.frame,
    layers: reportLayers
  };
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
    copied = [],
    presets = [],
    recolored = [],
    fitFonts = [],
    createdImages = [],
    likeTargetComp,
    likeSourceLayer,
    aboveTargetLayer,
    copyTargetsReport,
    applyDeleted = {},
    compSelKey,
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
    unchangedAtFailure = false,
    revisionAtStart = -1,
    effectTokens = {},
    completed = 0;
  if (batch.compId === null) context = preflightProject(batch);
  else context = preflightBatch(batch);
  comp = context.comp;
  try {
    app.beginUndoGroup("AE Motion Agent: " + batch.summary.substr(0, 80));
    opened = true;
    revisionAtStart = project().revision;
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
        for (j = 0; j < op.layers.length; j += 1) applyDeleted[targetIdentity(op.layers[j])] = true;
        precomposeBatchLayers(op, batch, context, result, refs, compRefs, movedIds, itemIds);
        completed += 1;
        continue;
      }
      if (op.op === "copyAnimation" || op.op === "copyEffects") {
        if (op.op === "copyAnimation")
          copyTargetsReport = runCopyAnimation(
            op,
            comp,
            context.targets,
            null,
            applyDeleted,
            context.compSelections,
            null,
            {},
            null,
            true
          );
        else
          copyTargetsReport = runCopyEffects(
            op,
            comp,
            context.targets,
            null,
            applyDeleted,
            context.compSelections,
            null,
            effectTokens,
            null,
            {},
            { count: 0 },
            context.installed || installedEffects(),
            null,
            true
          );
        for (j = 0; j < copyTargetsReport.length; j += 1)
          uniqueId(result.changedLayerIds, copyTargetsReport[j].layerId);
        copied[copied.length] = {
          operationIndex: i,
          op: op.op,
          targets: copyTargetsReport
        };
        completed += 1;
        continue;
      }
      if (op.op === "recolor") {
        copyTargetsReport = runRecolor(
          op,
          comp,
          context.targets,
          applyDeleted,
          context.compSelections,
          result.changedLayerIds,
          true
        );
        copyTargetsReport.operationIndex = i;
        recolored[recolored.length] = copyTargetsReport;
        completed += 1;
        continue;
      }
      if (op.op === "fitFont") {
        copyTargetsReport = applyFitFont(
          op,
          comp,
          context.targets,
          context.fonts["$op:" + i],
          result.changedLayerIds
        );
        copyTargetsReport.operationIndex = i;
        fitFonts[fitFonts.length] = copyTargetsReport;
        completed += 1;
        continue;
      }
      if (op.op === "ownerAction") {
        ownerTargets = [];
        for (j = 0; j < op.targets.length; j += 1)
          ownerTargets[ownerTargets.length] = context.targets[targetIdentity(op.targets[j])];
        ownerResult = isPackAction(op.action)
          ? runPackAction(comp, ownerTargets, op)
          : ownerActionHandlers[op.action](comp, ownerTargets, op, batch.taskId);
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
        else if (op.op === "createImage") {
          likeTargetComp = comp;
          if (!likeTargetComp && op.like !== null && own(op.like, "compId"))
            likeTargetComp = getComp(op.like.compId);
          layer = importBatchImage(
            likeTargetComp,
            op,
            batch.taskId,
            context,
            sourceRefs,
            itemIds,
            folderIds
          );
        } else if (op.op === "createAdjustment")
          layer = comp.layers.addSolid(
            [1, 1, 1],
            op.name,
            comp.width,
            comp.height,
            comp.pixelAspect,
            comp.duration
          );
        else if (op.op === "placeComp") layer = comp.layers.add(context.placedComps["$" + op.ref]);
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
        if (comp) context.targets["$ref:" + op.ref] = layer;
        if (op.op === "createNull" || op.op === "createSolid" || op.op === "createAdjustment")
          recordBatchSource(layer, op, batch.taskId, context, sourceRefs, itemIds, folderIds);
        markCreated(layer, batch.taskId);
        if (op.op === "placeComp") {
          if (op.name !== null) layer.name = op.name;
          layer
            .property("ADBE Transform Group")
            .property("ADBE Position")
            .setValue(op.position !== null ? op.position : [comp.width / 2, comp.height / 2]);
          layer.startTime = op.startFrame * comp.frameDuration;
          if (op.above !== null) {
            aboveTargetLayer = context.targets[targetIdentity(op.above)];
            if (!aboveTargetLayer) fail("LAYER_NOT_FOUND", "The above layer is missing.");
            layer.moveBefore(aboveTargetLayer);
          }
        } else if (op.op === "createImage" && op.like !== null) {
          // Preflight resolves {id}/{compId, id} sources without caching them in targets.
          if (own(op.like, "ref")) likeSourceLayer = context.targets[targetIdentity(op.like)];
          else likeSourceLayer = project().layerByID(op.like.id);
          if (!likeSourceLayer) fail("LAYER_NOT_FOUND", "The like layer is missing.");
          createdImages[createdImages.length] = configureBatchImageLike(
            layer,
            likeSourceLayer,
            op,
            i
          );
        } else configureBatchLayer(layer, op, context.fonts["$" + op.ref]);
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
          applyDeleted[targetIdentity(op.layer)] = true;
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
        } else if (op.op === "setExpression") {
          property = null;
          if (op.effect !== null) property = effectTokensFor(effectTokens, op, layer);
          applySetExpression(op, layer, property, comp);
        } else if (listed(contract.batch.effectOperations, op.op)) {
          property = applyEffect(
            op,
            layer,
            effectTokensFor(effectTokens, op, layer),
            comp,
            context
          );
          if (op.op === "applyPreset") {
            property.operationIndex = i;
            presets[presets.length] = property;
          }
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
    // An operation that refused before its first native write (an owner
    // action's own checks) left the project revision as it was: report a
    // clean error instead of a partial result with nothing changed.
    try {
      unchangedAtFailure =
        completed === 0 &&
        result.createdLayerIds.length === 0 &&
        result.changedLayerIds.length === 0 &&
        project().revision === revisionAtStart;
    } catch (revisionReadError) {
      unchangedAtFailure = false;
    }
  } finally {
    if (opened) {
      try {
        // Native key/property writes can select an existing target too. Restore
        // after every attempted batch, not just creation/deletion/reordering.
        if (attempted && comp) restoreBatchSelection(comp, context.selections);
        if (attempted && context.compSelections) {
          for (compSelKey in context.compSelections)
            if (
              own(context.compSelections, compSelKey) &&
              (!comp || context.compSelections[compSelKey].comp.id !== comp.id)
            )
              restoreBatchSelection(
                context.compSelections[compSelKey].comp,
                context.compSelections[compSelKey].ids
              );
        }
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
  if (attempted && !unchangedAtFailure) mutationSerial += 1;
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
  if (copied.length > 0) result.data.copied = copied;
  if (presets.length > 0) result.data.presets = presets;
  if (recolored.length > 0) result.data.recolored = recolored;
  if (fitFonts.length > 0) result.data.fitFonts = fitFonts;
  if (createdImages.length > 0) result.data.createdImages = createdImages;
  try {
    if (comp) result.revision = stateRevision(comp);
    else result.revision = projectRevision();
  } catch (revisionError) {
    if (!caught) caught = revisionError;
  }
  if (caught) {
    caught.operationIndex = Math.min(i, batch.operations.length - 1);
    caught.partialChanges = attempted && !unchangedAtFailure;
    throw caught;
  }
  return result.data;
}
