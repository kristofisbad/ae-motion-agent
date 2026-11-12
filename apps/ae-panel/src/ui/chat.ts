// Panel chat (Stage 10c): renders the agent runner's events in the approved
// design (ae-motion-contracts panel.md). Model and AE text is set only through textContent;
// markup comes only from the constant icons in ./icons. Images are PNG data
// from ae_render_frame and ae_compare_frames.
import type * as RunnerModule from "../agent/runner";
import type { AgentEvent } from "../agent/runner";
import { JESTER, icon, type IconName } from "./icons";

export interface CompEntry {
  id: number;
  name: string;
  width: number;
  height: number;
  frameRate: number;
  durationFrames: number;
  layerCount: number;
  active: boolean;
}
export interface PanelContext {
  comp: {
    id: number;
    name: string;
    currentFrame: number;
    selectedLayers: { id: number; name: string }[];
    selectedCount: number;
  } | null;
}
export interface ChatHost {
  // Read-only host calls; null while a bridge request is in flight or AE is unavailable.
  listComps(): Promise<CompEntry[] | null>;
  panelContext(compId: number | null): Promise<PanelContext | null>;
  // CEP file dialog; null when cancelled or unavailable.
  pickImage(): string | null;
  // Layer names by ID for the "Changed:" line; null while AE is busy.
  layerNames(compId: number, layerIds: number[]): Promise<Record<number, string> | null>;
  // Opens the comp and selects exactly these layers; false when AE is busy.
  selectLayers(compId: number, layerIds: number[]): Promise<boolean>;
  // Saves a pasted or dropped image to a temp file; its Windows path, or null.
  saveImage(bytes: Uint8Array, extension: "png" | "jpg"): string | null;
}
export interface ChatOptions {
  host: ChatHost;
  storage?: Pick<Storage, "getItem" | "setItem"> | undefined;
  // Intro timing: minimum loader time and the fallback when AE never answers.
  introMs?: number;
  introMaxMs?: number;
}
export interface Chat {
  // Connection result from the bridge status line ("ok", "error" or "idle").
  connection(kind: string): void;
}

const TOOL_LABELS: Record<string, string> = {
  ae_status: "Checked AE",
  ae_capabilities: "Read capabilities",
  ae_list_comps: "Listed comps",
  ae_inspect_comp: "Inspected the comp",
  ae_explain_comp: "Read the comp",
  ae_inspect_layers: "Inspected layers",
  ae_list_fonts: "Looked up fonts",
  ae_list_effects: "Looked up effects",
  ae_describe_effect: "Read an effect",
  ae_build_scene: "Built a scene",
  ae_render_frame: "Rendered frames",
  ae_compare_frames: "Compared with the reference",
  ae_undo_last: "Looked up undo"
};
// Live status while a tool call is written and while it runs.
const RUNNING_LABELS: Record<string, [string, string]> = {
  ae_status: ["Checking AE", "Checking AE"],
  ae_capabilities: ["Reading capabilities", "Reading capabilities"],
  ae_list_comps: ["Listing comps", "Listing comps"],
  ae_inspect_comp: ["Inspecting the comp", "Inspecting the comp"],
  ae_explain_comp: ["Reading the comp", "Reading the comp"],
  ae_inspect_layers: ["Inspecting layers", "Inspecting layers"],
  ae_list_fonts: ["Looking up fonts", "Looking up fonts"],
  ae_list_effects: ["Looking up effects", "Looking up effects"],
  ae_describe_effect: ["Reading an effect", "Reading an effect"],
  ae_apply_plan: ["Writing the plan", "Applying in After Effects"],
  ae_build_scene: ["Writing the scene", "Building in After Effects"],
  ae_render_frame: ["Choosing frames", "Rendering frames"],
  ae_compare_frames: ["Preparing the comparison", "Comparing with the reference"],
  ae_undo_last: ["Looking up undo", "Looking up undo"]
};
const TOOLS: [IconName, string, string][] = [
  ["animate", "Animate in", "Animate in "],
  ["effect", "Add an effect", "Add an effect to "],
  ["scene", "Build a scene", "Build a scene: "],
  ["image", "Recreate an image", "Recreate the attached reference image in "],
  ["render", "Render a frame", "Render frame "]
];
// [id, name, hint]; Fable needs usage credits on a Claude subscription.
const MODELS: [string, string, string][] = [
  ["claude-haiku-5-5", "Haiku 5.5", "Fastest · small edits"],
  ["claude-sonnet-5-5", "Sonnet 5.5", "Everyday work"],
  ["claude-opus-5-5", "Opus 5.5", "Scenes, recreations"],
  ["claude-fable-5-1", "Fable 5.1", "Needs usage credits"]
];
// From this conversation size on, every message costs noticeably more.
const LONG_CHAT_TOKENS = 40000;
const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
const EFFORTS: [string, string][] = [
  ["low", "Low"],
  ["medium", "Medium"],
  ["high", "High"],
  ["xhigh", "Extra high"],
  ["max", "Max"]
];
const MODEL_KEY = "ae-motion-agent.model";
const EFFORT_KEY = "ae-motion-agent.effort";
const MIN_INTRO_MS = 1600;
const MAX_INTRO_MS = 6000;

