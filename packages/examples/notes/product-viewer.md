# product-viewer

`pnpm compare product-viewer`: match, 0.00%.

Checked by hand: both pages were driven with the same mouse and keyboard
input, and after each step the state was read from both and compared. The 23
steps: hover the canopy, an arm, the motor on it, the arm again, a propeller,
the trim, the lens, the trim again, the background; click the canopy; hover an
arm while the canopy is picked; click the arm; click it again; Explode all;
hover and click exploded parts; Escape; an orbit drag that starts on the
canopy and ends on the background; a short drag inside the canopy; Explode all
twice; Reset. Compared each time: which parts carry the hover material, every
part's local position, the readout (classes, trail, label, spec, material
name, swatch color), the two buttons, the part and material counts, and the
camera position. All 23 agree.

## Pointer events: why `<Node>` picks for itself

`src/lib/nodePointer.ts` is a cut-down port of the original's pointer
controller, used by `<Node>`'s `onPointerEnter`, `onPointerLeave` and
`onClick`. The library's pointer events (`<Entity onPointerOver …>`,
`packages/lib/src/utils/picker.tsx`) could not do this page:

- **They travel up the model's hierarchy, and stop at the ancestor the old
  and the new hit share.** The original's events go to the element that
  fronts the hit and then up the element tree, where the 27 parts are
  siblings whatever the GLB nests. The motor is a child of its arm in the
  GLB: moving from the motor onto the arm, the library fires `pointerout` on
  the motor and nothing at all on the arm, because the arm is the shared
  ancestor. The arm would not highlight. The other way, onto a child, the
  parent gets no `pointerout`.
- **There is no `pointerenter` or `pointerleave`**, and `pointerover` and
  `pointerout` do not say where the pointer came from or went to.
- **`click` is the browser's click on the canvas, picked where the button
  came up.** An orbit drag that starts on one part and ends on another would
  pick the second. The original clicks only when press and release hit the
  same part (or parts under one common element).
- **Nothing is picked unless some `<Entity>` has a pointer handler.** The
  set that switches picking on is filled by `<Entity>` alone and is not
  exported, so a handler on a GLB node needs a dummy `<Entity>` beside it.
- **Hover is picked every frame** while switched on, not on pointer moves.

## Traps

- **The page reads the asset after `await whenReady('pc-model')` and `await
  part.ready()`.** In the port that is the `<Model>`'s `onReady`: `<Node>`
  binds and sets its `ref` in the commit that instantiates the model, before
  `onReady` runs.
- **`pc-model.hierarchy()` has no equivalent on `<Model>`.** The page uses it
  for each node's material name and path. The port walks the entities from
  the model's entity instead. The paths get the model's own entity in front,
  which is no part's name, so the trail is the same.
- **The explode loop is `requestAnimationFrame` plus `flushSync`.** The
  original writes the `position` attribute in the frame. A state update from
  a frame callback is rendered later, so without `flushSync` the parts trail
  the loop.
- **The loop starts from the render, not from the click.** The original
  calls `animate()` right after it changes `picked`. The port's loop reads
  `picked` from the last render, so started from the handler it could run a
  frame on the old value, see nothing to move, and stop. An effect on
  `picked` and `explodeAll` starts it.
- **A node name is not unique in the scene.** The drone has a node called
  `camera`, and so has the scene. `<Node>` searches the model only; a probe
  through `app.root.findByName('camera')` finds the scene's.

## Library gaps

- Pointer events on a model's nodes: the list above.
- `<Model>` (and the library's `Gltf`) have nothing like
  `pc-model.hierarchy()`.
- `<Camera clearColor>`, `<Script>` props and the camera frame groups: as in
  `annotations` and `clipping-planes`.
