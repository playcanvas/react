# Porting a Web Components example to React

Every example here is a port of one from
[playcanvas/web-components](https://github.com/playcanvas/web-components/tree/main/examples).
The original is the design. A port's job is to be **the same thing, written
with `@playcanvas/react`**: don't improve it, restyle it or simplify it.

## Done means

1. `pnpm compare <slug>` prints `match`. It renders the original and your port
   at the same frozen moment and compares the pictures.
2. `pnpm typecheck` passes.
3. The port's console is clean (compare fails on an error).
4. Every control the original has works the same in the port. Compare only
   sees the resting frame, so click through both yourself.
5. `STATUS.md` has the port's row, and its list of library gaps has anything
   new the port found missing or different in the library.

If compare says `DIFFER`, open `.compare/<slug>.png` (original, port,
differing pixels) and fix the port. Don't raise the limit and don't change the
original's values to make it pass.

## The loop

From `packages/examples`:

```sh
pnpm install              # once
pnpm dev --port 5300 &
# write src/examples/<slug>.tsx
pnpm typecheck
pnpm compare <slug>
```

`compare` looks for the dev server on port 5300; `--port` names another.

Read all of the original before writing anything: its page,
`examples/<slug>.html` in web-components, and every script and stylesheet the
page loads. `src/examples/glb-loader.tsx` and `shoe-configurator.tsx` are
finished ports to copy the shape of.

## What a port is made of

| What                                                                            | Path                                                                                                                                                        |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The port                                                                        | `src/examples/<slug>.tsx`. The file name is the slug; the browser finds it by itself, and takes its name and category from the catalog in `src/examples.ts` |
| The page's own CSS, if the original has a `<style>` block or its own stylesheet | `src/examples/<slug>.css`, copied verbatim and imported by the port                                                                                         |
| Scripts the original loads from `assets/scripts/`                               | `src/scripts/<name>.mjs`, copied **unchanged**                                                                                                              |
| Files the original loads from `assets/`                                         | `public/example-assets/<same path>`, copied **unchanged**, with the credit text beside it if upstream has one, and a row in `CREDITS.md`                    |

`src/lib/`, `src/browser/`, `src/page/` and `scripts/` are shared by every
example. If a port needs something new there, or a change in `packages/lib`,
make the smallest change that works and say so in a comment there. A port
never edits another example.

## Translation

The markup maps one to one. Keep the original's entity names, order and values.

| Web Components                                                                                                                                            | React                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<pc-app>` + `<pc-scene>`                                                                                                                                 | `<Application>`                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `<pc-entity name position rotation scale>`                                                                                                                | `<Entity name position={[x, y, z]} …>`                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `<pc-camera>`, `<pc-light>`, `<pc-render>`, `<pc-collision>`, `<pc-rigid-body>`, `<pc-screen>`, `<pc-element>`, `<pc-anim>`, `<pc-gsplat>`, `<pc-sprite>` | `<Camera>`, `<Light>`, `<Render>`, `<Collision>`, `<RigidBody>`, `<Screen>`, `<Element>`, `<Anim>`, `<GSplat>`, `<Sprite>` from `@playcanvas/react/components`                                                                                                                                                                                                                                                                                                        |
| `<pc-asset src="assets/…">`                                                                                                                               | No element. Load where it is used: `useModel`, `useTexture`, `useFont`, `useSplat`, `useAsset` from `@playcanvas/react/hooks`, with `asset('…')` from `src/assets.ts` for the URL                                                                                                                                                                                                                                                                                     |
| `<pc-material id="x" …>` + `<pc-render material="x">`                                                                                                     | `const x = useMaterial({ … })` from `src/lib/Material.ts`, then `<Render material={x}>`. It is a hook, so the scene goes in a component rendered inside `<Application>` (see `basic-shapes.tsx`). A texture slot takes the asset: `diffuse-map="tiles"` is `diffuseMap: tiles` with `const { asset: tiles } = useTexture(…)`                                                                                                                                          |
| `<pc-model asset>`                                                                                                                                        | `<Model src={asset('models/….glb')}>` from `src/lib/Model.tsx`                                                                                                                                                                                                                                                                                                                                                                                                        |
| `<pc-node name="Wheel" enabled position material-overrides>` inside a `<pc-model>`                                                                        | `<Node name="Wheel" …>` from `src/lib/Node.tsx`, inside the `<Model>`. Its children (`<Script>`, `<Collision>`, `<RigidBody>`) attach to the GLB's node. `material-overrides='{"index:0": "id"}'` is `materialOverrides={{ 'index:0': material }}` with the material from `useMaterial`. `removeAttribute` is leaving the prop out. `pc-node.entity` is `ref`. `pointerenter`, `pointerleave` and `click` listeners are `onPointerEnter`, `onPointerLeave`, `onClick` |
| `<pc-sound …>` with `<pc-sound-slot name asset auto-play loop …>` children                                                                                | `<Sound …>` with `<SoundSlot name asset autoPlay loop …>` children, from `@playcanvas/react/components`. The asset is the one from `const { asset } = useAudio(asset('sounds/….mp3'))` (`@playcanvas/react/hooks`). A script plays a slot through the engine as before: `entity.sound.play('name')`                                                                                                                                                                   |
| `<pc-audio-listener>`                                                                                                                                     | `<AudioListener />`                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `<pc-sky asset lighting>`                                                                                                                                 | `<Sky src={asset('skies/….rgbe.webp')} encoding="rgbe" lighting>` from `src/lib/Sky.tsx`. `encoding` is the `<pc-asset>`'s: copy it whenever the original has it                                                                                                                                                                                                                                                                                                      |
| `<pc-wasm name="Basis" \| "DracoDecoderModule">`                                                                                                          | `<Wasm modules={[…]}>` from `src/lib/Wasm.tsx`, around whatever loads the assets that need it                                                                                                                                                                                                                                                                                                                                                                         |
| `<pc-wasm name="Ammo">`                                                                                                                                   | `<Application usePhysics>`. It loads `sync-ammo`, already a dependency here. See "Physics" below                                                                                                                                                                                                                                                                                                                                                                      |
| `<pc-script>` + `<pc-script-instance name="x" …>`                                                                                                         | `<Script script={X} …>` on the same entity                                                                                                                                                                                                                                                                                                                                                                                                                            |
| The four XR script instances on a camera root                                                                                                             | `<XrScripts />` from `src/lib/XrScripts.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                          |

Details that decide whether the picture matches:

- **Attributes.** `kebab-case` becomes `camelCase`. Numbers, booleans and
  `"x y z"` vectors become real values: `position="0 0 3"` is
  `position={[0, 0, 3]}`. Enumerated strings become engine constants:
  `shadow-type="vsm-16f"` is `shadowType={SHADOW_VSM_16F}`,
  `tonemap="neutral"` is `toneMapping={TONEMAP_NEUTRAL}`. When unsure what an
  attribute means or defaults to, read the element's source in
  `playcanvas/web-components` (`src/`, `src/components/`).
- **Defaults differ.** An attribute the original leaves out takes the Web
  Components default, which is not always the React default. If compare shows
  a difference you can't explain, compare the two components' defaults and
  set the Web Components one explicitly, with a comment.
- **Script attributes** are assigned as given, with no parsing: a `Vec2` or
  `Vec3` attribute needs a `Vec2` or `Vec3` (`focusPoint={FOCUS}` with
  `const FOCUS = new Vec3(…)` at module scope, so it isn't a new object every
  render). Assets need the `Asset`, entities the engine `Entity`. `<Script>`
  doesn't type or check these props, so a wrong one is silent: with
  `zoomRange={[1, 10]}` the camera has no zoom limits at all.
- **An entity that something else moves** takes its `position`, `rotation`
  and `scale` from a constant at module scope. `<Entity>` applies them again
  whenever it is given a new array, and `[x, y, z]` written in the JSX is a
  new array on every render. So in a component that renders again, the entity
  is put back where it started, under the script, physics or gizmo that moved
  it (`AT` in `solar-system.tsx`).
- **Packed HDR skies.** A sky named `….rgbe.webp` holds RGBE bytes in a
  lossless WebP, and its `<pc-asset>` says so with `encoding="rgbe"`. Give
  `<Sky>` the same `encoding`. Without it the engine reads the bytes as
  ordinary colour: the sky looks washed out and the lighting is wrong.
- **Compressed models.** Many of the GLBs are compressed with meshoptimizer.
  `src/lib/Model.tsx` gives the engine the decoder, as `<pc-asset>` does, so a
  model loaded through `<Model>` needs nothing more. Code that calls
  `useModel` itself, in a page that renders no `<Model>`, must call
  `meshoptInitialize` the same way.
- **Engine scripts** (`camera-controls`, `shadow-catcher`, the XR ones) are
  imported from `playcanvas/scripts/esm/…`. The example's own scripts are
  copied into `src/scripts/` unchanged and imported from there.
- **Inline `<script type="module">`** becomes React: state where the original
  holds a variable, an effect where it wires an event, `onReady` on `<Model>`
  where it awaits `whenReady('pc-model')`. Keep its logic line for line.
- **DOM the original builds or declares outside `<pc-app>`** (buttons, panels,
  overlays) is JSX rendered with `createPortal(…, document.body)` from inside
  the `<Application>`, with the original's class names. The shared button and
  panel styles are already in `src/example.css`.
- **The shared `js/example.mjs`** (MiniStats, the XR buttons) is the site's
  job, not the port's: `src/page/Site.tsx` adds it to every page. Leave it out.
- **Loading** is the site's job too. `<pc-app>` loads every asset under a
  progress bar before it builds the scene; `<Application>` has no such step.
  So the page keeps a port's scene out of sight, with its clock held still,
  until everything it asked for has arrived (`src/page/Example.tsx`). A port
  does nothing for this. An original that turns the bar off to show a loader
  of its own (`<pc-app loading-bar="false">`) has its slug in `OWN_LOADER`
  there, and its port brings the loader along (`solar-system.tsx`).
- **CSS** is copied verbatim, with one exception. Where it has
  `backdrop-filter` followed by `-webkit-backdrop-filter`, swap the two lines.
  The build's minifier keeps only the later of the pair, and Chrome doesn't
  know the prefixed one, so the blur would be missing from the built site and
  nowhere else.
- **Physics.** The simulation steps with the frame clock by itself, so compare
  is repeatable. Three things decide whether it also matches:
    - Give every `<Collision>` its `type`, `box` where the original has none.
      Left out, it builds no shape.
    - Bodies must enter the world in the original's document order, because the
      order decides how two of them bounce apart. The original creates them all
      once its assets have loaded; in React an entity with no model mounts
      first. Hold the later ones until an earlier `<Model>`'s `onReady`
      (`basic-physics.tsx`).
    - A dynamic body must not be simulated before what it stands on has loaded,
      or it falls out of the world. Compare can't see that: it loads with the
      frames held. Mount it from the `onReady` of the model it stands on
      (`first-person-controller.tsx`). The page's hold on the clock while it
      loads would hide this too, but a port should stand without it.
    - A script that adds collisions or rigid bodies itself, or uses its
      entity's, must not start before the physics library is in: the engine
      makes no shape or body without it, and doesn't make up for it later.
      The original has loaded Ammo before its scene exists; here it loads
      beside the assets, and on a dev server it always wins. Hold the script
      with `usePhysics().isPhysicsLoaded` (`static-body.mjs` in
      `first-person-controller.tsx`, `gravity.mjs` in `physics-cluster.tsx`).
    - Add the port's slug to `PHYSICS` in `src/page/Example.tsx`. The page
      then waits for the physics library as well as the assets before it
      shows the scene.

    `sync-ammo` is an older Ammo than the one the originals load. Falling,
    resting, bouncing, walking and jumping give the same numbers in both; a
    body pushed against a mesh collider can end about a centimetre away, and
    a scene with mesh colliders warns in the console that the build has no
    `btScaledBvhTriangleMeshShape`. That is the library's to fix, not a port's.

## When the port can't match

- **An element has no React component** (`STATUS.md` lists the known ones:
  sound, particles, joints, animation and sprite clips, UI layout), or
  `useAsset` refuses the asset's type. Stop. That is a gap in the library,
  and the fix belongs in `packages/lib`, not in a workaround inside the
  example. Report it.
- **A script works on the page's `<pc-*>` elements**: it clones markup, or
  calls methods on an element. It can't be copied unchanged, and there is no
  element to hand it. Stop, and say so in `STATUS.md`.
- **A component exists but lacks a prop or behaves differently.** Reach the
  engine through `useApp()` or a ref in the example, with a comment naming the
  gap, and add it to the list of gaps in `STATUS.md`. `src/lib/Sky.tsx` is the
  model: a small stand-in that says which gap it covers.
- **The original isn't repeatable** (real time, video, a camera feed). Say so
  in `STATUS.md`, and describe what you checked by eye instead.

## The site around a port

A port is served as a whole page, `<slug>.html`, like its original. That page
(`example.html`, `src/page/`) is the port and nothing else: it is what
`pnpm compare` loads, what "open in a new tab" opens, and what the
examples browser (`index.html`, `src/browser/`) shows in a frame. The browser
is a React build of the Web Components examples browser, and opens an example
at `#<slug>.html`.

A port needs a whole document because it portals its controls into
`document.body`, may style `body` and may scroll the page. So nothing of the
browser's reaches it: not its stylesheet, not its keys.
