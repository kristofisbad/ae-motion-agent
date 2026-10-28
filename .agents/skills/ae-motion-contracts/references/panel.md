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
- API-key backend: a Messages API tool loop over the same tool layer
  (`createAeMcpServer` in process). The key lives in a user-level config file
  outside the repo, is never logged, echoed to the panel or bundled.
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
- **Logo.** One-colour "Classic" jester cap (three tapered drooping horns
  with round bells over a band, thin gaps between parts), white on a
  superellipse tile with a diagonal `#1c3a9c` → `#b3283a` gradient. The
  tile morphs squircle ↔ circle every 4 s (SMIL, no script per frame)
  and only on the start screen.
- **Intro.** On open: the tile fades in from 92 %, three bell dots (blue,
  purple, red) hop 3 px for at least 1.6 s and until the first connection
  result; then headline, details line and composer slide up 8 px over
  0.95 s, staggered 0/160/340 ms, and the top bar fades in. Only
  `transform` and `opacity` animate; `prefers-reduced-motion` turns
  animation off.
- **Top bar.** Comp pill (Active comp or a comp from `listComps`; a chosen
  comp is named in the request text with its ID), connection dot with the
  status as its accessible label and tooltip, ⋯ menu (New conversation).
- **Start screen.** Logo tile, "What should move in <comp>?" and
  `W×H · fps · s · layers`; it gives way to the conversation on the first
  request and returns with New conversation.
- **Composer card.** Text field; a row with **+**, **Tools**, the model
  pill and a round white send button that turns into Stop while working.
  Tools inserts a starter phrase (Animate in, Add an effect, Build a scene,
  Recreate an image, Render a frame). The model menu picks Opus 5.5,
  Sonnet 5.5, Haiku 5.5 or Fable 5.1 for the subscription backend and a
  Thinking level (Claude Code `--effort`: low, medium, high, xhigh, max;
  picking the chosen level again returns to the default); both apply from
  the next message and resume the same session, and without a chosen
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
