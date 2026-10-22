# Native AE test suites and session rules

Read before running a real-AE suite. `PLAN.md` §8 holds the testing model.

## Suites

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

## Sessions, leases and evidence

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
