# shadow-cascades

Compare: `match`, 0.00% of pixels differ. The original sets `backend="webgl2"`, which is the React
default, so there is no antialiasing difference here.

## Library gaps

- **No component for the scene's settings.** `<pc-scene fog="exp2" fog-color fog-density>` has
  nothing to map to: `<Application>` leaves `scene` out of its props. The port sets
  `app.scene.fog` from a small `Fog` component through `useApp()`.

## Traps

- **`<Script>` assigns every prop again on each render it takes part in.** For `cameraControls`
  that would call the `focusPoint` setter, which re-aims the camera at the focus point, every
  time a slider moved. `<Script>` skips the render when its props are shallow-equal, so the
  `Vec3` and `Vec2` attributes are module constants, and the panel's state lives in its own
  component (`Sun`) with the light, away from the camera.
- **`Vec2` attributes need a `Vec2`.** `zoomRange` and `pitchRange` read `.x` and `.y`. An array
  is accepted without complaint and leaves the range as `(undefined, undefined)`.
