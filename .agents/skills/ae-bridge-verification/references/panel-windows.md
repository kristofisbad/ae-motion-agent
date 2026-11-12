# Native CEP window ownership

## Call the guarded helper

Run from WSL inside your own shared desktop lease. Obtain the owner identity
from the lease you just acquired or the exact recorded active reservation:

```sh
powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass \
  -File "$(wslpath -w "$PWD/.agents/skills/ae-bridge-verification/scripts/panel-window.ps1")" \
  -RequestId "$request_id" -Workspace "$workspace" -Label "$label" \
  -Action Inspect
```

For `Capture`, also supply `-OutDir` with a Windows path inside this repository's
ignored `.local/`. `Close` requests only the owned floating panel's managed
close. These actions are **not** project/host completion reports; the caller
must still verify correlated bridge replies and native project state.

The helper verifies the canonical Windows-temp lease, not a staging override.
It refuses missing/mismatched owners before loading native window APIs.

## Ownership chain (verified AE 26.5)

1. Exactly one listener at **Windows `127.0.0.1:38422`**.
2. Its owning process is `CEPHtmlEngine.exe`, `--type=renderer`, with exact
   `--params_extensionid=local.ae-motion-agent.panel`.
3. Read `--params_windowid`, `--params_extensionuuid` and `--params_serverid`.
   Do not guess handles by screen position or window enumeration order.
4. The native child HWND class equals the CEP UUID; its native owning PID is
   **AE's PID**, not the renderer PID. Parent is
   `WC_PLUGPLUG_HTMLEXTENSION_CLASS_NAME`, titled **AE Motion Agent**.
5. For managed close, the root is a floating `DroverLord - Window Class`
   window, parented to `AE_CApplication_27.x` (measured `AE_CApplication_27.0`; was `_26.5`), both owned by that AE process.
   Refuse docked/unknown layouts; ask for a manual panel action instead.
   This helper deliberately fails closed on unverified native class changes.

Never send `WM_CLOSE` to the CEF child or PlugPlug parent. Native destruction
there disconnects Node but can leave AE thinking the extension is open. A
subsequent extension-menu invocation may **close the stale managed container**
instead of reopening. Diagnose this from process/listener/handle evidence;
do not repeatedly toggle a menu on a guessed timer.

## Pixel review

`Capture` resizes only the validated child to **180×60 / 280×90 / 600×120 CSS
pixels**, using `GetDpiForWindow()/96` to derive native pixels. It captures the
client area through `PrintWindow`, then restores the child geometry, outer
visibility and AE's original minimized state in `finally`. At Windows 125%
scaling, these are **225×75 / 350×112 / 750×150** native pixels (rounded).

Inspect the actual PNGs: successful `PrintWindow` alone does not prove valid
pixels. Check readable connection/task text and wrapping/scrolling for errors.
Compare full `status.result.data` and host session before/after; layout review
must not alter native project state. A review-time query updates the passive
last-task text, not project data. No real mouse, keystrokes or full-AE captures.

## Abrupt bridge stop

This is a separate fixed developer probe, not a helper mode or production API.
In addition to the chain above, prove the renderer's parent is
`CEPHtmlEngine.exe` launched for the exact installed
`CEP/extensions/local.ae-motion-agent/index.html`. Finish the baseline host
callback first. Stop only that renderer's exact PID, never a process tree;
then close its already-proved managed outer panel if still present. Verify AE's
same PID survived, reopen via a freshly verified menu command, and check new
bridge/session, old-pin refusal and unchanged project data.

## Owner restart review

Record the current AE PID, bridge ID, host session and exact lease reservation
before asking for an ordinary AE restart. Never automate application exit,
saving or project close. After the owner restarts and opens the panel, verify a
new AE PID/session and reject the old pin. Compare new-session read-only status
before/after the refusal, **not** project contents across the owner's restart:
the owner may legitimately reopen a different project.
