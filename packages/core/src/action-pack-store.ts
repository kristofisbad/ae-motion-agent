// Stage 16 pack store (D19): reads user-installed packs from
// %APPDATA%\ae-motion-agent\actions\<id>\, fingerprints their exact files and
// lists only the actions of packs whose current fingerprint matches the one a
// person approved in the panel. Nothing here runs pack code.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import {
  ACTION_PACK_FILE,
  isAbsolutePackPath,
  packActionId,
  packOwnerActions,
  parseActionPack,
  type ActionPack,
  type OwnerAction,
  type PackCall
} from "@ae-motion-agent/contracts";

export const PACK_APPROVALS_FILE = "approved.json";
export const MOTION_DOCK_TOOL_FILE = "tool.json";
export const MOTION_DOCK_ACTIONS_FILE = "host/actions.jsx";
const FINGERPRINT_TAG = "ae-motion-agent-pack-v1";
const MAX_FILE_BYTES = 8 * 1024 * 1024;

export type PackKind = "pack" | "motionDock";

export interface PackFileStamp {
  // Absolute Windows path the host loads.
  path: string;
  run?: true;
  bytes: number;
  // File modification time in ms; the host re-checks size and time before loading.
  modified: number;
}

export interface LoadedPack {
  folder: string;
  kind: PackKind;
  pack: ActionPack;
  files: PackFileStamp[];
  fingerprint: string;
}

export interface PackApproval {
  id: string;
  fingerprint: string;
  enabled: boolean;
  approvedAt: string;
}

export type PackStatus = "approved" | "notApproved" | "changed" | "disabled" | "invalid";

export interface PackListing {
  folder: string;
  id: string | null;
  name: string | null;
  kind: PackKind | null;
  status: PackStatus;
  fingerprint: string | null;
  problem: string | null;
  actions: string[];
}

export function packsRoot(env: Record<string, string | undefined> = process.env): string | null {
  return env.APPDATA ? join(env.APPDATA, "ae-motion-agent", "actions") : null;
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8").replace(/^﻿/, ""));
}

function exists(path: string): boolean {
  try {
    statSync(path);
    return true;
  } catch {
    return false;
  }
}

// Top-level keys of `var actions = {...}` whose value is a function, found by
// scanning (never running) a Motion Dock tool's host/actions.jsx. Comments and
// strings are skipped; anything the scanner cannot read yields no actions.
// Comments replaced by spaces (strings kept), so markers inside comments are ignored.
function blankComments(source: string): string {
  let out = "";
  let i = 0;
  while (i < source.length) {
    const c = source[i]!;
    const next = source[i + 1];
    if (c === "/" && next === "/") {
      const end = source.indexOf("\n", i);
      const stop = end < 0 ? source.length : end;
      out += " ".repeat(stop - i);
      i = stop;
    } else if (c === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      const stop = end < 0 ? source.length : end + 2;
      out += source.slice(i, stop).replace(/[^\n]/g, " ");
      i = stop;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < source.length && source[j] !== c && source[j] !== "\n")
        j += source[j] === "\\" ? 2 : 1;
      out += source.slice(i, j + 1);
      i = j + 1;
    } else {
      out += c;
      i += 1;
    }
  }
  return out;
}

export function motionDockActionNames(raw: string): string[] {
  const source = blankComments(raw);
  const start = /\bvar\s+actions\s*=\s*\{/.exec(source);
  if (!start) return [];
  const names: string[] = [];
  let depth = 1;
  let i = start.index + start[0].length;
  let expectKey = true;
  while (i < source.length && depth > 0) {
    const c = source[i]!;
    const next = source[i + 1];
    if (c === "/" && next === "/") {
      i = source.indexOf("\n", i);
      if (i < 0) break;
      continue;
    }
    if (c === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      if (end < 0) break;
      i = end + 2;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < source.length && source[j] !== c) j += source[j] === "\\" ? 2 : 1;
      if (depth === 1 && expectKey) {
        const key = source.slice(i + 1, j);
        const after = /^\s*:\s*function\b/.exec(source.slice(j + 1, j + 64));
        if (after) names.push(key);
        expectKey = false;
      }
      i = j + 1;
      continue;
    }
    if (c === "{" || c === "(" || c === "[") depth += 1;
    else if (c === "}" || c === ")" || c === "]") depth -= 1;
    else if (c === "," && depth === 1) expectKey = true;
    else if (depth === 1 && expectKey && /[A-Za-z_$]/.test(c)) {
      const word = /^[A-Za-z_$][\w$]*/.exec(source.slice(i))![0];
      if (/^\s*:\s*function\b/.test(source.slice(i + word.length, i + word.length + 64)))
        names.push(word);
      expectKey = false;
      i += word.length;
      continue;
    }
    i += 1;
  }
  return depth === 0 ? names : [];
}

