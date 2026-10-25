import assert from "node:assert/strict";
import { test } from "node:test";
import type { AgentEvent } from "../../apps/ae-panel/src/agent/runner";

// Minimal DOM: enough for chat.ts (elements, text, classes, events).
class Node {
  children: Node[] = [];
  textContent = "";
  className = "";
  hidden = false;
  disabled = false;
  value = "";
  src = "";
  alt = "";
  scrollTop = 0;
  scrollHeight = 100;
  listeners = new Map<string, (event: unknown) => void>();
  focused = 0;
  constructor(public tag: string) {}
  classList = {
    add: (name: string) => {
      this.className = (this.className + " " + name).trim();
    }
  };
  appendChild(node: Node) {
    this.children.push(node);
    return node;
  }
  addEventListener(name: string, listener: (event: unknown) => void) {
    this.listeners.set(name, listener);
  }
  focus() {
    this.focused++;
  }
}
function setup() {
  const elements: Record<string, Node> = {
    "#messages": new Node("ol"),
    "#composer": new Node("form"),
    "#prompt": new Node("textarea"),
    "#send": new Node("button"),
    "#stop": new Node("button"),
    "#chat-note": new Node("p")
  };
  elements["#stop"]!.hidden = true;
  const unload: (() => void)[] = [];
  Object.assign(globalThis, {
    document: {
      querySelector: (selector: string) => elements[selector] ?? null,
      createElement: (tag: string) => new Node(tag)
    },
    window: { addEventListener: (_: string, listener: () => void) => unload.push(listener) }
  });
  return { elements, unload };
}
function fakeRunner() {
  const state = {
    sent: [] as string[],
    cancelled: 0,
    disposed: 0,
    busy: false,
    emit: (_event: AgentEvent) => {}
  };
  const module = {
    readAgentConfig: () => ({ schemaVersion: 1 }),
    createAgent: (_config: unknown, onEvent: (event: AgentEvent) => void) => {
      state.emit = onEvent;
      return {
        get busy() {
          return state.busy;
        },
        send(text: string) {
          state.sent.push(text);
          state.busy = true;
        },
        cancel() {
          state.cancelled++;
        },
        dispose() {
          state.disposed++;
        }
      };
    }
  };
  return { module, state };
}
const texts = (node: Node) =>
  node.children.map((child) => child.className + ": " + child.textContent);

test("chat sends messages and renders replies, plan cards, warnings and renders", async () => {
  const { module, state } = fakeRunner();
  const { elements, unload } = setup();
  const { startChat } = await import("../../apps/ae-panel/src/ui/chat");
  startChat(() => module, "C:/ext");
  const prompt = elements["#prompt"]!;
  prompt.value = "  <b>fade in</b> the title ";
  elements["#composer"]!.listeners.get("submit")!({ preventDefault() {} });
  assert.deepEqual(state.sent, ["<b>fade in</b> the title"]);
  assert.equal(prompt.value, "");
  assert.equal(elements["#send"]!.disabled, true);
  assert.equal(elements["#stop"]!.hidden, false);
  state.emit({ type: "text-delta", text: "Fading " });
  state.emit({ type: "text-delta", text: "in." });
  state.emit({ type: "assistant-text", text: "Fading in." });
  state.emit({ type: "tool-start", id: "a", name: "ae_inspect_comp", intent: null });
  state.emit({
    type: "tool-result",
    id: "a",
    name: "ae_inspect_comp",
    isError: false,
    status: null,
    warnings: [],
    images: []
  });
  state.emit({ type: "tool-start", id: "b", name: "ae_apply_plan", intent: "Fade in the title" });
  state.emit({
    type: "tool-result",
    id: "b",
    name: "ae_apply_plan",
    isError: false,
    status: "ok",
    warnings: [
      "Assumed frame 0",
      'Check: layer "T" (5) is mostly off-screen',
      "One Ctrl+Z in After Effects reverts this plan."
    ],
    images: []
  });
  state.emit({ type: "tool-start", id: "c", name: "ae_render_frame", intent: null });
  state.emit({
    type: "tool-result",
    id: "c",
    name: "ae_render_frame",
    isError: false,
    status: null,
    warnings: [],
    images: ["iVBOR"]
  });
  state.busy = false;
  state.emit({ type: "turn-end", ok: true, error: null });
  const list = elements["#messages"]!;
  assert.deepEqual(texts(list), [
    "msg user: <b>fade in</b> the title",
    "msg assistant: Fading in.",
    "msg tool: Inspected the comp",
    "msg plan applied: Applied: Fade in the title",
    "msg tool: Rendered frames"
  ]);
  const plan = list.children[3]!;
  assert.deepEqual(
    plan.children[0]!.children.map((li) => li.className + ": " + li.textContent),
    [
      'warn: layer "T" (5) is mostly off-screen',
      "hint: One Ctrl+Z in After Effects reverts this plan."
    ]
  );
  assert.equal(list.children[4]!.children[0]!.src, "data:image/png;base64,iVBOR");
  assert.equal(elements["#send"]!.disabled, false);
  assert.equal(elements["#stop"]!.hidden, true);
  // Enter sends, Shift+Enter does not.
  prompt.value = "next";
  let prevented = 0;
  prompt.listeners.get("keydown")!({
    key: "Enter",
    shiftKey: true,
    preventDefault: () => prevented++
  });
  assert.equal(state.sent.length, 1);
  prompt.listeners.get("keydown")!({
    key: "Enter",
    shiftKey: false,
    preventDefault: () => prevented++
  });
  assert.equal(state.sent.length, 2);
  elements["#stop"]!.listeners.get("click")!({});
  assert.equal(state.cancelled, 1);
  state.busy = false;
  state.emit({ type: "turn-end", ok: false, error: "Claude Code stopped before finishing." });
  state.emit({ type: "tool-start", id: "d", name: "ae_apply_plan", intent: "Bad plan" });
  state.emit({
    type: "tool-result",
    id: "d",
    name: "ae_apply_plan",
    isError: true,
    status: "error",
    warnings: [],
    images: []
  });
  assert.deepEqual(texts(list).slice(-4), [
    "msg user: next",
    "msg note: Stopped. A plan already sent to After Effects still completes there.",
    "msg error: Claude Code stopped before finishing.",
    "msg plan failed: Not applied (error): Bad plan"
  ]);
  unload.forEach((listener) => listener());
  assert.equal(state.disposed, 1);
});

test("chat stays off with a clear note when the agent is not configured", async () => {
  const { elements } = setup();
  const { startChat } = await import("../../apps/ae-panel/src/ui/chat");
  startChat(() => {
    throw new Error("The panel agent is not configured. Reinstall the panel from WSL.");
  }, "C:/ext");
  assert.equal(elements["#chat-note"]!.hidden, false);
  assert.match(
    elements["#chat-note"]!.textContent,
    /Chat is off: The panel agent is not configured/
  );
  assert.equal(elements["#send"]!.disabled, true);
  assert.equal(elements["#prompt"]!.disabled, true);
});
