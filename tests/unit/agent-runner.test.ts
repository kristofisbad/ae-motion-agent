import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import {
  apiArgs,
  claudeArgs,
  createAgent,
  readAgentConfig,
  PANEL_PROMPT,
  TOOL_PREFIX,
  type AgentConfig,
  type AgentEvent,
  type Spawn
} from "../../apps/ae-panel/src/agent/runner";
import { listCoveredOwnerActions } from "@ae-motion-agent/contracts";

const apiConfig: AgentConfig = {
  schemaVersion: 1,
  claude: "/home/u/.local/bin/claude",
  mcpConfig: "/home/u/.cache/ae-motion-agent/agent/mcp.json",
  workdir: "/home/u/.cache/ae-motion-agent/agent",
  node: "/home/u/.nvm/bin/node",
  apiAgent: "/home/u/repo/scripts/api-agent.mjs",
  model: null
};
const config: AgentConfig = {
  schemaVersion: 1,
  claude: "/home/u/.local/bin/claude",
  mcpConfig: "/home/u/.cache/ae-motion-agent/agent/mcp.json",
  workdir: "/home/u/.cache/ae-motion-agent/agent",
  model: null
};
class FakeChild extends EventEmitter {
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new PassThrough();
  killed = false;
  written: string[] = [];
  constructor() {
    super();
    this.stdin.on("data", (chunk: Buffer) => this.written.push(chunk.toString()));
  }
  kill() {
    this.killed = true;
    setImmediate(() => this.emit("close", null));
    return true;
  }
  emitLines(events: unknown[]) {
    for (const event of events) this.stdout.write(JSON.stringify(event) + "\n");
  }
}
function harness() {
  const children: FakeChild[] = [];
  const calls: { command: string; args: string[] }[] = [];
  const events: AgentEvent[] = [];
  const spawn = ((command: string, args: string[]) => {
    calls.push({ command, args });
    const child = new FakeChild();
    children.push(child);
    return child;
  }) as unknown as Spawn;
  const agent = createAgent(config, (event) => events.push(event), spawn);
  return { agent, children, calls, events };
}
const tick = () => new Promise((resolve) => setImmediate(resolve));
const turn = (session: string) => [
  { type: "system", subtype: "init", session_id: session },
  {
    type: "stream_event",
    event: { type: "content_block_delta", delta: { type: "text_delta", text: "Cent" } }
  },
  {
    type: "assistant",
    message: {
      content: [
        { type: "text", text: "Centering the title." },
        {
          type: "tool_use",
          id: "t1",
          name: TOOL_PREFIX + "ae_apply_plan",
          input: { plan: { intent: "Center the title" } }
        },
        { type: "tool_use", id: "t2", name: TOOL_PREFIX + "ae_render_frame", input: {} }
      ]
    }
  },
  {
    type: "user",
    message: {
      content: [
        {
          type: "tool_result",
          tool_use_id: "t1",
          content: [
            {
              type: "text",
              text: JSON.stringify({
                status: "ok",
                warnings: [
                  'Check: layer "T" (5) is mostly off-screen',
                  "One Ctrl+Z in After Effects reverts this plan."
                ]
              })
            }
          ]
        },
        {
          type: "tool_result",
          tool_use_id: "t2",
          content: [
            { type: "text", text: "{}" },
            { type: "image", source: { type: "base64", media_type: "image/png", data: "iVBORw0K" } }
          ]
        }
      ]
    }
  },
  { type: "result", subtype: "success", is_error: false, session_id: session }
];

test("claude arguments allow only the ae-motion-agent tools and no shell", () => {
  const args = claudeArgs(config, null);
  assert.deepEqual(args.slice(0, 5), ["--cd", config.workdir, "-e", config.claude, "-p"]);
  assert.equal(args[args.indexOf("--tools") + 1], "");
  assert.equal(args[args.indexOf("--allowedTools") + 1], "mcp__ae-motion-agent__*");
  assert.equal(args[args.indexOf("--permission-mode") + 1], "dontAsk");
  assert.ok(args.includes("--strict-mcp-config"));
  // Lean session: our prompt replaces Claude Code's; no user settings or skills.
  assert.equal(args[args.indexOf("--system-prompt") + 1], PANEL_PROMPT);
  assert.ok(!args.includes("--append-system-prompt"));
  assert.equal(args[args.indexOf("--setting-sources") + 1], "project");
  assert.ok(args.includes("--disable-slash-commands"));
  assert.ok(!args.includes("--resume"));
  assert.deepEqual(claudeArgs(config, "abc").slice(-2), ["--resume", "abc"]);
  assert.deepEqual(claudeArgs({ ...config, model: "claude-opus-5-5" }, null).slice(-2), [
    "--model",
    "claude-opus-5-5"
  ]);
});

