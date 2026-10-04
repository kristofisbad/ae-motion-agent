# AE Motion Agent — Plan

Status: **Stage 0 verification in progress. No product implementation yet.**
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

| Decision | Choice |
| --- | --- |
| Product shape | Local tool for the owner first; a product/service may come later |
| Scope of AI | The AI **controls After Effects only**. No AI image or video generation |
| Agent | No custom agent runtime or chat panel at first. Any MCP client is the agent |
| Code reuse | Own `figma-to-ae` code may be reused after Stage 0 verifies it. Third-party GitHub projects are **reference only**: read for ideas, never copy code |
| Execution safety | The AI never sends raw ExtendScript. It sends validated plans compiled by our code |
| Undo | Each applied plan is one AE undo group, so one Ctrl+Z reverts it |
| Quality source | A template library tuned by the owner's motion-design taste |
| Video recreation | Research experiment at the end, not a promised feature |
| Platform | Windows + AE 2026 only until v1.0 |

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

| Mode | Example | Stage |
| --- | --- | --- |
| Inspect | "What is in this comp? Which layers have expressions?" | 3–4 |
| Simple create | "Create HELLO and slide it up over 15 frames" | 3 |
| Edit existing | "Stagger the selected layers by 2 frames" | 4 |
| Self-check | "Render frame 30 and fix anything off-screen" | 5 |
| Template motion | "Pop in the logo with a bounce, then a lower third" | 6 |
| Scene generation | "5-second kinetic typography intro, blue palette" | 7 |
| Image recreation | "Rebuild this style frame in AE" | 9 |
| Video recreation | "Roughly recreate this 4-second clip" | 10 (experiment) |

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

| Layer | Does | Never does |
| --- | --- | --- |
| AI agent (external) | Understands requests, inspects, writes plans, picks templates, judges renders | Send raw scripts; bypass validation |
| MCP server | Exposes tools, validates, compiles, enforces limits, logs, stores templates | Contain AE host code; call AI models |
| Bridge | Transport, pairing, health, timeouts, request IDs | Interpret plans; retry mutations silently |
| AE panel | Shows connection state, forwards validated batches | Plan anything; expose settings the user must configure |
| Host JSX | Execute whitelisted operations in AE; return structured results | `eval` received code; call network; decide design |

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

| Candidate part | figma-to-ae location | Plan |
| --- | --- | --- |
| CEP panel scaffold, manifest, installer | `apps/ae-panel/CSXS`, `scripts/install-ae-extension.mjs` | Copy, rename bundle IDs, new namespace |
| Bundled CEP bridge startup/reuse | `apps/ae-panel/src/bridge` | Copy, new port, keep authenticated handshake |
| Loopback WebSocket routing, pairing | `apps/bridge-service/src`, `scripts/session-token.mjs` | Copy, simplify (one client type: MCP server) |
| Envelope protocol + validators | `packages/protocol` | Copy the envelope/versioning; new message types |
| Restricted JSON parser, whitelist entry | `apps/ae-panel/jsx/hostscript.jsx` | Copy the safe entry pattern; new operations |
| Frame render (`saveFrameToPng`) | host JSX + R44 probes | Copy after Stage 0 confirms on AE 2026 |
| Visual diff (alpha-aware PNG compare) | `packages/visual-diff` | Copy for Stage 5/9 comparisons |
| Real-AE test runner | `scripts/run-ae-host-tests.mjs`, `tests/host/*.jsx` | Copy the harness pattern |
| Figma serializer, conversion core, SVG parser, font resolver | `packages/*` | **Do not copy** (Figma-specific) |

Rules: copy only what Stage 0 proves works, strip Figma concepts, give
everything new names (`AEMotionAgent`), a new port, and new ownership tags so
both tools can be installed side by side. Record the source commit of copied
code in the commit message.

### 3.5 Architecture decisions log

Fill in during Stage 0–1. Each entry: decision, alternatives, evidence.

