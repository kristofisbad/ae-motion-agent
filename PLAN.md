# AE Motion Agent — Plan

Current stage: **Stage 13 — Template library v1** (Checkpoint 14 passed
2026-11-20, tag `stage-14`). Stage 14 ran before Stage 13 (owner,
2026-11-20); the numbers are kept. Next work before Stage 13: the Codex
explainer fix list (§9).
Target: Windows 11 + **Adobe After Effects 2026** (the working version, owner
decision 2026-12-01; 2027 stays supported by the code but is not the target),
developed from WSL.
Quality target: editable, good-looking, approximately correct motion graphics,
not pixel-perfect reconstruction.

This file is the single source of truth for scope, architecture, the roadmap
and checkpoints. It describes what is planned, not history. Shipped behaviour
lives in the project skill `ae-motion-contracts` (operations, runtime,
panel); real-AE test procedures and prompt suites live in
`ae-bridge-verification`. When a stage ships, move its rules there and delete
its checklist here.

The roadmap was renumbered on 2026-10-28 and reordered on 2026-11-09, when
owner actions moved ahead as Stage 12 (reason in §9). Commits before
2026-10-28 use the oldest numbers: old 10a/10c (panel) shipped, old 10b/10d
are now Stage 11, old 9b-5/9b-6 are Stage 14, old 11 is Stage 13 and old 12 is
Stage 15. Commits from 2026-10-28 to 2026-11-09 call today's Stage 14
"Stage 12" and today's Stage 15 "Stage 14".

---

## 1. What we are building

A local **MCP server that lets any AI agent control After Effects safely**.
You talk to Claude Code, Codex, Gemini CLI, Cursor, another MCP client or the
AE chat panel; the AI plans the work; this project checks the plan and
executes it in After Effects as native, editable layers and keyframes.

```text
You: "Make HELLO slide up over 15 frames, then stagger the three icons in."
  -> AI agent (any MCP client, or the AE panel) writes a structured plan
  -> AE Motion Agent MCP server validates the plan
  -> compiler turns it into one safe AE batch
  -> bridge sends it to the AE panel
  -> After Effects executes it inside one undo group
  -> result, layer IDs, warnings and optional frames go back to the AI
  -> AI reports, or makes a bounded correction
```

### 1.1 Confirmed decisions

These are not reopened without a concrete reason recorded in this file.