test("a turn streams text, plan and render results, then ends", async () => {
  const { agent, children, calls, events } = harness();
  agent.send("  center the title  ");
  assert.equal(calls[0]!.command, "wsl.exe");
  assert.equal(agent.busy, true);
  assert.throws(() => agent.send("again"), /still working/);
  const message = JSON.parse(children[0]!.written[0]!);
  assert.deepEqual(message, {
    type: "user",
    message: { role: "user", content: [{ type: "text", text: "center the title" }] }
  });
  children[0]!.emitLines(turn("s1"));
  await tick();
  assert.equal(agent.busy, false);
  assert.equal(agent.sessionId, "s1");
  assert.deepEqual(
    events.map((event) => event.type),
    [
      "started",
      "text-delta",
      "assistant-text",
      "tool-start",
      "tool-start",
      "tool-result",
      "tool-result",
      "turn-end"
    ]
  );
  const plan = events.find(
    (event) => event.type === "tool-start" && event.name === "ae_apply_plan"
  );
  assert.deepEqual(plan, {
    type: "tool-start",
    id: "t1",
    name: "ae_apply_plan",
    intent: "Center the title"
  });
  const results = events.filter((event) => event.type === "tool-result");
  assert.deepEqual(results[0], {
    type: "tool-result",
    id: "t1",
    name: "ae_apply_plan",
    isError: false,
    status: "ok",
    warnings: [
      'Check: layer "T" (5) is mostly off-screen',
      "One Ctrl+Z in After Effects reverts this plan."
    ],
    images: [],
    compId: null,
    createdLayerIds: [],
    changedLayerIds: [],
    undoSteps: 1
  });
  assert.deepEqual((results[1] as { images: string[] }).images, ["iVBORw0K"]);
  // The same process takes the next message.
  agent.send("thanks");
  assert.equal(calls.length, 1);
  assert.equal(children[0]!.written.length, 2);
});

test("cancel ends the turn and the next message resumes the session", async () => {
  const { agent, children, calls, events } = harness();
  agent.send("first");
  children[0]!.emitLines([{ type: "system", subtype: "init", session_id: "s9" }]);
  await tick();
  agent.cancel();
  await tick();
  assert.equal(children[0]!.killed, true);
  assert.equal(agent.busy, false);
  assert.deepEqual(
    events.filter((event) => event.type === "turn-end"),
    [{ type: "turn-end", ok: false, error: "The assistant stopped before finishing." }]
  );
  agent.send("second");
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1]!.args.slice(-2), ["--resume", "s9"]);
});

test("a model change applies from the next message and resumes the session", async () => {
  const { agent, children, calls, events } = harness();
  assert.equal(agent.model, null);
  agent.send("first");
  children[0]!.emitLines([
    { type: "system", subtype: "init", session_id: "s7" },
    { type: "result", subtype: "success", is_error: false, result: "ok" }
  ]);
  await tick();
  assert.equal(agent.busy, false);
  agent.setModel("claude-sonnet-5-5");
  assert.equal(agent.model, "claude-sonnet-5-5");
  assert.equal(children[0]!.killed, true);
  await tick();
  assert.equal(
    events.filter((event) => event.type === "turn-end").length,
    1,
    "ending the idle process is not a failed turn"
  );
  agent.send("second");
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1]!.args.slice(-4), ["--model", "claude-sonnet-5-5", "--resume", "s7"]);
  // The same model is a no-op; unknown models and changes mid-turn are refused.
  agent.setModel("claude-sonnet-5-5");
  assert.equal(children[1]!.killed, false);
  assert.throws(() => agent.setModel("claude-opus-5-5"), /after the current reply/);
  children[1]!.emitLines([{ type: "result", subtype: "success", is_error: false, result: "ok" }]);
  await tick();
  assert.throws(() => agent.setModel("gpt"), /Unknown model/);
  // Thinking effort follows the same rule and adds --effort.
  agent.setEffort("high");
  assert.equal(agent.effort, "high");
  assert.throws(() => agent.setEffort("huge"), /Unknown effort/);
  agent.send("third");
  assert.deepEqual(calls.at(-1)!.args.slice(-6), [
    "--model",
    "claude-sonnet-5-5",
    "--effort",
    "high",
    "--resume",
    "s7"
  ]);
});