type Attachment = { key: string; label: string; context: string; thumb?: string | undefined };
type Item = HTMLElement;

function byId(id: string): Item | null {
  return document.querySelector<HTMLElement>("#" + id);
}
function make(tag: string, className = "", text = ""): Item {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}
function withIcon(node: Item, name: IconName): Item {
  node.insertAdjacentHTML("afterbegin", icon(name));
  return node;
}
// Superellipse |x|^n + |y|^n = 1 at fixed points, so SMIL can morph between shapes.
function superellipse(n: number): string {
  const points: string[] = [];
  for (let i = 0; i < 96; i++) {
    const t = (i / 96) * 2 * Math.PI,
      c = Math.cos(t),
      s = Math.sin(t);
    const x = 50 + 50 * Math.sign(c) * Math.abs(c) ** (2 / n),
      y = 50 + 50 * Math.sign(s) * Math.abs(s) ** (2 / n);
    points.push(x.toFixed(2) + " " + y.toFixed(2));
  }
  return "M" + points.join(" L") + " Z";
}
export function logoTile(): string {
  const squircle = superellipse(5),
    circle = superellipse(2);
  return (
    '<svg viewBox="0 0 100 100" aria-hidden="true"><defs><linearGradient id="tile-gradient" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0" stop-color="#1c3a9c"/><stop offset="1" stop-color="#b3283a"/></linearGradient></defs>' +
    '<path fill="url(#tile-gradient)" d="' +
    squircle +
    '"><animate attributeName="d" dur="4s" repeatCount="indefinite" calcMode="spline" keyTimes="0;0.5;1" ' +
    'keySplines="0.45 0 0.55 1;0.45 0 0.55 1" values="' +
    squircle +
    ";" +
    circle +
    ";" +
    squircle +
    '"/></path><g transform="translate(22 22) scale(0.875)" fill="#fff">' +
    JESTER +
    "</g></svg>"
  );
}
function compDetails(comp: CompEntry): string {
  const seconds = comp.durationFrames / comp.frameRate;
  return (
    comp.width +
    "×" +
    comp.height +
    " · " +
    Math.round(comp.frameRate * 100) / 100 +
    " fps · " +
    Math.round(seconds * 10) / 10 +
    " s · " +
    comp.layerCount +
    (comp.layerCount === 1 ? " layer" : " layers")
  );
}

