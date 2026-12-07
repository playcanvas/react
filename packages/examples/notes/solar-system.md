# solar-system

Compare: `match`, 0.25% of pixels differ. Both differences are explained below (stars, sun edge).

## Library gaps

- **`<Entity>` re-applies position, rotation and scale on every render that hands it a new
  array.** Its effect depends on the arrays by identity and sets all three together, so
  `position={[0, -30, 0]}` written inline resets the scale and rotation a script has set as soon
  as anything re-renders the parent. Measured here: with Mercury's position inline, its scale went
  back to 1 the first time the rail's active stop changed. The port holds the positions in module
  constants (`AT`). Any port whose scripts move an entity and whose page has state will hit this.
- **Colour props take `[r, g, b]` but not `[r, g, b, a]`.** The schema checks for length 3, so a
  transparent clear colour has to be the 8-digit hex string `"#00000000"`.
- **No preload and no load progress.** `<pc-app>` loads every `<pc-asset>` before it builds the
  scene, fires `progress` as they arrive and resolves `whenReady('pc-app')` once scripts have
  initialized. Here each hook loads by itself. The port has a small `Preload` component per model
  for the count, and treats "every `<Model>` has called `onReady`" as ready. The original turns
  `<pc-app>`'s own bar off (`loading-bar="false"`); so does the page here, for this example only
  (`OWN_LOADER` in `src/page/Example.tsx`).
- **No way to hand a script another entity.** `planets="entity:planets"` becomes a ref kept in
  state and passed as a prop.
- **Default graphics device is WebGL2; the Web Components default is WebGPU** (falling back to
  WebGL2). The two resolve antialiased edges differently: 349 pixels on the sun's rim differ, 20
  when the port is put on WebGPU with `deviceTypes`. The port keeps the React default, as the
  finished ports do.
- **Default pixel ratio is 1; the Web Components default is the display's.** Compare runs at 1 so
  it can't see this, but on a high-DPI screen the port is softer than the original unless
  `maxPixelRatio` is set.

## Traps

- **Sibling order follows load order.** `src/lib/Model.tsx` renders nothing until its own asset
  has arrived, and an entity joins its parent when it mounts. `planetTour` visits the children of
  `planets` in order, so the models only mount once all nine are loaded, which puts them in the
  same commit and in document order.
- **`planetTour` must not see `planets` early.** It builds its stops on the first frame it has
  the entity, and needs every body there and scaled. The prop stays `null` until ready.
- **Scripts initialize twice under StrictMode.** `normalizeScale` measures bounds and scales to
  fit, which is not safe to repeat: a second pass over an already scaled body computes a factor
  of 1. The scales come out right, and from reading `<Entity>` that is because its effects run
  again too and put the scale back to 1 in between (the gap above, doing some good for once).
- **The page's CSS styles the document.** It sets `body`, `*`, `:focus-visible` and the
  scrollbars, so it is rendered as a `<style>` that unmounts with the page instead of being
  imported as a stylesheet, which Vite would leave in the document for the next example.
- **An example's page assumes a scene that fills the window.** `src/style.css` gives `body`
  `overflow: hidden`, makes `#root` a viewport tall and puts the canvas in a fixed `.example`,
  which is its own stacking context. This page scrolls the document and layers the canvas
  between two pieces of its own DOM, so the port carries a few rules (`FRAME`) that undo those
  while it is mounted.
- **The starfield can't match.** It is drawn from `Math.random`, which compare seeds identically
  on both pages. The original draws its first star from the first number; the port has drawn
  about 1,300 by then (903 of them because StrictMode runs the star effect twice in dev). Same
  density, different stars: about 0.2% of pixels.
