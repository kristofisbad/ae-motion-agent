import {
  ownerActionParamProblem,
  type OwnerAction,
  type OwnerActionParam,
  type OwnerActionParamType
} from "./owner-actions";

// User-installed action packs (Stage 16): data that names installed script
// files and the host functions the AI may call. A person approves a pack's
// exact files in the panel before the host loads them; this module only checks
// the manifest's shape.

export const ACTION_PACK_SCHEMA_VERSION = 1;
export const ACTION_PACK_FILE = "action.json";
export const ACTION_PACK_ID_PREFIX = "pack.";

export const ACTION_PACK_LIMITS = {
  files: 32,
  actions: 64,
  params: 32,
  nameLength: 80,
  descriptionLength: 1000,
  pathLength: 260,
  maxTargets: 1000
} as const;

// none: fn(); object: fn({name: value, ...}); positional: fn(a, b, ...) in params order.
export type ActionPackArgs = "none" | "object" | "positional";
// Helpers the host defines before loading the pack's files.
export type ActionPackNeed = "JSON" | "marks";

// An action either calls a function the pack's loaded files define (`call`),
// or runs one script file as a whole with the targets selected (`run`), the
// way File > Scripts runs it. A run file is never loaded ahead of time.
export interface ActionPackAction {
  name: string;
  description: string;
  call?: string;
  run?: string;
  args: ActionPackArgs;
  params: readonly OwnerActionParam[];
  minTargets: number;
  maxTargets: number;
}

export interface ActionPack {
  schemaVersion: 1;
  id: string;
  name: string;
  tool: { name: string; version: string };
  needs: readonly ActionPackNeed[];
  files: readonly string[];
  actions: readonly ActionPackAction[];
}

export type ActionPackParse = { ok: true; pack: ActionPack } | { ok: false; problem: string };

const PACK_ID = /^[a-z][a-z0-9-]{1,39}$/;
const ACTION_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const PARAM_TYPES: readonly OwnerActionParamType[] = [
  "number",
  "integer",
  "boolean",
  "string",
  "enum"
];
const ARGS: readonly ActionPackArgs[] = ["none", "object", "positional"];
const NEEDS: readonly ActionPackNeed[] = ["JSON", "marks"];
// A call must reach a function the pack defines, not an ExtendScript or AE
// built-in the AI could then drive with its own arguments (app.quit,
// system.callSystem, File writes, this tool's own host).
const BLOCKED_CALL_ROOTS = new Set([
  "$",
  "app",
  "system",
  "eval",
  "Function",
  "File",
  "Folder",
  "Socket",
  "ExternalObject",
  "BridgeTalk",
  "XML",
  "Window",
  "CSXSEvent",
  "Object",
  "Array",
  "String",
  "Number",
  "Boolean",
  "Math",
  "Date",
  "RegExp",
  "Error",
  "JSON",
  "marks",
  "AEMotionAgent",
  "AE_SELFTEST"
]);
const RESERVED = new Set(
  (
    "break case catch continue default delete do else finally for function if in instanceof new " +
    "return switch this throw try typeof var void while with abstract boolean byte char class const " +
    "debugger double enum export extends final float goto implements import int interface long " +
    "native package private protected public short static super synchronized throws transient " +
    "volatile null true false undefined prototype constructor __proto__"
  ).split(" ")
);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown, max: number): value is string {
  return (
    typeof value === "string" && value.trim() !== "" && value.length <= max && !value.includes("\0")
  );
}

function unknownKeys(value: Record<string, unknown>, allowed: readonly string[]): string | null {
  for (const key of Object.keys(value)) if (!allowed.includes(key)) return key;
  return null;
}

export function isAbsolutePackPath(path: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(path);
}

