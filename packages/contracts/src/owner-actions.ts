import type { AgentError } from "./index";

export type OwnerActionParamType = "number" | "integer" | "boolean" | "string" | "enum";
export type OwnerActionParamValue = number | boolean | string;

export interface OwnerActionParam {
  name: string;
  type: OwnerActionParamType;
  description: string;
  default: OwnerActionParamValue;
  min?: number;
  max?: number;
  options?: readonly string[];
  maxLength?: number;
}

export interface OwnerActionSource {
  repo: string;
  commit: string;
  files: readonly string[];
}

export interface OwnerAction {
  id: string;
  version: number;
  source: OwnerActionSource;
  description: string;
  params: readonly OwnerActionParam[];
  minTargets: number;
  maxTargets: number;
  // Listed in ae_capabilities and executable only once fake-AE and real-AE coverage exist.
  covered: boolean;
}

export interface OwnerActionBundle {
  id: string;
  repo: string;
  commit: string;
  files: readonly string[];
}

// Pinned source files bundled into the ES3 host at build time via `git -C <repo> show <commit>:<path>`.
export const OWNER_ACTION_BUNDLES: readonly OwnerActionBundle[] = [
  {
    id: "autocarousel",
    repo: "autocarousel",
    commit: "18db151a98cef6182885b1eb75e9e2c266f68fb7",
    files: ["AutoCarousel-CEP/jsx/CarouselShared.jsx"]
  }
];

// Covered owner actions appear here once their action, fake-AE and real-AE suites ship (12-2..12-4).
export const OWNER_ACTIONS: readonly OwnerAction[] = [];

export function listCoveredOwnerActions(
  actions: readonly OwnerAction[] = OWNER_ACTIONS
): OwnerAction[] {
  return actions.filter((action) => action.covered);
}

export function findOwnerAction(
  id: string,
  actions: readonly OwnerAction[] = OWNER_ACTIONS
): OwnerAction | null {
  return actions.find((action) => action.id === id) ?? null;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function own(value: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function paramIssue(message: string, operationIndex?: number): AgentError {
  return {
    code: "INVALID_VALUE",
    message,
    retryable: false,
    partialChanges: false,
    hint: "Inspect the owner action's parameter bounds in ae_capabilities and fix the plan.",
    ...(operationIndex === undefined ? {} : { operationIndex })
  };
}

export function ownerActionParamProblem(
  action: OwnerAction,
  param: OwnerActionParam,
  value: unknown,
  operationIndex?: number
): AgentError | null {
  if (param.type === "boolean") {
    if (typeof value !== "boolean")
      return paramIssue(
        `Owner action ${action.id} parameter "${param.name}" must be a boolean.`,
        operationIndex
      );
    return null;
  }
  if (param.type === "integer" || param.type === "number") {
    if (typeof value !== "number" || !Number.isFinite(value))
      return paramIssue(
        `Owner action ${action.id} parameter "${param.name}" must be a finite number.`,
        operationIndex
      );
    if (param.type === "integer" && !Number.isSafeInteger(value))
      return paramIssue(
        `Owner action ${action.id} parameter "${param.name}" must be an integer.`,
        operationIndex
      );
    if (param.min !== undefined && value < param.min)
      return paramIssue(
        `Owner action ${action.id} parameter "${param.name}" must be >= ${param.min}.`,
        operationIndex
      );
    if (param.max !== undefined && value > param.max)
      return paramIssue(
        `Owner action ${action.id} parameter "${param.name}" must be <= ${param.max}.`,
        operationIndex
      );
    return null;
  }
  if (param.type === "enum") {
    if (typeof value !== "string" || !param.options?.includes(value))
      return paramIssue(
        `Owner action ${action.id} parameter "${param.name}" must be one of: ${(param.options ?? []).join(", ")}.`,
        operationIndex
      );
    return null;
  }
  if (param.type === "string") {
    const maxLength = param.maxLength ?? 256;
    if (typeof value !== "string" || value.includes("\0") || value.length > maxLength)
      return paramIssue(
        `Owner action ${action.id} parameter "${param.name}" must be a string <= ${maxLength} chars.`,
        operationIndex
      );
    return null;
  }
  return paramIssue(`Unsupported parameter type for ${action.id}.${param.name}.`, operationIndex);
}

export function ownerActionParamsProblem(
  action: OwnerAction,
  params: unknown,
  operationIndex?: number
): AgentError | null {
  if (!isPlainRecord(params))
    return paramIssue(`Owner action ${action.id} params must be an object.`, operationIndex);
  const byName = new Map(action.params.map((param) => [param.name, param]));
  for (const key of Object.keys(params)) {
    if (!byName.has(key))
      return paramIssue(
        `Unknown parameter "${key}" for owner action ${action.id}.`,
        operationIndex
      );
  }
  for (const param of action.params) {
    if (!own(params, param.name)) continue;
    const problem = ownerActionParamProblem(action, param, params[param.name], operationIndex);
    if (problem) return problem;
  }
  return null;
}

export function normalizeOwnerActionParams(
  action: OwnerAction,
  params: Record<string, unknown> = {}
): Record<string, OwnerActionParamValue> {
  const out: Record<string, OwnerActionParamValue> = {};
  for (const param of action.params) {
    out[param.name] = own(params, param.name)
      ? (params[param.name] as OwnerActionParamValue)
      : param.default;
  }
  return out;
}
