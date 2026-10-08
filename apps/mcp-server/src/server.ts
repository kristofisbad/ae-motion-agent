// Thin MCP adapter over the verified core: tool definitions and argument checks
// only. Validation, compilation, execution and fencing stay in packages/core.
import { randomUUID } from "node:crypto";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
  type CallToolResult
} from "@modelcontextprotocol/sdk/types.js";
import {
  EDIT_PLAN_SCHEMA,
  LIMITS,
  PLAN_LIMITS,
  agentError,
  isRecord,
  planProblem,
  type AgentError,
  type EditPlan,
  type HostMethod,
  type HostParams,
  type HostReply,
  type HostRequest,
  type JsonValue
} from "@ae-motion-agent/contracts";
import {
  MotionAgentError,
  applyPlan,
  capturePlanContext,
  captureProjectContext,
  type PlanHost
} from "@ae-motion-agent/core";

export const SERVER_INSTRUCTIONS = `AE Motion Agent controls the user's open After Effects project through validated plans. You never send scripts.
Workflow: call ae_inspect_comp (or ae_status for new comps), then write ONE EditPlan and call ae_apply_plan. Use dryRun to check a plan without changing AE.
- Address existing layers by their numeric id from the inspection ({"id": 431}); layers created in the same plan by {"ref": "name"}. Never guess ids or use names as identity.
- target: {"compId", "expectRevision"} from ae_inspect_comp. To create comps, use target {"project": true, "expectRevision": projectRevision from ae_status}; such plans may contain only createComp. Then inspect the new comp and build in it with a second plan.
- Frames are integers at the comp's real frame rate; colors are "#RRGGBB"; text fonts must be exact PostScript names from ae_list_fonts.
- Properties: anchorPoint, position, scale, rotation, opacity. Remove keys before setting a static value. Ease: linear, hold, ease, easeIn, easeOut, custom.
- Fill/stroke address shape contents by the inspected vectors paths; precompose returns movedLayerIds (old -> new ids).
- Every applied plan is one undo step: tell the user one Ctrl+Z in After Effects reverts it. If a result says partialChanges or the outcome is unknown, inspect again and never repeat the same plan blindly.
- Stagger = one plan with setTiming per layer. Only delete layers this tool created unless the user explicitly asked.`;

const emptySchema = { type: "object", properties: {}, additionalProperties: false };
export const TOOLS = [
  {
    name: "ae_status",
    description:
      "Check the After Effects connection: AE version, open project, active comp and the projectRevision needed for project-targeted (createComp) plans. Read-only.",
    inputSchema: emptySchema
  },
  {
    name: "ae_inspect_comp",
    description:
      "Inspect a comp (the active comp when compId is omitted): settings, revision and every layer with id, name, type, parent, selection, timing, transform values/keys, text style and shape vector contents. Read-only. Call before writing a plan.",
    inputSchema: {
      type: "object",
      properties: { compId: { type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER } },
      additionalProperties: false
    }
  },
  {
    name: "ae_list_fonts",
    description:
      "List installed fonts as exact PostScript names for createText/setTextStyle, optionally filtered by a case-insensitive substring. Read-only.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", minLength: 1, maxLength: 100 },
        limit: { type: "integer", minimum: 1, maximum: 200 }
      },
      additionalProperties: false
    }
  },
  {
    name: "ae_apply_plan",
    description:
      "Validate, compile and apply one EditPlan in After Effects as a single undo step. Refuses stale or unsafe plans before changing anything. dryRun returns the compiled batch only.",
    inputSchema: {
      type: "object",
      properties: { plan: EDIT_PLAN_SCHEMA, dryRun: { type: "boolean" } },
      required: ["plan"],
      additionalProperties: false
    }
  }
] as const;

function text(value: unknown, isError = false): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }], isError };
}
function refusal(error: AgentError): CallToolResult {
  return text({ status: "error", error }, true);
}
function args(value: unknown, allowed: string[]): Record<string, unknown> {
  const input = value === undefined ? {} : value;
  if (!isRecord(input) || Object.keys(input).some((key) => !allowed.includes(key)))
    throw new McpError(ErrorCode.InvalidParams, "Unexpected tool arguments.");
  return input;
}