test("a failed turn and a spawn error both end the turn with a message", async () => {
  const { agent, children, events } = harness();
  agent.send("go");
  children[0]!.emitLines([{ type: "result", subtype: "error_during_execution", is_error: true }]);
  await tick();
  assert.deepEqual(events.at(-1), { type: "turn-end", ok: false, error: "The turn failed." });
  agent.send("again");
  children[0]!.emit("error", new Error("wsl.exe not found"));
  assert.match(
    (events.at(-1) as { error: string }).error,
    /Could not start the assistant: wsl.exe not found/
  );
  assert.equal(agent.busy, false);
});

test("agent config accepts only absolute WSL paths and a safe model name", () => {
  const dir = mkdtempSync(join(tmpdir(), "agent-config-"));
  const write = (value: unknown) => writeFileSync(join(dir, "agent.json"), JSON.stringify(value));
  write(config);
  assert.deepEqual(readAgentConfig(dir), config);
  for (const bad of [
    { ...config, claude: "claude" },
    { ...config, workdir: "/tmp/x\nrm -rf /" },
    { ...config, model: "opus; rm" },
    { ...config, schemaVersion: 2 }
  ]) {
    write(bad);
    assert.throws(() => readAgentConfig(dir), /not configured/);
  }
});

test("stream starts report thinking, writing and the tool being written", async () => {
  const { agent, children, events } = harness();
  agent.send("pop the logo");
  children[0]!.emitLines([
    { type: "stream_event", event: { type: "message_start", message: {} } },
    {
      type: "stream_event",
      event: { type: "content_block_start", content_block: { type: "thinking" } }
    },
    {
      type: "stream_event",
      event: { type: "content_block_start", content_block: { type: "text" } }
    },
    {
      type: "stream_event",
      event: {
        type: "content_block_start",
        content_block: { type: "tool_use", name: TOOL_PREFIX + "ae_apply_plan" }
      }
    }
  ]);
  await tick();
  assert.deepEqual(
    events.filter((event) => event.type === "activity"),
    [
      { type: "activity", kind: "thinking", tool: null },
      { type: "activity", kind: "thinking", tool: null },
      { type: "activity", kind: "writing", tool: null },
      { type: "activity", kind: "tool", tool: "ae_apply_plan" }
    ]
  );
});

test("a replaced process cannot end or disturb the new process's turn", async () => {
  const { agent, children, events } = harness();
  agent.send("first");
  children[0]!.emitLines([
    { type: "system", subtype: "init", session_id: "s9" },
    { type: "result", subtype: "success", is_error: false, result: "ok" }
  ]);
  await tick();
  agent.setModel("claude-sonnet-5-5");
  agent.send("second");
  assert.equal(agent.busy, true);
  const ends = () => events.filter((event) => event.type === "turn-end").length;
  const before = ends();
  children[0]!.stdout.write(
    JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "old" }) + "\n"
  );
  children[0]!.emit("close", null);
  await tick();
  assert.equal(agent.busy, true);
  assert.equal(ends(), before);
  children[1]!.emitLines([{ type: "result", subtype: "success", is_error: false, result: "ok" }]);
  await tick();
  assert.equal(agent.busy, false);
  assert.equal(ends(), before + 1);
});

test("only a plan that changed AE counts as an undo step", async () => {
  const { agent, children, events } = harness();
  agent.send("go");
  const result = (id: string, body: unknown) => ({
    type: "user",
    message: {
      content: [
        {
          type: "tool_result",
          tool_use_id: id,
          content: [{ type: "text", text: JSON.stringify(body) }]
        }
      ]
    }
  });
  const use = (id: string) => ({
    type: "assistant",
    message: {
      content: [{ type: "tool_use", id, name: TOOL_PREFIX + "ae_apply_plan", input: {} }]
    }
  });
  children[0]!.emitLines([
    use("p1"),
    use("p2"),
    result("p1", { status: "partial", error: { partialChanges: false } }),
    result("p2", { status: "partial", error: { partialChanges: true } })
  ]);
  await tick();
  const steps = events.flatMap((event) => (event.type === "tool-result" ? [event.undoSteps] : []));
  assert.deepEqual(steps, [0, 1]);
});

