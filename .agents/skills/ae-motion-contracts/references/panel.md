# Chat panel contract

## Runner and backends

- The agent runner is a panel module (`apps/ae-panel/src/agent/runner.ts`,
  bundled to `agent/runner.cjs` for CEP Node 16) that the panel UI loads in
  CEP's mixed context: no extra process or listening socket. It emits events
  for streamed text, tool activity, plan results (status, warnings, Ctrl+Z
  hint), render images, turn end and process exit.
- The installer (WSL) writes `agent.json` (WSL paths of Claude Code, an MCP
  config naming only this repo's server, and an empty working directory under
  `~/.cache/ae-motion-agent/agent`); without Claude Code the panel installs
  with chat disabled.
- Subscription backend: one long-lived Claude Code process per conversation
  (`wsl.exe --cd <workdir> -e claude -p`, stream-json in and out, partial
  messages) with only this project's MCP server and only
  `mcp__ae-motion-agent__*` tools (no shell, file or web tools). `PANEL_PROMPT`
  is the whole system prompt (`--system-prompt`); `--setting-sources project`
  loads no user settings or memory, and `--disable-slash-commands` drops
  skills (measured 2026-10-28: a first request fell from 15.1k to 8.0k
  tokens; the MCP server instructions still reach the model). Claude Code
  still reads `.claude/CLAUDE.md` in every parent folder (the user's home
  included), so the installer writes `<workdir>/.claude/settings.json` with
  `claudeMdExcludes` for every `CLAUDE.md` (2026-11-20: the home file had
  added ~4k tokens to every first request; first request now ~9.2k on Haiku).
  `PANEL_PROMPT` also lists every covered owner action with its params and
  defaults (`ownerActionsLine()`, generated from the contracts; a test keeps
  it complete) so the model needs no `ae_capabilities` call, names the
  situations that call for them (follow a leader, react to a layer passing
  near, carousel), says to apply plans without a dry run (`ae_apply_plan`
  validates first), and skips the self-check render after an owner action
  with no `Check:` warnings unless the user asks. Panel sessions cannot read
  MCP resources (`ReadMcpResourceTool` is not allowed), so guides reach the
  panel model only through this prompt and the server instructions. The prompt tells the model not to narrate tool
  calls (the activity line shows them); text it still writes right before a
  tool call becomes that step's note in the expanded list, never the reply. Replies are plain text: the prompt forbids Markdown and the
  panel drops `**bold**` markers and leading list markers (`plain`). Cancel stops the process and the next message resumes its session id.
- API-key backend (Stage 11-1, D10): the same runner starts
  `wsl.exe --cd <workdir> -e <node> scripts/api-agent.mjs [--model] [--effort]
[--resume]` instead of Claude Code (`apiArgs`; agent.json carries the WSL
  `node` and `apiAgent` paths, older files offer only the subscription). The
  launcher runs `dist/api-agent.cjs` in Windows Node 22 with only file paths:
  the key file `~/.config/ae-motion-agent/anthropic-api-key` (0600, written by
  `npm run panel:api-key`, never in the repo, never printed, logged, bundled or
  passed as a value), the pairing token and the sessions folder
  `~/.cache/ae-motion-agent/agent/api-sessions`. The process hosts
  `createAeMcpServer` over an in-memory MCP transport (same tools, server
  instructions appended to `PANEL_PROMPT`, audit log beside the token) and
  speaks Claude Code's stream-json subset (`system/init`, `stream_event`,
  `assistant`, `user` tool results, `result`), so chat events are identical.
  Request: beta Messages stream, default model `claude-opus-5-5`, adaptive
  thinking (no `thinking` field), `output_config.effort` only when chosen,
  `max_tokens` 32000, a cache breakpoint on the system block plus top-level
  automatic caching, `fallbacks: "default"` (beta
  `server-side-fallback-2026-07-01`) except on Haiku. Tool calls run one by one;
  a request stops after 40 tool rounds. The conversation is saved after every
  consistent step (first at start, before `init` names the id) and resumed by
  id; a missing file resumes empty. A dangling `tool_use` is answered with an
  `is_error` result and never run: after a stop or error the text tells the
  model to inspect again, after `max_tokens` it says the call was cut off and
  not run. Stop reasons other than `end_turn`, `stop_sequence` and `tool_use`
  end the turn with an error; an empty assistant turn is not stored. Stop
  kills `wsl.exe`; the launcher then closes the process's stdin and the
  process exits at once, so no further request or tool call runs (a plan
  already sent still completes in AE). The SDK client gets a fixed base URL
  and no auth token, so Windows environment variables cannot redirect the
  key. Sessions older than 14 days are deleted on start. Errors are
  status-based text (401/403 names `panel:api-key`, 429, 5xx/529,
  connection); no request headers reach the panel. Switching backend
  starts a new conversation (`setBackend`).