// One AE host call is in flight at a time; queue tool calls instead of AE_BUSY.
export function createAeMcpServer(host: PlanHost): Server {
  const server = new Server(
    { name: "ae-motion-agent", version: "0.1.0" },
    { capabilities: { tools: {} }, instructions: SERVER_INSTRUCTIONS }
  );
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(run: () => Promise<T>): Promise<T> => {
    const next = queue.then(run, run);
    queue = next.catch(() => undefined);
    return next;
  };
  async function read<M extends HostMethod>(
    method: M,
    params: HostParams[M],
    pin?: string
  ): Promise<HostReply> {
    const reply = await host.request(
      { schemaVersion: 1, requestId: randomUUID(), method, params } as HostRequest,
      pin
    );
    if (reply.result.status !== "ok") throw new MotionAgentError(reply.result.error!);
    return reply;
  }
  async function status(): Promise<CallToolResult> {
    const state = await read("status", {});
    const data = state.result.data as Record<string, JsonValue>;
    let projectRevision: string | null = null;
    if (data.projectOpen === true)
      projectRevision = (await read("inspectProject", {}, state.hostSessionId)).result.revision!;
    return text({
      connected: true,
      hostSessionId: state.hostSessionId,
      aeVersion: data.aeVersion,
      projectOpen: data.projectOpen,
      projectItems: data.projectItems,
      activeComp: data.activeComp,
      projectRevision
    });
  }
  async function inspect(compId: unknown): Promise<CallToolResult> {
    const summary = await read(
      "inspectComp",
      compId === undefined ? {} : { compId: compId as number }
    );
    const data = summary.result.data as { comp: { id: number }; layers: { id: number }[] };
    const detail = await read(
      "inspectLayers",
      { compId: data.comp.id, layerIds: data.layers.map((layer) => layer.id) },
      summary.hostSessionId
    );
    if (detail.result.revision !== summary.result.revision)
      throw new MotionAgentError(
        agentError("STALE_STATE", "The comp changed during inspection; inspect again.")
      );
    const layers = (detail.result.data as { layers: Record<string, JsonValue>[] }).layers;
    return text({
      compId: data.comp.id,
      revision: summary.result.revision,
      hostSessionId: summary.hostSessionId,
      comp: data.comp,
      layers
    });
  }
  async function fonts(query: unknown, limit: unknown): Promise<CallToolResult> {
    const names: string[] = [];
    let offset = 0;
    for (;;) {
      const page = (await read("listFonts", { offset, limit: LIMITS.fontPage })).result.data as {
        fonts: { postScriptName: string; familyName: string; styleName: string }[];
        nextOffset: number | null;
      };
      for (const font of page.fonts)
        if (
          query === undefined ||
          (font.postScriptName + " " + font.familyName + " " + font.styleName)
            .toLowerCase()
            .includes((query as string).toLowerCase())
        )
          names.push(font.postScriptName);
      if (page.nextOffset === null || offset > PLAN_LIMITS.fonts) break;
      offset = page.nextOffset;
    }
    const max = (limit as number | undefined) ?? 50;
    return text({ total: names.length, fonts: names.slice(0, max) });
  }
  async function apply(plan: unknown, dryRun: unknown): Promise<CallToolResult> {
    const issue = planProblem(plan);
    if (issue) return refusal(issue);
    const target = (plan as EditPlan).target;
    const context =
      "project" in target
        ? await captureProjectContext(host)
        : await capturePlanContext(host, target.compId);
    const result = await applyPlan(host, plan, context, {
      requestId: randomUUID(),
      ...(dryRun === undefined ? {} : { dryRun: dryRun as boolean })
    });
    if (result.status === "ok" && dryRun !== true)
      result.warnings = [...result.warnings, "One Ctrl+Z in After Effects reverts this plan."];
    return text(result, result.status !== "ok");
  }
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [...TOOLS] }));
  server.setRequestHandler(CallToolRequestSchema, (request) =>
    serial(async () => {
      const { name, arguments: raw } = request.params;
      try {
        if (name === "ae_status") {
          args(raw, []);
          return await status();
        }
        if (name === "ae_inspect_comp") {
          const input = args(raw, ["compId"]);
          if (
            input.compId !== undefined &&
            (!Number.isSafeInteger(input.compId) || (input.compId as number) < 1)
          )
            throw new McpError(ErrorCode.InvalidParams, "compId must be a positive integer.");
          return await inspect(input.compId);
        }
        if (name === "ae_list_fonts") {
          const input = args(raw, ["query", "limit"]);
          if (
            (input.query !== undefined &&
              (typeof input.query !== "string" || input.query.length === 0)) ||
            (input.limit !== undefined &&
              (!Number.isSafeInteger(input.limit) ||
                (input.limit as number) < 1 ||
                (input.limit as number) > 200))
          )
            throw new McpError(ErrorCode.InvalidParams, "Invalid font query or limit.");
          return await fonts(input.query, input.limit);
        }
        if (name === "ae_apply_plan") {
          const input = args(raw, ["plan", "dryRun"]);
          if (
            !("plan" in input) ||
            (input.dryRun !== undefined && typeof input.dryRun !== "boolean")
          )
            throw new McpError(
              ErrorCode.InvalidParams,
              "Expected plan and optional boolean dryRun."
            );
          return await apply(input.plan, input.dryRun);
        }
        throw new McpError(ErrorCode.InvalidParams, "Unknown tool: " + name);
      } catch (error) {
        if (error instanceof McpError) throw error;
        if (error instanceof MotionAgentError) return refusal(error.detail);
        return refusal(
          agentError("HOST_EXCEPTION", "Unexpected server failure; inspect AE before retrying.")
        );
      }
    })
  );
  return server;
}
