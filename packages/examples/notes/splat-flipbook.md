# splat-flipbook

Matches at the default 40 frames, but that result is not a full proof: **the flipbook isn't
repeatable.** `gsplatFlipbook` only switches to the next frame once its `.ply` has downloaded,
and it downloads while compare is stepping, so how far each page gets depends on the network
(one run: original on frame 15, port on frame 11). At 40 frames the player has barely moved and
the pictures agree; at `--frames 120` the two pages are on visibly different frames and compare
reports about 6%.

What settles it: both flipbooks paused on the same frame (`pause()`, `seekToFrame(n)`), then
stepped and compared. Frames 75 and 140: 0.00% of pixels differ. The same orbit and zoom input on
both, paused on frame 75: 0.00%.

## Library gaps

- **`<GSplat>` defaults `unified` to `false`; the engine (2.24) defaults it to `true`.** The
  flipbook needs unified rendering, and `<pc-gsplat>` leaves the engine default alone. The port
  passes `unified`.
- **`<GSplat>` writes `asset = null` on every render it wasn't given one.** Like `<Anim>`, it
  fills missing props with defaults and applies them all each render. The flipbook sets
  `entity.gsplat.asset` itself, so a re-render of the page would blank the splat until the next
  frame switch (for good, if paused). Nothing re-renders here.

## Traps

- `<pc-app depth-buffer="false" stencil-buffer="false" antialias="false" max-pixel-ratio="1">` is
  `graphicsDeviceOptions={{ antialias: false, depth: false, stencil: false }}` and
  `maxPixelRatio={1}`.
- `<pc-sky center scale>` had no counterpart in `src/lib/Sky.tsx`, which hard-coded the
  element's defaults. It takes both now.
- The inline `app.scene.gsplat.alphaClip = 0.1` is an effect in a child of `<Application>`
  (`useApp()` only works inside it).
