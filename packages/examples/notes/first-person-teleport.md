# first-person-teleport

Library gaps:

- `<GSplat>` defaults `unified` to false. The engine (2.24) and so
  `<pc-gsplat>` default it to true, and non-unified rendering is deprecated.
  The port sets `unified` on every splat.

Traps:

- `<pc-app antialias="false" stencil-buffer="false">` is
  `<Application graphicsDeviceOptions={{ antialias: false, stencil: false }}>`.
  Keep the object at module scope.
- Texture options on a `<pc-asset>` (`anisotropy="16"`) go under `data`:
  `useTexture(url, { data: { anisotropy: 16 } })`. Anything outside `file`,
  `data` and `options` is ignored without a warning.
- `<GSplat asset={null}>` warns, so each one is rendered once its asset has
  loaded. The entity is there from the start, as in the original.
- An `<Entity>` sets its position and rotation again on every render. The
  scene renders again as each of the seven splats arrives, which would send a
  visitor who had already walked off back to the start. The camera root is a
  memoized component of its own (`notes/gizmos.md` has the full story).
