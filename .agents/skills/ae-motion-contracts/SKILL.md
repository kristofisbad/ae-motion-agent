---
name: ae-motion-contracts
description: Shipped behaviour contracts of AE Motion Agent — EditPlan operations and refusals, the low-level host batch, identity/revision/session rules, MCP tool behaviour, render and structural checks, SceneSpec, frame comparison, the effect catalog and the chat panel's runner and design. Use before changing, debugging or reviewing any of these features in this repository; not for planning future stages (PLAN.md) or running real-AE suites (ae-bridge-verification).
---

# AE Motion Agent contracts

These are the binding rules of features that already shipped and passed real
AE checks (26.5 until 2026-11-12, then 2027; since 2026-12-01 AE 2026 again,
the working version). Code, the fake AE model, the ES3 host and the runtime guides
must agree with them. When you change a feature, update its contract here in
the same commit; when a rule turns out wrong, fix it here with the reason.

Read only the reference that covers the task:

| Task touches                                                                                                                                                                                                        | Read                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| An EditPlan operation, its validation or refusals; layer/property identity; ownership marker; ToolResult/errors; the low-level host batch                                                                           | [references/operations.md](references/operations.md) |
| Decisions D1–D24, bridge/session/revision fencing, selection restore, timeouts, pairing (Safety invariants), plan core, MCP tools, explain/list, render, `Check:` warnings, scenes, cancel, compare, effect catalog | [references/runtime.md](references/runtime.md)       |
| The AE chat panel: agent runner, backends, look, menus, `panelContext`                                                                                                                                              | [references/panel.md](references/panel.md)           |

Rules that apply everywhere:

- Refuse unsupported native state instead of approximating it; never guess a
  layer by name.
- Node and ES3 validate the same data-only descriptors; add parity tests for
  every new refusal class.
- Native preflight in the host is authoritative for state the inspection
  omits; dry run is not native approval.
- A new native behaviour claim needs a guarded real-AE probe first; record
  what AE did, not what the docs say.
