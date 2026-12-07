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

If compare says `DIFFER`, open `.compare/<slug>.png` (original, port,
differing pixels) and fix the port. Don't raise the limit and don't change the
original's values to make it pass.

## The loop

```sh
pnpm install                                 # once, in a fresh worktree
pnpm original <slug>                         # the original's HTML and code → .original/<slug>/
pnpm dev --host 0.0.0.0 --port <5300 + N> --strictPort &   # N is your slot
# write src/examples/<slug>.tsx
pnpm typecheck
pnpm compare <slug> --port <5300 + N>
pnpm thumbnails <slug> --port <5300 + N>     # once it matches: the browser's picture of it
```

Read all of `.original/<slug>/` before writing anything. `src/examples/glb-loader.tsx`
and `shoe-configurator.tsx` are finished ports to copy the shape of.

## What you may touch

| Yours                                                                           | Path                                                                                                                                                        |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The port                                                                        | `src/examples/<slug>.tsx`. The file name is the slug; the browser finds it by itself, and takes its name and category from the catalog in `src/examples.ts` |
| The page's own CSS, if the original has a `<style>` block or its own stylesheet | `src/examples/<slug>.css`, copied verbatim and imported by the port                                                                                         |
| Scripts the original loads from `assets/scripts/`                               | `src/scripts/<name>.mjs`, copied **unchanged**                                                                                                              |
| Notes                                                                           | `notes/<slug>.md`: library gaps and traps you hit                                                                                                           |
| The browser's picture of the port                                               | `src/browser/thumbnails/<slug>.webp`, written by `pnpm thumbnails <slug>`                                                                                   |

`src/lib/`, `src/browser/`, `src/page/`, `scripts/` and this file are shared. Add to `src/lib/` only what
your brief says you own. If you need something else there, or a change in
`packages/lib`, make the smallest change that works and list it under "Shared
changes" in your handoff. Never edit another example.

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
| `<pc-sky asset lighting>`                                                                                                                                 | `<Sky src={asset('skies/….hdr')} lighting>` from `src/lib/Sky.tsx`                                                                                                                                                                                                                                                                                                                                                                                                    |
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
- **Script attributes** are assigned as given, with no parsing: a `Vec3`
  attribute needs a `Vec3` (`focusPoint={FOCUS}` with `const FOCUS = new
Vec3(…)` at module scope, so it isn't a new object every render). Assets
  need the `Asset`, entities the engine `Entity`.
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
      (`first-person-controller.tsx`).

    `sync-ammo` is an older Ammo than the one the originals load. Falling,
    resting, bouncing, walking and jumping give the same numbers in both; a
    body pushed against a mesh collider can end about a centimetre away, and
    a scene with mesh colliders warns in the console that the build has no
    `btScaledBvhTriangleMeshShape`. That is the library's to fix, not a port's
    (`notes/first-person-controller.md`).

## When the port can't match

- **An element has no React component** (`STATUS.md` lists the known ones:
  sound, particles, joints, animation and sprite clips, UI layout). Stop.
  That is a gap in the library, and the fix belongs in `packages/lib`, not in
  a workaround inside the example. Report it.
- **A component exists but lacks a prop or behaves differently.** Reach the
  engine through `useApp()` or a ref in the example, with a comment naming the
  gap, and record it in `notes/<slug>.md`. `src/lib/Sky.tsx` is the model: a
  small stand-in that says which gap it covers.
- **The original isn't repeatable** (real time, video, a camera feed). Say so
  in your handoff with the compare picture, and describe what you checked by
  eye instead.

## The site around a port

A port is served as a whole page, `<slug>.html`, like its original. That page
(`example.html`, `src/page/`) is the port and nothing else: it is what
`pnpm compare` loads, what a QR code or "open in a new tab" opens, and what the
examples browser (`index.html`, `src/browser/`) shows in a frame. The browser
is a React build of the Web Components examples browser, and opens an example
at `#<slug>.html`.

A port needs a whole document because it portals its controls into
`document.body`, may style `body` and may scroll the page. So nothing of the
browser's reaches it: not its stylesheet, not its keys.

## Slots

Agents run in parallel, each in its own worktree. Slot `N` (1, 2, 3 …) owns
dev port `5300 + N`. Port 5300 is the human's. Never stop a process you didn't
start; stop yours when you finish.

## Handoff

End with: each slug and its compare result (`match` and the percentage, or
why not); shared changes; library gaps, one line each; anything you checked by
eye. Commit on your branch. Don't push and don't open a PR unless your brief
says to.
