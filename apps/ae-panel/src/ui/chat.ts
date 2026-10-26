// Panel chat (Stage 6): renders the agent runner's events. All text is set
// through textContent; images are PNG data from ae_render_frame and
// ae_compare_frames only.
import type * as RunnerModule from "../agent/runner";
import type { AgentEvent } from "../agent/runner";

type Element = HTMLElement & { appendChild: (node: Node) => Node };
function element(selector: string): Element | null {
  const found = document.querySelector<HTMLElement>(selector);
  return found && typeof (found as Element).appendChild === "function" ? (found as Element) : null;
}
const TOOL_LABELS: Record<string, string> = {
  ae_status: "Checked the AE connection",
  ae_capabilities: "Read the plan capabilities",
  ae_list_comps: "Listed comps",
  ae_inspect_comp: "Inspected the comp",
  ae_explain_comp: "Read how the comp is built",
  ae_inspect_layers: "Inspected layers",
  ae_list_fonts: "Looked up fonts",
  ae_list_effects: "Looked up effects",
  ae_describe_effect: "Read an effect's parameters",
  ae_render_frame: "Rendered frames",
  ae_compare_frames: "Compared with the reference",
  ae_undo_last: "Looked up the undo step"
};
export function startChat(requireNode: (name: string) => unknown, extensionPath: string): void {
  const list = element("#messages"),
    form = element("#composer") as (Element & HTMLFormElement) | null,
    input = element("#prompt") as (Element & HTMLTextAreaElement) | null,
    send = element("#send") as (Element & HTMLButtonElement) | null,
    stop = element("#stop") as (Element & HTMLButtonElement) | null,
    note = element("#chat-note");
  if (!list || !form || !input || !send || !stop || !note) return;
  let agent: RunnerModule.Agent;
  let live: HTMLElement | null = null;
  const cards = new Map<string, HTMLElement>();
  function item(kind: string, text = ""): HTMLElement {
    const node = document.createElement("li");
    node.className = "msg " + kind;
    node.textContent = text;
    list!.appendChild(node);
    list!.scrollTop = list!.scrollHeight;
    return node;
  }
  function setBusy(busy: boolean): void {
    send!.disabled = busy;
    input!.disabled = busy;
    stop!.hidden = !busy;
    if (!busy) input!.focus();
  }
  function warningList(card: HTMLElement, warnings: string[]): void {
    const shown = warnings.filter((text) => text.startsWith("Check:") || /Ctrl\+Z/.test(text));
    if (shown.length === 0) return;
    const ul = document.createElement("ul");
    for (const text of shown) {
      const li = document.createElement("li");
      li.textContent = text.replace(/^Check: /, "");
      li.className = text.startsWith("Check:") ? "warn" : "hint";
      ul.appendChild(li);
    }
    card.appendChild(ul);
  }
  function onEvent(event: AgentEvent): void {
    if (event.type === "text-delta") {
      live ??= item("assistant");
      live.textContent += event.text;
      list!.scrollTop = list!.scrollHeight;
    } else if (event.type === "assistant-text") {
      if (live) live.textContent = event.text;
      else item("assistant", event.text);
      live = null;
    } else if (event.type === "tool-start") {
      live = null;
      const card =
        event.name === "ae_apply_plan"
          ? item("plan", "Applying: " + (event.intent ?? "plan"))
          : item("tool", (TOOL_LABELS[event.name] ?? event.name) + "…");
      cards.set(event.id, card);
    } else if (event.type === "tool-result") {
      const card = cards.get(event.id) ?? item("tool");
      cards.delete(event.id);
      if (event.name === "ae_apply_plan") {
        const failed = event.isError || (event.status !== null && event.status !== "ok");
        card.classList.add(failed ? "failed" : "applied");
        card.textContent =
          (failed ? "Not applied (" + (event.status ?? "error") + "): " : "Applied: ") +
          card.textContent!.replace(/^Applying: /, "");
        warningList(card, event.warnings);
      } else card.textContent = card.textContent!.replace(/…$/, "");
      for (const data of event.images) {
        const image = document.createElement("img");
        image.alt = "Rendered frame";
        image.src = "data:image/png;base64," + data;
        card.appendChild(image);
      }
      list!.scrollTop = list!.scrollHeight;
    } else if (event.type === "turn-end") {
      live = null;
      if (!event.ok) item("error", event.error ?? "The assistant stopped.");
      setBusy(false);
    } else if (event.type === "exit" && event.code !== 0 && event.code !== null && event.detail)
      item("error", "Claude Code exited: " + event.detail.slice(-300));
  }
  try {
    const runner = requireNode(extensionPath + "/agent/runner.cjs") as typeof RunnerModule;
    agent = runner.createAgent(runner.readAgentConfig(extensionPath), onEvent);
  } catch (error) {
    note.textContent =
      "Chat is off: " + (error instanceof Error ? error.message : "the agent could not start.");
    note.hidden = false;
    send.disabled = true;
    input.disabled = true;
    return;
  }
  function submit(): void {
    const text = input!.value.trim();
    if (!text || agent.busy) return;
    item("user", text);
    input!.value = "";
    setBusy(true);
    try {
      agent.send(text);
    } catch (error) {
      item("error", error instanceof Error ? error.message : "Could not send the message.");
      setBusy(false);
    }
  }
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    submit();
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  });
  stop.addEventListener("click", () => {
    agent.cancel();
    item("note", "Stopped. A plan already sent to After Effects still completes there.");
  });
  window.addEventListener("beforeunload", () => agent.dispose());
}
