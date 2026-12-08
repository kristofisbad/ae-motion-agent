// AutoCarousel v11 carousel math (ES3, single source).
// The panel preview loads this file, the host includes it, and the host
// copies each function's source into the generated card expressions, so the
// preview, the host checks, and the rig always share one implementation.
// Every function must stay self-contained: no globals but Math and other
// acm* functions. Space is After Effects': x right, y down, z away from the
// viewer. A layer's front faces -z.

// Signed card offset from the front card, wrapped into [-n/2, n/2), or
// with oneSided into [-0.5, n - 0.5): every card behind the front card,
// and the front card leaves forward before it wraps to the back.
function acmSlot(cardIndex, motion, count, oneSided) {
    var s = (cardIndex - motion) % count;
    if (oneSided) {
        if (s < 0) s += count;
        if (s >= count - 0.5) s -= count;
        return s;
    }
    if (s >= count / 2) s -= count;
    if (s < -count / 2) s += count;
    return s;
}

// 0 at the front card, 1 at Range card steps or further.
function acmWeight(distance, range) {
    if (range <= 0) return distance > 0 ? 1 : 0;
    return Math.min(1, Math.abs(distance) / range);
}

// Repeatable pseudo random number in [0, 1) per seed, card, and channel.
function acmRandom(seed, cardSeed, channel) {
    var x = Math.sin(seed * 12.9898 + cardSeed * 78.233 + channel * 37.719) * 43758.5453;
    return x - Math.floor(x);
}

