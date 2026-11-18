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
  in the empty working directory loads no user settings, `CLAUDE.md` or
  memory, and `--disable-slash-commands` drops skills (measured 2026-10-28: a
  first request fell from 15.1k to 8.0k tokens; the MCP server instructions
  still reach the model). The prompt asks for one short line before each tool
  call. Cancel stops the process and the next message resumes its session id.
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
  written). The chat keeps one `.status` line at the end of the turn
  ("Starting…", "Thinking…", "Writing the plan…", "Applying in After
  Effects…") with the elapsed seconds from 3 s on; streamed text hides it and
  the turn end removes it.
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
- **Top bar.** Comp pill (Active comp or a comp from `listComps`; a chosen
  comp is named in the request text with its ID), connection dot with the
  status as its accessible label and tooltip, new-chat button (see Lean polish).
- **Start screen.** No logo; "What should move in <comp>?" and
  `W×H · fps · s · layers`; it gives way to the conversation on the first
  request and returns with a new chat.
- **Composer card.** Text field; a row with **+**, an icon-only **Tools**
  button (aria-label "Tools"), the model pill, the thinking pill and a round
  white send button that turns into Stop while working. Tools inserts a
  starter phrase (Animate in, Add an effect, Build a scene, Recreate an
  image, Render a frame). The model pill shows the short model name (order:
  see Lean polish); the thinking pill shows level bars and the level name
  ("Thinking" at the default) for Claude Code `--effort` (low, medium, high,
  xhigh, max; its menu lists the five levels without hints and picking the
  chosen level again returns to the default). Both apply from the next message and resume the same session, and without a chosen
  model the pill names the model Claude Code reports. Composer menus float
  above the card so opening one never moves the layout. **+** attaches a
  reference image (CEP file dialog; its Windows path is named for
  `ae_compare_frames`), the current frame or the selected layers (named by
  ID and name). Menus open inside the card above the field, the active row
  marked by a white bar; Escape and outside clicks close them.
- **Conversation.** User messages as right-aligned bubbles; per AI turn a
  row of step chips (running, done, failed), plan results with warnings as
  yellow notes, render images, the reply and the Ctrl+Z note.
- **Host read.** Current frame and selected layers come from a new
  read-only host method `panelContext` (active comp ID and name, current
  frame, selected layer IDs and names in click order), called by the panel
  only while no bridge request is in flight.

## Lean polish (Stage 11-0)

- **Top bar.** Comp pill, conversation size (`#chat-size`, shown only from
  40k tokens, read from the stream's `message_start` usage: input plus cache
  read and creation), connection dot, and a new-chat button (Phosphor
  NotePencil) in place of the ⋯ menu.
- **Long chat.** From 40k tokens `#long-note` above the composer: "Long chat:
  each message costs more." with a New chat link.
- **Model menu.** Only the four models: Haiku, Sonnet, Opus, Fable in that
  order, without hints; Fable is dimmed but still selectable. No section headings and no API-key row. **Thinking menu.**
  Five rows (Low, Medium, High, Extra high, Max), each with level bars
  filled to that level and no hint; the chosen one is `on`.
- **Paste/drop.** A pasted or dropped PNG/JPEG (≤ 50 MB) is saved by CEP Node
  to `%TEMP%/ae-motion-agent-refs/ref-<time>.<ext>` (files older than a day
  are deleted on the next save) and attached as the reference with a
  thumbnail; the request names its Windows path for `ae_compare_frames`.
- **Changed line.** Each plan or scene result with created or changed layer
  IDs adds "Changed: N layers"; after the turn, when AE is idle, the panel
  reads names with `inspectComp` and shows up to five as links (+N more,
  "(new)" for created). A link calls host `selectLayers {compId, layerIds}`:
  opens the comp in the viewer if it is not active and selects exactly those
  live layers. It opens no undo group and changes no project data; it is
  marked `mutates` so the read-only `ae:query` client refuses it.
- **Undo line.** "Ctrl+Z to undo", or "Ctrl+Z ×N to undo" for the turn's
  applied plans plus scene plans; `PANEL_PROMPT` tells the AI not to repeat it.
- **Non-goals (owner: no bloat).** No settings screen, history, thumbnails or
  quick actions.
