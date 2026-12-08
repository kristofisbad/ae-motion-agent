// Stage 16 panel side of user-installed actions (D19): lists packs in
// %APPDATA%\ae-motion-agent\actions and the scripts in AE's Scripts folders,
// and writes approved.json only when the person approves in the panel.
// A script becomes a generated pack folder `script-<name>` whose action.json
// runs the script where it is installed; the script itself is never copied.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ACTION_PACK_FILE } from "@ae-motion-agent/contracts";
import {
  loadPack,
  packsRoot,
  readApprovals,
  scanPacks,
  writeApprovals,
  type PackStatus
} from "@ae-motion-agent/core";

export type ActionStatus = PackStatus | "script";

export interface ActionEntry {
  // Pack id; for a script not reviewed yet, the id its pack will get.
  id: string;
  name: string;
  status: ActionStatus;
  // "Kease 2.4.5 · 8 actions", "Script · File > Scripts", or the problem.
  detail: string;
  // Absolute path of a script not reviewed yet.
  script: string | null;
}

export interface ActionReview {
  id: string;
  name: string;
  tool: string;
  files: { path: string; bytes: number }[];
  actions: string[];
  fingerprint: string;
  runsScripts: boolean;
}

const SCRIPT_TOOL = "File > Scripts";
const MAX_DESCRIPTION = 600;

// File name without folder or extension, for Windows and POSIX paths.
function stem(file: string): string {
  return (file.split(/[\\/]/).pop() ?? file).replace(/\.[^.]*$/, "");
}
function lastPart(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function root(): string {
  const value = packsRoot();
  if (!value) throw new Error("APPDATA is not set, so the actions folder cannot be found.");
  return value;
}

export function scriptPackId(file: string, taken: ReadonlySet<string>): string {
  const slug =
    stem(file)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "script";
  let id = "script-" + slug.replace(/-+$/, "");
  for (let n = 2; taken.has(id); n += 1) id = "script-" + slug.slice(0, 29) + "-" + n;
  return id;
}

// The script's leading comment, as plain text, for the AI's description.
export function scriptHeader(source: string): string {
  const text: string[] = [];
  const lines = source.replace(/^﻿/, "").split(/\r?\n/);
  let inBlock = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (inBlock) {
      const end = line.indexOf("*/");
      text.push((end >= 0 ? line.slice(0, end) : line).replace(/^\*+\s?/, ""));
      if (end >= 0) inBlock = false;
      continue;
    }
    if (line === "" || line === "{") continue;
    if (line.startsWith("//")) text.push(line.replace(/^\/\/+\s?/, ""));
    else if (line.startsWith("/*")) {
      const rest = line.slice(2);
      const end = rest.indexOf("*/");
      text.push((end >= 0 ? rest.slice(0, end) : rest).replace(/^\*+\s?/, ""));
      inBlock = end < 0;
    } else break;
  }
  const joined = text.join(" ").replace(/\s+/g, " ").trim();
  return joined.length > MAX_DESCRIPTION ? joined.slice(0, MAX_DESCRIPTION - 1) + "…" : joined;
}

function scriptManifest(id: string, file: string): unknown {
  const name = stem(file).slice(0, 80) || id;
  const compiled = /\.jsxbin$/i.test(file);
  const header = compiled ? "" : scriptHeader(readFileSync(file, "utf8"));
  const description =
    `Runs the installed script "${name}" (File > Scripts) on the target comp with the targets selected; it takes no settings.` +
    (header
      ? ` Its own header comment says: "${header}"`
      : " Nothing else is known about what it does.");
  return {
    schemaVersion: 1,
    id,
    name,
    tool: { name: SCRIPT_TOOL, version: "1" },
    files: [],
    actions: [
      {
        name: "run",
        description: description.slice(0, 1000),
        run: file,
        args: "none",
        params: [],
        minTargets: 0,
        maxTargets: 1000
      }
    ]
  };
}

// Top-level .jsx and .jsxbin files of the given Scripts folders (not ScriptUI
// Panels, Startup, Shutdown or "(…)" folders, which File > Scripts skips).
export function listScripts(folders: readonly string[]): string[] {
  const found: string[] = [];
  for (const folder of folders) {
    let names: string[];
    try {
      names = readdirSync(folder);
    } catch {
      continue;
    }
    for (const name of names.sort())
      if (/\.(jsx|jsxbin)$/i.test(name) && !name.startsWith("(")) {
        const path = join(folder, name);
        try {
          if (statSync(path).isFile()) found.push(path);
        } catch {
          // Unreadable entries are skipped.
        }
      }
  }
  return found;
}

