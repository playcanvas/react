# Port status

One row per Web Components example, as of web-components `b26cae0`
(2026-12-08). A port is **done** when its file exists in `src/examples/` and
`pnpm compare <slug>` says it matches. "Blocked" examples use an element that
`@playcanvas/react` has no component for yet, or an asset type `useAsset`
refuses; each is a library gap to close first, not something to work around in
the example.

| Example                   | Status                                                                                                                                                                |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `2d-screen`               | done                                                                                                                                                                  |
| `3d-text`                 | done                                                                                                                                                                  |
| `annotations`             | done                                                                                                                                                                  |
| `ar-avatar`               | later: needs a webcam and `@mediapipe/tasks-vision`, and has no stand-in for the camera, so it can only be checked by eye                                             |
| `ar-hand-gestures`        | later: needs a webcam and `@mediapipe/tasks-vision`, and has no stand-in for the camera, so it can only be checked by eye                                             |
| `ar-optic-blast`          | later: needs a webcam and `@mediapipe/tasks-vision`; its `?sim` mode runs without a camera                                                                            |
| `ar-sunglasses`           | later: needs a webcam and `@mediapipe/tasks-vision`; its `?sim` mode runs without a camera                                                                            |
| `ar-wiener-storm`         | blocked: no React component for `<pc-joint>`, `<pc-sound>`, `<pc-sound-slot>`, and its script clones `<pc-model>` markup. Also needs a webcam (`?sim` runs without)   |
| `area-lights`             | done                                                                                                                                                                  |
| `basic-particles`         | blocked: no React component for `<pc-particle-system>`; its settings are a `json` asset, which `useAsset` refuses                                                     |
| `basic-physics`           | done                                                                                                                                                                  |
| `basic-shapes`            | done                                                                                                                                                                  |
| `basic-sound`             | blocked: no React component for `<pc-sound>`, `<pc-sound-slot>`; `useAsset` refuses `audio`                                                                           |
| `basic-splat`             | done                                                                                                                                                                  |
| `car-configurator`        | done                                                                                                                                                                  |
| `clipping-planes`         | done                                                                                                                                                                  |
| `clock-tower`             | blocked: no React component for `<pc-audio-listener>`, `<pc-particle-system>`, `<pc-sound>`, `<pc-sound-slot>`                                                        |
| `falling-blocks`          | blocked: no React component for `<pc-sound>`, `<pc-sound-slot>`; its script looks materials up through `@playcanvas/web-components`                                   |
| `first-person-controller` | done                                                                                                                                                                  |
| `first-person-teleport`   | done                                                                                                                                                                  |
| `gizmos`                  | done; differs from the original on purpose (its markup panel prints JSX, not HTML)                                                                                    |
| `glb-animation`           | done                                                                                                                                                                  |
| `glb-loader`              | done                                                                                                                                                                  |
| `golden-meadow`           | blocked: no React component for `<pc-audio-listener>`, `<pc-sound>`, `<pc-sound-slot>`                                                                                |
| `head-tracked-window`     | later: needs a webcam and `@mediapipe/tasks-vision`; its `?sim` mode runs without a camera                                                                            |
| `jelly-splat`             | done                                                                                                                                                                  |
| `ocean-assault`           | blocked: no React component for `<pc-sound>`, `<pc-sound-slot>`, `<pc-sprite-clip>`; `useAsset` refuses `textureatlas` and `sprite`                                   |
| `physics-cluster`         | done                                                                                                                                                                  |
| `physics-joints`          | blocked: no React component for `<pc-joint>`                                                                                                                          |
| `positional-sound`        | blocked: no React component for `<pc-audio-listener>`, `<pc-sound>`, `<pc-sound-slot>` (its one `<pc-anim-clip>` already plays through `<Anim>`)                      |
| `product-viewer`          | done                                                                                                                                                                  |
| `ragdoll`                 | blocked: no React component for `<pc-joint>`; its script looks materials up through `@playcanvas/web-components`                                                      |
| `robot-arm`               | blocked: no React component for `<pc-anim-clip>`; `useAsset` refuses `animation`                                                                                      |
| `scroll-story`            | blocked: no React component for `<pc-sound>`, `<pc-sound-slot>`                                                                                                       |
| `scroll-view`             | blocked: no React component for `<pc-button>`, `<pc-layout-child>`, `<pc-layout-group>`, `<pc-scroll-view>`, `<pc-scrollbar>`; its script clones `<pc-entity>` markup |
| `shadow-cascades`         | done                                                                                                                                                                  |
| `shoe-configurator`       | done                                                                                                                                                                  |
| `solar-system`            | done                                                                                                                                                                  |
| `spinning-cube-dom-api`   | done                                                                                                                                                                  |
| `spinning-cube-umd`       | not applicable: `@playcanvas/react` ships ESM only, so there is no UMD build to show                                                                                  |
| `spinning-cube`           | done                                                                                                                                                                  |
| `splat-annotations`       | done                                                                                                                                                                  |
| `splat-flipbook`          | done; advances as files download, so compare is only repeatable for the first frames                                                                                  |
| `splat-streaming`         | done; streams its data, so compare only sees the loading cover (checked settled, by hand)                                                                             |
| `sprites`                 | blocked: no React component for `<pc-sprite-clip>`; `useAsset` refuses `textureatlas` and `sprite`                                                                    |
| `text`                    | done                                                                                                                                                                  |
| `third-person-controller` | blocked: no React component for `<pc-anim-clip>`; its script drives the `<pc-anim>` element itself                                                                    |
| `tropical-noon`           | to do: added upstream after these ports were made. Every element it uses has a component                                                                              |
| `tweening`                | done                                                                                                                                                                  |
| `ui-layout`               | blocked: no React component for `<pc-button>`, `<pc-layout-child>`, `<pc-layout-group>`; its script clones `<pc-entity>` markup                                       |
| `vehicle-physics`         | done                                                                                                                                                                  |
| `video-recorder`          | done                                                                                                                                                                  |
| `video-texture`           | done; plays a live video, so compare only matches with both videos paused                                                                                             |

