import {
  PROPERTY_ALIASES,
  SCENE_CURVES,
  propertySpec,
  type PlanKey,
  type SceneAnimation,
  type SceneCurve
} from "@ae-motion-agent/contracts";

type Value = number | number[];
const OVERSHOOT = 0.1,
  OVERSHOOT_AT = 0.6;
const round = (value: number) => Math.round(value * 1000) / 1000;
function past(from: Value, to: Value): Value {
  return typeof to === "number"
    ? round(to + (to - (from as number)) * OVERSHOOT)
    : to.map((end, index) => round(end + (end - (from as number[])[index]!) * OVERSHOOT));
}
// Curve tracks -> custom keys: each key takes its incoming influence from the
// segment that ends at it and its outgoing influence from the one it starts.
export function curveKeys(animation: SceneAnimation): PlanKey[] {
  const keys = animation.keys as { frame: number; value: Value }[];
  if (animation.curve === undefined) return animation.keys as PlanKey[];
  const names = keys
    .slice(1)
    .map((_, index) =>
      Array.isArray(animation.curve) ? animation.curve[index]! : (animation.curve as SceneCurve)
    );
  const points: { frame: number; value: Value }[] = [keys[0]!];
  const segments: (readonly [number, number])[] = [];
  names.forEach((name, index) => {
    const [from, to] = [keys[index]!, keys[index + 1]!];
    if (name === "overshoot") {
      points.push({
        frame: from.frame + Math.round((to.frame - from.frame) * OVERSHOOT_AT),
        value: past(from.value, to.value)
      });
      segments.push(SCENE_CURVES.overshoot, SCENE_CURVES.inOut);
    } else segments.push(SCENE_CURVES[name]);
    points.push(to);
  });
  const dimensions = propertySpec(PROPERTY_ALIASES[animation.property])!.temporalDimensions;
  const side = (influence: number) =>
    Array.from({ length: dimensions }, () => ({ speed: 0, influence }));
  // The open ends (before the first key, after the last) keep AE's default.
  return points.map((point, index) => ({
    frame: point.frame,
    value: point.value,
    ease: "custom",
    incoming: side(index > 0 ? segments[index - 1]![1] : 100 / 6),
    outgoing: side(index < segments.length ? segments[index]![0] : 100 / 6)
  })) as PlanKey[];
}