function motionDockManifest(folder: string, id: string): unknown {
  const tool = readJson(join(folder, MOTION_DOCK_TOOL_FILE));
  if (tool === null || typeof tool !== "object" || Array.isArray(tool))
    throw new Error("tool.json must hold a JSON object.");
  const toolRecord = tool as Record<string, unknown>;
  if (Array.isArray(toolRecord.effects) && toolRecord.effects.length > 0)
    throw new Error(
      "This Motion Dock tool declares custom effects, which only Motion Dock can build; it cannot run as a pack."
    );
  const sidecar = join(folder, ACTION_PACK_FILE);
  if (exists(sidecar)) return readJson(sidecar);
  const source = readFileSync(join(folder, MOTION_DOCK_ACTIONS_FILE), "utf8");
  const names = motionDockActionNames(source);
  if (names.length === 0)
    throw new Error("host/actions.jsx has no `var actions = {name: function ...}` entries.");
  const name = typeof toolRecord.name === "string" ? toolRecord.name : id;
  const description =
    typeof toolRecord.description === "string" && toolRecord.description.trim() !== ""
      ? toolRecord.description
      : name;
  return {
    schemaVersion: 1,
    id,
    name,
    tool: { name: "Motion Dock custom tool", version: "1" },
    needs: ["JSON", "marks"],
    files: [MOTION_DOCK_ACTIONS_FILE],
    actions: names.map((action) => ({
      name: action,
      description: `${description} Action "${action}" of this Motion Dock tool; it takes no parameters.`,
      call: `actions.${action}`,
      args: "object",
      params: [],
      minTargets: 0,
      maxTargets: 1000
    }))
  };
}

function absoluteFile(folder: string, file: string): string {
  return isAbsolutePackPath(file) ? file : join(folder, ...file.split(/[\\/]/));
}

// The SHA-256 a person approves: the manifest (or tool.json) bytes, then each
// loaded file in order, each framed by its manifest path and byte length.
export function fingerprintFiles(entries: readonly { label: string; data: Buffer }[]): string {
  const hash = createHash("sha256");
  hash.update(FINGERPRINT_TAG + "\n");
  for (const entry of entries) {
    hash.update(`${entry.label}\n${entry.data.length}\n`);
    hash.update(entry.data);
    hash.update("\n");
  }
  return hash.digest("hex");
}

export function loadPack(folder: string, folderName: string): LoadedPack {
  const kind: PackKind = exists(join(folder, MOTION_DOCK_TOOL_FILE)) ? "motionDock" : "pack";
  const manifestPath = join(
    folder,
    kind === "motionDock" ? MOTION_DOCK_TOOL_FILE : ACTION_PACK_FILE
  );
  const raw =
    kind === "motionDock" ? motionDockManifest(folder, folderName) : readJson(manifestPath);
  const parsed = parseActionPack(raw);
  if (!parsed.ok) throw new Error(parsed.problem);
  if (parsed.pack.id !== folderName)
    throw new Error(`The pack id "${parsed.pack.id}" must match its folder name "${folderName}".`);
  const entries: { label: string; data: Buffer }[] = [
    {
      label: kind === "motionDock" ? MOTION_DOCK_TOOL_FILE : ACTION_PACK_FILE,
      data: readFileSync(manifestPath)
    }
  ];
  if (kind === "motionDock" && exists(join(folder, ACTION_PACK_FILE)))
    entries.push({ label: ACTION_PACK_FILE, data: readFileSync(join(folder, ACTION_PACK_FILE)) });
  const files: PackFileStamp[] = [];
  const runs = [
    ...new Set(
      parsed.pack.actions.flatMap((action) => (action.run === undefined ? [] : [action.run]))
    )
  ];
  for (const [file, run] of [
    ...parsed.pack.files.map((file) => [file, false] as const),
    ...runs.map((file) => [file, true] as const)
  ]) {
    const path = absoluteFile(folder, file);
    const stat = statSync(path);
    if (!stat.isFile()) throw new Error(`${file} is not a file.`);
    if (stat.size > MAX_FILE_BYTES) throw new Error(`${file} is larger than 8 MB.`);
    entries.push({ label: run ? `run:${file}` : file, data: readFileSync(path) });
    files.push(
      run
        ? { path, bytes: stat.size, modified: Math.floor(stat.mtimeMs), run: true }
        : { path, bytes: stat.size, modified: Math.floor(stat.mtimeMs) }
    );
  }
  return { folder, kind, pack: parsed.pack, files, fingerprint: fingerprintFiles(entries) };
}

