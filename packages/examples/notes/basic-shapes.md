# basic-shapes

Library gaps, all covered by `src/lib/Material.ts`:

- `useMaterial` drops `blendType`, `depthBias`, `depthTest`, `depthWrite`,
  `flatShading` and `slopeDepthBias` without a warning. Its schema is read off
  `StandardMaterial`'s own fields and its prototype's accessors; these six are
  accessors one class up, on `Material`.
- `useMaterial` types a color as `string` only, though it applies a
  `[r, g, b]` array correctly. `diffuse="0.84 0.84 0.84"` has no exact hex.
- A bare `StandardMaterial` is not what `<pc-material>` makes: the element
  turns `useMetalness` on and starts `metalness` at 0.

- `useMaterial` destroyed its material when it unmounted, after
  `<Application>` had destroyed the graphics device, and threw. Leaving any
  example with a material took the examples browser down. Fixed in the
  library (playcanvas/react#369).

Traps:

- `useMaterial` needs the app, so it can't be called in the component that
  renders `<Application>`. The scene is its own component.
- `<XrScripts />` logs a warning, "Elements will not get any input events
  because this.system.app.elementInput is not created": `<Application>` makes
  a mouse and a touch device but no `ElementInput`, which the XR menu's
  buttons want. Compare ignores warnings.