test("api arguments are fixed and carry model, effort and resume", () => {
  assert.deepEqual(apiArgs(apiConfig, null), [
    "--cd",
    apiConfig.workdir,
    "-e",
    apiConfig.node!,
    apiConfig.apiAgent!
  ]);
  assert.deepEqual(
    apiArgs({ ...apiConfig, model: "claude-opus-5-5", effort: "high" }, "abc").slice(5),
    ["--model", "claude-opus-5-5", "--effort", "high", "--resume", "abc"]
  );
  const { node: _node, ...withoutNode } = apiConfig;
  const { apiAgent: _apiAgent, ...withoutApiAgent } = apiConfig;
  assert.throws(() => apiArgs(config, null), /Reinstall the panel/);
  assert.throws(() => apiArgs(withoutNode, null), /Reinstall the panel/);
  assert.throws(() => apiArgs(withoutApiAgent, null), /Reinstall the panel/);
});

test("switching to the api backend restarts the process and starts a new session", async () => {
  const calls: { command: string; args: string[] }[] = [];
  const children: FakeChild[] = [];
  const spawn = ((command: string, args: string[]) => {
    calls.push({ command, args });
    const child = new FakeChild();
    children.push(child);
    return child;
  }) as unknown as Spawn;
  const agent = createAgent(apiConfig, () => undefined, spawn);
  assert.equal(agent.backend, "subscription");
  agent.send("first");
  children[0]!.emitLines([
    { type: "system", subtype: "init", session_id: "s1" },
    { type: "result", subtype: "success", is_error: false, result: "ok" }
  ]);
  await tick();
  assert.equal(agent.sessionId, "s1");
  agent.setBackend("subscription");
  assert.equal(children[0]!.killed, false, "the same backend is a no-op");
  agent.setBackend("api");
  assert.equal(agent.backend, "api");
  assert.equal(children[0]!.killed, true);
  assert.equal(agent.sessionId, null);
  await tick();
  agent.send("second");
  assert.equal(calls.length, 2);
  assert.equal(calls[1]!.command, "wsl.exe");
  assert.deepEqual(calls[1]!.args, apiArgs(apiConfig, null));
  assert.ok(!calls[1]!.args.includes("--resume"));
  // Back to the subscription: Claude Code arguments, again without --resume.
  children[1]!.emitLines([{ type: "result", subtype: "success", is_error: false, result: "ok" }]);
  await tick();
  agent.setBackend("subscription");
  agent.send("third");
  assert.deepEqual(calls[2]!.args, claudeArgs(apiConfig, null));
});

test("a backend change is refused while busy and when the api is not configured", async () => {
  const { agent, children } = harness();
  assert.throws(() => agent.setBackend("api"), /Reinstall the panel/);
  const calls: string[][] = [];
  const spawn = ((_command: string, args: string[]) => {
    calls.push(args);
    return new FakeChild();
  }) as unknown as Spawn;
  const busy = createAgent(apiConfig, () => undefined, spawn);
  busy.send("go");
  assert.throws(() => busy.setBackend("api"), /after the current reply/);
  assert.equal(busy.backend, "subscription");
  assert.equal(children.length, 0);
});

test("agent config accepts node and apiAgent paths and rejects a stored backend", () => {
  const dir = mkdtempSync(join(tmpdir(), "agent-config-"));
  const write = (value: unknown) => writeFileSync(join(dir, "agent.json"), JSON.stringify(value));
  write(apiConfig);
  assert.deepEqual(readAgentConfig(dir), apiConfig);
  for (const bad of [
    { ...apiConfig, backend: "api" },
    { ...apiConfig, backend: "subscription" },
    { ...apiConfig, node: "node" },
    { ...apiConfig, apiAgent: "scripts/api-agent.mjs" },
    { ...apiConfig, node: "/usr/bin/node\nx".replace("\\n", "\n") }
  ]) {
    write(bad);
    assert.throws(() => readAgentConfig(dir), /not configured/);
  }
});

test("the panel prompt lists every covered owner action, so no capabilities lookup is needed", () => {
  const covered = listCoveredOwnerActions();
  assert.ok(covered.length > 0);
  for (const action of covered) {
    assert.ok(PANEL_PROMPT.includes(action.id + " (targets "), action.id);
    for (const param of action.params)
      assert.ok(
        PANEL_PROMPT.includes(param.name + " ") || PANEL_PROMPT.includes(param.name + "="),
        `${action.id}.${param.name}`
      );
  }
  assert.ok(PANEL_PROMPT.includes("do not dry-run"));
});