| Decision             | Choice                                                                                                                                                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Product shape        | Local tool for the owner first; a product/service may come later                                                                                                                                                                      |
| Scope of AI          | The AI **controls After Effects only**. No AI image or video generation                                                                                                                                                               |
| Agent                | Any MCP client is the agent. The AE chat panel also runs the agent locally (owner's Claude subscription via Claude Code, or an API key) over the same MCP tools                                                                       |
| Code reuse           | Own `figma-to-ae` code may be reused (done for the bridge, CEP scaffold and PNG code). Third-party GitHub projects are **reference only**: read for ideas, never copy code                                                            |
| Execution safety     | The AI never sends raw ExtendScript. It sends validated plans compiled by our code; expression text (opt-in, D15) is data AE's expression engine evaluates                                                                            |
| Undo                 | Each applied plan is one AE undo group, so one Ctrl+Z reverts it                                                                                                                                                                      |
| Quality source       | A template library tuned by the owner's motion-design taste                                                                                                                                                                           |
| Video recreation     | Research experiment, not a promised feature                                                                                                                                                                                           |
| Platform             | Windows; AE 2026 is primary and tested (owner decision 2026-12-01; 2027 stays supported by the code but is not the target — this reverses the 2027-only move of 2026-11-12). The panel loads in AE 2024 or newer, untested below 2026 |
| Desktop test consent | One owner “ready” authorizes the current AE session. No repeated prompt or empty/clean/unsaved-project gate; tests isolate marked scratch comps and preserve existing artwork.                                                        |
| Owner scripts        | The owner's own AE scripts become **owner actions** (§4.3, Stage 12): reviewed code bundled at build, called with typed parameters only                                                                                               |
| Effects              | Every built-in AE effect, through a catalog captured from real AE; third-party plugins stay out                                                                                                                                       |

### 1.2 How we differ from existing tools

Existing options (Higgsfield's MCP + AE plugin, several open-source AE MCP
servers) prove the idea works. Higgsfield centres on its AI generation models;
most open-source servers let the AI run arbitrary scripts. This project
competes on depth of AE control:

1. **Reliable:** validated plans, one-step undo, no half-finished projects,
   clear errors.
2. **Better motion:** a curated template library with deliberate timing and
   easing.
3. **Self-checking:** the AI renders frames, looks at them, and fixes obvious
   problems with a bounded loop.
4. **Edits real projects:** inspect, explain, stagger, retime, recolor existing
   comps, not only generate new ones.
5. **Reference recreation:** rebuild a style frame (later maybe a clip) as
   editable layers.
6. **Local and open:** no account or cloud, works with any MCP client, projects
   stay on the machine.
7. **The owner's tools:** the AI calls the owner's own AE scripts (AutoCarousel,
   Cascade, ProxRig) as single validated steps. General AE control is what
   every competitor, and probably Adobe, will offer; these rigs and the
   owner's templates are what only this project has.

### 1.3 Non-goals (until explicitly added)

- AI image, video, audio, or voice generation.
- A multi-provider model abstraction: the panel supports only the owner's
  Claude subscription (via Claude Code) and an Anthropic API key.
- macOS, multiple AE versions, cross-platform packaging.
- 3D scenes, cameras, lights, camera solving.
- Inverse kinematics, complex character systems (simple template rigs only).
- Third-party plugin automation (Element 3D, Trapcode, etc.).
- Pixel-perfect recreation, exact easing recovery, exact font identification.
- Cloud rendering or a hosted service (Adobe licensing must be researched
  before this is ever considered).
- Copying code from third-party AE MCP projects.

---

## 2. User modes

| Mode             | Example                                                | Status            |
| ---------------- | ------------------------------------------------------ | ----------------- |
| Inspect          | "What is in this comp? Which layers have expressions?" | Shipped           |
| Simple create    | "Create HELLO and slide it up over 15 frames"          | Shipped           |
| Edit existing    | "Stagger the selected layers by 2 frames"              | Shipped           |
| Self-check       | "Render frame 30 and fix anything off-screen"          | Shipped           |
| Scene generation | "5-second kinetic typography intro, blue palette"      | Shipped           |
| Image recreation | "Rebuild this style frame in AE"                       | Shipped           |
| Effects          | "Add a soft glow and a displacement-map wobble"        | Shipped           |
| Chat in AE       | Any of these typed into the AE panel                   | Shipped           |
| Owner tools      | "Make these six cards a carousel"                      | Stage 12          |
| Template motion  | "Pop in the logo with a bounce, then a lower third"    | Stage 13          |
| Video recreation | "Roughly recreate this 4-second clip"                  | Stage 15 (decide) |

Behaviour rules for all modes:

- **Inspect before mutating.** The AI must read comp/selection state first.
- **Read-only tools never mutate.**
- **Underspecified prompts use safe defaults** (current comp, 1920×1080 30 fps
  for new comps, template defaults) and say which defaults were used.
- **Generation and recreation build in a new comp** by default; small edits
  work in place inside one undo group.

---

## 3. Architecture

### 3.1 Components

```text
 ┌──────── WSL / Windows ─────────┐   ┌──────── AE chat panel ─────────┐
 │ MCP client (Claude Code, ...)  │   │ agent runner: headless Claude  │
 └───────────────┬────────────────┘   │ Code (or API key), MCP only    │
                 │ MCP (stdio)        └───────────────┬────────────────┘
 ┌───────────────▼────────────────────────────────────▼────────────────┐
 │ apps/mcp-server (Node 22, Windows Node via WSL interop)             │
 │  tool definitions from contracts · validator · compiler · executor  │
 │  audit log · limits · guides as MCP resources/prompts               │
 └───────────────────────────────┬─────────────────────────────────────┘
                                 │ WebSocket, 127.0.0.1:38422, paired token
 ┌───────────────────────────────▼─────────────────────────────────────┐
 │ apps/ae-panel (CEP in AE 2026): bundled bridge, status + chat UI    │
 └───────────────────────────────┬─────────────────────────────────────┘
                                 │ CSInterface.evalScript (fixed entry)
 ┌───────────────────────────────▼─────────────────────────────────────┐
 │ apps/ae-panel/jsx/host.jsx (ES3): whitelisted operations, one undo  │
 │ group per plan, structured results and errors                       │
 └───────────────────────────────┬─────────────────────────────────────┘
                                 ▼
                          After Effects 2026
```

| Layer        | Does                                                                            | Never does                                            |
| ------------ | ------------------------------------------------------------------------------- | ----------------------------------------------------- |
| AI agent     | Understands requests, inspects, writes plans, picks templates, judges renders   | Send raw scripts; bypass validation                   |
| Agent runner | Runs the panel's AI conversation through Claude Code or the API, MCP tools only | Touch AE except via MCP tools; store keys in the repo |
| MCP server   | Exposes tools, validates, compiles, enforces limits, logs, stores templates     | Contain AE host code; call AI models                  |
| Bridge       | Transport, pairing, health, timeouts, request IDs                               | Interpret plans; retry mutations silently             |
| AE panel     | Shows connection state, forwards validated batches, chat view                   | Plan anything itself; expose keys after entry         |
| Host JSX     | Execute whitelisted operations in AE; return structured results                 | `eval` received code; call network; decide design     |

MCP is the only public interface: every modern AI client supports it, and the
core (validator, compiler, executor) is plain TypeScript with a direct API
that tests and the panel's API-key backend call without MCP.

Architecture decisions D1–D8 (transport, port, layer identity, frame render,
undo, figma-to-ae reuse, panel backend, revision scope) are recorded with
their evidence in `ae-motion-contracts` → `references/runtime.md`. Reopen one
only with a reason recorded here.

### 3.2 Motion layers (the "Motion API")

The AI should think in motion-design moves, not single keyframes. Three levels,
each built only from the level below, all executed through `ae_apply_plan`:

| Level              | Examples                                                       | Source                                    |
| ------------------ | -------------------------------------------------------------- | ----------------------------------------- |
| 1. Primitives      | create, set transform, keys, easing, parent, duplicate, timing | EditPlan operations (shipped)             |
| 2. Motion moves    | stagger, split text, entrance/exit, overshoot, layout          | `stagger` macro, owner actions, templates |
| 3. Design concepts | card sequence, logo ending, SaaS transition, typography intro  | Templates and scenes                      |

Prefer a few composable, predictable moves over many one-off tools. The
owner's taste lives in levels 2–3: templates are **captured from the owner's
own finished projects** (measured keys, easing, distances, stagger), not
invented. The owner's motion curves are a reference, never a default.

---

## 4. Contracts

All contracts live in `packages/contracts` as TypeScript types plus runtime
validators; MCP tool schemas come from there and are never hand-duplicated.
Every contract carries `schemaVersion`. The prose rules of shipped contracts
(EditPlan operations, batch, identity, errors, inspection, SceneSpec, render,
compare, effects) are in `ae-motion-contracts`. This section keeps only
planned contracts and the limits.

### 4.1 Template (Stage 13)

```text
Template
- id, version, name, category (entrance|exit|emphasis|loop|text|rig|layout)
- description (written for the AI: when to use, when not to)
- appliesTo (text|shape|any|group)
- params[] { name, type, default, min, max, description }
- build: operation list with parameter placeholders, relative frames
- preview: path to a reference render (GIF/PNG strip) approved by the owner
- approvedBy / approvedAt (owner approval gate)
```

Templates are data (JSON), not code. The compiler expands them into plain
EditPlan operations, so they get the same validation as everything else.

### 4.2 Limits (defaults, configurable)

| Limit                                                 | Default                           |
| ----------------------------------------------------- | --------------------------------- |
| Operations per plan                                   | 300                               |
| Layers created per plan                               | 100                               |
| Keyframes per property per plan                       | 60                                |
| Comp duration created                                 | 120 s                             |
| Created comp size / frame rate / pixel aspect         | 4–30000 px / 1–999 fps / 0.01–100 |
| Layers moved by one precompose                        | 1000                              |
| Frames per render call                                | 6                                 |
| Correction passes per task                            | 2                                 |
| Bridge request timeout                                | 30 s (render: 120 s)              |
| Payload size                                          | 2 MB                              |
| Existing items inventoried before null/solid creation | 10000                             |
| Vertices per created Bézier path                      | 256                               |
| Points per created regular polygon                    | 128                               |
| Inspected shape-content items per layer               | 256                               |
| Inspected shape-content nesting depth                 | 16                                |
| Stroke width written by a plan                        | 0–16000 px                        |
| Effects per layer after an add / effect ops per plan  | 16 / 64                           |
| Inspected effects per layer / parameters per effect   | 32 / 128                          |
| SceneSpec elements                                    | 100                               |

### 4.3 Owner actions (owner's own scripts, Stage 12)

```text
OwnerAction
- id ("cascade.create"), version, source repo + commit
- description (written for the AI: when to use, when not to)
- params[] { name, type, default, min, max, description }  (from contracts)
- targets: layer IDs from the current inspection
- result: created/changed layer IDs, like any operation
```

Rules: only the owner's own repos; each action is the script's core function
separated from its ScriptUI panel, hand-checked ES3, bundled into the host at
build (never sent at runtime, never `eval`). The AI calls it as an EditPlan
operation with parameters only, inside the plan's single undo group, with the
same validation, stale-state and partial-failure rules. The bundled core opens
no undo group of its own; the plan's group wraps it. Expressions an action
writes are the script's reviewed text, never AI-written. Each action needs fake
and real-AE coverage before it is listed in `ae_capabilities`. The standalone
scripts keep working on their own and recognise rigs the agent made.

---

## 5. MCP tools

Names use the `ae_` prefix. Descriptions are written for the AI and state when
to use each tool. Keep the set small; prefer one powerful validated tool
(`ae_apply_plan`) over dozens of micro-tools.

| Tool                 | Status   | Mutates | Purpose                                                                                              |
| -------------------- | -------- | ------- | ---------------------------------------------------------------------------------------------------- |
| `ae_status`          | shipped  | no      | Connection, AE version, builds, project revision, active comp                                        |
| `ae_capabilities`    | shipped  | no      | Supported operations, properties, ease classes, limits                                               |
| `ae_list_comps`      | shipped  | no      | Project comps with folder, size, timing, layer count, active flag and `usedIn`                       |
| `ae_inspect_comp`    | shipped  | no      | Comp settings + paged layer list, `revision`                                                         |
| `ae_inspect_layers`  | shipped  | no      | Detailed properties/keys/text style/vectors/effects for layer IDs or the selection                   |
| `ae_explain_comp`    | shipped  | no      | Structured summary: hierarchy, animated properties, expressions, effects, unsupported items          |
| `ae_list_fonts`      | shipped  | no      | Installed fonts (PostScript names)                                                                   |
| `ae_list_effects`    | shipped  | no      | Built-in catalog effects AE still lists                                                              |
| `ae_describe_effect` | shipped  | no      | One effect's parameters: type, units, range, dropdown items, default, keyable                        |
| `ae_apply_plan`      | shipped  | yes     | Validate + compile + execute an EditPlan in one undo group; `dryRun` returns the compiled steps only |
| `ae_build_scene`     | shipped  | yes     | Validate + compile a SceneSpec into a new comp                                                       |
| `ae_render_frame`    | shipped  | no\*    | Render frames to PNG and return them as images (\*temp files only)                                   |
| `ae_compare_frames`  | shipped  | no\*    | Compare a reference image with a rendered frame; similarity, difference regions, one image           |
| `ae_undo_last`       | shipped  | no      | Manual Ctrl+Z instructions (D5); never dispatches Undo                                               |
| `ae_list_templates`  | Stage 13 | no      | Templates with descriptions and params                                                               |
| `ae_apply_template`  | Stage 13 | yes     | Expand a template onto layers (sugar over `ae_apply_plan`)                                           |
| `ae_save_template`   | Stage 13 | no\*\*  | Capture owned/selected animation as a draft template (\*\*writes the template store)                 |

Runtime guides under `guides/` (usage, self-check, scene building,
recreation) are served as MCP resources and prompts so every client gets the
same guidance.

---

## 6. Safety, privacy, and project-protection invariants

1. The AI never sends code; the host executes only whitelisted operations.
   Expression text (D15, off unless the owner enables it) is data for AE's
   expression engine, guarded and read back, never host script.
2. One applied plan = one undo group, opened before the first mutation and
   closed in `finally`.
3. Validate everything before mutating: comp exists, layers exist and are
   unlocked, properties exist and accept the value type, fonts are installed.
4. On a host exception mid-plan, stop, close the undo group, and report
   `partial` with the failing operation index and created layer IDs.
5. Never silently retry a mutation.
6. Never auto-save, save-over, or close the user's project.
7. Never delete or modify user layers unless the plan explicitly targets them
   in response to the user's request.
8. Bridge binds to `127.0.0.1` only, requires the pairing token, validates
   envelope and payload size.
9. File access (imports, renders, templates) is restricted to user-selected
   files, the project's asset folder, and a temp directory; paths from the AI
   are normalized and checked.
10. No network calls from the MCP server or host besides the local bridge.
11. Logs contain plans and results, never secrets; reference images and
    renders are stored in an ignored local folder with a cleanup command.
12. Host JSX stays ES3 and uses verified matchNames (`addProperty` with a wrong
    matchName can hang AE); effects come only from the captured catalog.

---

## 7. Stack and repository layout

- **Language:** TypeScript (strict) for Node code; hand-written ES3 JSX for the
  AE host, never transpiled.
- **Runtime:** Node 22+ for development and the MCP server (Windows Node
  through WSL interop on this NAT setup). AE 26.5 CEP: Node 17.7.2, Chromium
  99, CEP API 12.0.1 — bundle the bridge for `node16` and the panel for
  `chrome99`.
- **Dependencies:** `@modelcontextprotocol/sdk`, `ws`, `jpeg-js`, `esbuild`,
  `typescript`, `prettier`; exact versions locked. No UI framework.
- **Tests:** Node's built-in test runner; CI on Ubuntu and Windows.

Layout and commands: see `AGENTS.md`.

---

## 8. Testing model

Every stage uses three kinds of checks. A stage is **not done** until all
three pass for its checkpoint.

| Kind            | What                                                                              | Runs                                       |
| --------------- | --------------------------------------------------------------------------------- | ------------------------------------------ |
| 🤖 Automatic    | Unit, contract, validator, compiler, fake-AE tests                                | Every change, no AE needed, `npm test`     |
| 🎬 Real AE      | JSX harnesses and scripted MCP sessions against real AE 2026 (2027 also accepted) | Each checkpoint and when host code changes |
| 👀 Owner review | The owner looks at results in AE and approves                                     | Checkpoints marked 👀                      |

Rules:

- Fake-AE success never counts as done. The real-AE test must pass too.
- One owner “ready” is enough authorization for the current AE session; tests
  use isolated marked scratch comps in the open project, never existing
  artwork. Owner-project checks use a permitted **copy**.
- Prompt checks store the prompt, plan, results and a render in ignored
  `tests/results/` and a one-line result in the stage's checkpoint. Prompt suites live
  in `ae-bridge-verification` → `references/prompt-suites.md`.
- Each checkpoint that passes gets a commit and a Git tag `stage-N`.

Quality labels for visual results (owner rating):
`Unusable` / `Rough but recognizable` / `Usable starting point` / `Strong`.

---

## 9. Roadmap

Order is strict: do not start a stage until the previous checkpoint passes.
Sizes: S (an evening), M (a few sessions), L (a week+ of spare time).

Order after Stage 11 (set 2026-11-09): owner actions, then templates, then
more primitives. Reason: the engine is already safe and broad. The open risk
is that results look amateur (§10), and general AE control is where
Higgsfield, the open-source servers and Adobe compete. The owner's scripts and
taste are what no other tool has, and one action call replaces dozens of
hand-written key operations. New primitives (Stage 14) are added because an
action, a template or a recreation needs them, not to widen coverage.

Reordered 2026-11-20 by the owner: Stage 14 (shape, text and effect
features) runs before Stage 13 (templates). Reason: the owner wants the
primitives first, and draw-on templates already depend on Stage 14's trim
paths. The order is now 12, 14, 13, 15.

### Shipped

| Stage  | Tag        | Delivered                                                                                                        |
| ------ | ---------- | ---------------------------------------------------------------------------------------------------------------- |
| 0      | `stage-0`  | Verified foundation: WSL↔Windows transport, IDs, frame render, undo (D1–D6)                                      |
| 1      | `stage-1`  | Typed AE engine: bridge, pairing, panel install, low-level batch, revisions, recovery                            |
| 2      | `stage-2`  | EditPlan v1: nineteen operations, validator, compiler, executor, fake AE                                         |
| 3      | `stage-3`  | MCP server, usage guide, audit log                                                                               |
| 4      | `stage-4`  | Editing: `stagger`, key retiming, `ae_explain_comp`, `ae_list_comps`, paged inspection                           |
| 5      | `stage-5`  | Self-check: `ae_render_frame`, `Check:` warnings, self-check guide                                               |
| 7      | `stage-7`  | Scenes: SceneSpec, `ae_build_scene`, curves, rigs, image import, text fit                                        |
| 8      | —          | Hardening: build check, cancel, large comps, log rotation, uninstall (desktop checks waived)                     |
| 9      | `stage-9`  | Image recreation: `ae_compare_frames`, recreation guide                                                          |
| 9b-1–4 | —          | Scene fixes, effect catalog, effect operations, layer switches and track mattes                                  |
| 10     | `stage-10` | Efficiency: compact schemas, lean panel session, live progress, −69% tokens                                      |
| Panel  | —          | Chat panel with Claude Code backend, redesign, model/thinking menus, `+` attachments, lean polish (11-0)         |
| 11     | `stage-11` | Panel finish: API-key backend (D10), decluttered layout, plain replies; S3 10/10 through the panel               |
| —      | —          | Markers: `addMarkers`, `removeOwnedMarkers` (owner request 2026-11-18, for beat grids from video-scripts)        |
| 12     | `stage-12` | Owner actions: `autocarousel.create`, `cascade.create`, `proxrig.create`, owner-tools guide; leaner panel prompt |
| 14     | `stage-14` | Trim paths, roundness, colour keys, text tracking/justify, SceneSpec effects, effects guide                      |
| —      | —          | OpenTable fix list (2026-11-24/25): cross-comp copies, measure, recolor, fitFont, expressions, presets (D11–D17) |
| —      | —          | `placeComp`: place an existing comp as a layer in another comp (owner request 2026-11-25)                        |

Rules for all of these are in `ae-motion-contracts`. Stage 6 was never used.

### Fix list from the Codex explainer test (next)

The owner's explainer recreation test (2026-11-25/26): a 28 s "Codex" ad
(843 frames) rebuilt in AE 2026 from collected assets, then matched to the
reference by measuring every frame. Material: `Desktop\Explainer Test`
(`GAPS.md`, `03_Checks\side-by-side.mp4`, `scorecard.txt`); prototype scripts
in the ignored `.local/explainer/` (`measure.py`, `compare.py`,
`scorecard.py`, `render-frames.mjs`, `upscale-check.mjs`). The guide rule
"video references: every frame" shipped (3a59252). Fix like the OpenTable
list: Gemini builds from a brief, another model reviews, Claude verifies in
real AE (pin VLC first), commits.

- [ ] **Reference measurement tool** (most valuable): extract every frame of a
      reference video, measure element boxes, colours, opacity and cut frames
      per frame, render and measure the comp the same way, report
      per-element deltas, cut alignment and motion curves. It is what made the
      matching and easing work; one frame's `similarity` stays ~93–96 on plain
      backgrounds while sizes, positions and timing are clearly off. Busy UI
      frames need element pairing beyond blob matching.
- [ ] **Upscale warning:** a `Check:` when an image layer is drawn larger than
      its source pixels at any frame (world box vs source size). Missed PNG
      zooms of ×4.8–4.95 in the test.
- [ ] **SVG import** (icons and logos stay sharp at any zoom); today
      `createImage` takes PNG/JPEG only.
- [ ] **UI-layer stack import:** place a `site.mjs elements` export
      (`manifest.json` + layer PNGs) as a positioned layer stack in one step.
- [ ] **Text animators:** per-character/word opacity, blur, colour and offset
      ranges (typing, word-by-word reveals, fading line ends, per-letter blur);
      today faked with duplicate text layers and Linear Wipe.
- [ ] **`setKeyframes` replace option:** it merges, so stale keys at other
      frames stay until an explicit `removeKeyframes`.
- [ ] **Custom eases on `setEffectKeys`** (as `setKeyframes` has).
- [ ] **Motion blur switch** for layers and the comp.
- [ ] **`effectRef` scope:** refs must be unique across a whole plan; allow
      per-layer reuse or say so in the error hint.
- [ ] **`centerAnchor`** refuses keyed Scale even after `removeKeyframes` on
      Scale earlier in the same plan.
- [ ] **`Check:` noise:** "invisible (opacity 0)" on intentional exit fades
      at a layer's out point.
- Outside this repo (`video-scripts` asset tools): pad element exports by
  their CSS shadow so glows are not cut off (hard edges); HTML mocks carry
  the mock's sizes, so measure UI parts against the reference before
  building; Gemini's image tool generates at most 1376 px wide, so photo
  backgrounds soften when zoomed.

### Fix list from video-scripts sessions (2026-11-30 to 2026-12-07)

Found in the owner's real builds (OpenTable blobs, Base44 recreation) and
not covered above. Error-message items are cheap; fix them first.

- [ ] **No recovery after an AE restart:** with the panel still open from the
      old session, every call, `ae_status` included, fails with
      `HOST_EXCEPTION "Object is invalid"` (`aeDetail: Host line 9001`) until
      the owner closes and reopens the panel. Seen on 2026-12-05 and in the
      Base44 session. Recover on its own, or at least report
      `AE_NOT_CONNECTED` with the "reopen the panel" recovery steps.
- [ ] **Colorama errors name the wrong operation:** `addEffect` "APC
      Colorama" with `outputCycle` fails with "Invalid params for
      applyPreset" (the internal step), and no message says which param is
      wrong. `"Use Preset Palette": "Sunset"` failed with only "Invalid
      params for addEffect". Name the operation the plan used, the param, and
      the allowed values.
- [ ] **`autocarousel.create` refuses nulls:** 10 card nulls (each carrying
      its card's layers) were refused with "Select at least four unlocked 2D
      visual layers", which does not say why. The workaround was 0 %-fill
      card-sized shape stand-ins with the children re-parented. Accept nulls,
      or say "nulls are not accepted" in the error.
- [ ] **That refusal reported `status: partial`, `partialChanges: true`**
      with `completedOperations: 0`, so the agent had to re-inspect to learn
      nothing changed. Report a clean error when the action threw before
      changing anything.
- [ ] **One UNSUPPORTED message for three causes:** `setKeyframes` on Scale
      failed with "Expressions, separated Position and roving keys are not
      writable" (`plan-validator.ts`). Say which one applies to that
      property, and on an expression name the property.
- [ ] **`ae_inspect_layers` too large:** one call on the 7-layer "Blobs" comp
      returned 55 k characters, over the client's tool-result limit, so it
      was spilled to a file. Add a `fields` filter (e.g. no vectors) or a
      size cap with paging, like `ae_explain_comp` has.

### Stage 13 — Template library v1 (M–L)

Goal: good-looking motion from the owner's taste.

A template step may be an owner action (it is an EditPlan operation), so
"typewriter" or "stagger entrance" can use the owner's script once its action
is listed. Draw-on templates (trim paths) wait for Stage 14.

- [ ] Template format (§4.1), expansion engine, parameter validation.
- [ ] `ae_list_templates`, `ae_apply_template`, `ae_save_template` (draft
      until approved).
- [ ] Recipe capture: `ae_save_template` measures selected animated layers in
      the owner's own finished projects (keys, easing, distance, duration,
      stagger) into a draft template. Read-only on the source project.
- [ ] First 8 templates, captured from the owner's projects where possible:
      slide+fade in, pop with overshoot, stagger entrance, typewriter,
      scale-in, continuous spin loop, logo reveal, lower third, with exit
      variants where they make sense.
- [ ] Preview render (short PNG strip or GIF) per template, stored with it.
- [ ] Guide resource "motion basics": when to use which template, timing
      conventions, stagger rules.

Tests: 🤖 deterministic expansion and parameter bounds; 🎬 each template on
short text, long text, a shape, and at 24/30/60 fps; 👀 the owner reviews every
template's motion — **the most important review in the project**.

**Checkpoint 13 (open):** all 8 templates approved by the owner; then tag
`stage-13`.

### Stage 15 — Video recreation decision (research)

Two experiment runs (2026-10-26 and, with effects and mattes, 2026-10-27;
comps "S12 Clip1–3" and "S12b Clip1–3") rebuilt three clips from 10 fps
contact sheets with one `ae_build_scene` plus a few plans: landmark
similarity 95.7–99.4, every landmark equal or better in the rerun. Timing is
the easy part (ffmpeg scene detection finds only hard cuts); the gap is native
features — true trim-path draw-on, keyed colours, roundness, cursors — which
Stage 14 adds.

Codex explainer test (2026-11-26): a full 28 s ad rebuilt and matched with
every-frame measurement. Cut frames now land exactly; median element error
fell from 19–138 px to 1–17 px in the text scenes. What made it work was
measuring every reference frame (positions, sizes, cuts, typing states) and
the comp the same way, not the builder model; it needs the measurement tool
from the fix list above to be usable without hand-written scripts.

**Checkpoint 15 (open):** after Stage 14, rerun the clips and write the
owner's decision here: continue (with a new stage plan), park, or drop.

### Backlog (fix when a stage touches the area)

- OpenTable owner-project build (2026-11-23, prompt suites "Owner-project
  builds"): `ae_render_frame` returns corrupt PNGs (IDAT "chunk too big")
  once a frame's PNG reaches about 100 KB (photo-heavy UI at 512 px, or six
  frames in one call); 384 px and one frame per call worked. Fixed
  2026-11-24 (stdout relay in the WSL launchers, D13). Rect size and roundness can't be keyed. No 3D layers or camera.
- OpenTable fix list leftovers: its suites ran on AE 26.5 only; render
  cancel between frames is unit-tested only (bridge reconnect after a real
  AE restart failed in use: see the video-scripts fix list).
- Shapes: `setStroke` has no line cap or join (the Coeh logo uses round caps).
- Effects guide: add a soft ambient-light recipe (blurred soft shape, not Glow
  on an opaque fill); Gemini builds made the effect still's glow a hard
  ellipse.
- agy clients: quote effect-param object keys and break on tool replies over
  about 1 MB; brief agy builders to render one frame at 512 px or less and
  compare with `image: false`.
- Owner actions: AutoCarousel's `path` shape and ProxRig's pose reaction need
  a path-layer or pose-layer parameter; rig controls are `Pseudo/...` effects
  that later plans cannot edit (settings are chosen at create). Next
  candidates: Path+, Bounds+ (§11 question 3).
- Tokens (Checkpoint 12 study, `.local/stage-12/token-study/report.md`):
  pre-loading the inspected comp into the panel request (~14k per request)
  and compacting inspect/apply results (~3–12k) are not done yet.
- Text: one style per text layer; `createText` positions the baseline, so
  "centered" text needs an anchor from the inspected `sourceRect`;
  `ae_build_scene` text estimates run ~25% large at 125–165 px.
- Shapes: no rotation on SceneSpec elements, no feather or blur on shapes.
- The 100-element SceneSpec cap is hit by dense frames (a month calendar).
- The off-screen check reported a correctly placed rescaled image as 43%
  visible.
- `ae_compare_frames` cannot read `\\wsl.localhost` paths.
- Selection click order is not inspected (`stagger` offers stack orders and
  `given`; `panelContext` already reads click order).
- Run S3/S4 from a second MCP client (Codex or Gemini CLI).
- S7 motion polish (bicycle pedalling) and an optional owner curve set.
- Waived Stage 8 desktop checks: panel restart and bridge loss, AE kill
  mid-plan, the panel Cancel click, a 1-hour 50-plan session. Run them if a
  failure points there.

### Later (not scheduled)

- **Public release.** Let others install it for free: public repository with
  a licence, a Windows-native install (no WSL), a signed panel package and a
  published MCP server; users bring their own AI client. Needs an owner
  decision first.
- Reference adaptation: reuse a reference's structure with the owner's text,
  logo, and colors.
- Restricted expressions (wiggle, loopOut, time-based rotation).
- More rigs, more templates.
- **Ideas seen in other AE MCP servers** (reviewed 2026-11-16:
  `a-y-ibrahim/after-effects-mcp`; ideas only, no code, per §1.1). Each would
  be a typed, validated operation with fake and real-AE tests:
  - Audio-reactive keys: the server analyses a WAV file from a user-selected
    folder (amplitude per frame, optional beat detection) and the plan writes
    ordinary keys on a chosen property. Analysis only, no audio generation.
  - Data-driven keys: keys built from a CSV/JSON series for chart-style
    animation, within the existing key limits.
  - Animation presets (`.ffx`) from a user-selected folder. A preset can carry
    expressions and third-party effects, so this needs the same decision as
    AI-written expressions plus a readback that refuses what the catalog does
    not know.

  Already covered here, so not adopted: frame render-back (`ae_render_frame`,
  1–6 frames), the panel/server version check (`BUILD_ID`), per-request IDs
  and one undo step. Out by §1.3: cameras, macOS, raw ExtendScript.

- Specialized agents (Director, Designer, Reviewer) on the same core. Only one
  agent ever writes to AE; the others produce plans or structured feedback.

---

## 10. Risks

| Risk                                   | Impact                      | Mitigation                                                             |
| -------------------------------------- | --------------------------- | ---------------------------------------------------------------------- |
| `addProperty` wrong matchName hangs AE | AE freezes                  | Only verified matchNames and the captured effect catalog               |
| AI writes invalid plans often          | Bad UX, wasted usage        | Stage 10: compact schemas, clear hints, guide examples, dry run        |
| Token cost per task too high           | Owner's usage runs out      | Stage 10 budgets and measurement                                       |
| Generated scenes look amateur          | Low value                   | Owner actions and the template library, with owner approval gates      |
| Others ship general AE control         | The engine alone is no edge | Stages 12–13 first: the owner's scripts and taste, not more primitives |
| Render is slow                         | Self-check is slow          | Downscale, render only key frames, limit per task                      |
| Vision coordinates imprecise           | Weak recreation             | `ae_compare_frames` regions; add CV helpers only when needed           |
| Scope creep                            | Nothing finishes            | Strict stage order; Backlog and Later lists; non-goals                 |

## 11. Open questions (answer when the stage needs them)

1. Which MCP clients to officially document besides Claude Code?
2. Where do templates live for use across projects — repo only, or also a
   user folder? (Stage 13)
3. Which owner scripts become owner actions after the first three (Stage 12
   proposes Path+, Bounds+)?
4. Which 10–20 SaaS moves should be captured as the first templates? (Stage 13)
5. Should the project become public and free to install? (Later)
6. Wording of a stopped plan chip in the panel ("outcome unknown" or keep
   "Stopped."): owner decision pending.
7. The effect catalog was captured in AE 2027 (`scripts/capture-effects.mjs`
   requires 2027; the catalog is per-version data). Decide whether to
   recapture it in AE 2026, the working version.

## 12. Next action

The Codex explainer fix list (§9), starting with the reference measurement
tool and the upscale warning; then Stage 13 templates, starting with the
template format and expansion engine.
Checkpoint 14 passed 2026-11-20 (run by Claude; the owner delegated the
ratings and asked for strong builder models): rebuilt in AE 27.0x78, landmark
similarity vs the earlier pre-Stage-14 builds:

| Reference      | Stage 14 build                   | Earlier build                    | Builder                |
| -------------- | -------------------------------- | -------------------------------- | ---------------------- |
| Effect still   | 95.9                             | 95.2                             | Claude Opus 5.5 medium |
| Title entrance | 98.9 / 98.8 / 98.9               | 98.8 / 98.5 / 98.8               | Claude Opus 5.5 medium |
| Explainer      | 99.0 / 97.6 / 98.4 / 98.9 / 99.0 | 98.9 / 98.8 / 96.7 / 98.8 / 98.9 | Claude Opus 5.5 medium |
| Coeh logo      | 99.4 / 98.1 / 99.5 / 99.1        | 99.1 / 97.6 / 99.4 / 99.2        | Gemini 4 Neon medium   |

Landmark frames were re-picked, so rows compare by position. Comps `S14b …`
are in the open unsaved project (`S14 …` are the weaker Gemini Hydrogen
builds). The run found and fixed plans being refused in comps with trim
paths (e1cc22c). Left from Stage 11 (not blocking): a live API-key request if
the owner ever supplies a key, verifying that Stop through `wsl.exe` really
ends the Windows process, and self-check cases 1–2 through the panel.
