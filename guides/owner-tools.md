# Owner tools

Owner actions are single `ownerAction` operations in an `EditPlan` that build
the owner's own After Effects rigs in one undo step. Never hand-key what an
owner action builds.

Call `ae_capabilities` to see the covered `ownerActions`, their descriptions,
`minTargets`/`maxTargets`, and parameter types, defaults, and bounds.

## Which tool to choose

- **`stagger`** — plain timing offsets of independent layers (no rig or
  expressions).
- **`cascade.create`** — follower layers copy a leader layer's existing keyed
  animation with a frame delay. The leader must already be animated.
- **`proxrig.create`** — target layers react to one or more moving driver
  layers' proximity.
- **`autocarousel.create`** — four or more card layers move together as a 2D or
  3D carousel.

## Common rules

- **Targets:** unique inspected 2D unlocked layer IDs (`{"id": 21}`).
- **Return value:** `data.ownerActions[]` reports `controlLayerId`,
  `createdLayerIds`, and `changedLayerIds`. Passing `ref` also binds
  `createdRefs[ref]` to the control layer ID.
- **Settings:** choose every setting in the action's `params`. A rig's own
  controls are custom effects (AutoCarousel's `Pseudo/...` effect), which
  `setEffectParams` and `setEffectKeys` refuse. To change a rig, tell the user
  that one Ctrl+Z removes it, then build it again with new params. Ordinary
  operations on the control layer (for example its opacity) still work, and
  Cascade's Delay is set by `delayFrames`.

## `autocarousel.create`

Use when **4 to 50** visual card layers should move as a carousel. Do not use for
fewer than 4 layers or plain timing offsets (use `stagger`).

- **Shapes:** `linear`, `ellipse` (default), `sphere` (`3D` only).
- **Current limit:** `path` shape is not offered yet (no path-layer parameter).
  In `2D` mode, `sphere` is refused and `autoOrient` supports only `1` (Off) or
  `2` (Path).
- **Cards are visual layers:** nulls, adjustment layers, cameras, lights,
  locked layers, layers already in a carousel (and 3D layers in `2D` mode) are
  refused by card number and reason. A null's opacity does not reach its
  children, so for a card made of several layers precompose it or use one
  visual layer (a 0 %-fill card-sized shape) as the parent.
- **Key params:** `mode` (`"2D"` | `"3D"`, default `"3D"`), `shape`, `spacing`
  (linear), `width`/`height` (2D ellipse), `width`/`depth` (3D ellipse), `arc`
  (0–360), `radius` (sphere), `frontCard`, `speed` (cards/sec), `otherScale`,
  `otherOpacity`, `otherZ` (3D), `range`, `autoOrient` (1–5).

```json
{
  "schemaVersion": 1,
  "target": { "compId": 12, "expectRevision": "r1-..." },
  "intent": "Build 3D ellipse carousel on four cards",
  "assumptions": ["Cards are layers 21-24"],
  "operations": [
    {
      "op": "ownerAction",
      "action": "autocarousel.create",
      "targets": [{ "id": 21 }, { "id": 22 }, { "id": 23 }, { "id": 24 }],
      "params": { "mode": "3D", "shape": "ellipse", "width": 900, "depth": 900 }
    }
  ]
}
```

## `cascade.create`

Use when **2 to 50** layers should copy a leader's existing keyed animation with
a frame delay. Do not use when no target is animated yet or when layers have
independent animations to offset in time (use `stagger`).

- **Targets:** 2–50 layers; Cascade picks the animated layer in `targets` as the
  leader.
- **Key params:** `order` (`"left"`, `"right"`, `"center"`, `"edges"`, `"top"`,
  `"bottom"`, `"leader"`, `"random"`; default `"left"`), `loop` (`"off"`,
  `"wave"`, `"seq"`; default `"off"`), `delayFrames` (0–1000, default `4`).

```json
{
  "schemaVersion": 1,
  "target": { "compId": 12, "expectRevision": "r1-..." },
  "intent": "Cascade icons from animated leader",
  "assumptions": ["Layer 31 has keyed animation; layers 32-34 follow it"],
  "operations": [
    {
      "op": "ownerAction",
      "action": "cascade.create",
      "targets": [{ "id": 31 }, { "id": 32 }, { "id": 33 }, { "id": 34 }],
      "params": { "order": "left", "loop": "off", "delayFrames": 4 }
    }
  ]
}
```

## `proxrig.create`

Use when layers should react to a moving driver's proximity (**2 to 50**
targets). Do not use for plain timing offsets (`stagger`) or copying a leader's
keyed animation (`cascade.create`).

- **Targets:** the first `driverCount` layers in `targets` act as drivers; the
  remaining layers react (`driverCount` must be `< targets.length`).
- **Current limit:** `pose` reaction is not offered yet (no pose-layer
  parameter). At least one reaction flag must be `true`.
- **Key params:** `driverCount` (integer 1–49, default `1`), `position`
  (default `false`), `scale` (default `true`), `rotation` (default `false`),
  `opacity` (default `false`).

```json
{
  "schemaVersion": 1,
  "target": { "compId": 12, "expectRevision": "r1-..." },
  "intent": "React cards to moving driver proximity",
  "assumptions": ["Layer 41 is the moving driver; layers 42-44 react"],
  "operations": [
    {
      "op": "ownerAction",
      "action": "proxrig.create",
      "targets": [{ "id": 41 }, { "id": 42 }, { "id": 43 }, { "id": 44 }],
      "params": { "driverCount": 1, "scale": true, "opacity": true }
    }
  ]
}
```

## Installed pack actions (`pack.<pack>.<action>`)

The user can install their own scripts, or tools such as Kease or Motion Dock
custom tools, as packs and approve them in the AE Motion Agent panel. Approved
pack actions appear in `ae_capabilities` `ownerActions` with ids like
`pack.kease.simplifyPath`; their descriptions say what they do and which tool
they come from.

- Use one only when its description fits the request. Call it like any owner
  action: `{"op": "ownerAction", "action": "pack.<pack>.<action>", "targets":
[...], "params": {...}}`. Never pass `ref`; pack actions have no control
  layer (`controlLayerId` is 0).
- The targets become the selected layers of the target comp while the action
  runs (that is how these tools work); `targets` may be empty when
  `minTargets` is 0. The selection is restored afterwards.
- Layers the action adds are reported in `createdLayerIds`; the targets in
  `changedLayerIds`. Inspect again before planning further on those layers: a
  pack can change things this tool does not track.
- A refusal such as "not approved" or "changed since it was approved" means
  the user must approve the pack again in the panel. Tell them; never retry.
  "refused: <reason>" is the tool's own message (for example "No selection").
- Scripts the user allowed from AE's Scripts folders appear as
  `pack.script-<name>.run`: the whole script runs on the target comp with the
  targets selected, takes no params, and its description quotes the script's
  own header. Prefer an allowed tool or script that does what was asked (a
  grid, a sort, an ease) over building the same thing operation by operation.
  A script may show a message box; the plan then waits until the user clicks
  OK.
- You can never install, approve or edit a pack.