- Models: Opus 5.5, Sonnet 5.5 and Haiku 5.5 run at every thinking level
  (low–max, verified 2026-10-28). Fable 5.1 needs usage credits on the owner's
  subscription; Claude Code then ends the turn with an error the panel shows.
  Claude Code streams thinking blocks without their text.
- Activity: the runner turns stream starts into `activity` events (message
  start and thinking → thinking, text → writing, tool_use → the tool being
  written). Each AI turn has one activity line (see Layout) that shows the
  live status ("Starting…", "Thinking…", "Writing…", "Writing the plan…",
  "Applying in After Effects…") with elapsed seconds from 3 s on, and becomes
  the turn's summary when it ends.
- One conversation at a time; cancel stops the current turn without replaying
  any plan; every applied plan stays one Ctrl+Z; the audit log records panel
  sessions like any client.

## Design (approved mock-ups, 2026-10-27)

hairlines `rgba(255,255,255,.08)`, text `#e9ebef`/`#8d93a0`, deep blue
accent `#2458c6`, green `#8ccb7a`, yellow `#ecc653`, red `#e5676c`;
Segoe UI 12 px; pills and 16 px rounded cards in the style of the
owner's Dribbble reference (shot 26918673).

- **Icons.** Regular Phosphor (MIT) everywhere except Material Symbols
  Rounded (Apache-2.0) for the comp pill and "Animate in"; vendored as
  constant inline SVG strings with their licences, never fetched.
- **Layout.** See "Decluttered layout (11-1b)" below; it replaced the
  2026-10-27 top bar, start screen, composer and conversation design.
- **Host read.** Current frame and selected layers come from a new
  read-only host method `panelContext` (active comp ID and name, current
  frame, selected layer IDs and names in click order), called by the panel
  only while no bridge request is in flight.

## Decluttered layout (11-1b, owner-approved mock-ups 2026-11-18)

- **Top bar.** Comp pill (Active comp or a comp from `listComps`; a chosen
  comp is named in the request text with its ID) and the New chat button
  (Phosphor NotePencil) only; the `#cancel` "Cancel plan" pill appears only
  while a host plan runs. From 40k context tokens (stream `message_start`
  usage: input plus cache read and creation) a small amber dot sits on New
  chat and its label becomes "New chat (long chat: each message costs
  more)"; a new chat clears it. `#status` stays `role="status"` but is
  visually hidden unless its kind is `error` ("● Disconnected" included),
  then it shows as one red line under the top bar.
- **Start screen.** Only "What should move in <comp>?"; it gives way to the
  conversation on the first request and returns with a new chat.
- **Composer card.** Text field; a row with **+**, one settings pill and a
  round white send button that turns into Stop while working. **+** attaches
  a reference image (CEP file dialog; its Windows path is named for
  `ae_compare_frames`), the current frame or the selected layers (named by
  ID and name), and below a hairline inserts a starter phrase (Animate in,
  Add an effect, Build a scene, Recreate an image, Render a frame).
