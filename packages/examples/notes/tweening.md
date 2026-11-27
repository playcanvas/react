# tweening

Matches. Hover, leave and click were driven on both pages under the same held clock and the star's
scale and angle logged per frame: the click spin is identical frame for frame; the hover and leave
tweens trace the same curve, one frame later in the port (see below).

## Library gaps

- **No `onPointerEnter` / `onPointerLeave` on `<Entity>`.** It has `onPointerOver` and
  `onPointerOut`, which bubble. They stand in for enter and leave here because the library stops
  the bubble at the common ancestor of the old and new target: moving between the star's four
  meshes never reaches the `star` entity, only entering or leaving the whole model does.
- **Over and out are picked on the frame, not on the pointer event.** `<pc-app>` hit-tests when
  the pointer moves; `<Application>` hit-tests the last pointer position on every `update`. So
  the hover and leave tweens start one frame later than in the original. Clicks are picked on the
  event in both.
- **`<Application>` defaults to WebGL 2; `<pc-app>` defaults to WebGPU with a WebGL 2 fallback.**
  The port sets `deviceTypes` to the original's.
- **Deprecation warning.** An `<Entity>` with a pointer handler calls `entity.getGuid()`, which
  logs `DEPRECATED: Entity#getGuid is deprecated. Use Entity#guid instead.`

## Traps

- `tweener.mjs` imports `@tweenjs/tween.js`, which the original resolves through its import map.
  It is now a dependency of this package, at the original's version (25.0.0).
- The `tweens` attribute is JSON in the original, with `"vec4:1 1 1 0"` strings the element
  parses. `<Script>` assigns props as given, so `start` and `end` are `Vec4`s.
- The inline handlers call `this.entity.script.tweener.play(n)`. The port keeps the entity from
  `<Model onReady>` in a ref and does the same.
