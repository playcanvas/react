# annotations

`pnpm compare annotations`: match, 0.00%.

Checked by hand against the original: orbit, zoom out and zoom in to the
limit leave the camera in the same place (to three decimals); the seven
hotspots sit at the same pixels; clicking hotspot 1 and then hotspot 3 opens
the same tooltip at the same place and size (216 by 88 px at 632, 166).

## Traps

- **A script attribute that is a group of settings must be passed whole.**
  The original's `cameraFrame` JSON names a few values in `rendering`,
  `ssao`, `bloom`, `grading` and `vignette`; `<pc-script-instance>` merges
  them into the script's defaults. `<Script>` assigns each prop as given, so
  `rendering={{ toneMapping: 'aces2' }}` would replace the group and drop
  every other default. The port builds each group from the class the script
  exports: `Object.assign(new Rendering(), { … })`, at module scope.
- **Script order follows the JSX.** `AnnotationManager` has to exist before
  an `Annotation` announces itself, and it looks for the camera when it
  starts. Both hold because the manager's `<Script>` comes before the
  annotation entities and the camera entity comes before both.
- **The tooltip is DOM the engine script appends to `body`**, so it inherits
  the page's type. The gallery set `font: 14px/1.5 system-ui` and a colour on
  `body`; the original's `body` sets neither. The tooltip was 104 px tall in
  the port against 88 px in the original, which compare can't see because the
  tooltip is closed in the resting frame. Fixed in `src/style.css` (shared):
  the gallery's type now applies to `.gallery` and `.bar` only.

## Shared changes made for this port

- `src/lib/Sky.tsx`: `center` and `scale` props, for
  `<pc-sky type="dome" center="0 0.1 0" scale="50 50 50">`. The defaults are
  the values it had hard-coded.
- `src/style.css`: see the tooltip trap above.

## Wasm

Basis and Draco both load through `src/lib/Wasm.tsx` as it was; the jet's
Draco meshes and Basis textures decode with a clean console.