| # | Topic | Decision | Evidence |
| --- | --- | --- | --- |
| D1 | WSL ↔ Windows transport | Windows Node 22+ launched through WSL interop; keep the bridge on Windows loopback. Full CEP path still pending. | 2026-10-04: WSL networking is NAT. A Windows Node 22.23.3 process launched from WSL exchanged stdio and completed authenticated WebSocket registration; the WSL-side connection to the same Windows loopback listener returned `ECONNREFUSED`. |
| D2 | Bridge port | `38422`, loopback only | 2026-10-04: the verified bridge bound to Windows `127.0.0.1:38422` and shut down cleanly; distinct from figma-to-ae's `38421`. |
| D3 | Layer identity | _pending_: native `Layer.id` / `project.layerByID()` remain candidates; do not assume precompose preserves IDs. | Native API exists in AE 26.5x89. The first probe failed on an old-ID lookup after precompose. A follow-up persistence probe timed out without a completion report; no save/reopen or precompose stability claim yet. |
| D4 | Frame render method | _pending interactive AE_ (`saveFrameToPng` candidate) | Source review confirms the existing path accounts for asynchronous PNG completion. No Stage 0 frame render or timing measurement has passed yet. |
| D5 | "Undo last" tool feasibility | _pending interactive AE_; manual Ctrl+Z is the baseline, with no generic command-ID fallback | The shared skill reports scripted Undo unavailable in AE 26.5. Named-command lookup and actual one-step undo still need this project's evidence. |
| D6 | Code reused from figma-to-ae | Candidates reviewed; production copying remains gated on Checkpoint 0. | Snapshot `747a56d6236d2aa8498859fc7c8324dc44772c29`: automatic checks and 12 real-AE host harnesses passed. Windows-side authenticated bridge passed separately. Actual CEP startup, frame render and complete identity/undo evidence remain pending. |

---

## 4. Contracts

All contracts live in one package (`packages/contracts`) as TypeScript types
plus runtime validators. MCP tool schemas, docs, and tests are generated from
or checked against them. Every contract carries `schemaVersion`.

### 4.1 Identity and addressing

