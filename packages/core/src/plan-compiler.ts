import { createHash } from "node:crypto";
import {
  batchProblem,
  planIssue,
  OWNER_ACTIONS,
  outputCycleHash,
  planOperations,
  type OutputCycleStop,
  type EditPlan,
  type HostBatch,
  type JsonValue,
  isPackActionId,
  type OwnerAction,
  type PackCall,
  type PlanContext,
  type ProjectContext
} from "@ae-motion-agent/contracts";
import { validatePlan } from "./plan-validator";
import { expandPlan } from "./plan-expander";
import { resolvePlanEffects } from "./plan-effects";
import { MotionAgentError } from "./errors";
import { expressionsEnabled } from "./settings";
export interface CompiledPlan {
  schemaVersion: 1;
  hostSessionId: string;
  batch: HostBatch;
  assumptions: string[];
  // Output Cycle presets the executor writes before applying (D16).
  presets: { hash: string; cycle: OutputCycleStop[] }[];
}
function canonical(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key]!)])
    );
  return value;
}
// Stable key ordering, with no clocks/randomness. Native frame conversion stays
// in AE so neither the compiler nor a caller can substitute assumed frame rates.
export function compilePlan(
  plan: unknown,
  context: PlanContext | ProjectContext,
  ownerActions: readonly OwnerAction[] = OWNER_ACTIONS,
  // Stage 16 (D19): approved pack calls by action id, from the pack store.
  packCalls: ReadonlyMap<string, PackCall> = new Map()
): CompiledPlan {
  const issue = validatePlan(plan, context, ownerActions);
  if (issue) throw new MotionAgentError(issue);
  // Effect names resolve to catalog matchNames; validation already passed.
  plan = resolvePlanEffects(plan);
  // Macros expand from the inspection; the batch and its identity use the
  // expanded plan so result indices match the operations AE ran.
  const { plan: typed, notes } =
    "layers" in context
      ? expandPlan(plan as EditPlan, context)
      : { plan: plan as EditPlan, notes: [] as string[] };
  const identity = JSON.stringify(
    canonical(
      JSON.parse(JSON.stringify({ plan: typed, hostSessionId: context.hostSessionId })) as JsonValue
    )
  );
  const batch: HostBatch = {
    schemaVersion: 1,
    taskId: "p_" + createHash("sha256").update(identity).digest("hex").slice(0, 32),
    summary: typed.intent,
    compId: "compId" in typed.target ? typed.target.compId : null,
    expectRevision: typed.target.expectRevision,
    // A user applyPreset keeps the expressions its preset brings only when the owner enabled expressions.
    operations: planOperations(typed, ownerActions).map((op, index) => {
      if (op.op === "applyPreset" && op.keep === null)
        return { ...op, expressions: expressionsEnabled() };
      if (op.op === "ownerAction" && isPackActionId(op.action)) {
        const pack = packCalls.get(op.action);
        if (!pack)
          throw new MotionAgentError({
            code: "UNSUPPORTED",
            message: `Pack action "${op.action}" is not approved or its files changed.`,
            retryable: false,
            partialChanges: false,
            hint: "Ask the user to approve the pack again in the AE Motion Agent panel.",
            operationIndex: index
          });
        return { ...op, pack };
      }
      return op;
    })
  };
  const batchIssue = batchProblem(batch, ownerActions);
  if (batchIssue)
    throw new MotionAgentError(
      batchIssue.operationIndex === undefined
        ? batchIssue
        : planIssue(
            batchIssue,
            typed.operations[batchIssue.operationIndex]!,
            batch.operations[batchIssue.operationIndex]!,
            batchIssue.operationIndex
          )
    );
  const presets = new Map<string, OutputCycleStop[]>();
  for (const op of typed.operations)
    if (op.op === "addEffect" && op.outputCycle !== undefined)
      presets.set(outputCycleHash(op.outputCycle), op.outputCycle);
  return canonical(
    JSON.parse(
      JSON.stringify({
        schemaVersion: 1,
        hostSessionId: context.hostSessionId,
        batch,
        assumptions: [...typed.assumptions, ...notes],
        presets: [...presets].map(([hash, cycle]) => ({ hash, cycle }))
      })
    ) as JsonValue
  ) as unknown as CompiledPlan;
}
