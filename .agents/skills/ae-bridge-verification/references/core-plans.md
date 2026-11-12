# Installed-panel core-plan verification

Use this for Stage 2's real typed-core integration, alongside the ordinary
compiled-plan harnesses. The latter verify batch data but bypass the production
WebSocket/CEP executor path. Scope stays in the shipped operation profile (`ae-motion-contracts`): no AI,
MCP adapter, templates, rendering or automatic Undo.

## Establish the matching runtime

- Build/typecheck/test first. Compare the installed `index.html`, `panel.css`,
  `ui.js`, `bridge/embedded.cjs`, `jsx/host.jsx` and `CSXS/manifest.xml` with
  `dist/ae-panel` byte-for-byte. Read pairing privately; do not log its value.
- File equality alone does not prove a running renderer loaded the update.
  Under a fresh exact shared lease, capture correlated read-only status and
  prove no host request is pending. Use the guarded native window helper to
  inspect/close only the owned managed floating panel, then the existing atomic
  installer. Require the old loopback listener to stop before replacement.
- Resolve the exact extension menu name in the current AE session; record and
  recheck that current ID before reopening. Never reuse a historical numeric
  command. Verify a new host session and preserved native status after reopening.
  Follow `panel-windows.md`; never kill AE or close a CEF/PlugPlug child.
- If our panel is already closed (no `127.0.0.1:38422` listener), there is no
  renderer to stop: install, byte-compare, then open through the freshly resolved
  menu ID and require exactly one listener plus a correlated `status` from a new
  host session. Refuse this path if any listener exists; use the managed close.

## Exercise the actual core

1. Acquire a fresh reservation with `withAeSession`; serialize only its immutable
   `session.owner` outside the canonical lease for child delegation. Check the
   authorized AE PID before each desktop dispatch.
2. A guarded fixed ES3 preparation harness creates newly marked scratch comps
   and a deliberately unowned shape sentinel per fixture. Record native comp/
   sentinel IDs, actual dimensions/PAR/fps/duration, original project item IDs/
   comments/folders, active-item/selection and queue. Never rebind to owner artwork.
3. Bundle a disposable Windows Node 22 client importing the production
   `AeBridgeClient`, `capturePlanContext`, `compilePlan` and `applyPlan` with
   esbuild. It reads the token **file**, not a command-line token value. Validate
   its supplied immutable identity against the active canonical owner before
   every RPC; do not obtain that identity by adopting the canonical owner file.
4. Build the fixed handwritten plans from `tests/fixtures/plans.ts` using each
   fresh real context, including exact native fonts. Do not substitute the
   fake context or rebind only the compiled batch fence: this check must exercise
   the semantic validator, compiler, revision recheck and result mapping.
5. Await each call once. Record correlated host/session/request IDs and returned
   layer/source/item/folder identities. Assert the typed result and native
   inspection agree on IDs, values/keys, revision, graph/order and text/style.
   Verify dry run and semantic/stale refusals do not dispatch `applyBatch`.
6. Include an existing-ID **key-only** write/remove/static-assignment batch with
   an unselected target and a selected sentinel. Assert the complete selected-ID
   set, not merely that the sentinel remains selected. Native writes/removals can
   additionally select the target; creation/reorder-only coverage misses this.
   Also delete an owned source-backed layer and verify its footage survives.
7. For timing slices, record actual native start/in/out in preparation and compare
   those same values in fresh core contexts. Native reverse stretch can introduce
   tick offsets and negative endpoints; never substitute comp duration or zero.
   Exercise repeated start/trim changes followed by exact-frame key edits,
   existing-ID offsets, full selection, stale/overflow and reverse-trim refusals.
   Independent readback checks timing plus the actual temporal ABI/flags/handles,
   not merely the layer's visible interval.
