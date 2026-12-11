// Panel agent runner (Stage 6, D7): drives headless Claude Code in WSL with only
// the ae-motion-agent MCP tools and turns its stream-json output into events.
// Loaded by the panel UI through CEP Node (mixed context); bundled for node16.
import { spawn as nodeSpawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { listCoveredOwnerActions } from "@ae-motion-agent/contracts";

export interface AgentConfig {
  schemaVersion: 1;
  // WSL paths written by the panel installer.
  claude: string;
  mcpConfig: string;
  workdir: string;
  model: string | null;
  // Claude Code --effort (thinking); absent in older agent.json files.
  effort?: string | null;
  // API-key backend (Stage 11-1): WSL paths of Node and scripts/api-agent.mjs;
  // absent in older agent.json files, which then offer only the subscription.
  node?: string;
  apiAgent?: string;
  // Chosen in the panel, never stored in agent.json.
  backend?: Backend;
}
export type Backend = "subscription" | "api";
export type AgentEvent =
  // model: the model Claude Code reports for the session, when it does.
  | { type: "started"; sessionId: string; model: string | null }
  // What the model is doing right now, so the panel never looks stalled:
  // thinking (also while waiting for the model), writing a reply, or writing
  // a tool call (tool names the tool before its input finishes streaming).
  | { type: "activity"; kind: "thinking" | "writing" | "tool"; tool: string | null }
  // Tokens the model read for this request: how big the conversation is.
  | { type: "usage"; context: number }
  | { type: "text-delta"; text: string }
  | { type: "assistant-text"; text: string }
  | { type: "tool-start"; id: string; name: string; intent: string | null }
  | {
      type: "tool-result";
      id: string;
      name: string;
      isError: boolean;
      status: string | null;
      warnings: string[];
      images: string[];
      // Plan and scene results: the comp, layers made or changed, undo steps.
      compId: number | null;
      createdLayerIds: number[];
      changedLayerIds: number[];
      undoSteps: number;
    }
  | { type: "turn-end"; ok: boolean; error: string | null }
  | { type: "exit"; code: number | null; detail: string };
export type Spawn = (
  command: string,
  args: string[],
  options: { windowsHide: boolean }
) => ChildProcessWithoutNullStreams;

export const TOOL_PREFIX = "mcp__ae-motion-agent__";
// Covered owner actions, generated from the contracts so the prompt cannot
// drift: "id (targets min-max): param a|b=default, ...". The model needs no
// ae_capabilities round trip for them (Checkpoint 12 token study).
export function ownerActionsLine(): string {
  return listCoveredOwnerActions()
    .map(
      (action) =>
        `${action.id} (targets ${action.minTargets}-${action.maxTargets}): ` +
        action.params
          .map(
            (param) =>
              param.name +
              (param.options ? " " + param.options.join("|") : "") +
              "=" +
              String(param.default)
          )
          .join(", ")
    )
    .join("; ");
}
// The whole system prompt (Stage 10): it replaces Claude Code's coding-agent
// prompt, which the panel never needs. The MCP server's instructions and tool
// descriptions still reach the model.
export const PANEL_PROMPT =
  "You are AE Motion Agent's assistant inside an Adobe After Effects panel. You change the user's open project only through the ae-motion-agent tools; you cannot run scripts, read files or browse, and never claim to. " +
  "Replies appear in a narrow panel as plain text: short sentences, no Markdown (no bold, bullets, tables or headings). Answer in the user's language. " +
  "Do not narrate tool calls: the panel shows each step. " +
  "Inspect before changing anything. Prefer one plan per request; for a follow-up plan in the same comp use the revision the last result returned. " +
  "If a tool fails, read its hint and fix the cause; never repeat the same failing call. " +
  "Apply plans directly: ae_apply_plan validates before it changes anything, so do not dry-run first. " +
  "Before creating a new comp, ask the user for its resolution, frame rate and duration in one short question unless the request already states them or says to match an existing comp; never pick them yourself. " +
  "When layers should follow a leader's animation (cascade), react to a moving layer, such as growing, fading or turning when another layer passes near (proxrig), or move as a carousel, use that owner action in one ownerAction operation; never key it by hand. Covered owner actions: " +
  ownerActionsLine() +
  ". Cascade picks the animated leader itself; in proxrig the first driverCount targets drive and the rest react; autoOrient 1 keeps cards flat to the viewer (3D: 2 Camera, 3 Path, 4 Center, 5 Outward). Choose every setting in params: later plans cannot edit a rig's controls. " +
  "After visual changes follow the self-check guide: read Check warnings, render only the frames you need, fix at most twice, then stop. After an owner action with no Check warnings, skip the render unless the user asks to see it. " +
  "Common effect recipes: ADBE Glo2, ADBE Drop Shadow, ADBE Ramp, ADBE 4ColorGradient, ADBE Displacement Map, APC Colorama, ADBE Motion Blur, CC Light Sweep, ADBE Linear Wipe (use ae_describe_effect for params). " +
  "The panel shows which layers changed and how to undo, so never mention Ctrl+Z or undo steps, even where tool instructions say to tell the user.";

export function readAgentConfig(extensionPath: string): AgentConfig {
  const raw = JSON.parse(readFileSync(join(extensionPath, "agent.json"), "utf8")) as Record<
    string,
    unknown
  >;
  const path = (value: unknown) => typeof value === "string" && /^\/[^\0\r\n]*$/.test(value);
  if (
    raw.schemaVersion !== 1 ||
    !path(raw.claude) ||
    !path(raw.mcpConfig) ||
    !path(raw.workdir) ||
    !(
      raw.model === null ||
      (typeof raw.model === "string" && /^[a-z0-9.-]{1,64}$/.test(raw.model))
    ) ||
    !(
      raw.effort === undefined ||
      raw.effort === null ||
      PANEL_EFFORTS.includes(raw.effort as string)
    ) ||
    (raw.node !== undefined && !path(raw.node)) ||
    (raw.apiAgent !== undefined && !path(raw.apiAgent)) ||
    raw.backend !== undefined
  )
    throw new Error("The panel agent is not configured. Reinstall the panel from WSL.");
  return raw as unknown as AgentConfig;
}
export function hasApiBackend(config: AgentConfig): boolean {
  return typeof config.node === "string" && typeof config.apiAgent === "string";
}
// Fixed, data-only command lines: no shell, no user text in arguments.
export function apiArgs(config: AgentConfig, sessionId: string | null): string[] {
  if (!hasApiBackend(config)) throw new Error("Reinstall the panel to use an API key.");
  return [
    "--cd",
    config.workdir,
    "-e",
    config.node!,
    config.apiAgent!,
    ...(config.model === null ? [] : ["--model", config.model]),
    ...(config.effort ? ["--effort", config.effort] : []),
    ...(sessionId === null ? [] : ["--resume", sessionId])
  ];
}
export function claudeArgs(config: AgentConfig, sessionId: string | null): string[] {
  return [
    "--cd",
    config.workdir,
    "-e",
    config.claude,
    "-p",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--verbose",
    "--include-partial-messages",
    "--tools",
    "",
    "--strict-mcp-config",
    "--mcp-config",
    config.mcpConfig,
    "--allowedTools",
    TOOL_PREFIX + "*",
    "--permission-mode",
    "dontAsk",
    // No user settings, memory or skills. "project" loads only the working
    // directory's .claude/settings.json, which the installer writes to exclude
    // every CLAUDE.md (parent folders' .claude/CLAUDE.md would load otherwise).
    "--setting-sources",
    "project",
    "--disable-slash-commands",
    "--system-prompt",
    PANEL_PROMPT,
    ...(config.model === null ? [] : ["--model", config.model]),
    ...(config.effort ? ["--effort", config.effort] : []),
    ...(sessionId === null ? [] : ["--resume", sessionId])
  ];
}
interface ToolResultBlock {
  type: "tool_result";
  tool_use_id: string;
  is_error?: boolean;
  content?: unknown;
}
// Our tools return JSON text (status, warnings) and, for renders, PNG images.
function toolResult(block: ToolResultBlock, name: string): AgentEvent {
  const parts = Array.isArray(block.content)
    ? (block.content as Record<string, unknown>[])
    : [{ type: "text", text: String(block.content ?? "") }];
  let status: string | null = null,
    warnings: string[] = [],
    compId: number | null = null,
    created: number[] = [],
    changed: number[] = [],
    undoSteps = 0;
  const ids = (value: unknown) =>
    Array.isArray(value) ? value.filter((id): id is number => Number.isSafeInteger(id)) : [];
  const images: string[] = [];
  for (const part of parts) {
    if (part.type === "image") {
      const source = part.source as { data?: unknown } | undefined;
      const data = source?.data ?? part.data;
      if (typeof data === "string") images.push(data);
    } else if (part.type === "text" && typeof part.text === "string" && status === null) {
      try {
        const body = JSON.parse(part.text) as Record<string, unknown>;
        if (typeof body.status === "string") status = body.status;
        if (Array.isArray(body.warnings))
          warnings = body.warnings.filter((item): item is string => typeof item === "string");
        const data = body.data as { compId?: unknown } | null | undefined;
        const comp = data?.compId ?? body.compId;
        if (Number.isSafeInteger(comp)) compId = comp as number;
        created = ids(body.createdLayerIds);
        changed = ids(body.changedLayerIds);
        // An applied (or partial) plan is one undo step; a scene reports its plans.
        if (Number.isSafeInteger(body.plansApplied)) undoSteps = body.plansApplied as number;
        else if (name === "ae_apply_plan" && (status === "ok" || status === "partial")) {
          const err = body.error as { partialChanges?: unknown } | null | undefined;
          const counts = status === "ok" || err?.partialChanges === true;
          undoSteps = !counts || (data && (data as { dryRun?: unknown }).dryRun === true) ? 0 : 1;
        }
        if (name === "ae_build_scene" && body.layers && typeof body.layers === "object")
          created = ids(Object.values(body.layers as Record<string, unknown>));
      } catch {
        // Plain text result.
      }
    }
  }
  return {
    type: "tool-result",
    id: block.tool_use_id,
    name,
    isError: block.is_error === true,
    status,
    warnings,
    images,
    compId,
    createdLayerIds: created,
    changedLayerIds: changed,
    undoSteps
  };
}
export interface Agent {
  readonly busy: boolean;
  readonly sessionId: string | null;
  readonly model: string | null;
  readonly effort: string | null;
  readonly backend: Backend;
  send(text: string): void;
  // Both apply from the next message: the idle process ends and the next one
  // resumes the same session with the new model or effort.
  setModel(model: string | null): void;
  setEffort(effort: string | null): void;
  // A new backend cannot read the other's conversation: it starts a new one.
  setBackend(backend: Backend): void;
  cancel(): void;
  dispose(): void;
}
export const PANEL_MODELS = [
  "claude-fable-5-1",
  "claude-opus-5-5",
  "claude-sonnet-5-5",
  "claude-haiku-5-5"
];
export const PANEL_EFFORTS = ["low", "medium", "high", "xhigh", "max"];
export function createAgent(
  initial: AgentConfig,
  onEvent: (event: AgentEvent) => void,
  spawn: Spawn = nodeSpawn as unknown as Spawn
): Agent {
  let config = initial;
  let child: ChildProcessWithoutNullStreams | null = null;
  let sessionId: string | null = null;
  let busy = false;
  // Processes dropped on purpose (model change, dispose): their output and
  // exit must not touch the current turn.
  const retired = new WeakSet<object>();
  const tools = new Map<string, string>();
  function handle(line: string): void {
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(line) as Record<string, unknown>;
    } catch {
      return;
    }
    if (
      event.type === "system" &&
      event.subtype === "init" &&
      typeof event.session_id === "string"
    ) {
      sessionId = event.session_id;
      onEvent({
        type: "started",
        sessionId,
        model: typeof event.model === "string" ? event.model.slice(0, 64) : null
      });
      return;
    }
    if (event.type === "stream_event") {
      const inner = event.event as {
        type?: string;
        delta?: { type?: string; text?: string };
        content_block?: { type?: string; name?: unknown };
      };
      if (inner?.type === "content_block_delta" && inner.delta?.type === "text_delta")
        onEvent({ type: "text-delta", text: inner.delta.text ?? "" });
      else if (inner?.type === "message_start") {
        onEvent({ type: "activity", kind: "thinking", tool: null });
        const usage = (inner as { message?: { usage?: Record<string, unknown> } }).message?.usage;
        if (usage) {
          const count = (key: string) =>
            typeof usage[key] === "number" ? (usage[key] as number) : 0;
          onEvent({
            type: "usage",
            context:
              count("input_tokens") +
              count("cache_read_input_tokens") +
              count("cache_creation_input_tokens")
          });
        }
      } else if (inner?.type === "content_block_start") {
        const block = inner.content_block?.type;
        if (block === "thinking" || block === "redacted_thinking")
          onEvent({ type: "activity", kind: "thinking", tool: null });
        else if (block === "text") onEvent({ type: "activity", kind: "writing", tool: null });
        else if (block === "tool_use")
          onEvent({
            type: "activity",
            kind: "tool",
            tool: String(inner.content_block?.name ?? "").replace(TOOL_PREFIX, "")
          });
      }
      return;
    }
    const message = event.message as { content?: unknown } | undefined;
    const blocks = Array.isArray(message?.content)
      ? (message!.content as Record<string, unknown>[])
      : [];
    if (event.type === "assistant")
      for (const block of blocks) {
        if (block.type === "text" && typeof block.text === "string")
          onEvent({ type: "assistant-text", text: block.text });
        if (block.type === "tool_use" && typeof block.id === "string") {
          const name = String(block.name ?? "").replace(TOOL_PREFIX, "");
          tools.set(block.id, name);
          const input = block.input as { plan?: { intent?: unknown } } | undefined;
          onEvent({
            type: "tool-start",
            id: block.id,
            name,
            intent: typeof input?.plan?.intent === "string" ? input.plan.intent : null
          });
        }
      }
    if (event.type === "user")
      for (const block of blocks)
        if (block.type === "tool_result")
          onEvent(
            toolResult(
              block as unknown as ToolResultBlock,
              tools.get(String(block.tool_use_id)) ?? "unknown"
            )
          );
    if (event.type === "result") {
      busy = false;
      const ok = event.subtype === "success" && event.is_error !== true;
      onEvent({
        type: "turn-end",
        ok,
        error: ok ? null : typeof event.result === "string" ? event.result : "The turn failed."
      });
    }
  }
  function restartWith(next: AgentConfig): void {
    if (busy) throw new Error("Change this after the current reply.");
    config = next;
    const current = child;
    child = null;
    if (current) retired.add(current);
    current?.stdin.end();
    current?.kill();
  }
  function start(): ChildProcessWithoutNullStreams {
    const args =
      config.backend === "api" ? apiArgs(config, sessionId) : claudeArgs(config, sessionId);
    const process = spawn("wsl.exe", args, { windowsHide: true });
    let buffer = "";
    let stderr = "";
    process.stdout.setEncoding("utf8");
    process.stderr.setEncoding("utf8");
    process.stdout.on("data", (chunk: string) => {
      if (retired.has(process)) return;
      buffer += chunk;
      let newline = buffer.indexOf("\n");
      while (newline >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (line) handle(line);
        newline = buffer.indexOf("\n");
      }
    });
    process.stderr.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-2000);
    });
    process.on("error", (error) => {
      if (child === process) child = null;
      if (busy && !retired.has(process)) {
        busy = false;
        onEvent({
          type: "turn-end",
          ok: false,
          error: "Could not start the assistant: " + error.message
        });
      }
    });
    process.on("close", (code) => {
      if (child === process) child = null;
      if (busy && !retired.has(process)) {
        busy = false;
        onEvent({ type: "turn-end", ok: false, error: "The assistant stopped before finishing." });
      }
      onEvent({ type: "exit", code, detail: stderr.trim() });
    });
    return process;
  }
  return {
    get busy() {
      return busy;
    },
    get sessionId() {
      return sessionId;
    },
    get model() {
      return config.model;
    },
    get effort() {
      return config.effort ?? null;
    },
    get backend() {
      return config.backend ?? "subscription";
    },
    send(text: string) {
      const message = text.trim();
      if (busy) throw new Error("The assistant is still working on the last message.");
      if (!message) return;
      child ??= start();
      busy = true;
      child.stdin.write(
        JSON.stringify({
          type: "user",
          message: { role: "user", content: [{ type: "text", text: message }] }
        }) + "\n"
      );
    },
    setModel(model: string | null) {
      if (model === config.model) return;
      if (model !== null && !PANEL_MODELS.includes(model)) throw new Error("Unknown model.");
      restartWith({ ...config, model });
    },
    setEffort(effort: string | null) {
      if (effort === (config.effort ?? null)) return;
      if (effort !== null && !PANEL_EFFORTS.includes(effort)) throw new Error("Unknown effort.");
      restartWith({ ...config, effort });
    },
    setBackend(backend: Backend) {
      if (backend === (config.backend ?? "subscription")) return;
      if (backend === "api" && !hasApiBackend(config))
        throw new Error("Reinstall the panel to use an API key.");
      restartWith({ ...config, backend });
      sessionId = null;
    },
    // Stops the current turn; a plan already sent to AE still completes there.
    cancel() {
      child?.kill();
    },
    dispose() {
      const current = child;
      child = null;
      busy = false;
      if (current) retired.add(current);
      current?.stdin.end();
      current?.kill();
    }
  };
}
