# glb-animation

Matches without reaching the engine: `t-rex.glb` has one clip, so `<Anim asset>` plays the same
thing `<pc-anim>` does. The differences below are real but don't show in this example.

## Library gaps (`<Anim>` against `<pc-anim>`)

- **`playing` is reset on every render.** `<Anim>` fills every prop it wasn't given with the
  engine default and applies them all on each render, so `playing: false` is written again
  whenever the component re-renders. The clip starts only because the animations are assigned
  after that first write; any later re-render of the parent freezes it. The port passes `playing`
  so it survives one. `<pc-anim>` plays by default (`activate`).
- **Every clip lands in one state.** `<Anim>` assigns each animation of the GLB to a state called
  `animation`, so the last one wins and the others are unreachable. `<pc-anim>` gives each clip
  its own state, named after its track, and plays the first; `clip` switches between them. With a
  multi-clip GLB the two would play different clips. Here the state is `animation` in the port
  and `Animation` in the original, with the same single track.
- **No `clip`, `transitionTime`, `play()`, `pause()` or `transition()`.** Nothing to translate
  `<pc-anim clip="…">` or the element's methods to, short of a ref to the engine component.
- **`rootBone` is left at `null`.** `<pc-anim>` pins it to the model's host entity. In React the
  GLB also sits one entity deeper (`t-rex > Untitled > Sketchfab_model`, against
  `t-rex > Sketchfab_model`), because `<Render type="asset">` wraps a container in its own
  entity. Neither path lookup of the engine's binder can succeed, so every curve resolves through
  its by-name fallback. All 124 targets bind here; a model with two nodes of the same name would
  bind the wrong one.
- **Deprecation warning.** `<Anim>` calls `entity.getGuid()`, which logs
  `DEPRECATED: Entity#getGuid is deprecated. Use Entity#guid instead.` once per page.
- **`<Anim>` needs the asset handed to it.** `<pc-anim>` inside `<pc-model>` takes the model's
  clips by itself. `<Model>` here keeps its asset to itself, so the port takes it from `onReady`
  and holds it in state.

## Traps

- `<pc-app antialias="false">` is `<Application graphicsDeviceOptions={{ antialias: false }}>`.
- `pitch-range` and `zoom-range` on `cameraControls` are `Vec2` attributes: the setters read `.x`
  and `.y`, so they need a `Vec2`, not an array.
