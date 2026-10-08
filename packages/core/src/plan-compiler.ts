import { createHash } from "node:crypto";
import {
  planOperations,
  type EditPlan,
  type HostBatch,
  type JsonValue,
  type PlanContext,
  type ProjectContext
} from "@ae-motion-agent/contracts";
import { validatePlan } from "./plan-validator";
import { MotionAgentError } from "./errors";
export interface CompiledPlan {
  schemaVersion: 1;
  hostSessionId: string;
  batch: HostBatch;
  assumptions: string[];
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
export function compilePlan(plan: unknown, context: PlanContext | ProjectContext): CompiledPlan {
  const issue = validatePlan(plan, context);
  if (issue) throw new MotionAgentError(issue);
  const typed = plan as EditPlan;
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
    operations: planOperations(typed)
  };
  return canonical(
    JSON.parse(
      JSON.stringify({
        schemaVersion: 1,
        hostSessionId: context.hostSessionId,
        batch,
        assumptions: typed.assumptions
      })
    ) as JsonValue
  ) as unknown as CompiledPlan;
}