function acmAdd(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function acmSub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function acmMul(a, k) { return [a[0] * k, a[1] * k, a[2] * k]; }
function acmDot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function acmCross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function acmNorm(a) {
    var length = Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
    return length > 1e-9 ? [a[0] / length, a[1] / length, a[2] / length] : [0, 0, 0];
}

// Rotates v like an After Effects 3D layer: Rx(x) * Ry(y) * Rz(z) * v, degrees.
function acmRotate(v, rx, ry, rz) {
    var a = rx * Math.PI / 180, b = ry * Math.PI / 180, c = rz * Math.PI / 180;
    var x = v[0] * Math.cos(c) - v[1] * Math.sin(c);
    var y = v[0] * Math.sin(c) + v[1] * Math.cos(c);
    var z = v[2];
    var x2 = x * Math.cos(b) + z * Math.sin(b);
    var z2 = -x * Math.sin(b) + z * Math.cos(b);
    return [x2, y * Math.cos(a) - z2 * Math.sin(a), y * Math.sin(a) + z2 * Math.cos(a)];
}

// Card position and path direction in carousel space for the built-in
// shapes. cfg: {shape, dim, spacing, sides, direction, width, height,
// depth, arc, rise, radius}; sides 2 puts every Line card behind the
// front card, direction 2 runs the Line downward (negative Spacing: up),
// negative Height (2D) or Depth (3D) puts the Ellipse front card at the top (2D) or farthest away (3D).
// Returns {p, t, distance, side}; distance is in card steps from the front.
function acmShape(cfg, cardIndex, count, motion) {
    var s = acmSlot(cardIndex, motion, count, cfg.shape === "linear" && cfg.sides === 2);
    var result = {p: [0, 0, 0], t: [1, 0, 0], distance: Math.abs(s), side: s < 0 ? -1 : 1};
    if (cfg.shape === "ellipse") {
        var angle = s * cfg.arc / count * Math.PI / 180;
        var w = cfg.width / 2;
        if (cfg.dim === "2D") {
            var h = cfg.height / 2;
            result.p = [Math.sin(angle) * w, Math.cos(angle) * h, 0];
            result.t = acmNorm([Math.cos(angle) * w, -Math.sin(angle) * h, 0]);
        } else {
            var d = cfg.depth / 2;
            var rise = cfg.rise || 0;
            result.p = [Math.sin(angle) * w, rise === 0 ? 0 : s * rise, -Math.cos(angle) * d];
            if (rise === 0) {
                result.t = acmNorm([Math.cos(angle) * w, 0, Math.sin(angle) * d]);
            } else {
                var k = cfg.arc / count * Math.PI / 180;
                result.t = acmNorm([Math.cos(angle) * w * k, rise, Math.sin(angle) * d * k]);
            }
            result.r = w === 0 && d === 0 ? [Math.sin(angle), 0, -Math.cos(angle)] : [Math.sin(angle) * w, 0, -Math.cos(angle) * d];
        }
        if (result.t[0] === 0 && result.t[1] === 0 && result.t[2] === 0) result.t = [1, 0, 0];
    } else if (cfg.shape === "sphere") {
        // Cards keep fixed spots on a Fibonacci sphere, shifted so card 0
        // sits on the equator facing the viewer; motion spins the sphere
        // around Y by one card share of a turn per card step.
        var k = (((cardIndex % count) + count) % count + Math.floor(count / 2)) % count;
        var y = 1 - 2 * (k + 0.5) / count;
        var ring = Math.sqrt(Math.max(0, 1 - y * y));
        var theta = (k - Math.floor(count / 2)) * Math.PI * (3 - Math.sqrt(5)) - motion * Math.PI * 2 / count;
        result.p = [Math.sin(theta) * ring * cfg.radius, y * cfg.radius, -Math.cos(theta) * ring * cfg.radius];
        result.t = [Math.cos(theta), 0, Math.sin(theta)];
        var front = Math.acos(Math.max(-1, Math.min(1, -result.p[2] / Math.max(1e-9, cfg.radius))));
        result.distance = front / (Math.PI * 2 / count);
        result.side = result.p[0] < 0 ? -1 : 1;
    } else if (cfg.direction === 2) {
        result.p = [0, s * cfg.spacing, 0];
        result.t = [0, 1, 0];
    } else {
        result.p = [s * cfg.spacing, 0, 0];
    }
    return result;
}

// Builds an arc-length table from Bezier path vertices (2D or 3D points).
function acmPathTable(points, inTangents, outTangents, closed) {
    var samples = [];
    var lengths = [];
    var total = 0;
    var steps = 12;
    var segments = closed ? points.length : points.length - 1;
    function at(i) { return [points[i][0], points[i][1], points[i].length > 2 ? points[i][2] : 0]; }
    function tangent(list, i) { return [list[i][0], list[i][1], list[i].length > 2 ? list[i][2] : 0]; }
    for (var seg = 0; seg < segments; seg++) {
        var a = at(seg);
        var b = at((seg + 1) % points.length);
        var c1 = acmAdd(a, tangent(outTangents, seg));
        var c2 = acmAdd(b, tangent(inTangents, (seg + 1) % points.length));
        for (var step = seg === 0 ? 0 : 1; step <= steps; step++) {
            var u = step / steps;
            var v = 1 - u;
            var point = acmAdd(acmAdd(acmMul(a, v * v * v), acmMul(c1, 3 * v * v * u)), acmAdd(acmMul(c2, 3 * v * u * u), acmMul(b, u * u * u)));
            if (samples.length) total += Math.sqrt(acmDot(acmSub(point, samples[samples.length - 1]), acmSub(point, samples[samples.length - 1])));
            samples.push(point);
            lengths.push(total);
        }
    }
    return {samples: samples, lengths: lengths, total: total, closed: !!closed};
}

// Point and direction at an arc length. Closed paths wrap; open paths
// continue straight past their ends.
function acmPathAt(table, distance) {
    var n = table.samples.length;
    if (n < 2 || table.total <= 0) return {p: n ? table.samples[0] : [0, 0, 0], t: [1, 0, 0]};
    var d = distance;
    if (table.closed) d = ((d % table.total) + table.total) % table.total;
    var lo = 0;
    var hi = n - 1;
    if (d <= 0) hi = 1;
    else if (d >= table.total) lo = n - 2;
    else {
        while (hi - lo > 1) {
            var mid = Math.floor((lo + hi) / 2);
            if (table.lengths[mid] <= d) lo = mid; else hi = mid;
        }
    }
    if (hi <= lo) hi = lo + 1;
    var span = table.lengths[hi] - table.lengths[lo];
    var u = span > 0 ? (d - table.lengths[lo]) / span : 0;
    var dir = acmSub(table.samples[hi], table.samples[lo]);
    return {p: acmAdd(table.samples[lo], acmMul(dir, u)), t: acmNorm(dir)};
}

// Card frame (columns X right, Y down, Z back) in carousel space.
// orient: 1 Off, 3 Along Path, 4 Towards Center, 5 Outward (Towards Camera
// is world space, see acmCameraFrame).
function acmFrame(orient, p, t, r) {
    var down = [0, 1, 0];
    var radial = r || p;
    var x;
    var y;
    var z;
    if (orient === 3 || (orient === 5 && acmDot(radial, radial) > 1e-6)) {
        x = acmNorm(orient === 3 ? t : radial);
        if (Math.abs(acmDot(x, down)) > 0.999) down = [0, 0, 1];
        y = acmNorm(acmSub(down, acmMul(x, acmDot(down, x))));
        return [x, y, acmCross(x, y)];
    }
    if (orient === 4 && acmDot(radial, radial) > 1e-6) {
        z = acmNorm(radial);
        if (Math.abs(acmDot(z, down)) > 0.999) down = [0, 0, 1];
        x = acmNorm(acmCross(down, z));
        return [x, acmCross(z, x), z];
    }
    return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
}

// World frame that faces the eye, upright to the camera's down vector.
function acmCameraFrame(position, eye, cameraDown) {
    var z = acmNorm(acmSub(position, eye));
    var down = acmNorm(cameraDown);
    if (Math.abs(acmDot(z, down)) > 0.999) down = [0, 0, 1];
    var x = acmNorm(acmCross(down, z));
    return [x, acmCross(z, x), z];
}

// Turns a frame 180 degrees around its own Y axis when its front (-Z)
// faces away from the eye, so cards are never seen mirrored.
function acmFaceEye(frame, position, eye) {
    if (acmDot(acmMul(frame[2], -1), acmSub(eye, position)) >= 0) return frame;
    return [acmMul(frame[0], -1), frame[1], acmMul(frame[2], -1)];
}

// Expresses a world frame in a parent's frame (columns, orthonormalized).
function acmToParent(frame, parentFrame) {
    var px = acmNorm(parentFrame[0]);
    var py = acmNorm(acmSub(parentFrame[1], acmMul(px, acmDot(parentFrame[1], px))));
    var pz = acmCross(px, py);
    function local(v) { return [acmDot(v, px), acmDot(v, py), acmDot(v, pz)]; }
    return [local(frame[0]), local(frame[1]), local(frame[2])];
}

// Orientation [x, y, z] in degrees for a frame, inverse of acmRotate.
function acmEuler(frame) {
    var m02 = frame[2][0];
    var b = Math.asin(Math.max(-1, Math.min(1, m02)));
    var a;
    var c;
    if (Math.abs(Math.cos(b)) > 1e-6) {
        a = Math.atan2(-frame[2][1], frame[2][2]);
        c = Math.atan2(-frame[1][0], frame[0][0]);
    } else {
        a = Math.atan2(frame[1][2], frame[1][1]);
        c = 0;
    }
    var k = 180 / Math.PI;
    return [a * k, b * k, c * k];
}

// Opacity factor that hides the wrap of open shapes: a card fades out over
// the last half card step before it jumps to the other end, and back in.
// slot is the signed acmSlot value.
function acmEdgeFade(slot, count, open, oneSided) {
    if (!open) return 1;
    var room = oneSided ? Math.min(slot + 0.5, count - 0.5 - slot) : count / 2 - Math.abs(slot);
    return Math.max(0, Math.min(1, room / 0.5));
}

// Stable per-card size factor, up to amount percent bigger or smaller.
function acmRandomScale(seed, cardSeed, amount) {
    return Math.max(0, 1 + (acmRandom(seed, cardSeed, 5) * 2 - 1) * amount / 100);
}

// Blends the front card's value toward the Other Cards value.
function acmBlend(front, other, weight) {
    return front + (other - front) * weight;
}
