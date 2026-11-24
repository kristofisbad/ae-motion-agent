// 2D affine matrix math matching AE's layer-to-comp transform chain:
// T(position) * R(rotation) * S(scale / 100) * T(-anchor).
// Matrix layout: [a, b, c, d, e, f] where x' = a*x + c*y + e, y' = b*x + d*y + f.
// Mirrors host.jsx's ES3 layerMatrix/measureLayer so Node tests and FakeAe share
// the exact same geometry formulas.

export type Affine2D = [number, number, number, number, number, number];

export interface Transform2D {
  anchor: [number, number];
  position: [number, number];
  scale: [number, number];
  rotation: number;
}

export interface Rect2D {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface WorldMeasure {
  box: [number, number, number, number];
  anchor: [number, number];
}

export const IDENTITY_AFFINE: Affine2D = [1, 0, 0, 1, 0, 0];

export function multiplyAffine(m: Affine2D, n: Affine2D): Affine2D {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5]
  ];
}

export function invertAffine(m: Affine2D): Affine2D | null {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  const inv = 1 / det;
  const a = m[3] * inv;
  const b = -m[1] * inv;
  const c = -m[2] * inv;
  const d = m[0] * inv;
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
}

export function localMatrix2D(t: Transform2D): Affine2D {
  const rad = (t.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const sx = t.scale[0] / 100;
  const sy = t.scale[1] / 100;
  return multiplyAffine(
    [cos, sin, -sin, cos, t.position[0], t.position[1]],
    [sx, 0, 0, sy, -t.anchor[0] * sx, -t.anchor[1] * sy]
  );
}

// Composes a parent chain ordered from outermost ancestor to target layer.
export function chainMatrix2D(chainFromRoot: readonly Transform2D[]): Affine2D {
  let matrix = IDENTITY_AFFINE;
  for (const step of chainFromRoot) matrix = multiplyAffine(matrix, localMatrix2D(step));
  return matrix;
}

export function applyAffine(m: Affine2D, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

// Axis-aligned comp-space bounding box [left, top, width, height] of rect plus
// the comp-space coordinates of anchor.
export function measureWorld2D(
  matrix: Affine2D,
  rect: Rect2D,
  anchor: [number, number]
): WorldMeasure {
  const x0 = rect.left;
  const y0 = rect.top;
  const x1 = rect.left + rect.width;
  const y1 = rect.top + rect.height;
  const corners: [number, number][] = [
    applyAffine(matrix, x0, y0),
    applyAffine(matrix, x1, y0),
    applyAffine(matrix, x1, y1),
    applyAffine(matrix, x0, y1)
  ];
  let minX = corners[0]![0];
  let minY = corners[0]![1];
  let maxX = minX;
  let maxY = minY;
  for (let i = 1; i < corners.length; i += 1) {
    const [x, y] = corners[i]!;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return {
    box: [minX, minY, maxX - minX, maxY - minY],
    anchor: applyAffine(matrix, anchor[0], anchor[1])
  };
}

// Position delta in parent space that keeps a layer motionless on screen when
// Anchor Point moves from oldAnchor to newAnchor under constant scale & rotation.
export function centerAnchorDelta(
  oldAnchor: [number, number],
  newAnchor: [number, number],
  scale: [number, number],
  rotation: number
): [number, number] {
  const sdx = (newAnchor[0] - oldAnchor[0]) * (scale[0] / 100);
  const sdy = (newAnchor[1] - oldAnchor[1]) * (scale[1] / 100);
  const rad = (rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return [cos * sdx - sin * sdy, sin * sdx + cos * sdy];
}