- **Layers:** addressed by native layer ID (candidate: `Layer.id` and
  `app.project.layerByID()`, available in recent AE versions — verify on
  AE 2026 in Stage 0). Index and name are display hints only. A stale or
  missing ID fails with `LAYER_NOT_FOUND`, never "closest match". Do not assume
  precompose preserves layer IDs: Stage 0 must establish the transition;
  structural operations must return the resulting IDs and require a fresh
  inspection rather than recover targets by name.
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
  "target": { "compId": 12, "expectRevision": "r-9f2c" },
  "intent": "Create HELLO and slide it up over 15 frames",
  "assumptions": ["Using active comp 'Main' 1920x1080 30fps"],
  "operations": [
    { "op": "createText", "ref": "t1", "text": "HELLO",
      "style": { "font": "Inter-Bold", "size": 120, "fill": "#FFFFFF" },
      "position": [960, 700] },
    { "op": "setKeyframes", "layer": { "ref": "t1" }, "property": "position",
      "keys": [
        { "frame": 0,  "value": [960, 700], "ease": "easeOut" },
        { "frame": 15, "value": [960, 500], "ease": "easeIn" }
      ] }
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
`RENDER_FAILED`, `UNSUPPORTED`. Errors name the operation index that failed.

### 4.7 Limits (defaults, configurable)

| Limit | Default |
| --- | --- |
| Operations per plan | 300 |
| Layers created per plan | 100 |
| Keyframes per property per plan | 60 |
| Comp duration created | 120 s |
| Preview renders per task | 6 |
| Correction passes per task | 2 |
| Bridge request timeout | 30 s (render: 120 s) |
| Payload size | 2 MB |

---

## 5. MCP tools

Names use `ae_` prefix. Descriptions are written for the AI and state when to
use each tool. Keep the set small; prefer one powerful validated tool
(`ae_apply_plan`) over dozens of micro-tools.

| Tool | Stage | Mutates | Purpose |
| --- | --- | --- | --- |
| `ae_status` | 3 | no | Connection, AE version, project open, active comp |
| `ae_capabilities` | 3 | no | Supported operations, properties, ease classes, limits, templates count |
| `ae_inspect_comp` | 3 | no | Comp settings + layer tree (ids, names, types, parents, in/out, key counts), `revision` |
| `ae_inspect_layers` | 3 | no | Detailed properties/keyframes/text style for given layer IDs or selection |
| `ae_apply_plan` | 3 | yes | Validate + compile + execute an EditPlan in one undo group; `dryRun` option returns the compiled steps only |
| `ae_undo_last` | 3 | yes | Undo the last applied plan if feasible (D5); otherwise tell the user to press Ctrl+Z |
| `ae_list_fonts` | 3 | no | Installed fonts (PostScript names) for text planning |
| `ae_render_frame` | 5 | no* | Render one or more frames to PNG and return them as images (*writes temp files only) |
| `ae_explain_comp` | 4 | no | Structured summary: hierarchy, animated properties, expressions, effects, unsupported items |
| `ae_list_templates` | 6 | no | Templates with descriptions and params |
| `ae_apply_template` | 6 | yes | Expand a template onto layers (sugar over `ae_apply_plan`) |
| `ae_save_template` | 6 | no** | Capture owned/selected animation as a new draft template (**writes template store) |
| `ae_build_scene` | 7 | yes | Validate + compile a SceneSpec into a new comp |
| `ae_compare_frames` | 9 | no | Compare a rendered frame with a reference image; return regions of large difference |
| `ae_raw_script` | dev | yes | **Developer mode only**, disabled by default, never listed to normal clients, fully logged |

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
- **Runtime:** Node 22+ for development and the MCP server; CEP's bundled Node
  for the panel bridge (check the CEP Node version in AE 2026).
- **Packages:** npm workspaces with a committed lockfile.
- **Dependencies (planned, minimal):** `@modelcontextprotocol/sdk` (MCP
  server), `ws` (bridge), `esbuild` (bundling), `typescript`. PNG decode for
  comparisons reuses figma-to-ae's visual-diff approach. Add anything else only
  with a reason recorded here.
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

| Kind | What | Runs |
| --- | --- | --- |
| 🤖 Automatic | Unit, contract, validator, compiler, fake-AE tests | Every change, no AE needed, `npm test` |
| 🎬 Real AE | JSX harnesses and scripted MCP sessions against real AE 2026 | Each checkpoint and when host code changes |
| 👀 Owner review | The owner looks at results in AE and approves | Checkpoints marked 👀 |

Rules:

- Fake-AE success never counts as done. The real-AE test must pass too.
- Real-AE tests run in a fresh throwaway project, never the owner's projects
  (except the explicit Stage 4 owner check on a **copy**).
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

### Stage 0 — Verify figma-to-ae and answer the risky questions (S–M)

Goal: know exactly what works before building on it. Throwaway spike code only;
keep it out of `main` or in `spikes/` and delete it after recording results.

Tasks:

- [x] Run figma-to-ae's `npm ci`, `npm run check`, and real-AE host tests
      (`npm run test:smoke:ae:auto`) against AE 2026. Use an isolated committed
      snapshot when the sibling has unrelated work; record the exact source.
- [x] Review the host entry/parser/undo patterns in
      `apps/ae-panel/jsx/hostscript.jsx`, `apps/ae-panel/src/bridge`,
      `apps/bridge-service/src`, and `packages/protocol`; record reuse
      candidates and verification boundaries below.
- [ ] Spike: an external Node script sends one request to the CEP bridge and
      gets a structured answer from AE (proves the path end to end).
- [x] Spike D1: reach the Windows loopback bridge from the WSL client
      environment; test direct WSL loopback and Windows Node interop; pick one.
      This proves networking/stdio, not the still-pending CEP-to-AE path.
- [ ] Spike D3: in AE 2026, confirm `Layer.id` / `project.layerByID()` exist;
      establish behaviour across reorder, duplicate, save/reopen and
      precompose, including any ID replacement or invalidation.
- [ ] Spike D4: render frame N of a comp to PNG (`saveFrameToPng` or render
      queue); measure time for 1920×1080; confirm it does not block AE badly.
- [ ] Spike D5: can "undo last" be triggered by script reliably with a
      verified, named Undo command? Never try a generic command-ID fallback;
      if unavailable, the tool just instructs the user.
- [ ] Spike: one `evalScript` call with `beginUndoGroup`/`endUndoGroup`
      creating text + 2 keyframes → one Ctrl+Z removes all.
- [ ] Check the CEP Node version and CSXS version supported by AE 2026.
- [ ] Record D1–D6 in §3.5.

Tests: 🎬 all spikes above run in real AE 2026.

#### Evidence and current blocker — 2026-10-04

- **Source isolation:** figma-to-ae has unrelated uncommitted work on its
  section branch. Tests used an ignored archive of commit
  `747a56d6236d2aa8498859fc7c8324dc44772c29`; the sibling's source, working
  tree, branch, installed panel and pairing were left untouched.
- **Automatic:** clean `npm ci` passed (audit: zero vulnerabilities).
  `npm run check` passed: typecheck, lint/ES3, format, build, 442 Node tests,
  plus 7 core and 18 bridge smoke tests. No skipped/failing tests.
- **Real AE:** the guarded `test:smoke:ae:auto` passed **12/12 host harnesses**
  in AE **26.5x89**, starting from an empty unsaved project. This verifies
  those host cases, not live CEP transport or visual fidelity.
- **Networking:** a hash-checked official portable Windows Node **22.23.3**
  ran from WSL through stdio. The reused bridge accepted correct pairing and
  rejected incorrect pairing on `127.0.0.1:38422`. WSL's direct loopback
  connection failed under NAT. No global Node install, PATH, networking,
  firewall, permissions or pairing configuration was changed.
- **CEP:** the installed engine reports **12.0.1**; PlugPlug reports
  **12.0.1.2**. A distinct temporary user-level extension
  `local.ae-motion-agent.stage0` was discovered by AE's menu, but automatic
  launches did not leave a persistent AE/CEP process or produce the panel's
  runtime/bridge report. Actual bundled Node/Chromium versions are unverified.
- **Native IDs:** `project.layerByID()` exists. An initial probe returned an
  error at its old-ID lookup after precompose. A separate null-safe follow-up
  timed out without a completion report. Saving/reopening and the exact ID
  transition are inconclusive; do not infer success or retry a mutation.
- **Reuse candidates:** adapt the manifest/passive-panel and installer
  boundaries, embedded bridge startup/authenticated listener reuse, bounded
  envelope/correlation routing, and guarded host-runner pattern. Reuse only
  the bounded no-eval JSON entry pattern from the host; review/tighten JSON
  grammar and escaping, and write new operation validators, ownership and
  identity handling. Do not copy the Figma conversion/mapping operations.
  Rendering and visual comparison remain gated to their relevant evidence
  and stages; no production code has been copied.
- **Safety:** no mutations targeted an owner project. Temporary probe code,
  runtime files and source snapshots are ignored. The Stage 0 lease and
  scratch evidence are retained after the timeout; do not remove a foreign
  lease, reset/close a project, kill AE, or continue desktop tests while
  completion is uncertain.
- **Still required:** an owner-confirmed interactive empty unsaved AE session;
  live Node → CEP → AE request/result; complete identity probe; frame render
  with verified PNG completion/timing; CEP runtime versions; named Undo
  feasibility and manual single-Ctrl+Z verification. Checkpoint 0 has **not**
  passed; Stage 1 remains locked and no stage tag is due.

✅ **Checkpoint 0:** a script outside AE sends a command, AE executes it inside
one undo group, returns a structured result; D1–D6 are decided with evidence.
If the figma-to-ae connection fails, Stage 1 includes fixing or rewriting it.

### Stage 1 — Foundation and the AE engine, no AI (M–L)

Goal: a clean repo that reliably controls AE through a small typed core.

Tasks:

- [ ] npm workspaces, strict TypeScript, build/lint/format/test scripts,
      CI for automatic tests.
- [ ] Copy verified parts from figma-to-ae (§3.4), rename to `AEMotionAgent`,
      new port, new CEP bundle ID, strip Figma code.
- [ ] Passive CEP panel: starts bridge, shows **● Connected** / errors, last
      task summary. No settings.
- [ ] Panel installer script (user-level CEP folder; update only our own
      extension; side by side with figma-to-ae).
- [ ] Host entry `$.global.AEMotionAgent.execute(json)`: restricted JSON parse,
      whitelist, size limit, structured result.
- [ ] Host operations: `status`, `inspectComp`, `inspectLayers`, `listFonts`,
      `applyBatch` (low-level steps: createText, createShape rect/ellipse,
      setProperty, setKeyframes, removeKeyframes) with undo group + `finally`.
- [ ] `revision` token for state (e.g. hash of comp layer IDs + modification
      counters) to detect stale plans.
- [ ] Node client library in `packages/core` that talks to the bridge
      (request IDs, timeouts, reconnect).
- [ ] Real-AE harness runner (copy pattern from figma-to-ae and the shared
      `ae-extendscript-wsl` skill's `run-ae-selftest.mjs`).

Tests:

- 🤖 Envelope validation, request/response correlation, timeout, reconnect.
- 🎬 Create text → 2 position keyframes → read back values → one Ctrl+Z
  removes everything.
- 🎬 Unicode text (`Ünïcødé ✓ 日本`), 24/30/60 fps comps, 3840×2160 comp.
- 🎬 Failure cases return the right code and leave the project unchanged:
  no project, no active comp, stale layer ID, locked layer, wrong property,
  wrong value type, missing font, AE restarted mid-session, bridge killed.

✅ **Checkpoint 1:** all 🎬 tests pass in real AE 2026 from a script; no AI
involved. Tag `stage-1`.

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

| Risk | Impact | Mitigation |
| --- | --- | --- |
| figma-to-ae bridge doesn't work on AE 2026 | Stage 1 grows | Stage 0 tests it first; rewrite is acceptable |
| WSL cannot reach Windows loopback | MCP can't connect | D1 options in §3.3; Windows `node.exe` fallback |
| Layer IDs unreliable | Edits hit wrong layers | D3 spike; stale IDs fail hard |
| `addProperty` wrong matchName hangs AE | AE freezes | Only verified matchNames in a table with tests |
| AI writes invalid plans often | Bad UX | Clear validation errors with hints; guide resource with examples; dry run |
| Generated scenes look amateur | Low value | Template library + owner approval gates |
| Render is slow | Self-check is slow | Downscale, render only key frames, limit per task |
| Vision coordinates imprecise | Weak recreation | Measure in Stage 9; add CV helpers only then |
| Scope creep | Nothing finishes | Strict stage order; "Later" list; non-goals |
| Two tools' panels conflict | Broken installs | New bundle ID, port, namespace, ownership tag |

## 11. Open questions (answer when the stage needs them)

1. D1–D6 (Stage 0).
2. Which MCP clients to officially document besides Claude Code? (Stage 3)
3. Should `ae_apply_plan` auto-render a preview frame, or only on request?
   (Stage 5)
4. Where do templates live for use across projects — repo only, or also a
   user folder? (Stage 6)
5. Which fonts are the defaults for style presets? (Stage 7)
6. Is a panel chat UI wanted after v1.0? (Later)

## 12. Next action

Continue **Stage 0**, not Stage 1. Ask the owner to manually open AE 2026
with an empty unsaved project (no active comp or render-queue items), open
**Window → Extensions → AE Motion Agent Stage 0**, and confirm readiness.
Before further mutation, inspect readiness, verify exclusive ownership of the
retained test lease, and diagnose the timed-out probe. Then complete the live
CEP, identity, render and manual undo checks and record D3–D6 with evidence.
Remove temporary spike code/extension only after completion is established.