export function readApprovals(root: string): PackApproval[] {
  try {
    const value = readJson(join(root, PACK_APPROVALS_FILE));
    if (!Array.isArray(value)) return [];
    return value.filter(
      (entry): entry is PackApproval =>
        entry !== null &&
        typeof entry === "object" &&
        typeof entry.id === "string" &&
        typeof entry.fingerprint === "string" &&
        /^[0-9a-f]{64}$/.test(entry.fingerprint) &&
        typeof entry.enabled === "boolean" &&
        typeof entry.approvedAt === "string"
    );
  } catch {
    return [];
  }
}

// Only the panel's approval step calls this, after a person confirmed the
// fingerprint it showed. The AI has no tool that reaches it.
export function writeApprovals(root: string, approvals: readonly PackApproval[]): void {
  const file = join(root, PACK_APPROVALS_FILE);
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(approvals, null, 2) + "\n");
  renameSync(temp, file);
}

export interface PackScan {
  listings: PackListing[];
  approved: LoadedPack[];
}

export function scanPacks(root: string | null): PackScan {
  const scan: PackScan = { listings: [], approved: [] };
  if (!root || !exists(root)) return scan;
  const approvals = new Map(readApprovals(root).map((entry) => [entry.id, entry]));
  const folders = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  for (const name of folders) {
    const folder = join(root, name);
    try {
      const loaded = loadPack(folder, name);
      const approval = approvals.get(loaded.pack.id);
      const status: PackStatus = !approval
        ? "notApproved"
        : approval.fingerprint !== loaded.fingerprint
          ? "changed"
          : approval.enabled
            ? "approved"
            : "disabled";
      scan.listings.push({
        folder,
        id: loaded.pack.id,
        name: loaded.pack.name,
        kind: loaded.kind,
        status,
        fingerprint: loaded.fingerprint,
        problem:
          status === "changed"
            ? "Files changed since approval; approve the pack again in the panel."
            : null,
        actions: loaded.pack.actions.map((action) => action.name)
      });
      if (status === "approved") scan.approved.push(loaded);
    } catch (error) {
      scan.listings.push({
        folder,
        id: null,
        name: null,
        kind: null,
        status: "invalid",
        fingerprint: null,
        problem: error instanceof Error ? error.message : String(error),
        actions: []
      });
    }
  }
  return scan;
}

export function approvedPackOwnerActions(scan: PackScan): OwnerAction[] {
  return scan.approved.flatMap((loaded) => packOwnerActions(loaded.pack, loaded.fingerprint));
}

// The calls the compiler attaches to approved pack actions, by action id.
export function approvedPackCalls(scan: PackScan): Map<string, PackCall> {
  const calls = new Map<string, PackCall>();
  for (const loaded of scan.approved)
    for (const action of loaded.pack.actions)
      calls.set(packActionId(loaded.pack.id, action.name), {
        id: loaded.pack.id,
        fingerprint: loaded.fingerprint,
        kind: loaded.kind,
        needs: [...loaded.pack.needs],
        files: loaded.files.map((file) => ({ ...file })),
        call: action.call ?? "",
        ...(action.run === undefined ? {} : { run: absoluteFile(loaded.folder, action.run) }),
        args: action.args,
        params: [...action.params],
        minTargets: action.minTargets,
        maxTargets: action.maxTargets
      });
  return calls;
}
