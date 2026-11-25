// Colorama Output Cycle (D16): a 2..64 stop gradient the server bakes into a
// generated .ffx preset (packages/core colorama-preset.ts). Stops are normalised
// to what the preset stores: position 0..65535 and one A, R, G, B byte each.
export interface OutputCycleStop {
  pos: number;
  color: string;
  alpha?: number;
}
export interface NormalizedStop {
  position: number;
  alpha: number;
  red: number;
  green: number;
  blue: number;
}
export const OUTPUT_CYCLE_LIMITS = { min: 2, max: 64, maxPosition: 65535 } as const;
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
/** Message when the cycle is not a sorted list of 2-64 stops, undefined when valid. */
export function outputCycleProblem(value: unknown): string | undefined {
  if (
    !Array.isArray(value) ||
    value.length < OUTPUT_CYCLE_LIMITS.min ||
    value.length > OUTPUT_CYCLE_LIMITS.max
  )
    return (
      "outputCycle must be a list of " +
      OUTPUT_CYCLE_LIMITS.min +
      "-" +
      OUTPUT_CYCLE_LIMITS.max +
      " stops {pos, color, alpha?}."
    );
  let previous = -1;
  for (const stop of value as unknown[]) {
    if (
      !record(stop) ||
      !Object.keys(stop).every((key) => key === "pos" || key === "color" || key === "alpha") ||
      typeof stop.pos !== "number" ||
      !Number.isFinite(stop.pos) ||
      stop.pos < 0 ||
      stop.pos > 1 ||
      typeof stop.color !== "string" ||
      !/^#[0-9a-fA-F]{6}$/.test(stop.color) ||
      (stop.alpha !== undefined &&
        (typeof stop.alpha !== "number" ||
          !Number.isFinite(stop.alpha) ||
          stop.alpha < 0 ||
          stop.alpha > 1))
    )
      return "Each outputCycle stop is {pos: 0..1, color: #RRGGBB, alpha?: 0..1}.";
    if (stop.pos < previous) return "outputCycle stops must be sorted by pos.";
    previous = stop.pos;
  }
  return undefined;
}
export function normalizeOutputCycle(cycle: readonly OutputCycleStop[]): NormalizedStop[] {
  return cycle.map((stop) => ({
    position: Math.round(stop.pos * OUTPUT_CYCLE_LIMITS.maxPosition),
    alpha: Math.round((stop.alpha ?? 1) * 255),
    red: parseInt(stop.color.slice(1, 3), 16),
    green: parseInt(stop.color.slice(3, 5), 16),
    blue: parseInt(stop.color.slice(5, 7), 16)
  }));
}
// cyrb53: 53-bit string hash, run with two seeds for a 26-hex-digit file name
// (a name, not a security boundary; no node:crypto so contracts stay browser-safe).
function cyrb53(text: string, seed: number): number {
  let h1 = 0xdeadbeef ^ seed,
    h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
/** Stable 26-hex name of the normalised cycle: the generated preset's identity. */
export function outputCycleHash(cycle: readonly OutputCycleStop[]): string {
  const text = normalizeOutputCycle(cycle)
    .map((stop) => [stop.position, stop.alpha, stop.red, stop.green, stop.blue].join(":"))
    .join(",");
  return (
    cyrb53(text, 1).toString(16).padStart(14, "0").slice(-13) +
    cyrb53(text, 7).toString(16).padStart(14, "0").slice(-13)
  );
}
/** Batch file token for a generated preset ("generated:<hash>"). */
export function generatedPresetFile(cycle: readonly OutputCycleStop[]): string {
  return "generated:" + outputCycleHash(cycle);
}
