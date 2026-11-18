// API-key backend (Stage 11-1): a Messages API tool loop over this project's
// MCP tools that speaks the same stream-json lines as headless Claude Code, so
// the panel runner handles both backends alike. Runs in Windows Node 22 (see
// api-agent.ts); the key never reaches this module, only a ready client.
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import { join } from "node:path";
import type Anthropic from "@anthropic-ai/sdk";
import { PANEL_EFFORTS, PANEL_MODELS, PANEL_PROMPT } from "./runner";

type Params = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;
type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;
type ContentBlock = Anthropic.Beta.Messages.BetaContentBlockParam;
type ToolResult = Anthropic.Beta.Messages.BetaToolResultBlockParam;

/** The slice of the SDK the loop uses; tests pass a fake. */
export interface MessagesApi {
  stream(params: Params): AsyncIterable<unknown> & {
    finalMessage(): Promise<Anthropic.Beta.Messages.BetaMessage>;
  };
}
/** The slice of the MCP client the loop uses. */
export interface ToolHost {
  tools: { name: string; description?: string; inputSchema: Record<string, unknown> }[];
  instructions: string;
  call(
    name: string,
    input: Record<string, unknown>
  ): Promise<{ content: unknown[]; isError: boolean }>;
}
export interface ApiSessionOptions {
  api: MessagesApi;
  host: ToolHost;
  sessionsDir: string;
  model: string | null;
  effort: string | null;
  resume: string | null;
  emit: (line: Record<string, unknown>) => void;
  now?: () => number;
}

export const DEFAULT_API_MODEL = "claude-opus-5-5";
export const MAX_TOKENS = 32000;
// Tool rounds per request: a runaway loop stops instead of spending the key.
export const MAX_ROUNDS = 40;
export const SESSION_TTL_MS = 14 * 24 * 3600 * 1000;
// Server-side refusal fallback where the model supports it (not Haiku).
const FALLBACK_MODELS = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-fable-5-1"];
const FALLBACK_BETA = "server-side-fallback-2026-07-01";
export const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const STOPPED =
  "Stopped before this call returned. If it was a plan it may still have applied: inspect again before relying on state.";
export const NOT_RUN = "This call was cut off before its input was complete and was not run.";

interface Stored {
  schemaVersion: 1;
  messages: MessageParam[];
}
function sessionPath(dir: string, id: string): string {
  if (!SESSION_ID.test(id)) throw new Error("Invalid session id.");
  return join(dir, id + ".json");
}
// Older sessions are deleted on start; conversations are not kept forever.
export function pruneSessions(dir: string, now: number): void {
  let names: string[] = [];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names)
    if (/\.json$/.test(name))
      try {
        if (now - statSync(join(dir, name)).mtimeMs > SESSION_TTL_MS) rmSync(join(dir, name));
      } catch {
        // Already gone.
      }
}
// A process stopped mid-call leaves tool_use blocks without results; answer
// them so the history stays valid and the model knows to inspect again.
export function repairHistory(messages: MessageParam[], reason = STOPPED): MessageParam[] {
  const last = messages[messages.length - 1];
  if (last?.role !== "assistant" || !Array.isArray(last.content)) return messages;
  const pending = last.content.filter(
    (block): block is Anthropic.Beta.Messages.BetaToolUseBlockParam => block.type === "tool_use"
  );
  if (pending.length === 0) return messages;
  return [
    ...messages,
    {
      role: "user",
      content: pending.map((block): ToolResult => ({
        type: "tool_result",
        tool_use_id: block.id,
        is_error: true,
        content: reason
      }))
    }
  ];
}
// MCP tool content -> Messages API tool_result content (text and PNG renders).
type ResultBlocks = Exclude<ToolResult["content"], string | undefined>;
export function toResultContent(content: unknown[]): ResultBlocks {
  const blocks: ResultBlocks = [];
  for (const part of content as Record<string, unknown>[]) {
    if (part.type === "text" && typeof part.text === "string")
      blocks.push({ type: "text", text: part.text });
    else if (part.type === "image" && typeof part.data === "string") {
      const media = part.mimeType === "image/jpeg" ? "image/jpeg" : "image/png";
      blocks.push({
        type: "image",
        source: { type: "base64", media_type: media, data: part.data }
      });
    }
  }
  return blocks.length > 0 ? blocks : [{ type: "text", text: "(no output)" }];
}

