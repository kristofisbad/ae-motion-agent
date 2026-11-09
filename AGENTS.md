# AE Motion Agent — repository instructions

## Purpose and status

A local MCP server plus After Effects CEP panel that lets any AI agent control
After Effects through validated, undoable plans. The AI plans; this project's
typed code validates and executes. No AI image/video generation.

**Current stage: Stage 11 — Chat panel finish** (API-key backend, then the
panel checkpoint run). Checkpoints 0–5, 7, 9 and 10 passed in real AE 2026
(tag `stage-10`); the effect catalog, effect operations, layer switches and the
chat panel also shipped. Next: Stage 12 owner actions (the owner's own AE
scripts as plan operations), Stage 13 templates, Stage 14 shape, text and
effect features. The MCP server has fourteen
tools, four runtime guides and an audit log. Never automate AE exit.

`PLAN.md` (~38 KB) holds scope, architecture, the roadmap and checkpoints:
read its header, §1.1 confirmed decisions and the current stage in §9, plus
§6 safety and §8 testing when relevant. Shipped behaviour is not in the plan:
read the `ae-motion-contracts` skill before changing an operation, the host,
the core, MCP tools or the panel.

## How to work in this repository

- Work on the **current stage** only. Do not build future stages or start a
  stage before the previous checkpoint passed with real-AE evidence.
- Keep `PLAN.md` current: tick finished tasks; when a stage ships, move its
  rules into `ae-motion-contracts` (and test procedures into
  `ae-bridge-verification`), keep one row in the plan's Shipped table and
  delete the checklist. Record new architecture decisions as D9+ in the
  skill's `references/runtime.md`. No parallel status, handoff or phase files.
- Confirmed decisions in §1.1 are not reopened without a recorded reason.
- Ask the owner only for decisions that change the product.

## Stack and runtime constraints

- Windows 11 + **After Effects 2026** only until v1.0. Development in WSL.
- TypeScript (strict), Node 22+, npm workspaces with a committed lockfile.
- MCP server: `@modelcontextprotocol/sdk`, stdio transport.
- Bridge: `ws` WebSocket on `127.0.0.1:38422` with pairing token (figma-to-ae
  uses `38421`). WSL NAT requires Windows Node for the server; never expose
  the bridge beyond loopback.
- AE host: hand-written **ES3** JSX (`apps/ae-panel/jsx/host.jsx` plus the
  private `batch.jsx` fragment concatenated at build), never transpiled; build
  only substitutes the trusted data-only `HOST_CONTRACT` literal. No
  `let`/`const`, arrows, template strings, native `JSON`, modern array helpers,
  nested ternaries (Prettier can drop parentheses AE needs) or ES3
  future-reserved identifiers such as `native`; `npm run lint` enforces this.
  Use only verified property `matchName`s — a wrong one can hang AE.
- Verified AE 26.5 CEP runtime: Node 17.7.2, Chromium 99, API 12.0.1. Target
  the bundled bridge at `node16` and the browser at `chrome99`; keep Node
  22-only server APIs out of CEP.

## Source layout (create folders only when a stage needs them)

| Path                 | Responsibility                                                                    |
| -------------------- | --------------------------------------------------------------------------------- |
| `apps/mcp-server`    | Thin MCP adapter: tool definitions, no business logic                             |
| `apps/ae-panel`      | CEP manifest, bundled bridge, status + chat UI, agent runner, `jsx/host.jsx`      |
| `packages/contracts` | Single source of truth: EditPlan, SceneSpec, Template, ToolResult, errors, limits |
| `packages/core`      | Validator, compiler, executor, bridge client, audit log                           |
| `packages/templates` | Template expansion engine                                                         |
| `packages/visual`    | PNG decode/encode, frame preparation and comparison                               |
| `templates/`         | Template JSON + owner-approved previews                                           |
| `guides/`            | Runtime guides bundled as text and served as MCP resources/prompts                |
| `tests/`             | unit, contract, fake-ae, host (real AE), prompts, fixtures                        |
| `scripts/`           | build, install panel, real-AE test runner, clean                                  |