function sameFile(a: string, b: string): boolean {
  return a.replace(/\//g, "\\").toLowerCase() === b.replace(/\//g, "\\").toLowerCase();
}

export function listActions(scriptFolders: readonly string[]): ActionEntry[] {
  const dir = packsRoot();
  const scan = scanPacks(dir);
  const entries: ActionEntry[] = [];
  const runFiles: string[] = [];
  for (const listing of scan.listings) {
    if (listing.status === "invalid" || !listing.id) {
      entries.push({
        id: listing.id ?? lastPart(listing.folder),
        name: listing.name ?? lastPart(listing.folder),
        status: "invalid",
        detail: listing.problem ?? "Cannot be loaded.",
        script: null
      });
      continue;
    }
    const loaded = loadPack(listing.folder, listing.id);
    for (const file of loaded.files) if (file.run) runFiles.push(file.path);
    const count = loaded.pack.actions.length;
    const tool =
      loaded.pack.tool.name === SCRIPT_TOOL
        ? "Script"
        : loaded.kind === "motionDock"
          ? "Motion Dock tool"
          : `${loaded.pack.tool.name} ${loaded.pack.tool.version}`;
    entries.push({
      id: listing.id,
      name: listing.name ?? listing.id,
      status: listing.status,
      detail:
        loaded.pack.tool.name === SCRIPT_TOOL
          ? "Script"
          : `${tool} · ${count} action${count === 1 ? "" : "s"}`,
      script: null
    });
  }
  const taken = new Set(entries.map((entry) => entry.id));
  for (const file of listScripts(scriptFolders)) {
    if (runFiles.some((path) => sameFile(path, file))) continue;
    const id = scriptPackId(file, taken);
    taken.add(id);
    entries.push({
      id,
      name: stem(file),
      status: "script",
      detail: "Script",
      script: file
    });
  }
  const order: Record<ActionStatus, number> = {
    approved: 0,
    changed: 1,
    disabled: 2,
    notApproved: 3,
    script: 4,
    invalid: 5
  };
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => order[a.entry.status] - order[b.entry.status] || a.index - b.index)
    .map(({ entry }) => entry);
}

// What the approval sheet shows. A script gets its generated pack folder
// first (unapproved, so nothing runs until Allow).
export function reviewAction(id: string, script: string | null): ActionReview {
  const dir = root();
  if (script !== null) {
    if (!/\.(jsx|jsxbin)$/i.test(script) || !statSync(script).isFile())
      throw new Error("Only .jsx and .jsxbin script files can be added.");
    if (!/^script-[a-z0-9-]{1,40}$/.test(id) || id.length > 40)
      throw new Error("Invalid script action id.");
    const folder = join(dir, id);
    if (existsSync(folder) && !existsSync(join(folder, ACTION_PACK_FILE)))
      throw new Error(`The folder ${folder} exists and is not an action pack.`);
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, ACTION_PACK_FILE),
      JSON.stringify(scriptManifest(id, script), null, 2) + "\n"
    );
  }
  const loaded = loadPack(join(dir, id), id);
  return {
    id,
    name: loaded.pack.name,
    tool:
      loaded.pack.tool.name === SCRIPT_TOOL
        ? "Script (File > Scripts)"
        : loaded.kind === "motionDock"
          ? "Motion Dock tool"
          : `${loaded.pack.tool.name} ${loaded.pack.tool.version}`,
    files: loaded.files.map((file) => ({ path: file.path, bytes: file.bytes })),
    actions: loaded.pack.actions.map((action) => action.name),
    fingerprint: loaded.fingerprint,
    runsScripts: loaded.files.some((file) => file.run === true)
  };
}

// A new script for "Add action…": any .jsx or .jsxbin file the person picked.
export function reviewPickedScript(file: string): ActionReview {
  const taken = new Set(listActions([]).map((entry) => entry.id));
  return reviewAction(scriptPackId(file, taken), file);
}

// Approves exactly the files the person reviewed: a fingerprint that changed
// since the sheet opened is refused.
export function allowAction(id: string, fingerprint: string): void {
  const dir = root();
  const loaded = loadPack(join(dir, id), id);
  if (loaded.fingerprint !== fingerprint)
    throw new Error("The files changed while you were reviewing them; review again.");
  const approvals = readApprovals(dir).filter((entry) => entry.id !== id);
  approvals.push({ id, fingerprint, enabled: true, approvedAt: new Date().toISOString() });
  writeApprovals(dir, approvals);
}

export function setActionEnabled(id: string, enabled: boolean): void {
  const dir = root();
  const approvals = readApprovals(dir);
  const entry = approvals.find((approval) => approval.id === id);
  if (!entry) throw new Error("Only an allowed action can be turned on or off.");
  entry.enabled = enabled;
  writeApprovals(dir, approvals);
}

// Remove withdraws the approval; files stay where they are.
export function forgetAction(id: string): void {
  const dir = root();
  writeApprovals(
    dir,
    readApprovals(dir).filter((entry) => entry.id !== id)
  );
}

export function allowedCount(): number {
  return scanPacks(packsRoot()).approved.length;
}
