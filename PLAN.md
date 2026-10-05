# AE Motion Agent — Plan

Current stage: **Stage 1 — Foundation and the AE engine, no AI.**
**Checkpoint 0 passed** in real AE 2026 on 2026-10-04, including the owner's
single-Ctrl+Z check and read-only verification. Stage 1 transport/read-only
foundation and the low-level batch/state-fencing implementation are in place.
Automatic safety tests, 46 real-AE batch checks and production CEP mutation
readback pass. Owner-confirmed one-step undo and read-only cleanup verification
also pass. Native panel sizing and managed/abrupt bridge recovery pass.
Checkpoint 1 still requires an owner-performed normal AE restart and read-only
new-session verification; the agent never exits or kills AE. No usable AI
product yet.
Target: Windows 11 + **Adobe After Effects 2026**, developed from WSL.
Quality target: editable, good-looking, approximately correct motion graphics,
not pixel-perfect reconstruction.

This file is the single source of truth for scope, architecture, stages,
checkpoints, and tests. Keep it current: mark finished work, and when a stage
ships, replace its task checklist with the resulting contract (rules,
interfaces, tests, open items). Git history records how we got there.

---

## 1. What we are building

A local **MCP server that lets any AI agent control After Effects safely**.
You talk to Claude Code, Codex, Gemini CLI, Cursor, or another MCP client; the
AI plans the work; this project checks the plan and executes it in After
Effects as native, editable layers and keyframes.

```text
You: "Make HELLO slide up over 15 frames, then stagger the three icons in."
  -> AI agent (any MCP client) understands and writes a structured plan
  -> AE Motion Agent MCP server validates the plan
  -> compiler turns it into one safe AE batch
  -> bridge sends it to the AE panel
  -> After Effects executes it inside one undo group
  -> result, layer IDs and optional preview frame go back to the AI
  -> AI reports, or makes a bounded correction
```

### 1.1 Confirmed decisions

These were decided during planning and should not be reopened without a
concrete reason recorded in this file.

| Decision             | Choice                                                                                                                                                                         |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Product shape        | Local tool for the owner first; a product/service may come later                                                                                                               |
| Scope of AI          | The AI **controls After Effects only**. No AI image or video generation                                                                                                        |
| Agent                | No custom agent runtime or chat panel at first. Any MCP client is the agent                                                                                                    |
| Code reuse           | Own `figma-to-ae` code may be reused after Stage 0 verifies it. Third-party GitHub projects are **reference only**: read for ideas, never copy code                            |
| Execution safety     | The AI never sends raw ExtendScript. It sends validated plans compiled by our code                                                                                             |
| Undo                 | Each applied plan is one AE undo group, so one Ctrl+Z reverts it                                                                                                               |
| Quality source       | A template library tuned by the owner's motion-design taste                                                                                                                    |
| Video recreation     | Research experiment at the end, not a promised feature                                                                                                                         |
| Platform             | Windows + AE 2026 only until v1.0                                                                                                                                              |
| Desktop test consent | One owner “ready” authorizes the current AE session. No repeated prompt or empty/clean/unsaved-project gate; tests isolate marked scratch comps and preserve existing artwork. |

### 1.2 How we differ from existing tools

Existing options (for example Higgsfield's MCP + AE plugin, and several
open-source AE MCP servers) prove the idea works. Higgsfield centres on its AI
generation models; most open-source servers let the AI run arbitrary scripts.
This project competes on depth of AE control:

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

### 1.3 Non-goals (until explicitly added)

- AI image, video, audio, or voice generation.
- A custom chat UI, custom agent loop, or multi-provider model abstraction.
- macOS, multiple AE versions, cross-platform packaging.
- 3D scenes, cameras, lights, camera solving.
- Inverse kinematics, complex character systems (simple template rigs only).
- Third-party plugin automation (Element 3D, Trapcode, etc.).
- Pixel-perfect recreation, exact easing recovery, exact font identification.
- Cloud rendering or a hosted service (Adobe licensing must be researched
  before this is ever considered).
- Copying code from third-party AE MCP projects.

---

## 2. User modes (in build order)

| Mode             | Example                                                | Stage           |
| ---------------- | ------------------------------------------------------ | --------------- |
| Inspect          | "What is in this comp? Which layers have expressions?" | 3–4             |
| Simple create    | "Create HELLO and slide it up over 15 frames"          | 3               |
| Edit existing    | "Stagger the selected layers by 2 frames"              | 4               |
| Self-check       | "Render frame 30 and fix anything off-screen"          | 5               |
| Template motion  | "Pop in the logo with a bounce, then a lower third"    | 6               |
| Scene generation | "5-second kinetic typography intro, blue palette"      | 7               |
| Image recreation | "Rebuild this style frame in AE"                       | 9               |
| Video recreation | "Roughly recreate this 4-second clip"                  | 10 (experiment) |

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
 ┌────────────── WSL / Windows ───────────────┐
 │ MCP client (Claude Code, Codex, Gemini...) │
 └───────────────────┬────────────────────────┘
                     │ MCP (stdio)
 ┌───────────────────▼────────────────────────┐
 │ apps/mcp-server  (Node 22, TypeScript)     │
 │  - tool definitions (from shared schemas)  │
 │  - validator  - compiler  - template store │
 │  - audit log  - limits                     │
 └───────────────────┬────────────────────────┘
                     │ WebSocket, 127.0.0.1 only, paired token
 ┌───────────────────▼────────────────────────┐
 │ apps/ae-panel  (CEP extension in AE 2026)  │
 │  - bundled bridge (CEP Node)               │
 │  - passive panel: "● Connected", last task │
 │  - calls host with validated batch only    │
 └───────────────────┬────────────────────────┘
                     │ CSInterface.evalScript (fixed entry point)
 ┌───────────────────▼────────────────────────┐
 │ apps/ae-panel/jsx/host.jsx  (ES3)          │
 │  - $.global.AEMotionAgent.execute(request) │
 │  - whitelist of operations, one undo group │
 │  - structured results and errors           │
 └───────────────────┬────────────────────────┘
                     ▼
               After Effects 2026
