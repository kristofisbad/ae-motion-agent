import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { AgentEvent } from "../../apps/ae-panel/src/agent/runner";
import type { ChatHost, CompEntry, PanelContext } from "../../apps/ae-panel/src/ui/chat";

// Minimal DOM: enough for chat.ts (elements, text, classes, attributes, events).
class Node {
  children: Node[] = [];
  parentNode: Node | null = null;
  ownText = "";
  html: string[] = [];
  className = "";
  hidden = false;
  disabled = false;
  value = "";
  type = "";
  src = "";
  alt = "";
  scrollTop = 0;
  scrollHeight = 100;
  focused = 0;
  attributes = new Map<string, string>();
  listeners = new Map<string, (event: unknown) => void>();
  constructor(public tag: string) {}
  get textContent(): string {
    return this.ownText + this.children.map((child) => child.textContent).join("");
  }
  set textContent(text: string) {
    this.ownText = text;
    this.children = [];
  }
  classList = {
    add: (name: string) => {
      if (!this.classList.contains(name)) this.className = (this.className + " " + name).trim();
    },
    remove: (name: string) => {
      this.className = this.className
        .split(" ")
        .filter((part) => part !== name)
        .join(" ");
    },
    contains: (name: string) => this.className.split(" ").includes(name)
  };
  get firstElementChild(): Node | null {
    return null;
  }
  remove() {
    if (this.parentNode)
      this.parentNode.children = this.parentNode.children.filter((child) => child !== this);
    this.parentNode = null;
  }
  appendChild(node: Node) {
    node.remove();
    node.parentNode = this;
    this.children.push(node);
    return node;
  }
  replaceChildren(...nodes: Node[]) {
    this.children = [];
    this.ownText = "";
    nodes.forEach((node) => this.appendChild(node));
  }
  insertAdjacentHTML(_where: string, html: string) {
    this.html.push(html);
  }
  contains(node: Node | null): boolean {
    return node === this || this.children.some((child) => child.contains(node));
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }
  addEventListener(name: string, listener: (event: unknown) => void) {
    this.listeners.set(name, listener);
  }
  focus() {
    this.focused++;
  }
  setSelectionRange() {}
  click() {
    this.listeners.get("click")!({ stopPropagation() {}, target: this });
  }
}
const IDS = [
  "comp-button",
  "comp-label",
  "comp-menu",
  "chat-size",
  "new-chat",
  "long-note",
  "start",
  "tile",
  "headline",
  "details",
  "thread",
  "composer",
  "popup",
  "chat-note",
  "attachments",
  "prompt",
  "plus-button",
  "tools-button",
  "model-button",
  "model-label",
  "think-button",
  "think-label",
  "stop",
  "send"
];
function setup() {
  const elements: Record<string, Node> = {};
  for (const id of IDS) elements[id] = new Node(id);
  elements.stop!.hidden = true;
  elements.thread!.hidden = true;
  elements.popup!.hidden = true;
  const body = new Node("body");
  const unload: (() => void)[] = [];
  const documentListeners = new Map<string, (event: unknown) => void>();
  Object.assign(globalThis, {
    document: {
      body,
      querySelector: (selector: string) => elements[selector.slice(1)] ?? null,
      createElement: (tag: string) => new Node(tag),
      addEventListener: (name: string, listener: (event: unknown) => void) =>
        documentListeners.set(name, listener)
    },
    window: { addEventListener: (_: string, listener: () => void) => unload.push(listener) }
  });
  return { elements, body, unload, documentListeners };
}
function fakeRunner() {
  const state = {
    sent: [] as string[],
    configs: [] as { model: string | null; effort?: string | null }[],
    models: [] as (string | null)[],
    efforts: [] as (string | null)[],
    cancelled: 0,
    disposed: 0,
    busy: false,
    emit: (_event: AgentEvent) => {}
  };
  const module = {
    readAgentConfig: () => ({ schemaVersion: 1, model: null }),
    createAgent: (
      config: { model: string | null; effort?: string | null },
      onEvent: (event: AgentEvent) => void
    ) => {
      state.configs.push(config);
      state.emit = onEvent;
      let model = config.model,
        effort = config.effort ?? null;
      return {
        get busy() {
          return state.busy;
        },
        get model() {
          return model;
        },
        get effort() {
          return effort;
        },
        setEffort(next: string | null) {
          effort = next;
          state.efforts.push(next);
        },
        send(text: string) {
          state.sent.push(text);
          state.busy = true;
        },
        setModel(next: string) {
          model = next;
          state.models.push(next);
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
const INTRO: CompEntry = {
  id: 12,
  name: "Intro",
  width: 1920,
  height: 1080,
  frameRate: 30,
  durationFrames: 180,
  layerCount: 5,
  active: true
};
function fakeHost(context: PanelContext | null = null) {
  const calls: string[] = [];
  const host: ChatHost = {
    listComps: async () => {
      calls.push("listComps");
      return [INTRO, { ...INTRO, id: 40, name: "Outro", active: false }];
    },
    panelContext: async (compId) => {
      calls.push("panelContext:" + compId);
      return context;
    },
    pickImage: () => "C:\\Users\\me\\frame.png",
    layerNames: async (compId, layerIds) => {
      calls.push("layerNames:" + compId + ":" + layerIds.join(","));
      return Object.fromEntries(layerIds.map((id) => [id, "Layer " + id]));
    },
    selectLayers: async (compId, layerIds) => {
      calls.push("select:" + compId + ":" + layerIds.join(","));
      return true;
    },
    saveImage: () => "C:\\Temp\\ae-motion-agent-refs\\ref-1.png"
  };
  return { host, calls };
}
const texts = (node: Node) =>
  node.children.map((child) => child.className + ": " + child.textContent);
const tick = () => new Promise((resolve) => setImmediate(resolve));

test("chat sends requests and renders steps, plan results, warnings, renders and undo", async () => {
  const { module, state } = fakeRunner();
  const { elements, unload } = setup();
  const { startChat } = await import("../../apps/ae-panel/src/ui/chat");
  const { host, calls: hostCalls } = fakeHost();
  startChat(() => module, "C:/ext", { host });
  const prompt = elements.prompt!;
  prompt.value = "  <b>fade in</b> the title ";
  elements.composer!.listeners.get("submit")!({ preventDefault() {} });
  assert.deepEqual(state.sent, ["<b>fade in</b> the title"]);
  assert.equal(prompt.value, "");
  assert.equal(elements.start!.hidden, true);
  assert.equal(elements.thread!.hidden, false);
  assert.equal(elements.send!.hidden, true);
  assert.equal(elements.stop!.hidden, false);
  state.emit({ type: "text-delta", text: "Fading " });
  state.emit({ type: "text-delta", text: "in." });
  state.emit({ type: "assistant-text", text: "Fading in." });
  state.emit({ type: "tool-start", id: "a", name: "ae_inspect_comp", intent: null });
  state.emit({
    type: "tool-result",
    compId: null,
    createdLayerIds: [],
    changedLayerIds: [],
    undoSteps: 0,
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
    compId: 12,
    createdLayerIds: [5],
    changedLayerIds: [5],
    undoSteps: 1,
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
    compId: null,
    createdLayerIds: [],
    changedLayerIds: [],
    undoSteps: 0,
    id: "c",
    name: "ae_render_frame",
    isError: false,
    status: null,
    warnings: [],
    images: ["iVBOR"]
  });
  state.busy = false;
  state.emit({ type: "turn-end", ok: true, error: null });
  const thread = elements.thread!;
  assert.deepEqual(texts(thread), [
    "me: <b>fade in</b> the title",
    "ai: Inspected the compApplied · Fade in the titleRendered framesFading in." +
      'layer "T" (5) is mostly off-screenChanged: 1 layerCtrl+Z to undo'
  ]);
  const [chips, body] = thread.children[1]!.children;
  assert.deepEqual(
    chips!.children.map((chip) => chip.className),
    ["chip done", "chip done", "chip done"]
  );
  assert.deepEqual(
    body!.children.map((node) => node.className || node.tag),
    ["reply", "warn", "changed", "img", "undo"]
  );
  assert.equal(body!.children[3]!.src, "data:image/png;base64,iVBOR");
  // Once AE is idle the count becomes names that select the layer in AE.
  await tick();
  await tick();
  assert.equal(body!.children[2]!.textContent, "Changed: Layer 5 (new)");
  body!.children[2]!.children[1]!.click();
  await tick();
  assert.ok(hostCalls.includes("select:12:5"));
  assert.equal(elements.send!.hidden, false);
  assert.equal(elements.stop!.hidden, true);
  // Enter sends, Shift+Enter does not.
  prompt.value = "next";
  prompt.listeners.get("keydown")!({ key: "Enter", shiftKey: true, preventDefault() {} });
  assert.equal(state.sent.length, 1);
  prompt.listeners.get("keydown")!({ key: "Enter", shiftKey: false, preventDefault() {} });
  assert.equal(state.sent.length, 2);
  elements.stop!.click();
  assert.equal(state.cancelled, 1);
  state.emit({ type: "tool-start", id: "d", name: "ae_apply_plan", intent: "Bad plan" });
  state.emit({
    type: "tool-result",
    compId: null,
    createdLayerIds: [],
    changedLayerIds: [],
    undoSteps: 0,
    id: "d",
    name: "ae_apply_plan",
    isError: true,
    status: "error",
    warnings: [],
    images: []
  });
  state.busy = false;
  state.emit({ type: "turn-end", ok: false, error: "Claude Code stopped before finishing." });
  const last = thread.children.at(-1)!;
  assert.equal(last.children[0]!.children[0]!.className, "chip failed");
  assert.equal(last.children[0]!.textContent, "Not applied (error) · Bad plan");
  assert.deepEqual(
    last.children[1]!.children.map((node) => node.className + ": " + node.textContent),
    [
      "undo: Stopped. A plan already sent to After Effects still completes there.",
      "error: Claude Code stopped before finishing."
    ]
  );
  unload.forEach((listener) => listener());
  assert.equal(state.disposed, 1);
});

test("comp pill, start screen and target comp context come from listComps", async () => {
  const { module, state } = fakeRunner();
  const { elements, body } = setup();
  const { startChat } = await import("../../apps/ae-panel/src/ui/chat");
  const { host, calls } = fakeHost();
  const chat = startChat(() => module, "C:/ext", { host });
  assert.equal(elements.headline!.textContent, "What should move?");
  assert.equal(body.className, "");
  chat.connection("idle");
  chat.connection("ok");
  await tick();
  assert.deepEqual(calls, ["listComps"]);
  assert.equal(elements["comp-label"]!.textContent, "Intro");
  assert.equal(elements.headline!.textContent, "What should move in Intro?");
  assert.equal(elements.details!.textContent, "1920×1080 · 30 fps · 6 s · 5 layers");
  elements["comp-button"]!.click();
  const menu = elements["comp-menu"]!;
  assert.equal(menu.hidden, false);
  assert.deepEqual(
    menu.children.map((item) => item.className + ": " + item.textContent),
    ["item on: Active compIntro", "item: Intro1920×1080", "item: Outro1920×1080"]
  );
  menu.children[2]!.click();
  assert.equal(menu.hidden, true);
  assert.equal(elements.headline!.textContent, "What should move in Outro?");
  elements.prompt!.value = "fade out";
  elements.composer!.listeners.get("submit")!({ preventDefault() {} });
  assert.deepEqual(state.sent, ['fade out\n\nTarget comp: "Outro" (id 40).']);
  assert.equal(elements.thread!.children[0]!.textContent, "fade out");
});

test("tools insert a starter phrase and the model menu switches the model", async () => {
  const { module, state } = fakeRunner();
  const { elements } = setup();
  const { startChat } = await import("../../apps/ae-panel/src/ui/chat");
  const storage = new Map<string, string>([["ae-motion-agent.model", "claude-sonnet-5-5"]]);
  startChat(() => module, "C:/ext", {
    host: fakeHost().host,
    storage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => void storage.set(key, value)
    }
  });
  assert.equal(state.configs[0]!.model, "claude-sonnet-5-5");
  assert.equal(elements["model-label"]!.textContent, "Sonnet");
  assert.equal(elements["think-label"]!.textContent, "Thinking");
  elements.prompt!.value = "the logo";
  elements["tools-button"]!.click();
  const popup = elements.popup!;
  assert.deepEqual(
    popup.children.map((item) => item.textContent),
    ["Animate in", "Add an effect", "Build a scene", "Recreate an image", "Render a frame"]
  );
  popup.children[0]!.click();
  assert.equal(elements.prompt!.value, "Animate in the logo");
  assert.equal(popup.hidden, true);
  elements["model-button"]!.click();
  assert.deepEqual(
    popup.children.map((item) => item.className + ": " + item.textContent),
    ["item: Haiku 5.5", "item on: Sonnet 5.5", "item: Opus 5.5", "item dim: Fable 5.1"]
  );
  popup.children[2]!.click();
  assert.deepEqual(state.models, ["claude-opus-5-5"]);
  assert.equal(storage.get("ae-motion-agent.model"), "claude-opus-5-5");
  assert.equal(elements["model-label"]!.textContent, "Opus");
  // Thinking: five levels without hints; pick High, then again for the default.
  const filled = () =>
    elements["think-button"]!.children[0]!.children.filter((bar) => bar.classList.contains("f"))
      .length;
  assert.equal(filled(), 0);
  elements["think-button"]!.click();
  assert.deepEqual(
    popup.children.map((item) => item.textContent),
    ["Low", "Medium", "High", "Extra high", "Max"]
  );
  assert.equal(popup.children[2]!.getAttribute("role"), "menuitemradio");
  assert.equal(popup.children[2]!.getAttribute("aria-checked"), "false");
  assert.equal(popup.children[2]!.children[0]!.children.length, 5);
  popup.children[2]!.click();
  assert.equal(popup.hidden, true);
  assert.deepEqual(state.efforts, ["high"]);
  assert.equal(storage.get("ae-motion-agent.effort"), "high");
  assert.equal(elements["think-label"]!.textContent, "High");
  assert.equal(elements["model-label"]!.textContent, "Opus");
  assert.equal(filled(), 3);
  elements["think-button"]!.click();
  assert.equal(popup.children[2]!.className, "item on");
  assert.equal(popup.children[2]!.getAttribute("aria-checked"), "true");
  popup.children[2]!.click();
  assert.deepEqual(state.efforts, ["high", null]);
  assert.equal(elements["think-label"]!.textContent, "Thinking");
  assert.equal(filled(), 0);
  // While a reply is running the models are disabled.
  elements.composer!.listeners.get("submit")!({ preventDefault() {} });
  elements["model-button"]!.click();
  assert.equal(popup.children[1]!.disabled, true);
  elements["think-button"]!.click();
  assert.equal(popup.children[1]!.disabled, true);
});

test("Tools is an icon-only button with an accessible name", () => {
  const html = readFileSync("apps/ae-panel/src/ui/index.html", "utf8");
  assert.match(
    html,
    /id="tools-button"\s+class="pill icon-only"\s+type="button"\s+aria-label="Tools"\s+title="Tools"[^>]*>\s*<\/button>/
  );
  assert.match(html, /id="think-button"[^>]*aria-label="Thinking level"/);
});

test("without a chosen model the pill names the model Claude Code reports", async () => {
  const { module, state } = fakeRunner();
  const { elements } = setup();
  const { startChat } = await import("../../apps/ae-panel/src/ui/chat");
  startChat(() => module, "C:/ext", { host: fakeHost().host });
  assert.equal(elements["model-label"]!.textContent, "Default");
  state.emit({ type: "started", sessionId: "s1", model: "claude-opus-5-5[1m]" });
  assert.equal(elements["model-label"]!.textContent, "Opus");
  state.emit({ type: "started", sessionId: "s1", model: "some-new-model" });
  assert.equal(elements["model-label"]!.textContent, "some-new-model");
});

test("+ attaches a reference, the current frame and selected layers as context", async () => {
  const { module, state } = fakeRunner();
  const { elements } = setup();
  const { startChat } = await import("../../apps/ae-panel/src/ui/chat");
  const { host, calls } = fakeHost({
    comp: {
      id: 12,
      name: "Intro",
      currentFrame: 42,
      selectedLayers: [
        { id: 431, name: "Logo" },
        { id: 432, name: 'Title "A"' }
      ],
      selectedCount: 2
    }
  });
  startChat(() => module, "C:/ext", { host });
  const popup = elements.popup!;
  const plus = (index: number) => {
    elements["plus-button"]!.click();
    popup.children[index]!.click();
  };
  plus(0);
  plus(1);
  plus(2);
  await tick();
  assert.deepEqual(calls, ["panelContext:null", "panelContext:null"]);
  const chips = elements.attachments!;
  assert.equal(chips.hidden, false);
  assert.deepEqual(
    chips.children.map((chip) => chip.textContent),
    ["Reference · frame.png", "Frame 42", "2 layers"]
  );
  chips.children[1]!.children[1]!.click();
  assert.deepEqual(
    chips.children.map((chip) => chip.textContent),
    ["Reference · frame.png", "2 layers"]
  );
  elements.prompt!.value = "match this";
  elements.composer!.listeners.get("submit")!({ preventDefault() {} });
  assert.deepEqual(state.sent, [
    "match this\n\n" +
      "Reference image (Windows path for ae_compare_frames): C:\\Users\\me\\frame.png\n" +
      'Selected layers in comp "Intro" (id 12), in click order: "Logo" (id 431), "Title \\"A\\"" (id 432).'
  ]);
  assert.equal(chips.hidden, true);
  assert.equal(
    elements.thread!.children[0]!.textContent,
    "match thisReference · frame.png2 layers"
  );
});

test("+ explains when AE is busy or has no comp, and new conversation starts over", async () => {
  const { module, state } = fakeRunner();
  const { elements } = setup();
  const { startChat } = await import("../../apps/ae-panel/src/ui/chat");
  startChat(() => module, "C:/ext", { host: fakeHost(null).host });
  elements["plus-button"]!.click();
  elements.popup!.children[1]!.click();
  await tick();
  assert.equal(elements["chat-note"]!.hidden, false);
  assert.match(elements["chat-note"]!.textContent, /busy/);
  elements.prompt!.value = "hello";
  elements.composer!.listeners.get("submit")!({ preventDefault() {} });
  assert.equal(elements.start!.hidden, true);
  const stale = state.emit;
  elements["new-chat"]!.click();
  assert.equal(state.disposed, 1);
  assert.equal(state.configs.length, 2);
  assert.equal(elements.start!.hidden, false);
  assert.equal(elements.thread!.hidden, true);
  assert.equal(elements.thread!.children.length, 0);
  // Events from the old conversation no longer render.
  stale({ type: "assistant-text", text: "late" });
  assert.equal(elements.thread!.children.length, 0);
});

test("chat stays off with a clear note when the agent is not configured", async () => {
  const { elements } = setup();
  const { startChat } = await import("../../apps/ae-panel/src/ui/chat");
  startChat(
    () => {
      throw new Error("The panel agent is not configured. Reinstall the panel from WSL.");
    },
    "C:/ext",
    { host: fakeHost().host }
  );
  assert.equal(elements["chat-note"]!.hidden, false);
  assert.match(
    elements["chat-note"]!.textContent,
    /Chat is off: The panel agent is not configured/
  );
  assert.equal(elements.send!.disabled, true);
  assert.equal(elements.prompt!.disabled, true);
  assert.equal(elements["tools-button"]!.disabled, true);
});

test("a live status line says what the assistant is doing until the turn ends", async () => {
  const { module, state } = fakeRunner();
  const { elements, unload } = setup();
  const { startChat } = await import("../../apps/ae-panel/src/ui/chat");
  startChat(() => module, "C:/ext", { host: fakeHost().host });
  elements.prompt!.value = "pop the logo";
  elements.composer!.listeners.get("submit")!({ preventDefault() {} });
  const body = () => elements.thread!.children.at(-1)!.children[1]!;
  const status = () => body().children.find((node) => node.className === "status")?.textContent;
  assert.equal(status(), "Starting…");
  state.emit({ type: "activity", kind: "thinking", tool: null });
  assert.equal(status(), "Thinking…");
  state.emit({ type: "activity", kind: "tool", tool: "ae_apply_plan" });
  assert.equal(status(), "Writing the plan…");
  state.emit({ type: "tool-start", id: "a", name: "ae_apply_plan", intent: "Pop the logo" });
  assert.equal(status(), "Applying in After Effects…");
  state.emit({
    type: "tool-result",
    compId: null,
    createdLayerIds: [],
    changedLayerIds: [],
    undoSteps: 0,
    id: "a",
    name: "ae_apply_plan",
    isError: false,
    status: "ok",
    warnings: ['Check: layer "Logo" (3) is mostly off-screen'],
    images: []
  });
  // The status stays last, below the warning, while the model continues.
  assert.equal(body().children.at(-1)!.className, "status");
  assert.equal(status(), "Thinking…");
  state.emit({ type: "text-delta", text: "Done." });
  assert.equal(status(), undefined);
  state.busy = false;
  state.emit({ type: "turn-end", ok: true, error: null });
  assert.equal(status(), undefined);
  unload.forEach((listener) => listener());
});

test("a long conversation shows its size and a New chat link", async () => {
  const { module, state } = fakeRunner();
  const { elements, unload } = setup();
  const { startChat } = await import("../../apps/ae-panel/src/ui/chat");
  startChat(() => module, "C:/ext", { host: fakeHost().host });
  elements.prompt!.value = "hello";
  elements.composer!.listeners.get("submit")!({ preventDefault() {} });
  state.emit({ type: "usage", context: 12000 });
  assert.equal(elements["chat-size"]!.hidden, true);
  assert.equal(elements["long-note"]!.hidden, true);
  state.emit({ type: "usage", context: 45200 });
  assert.equal(elements["chat-size"]!.hidden, false);
  assert.equal(elements["chat-size"]!.textContent, "45k");
  assert.equal(elements["long-note"]!.hidden, false);
  state.busy = false;
  state.emit({ type: "turn-end", ok: true, error: null });
  const link = new (elements.prompt!.constructor as new (tag: string) => typeof elements.prompt)(
    "button"
  );
  link!.className = "link";
  elements["long-note"]!.listeners.get("click")!({ target: link });
  assert.equal(state.disposed, 1);
  assert.equal(elements["long-note"]!.hidden, true);
  unload.forEach((listener) => listener());
});

test("a stopped turn does not leave running chips spinning", async () => {
  const { module, state } = fakeRunner();
  const { elements, unload } = setup();
  const { startChat } = await import("../../apps/ae-panel/src/ui/chat");
  startChat(() => module, "C:/ext", { host: fakeHost().host });
  elements.prompt!.value = "go";
  elements.composer!.listeners.get("submit")!({ preventDefault() {} });
  state.emit({ type: "tool-start", id: "a", name: "ae_apply_plan", intent: "Slide in" });
  const chips = () => elements.thread!.children.at(-1)!.children[0]!;
  assert.equal(chips().children[0]!.className, "chip running");
  state.busy = false;
  state.emit({ type: "turn-end", ok: false, error: "Claude Code stopped before finishing." });
  assert.equal(chips().children[0]!.className, "chip failed");
  assert.equal(chips().children[0]!.textContent, "Applying · Slide in");
  unload.forEach((listener) => listener());
});

test("layer names that AE could not give are retried at the next turn end", async () => {
  const { module, state } = fakeRunner();
  const { elements, unload } = setup();
  const { startChat } = await import("../../apps/ae-panel/src/ui/chat");
  const { host } = fakeHost();
  let busy = true;
  host.layerNames = async (_compId, layerIds) =>
    busy ? null : Object.fromEntries(layerIds.map((id) => [id, "Layer " + id]));
  startChat(() => module, "C:/ext", { host });
  elements.prompt!.value = "go";
  elements.composer!.listeners.get("submit")!({ preventDefault() {} });
  state.emit({ type: "tool-start", id: "b", name: "ae_apply_plan", intent: "Add" });
  state.emit({
    type: "tool-result",
    compId: 12,
    createdLayerIds: [5],
    changedLayerIds: [],
    undoSteps: 1,
    id: "b",
    name: "ae_apply_plan",
    isError: false,
    status: "ok",
    warnings: [],
    images: []
  });
  const body = elements.thread!.children.at(-1)!.children[1]!;
  state.busy = false;
  state.emit({ type: "turn-end", ok: true, error: null });
  await tick();
  await tick();
  assert.equal(
    body.children.find((n) => n.className === "changed")!.textContent,
    "Changed: 1 layer"
  );
  busy = false;
  elements.prompt!.value = "again";
  elements.composer!.listeners.get("submit")!({ preventDefault() {} });
  state.busy = false;
  state.emit({ type: "turn-end", ok: true, error: null });
  await tick();
  await tick();
  assert.equal(
    body.children.find((n) => n.className === "changed")!.textContent,
    "Changed: Layer 5 (new)"
  );
  unload.forEach((listener) => listener());
});
