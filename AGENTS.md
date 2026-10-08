# AE Motion Agent — repository instructions

## Purpose and status

A local MCP server plus After Effects CEP panel that lets any AI agent (Claude
Code, Codex, Gemini CLI, Cursor, ...) control After Effects through validated,
undoable plans. The AI plans; this project's typed code validates and executes.
No AI image/video generation.

**Current stage: Stage 3 — MCP server (next, not started).**
Checkpoints 0, 1 and 2 passed in real AE 2026 (Checkpoint 2 on 2026-10-08, tag
`stage-2`). The typed transport/inspection/batch engine, production CEP readback,
one-step owner Undo, panel sizing, bridge recovery and owner-normal AE restart are
verified, and the complete EditPlan v1 vocabulary (nineteen operations, comp- and
project-targeted plans) passes automatic checks, 862 native compiled-plan checks
plus 46/7 batch/read-only regressions, and installed production CEP core
verification for every slice. `PLAN.md` §9 holds the resulting contracts.
A demo MCP server (`npm run mcp`: status, inspect comp, fonts, apply plan) is
usable from Claude Code; the full Stage 3 tool set, guides and audit log remain.
Stage 1 undo/restart reservations are completed and released, not active leases.
Never automate AE exit. `PLAN.md` is canonical for scope, architecture,
contracts, stages, checkpoints and tests. Read it fully before any work.

## How to work in this repository

- Work on the **current stage** named at the top of `PLAN.md` only. Do not
  build future stages speculatively, and do not start a stage before the
  previous checkpoint has passed with real-AE evidence. The only exception is
  the `PLAN.md` "Demo slice", when the owner asks for it.
- Keep `PLAN.md` current: tick finished tasks, record decisions D1–D6 in its
  decisions table, and when a stage ships replace its checklist with the
  resulting contract. Do not add parallel status, handoff, or phase files.
- Confirmed decisions in `PLAN.md` §1.1 are not reopened without a concrete
  reason recorded there.
- Ask the owner only for decisions that change the product; resolve routine
  implementation choices from `PLAN.md` and the code.

## Stack and runtime constraints

