---
name: ae-bridge-verification
description: Verify AE Motion Agent's real Windows CEP bridge from WSL, including installed-panel core plans, native panel sizing, owned recovery, session-pin refusal and interactive desktop reservations, and the native test suites (test:ae:batch, test:ae:plans) with their session-lease rules. Use for live transport checkpoints and real-AE suite runs, not general JSX development or fake-AE tests.
---

# AE bridge verification

Use alongside the shared `ae-extendscript-wsl` skill. This workflow is specific
to this repository's pairing, core client, session lease and installed panel.
Read the current stage in `PLAN.md` first; do not run future-stage checks.
Before a native suite run, read
[references/native-suites.md](references/native-suites.md).

## Establish an owned session

1. Inspect ignored evidence for an active interactive reservation. Completed
   records are history, not leases. Never adopt another run's reservation.
2. Use the repository's `scripts/ae-session.mjs` for normal checks; its immutable `session.owner`
   supplies the helper's exact lease identity without reading/adopting a foreign
   owner. A reservation spanning an owner action uses `acquireAeLease` with a
   generated request UUID; record that
   exact owner, phase, baseline and callback completion before asking the owner.
3. Require exactly one already-running AE 2026 or 2027 (`requireRunningAe()`; AE 2026 is the working version). One owner-ready authorization
   covers the current session; no empty/clean/unsaved-project gate.
4. Read the pairing **file** privately. Bundle a disposable client importing
   `AeBridgeClient`/`MotionAgentError` with esbuild for Windows Node 22, then
   launch it through WSL interop. Never pass or print the token value.
5. Capture a correlated `status` response before window/process changes and
   prove no host RPC is pending. Save evidence only under ignored `.local/`.

## Native panel review and recovery

Read [panel-windows.md](references/panel-windows.md) before manipulating a CEP
window. The guarded helper is `scripts/panel-window.ps1` relative to this skill.
It requires the exact active canonical lease owner and refuses foreign windows.

- Capture the **panel child only**, not the AE application or desktop. Review
  minimum/default/wide sizes and restore geometry and minimization in `finally`.
- Close the **managed floating outer panel**, never the embedded CEF/PlugPlug
  child. Closing the child can leave AE's menu-manager state inconsistent.
- Resolve the extension menu by exact name in the current session and verify
  the result before dispatch. Never reuse a historical numeric command blindly.
- Check the existing client disconnects; a new read-only request reconnects to
  a different bridge/session; the old host pin returns `STALE_STATE`. Compare
  native status data before/after. Do not replay the previous request.
- An abrupt bridge check may stop only the single proved bridge-owning CEP
  renderer while idle, never AE, its browser parent, another extension or a
  process tree. See the reference for the additional ownership proof.

## Installed-panel core plans

Read [core-plans.md](references/core-plans.md) for the fixed handwritten-plan
workflow through the actual typed core and matching production panel. Compare
installed artifacts and prove the runtime reload; verify full selected-ID sets
for key-only edits, actual callbacks, native refs/resources and exact cleanup.
Compiled batch harnesses alone do not establish this integration.

## Completion and uncertain outcomes

Mark completion only after actual callbacks or a proved host disconnect. A
socket connection refusal is pre-dispatch; a dispatched timeout is not.
On uncertainty, preserve lease/evidence and stop desktop tests. Inspect the
last correlated response, fixed-source runner report, socket/renderer lifecycle
and native window ownership before resuming **the same exact** reservation.
Do not infer completion from an exit code, elapsed time or a dead requester.

A completed PASS or FAIL may release only its exact matching lease. An owner
restart/undo review keeps its reservation until the owner action and read-only
verification finish. Record release status; archive disposable mutation helpers.
Never auto-save/reset/close the project, script Undo or kill AE. A required AE
restart is an owner action, not another readiness question.

## Commands

Read the "Command reference" in [native-suites.md](references/native-suites.md) for panel install, MCP, `ae:query`, fixtures, effect capture, logs and checkpoint rules.

## Prompt suites

Read [prompt-suites.md](references/prompt-suites.md) for the S3, S4,
self-check and S7 prompts used for checkpoint runs from an MCP client or the
panel.
