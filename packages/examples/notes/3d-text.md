# 3d-text

Matches its original. One library gap, one addition to the package.

## `useAsset` doesn't load `binary` assets

The original loads the TTF with `<pc-asset type="binary">` and hands the asset
to the `text3d` script. `useAsset` only accepts `texture`, `gsplat`,
`container`, `model` and `font`, and there is no `useBinary`. The port has a
small `useBinary` hook built on `fetchAsset` from `@playcanvas/react/utils`,
which takes any asset type.

Fix in the library: let `useAsset` load the other types the engine has
handlers for (`binary`, `json`, `text`, `audio` …).

## The script's npm imports

`text3d.mjs` imports `earcut` and `opentype.js`, which the original resolves
through its import map. They are now dependencies of this package, at the
versions the Web Components repo pins (`earcut` 3.2.4, `opentype.js` 2.0.0).

## Script attributes that are a `Vec2`

`cameraControls.zoomRange` is a `Vec2` and its setter reads `.x` and `.y`, so
it needs a `Vec2`, like `focusPoint` needs a `Vec3`. An array is accepted
without a warning and leaves the range unset. Checked by driving the same
orbit, zoom-in, zoom-out and pan input on the original and the port: the
pictures are identical after each.
