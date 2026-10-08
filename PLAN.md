# AE Motion Agent — Plan

Current stage: **Stage 2 — Plan format, validator, compiler and fake AE, no AI.**
**Checkpoints 0 and 1 passed** in real AE 2026. The typed engine, production
CEP mutations/readback, owner-confirmed one-step undo, native panel sizing,
bridge recovery and owner-performed AE restart are verified. Checkpoint 1
passed on 2026-10-05; its resulting contract is in §9. Stage 2 implementation
is in progress: seventeen plan operations, including native null/solid creation,
static text/style edits, rename/order, custom easing, rect/ellipse/polygon/path
geometry, native timing, duplication and explicit vector fill/stroke edits, pass
automatic and native fixture checks (237 plan/control, 90 resource, 120 geometry,
138 timing, 101 duplication and 80 vector-style checks, plus 46/7 batch/read-only
regressions). Installed production CEP verification covers the earlier profile
(230 typed-core / 63 independent native checks), timing (55 / 43), duplication
(76 / 54) and vector paint (59 / 19).
`createComp`/`precompose` are still pending; Checkpoint 2 is not complete. No usable AI/MCP product yet.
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
| Owner scripts        | The owner's own AE scripts may become **owner actions** (§4.9): reviewed code bundled at build, called with typed parameters only                                              |
| Early demo           | A thin end-to-end demo (§9 "Demo slice") may run before Checkpoint 2 so the owner can use the tool early; no checkpoint skipped                                                |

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

Pick one in Stage 0 and record it in §3.6.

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

### 3.5 Motion layers (the "Motion API")

The AI should think in motion-design moves, not single keyframes. Three levels,
each built only from the level below, all executed through `ae_apply_plan`:

| Level              | Examples                                                       | Source                                     |
| ------------------ | -------------------------------------------------------------- | ------------------------------------------ |
| 1. Primitives      | create, set transform, keys, easing, parent, duplicate, timing | EditPlan operations (§4.3), Stage 2        |
| 2. Motion moves    | stagger, split text, entrance/exit, overshoot, layout          | Owner actions (§4.9) and recipes (Stage 6) |
| 3. Design concepts | card sequence, logo ending, SaaS transition, typography intro  | Recipes and scenes (Stages 6–7)            |

Prefer a few composable, predictable moves over many one-off tools. The owner's
taste lives in levels 2–3: recipes are **captured from the owner's own finished
projects** (measured keys, easing, distances, stagger), not invented.

### 3.6 Architecture decisions log

Confirmed foundation decisions from Checkpoints 0–1. Reopen only for a concrete
reason recorded in §1.1; evidence defines their verification boundaries.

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

Layers and backing project resources created by this tool get a comment marker:
`AEMotionAgent:v1 task=<taskId> tpl=<templateId?>`. Rules:

- Created layers are always marked; user layers are never re-marked.
- Existing non-owned comment text is preserved.
- "Remove what the agent created" only touches marked layers. Layer deletion
  never implicitly deletes backing footage/folders; those may be shared.
- Native null/solid creation tags only new backing footage and newly created
  native source folders. Never tag, rename or adopt existing project items.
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

Current Stage 2 profile (seventeen operations with automatic and native fixture
coverage and installed-CEP core verification; remaining vocabulary is pending):

- Implemented: text, rect/ellipse/polygon/path shapes, native `createNull`/
  `createSolid`, the five transform aliases in §4.1, static assignment, merge/
  update/removal of exact keys, `setParent`, owned `delete`, `setText`,
  `setTextStyle`, `rename`, `setOrder`, `setTiming`, `duplicate`, `setFill` and
  `setStroke`. Colors are exactly `#RRGGBB`; optional creation/clone names default
  to ref. `createComp` and `precompose` remain reserved and return `UNSUPPORTED`.
- `createShape` retains the original rect/ellipse `size` format. A `polygon`
  requires integer `points` (3–128) and `radius` (1–16000 px); it is a native
  editable polystar in polygon mode, centered with zero geometry rotation and
  roundness, not a path approximation. Layer rotation remains a separate transform.
  A `path` requires `geometry: {vertices, inTangents, outTangents, closed}`:
  explicit 2D pairs, 2–256 vertices (at least 3 when closed), equal-length tangent
  arrays and a boolean closed flag. Tangents are offsets relative to each vertex,
  not absolute control points; all coordinates/offsets are in layer-local space
  and bounded to ±16000 px, so vertices plus handles stay within ±32000 px.
  AE silently overflows larger coordinates such as ±100000 px. Native readback
  uses subpixel precision (verified <0.002 px at these bounds), not JS-double
  equality. Open-path endpoint tangents are preserved, not zeroed or inferred.
  Geometry is one contour with a solid fill; no compound-path parsing, SVG/code
  or implied size/roundness. Polygon/path shapes create no backing footage or
  folders. Node/ES3 validate the same discriminated fields, cardinality and bounds;
  missing native Shape/addShape support refuses before earlier mutations.
- `createNull` is a real 2D native null, not a shape substitute: 100×100 source,
  zero anchor and native 0% opacity. `createSolid` requires explicit integer
  `[width, height]` pixels (each 4–30000) and hex fill; its native anchor is the
  source center. Both require a 2D position, start at 0 and span the actual comp.
  Read native comp timing/PAR; refuse invalid values before mutation. Their
  distinct backing SolidSource footage is still (duration 0), with the comp's
  pixel aspect; never reuse a source by matching its name, dimensions or color.
  This deliberately uses native null/solid assets rather than the shared skill's
  usual shape-only helper rule, because these are explicit product operations.
