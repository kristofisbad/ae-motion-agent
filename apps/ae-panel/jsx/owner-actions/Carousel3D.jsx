// AutoCarousel v11 3D card expressions (ExtendScript ES3). Four per card:
// Position, Orientation (which also carries the rig's card rotation), Scale,
// and Opacity. The card's own X/Y/Z Rotation stay untouched; the controller
// layer's own transform carries the whole carousel. Each effect
// read costs time, so settings that are often neutral (Other Cards, Random)
// are read first and the rest is skipped while they are.

function ac3DCardExpressions(shape, instanceId, slot, count, seed, controllerIndex) {
    var index = acSchemaIndex("3D", shape);
    var expressions = {};
    expressions["ADBE Position"] = acCardPrelude("3D", shape, instanceId, slot, count, seed, controllerIndex, "full", ["acmAdd", "acmRandom"]) +
        "var acRP = acv(" + index.randPos + "), acOZ = acv(" + index.otherZ + ");\n" +
        "var acP = g.p;\n" +
        "if (acRP !== 0) { var rs = acv(" + index.seed + "); acP = acmAdd(acP, [(acmRandom(rs, cs, 1) * 2 - 1) * acRP, (acmRandom(rs, cs, 2) * 2 - 1) * acRP, (acmRandom(rs, cs, 3) * 2 - 1) * acRP]); }\n" +
        "if (acOZ !== 0) acP = acmAdd(acP, [0, 0, acWeight(g) * acOZ]);\n" +
        "var acWorld = ctrl.toWorld(acP);\n" +
        "return thisLayer.hasParent ? thisLayer.parent.fromWorld(acWorld) : acWorld;" + AC_EXPRESSION_END;
    // Path needs the full geometry for Facing Path and Center; the other
    // shapes compute the shape only when Facing needs it.
    var orientMath = ["acmAdd", "acmMul", "acmRotate", "acmRandom", "acmNorm", "acmFrame", "acmCameraFrame", "acmFaceEye", "acmToParent", "acmEuler", "acGeometry"];
    expressions["ADBE Orientation"] = acCardPrelude("3D", shape, instanceId, slot, count, seed, controllerIndex, "slot", orientMath) +
        "var acO = Math.round(acv(" + index.autoOrient + "));\n" +
        "var acG = acO === 3 || acO === 4 || acO === 5 ? acGeometry() : null;\n" +
        "var acPos = transform.position.value;\n" +
        "var acWorld = thisLayer.hasParent ? thisLayer.parent.toWorld(acPos) : acPos;\n" +
        "var acCam = thisComp.activeCamera;\n" +
        "var acEye = acCam.toWorld([0, 0, 0]);\n" +
        "var acF;\n" +
        "if (acO === 2) acF = acmCameraFrame(acWorld, acEye, acCam.toWorldVec([0, 1, 0]));\n" +
        "else {\n" +
        "    var acL = acG === null ? [[1, 0, 0], [0, 1, 0], [0, 0, 1]] : acmFrame(acO, acG.p, acG.t, acG.r);\n" +
        "    acF = [];\n" +
        "    for (var k = 0; k < 3; k++) acF.push(acmNorm(ctrl.toWorldVec(acL[k])));\n" +
        "}\n" +
        "acF = acmFaceEye(acF, acWorld, acEye);\n" +
        "var acCR = [0, 0, 0];\n" +
        "var acOR = acv(" + index.otherRot + ");\n" +
        "if (acOR !== 0) { var acI = acSlot(); acCR[1] += acI.side * acWeight(acI) * acOR; }\n" +
        "var acRR = acv(" + index.randRot + ");\n" +
        "if (acRR !== 0) { var acRS = acv(" + index.seed + "); for (var r = 0; r < 3; r++) acCR[r] += (acmRandom(acRS, cs, [6, 7, 4][r]) * 2 - 1) * acRR; }\n" +
        "var acB = acF;\n" +
        "if (acCR[0] !== 0 || acCR[1] !== 0 || acCR[2] !== 0) {\n" +
        "    var acC = [acmRotate([1, 0, 0], acCR[0], acCR[1], acCR[2]), acmRotate([0, 1, 0], acCR[0], acCR[1], acCR[2]), acmRotate([0, 0, 1], acCR[0], acCR[1], acCR[2])];\n" +
        "    acB = [];\n" +
        "    for (var c = 0; c < 3; c++) acB.push(acmAdd(acmAdd(acmMul(acF[0], acC[c][0]), acmMul(acF[1], acC[c][1])), acmMul(acF[2], acC[c][2])));\n" +
        "}\n" +
        "if (thisLayer.hasParent) acB = acmToParent(acB, [thisLayer.parent.toWorldVec([1, 0, 0]), thisLayer.parent.toWorldVec([0, 1, 0]), thisLayer.parent.toWorldVec([0, 0, 1])]);\n" +
        "return acmEuler(acB);" + AC_EXPRESSION_END;
    expressions["ADBE Scale"] = acCardPrelude("3D", shape, instanceId, slot, count, seed, controllerIndex, "slot", ["acmBlend", "acmDot", "acmSub", "acmRandomScale"]) +
        acScaleFactors(index) +
        // toWorldVec scales by the inverse of the layer's Scale, so the
        // controller's size comes from two points.
        "var acX = acmSub(ctrl.toWorld([1, 0, 0]), ctrl.toWorld([0, 0, 0]));\n" +
        "var acK = acSF * Math.sqrt(acmDot(acX, acX));\n" +
        "return [value[0] * acK, value[1] * acK, value[2] * acK];" + AC_EXPRESSION_END;
    expressions["ADBE Opacity"] = acCardPrelude("3D", shape, instanceId, slot, count, seed, controllerIndex, "slot", ["acmBlend", "acmEdgeFade"]) +
        acOpacityBody("3D", shape) + AC_EXPRESSION_END;
    return expressions;
}