```

Responsibilities:

| Layer               | Does                                                                          | Never does                                             |
| ------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------ |
| AI agent (external) | Understands requests, inspects, writes plans, picks templates, judges renders | Send raw scripts; bypass validation                    |
| MCP server          | Exposes tools, validates, compiles, enforces limits, logs, stores templates   | Contain AE host code; call AI models                   |
| Bridge              | Transport, pairing, health, timeouts, request IDs                             | Interpret plans; retry mutations silently              |
| AE panel            | Shows connection state, forwards validated batches                            | Plan anything; expose settings the user must configure |
| Host JSX            | Execute whitelisted operations in AE; return structured results               | `eval` received code; call network; decide design      |

### 3.2 Why MCP is the only public interface

- Every modern AI client supports it, so we build one interface.
- The internal core (validator, compiler, executor) is plain TypeScript with a
  direct API; MCP is a thin adapter on top. Tests call the core directly.
- A custom panel chat or own agent can be added later on the same core.

### 3.3 WSL ↔ Windows boundary (Stage 0 spike)

The MCP client usually runs in WSL; AE and its CEP bridge run on Windows.
The MCP server must reach the bridge on Windows `127.0.0.1`. Options to test:

1. MCP server runs in WSL and connects to Windows loopback (works with WSL
   mirrored networking; not with default NAT mode).
2. MCP client launches the server with Windows `node.exe` through WSL interop
   (stdio still works; server lives on the Windows side of the network).
3. Server connects through the Windows host IP from WSL (requires the bridge to
   bind beyond loopback — **rejected** for security unless nothing else works).

Pick one in Stage 0 and record it in §3.5.

### 3.4 Reuse from `figma-to-ae` (verify first, then copy deliberately)

`figma-to-ae` already solved the connection problem. Its visual-conversion
fidelity is unfinished, but this project does not need that part.

| Candidate part                                               | figma-to-ae location                                     | Plan                                            |
| ------------------------------------------------------------ | -------------------------------------------------------- | ----------------------------------------------- |
| CEP panel scaffold, manifest, installer                      | `apps/ae-panel/CSXS`, `scripts/install-ae-extension.mjs` | Copy, rename bundle IDs, new namespace          |
| Bundled CEP bridge startup/reuse                             | `apps/ae-panel/src/bridge`                               | Copy, new port, keep authenticated handshake    |
| Loopback WebSocket routing, pairing                          | `apps/bridge-service/src`, `scripts/session-token.mjs`   | Copy, simplify (one client type: MCP server)    |
| Envelope protocol + validators                               | `packages/protocol`                                      | Copy the envelope/versioning; new message types |
| Restricted JSON parser, whitelist entry                      | `apps/ae-panel/jsx/hostscript.jsx`                       | Copy the safe entry pattern; new operations     |
| Frame render (`saveFrameToPng`)                              | host JSX + R44 probes                                    | Copy after Stage 0 confirms on AE 2026          |
| Visual diff (alpha-aware PNG compare)                        | `packages/visual-diff`                                   | Copy for Stage 5/9 comparisons                  |
| Real-AE test runner                                          | `scripts/run-ae-host-tests.mjs`, `tests/host/*.jsx`      | Copy the harness pattern                        |
| Figma serializer, conversion core, SVG parser, font resolver | `packages/*`                                             | **Do not copy** (Figma-specific)                |

Rules: copy only what Stage 0 proves works, strip Figma concepts, give
everything new names (`AEMotionAgent`), a new port, and new ownership tags so
both tools can be installed side by side. Record the source commit of copied
code in the commit message.

### 3.5 Architecture decisions log

Fill in during Stage 0–1. Each entry: decision, alternatives, evidence.

| #   | Topic                        | Decision                                                                                                                                                                                    | Evidence                                                                                                                                                                                                                                                                                                                      |
| --- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | WSL ↔ Windows transport      | Windows Node 22+ launched through WSL interop; keep the bridge on Windows loopback.                                                                                                         | 2026-10-04: WSL NAT direct loopback returned `ECONNREFUSED`. Windows Node 22.23.3 stdio plus authenticated Node → CEP → AE requests, native mutations and readback passed in the owner-confirmed interactive session.                                                                                                         |
| D2  | Bridge port                  | `38422`, loopback only                                                                                                                                                                      | Verified on Windows `127.0.0.1:38422`; distinct from figma-to-ae's `38421`. Correct pairing accepted; incorrect pairing rejected in the live CEP bridge.                                                                                                                                                                      |
| D3  | Layer identity               | Native `Layer.id` and `project.layerByID()`, scoped to the current project. Precompose replaces moved-layer IDs; return new IDs and invalidate stale references.                            | AE 26.5x89: reorder preserves IDs, duplicate creates a distinct ID, precompose creates a new moved-layer ID and old-ID lookup returns null. Resulting layer/comp IDs and nested membership survived save/reopen of an owned scratch AEP.                                                                                      |
| D4  | Frame render method          | `saveFrameToPng`; await and verify complete PNGs outside JSX before returning images or cleaning up.                                                                                        | Three 1920×1080 frames (0/15/30) passed CRC, decoding and content checks. The API returned before files existed. End-to-end polling/decoding/pixel checks took 464/486/476 ms; the host call did not wait for rendering.                                                                                                      |
| D5  | "Undo last" tool feasibility | Manual Ctrl+Z only for now. `ae_undo_last` returns instructions, never executes a generic Undo or claims it undid a plan.                                                                   | Live CEP lookup resolved generic `Undo` to 2371 but the task-specific Undo name to 0. A safe task-bound undo mechanism was not established; no command was executed. Balanced grouping passed instrumented tests. Owner confirmed one Ctrl+Z removed the fixture; live readback verified zero project and render-queue items. |
| D6  | Code reused from figma-to-ae | Adapt the verified CEP/bridge/envelope/runner patterns and PNG decoder; copy production code only after Checkpoint 0. Rewrite Figma-specific routing, operations, ownership and validation. | Source `747a56d6236d2aa8498859fc7c8324dc44772c29`: 442 Node tests, 7 core/18 bridge smoke checks, 12/12 AE host harnesses, live CEP startup/authentication, native-operation readback and three complete PNGs passed. Use the no-eval host entry pattern, not an unchecked verbatim JSON parser.                              |

---

## 4. Contracts

All contracts live in one package (`packages/contracts`) as TypeScript types
plus runtime validators. MCP tool schemas, docs, and tests are generated from
or checked against them. Every contract carries `schemaVersion`.

### 4.1 Identity and addressing

- **Layers:** addressed by native `Layer.id` and `app.project.layerByID()`,
  verified on AE 26.5. IDs are scoped to the current project; index and name
  are display hints only. Reorder preserves IDs, duplicates receive new IDs,
  and save/reopen preserves the resulting IDs. **Precompose replaces moved
  layers' IDs.** Return the new IDs and invalidate stale references/revisions;
  subsequent plans inspect again rather than recover targets by name. A stale
  or missing ID fails with `LAYER_NOT_FOUND`, never "closest match".
- **Comps / items:** addressed by `item.id`.
- **Properties:** addressed by **matchName paths**, never localized display
  names. Example: `["ADBE Transform Group", "ADBE Position"]`. The compiler
  owns a table of friendly aliases → matchName paths (`position`, `scale`,
  `rotation`, `opacity`, `anchorPoint`, `fill.color`, `text.sourceText`...).
- **Separated dimensions:** if Position has separated X/Y, the compiler targets
  `ADBE Position_0`/`_1` or refuses with a clear error; never write the wrong
  property silently.
- **Time:** plans use **frames** (integers). The host converts with
  `comp.frameDuration`. Comp frame rate is always read, never assumed.

### 4.2 Ownership marker

Layers created by this tool get a marker in the layer comment:
`AEMotionAgent:v1 task=<taskId> tpl=<templateId?>`. Rules:

- Created layers are always marked; user layers are never re-marked.
- Existing non-owned comment text is preserved.
- "Remove what the agent created" only touches marked layers.
- Editing user layers is allowed only through explicit edit operations the
  user asked for, inside the undo group.

### 4.3 EditPlan (Stage 2)

The unit the AI submits for create/edit work.

```json
{
  "schemaVersion": 1,
  "target": { "compId": 12, "expectRevision": "r1-inspected" },
  "intent": "Create HELLO and slide it up over 15 frames",
  "assumptions": ["Using active comp 'Main' 1920x1080 30fps"],
  "operations": [
    {
      "op": "createText",
      "ref": "t1",
      "text": "HELLO",
      "style": { "font": "Inter-Bold", "size": 120, "fill": "#FFFFFF" },
      "position": [960, 700]
    },
    {
      "op": "setKeyframes",
      "layer": { "ref": "t1" },
      "property": "position",
      "keys": [
        { "frame": 0, "value": [960, 700], "ease": "easeOut" },
        { "frame": 15, "value": [960, 500], "ease": "easeIn" }
      ]
    }
  ]
}
```

- `ref` names layers created in the same plan; `{ "id": 431 }` addresses
  existing layers.
- `expectRevision` (from the last inspect) lets the host reject a plan built
  against stale state (`STALE_STATE`).
- Operation set v1: `createText`, `createShape` (rect/ellipse/polygon/path),
  `createNull`, `createSolid`, `setProperty`, `setKeyframes`, `removeKeyframes`,
  `setText`, `setTextStyle`, `setFill`, `setStroke`, `setParent`, `setOrder`,
  `setTiming` (in/out/start), `rename`, `duplicate`, `delete` (owned layers
  only unless the user explicitly asked), `createComp`, `precompose`.
- Later additions: `applyTemplate`, `setExpression` (restricted list),
  `offsetKeys`, `scaleKeyTiming`, `stagger`.
- Ease classes: `linear`, `hold`, `ease`, `easeIn`, `easeOut`, plus
  `custom` (speed/influence) for templates.

### 4.4 SceneSpec (Stage 7)

Declarative description of a whole scene, compiled into EditPlans.

```text
SceneSpec
- schemaVersion
- comp { name, width, height, frameRate, durationFrames, background }
- palette?, fonts?
- elements[] { id, type(text|shape|null|image|group|rig), name, parentId,
               zOrder, transform, geometry, style, text, asset, confidence,
               fallbackPolicy, source? }
- animations[] { targetId, template? { id, params, startFrame }
               | tracks[] { property, keys[] } }
- metadata { prompt?, reference?, notes[] }
```

### 4.5 Template (Stage 6)

```text
Template
- id, version, name, category (entrance|exit|emphasis|loop|text|rig|layout)
- description (written for the AI: when to use, when not to)
- appliesTo (text|shape|any|group)
- params[] { name, type, default, min, max, description }
- build: operation list with parameter placeholders, relative frames
- preview: path to a reference render (GIF/PNG strip) approved by the owner
- approvedBy / approvedAt (owner approval gate, §Stage 6)
```

Templates are data (JSON), not code. The compiler expands them into plain
EditPlan operations, so they get the same validation as everything else.

### 4.6 ToolResult and errors

```text
ToolResult
- requestId, tool, status (ok|error|partial)
- data, warnings[], changedLayerIds[], createdLayerIds[]
- revision (state token after the call), durationMs
- error? { code, message, aeDetail?, retryable, partialChanges, hint }
```

Initial error codes: `AE_NOT_CONNECTED`, `NO_PROJECT`, `NO_ACTIVE_COMP`,
`COMP_NOT_FOUND`, `LAYER_NOT_FOUND`, `LAYER_LOCKED`, `PROPERTY_NOT_FOUND`,
`PROPERTY_NOT_ANIMATABLE`, `INVALID_VALUE`, `FONT_MISSING`, `STALE_STATE`,
`LIMIT_EXCEEDED`, `VALIDATION_FAILED`, `HOST_EXCEPTION`, `TIMEOUT`,
`RENDER_FAILED`, `UNSUPPORTED`. Transport also uses `AE_BUSY`, `AUTH_FAILED`
and `PROTOCOL_MISMATCH` to distinguish a busy host, pairing refusal and a
mismatched build. Errors name the operation index that failed.

### 4.7 Limits (defaults, configurable)

| Limit                           | Default              |
| ------------------------------- | -------------------- |
| Operations per plan             | 300                  |
| Layers created per plan         | 100                  |
| Keyframes per property per plan | 60                   |
| Comp duration created           | 120 s                |
| Preview renders per task        | 6                    |
| Correction passes per task      | 2                    |
| Bridge request timeout          | 30 s (render: 120 s) |
| Payload size                    | 2 MB                 |

---

### 4.8 Stage 1 low-level host batch (not EditPlan)

`applyBatch.params.batch` contains `schemaVersion: 1`, `taskId`, `summary`,
explicit `compId`, the last inspected opaque `expectRevision`, and a nonempty
`operations` array. It is a developer/core interface, not an AI-facing schema.
The Stage 2 compiler will translate EditPlan into it; no compiler or MCP tools
are implemented in Stage 1.

- Five whitelisted operations: `createText`, `createShape` (rect/ellipse),
  `setProperty`, `setKeyframes`, `removeKeyframes`. New layers use unique
  defined-before-use refs; existing layers use native IDs scoped to the comp.
- Creation requires a name and 2D position. Text requires an installed exact
  PostScript font, size and RGB fill; no substitute/fallback or font download.
  Shapes require a size and RGB fill. Contracts own verified shape matchNames.
- Writes use only the five 2D transform matchName paths (anchor, position,
  scale, Z rotation, opacity). Dimensions/ranges come from the shared table.
  Refuse locked, 3D/camera/light, missing, expression-driven, separated-position
  and roving-key targets rather than guess. Static assignment requires no keys.
- Keys specify integer comp-relative frames, values and explicit temporal
  `linear`/`hold` interpolation. Merge/update preserves unspecified keys;
  removal names exact frames and refuses missing keys. Preflight simulates
  key state in operation order. Frames must be inside the actual comp duration.
  The 60-key budget is cumulative per target/property across the whole batch.
- Node and ES3 validate the same data-only descriptors, references, values and
  budgets. AE additionally preflights all native targets/fonts/timing before
  opening one undo group. Created IDs are recorded immediately; failure stops
  and reports zero-based operation index, completed count, IDs and partial
  changes without rollback. Restore captured layer selection inside the group;
  reach `endUndoGroup` through `finally`, including failure paths.
- Inspections return opaque `r1-` tokens combining host-load nonce, conservative
  project identity epoch, native `Project.revision`, host mutation serial and
  comp/ID/selection/timing signature. Missing native revision fails closed; no
  weak fingerprint-only fallback. AE 26.5 verification confirms stable repeated
  project-wrapper access, unchanged inspect tokens, and invalidation by native
  project edits or host reload. A new host load/session invalidates old
  state; native IDs never recover by name.
- Mutations require a pinned inspected `hostSessionId`. Transport protocol is
  `ae-motion-agent/2`, refusing old read-only builds rather than assuming their
  mutation safety. Reinstall/reopen matching panel and client together.
  Timeouts/disconnects/malformed callbacks mark an already dispatched mutation's
  outcome as uncertain (`partialChanges: true`); explicit pre-dispatch refusals
  remain unchanged. No replay. Request IDs are never evicted within a bridge
  lifetime; capacity exhaustion refuses new work and requires a new session.
- `ae:query` stays read-only. A single owner “ready” authorizes the current AE
  test session, with no repeated prompt or empty/clean/unsaved-project gate.
  Exactly one running AE 2026 and the shared desktop lease remain required.
  Tests create/clean only newly marked scratch comps and verify preservation
  of original item IDs and render-queue count. Fault injection is an ignored,
  fixed test-source copy, not a production operation or runtime switch.
  No project reset/save/close/Undo.

## 5. MCP tools

Names use `ae_` prefix. Descriptions are written for the AI and state when to
use each tool. Keep the set small; prefer one powerful validated tool
(`ae_apply_plan`) over dozens of micro-tools.

| Tool                | Stage | Mutates | Purpose                                                                                                     |
| ------------------- | ----- | ------- | ----------------------------------------------------------------------------------------------------------- |
| `ae_status`         | 3     | no      | Connection, AE version, project open, active comp                                                           |
| `ae_capabilities`   | 3     | no      | Supported operations, properties, ease classes, limits, templates count                                     |
| `ae_inspect_comp`   | 3     | no      | Comp settings + layer tree (ids, names, types, parents, in/out, key counts), `revision`                     |
| `ae_inspect_layers` | 3     | no      | Detailed properties/keyframes/text style for given layer IDs or selection                                   |
| `ae_apply_plan`     | 3     | yes     | Validate + compile + execute an EditPlan in one undo group; `dryRun` option returns the compiled steps only |
| `ae_undo_last`      | 3     | no      | Return manual Ctrl+Z instructions (D5); never dispatch generic Undo or claim the plan was undone            |
| `ae_list_fonts`     | 3     | no      | Installed fonts (PostScript names) for text planning                                                        |
| `ae_render_frame`   | 5     | no*     | Render one or more frames to PNG and return them as images (*writes temp files only)                        |
| `ae_explain_comp`   | 4     | no      | Structured summary: hierarchy, animated properties, expressions, effects, unsupported items                 |
| `ae_list_templates` | 6     | no      | Templates with descriptions and params                                                                      |
| `ae_apply_template` | 6     | yes     | Expand a template onto layers (sugar over `ae_apply_plan`)                                                  |
| `ae_save_template`  | 6     | no**    | Capture owned/selected animation as a new draft template (**writes template store)                          |
| `ae_build_scene`    | 7     | yes     | Validate + compile a SceneSpec into a new comp                                                              |
| `ae_compare_frames` | 9     | no      | Compare a rendered frame with a reference image; return regions of large difference                         |
| `ae_raw_script`     | dev   | yes     | **Developer mode only**, disabled by default, never listed to normal clients, fully logged                  |

MCP **prompts/resources** (Stage 3+): the server also exposes short runtime
guides the AI can read — "how to use this server", "motion basics", "scene
building", "recreation workflow". These are product content kept under
`guides/` and versioned with the server, so every MCP client gets the same
guidance without client-specific skills.

---

## 6. Safety, privacy, and project-protection invariants

1. The AI never sends code; the host executes only whitelisted operations.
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
    matchName can hang AE).

---

## 7. Stack and repository layout

- **Language:** TypeScript (strict) for Node code; ES3 hand-written JSX for the
  AE host (copied, not transpiled — same approach as figma-to-ae).
- **Runtime:** Node 22+ for development and the MCP server; on this WSL NAT
  setup the server runs with Windows Node through interop. AE 26.5 CEP uses
  Node **17.7.2**, Chromium **99.0.4844.84**, and CEP API **12.0.1**. Target
  the CEP bridge at `node16` and panel browser at `chrome99`; never use Node
  22-only APIs in the bundled bridge. JSX remains hand-written ES3.
- **Packages:** npm workspaces with a committed lockfile.
- **Dependencies:** `ws` (loopback bridge), `esbuild` (separate Node/CEP/browser
  bundles), `typescript` (strict checks), Node/ws type definitions, and
  `prettier` (repeatable formatting gate for sources/docs). Exact versions are
  locked; installation audit is clean. `@modelcontextprotocol/sdk` is deferred
  to Stage 3. PNG decode reuse is deferred to Stage 5. No UI framework.
- **Tests:** Node's built-in test runner (`node --test`), like figma-to-ae.

Target layout (create folders only when a stage needs them):

```text
ae-motion-agent/
  AGENTS.md  README.md  PLAN.md  CLAUDE.md  GEMINI.md  .gitignore
  package.json  package-lock.json  tsconfig.json
  apps/
    ae-panel/          CEP extension: CSXS manifest, bridge, UI, jsx/host.jsx
    mcp-server/        MCP adapter (stdio), tool definitions
  packages/
    contracts/         schemas, types, validators, error codes
    core/              validator, compiler, executor, limits, audit log
    templates/         template engine (expansion, params)
    visual/            render handling, frame comparison (Stage 5/9)
  templates/           template JSON + approved preview renders
  guides/              runtime guides exposed as MCP prompts/resources
  tests/
    unit/  contract/  fake-ae/  host/ (real-AE JSX harnesses)  prompts/  fixtures/
  scripts/             build, install panel, run real-AE tests, clean
```

---

## 8. Testing model

Every stage uses three kinds of checks. A stage is **not done** until all
three pass for that stage's checkpoint.

| Kind            | What                                                         | Runs                                       |
| --------------- | ------------------------------------------------------------ | ------------------------------------------ |
| 🤖 Automatic    | Unit, contract, validator, compiler, fake-AE tests           | Every change, no AE needed, `npm test`     |
| 🎬 Real AE      | JSX harnesses and scripted MCP sessions against real AE 2026 | Each checkpoint and when host code changes |
| 👀 Owner review | The owner looks at results in AE and approves                | Checkpoints marked 👀                      |

Rules:

- Fake-AE success never counts as done. The real-AE test must pass too.
- One owner “ready” is enough authorization for the current AE session; do not
  require an empty, clean or unsaved project or repeat the readiness question.
  Tests use isolated marked scratch comps in the open project, never existing
  artwork. The explicit Stage 4 owner check still uses a permitted **copy**.
- Tests that exercise prompts store the prompt, the plan the AI produced, the
  tool results, and a render in `tests/results/` (ignored) and a short summary
  in the stage's evidence note in this file.
- Each checkpoint that passes gets a commit and a Git tag `stage-N`.

Quality labels for visual results (owner rating):
`Unusable` / `Rough but recognizable` / `Usable starting point` / `Strong`.

---

## 9. Stages

Order is strict. **Do not start a stage until the previous checkpoint passes.**
Sizes are relative effort: S (an evening), M (a few sessions), L (a week+ of
spare time).

### Stage 0 — Verified foundation contract

**Checkpoint 0 passed — 2026-10-04, AE 26.5x89.** D1–D6 in §3.5 are the
resulting architecture contract, not pending choices.

Verified evidence:

- **Source isolation:** verification used an ignored archive of figma-to-ae
  commit `747a56d6236d2aa8498859fc7c8324dc44772c29`; its unrelated dirty
  working tree, branch, installed panel and pairing remain untouched.
- **Automatic baseline:** clean `npm ci` (zero audit vulnerabilities),
  typecheck, lint/ES3, format, build, **442 Node tests**, **7 core** and
  **18 bridge smoke tests** passed. **12/12** guarded host harnesses passed
  in real **AE 26.5x89**; these are not whole-frame fidelity certification.
- **Interactive session:** owner confirmed an empty unsaved project. The
  retained test lease matched this probe; read-only readiness confirmed zero
  items, no active comp and an empty render queue before mutation. The live
  authenticated bridge performed Node → CEP → JSX requests and readbacks.
  Incorrect pairing was rejected. WSL uses NAT; the server side must run on
  Windows, not bind the bridge beyond loopback.
- **Runtime:** CEP Node **17.7.2**, Chromium **99.0.4844.84**, API **12.0.1**
  and PlugPlug **12.0.1.2** were read from the actual panel/host. The distinct
  temporary user-level extension works alongside the existing tools.
- **Identity:** native IDs stayed stable on reorder; duplication generated a
  distinct ID. Precompose replaced the moved shape's ID and nullified its old
  lookup; the new ID resolved in the nested comp. Resulting layer/comp IDs and
  membership survived save/reopen of an owned scratch AEP. The split live
  steps completed (setup 40 ms, save 118 ms, reopen 318 ms, cleanup 8 ms);
  the earlier cold-run timeout does not establish an API failure. Identity
  resources were removed before the separate undo fixture was created.
- **Frames:** `saveFrameToPng` returned before each output file existed.
  Outside-host polling, full CRC-valid decoding and foreground checks passed
  at frames **0/15/30**, **1920×1080**. Verified latency including those
  checks: **464/486/476 ms** (test observations, not a performance guarantee).
  Foreground bounds moved exactly 200 px upward by frame 15; frames 15/30
  decoded identically. The rendered HELLO frame was also inspected visually.
- **Undo:** one live host call created an owned comp, HELLO text and position
  keys at frames 0/15. Readback verified 2 keys at 0/0.5 s and the expected
  positions at 30 fps. Owner pressed Ctrl+Z once and reported "gone". Live
  read-only `inspectUndo` returned `fixturePresent: false`, `projectItems: 0`,
  `renderQueueItems: 0`; a second probe confirmed the same AE process and no
  unsaved changes. Generic scripted Undo is never dispatched (D5).
- **Additional automatic checks:** **4/4** temporary checks passed: group
  opens before mutation and closes once; forced failure still closes it and
  does not report success; read-only/unwhitelisted requests do not mutate;
  real PNGs prove the requested animation rather than a stale cached frame.
  Instrumented grouping is not proof of the actual Ctrl+Z behaviour.
- **Safety/cleanup:** only generated scratch resources were saved/reopened;
  no owner artwork, existing tool installation, pairing or network settings
  were changed. After the undo check, verified the temporary bridge stopped,
  removed only its temporary extension and disposable probe code, and released
  only the matching owned desktop lease. Ignored evidence and the verified
  source archive remain local. AE was not killed, reset, closed or auto-saved.

Verification boundaries: these results establish the transport, API and undo
patterns for reuse. They do not certify a new production implementation,
whole-frame fidelity, or future stage behaviour.

### Stage 1 — Foundation and the AE engine, no AI (M–L)

Goal: a clean repo that reliably controls AE through a small typed core.

Tasks:

- [x] npm workspaces, strict TypeScript, build/lint/format/test scripts,
      CI for automatic tests (Ubuntu/Windows, Node 22).
- [x] Adapt verified Stage 1 transport/CEP/runner patterns from figma-to-ae
      (§3.4), namespace `AEMotionAgent`, port `38422`, bundle
      `local.ae-motion-agent`; no Figma business logic.
- [x] Passive CEP panel: implemented, browser-stub tested and installed;
      authenticated production CEP-to-host queries pass. Connection/error/last
      task UI has no settings. Native minimum/default/wide visual review passes.
- [x] Panel installer script (user-level CEP folder; update only our own
      extension; side by side with figma-to-ae), including pairing and duplicate
      bundle refusal.
- [x] Host entry `$.global.AEMotionAgent.execute(json)`: restricted JSON parse,
      whitelist, size limit, structured result; real-AE read-only checks pass.
- [x] Implement low-level `applyBatch` for createText, createShape rect/ellipse,
      setProperty, setKeyframes and removeKeyframes; full preflight, one undo
      group + `finally`, partial-failure reporting. Automatic boundary tests,
      native AE batch and production CEP mutation/detail readback pass.
- [x] Implement opaque revision/state fencing and mandatory mutation session
      pinning. Automatic and real-AE project-wrapper/revision checks pass;
      remaining recovery checks are still part of the checkpoint.
- [x] Node client library in `packages/core`: request IDs, strict correlation,
      timeouts, reconnect before a new request only; never replay.
- [x] Guarded read-only real-AE runner using figma-to-ae's lease pattern and
      the linked shared skill runner. Mutation suite/runner prepared with
      single owner-ready consent and scratch-only isolation; no project-state
      gate. 46/46 native batch and 7/7 context-aware read-only checks pass.
- [x] Run native batch suite and production CEP mutation/readback checks in
      the authorized session. Live stale-session/revision and replay refusals pass.
- [x] Owner-confirmed single-Ctrl+Z and read-only confirmation: HELLO/Card
      and all keys removed; separately created fixture comp stayed empty.
      Exactly owned empty fixture cleaned and matching reservation released.
- [x] Live managed panel/bridge close/reopen and abrupt stop of only the
      verified bridge-owning CEP renderer. Existing client disconnect/reconnect,
      old-session refusal and unchanged native project state pass. AE was not killed.
- [x] Native panel review at minimum/default/wide sizes (180×60, 280×90,
      600×120 CSS pixels): connected/task and missing-comp error states.
      Captured only the panel child; restored review-time geometry/minimization.
      Long errors wrap with vertical scrolling at the minimum size; no real mouse.
- [ ] Owner performs one normal AE restart and reopens the panel. Verify new
      AE PID/host session, old-pin refusal and unchanged new-session state with
      read-only calls. Never automate AE exit or save/close the owner's project.

Tests:

- 🤖 Envelope validation, request/response correlation, timeout, reconnect.
  Defensive `NO_PROJECT` API-null guard uses a native-API boundary stub; never
  reset or close the owner's project to manufacture that unavailable API state.
- 🎬 Create text → 2 position keyframes → read back values → one Ctrl+Z
  reverts the entire batch. A separately prepared test comp is not part of that
  batch and stays empty until ownership-scoped cleanup.
- 🎬 Unicode text (`Ünïcødé ✓ 日本`), 24/30/60 fps comps, 3840×2160 comp.
- 🎬 Failure cases return the right code and leave the project unchanged:
  no active comp, stale layer ID, locked layer, wrong property,
  wrong value type, missing font, AE restarted mid-session, bridge killed.

#### Current Stage 1 foundation contract and verification

- Contracts own the branded/versioned envelope, implemented method parameter
  descriptors, results, error codes and limits. Build inserts only trusted
  contract data into the handwritten ES3 host; no JSX transpilation or eval of
  requests. Raw-script/unknown methods, duplicate JSON keys, prototype keys,
  non-finite numbers and excessive nesting are refused.
- Bridge is authenticated loopback only. Reject browser origins and binary
  messages. One AE panel owns a host session; no newest/closest-host selection.
  Pin the returned host-session ID when addressing previously inspected state;
  mutations require it. Protocol `/2` refuses old read-only bridges.
- One host request in flight. A timeout or requester disconnect does not free
  the busy fence. Late completion releases it without replay; host disconnect
  fails pending calls. Pairing is private installed configuration, not build
  output. Closing the panel stops only its owned bridge.
- Read-only inspection returns native IDs and matchName paths, selection order,
  timing, transform values/keys and basic text style. Normalize 2D array values;
  list installed non-substitute PostScript fonts with bounded paging. Detailed
  whole-project inspection/paging remains Stage 4 work.
- Avoid nested ternaries in ES3: formatters can remove parentheses required by
  AE's parser. Explicit branches plus the ES3 lint gate are required.
- **Automatic:** clean `npm ci`, strict typecheck/build/format/ES3 checks and
  **177 Node tests** (175 cross-platform plus 2 Windows-only native safety-guard
  checks) cover envelopes, pairing, correlation, mutation timeout
  uncertainty, busy/replay/session fences, request-ID capacity, browser lifecycle,
  parser/schema parity, full-batch preflight, revision invalidation, Unicode,
  24/30/60/fractional-fps key timing, indexed shape wrappers, ordered key-state
  simulation, grouping/failure/ownership/selection and native-runner guards.
  Native-API stubs are unit boundary tests, not the Stage 2 fake-AE engine or
  evidence of AE behaviour. Clean locked installation reports zero known
  vulnerabilities. CI is configured; remote results are separate.
- **Real AE 26.5x89, 2026-10-04:** **7/7 read-only checks** pass (status, no active
  comp, missing comp, installed fonts, raw-script refusal, duplicate-key refusal,
  unchanged project/queue/dirty state). The owned desktop lease was released
  after a trusted completion report.
- **Native batch, AE 26.5x89, 2026-10-05:** **46/46** checks pass: stable project
  identity/revisions, Unicode/font/style, native IDs, all five transform paths,
  24/30/60/23.976/29.97-fps timing, key interpolation/removal, rect/ellipse fill,
  full preflight refusals without earlier writes, native-edit/host-reload fences,
  injected partial failure and ownership-scoped cleanup. Original item IDs and
  queue count are preserved. **7/7** revised context-aware read-only checks also
  pass. Only matching completed leases were released; no reset/save/close/Undo.
- **Production CEP, 2026-10-05:** installed the matching `/2` panel and opened
  it through its exactly verified menu command (no guessed command or mouse).
  Windows Node 22 → paired bridge → installed CEP → JSX applied one four-operation
  batch: HELLO slide and Card fade. Native IDs **112/113** in owned comp **100**;
  detail readback confirms two position/opacity keys at frames 0/15 and ownership.
  The prior installed host-session pin is refused (`STALE_STATE`), old revision
  fails without changes, and replaying the request ID is refused before AE.
  Existing artwork was not targeted. The completed manual-review record lives
  in ignored `.local/stage-1/live-undo-session.json`; its reservation is released.
  Private evidence stays ignored. No automated Undo, owner project save/reset/
  close, AE kill or uncertain mutation replay.
- **Manual undo and cleanup, AE 26.5x89, 2026-10-05:** owner confirmed one
  Ctrl+Z removed HELLO/Card while the separately prepared comp remained.
  Same-session production readback proves comp **100** has zero layers, both
  IDs **112/113** fail with `LAYER_NOT_FOUND`, and the old revision is invalidated.
  Then removed only comp **100**, after checking its exact instance comment,
  zero layers/markers, unchanged settings, no uses and no render-queue references.
  Original item IDs and queue count were preserved. Final paired readback returns
  `COMP_NOT_FOUND`, with zero project/queue items. Released only the exactly
  matching completed lease and archived disposable live helpers. Nothing was
  saved, reset or closed; no scripted Undo or uncertain mutation replay.

- **Native panel review, AE 26.5x89, 2026-10-05:** cropped real CEP screenshots
  at 180×60, 280×90 and 600×120 CSS pixels (Windows DPI 120) show readable
  connected/task and missing-comp error states. Long messages wrap and scroll
  vertically at the minimum size; no horizontal clipping. Restored each review's
  child geometry and AE minimization; paired status data/session stay unchanged.
  No desktop/full-AE captures or mouse automation. Private images remain ignored.
- **Live recovery, AE 26.5x89, 2026-10-05:** managed close of only the verified
  floating outer panel stops its bridge. Reopen gives different bridge/host
  session IDs; the same client reconnects only for a new request and refuses the
  old pin with `STALE_STATE`. An abrupt stop of only the proved bridge renderer
  (PID 14280, never a process tree) also passes those checks; AE PID **3752**
  survives and native project status data are identical before/after.
  Initial close of the embedded PlugPlug frame disconnected Node but left stale
  menu-manager state; stopped tests and preserved the lease until correlated
  callback, no-listener/no-renderer and destroyed-root evidence established
  completion. The verified menu closed the stale managed container, then reopened
  normally. Correct managed-outer close passes. No production startup defect was
  established; never close a CEF/PlugPlug child again. Only exact completed leases
  were released. The repeatable project-local `ae-bridge-verification` skill
  provides a guarded native helper and recovery/interactive-reservation workflow.
  A later optional helper-close qualification could not start: baseline returned
  pre-dispatch `AE_NOT_CONNECTED` with no panel/listener. No window/host action
  was sent; the exact held lease was released only after that completed refusal
  was understood. This is not evidence of an AE restart or a dispatched timeout.

✅ **Checkpoint 1 remains pending:** mutation/readback/owner-confirmed one-step
undo, bridge recovery and native panel sizing pass. Only the owner-performed
normal AE restart/new-session check remains. Do not tag `stage-1` or start Stage 2
until its real-AE read-only verification passes.

### Stage 2 — Plan format, validator, compiler, fake AE (M)

Goal: define what the AI will send and make it impossible to send something
unsafe.

Tasks:

- [ ] `packages/contracts`: EditPlan v1 (§4.3), ToolResult, error codes,
      limits, property alias table.
- [ ] Validator: schema, references (`ref` defined before use, IDs exist per
      last inspect), value types per property, ranges, limits, owned-only
      deletes.
- [ ] Compiler: EditPlan → host batch; friendly property aliases → matchName
      paths; frames → times; ease classes → AE KeyframeEase; separated
      dimensions handled.
- [ ] Executor: dry run, execute, map host errors to operation index, build
      ToolResult.
- [ ] Fake AE: in-memory comp/layer model implementing the same host
      interface, with error injection (locked layer, missing layer, timeout).

Tests:

- 🤖 30+ plan cases: valid plans compile deterministically (same input →
  byte-identical batch), invalid plans are rejected with the right code and
  operation index.
- 🤖 Fake AE: every operation, every error path.
- 🎬 5 hand-written plans (text slide, shape pop, opacity fade, parent + move,
  multi-layer) execute correctly in real AE and read back as expected.

✅ **Checkpoint 2:** plans run safely in real AE without any AI. Tag `stage-2`.

### Stage 3 — MCP server: the AI takes control (M)

Goal: Claude Code / Codex / Gemini CLI control AE through validated plans.

Tasks:

- [ ] `apps/mcp-server` with stdio transport; tools `ae_status`,
      `ae_capabilities`, `ae_inspect_comp`, `ae_inspect_layers`,
      `ae_list_fonts`, `ae_apply_plan` (with `dryRun`), `ae_undo_last`.
- [ ] Tool schemas generated from `packages/contracts`.
- [ ] Guide resource "how to use this server" (inspect first, plan format,
      examples, common mistakes).
- [ ] Audit log (JSONL per session, ignored folder).
- [ ] Setup docs for Claude Code, Codex, and Gemini CLI MCP config.

Prompt suite S3 (each run from a fresh comp):

1. "Create the text HELLO in the center of the active comp."
2. "Make HELLO slide up 200 px over 15 frames."
3. "Fade in the selected text over 8 frames starting at frame 10."
4. "Create a blue circle 300 px wide in the bottom-left corner."
5. "Make the background dark gray." (solid or comp background, stated)
6. "Rotate the selected shape 360° over 2 seconds."
7. "Scale the logo from 0 to 100% with ease out over 12 frames."
8. "Move all selected layers 100 px to the right." (no animation)
9. "Change the text to WELCOME and make it bold."
10. "Delete the circle you created."

Tests:

- 🤖 MCP contract: tool list, schema validation, unknown tool, bad args.
- 🤖 Direct core call and MCP call produce equivalent results.
- 🎬 S3 run from Claude Code (and at least one other client) against real AE.

✅ **Checkpoint 3:** 10/10 S3 prompts succeed, each undoable with one Ctrl+Z,
no raw scripts, audit log complete. **First usable version.** Tag `stage-3`.

### Stage 4 — Editing existing projects (M)

Goal: useful on real work.

Tasks:

- [ ] Operations: `offsetKeys`, `scaleKeyTiming`, `stagger` (by selection
      order or position), `setTiming`, `setParent`, `rename`, `setFill` on
      existing shapes, text style edits on existing text.
- [ ] `ae_explain_comp`: hierarchy, animated properties, expressions, effects,
      precomps, unsupported items.
- [ ] Inspect handles large comps (paging / summary mode above N layers).
- [ ] Fixture project `tests/fixtures/edit-20-layers.aep` generated by a
      script (not hand-made) so it is reproducible.

Prompt suite S4 (on the fixture):

1. "Explain how this comp is built."
2. "Stagger the selected layers by 2 frames."
3. "Make all title layers 20% bigger."
4. "Shift every keyframe of the icon layers 10 frames later."
5. "Make the whole animation 25% faster."
6. "Recolor every blue shape to #FF5A36."
7. "Parent the three icons to a new null called ICONS_CTRL."
8. "Rename the layers so they describe what they are."
9. "Which layers have expressions or effects?"
10. "Make the subtitle start 5 frames after the title finishes."

Tests:

- 🎬 S4 on the fixture: correct result, and a before/after inspect diff shows
  nothing else changed.
- 👀 Owner runs 3–5 real edits on a **copy** of one of their own projects.

✅ **Checkpoint 4:** 10/10 S4 correct with no side effects; owner approves the
real-project check. Tag `stage-4`.

### Stage 5 — The AI sees its own work (M)

Goal: render, look, fix obvious mistakes, stop.

Tasks:

- [ ] `ae_render_frame`: frames by number or "key frames of this plan",
      downscaled PNG returned as MCP image content; temp cleanup.
- [ ] Guide resource "self-check workflow": what to check (off-screen,
      overlap, unreadable contrast, invisible layers, wrong timing), max 2
      correction passes, stop rules.
- [ ] Automatic structural checks in the executor after apply: layer bounds
      inside comp (`sourceRectAtTime`), opacity > 0 at key frames, text not
      empty; returned as warnings.

Test cases (deliberately broken scenes):

- Text off-screen → fixed. Logo overlapping title → fixed. White text on white
  background → fixed or flagged. Layer with 0 opacity at the key frame → fixed.
  A **good** scene → left unchanged. Unfixable request → stops after 2 passes
  and explains.

Tests: 🤖 structural checks on fake AE; 🎬 all cases in real AE.

✅ **Checkpoint 5:** fixes the obvious problems, leaves good scenes alone,
never exceeds the pass limit. Tag `stage-5`.

### Stage 6 — Template library v1 (M–L)

Goal: good-looking motion from the owner's taste.

Tasks:

- [ ] Template format (§4.5), expansion engine, parameter validation.
- [ ] `ae_list_templates`, `ae_apply_template`, `ae_save_template` (draft
      until approved).
- [ ] First 8 templates: slide+fade in, pop with overshoot, stagger entrance,
      typewriter, scale-in with blur-free ease, continuous spin loop, logo
      reveal, lower third. Each with exit variant where it makes sense.
- [ ] Preview render (short PNG strip or GIF) per template, stored with it.
- [ ] Guide resource "motion basics": when to use which template, timing
      conventions (e.g. 8–15 frames for UI entrances at 30 fps), stagger rules.

Tests:

- 🤖 Each template expands deterministically; parameter bounds enforced.
- 🎬 Each template on short text, long text, a shape, and at 24/30/60 fps.
- 👀 Owner reviews every template's motion and approves or requests changes.
  **This is the most important review in the project.**

✅ **Checkpoint 6:** all 8 templates approved by the owner. Tag `stage-6`.

### Stage 7 — Full scenes from a prompt (L)

Goal: "make a 5-second intro" builds a clean, editable scene.

Tasks:

- [ ] SceneSpec v1 (§4.4), validator, compiler to EditPlans, new-comp policy.
- [ ] `ae_build_scene`; layout helpers (safe margins, alignment, text fitting
      with `sourceRectAtTime`).
- [ ] Style presets: 3–5 palettes + font pairs.
- [ ] Simple rigs as templates: bicycle (wheels rotate, pedals + legs cycle,
      whole rig travels), and one more (e.g. bouncing ball or loader).
- [ ] Guide resource "scene building".

Prompt suite S7:

1. "5-second kinetic typography intro: 'BUILD SOMETHING GREAT', dark palette."
2. "Logo reveal with my logo file and tagline." (asset import)
3. "Three-feature explainer slide: icon + title + line for each, staggered."
4. "Simple geometric character riding a bicycle left to right."
5. "Looping loader animation, 2 seconds."

Tests:

- 🤖 SceneSpec validation, compile determinism, layer limits.
- 🎬 S7 in real AE: layers named clearly, hierarchy clean, all editable.
- 👀 Owner rates each with the quality labels.

✅ **Checkpoint 7:** at least 4/5 rated "Usable starting point" or better.
Tag `stage-7`.

### Stage 8 — Hardening → v1.0 (M)

Goal: safe for daily use.

Tasks:

- [ ] AE crash/restart recovery, bridge restart, reconnect with clear state.
- [ ] Large projects (500+ layers): inspect paging, performance budget.
- [ ] Cancel a long plan cleanly (between operations, reported as partial).
- [ ] Log rotation and temp/render cleanup command.
- [ ] Installer/uninstaller, version check between MCP server and panel.
- [ ] README: install, MCP setup per client, usage, limits, troubleshooting.

Tests:

- 🎬 Kill AE mid-plan; kill bridge; restart panel; 500-layer project; 1-hour
  session with 50+ plans.
- 👀 Owner uses it for real work for one week without a broken project.

✅ **Checkpoint 8:** all pass. **Version 1.0.** Tag `v1.0`.

### Stage 9 — Recreate from an image (L)

Goal: a style frame becomes an approximate, editable AE scene.

Workflow: AI reads the image (vision in the MCP client) → writes SceneSpec with
confidence per element → `ae_build_scene` in a new comp → `ae_render_frame` →
`ae_compare_frames` → one or two corrections.

Tasks:

- [ ] `ae_compare_frames`: align sizes, report difference regions and scores
      (reuse figma-to-ae visual-diff approach).
- [ ] Optional helpers if vision coordinates are too imprecise: color
      sampling, dominant-color palette, text-box detection. Decide after the
      first 5 tests; do not build upfront.
- [ ] Fallback order: native text/shape → simpler native approximation →
      imported image crop → placeholder with warning. Record which was used.
- [ ] Guide resource "recreation workflow".

Test references: typography-only frame, shape-heavy frame, frame with a logo,
frame using a missing font, frame with an effect we cannot make natively.

✅ **Checkpoint 9:** at least 4/5 rated "Usable starting point". Tag `stage-9`.

### Stage 10 — Video recreation experiment (research)

Goal: find out whether it is worth building.

- Extract key frames (scene cuts, big visual changes) with ffmpeg; send only a
  few downscaled frames to the AI.
- AI identifies elements and their start/settle states; build with templates
  and keyframes at those timing landmarks.
- Try 3 simple clips (title entrance, two-scene explainer, logo reveal).

✅ **Checkpoint 10:** a written decision in this file: continue (with a new
stage plan), park, or drop.

### Later (not scheduled)

- AE panel chat UI (only if sharing the tool with non-AI-client users).
- Reference adaptation: reuse a reference's structure with the owner's text,
  logo, and colors.
- Restricted expressions (wiggle, loopOut, time-based rotation).
- More rigs, more templates, template learning from the owner's projects.
- Product/service research (licensing, hosting) if ever wanted.

---

## 10. Risks

| Risk                                       | Impact                 | Mitigation                                                                |
| ------------------------------------------ | ---------------------- | ------------------------------------------------------------------------- |
| figma-to-ae bridge doesn't work on AE 2026 | Stage 1 grows          | Stage 0 tests it first; rewrite is acceptable                             |
| WSL cannot reach Windows loopback          | MCP can't connect      | D1 options in §3.3; Windows `node.exe` fallback                           |
| Layer IDs unreliable                       | Edits hit wrong layers | D3 spike; stale IDs fail hard                                             |
| `addProperty` wrong matchName hangs AE     | AE freezes             | Only verified matchNames in a table with tests                            |
| AI writes invalid plans often              | Bad UX                 | Clear validation errors with hints; guide resource with examples; dry run |
| Generated scenes look amateur              | Low value              | Template library + owner approval gates                                   |
| Render is slow                             | Self-check is slow     | Downscale, render only key frames, limit per task                         |
| Vision coordinates imprecise               | Weak recreation        | Measure in Stage 9; add CV helpers only then                              |
| Scope creep                                | Nothing finishes       | Strict stage order; "Later" list; non-goals                               |
| Two tools' panels conflict                 | Broken installs        | New bundle ID, port, namespace, ownership tag                             |

## 11. Open questions (answer when the stage needs them)

1. Which MCP clients to officially document besides Claude Code? (Stage 3)
2. Should `ae_apply_plan` auto-render a preview frame, or only on request?
   (Stage 5)
3. Where do templates live for use across projects — repo only, or also a
   user folder? (Stage 6)
4. Which fonts are the defaults for style presets? (Stage 7)
5. Is a panel chat UI wanted after v1.0? (Later)

## 12. Next action

Finish **Stage 1** after the owner normally restarts AE and reopens the panel;
this is a required manual application action, not another readiness prompt or
project-state gate. Preserve the owner's choice of project and saving; never
exit/kill AE or reset/save/close the project for this check. Verify a new AE
PID/session, reject the old pin and compare new-session read-only state.
The active reservation is ignored `.local/stage-1/ae-restart-review.json`; no
host call is in flight. Read its phase and exact shared lease before resuming;
completed undo/recovery records are not active leases to reuse.
Panel sizing and managed/abrupt bridge recovery pass. Do not start EditPlan
compilation, MCP tools, templates or rendering yet. No `stage-1` tag until the
remaining real-AE check passes.
