# AE Motion Agent — Plan

Current stage: **Stage 10 — Chat panel inside AE** (resumed by the owner on
2026-10-27 with a new panel design; Stage 9b 9b-1–9b-4 are done and 9b-5/9b-6
follow Checkpoint 10).
**Checkpoints 0–5, 7 and 9 passed** in real AE 2026; Checkpoint 8 was closed by
owner decision with its desktop resilience checks waived. Checkpoint 1 (2026-10-05): typed
engine, CEP mutations/readback, one-step undo, panel sizing, recovery and AE
restart. Checkpoint 2 (2026-10-08): the EditPlan v1 vocabulary runs safely
without any AI. Checkpoint 3 (2026-10-25): the MCP server passed S3 from Claude
Code. Checkpoint 4 (2026-10-25): editing existing work passed S4 and the
owner's real-project check. Checkpoint 5 (2026-10-25): the AI renders frames,
reads structural warnings and self-corrects within two passes. Checkpoint 9
(2026-10-26, owner decision): image recreation with `ae_compare_frames`. Resulting
contracts are in §4.3 and §9.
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
| Agent                | Any MCP client is the agent. From Stage 10 an AE chat panel also runs the agent locally (owner's Claude subscription via Claude Code, or an API key) over the same MCP tools   |
| Code reuse           | Own `figma-to-ae` code may be reused after Stage 0 verifies it. Third-party GitHub projects are **reference only**: read for ideas, never copy code                            |
| Execution safety     | The AI never sends raw ExtendScript. It sends validated plans compiled by our code                                                                                             |
| Undo                 | Each applied plan is one AE undo group, so one Ctrl+Z reverts it                                                                                                               |
| Quality source       | A template library tuned by the owner's motion-design taste                                                                                                                    |
| Video recreation     | Research experiment at the end, not a promised feature                                                                                                                         |
| Platform             | Windows + AE 2026 only until v1.0                                                                                                                                              |
| Desktop test consent | One owner “ready” authorizes the current AE session. No repeated prompt or empty/clean/unsaved-project gate; tests isolate marked scratch comps and preserve existing artwork. |
| Owner scripts        | The owner's own AE scripts may become **owner actions** (§4.9): reviewed code bundled at build, called with typed parameters only                                              |
| Early demo           | A thin end-to-end demo (§9 "Demo slice") may run before the full Stage 3 checkpoint so the owner can use the tool early; no checkpoint skipped                                 |
| Effects              | Every built-in AE effect, through a catalog captured from real AE (Stage 9b, owner 2026-10-26); third-party plugins stay out                                                   |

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
- A multi-provider model abstraction: the Stage 10 panel supports only the
  owner's Claude subscription (via Claude Code) and an Anthropic API key.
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
| Scene generation | "5-second kinetic typography intro, blue palette"      | 7               |
| Image recreation | "Rebuild this style frame in AE"                       | 9               |
| Chat in AE       | Any of these typed into the AE panel                   | 10              |
| Template motion  | "Pop in the logo with a bounce, then a lower third"    | 11              |
| Video recreation | "Roughly recreate this 4-second clip"                  | 12 (experiment) |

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

| Layer              | Does                                                                            | Never does                                            |
| ------------------ | ------------------------------------------------------------------------------- | ----------------------------------------------------- |
| AI agent           | Understands requests, inspects, writes plans, picks templates, judges renders   | Send raw scripts; bypass validation                   |
| Agent runner (S10) | Runs the panel's AI conversation through Claude Code or the API, MCP tools only | Touch AE except via MCP tools; store keys in the repo |
| MCP server         | Exposes tools, validates, compiles, enforces limits, logs, stores templates     | Contain AE host code; call AI models                  |
| Bridge             | Transport, pairing, health, timeouts, request IDs                               | Interpret plans; retry mutations silently             |
| AE panel           | Shows connection state, forwards validated batches; from S10 the chat view      | Plan anything itself; expose keys after entry         |
| Host JSX           | Execute whitelisted operations in AE; return structured results                 | `eval` received code; call network; decide design     |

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

| Level              | Examples                                                       | Source                                      |
| ------------------ | -------------------------------------------------------------- | ------------------------------------------- |
| 1. Primitives      | create, set transform, keys, easing, parent, duplicate, timing | EditPlan operations (§4.3), Stage 2         |
| 2. Motion moves    | stagger, split text, entrance/exit, overshoot, layout          | Owner actions (§4.9) and recipes (Stage 11) |
| 3. Design concepts | card sequence, logo ending, SaaS transition, typography intro  | Recipes and scenes (Stages 6–7)             |

Prefer a few composable, predictable moves over many one-off tools. The owner's
taste lives in levels 2–3: recipes are **captured from the owner's own finished
projects** (measured keys, easing, distances, stagger), not invented.

### 3.6 Architecture decisions log

Confirmed foundation decisions from Checkpoints 0–1. Reopen only for a concrete
reason recorded in §1.1; evidence defines their verification boundaries.

| #   | Topic                        | Decision                                                                                                                                                                                                | Evidence                                                                                                                                                                                                                                                                                                                      |
| --- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | WSL ↔ Windows transport      | Windows Node 22+ launched through WSL interop; keep the bridge on Windows loopback.                                                                                                                     | 2026-10-04: WSL NAT direct loopback returned `ECONNREFUSED`. Windows Node 22.23.3 stdio plus authenticated Node → CEP → AE requests, native mutations and readback passed in the owner-confirmed interactive session.                                                                                                         |
| D2  | Bridge port                  | `38422`, loopback only                                                                                                                                                                                  | Verified on Windows `127.0.0.1:38422`; distinct from figma-to-ae's `38421`. Correct pairing accepted; incorrect pairing rejected in the live CEP bridge.                                                                                                                                                                      |
| D3  | Layer identity               | Native `Layer.id` and `project.layerByID()`, scoped to the current project. Precompose replaces moved-layer IDs; return new IDs and invalidate stale references.                                        | AE 26.5x89: reorder preserves IDs, duplicate creates a distinct ID, precompose creates a new moved-layer ID and old-ID lookup returns null. Resulting layer/comp IDs and nested membership survived save/reopen of an owned scratch AEP.                                                                                      |
| D4  | Frame render method          | `saveFrameToPng`; await and verify complete PNGs outside JSX before returning images or cleaning up.                                                                                                    | Three 1920×1080 frames (0/15/30) passed CRC, decoding and content checks. The API returned before files existed. End-to-end polling/decoding/pixel checks took 464/486/476 ms; the host call did not wait for rendering.                                                                                                      |
| D5  | "Undo last" tool feasibility | Manual Ctrl+Z only for now. `ae_undo_last` returns instructions, never executes a generic Undo or claims it undid a plan.                                                                               | Live CEP lookup resolved generic `Undo` to 2371 but the task-specific Undo name to 0. A safe task-bound undo mechanism was not established; no command was executed. Balanced grouping passed instrumented tests. Owner confirmed one Ctrl+Z removed the fixture; live readback verified zero project and render-queue items. |
| D6  | Code reused from figma-to-ae | Adapt the verified CEP/bridge/envelope/runner patterns and PNG decoder; copy production code only after Checkpoint 0. Rewrite Figma-specific routing, operations, ownership and validation.             | Source `747a56d6236d2aa8498859fc7c8324dc44772c29`: 442 Node tests, 7 core/18 bridge smoke checks, 12/12 AE host harnesses, live CEP startup/authentication, native-operation readback and three complete PNGs passed. Use the no-eval host entry pattern, not an unchecked verbatim JSON parser.                              |
| D7  | Panel agent backend          | Claude Code headless (`-p`, stream-json, `--tools ""`, `--strict-mcp-config`, `--allowedTools mcp__ae-motion-agent__*`, `dontAsk`, `--resume`) started from Windows via `wsl.exe -e`; API key optional. | 2026-10-25 spike on the owner's subscription: only the 10 ae-motion-agent tools were available, `ae_status` answered correctly, a resumed turn kept context, a shell request was refused, and Windows started WSL Claude Code 2.1.310 directly.                                                                               |
| D8  | Revision vs. time/selection  | Comp time and layer selection leave the comp revision; native project revision, layer IDs/order and comp settings still fence plans.                                                                    | 2026-10-26, AE 26.5x89: native `Project.revision` stayed 2132 while the owner scrubbed and selected; only our signature changed. After the change a plan inspected before an owner scrub/selection applied; read-only 7/7, batch 46/46 and all eight plan harnesses passed.                                                   |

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
- `target` is either `{compId, expectRevision}` (edit layers in that comp) or
  `{project: true, expectRevision}` from the read-only `inspectProject`. Project
  plans contain only `createComp`; comp plans can never create comps. The AI
  inspects a new comp and fills it with a following comp plan (two undo steps).
- Operation set v1: `createText`, `createShape` (rect/ellipse/polygon/path),
  `createNull`, `createSolid`, `setProperty`, `setKeyframes`, `removeKeyframes`,
  `setText`, `setTextStyle`, `setFill`, `setStroke`, `setParent`, `setOrder`,
  `setTiming` (in/out/start), `rename`, `duplicate`, `delete` (owned layers
  only unless the user explicitly asked), `createComp`, `precompose`.
- Stage 4 macro: `stagger` (contract below).
- Stage 4 key retiming: `offsetKeys`, `scaleKeyTiming` (contract below).
- Later additions: `applyTemplate`, `setExpression` (restricted list).
- Ease classes: `linear`, `hold`, `ease`, `easeIn`, `easeOut`, plus
  `custom` (speed/influence) for templates.

EditPlan v1 profile (all nineteen operations; automatic, guarded native fixture
and installed-CEP core verification passed at Checkpoint 2):

- Implemented: text, rect/ellipse/polygon/path shapes, native `createNull`/
  `createSolid`, the five transform aliases in §4.1, static assignment, merge/
  update/removal of exact keys, `setParent`, owned `delete`, `setText`,
  `setTextStyle`, `rename`, `setOrder`, `setTiming`, `duplicate`, `setFill` and
  `setStroke`, `createComp` and `precompose`. Colors are exactly `#RRGGBB`; optional
  creation/clone/comp names default to ref. Unknown operations (including later
  additions) refuse `VALIDATION_FAILED`; nothing is approximated or run as code.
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
- `inspectProject` returns `{itemCount, activeItemId}` and an opaque project
  revision (host load/session, project identity epoch, native project revision,
  mutation serial, item count/active item). Any native project edit invalidates it.
- `createComp`: `{ref, name?, size, frameRate, durationFrames, pixelAspect?,
background?}`. Integer 4–30000 px sizes, 1–999 fps (fractional rates allowed),
  integer frames with at most 120 seconds, PAR 0.01–100 (default 1) and a hex
  background (default black); AE refuses values outside its own ranges, the
  product adds the 120-second bound. The empty comp is created in the root folder
  with the ownership marker; it is not opened or made active. The host records
  its ID before metadata writes and verifies native size/PAR/fps/exact frame count.
  Results carry `createdCompRefs` (ref → comp ID); comp IDs are `createdItemIds`.
  Verified in a genuinely empty owner project (zero items).
- `precompose`: `{layers: [targets], ref, name?}` moves all attributes of 1–1000
  explicit, distinct, unlocked 2D layers into a new comp with the original comp's
  size/PAR/fps/duration and folder. Moved layers keep stack order, comments, keys,
  timing and inner parenting but get **new native IDs**; results return
  `movedLayerIds` (old ID → new ID) and the old IDs no longer resolve. The new
  comp layer replaces them at the topmost moved index, centered and spanning the
  comp; `ref` names it (owned, type precomp, editable later in the plan) and the
  new comp (`createdCompRefs`). AE copies the original comp's comment into the new
  comp: keep its other lines, replace complete ownership lines with this plan's
  marker. Refuse parent links crossing the moved set (AE silently re-parents or
  jumps them, probe-verified), any track matte link (native-only check: mattes are
  not in the normalized inspection), locked/3D/missing targets, and later use of a
  moved target in the same plan (`LAYER_NOT_FOUND`). Expressions referring to
  moved layers by name/index keep AE's native behavior and are not rewritten.
  "Leave all attributes" is not offered (AE refuses it for shape layers).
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

Key retiming (Stage 4; real-AE verified 2026-10-25):

- `offsetKeys {layer: {id}, frames: nonzero integer}` and `scaleKeyTiming {layer:
{id}, factor: 0.01–100 (not 1), anchorFrame: integer}` retime **every keyed
  property** of one inspected layer in place: transform, effects, masks, shape
  contents, Source Text, Time Remapping. Layer markers do not move. Offsets keep
  sub-frame times; scaling maps `anchor + (frame − anchor) × factor`, rounds to
  whole comp frames and divides Bézier ease speeds by the factor.
- Host algorithm and preserved attributes follow the native rules in §9 Stage 4:
  values, interpolation, eases, continuity and auto-Bézier flags, spatial
  tangents, roving, labels, key selection and expressions survive; AE derives
  auto-Bézier/roving eases and linear/hold side speeds itself.
- Refused before mutation: no keyed property (`INVALID_VALUE`); keys merging onto
  one frame or leaving ±10800 s (`INVALID_VALUE`); time-stretched layers, value
  types outside 1D/2D/3D/spatial/color/shape/text, and Bézier sides with
  influence below 0.1 (`UNSUPPORTED`); locked/3D layers as for every write.
- A retimed layer is exclusive within one plan: no other operation on it may
  key, re-time its start (`setTiming` with `startFrame`), duplicate, delete,
  precompose or retime it again (`VALIDATION_FAILED`). Trim-only `setTiming`,
  rename, parenting, order and paint edits may accompany it.

Effect operations (Stage 9b-3; automatic, ES3-stub and native AE 26.5 suites
pass; installed-panel MCP check 2026-10-27):

- `addEffect {layer, effect, effectRef?, name?, params?}`, `setEffectParams
{layer, effect, params}`, `setEffectKeys {layer, effect, param, keys}`,
  `removeEffect`, `setEffectEnabled {enabled}` and `setEffectOrder {index}`
  (final one-based index among the layer's effects at that operation).
  `effectRef` is a separate namespace from layer refs, bound to its layer.
- Effects are addressed by `{ref}` from an earlier `addEffect` on the same
  layer, or by `{index, matchName}` from the layer's inspected `effects`
  (inspected layer IDs only). Inspected indices are identities at plan start:
  earlier removes/moves in the plan do not renumber them; a removed effect or
  a matchName mismatch refuses `PROPERTY_NOT_FOUND`. Effects copied by
  `duplicate` are not addressable in the same plan.
- The core resolves `effect` (catalog matchName, else a unique display name)
  and parameter names (matchName, else a unique name) against the captured
  catalog before validation, and checks values by captured type: number within
  min/max (whole when `integer`), checkbox `true`/`false`/0/1, dropdown 1-based
  index or item name, `[x, y]`/`[x, y, z]`, `#RRGGBB`, and `{id}`/`{ref}`/`null`
  for layer parameters (a live layer of the comp at that operation, locked
  allowed). Non-catalog or blocked effects refuse `UNSUPPORTED`; ambiguous
  names, out-of-range values and unknown dropdown items `INVALID_VALUE`;
  unknown parameters `PROPERTY_NOT_FOUND`; mask, custom and button parameters
  `UNSUPPORTED`. Params are written in the given object order (a dropdown can
  enable later parameters).
- Batches carry matchNames and self-describing values (number, boolean,
  `#RRGGBB`, point, layer target or null). The ES3 host adds only matchNames in
  `BATCH_CONTRACT.effects.matchNames` (generated `effect-names.json`, the
  unblocked catalog, §6.12) that `app.effects` still lists and
  `canAddProperty` accepts. For inspected effects its preflight checks the
  native parameter type, `hasMin`/`hasMax` range, dropdown integrality,
  expressions and `canVaryOverTime`; parameters of effects added in the same
  batch rely on the catalog, so a native mismatch there is an indexed partial
  failure. Wrappers are reacquired from the layer after every add, rename,
  remove and move.
- `setEffectParams` writes static values and removes that parameter's keys;
  `setEffectKeys` replaces all keys of one keyable parameter with 1–60 keys
  (named eases only: linear, hold, ease, easeIn, easeOut; checkboxes and
  dropdowns require hold). Eased keys use zero speed and 1/3 influence with
  AE's own ease-array length per key; new spatial keys get straight tangents.
  Expression-driven parameters refuse `UNSUPPORTED`. A key-retimed layer
  takes no `setEffectParams`/`setEffectKeys` in the same plan.
- Inspection: `ae_inspect_layers` lists every non-camera/light layer's
  `effects: {complete, items}` with `index`, `matchName`, `name`, `enabled` and,
  for catalog effects, settable parameters (matchName, name, plan-form value,
  `{timeSeconds, frame, value}` keys, `expressionEnabled`); third-party effects
  report `params: null` and can only be removed, toggled or moved. More than 32
  effects inspect as incomplete with no items and refuse every effect edit
  (`LIMIT_EXCEEDED`). The plan context keeps only matchNames and per-parameter
  keyed/expression flags. `ae_explain_comp` effect entries carry `index`.
- Bundling: `packages/core` and `packages/contracts` are `sideEffects: false`,
  so the panel bridge, UI and query client do not bundle the catalog.

Layer switch operations (Stage 9b-4; automatic, ES3-stub, native AE 26.5 and
installed-panel MCP checks pass):

- `createAdjustment {ref, name?}` adds a comp-size white solid with Adjustment
  Layer on, centered and spanning the comp; its solid source is recorded like
  `createSolid`'s (`createdSourceRefs`).
- `setBlendMode {layer, mode}`: 38 camelCase modes mapped in
  `BATCH_CONTRACT.blendModes` to AE's `BlendingMode` keys (AE's own spelling,
  e.g. `SILHOUETE_ALPHA`); a key the running AE lacks refuses `UNSUPPORTED`.
- `setLayerEnabled {layer, enabled}` is the video switch. Hidden layers still
  serve as mattes and effect layer inputs (Displacement Map Layer).
- `setTrackMatte {layer, matte, type}` uses AE 23+ `setTrackMatte` (`alpha`,
  `alphaInverted`, `luma`, `lumaInverted`; the matte may sit anywhere in the
  stack); `{matte: null}` without a type uses `removeTrackMatte`. The matte is a
  live, unlocked 2D layer of the comp, never the layer itself, and links may
  not form a cycle (`INVALID_VALUE`). AE 26.5 turns the matte layer's video off
  when linking (native-verified); the matte layer is then reported in
  `changedLayerIds`.
- Matte links are inspected (`trackMatte: {layerId, type} | null` in the plan
  context and layer summaries, with `adjustment` and `blendMode`). Deleting a
  layer that another live layer uses as its matte refuses `INVALID_VALUE`;
  precompose refuses either end of a link (`UNSUPPORTED`), now in core as well
  as the native preflight. `duplicate` copies keep the source's matte link.

Macro operations (Stage 4; real-AE verified 2026-10-25):

- Macros exist only in submitted plans. `expandPlan` in core rewrites them from
  the same pinned inspection into ordinary operations; validation, compilation,
  the batch identity and every result index refer to the **expanded** plan, and
  each expansion adds a warning naming the macro's index and the expanded
  index range. The host and the batch contract never see a macro.
- `stagger {layers: [{id}...] (2–1000 unique inspected IDs, no refs),
stepFrames: integer, order: given | topToBottom | bottomToTop}`. The first
  layer in order keeps its visible in-point (the earlier of in/out, so
  reversed layers line up by where the bar begins); each next layer moves whole
  (start, in, out and keys together, one `setTiming {startFrame}` each) so its
  visible in-point is `stepFrames` after the previous one. Zero aligns,
  negative runs backward, and re-running the same stagger changes nothing.
  `topToBottom` follows the inspected stack order; selection click order is
  not inspected, so the AI passes `given` for any other order.
- Refusals before mutation: unknown layer (`LAYER_NOT_FOUND`), an earlier
  `setTiming`, `setOrder`, `delete`, `precompose` or `stagger` of the same
  layers in the plan, and start or visible in-point off whole comp frames
  (`UNSUPPORTED`); locked/3D layers and native timing bounds through the
  ordinary `setTiming` validation.
  A refusal of the macro itself carries its submitted index; every other
  index refers to the expanded plan.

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
- animations[] { targetId, tracks[] { property, keys[] }
               | template? { id, params, startFrame } (from Stage 11) }
- metadata { prompt?, reference?, notes[] }
```

### 4.5 Template (Stage 11)

```text
Template
- id, version, name, category (entrance|exit|emphasis|loop|text|rig|layout)
- description (written for the AI: when to use, when not to)
- appliesTo (text|shape|any|group)
- params[] { name, type, default, min, max, description }
- build: operation list with parameter placeholders, relative frames
- preview: path to a reference render (GIF/PNG strip) approved by the owner
- approvedBy / approvedAt (owner approval gate, §Stage 11)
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

| Limit                                                 | Default                           |
| ----------------------------------------------------- | --------------------------------- |
| Operations per plan                                   | 300                               |
| Layers created per plan                               | 100                               |
| Keyframes per property per plan                       | 60                                |
| Comp duration created                                 | 120 s                             |
| Created comp size / frame rate / pixel aspect         | 4–30000 px / 1–999 fps / 0.01–100 |
| Layers moved by one precompose                        | 1000                              |
| Preview renders per task                              | 6                                 |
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
  comp/ID/order/settings signature (D8: comp time and layer selection are
  excluded; execution captures the live selection and restores the surviving
  IDs). Missing native revision fails closed; no
  weak fingerprint-only fallback. AE 26.5 verification confirms stable repeated
  project-wrapper access, unchanged inspect tokens, and invalidation by native
  project edits or host reload. A new host load/session invalidates old
  state; native IDs never recover by name.
- Mutations require a pinned inspected `hostSessionId`. Transport protocol is
  `ae-motion-agent/3` (Stage 8a), refusing other builds rather than assuming
  their mutation safety. Reinstall/reopen matching panel and client together.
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

| Tool                 | Stage | Mutates | Purpose                                                                                                     |
| -------------------- | ----- | ------- | ----------------------------------------------------------------------------------------------------------- |
| `ae_status`          | 3     | no      | Connection, AE version, project open, active comp                                                           |
| `ae_capabilities`    | 3     | no      | Supported operations, properties, ease classes, limits, templates count                                     |
| `ae_inspect_comp`    | 3     | no      | Comp settings + layer tree (ids, names, types, parents, in/out, key counts), `revision`                     |
| `ae_inspect_layers`  | 3     | no      | Detailed properties/keyframes/text style for given layer IDs or selection                                   |
| `ae_apply_plan`      | 3     | yes     | Validate + compile + execute an EditPlan in one undo group; `dryRun` option returns the compiled steps only |
| `ae_undo_last`       | 3     | no      | Return manual Ctrl+Z instructions (D5); never dispatch generic Undo or claim the plan was undone            |
| `ae_list_fonts`      | 3     | no      | Installed fonts (PostScript names) for text planning                                                        |
| `ae_list_effects`    | 9b    | no      | Built-in catalog effects AE still lists, by query/category, with category counts                            |
| `ae_describe_effect` | 9b    | no      | One effect's parameters: type, group, units, range, dropdown items, default, keyable                        |
| `ae_list_comps`      | 4     | no      | Project comps with folder, size, timing, layer count, active flag and top-level (`usedIn`) marker           |
| `ae_render_frame`    | 5     | no*     | Render one or more frames to PNG and return them as images (*writes temp files only)                        |
| `ae_explain_comp`    | 4     | no      | Structured summary: hierarchy, animated properties, expressions, effects, unsupported items                 |
| `ae_list_templates`  | 11    | no      | Templates with descriptions and params                                                                      |
| `ae_apply_template`  | 11    | yes     | Expand a template onto layers (sugar over `ae_apply_plan`)                                                  |
| `ae_save_template`   | 11    | no**    | Capture owned/selected animation as a new draft template (**writes template store)                          |
| `ae_build_scene`     | 7     | yes     | Validate + compile a SceneSpec into a new comp                                                              |
| `ae_compare_frames`  | 9     | no      | Compare a rendered frame with a reference image; return regions of large difference                         |
| `ae_raw_script`      | dev   | yes     | **Developer mode only**, disabled by default, never listed to normal clients, fully logged                  |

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

### Demo slice — first end-to-end use (S–M, optional before Stage 3)

Goal: the owner says "stagger these cards by 3 frames" in Claude Code and real,
editable keyframes appear in AE, as early as possible.

- [x] Minimal `apps/mcp-server` (stdio, `@modelcontextprotocol/sdk` 1.32.1)
      exposing `ae_status` (includes the project revision for comp creation),
      `ae_inspect_comp`, `ae_list_fonts` (exact PostScript names, needed for any
      text request) and `ae_apply_plan` (with `dryRun`) over the verified v1 core.
      The plan schema is `EDIT_PLAN_SCHEMA` from contracts; tool calls are
      serialized; refusals/uncertain outcomes come straight from the core, never
      replayed. Short usage rules are the server `instructions`. `npm run mcp`
      launches it from WSL with Windows Node (D1); Claude Code registers that
      command. No new host operations.
- [x] Verified: 7 MCP contract tests (tool list, contracts schema, MCP result
      equal to a direct core call, dry run/stale/raw/invalid without mutation,
      project comp creation, uncertain mutation not replayed, protocol errors)
      and 12/12 checks through the real stdio launcher, Windows Node, installed
      panel and AE 26.5x89 (comp creation, inspect, dry run, plan with outline/
      keys/offset, stale replay refusal, precompose). Exact cleanup restored an
      identical project snapshot.
- [ ] Owner tries 3–5 real requests on scratch comps and notes what felt wrong.
- Deferred (2026-10-08, owner-approved): the StaggerIt owner action (§4.9).
  Staggering already works as one plan of `setTiming` operations in one undo
  step; an owner action would need its own full native verification without new
  capability. Revisit in Stage 4 with the `stagger` operation.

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
- Protocol `ae-motion-agent/3` authenticates Windows `127.0.0.1:38422` only.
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

### Stage 2 — Verified EditPlan contract

**Checkpoint 2 passed — 2026-10-08, AE 26.5x89.** Plans run safely in real AE
without any AI. §4.3 is the operation contract; §4.8 remains the low-level batch
it compiles to. This is still a developer interface: no MCP tools, templates or
production rendering.

#### Runtime and interfaces

- `packages/contracts`: EditPlan v1 (`plan.ts`: aliases, ease classes, limits,
  the published `EDIT_PLAN_SCHEMA` for the future MCP adapter), normalized
  inspection (`inspection.ts`: `PlanContext`, `ProjectContext`, vector state) and
  batch descriptors (`batch.ts`). Node and ES3 validate the same data-only
  descriptors; parity tests cover every structural refusal class.
- `packages/core`: `capturePlanContext` (one pinned session/revision for comp,
  layers, vectors and fonts), `captureProjectContext`, `validatePlan` (semantic
  simulation in operation order: keys/custom speeds, timing, parent graph,
  deletion, ordering, vector contents, clones and precompose moves), deterministic
  `compilePlan` (one batch operation per plan operation, byte-stable, no clocks)
  and `applyPlan` (freshness recheck, dry run without dispatch, correlated typed
  results; malformed/uncertain callbacks report unknown changes, never replay).
- `PlanHost` is the narrow host interface. The independent fake (`tests/fake-ae`)
  implements it without evaluating JSX or calling the core validator, including
  native-only refusals (track mattes, unpreservable automatic keys) and injected
  partial failures/timeouts.
- ES3 host: native preflight is authoritative for state absent from inspection
  (handles/modes, track mattes, capabilities); one undo group per applied plan,
  created/moved identities recorded before metadata writes, selection restored
  after every attempted comp batch, indexed partial failures without rollback.

#### Verification contract

- **Automatic:** `npm run check` passes 986 tests (984 pass, 2 Windows-only
  skips in WSL) on Ubuntu and Windows CI: contracts/schema, Node/ES3 parity,
  semantic simulation, deterministic compilation, executor result validation,
  ES3 native-API-stub boundaries, the independent fake for every operation and
  error path, runner/lease/window refusals. Deliberately disabling key guards
  (keyed paint, index shifts, width bound, crossing links, track mattes, moved-ID
  checks, comp duration) fails the corresponding tests.
- **Native compiled fixtures (`npm run test:ae:plans`):** 28 hand-written plans
  in seven guarded harnesses pass 862 checks: plan/control 237, resources 90,
  geometry 120, timing 138, duplication 101, vector paint 80 and composition 96,
  plus 46 batch and 7 read-only regressions. Each slice covers native readback,
  preservation, pre-mutation refusals, a fixed indexed partial failure and exact
  scratch/source/folder/comp cleanup. Counts that include one metadata check per
  existing project item vary with the open project's inventory.
- **Installed production CEP:** Windows Node 22 drives the real
  `capturePlanContext`/`captureProjectContext`/`compilePlan`/`applyPlan` through
  the paired, byte-compared installed panel against fresh native contexts, with
  independent native readback and exact cleanup: earlier profile 230 core /
  63 native, timing 55 / 43, duplication 76 / 54, vector paint 59 / 19 and
  composition 65 / 40 checks. All callbacks completed and every lease released.
  (The final composition host differs from the installed copy only by one
  Prettier line join in a `var` declaration.)
- **Native semantics:** guarded scratch probes established each slice's AE 26.5
  behavior before coding (null/solid defaults, polygon/path bounds and overflow,
  timing setter order and reverse intervals, duplication, paint value ranges and
  `moveTo`, comp creation ranges, precompose ID replacement, comment inheritance
  and crossing-link rewrites).
- **Desktop discipline:** one owner "ready" per AE session; tests use only marked
  scratch resources, never save/reset/close the project or script Undo. Two
  completed composition runs needed recovery without replay: a cleanup ownership
  guard retained inherited-comment comps (the product fix above), and an ES3
  reserved identifier in a disposable readback was resolved from its exact
  bootstrap report. Both were cleaned under fresh leases with exact-ID checks and
  a verified empty project; the final rerun passed cleanly.

Verification boundaries: core dry run is not native approval; native-API-stub
failures (unavailable APIs, metadata-write failures, foreign cleanup refusals)
are automatic coverage, not forced real-AE failures. Large-project performance,
crash/cancel recovery and paging remain Stage 4/8 work. Stage 2 implements no
MCP adapter, audit log, templates or rendering.

### Stage 3 — Verified MCP server contract

**Checkpoint 3 passed — 2026-10-25, AE 26.5x89, Claude Code.** Any MCP client
controls AE only through validated EditPlans; no raw scripts exist in the tool
set.

#### Runtime and interfaces

- `apps/mcp-server` (stdio, `@modelcontextprotocol/sdk`): `ae_status`,
  `ae_capabilities`, `ae_inspect_comp`, `ae_inspect_layers`, `ae_list_fonts`,
  `ae_apply_plan` (with `dryRun`), `ae_undo_last`. Tool schemas come from
  `packages/contracts`; calls are serialized; refusals and uncertain outcomes
  come straight from the core and are never replayed.
- `ae_inspect_comp` returns a compact layer list (summary fields, keyed
  property counts, expression flags, text string, vector item count) from one
  pinned summary+detail read; `ae_inspect_layers` returns full detail for
  unique `layerIds` or, when omitted, the host's selection, fenced by the same
  revision. `ae_capabilities` is derived from contracts without an AE call.
  `ae_undo_last` reports the last applied (or partial) plan of the session and
  the manual Ctrl+Z; it never contacts AE (D5).
- Each applied plan is one AE undo group named `AE Motion Agent: <intent>`.
- Revisions carry a project-wide change counter: a plan in one comp makes every
  other comp's inspected revision stale (`STALE_STATE`, nothing changed).
- Guide `guides/using-ae-motion-agent.md` is bundled as text and served as MCP
  resource `ae-motion-agent://guides/using-ae-motion-agent` and prompt
  `using-ae-motion-agent`.
- Audit log: `createAuditLog` in core writes one JSONL file per session to
  ignored `logs/audit/` beside the token file. Every tool call records tool,
  arguments, status, error code and duration; `ae_apply_plan` also records its
  result; read results are not logged. Write failures never hide a result.

#### Verification contract

- **Automatic:** MCP contract tests (tool list, contracts schema, unknown tool,
  bad args, MCP result equal to a direct core call, dry run/stale/invalid
  without mutation, uncertain mutation not replayed) run in `npm test`.
- **S3 prompt suite (real AE, Claude Code, owner "ready"):** each prompt ran in
  its own fresh scratch comp of an otherwise empty project, with setup layers
  created by separate plans; the owner made the selections for prompts 3, 6
  and 8. 10/10 passed with native readback:
  1. "Create the text HELLO in the center of the active comp."
  2. "Make HELLO slide up 200 px over 15 frames."
  3. "Fade in the selected text over 8 frames starting at frame 10."
  4. "Create a blue circle 300 px wide in the bottom-left corner."
  5. "Make the background dark gray." (a full-frame solid under the content)
  6. "Rotate the selected shape 360° over 2 seconds."
  7. "Scale the logo from 0 to 100% with ease out over 12 frames."
  8. "Move all selected layers 100 px to the right." (no animation)
  9. "Change the text to WELCOME and make it bold."
  10. "Delete the circle you created."
- **Undo:** the owner stepped Ctrl+Z through the 19 plans of the run; each
  press reverted exactly one plan.
- **Audit log:** one entry per tool call (47 by the end of the unattended
  part), including the one `STALE_STATE` refusal; every applied plan entry
  holds its plan and result.

Open items (not Checkpoint 3 criteria):

- Codex and Gemini CLI configs are documented in README but not yet run
  against real AE; run the S3 suite from a second client.
- `createText` positions the baseline (center-justified), so "centered" text
  sits about half its cap height high unless the plan also sets `anchorPoint`
  from the inspected `sourceRect`. The guide documents the workaround; a
  vertically centered creation option is a candidate for Stage 4.
- No comp is made active by `createComp`; "the active comp" prompts on a fresh
  comp target it by id.

### Stage 4 — Verified editing contract

**Checkpoint 4 passed — 2026-10-25, AE 26.5x89.** Plans edit existing work:
`stagger`, `offsetKeys`, `scaleKeyTiming` (§4.3) on top of the verified v1
vocabulary, plus `ae_explain_comp` and paged `ae_inspect_comp`.

#### Runtime and interfaces

- Operations and refusals: §4.3 "Key retiming" and "Macro operations".
- Native key-retiming rules (from the guarded 4a probe, 15 property kinds):
  snapshot, clear roving, move keys in place in a collision-free order (keys
  moving earlier ascending, then keys moving later descending; set the new
  time, then remove the old key), then per key write ease **before**
  interpolation types, then continuity, auto-Bézier, spatial data, label and
  selection, and re-enable roving last; never remove a property's last key
  (Time Remapping stays enabled). AE derives auto-Bézier and roving eases,
  roving times and linear/hold side speeds. Bézier sides reading influence
  below 0.1 are unwritable and refuse. Spatial key APIs apply only to
  `TwoD_SPATIAL`/`ThreeD_SPATIAL` values (Shape and color report `isSpatial`
  but refuse them). Adding a sibling property invalidates earlier property
  objects. Rewritten key values are exact to AE's storage precision: a real
  project's Position keys moved by ~1e-7 px.
- `explainLayers {compId, offset, limit ≤ 50}` (read-only host method) and core
  `explainComp` behind `ae_explain_comp`: per-layer flags, track matte, source,
  effects, mask/marker counts, every keyed property (display path +
  matchName, ≤ 100) and expressions (≤ 50, text ≤ 160 chars) with truncation
  flags; full hierarchy, totals, paging and what plans cannot edit.
  `ae_inspect_comp` pages details (`offset`, `limit`, default 200) and adds a
  type summary above 200 layers.
- `npm run fixture:s4 -- --owner-ready` builds the 20-layer S4 fixture from
  `tests/fixtures/s4-fixture.mjs` through the production MCP server plus
  `tests/host/S4Fixture-SelfTest.jsx` (effects, expression, adjustment flag,
  card selection; marked layers only).

#### Verification contract

- **Automatic:** `npm run check` passes 1053 tests on Ubuntu and Windows CI,
  including Node/ES3 parity for both retime operations, the exclusivity rule,
  host refusals before any write, the fake, explain and paging.
- **Native:** `npm run test:ae:plans` runs eight harnesses; the new
  `CompiledRetime` checks 1298 attributes across offset ±, ×1.5 scaling and
  three refusals. Read-only 7/7 and batch 46/46 still pass. The installed panel
  was updated by guarded close, byte-compared install and verified reopen.
- **S4 suite (10/10)** on the fixture through the production stdio MCP server,
  each mutating prompt one plan with a full before/after diff showing only the
  intended change:
  1. "Explain how this comp is built."
  2. "Stagger the selected layers by 2 frames."
  3. "Make all title layers 20% bigger."
  4. "Shift every keyframe of the icon layers 10 frames later."
  5. "Make the whole animation 25% faster."
  6. "Recolor every blue shape to #FF5A36."
  7. "Parent the three icons to a new null called ICONS_CTRL." — first attempt
     moved the icons because the guide omitted that parenting keeps local
     Position; the guide now says so and a fresh-fixture rerun passed.
  8. "Rename the layers so they describe what they are."
  9. "Which layers have expressions or effects?"
  10. "Make the subtitle start 5 frames after the title finishes."
      Diff notes: a new layer shifts other indices, and AE seeds `wiggle()` by
      layer index, so a wiggle layer's evaluated value changes with the stack.
- **Owner real-project check (approved):** on a copy (`Repsbase-test.aep`,
  comp "Text At Start", four keyed Geist text layers) the explain plus four
  edits — 25% faster via `scaleKeyTiming`, `stagger` 3 frames, 110% scale,
  descriptive renames — each one plan with only the intended diff.

Follow-ups shipped after the checkpoint (2026-10-25, native suites and panel
update repeated, verified on the owner's copy):

- `ae_list_comps {query?, limit?}` over read-only host `listComps {offset,
limit ≤ 500}`: id, name, folder path, size, fps, duration frames, layer
  count, `active`, `usedIn` (0 = top-level), fenced by the project revision
  across pages.
- `ae_inspect_layers` keys report native `inInterpolation`/`outInterpolation`,
  `incoming`/`outgoing` eases, auto-Bézier/continuous flags and `planEase`: the
  exact `setKeyframes` ease for that key (`hold`, `linear`, or `custom` when
  both sides are Bézier with influence ≥ 0.1 and non-negative speeds), else
  null. The plan context still uses only key times and values.

Open items:

- Selection click order is not inspected (`stagger` offers stack orders and
  `given`).
- An S3/S4 run from a second MCP client is still open from Stage 3.

### Stage 5 — Verified self-check contract

**Checkpoint 5 passed — 2026-10-25, AE 26.5x89.** The AI renders its work,
reads structural warnings, fixes obvious mistakes in at most two passes and
stops.

#### Runtime and interfaces

- Decision (open question 2): `ae_apply_plan` does not auto-render; every
  applied plan returns structural `Check:` warnings and renders happen on
  request, as the self-check guide directs.
- `ae_render_frame {compId?, frames? (1–6), fromLastPlan?, maxSize? 256–2048}`
  over read-only host `renderFrame` (`saveFrameToPng`, D4). The host names the
  files in `%TEMP%/ae-motion-agent-renders/` (request ID plus index); core
  `collectRenders` accepts only those files, waits until each PNG decodes
  completely (CRC, end chunk, 120 s), keeps AE's background-matted RGB opaque
  (AE writes transparent pixels with the comp background color, 16-bit),
  box-downscales and always deletes the files; stale renders are swept.
  Renders follow the comp's viewer resolution. `fromLastPlan` is per MCP
  session (the server remembers its last applied plan's key frames).
- PNG decode/encode: `packages/visual`, copied from figma-to-ae
  `packages/visual-diff` at commit 5dc607e.
- Structural checks: read-only host `checkLayers {compId, layerIds ≤ 100,
frames ≤ 6}` returns comp-space boxes (2D affine chain through parents over
  `sourceRectAtTime` or source size, post-expression values), opacity, time
  range and empty text. `applyPlan` checks created and visibly changed layers
  (not rename/order/paint-only edits) at the plan's key frames, judges each at
  its last in-range frame (entrances are not flagged) and warns on fully or
  mostly off-screen, opacity 0 and empty text; 3D layers are skipped and a
  failed check stays advisory.
- Guide `guides/self-check.md` (resource `ae-motion-agent://guides/self-check`,
  prompt `self-check`): read warnings, render, check off-screen, overlap,
  contrast, invisible layers, timing and the request, fix at most twice, stop
  and report.

#### Verification contract

- **Automatic:** `npm run check` passes 1066 tests: render waiting, foreign
  path refusal, timeout cleanup, stale sweep and matted-background colors;
  check rules, target/frame selection, advisory failure; ES3 transform math on
  a rotated, scaled, parented layer; MCP tools and guides.
- **Native:** read-only 7/7 and all eight plan harnesses with the new host
  methods; panel updated by the guarded procedure; a read-only check on the
  owner's comp matched its render.
- **Checkpoint cases (real AE, six fresh comps, self-check workflow):**
  1. Text off-screen — flagged "completely off-screen", fixed in one pass.
  2. Logo over the title — no warning (overlap needs pixels), seen in the
     render, fixed in one pass.
  3. White text on white — seen in the render, fixed in one pass.
  4. Fade ending at opacity 0 — flagged "invisible", fixed in one pass.
  5. Good scene — no warnings, clean render, left unchanged.
  6. 200 px sentence on one line, fully visible — flagged 36% visible; after
     one pass the AI stopped and explained it cannot fit (5291 px box vs a
     1920 px comp: three lines, or about 68 px on one line).
     The first real render also exposed and fixed double background compositing.

### Stage 6 — (number retired)

The owner reordered the roadmap on 2026-10-25: scenes, hardening and image
recreation (Stages 7–9) come first, then the chat panel (Stage 10), then
templates (Stage 11). Stage 6 stays unused so later numbers keep their meaning.

### Stage 7 — Scenes from a prompt contract

**Checkpoint 7 passed — 2026-10-25, AE 26.5x89.** "Make a 5-second intro"
builds a clean, editable scene in a new comp. The owner rated the second S7
run (with motion curves) "Usable starting point" and deferred further polish;
the first run (AE's soft named eases, easing direction mistake) was "rough".

#### Runtime and interfaces

- SceneSpec v1 (§4.4, `packages/contracts/src/scene.ts`, `sceneProblem`,
  `SCENE_SPEC_SCHEMA`) compiles in core (`compileScene`) into ordinary plans:
  one project plan (`createComp`) and one comp plan (elements bottom to top,
  parenting, keys). Everything passes the plan validator, host preflight and
  structural checks.
- Elements: `text`, `shape` (rect/ellipse/polygon/path, with `fill`,
  `fillOpacity` and `stroke`), `solid`, `null`, `group`, `image` and `rig`.
  Colors are `#RRGGBB` or palette roles (`background`, `text`, `muted`,
  `accent`, `accent2`); text uses `display`/`body` roles or an exact font.
  Style presets (`STYLES`): midnight, daylight, bold, pastel, mono, each a
  palette plus font candidates with installed fallbacks (open question 4).
- Layout: `position` in comp pixels or `align` inside a safe area (default 5%);
  children of groups are created in parent space; position keys of parented
  elements are local.
- Animation tracks use plan keys, or `curve` (one name or one per segment; keys
  `{frame, value}`): `linear`, `outSoft`/`out`/`outStrong`/`outExpo`, the
  matching `in*` and `inOut*` families, and `overshoot` (+10% at 60% of the
  segment, then an `inOut` settle; not on opacity, at least 4 frames). Curves
  compile to custom keys at speed 0 with fixed influences (`SCENE_CURVES`;
  0.1/0.1 is exactly linear). The owner's own curves were read as a reference
  only, never a default. Named plan eases follow AE: `easeOut` eases leaving a
  key.
- Rigs (`packages/core/src/rigs.ts`): `bicycle` and `loader` expand into
  parented shapes and keys; the rig id works as a parent and animation target.
- `createImage {ref, name, file, position, size?}`: an absolute local Windows
  PNG/JPEG path the user gave (no UNC/device paths or `.`/`..`, ≤ 260 chars,
  ≤ 50 MB), checked in Node and ES3, preflighted natively (exists, `File.length`
  ≥ 0 because AE reports a file path as an existing `Folder`, importable) and
  imported into one owned "AE Motion Agent Assets" folder.
- `ae_build_scene {scene, dryRun?}` reads installed fonts, applies the comp and
  layer plans, measures texts with `checkLayers` at their settled frame and
  shrinks or re-aligns them in one fit plan. The result maps element ids to
  layer ids, lists fitted texts and says how many Ctrl+Z revert the scene.
- Guide `scene-building` (resource and prompt) teaches the spec, curve choice
  by brief, timing and the self-check loop.

#### Tests and evidence

- Automatic: scene validation and compile determinism, rigs, curves and
  overshoot, image path rules and ES3 preflight (stub models AE's
  File/Folder behaviour), build-scene with the fit pass on the fake.
- Real AE: all five S7 prompts built (kinetic intro, logo reveal with an
  imported PNG, three-feature slide, bicycle rider, 2-second loader), named
  layers and clean hierarchy, written key influences read back as compiled.

Prompt suite S7 (rerun after scene changes):

1. "5-second kinetic typography intro: 'BUILD SOMETHING GREAT', dark palette."
2. "Logo reveal with my logo file and tagline." (asset import)
3. "Three-feature explainer slide: icon + title + line for each, staggered."
4. "Simple geometric character riding a bicycle left to right."
5. "Looping loader animation, 2 seconds."

Open items: motion polish (the owner will refine later; the bicycle rider's
pedalling is the weakest part), an optional owner "house style" curve set.

### Stage 8 — Hardening contract

**Checkpoint 8 closed — 2026-10-26, AE 26.5x89, by owner decision.** The
native suites, cancel and the 500-layer budget passed on the installed build.
The owner waived the remaining desktop checks (panel restart and bridge loss,
AE kill mid-plan, the panel Cancel click, the 1-hour 50-plan session, the
owner week) and moved on to Stage 9. They stay unverified; run them if a
failure points there. `v1.0` is not tagged.

#### Runtime and interfaces

- **Version check.** `VERSION` (= root `package.json`, test-enforced) and
  `BUILD_ID` = version + FNV-1a digest of `PROTOCOL` and `HOST_CONTRACT`,
  computed browser-safe in contracts. `register`/`registered` carry `build`;
  the bridge refuses a peer whose build differs (`PROTOCOL_MISMATCH`, hint:
  rebuild, `npm run panel:install`, reopen the panel, restart the MCP
  client). `ae_status` reports server and panel builds; the panel shows its
  version. Protocol `ae-motion-agent/3`.
- **Cancel.** A `cancel` envelope (client → bridge → panel) names the
  in-flight mutating request. The panel writes
  `%TEMP%/ae-motion-agent-cancel/<requestId>`; the host checks it before each
  operation and stops with `CANCELLED`, reported as `partial` with
  `operationIndex` and `partialChanges` (false when no operation started).
  Changes so far stay inside the plan's one undo group. Triggers: MCP request
  cancellation of `ae_apply_plan`/`ae_build_scene` and the panel's Cancel
  button. Best-effort: a cancel after the last operation changes nothing.
  Real AE: an MCP abort of a 300-operation plan stopped at operation 163 with
  exactly 163 layers changed.
- **Large comps.** Plan context and MCP detail inspection read
  `inspectLayers` in chunks (`LIMITS.inspectChunk` = 100) under one revision,
  keeping 500–1000-layer comps under the 2 MB payload limit. Budget (500
  layers): `ae_inspect_comp` ≤ 5 s, a 10-operation plan ≤ 15 s. Measured:
  1.3 s, 4.2 s; a 300-operation plan 5.2 s; 100 created layers per plan
  1.7–4.4 s.
- **Logs and temp.** An audit session file rolls at 10 MB; startup keeps the
  newest 100 files and drops files older than 30 days. `npm run logs:clean`
  deletes audit logs, render temp files and cancel markers.
- **Uninstall.** `npm run panel:uninstall` removes only our ownership-checked
  user CEP folder and prints the MCP removal command; the repo token stays.
- **Recovery.** Disconnected `ae_status` returns `connected: false` with
  numbered recovery steps; `AE_NOT_CONNECTED`/`STALE_STATE` hints say what to
  do. Already earlier: panel reconnect with backoff, a new host session per
  panel load, client reconnect only before a new request, no replay, stale
  render cleanup after one hour.
- README covers install, MCP setup per client, usage, limits, uninstall and
  troubleshooting.

### Stage 9 — Recreate from an image contract

**Checkpoint 9 passed — 2026-10-26, AE 26.5, by owner decision.** The five
reference tests were built in real AE through the MCP tools (one build, at
most two corrections each); the owner approved the stage after rating the
effect test v2 usable, with the other ratings and further polish deferred.

#### Workflow and interfaces

- Workflow: the AI reads the image (vision in the MCP client) → writes a
  SceneSpec with `confidence` per element → `ae_build_scene` in a new comp →
  `ae_render_frame` → `ae_compare_frames` → at most two corrections. Guide
  resource and prompt `recreation-workflow`.
- `ae_compare_frames {reference, compId?, frame?, maxSize? 256–1024 (512)}`
  (read-only): `reference` follows the `createImage` path rule (absolute local
  Windows PNG/JPEG, ≤ 260 chars, ≤ 50 MB; JPEG via `jpeg-js` 0.4.4, BSD-3) and
  is read only by the server, never logged or copied. It renders one frame,
  composites the reference over the comp background, stretches it to the
  render size (warning above 1% aspect difference) and returns `similarity`
  (100 × (1 − mean absolute error)), `meanAbsoluteError`, `changedPixelRatio`
  (channel delta > 32), up to 8 `regions` in comp pixels (16-cell grid on the
  long side, cells with mean delta ≥ 0.1 merged 4-connected, largest first)
  with `kind` (`missing`/`extra`/`color`/`shape`) and reference/render
  colors, plus one image: reference | render | differences
  (`packages/visual/src/compare.ts`). Real AE: 0.8 s on 1920×1080.
- Fallback order native → `approximation` → `image` (a file the user gave) →
  `placeholder`, recorded per SceneSpec element as `fallback` with
  `confidence` `high`/`medium`/`low`; validated and echoed in the build
  result's `recreation` list, never compiled.

#### Evidence

Similarity first → final: typography (upload modal) 99.2 → 99.3; shape-heavy
(status pills) 97.9 → 98.1; logo (Drive menu, 3×, owner logo files as
`image`) 96.1 → 96.7; missing font (date picker, Gilroy substitute) 96.0 →
96.2; effect (glowing button) 93.6 → 95.2 (v1 rejected for hard-edged glows;
v2 with glows from 10–16 stacked 4–9% steps approved, 94.9). Extra: the Linear
website (1440×900, 89 layers) 96.1.

#### Open items (later work, not scheduled)

- Text: no left/right alignment (left-aligned labels need the measured
  width), no letter-spacing/tracking (text runs ~7% wide against tight web
  type), one style per text layer; `setProperty` position on text sets the
  baseline anchor, not the visual middle `layout.position` uses.
- Shapes: no corner radius (paths with tangents instead), no rotation on
  SceneSpec elements, no gradient fill, feather or blur (soft glows need
  stacked steps).
- The 100-element SceneSpec cap is hit by dense frames (a month calendar).
- The off-screen check reported a correctly placed rescaled image as 43%
  visible.
- Optional helpers (color sampling, palette, text-box detection) were not
  needed; the compare tool can't read `\\wsl.localhost` paths.

### Stage 9b — Effects and motion features (L)

Goal: the AI can use every built-in AE effect (displacement maps, Colorama,
glows, blurs, gradients, distortions, …) plus the motion features the Stage 9
references and the Stage 12 experiment missed. Inserted before the rest of
Stage 10 by the owner (2026-10-26). On 2026-10-27, after 9b-4, the owner moved
Stage 10 ahead: 9b-5 and 9b-6 (and Checkpoint 9b) follow Checkpoint 10.

Approach:

- **Effect catalog.** A dev script adds each built-in effect from
  `app.effects` to a marked scratch solid in real AE 26.5 and records its
  matchName, display name, category and parameters (matchName, value type,
  min/max, dropdown items, keyable). Effects that throw or hang are
  `blocked`. The result is tracked contracts data, so invariant §6.12 holds:
  every matchName the host adds came from this capture. At runtime only
  catalog effects that `app.effects` still lists are offered. Third-party
  plugins stay a non-goal (§1.3).
- **Parameter values** by type: number (within the captured range), point
  `[x, y]` / `[x, y, z]`, color `#RRGGBB`, checkbox, dropdown item (name or
  1-based index), and layer reference `{id}` (same comp; the host resolves
  it to the native index, e.g. Displacement Map Layer). `CUSTOM_VALUE` and
  `NO_VALUE` parameters (Curves, Colorama's custom output cycle) refuse
  `UNSUPPORTED`; their presets and other parameters stay usable.
- **Limits:** at most 16 effects per layer and 64 effect operations per plan;
  the self-check render warns when a frame takes long.

Milestones:

- [x] **9b-1 — Fixes from Stage 12** (2026-10-26, real AE 26.5). Contract:
      opacity keyed on a SceneSpec `group`/`null` is compiled as the same keys
      on every visible descendant (nested groups pass through) and the null
      gets none; a descendant that would also get other opacity keys, or a
      group with no visible descendant, is refused `VALIDATION_FAILED`. Text
      `position` keys name the visual middle like `layout.position` and are
      shifted by the estimated baseline offset. The build's text fit aligns
      parented text from its layer-space `sourceRect` (independent of the
      parent's motion) and measures every text at the last key of it or its
      ancestors. D8 (§3.6): comp time and layer selection left the revision.
      Evidence: a scratch comp with a group fade, a moving group with parented
      text and a slid text settled at (960.0, 640.0) and y 220.2 for targets
      (960, 640) and 220, with no check warnings.
- [x] **9b-2 — Effect catalog** (2026-10-26, real AE 26.5x89). Contract:
      `npm run capture:effects -- --owner-ready` runs
      `tests/host/EffectCatalog-Capture.jsx` under the session lease. It
      lists `app.effects`, then adds only effects in Adobe's menu categories
      (`scripts/effect-catalog.mjs`; uncategorized preset pseudo-effects,
      vendor categories and `ISL MochaShapeImporter` are never added) one at a
      time to a marked scratch solid, logging a `start` line first so a hang
      names its effect (`--skip` it on rerun; the lease is kept). The loop
      counter is checked: in the first run Mocha AE's plugin code reset it and
      the capture repeated forever. Catalog: generated, Prettier-ignored
      `packages/contracts/src/effect-catalog.json` (`--from` regenerates it
      without AE), validated on load by `effectCatalogProblem` and exported
      only from the `@ae-motion-agent/contracts/effects` subpath, so the panel
      and query client stay small. Parameter types: number (units, bounded
      min/max, `integer` when set values snap), checkbox, dropdown (1-based
      items), point2/point3, color (`#RRGGBB` default), layer, mask, custom
      (CUSTOM_VALUE and runtime-filled popups such as OCIO colour spaces) and
      button; topic markers become `group` labels. Host method `listEffects`
      returns installed matchNames; `ae_list_effects` (query, category, limit) and
      `ae_describe_effect` (effect) offer only unblocked catalog
      entries that AE still lists, resolving the exact matchName first, then
      a unique display name. Evidence: 502 listed, 336 captured (333 with
      parameters, 3 blocked: Basic Text, Path Text and Numbers return no
      effect), 0 failures, project items unchanged; read-only suite 8/8 with
      the new `listEffects` check. Audio effects add to a solid and stay in
      the catalog. Installed panel 0.8.0+07dca033 (server and panel builds
      match), read-only MCP check: 333 effects in 21 categories (Generate 26,
      "blur" 22), no third-party plugins; Displacement Map, Colorama and
      Gaussian Blur (by display name) describe with correct types and
      dropdown items, Colorama Output Cycle is `custom`; `mochaAECC` is
      refused (`UNSUPPORTED`).
- [x] **9b-3 — Effect operations.** Built 2026-10-27 to the §4.3 "Effect
      operations" contract: Node and ES3 validation, fake-AE model, ES3 stub
      tests, inspection and guide text; `npm run check` passes. Native suite
      2026-10-27, AE 26.5x89: all nine plan harnesses pass, effects 35/35
      (add/name/enable/order/remove, number/checkbox/dropdown/colour/point
      values and keys, named eases, layer links by ID, inspected-index
      identity, six pre-mutation refusals, the 16-effect bound). The first run
      found that Gradient Ramp's Start of Ramp reports `isSpatial` with a
      `TwoD` value type; spatial tangents are now set only for spatial value
      types. Installed-panel MCP check 2026-10-27 (server and panel
      0.8.0+3ba99084): in a new scratch comp one plan created an ellipse,
      added Glow (threshold, intensity) and Gaussian Blur (blurriness, Repeat
      Edge Pixels off) and keyed Glow Radius 10→80 over frames 0–30;
      `ae_inspect_layers` read back both effects, every set value and both
      keys; renders at frames 0 and 30 show the glow growing over the blur.
      The plan took 8 s in AE; the scratch layer was deleted by plan.
- [x] **9b-4 — Layer features effects depend on.** Built 2026-10-27 to the
      §4.3 "Layer switch operations" contract; `npm run check` passes. Native
      run 2026-10-27, AE 26.5x89: all ten plan harnesses passed (switches
      62/62: adjustment layer, every blend mode and matte type round-trip,
      hidden Displacement Map layer, matte refusals, remove-then-delete) on a
      clean rerun. Installed-panel MCP check 2026-10-27 (server and panel
      0.8.0+984d5118): in a new scratch comp one 11-operation plan created
      four shapes, linked an ellipse as the luma matte of a rectangle set to
      Screen, hid one shape, hid and re-showed another, and added an
      adjustment layer with Tint; `ae_inspect_layers` read back
      `trackMatte {layerId, luma}`, `blendMode: screen`, the matte and hidden
      shape `enabled: false`, `adjustment: true` and every Tint value; the
      frame 0 render shows the screened rectangle only inside the ellipse,
      tinted, with neither hidden layer drawn. The plan took 8.5 s in AE; a
      second plan removed the matte link and deleted the layers, returning
      the comp revision to its empty state.
- [ ] **9b-5 — Shape and text features.** Trim paths (start/end/offset keys)
      for draw-on, keyed fill/stroke colour on shapes, rectangle roundness
      (corner radius), text tracking and left/center/right justification.
      Gradients come from the Gradient Ramp / 4-Color Gradient effects because
      shape gradient colours are not reliably scriptable.
- [ ] **9b-6 — SceneSpec and guide.** `effects` per SceneSpec element with
      parameter keys; guide resource `effects` with recipes (soft glow, drop
      shadow, gradient background, displacement-map distortion, Colorama
      colour cycle, motion blur look, light sweep) and when to use each.

Tests:

- 🤖 Catalog schema; parameter validation per value type and range;
  unsupported parameter refusal; layer-reference resolution; fake-AE runs of
  every new operation. (Group opacity, text key offset, parented fit and the
  D8 fence have tests since 9b-1.)
- 🎬 Native suite in scratch comps: add/set/key/reorder/remove effects of each
  value type, Displacement Map with a hidden map layer, Colorama preset on an
  adjustment layer, track mattes, trim paths, colour keys, roundness,
  tracking/justification; one Ctrl+Z each; selection restored.
- 👀 Rebuild the three Stage 12 clips and the Stage 9 effect reference with the
  new features; the owner rates them against the earlier builds.

✅ **Checkpoint 9b:** automatic and native suites pass in AE 26.5 and the owner
rates the rebuilt clips better than the Stage 12 builds. Tag `stage-9b`.

### Stage 10 — Chat panel inside AE (M–L)

**Current stage.** Paused on 2026-10-26 after 10a and part of 10b/10c, resumed
by the owner on 2026-10-27 ahead of 9b-5/9b-6 with a new panel design (10c
below; mock-ups were approved step by step in the owner's Downloads folder).

Goal: the owner types requests in an AE panel and the AI plans, applies,
renders and self-checks there, with the same safety as any MCP client.

Decisions (2026-10-25, owner): the panel chats with the AI and comes after
Stage 9; templates follow it; backends are the owner's Claude subscription
(Claude Code run headless on this PC) and, optionally, an Anthropic API key.
Milestones 10a–10c were built early (before the order was clarified) and are
installed and working; Stage 9 passed on 2026-10-26.

Design:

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
  `mcp__ae-motion-agent__*` tools (no shell, file or web tools) and a short
  panel system prompt; cancel stops the process and the next message resumes
  its session id.
- API-key backend: a Messages API tool loop over the same tool layer
  (`createAeMcpServer` in process). The key lives in a user-level config file
  outside the repo, is never logged, echoed to the panel or bundled.
- One conversation at a time; cancel stops the current turn without replaying
  any plan; every applied plan stays one Ctrl+Z; the audit log records panel
  sessions like any client.

Milestones:

- [x] **10a — Spike (D7).** Prove headless Claude Code with the owner's subscription,
      the tool allowlist and our MCP server from Windows (native or via WSL),
      streaming events and session resume; prove CEP Node 17 can start and
      supervise the runner. Record the result as decision D7.
- [ ] **10b — Agent runner.** Subscription backend, events, cancellation and
      resume, installer configuration and fake-spawn tests are done; the
      API-key backend (Messages API tool loop over the same tools, key in a
      user-level file) follows the chat UI.
- [x] **10c — Panel chat UI (redesign, owner 2026-10-27).** Already done and
      kept: streamed replies, tool and plan results (intent, applied or not,
      `Check:` warnings, Ctrl+Z hint), render thumbnails, Enter to send,
      Shift+Enter for a new line, Stop, busy states, a "chat is off" note, all
      model and AE text via `textContent`, CSP `img-src data:` only, default
      panel size 360×540; the installed runner answered a real request.
      Design contract (approved mock-ups):
  - **Look.** Flat and dark, no gradients or glows except the logo tile:
    background `#0e0f12`, cards `#17181c`, fields `rgba(255,255,255,.05)`,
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
  - **Evidence (2026-10-27, AE 26.5).** `npm run check` passed (commit
    330a8af); the installed panel connected; live `panelContext` read the
    active "Comp 1" at frame 121 with two selected layers (IDs 13, 14) in
    click order, the same with an explicit `compId`, and refused an unknown
    comp with `COMP_NOT_FOUND`; the owner confirmed the intro, comp headline
    and the **+** chips in AE.
  - **Milestones and tests.** **10c-1** look, logo, intro, top bar, start screen, composer,
    Tools and conversation; **10c-2** model menu; **10c-3** **+** menu with
    `panelContext` (ES3 host, contract, fake and native read-only checks).
    Tests: DOM-stub tests for sending, events, chips, menus, attachments,
    comp context, model switch and chat-off; runner test for the model
    switch; `npm run check`; installed panel in AE 26.5; the owner's look.
- [ ] **10d — Checkpoint run.** S3 prompts and the Stage 5 self-check cases
      typed into the panel in real AE; owner runs 3–5 real requests from the
      panel.

✅ **Checkpoint 10:** the owner completes real requests from the panel with the
subscription backend (and the API-key backend if a key is supplied), every
plan one Ctrl+Z, no tools beyond ae-motion-agent. Tag `stage-10`.

### Stage 11 — Template library v1 (M–L)

Goal: good-looking motion from the owner's taste (moved after Stage 9 by the
owner, 2026-10-25).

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

✅ **Checkpoint 11:** all 8 templates approved by the owner. Tag `stage-11`.

### Stage 12 — Video recreation experiment (research)

Goal: find out whether it is worth building.

- Extract key frames (scene cuts, big visual changes) with ffmpeg; send only a
  few downscaled frames to the AI.
- AI identifies elements and their start/settle states; build with templates
  and keyframes at those timing landmarks.
- Try 3 simple clips (title entrance, two-scene explainer, logo reveal).

✅ **Checkpoint 12:** a written decision in this file: continue (with a new
stage plan), park, or drop.

#### Experiment run — 2026-10-26, AE 26.5 (side experiment during Stage 10)

Run early at the owner's request, without product code changes. Clips from
the owner's Desktop references; ffmpeg contact sheets at 10 fps gave the
timing landmarks, the AI built each clip with one `ae_build_scene` (holds and
keyframes at the landmarks, no templates yet) plus one `ae_apply_plan`
correction, then `ae_compare_frames` against full-size stills.

| Clip (comp)                                                  | Landmark similarity       |
| ------------------------------------------------------------ | ------------------------- |
| Title entrance — Google Vids 0–4 s, word swaps (S12 Clip1)   | 98.6 / 98.1 / 98.6        |
| Two-scene explainer — Google Vids 79.5–84 s (S12 Clip2)      | 98.5 / 98.8 / 96.4 / 98.5 |
| Logo reveal — Coeh branding 17–23.7 s, 26 layers (S12 Clip3) | 99.1 / 99.0 / 95.7 / 97.7 |

Findings:

- Timing is the easy part: a numbered 10 fps contact sheet was enough to read
  appear/swap/settle frames; ffmpeg scene detection only finds hard cuts and
  missed all in-shot motion design.
- What separates the builds from the references is missing native features,
  not planning: trim-path draw-on (Coeh), colour animation (each colour state
  became its own layer set with hold opacity), gradients, blur/glow on text
  and backgrounds, a slow camera drift, cursors.
- Text `position` keys move the baseline anchor while `layout.position` is
  the visual middle, so animated text landed ~40 px high until corrected.
- Opacity keyed on a SceneSpec `group` does nothing (AE null opacity does not
  reach children) and nothing warns; the logo stayed visible until each child
  got its own keys.
- The build's text fit skipped parented text (Clip3 `fitted: []`).
- While the owner scrubbed or selected layers, `ae_apply_plan` failed with
  `STALE_STATE` three times: comp time and selection are part of the revision.
- The four fixes above shipped in Stage 9b-1.

Recommendation: **park.** The keyframe-landmark workflow works, but more
fidelity needs general features (draw-on, colour keys, gradients/blur, group
opacity) that would help image recreation and templates just as much; build
those first, then revisit video. Decision pending the owner.

#### Rerun with effects and mattes — 2026-10-27, AE 26.5 (after 9b-4)

Owner-requested rerun, again without product code changes: the same clips
and stills, each built with one `ae_build_scene` plus one effects plan and at
most two correction plans (comps "S12b Clip1 Title", "S12b Clip2 Explainer",
"S12b Clip3 Coeh").

| Clip                | Landmark similarity (earlier build)                          |
| ------------------- | ------------------------------------------------------------ |
| Title entrance      | 98.8 / 98.5 / 98.8 (98.6 / 98.1 / 98.6)                      |
| Two-scene explainer | 98.9 / 98.8 / 96.7 / 98.8 / 98.9 (98.5 / 98.8 / 96.4 / 98.5) |
| Logo reveal         | 99.1 / 99.4 / 97.6 / 99.2 (99.1 / 99.0 / 95.7 / 97.7)        |

Findings:

- Every landmark is equal or better; the logo reveal gained most and needs 13
  layers instead of 26. Hold-keyed Fill effect colours replace one layer set
  per colour state; Linear/Radial Wipe stand in for draw-on and the erase;
  Gradient Ramp solids with alpha track mattes give gradient words; Glow plus
  Directional Blur give the smeared glowing words; Drop Shadow lifts the UI
  button.
- Wipes are directional, not along the stroke, so the logo draw-on is still
  approximate: true trim paths, keyed stroke colour and shape roundness (the
  button was a hand-traced Bezier path) are 9b-5.
- Text layers are comp-sized, so Linear Wipe completion maps to comp x, not
  to the word: a 0→100 key barely touches a word until late. The 9b-6 effects
  guide should say so.
- `ae_build_scene` text estimates ran ~25% large at 125–165 px for Google
  Sans; one `setTextStyle` pass fixed them. Cursors/hand icons still need
  an image or a traced path.

The Checkpoint 12 decision remains the owner's; this rerun suggests the
landmark workflow is worth continuing once 9b-5 lands.

### Later (not scheduled)

- Reference adaptation: reuse a reference's structure with the owner's text,
  logo, and colors.
- **AI-written expressions (owner choice, 2026-10-27: "b, but later").** So the
  AI can build rigs from a description ("a carousel with X/Y tilt") without
  an owner script: an opt-in `setExpression` operation whose text the AI
  writes. AE expressions cannot reach files or the system, but they are
  still code, so this needs a recorded decision that narrows §1.1/§6 ("the
  AI never sends executable code" stays true for host ExtendScript) and
  guards: length limit, blocked identifiers, controller nulls with
  Expression Controls created by typed operations, readback of AE's
  expression error with removal on failure, one Ctrl+Z, fake and real-AE
  tests. Off by default. Alternatives discussed and not chosen yet: typed
  rig recipes (`createCarouselRig` etc., our code writes the expressions)
  and owner actions (§4.9; AutoCarousel's `cepCreateCarousel` is the
  natural first one).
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
   user folder? (Stage 11)
4. Which fonts are the defaults for style presets? — `STYLES` font candidates
   with installed fallbacks (Stage 7).
5. Is a panel chat UI wanted? — Yes, as Stage 10, after Stage 9 (owner,
   2026-10-25).
6. Which owner scripts become owner actions, in what order? (Demo slice, Stage 4)
7. Which 10–20 SaaS moves should be captured as the first recipes? (Stage 11)

## 12. Next action

Stage 10: the 10c panel redesign shipped and passed in AE 26.5 (2026-10-27).
Next: 10b (API-key backend behind the model menu's "API key" entry), then the
10d checkpoint run from the panel.
Afterwards Stage 9b resumes with 9b-5 shape and text features and 9b-6.
Checkpoint 12 decision (recommended: park) is the owner's.
Still open: the remaining Stage 9 open items (100-element cap, off-screen
check on rescaled images), an S3/S4 run from a second MCP client, S7 motion
polish and the waived Stage 8 desktop checks.