export function startChat(
  requireNode: (name: string) => unknown,
  extensionPath: string,
  options: ChatOptions
): Chat {
  const ids = [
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
    "stop",
    "send"
  ] as const;
  const el = {} as Record<(typeof ids)[number], Item>;
  for (const id of ids) {
    const found = byId(id);
    if (!found) return { connection() {} };
    el[id] = found;
  }
  const input = el.prompt as HTMLTextAreaElement;
  const { host } = options;
  const introStart = Date.now();
  let introDone = false;
  let connected = false;

  withIcon(el["comp-button"], "comp").insertAdjacentHTML("beforeend", icon("caret"));
  withIcon(el["new-chat"], "newChat");
  withIcon(el["plus-button"], "plus");
  withIcon(el["tools-button"], "tools");
  withIcon(el["model-button"], "model");
  withIcon(el.send, "send");
  el.tile.insertAdjacentHTML("afterbegin", logoTile());

  // ---- Intro: loader for at least MIN_INTRO_MS and until the first connection result.
  function reveal(): void {
    if (introDone) return;
    introDone = true;
    document.body.classList.remove("loading");
    document.body.classList.add("ready");
  }
  function maybeReveal(): void {
    if (introDone || !connected) return;
    const wait = (options.introMs ?? MIN_INTRO_MS) - (Date.now() - introStart);
    if (wait <= 0) reveal();
    else setTimeout(reveal, wait);
  }
  setTimeout(reveal, options.introMaxMs ?? MAX_INTRO_MS);

  // ---- Comps: the pill, the start screen and the request's comp context.
  let comps: CompEntry[] = [];
  let targetId: number | null = null;
  function target(): CompEntry | null {
    return comps.find((comp) => (targetId === null ? comp.active : comp.id === targetId)) ?? null;
  }
  function showComp(): void {
    const comp = target();
    el["comp-label"].textContent = comp?.name ?? "Active comp";
    el.headline.textContent = comp ? "What should move in " + comp.name + "?" : "What should move?";
    el.details.textContent = comp ? compDetails(comp) : "Open a comp in After Effects.";
  }
  async function refreshComps(): Promise<void> {
    const list = await host.listComps();
    if (list === null) return;
    comps = list;
    if (targetId !== null && !comps.some((comp) => comp.id === targetId)) targetId = null;
    showComp();
  }

  // ---- Menus: one open at a time; Escape and outside clicks close it.
  let open: { button: Item; panel: Item } | null = null;
  function closeMenu(): void {
    if (!open) return;
    open.panel.hidden = true;
    open.button.setAttribute("aria-expanded", "false");
    open.button.classList.remove("strong");
    open = null;
  }
  function item(iconName: IconName | null, label: string, hint = ""): Item {
    const button = make("button", "item") as HTMLButtonElement;
    button.type = "button";
    button.setAttribute("role", "menuitem");
    if (iconName) withIcon(button, iconName);
    button.appendChild(make("span", "label", label));
    if (hint) button.appendChild(make("span", "hint", hint));
    return button;
  }
  function openMenu(button: Item, panel: Item, fill: (panel: Item) => void, strong = true): void {
    const same = open?.button === button;
    closeMenu();
    if (same) return;
    panel.replaceChildren();
    fill(panel);
    panel.hidden = false;
    button.setAttribute("aria-expanded", "true");
    if (strong) button.classList.add("strong");
    open = { button, panel };
  }
  function choose(panel: Item, node: Item, action: () => void): void {
    node.addEventListener("click", (event) => {
      event.stopPropagation();
      closeMenu();
      action();
    });
    panel.appendChild(node);
  }
  document.addEventListener("click", (event) => {
    if (!open) return;
    const target = event.target as Node | null;
    if (target && (open.panel.contains(target) || open.button.contains(target))) return;
    closeMenu();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && open) {
      const button = open.button;
      closeMenu();
      button.focus();
    }
  });

  el["comp-button"].addEventListener("click", () => {
    openMenu(
      el["comp-button"],
      el["comp-menu"],
      (panel) => {
        const active = comps.find((comp) => comp.active);
        const auto = item(null, "Active comp", active?.name ?? "none");
        if (targetId === null) auto.classList.add("on");
        choose(panel, auto, () => {
          targetId = null;
          showComp();
        });
        for (const comp of comps) {
          const node = item(null, comp.name, comp.width + "×" + comp.height);
          if (comp.id === targetId) node.classList.add("on");
          choose(panel, node, () => {
            targetId = comp.id;
            showComp();
          });
        }
        void refreshComps();
      },
      false
    );
  });
  el["new-chat"].addEventListener("click", (event) => {
    event.stopPropagation();
    closeMenu();
    newConversation();
  });
  el["long-note"].addEventListener("click", (event) => {
    if ((event.target as Item | null)?.classList?.contains("link")) newConversation();
  });
  el["tools-button"].addEventListener("click", () =>
    openMenu(el["tools-button"], el.popup, (panel) => {
      for (const [name, label, phrase] of TOOLS)
        choose(panel, item(name, label), () => {
          input.value = phrase + input.value.trimStart();
          input.focus();
          input.setSelectionRange?.(phrase.length, phrase.length);
        });
    })
  );
  el["model-button"].addEventListener("click", () =>
    openMenu(el["model-button"], el.popup, (panel) => {
      panel.appendChild(make("p", "section", "Claude subscription"));
      for (const [id, label, hint] of MODELS) {
        const node = item("model", label, hint);
        if (agent?.model === id) node.classList.add("on");
        if (id === "claude-fable-5-1") node.classList.add("dim");
        (node as HTMLButtonElement).disabled = !agent || agent.busy;
        choose(panel, node, () => setModel(id));
      }
      panel.appendChild(make("p", "section", "Thinking"));
      const efforts = make("div", "segmented");
      for (const [id, label] of EFFORTS) {
        const node = make("button", agent?.effort === id ? "on" : "", label) as HTMLButtonElement;
        node.type = "button";
        node.setAttribute("role", "menuitemradio");
        node.setAttribute("aria-checked", String(agent?.effort === id));
        node.disabled = !agent || agent.busy;
        node.addEventListener("click", (event) => {
          event.stopPropagation();
          closeMenu();
          setEffort(agent?.effort === id ? null : id);
        });
        efforts.appendChild(node);
      }
      panel.appendChild(efforts);
      panel.appendChild(make("p", "section", "Other"));
      const key = item(null, "API key", "coming later") as HTMLButtonElement;
      key.disabled = true;
      panel.appendChild(key);
    })
  );
  el["plus-button"].addEventListener("click", () =>
    openMenu(el["plus-button"], el.popup, (panel) => {
      choose(panel, item("image", "Reference image"), attachReference);
      choose(panel, item("render", "Current frame"), () => void attachContext("frame"));
      choose(panel, item("layers", "Selected layers"), () => void attachContext("layers"));
    })
  );

  // ---- Attachments: chips in the composer, context lines in the request text.
  let attachments: Attachment[] = [];
  function showAttachments(): void {
    el.attachments.replaceChildren();
    for (const attachment of attachments) {
      const chip = make("span", "chip");
      if (attachment.thumb) {
        const thumb = document.createElement("img");
        thumb.alt = "";
        thumb.src = attachment.thumb;
        chip.appendChild(thumb);
      }
      chip.appendChild(make("span", "text", attachment.label));
      const remove = withIcon(make("button"), "close") as HTMLButtonElement;
      remove.type = "button";
      remove.setAttribute("aria-label", "Remove " + attachment.label);
      remove.addEventListener("click", () => {
        attachments = attachments.filter((other) => other !== attachment);
        showAttachments();
      });
      chip.appendChild(remove);
      el.attachments.appendChild(chip);
    }
    el.attachments.hidden = attachments.length === 0;
  }
  function attach(attachment: Attachment): void {
    attachments = attachments.filter((other) => other.key !== attachment.key).concat(attachment);
    showAttachments();
    input.focus();
  }
  function attachReference(): void {
    const path = host.pickImage();
    if (path === null) return;
    attach({
      key: "reference",
      label: "Reference · " + path.replace(/^.*[\\/]/, ""),
      context: "Reference image (Windows path for ae_compare_frames): " + path
    });
  }
  // Pasted or dropped images become the reference, saved to a temp file whose
  // Windows path ae_compare_frames can read.
  function attachImage(file: File | null): void {
    if (!file) return;
    const extension = file.type === "image/png" ? "png" : file.type === "image/jpeg" ? "jpg" : null;
    if (extension === null) return flash("Paste or drop a PNG or JPEG image.");
    if (file.size > MAX_IMAGE_BYTES) return flash("That image is larger than 50 MB.");
    void file.arrayBuffer().then((buffer) => {
      const path = host.saveImage(new Uint8Array(buffer), extension);
      if (path === null) return flash("Could not save the image.");
      const reader = new FileReader();
      reader.onload = () =>
        attach({
          key: "reference",
          label: file.name && file.name !== "image." + extension ? file.name : "Pasted image",
          context: "Reference image (Windows path for ae_compare_frames): " + path,
          thumb: typeof reader.result === "string" ? reader.result : undefined
        });
      reader.readAsDataURL(file);
    });
  }
  input.addEventListener("paste", (event) => {
    const list = (event as ClipboardEvent).clipboardData?.items;
    const items: DataTransferItem[] = [];
    for (let i = 0; list && i < list.length; i++) items.push(list[i]!);
    const image = items.find((entry) => entry.kind === "file" && entry.type.startsWith("image/"));
    if (!image) return;
    event.preventDefault();
    attachImage(image.getAsFile());
  });
  el.composer.addEventListener("dragover", (event) => {
    event.preventDefault();
    el.composer.classList.add("drop");
  });
  el.composer.addEventListener("dragleave", () => el.composer.classList.remove("drop"));
  el.composer.addEventListener("drop", (event) => {
    event.preventDefault();
    el.composer.classList.remove("drop");
    attachImage((event as DragEvent).dataTransfer?.files?.[0] ?? null);
  });
  function flash(text: string): void {
    el["chat-note"].textContent = text;
    el["chat-note"].hidden = false;
    setTimeout(() => {
      if (el["chat-note"].textContent === text && !chatOff) el["chat-note"].hidden = true;
    }, 4000);
  }
  async function attachContext(kind: "frame" | "layers"): Promise<void> {
    const context = await host.panelContext(targetId);
    if (context === null) return flash("After Effects is busy; try again in a moment.");
    const comp = context.comp;
    if (comp === null) return flash("Open a comp in After Effects first.");
    const where = 'comp "' + comp.name + '" (id ' + comp.id + ")";
    if (kind === "frame")
      return attach({
        key: "frame",
        label: "Frame " + comp.currentFrame,
        context: "Current frame: " + comp.currentFrame + " in " + where + "."
      });
    if (comp.selectedLayers.length === 0) return flash("Select layers in the timeline first.");
    const names = comp.selectedLayers.map((layer) => layer.name);
    attach({
      key: "layers",
      label: comp.selectedCount === 1 ? names[0]! : comp.selectedCount + " layers",
      context:
        "Selected layers in " +
        where +
        ", in click order: " +
        comp.selectedLayers
          .map((layer) => JSON.stringify(layer.name) + " (id " + layer.id + ")")
          .join(", ") +
        (comp.selectedCount > comp.selectedLayers.length
          ? " and " + (comp.selectedCount - comp.selectedLayers.length) + " more."
          : ".")
    });
  }

  // ---- Conversation rendering.
  let turn: { body: Item; chips: Item; undo: number } | null = null;
  // "Changed:" lines waiting for layer names, filled in when AE is idle.
  let changes: { node: Item; compId: number; created: number[]; changed: number[] }[] = [];
  let contextTokens = 0;
  let live: Item | null = null;
  const pending = new Map<string, Item>();
  function scroll(): void {
    el.thread.scrollTop = el.thread.scrollHeight;
  }
  function showThread(): void {
    el.start.hidden = true;
    el.thread.hidden = false;
    (el.tile.firstElementChild as SVGSVGElement | null)?.pauseAnimations?.();
  }
  function chip(state: string, text: string, iconName: IconName | null = null): Item {
    const node = make("span", "chip " + state);
    if (iconName) withIcon(node, iconName);
    node.appendChild(make("span", "text", text));
    return node;
  }
  function setChip(node: Item, state: string, text: string): void {
    node.className = "chip " + state;
    node.replaceChildren();
    if (state === "done") withIcon(node, "check");
    if (state === "failed") withIcon(node, "warning");
    node.appendChild(make("span", "text", text));
  }
  function currentTurn(): { body: Item; chips: Item; undo: number } {
    if (turn) return turn;
    const li = make("li", "ai");
    const chips = make("div", "chips");
    const body = make("div", "ai-body");
    li.appendChild(chips);
    li.appendChild(body);
    el.thread.appendChild(li);
    turn = { body, chips, undo: 0 };
    return turn;
  }
  function line(className: string, text: string): Item {
    const node = make("p", className, text);
    currentTurn().body.appendChild(node);
    scroll();
    return node;
  }
  // One status line at the end of the turn with the elapsed time, so a long
  // think or a large plan never looks like a crash.
  let status: { node: Item; text: string; since: number } | null = null;
  let ticker: ReturnType<typeof setInterval> | null = null;
  function paintStatus(): void {
    if (!status) return;
    const seconds = Math.floor((Date.now() - status.since) / 1000);
    status.node.textContent = status.text + "…" + (seconds >= 3 ? " " + seconds + " s" : "");
  }
  function showStatus(text: string): void {
    const body = currentTurn().body;
    if (!status) {
      status = { node: make("p", "status"), text, since: Date.now() };
      status.node.setAttribute("role", "status");
    } else if (status.text !== text) {
      status.text = text;
      status.since = Date.now();
    }
    body.appendChild(status.node);
    paintStatus();
    if (ticker === null) {
      ticker = setInterval(paintStatus, 1000);
      // DOM-stub tests run in Node; never keep the process alive.
      (ticker as unknown as { unref?: () => void }).unref?.();
    }
    scroll();
  }
  function hideStatus(): void {
    status?.node.remove();
    status = null;
    if (ticker !== null) clearInterval(ticker);
    ticker = null;
  }
  function endTurn(): void {
    hideStatus();
    if (turn && turn.undo > 0)
      withIcon(
        line("undo", turn.undo === 1 ? "Ctrl+Z to undo" : "Ctrl+Z ×" + turn.undo + " to undo"),
        "undo"
      );
    turn = null;
    live = null;
  }
  function showSize(): void {
    const long = contextTokens >= LONG_CHAT_TOKENS;
    el["chat-size"].textContent = Math.round(contextTokens / 1000) + "k";
    el["chat-size"].title = "Conversation size: every message re-sends it";
    el["chat-size"].hidden = !long;
    el["long-note"].hidden = !long;
  }
  // Names as links that select the layer in AE; a count when names are unknown.
  async function nameChanges(): Promise<void> {
    const pending = changes;
    changes = [];
    for (const entry of pending) {
      const all = [...entry.created, ...entry.changed.filter((id) => !entry.created.includes(id))];
      const names = await host.layerNames(entry.compId, all);
      const live = all.filter((id) => names?.[id] !== undefined);
      if (names === null) {
        // AE is busy: keep the entry for the next turn end.
        changes.push(entry);
        continue;
      }
      if (live.length === 0) continue;
      entry.node.replaceChildren();
      entry.node.appendChild(make("span", "", "Changed: "));
      live.slice(0, 5).forEach((id, index) => {
        if (index > 0) entry.node.appendChild(make("span", "", ", "));
        const link = make("button", "link", names[id]!) as HTMLButtonElement;
        link.type = "button";
        link.title = "Select in After Effects";
        link.addEventListener("click", () => {
          void host.selectLayers(entry.compId, [id]).then((ok) => {
            if (!ok) flash("After Effects is busy; try again in a moment.");
          });
        });
        entry.node.appendChild(link);
        if (entry.created.includes(id)) entry.node.appendChild(make("span", "", " (new)"));
      });
      if (live.length > 5)
        entry.node.appendChild(make("span", "", " +" + (live.length - 5) + " more"));
    }
  }
  let generation = 0;
  function onEvent(event: AgentEvent): void {
    if (event.type === "usage") {
      contextTokens = event.context;
      showSize();
    } else if (event.type === "activity") {
      if (event.kind === "thinking") showStatus("Thinking");
      else if (event.kind === "writing") hideStatus();
      else showStatus(RUNNING_LABELS[event.tool ?? ""]?.[0] ?? "Preparing a step");
    } else if (event.type === "text-delta") {
      hideStatus();
      live ??= line("reply", "");
      live.textContent += event.text;
      scroll();
    } else if (event.type === "assistant-text") {
      if (live) live.textContent = event.text;
      else line("reply", event.text);
      live = null;
    } else if (event.type === "tool-start") {
      live = null;
      const label =
        event.name === "ae_apply_plan"
          ? "Applying · " + (event.intent ?? "plan")
          : (TOOL_LABELS[event.name] ?? event.name);
      const node = chip("running", label);
      currentTurn().chips.appendChild(node);
      pending.set(event.id, node);
      showStatus(RUNNING_LABELS[event.name]?.[1] ?? "Working");
    } else if (event.type === "tool-result") {
      const node = pending.get(event.id) ?? chip("", "");
      if (!node.parentNode) currentTurn().chips.appendChild(node);
      pending.delete(event.id);
      const text = node.textContent ?? "";
      if (event.name === "ae_apply_plan") {
        const failed = event.isError || (event.status !== null && event.status !== "ok");
        const intent = text.replace(/^Applying · /, "");
        setChip(
          node,
          failed ? "failed" : "done",
          (failed ? "Not applied (" + (event.status ?? "error") + ") · " : "Applied · ") + intent
        );
        for (const warning of event.warnings)
          if (warning.startsWith("Check:")) line("warn", warning.replace(/^Check: /, ""));
      } else setChip(node, event.isError ? "failed" : "done", text);
      currentTurn().undo += event.undoSteps;
      const count = new Set([...event.createdLayerIds, ...event.changedLayerIds]).size;
      if (event.compId !== null && count > 0)
        changes.push({
          node: line("changed", "Changed: " + count + (count === 1 ? " layer" : " layers")),
          compId: event.compId,
          created: event.createdLayerIds,
          changed: event.changedLayerIds
        });
      showStatus("Thinking");
      for (const data of event.images) {
        const image = document.createElement("img");
        image.alt = "Rendered frame";
        image.src = "data:image/png;base64," + data;
        currentTurn().body.appendChild(image);
      }
      scroll();
    } else if (event.type === "turn-end") {
      if (!event.ok) line("error", event.error ?? "The assistant stopped.");
      // Steps that never got a result (Stop, crash) must not spin forever.
      for (const node of pending.values()) setChip(node, "failed", node.textContent ?? "");
      pending.clear();
      endTurn();
      setBusy(false);
      void refreshComps().then(nameChanges);
    } else if (event.type === "exit" && event.code !== 0 && event.code !== null && event.detail)
      line("error", "Claude Code exited: " + event.detail.slice(-300));
  }

  // ---- Agent lifecycle.
  let runner: typeof RunnerModule | null = null;
  let agent: RunnerModule.Agent | null = null;
  let chatOff = false;
  let reported: string | null = null;
  function stored(key: string, allowed: [string, ...string[]][]): string | null {
    try {
      const value = options.storage?.getItem(key) ?? null;
      return allowed.some(([id]) => id === value) ? value : null;
    } catch {
      return null;
    }
  }
  function remember(key: string, value: string | null): void {
    try {
      options.storage?.setItem(key, value ?? "");
    } catch {
      // Not remembered for the next panel session.
    }
  }
  // The chosen model, else the one Claude Code reported for the session.
  function showModel(): void {
    const model = agent?.model ?? reported;
    const name =
      MODELS.find(([id]) => model !== null && model.startsWith(id))?.[1] ?? model ?? "Default";
    const effort = EFFORTS.find(([id]) => id === agent?.effort)?.[1];
    el["model-label"].textContent = effort ? name + " · " + effort : name;
  }
  function createAgent(): void {
    const mine = ++generation;
    const config = runner!.readAgentConfig(extensionPath);
    const model = stored(MODEL_KEY, MODELS),
      effort = stored(EFFORT_KEY, EFFORTS);
    agent = runner!.createAgent(
      { ...config, ...(model === null ? {} : { model }), ...(effort === null ? {} : { effort }) },
      (event) => {
        if (mine !== generation) return;
        if (event.type === "started") {
          reported = event.model;
          showModel();
        } else onEvent(event);
      }
    );
    showModel();
  }
  function setModel(model: string): void {
    try {
      agent?.setModel(model);
      remember(MODEL_KEY, model);
    } catch (error) {
      flash(error instanceof Error ? error.message : "Could not change the model.");
    }
    showModel();
  }
  function setEffort(effort: string | null): void {
    try {
      agent?.setEffort(effort);
      remember(EFFORT_KEY, effort);
    } catch (error) {
      flash(error instanceof Error ? error.message : "Could not change thinking.");
    }
    showModel();
  }
  function setBusy(busy: boolean): void {
    el.send.hidden = busy;
    el.stop.hidden = !busy;
    input.disabled = busy;
    if (!busy) input.focus();
  }
  function newConversation(): void {
    if (chatOff) return;
    agent?.dispose();
    createAgent();
    pending.clear();
    hideStatus();
    changes = [];
    contextTokens = 0;
    showSize();
    turn = null;
    live = null;
    el.thread.replaceChildren();
    el.thread.hidden = true;
    el.start.hidden = false;
    (el.tile.firstElementChild as SVGSVGElement | null)?.unpauseAnimations?.();
    attachments = [];
    showAttachments();
    setBusy(false);
    void refreshComps();
  }
  function submit(): void {
    const text = input.value.trim();
    if (!text || !agent || agent.busy) return;
    closeMenu();
    const comp = target();
    const context: string[] = [];
    if (targetId !== null && comp)
      context.push('Target comp: "' + comp.name + '" (id ' + comp.id + ").");
    for (const attachment of attachments) context.push(attachment.context);
    showThread();
    endTurn();
    const bubble = make("li", "me", text);
    if (attachments.length > 0) {
      const chips = make("div", "chips");
      for (const attachment of attachments) chips.appendChild(chip("", attachment.label));
      bubble.appendChild(chips);
    }
    el.thread.appendChild(bubble);
    scroll();
    input.value = "";
    attachments = [];
    showAttachments();
    setBusy(true);
    showStatus("Starting");
    try {
      agent.send(context.length > 0 ? text + "\n\n" + context.join("\n") : text);
    } catch (error) {
      line("error", error instanceof Error ? error.message : "Could not send the message.");
      endTurn();
      setBusy(false);
    }
  }
  el.composer.addEventListener("submit", (event) => {
    event.preventDefault();
    submit();
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  });
  el.stop.addEventListener("click", () => {
    agent?.cancel();
    line("undo", "Stopped. A plan already sent to After Effects still completes there.");
  });
  window.addEventListener("beforeunload", () => agent?.dispose());

  showComp();
  try {
    runner = requireNode(extensionPath + "/agent/runner.cjs") as typeof RunnerModule;
    createAgent();
  } catch (error) {
    chatOff = true;
    el["chat-note"].textContent =
      "Chat is off: " + (error instanceof Error ? error.message : "the agent could not start.");
    el["chat-note"].hidden = false;
    for (const id of ["send", "plus-button", "tools-button", "model-button"] as const)
      (el[id] as HTMLButtonElement).disabled = true;
    input.disabled = true;
  }
  return {
    connection(kind) {
      if (kind !== "ok" && kind !== "error") return;
      connected = true;
      maybeReveal();
      void refreshComps();
    }
  };
}