- **Settings pill and menu.** The pill reads "<Model> · <Level>" (model short
  name, else the model Claude Code reports, else "Default"; no level when
  none is chosen) with a key icon while the API-key backend is on. Its menu,
  without headings: a "Subscription | API key" segmented control (API key
  disabled without `hasApiBackend`; a switch calls `setBackend`, is stored as
  `ae-motion-agent.backend`, restored only when available, and clears a
  non-empty thread like New chat); the four models Haiku, Sonnet, Opus,
  Fable (dimmed, still selectable); a Low/Med/High/XHigh/Max segment row for
  Claude Code `--effort` / API `effort` (choosing the active level returns to
  the default). Model and level apply from the next message and resume the
  same session. Every control is disabled while busy; choices close the
  menu; menus float above the card, Escape and outside clicks close them.
- **Conversation.** User messages as right-aligned bubbles. Per AI turn one
  grey activity line: live status while working; at the end a collapsed
  summary from the tool results ("Inspected, applied 1 plan, checked 1
  frame"; a partial plan counts as applied) with a chevron (`aria-expanded`)
  that opens the step list with plan warnings (yellow) and render
  thumbnails, which appear nowhere else. A failed step turns the line red,
  names that step and starts expanded. Then the reply, then one footer:
  "Changed <names> · Ctrl+Z to undo" ("Ctrl+Z ×N" for the turn's applied plans
  plus scene plans; "Changed N layers" until names resolve). No turn without
  tools gets an activity line; no change and no undo step, no footer.
- **Paste/drop.** A pasted or dropped PNG/JPEG (≤ 50 MB) is saved by CEP Node
  to `%TEMP%/ae-motion-agent-refs/ref-<time>.<ext>` (files older than a day
  are deleted on the next save) and attached as the reference with a
  thumbnail; the request names its Windows path for `ae_compare_frames`.
- **Changed names.** Created or changed layer IDs from the turn's plan and
  scene results are merged; after the turn, when AE is idle, the panel reads
  names with `inspectComp` and shows up to five as links (+N more,
  "(new)" for created). A link calls host `selectLayers {compId, layerIds}`:
  opens the comp in the viewer if it is not active and selects exactly those
  live layers. It opens no undo group and changes no project data; it is
  marked `mutates` so the read-only `ae:query` client refuses it.
- **Undo.** `PANEL_PROMPT` tells the AI not to repeat the footer's Ctrl+Z
  hint.
- **Non-goals (owner: no bloat).** No settings screen, history, thumbnails or
  quick actions.

## Actions screen (Stage 16, owner-approved mock-ups 2026-12-08)

- **Entry.** Last row of the settings menu, below a hairline: "Actions" with
  the allowed count (Phosphor menu icon). It opens a full-panel view
  (`.actions-view`): "‹ Back" pill and the title; Escape closes the sheet,
  then the view.
- **List.** One card per pack, then one per script not reviewed yet: name,
  status chip (Allowed green, Off, Changed yellow, Not allowed, Can't load
  red), detail line ("Kease 2.4.5 · 8 actions", "Motion Dock tool · 3
  actions", "Script", or the load problem). Allowed/Off/Changed carry an
  on/off switch (`role="switch"`, disabled while Changed); Changed, Not
  allowed and scripts get Review; Changed also Remove (withdraws the
  approval, keeps every file). "Add action…" (full-width accent button)
  picks a .jsx or .jsxbin with the CEP file dialog.
- **Sheet.** "Allow <name>?", one warning sentence (full access; for run
  scripts: message boxes wait for a click), Tool, Files (name · size),
  Actions, Check (first 16 fingerprint hex in groups of 4), Cancel and Allow.
  Allow approves only the fingerprint shown; a change meanwhile is refused.
- **Scripts.** Top-level .jsx/.jsxbin in AE's own Scripts folder (next to
  AfterFX.exe) and `%APPDATA%\Adobe\After Effects\<major.minor>\Scripts`,
  skipping "(…)" names and subfolders. Review writes the generated pack
  `actions\script-<name>\action.json` (one `run` action pointing at the
  installed file, description from its header comment) before the sheet;
  nothing runs until Allow. The node side lives in
  `apps/ae-panel/src/bridge/actions.ts`, bundled into `embedded.cjs`.