- Windows 11 + **After Effects 2026** only until v1.0. Development in WSL.
- TypeScript (strict), Node 22+, npm workspaces with a committed lockfile.
- MCP server: `@modelcontextprotocol/sdk`, stdio transport.
- Bridge: `ws` WebSocket on `127.0.0.1:38422` with pairing token (distinct
  from figma-to-ae's `38421`). WSL NAT requires Windows Node for the server;
  launch through interop without exposing the bridge beyond loopback.
- AE host: hand-written **ES3** JSX (`apps/ae-panel/jsx/host.jsx` with the private
  `batch.jsx` fragment concatenated at build), never transpiled. No `let`/`const`,
  arrows, template strings, native `JSON`, or modern array helpers. Avoid nested ternaries: Prettier can remove parentheses
  that AE's parser requires. Use branches; `npm run lint` enforces this and rejects
  ES3 future-reserved identifiers (for example `native`), even if Node parses them.
  Build substitutes the trusted data-only `HOST_CONTRACT` literal into the host;
  it never transpiles JSX. Use only verified property `matchName`s — a wrong
  `addProperty` matchName can hang AE.
- Verified AE 26.5 CEP runtime: Node 17.7.2, Chromium 99.0.4844.84, API 12.0.1.
  Target the bundled bridge at `node16` and browser at `chrome99`; keep Node
  22-only server APIs out of CEP. Host JSX still stays ES3.

## Source layout (target — create folders only when a stage needs them)

| Path                 | Responsibility                                                                    |
| -------------------- | --------------------------------------------------------------------------------- |
| `apps/mcp-server`    | Thin MCP adapter: tool definitions, no business logic                             |
| `apps/ae-panel`      | CEP manifest, bundled bridge, passive status UI, `jsx/host.jsx`                   |
| `packages/contracts` | Single source of truth: EditPlan, SceneSpec, Template, ToolResult, errors, limits |
| `packages/core`      | Validator, compiler, executor, bridge client, audit log                           |
| `packages/templates` | Template expansion engine                                                         |
| `packages/visual`    | Frame render handling and comparison                                              |
| `templates/`         | Template JSON + owner-approved previews                                           |
| `guides/`            | Runtime guides exposed as MCP prompts/resources                                   |
| `tests/`             | unit, contract, fake-ae, host (real AE), prompts, fixtures                        |
| `scripts/`           | build, install panel, real-AE test runner, clean                                  |

## Commands

Run from the repository root with Node 22+:

- `npm ci` — install the locked npm workspaces.
- `npm run check` — typecheck, ES3 lint, formatting, production build and Node tests.
- `npm run typecheck`, `npm run lint`, `npm run format:check` — focused checks.
- `npm run format` — format maintained sources/docs; shared skill links are excluded.
- `npm run build` — `dist/ae-panel`, `dist/query-client.cjs` and `dist/mcp-server.cjs`;
  no token generation.
- `npm test` — compile and run Node unit/contract/fake-AE/browser-stub tests, no AE needed.
- `npm run panel:install` — pair and atomically install only our user-level CEP folder.
  Refuses foreign/duplicate bundles; does not change ACLs or Adobe preferences.
- `npm run mcp` — stdio MCP server for MCP clients (Claude Code: `claude mcp add
ae-motion-agent -- node <repo>/scripts/mcp-server.mjs`). On WSL it runs the
  bundled `dist/mcp-server.cjs` with Windows Node; stdout is protocol only.
  `apps/mcp-server` stays a thin adapter: no validation/compilation logic there.
- `npm run ae:query -- status` — read-only query; also `inspectProject`, `inspectComp`, `inspectLayers`,
  `listFonts` with a JSON params argument. On WSL the launcher uses Windows Node.
  Optional `AEMOTIONAGENT_WINDOWS_NODE` is its WSL executable path.
- `npm run test:ae:read-only` — WSL + linked skill, exactly one running AE.
  Seven context-aware checks, no project mutations or empty/unsaved requirement.
- `npm run test:ae:batch -- --owner-ready` — the owner's **single “ready”**
  authorizes tests in the current AE session; do not ask again or require an
  empty, clean or unsaved project. Exactly one running AE 2026 and the shared
  lease still apply. Mutates/cleans only newly marked scratch comps in the
  current project; preserves original items/queue, never saves/resets/closes.
  Uses ignored fixed fault-injected host source for the partial-failure check.
  Timeout/no trusted report retains the shared lease. Manual undo and live CEP
  mutation verification are separate; this suite does not prove those.
- `npm run test:ae:plans -- --owner-ready` — compile twenty-eight fixed handwritten
  plans (seven motion/edit, three resource, three geometry, three timing, three
  duplication, three vector-style and six composition fixtures), insert only
  trusted batch data into seven guarded ES3 harnesses, and verify
  native transforms/easing, text/style preservation/refusals, ordering/rename,
  parenting, owned deletion, key controls, null/solid sources, polygon/Bézier-path
  geometry, native trim/start offsets, distinct clones with independent animation/
  timing/parent state, ordered fill/stroke patches/additions on created and existing
  artwork, project-scoped comp creation (run first, so an empty project is real
  evidence), precompose ID maps/refusals and exact scratch/source/folder/comp
  cleanup. Fixed ignored fault-host copies verify indexed partial resource/
  geometry/timing/duplication/paint/composition results.
  Timing/clone evidence records actual callbacks/created IDs before cleanup and
  captures comp IDs before removing their native wrappers.
  Reuses the single current-session authorization and exact shared lease rules;
  never targets existing artwork. Binds only batch comp ID/revision to the fresh
  native fixture; it does not prove MCP or end-to-end CEP executor integration.
  Restores the panel's prior host module; all seven harnesses must report trusted
  completion. Timeout/missing any report/uncertainty retains the parent lease.
  Exact reservation/completion/release data live in ignored
  `.local/stage-2/native-session.json`; completed records are historical.
- `npm run clean` — removes only `.build/` and `dist/`; preserves pairing/evidence.

The committed CI runs automatic checks on Ubuntu and Windows with Node 22.
Host tests are separate; tag a checkpoint only after its required real-AE and
owner evidence passes. Checkpoint 1's resulting contract is in `PLAN.md` §9.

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
  The current plan profile writes five 2D transforms; refuse separated Position,
  active expressions and roving keys. Merge keys and remove only explicitly named
  frames; static assignment requires no keys. Preflight simulates key state.
  Static text edits require inspected, unkeyed, expression-free Source Text.
  Style patches contain only requested font/size/fill; preserve unrequested
  fields/stroke and comments. Text edits preserve visible names (native auto-names
  may become explicit); only `rename` requests a different name. `setOrder.index`
  is the final one-based native stack index at that operation, bounded by the
  simulated live count after creations/deletions; never target by name/index.
  Named/custom easing compiles to explicit native temporal interpolation/KeyframeEase;
  spatial properties take one ease descriptor; AE's native Scale requires three
  even for 2D layers, independent of its normalized two-component plan values.
  Custom keys explicitly supply both arrays of bounded speed/influence descriptors
  in these native dimensions; never infer them or accept easing code.
  Zero speed is required on unused endpoint sides; do not remove a neighbor that
  would discard a surviving nonzero speed without explicitly zeroing it first.
  Write all requested key values before easing. Preserve unrequested manual
  temporal/spatial controls across insert/remove; refuse unrequested automatic/
  continuous temporal or automatic spatial keys rather than approximating them.
  New spatial keys have zero tangents/manual flags; existing spatial controls
  remain on explicit updates. The native guard checks existing handles/modes
  absent from normalized inspection; core dry run is not native approval.
- `setTiming.timing` is a nonempty signed integer-frame in/out/start patch.
  Start moves the native layer's keys, markers and trim points; explicit in/out
  then override that interval without deleting keys. Bound all endpoints/start
  to ±10800 seconds using actual frameDuration. Simulate key times/custom speeds
  in operation order, including properties first addressed after a shift.
  Preserve unrequested native controls/expressions/stretch. Forward trim uses
  safe setter order and exact readback; native reverse intervals are valid and
  permit start-only offsets, but reverse-time trim refuses `UNSUPPORTED`.
  Capture actual native reverse endpoints/tick offsets, never assume comp end.
  Key write/removal frames still must be nonnegative and inside the comp.
- `duplicate` copies one unlocked 2D layer immediately above its source with a
  distinct returned ID and name defaulting to ref. It counts as creation; no
  child/backing footage/comp is duplicated. Clone only gets fresh ownership,
  replacing complete current-version marker lines and retaining user comments.
  Preserve original content/ownership; expressions keep native references rather
  than rebasing. Copy independent ordered key/custom-speed/timing/parent state,
  including uncached properties and copy-of-copy. Pure copies can inherit unsafe
  expression/separated/roving/keyed-text modes; subsequent edits keep normal guards.
- Shape inputs are discriminated: rect/ellipse keep `size`; native regular
  polygon uses integer 3–128 `points` and 1–16000 px `radius`, with geometry
  position/rotation/roundness zero. Path `geometry` requires explicit 2D vertices,
  relative incoming/outgoing tangents and a closed flag: 2–256 vertices, at least
  3 when closed, equal array lengths, every coordinate/offset within ±16000 px.
  Native storage overflows ±100000 px; readback uses native subpixel precision,
  not JS-double equality. Preserve open-path endpoint tangents. Source-free
  geometry never creates/inventories footage, and indexed group wrappers must be
  reacquired after additions. Do not use geometry creation to rewrite user paths.
- Shape layers inspect `vectors` (others null): bounded pre-order items with
  one-based native index paths, matchNames and solid-paint values/keyed/expression
  flags; names/enabled are hints the plan context drops. Over 256 items or 16
  levels is `complete: false`, which refuses paint edits only. `setFill`/`setStroke`
  either patch one inspected item (`vector`) or add one at an explicit final
  `index` in an inspected `group` (`[]` = root); never pick "the first fill".
  Simulate additions in order (later siblings shift), created shapes (`[1, 2]` is
  their fill) and copies. Write only requested color/opacity/width; preserve alpha,
  modes, visibility and unpatched keys/expressions. Refuse gradients, other kinds,
  keyed or expression-driven targets and non-shape layers before mutation.
  Natively `addProperty` appends, `moveTo` places; reacquire wrappers from the root.
- Plans target a comp (`compId`) or the project (`{project: true}`, fenced by the
  read-only `inspectProject` revision). Project plans contain only `createComp`;
  comp plans never create comps. `createComp` takes explicit integer 4–30000 px
  sizes, 1–999 fps, integer frames up to 120 s, PAR 0.01–100 and a hex
  background; it creates an owned empty root-folder comp without activating it.
- `precompose` moves all attributes of explicit unlocked 2D layers into a new
  comp and returns `movedLayerIds` (old → new) plus the new comp and precomp
  layer refs; moved targets cannot be used later in that plan. Refuse parent
  links crossing the moved set and any track matte link (native-only). AE copies
  the original comp comment into the new comp: keep other lines, replace complete
  ownership lines. Batch `compId` is null exactly for project-scoped batches.
- `setParent` preserves local transforms with `setParentWithJump`, never silently
  compensates or rewrites user keys. Position is in parent space. Simulate the
  full parent graph; refuse cycles. Delete is current-version owned-only with no
  AI-supplied override, and refuses parents with live children. Explicitly detach
  or delete children first; restore only surviving selected IDs after every
  attempted batch, including key/property/text-only edits and partial failure.
  Native writes can select an existing unselected target even without creation,
  deletion or ordering. Native selectedLayers preserves click order; inspected
  layer arrays use stack order. Compare complete ID sets in core assertions and
  verify actual click order separately in native checks.
- Contracts own low-level batch descriptors/properties in
  `packages/contracts/src/batch.ts`; both Node and ES3 validate them. EditPlan,
  aliases, project/comp targets and the future adapter schema live in
  `plan.ts`; normalized inspected state lives in `inspection.ts`. Core compilation
  is deterministic and emits one host operation per plan operation. `PlanHost`
  is the narrow bridge/fake interface; the fake model under `tests/fake-ae` never
  evaluates JSX or calls the production semantic validator.
  Missing native project revision fails closed. AE 26.5 checks confirm stable
  project-wrapper identity and native revision invalidation.
- Created layers carry the `AEMotionAgent:v1` comment marker; preserve any
  existing user comment text. Native null/solid creation also records/tags new
  backing footage and only new native folders, never existing project items.
  Nulls retain native 0% opacity/zero anchor; solids require integer 4–30000 px
  sizes and retain a centered anchor. Their still sources use actual comp PAR,
  with layers spanning the comp. The creation-only inventory is bounded to
  10000 existing project items. Batch data includes created source refs/item IDs/
  folder IDs even on indexed partial failure; record identities before metadata
  writes. Owned layer deletion does not delete its backing source. Tests remove
  only exact recorded unchanged/unreferenced sources and empty new folders.
  Never modify or delete user layers unless the plan explicitly targets them
  because the user asked.
- Never auto-save, save over, or close the user's project.
- Bridge binds to loopback only; validate envelopes and payload size. No other
  network calls. One paired AE panel at a time; never replace a connected host
  by guessing. Mutations require the inspected host-session ID and revision.
  Protocol `ae-motion-agent/2` rejects older read-only bridges; update client and
  panel together. `ae:query` must remain read-only.
- A timeout or requester disconnect does not free the in-flight host fence.
  Wait for the actual callback or host disconnect; never replay a request.
  Dispatched mutation timeouts/disconnects/malformed callbacks report unknown
  changes, never unchanged. Do not evict used request IDs; refuse at capacity.
- Pairing lives in ignored `.ae-motion-agent-token` and installed `pairing.json`,
  never source/bundles, command-line token values or logs.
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
- Project-local **`ae-bridge-verification`**: use for live transport checkpoints,
  native panel-only captures, owned bridge recovery, installed-panel core-plan
  verification and resuming interactive reservations. Its guarded
  `scripts/panel-window.ps1` requires the exact active lease and verifies the CEP PID/UUID/HWND chain. Close only the managed floating
  outer panel, never a CEF/PlugPlug child. See its reference for the required
  additional proof before stopping only the owned bridge renderer; never kill AE.
- Other project-local skills go in `.agents/skills/<name>/SKILL.md` (tracked), with a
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
- One owner “ready” authorizes the current AE test session. Never repeatedly
  ask for readiness or gate on an empty/clean/unsaved project. Tests create
  isolated marked scratch comps in the open project and never target existing
  artwork; Stage 4 tests of owner artwork still require a permitted copy.
  Do not overlap sibling figma-to-ae desktop tests: respect its shared
  Windows-temp session lease. After a timeout or uncertain completion, preserve
  the lease/evidence and stop desktop tests until the session is understood.
  `scripts/ae-session.mjs` deliberately retains the shared legacy filename
  `figma-to-ae-auto-session.lock`; renaming it would permit overlapping tests.
  A trusted completed FAIL report releases our lease; a timeout/no-report does
  not. Interactive undo/restart reviews retain their exact reservation until
  the owner action and read-only verification complete; never run another
  mutation suite in between. Record phase, owner and release status in ignored
  evidence; never reuse completed metadata or adopt a foreign/uncertain run.
  Stage 1 records `.local/stage-1/live-undo-session.json`, `live-fixture.json`
  and `ae-restart-review.json` are historical and their leases are released.
  Disposable helpers are archived under `.local/stage-1/retired/`.
  `withAeSession` exposes its immutable `owner` for guarded native helpers,
  rather than reading/adopting a possibly foreign lease. The read-only, batch and
  plan coordinators write their own identity into ignored JSON and pass
  `--lease-owner` to the shared child, which validates request/workspace/label and never releases the parent's
  reservation. Do not acquire a nested second lock or copy a canonical owner.
  Read-only evidence
  remains ignored under `.local/`.
- When figma-to-ae is dirty, verify an ignored snapshot of an exact committed
  revision instead of installing/building in its working tree. Record the
  revision and distinguish host tests from actual CEP transport evidence.
- Never commit renders, reference images, audit logs, tokens, `.aep` files
  containing owner content, `node_modules`, or build output.
- After verified work: review the diff, commit only task files with a focused
  message, push `main`. Tag `stage-N` when a checkpoint passes.
