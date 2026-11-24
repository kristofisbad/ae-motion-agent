import {
  agentError,
  type EditPlan,
  type LayerState,
  type PlanContext,
  type PlanOperation
} from "@ae-motion-agent/contracts";
import { MotionAgentError } from "./errors";

export interface PlanExpansion {
  plan: EditPlan;
  // Caller-facing notes mapping each macro to its expanded operation indices.
  notes: string[];
}
// Inspected seconds come from native frame times; anything farther than this
// from a whole frame is real sub-frame timing that setTiming cannot keep.
const FRAME_TOLERANCE = 0.001;

function wholeFrame(seconds: number, context: PlanContext): number | undefined {
  const frames = seconds / context.comp.frameDuration;
  const rounded = Math.round(frames);
  return Math.abs(frames - rounded) <= FRAME_TOLERANCE ? rounded : undefined;
}
// Rewrites macro operations (stagger) into ordinary operations from the inspected
// state. Call after the plan's structure, comp and revision checks pass. The
// expanded plan is what validation, compilation and result indices refer to.
export function expandPlan(plan: EditPlan, context: PlanContext): PlanExpansion {
  if (!plan.operations.some((op) => op.op === "stagger")) return { plan, notes: [] };
  // Context layers are in stack order (index 1 first).
  const states = new Map(context.layers.map((state, stack) => [state.id, { state, stack }]));
  const operations: PlanOperation[] = [];
  const notes: string[] = [];
  for (const [operationIndex, op] of plan.operations.entries()) {
    if (op.op !== "stagger") {
      operations.push(op);
      continue;
    }
    const reject = (code: Parameters<typeof agentError>[0], message: string): never => {
      throw new MotionAgentError(agentError(code, message, { operationIndex }));
    };
    const ids = new Set(op.layers.map((layer) => layer.id));
    // Expansion reads inspected timing and stack order, so no earlier operation
    // may already have changed them for these layers.
    for (const earlier of plan.operations.slice(0, operationIndex)) {
      if (earlier.op === "copyAnimation" && earlier.timing === true) {
        if (
          !Array.isArray(earlier.to) ||
          earlier.to.some((target) => "id" in target && ids.has(target.id))
        )
          reject(
            "UNSUPPORTED",
            "Stagger reads inspected timing; place it before other timing, order or delete edits of its layers."
          );
      }
      const targets =
        earlier.op === "precompose" || earlier.op === "stagger"
          ? earlier.layers
          : "layer" in earlier && ["setTiming", "setOrder", "delete"].includes(earlier.op)
            ? [earlier.layer]
            : [];
      if (targets.some((target) => "id" in target && ids.has(target.id)))
        reject(
          "UNSUPPORTED",
          "Stagger reads inspected timing; place it before other timing, order or delete edits of its layers."
        );
    }
    const layers = op.layers.map((layer) => {
      const entry = states.get(layer.id);
      if (!entry) return reject("LAYER_NOT_FOUND", "A stagger layer is not in the inspection.");
      return entry;
    });
    if (op.order !== "given") {
      layers.sort((a, b) => a.stack - b.stack);
      if (op.order === "bottomToTop") layers.reverse();
    }
    // Line up by the visible in-point, where the layer bar begins (reversed
    // layers begin at their out-point).
    const frames = layers.map(({ state }: { state: LayerState }) => {
      const start = wholeFrame(state.timing.startSeconds, context);
      const visible = wholeFrame(
        Math.min(state.timing.inSeconds, state.timing.outSeconds),
        context
      );
      if (start === undefined || visible === undefined)
        return reject("UNSUPPORTED", "Stagger needs layer timing on whole comp frames.");
      return { id: state.id, start, visible };
    });
    const first = frames[0]!;
    const from = operations.length;
    for (const [position, layer] of frames.entries()) {
      if (position === 0) continue;
      const startFrame = layer.start + first.visible + position * op.stepFrames - layer.visible;
      if (!Number.isSafeInteger(startFrame))
        reject("INVALID_VALUE", "Stagger moves a layer outside native timing bounds.");
      operations.push({ op: "setTiming", layer: { id: layer.id }, timing: { startFrame } });
    }
    notes.push(
      "Operation " +
        operationIndex +
        " (stagger " +
        op.order +
        ", " +
        op.stepFrames +
        " frames, layer " +
        first.id +
        " stays) became setTiming operations " +
        from +
        "-" +
        (operations.length - 1) +
        "; result indices refer to the expanded plan."
    );
  }
  return { plan: { ...plan, operations }, notes };
}