## Commands

Run from the repository root with Node 22+:

- `npm ci` — install the locked npm workspaces.
- `npm run typecheck`, `npm run lint`, `npm run format:check` — focused checks.
- `npm test` — compile and run Node unit/contract/fake-AE/browser-stub tests, no AE.
- `npm run check` — typecheck, ES3 lint, formatting, production build and `npm test`.
- `npm run format` — format maintained sources/docs.
- `npm run build` — `dist/ae-panel`, `dist/query-client.cjs`, `dist/mcp-server.cjs`.
- `npm run panel:install` — pair and atomically install only our user-level CEP
  folder; refuses foreign/duplicate bundles.
- `npm run panel:uninstall` — remove only our ownership-checked CEP folder.
- `npm run mcp` — stdio MCP server (`claude mcp add ae-motion-agent -- node
<repo>/scripts/mcp-server.mjs`); on WSL it runs `dist/mcp-server.cjs` with
  Windows Node and stdout is protocol only.
- `npm run ae:query -- status` — read-only query; also `inspectProject`,
  `inspectComp`, `inspectLayers`, `explainLayers`, `listComps`, `listFonts`, `listEffects`, `panelContext` with a JSON
  params argument.
- `npm run test:ae:read-only` — eight read-only checks against the one running AE.
- `npm run test:ae:batch -- --owner-ready`, `npm run test:ae:plans -- --owner-ready`
  — native mutation suites in scratch comps. Read the
  `ae-bridge-verification` skill's `references/native-suites.md` first.
- `npm run fixture:s4 -- --owner-ready` — builds the 20-layer S4 fixture comp in
  the open project through the MCP server plus a test-only native harness.
- `npm run capture:effects -- --owner-ready [--skip <matchName>]` — dev capture
  of the built-in effect catalog (`packages/contracts/src/effect-catalog.json`,
  generated, Prettier-ignored) in a marked scratch comp; a hang names its effect
  and keeps the lease. `-- --from .local/stage-9b/effects-capture.jsonl`
  regenerates the catalog without AE.
- `npm run clean` — removes only `.build/` and `dist/`.
- `npm run usage:measure` — MCP tool-definition sizes and the panel's real token
  use per session from Claude Code session files (read-only, no AE).
- `npm run logs:clean` — deletes all audit logs and render/cancel temp files
  older than ten minutes. Audit logs also roll at 10 MB and are pruned to the
  newest 100 files / 30 days at MCP startup.

Pick checks by what changed: `npm run typecheck` plus `npm test` while
iterating, `npm run lint` when host JSX changed, and `npm run check` before
committing changes to contracts, core, build or host code. CI runs the
automatic checks on Ubuntu and Windows with Node 22 for every push. Run the
real-AE suites when host code changes and for checkpoints; tag a checkpoint
only after its required real-AE and owner evidence passes.

## Invariants

- The AI never sends executable code. The host runs only whitelisted
  operations through `$.global.AEMotionAgent.execute`; no `eval` of received
  content. `ae_raw_script` exists only in developer mode, disabled by default.
- One applied plan = one undo group, opened before the first mutation and
  closed in `finally`. Partial failures report the failing operation index.
  `ae_undo_last` is a manual Ctrl+Z hint: never execute a generic Undo or
  claim the hint reverted the plan.
- Validate before mutating. Stale layer IDs fail (`LAYER_NOT_FOUND`,
  `STALE_STATE`); never guess the "closest" layer. Address properties by
  matchName paths and time by integer frames at the comp's real frame rate.
- Operation semantics (keys and easing, text and style, timing, duplicate,
  shape geometry and paint, project plans and `createComp`, precompose,
  parenting, deletion, created sources, effects, layer switches and track
  mattes) are contracts in `ae-motion-contracts` (`references/operations.md`).
  The host adds only effect matchNames from the generated
  `packages/contracts/src/effect-names.json` allowlist.
  Read the operation's section before changing it. Refuse unsupported native
  state instead of approximating it.