export interface ApiSession {
  readonly id: string;
  readonly model: string;
  send(text: string): Promise<void>;
}
export function createApiSession(options: ApiSessionOptions): ApiSession {
  const now = options.now ?? Date.now;
  if (options.model !== null && !PANEL_MODELS.includes(options.model))
    throw new Error("Unknown model.");
  if (options.effort !== null && !PANEL_EFFORTS.includes(options.effort))
    throw new Error("Unknown effort.");
  const model = options.model ?? DEFAULT_API_MODEL;
  mkdirSync(options.sessionsDir, { recursive: true });
  pruneSessions(options.sessionsDir, now());
  let id: string = randomUUID();
  let messages: MessageParam[] = [];
  if (options.resume !== null) {
    const path = sessionPath(options.sessionsDir, options.resume);
    id = options.resume;
    // A process stopped before its first save leaves no file: start empty.
    if (existsSync(path)) {
      const stored = JSON.parse(readFileSync(path, "utf8")) as Stored;
      if (stored.schemaVersion !== 1 || !Array.isArray(stored.messages))
        throw new Error("Unreadable conversation; start a new chat.");
      messages = repairHistory(stored.messages);
    }
  }
  function save(): void {
    const path = sessionPath(options.sessionsDir, id);
    const body: Stored = { schemaVersion: 1, messages };
    writeFileSync(path + ".tmp", JSON.stringify(body));
    renameSync(path + ".tmp", path);
  }
  // Stable prefix (tools, then system) with a cache breakpoint at its end; the
  // top-level breakpoint caches the conversation so far.
  const tools: Anthropic.Beta.Messages.BetaTool[] = options.host.tools.map((tool) => ({
    name: tool.name,
    description: tool.description ?? "",
    input_schema: tool.inputSchema as Anthropic.Beta.Messages.BetaTool.InputSchema
  }));
  const system: Anthropic.Beta.Messages.BetaTextBlockParam[] = [
    {
      type: "text",
      text: PANEL_PROMPT + (options.host.instructions ? "\n\n" + options.host.instructions : ""),
      cache_control: { type: "ephemeral" }
    }
  ];
  function params(): Params {
    const fallback = FALLBACK_MODELS.includes(model);
    return {
      model,
      max_tokens: MAX_TOKENS,
      system,
      tools,
      messages,
      cache_control: { type: "ephemeral" },
      ...(options.effort ? { output_config: { effort: options.effort as "low" } } : {}),
      ...(fallback ? { betas: [FALLBACK_BETA], fallbacks: "default" as const } : {})
    };
  }
  const finish = (error: string | null) =>
    options.emit({
      type: "result",
      subtype: error === null ? "success" : "error_during_execution",
      is_error: error !== null,
      session_id: id,
      ...(error === null ? {} : { result: error })
    });
  // Saved before init names the id, so a resume always finds the file.
  save();
  options.emit({ type: "system", subtype: "init", session_id: id, model });
  return {
    get id() {
      return id;
    },
    model,
    async send(text: string) {
      try {
        messages.push({ role: "user", content: [{ type: "text", text }] });
        save();
        for (let round = 0; round < MAX_ROUNDS; round++) {
          const stream = options.api.stream(params());
          for await (const event of stream)
            options.emit({ type: "stream_event", session_id: id, event });
          const message = await stream.finalMessage();
          const content = message.content as unknown as ContentBlock[];
          // An empty assistant turn (refusal before output) is not resendable.
          if (content.length > 0) messages.push({ role: "assistant", content });
          options.emit({
            type: "assistant",
            session_id: id,
            message: { role: "assistant", content }
          });
          const calls = message.content.filter(
            (block): block is Anthropic.Beta.Messages.BetaToolUseBlock => block.type === "tool_use"
          );
          if (message.stop_reason === "refusal") {
            messages = repairHistory(messages);
            save();
            return finish("The model declined this request.");
          }
          if (calls.length === 0 || message.stop_reason !== "tool_use") {
            // A cut-off tool call is answered, never run.
            messages = repairHistory(messages, NOT_RUN);
            save();
            const reason = message.stop_reason;
            if (reason === "end_turn" || reason === "stop_sequence") return finish(null);
            return finish(
              reason === "max_tokens"
                ? "The reply hit the output limit."
                : "The reply stopped early (" + String(reason) + ")."
            );
          }
          save();
          const results: ToolResult[] = [];
          for (const call of calls) {
            let result: ToolResult;
            try {
              const reply = await options.host.call(
                call.name,
                call.input as Record<string, unknown>
              );
              result = {
                type: "tool_result",
                tool_use_id: call.id,
                is_error: reply.isError,
                content: toResultContent(reply.content)
              };
            } catch (error) {
              result = {
                type: "tool_result",
                tool_use_id: call.id,
                is_error: true,
                content: error instanceof Error ? error.message : "The tool failed."
              };
            }
            results.push(result);
          }
          messages.push({ role: "user", content: results });
          save();
          options.emit({
            type: "user",
            session_id: id,
            message: { role: "user", content: results }
          });
        }
        return finish("Stopped after " + MAX_ROUNDS + " tool calls in one request.");
      } catch (error) {
        messages = repairHistory(messages);
        try {
          save();
        } catch {
          // The reply below still ends the turn.
        }
        return finish(describeError(error));
      }
    }
  };
}
// Error text for the panel. SDK errors carry the HTTP status and the API's
// message, never request headers, so the key cannot appear here.
export function describeError(error: unknown): string {
  const status = (error as { status?: unknown } | null)?.status;
  if (status === 401 || status === 403)
    return "The Anthropic API refused the key. Set a new one with npm run panel:api-key.";
  if (status === 429) return "The API rate limit was reached. Try again in a moment.";
  if (status === 529 || (typeof status === "number" && status >= 500))
    return "The Anthropic API is overloaded or unavailable. Try again in a moment.";
  if (typeof status === "number")
    return (
      "The Anthropic API returned " + status + ": " + String((error as Error).message).slice(0, 300)
    );
  if (error instanceof Error && /connect|network|ENOTFOUND|ECONNRE|ETIMEDOUT/i.test(error.message))
    return "Could not reach the Anthropic API.";
  return error instanceof Error ? error.message.slice(0, 300) : "The request failed.";
}