- Before source creation, inventory at most 10000 existing project items once
  and include the root folder identity. No whole-project inventory is needed for
  other operations. Tag/record new source footage and only new native folders;
  preserve any default comment text and leave all existing items untouched.
  Batch data always includes `createdSourceRefs` (layer ref → native item ID),
  `createdItemIds` (sources plus new folders), and `createdFolderIds`, empty when
  nothing was created. Record IDs before metadata/configuration writes, including
  indexed partial failures. The executor checks successful identities/counts;
  malformed callbacks mean unknown changes, not success/replay. Source inventory
  and native PAR remain host authority, so dry run is not native approval.
  Deleting an owned layer retains its source; no production asset-pruning
  operation is introduced. Native tests remove only this run's recorded,
  unchanged, unreferenced footage and exact empty new folders after scratch comps.
- `setText` replaces static Source Text (empty text is allowed). `setTextStyle`
  is a nonempty patch of exact PostScript `font`, `size` and/or hex `fill`, with
  no invented defaults or bold/font substitution. Both refuse non-text, locked,
  keyed or expression-driven targets before mutation. Update the existing
  TextDocument; keep unrequested fields/stroke, comments and visible layer names.
  If AE auto-renames text, preserving its name may make that name explicit.
- `rename` is an explicit nonempty display name, never an identity lookup.
  `setOrder.index` is the final one-based stack index in the current comp at
  that operation. Validate bounds using the simulated live count after prior
  creations/deletions, then move only the targeted layer before/after the native
  destination. Index shifts of other layers are the intended ordering effect;
  their contents, transforms and selected IDs are not edited.
- `setTiming` uses a nonempty `timing: {inFrame?, outFrame?, startFrame?}` patch
  of signed integer comp-relative frames. Convert with actual frameDuration;
  resulting native start/in/out must stay within ±10800 seconds. A start change
  moves the whole native layer: keys, markers and both trim points shift by the
  start delta, preserving source-relative timing, values, easing, expressions,
  roving modes and stretch. Explicit in/out then override the shifted interval;
  trimming does not delete keys, even outside the visible trim or comp. Simulate
  inspected/new key times and custom-speed states in operation order, including
  properties first addressed after a shift. Do not silently clamp/rebuild keys.
  Forward-time trims require in < out and a safe native setter order: widen only
  when needed, assign in, then out, and verify exact native readback. Native
  reversed intervals (in > out) are valid inspected state and permit start-only
  offsets; reverse-time trim is `UNSUPPORTED` because native setters proved
  unstable. Never assume reverse stretch starts at the comp's end: capture the
  actual endpoints, including native tick offsets. Key write/removal frames retain
  their existing nonnegative, inside-comp bounds; timing can move existing keys
  outside those bounds without implicitly retargeting or deleting them.
- `duplicate`: `{op: "duplicate", layer: {id}|{ref}, ref, name?}` duplicates
  one explicitly addressed unlocked 2D layer at that
  operation, immediately above its source. The clone name defaults to its ref,
  not AE's auto-incremented name. Return a distinct native ID through the usual
  created refs/IDs and count it against the same 100-created-layer/live-layer
  limits. Copy native content, keys/controls, expressions, timing/stretch and
  parent; do not clone children, backing footage/comps or other project items.
  Shared sources remain untouched and do not appear as newly created resources.
  Preserve the original, including its comments/ownership/selected state; on the
  clone only, replace complete current-version ownership lines with this plan's
  marker while retaining all other comment lines. Duplication itself may copy
  separated/expression/roving/keyed text state without rewriting it; later edits
  still enforce their ordinary guards. Simulate independent cloned key/custom-
  speed/timing/parent state in operation order, including copy-of-copy and source
  deletion after copying. Record the clone ID before metadata writes; native
  API/metadata failures report indexed partial changes without replay. Directly-
  above insertion necessarily shifts stack indices; copied expressions retain
  native behavior, not rebased name/index/layer references.