8. For duplication slices, include existing-ID opaque sources, copy-of-copy and
   ordered independent timing/key edits; verify the original inspection remains
   unchanged and backing footage stays shared after an owned clone deletion.
   Prepared keyed text/expressions/roving modes may be copied but ordinary unsafe
   edits must refuse before an earlier clone. Record source snapshots natively,
   including temporal/spatial handles, text style/stroke, effect/marker keys and
   actual timing/stretch; typed inspection does not contain all of those controls.
9. InspectComp's layer array is **stack-ordered**, whereas native selectedLayers
   preserves **click order**. Compare the entire selected-ID set in core checks;
   compare actual native click order separately against preparation. Do not infer
   a changed selection by joining arrays from these different orderings.

10. For paint slices, prepare existing artwork with nested groups, a hidden fill,
    a gradient, a keyed color and an expression-driven width. Compare inspected
    pre-order paths/flags before and after ordered additions (later indices
    shift), refuse each unsafe target without dispatch, and read back natively
    that unrequested alpha/modes/visibility/keys/expressions survive.

11. For comp slices, run project-scoped `createComp` plans through
    `captureProjectContext` and inspect each new comp; precompose prepared
    hierarchies and track mattes, and compare `movedLayerIds` with fresh nested-comp
    inspections. Precomposed comps inherit the scratch comp's comment, so expect
    that line plus the new ownership marker. Readback cleanup must re-fetch items
    by ID after each removal: removed items leave invalid wrappers ("Object is
    invalid"). Scan disposable JSX with the lint's reserved-word list first.

## Independent readback, cleanup and completion

- Check disposable ES3 helpers with the project's syntax/identifier rules too:
  modern Node accepts future-reserved words such as `native` that AE refuses.
  A bootstrap `Harness threw` message is not automatically a trusted harness
  completion. Keep the reservation until its exact fixed-source control flow and
  actual synchronous bootstrap/RPC reports prove no request remains outstanding;
  never release from elapsed time, exit code or a guessed parse refusal.
- A fixed ES3 readback harness receives only trusted fixture/result **data**,
  never executable payloads. Resolve returned IDs natively, check actual path/
  polygon/fill geometry and source dimensions/PAR/color/still duration. Use the
  native precision guard from `ae-motion-contracts` operations.md, not JS-double equality for large paths.
- Before cleanup, verify exact current-run comp/source/folder markers, settings,
  known layer membership, selected IDs, and no added effects/markers or external
  use/queue entries. Remove only recorded unchanged/unreferenced owned sources
  and exact empty new folders after scratch comps. Preserve original IDs/comments/
  folders/active item/selection/queue. Do not add production asset pruning.
- Track each outstanding native harness/RPC separately. A preparation PASS
  cannot release a later pending core call; client exit alone proves nothing.
  Correlated actual callbacks and every requested native report must establish
  completion. Malformed/disconnected/timed-out calls retain the exact reservation
  and resources; stop desktop work without replay.
- A known completed assertion failure is different from dispatch uncertainty.
  Retain unsafe scratch resources, record the refusal, and release only the
  exact lease when all host requests are proven complete. A later cleanup uses
  a **new** lease and checks exact owned resource IDs/state, never adopts the
  completed reservation. Do not relax a content/ownership guard to make cleanup
  pass; diagnose selection-only side effects separately.
- A failed client may have completed only a prefix of the fixture list. Do not
  require nonexistent later applications or assume a later existing-ID edit ran.
  Retain resources on a profile mismatch, then diagnose the actual completed
  prefix. Any separate cleanup acquires a fresh owner and verifies that exact
  known state without weakening ownership/content/use/queue guards. For example,
  do not demand deletion of a shared-source clone if that follow-up never ran:
  explicitly require the recorded surviving clone/source/content for that prefix.
  Cache native comp IDs before removal; removed wrappers cannot supply final
  resource evidence safely.
- Evidence/serialized owners/generated clients/harnesses stay ignored under
  `.local/stage-2`. Record coverage in the ignored evidence and, when a contract changes, in
  `ae-motion-contracts`, clearly separating
  core-client assertions, independent native checks and setup checks. Installed-
  CEP success for the current profile does not finish still-reserved operations.