## What the blocked ones wait for

The engine has every one of these components, and `<Application>` registers
their systems already. What is missing is the React component.

| Missing in `@playcanvas/react`                                   | Examples it holds back                                                                                                                  |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `<Sound>` and its slots, and `audio` in `useAsset`               | `basic-sound`, `scroll-story`, `positional-sound`, `golden-meadow`, `clock-tower`, `falling-blocks`, `ocean-assault`, `ar-wiener-storm` |
| `<AudioListener>`                                                | `positional-sound`, `golden-meadow`, `clock-tower`                                                                                      |
| `<Joint>`                                                        | `physics-joints`, `ragdoll`, `ar-wiener-storm`                                                                                          |
| `<ParticleSystem>`, and `json` in `useAsset`                     | `basic-particles`, `clock-tower`                                                                                                        |
| Sprite clips, and `textureatlas` and `sprite` in `useAsset`      | `sprites`, `ocean-assault`                                                                                                              |
| Named animation clips in `<Anim>`, and `animation` in `useAsset` | `robot-arm`, `third-person-controller`                                                                                                  |
| `<Button>`, `<LayoutGroup>`, `<LayoutChild>`                     | `ui-layout`, `scroll-view`                                                                                                              |
| `<ScrollView>`, `<Scrollbar>`                                    | `scroll-view`                                                                                                                           |

Sound alone, with `<AudioListener>`, opens four examples: `basic-sound`,
`scroll-story`, `positional-sound` and `golden-meadow`.

Four examples need more than a component, because their scripts work on the
page's `<pc-*>` elements and so can't be copied unchanged:
`third-person-controller`, `scroll-view`, `ui-layout` and `ar-wiener-storm`.
`falling-blocks` and `ragdoll` import `MaterialElement` from
`@playcanvas/web-components` to find a material by its id, which needs a small
stand-in.

## Library gaps the ports found

What the ports had to work around in `@playcanvas/react`. Each workaround has
a comment where it sits in the port. Those marked **bug** are worth an issue of
their own.

**`<Application>`**

- No loading step. `<pc-app>` loads every asset under a progress bar, then
  builds the scene and starts. `<Application>` starts at once and the scene
  arrives piece by piece. The example's page does the waiting from outside
  (`src/page/Example.tsx`).
- Its defaults differ from `<pc-app>`: WebGL 2 only, where `<pc-app>` asks for
  WebGPU first; a pixel ratio of 1, where `<pc-app>` uses the display's; no
  `ElementInput`, so the XR menu warns; no keyboard.
- Nothing for the scene's settings (fog, exposure, gravity, gsplat) or for
  area-light LUTs. A port sets them on the app.
- **Bug:** with `usePhysics` it runs `delete globalThis.Ammo`, which throws when
  the page declared Ammo with `var`, so a page can't bring the engine's own
  Ammo build.