// Pack-relative ("host/main.jsx") or an absolute Windows path to an installed
// tool. Relative paths may not climb out of the pack folder.
export function packPathProblem(path: unknown, label: string): string | null {
  if (!text(path, ACTION_PACK_LIMITS.pathLength))
    return `${label} must be a path of 1-${ACTION_PACK_LIMITS.pathLength} characters.`;
  if (/[<>"|?*\u0000-\u001f]/.test(path))
    return `${label} contains characters Windows paths cannot hold.`;
  if (isAbsolutePackPath(path)) return null;
  if (/^[\\/]/.test(path) || path.includes(":"))
    return `${label} must be pack-relative or an absolute Windows path with a drive letter.`;
  if (path.split(/[\\/]/).some((part) => part === ".." || part === "." || part === ""))
    return `${label} must not contain empty, "." or ".." segments.`;
  return null;
}

function scriptPathProblem(path: unknown, label: string): string | null {
  const problem = packPathProblem(path, label);
  if (problem) return problem;
  if (!/\.(jsx|jsxbin)$/i.test(path as string)) return `${label} must be a .jsx or .jsxbin file.`;
  return null;
}

export function packCallProblem(call: unknown): string | null {
  if (typeof call !== "string" || call.length > 200) return "must be a dotted function path.";
  const parts = call.split(".");
  if (parts.length > 4) return "must have at most four dotted parts.";
  for (const part of parts) {
    if (!IDENTIFIER.test(part) || RESERVED.has(part))
      return `has an invalid or reserved name part "${part}".`;
  }
  if (BLOCKED_CALL_ROOTS.has(parts[0]!))
    return `must name a function the pack defines, not the built-in "${parts[0]}".`;
  return null;
}

function paramProblem(param: unknown, where: string, names: Set<string>): string | null {
  if (!isRecord(param)) return `${where} must be an object.`;
  const extra = unknownKeys(param, [
    "name",
    "type",
    "description",
    "default",
    "min",
    "max",
    "options",
    "maxLength"
  ]);
  if (extra) return `${where} has unknown field "${extra}".`;
  if (typeof param.name !== "string" || !IDENTIFIER.test(param.name) || RESERVED.has(param.name))
    return `${where}.name must be an identifier.`;
  if (names.has(param.name)) return `${where}.name "${param.name}" is repeated.`;
  names.add(param.name);
  if (!PARAM_TYPES.includes(param.type as OwnerActionParamType))
    return `${where}.type must be one of: ${PARAM_TYPES.join(", ")}.`;
  if (!text(param.description, ACTION_PACK_LIMITS.descriptionLength))
    return `${where}.description is required.`;
  const numeric = param.type === "number" || param.type === "integer";
  for (const key of ["min", "max"] as const) {
    if (param[key] === undefined) continue;
    if (!numeric) return `${where}.${key} only applies to number and integer params.`;
    if (typeof param[key] !== "number" || !Number.isFinite(param[key]))
      return `${where}.${key} must be a finite number.`;
  }
  if (
    numeric &&
    typeof param.min === "number" &&
    typeof param.max === "number" &&
    param.min > param.max
  )
    return `${where}.min must be <= max.`;
  if (param.type === "enum") {
    const options = param.options;
    if (
      !Array.isArray(options) ||
      options.length === 0 ||
      options.length > 64 ||
      !options.every((option) => text(option, 200)) ||
      new Set(options).size !== options.length
    )
      return `${where}.options must be 1-64 unique non-empty strings.`;
  } else if (param.options !== undefined) return `${where}.options only applies to enum params.`;
  if (param.maxLength !== undefined) {
    if (param.type !== "string") return `${where}.maxLength only applies to string params.`;
    if (
      !Number.isSafeInteger(param.maxLength) ||
      (param.maxLength as number) < 1 ||
      (param.maxLength as number) > 10000
    )
      return `${where}.maxLength must be an integer 1-10000.`;
  }
  const asAction = { id: where } as OwnerAction;
  const defaultIssue = ownerActionParamProblem(
    asAction,
    param as unknown as OwnerActionParam,
    param.default
  );
  if (defaultIssue) return `${where}.default is invalid: ${defaultIssue.message}`;
  return null;
}

function actionProblem(action: unknown, where: string, names: Set<string>): string | null {
  if (!isRecord(action)) return `${where} must be an object.`;
  const extra = unknownKeys(action, [
    "name",
    "description",
    "call",
    "run",
    "args",
    "params",
    "minTargets",
    "maxTargets"
  ]);
  if (extra) return `${where} has unknown field "${extra}".`;
  if (typeof action.name !== "string" || !ACTION_NAME.test(action.name))
    return `${where}.name must be a name of letters, digits and _ (max 64).`;
  if (names.has(action.name)) return `${where}.name "${action.name}" is repeated.`;
  names.add(action.name);
  if (!text(action.description, ACTION_PACK_LIMITS.descriptionLength))
    return `${where}.description is required (max ${ACTION_PACK_LIMITS.descriptionLength} characters).`;
  if ((action.call === undefined) === (action.run === undefined))
    return `${where} needs exactly one of call or run.`;
  if (action.run !== undefined) {
    const runIssue = scriptPathProblem(action.run, `${where}.run`);
    if (runIssue) return runIssue;
    if (action.args !== "none" || !Array.isArray(action.params) || action.params.length > 0)
      return `${where} runs a file, so args must be "none" and params empty.`;
  } else {
    const callIssue = packCallProblem(action.call);
    if (callIssue) return `${where}.call ${callIssue}`;
  }
  if (!ARGS.includes(action.args as ActionPackArgs))
    return `${where}.args must be one of: ${ARGS.join(", ")}.`;
  if (!Array.isArray(action.params) || action.params.length > ACTION_PACK_LIMITS.params)
    return `${where}.params must be a list of at most ${ACTION_PACK_LIMITS.params}.`;
  if (action.args === "none" && action.params.length > 0)
    return `${where}.params must be empty when args is "none".`;
  const paramNames = new Set<string>();
  for (let i = 0; i < action.params.length; i += 1) {
    const issue = paramProblem(action.params[i], `${where}.params[${i}]`, paramNames);
    if (issue) return issue;
  }
  const { minTargets, maxTargets } = action;
  if (
    !Number.isSafeInteger(minTargets) ||
    !Number.isSafeInteger(maxTargets) ||
    (minTargets as number) < 0 ||
    (maxTargets as number) < (minTargets as number) ||
    (maxTargets as number) > ACTION_PACK_LIMITS.maxTargets
  )
    return `${where}.minTargets/maxTargets must be integers with 0 <= min <= max <= ${ACTION_PACK_LIMITS.maxTargets}.`;
  return null;
}

export function parseActionPack(value: unknown): ActionPackParse {
  const fail = (problem: string): ActionPackParse => ({ ok: false, problem });
  if (!isRecord(value)) return fail("action.json must hold a JSON object.");
  const extra = unknownKeys(value, [
    "schemaVersion",
    "id",
    "name",
    "tool",
    "needs",
    "files",
    "actions"
  ]);
  if (extra) return fail(`Unknown field "${extra}".`);
  if (value.schemaVersion !== ACTION_PACK_SCHEMA_VERSION)
    return fail(`schemaVersion must be ${ACTION_PACK_SCHEMA_VERSION}.`);
  if (typeof value.id !== "string" || !PACK_ID.test(value.id))
    return fail(
      "id must be 2-40 characters: lowercase letters, digits and -, starting with a letter."
    );
  if (!text(value.name, ACTION_PACK_LIMITS.nameLength))
    return fail(`name is required (max ${ACTION_PACK_LIMITS.nameLength} characters).`);
  const tool = value.tool;
  if (
    !isRecord(tool) ||
    unknownKeys(tool, ["name", "version"]) ||
    !text(tool.name, ACTION_PACK_LIMITS.nameLength) ||
    !text(tool.version, 40)
  )
    return fail("tool must be {name, version} naming the installed tool.");
  const needs = value.needs ?? [];
  if (
    !Array.isArray(needs) ||
    !needs.every((need) => NEEDS.includes(need as ActionPackNeed)) ||
    new Set(needs).size !== needs.length
  )
    return fail(`needs must list unique helpers from: ${NEEDS.join(", ")}.`);
  const files = value.files;
  if (!Array.isArray(files) || files.length > ACTION_PACK_LIMITS.files)
    return fail(`files must list at most ${ACTION_PACK_LIMITS.files} script files.`);
  for (let i = 0; i < files.length; i += 1) {
    const issue = scriptPathProblem(files[i], `files[${i}]`);
    if (issue) return fail(issue);
  }
  const lowered = files.map((file) => (file as string).replace(/\\/g, "/").toLowerCase());
  if (new Set(lowered).size !== lowered.length) return fail("files must not repeat a file.");
  const actions = value.actions;
  if (
    !Array.isArray(actions) ||
    actions.length === 0 ||
    actions.length > ACTION_PACK_LIMITS.actions
  )
    return fail(`actions must list 1-${ACTION_PACK_LIMITS.actions} actions.`);
  const names = new Set<string>();
  for (let i = 0; i < actions.length; i += 1) {
    const issue = actionProblem(actions[i], `actions[${i}]`, names);
    if (issue) return fail(issue);
  }
  const runs = new Set(
    (actions as ActionPackAction[])
      .filter((action) => action.run !== undefined)
      .map((action) => action.run!.replace(/\\/g, "/").toLowerCase())
  );
  if (files.length === 0 && (actions as ActionPackAction[]).some((action) => action.call))
    return fail("files must list the scripts that define the called functions.");
  if (lowered.some((file) => runs.has(file)))
    return fail("A run file must not also be a loaded file.");
  if (runs.size + files.length > ACTION_PACK_LIMITS.files)
    return fail(`A pack may use at most ${ACTION_PACK_LIMITS.files} script files.`);
  return {
    ok: true,
    pack: {
      schemaVersion: 1,
      id: value.id,
      name: value.name as string,
      tool: { name: tool.name as string, version: tool.version as string },
      needs: needs as ActionPackNeed[],
      files: files as string[],
      actions: actions as ActionPackAction[]
    }
  };
}

export function packActionId(packId: string, actionName: string): string {
  return `${ACTION_PACK_ID_PREFIX}${packId}.${actionName}`;
}

export function isPackActionId(id: string): boolean {
  return id.startsWith(ACTION_PACK_ID_PREFIX);
}

// An approved pack's actions in the shape plan validation and ae_capabilities
// already use for bundled owner actions. `fingerprint` is the approved SHA-256.
export function packOwnerActions(pack: ActionPack, fingerprint: string): OwnerAction[] {
  return pack.actions.map((action) => ({
    id: packActionId(pack.id, action.name),
    version: 1,
    source: { repo: `pack:${pack.id}`, commit: fingerprint, files: [...pack.files] },
    description: `${action.description} (${pack.tool.name} ${pack.tool.version}, installed pack "${pack.name}"; targets become the selection.)`,
    params: action.params,
    minTargets: action.minTargets,
    maxTargets: action.maxTargets,
    covered: true
  }));
}

export interface PackCallFile {
  // Absolute Windows path of a file to load, in order (or, with run, a file
  // only checked here and run by its action, never loaded at top level).
  path: string;
  run?: true;
  bytes: number;
  // Modification time in ms the core saw when it checked the fingerprint.
  modified: number;
}

// What the core attaches to a compiled pack ownerAction: the approved pack's
// call, checked again by the host against approved.json and the files' size
// and modification time before anything loads.
export interface PackCall {
  id: string;
  fingerprint: string;
  kind: "pack" | "motionDock";
  needs: ActionPackNeed[];
  files: PackCallFile[];
  // "" for a run action.
  call: string;
  // Absolute path of the file a run action runs; one of files with run: true.
  run?: string;
  args: ActionPackArgs;
  params: OwnerActionParam[];
  minTargets: number;
  maxTargets: number;
}

export function packCallShapeProblem(value: unknown, action: string): string | null {
  if (!isRecord(value)) return "pack must be an object.";
  if (
    unknownKeys(value, [
      "id",
      "fingerprint",
      "kind",
      "needs",
      "files",
      "call",
      "run",
      "args",
      "params",
      "minTargets",
      "maxTargets"
    ])
  )
    return "pack has an unexpected field.";
  if (typeof value.id !== "string" || !PACK_ID.test(value.id)) return "pack.id is invalid.";
  if (!action.startsWith(`${ACTION_PACK_ID_PREFIX}${value.id}.`))
    return "pack.id does not match the action.";
  if (typeof value.fingerprint !== "string" || !/^[0-9a-f]{64}$/.test(value.fingerprint))
    return "pack.fingerprint must be a SHA-256 hex string.";
  if (value.kind !== "pack" && value.kind !== "motionDock") return "pack.kind is invalid.";
  if (
    !Array.isArray(value.needs) ||
    !value.needs.every((need) => NEEDS.includes(need as ActionPackNeed))
  )
    return "pack.needs is invalid.";
  if (
    !Array.isArray(value.files) ||
    value.files.length === 0 ||
    value.files.length > ACTION_PACK_LIMITS.files ||
    !value.files.every(
      (file) =>
        isRecord(file) &&
        unknownKeys(file, ["path", "bytes", "modified", "run"]) === null &&
        (file.run === undefined || file.run === true) &&
        typeof file.path === "string" &&
        isAbsolutePackPath(file.path) &&
        scriptPathProblem(file.path, "file") === null &&
        Number.isSafeInteger(file.bytes) &&
        (file.bytes as number) >= 0 &&
        Number.isSafeInteger(file.modified) &&
        (file.modified as number) >= 0
    )
  )
    return "pack.files must be absolute script paths with size and modification time.";
  if (value.run !== undefined) {
    const runFile = value.run;
    if (
      value.call !== "" ||
      typeof runFile !== "string" ||
      !value.files.some((file) => isRecord(file) && file.run === true && file.path === runFile)
    )
      return "pack.run must be one of the pack's run files, with an empty call.";
    if (value.args !== "none" || !Array.isArray(value.params) || value.params.length > 0)
      return "pack.run actions take no params.";
  } else if (packCallProblem(value.call)) return "pack.call is invalid.";
  if (
    value.kind === "motionDock" &&
    !/^actions\.[A-Za-z_][A-Za-z0-9_]*$/.test(value.call as string)
  )
    return "Motion Dock calls must name an actions entry.";
  if (!ARGS.includes(value.args as ActionPackArgs)) return "pack.args is invalid.";
  if (!Array.isArray(value.params) || value.params.length > ACTION_PACK_LIMITS.params)
    return "pack.params is invalid.";
  const names = new Set<string>();
  for (let i = 0; i < value.params.length; i += 1) {
    const issue = paramProblem(value.params[i], `pack.params[${i}]`, names);
    if (issue) return issue;
  }
  if (
    !Number.isSafeInteger(value.minTargets) ||
    !Number.isSafeInteger(value.maxTargets) ||
    (value.minTargets as number) < 0 ||
    (value.maxTargets as number) < (value.minTargets as number) ||
    (value.maxTargets as number) > ACTION_PACK_LIMITS.maxTargets
  )
    return "pack.minTargets/maxTargets are invalid.";
  return null;
}
