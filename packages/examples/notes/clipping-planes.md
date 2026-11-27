# clipping-planes

`pnpm compare clipping-planes`: match, 0.00%.

Checked by hand: both pages were driven with the same input, and after each
step the engine state was read from both and compared. The steps: let the
reveal finish, opening +30, rotation -45, length -20 steps, section caps off,
spin off, anti-aliasing SMAA, TAA, None, bloom off, ambient occlusion off,
vignette off, cut off, cut and spin back on with MSAA, then a portrait
viewport. Compared each time: the cutaway script's attributes, whether the
caps entity is on, the number of clipping planes on the engine's render
components, both spools' `rotate` scripts, every camera frame group, the SMAA
script, the camera's `fov`, `horizontalFov` and `farClip`, the three value
labels, and which rows are grayed out and disabled. All fifteen steps agree.

## Traps

- **The reveal writes the cut's length in the frame, so the port uses
  `flushSync`.** The original's `requestAnimationFrame` callback sets the
  script's attribute before the next frame. A plain `setLength` from that
  callback is rendered some time later, and `<Script>` applies props in a
  passive effect, so the cut could lag the slider by a frame or more and
  compare would not be repeatable.
- **The slider snaps the length to its step, and the cut takes the snapped
  value.** The original writes the eased value into the range input and hands
  the script whatever the input then holds (`0.79`, not `0.7901…`). The port
  does the same through a ref to the input, so the browser does the rounding
  in both.
- **`<pc-app>` with no `backend` is WebGPU with a WebGL 2 fallback.** The port
  passes `deviceTypes={[DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2]}`.

## Library gaps

- **`<Script>` ignores a prop change that comes after a prop with an
  `equals()` method.** Its memo comparison (`shallowEquals` in
  `packages/lib/src/utils/compare.tsx`) returns `propA.equals(propB)` at the
  first such prop, instead of going on when they are equal. With `<Script
  script={Rotate} speed={SPEED} enabled={spin} />`, `speed` is a `Vec3`, the
  comparison stops there and says "equal", and `enabled` never reaches the
  script: the Spin switch did nothing. The port writes `enabled` before
  `speed`. Not fixed in the library here, because a correct comparison would
  also start re-applying props that other ports pass as a new array on every
  render (`zoomRange={[0.25, 1]}` after a `focusPoint` `Vec3`), and that needs
  checking port by port.
- **No component for the scene's own settings**, so `<pc-scene fog …>` is set
  on `app.scene` (as in `text`).
- **`<Camera clearColor>` is typed `string`**; `clear-color="0.0331 0.0363
  0.047"` has no exact hex and is passed as an `[r, g, b]` array, which works
  (as in `gizmos`).