- Detailed inspection of every shape layer reports `vectors: {complete, items}`
  (null for other layer types; older builds without it fail closed). Items are a
  bounded pre-order list of the layer's shape contents: one-based native `path`
  (root index, then indices inside each nested group's Contents), `matchName`,
  display-only `name`/`enabled` hints, and for solid fills/strokes their 3-component
  `color`, `opacity` (and stroke `width`), each with `keyed`/`expressionEnabled`.
  More than 256 items or deeper than 16 levels inspects as `complete: false` with
  no items; paint edits on such a layer refuse `LIMIT_EXCEEDED`, other edits work.
  The plan context keeps only path/matchName/paint data, never names.
- `setFill`/`setStroke` address one inspected item, never "the first fill":
  `{layer, vector: [..], fill|stroke: patch}` patches a nonempty subset of
  `color`/`opacity` (and stroke `width`); `{layer, group: [..], index, fill|stroke}`
  adds a new solid item to that group (`[]` is the root contents) at its final
  one-based `index` (at most count + 1). Additions require `color` (and stroke
  `width`); `opacity` defaults to AE's native 100. They compile to batch
  `setFill`/`setStroke`/`addFill`/`addStroke`, one per plan operation. Opacity is
  0–100 and width 0–16000 px (AE itself has no maximum and stores unclamped
  colors, so both validators bound them). Paint applies to paths above it in the
  same group, so the index is an explicit design choice, not inferred.
- Paint writes only requested fields: native alpha, blend/composite/fill-rule,
  cap/join/miter, dashes/taper, names and visibility are preserved; hidden items
  remain writable. Gradient fills/strokes refuse `UNSUPPORTED`, another kind or a
  group `INVALID_VALUE`, keyed properties `INVALID_VALUE` (AE throws on static
  writes), expression-driven properties `UNSUPPORTED`, missing paths
  `PROPERTY_NOT_FOUND` and non-shape layers `UNSUPPORTED`; only the patched
  properties' keys/expressions matter. Core and the native preflight simulate
  additions in operation order (later sibling indices shift by one), created
  shapes (`[1]` group holding geometry `[1, 1]` and fill `[1, 2]`) and copies,
  whose contents are independent of their source after duplication. Natively,
  `addProperty` appends and `moveTo(index)` places the item; indexed wrappers are
  reacquired from the layer root after every addition/move (AE 26.5 probes).
- Named easing uses zero-speed Bezier endpoints with 1/3 influence on eased
  sides; non-eased sides remain genuinely linear. Spatial properties use one
  KeyframeEase per side; native Scale requires three even on 2D layers (verified
  by AE 26.5's refusal of two entries and passing three-entry readback). Plan
  values remain two-component. Disable auto/continuous temporal flags only on
  explicitly updated eased keys; preserve all unspecified keys.
  Custom keys use `ease: "custom"` plus `incoming`/`outgoing` arrays of explicit
  `{speed, influence}` descriptors, both sides Bezier. Speeds use native property
  units per second, bounded to 0–1,000,000; influence is 0.1–100. Require one entry for spatial,
  rotation and opacity properties and three for native Scale. No descriptors
  on named easing, inferred dimensions or arbitrary easing code.
  Native AE reports zero speed for the first key's incoming side and the last
  key's outgoing side. Require zero whenever no neighboring key exists after
  this operation's value writes (existing plus newly merged keys); never silently
  discard a nonzero request. Write every requested key value before applying its
  easing: subsequent value insertion can otherwise reset earlier Scale speeds.
  Native merge/removal can reparameterize existing control handles. Capture and
  restore unrequested manual temporal easing and spatial tangents/flags inside
  the same undo group. Refuse unrequested automatic/continuous temporal keys or
  automatic spatial keys rather than freezing or silently recalculating their
  controls; explicitly target them in that operation. Existing spatial automatic
  controls remain enabled on explicit value/temporal writes and are simulated
  for subsequent operations. New spatial keys have zero tangents and manual
  spatial flags, independent of owner preferences; existing controls are kept.
  Removing a neighbor must not discard a surviving nonzero custom speed:
  explicitly zero the now-unused side first. Core simulates speeds introduced
  in the plan; native preflight additionally checks existing handles/modes,
  which are not present in the normalized inspection. Dry run is not native
  approval. These rules pass the guarded native suite.
- Parenting explicitly preserves local transforms via `setParentWithJump`,
  without AE's implicit compensation/rewriting of user keys. Position values
  are in parent space. Detect cycles in the simulated complete parent graph.
  Delete refuses non-owned layers, use-after-delete, and parents with live
  children; detach or delete children explicitly first. No plan-controlled
  user-layer deletion override. Restore the captured surviving selected IDs
  after every attempted batch inside its undo group, including property/key/text-
  only edits and partial failures. Native key writes can select an existing
  unselected target without any create/delete/reorder operation.
- `capturePlanContext` reads a complete bounded comp/property snapshot and exact
  fonts with one pinned host session and unchanged revision throughout. Reject
  mixed revisions, malformed paging and missing capability fields from older
  builds. Font context is bounded to 10,000 names; existing payload/inspection
  limits still apply. Missing/separated/expression/roving/non-animatable targets
  fail before dispatch; the native preflight remains authoritative.
- `compilePlan` emits canonical byte-stable batches and deterministic task IDs
  without clocks/randomness. Frames remain integers until the native host
  converts using frameDuration. One compiled operation equals one source index.
  Direct callers cannot smuggle sparse arrays, accessors, custom prototypes,
  non-finite numbers, executable values or oversized/deep data.
- `applyPlan` snapshots before awaits and rechecks the pinned revision. Dry run
  returns compiled data, never native IDs or an undo group, and does not claim
  native preflight passed. Applied results preserve indexed errors/actual IDs;
  dispatched uncertainty or inconsistent success/unchanged callbacks reports
  partial/unknown changes without replay. No MCP adapter is implemented.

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

| Limit                                                 | Default              |
| ----------------------------------------------------- | -------------------- |
| Operations per plan                                   | 300                  |
| Layers created per plan                               | 100                  |
| Keyframes per property per plan                       | 60                   |
| Comp duration created                                 | 120 s                |
| Preview renders per task                              | 6                    |
| Correction passes per task                            | 2                    |
| Bridge request timeout                                | 30 s (render: 120 s) |
| Payload size                                          | 2 MB                 |
| Existing items inventoried before null/solid creation | 10000                |
| Vertices per created Bézier path                      | 256                  |
| Points per created regular polygon                    | 128                  |
| Inspected shape-content items per layer               | 256                  |
| Inspected shape-content nesting depth                 | 16                   |
| Stroke width written by a plan                        | 0–16000 px           |

---

### 4.8 Stage 1 low-level host batch (not EditPlan)

`applyBatch.params.batch` contains `schemaVersion: 1`, `taskId`, `summary`,
explicit `compId`, the last inspected opaque `expectRevision`, and a nonempty
`operations` array. It is a developer/core interface, not an AI-facing schema.
The Stage 2 compiler translates EditPlan into this format, extended by the
current profile in §4.3. The Stage 1 baseline itself contains no compiler or
MCP tools.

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

### 4.9 Owner actions (owner's own scripts)

```text
OwnerAction
- id ("staggerit.stagger"), version, source repo + commit
- description (written for the AI: when to use, when not to)
- params[] { name, type, default, min, max, description }  (from contracts)
- targets: layer IDs from the current inspection
- result: created/changed layer IDs, like any operation
```

Rules: only the owner's own repos; each action is the script's core function
separated from its ScriptUI panel, hand-checked ES3, bundled into the host at
build (never sent at runtime, never `eval`). The AI calls it as an EditPlan
operation with parameters only, inside the plan's single undo group, with the
same validation, stale-state and partial-failure rules. Each action needs fake
and real-AE coverage before it is listed in `ae_capabilities`. The standalone
scripts keep working on their own.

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
The one exception is the Demo slice below. Sizes are relative effort: S (an
evening), M (a few sessions), L (a week+ of spare time).

### Demo slice — first end-to-end use (S–M, allowed before Checkpoint 2)

Goal: the owner says "stagger these cards by 3 frames" in Claude Code and real,
editable keyframes appear in AE, as early as possible.

- [ ] Minimal `apps/mcp-server` (stdio) exposing only `ae_status`,
      `ae_inspect_comp` and `ae_apply_plan` over the **already verified**
      operation profile. Schemas from `packages/contracts`; same validation,
      undo group and refusals as the core. No new host operations.
- [ ] First owner action (§4.9) from staggerit: stagger selected layers by N
      frames. Fake and real-AE coverage like any operation.
- [ ] Owner tries 3–5 real requests on scratch comps and notes what felt wrong.

Not counted as Checkpoint 3: Stage 3 later completes the full tool set, guides,
audit log and the S3 prompt suite. The demo must not weaken any invariant.

### Stage 0 — Verified foundation contract

**Checkpoint 0 passed — 2026-10-04, AE 26.5x89.** D1–D6 in §3.6 are the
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

### Stage 1 — Verified typed AE engine contract

**Checkpoint 1 passed — 2026-10-05, AE 26.5x89.** This is a developer foundation,
not an AI product. D1–D6 and the low-level batch contract in §4.8 remain binding.

#### Runtime and interfaces

- Strict TypeScript/Node 22+ npm workspaces, committed lockfile and Ubuntu/Windows
  CI. Build produces `dist/ae-panel` and the read-only `dist/query-client.cjs`.
  CEP targets remain Node 16/Chromium 99; handwritten host JSX remains ES3,
  with trusted contract data/fragment insertion only, never transpilation.
- Passive panel: connection/error and last task only, no settings/chat or
  visible versions. Minimum/default sizes are 180×60/280×90 CSS pixels; wide
  600×120 is verified. Long messages wrap and scroll vertically when needed.
- User-level installer updates only our owned `local.ae-motion-agent` extension,
  refuses foreign/duplicate bundles and preserves other tools, ACLs and Adobe
  preferences. Stable pairing stays in private ignored configuration, never
  source, bundles, command-line token values or logs.
- Protocol `ae-motion-agent/2` authenticates Windows `127.0.0.1:38422` only.
  Reject browser origins, binary/invalid envelopes and excessive payloads.
  Exactly one panel owns the host session; never guess a replacement host.
- `status`, `inspectComp`, `inspectLayers` and `listFonts` are read-only.
  Inspection returns native IDs, matchName paths, selection/timing, normalized
  2D transforms/keys and basic text style. Fonts use bounded exact PostScript
  names, excluding substitutes. Whole-project paging remains Stage 4 work.
- `applyBatch` accepts only the five operations in §4.8: text, rect/ellipse
  shapes, static 2D transforms, merge/update keys and exact-frame removal.
  Node/ES3 share descriptors and budgets; native preflight covers all targets,
  fonts, property capabilities and ordered key state before any mutation.
- One batch opens one undo group before its first write and closes it in
  `finally`. Record created IDs immediately, restore selection, stop/report an
  indexed partial failure without rollback/replay, and preserve user comments.
  Explicit targets never recover by name; created layers carry the owned marker.
- Opaque revisions combine host-load/project identity, native project revision,
  mutation serial and inspected state. Missing native revision fails closed.
  Mutations require the inspected host-session pin and revision; reload/restart,
  native edits and Undo invalidate old state.
- One host call is in flight. Timeout/requester disconnect does not release the
  fence; actual callback or host disconnect does. Correlation/replay fences do
  not evict IDs; capacity refuses new work. Reconnect only before a **new** call.
  Dispatched mutation uncertainty reports unknown changes and never retries.
- JSON-only `$.global.AEMotionAgent.execute` rejects raw/unknown methods,
  duplicate/prototype keys, non-finite values and excessive nesting. No received
  code is evaluated. Explicit branches and ES3 lint prohibit nested ternaries.

#### Verification contract

- **Automatic:** clean locked setup, zero known audit vulnerabilities,
  typecheck/ES3/format/build and **177 tests** (175 cross-platform, 2 Windows
  native guard checks). Ubuntu and Windows Node 22 CI pass. Coverage includes
  parser/schema parity, correlation, busy/replay/capacity/session fencing,
  mutation uncertainty, full preflight, ordered key simulation, grouping,
  failure/ownership/selection and exact desktop lease/refusal behavior.
- **Native batch:** **46/46** checks in AE 26.5x89 cover Unicode
  (`Ünïcødé ✓ 日本`), font/style, native IDs, all five transforms, 3840×2160,
  24/30/60/23.976/29.97-fps timing, interpolation/removal, rect/ellipse fill,
  preflight refusals, native-edit/host-reload fencing, injected partial failure
  and scoped cleanup. Original project item IDs and render-queue count survive.
- **Native read-only:** **7/7** context-aware checks cover status, active/missing
  comp, fonts, raw-script/duplicate-key refusals and unchanged project/queue/
  dirty state. Saved, dirty and nonempty projects have no readiness gate.
- **Production CEP and owner undo:** Windows Node → paired bridge → installed
  CEP → JSX creates HELLO's 200 px slide and Card's fade, with native readback
  of keys at frames 0/15. Stale pins/revisions and replayed request IDs refuse
  before writes. Owner-confirmed one Ctrl+Z removes both layers and all keys;
  readback proves old IDs absent and revision invalidated. A separately prepared
  fixture comp stays empty and is cleaned only after exact ownership/no-use checks.
- **Native UI:** panel-only PNGs at minimum/default/wide sizes (Windows DPI 120)
  verify connected/task and missing-comp error states, wrapping/scrolling and
  restored review-time geometry/minimization. No mouse/full-desktop capture.
- **Recovery:** managed outer-panel close/reopen and abrupt stop of only the
  proved idle bridge renderer preserve AE/project state, disconnect the existing
  client and reconnect only for a new call with new IDs. Old host pins fail
  `STALE_STATE`. Never close an embedded CEF/PlugPlug child or kill AE.
- **Owner-normal AE restart:** a different AE process, bridge and host session
  are verified after the owner reopens the panel. Old pin returns `STALE_STATE`
  with no changes; new pinned read-only calls preserve new-session project data.
  Do not compare project contents across an owner-selected restart/project change.

Verification boundaries: native API stubs, including the defensive `NO_PROJECT`
API-null guard, are unit coverage, not real-AE behavior or the Stage 2 fake-AE
engine. Mid-plan AE crashes, long-session soak and large-project performance
remain Stage 8 work. Stage 1 implements no EditPlan compiler, MCP tools,
templates or production rendering.

Desktop checks use one owner authorization, exactly one running AE 2026 and
an exact shared lease. Scratch-only tests never reset/save/close the owner's
project or script Undo. Interactive undo/restart reservations retain their
lease until owner action/read-only verification finish; completed Stage 1
reservations are released and are historical records, not leases to reuse.
Private evidence stays ignored under `.local/`. The project-local
`ae-bridge-verification` skill owns the repeatable native transport/window
workflow and guarded helper.

### Stage 2 — Plan format, validator, compiler, fake AE (M)

Goal: define what the AI will send and make it impossible to send something
unsafe.

Implementation sequence (no stage advancement until the full checkpoint):

1. Establish a bounded first profile: the five verified batch operations,
   `setParent` and owned-only `delete`; the five 2D transform aliases,
   `#RRGGBB` colors, named easing and strict, versioned results. Unimplemented
   v1 operations return `UNSUPPORTED`, never approximate or run raw code.
   Extend that baseline only through the bounded slices below; the remaining
   vocabulary in §4.3 stays pending Stage 2 work.
2. Validate against a session-pinned, revision-consistent detailed inspection.
   Simulate ordered key changes, deletions and the parent graph before compile;
   native preflight remains authoritative. Reject separated Position explicitly
   (allowed by §4.1), expressions, roving keys and unsafe hierarchy changes.
3. Compile deterministically, retaining integer frames in the batch (the host
   alone converts with native frameDuration). Named ease classes become bounded
   temporal ease descriptors, instantiated as KeyframeEase only in the host.
   Keep one compiled operation per source operation so indices stay identical.
4. Add dry run/execution and an independent in-memory host model, with shared
   contract fixtures covering valid/invalid plans, timeout and partial failure.
5. Verify host extensions and the five compiled plans in guarded scratch-only
   AE tests, then extend the profile in bounded slices: static text/style edits,
   explicit rename/order and custom temporal easing first; remaining creation,
   geometry/style/timing, duplication and comp/precompose operations next.
   Each slice needs independent fake and native coverage. Verify the core through
   the matching installed CEP build before declaring Checkpoint 2 complete.
   No MCP, template engine or production render work.
6. Finish the remaining vocabulary in dependency order: `setFill`/`setStroke`
   (explicit inspected vector groups, no ambiguous first-fill guess), then
   `createComp`/`precompose` (project fencing, returned item/moved-layer IDs).
   Add fixed fixtures and independent fake/API-boundary cases for each slice;
   recheck the installed production CEP core and all native regressions. Resolve
   native semantics from guarded scratch probes before coding assumptions.

Tasks:

- [ ] `packages/contracts`: EditPlan v1 (§4.3), ToolResult, error codes,
      limits, property alias table.
- [ ] Validator: schema, references (`ref` defined before use, IDs exist per
      last inspect), value types per property, ranges, limits, owned-only
      deletes.
- [ ] Compiler: EditPlan → host batch; friendly property aliases → matchName
      paths; frames → times; ease classes → AE KeyframeEase; separated
      dimensions handled.
- [x] Executor: dry run, execute, map host errors to operation index, build
      ToolResult (current profile verified through the installed production CEP).
- [x] Fake AE: independent in-memory comp/layer model implementing `PlanHost`,
      with locked/missing-layer, partial failure and dispatched timeout/fence
      injection. Coverage currently includes every implemented operation.
- [x] First-profile contract/semantic validator/compiler and ES3 extensions:
      seven operations, five aliases, named easing, ordered key/parent/deletion
      simulation and strict data-only schemas/results.
- [x] Guarded native runner and five handwritten compiler fixtures, with
      ownership/selection/cleanup/consent refusal unit coverage.
- [x] Run those fixtures in real AE 2026 and verify the new host paths.
- [x] Verify the current-profile typed core executor through the matching installed
      production CEP build with fresh native inspections, compiled plans, actual
      callbacks, independent readback and exact cleanup. Harness-only results do
      not substitute for this integration proof.
- [x] Static `setText`/`setTextStyle`, `rename`, one-based `setOrder`, and explicit
      custom temporal easing: contracts, compiler, semantic/native preflight,
      independent fake and guarded native fixtures.
- [x] Run the extended seven compiled fixtures plus native refusal/preservation
      checks and the 46/7 batch/read-only regressions in one owner-ready AE session.
- [x] Delegate the coordinator's immutable lease identity to the shared child
      runner; verify exact-owner matching, foreign-run refusal and no child release.
- [x] Native `createNull`/`createSolid`: contracts/compiler/core, native and fake
      source/default-transform models, owned project-item identities, guarded
      creation/refusal/partial/cleanup coverage and native regressions (§4.3).
- [x] Multi-harness runner requires every trusted completion report; an absent
      report or uncertainty keeps the exact parent reservation.
- [x] Native polygon/editable Bézier-path creation: discriminated Node/ES3
      contracts/schema, deterministic compiler, independent fake, three compiled
      fixtures and guarded native creation/refusal/partial/cleanup coverage (§4.3).
      Every requested harness must establish trusted completion.
- [x] Native `setTiming`: signed integer-frame trim/start patch, ordered native
      key-state simulation, independent fake/API-boundary cases, 140 native
      checks and matching installed-CEP verification (55 core / 43 native).
- [x] Native `duplicate`: distinct returned layer IDs, original content/ownership
      preserved, exact clone metadata, shared backing source, ordered independent
      refs/key/timing/parent state, 103 native checks and matching installed CEP
      verification (76 core / 54 independent native).
- [x] Native `setFill`/`setStroke`: bounded vector inspection, explicit item/group
      addressing with ordered index simulation, static patches and indexed
      additions, gradient/keyed/expression/kind refusals, 80 native checks and
      matching installed CEP verification (59 core / 19 independent native).
- [ ] Native `createComp`/`precompose`: empty-project creation, project/session
      fencing, native comp settings, replaced moved-layer IDs and graph safety.
- [ ] Complete the broader v1 vocabulary and extend installed-CEP core verification
      to all of it; earlier unchecked tasks remain open until that scope passes.

Tests:

- 🤖 30+ plan cases: valid plans compile deterministically (same input →
  byte-identical batch), invalid plans are rejected with the right code and
  operation index.
- 🤖 Fake AE: every operation, every error path.
- 🎬 Twenty-two hand-written plans: seven motion/edit, three native-resource,
  three geometry, three timing, three duplication and three vector-style fixtures,
  including fixed indexed partial failures. All pass native readback, preservation/refusal and exact scratch
  cleanup checks.

Current evidence — automatic/native checks 2026-10-06 and 2026-10-08, AE 26.5x89:

- Vector paint (2026-10-08): two guarded scratch probes established native
  semantics before coding: 4-component colors accept 3-component writes keeping
  alpha and store out-of-range values unclamped; opacity is natively 0–100; stroke
  width has a 0 minimum and no maximum; `addProperty` appends; `moveTo` works both
  ways and refuses beyond the count; static writes on keyed paint throw; gradient
  matchNames are `ADBE Vector Graphic - G-Fill/G-Stroke`; paint edits change the
  native revision. The first probe stopped on a probe-wrapper bug after recording
  these findings and removing its scratch comp; the second (9/9) confirmed no
  leftover item and the original inventory/queue.
- **80/80 native vector-style checks** across three compiler fixtures and an
  existing-ID scenario verify ordered additions/moves at root and nested levels,
  patched-only fields with native alpha/modes/visibility/cap/fill rule preserved,
  independent copy contents, inspection paths/values/keyed/expression flags,
  null text and empty-shape vectors, fourteen pre-mutation refusals (gradient,
  keyed, expression, kind, group, missing, index, non-group, text and structural
  bounds), oversized-content `complete: false` with `LIMIT_EXCEEDED`, a fixed
  index-2 partial failure, scratch selection and exact cleanup. The same host build
  passes 237/90/120/138/101 plan/resource/geometry/timing/duplication and 46/7
  batch/read-only checks (766 compiled-harness checks). Geometry, timing and
  duplication totals include one metadata check per existing project item, so
  they vary with the open project's inventory (two fewer items than 2026-10-06).
- **Vector paint through production CEP:** the matching build was installed while
  the panel was closed, byte-compared and opened through the freshly verified
  extension menu (new host session). Windows Node 22 runs the real
  `capturePlanContext`/`compilePlan`/`applyPlan`: **59/59** typed-core checks on
  the three fixtures and an existing-ID artwork edit cover inspected pre-order
  contents and flags, shifted paths, dry run/semantic/stale refusals without
  dispatch, only-target change reporting and full selected-ID sets. **19/19**
  independent native readback/cleanup checks confirm values, preserved modes,
  keys/expressions and metadata, then remove exact scratch comps and verify the
  original inventory/selection/queue. Preparation reports **1/1**; all callbacks
  completed and every lease released.
- Automatic (2026-10-08): `npm run check` passes **901 tests** (899 pass, 2
  Windows-only skips in WSL), including 71 new contract/semantic/ES3-stub/
  Node-ES3 parity and 16 independent fake paint tests. Temporarily disabling the
  keyed refusal, the ordered index shift or the width bound fails those tests.

- Duplication API probe: **39/39** checks in a fresh guarded scratch fixture
  establish distinct native IDs, directly-above order, independent keys/text,
  preserved original comments/timing/parent/easing/expressions, shared null/solid/
  precomp sources and no new duplicate project items. Text/shape creation at a
  nonzero comp time still spans 0 to native comp duration. Original item IDs,
  comments/folders/selection/active item/queue survive exact scratch/source/folder
  cleanup; completion is trusted and the exact lease released. This preliminary
  probe establishes API semantics; production duplication coverage is below.
- Automatic (2026-10-06) `npm run check`: **811 tests** (809 pass, 2 Windows-only skips
  in WSL). Focused plan/core/fake/native-API-stub, geometry/resource/timing/clone-
  coordination, ES3 lint and lease/window refusal checks: **720/720** on Windows Node
  22.23.3, without real-AE dispatch. Fixture compilation runs with the platform's
  native esbuild installation, not Windows Node against WSL's Linux binary.
  The independent fake now covers all seventeen operations, state/session changes,
  ordered keys/hierarchy, dry run, ownership, partial failure, timeout fencing
  and malformed callbacks. Custom-speed simulation covers same-operation and
  existing neighbors, later operations, prior removal and explicit zeroing.
- **237/237 native checks** pass across all seven Node-compiled handwritten
  fixtures: text slide, Scale overshoot, opacity fade, parent + move, multiple
  layers, text/style/rename/order and custom easing. Readback verifies actual
  IDs, text/style (including empty/Unicode text and unrequested stroke/name/
  comment preservation), stack order, frames/values, both interpolation sides,
  native ease dimensions/speed/influence, ownership and selected deletion.
- Native insert/remove probes preserve unrequested manual control state across
  all five transforms, including hand-shaped spatial tangents. Unused endpoint
  speeds, neighbor removal that would discard a speed, and unrequested automatic
  modes refuse before any earlier creation. Explicit automatic-key rewrites
  are allowed; retained spatial automatic modes are simulated for later steps.
  New spatial Hold keys verify zero tangents/manual flags. The two-pass value/
  ease write preserves custom Scale speeds; native Scale takes three descriptors
  even for 2D layers, independently of two-component plan values.
- **90/90 native resource checks**, in a separate guarded harness using three
  compiler fixtures, verify real nulls/solids, distinct backing footage, integer
  size limits (4 px, 30000 px in each dimension), exact colors/center anchor/null
  opacity, non-square PAR and fractional-fps keys, parent/order/selection,
  normalized null inspection, refusal before earlier creation and a fixed indexed
  partial failure. Existing folders are not re-tagged; owned layer deletion keeps
  footage. Exact unchanged/unreferenced source and empty-folder cleanup preserves
  original item IDs, comments, parent folders and queue. A preliminary 23/23 probe
  established the native defaults, not a production CEP integration result.
- **122/122 native geometry checks**, across three compiler fixtures, verify
  native regular polygons, minimum/maximum/fractional radii and point counts,
  explicit open/closed/curved Bézier paths, 256 vertices, bounded coordinates/
  relative handles, preserved unused endpoint tangents and solid fills. Actual
  large-coordinate path readback has at most 0.001412 px error (<0.002 px guard).
  Parenting, stack order, layer-versus-geometry rotation, integer-frame animation
  at fractional fps, ownership, source-free results and selection survive.
  Malformed/oversized geometry refuses before an earlier creation; a fixed fault
  reports indexed partial changes and known IDs. Exact scratch cleanup preserves
  existing item IDs/comments/parent folders and queue. A guarded 16/16 API probe
  verified native limits/spellings and exposed overflow of rejected ±100000 px
  coordinates. Missing native constructors/creation APIs, configuration-write
  failures and foreign/externally used/queued cleanup refusals are automatic
  boundary-stub coverage, not independent real-AE claims.
- The same extended host build passes **46/46** batch regressions and **7/7**
  read-only checks, for **692/692** combined compiled-plan/resource/geometry/timing/
  duplication checks.
  No project save/reset/close, scripted Undo or AE process termination.
  Source/folder comment-write failures, missing creation APIs, large-inventory
  refusal, and foreign/externally used resource cleanup refusals remain automatic
  native-API-stub coverage, not independent real-AE claims.
- **140/140 native timing checks** across three compiler fixtures and independent
  existing-ID scenarios verify native start/trim behavior, signed/disjoint/outside-
  comp intervals, all five transforms and ordered key removal at 24/30/60/fractional
  fps, preserved speed/influence/interpolation, Source Text/effect/marker keys,
  roving state, expressions and 50%/−100%/200% stretch. Native forward-time setters
  need ordered assignments; reverse-time trimming refuses before mutation while
  native start offsets preserve its actual reversed endpoints. Absolute timing
  bounds, late-invalid-operation refusal, fixed indexed partial failure, exact
  selected-ID sets and scratch cleanup preserve original IDs/comments/folders/
  active item/selection/queue. Persist each actual synchronous callback and
  returned scratch identity before cleanup; membership/ownership/use/queue changes
  refuse cleanup. Project-scoped historical IDs must never recover resources in
  a different open project. Setter failures remain boundary-stub coverage, not
  independently forced native setter failures.
- **103/103 native duplication checks** across three compiler fixtures and
  existing-ID scenarios verify distinct IDs, directly-above and explicit final
  order, independent copied keys/custom speeds/timing, copy-of-copy and source
  deletion, inherited parents without child cloning, exact comments/ownership,
  shared null/solid sources and no duplicate project items. Static/keyed text,
  stroke/style, temporal/spatial controls, expressions, roving/separated modes,
  effect/marker keys, reverse intervals and polygon/Bézier geometry remain native.
  Locked/3D, missing/forward/malformed refs and clone-budget overflow refuse before
  earlier mutations. Fixed operation-index-2 failure retains only actual completed
  identities. Full selected-ID sets/click order and exact guarded cleanup preserve
  original IDs/comments/folders/active item/selection/queue. Native spatial tangent
  ABI dimensions come from actual readback; store comp IDs before removing their
  native wrappers. Unavailable APIs, reused IDs and metadata-write failures remain
  native-API-stub coverage, not independently forced real-AE failures.
- **Production CEP core:** Windows Node 22.23.3 calls the real `capturePlanContext`,
  validator/compiler and `applyPlan` through the paired installed panel. Its six
  production artifacts match the build byte-for-byte; guarded managed-panel
  close/reopen establishes a fresh host session while preserving native status.
  Thirteen handwritten fixtures plus two existing-ID edit plans pass **230/230**
  client checks. Native IDs, actual keys/static values, Unicode text/font/style,
  parenting/order/rename/deletion, source/item/folder identities, pinned revision
  changes, dry-run/no-dispatch and stale/non-owned-delete refusals are verified.
  **63/63** independent native checks resolve returned refs, inspect actual
  geometry/fills and backing footage, preserve original IDs/comments/folders/
  active-item/selection/queue and clean exact scratch comps and unchanged unused
  sources/empty new folders. Preparation has a separate **1/1** trusted report.
  All callbacks complete and exact leases release; no AI/MCP, renders, scripted
  Undo or owner-project save/reset/close. This qualifies the current profile,
  not the still-reserved operations.
- **Timing through production CEP:** a matching installed/reloaded build passes
  **55/55** typed-core checks on the three timing plans, an existing-ID retime and
  a native reverse-time layer. Fresh inspections use actual native endpoints,
  not invented reverse-stretch defaults. Native key times/values, dry run, late
  timing-overflow and reverse-trim refusals, stale fencing, result/revision
  correlation and full selected-ID sets are checked. **43/43** independent native
  readback/cleanup checks verify actual timing, easing ABI/flags/speeds/influences,
  comments/geometry and original project preservation; preparation reports **1/1**.
  All callbacks complete, exact scratch resources are cleaned and leases released.
- **Duplication through production CEP:** the matching installed/reloaded build
  passes **76/76** typed-core checks on all three duplication plans, an existing-ID
  opaque text-layer copy/copy-of-copy and deletion of an owned shared-source clone.
  Fresh native contexts, distinct IDs/refs, ordered keys/timing/parents, original
  inspection preservation, resource results, dry-run/stale/missing-source and
  inherited unsafe-edit refusals are checked. **54/54** independent native checks
  verify actual geometry/text/style, custom-ease ABI, shared sources surviving
  clone deletion and exact full opaque-source snapshots: temporal/spatial controls,
  roving, expressions, keyed Source Text, effects/markers and trim/stretch. Native
  selectedLayers click order is distinct from inspectComp's stack-ordered layers;
  core assertions compare full ID sets, while native checks preserve original
  click order. Preparation reports **1/1**; all callbacks complete, exact scratch
  resources are cleaned and leases released. A prior completed selection-assertion
  failure retained its exact four-plan prefix; native read-only diagnosis (53/53)
  and separate fresh-lease cleanup (56/56) verified it without replay. An ES3 helper
  parse refusal was resolved only from its actual synchronous bootstrap report and
  fixed-source proof before releasing that exact lease. Maintained JSX lint now
  rejects ES3 future-reserved identifiers such as `native`, even though Node accepts
  them; quoted data/comment text remains legal.
- Selection restoration runs after every attempted batch and filters actual
  surviving IDs after execution rather than scheduled deletes in preflight.
  **23 native checks** within the 237 above cover key-only write/removal/static
  batches across all five transforms plus fixed indexed partial failure,
  preserving an unselected target, selected scratch sentinel and comments.
  **14 native-API-stub cases** cover selection side effects and partial failure
  for property/key/removal/text/style/rename/parent-only batches.
  Earlier reorder/delete failure cases remain native-API-stub coverage; the batch suite's partial-failure check does
  not independently prove those specific new selection cases.
- Shared self-test delegation is verified by **16/16** filesystem/fake-interop
  checks in `agent-config` and the native runs above. The project passes its own
  immutable identity through an ignored owner file (`--lease-owner`); the child
  validates request/workspace/label, never adopts a foreign owner and never
  releases the coordinator's lease. The plan runner waits for all five requested
  harnesses' reports; even four completed reports cannot release a pending call.
  Timeout/no-trusted-report paths retain the reservation until actual completion
  or proved pre-dispatch refusal is known.
- The successful native reservation is completed/released. Exact owner,
  completion/release and pre-dispatch recovery proof remain ignored under
  `.local/`; completed records are historical, not active leases. No `stage-2`
  tag or advancement until the remaining vocabulary and its CEP verification pass.

✅ **Checkpoint 2 (pending):** plans run safely in real AE without any AI.
Tag `stage-2` only after all remaining Stage 2 scope is verified.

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
- [ ] Recipe capture: `ae_save_template` measures selected animated layers in
      the owner's own finished projects (keys, easing, distance, duration,
      stagger) into a draft template. Read-only on the source project.
- [ ] First 8 templates, captured from the owner's projects where possible:
      slide+fade in, pop with overshoot, stagger entrance, typewriter, scale-in
      with blur-free ease, continuous spin loop, logo reveal, lower third. Each
      with exit variant where it makes sense.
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
- More rigs, more templates.
- Specialized agents (Director, Designer, Reviewer) on the same core. Only one
  agent ever writes to AE; the others produce plans or structured feedback.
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
6. Which owner scripts become owner actions, in what order? (Demo slice, Stage 4)
7. Which 10–20 SaaS moves should be captured as the first recipes? (Stage 6)

## 12. Next action

Continue **Stage 2**: complete the remaining v1 vocabulary in bounded slices
with independent fake/native coverage and extend installed-CEP core verification
to each slice. The seventeen-operation profile passes 766/46/7 harness checks;
installed production CEP covers the earlier profile (230 core / 63 native),
native timing (55 / 43), duplication (76 / 54) and vector paint (59 / 19). Next is
project-fenced `createComp`/`precompose`; these two operations remain pending and
Checkpoint 2 stays open. The owner may run the Demo slice between Stage 2
slices; it is the only MCP work allowed before Checkpoint 2.
Do not redo completed interactive reviews or advance to Stage 3. Current Stage 1/2
reservations are completed/released; one “ready” covers the current AE process.
Keep tests scratch-only with fresh exact shared leases and delegate the same
immutable owner to the shared child; never reuse historical metadata. No MCP
adapter beyond the Demo slice, templates or production rendering before their
stages.
