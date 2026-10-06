import { LIMITS, type AgentError, type JsonValue } from "./index";
import { PLAN_LIMITS, isPlainJson } from "./plan";

export interface PropertyState {
  path: string[];
  value: JsonValue;
  keys: { timeSeconds: number; value: JsonValue }[];
  expressionEnabled: boolean;
  dimensionsSeparated: boolean;
  canVaryOverTime: boolean;
  rovingKeys: boolean;
}
export interface LayerState {
  id: number;
  parentId: number | null;
  type: "text" | "shape" | "null" | "footage" | "precomp" | "camera" | "light";
  locked: boolean;
  threeD: boolean;
  owned: boolean;
  timing: { startSeconds: number; inSeconds: number; outSeconds: number };
  properties: PropertyState[];
}
export interface PlanContext {
  schemaVersion: 1;
  hostSessionId: string;
  revision: string;
  comp: {
    id: number;
    width: number;
    height: number;
    frameRate: number;
    frameDuration: number;
    durationSeconds: number;
    layerCount: number;
  };
  layers: LayerState[];
  fonts: string[];
}
function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function positive(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}
function id(value: unknown): value is number {
  return positive(value) && Number.isSafeInteger(value);
}
// Normalized context is intentionally independent of names, indices and localized
// display data. The executor obtains it from the authenticated read-only host.
export function contextProblem(value: unknown): AgentError | undefined {
  const invalid = (): AgentError => ({
    code: "PROTOCOL_MISMATCH",
    message: "A complete, current detailed inspection is required.",
    retryable: false,
    partialChanges: false,
    hint: "Update matching panel/client builds and inspect again."
  });
  if (
    !isPlainJson(value) ||
    !object(value) ||
    value.schemaVersion !== 1 ||
    typeof value.hostSessionId !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/.test(value.hostSessionId) ||
    typeof value.revision !== "string" ||
    !/^r1-[A-Za-z0-9_-]{1,240}$/.test(value.revision) ||
    !object(value.comp) ||
    !id(value.comp.id) ||
    !id(value.comp.width) ||
    !id(value.comp.height) ||
    !positive(value.comp.frameRate) ||
    !positive(value.comp.frameDuration) ||
    value.comp.frameDuration < 0.000001 ||
    value.comp.frameDuration > 1000 ||
    !positive(value.comp.durationSeconds) ||
    value.comp.durationSeconds > 10000000 ||
    !Number.isSafeInteger(value.comp.layerCount) ||
    !Array.isArray(value.layers) ||
    value.layers.length > LIMITS.inspectLayers ||
    value.layers.length !== value.comp.layerCount ||
    !Array.isArray(value.fonts) ||
    value.fonts.length > PLAN_LIMITS.fonts ||
    !value.fonts.every((font) => typeof font === "string" && font.length > 0 && font.length <= 256)
  )
    return invalid();
  const seen = new Set<number>();
  const parents = new Map<number, number | null>();
  for (const layer of value.layers) {
    if (
      !object(layer) ||
      !id(layer.id) ||
      seen.has(layer.id) ||
      !(layer.parentId === null || id(layer.parentId)) ||
      typeof layer.type !== "string" ||
      !["text", "shape", "null", "footage", "precomp", "camera", "light"].includes(layer.type) ||
      typeof layer.locked !== "boolean" ||
      typeof layer.threeD !== "boolean" ||
      typeof layer.owned !== "boolean" ||
      !object(layer.timing) ||
      ![layer.timing.startSeconds, layer.timing.inSeconds, layer.timing.outSeconds].every(
        (time) => typeof time === "number" && Number.isFinite(time)
      ) ||
      !Array.isArray(layer.properties)
    )
      return invalid();
    seen.add(layer.id);
    parents.set(layer.id, layer.parentId as number | null);
    const paths = new Set<string>();
    for (const property of layer.properties) {
      if (
        !object(property) ||
        !Array.isArray(property.path) ||
        property.path.length !== 2 ||
        !property.path.every((part) => typeof part === "string") ||
        !Array.isArray(property.keys) ||
        property.keys.length > LIMITS.inspectKeys ||
        typeof property.expressionEnabled !== "boolean" ||
        typeof property.dimensionsSeparated !== "boolean" ||
        typeof property.canVaryOverTime !== "boolean" ||
        typeof property.rovingKeys !== "boolean" ||
        !Object.prototype.hasOwnProperty.call(property, "value")
      )
        return invalid();
      const path = property.path.join("/");
      if (paths.has(path)) return invalid();
      paths.add(path);
      let last = -Infinity;
      for (const key of property.keys) {
        if (
          !object(key) ||
          typeof key.timeSeconds !== "number" ||
          !Number.isFinite(key.timeSeconds) ||
          key.timeSeconds <= last ||
          !Object.prototype.hasOwnProperty.call(key, "value")
        )
          return invalid();
        last = key.timeSeconds;
      }
    }
  }
  // A missing parent in the complete comp inspection indicates inconsistent data.
  for (const layer of value.layers as LayerState[]) {
    const visited = new Set<number>([layer.id]);
    let parent = layer.parentId;
    while (parent !== null) {
      if (!seen.has(parent) || visited.has(parent)) return invalid();
      visited.add(parent);
      parent = parents.get(parent)!;
    }
  }
  return undefined;
}
