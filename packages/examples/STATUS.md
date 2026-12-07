# Port status

One row per Web Components example, as of web-components `6583d0e`
(2026-12-07). A port is **done** when its file exists in `src/examples/` and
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

## Gaps every port meets

Each port's own findings are in `notes/<slug>.md`. These four are not one
example's:

- **No loading step.** `<pc-app>` loads every asset under a progress bar, then
  builds the scene and starts. `<Application>` starts at once and the scene
  arrives piece by piece. The example's page does the waiting from outside
  (`src/page/Example.tsx`).
- **`<Script>` does not check its props.** They go to the script as given, so
  a vector attribute handed an array (`zoomRange={[1, 10]}`) is silently wrong.
- **`<Entity>` applies `position`, `rotation` and `scale` again whenever the
  array is a new one**, which undoes whatever a script did to the entity since.
  A port keeps such arrays at module scope.
- **Colour props are typed as strings**, though an `[r, g, b]` array works and
  is the only way to pass a linear colour (`clipping-planes.tsx`).
