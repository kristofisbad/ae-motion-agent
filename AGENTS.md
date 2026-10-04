# AE Motion Agent — repository instructions

## Purpose and status

A local MCP server plus After Effects CEP panel that lets any AI agent (Claude
Code, Codex, Gemini CLI, Cursor, ...) control After Effects through validated,
undoable plans. The AI plans; this project's typed code validates and executes.
No AI image/video generation.

**Status: Stage 0 live probes passed; manual one-step undo is pending. No
product implementation exists yet.** Temporary probes and source snapshots live
under ignored `.local/`; no Stage 1 scaffolding is allowed until Checkpoint 0
passes. `PLAN.md` is the
canonical source for scope, architecture, contracts, stages, checkpoints, and
tests. Read it fully before any work.

## How to work in this repository

- Work on the **current stage** named at the top of `PLAN.md` only. Do not
  build future stages speculatively, and do not start a stage before the
  previous checkpoint has passed with real-AE evidence.
- Keep `PLAN.md` current: tick finished tasks, record decisions D1–D6 in its
  decisions table, and when a stage ships replace its checklist with the
  resulting contract. Do not add parallel status, handoff, or phase files.
- Confirmed decisions in `PLAN.md` §1.1 are not reopened without a concrete
  reason recorded there.
- Ask the owner only for decisions that change the product; resolve routine
  implementation choices from `PLAN.md` and the code.

## Stack and runtime constraints (planned)

- Windows 11 + **After Effects 2026** only until v1.0. Development in WSL.
- TypeScript (strict), Node 22+, npm workspaces with a committed lockfile.
- MCP server: `@modelcontextprotocol/sdk`, stdio transport.
- Bridge: `ws` WebSocket on `127.0.0.1:38422` with pairing token (distinct
  from figma-to-ae's `38421`). WSL NAT requires Windows Node for the server;
  launch through interop without exposing the bridge beyond loopback.
- AE host: hand-written **ES3** JSX (`apps/ae-panel/jsx/host.jsx`), copied, not
  transpiled. No `let`/`const`, arrows, template strings, native `JSON`, or
  modern array helpers. Use only verified property `matchName`s — a wrong
  `addProperty` matchName can hang AE.
- Verified AE 26.5 CEP runtime: Node 17.7.2, Chromium 99.0.4844.84, API 12.0.1.
  Target the bundled bridge at `node16` and browser at `chrome99`; keep Node
  22-only server APIs out of CEP. Host JSX still stays ES3.

## Source layout (target — create folders only when a stage needs them)

| Path | Responsibility |
| --- | --- |
| `apps/mcp-server` | Thin MCP adapter: tool definitions, no business logic |
| `apps/ae-panel` | CEP manifest, bundled bridge, passive status UI, `jsx/host.jsx` |
| `packages/contracts` | Single source of truth: EditPlan, SceneSpec, Template, ToolResult, errors, limits |
| `packages/core` | Validator, compiler, executor, bridge client, audit log |
| `packages/templates` | Template expansion engine |
| `packages/visual` | Frame render handling and comparison |
| `templates/` | Template JSON + owner-approved previews |
| `guides/` | Runtime guides exposed as MCP prompts/resources |
| `tests/` | unit, contract, fake-ae, host (real AE), prompts, fixtures |
| `scripts/` | build, install panel, real-AE test runner, clean |

## Commands

None exist yet. When Stage 1 adds them, document the real `npm` scripts here
(install, build, test, real-AE tests, panel install) and in `README.md`.

## Invariants

- The AI never sends executable code. The host runs only whitelisted
  operations through `$.global.AEMotionAgent.execute`. No `eval` of received
  content. `ae_raw_script` exists only in developer mode, disabled by default.
- One applied plan = one undo group, opened before the first mutation and
  closed in `finally`. Partial failures report the failing operation index.
  `ae_undo_last` is a manual Ctrl+Z hint, not an automatic Undo command: never
  execute a generic Undo or claim that the hint reverted the plan.
- Validate before mutating. Stale layer IDs fail (`LAYER_NOT_FOUND`,
  `STALE_STATE`); never guess the "closest" layer. Native IDs are project-scoped;
  precompose replaces moved-layer IDs, so return the new IDs and require
  reinspection for subsequent plans.
- Properties are addressed by matchName paths, never localized names. Time in
  plans is integer frames converted with the comp's real frame rate.
- Created layers carry the `AEMotionAgent:v1` comment marker; preserve any
  existing user comment text. Never modify or delete user layers unless the
  plan explicitly targets them because the user asked.
- Never auto-save, save over, or close the user's project.
- Bridge binds to loopback only; validate envelopes and payload size. No other
  network calls.
- MCP tool schemas come from `packages/contracts`; do not hand-duplicate them.
- Templates are data expanded into ordinary plan operations, so they pass the
  same validation.

## Code reuse rules

- Own code from `../figma-to-ae` may be copied **after Stage 0 verifies it**,
  following `PLAN.md` §3.4. Rename namespaces, port, CEP bundle ID, and
  ownership tags so both tools install side by side. Note the source commit in
  the commit message. Do not copy Figma-specific packages.
- Third-party projects (Higgsfield, open-source AE MCP servers) are reference
  only. Never copy their code.
- Do not edit `figma-to-ae` from this repository's tasks.

## Skills

- Shared skill: **`ae-extendscript-wsl`** (linked into `.agents/skills` and
  `.claude/skills` by `agent-config/install.sh`; links are Git-ignored). Use it
  for ExtendScript/JSX, CEP, host tests, WSL↔Windows execution, and installing
  the panel into AE.
- Project-local skills go in `.agents/skills/<name>/SKILL.md` (tracked), with a
  relative `.claude/skills/<name>` link, only once a repeated non-obvious
  workflow appears (likely candidates: running the real-AE prompt suites,
  adding a verified operation to host + contracts + tests, authoring a
  template). Do not create them before the workflow exists.
- Runtime guides in `guides/` are product content for the AI using the MCP
  server, not agent skills for developing this repo.

## Documentation

- `PLAN.md`: current plan, stages, decisions, evidence summaries.
- `README.md`: what it is, setup, MCP client configuration, usage, limits.
  Update when commands, setup, or behavior change.
- `AGENTS.md`: update when commands, structure, invariants, or workflows change.

## Verification and Git

- Three check kinds per stage (see `PLAN.md` §8): automatic, real AE 2026, and
  owner review where marked. Fake-AE or typecheck success never proves AE
  behavior; say which checks ran and which remain manual.
- Real-AE tests use throwaway projects, never the owner's files (Stage 4 uses
  a copy with permission). Do not overlap sibling figma-to-ae desktop tests:
  respect its shared Windows-temp session lease. After a timeout or uncertain
  completion, preserve the lease/evidence and stop desktop tests until the
  session is understood. Ask before mutating a live shared AE session.
- When figma-to-ae is dirty, verify an ignored snapshot of an exact committed
  revision instead of installing/building in its working tree. Record the
  revision and distinguish host tests from actual CEP transport evidence.
- Never commit renders, reference images, audit logs, tokens, `.aep` files
  containing owner content, `node_modules`, or build output.
- After verified work: review the diff, commit only task files with a focused
  message, push `main`. Tag `stage-N` when a checkpoint passes.