- Restore only surviving selected IDs after every attempted batch, including
  partial failure. Native `selectedLayers` keeps click order while inspected
  layer arrays use stack order: compare ID sets in core assertions and verify
  click order separately in native checks.
- Contracts own batch descriptors (`packages/contracts/src/batch.ts`), plans
  (`plan.ts`) and inspected state (`inspection.ts`); Node and ES3 both validate
  them. MCP tool schemas come from `packages/contracts`; never hand-duplicate
  them. `PlanHost` is the narrow bridge/fake interface; the fake model under
  `tests/fake-ae` never evaluates JSX.
- Created layers carry the `AEMotionAgent:v1` comment marker, preserving user
  comment text. Never modify or delete user layers unless the plan explicitly
  targets them because the user asked.
- Never auto-save, save over, or close the user's project.
- The bridge binds to loopback only, validates envelopes and payload size, and
  makes no other network calls. One paired panel at a time; mutations require
  the inspected host-session ID and revision. `ae:query` stays read-only.
- A timeout or requester disconnect does not free the in-flight host fence;
  never replay a request. Dispatched mutation timeouts report unknown changes,
  never unchanged.
- Pairing lives in ignored `.ae-motion-agent-token` and installed
  `pairing.json`, never in source, bundles, command lines or logs.
- Templates are data expanded into ordinary plan operations, so they pass the
  same validation.

## Code reuse rules

- Own code from `../figma-to-ae` may be copied after Stage 0 verified it,
  following `PLAN.md` "Reuse from figma-to-ae". Rename namespaces, port, CEP
  bundle ID and ownership tags so both tools install side by side, and note
  the source commit in the commit message. Do not copy Figma-specific packages.
- Third-party projects (Higgsfield, open-source AE MCP servers) are reference
  only. Never copy their code.
- Do not edit `figma-to-ae` from this repository's tasks.

## Skills

- Shared **`ae-extendscript-wsl`**: ExtendScript/JSX, CEP, host tests,
  WSL↔Windows execution and installing the panel into AE.
- Project-local **`ae-bridge-verification`**: live transport checkpoints,
  native panel captures, owned bridge recovery, installed-panel core plans,
  interactive reservations, the native test suites and the prompt suites
  (S3, S4, self-check, S7). Never kill AE.
- Project-local **`ae-motion-contracts`**: the shipped behaviour contracts
  (operations, host batch, runtime, decisions D1–D8, panel design). Update it
  in the same commit as the feature it describes.
- Add other project-local skills under `.agents/skills/<name>/SKILL.md` with a
  relative `.claude/skills/<name>` link only once a repeated, non-obvious
  workflow exists.
- Runtime guides in `guides/` are product content for the AI using the MCP
  server, not agent skills.

## Documentation

- `PLAN.md`: scope, roadmap, current stage and checkpoints; no shipped detail.
- `README.md`: what it is, setup, MCP client configuration, usage, limits.
- `AGENTS.md`: update when commands, structure, invariants, or workflows change.

## Verification and Git

- Every stage needs automatic, real AE 2026 and, where marked, owner checks
  (`PLAN.md` §8). Fake-AE or typecheck success never proves AE behavior; say
  which checks ran and which remain manual.
- One owner “ready” authorizes the current AE test session; never ask again
  or require an empty project. Respect the shared desktop session lease, and
  after a timeout or uncertain completion stop desktop tests and keep the
  lease and evidence (details in the skill's `references/native-suites.md`).
- Never commit renders, reference images, audit logs, tokens, `.aep` files
  containing owner content, `node_modules`, or build output.
- After verified work: review the diff, commit only task files with a focused
  message, push `main`. Tag `stage-N` when a checkpoint passes.