- **Bug:** prop warnings never show in a Vite app. `utils/env.ts` reads
  `process.env.NODE_ENV`, which isn't there, so it assumes production.

**Props**

- **Bug:** components apply every prop in their schema on every render, and
  fill the ones not given from defaults. So `<Light>` resets a color a script
  set, `<GSplat>` writes `asset = null`, `<Anim>` writes `playing: false`, and
  `<Element>` runs its layout setters again and moves its entity.
- `<Entity>` applies `position`, `rotation` and `scale` again whenever the
  array is a new one, which undoes whatever a script did since. A port keeps
  such arrays at module scope.
- `<Script>` does not check its props. A vector attribute handed an array
  (`zoomRange={[1, 10]}`) is silently wrong.
- **Bug:** `<Script>` stops comparing its props at the first one that has an
  `equals()` method (`shallowEquals` in `utils/compare.tsx`), so a change in a
  later prop never reaches the script.
- Under StrictMode `<Script>` creates its script, destroys it and creates it
  again, which breaks a script that registers itself once.
- Colour props are typed as strings. An `[r, g, b]` array works and is the only
  way to pass a linear colour; `[r, g, b, a]` is refused, so a transparent
  colour needs 8-digit hex.
- `enabled` is dropped by `<Camera>`, `<Light>` and `<Render>`. `<Entity>` has
  no `tags`.
- `<Entity>` pointer handlers and `<Anim>` call `getGuid()`, which the engine
  has deprecated and warns about.

**Assets and materials**

- `useAsset` refuses `binary` and `json`, as well as the types the blocked
  examples need.
- `useMaterial` drops the properties that live on `Material` itself
  (`blendType`, `depthBias`, `depthTest`, `depthWrite`, `flatShading`,
  `slopeDepthBias`), and its bare material differs from `<pc-material>`'s
  (`useMetalness`, `metalness` 0). `src/lib/Material.ts` covers both.
- `<Environment>` takes a prefiltered atlas for lighting and can't build one
  from an HDR. `src/lib/Sky.tsx` does.
- Nothing for `<pc-asset encoding>`. A texture holding packed HDR data, such
  as RGBE in a lossless WebP, needs the engine's texture `type` and the
  sampling that goes with it written into `useTexture`'s `data` by hand.
  `src/lib/Sky.tsx` does, for skies.
- The library does not give the engine a meshoptimizer decoder, as
  `<pc-asset>` does, so a model compressed with it fails to load.
  `src/lib/Model.tsx` does.
- Engine scripts (`playcanvas/scripts/esm`) ship no types.

**`<GSplat>`, `<Screen>`, `<Element>`**

- **Bug:** `<GSplat>` defaults `unified` to false. The engine and `<pc-gsplat>`
  default it to true, and the other path is deprecated.
- **Bug:** `<Screen>` refuses `scaleMode="none"`, the engine's default, and
  accepts `stretch` and `fit`, which the engine doesn't have.
- **Bug:** `<Element>` reads its schema from a `group` element, where text and
  image props such as `color` are null, so they reach the engine unconverted:
  `color="#ffe81f"` becomes NaN.
- `<Element>` applies `width` before `autoWidth`, so the width is lost with
  `autoWidth={false}`. It has no way to fog text.

**Physics**

- **Bug:** `<Collision>` with no `type` builds no shape, though its schema says
  box. `type="mesh"` doesn't take its entity's render asset.
- Removing a `<Collision>` while its `<RigidBody>` stays crashes Ammo.
  StrictMode does exactly that when the two are separate children.
- A compound `<Collision>` written before its child shapes throws on unmount.

**Models and animation**

- `Gltf`, `Modify.Node` and `useEntity` only work under `<Gltf>`, can't set
  `enabled` or a transform, can't override one mesh instance's material, match
  nodes by dotted path with no `index`, miss silently and give no ref.
  `src/lib/Node.tsx` stands in.
- `<Anim>` puts every clip in one state, has no way to choose a clip or a
  transition, leaves `rootBone` null and can't take clips from the model it
  sits in.
- `<Gizmo>` has no world or local space, no snapping and no live transform
  during a drag.

**Pointer events**

- They travel up the hierarchy and stop at the ancestor the old and new hit
  share. There is no enter or leave.
- A click is picked where the button comes up, not only when press and release
  land on the same entity. Hover is picked per frame, so it fires a frame late.
- Picking only runs while an `<Entity>` has a handler. `src/lib/nodePointer.ts`
  stands in.
