// Stage 16 Actions screen (owner-approved mock-ups 2026-12-08): the list of
// packs and scripts, the on/off toggle, Review and Remove, Add action… and
// the approval sheet. All text is set through textContent.
import type { ActionEntry, ActionReview } from "../bridge/actions";

export interface ActionsApi {
  list(): ActionEntry[];
  review(id: string, script: string | null): ActionReview;
  // CEP file dialog for a .jsx or .jsxbin; null when cancelled.
  pick(): ActionReview | null;
  allow(id: string, fingerprint: string): void;
  setEnabled(id: string, enabled: boolean): void;
  forget(id: string): void;
}

const CHIPS: Record<ActionEntry["status"], [string, string]> = {
  approved: ["ok", "Allowed"],
  disabled: ["", "Off"],
  changed: ["warn", "Changed"],
  notApproved: ["", "Not allowed"],
  script: ["", "Not allowed"],
  invalid: ["bad", "Can't load"]
};

function make(tag: string, className = "", text = ""): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}
function button(className: string, text: string, action: () => void): HTMLButtonElement {
  const node = make("button", className, text) as HTMLButtonElement;
  node.type = "button";
  node.addEventListener("click", (event) => {
    event.stopPropagation();
    action();
  });
  return node;
}
function size(bytes: number): string {
  return bytes < 1024 ? bytes + " B" : Math.round(bytes / 1024) + " KB";
}
function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

// Opens the screen over the panel; onClose runs when Back closes it.
export function openActions(api: ActionsApi, onClose: () => void): void {
  const view = make("section", "actions-view");
  view.setAttribute("aria-label", "Actions");
  const top = make("div", "top");
  const back = button("pill", "‹ Back", close);
  const title = make("h2", "", "Actions");
  top.append(back, title);
  const error = make("p", "actions-error");
  error.setAttribute("role", "alert");
  error.hidden = true;
  const list = make("div", "actions-list");
  const add = button("wide primary", "Add action…", () =>
    attempt(() => {
      const review = api.pick();
      if (review) sheet(review);
    })
  );
  view.append(top, error, list, add);
  document.body.appendChild(view);
  back.focus();

  function close(): void {
    view.remove();
    document.removeEventListener("keydown", onKey);
    onClose();
  }
  function onKey(event: KeyboardEvent): void {
    if (event.key !== "Escape") return;
    const open = view.querySelector(".sheet");
    if (open) open.remove();
    else close();
  }
  document.addEventListener("keydown", onKey);

  function attempt(action: () => void): void {
    try {
      error.hidden = true;
      action();
    } catch (reason) {
      error.textContent = reason instanceof Error ? reason.message : String(reason);
      error.hidden = false;
    }
  }

  function paint(): void {
    attempt(() => {
      list.replaceChildren();
      const entries = api.list();
      if (entries.length === 0)
        list.appendChild(make("p", "dim", "No scripts or action packs found."));
      for (const entry of entries) list.appendChild(card(entry));
    });
  }

  function card(entry: ActionEntry): HTMLElement {
    const node = make("div", "action-card");
    const row = make("div", "row");
    row.appendChild(make("b", "name", entry.name));
    row.appendChild(make("span", "spacer"));
    const [kind, label] = CHIPS[entry.status];
    row.appendChild(make("span", "status " + kind, label));
    if (entry.status === "approved" || entry.status === "disabled" || entry.status === "changed") {
      const on = entry.status === "approved";
      const toggle = button("switch" + (on ? " on" : ""), "", () =>
        attempt(() => {
          api.setEnabled(entry.id, !on);
          paint();
        })
      );
      toggle.setAttribute("role", "switch");
      toggle.setAttribute("aria-checked", String(on));
      toggle.setAttribute("aria-label", (on ? "Turn off " : "Turn on ") + entry.name);
      toggle.disabled = entry.status === "changed";
      row.appendChild(toggle);
    }
    node.append(row, make("p", "dim", entry.detail));
    if (entry.status === "changed" || entry.status === "notApproved" || entry.status === "script") {
      const actions = make("div", "row buttons");
      actions.appendChild(
        button("small primary", "Review", () =>
          attempt(() => sheet(api.review(entry.id, entry.script)))
        )
      );
      if (entry.status === "changed")
        actions.appendChild(
          button("small", "Remove", () =>
            attempt(() => {
              api.forget(entry.id);
              paint();
            })
          )
        );
      node.appendChild(actions);
    }
    return node;
  }

  function sheet(review: ActionReview): void {
    view.querySelector(".sheet")?.remove();
    const shade = make("div", "sheet");
    const box = make("div", "sheet-card");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-label", "Allow " + review.name);
    box.appendChild(make("h2", "", "Allow " + review.name + "?"));
    box.appendChild(
      make(
        "p",
        "",
        "This runs " +
          review.name +
          "'s own After Effects script with full access to your project and files. Allow it only if you trust it." +
          (review.runsScripts ? " Message boxes it shows wait for you to click OK." : "")
      )
    );
    const rows: [string, string, string][] = [
      ["Tool", review.tool, ""],
      [
        "Files",
        review.files.map((file) => fileName(file.path) + " · " + size(file.bytes)).join("\n"),
        "mono"
      ],
      ["Actions", review.actions.join(", "), ""],
      ["Check", (review.fingerprint.slice(0, 16).match(/.{4}/g) ?? []).join(" "), "mono"]
    ];
    for (const [key, value, kind] of rows) {
      const line = make("div", "kv");
      line.append(make("span", "k", key), make("span", "v " + kind, value));
      box.appendChild(line);
    }
    const footer = make("div", "row buttons end");
    const cancel = button("small", "Cancel", () => shade.remove());
    const allow = button("small primary", "Allow", () =>
      attempt(() => {
        api.allow(review.id, review.fingerprint);
        shade.remove();
        paint();
      })
    );
    footer.append(make("span", "spacer"), cancel, allow);
    box.appendChild(footer);
    shade.appendChild(box);
    shade.addEventListener("click", (event) => {
      if (event.target === shade) shade.remove();
    });
    view.appendChild(shade);
    cancel.focus();
  }

  paint();
}
