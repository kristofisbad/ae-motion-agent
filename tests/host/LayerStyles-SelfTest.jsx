// Trusted Node-compiled layer-styles DATA plus inspection checks; no AI code.
// Covers: shape-content keys (keyed rect Size & Position inside a group),
// expression value vs preExpressionValue, effect key eases, text per-key fields
// + inkWidth/inkHeight, and setLayerStyle (all nine Layer Styles commands:
// add, edit, disable, inspect before/after, one undo group, selection
// restored; D31 asserts each command ID 9001-9005/9007 activates exactly its
// style group — groups always exist under "ADBE Layer Styles" — and that no
// other group changes its active state, plus that every contract matchName
// exists under it).
(function () {
  var runner = $.global.AE_SELFTEST,
    fixtures = /* @LAYER_STYLES_PLANS@ */ [],
    priorHost = $.global.AEMotionAgent,
    root = new File($.fileName).parent.parent.parent.fullName,
    nonce =
      new Date().getTime().toString(36) + "_" + Math.floor(Math.random() * 2147483647).toString(36),
    owner = "AEMotionAgentTest:v1 layerStyles=" + nonce,
    scratch = [],
    originalIds,
    originalQueue,
    passed = 0,
    failed = 0,
    lines = [],
    i,
    comp,
    sentinel,
    cardLayer,
    textLayer,
    raw,
    inspected,
    rectGroup,
    rectShape,
    rectSize,
    rectPos,
    posProp,
    srcText,
    doc1,
    doc2,
    cardMatch,
    textMatch;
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
      key;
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
    for (key in value)
      if (Object.prototype.hasOwnProperty.call(value, key))
        values[values.length] = encode(key) + ":" + encode(value[key]);
    return "{" + values.join(",") + "}";
  }
  function call(method, params) {
    return $.global.AEMotionAgent.execute(
      encode({ schemaVersion: 1, requestId: "layer_styles_native", method: method, params: params })
    );
  }
  function revision(targetComp) {
    var out = call("inspectComp", { compId: targetComp.id }),
      match = /"revision":"(r1-[A-Za-z0-9_-]+)"/.exec(out);
    require(out.indexOf('"status":"ok"') >= 0 && match, "Native inspect failed: " + out);
    return match[1];
  }
  function apply(targetComp, payload) {
    payload.compId = targetComp.id;
    payload.expectRevision = revision(targetComp);
    return call("applyBatch", { batch: payload });
  }
  function has(list, value) {
    var idx;
    for (idx = 0; idx < list.length; idx += 1) if (list[idx] === value) return true;
    return false;
  }
  function hasAll(list, wanted) {
    var idx;
    for (idx = 0; idx < wanted.length; idx += 1) if (!has(list, wanted[idx])) return false;
    return true;
  }
  function groupChildNames(group) {
    var names = [],
      idx;
    for (idx = 1; idx <= group.numProperties; idx += 1)
      names[names.length] = group.property(idx).matchName;
    return names;
  }
  // matchName -> "canSetEnabled/enabled" for every child of a group, to diff
  // active state before/after a Layer Styles command (D31: the groups always
  // exist; only their active state changes).
  function activeSnapshot(group) {
    var snap = {},
      idx,
      child;
    for (idx = 1; idx <= group.numProperties; idx += 1) {
      child = group.property(idx);
      snap[child.matchName] = (child.canSetEnabled ? 1 : 0) + "/" + (child.enabled ? 1 : 0);
    }
    return snap;
  }
  function firstInstalledFont() {
    var groups = app.fonts.allFonts,
      g,
      f,
      font;
    for (g = 0; g < groups.length; g += 1)
      for (f = 0; f < groups[g].length; f += 1) {
        font = groups[g][f];
        if (!font.isSubstitute && typeof font.postScriptName === "string" && font.postScriptName)
          return font.postScriptName;
      }
    throw new Error("No installed font found.");
  }
  try {
    require(app.project, "An open AE project is required.");
    require(parseInt(app.version, 10) >= 26 &&
      parseInt(app.version, 10) <= 27, "AE 2026 or 2027 is required.");
    originalIds = ids();
    originalQueue = app.project.renderQueue.numItems;
    app.beginSuppressDialogs();
    $.evalFile(root + "/dist/ae-panel/jsx/host.jsx");
    require($.global.AEMotionAgent, "Host failed to initialize.");

    comp = app.project.items.addComp("AEMotionAgent_LayerStyles_" + nonce, 1920, 1080, 1, 3, 30);
    comp.comment = owner;
    scratch[scratch.length] = comp;

    sentinel = comp.layers.addShape();
    sentinel.name = "Sentinel";
    sentinel.selected = true;

    // 1. Compiled plan: createShape (rect) + addEffect Gaussian Blur + setEffectKeys (eased)
    //    + setLayerStyle (stroke, colorOverlay, dropShadow) in one undo group.
    raw = apply(comp, fixtures[0].batch);
    check(raw.indexOf('"status":"ok"') >= 0, "LayerStyles create+effect+styles batch ok: " + raw);
    cardMatch = /"card":(\d+)/.exec(raw);
    require(cardMatch, "Created card ref missing: " + raw);
    cardLayer = app.project.layerByID(parseInt(cardMatch[1], 10));
    require(cardLayer, "Created card layer missing.");

    // Selection restored to sentinel only after menu-command layer style additions
    check(
      comp.selectedLayers.length === 1 && comp.selectedLayers[0].id === sentinel.id,
      "Selection restored to sentinel after setLayerStyle"
    );

    // Inspect before edits: styles present, effect key eases present, rect size/position present
    inspected = call("inspectLayers", { compId: comp.id, layerIds: [cardLayer.id] });
    check(inspected.indexOf('"styles":{') >= 0, "inspectLayers reports styles object");
    check(inspected.indexOf('"stroke":{') >= 0, "inspectLayers reports enabled stroke style");
    check(
      inspected.indexOf('"color":"#FF0000"') >= 0,
      "inspectLayers reports stroke color #FF0000"
    );
    check(
      inspected.indexOf('"position":"inside"') >= 0,
      "inspectLayers reports stroke position inside"
    );
    check(inspected.indexOf('"colorOverlay":{') >= 0, "inspectLayers reports enabled colorOverlay");
    check(inspected.indexOf('"dropShadow":{') >= 0, "inspectLayers reports enabled dropShadow");
    check(
      inspected.indexOf('"inInterpolation":"bezier"') >= 0,
      "Effect keys report inInterpolation"
    );
    check(inspected.indexOf('"outgoing":[') >= 0, "Effect keys report outgoing eases");
    check(inspected.indexOf('"size":{"value":[400,200]') >= 0, "Rect reports static size");
    check(inspected.indexOf('"position":{"value":[0,0]') >= 0, "Rect reports static position");

    // 2. Edit Stroke (size & position) and disable Color Overlay & Drop Shadow
    raw = apply(comp, {
      schemaVersion: 1,
      taskId: "ls_edit_disable",
      summary: "Edit stroke and disable overlay/shadow",
      compId: comp.id,
      expectRevision: "",
      operations: [
        {
          op: "setLayerStyle",
          layer: { id: cardLayer.id },
          style: "stroke",
          params: { size: 8, position: "outside", opacity: 90 }
        },
        {
          op: "setLayerStyle",
          layer: { id: cardLayer.id },
          style: "colorOverlay",
          params: { enabled: false }
        },
        {
          op: "setLayerStyle",
          layer: { id: cardLayer.id },
          style: "dropShadow",
          params: { enabled: false }
        }
      ]
    });
    check(raw.indexOf('"status":"ok"') >= 0, "setLayerStyle edit+disable ok: " + raw);
    inspected = call("inspectLayers", { compId: comp.id, layerIds: [cardLayer.id] });
    check(inspected.indexOf('"size":8') >= 0, "Edited stroke size is 8");
    check(inspected.indexOf('"position":"outside"') >= 0, "Edited stroke position is outside");
    check(inspected.indexOf('"colorOverlay":') < 0, "Disabled colorOverlay omitted from styles");
    check(inspected.indexOf('"dropShadow":') < 0, "Disabled dropShadow omitted from styles");

    // 3. Disable Stroke too -> styles omitted completely
    raw = apply(comp, {
      schemaVersion: 1,
      taskId: "ls_disable_stroke",
      summary: "Disable stroke",
      compId: comp.id,
      expectRevision: "",
      operations: [
        {
          op: "setLayerStyle",
          layer: { id: cardLayer.id },
          style: "stroke",
          params: { enabled: false }
        }
      ]
    });
    check(raw.indexOf('"status":"ok"') >= 0, "setLayerStyle disable stroke ok: " + raw);
    inspected = call("inspectLayers", { compId: comp.id, layerIds: [cardLayer.id] });
    check(inspected.indexOf('"styles":') < 0, "All styles disabled omits styles");

    // 3b. D31: the remaining Layer > Layer Styles commands (IDs confirmed on
    // AE 26.5). Every style group ALWAYS exists under "ADBE Layer Styles";
    // the command only activates it. Assert per command: the target group is
    // inactive before (canSetEnabled false or not enabled), canSetEnabled
    // and enabled true after, no OTHER group changed its active state, the
    // group's real children include every matchName the contract writes, and
    // the params round-trip through inspection.
    var d31Styles = [
      {
        style: "innerShadow",
        command: 9001,
        group: "innerShadow/enabled",
        params: { color: [0, 0, 1], opacity: 55, angle: -45, distance: 8, size: 6, choke: 20 },
        props: [
          "innerShadow/color",
          "innerShadow/opacity",
          "innerShadow/localLightingAngle",
          "innerShadow/distance",
          "innerShadow/blur",
          "innerShadow/chokeMatte"
        ],
        expect: [
          '"innerShadow":{',
          '"color":"#0000FF"',
          '"opacity":55',
          '"angle":-45',
          '"distance":8',
          '"size":6',
          '"choke":20'
        ]
      },
      {
        style: "outerGlow",
        command: 9002,
        group: "outerGlow/enabled",
        params: { color: [1, 1, 0], opacity: 70, size: 20, spread: 40, noise: 15 },
        props: [
          "outerGlow/color",
          "outerGlow/opacity",
          "outerGlow/blur",
          "outerGlow/chokeMatte",
          "outerGlow/noise"
        ],
        expect: [
          '"outerGlow":{',
          '"color":"#FFFF00"',
          '"opacity":70',
          '"size":20',
          '"spread":40',
          '"noise":15'
        ]
      },
      {
        style: "innerGlow",
        command: 9003,
        group: "innerGlow/enabled",
        params: { color: [0, 1, 1], opacity: 65, size: 14, choke: 10 },
        props: ["innerGlow/color", "innerGlow/opacity", "innerGlow/blur", "innerGlow/chokeMatte"],
        expect: ['"innerGlow":{', '"color":"#00FFFF"', '"opacity":65', '"size":14', '"choke":10']
      },
      {
        style: "bevelEmboss",
        command: 9004,
        group: "bevelEmboss/enabled",
        params: { size: 9, depth: 80, softness: 8, highlightOpacity: 60, shadowOpacity: 45 },
        props: [
          "bevelEmboss/blur",
          "bevelEmboss/strengthRatio",
          "bevelEmboss/softness",
          "bevelEmboss/highlightOpacity",
          "bevelEmboss/shadowOpacity"
        ],
        expect: [
          '"bevelEmboss":{',
          '"size":9',
          '"depth":80',
          '"softness":8',
          '"highlightOpacity":60',
          '"shadowOpacity":45'
        ]
      },
      {
        style: "satin",
        command: 9005,
        // D31 native fact (AE 26.5): Satin's group matchName prefix is
        // chromeFX/, not satin/.
        group: "chromeFX/enabled",
        params: { color: [1, 1, 1], opacity: 40, angle: 30, distance: 4, size: 7 },
        props: [
          "chromeFX/color",
          "chromeFX/opacity",
          "chromeFX/localLightingAngle",
          "chromeFX/distance",
          "chromeFX/blur"
        ],
        expect: [
          '"satin":{',
          '"color":"#FFFFFF"',
          '"opacity":40',
          '"angle":30',
          '"distance":4',
          '"size":7'
        ]
      },
      {
        style: "gradientOverlay",
        command: 9007,
        group: "gradientFill/enabled",
        params: { opacity: 85, angle: 15, scale: 120, reverse: true },
        props: [
          "gradientFill/opacity",
          "gradientFill/angle",
          "gradientFill/scale",
          "gradientFill/reverse"
        ],
        expect: [
          '"gradientOverlay":{',
          '"opacity":85',
          '"angle":15',
          '"scale":120',
          '"reverse":true'
        ]
      }
    ];
    var stylesGroup = cardLayer.property("ADBE Layer Styles");
    require(stylesGroup, "Card layer has no ADBE Layer Styles group.");
    var childNamesBefore = groupChildNames(stylesGroup);
    for (i = 0; i < d31Styles.length; i += 1) {
      var entry = d31Styles[i],
        beforeSnap = activeSnapshot(stylesGroup),
        afterSnap,
        othersChanged = [],
        k,
        name;
      var targetBefore = stylesGroup.property(entry.group);
      check(
        !!targetBefore && (!targetBefore.canSetEnabled || !targetBefore.enabled),
        entry.style +
          " group exists but is inactive before command " +
          entry.command +
          " (canSetEnabled=" +
          (targetBefore ? targetBefore.canSetEnabled : "missing") +
          ", enabled=" +
          (targetBefore ? targetBefore.enabled : "missing") +
          ")"
      );
      raw = apply(comp, {
        schemaVersion: 1,
        taskId: "ls_d31_" + entry.style,
        summary: "Add " + entry.style + " (command " + entry.command + ")",
        compId: comp.id,
        expectRevision: "",
        operations: [
          {
            op: "setLayerStyle",
            layer: { id: cardLayer.id },
            style: entry.style,
            params: entry.params
          }
        ]
      });
      check(raw.indexOf('"status":"ok"') >= 0, "setLayerStyle add " + entry.style + " ok: " + raw);
      stylesGroup = cardLayer.property("ADBE Layer Styles");
      afterSnap = activeSnapshot(stylesGroup);
      var targetAfter = stylesGroup.property(entry.group);
      check(
        !!targetAfter && targetAfter.canSetEnabled === true && targetAfter.enabled === true,
        entry.style + " group canSetEnabled and enabled after command " + entry.command
      );
      for (name in afterSnap) {
        if (!Object.prototype.hasOwnProperty.call(afterSnap, name)) continue;
        if (name === entry.group) continue;
        if (beforeSnap[name] !== afterSnap[name])
          othersChanged[othersChanged.length] =
            name + ":" + beforeSnap[name] + "->" + afterSnap[name];
      }
      check(
        othersChanged.length === 0,
        "No other style group changed active state for " +
          entry.style +
          (othersChanged.length ? " (changed: " + othersChanged.join(",") + ")" : "")
      );
      var children = groupChildNames(stylesGroup.property(entry.group));
      for (k = 0; k < entry.props.length; k += 1)
        check(
          has(children, entry.props[k]),
          entry.style +
            " group has child " +
            entry.props[k] +
            " (children: [" +
            children.join(",") +
            "])"
        );
      inspected = call("inspectLayers", { compId: comp.id, layerIds: [cardLayer.id] });
      for (k = 0; k < entry.expect.length; k += 1)
        check(
          inspected.indexOf(entry.expect[k]) >= 0,
          "inspectLayers reports " + entry.expect[k] + " for " + entry.style
        );
    }
    // Final group-set check: the child set is unchanged (all style groups are
    // always present) and exactly the Blending Options group plus the 10 style
    // groups exist (native AE 26.5); the active set is
    // exactly the 6 added D31 styles (stroke/colorOverlay/dropShadow were
    // disabled above).
    var finalNames = groupChildNames(cardLayer.property("ADBE Layer Styles")),
      expectedNames = [
        "ADBE Blend Options Group",
        "frameFX/enabled",
        "solidFill/enabled",
        "dropShadow/enabled",
        "innerShadow/enabled",
        "outerGlow/enabled",
        "innerGlow/enabled",
        "bevelEmboss/enabled",
        "chromeFX/enabled",
        "gradientFill/enabled",
        "patternFill/enabled"
      ];
    check(
      finalNames.length === expectedNames.length && hasAll(finalNames, expectedNames),
      "ADBE Layer Styles holds exactly Blending Options + the 10 always-present style groups: [" +
        finalNames.join(",") +
        "]"
    );
    check(
      finalNames.length === childNamesBefore.length && hasAll(finalNames, childNamesBefore),
      "No style group was added or removed by the commands"
    );
    var finalSnap = activeSnapshot(cardLayer.property("ADBE Layer Styles")),
      activeNames = [],
      expectedActive = [];
    for (i = 0; i < d31Styles.length; i += 1)
      expectedActive[expectedActive.length] = d31Styles[i].group;
    for (name in finalSnap) {
      if (!Object.prototype.hasOwnProperty.call(finalSnap, name)) continue;
      if (finalSnap[name] === "1/1") activeNames[activeNames.length] = name;
    }
    check(
      activeNames.length === expectedActive.length && hasAll(activeNames, expectedActive),
      "Exactly the 6 added styles are active: [" + activeNames.join(",") + "]"
    );
    // 3c. D31: contract max bounds are the native maxima (probed on AE 26.5) and
    // are not clamped natively (round-trip at max).
    raw = apply(comp, {
      schemaVersion: 1,
      taskId: "ls_d31_max",
      summary: "Set D31 style params to their native maxima",
      compId: comp.id,
      expectRevision: "",
      operations: [
        {
          op: "setLayerStyle",
          layer: { id: cardLayer.id },
          style: "outerGlow",
          params: { spread: 100, noise: 100 }
        },
        {
          op: "setLayerStyle",
          layer: { id: cardLayer.id },
          style: "bevelEmboss",
          params: { depth: 1000, softness: 16 }
        },
        {
          op: "setLayerStyle",
          layer: { id: cardLayer.id },
          style: "gradientOverlay",
          params: { scale: 150, angle: 360 }
        },
        {
          op: "setLayerStyle",
          layer: { id: cardLayer.id },
          style: "innerShadow",
          params: { distance: 30000, size: 250, angle: -360, choke: 100 }
        },
        {
          op: "setLayerStyle",
          layer: { id: cardLayer.id },
          style: "innerGlow",
          params: { choke: 100 }
        },
        {
          op: "setLayerStyle",
          layer: { id: cardLayer.id },
          style: "satin",
          params: { distance: 250, size: 250 }
        }
      ]
    });
    check(raw.indexOf('"status":"ok"') >= 0, "setLayerStyle D31 max-bounds edit ok: " + raw);
    inspected = call("inspectLayers", { compId: comp.id, layerIds: [cardLayer.id] });
    check(inspected.indexOf('"spread":100') >= 0, "outerGlow spread 100 not clamped");
    check(inspected.indexOf('"noise":100') >= 0, "outerGlow noise 100 not clamped");
    check(inspected.indexOf('"depth":1000') >= 0, "bevelEmboss depth 1000 not clamped");
    check(inspected.indexOf('"softness":16') >= 0, "bevelEmboss softness 16 not clamped");
    check(inspected.indexOf('"scale":150') >= 0, "gradientOverlay scale 150 not clamped");
    check(inspected.indexOf('"angle":360') >= 0, "gradientOverlay angle 360 not clamped");
    check(inspected.indexOf('"distance":30000') >= 0, "innerShadow distance 30000 not clamped");
    check(inspected.indexOf('"size":250') >= 0, "innerShadow size 250 not clamped");
    check(inspected.indexOf('"angle":-360') >= 0, "innerShadow angle -360 not clamped");
    check(inspected.indexOf('"choke":100') >= 0, "innerShadow/innerGlow choke 100 not clamped");
    check(inspected.indexOf('"distance":250') >= 0, "satin distance 250 not clamped");

    // 4. Shape-content keys (keyed rect Size & Position inside group) + harness-set expression
    rectGroup = cardLayer.property("ADBE Root Vectors Group").property(1);
    rectShape = rectGroup.property("ADBE Vectors Group").property(1);
    rectSize = rectShape.property("ADBE Vector Rect Size");
    rectPos = rectShape.property("ADBE Vector Rect Position");
    rectSize.setValueAtTime(0, [200, 100]);
    rectSize.setValueAtTime(1, [500, 300]);
    rectPos.setValueAtTime(0, [0, 0]);
    rectPos.setValueAtTime(1, [50, -25]);

    // Harness-only ExtendScript expression on Position to test value vs preExpressionValue
    posProp = cardLayer.property("ADBE Transform Group").property("ADBE Position");
    posProp.setValue([100, 200]);
    posProp.expression = "[value[0] + 50, value[1] + 25]";

    comp.time = 0.5;
    inspected = call("inspectLayers", { compId: comp.id, layerIds: [cardLayer.id] });
    check(inspected.indexOf('"ADBE Vector Rect Size"') >= 0, "vectors.keyed reports Rect Size");
    check(
      inspected.indexOf('"ADBE Vector Rect Position"') >= 0,
      "vectors.keyed reports Rect Position"
    );
    check(inspected.indexOf('"vectorPath":[1,1]') >= 0, "vectors.keyed reports vectorPath [1,1]");
    check(inspected.indexOf('"expression":true') >= 0, "Position reports expression: true");
    check(
      inspected.indexOf('"value":[150,225]') >= 0,
      "Position reports post-expression value [150,225]"
    );
    check(
      inspected.indexOf('"preExpressionValue":[100,200]') >= 0,
      "Position reports preExpressionValue [100,200]"
    );

    // 5. Text per-key fields + inkWidth/inkHeight
    textLayer = comp.layers.addText("Key1");
    // AE selects harness-created layers; keep the plan-restored selection under test.
    textLayer.selected = false;
    sentinel.selected = true;
    textLayer.name = "KeyedText";
    srcText = textLayer.property("ADBE Text Properties").property("ADBE Text Document");
    doc1 = srcText.value;
    doc1.font = firstInstalledFont();
    doc1.fontSize = 60;
    doc1.tracking = 20;
    srcText.setValueAtTime(0, doc1);
    doc2 = srcText.value;
    doc2.text = "Key2 Longer";
    doc2.fontSize = 90;
    doc2.tracking = 50;
    srcText.setValueAtTime(1, doc2);

    inspected = call("inspectLayers", { compId: comp.id, layerIds: [textLayer.id] });
    check(inspected.indexOf('"inkWidth":') >= 0, "Text reports inkWidth");
    check(inspected.indexOf('"inkHeight":') >= 0, "Text reports inkHeight");
    check(inspected.indexOf('"stroke":') >= 0, "Text reports stroke field");
    check(inspected.indexOf('"Key2 Longer"') >= 0, "Text keys report second key text");
    check(inspected.indexOf('"size":90') >= 0, "Text keys report second key size 90");
    check(inspected.indexOf('"tracking":50') >= 0, "Text keys report second key tracking 50");

    // 6. Final selection still sentinel only
    check(
      comp.selectedLayers.length === 1 && comp.selectedLayers[0].id === sentinel.id,
      "Selection restored to sentinel at end"
    );
  } catch (err) {
    failed += 1;
    lines[lines.length] = "Exception: " + (err && err.description ? err.description : String(err));
  } finally {
    $.global.AEMotionAgent = priorHost;
    for (i = scratch.length - 1; i >= 0; i -= 1) {
      try {
        if (scratch[i] && scratch[i].comment === owner) scratch[i].remove();
      } catch (cleanErr) {
        failed += 1;
        lines[lines.length] = "Cleanup failed: " + String(cleanErr);
      }
    }
    try {
      app.endSuppressDialogs(false);
    } catch (dialogErr) {}
    if (originalIds !== undefined) {
      check(ids() === originalIds, "Project items restored (" + originalIds + " -> " + ids() + ")");
      check(app.project.renderQueue.numItems === originalQueue, "Render queue unchanged");
    }
    if (runner)
      runner.report(
        failed === 0 && passed > 0,
        passed + " passed, " + failed + " failed; AE " + app.version,
        lines
      );
  }
})();
